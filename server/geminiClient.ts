import crypto from 'node:crypto';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { getServerAiConfig } from './config.ts';
import {
  PersistenceError,
  commitTokenReservation,
  failAmbiguousTokenReservation,
  releaseTokenReservation,
  reserveTokenBudget,
} from './rateLimiter.ts';
import {
  instructionNeedsWebSearch,
  isSafeHttpUrl,
  performServerWebSearch,
  type WebSearchSource,
} from './webSearch.ts';

export type { WebSearchSource };

export interface VariantPromptInput {
  versionId: 'A' | 'B';
  entryFile: string;
  files: Array<{
    path: string;
    type: string;
    content: string;
  }>;
}

export interface ConversationTurnInput {
  role: 'user' | 'assistant';
  targetVersion: 'A' | 'B' | 'both';
  content: string;
}

export interface ReferenceImageInput {
  name: string;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';
  data: string;
}

/**
 * Recalcula únicamente los contadores de cada hunk a partir de sus líneas reales.
 * No modifica el contenido del parche: la validación de rutas y coincidencia exacta
 * sigue ejecutándose después, en el parser/aplicador de Unified Diff.
 */
export function normalizeUnifiedDiffHunkCounts(diff: string): string {
  const lines = diff.replace(/\r\n/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const match = lines[i].match(/^(\s*)@@\s+-(\d+)(?:,(\d+))?\s+\+(\d+)(?:,(\d+))?\s+@@(.*)$/);
    if (!match) continue;

    let oldCount = 0;
    let newCount = 0;
    let sawBody = false;
    let isCreateHunk = false;
    for (let k = i - 1; k >= 0; k -= 1) {
      if (lines[k].startsWith('--- ')) {
        isCreateHunk = lines[k].trim() === '--- /dev/null';
        break;
      }
    }
    for (let j = i + 1; j < lines.length; j += 1) {
      let line = lines[j];
      if (line.startsWith('diff --git ') || (line.startsWith('--- ') && lines[j + 1]?.startsWith('+++ '))) break;
      if (/^\\s*@@/.test(line)) break;
      if (line.startsWith('\\ No newline')) continue;
      if (line === '') {
        if (j === lines.length - 1) continue;
        if (isCreateHunk && !lines[j + 1]?.startsWith('--- ')) {
          line = '+';
          lines[j] = line;
        } else {
          // Una línea vacía sin prefijo en una modificación es ambigua.
          break;
        }
      }
      const prefix = line[0];
      if (prefix === ' ') {
        oldCount += 1;
        newCount += 1;
        sawBody = true;
      } else if (prefix === '-') {
        oldCount += 1;
        sawBody = true;
      } else if (prefix === '+') {
        newCount += 1;
        sawBody = true;
      } else {
        break;
      }
    }

    if (!sawBody) continue;
    const oldStart = Number(match[2]);
    const newStart = Number(match[4]);
    const oldRange = oldCount === 1 ? String(oldStart) : `${oldStart},${oldCount}`;
    const newRange = newCount === 1 ? String(newStart) : `${newStart},${newCount}`;
    lines[i] = `${match[1]}@@ -${oldRange} +${newRange} @@${match[6]}`;
  }
  return lines.join('\n');
}

export interface GeneratedPatchItem {
  versionId: 'A' | 'B';
  unifiedDiff: string;
  touchedPaths: string[];
}

export interface GeminiEditOutput {
  modelUsed: string;
  attemptedModels: string[];
  failoverUsed: boolean;
  reply: string;
  summary: string;
  patches: GeneratedPatchItem[];
  webSources: WebSearchSource[];
  webSearchQueries: string[];
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export interface ModelValidationItem {
  model: string;
  available: boolean;
  statusCode?: number;
  error?: string;
}

export interface ModelValidationReport {
  keyConfigured: boolean;
  allModelsAvailable: boolean;
  primaryAvailable: boolean;
  checkedAt: string;
  results: ModelValidationItem[];
  suggestedAlternatives: string[];
  message: string;
}

export class GeminiBackendError extends Error {
  status: number;
  code: string;
  details?: Record<string, unknown>;

  constructor(
    message: string,
    status: number,
    code: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'GeminiBackendError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let cachedClientKey = '';
let cachedClient: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI {
  const { geminiApiKey } = getServerAiConfig();
  if (!geminiApiKey) {
    throw new GeminiBackendError(
      'Falta GEMINI_API_KEY en el servidor Express. Configura GEMINI_API_KEY en el entorno del servidor para usar el agente IA.',
      503,
      'GEMINI_KEY_MISSING',
    );
  }
  if (!cachedClient || cachedClientKey !== geminiApiKey) {
    cachedClient = new GoogleGenAI({
      apiKey: geminiApiKey,
      httpOptions: {
        timeout: 30_000,
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    cachedClientKey = geminiApiKey;
  }
  return cachedClient;
}

function redactSecretLikeTokens(text: string): string {
  return text
    .replace(/\b(?:AIza[0-9A-Za-z_-]{20,}|AQ\.[0-9A-Za-z._-]{12,}|ya29\.[0-9A-Za-z._-]{12,}|sk-[0-9A-Za-z_-]{16,})\b/g, '[CLAVE_OCULTA]');
}

function extractErrorInfo(err: unknown): {
  status?: number;
  name?: string;
  message: string;
} {
  if (err && typeof err === 'object') {
    const record = err as Record<string, unknown>;
    let status =
      typeof record.status === 'number'
        ? record.status
        : typeof record.statusCode === 'number'
          ? record.statusCode
          : undefined;
    const name = typeof record.name === 'string' ? record.name : undefined;
    let rawMessage =
      typeof record.message === 'string'
        ? record.message
        : String(err);

    const trimmed = rawMessage.trim();
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        const parsed = JSON.parse(trimmed) as {
          error?: { code?: unknown; message?: unknown; status?: unknown };
          message?: unknown;
        };
        const inner = parsed.error;
        if (inner && typeof inner.message === 'string' && inner.message.trim()) {
          rawMessage = inner.message.trim();
          if (status === undefined && typeof inner.code === 'number') {
            status = inner.code;
          }
          if (typeof inner.status === 'string' && inner.status.trim()) {
            rawMessage = `${rawMessage} (${inner.status.trim()})`;
          }
        } else if (typeof parsed.message === 'string' && parsed.message.trim()) {
          rawMessage = parsed.message.trim();
        }
      } catch {
        // Mantener mensaje original si no es JSON válido
      }
    }

    return { status, name, message: redactSecretLikeTokens(rawMessage) };
  }
  return { message: redactSecretLikeTokens(String(err ?? 'Error desconocido')) };
}

function isModelNotFoundOrUnsupported(err: unknown): boolean {
  const { status, message } = extractErrorInfo(err);
  const lower = message.toLowerCase();
  return (
    status === 404 ||
    lower.includes('not_found') ||
    lower.includes('not found') ||
    lower.includes('is not supported for') ||
    lower.includes('unknown model')
  );
}

function isTransientUpstreamError(err: unknown): boolean {
  const { status, name, message } = extractErrorInfo(err);
  if (
    name === 'TimeoutError' ||
    name === 'AbortError' ||
    status === 408 ||
    status === 429 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504
  ) {
    return true;  }
  const lower = message.toLowerCase();
  return (
    lower.includes('resource_exhausted') ||
    lower.includes('unavailable') ||
    lower.includes('deadline_exceeded') ||
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('aborted') ||
    lower.includes('econnreset') ||
    lower.includes('etimedout') ||
    lower.includes('fetch failed') ||
    lower.includes('rate limit')
  );
}

export function estimateTextTokens(text: string): number {
  if (!text) {
    return 0;
  }
  return Math.ceil(text.length / 3.5);
}

function isAmbiguousBillingError(err: unknown): boolean {
  const { status, name, message } = extractErrorInfo(err);
  if (
    name === 'TimeoutError' ||
    name === 'AbortError' ||
    status === 408 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    status === undefined
  ) {
    return true;
  }
  const lower = message.toLowerCase();
  return (
    lower.includes('unavailable') ||
    lower.includes('deadline_exceeded') ||
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('aborted') ||
    lower.includes('econnreset') ||
    lower.includes('etimedout') ||
    lower.includes('fetch failed')
  );
}

type GenerateContentUsageMetadata = {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  totalTokenCount?: number;
};

type GenerateContentResponseLike = {
  text?: string;
  usageMetadata?: GenerateContentUsageMetadata;
  candidates?: Array<{
    groundingMetadata?: {
      webSearchQueries?: unknown;
      groundingChunks?: Array<{
        web?: { uri?: unknown; title?: unknown };
      }>;
    };
  }>;
};

export interface GeminiClientLike {
  models: {
    get: (params: {
      model: string;
      config?: Record<string, unknown>;
    }) => Promise<unknown>;
    countTokens: (params: {
      model: string;
      contents: unknown;
      config?: Record<string, unknown>;
    }) => Promise<{ totalTokens?: number }>;
    generateContent: (params: {
      model: string;
      contents: unknown;
      config?: Record<string, unknown>;
    }) => Promise<GenerateContentResponseLike>;
  };
}

interface ValidationCacheEntry {
  expiresAt: number;
  report: ModelValidationReport;
}

const VALIDATION_CACHE_TTL_MS = 60_000;
let validationCache: { key: string; entry: ValidationCacheEntry } | null = null;

export function clearModelValidationCacheForTests(): void {
  validationCache = null;}

async function invokeTrackedGenerateContent(params: {
  ai: GeminiClientLike;
  model: string;
  contents: unknown;
  config: Record<string, unknown>;
  estimatedInputTokens: number;
  maxOutputTokens: number;
  operationKind: 'edit' | 'validate';
  nowMs?: number;
}): Promise<GenerateContentResponseLike> {
  const nowMs = params.nowMs ?? Date.now();
  const worstCaseTokens = Math.max(
    1,
    Math.ceil(params.estimatedInputTokens) + Math.max(1, Math.ceil(params.maxOutputTokens)),
  );
  const reservation = reserveTokenBudget(worstCaseTokens, {
    operationKind: params.operationKind,
    nowMs,
  });
  if (!reservation.reserved) {
    throw new GeminiBackendError(
      reservation.message,
      429,
      'GLOBAL_QUOTA_EXCEEDED',
      {
        retryAfterSeconds: reservation.retryAfterSeconds,
        quota: reservation.quota,
      },
    );
  }

  try {
    const resp = await params.ai.models.generateContent({
      model: params.model,
      contents: params.contents,
      config: params.config,
    });

    const usage = resp.usageMetadata;
    const hasConfirmedPrompt = typeof usage?.promptTokenCount === 'number';
    const hasConfirmedOut = typeof usage?.candidatesTokenCount === 'number';
    const hasConfirmedTotal = typeof usage?.totalTokenCount === 'number';

    if (hasConfirmedTotal) {
      commitTokenReservation(
        reservation.reservationId,
        { confirmedTokens: usage!.totalTokenCount! },
        nowMs,
      );
    } else if (hasConfirmedPrompt || hasConfirmedOut) {
      const confirmedPart =
        (hasConfirmedPrompt ? usage!.promptTokenCount! : 0) +
        (hasConfirmedOut ? usage!.candidatesTokenCount! : 0);
      const estimatedPart =
        (hasConfirmedPrompt ? 0 : params.estimatedInputTokens) +
        (hasConfirmedOut ? 0 : estimateTextTokens(resp.text ?? ''));
      commitTokenReservation(
        reservation.reservationId,
        { confirmedTokens: confirmedPart, estimatedTokens: estimatedPart },
        nowMs,
      );
    } else {
      commitTokenReservation(
        reservation.reservationId,
        {
          estimatedTokens:
            params.estimatedInputTokens + estimateTextTokens(resp.text ?? ''),
        },
        nowMs,
      );
    }

    return resp;
  } catch (err) {
    if (err instanceof PersistenceError) {
      throw err;
    }
    if (isAmbiguousBillingError(err)) {
      const info = extractErrorInfo(err);
      failAmbiguousTokenReservation(
        reservation.reservationId,
        worstCaseTokens,
        `${params.operationKind}:${params.model}:${info.name ?? info.status ?? 'ambiguous'}`,
        nowMs,
      );
    } else {
      releaseTokenReservation(reservation.reservationId, nowMs);
    }
    throw err;
  }
}

function getLowLatencyThinkingConfig(
  model: string,
): { thinkingLevel: ThinkingLevel } | undefined {
  const normalized = model.toLowerCase();
  if (normalized.startsWith('gemini-4-')) {
    return { thinkingLevel: ThinkingLevel.LOW };
  }
  if (
    normalized.startsWith('gemini-3') &&
    !normalized.includes('flash-lite')
  ) {
    return { thinkingLevel: ThinkingLevel.LOW };
  }
  return undefined;
}

export function buildDesignAgentPrompt(options: {
  instruction: string;
  targetVersion: 'A' | 'B' | 'both';
  variants: VariantPromptInput[];
  conversationHistory: ConversationTurnInput[];
  referenceImages?: ReferenceImageInput[];
  webSearchEnabled?: boolean;
}): { systemInstruction: string; userPrompt: string } {
  const referenceImages = options.referenceImages ?? [];
  const webSearchEnabled = options.webSearchEnabled !== false;

  const systemInstruction = [
    'Eres el AI Design Agent de Desktop Preview Studio.',
    'Respondes SIEMPRE en español claro y profesional.',
    'Puedes responder preguntas técnicas o visuales sobre el proyecto actual, buscar información actualizada en la web cuando esté habilitado y proponer cambios precisos sobre proyectos web estáticos HTML, CSS y JavaScript mediante Unified Diff estándar.',
    'REGLAS OBLIGATORIAS:',
    '0. CONSULTAS Y PREGUNTAS: Si el usuario hace una pregunta, pide buscar información en la web o pide inspeccionar algo (por ejemplo: tamaños de fuente, colores, estructura, documentación o referencias) SIN pedir modificar el código, responde con precisión en `reply`, usa `summary: "Consulta informativa"` y devuelve `patches: []` (array vacío). NO inventes ediciones innecesarias.',
    '1. EDICIONES Y CREACIÓN DESDE CERO: Cuando el usuario pida cambiar, ajustar, añadir, corregir o crear un diseño, usa formato Unified Diff estándar en `diffLines` (una línea real del archivo por cada elemento del array, sin dividir una línea larga en dos elementos).',
    '2. Incluye cabeceras `--- a/<ruta>` y `+++ b/<ruta>` (o `--- /dev/null` al crear, `+++ /dev/null` al eliminar) y hunks compactos `@@ -inicio,cantidad +inicio,cantidad @@` con solo 2 o 3 líneas de contexto alrededor de cada cambio.',
    '2b. PROYECTOS EN BLANCO (SIN ARCHIVOS): Si una variante tiene 0 archivos, NUNCA digas que faltan archivos ni pidas importar código. Crea directamente los archivos necesarios desde cero usando `--- /dev/null`, `+++ b/<ruta>` y `@@ -0,0 +1,<total_lineas> @@` con todas las líneas nuevas prefijadas por `+`. Crea siempre `index.html` semántico (`<!DOCTYPE html>`, `<html lang="es">`, `<meta charset="UTF-8">`, `<meta name="viewport" content="width=device-width, initial-scale=1.0">`) y añade `styles.css` (enlazado con `<link rel="stylesheet" href="styles.css">`) y `app.js` (enlazado con `<script src="app.js" defer></script>`) cuando corresponda.',
    '3. Cada línea de contexto dentro de un hunk DEBE empezar con exactamente un espacio ` ` seguido del texto exacto original; cada línea eliminada con `-`; cada línea añadida con `+`. No omitas líneas en blanco dentro de los bloques de contexto ni resumas etiquetas.',
    '4. Edita lo mínimo necesario; NO incluyas bloques enormes de contexto sin cambios.',
    '5. Preserva funcionalidad existente (botones, formularios, enlaces, navegación, validaciones y eventos JS) salvo petición explícita.',
    '6. Respeta WCAG 2.2 AA y el viewport desktop (1280 px o superior).',
    '7. Nunca inventes rutas con `..`, nunca uses `.zip`, nunca intentes editar activos binarios ni URLs externas.',
    '8. Para `targetVersion === "A"`, genera patch únicamente con `versionId: "A"`. Para `"B"`, únicamente `"B"`. Para `"both"`, genera un patch por cada variante (`"A"` y `"B"`).',
    '9. Si el usuario adjunta imágenes de referencia (capturas, bocetos, estilos o composiciones), analízalas visualmente (paleta, tipografía, jerarquía, espaciado, disposición y componentes) y traduce esas referencias a cambios concretos de HTML/CSS/JS en el Unified Diff sin inventar rutas de imágenes locales inexistentes.',
    '10. Cuando el usuario pida un número concreto de líneas o ajuste de salto de línea (por ejemplo, "solo dos líneas en H1"), asegúrate de ajustar de forma coherente el ancho máximo del contenedor (`max-width`), el tamaño tipográfico (`font-size` / `clamp`), los saltos explícitos (`<br>` si aplica) o la concisión del texto, y comprueba que ninguna regla CSS posterior o media query lo sobrescriba cuando carguen las fuentes externas.',
    ...(webSearchEnabled
      ? [
          '11. BÚSQUEDA WEB (Google Search): Tienes acceso a búsqueda web en vivo mediante `googleSearch`. Úsala cuando el usuario pida buscar datos recientes, documentación, librerías, referencias de diseño, URLs de imágenes HTTPS verificadas o tendencias actuales. Si insertas recursos externos en el diff, usa únicamente URLs `https://` reales y seguras (nunca `http://` ni enlaces inventados).',
        ]
      : []),
  ].join('\n');

  const historyBlock =
    options.conversationHistory.length > 0
      ? options.conversationHistory
          .slice(-8)
          .map(
            (turn) =>
              `- [${turn.role === 'user' ? 'Usuario' : 'Agente'} | ${turn.targetVersion}]: ${turn.content}`,
          )          .join('\n')
      : '(sin historial previo relevante)';

  const referenceBlock =
    referenceImages.length > 0
      ? `Imágenes de referencia adjuntas (${referenceImages.length}): ${referenceImages
          .map((img, idx) => `#${idx + 1} ${img.name} (${img.mimeType})`)
          .join(', ')}. Úsalas como referencia visual directa junto a la instrucción.`
      : '';

  const variantsBlock = options.variants
    .map((variant) => {
      const filesText =
        variant.files.length > 0
          ? variant.files
              .map((file) => {
                const numbered = file.content
                  .replace(/\r\n/g, '\n')
                  .split('\n')
                  .map((line, idx) => `${idx + 1}: ${line}`)
                  .join('\n');
                return `### Archivo: ${file.path} (tipo: ${file.type})\n\`\`\`\n${numbered}\n\`\`\``;
              })
              .join('\n\n')
          : '(variante en blanco: 0 archivos todavía. Crea los archivos desde cero usando "--- /dev/null" y "+++ b/<ruta>", empezando por "+++ b/index.html")';
      return `## Variante Diseño ${variant.versionId} (entryFile: ${variant.entryFile})\n${filesText}`;
    })
    .join('\n\n---\n\n');

  const userPrompt = [
    `Objetivo solicitado: ${
      options.targetVersion === 'both'
        ? 'Diseño A y Diseño B (confirmado por el usuario)'
        : `Diseño ${options.targetVersion}`
    }`,
    `Instrucción del usuario: ${options.instruction}`,
    ...(referenceBlock ? ['', referenceBlock] : []),
    '',
    'Historial reciente:',
    historyBlock,
    '',
    'Archivos actuales del proyecto (las líneas están numeradas como referencia, NO incluyas los números de línea dentro del Unified Diff):',
    variantsBlock,
  ].join('\n');

  return { systemInstruction, userPrompt };
}

export async function validateConfiguredModels(options?: {
  aiClientOverride?: GeminiClientLike;
  nowMs?: number;
  bypassCache?: boolean;
}): Promise<ModelValidationReport> {
  const cfg = getServerAiConfig();
  const nowMs = options?.nowMs ?? Date.now();
  const checkedAt = new Date(nowMs).toISOString();

  if (cfg.misconfiguredModelVars.length > 0) {
    return {
      keyConfigured: Boolean(cfg.geminiApiKey),
      allModelsAvailable: false,
      primaryAvailable: false,
      checkedAt,
      results: cfg.misconfiguredModelVars.map((varName) => ({
        model: varName,
        available: false,
        error:
          'Contiene un valor inválido o una clave en lugar de un nombre de modelo (ejemplo: gemini-4-hydrogen).',
      })),
      suggestedAlternatives: cfg.suggestedAlternativeModels,
      message: `Configuración inválida en Settings > Secrets (${cfg.misconfiguredModelVars.join(', ')}). Usa un nombre de modelo como gemini-4-hydrogen o gemini-3.1-flash-lite (o déjala vacía para usar el valor por defecto); la API key solo debe ir en GEMINI_API_KEY.`,
    };
  }

  if (!cfg.geminiApiKey && !options?.aiClientOverride) {
    return {
      keyConfigured: false,
      allModelsAvailable: false,
      primaryAvailable: false,
      checkedAt,
      results: cfg.configuredModels.map((model) => ({
        model,
        available: false,
        error: 'GEMINI_API_KEY no configurada en el entorno del servidor.',
      })),
      suggestedAlternatives: cfg.suggestedAlternativeModels,
      message:
        'GEMINI_API_KEY no está configurada en el servidor; no se puede validar acceso en vivo todavía.',
    };
  }

  const cacheKey = crypto
    .createHmac('sha256', cfg.processCredentialSalt)
    .update(`${cfg.geminiApiKey}:${cfg.configuredModels.join(',')}`)
    .digest('hex');

  if (
    !options?.bypassCache &&
    validationCache &&
    validationCache.key === cacheKey &&
    validationCache.entry.expiresAt > nowMs
  ) {
    return validationCache.entry.report;
  }

  const ai: GeminiClientLike =
    options?.aiClientOverride ?? (getAiClient() as unknown as GeminiClientLike);
  const results: ModelValidationItem[] = [];

  for (const model of cfg.configuredModels) {
    try {
      await ai.models.get({
        model,
        config: { abortSignal: AbortSignal.timeout(5_000) },
      });
      const thinkingConfig = getLowLatencyThinkingConfig(model);
      await invokeTrackedGenerateContent({
        ai,
        model,
        contents: 'Responde solo OK',
        config: {
          maxOutputTokens: 32,
          ...(thinkingConfig ? { thinkingConfig } : {}),
          abortSignal: AbortSignal.timeout(9_000),
        },
        estimatedInputTokens: 12,
        maxOutputTokens: 32,
        operationKind: 'validate',
        nowMs,
      });
      results.push({ model, available: true });
    } catch (err) {
      if (err instanceof PersistenceError) {
        throw err;
      }
      if (err instanceof GeminiBackendError && err.code === 'GLOBAL_QUOTA_EXCEEDED') {
        throw err;
      }
      const info = extractErrorInfo(err);
      results.push({
        model,
        available: false,
        statusCode: info.status,
        error: info.message,
      });
    }
  }
  const allModelsAvailable = results.every((r) => r.available);
  const primaryAvailable = results[0]?.available ?? false;
  const unavailableNames = results
    .filter((r) => !r.available)
    .map((r) => r.model);

  const message = allModelsAvailable
    ? `Todos los modelos configurados (${cfg.configuredModels.join(', ')}) respondieron correctamente.`
    : `Validación completada con incidencias en: ${unavailableNames.join(', ')}. Se requiere aprobación explícita para usar modelos alternativos (${cfg.suggestedAlternativeModels.join(', ')}) sin cambio silencioso.`;

  const report: ModelValidationReport = {
    keyConfigured: true,
    allModelsAvailable,
    primaryAvailable,
    checkedAt,
    results,
    suggestedAlternatives: cfg.suggestedAlternativeModels,
    message,
  };

  validationCache = {
    key: cacheKey,
    entry: {
      expiresAt: nowMs + VALIDATION_CACHE_TTL_MS,
      report,
    },
  };

  return report;
}


function extractGroundingInfo(resp: {
  candidates?: Array<{
    groundingMetadata?: {
      webSearchQueries?: unknown;
      groundingChunks?: Array<{
        web?: { uri?: unknown; title?: unknown };
      }>;
    };
  }>;
}): { webSources: WebSearchSource[]; webSearchQueries: string[] } {
  const metadata = resp.candidates?.[0]?.groundingMetadata;
  const rawChunks = Array.isArray(metadata?.groundingChunks)
    ? metadata.groundingChunks
    : [];
  const seenUrls = new Set<string>();
  const webSources: WebSearchSource[] = [];

  for (const chunk of rawChunks) {
    const uri = typeof chunk?.web?.uri === 'string' ? chunk.web.uri.trim() : '';
    if (!uri || !isSafeHttpUrl(uri) || seenUrls.has(uri)) {
      continue;
    }
    seenUrls.add(uri);
    let title =
      typeof chunk?.web?.title === 'string' ? chunk.web.title.trim() : '';
    if (!title) {
      try {
        title = new URL(uri).hostname;
      } catch {
        title = uri;
      }
    }
    webSources.push({
      title: title.slice(0, 120),
      url: uri,
    });
    if (webSources.length >= 8) {
      break;
    }
  }

  const rawQueries = Array.isArray(metadata?.webSearchQueries)
    ? metadata.webSearchQueries
    : [];
  const webSearchQueries = rawQueries
    .filter((q): q is string => typeof q === 'string' && q.trim().length > 0)
    .map((q) => q.trim().slice(0, 120))
    .slice(0, 5);

  return { webSources, webSearchQueries };
}

function isUnsupportedToolWithJsonError(err: unknown): boolean {
  const { status, message } = extractErrorInfo(err);
  if (status !== 400) {
    return false;
  }
  const lower = message.toLowerCase();
  return (
    lower.includes('response_mime_type') ||
    lower.includes('response_schema') ||
    lower.includes('structured output') ||
    lower.includes('controlled generation') ||
    lower.includes('tool') ||
    lower.includes('google_search') ||
    lower.includes('googlesearch') ||
    lower.includes('json')
  );
}

function verifyPatchesAgainstVariants(  patches: GeneratedPatchItem[],
  variants: VariantPromptInput[],
): string | null {
  const normWs = (line: string) => line.replace(/\s+/g, ' ').trim();

  for (const patchItem of patches) {
    const variant = variants.find((v) => v.versionId === patchItem.versionId);
    if (!variant) {
      return `La variante ${patchItem.versionId} no existe en la solicitud.`;
    }
    const fileMap = new Map(
      variant.files.map((f) => [
        f.path,
        f.content.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').split('\n'),
      ]),
    );

    const lines = patchItem.unifiedDiff
      .trim()
      .replace(/\r\n/g, '\n')
      .split('\n')
      .filter((l) => !/^\s*```(?:diff|patch)?\s*$/i.test(l));

    let idx = 0;
    let parsedFiles = 0;
    while (idx < lines.length) {
      const line = lines[idx];
      if (
        line === '' ||
        line.startsWith('diff --git ') ||
        line.startsWith('index ') ||
        line.startsWith('new file mode ') ||
        line.startsWith('deleted file mode ')
      ) {
        idx += 1;
        continue;
      }
      if (!line.startsWith('--- ')) {
        return `Cabecera "--- " faltante cerca de "${line}".`;
      }
      const oldTok = line.slice(4).trim().split('\t')[0].replace(/^(?:a|b)\//, '');
      idx += 1;
      if (idx >= lines.length || !lines[idx].startsWith('+++ ')) {
        return `Falta cabecera "+++ " tras "${line}".`;
      }
      const newTok = lines[idx].slice(4).trim().split('\t')[0].replace(/^(?:a|b)\//, '');
      idx += 1;

      const isCreate = oldTok === '/dev/null' || oldTok === 'dev/null';
      const isDelete = newTok === '/dev/null' || newTok === 'dev/null';
      const targetPath = isDelete ? oldTok : newTok;
      const sourceLines = fileMap.get(targetPath);

      if (!isCreate && !sourceLines) {
        return `El archivo "${targetPath}" no existe en Diseño ${variant.versionId}.`;
      }
      if (isCreate && sourceLines) {
        return `El archivo "${targetPath}" ya existe en Diseño ${variant.versionId}.`;
      }

      parsedFiles += 1;
      let fileHunks = 0;
      while (idx < lines.length) {
        const cur = lines[idx];
        if (cur.startsWith('diff --git ') || cur.startsWith('--- ')) {
          break;
        }
        const trimmedCur = cur.trim();
        if (!trimmedCur.startsWith('@@')) {
          if (cur === '' || cur.startsWith('\\ No newline')) {
            idx += 1;
            continue;
          }
          return `Falta cabecera @@ antes de "${cur}" en ${targetPath}.`;
        }
        fileHunks += 1;
        const header = trimmedCur;
        idx += 1;

        const expectedOld: string[] = [];
        while (idx < lines.length) {
          const hLine = lines[idx];
          if (hLine.startsWith('\\ No newline')) {
            idx += 1;
            continue;
          }
          const isNext =
            hLine.startsWith('diff --git ') ||
            (hLine.startsWith('--- ') &&
              idx + 1 < lines.length &&
              lines[idx + 1].startsWith('+++ '));
          if (hLine.trim().startsWith('@@') || isNext) {
            break;
          }
          if (hLine.startsWith('-')) {
            expectedOld.push(hLine.slice(1));
          } else if (hLine.startsWith(' ')) {
            expectedOld.push(hLine.slice(1));
          } else if (hLine === '') {
            expectedOld.push('');
          } else if (!hLine.startsWith('+')) {
            expectedOld.push(hLine);
          }
          idx += 1;
        }

        if (!isCreate && sourceLines && expectedOld.length > 0) {
          const needle = expectedOld.map(normWs).filter((l) => l.length > 0);
          if (needle.length > 0) {
            const hay = sourceLines.map(normWs).filter((l) => l.length > 0);
            let matched = false;
            for (let s = 0; s <= hay.length - needle.length; s += 1) {
              let ok = true;
              for (let k = 0; k < needle.length; k += 1) {
                if (hay[s + k] !== needle[k]) {
                  ok = false;
                  break;
                }
              }
              if (ok) {
                matched = true;
                break;
              }
            }
            if (!matched) {
              return `El hunk ${header} de "${targetPath}" no coincide con el archivo original.`;
            }
          }
        }
      }

      if (fileHunks === 0) {
        return `El archivo "${targetPath}" no tiene ningún hunk @@.`;
      }
    }

    if (parsedFiles === 0) {
      return `El parche de Diseño ${patchItem.versionId} está vacío.`;
    }
  }

  return null;
}

function buildMismatchExcerptHint(
  patches: GeneratedPatchItem[],
  variants: VariantPromptInput[],
): string {
  const excerpts: string[] = [];
  for (const patch of patches.slice(0, 2)) {
    const variant = variants.find((v) => v.versionId === patch.versionId);
    if (!variant) {
      continue;
    }
    const headerMatch = /^\s*---\s+(?:a\/)?([^\t\r\n]+)\s*$/m.exec(
      patch.unifiedDiff,
    );
    const nextMatch = /^\s*\+\+\+\s+(?:b\/)?([^\t\r\n]+)\s*$/m.exec(
      patch.unifiedDiff,
    );
    const targetPath = (
      nextMatch?.[1] && nextMatch[1] !== '/dev/null'
        ? nextMatch[1]
        : headerMatch?.[1] || patch.touchedPaths[0] || ''
    ).trim();
    const file = variant.files.find((f) => f.path === targetPath);
    if (!file) {
      if (variant.files.length === 0) {
        excerpts.push(
          `La variante ${variant.versionId} está en blanco (0 archivos). Para crear archivos nuevos desde cero DEBES usar "--- /dev/null" y "+++ b/<ruta>" (por ejemplo "+++ b/index.html") con todas las líneas nuevas prefijadas por "+".`,
        );
      }
      continue;
    }
    const hunkMatch = /@@\s*-(\d+)(?:,(\d+))?/m.exec(patch.unifiedDiff);
    const startLine = hunkMatch ? Math.max(1, Number(hunkMatch[1])) : 1;
    const count = hunkMatch?.[2] ? Math.max(6, Number(hunkMatch[2])) : 14;
    const lines = file.content.replace(/\r\n/g, '\n').split('\n');
    const from = Math.max(1, startLine - 6);
    const to = Math.min(lines.length, startLine + count + 8);
    const slice = lines
      .slice(from - 1, to)
      .map((line, idx) => `${from + idx}: ${line}`)
      .join('\n');
    excerpts.push(
      `Fragmento exacto de ${variant.versionId}:${file.path} (líneas ${from}-${to}):\n\`\`\`\n${slice}\n\`\`\``,
    );
  }
  return excerpts.join('\n\n');
}

export async function generateDesignDiffWithFailover(options: {
  instruction: string;
  targetVersion: 'A' | 'B' | 'both';
  variants: VariantPromptInput[];
  conversationHistory: ConversationTurnInput[];  referenceImages?: ReferenceImageInput[];
  webSearchEnabled?: boolean;
  aiClientOverride?: GeminiClientLike;
}): Promise<GeminiEditOutput> {
  const cfg = getServerAiConfig();
  if (cfg.misconfiguredModelVars.length > 0) {
    throw new GeminiBackendError(
      `Configuración de modelo inválida en Settings > Secrets (${cfg.misconfiguredModelVars.join(', ')}). Ese campo debe contener un nombre de modelo como "gemini-4-hydrogen" o "gemini-3.1-flash-lite" (o quedar vacío), nunca una API key. La clave solo debe ir en GEMINI_API_KEY.`,
      400,
      'MISCONFIGURED_MODEL_ENV',
      { misconfiguredModelVars: cfg.misconfiguredModelVars },
    );
  }
  const ai: GeminiClientLike =
    options.aiClientOverride ?? (getAiClient() as unknown as GeminiClientLike);
  const referenceImages = options.referenceImages ?? [];
  const webSearchEnabled = options.webSearchEnabled !== false;
  const shouldUseWebSearch =
    webSearchEnabled && instructionNeedsWebSearch(options.instruction);
  const { systemInstruction, userPrompt } = buildDesignAgentPrompt({
    ...options,
    webSearchEnabled: shouldUseWebSearch,
  });

  const estimatedInputTokens =
    estimateTextTokens(`${systemInstruction}\n${userPrompt}`) +
    referenceImages.length * 600;
  if (estimatedInputTokens > cfg.maxInputTokensPerRequest) {
    throw new GeminiBackendError(
      `La solicitud estimada (${estimatedInputTokens.toLocaleString('es-ES')} tokens) supera el máximo permitido de ${cfg.maxInputTokensPerRequest.toLocaleString('es-ES')} tokens de entrada.`,
      400,
      'INPUT_TOO_LARGE',
      { estimatedInputTokens, maxInputTokens: cfg.maxInputTokensPerRequest },
    );
  }

  const contents =
    referenceImages.length > 0
      ? {
          parts: [
            ...referenceImages.map((img) => ({
              inlineData: {
                mimeType: img.mimeType,
                data: img.data,
              },
            })),
            { text: userPrompt },
          ],
        }
      : userPrompt;

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      reply: {        type: Type.STRING,
        description:
          'Respuesta completa en español al usuario (explicación de los cambios o respuesta directa a su pregunta).',
      },
      summary: {
        type: Type.STRING,
        description: 'Resumen corto (<= 80 caracteres) para el checkpoint o consulta.',
      },
      patches: {
        type: Type.ARRAY,
        description:
          'Parches Unified Diff a aplicar. Déjalo como array vacío [] si el usuario solo hizo una pregunta sin pedir cambios en los archivos.',
        items: {
          type: Type.OBJECT,
          properties: {
            versionId: {
              type: Type.STRING,
              description: 'Variante afectada: A o B.',
            },
            diffLines: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description:
                'Líneas del Unified Diff (una línea real del archivo por elemento): --- a/<ruta>, +++ b/<ruta>, @@ -inicio,cant +inicio,cant @@, 2-3 líneas de contexto con un espacio inicial exacto, -eliminadas y +añadidas.',
            },
            touchedPaths: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: ['versionId', 'diffLines', 'touchedPaths'],
        },
      },
    },
    required: ['reply', 'summary', 'patches'],
  };

  const attemptedModels: string[] = [];
  const attemptErrors: Array<{ model: string; status?: number; error: string }> = [];
  let lastTransientError: unknown = null;
  const totalBudgetMs =
    referenceImages.length > 0 || shouldUseWebSearch ? 30_000 : 28_000;
  const deadlineAt = Date.now() + totalBudgetMs;

  const modelQueue = [...cfg.configuredModels];
  let didTransientBackoff = false;

  for (let qIdx = 0; qIdx < modelQueue.length; qIdx += 1) {
    const i = qIdx % cfg.configuredModels.length;
    const model = modelQueue[qIdx];
    const remainingBeforeAttempt = deadlineAt - Date.now();
    if (remainingBeforeAttempt < 2_500) {
      break;
    }
    if (!attemptedModels.includes(model)) {
      attemptedModels.push(model);
    }

    try {
      const shouldCountTokens =
        i === 0 &&
        (referenceImages.length > 0 ||
          estimatedInputTokens > cfg.maxInputTokensPerRequest * 0.65);
      if (shouldCountTokens) {
        try {
          const counted = await ai.models.countTokens({
            model,
            contents,
            config: {
              abortSignal: AbortSignal.timeout(
                Math.min(3_500, Math.max(1_000, deadlineAt - Date.now() - 4_000)),
              ),
            },
          });
          if (
            typeof counted.totalTokens === 'number' &&
            counted.totalTokens > cfg.maxInputTokensPerRequest
          ) {
            throw new GeminiBackendError(
              `La entrada (${counted.totalTokens.toLocaleString('es-ES')} tokens) excede el máximo de ${cfg.maxInputTokensPerRequest.toLocaleString('es-ES')} tokens.`,
              400,
              'INPUT_TOO_LARGE',
              {
                inputTokens: counted.totalTokens,
                maxInputTokens: cfg.maxInputTokensPerRequest,
              },
            );
          }
        } catch (countErr) {
          if (countErr instanceof GeminiBackendError) {
            throw countErr;
          }
          // Si countTokens falla por modelo 404/transitorio, dejar que generateContent evalúe el error exacto
        }
      }

      const parseModelResponse = (text: string) => {
        const obj = JSON.parse(text) as {
          reply?: unknown;
          summary?: unknown;
          patches?: unknown;
        };
        const patchesRaw = Array.isArray(obj.patches) ? obj.patches : [];
        const extracted: GeneratedPatchItem[] = [];
        for (const item of patchesRaw) {
          if (!item || typeof item !== 'object') {
            continue;
          }
          const rec = item as Record<string, unknown>;
          const ver =
            rec.versionId === 'A' || rec.versionId === 'B'
              ? rec.versionId
              : null;
          const diffLinesArr = Array.isArray(rec.diffLines)
            ? rec.diffLines.filter((l): l is string => typeof l === 'string')
            : null;
          const rawDiffText =
            diffLinesArr && diffLinesArr.length > 0
              ? diffLinesArr.join('\n')
              : typeof rec.unifiedDiff === 'string'
                ? rec.unifiedDiff
                : '';
          const diffText = rawDiffText
            ? normalizeUnifiedDiffHunkCounts(rawDiffText)
            : '';
          const touched = Array.isArray(rec.touchedPaths)
            ? rec.touchedPaths.filter((p): p is string => typeof p === 'string')
            : [];
          if (ver && diffText.trim()) {
            extracted.push({
              versionId: ver,
              unifiedDiff: diffText,
              touchedPaths: touched,
            });
          }
        }
        return { obj, extracted };
      };

      const estimatePromptTokens = (promptContents: typeof contents): number => {
        if (typeof promptContents === 'string') {
          return estimateTextTokens(`${systemInstruction}\n${promptContents}`);
        }
        return estimatedInputTokens;
      };

      const callGenerate = async (
        promptContents: typeof contents,
        timeoutMs: number,
        useSearchTool: boolean,
      ) => {
        const thinkingConfig = getLowLatencyThinkingConfig(model);
        const resp = await invokeTrackedGenerateContent({
          ai,
          model,
          contents: promptContents,
          config: {
            abortSignal: AbortSignal.timeout(timeoutMs),
            systemInstruction,
            maxOutputTokens: cfg.maxOutputTokensPerRequest,
            ...(thinkingConfig ? { thinkingConfig } : {}),
            ...(useSearchTool ? { tools: [{ googleSearch: {} }] } : {}),
            responseMimeType: 'application/json',
            responseSchema,
          },
          estimatedInputTokens: estimatePromptTokens(promptContents),
          maxOutputTokens: cfg.maxOutputTokensPerRequest,
          operationKind: 'edit',
        });
        const text = (resp.text ?? '').trim();
        if (!text) {
          throw new GeminiBackendError(
            `El modelo ${model} devolvió una respuesta vacía.`,
            502,
            'EMPTY_MODEL_RESPONSE',
          );
        }
        const grounding = extractGroundingInfo(resp);
        try {
          return { resp, text, grounding, ...parseModelResponse(text) };
        } catch {
          throw new GeminiBackendError(
            `El modelo ${model} no devolvió un JSON estructurado válido.`,
            502,
            'INVALID_MODEL_JSON',
          );
        }
      };

      const callGroundedSearchStep = async (timeoutMs: number) => {
        const thinkingConfig = getLowLatencyThinkingConfig(model);
        const searchSystem = [
          systemInstruction,
          '',
          'INSTRUCCIÓN ADICIONAL DE SALIDA:',
          'Responde directamente en español con texto claro (sin JSON). Usa `googleSearch` cuando necesites información actualizada de la web.',
          'Al final, en una última línea separada, escribe exactamente `[[REQUIERE_DIFF: SI]]` si el usuario pidió modificar el código HTML/CSS/JS del proyecto, o `[[REQUIERE_DIFF: NO]]` si solo preguntó o pidió buscar información.',
        ].join('\n');

        const searchMaxOut = Math.min(4_000, cfg.maxOutputTokensPerRequest);
        const resp = await invokeTrackedGenerateContent({
          ai,
          model,
          contents,
          config: {
            abortSignal: AbortSignal.timeout(timeoutMs),
            systemInstruction: searchSystem,
            maxOutputTokens: searchMaxOut,
            ...(thinkingConfig ? { thinkingConfig } : {}),
            tools: [{ googleSearch: {} }],
          },
          estimatedInputTokens,
          maxOutputTokens: searchMaxOut,
          operationKind: 'edit',
        });
        const rawText = (resp.text ?? '').trim();
        if (!rawText) {
          throw new GeminiBackendError(
            `El modelo ${model} devolvió una respuesta vacía durante la búsqueda web.`,
            502,
            'EMPTY_MODEL_RESPONSE',
          );
        }
        const requiresDiff = /\[\[REQUIERE_DIFF:\s*SI\]\]/i.test(rawText);
        const cleanReply = rawText
          .replace(/\[\[REQUIERE_DIFF:\s*(?:SI|NO)\]\]/gi, '')
          .trim();
        return {
          resp,
          cleanReply,
          requiresDiff,
          grounding: extractGroundingInfo(resp),
        };
      };

      const modelsLeftAfterThis = Math.max(0, cfg.configuredModels.length - 1 - i);
      const remainingMs = deadlineAt - Date.now();
      const attemptTimeoutMs = shouldUseWebSearch
        ? modelsLeftAfterThis > 0
          ? Math.max(4_000, Math.min(8_000, remainingMs - 10_000))
          : Math.max(4_000, Math.min(10_000, remainingMs - 4_000))
        : modelsLeftAfterThis > 0
          ? Math.max(
              4_000,
              Math.min(
                modelsLeftAfterThis >= 2 ? 9_000 : 10_000,
                Math.floor(remainingMs / (modelsLeftAfterThis + 1)) + 1_500,
              ),            )
          : Math.max(4_000, remainingMs - 500);
      let extraInputTokens = 0;
      let extraOutputTokens = 0;
      let extraTotalTokens = 0;
      let inheritedGrounding: {
        webSources: WebSearchSource[];
        webSearchQueries: string[];
      } = { webSources: [], webSearchQueries: [] };

      let generation: Awaited<ReturnType<typeof callGenerate>>;
      try {
        generation = await callGenerate(
          contents,
          attemptTimeoutMs,
          shouldUseWebSearch,
        );
      } catch (genErr) {
        if (shouldUseWebSearch && isUnsupportedToolWithJsonError(genErr)) {
          const searchBudgetMs = Math.max(
            4_500,
            Math.min(10_000, deadlineAt - Date.now() - 4_500),
          );
          const groundedStep = await callGroundedSearchStep(searchBudgetMs);
          inheritedGrounding = groundedStep.grounding;

          if (!groundedStep.requiresDiff) {
            const gUsage = groundedStep.resp.usageMetadata;
            const inTok =
              typeof gUsage?.promptTokenCount === 'number'
                ? gUsage.promptTokenCount
                : estimatedInputTokens;
            const outTok =
              typeof gUsage?.candidatesTokenCount === 'number'
                ? gUsage.candidatesTokenCount
                : estimateTextTokens(groundedStep.cleanReply);
            const totTok =
              typeof gUsage?.totalTokenCount === 'number'
                ? gUsage.totalTokenCount
                : inTok + outTok;

            return {
              modelUsed: model,
              attemptedModels,
              failoverUsed: attemptedModels.length > 1,
              reply: groundedStep.cleanReply,
              summary:
                inheritedGrounding.webSources.length > 0
                  ? 'Búsqueda web'
                  : 'Consulta informativa',
              patches: [],
              webSources: inheritedGrounding.webSources,
              webSearchQueries: inheritedGrounding.webSearchQueries,
              inputTokens: inTok,
              outputTokens: outTok,
              totalTokens: totTok,
            };
          }

          const gUsage = groundedStep.resp.usageMetadata;
          extraInputTokens += gUsage?.promptTokenCount ?? 0;
          extraOutputTokens += gUsage?.candidatesTokenCount ?? 0;
          extraTotalTokens += gUsage?.totalTokenCount ?? 0;

          const groundedSourcesText =
            inheritedGrounding.webSources.length > 0
              ? `\nFuentes web verificadas:\n${inheritedGrounding.webSources
                  .map((s) => `- ${s.title}: ${s.url}`)
                  .join('\n')}`
              : '';
          const groundedPrompt = `${userPrompt}\n\nRESULTADOS DE BÚSQUEDA WEB RECIENTE:\n${groundedStep.cleanReply}${groundedSourcesText}\n\nUsa esta información verificada para generar el Unified Diff solicitado.`;
          const groundedContents =
            referenceImages.length > 0
              ? {
                  parts: [
                    ...referenceImages.map((img) => ({
                      inlineData: {
                        mimeType: img.mimeType,
                        data: img.data,
                      },
                    })),
                    { text: groundedPrompt },
                  ],
                }
              : groundedPrompt;

          const remainingAfterSearchMs = Math.max(
            4_500,
            deadlineAt - Date.now() - 500,
          );
          generation = await callGenerate(
            groundedContents,
            remainingAfterSearchMs,
            false,
          );
        } else {
          throw genErr;
        }
      }

      const initialReply =
        typeof generation.obj.reply === 'string'
          ? generation.obj.reply.trim()
          : '';
      if (generation.extracted.length === 0 && !initialReply) {
        throw new GeminiBackendError(
          `El modelo ${model} no generó respuesta ni ningún bloque Unified Diff aplicable.`,
          502,
          'EMPTY_UNIFIED_DIFF',
        );
      }

      if (generation.extracted.length > 0) {
        const mismatchReason = verifyPatchesAgainstVariants(
          generation.extracted,
          options.variants,
        );
        const remainingForRepairMs = deadlineAt - Date.now();
        if (mismatchReason && remainingForRepairMs >= 3_500) {
          const excerptHint = buildMismatchExcerptHint(
            generation.extracted,
            options.variants,
          );
          const repairPrompt = `${userPrompt}\n\nCORRECCIÓN OBLIGATORIA: Tu propuesta anterior falló al aplicarse sobre el archivo original por este motivo: ${mismatchReason}\n${excerptHint ? `\n${excerptHint}\n` : ''}\nRegenera el JSON completo copiando carácter por carácter (sin abreviar atributos ni unir o dividir líneas) las líneas de contexto (" ") y eliminación ("-") del fragmento exacto mostrado arriba.`;
          const repairContents =
            referenceImages.length > 0
              ? {
                  parts: [
                    ...referenceImages.map((img) => ({
                      inlineData: {
                        mimeType: img.mimeType,
                        data: img.data,
                      },
                    })),
                    { text: repairPrompt },
                  ],
                }
              : repairPrompt;
          try {
            const repaired = await callGenerate(
              repairContents,
              Math.max(3_000, remainingForRepairMs - 500),
              false,
            );
            if (
              repaired.extracted.length > 0 &&
              !verifyPatchesAgainstVariants(repaired.extracted, options.variants)
            ) {
              extraInputTokens += generation.resp.usageMetadata?.promptTokenCount ?? 0;
              extraOutputTokens += generation.resp.usageMetadata?.candidatesTokenCount ?? 0;
              extraTotalTokens += generation.resp.usageMetadata?.totalTokenCount ?? 0;
              generation = repaired;
            }
          } catch (repairErr) {
            if (
              repairErr instanceof PersistenceError ||
              (repairErr instanceof GeminiBackendError &&
                repairErr.code === 'GLOBAL_QUOTA_EXCEEDED')
            ) {
              throw repairErr;
            }
            // Si falla el reintento de reparación, conservar el diff original para revisión del usuario
          }
        }
      }

      const parsed = generation.obj;
      const patches = generation.extracted;
      const usage = generation.resp.usageMetadata;
      const inputTokens =
        (typeof usage?.promptTokenCount === 'number'
          ? usage.promptTokenCount
          : estimatedInputTokens) + extraInputTokens;
      const outputTokens =
        (typeof usage?.candidatesTokenCount === 'number'
          ? usage.candidatesTokenCount
          : estimateTextTokens(generation.text)) + extraOutputTokens;
      const totalTokens =
        (typeof usage?.totalTokenCount === 'number'
          ? usage.totalTokenCount
          : (typeof usage?.promptTokenCount === 'number' ? usage.promptTokenCount : estimatedInputTokens) +
            (typeof usage?.candidatesTokenCount === 'number' ? usage.candidatesTokenCount : estimateTextTokens(generation.text))) +
        extraTotalTokens;

      const finalSources =
        generation.grounding.webSources.length > 0
          ? generation.grounding.webSources
          : inheritedGrounding.webSources;
      const finalQueries =
        generation.grounding.webSearchQueries.length > 0
          ? generation.grounding.webSearchQueries
          : inheritedGrounding.webSearchQueries;

      return {
        modelUsed: model,
        attemptedModels,
        failoverUsed: attemptedModels.length > 1,
        reply:
          typeof parsed.reply === 'string' && parsed.reply.trim()
            ? parsed.reply.trim()
            : 'Propuesta de diseño generada en formato Unified Diff.',
        summary:
          typeof parsed.summary === 'string' && parsed.summary.trim()
            ? parsed.summary.trim().slice(0, 120)
            : 'Edición sugerida por Agente IA',
        patches,
        webSources: finalSources,
        webSearchQueries: finalQueries,
        inputTokens,
        outputTokens,
        totalTokens,
      };
    } catch (err) {
      if (err instanceof PersistenceError) {
        throw err;
      }
      if (err instanceof GeminiBackendError) {
        if (err.code === 'GLOBAL_QUOTA_EXCEEDED') {
          throw err;
        }
        throw err;
      }
      if (isModelNotFoundOrUnsupported(err)) {
        const info = extractErrorInfo(err);
        throw new GeminiBackendError(
          `El modelo configurado "${model}" no está disponible en Gemini API (${info.message}). No se realizó sustitución silenciosa; puedes configurar modelos alternativos compatibles (${cfg.suggestedAlternativeModels.join(', ')}).`,
          502,
          'MODEL_UNAVAILABLE',
          {
            failedModel: model,
            attemptedModels,
            suggestedAlternatives: cfg.suggestedAlternativeModels,
          },
        );
      }
      if (isTransientUpstreamError(err)) {
        const info = extractErrorInfo(err);
        attemptErrors.push({ model, status: info.status, error: info.message });
        lastTransientError = err;
        const atEndOfFirstPass = qIdx === modelQueue.length - 1;
        if (
          atEndOfFirstPass &&
          !didTransientBackoff &&
          deadlineAt - Date.now() >= 7_000
        ) {
          didTransientBackoff = true;
          await new Promise<void>((resolve) => {
            setTimeout(resolve, 1_200);
          });
          modelQueue.push(...cfg.configuredModels);
        }
        continue;      }

      const info = extractErrorInfo(err);
      throw new GeminiBackendError(
        `Error al consultar Gemini (${model}): ${info.message}`,
        info.status && info.status >= 400 && info.status < 600
          ? info.status
          : 502,
        'GEMINI_REQUEST_FAILED',
        { model, attemptedModels, attemptErrors },
      );
    }
  }

  if (shouldUseWebSearch && deadlineAt - Date.now() >= 4_500) {
    try {
      const serverSearch = await performServerWebSearch(options.instruction);
      if (
        serverSearch.snippets.length > 0 ||
        serverSearch.webSources.length > 0
      ) {
        const snippetsBlock =
          serverSearch.snippets.length > 0
            ? serverSearch.snippets.join('\n')
            : '(sin extractos extensos; usa las fuentes verificadas adjuntas)';
        const sourcesBlock =
          serverSearch.webSources.length > 0
            ? serverSearch.webSources
                .map((s) => `- ${s.title}: ${s.url}`)
                .join('\n')
            : '(sin URLs adicionales)';
        const groundedPrompt = `${userPrompt}\n\nRESULTADOS DE BÚSQUEDA WEB EN VIVO (consulta: "${serverSearch.query}"):\n${snippetsBlock}\n\nFUENTES WEB VERIFICADAS:\n${sourcesBlock}\n\nUsa estos resultados reales y recientes para responder con precisión en \`reply\`. Si el usuario no pidió editar archivos, deja \`patches: []\`.`;
        const groundedContents =
          referenceImages.length > 0
            ? {
                parts: [
                  ...referenceImages.map((img) => ({
                    inlineData: {
                      mimeType: img.mimeType,
                      data: img.data,
                    },
                  })),
                  { text: groundedPrompt },
                ],
              }
            : groundedPrompt;
        for (const fallbackModel of cfg.configuredModels) {
          const remMs = deadlineAt - Date.now();
          if (remMs < 2_500) {
            break;
          }
          try {
            const thinkingConfig = getLowLatencyThinkingConfig(fallbackModel);
            const resp = await invokeTrackedGenerateContent({
              ai,
              model: fallbackModel,
              contents: groundedContents,
              config: {
                abortSignal: AbortSignal.timeout(Math.min(8_000, remMs - 400)),
                systemInstruction,
                maxOutputTokens: cfg.maxOutputTokensPerRequest,
                ...(thinkingConfig ? { thinkingConfig } : {}),
                responseMimeType: 'application/json',
                responseSchema,
              },
              estimatedInputTokens:
                estimateTextTokens(`${systemInstruction}\n${groundedPrompt}`) +
                referenceImages.length * 600,
              maxOutputTokens: cfg.maxOutputTokensPerRequest,
              operationKind: 'edit',
            });
            const text = (resp.text ?? '').trim();
            if (!text) {
              continue;
            }
            const parsed = JSON.parse(text) as {
              reply?: unknown;
              summary?: unknown;
              patches?: unknown;
            };
            const patchesRaw = Array.isArray(parsed.patches)
              ? parsed.patches
              : [];
            const patches: GeneratedPatchItem[] = [];
            for (const item of patchesRaw) {
              if (!item || typeof item !== 'object') {
                continue;
              }
              const rec = item as Record<string, unknown>;
              const ver =
                rec.versionId === 'A' || rec.versionId === 'B'
                  ? rec.versionId
                  : null;
              const diffLinesArr = Array.isArray(rec.diffLines)
                ? rec.diffLines.filter((l): l is string => typeof l === 'string')
                : null;
              const rawDiffText =
                diffLinesArr && diffLinesArr.length > 0
                  ? diffLinesArr.join('\n')
                  : typeof rec.unifiedDiff === 'string'
                    ? rec.unifiedDiff
                    : '';
              // Mantener la misma normalización que la ruta principal de Gemini.
              const diffText = rawDiffText
                ? normalizeUnifiedDiffHunkCounts(rawDiffText)
                : '';
              const touched = Array.isArray(rec.touchedPaths)
                ? rec.touchedPaths.filter(
                    (p): p is string => typeof p === 'string',
                  )
                : [];
              if (ver && diffText.trim()) {
                patches.push({
                  versionId: ver,
                  unifiedDiff: diffText,
                  touchedPaths: touched,
                });
              }
            }

            const usage = resp.usageMetadata;
            const inTok =
              typeof usage?.promptTokenCount === 'number'
                ? usage.promptTokenCount
                : estimateTextTokens(groundedPrompt);
            const outTok =
              typeof usage?.candidatesTokenCount === 'number'
                ? usage.candidatesTokenCount
                : estimateTextTokens(text);
            const totTok =
              typeof usage?.totalTokenCount === 'number'
                ? usage.totalTokenCount
                : inTok + outTok;

            return {
              modelUsed: fallbackModel,
              attemptedModels: Array.from(
                new Set([...attemptedModels, fallbackModel]),
              ),
              failoverUsed: true,
              reply:
                typeof parsed.reply === 'string' && parsed.reply.trim()
                  ? parsed.reply.trim()
                  : 'Información obtenida desde búsqueda web en vivo.',
              summary:
                typeof parsed.summary === 'string' && parsed.summary.trim()
                  ? parsed.summary.trim().slice(0, 120)
                  : 'Búsqueda web',
              patches,
              webSources: serverSearch.webSources,
              webSearchQueries: [serverSearch.query],
              inputTokens: inTok,
              outputTokens: outTok,
              totalTokens: totTok,
            };
          } catch (fbErr) {
            if (
              fbErr instanceof PersistenceError ||
              (fbErr instanceof GeminiBackendError &&
                fbErr.code === 'GLOBAL_QUOTA_EXCEEDED')
            ) {
              throw fbErr;
            }
            // Continuar con el siguiente modelo configurado si este falló
          }
        }
      }
    } catch (searchFallbackErr) {
      if (
        searchFallbackErr instanceof PersistenceError ||
        (searchFallbackErr instanceof GeminiBackendError &&
          searchFallbackErr.code === 'GLOBAL_QUOTA_EXCEEDED')
      ) {
        throw searchFallbackErr;
      }
      // Si la búsqueda web alternativa tampoco logra responder, reportar el error original
    }
  }

  const lastInfo = extractErrorInfo(lastTransientError);
  const isHighDemand =
    lastInfo.status === 503 ||
    lastInfo.message.toLowerCase().includes('high demand') ||
    lastInfo.message.toLowerCase().includes('unavailable');
  const friendlyMessage = isHighDemand
    ? `Los modelos Gemini configurados (${attemptedModels.join(', ')}) están experimentando alta demanda temporal en Google AI (503). Espera unos segundos e inténtalo de nuevo.`
    : `Todos los modelos configurados (${attemptedModels.join(', ')}) devolvieron un error temporal: ${lastInfo.message}`;

  throw new GeminiBackendError(
    friendlyMessage,
    503,
    'ALL_MODELS_TRANSIENT_FAILURE',
    {
      attemptedModels,
      attemptErrors,
      upstreamStatus: lastInfo.status ?? 503,
    },
  );
}