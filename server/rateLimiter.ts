import { getServerAiConfig } from './config.ts';

export interface QuotaSnapshot {
  utcDate: string;
  usedTokens: number;
  dailyLimit: number;
  usageRatio: number;
  usagePercent: number;
  warning80Reached: boolean;
  blocked100Reached: boolean;
}

export interface RateLimitCheckResult {
  allowed: boolean;
  reason?: 'ip-minute' | 'ip-day' | 'global-quota';
  message?: string;
  retryAfterSeconds?: number;
  quota: QuotaSnapshot;
}

interface IpRateState {
  minuteTimestamps: number[];
  dayUtcDate: string;
  dayCount: number;
}

interface CachedIdempotentResponse {
  expiresAt: number;
  status: number;
  body: unknown;
}

const IDEMPOTENCY_TTL_MS = 5 * 60 * 1000;
const MINUTE_WINDOW_MS = 60 * 1000;

const ipBuckets = new Map<string, IpRateState>();
const inFlightRequests = new Map<string, Promise<{ status: number; body: unknown }>>();
const completedIdempotency = new Map<string, CachedIdempotentResponse>();

let globalDayUtcDate = getUtcDateKey();
let globalUsedTokensToday = 0;

function getUtcDateKey(nowMs = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

function rolloverGlobalDayIfNeeded(nowMs = Date.now()): void {
  const today = getUtcDateKey(nowMs);
  if (today !== globalDayUtcDate) {
    globalDayUtcDate = today;
    globalUsedTokensToday = 0;
  }
}

function cleanupStaleEntries(nowMs = Date.now()): void {
  for (const [key, entry] of completedIdempotency.entries()) {
    if (entry.expiresAt <= nowMs) {
      completedIdempotency.delete(key);
    }
  }
  const today = getUtcDateKey(nowMs);
  for (const [ip, state] of ipBuckets.entries()) {
    const activeMinute = state.minuteTimestamps.filter(
      (ts) => nowMs - ts < MINUTE_WINDOW_MS,
    );
    state.minuteTimestamps = activeMinute;
    if (state.dayUtcDate !== today && activeMinute.length === 0) {
      ipBuckets.delete(ip);
    }
  }
}

export function normalizeClientIp(rawIp: string | undefined): string {
  const trimmed = (rawIp ?? '').trim();
  if (!trimmed) {
    return 'unknown';
  }
  return trimmed.slice(0, 96);
}

export function getQuotaSnapshot(nowMs = Date.now()): QuotaSnapshot {
  rolloverGlobalDayIfNeeded(nowMs);
  const cfg = getServerAiConfig();
  const ratio =
    cfg.globalDailyTokenQuota > 0
      ? globalUsedTokensToday / cfg.globalDailyTokenQuota
      : 1;
  return {
    utcDate: globalDayUtcDate,
    usedTokens: globalUsedTokensToday,
    dailyLimit: cfg.globalDailyTokenQuota,
    usageRatio: ratio,
    usagePercent: Math.min(100, Math.round(ratio * 1000) / 10),
    warning80Reached: ratio >= cfg.quotaWarningThreshold,
    blocked100Reached: ratio >= cfg.quotaBlockThreshold,
  };
}

export function checkAndConsumeIpRateLimit(
  clientIp: string,
  nowMs = Date.now(),
): RateLimitCheckResult {
  cleanupStaleEntries(nowMs);
  const cfg = getServerAiConfig();
  const quota = getQuotaSnapshot(nowMs);

  if (quota.blocked100Reached) {
    return {
      allowed: false,
      reason: 'global-quota',
      message:
        'Se alcanzó el 100 % de la cuota global diaria de 500.000 tokens. El servicio se restablecerá automáticamente al cambiar el día UTC.',
      retryAfterSeconds: getSecondsUntilNextUtcDay(nowMs),
      quota,
    };
  }

  const today = getUtcDateKey(nowMs);
  const existing = ipBuckets.get(clientIp) ?? {
    minuteTimestamps: [],
    dayUtcDate: today,
    dayCount: 0,
  };

  if (existing.dayUtcDate !== today) {
    existing.dayUtcDate = today;
    existing.dayCount = 0;
  }

  existing.minuteTimestamps = existing.minuteTimestamps.filter(
    (ts) => nowMs - ts < MINUTE_WINDOW_MS,
  );

  if (existing.minuteTimestamps.length >= cfg.rateLimitPerMinutePerIp) {
    const oldest = existing.minuteTimestamps[0] ?? nowMs;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((MINUTE_WINDOW_MS - (nowMs - oldest)) / 1000),
    );
    ipBuckets.set(clientIp, existing);
    return {
      allowed: false,
      reason: 'ip-minute',
      message: `Límite temporal alcanzado (${cfg.rateLimitPerMinutePerIp} solicitudes por minuto por IP). Espera ${retryAfterSeconds} s antes de reintentar.`,
      retryAfterSeconds,
      quota,
    };
  }

  if (existing.dayCount >= cfg.rateLimitPerDayPerIp) {
    ipBuckets.set(clientIp, existing);
    return {
      allowed: false,
      reason: 'ip-day',
      message: `Se alcanzó el límite diario de ${cfg.rateLimitPerDayPerIp} solicitudes por IP.`,
      retryAfterSeconds: getSecondsUntilNextUtcDay(nowMs),
      quota,
    };
  }

  existing.minuteTimestamps.push(nowMs);
  existing.dayCount += 1;
  ipBuckets.set(clientIp, existing);

  return {
    allowed: true,
    quota,
  };
}

export function recordGlobalTokenUsage(tokensUsed: number, nowMs = Date.now()): QuotaSnapshot {
  rolloverGlobalDayIfNeeded(nowMs);
  if (Number.isFinite(tokensUsed) && tokensUsed > 0) {
    globalUsedTokensToday += Math.round(tokensUsed);
  }
  return getQuotaSnapshot(nowMs);
}

function getSecondsUntilNextUtcDay(nowMs = Date.now()): number {
  const now = new Date(nowMs);
  const nextMidnightUtc = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1,
    0,
    0,
    0,
  );
  return Math.max(60, Math.ceil((nextMidnightUtc - nowMs) / 1000));
}

export async function runWithIdempotencyLock(
  idempotencyKey: string,
  executor: () => Promise<{ status: number; body: unknown }>,
): Promise<{ status: number; body: unknown; deduplicated: boolean }> {
  const nowMs = Date.now();
  cleanupStaleEntries(nowMs);

  const cached = completedIdempotency.get(idempotencyKey);
  if (cached && cached.expiresAt > nowMs) {
    return { status: cached.status, body: cached.body, deduplicated: true };
  }

  const activePromise = inFlightRequests.get(idempotencyKey);
  if (activePromise) {
    const shared = await activePromise;
    return { status: shared.status, body: shared.body, deduplicated: true };
  }

  const executionPromise = (async () => {
    try {
      const result = await executor();
      if (result.status >= 200 && result.status < 500) {
        completedIdempotency.set(idempotencyKey, {
          expiresAt: Date.now() + IDEMPOTENCY_TTL_MS,
          status: result.status,
          body: result.body,
        });
      }
      return result;
    } finally {
      inFlightRequests.delete(idempotencyKey);
    }
  })();

  inFlightRequests.set(idempotencyKey, executionPromise);
  const result = await executionPromise;
  return { ...result, deduplicated: false };
}
