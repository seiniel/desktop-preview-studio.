import crypto from 'node:crypto';
import net from 'node:net';
import {
  verifyDurableVolumeForStatePath,
  verifyStateFileWritableAndFsyncable,
  type DurableVolumeCheckResult,
} from './storageVerification.ts';

export type RateLimitStorageMode = 'local' | 'shared';

export interface ParsedTrustedCidr {
  raw: string;
  normalized: string;
  family: 'ipv4' | 'ipv6';
  address: string;
  prefix: number;
}

export interface ServerAiConfig {
  isProduction: boolean;
  port: number;
  bindHost: string;
  geminiApiKey: string;
  privateAccessPassword: string;
  configuredModels: string[];
  misconfiguredModelVars: string[];
  suggestedAlternativeModels: string[];
  rateLimitPerMinutePerIp: number;
  rateLimitPerDayPerIp: number;
  rateLimitPerMinutePerSubnet: number;
  rateLimitPerDayPerSubnet: number;
  globalRequestsPerMinute: number;
  maxInputTokensPerRequest: number;
  maxOutputTokensPerRequest: number;
  globalDailyTokenQuota: number;
  quotaWarningThreshold: number;
  quotaBlockThreshold: number;
  storageMode: RateLimitStorageMode;
  storageModeConfigError: string | null;
  sharedBackendImplemented: boolean;
  rateLimitStatePath: string | null;
  expectedInstances: number;
  expectedInstancesConfigError: string | null;
  trustProxyDisabled: boolean;
  trustedProxyCidrs: string[];
  trustedProxyConfigError: string | null;
  trustedProxyMatcher: ((rawIp: string) => boolean) | null;
  processCredentialSalt: string;
}

export class DeploymentPolicyError extends Error {
  code: string;
  details?: Record<string, unknown>;

  constructor(
    message: string,
    code: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'DeploymentPolicyError';
    this.code = code;
    this.details = details;
  }
}

const EPHEMERAL_PROCESS_SALT = crypto.randomBytes(32).toString('hex');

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

function parseIpv4ToUint32(ip: string): number | null {
  if (!net.isIPv4(ip)) {
    return null;
  }
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return null;
  }
  return (
    ((parts[0] << 24) >>> 0) +
    ((parts[1] << 16) >>> 0) +
    ((parts[2] << 8) >>> 0) +
    (parts[3] >>> 0)
  );
}

function isIpv4InCidr(ipUint32: number, netAddress: string, prefix: number): boolean {
  const netUint32 = parseIpv4ToUint32(netAddress);
  if (netUint32 === null) {
    return false;
  }
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return (ipUint32 & mask) === (netUint32 & mask);
}

export function normalizeLookupIp(rawIp: string): {
  ip: string;
  family: 'ipv4' | 'ipv6';
} | null {
  let candidate = rawIp.trim();
  if (!candidate) {
    return null;
  }
  const zoneIdx = candidate.indexOf('%');
  if (zoneIdx !== -1) {
    candidate = candidate.slice(0, zoneIdx);
  }
  if (candidate.toLowerCase().startsWith('::ffff:')) {
    const mappedV4 = candidate.slice(7);
    if (net.isIPv4(mappedV4)) {
      return { ip: mappedV4, family: 'ipv4' };
    }
  }
  const version = net.isIP(candidate);
  if (version === 4) {
    return { ip: candidate, family: 'ipv4' };
  }
  if (version === 6) {
    return { ip: candidate.toLowerCase(), family: 'ipv6' };
  }
  return null;
}

export function parseAndValidateTrustedCidr(
  rawEntry: string,
): { ok: true; value: ParsedTrustedCidr } | { ok: false; error: string } {
  const trimmed = rawEntry.trim();
  if (!trimmed) {
    return { ok: false, error: 'Entrada CIDR vacía en TRUSTED_PROXY_CIDRS.' };
  }

  const slashParts = trimmed.split('/');
  if (slashParts.length > 2) {
    return { ok: false, error: `CIDR inválido "${trimmed}".` };
  }

  const rawIp = slashParts[0].trim();
  const normalizedIp = normalizeLookupIp(rawIp);
  if (!normalizedIp) {
    return { ok: false, error: `Dirección IP inválida en CIDR "${trimmed}".` };
  }

  const maxPrefix = normalizedIp.family === 'ipv4' ? 32 : 128;
  let prefix = maxPrefix;
  if (slashParts.length === 2) {
    const rawPrefix = slashParts[1].trim();
    if (!/^\d+$/.test(rawPrefix)) {
      return { ok: false, error: `Prefijo CIDR inválido en "${trimmed}".` };
    }
    prefix = Number(rawPrefix);
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > maxPrefix) {
      return {
        ok: false,
        error: `Longitud de prefijo fuera de rango en "${trimmed}".`,
      };
    }
  }

  if (prefix === 0) {
    return {
      ok: false,
      error: `No se permite el rango comodín "${trimmed}" como proxy confiable.`,
    };
  }

  if (normalizedIp.family === 'ipv4') {
    const ipUint32 = parseIpv4ToUint32(normalizedIp.ip);
    if (ipUint32 === null) {
      return { ok: false, error: `IPv4 inválida en "${trimmed}".` };
    }
    const mask = (0xffffffff << (32 - prefix)) >>> 0;
    if (((ipUint32 & mask) >>> 0) !== ipUint32) {
      return {
        ok: false,
        error: `CIDR no canónico "${trimmed}": la dirección base tiene bits de host activos.`,
      };
    }
    if (prefix < 16) {
      return {
        ok: false,
        error: `El CIDR "${trimmed}" es demasiado amplio (prefijo IPv4 mínimo permitido: /16).`,
      };
    }

    const isRfc1918OrLinkLocal =
      isIpv4InCidr(ipUint32, '10.0.0.0', 8) ||
      isIpv4InCidr(ipUint32, '172.16.0.0', 12) ||
      isIpv4InCidr(ipUint32, '192.168.0.0', 16) ||
      isIpv4InCidr(ipUint32, '169.254.0.0', 16) ||
      isIpv4InCidr(ipUint32, '100.64.0.0', 10);

    if (isRfc1918OrLinkLocal && prefix < 24) {
      return {
        ok: false,
        error: `No se permite confiar en redes privadas, link-local o CGNAT amplias ("${trimmed}"). Especifica subredes estrechas (/24 a /32) de proxies concretos.`,
      };
    }

    if (
      isIpv4InCidr(ipUint32, '0.0.0.0', 8) ||
      isIpv4InCidr(ipUint32, '224.0.0.0', 4) ||
      isIpv4InCidr(ipUint32, '240.0.0.0', 4)
    ) {
      return {
        ok: false,
        error: `Rango reservado/multicast inválido como proxy: "${trimmed}".`,
      };
    }
  } else {
    if (prefix < 32) {
      return {
        ok: false,
        error: `El CIDR IPv6 "${trimmed}" es demasiado amplio (prefijo mínimo permitido: /32).`,
      };
    }
    const checkBlock = new net.BlockList();
    checkBlock.addSubnet('fc00::', 7, 'ipv6');
    checkBlock.addSubnet('fe80::', 10, 'ipv6');
    checkBlock.addSubnet('ff00::', 8, 'ipv6');
    if (checkBlock.check(normalizedIp.ip, 'ipv6') && prefix < 64) {
      return {
        ok: false,
        error: `No se permite confiar en bloques IPv6 privados/link-local amplios ("${trimmed}"). Usa /64 o /128 específicos.`,
      };
    }
  }

  return {
    ok: true,
    value: {
      raw: trimmed,
      normalized: `${normalizedIp.ip}/${prefix}`,
      family: normalizedIp.family,
      address: normalizedIp.ip,
      prefix,
    },
  };
}

export function buildTrustedProxyFromCidrs(cidrs: string[]): {
  normalizedCidrs: string[];
  matcher: ((rawIp: string) => boolean) | null;
  error: string | null;
} {
  if (cidrs.length === 0) {
    return { normalizedCidrs: [], matcher: null, error: null };
  }

  const blockList = new net.BlockList();
  const normalizedCidrs: string[] = [];

  for (const raw of cidrs) {
    const parsed = parseAndValidateTrustedCidr(raw);
    if (!parsed.ok) {
      return { normalizedCidrs: [], matcher: null, error: parsed.error };
    }
    normalizedCidrs.push(parsed.value.normalized);
    if (
      (parsed.value.family === 'ipv4' && parsed.value.prefix === 32) ||
      (parsed.value.family === 'ipv6' && parsed.value.prefix === 128)
    ) {
      blockList.addAddress(parsed.value.address, parsed.value.family);
    } else {
      blockList.addSubnet(
        parsed.value.address,
        parsed.value.prefix,
        parsed.value.family,
      );
    }
  }

  const matcher = (rawIp: string): boolean => {
    const normalized = normalizeLookupIp(rawIp);
    if (!normalized) {
      return false;
    }
    return blockList.check(normalized.ip, normalized.family);
  };

  return { normalizedCidrs, matcher, error: null };
}

export function getServerAiConfig(
  env: NodeJS.ProcessEnv = process.env,
): ServerAiConfig {
  const isProduction = (env.NODE_ENV ?? '').trim().toLowerCase() === 'production';

  const hasLocalNginxWrapper = Boolean(
    (env.NGINX_PORT ?? '').trim() || (env.APPLET_ID ?? '').trim(),
  );
  const nginxPortRaw = Number((env.NGINX_PORT ?? '').trim());
  const defaultAppPortRaw = Number((env.DEFAULT_APP_PORT ?? '').trim());
  const portRaw = Number(env.PORT ?? '3000');
  let port = Number.isFinite(portRaw) && portRaw > 0 ? portRaw : 3000;
  if (
    !isProduction &&
    hasLocalNginxWrapper &&
    Number.isFinite(nginxPortRaw) &&
    nginxPortRaw > 0 &&
    port === nginxPortRaw
  ) {
    port =
      Number.isFinite(defaultAppPortRaw) && defaultAppPortRaw > 0
        ? defaultAppPortRaw
        : 3000;
  }

  const explicitBindHost = (env.BIND_HOST ?? '').trim();
  const bindHost =
    explicitBindHost || (hasLocalNginxWrapper ? '127.0.0.1' : '0.0.0.0');

  const misconfiguredModelVars: string[] = [];
  const primary = resolveModelSlot(
    'GEMINI_PRIMARY_MODEL',
    env.GEMINI_PRIMARY_MODEL,
    'gemini-4-hydrogen',
    misconfiguredModelVars,
  );
  const fallback1 = resolveModelSlot(
    'GEMINI_FALLBACK_MODEL_1',
    env.GEMINI_FALLBACK_MODEL_1,
    'gemini-3.1-flash-lite',
    misconfiguredModelVars,
  );
  const fallback2 = resolveModelSlot(
    'GEMINI_FALLBACK_MODEL_2',
    env.GEMINI_FALLBACK_MODEL_2,
    'gemini-3.6-flash',
    misconfiguredModelVars,
  );
  const resolvedFallback2 =
    !fallback2 || fallback2 === primary || fallback2 === fallback1
      ? 'gemini-3.6-flash'
      : fallback2;

  const rawStorageMode = (env.RATE_LIMIT_STORAGE_MODE ?? 'local')
    .trim()
    .toLowerCase();
  let storageMode: RateLimitStorageMode = 'local';
  let storageModeConfigError: string | null = null;
  if (rawStorageMode === 'local' || rawStorageMode === 'shared') {
    storageMode = rawStorageMode;
  } else {
    storageModeConfigError = `RATE_LIMIT_STORAGE_MODE="${rawStorageMode}" es inválido. Valores reconocidos: "local" (único operativo actualmente) o "shared" (rechazado hasta implementar Redis/DB transaccional).`;
  }

  const rawExpectedInstances = (env.EXPECTED_INSTANCES ?? '1').trim();
  const parsedInstances = Number(rawExpectedInstances);
  let expectedInstances = 1;
  let expectedInstancesConfigError: string | null = null;
  if (!Number.isInteger(parsedInstances) || parsedInstances < 1) {
    expectedInstancesConfigError = `EXPECTED_INSTANCES="${rawExpectedInstances}" debe ser un entero >= 1.`;
  } else {
    expectedInstances = parsedInstances;
  }

  const rateLimitStatePathRaw = (env.RATE_LIMIT_STATE_PATH ?? '').trim();
  const rateLimitStatePath = rateLimitStatePathRaw || null;

  const trustProxyHopsRaw = (env.TRUST_PROXY_HOPS ?? '').trim();
  const trustProxyDisabled =
    (env.TRUST_PROXY_DISABLED ?? '').trim().toLowerCase() === 'true';
  const rawTrustedCidrs = (env.TRUSTED_PROXY_CIDRS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  let trustedProxyCidrs: string[] = [];
  let trustedProxyMatcher: ((rawIp: string) => boolean) | null = null;
  let trustedProxyConfigError: string | null = null;

  if (trustProxyHopsRaw) {
    trustedProxyConfigError =
      'TRUST_PROXY_HOPS está prohibido: la confianza basada en número de saltos es insegura. Configura TRUSTED_PROXY_CIDRS con CIDR específicos y validados (o TRUST_PROXY_DISABLED=true si no hay proxy).';
  } else if (trustProxyDisabled && rawTrustedCidrs.length > 0) {
    trustedProxyConfigError =
      'Conflicto de configuración: no puedes combinar TRUST_PROXY_DISABLED=true con TRUSTED_PROXY_CIDRS.';
  } else if (!trustProxyDisabled) {
    if (rawTrustedCidrs.length > 0) {
      const built = buildTrustedProxyFromCidrs(rawTrustedCidrs);
      trustedProxyCidrs = built.normalizedCidrs;
      trustedProxyMatcher = built.matcher;
      trustedProxyConfigError = built.error;
    } else if (isProduction) {
      trustedProxyConfigError =
        'En producción es obligatorio definir TRUSTED_PROXY_CIDRS con CIDR específicos y validados de los proxies inversos autorizados (sin redes privadas completas ni conteo de saltos), o TRUST_PROXY_DISABLED=true si el servicio no está detrás de ningún proxy.';
    } else if (hasLocalNginxWrapper) {
      // Solo en desarrollo dentro del contenedor preview con Nginx local en loopback.
      const devLoopback = buildTrustedProxyFromCidrs([
        '127.0.0.1/32',
        '::1/128',
      ]);
      trustedProxyCidrs = devLoopback.normalizedCidrs;
      trustedProxyMatcher = devLoopback.matcher;
      trustedProxyConfigError = devLoopback.error;
    }
  }

  const processCredentialSalt =
    (env.PROCESS_CREDENTIAL_SALT ?? '').trim() || EPHEMERAL_PROCESS_SALT;

  return {
    isProduction,
    port,
    bindHost,
    geminiApiKey: (env.GEMINI_API_KEY ?? '').trim(),
    privateAccessPassword: (env.DPS_ACCESS_PASSWORD ?? '').trim(),
    configuredModels: uniqueModels([primary, fallback1, resolvedFallback2]),
    misconfiguredModelVars,
    suggestedAlternativeModels: [
      'gemini-4-hydrogen',
      'gemini-3.1-flash-lite',
      'gemini-3.6-flash',
    ],
    rateLimitPerMinutePerIp: 10,
    rateLimitPerDayPerIp: 100,
    rateLimitPerMinutePerSubnet: 30,
    rateLimitPerDayPerSubnet: 300,
    globalRequestsPerMinute: 60,
    maxInputTokensPerRequest: 20_000,
    maxOutputTokensPerRequest: 8_000,
    globalDailyTokenQuota: 500_000,
    quotaWarningThreshold: 0.8,
    quotaBlockThreshold: 1.0,
    storageMode,
    storageModeConfigError,
    sharedBackendImplemented: false,
    rateLimitStatePath,
    expectedInstances,
    expectedInstancesConfigError,
    trustProxyDisabled,
    trustedProxyCidrs,
    trustedProxyConfigError,
    trustedProxyMatcher,
    processCredentialSalt,
  };
}

export function validateDeploymentStoragePolicy(
  cfg: ServerAiConfig,
  options?: {
    verifyDurableVolume?: (statePath: string) => DurableVolumeCheckResult;
    verifyWritable?: (statePath: string) => void;
  },
): { volumeCheck: DurableVolumeCheckResult | null } {
  if (cfg.storageModeConfigError) {
    throw new DeploymentPolicyError(
      cfg.storageModeConfigError,
      'INVALID_STORAGE_MODE',
    );
  }

  if (cfg.storageMode === 'shared') {
    throw new DeploymentPolicyError(
      'RATE_LIMIT_STORAGE_MODE=shared fue rechazado: no existe una implementación real de almacenamiento compartido atómico (Redis con scripts Lua o PostgreSQL/Supabase transaccional). No se permite simular almacenamiento compartido con memoria ni archivos locales.',
      'SHARED_STORAGE_NOT_IMPLEMENTED',
    );
  }

  if (cfg.expectedInstancesConfigError) {
    throw new DeploymentPolicyError(
      cfg.expectedInstancesConfigError,
      'INVALID_EXPECTED_INSTANCES',
    );
  }

  if (cfg.expectedInstances > 1) {
    throw new DeploymentPolicyError(
      `Se rechazó EXPECTED_INSTANCES=${cfg.expectedInstances}: sin un backend compartido atómico (Redis o DB transaccional), no es seguro operar múltiples instancias ni simular coordinación mediante almacenamiento local.`,
      'MULTI_INSTANCE_UNSUPPORTED',
      { expectedInstances: cfg.expectedInstances },
    );
  }

  if (cfg.trustedProxyConfigError) {
    throw new DeploymentPolicyError(
      cfg.trustedProxyConfigError,
      'INVALID_TRUST_PROXY_CONFIG',
    );
  }

  let volumeCheck: DurableVolumeCheckResult | null = null;
  if (cfg.isProduction) {
    if (!cfg.rateLimitStatePath) {
      throw new DeploymentPolicyError(
        'En producción (RATE_LIMIT_STORAGE_MODE=local) es obligatorio configurar RATE_LIMIT_STATE_PATH apuntando a un volumen persistente verificado, o implementar un almacenamiento externo durable (Redis/PostgreSQL).',
        'STATE_PATH_REQUIRED_IN_PRODUCTION',
      );
    }
    const verifyVolume =
      options?.verifyDurableVolume ?? verifyDurableVolumeForStatePath;
    volumeCheck = verifyVolume(cfg.rateLimitStatePath);
    if (!volumeCheck.durable) {
      throw new DeploymentPolicyError(
        `Persistencia durable no garantizada para RATE_LIMIT_STATE_PATH="${cfg.rateLimitStatePath}": ${volumeCheck.reason} Se bloquea esta configuración en producción; monta un volumen POSIX durable o implementa almacenamiento externo durable.`,
        'EPHEMERAL_OR_UNVERIFIED_STORAGE',
        {
          resolvedTargetPath: volumeCheck.resolvedTargetPath,
          resolvedMountPoint: volumeCheck.resolvedMountPoint,
          fsType: volumeCheck.fsType,
        },
      );
    }

    const verifyWritable =
      options?.verifyWritable ?? verifyStateFileWritableAndFsyncable;
    verifyWritable(cfg.rateLimitStatePath);
  } else if (cfg.rateLimitStatePath) {
    const verifyVolume =
      options?.verifyDurableVolume ?? verifyDurableVolumeForStatePath;
    volumeCheck = verifyVolume(cfg.rateLimitStatePath);
  }

  return { volumeCheck };
}
