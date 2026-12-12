import type {
  AITargetVersion,
  ProjectSourceKind,
  SupportedReferenceImageMime,
  VersionBChatMessage,
  VersionId,
  WebSearchSource,
} from '../../version-b/types';

let authCsrfToken: string | null = null;

export function setAiAuthCsrfToken(token: string | null): void {
  authCsrfToken = token;
}

function getAuthHeaders(): Record<string, string> {
  return authCsrfToken ? { 'X-CSRF-Token': authCsrfToken } : {};
}

export interface AiQuotaStatus {
  utcDate: string;
  usedTokens: number;
  dailyLimit: number;
  usageRatio: number;
  usagePercent: number;
  warning80Reached: boolean;
  blocked100Reached: boolean;
}

export interface AiBackendStatusResponse {
  keyConfigured: boolean;
  configuredModels: string[];
  suggestedAlternatives: string[];
  quota: AiQuotaStatus;
  limits: {
    ratePerMinutePerIp: number;
    ratePerDayPerIp: number;
    maxInputTokens: number;
    maxOutputTokens: number;
    dailyTokenQuota: number;
    warningThresholdRatio: number;
  };
}

export interface ModelValidationResult {
  keyConfigured: boolean;
  allModelsAvailable: boolean;
  primaryAvailable: boolean;
  checkedAt: string;
  results: Array<{
    model: string;
    available: boolean;
    statusCode?: number;
    error?: string;
  }>;
  suggestedAlternatives: string[];
  message: string;
}

export interface AiEditVariantPayload {
  versionId: VersionId;
  entryFile: string;
  files: Array<{
    path: string;
    type: string;
    content: string;
  }>;
}

export interface AiReferenceImagePayload {
  name: string;
  mimeType: SupportedReferenceImageMime;
  data: string;
}

export interface AiEditRequestPayload {
  requestId: string;
  instruction: string;
  targetVersion: AITargetVersion;
  bothConfirmed: boolean;
  sourceKind: ProjectSourceKind;
  variants: AiEditVariantPayload[];
  referenceImages?: AiReferenceImagePayload[];
  webSearchEnabled?: boolean;
  conversationHistory: Array<
    Pick<VersionBChatMessage, 'role' | 'targetVersion' | 'content'>
  >;
}

export interface AiEditResponsePayload {
  requestId: string;
  modelUsed: string;
  failoverUsed: boolean;
  attemptedModels: string[];
  reply: string;
  summary: string;
  patches: Array<{
    versionId: VersionId;
    unifiedDiff: string;
    touchedPaths: string[];
  }>;
  webSources?: WebSearchSource[];
  webSearchQueries?: string[];
  sentFiles: string[];
  referenceImageCount?: number;
  usage: {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
  };
  quota: AiQuotaStatus;
  deduplicated?: boolean;
}

export class AiApiClientError extends Error {
  status: number;
  code: string;
  retryAfterSeconds?: number;
  quota?: AiQuotaStatus;
  details?: Record<string, unknown>;

  constructor(
    message: string,
    status: number,
    code: string,
    extra?: {
      retryAfterSeconds?: number;
      quota?: AiQuotaStatus;
      details?: Record<string, unknown>;
    },
  ) {
    super(message);
    this.name = 'AiApiClientError';
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = extra?.retryAfterSeconds;
    this.quota = extra?.quota;
    this.details = extra?.details;
  }
}

export function createClientRequestId(): string {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.randomUUID === 'function'
  ) {
    return `req-${crypto.randomUUID()}`;
  }
  return `req-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function extractSafeHtmlTitle(rawHtml: string): string {
  const match = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(rawHtml);
  if (!match) {
    return '';
  }
  return match[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);
}

function isStartingServerHtml(rawHtml: string, htmlTitle: string): boolean {
  const combined = `${htmlTitle}\n${rawHtml.slice(0, 1500)}`.toLowerCase();
  return (
    combined.includes('starting server') ||
    combined.includes('starting the server') ||
    combined.includes('server is starting')
  );
}

async function sleepMs(ms: number): Promise<void> {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function waitForBackendReady(maxWaitMs = 22_000): Promise<boolean> {
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    try {
      const probeRes = await fetch('/api/ai/status', {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
        signal:
          typeof AbortSignal !== 'undefined' &&
          typeof AbortSignal.timeout === 'function'
            ? AbortSignal.timeout(5_000)
            : undefined,
      });
      const probeText = await probeRes.text();
      if (probeText.trim().startsWith('{')) {
        const parsed = JSON.parse(probeText) as Record<string, unknown>;
        if ('keyConfigured' in parsed) {
          return true;
        }
      }
    } catch {
      // Seguir intentando hasta agotar la ventana de arranque
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      break;
    }
    await sleepMs(Math.min(2_000, remaining));
  }
  return false;
}

async function parseJsonResponseSafely(
  res: Response,
  fallbackLabel: string,
): Promise<Record<string, unknown>> {
  const rawText = await res.text();
  if (!rawText.trim()) {
    throw new AiApiClientError(
      res.status === 502 || res.status === 504 || res.status === 408
        ? `El servidor agotó el tiempo de espera (HTTP ${res.status}) al consultar Gemini. Intenta de nuevo.`
        : `${fallbackLabel} (respuesta vacía, HTTP ${res.status}).`,
      res.status,
      res.status === 502 || res.status === 504 || res.status === 408
        ? 'UPSTREAM_TIMEOUT'
        : 'EMPTY_SERVER_RESPONSE',
    );
  }
  try {
    const parsed = JSON.parse(rawText) as unknown;
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    const isGatewayError =
      res.status === 408 ||
      res.status === 502 ||
      res.status === 503 ||
      res.status === 504;
    if (isGatewayError) {
      throw new AiApiClientError(
        `El servidor o proxy intermedio devolvió HTTP ${res.status} (tiempo de espera agotado o servicio temporalmente sobrecargado). Espera unos segundos e inténtalo de nuevo.`,
        res.status,
        'UPSTREAM_GATEWAY_ERROR',
      );
    }

    const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
    const isHtml =
      contentType.includes('text/html') || rawText.trimStart().startsWith('<');
    if (isHtml) {
      const htmlTitle = extractSafeHtmlTitle(rawText);
      const isWarmup = isStartingServerHtml(rawText, htmlTitle);
      if (isWarmup) {
        throw new AiApiClientError(
          'El servidor de vista previa aún está arrancando («Starting Server...»). Espera unos segundos o recarga la pestaña si no responde.',
          res.status,
          'STARTING_SERVER_WARMUP',
        );
      }
      const titleSuffix = htmlTitle ? `: «${htmlTitle}»` : '';
      const redirectHint = res.redirected ? ', sesión redirigida' : '';
      throw new AiApiClientError(
        `El proxy de la vista previa devolvió una página HTML en lugar de JSON (HTTP ${res.status}${redirectHint}${titleSuffix}). Suele ocurrir cuando caduca la sesión tras una pausa o reinicio; recarga la pestaña completa del navegador e inténtalo de nuevo.`,
        res.status,
        'HTML_PROXY_RESPONSE',
      );
    }

    throw new AiApiClientError(
      `${fallbackLabel} (HTTP ${res.status}).`,
      res.status,
      'INVALID_SERVER_JSON',
    );
  }
}

export async function fetchAiBackendStatus(): Promise<AiBackendStatusResponse> {
  const res = await fetch('/api/ai/status', {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { Accept: 'application/json' },
  });
  const data = await parseJsonResponseSafely(
    res,
    'No se pudo leer el estado del servidor de IA',
  );
  if (!res.ok) {
    throw new AiApiClientError(
      typeof data.error === 'string'
        ? data.error
        : 'No se pudo consultar el estado del backend de IA.',
      res.status,
      typeof data.code === 'string' ? data.code : 'STATUS_FETCH_FAILED',
    );
  }
  return data as unknown as AiBackendStatusResponse;
}

export async function validateAiModelsAvailability(): Promise<ModelValidationResult> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const res = await fetch('/api/ai/models/validate', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { Accept: 'application/json', ...getAuthHeaders() },
    });
    try {
      const data = await parseJsonResponseSafely(
        res,
        'No se pudieron validar los modelos Gemini en el servidor',
      );
      if (!res.ok) {
        throw new AiApiClientError(
          typeof data.error === 'string'
            ? data.error
            : 'No se pudieron validar los modelos Gemini en el servidor.',
          res.status,
          typeof data.code === 'string' ? data.code : 'MODEL_VALIDATION_FAILED',
        );
      }
      return data as unknown as ModelValidationResult;
    } catch (err) {
      if (
        attempt === 0 &&
        err instanceof AiApiClientError &&
        err.code === 'STARTING_SERVER_WARMUP'
      ) {
        const ready = await waitForBackendReady(20_000);
        if (ready) {
          continue;
        }
      }
      throw err;
    }
  }
  throw new AiApiClientError(
    'No se pudieron validar los modelos Gemini en el servidor.',
    503,
    'MODEL_VALIDATION_FAILED',
  );
}

export async function requestAiDesignEdit(
  payload: AiEditRequestPayload,
): Promise<AiEditResponsePayload> {
  const maxAttempts = 3;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    let res: Response;
    try {
      res = await fetch('/api/ai/edit', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify(payload),
        signal:
          typeof AbortSignal !== 'undefined' &&
          typeof AbortSignal.timeout === 'function'
            ? AbortSignal.timeout(50_000)
            : undefined,
      });
    } catch (err) {
      const isTimeout = err instanceof Error && err.name === 'TimeoutError';
      throw new AiApiClientError(
        isTimeout
          ? 'La solicitud al servidor superó los 50 segundos sin respuesta. Intenta con una instrucción más concreta o vuelve a probar.'
          : 'No se pudo conectar con el servidor Express. Comprueba tu conexión o recarga la página.',
        0,
        isTimeout ? 'CLIENT_TIMEOUT' : 'NETWORK_ERROR',
      );
    }

    let data: Record<string, unknown>;
    try {
      data = await parseJsonResponseSafely(
        res,
        'El servidor devolvió una respuesta no válida',
      );
    } catch (err) {
      if (
        err instanceof AiApiClientError &&
        err.code === 'STARTING_SERVER_WARMUP'
      ) {
        if (attempt < maxAttempts - 1) {
          const ready = await waitForBackendReady(22_000);
          if (ready) {
            continue;
          }
        }
        throw new AiApiClientError(
          'El servidor de vista previa tardó demasiado en arrancar («Starting Server...»). Recarga la pestaña completa del navegador e inténtalo de nuevo.',
          res.status,
          'STARTING_SERVER_WARMUP',
        );
      }
      throw err;
    }

    if (!res.ok) {
      throw new AiApiClientError(
        typeof data.error === 'string'
          ? data.error
          : 'El backend rechazó la solicitud de edición IA.',
        res.status,
        typeof data.code === 'string' ? data.code : 'AI_EDIT_FAILED',
        {
          retryAfterSeconds:
            typeof data.retryAfterSeconds === 'number'
              ? data.retryAfterSeconds
              : undefined,
          quota: data.quota as AiQuotaStatus | undefined,
          details: data.details as Record<string, unknown> | undefined,
        },
      );
    }

    return data as unknown as AiEditResponsePayload;
  }

  throw new AiApiClientError(
    'El servidor no respondió tras esperar el arranque.',
    503,
    'STARTING_SERVER_WARMUP',
  );
}


export async function logoutAiAccess(): Promise<void> {
  const response = await fetch('/api/auth/logout', {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { Accept: 'application/json', ...getAuthHeaders() },
  });
  if (!response.ok) {
    throw new AiApiClientError(
      'No se pudo cerrar la sesión. Inténtalo de nuevo.',
      response.status,
      'LOGOUT_FAILED',
    );
  }
  setAiAuthCsrfToken(null);
}
