import { Router, type Request, type Response } from 'express';
import { getServerAiConfig } from './config.ts';
import {
  GeminiBackendError,
  estimateTextTokens,
  generateDesignDiffWithFailover,
  validateConfiguredModels,
  type ConversationTurnInput,
  type GeminiClientLike,
  type ReferenceImageInput,
  type VariantPromptInput,
} from './geminiClient.ts';
import {
  PersistenceError,
  checkAndConsumeIpRateLimit,
  computePayloadSha256,
  getQuotaSnapshot,
  isPersistenceLocked,
  normalizeClientIp,
  runWithIdempotencyLock,
} from './rateLimiter.ts';

interface EditRequestBody {
  requestId?: unknown;
  instruction?: unknown;
  targetVersion?: unknown;
  bothConfirmed?: unknown;
  sourceKind?: unknown;
  variants?: unknown;
  referenceImages?: unknown;
  conversationHistory?: unknown;
  webSearchEnabled?: unknown;
}

const MAX_REFERENCE_IMAGES = 3;
const MAX_SINGLE_IMAGE_DECODED_BYTES = 2_000_000;
const MAX_TOTAL_IMAGES_DECODED_BYTES = 4_500_000;
const ALLOWED_IMAGE_MIMES = new Set<ReferenceImageInput['mimeType']>([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

function matchesImageMagicBytes(
  buf: Buffer,
  mimeType: ReferenceImageInput['mimeType'],
): boolean {
  if (buf.length < 12) {
    return false;
  }
  if (mimeType === 'image/png') {
    return (
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    );
  }
  if (mimeType === 'image/jpeg') {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mimeType === 'image/gif') {
    const sig = buf.subarray(0, 6).toString('ascii');
    return sig === 'GIF87a' || sig === 'GIF89a';
  }
  if (mimeType === 'image/webp') {
    return (
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

function sanitizeReferenceImages(raw: unknown): ReferenceImageInput[] {
  if (raw === undefined || raw === null) {
    return [];
  }
  if (!Array.isArray(raw)) {
    throw new GeminiBackendError(
      'El campo referenceImages debe ser una lista de imágenes.',
      400,
      'INVALID_REFERENCE_IMAGES',
    );
  }
  if (raw.length > MAX_REFERENCE_IMAGES) {
    throw new GeminiBackendError(
      `Se permiten como máximo ${MAX_REFERENCE_IMAGES} imágenes de referencia por mensaje.`,
      400,
      'TOO_MANY_REFERENCE_IMAGES',
    );
  }

  const sanitized: ReferenceImageInput[] = [];
  let totalDecodedBytes = 0;

  for (let idx = 0; idx < raw.length; idx += 1) {
    const item = raw[idx];
    if (!item || typeof item !== 'object') {
      throw new GeminiBackendError(
        'Formato inválido en una imagen de referencia.',
        400,
        'INVALID_REFERENCE_IMAGES',
      );
    }
    const rec = item as Record<string, unknown>;
    const rawMime = typeof rec.mimeType === 'string' ? rec.mimeType.trim().toLowerCase() : '';
    if (!ALLOWED_IMAGE_MIMES.has(rawMime as ReferenceImageInput['mimeType'])) {
      throw new GeminiBackendError(
        'Solo se permiten imágenes PNG, JPEG, WEBP o GIF como referencia.',
        400,
        'UNSUPPORTED_IMAGE_MIME',
      );
    }
    const mimeType = rawMime as ReferenceImageInput['mimeType'];

    const rawName = typeof rec.name === 'string' ? rec.name.trim() : '';
    const name = (rawName || `referencia-${idx + 1}`).replace(/[\r\n\0]/g, '').slice(0, 80);

    let rawData = typeof rec.data === 'string' ? rec.data.trim() : '';
    const dataPrefixMatch = /^data:image\/[a-z0-9.+-]+;base64,/i.exec(rawData);
    if (dataPrefixMatch) {
      rawData = rawData.slice(dataPrefixMatch[0].length);
    }
    rawData = rawData.replace(/\s+/g, '');

    if (!rawData || !/^[A-Za-z0-9+/]+=*$/.test(rawData)) {
      throw new GeminiBackendError(
        `La imagen «${name}» no contiene datos base64 válidos.`,
        400,
        'INVALID_IMAGE_DATA',
      );
    }

    const decoded = Buffer.from(rawData, 'base64');
    if (decoded.length === 0 || decoded.length > MAX_SINGLE_IMAGE_DECODED_BYTES) {
      throw new GeminiBackendError(
        `La imagen «${name}» supera el tamaño máximo permitido de 2 MB.`,
        400,
        'IMAGE_TOO_LARGE',
      );
    }

    if (!matchesImageMagicBytes(decoded, mimeType)) {
      throw new GeminiBackendError(
        `El archivo «${name}» no coincide con una imagen ${mimeType} válida.`,
        400,
        'INVALID_IMAGE_SIGNATURE',
      );
    }

    totalDecodedBytes += decoded.length;
    if (totalDecodedBytes > MAX_TOTAL_IMAGES_DECODED_BYTES) {
      throw new GeminiBackendError(
        'El conjunto de imágenes adjuntas supera el límite total permitido (4,5 MB).',
        400,
        'IMAGES_TOTAL_TOO_LARGE',
      );
    }

    sanitized.push({
      name,
      mimeType,
      data: rawData,
    });
  }

  return sanitized;
}

function normalizeSafeProjectPath(rawPath: string): string | null {
  const normalized = rawPath.replace(/\\/g, '/').trim();
  if (
    !normalized ||
    normalized.startsWith('/') ||
    normalized.includes('\0') ||
    /[\u0001-\u001f\u007f]/.test(normalized) ||
    normalized.includes(':') ||
    normalized.toLowerCase().endsWith('.zip')
  ) {
    return null;
  }
  const parts = normalized.split('/');
  if (parts.some((segment) =>
    !segment ||
    segment === '.' ||
    segment === '..' ||
    segment.endsWith('.') ||
    segment.endsWith(' ')
  )) {
    return null;
  }
  return parts.join('/');
}

function isSafeRelativeProjectPath(rawPath: string): boolean {
  return normalizeSafeProjectPath(rawPath) !== null;
}

function sanitizeVariantsPayload(raw: unknown): VariantPromptInput[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 2) {
    throw new GeminiBackendError(
      'Debes enviar los archivos de al menos una variante válida (Diseño A o Diseño B).',
      400,
      'INVALID_VARIANTS',
    );
  }

  const parsed: VariantPromptInput[] = [];
  const seenVersions = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new GeminiBackendError('Formato de variante inválido.', 400, 'INVALID_VARIANTS');
    }
    const rec = item as Record<string, unknown>;
    const versionId = rec.versionId === 'A' || rec.versionId === 'B' ? rec.versionId : null;
    if (!versionId || seenVersions.has(versionId)) {
      throw new GeminiBackendError(
        'Identificador de variante inválido o duplicado (usa A y/o B una sola vez).',
        400,
        'INVALID_VARIANTS',
      );
    }
    seenVersions.add(versionId);

    const rawEntryFile = typeof rec.entryFile === 'string' && rec.entryFile.trim()
      ? rec.entryFile
      : 'index.html';
    const entryFile = normalizeSafeProjectPath(rawEntryFile);
    if (!entryFile) {
      throw new GeminiBackendError(
        'La ruta del archivo de entrada no es segura.',
        400,
        'UNSAFE_ENTRY_FILE_PATH',
      );
    }
    if (!Array.isArray(rec.files)) {
      throw new GeminiBackendError(
        `Los archivos de Diseño ${versionId} deben enviarse como una lista válida.`,
        400,
        'INVALID_VARIANTS',
      );
    }

    const files: VariantPromptInput['files'] = [];
    const seenPaths = new Set<string>();
    for (const f of rec.files) {
      if (!f || typeof f !== 'object' || Array.isArray(f)) {
        throw new GeminiBackendError('Formato de archivo inválido.', 400, 'INVALID_FILE');
      }
      const fRec = f as Record<string, unknown>;
      const rawPath = typeof fRec.path === 'string' ? fRec.path : '';
      const path = normalizeSafeProjectPath(rawPath);
      const type = typeof fRec.type === 'string' ? fRec.type.trim() : 'other';
      const content = typeof fRec.content === 'string' ? fRec.content : '';
      if (!path) {
        throw new GeminiBackendError(
          `Ruta de archivo rechazada por seguridad: "${rawPath}".`,
          400,
          'UNSAFE_FILE_PATH',
        );
      }
      const pathKey = path.toLocaleLowerCase('en-US');
      if (seenPaths.has(pathKey)) {
        throw new GeminiBackendError(
          `La variante ${versionId} contiene una ruta de archivo duplicada: "${path}".`,
          400,
          'DUPLICATE_FILE_PATH',
        );
      }
      seenPaths.add(pathKey);
      if (type === 'asset') {
        continue;
      }
      files.push({ path, type, content });
    }

    parsed.push({ versionId, entryFile, files });
  }
  return parsed;
}

function sanitizeHistoryPayload(raw: unknown): ConversationTurnInput[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const turns: ConversationTurnInput[] = [];
  for (const item of raw.slice(-10)) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const rec = item as Record<string, unknown>;
    const role = rec.role === 'user' || rec.role === 'assistant' ? rec.role : null;
    const targetVersion =
      rec.targetVersion === 'A' ||
      rec.targetVersion === 'B' ||
      rec.targetVersion === 'both'
        ? rec.targetVersion
        : null;
    const content = typeof rec.content === 'string' ? rec.content.trim().slice(0, 1200) : '';
    if (role && targetVersion && content) {
      turns.push({ role, targetVersion, content });
    }
  }
  return turns;
}

function toProxySafeHttpStatus(status: number, body?: unknown): number {
  if (status === 403) {
    return 401;
  }
  if (status === 502 || status === 503 || status === 504) {
    const code =
      body && typeof body === 'object'
        ? (body as Record<string, unknown>).code
        : undefined;
    if (
      code === 'PERSISTENCE_UNAVAILABLE_LOCK' ||
      code === 'PERSISTENCE_CORRUPT_LOCK' ||
      code === 'LEDGER_COMPACTION_BLOCKED' ||
      code === 'PENDING_LEDGER_CAPACITY_EXCEEDED'
    ) {
      return 503;
    }
    if (code === 'ALL_MODELS_TRANSIENT_FAILURE') {
      return 429;
    }
    if (code === 'GEMINI_KEY_MISSING') {
      return 500;
    }
    return 424;
  }
  return status;
}

export function createAiDesignRouter(options?: {
  aiClientOverride?: GeminiClientLike;
}): Router {
  const router = Router();

  router.get('/status', (_req: Request, res: Response) => {
    const cfg = getServerAiConfig();
    const lock = isPersistenceLocked();
    res.json({
      keyConfigured: Boolean(cfg.geminiApiKey),
      configuredModels: cfg.configuredModels,
      misconfiguredModelVars: cfg.misconfiguredModelVars,
      suggestedAlternatives: cfg.suggestedAlternativeModels,
      quota: getQuotaSnapshot(),
      persistenceLocked: lock.locked,
      limits: {
        ratePerMinutePerIp: cfg.rateLimitPerMinutePerIp,
        ratePerDayPerIp: cfg.rateLimitPerDayPerIp,
        maxInputTokens: cfg.maxInputTokensPerRequest,
        maxOutputTokens: cfg.maxOutputTokensPerRequest,
        dailyTokenQuota: cfg.globalDailyTokenQuota,
        warningThresholdRatio: cfg.quotaWarningThreshold,
      },
    });
  });

  router.post('/models/validate', async (req: Request, res: Response) => {
    const lock = isPersistenceLocked();
    if (lock.locked) {
      res.status(503).json({
        error: lock.reason,
        code: lock.code,
      });
      return;
    }

    try {
      const clientIp = normalizeClientIp(req.ip);
      const rateCheck = checkAndConsumeIpRateLimit(clientIp);
      if (!rateCheck.allowed) {
        res.setHeader('Retry-After', String(rateCheck.retryAfterSeconds ?? 60));
        res.status(429).json({
          error: rateCheck.message,
          code:
            rateCheck.reason === 'global-quota'
              ? 'GLOBAL_QUOTA_EXCEEDED'
              : 'IP_RATE_LIMIT_EXCEEDED',
          retryAfterSeconds: rateCheck.retryAfterSeconds ?? 60,
          quota: rateCheck.quota,
        });
        return;
      }

      const report = await validateConfiguredModels();
      res.json(report);
    } catch (err) {
      if (err instanceof PersistenceError) {
        res.status(503).json({
          error: err.message,
          code: err.code,
          details: err.details,
        });
        return;
      }
      if (err instanceof GeminiBackendError && err.code === 'GLOBAL_QUOTA_EXCEEDED') {
        const retryAfter = Number(err.details?.retryAfterSeconds ?? 60);
        res.setHeader('Retry-After', String(retryAfter));
        res.status(429).json({
          error: err.message,
          code: err.code,
          retryAfterSeconds: retryAfter,
          quota: getQuotaSnapshot(),
        });
        return;
      }
      const message =
        err instanceof Error
          ? err.message
          : 'No se pudo validar la disponibilidad de modelos Gemini.';
      res.status(toProxySafeHttpStatus(502, { code: 'MODEL_VALIDATION_ERROR' })).json({
        error: message,
        code: 'MODEL_VALIDATION_ERROR',
      });
    }
  });

  router.post('/edit', async (req: Request, res: Response) => {
    const cfg = getServerAiConfig();
    const body = (req.body ?? {}) as EditRequestBody;

    const requestId =
      typeof body.requestId === 'string' ? body.requestId.trim() : '';
    if (!requestId || requestId.length < 6 || requestId.length > 128) {
      res.status(400).json({
        error: 'Se requiere un identificador requestId válido para evitar solicitudes duplicadas.',
        code: 'INVALID_REQUEST_ID',
      });
      return;
    }

    if (body.sourceKind === 'external-url') {
      res.status(400).json({
        error: 'Las URLs externas están en modo solo visualización y no pueden editarse mediante el agente IA.',
        code: 'EXTERNAL_URL_READ_ONLY',
      });
      return;
    }

    let referenceImages: ReferenceImageInput[];
    try {
      referenceImages = sanitizeReferenceImages(body.referenceImages);
    } catch (err) {
      if (err instanceof GeminiBackendError) {
        res.status(err.status).json({ error: err.message, code: err.code });
        return;
      }
      res.status(400).json({
        error: 'Imágenes de referencia inválidas.',
        code: 'INVALID_REFERENCE_IMAGES',
      });
      return;
    }

    const rawInstruction =
      typeof body.instruction === 'string' ? body.instruction.trim() : '';
    const instruction =
      rawInstruction ||
      (referenceImages.length > 0
        ? 'Usa las imágenes de referencia adjuntas para adaptar visualmente el diseño actual.'
        : '');

    if (!instruction || instruction.length > 8000) {
      res.status(400).json({
        error:
          'Escribe una instrucción (1 a 8.000 caracteres) o adjunta al menos una imagen de referencia.',
        code: 'INVALID_INSTRUCTION',
      });
      return;
    }

    const targetVersion =
      body.targetVersion === 'A' ||
      body.targetVersion === 'B' ||
      body.targetVersion === 'both'
        ? body.targetVersion
        : null;
    if (!targetVersion) {
      res.status(400).json({
        error: 'El parámetro targetVersion debe ser "A", "B" o "both".',
        code: 'INVALID_TARGET_VERSION',
      });
      return;
    }

    if (targetVersion === 'both' && body.bothConfirmed !== true) {
      res.status(400).json({
        error: 'Debes confirmar explícitamente antes de modificar Diseño A y Diseño B simultáneamente.',
        code: 'BOTH_CONFIRMATION_REQUIRED',
      });
      return;
    }

    let variants: VariantPromptInput[];
    try {
      variants = sanitizeVariantsPayload(body.variants);
    } catch (err) {
      if (err instanceof GeminiBackendError) {
        res.status(err.status).json({ error: err.message, code: err.code });
        return;
      }
      res.status(400).json({ error: 'Variantes inválidas.', code: 'INVALID_VARIANTS' });
      return;
    }

    const expectedVariantIds =
      targetVersion === 'both' ? ['A', 'B'] : [targetVersion];
    for (const reqVer of expectedVariantIds) {
      if (!variants.some((v) => v.versionId === reqVer)) {
        res.status(400).json({
          error: `Faltan los archivos de Diseño ${reqVer} en la solicitud.`,
          code: 'MISSING_TARGET_VARIANT',
        });
        return;
      }
    }

    const history = sanitizeHistoryPayload(body.conversationHistory);
    const roughTokenSize =
      estimateTextTokens(instruction) +
      referenceImages.length * 600 +
      variants.reduce(
        (acc, v) =>
          acc +
          v.files.reduce((sum, f) => sum + estimateTextTokens(f.content), 0),
        0,
      );

    if (roughTokenSize > cfg.maxInputTokensPerRequest) {
      res.status(400).json({
        error: `El contenido enviado (${roughTokenSize.toLocaleString('es-ES')} tokens estimados) supera el límite de ${cfg.maxInputTokensPerRequest.toLocaleString('es-ES')} tokens de entrada por petición.`,
        code: 'INPUT_TOO_LARGE',
        details: {
          estimatedInputTokens: roughTokenSize,
          maxInputTokens: cfg.maxInputTokensPerRequest,
        },
      });
      return;
    }

    const lock = isPersistenceLocked();
    if (lock.locked) {
      res.status(503).json({
        error: lock.reason,
        code: lock.code,
      });
      return;
    }

    const webSearchEnabled = body.webSearchEnabled !== false;
    const clientIp = normalizeClientIp(req.ip);
    const idempotencyKey = `${clientIp}:${requestId}`;
    const payloadHash = computePayloadSha256({
      instruction,
      targetVersion,
      bothConfirmed: body.bothConfirmed === true,
      variants,
      referenceImages,
      history,
      webSearchEnabled,
    });

    let outcome: { status: number; body: unknown; deduplicated: boolean };
    try {
      outcome = await runWithIdempotencyLock(
        idempotencyKey,
        payloadHash,
        async () => {
          const rateCheck = checkAndConsumeIpRateLimit(clientIp);
          if (!rateCheck.allowed) {
            const code =
              rateCheck.reason === 'global-quota'
                ? 'GLOBAL_QUOTA_EXCEEDED'
                : 'IP_RATE_LIMIT_EXCEEDED';
            return {
              status: 429,
              body: {
                error: rateCheck.message,
                code,
                retryAfterSeconds: rateCheck.retryAfterSeconds ?? 60,
                quota: rateCheck.quota,
              },
            };
          }

          if (!cfg.geminiApiKey) {
            return {
              status: 503,
              body: {
                error:
                  'La clave GEMINI_API_KEY no está configurada en el servidor Express. Añádela en las variables de entorno del servidor para generar cambios reales.',
                code: 'GEMINI_KEY_MISSING',
                quota: rateCheck.quota,
              },
            };
          }

          try {
            const result = await generateDesignDiffWithFailover({
              instruction,
              targetVersion,
              variants,
              conversationHistory: history,
              referenceImages,
              webSearchEnabled,
              aiClientOverride: options?.aiClientOverride,
            });

            const updatedQuota = getQuotaSnapshot();
            const sentFiles = variants.flatMap((v) =>
              v.files.map((f) => `${v.versionId}:${f.path}`),
            );

            return {
              status: 200,
              body: {
                requestId,
                modelUsed: result.modelUsed,
                failoverUsed: result.failoverUsed,
                attemptedModels: result.attemptedModels,
                reply: result.reply,
                summary: result.summary,
                patches: result.patches,
                webSources: result.webSources,
                webSearchQueries: result.webSearchQueries,
                sentFiles,
                referenceImageCount: referenceImages.length,
                usage: {
                  inputTokens: result.inputTokens,
                  outputTokens: result.outputTokens,
                  totalTokens: result.totalTokens,
                },
                quota: updatedQuota,
              },
            };
          } catch (err) {
            if (err instanceof PersistenceError) {
              return {
                status: err.status,
                body: {
                  error: err.message,
                  code: err.code,
                  details: err.details,
                  quota: getQuotaSnapshot(),
                },
              };
            }
            if (err instanceof GeminiBackendError) {
              return {
                status: err.status,
                body: {
                  error: err.message,
                  code: err.code,
                  details: err.details,
                  quota: getQuotaSnapshot(),
                },
              };
            }
            return {
              status: 502,
              body: {
                error:
                  err instanceof Error
                    ? err.message
                    : 'Error inesperado al generar cambios con Gemini.',
                code: 'GEMINI_UNEXPECTED_ERROR',
                quota: getQuotaSnapshot(),
              },
            };
          }
        },
      );
    } catch (err) {
      if (err instanceof PersistenceError) {
        res.status(503).json({
          error: err.message,
          code: err.code,
          details: err.details,
        });
        return;
      }
      throw err;
    }

    const safeStatus = toProxySafeHttpStatus(outcome.status, outcome.body);

    if (
      safeStatus === 429 &&
      outcome.body &&
      typeof outcome.body === 'object'
    ) {
      const retryAfter = (outcome.body as Record<string, unknown>)
        .retryAfterSeconds;
      res.setHeader(
        'Retry-After',
        String(typeof retryAfter === 'number' ? retryAfter : 5),
      );
    }

    res.status(safeStatus).json({
      ...(typeof outcome.body === 'object' && outcome.body !== null
        ? (outcome.body as Record<string, unknown>)
        : { error: 'Respuesta inválida del servidor.' }),
      deduplicated: outcome.deduplicated,
    });
  });

  return router;
}
