export interface ServerAiConfig {
  port: number;
  geminiApiKey: string;
  configuredModels: string[];
  misconfiguredModelVars: string[];
  suggestedAlternativeModels: string[];
  rateLimitPerMinutePerIp: number;
  rateLimitPerDayPerIp: number;
  maxInputTokensPerRequest: number;
  maxOutputTokensPerRequest: number;
  globalDailyTokenQuota: number;
  quotaWarningThreshold: number;
  quotaBlockThreshold: number;
}

function isSafeGeminiModelId(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) {
    return false;
  }
  if (/^(?:AIza|AQ\.|sk-|ghp_|ya29\.)/i.test(trimmed)) {
    return false;
  }
  return /^(?:models\/)?(?:gemini|genie|lyria)-[a-z0-9._-]{1,64}$/i.test(
    trimmed,
  );
}

function resolveModelSlot(
  envVarName: string,
  rawEnvValue: string | undefined,
  defaultModel: string,
  misconfiguredVars: string[],
): string {
  const trimmed = (rawEnvValue ?? '').trim();
  if (!trimmed) {
    return defaultModel;
  }
  if (!isSafeGeminiModelId(trimmed)) {
    misconfiguredVars.push(envVarName);
    return '';
  }
  return trimmed.replace(/^models\//i, '');
}

function uniqueModels(candidates: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of candidates) {
    const trimmed = raw.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      result.push(trimmed);
    }
  }
  return result;
}

export function getServerAiConfig(): ServerAiConfig {
  const portRaw = Number(process.env.PORT ?? '3000');
  const port = Number.isFinite(portRaw) && portRaw > 0 ? portRaw : 3000;

  const misconfiguredModelVars: string[] = [];
  const primary = resolveModelSlot(
    'GEMINI_PRIMARY_MODEL',
    process.env.GEMINI_PRIMARY_MODEL,
    'gemini-4-hydrogen',
    misconfiguredModelVars,
  );
  const fallback1 = resolveModelSlot(
    'GEMINI_FALLBACK_MODEL_1',
    process.env.GEMINI_FALLBACK_MODEL_1,
    'gemini-3.1-flash-lite',
    misconfiguredModelVars,
  );
  const fallback2 = resolveModelSlot(
    'GEMINI_FALLBACK_MODEL_2',
    process.env.GEMINI_FALLBACK_MODEL_2,
    'gemini-3.6-flash',
    misconfiguredModelVars,
  );
  const resolvedFallback2 =
    !fallback2 || fallback2 === primary || fallback2 === fallback1
      ? 'gemini-3.6-flash'
      : fallback2;

  return {
    port,
    geminiApiKey: (process.env.GEMINI_API_KEY ?? '').trim(),
    configuredModels: uniqueModels([primary, fallback1, resolvedFallback2]),
    misconfiguredModelVars,
    suggestedAlternativeModels: [
      'gemini-4-hydrogen',
      'gemini-3.1-flash-lite',
      'gemini-3.6-flash',
    ],
    rateLimitPerMinutePerIp: 10,
    rateLimitPerDayPerIp: 100,
    maxInputTokensPerRequest: 20_000,
    maxOutputTokensPerRequest: 8_000,
    globalDailyTokenQuota: 500_000,
    quotaWarningThreshold: 0.8,
    quotaBlockThreshold: 1.0,
  };
}
