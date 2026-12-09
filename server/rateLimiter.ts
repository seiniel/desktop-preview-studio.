import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getServerAiConfig, normalizeLookupIp } from './config.ts';

export interface QuotaSnapshot {
  utcDate: string;
  usedTokens: number;
  confirmedTokens: number;
  estimatedTokens: number;
  pendingTokens: number;
  reservedTokens: number;
  dailyLimit: number;
  usageRatio: number;
  usagePercent: number;
  warning80Reached: boolean;
  blocked100Reached: boolean;
}

export interface RateLimitCheckResult {
  allowed: boolean;
  reason?:
    | 'ip-minute'
    | 'ip-day'
    | 'subnet-minute'
    | 'subnet-day'
    | 'global-minute'
    | 'global-quota'
    | 'capacity-exhausted'
    | 'persistence-locked';
  message?: string;
  retryAfterSeconds?: number;
  quota: QuotaSnapshot;
}

export interface DailyTokenLedger {
  utcDate: string;
  confirmedTokens: number;
  estimatedTokens: number;
  pendingTokens: number;
  reservedTokens: number;
}

export interface ActiveTokenReservation {
  reservationId: string;
  utcDate: string;
  reservedTokens: number;
  createdAtMs: number;
  operationKind: 'edit' | 'validate' | 'other';
}

export interface PendingTokenUsageEntry {
  entryId: string;
  utcDate: string;
  tokens: number;
  reason: string;
  createdAtMs: number;
}

export interface IpRateState {
  minuteTimestamps: number[];
  dayUtcDate: string;
  dayCount: number;
}

export interface SubnetRateState {
  minuteTimestamps: number[];
  dayUtcDate: string;
  dayCount: number;
}

export interface CachedIdempotentResponse {
  payloadHash: string;
  expiresAt: number;
  status: number;
  body: unknown;
}

export type TokenReservationResult =
  | {
      reserved: true;
      reservationId: string;
      utcDate: string;
      reservedTokens: number;
      quota: QuotaSnapshot;
    }
  | {
      reserved: false;
      reason: 'global-quota';
      message: string;
      retryAfterSeconds: number;
      quota: QuotaSnapshot;
    };

export class PersistenceError extends Error {
  status: number;
  code: string;
  details?: Record<string, unknown>;

  constructor(
    message: string,
    code:
      | 'PERSISTENCE_UNAVAILABLE_LOCK'
      | 'PERSISTENCE_CORRUPT_LOCK'
      | 'LEDGER_COMPACTION_BLOCKED'
      | 'PENDING_LEDGER_CAPACITY_EXCEEDED'
      | 'SNAPSHOT_VALIDATION_ERROR'
      | 'PENDING_ENTRY_NOT_FOUND',
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'PersistenceError';
    this.status = code === 'PENDING_ENTRY_NOT_FOUND' ? 404 : 503;
    this.code = code;
    this.details = details;
  }
}

export interface RateLimiterLimitsOverride {
  maxDailyLedgers?: number;
  maxPendingEntries?: number;
  maxActiveReservations?: number;
  maxCompletedIdempotency?: number;
  protectedIpCap?: number;
  coldIpCap?: number;
  subnetCap?: number;
  statePath?: string | null;
  writeFileFn?: (resolvedPath: string, data: string) => void;
}

const DEFAULT_MAX_DAILY_LEDGERS = 3;
const DEFAULT_MAX_PENDING_ENTRIES = 2_000;
const DEFAULT_MAX_ACTIVE_RESERVATIONS = 200;
const DEFAULT_MAX_COMPLETED_IDEMPOTENCY = 2_000;
const DEFAULT_PROTECTED_IP_CAP = 5_000;
const DEFAULT_COLD_IP_CAP = 2_000;
const DEFAULT_SUBNET_CAP = 5_000;

const IDEMPOTENCY_TTL_MS = 5 * 60 * 1000;
const MINUTE_WINDOW_MS = 60 * 1000;
const SNAPSHOT_VERSION = 2;
const MAX_CLOCK_SKEW_MS = 60_000;

const UTC_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SHA256_HEX_RE = /^[a-f0-9]{64}$/;

let configuredStatePathOverride: string | null | undefined;
let configuredWriteFileOverride:
  | ((resolvedPath: string, data: string) => void)
  | undefined;

let maxDailyLedgersLimit = DEFAULT_MAX_DAILY_LEDGERS;
let maxPendingEntriesLimit = DEFAULT_MAX_PENDING_ENTRIES;
let maxActiveReservationsLimit = DEFAULT_MAX_ACTIVE_RESERVATIONS;
let maxCompletedIdempotencyLimit = DEFAULT_MAX_COMPLETED_IDEMPOTENCY;
let protectedIpCapLimit = DEFAULT_PROTECTED_IP_CAP;
let coldIpCapLimit = DEFAULT_COLD_IP_CAP;
let subnetCapLimit = DEFAULT_SUBNET_CAP;

let dailyLedgers = new Map<string, DailyTokenLedger>();
let activeReservations = new Map<string, ActiveTokenReservation>();
let pendingUsages = new Map<string, PendingTokenUsageEntry>();
let protectedIpBuckets = new Map<string, IpRateState>();
let coldIpBuckets = new Map<string, IpRateState>();
let subnetBuckets = new Map<string, SubnetRateState>();
let completedIdempotency = new Map<string, CachedIdempotentResponse>();
let globalMinuteTimestamps: number[] = [];

const inFlightRequests = new Map<
  string,
  { payloadHash: string; promise: Promise<{ status: number; body: unknown }> }
>();

let persistenceWriteFailedLock = false;
let persistenceWriteFailureMessage: string | null = null;
let persistenceCorruptLock = false;
let persistenceCorruptMessage: string | null = null;

function getEffectiveStatePath(): string | null {
  if (configuredStatePathOverride !== undefined) {
    return configuredStatePathOverride;
  }
  return getServerAiConfig().rateLimitStatePath;
}

export function isPersistenceLocked(): {
  locked: boolean;
  code: 'PERSISTENCE_CORRUPT_LOCK' | 'PERSISTENCE_UNAVAILABLE_LOCK' | null;
  reason: string | null;
} {
  if (persistenceCorruptLock) {
    return {
      locked: true,
      code: 'PERSISTENCE_CORRUPT_LOCK',
      reason:
        persistenceCorruptMessage ??
        'Bloqueo de seguridad activo: el snapshot de estado persistido está corrupto o es inválido.',
    };
  }
  if (persistenceWriteFailedLock) {
    return {
      locked: true,
      code: 'PERSISTENCE_UNAVAILABLE_LOCK',
      reason:
        persistenceWriteFailureMessage ??
        'Bloqueo de seguridad activo: falló la escritura atómica de persistencia de cuotas y límites.',
    };
  }
  return { locked: false, code: null, reason: null };
}

function assertPersistenceUnlocked(): void {
  const lock = isPersistenceLocked();
  if (lock.locked && lock.code) {
    throw new PersistenceError(
      lock.reason ?? 'Servicio temporalmente bloqueado por fallo de persistencia.',
      lock.code,
    );
  }
}

export function getUtcDateKey(nowMs = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

function isValidUtcDateString(dateStr: string): boolean {
  if (!UTC_DATE_RE.test(dateStr)) {
    return false;
  }
  const parsed = Date.parse(`${dateStr}T00:00:00.000Z`);
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === dateStr;
}

function ledgerHasUnresolvedState(
  ledger: DailyTokenLedger,
  activeMap: Map<string, ActiveTokenReservation>,
  pendingMap: Map<string, PendingTokenUsageEntry>,
): boolean {
  if (ledger.reservedTokens > 0 || ledger.pendingTokens > 0) {
    return true;
  }
  for (const res of activeMap.values()) {
    if (res.utcDate === ledger.utcDate) {
      return true;
    }
  }
  for (const pending of pendingMap.values()) {
    if (pending.utcDate === ledger.utcDate) {
      return true;
    }
  }
  return false;
}

function getLedgerTotalExposure(ledger: DailyTokenLedger): number {
  return (
    ledger.confirmedTokens +
    ledger.estimatedTokens +
    ledger.pendingTokens +
    ledger.reservedTokens
  );
}

export function pruneOldLedgers(
  nowMs = Date.now(),
  incomingUtcDate?: string,
): void {
  const today = getUtcDateKey(nowMs);
  const yesterday = getUtcDateKey(nowMs - 86_400_000);

  const sortedDates = Array.from(dailyLedgers.keys()).sort();
  const needsRoomForIncoming =
    Boolean(incomingUtcDate) && !dailyLedgers.has(incomingUtcDate!);
  const targetMax = needsRoomForIncoming
    ? Math.max(0, maxDailyLedgersLimit - 1)
    : maxDailyLedgersLimit;

  if (dailyLedgers.size > targetMax) {
    for (const utcDate of sortedDates) {
      if (dailyLedgers.size <= targetMax) {
        break;
      }
      if (utcDate === today || utcDate === yesterday || utcDate === incomingUtcDate) {
        continue;
      }
      const ledger = dailyLedgers.get(utcDate);
      if (!ledger) {
        continue;
      }
      if (ledgerHasUnresolvedState(ledger, activeReservations, pendingUsages)) {
        // NUNCA eliminar reservas ni registros pendientes necesarios para reconciliación
        continue;
      }
      dailyLedgers.delete(utcDate);
    }
  }

  if (needsRoomForIncoming && dailyLedgers.size >= maxDailyLedgersLimit) {
    const blockingDates = Array.from(dailyLedgers.keys())
      .sort()
      .filter((d) => {
        const ledger = dailyLedgers.get(d);
        return ledger
          ? ledgerHasUnresolvedState(ledger, activeReservations, pendingUsages)
          : false;
      });
    throw new PersistenceError(
      `No se puede compactar el historial de ledgers diarios para abrir ${incomingUtcDate}: existen registros con reservas o consumos pendientes sin conciliar (${blockingDates.join(', ') || 'días activos'}). Operación bloqueada de forma segura para no perder información de reconciliación.`,
      'LEDGER_COMPACTION_BLOCKED',
      {
        incomingUtcDate,
        ledgerCount: dailyLedgers.size,
        maxDailyLedgers: maxDailyLedgersLimit,
        unresolvedDates: blockingDates,
      },
    );
  }
}

function ensureLedgerForDate(utcDate: string, nowMs = Date.now()): DailyTokenLedger {
  const existing = dailyLedgers.get(utcDate);
  if (existing) {
    return existing;
  }
  pruneOldLedgers(nowMs, utcDate);
  const created: DailyTokenLedger = {
    utcDate,
    confirmedTokens: 0,
    estimatedTokens: 0,
    pendingTokens: 0,
    reservedTokens: 0,
  };
  dailyLedgers.set(utcDate, created);
  return created;
}

function fsyncDirectoryBestCompatible(dirPath: string): void {
  let dirFd: number | null = null;
  try {
    dirFd = fs.openSync(dirPath, 'r');
    fs.fsyncSync(dirFd);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | null)?.code;
    if (code === 'EINVAL' || code === 'ENOTSUP' || code === 'EISDIR') {
      return;
    }
    throw err;
  } finally {
    if (dirFd !== null) {
      try {
        fs.closeSync(dirFd);
      } catch {
        // Ignorar fallo secundario al cerrar descriptor de directorio
      }
    }
  }
}

function defaultWriteFileAtomicSync(resolvedPath: string, data: string): void {
  const parentDir = path.dirname(resolvedPath);
  fs.mkdirSync(parentDir, { recursive: true, mode: 0o700 });
  const tempPath = `${resolvedPath}.${process.pid}.${crypto.randomUUID()}.tmp`;
  let fd: number | null = null;
  try {
    fd = fs.openSync(tempPath, 'wx', 0o600);
    fs.writeSync(fd, Buffer.from(data, 'utf8'));
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(tempPath, resolvedPath);
    fsyncDirectoryBestCompatible(parentDir);
  } catch (err) {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // Ignorar fallo secundario al cerrar descriptor temporal
      }
    }
    try {
      if (fs.existsSync(tempPath)) {
        fs.unlinkSync(tempPath);
      }
    } catch {
      // Ignorar fallo al limpiar temporal huérfano
    }
    throw err;
  }
}

export function exportRateLimiterSnapshot(nowMs = Date.now()): string {
  return JSON.stringify({
    version: SNAPSHOT_VERSION,
    savedAtMs: nowMs,
    dailyLedgers: Array.from(dailyLedgers.values()),
    activeReservations: Array.from(activeReservations.values()),
    pendingUsages: Array.from(pendingUsages.values()),
    protectedIpBuckets: Array.from(protectedIpBuckets.entries()).map(([ip, s]) => ({
      ip,
      ...s,
    })),
    coldIpBuckets: Array.from(coldIpBuckets.entries()).map(([ip, s]) => ({
      ip,
      ...s,
    })),
    subnetBuckets: Array.from(subnetBuckets.entries()).map(([subnet, s]) => ({
      subnet,
      ...s,
    })),
    completedIdempotency: Array.from(completedIdempotency.entries()).map(
      ([key, v]) => ({ key, ...v }),
    ),
    globalMinuteTimestamps,
  });
}

export function persistRateLimiterStateOrLock(nowMs = Date.now()): void {
  assertPersistenceUnlocked();
  const statePath = getEffectiveStatePath();
  if (!statePath) {
    return;
  }
  const resolved = path.resolve(statePath);
  const payload = exportRateLimiterSnapshot(nowMs);
  try {
    const writer = configuredWriteFileOverride ?? defaultWriteFileAtomicSync;
    writer(resolved, payload);
  } catch (err) {
    persistenceWriteFailedLock = true;
    persistenceWriteFailureMessage = `Fallo crítico de escritura atómica en "${resolved}": ${
      err instanceof Error ? err.message : String(err)
    }. Nuevas operaciones protegidas bloqueadas (fail-closed).`;
    throw new PersistenceError(
      persistenceWriteFailureMessage,
      'PERSISTENCE_UNAVAILABLE_LOCK',
    );
  }
}

function assertFiniteNonNegativeInt(value: unknown, field: string): number {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < 0 ||
    !Number.isInteger(value)
  ) {
    throw new PersistenceError(
      `Snapshot inválido: el campo "${field}" debe ser un entero >= 0.`,
      'SNAPSHOT_VALIDATION_ERROR',
    );
  }
  return value;
}

function assertValidTimestamp(
  value: unknown,
  field: string,
  maxAllowedMs: number,
): number {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < 0 ||
    value > maxAllowedMs
  ) {
    throw new PersistenceError(
      `Snapshot inválido: timestamp "${field}" fuera de rango permitido.`,
      'SNAPSHOT_VALIDATION_ERROR',
    );
  }
  return value;
}

export function restoreRateLimiterStateFromSnapshot(
  rawJson: string,
  nowMs = Date.now(),
): { promotedReservations: number } {
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new PersistenceError(
        'Snapshot corrupto: el contenido raíz debe ser un objeto JSON.',
        'SNAPSHOT_VALIDATION_ERROR',
      );
    }
    if (parsed.version !== SNAPSHOT_VERSION) {
      throw new PersistenceError(
        `Snapshot incompatible: versión esperada ${SNAPSHOT_VERSION}, recibida ${String(parsed.version)}.`,
        'SNAPSHOT_VALIDATION_ERROR',
      );
    }

    const savedAtMs = assertValidTimestamp(
      parsed.savedAtMs,
      'savedAtMs',
      nowMs + MAX_CLOCK_SKEW_MS,
    );
    const maxTs = Math.max(savedAtMs, nowMs) + MAX_CLOCK_SKEW_MS;

    if (
      !Array.isArray(parsed.dailyLedgers) ||
      !Array.isArray(parsed.activeReservations) ||
      !Array.isArray(parsed.pendingUsages) ||
      !Array.isArray(parsed.protectedIpBuckets) ||
      !Array.isArray(parsed.coldIpBuckets) ||
      !Array.isArray(parsed.subnetBuckets) ||
      !Array.isArray(parsed.completedIdempotency) ||
      !Array.isArray(parsed.globalMinuteTimestamps)
    ) {
      throw new PersistenceError(
        'Snapshot corrupto: faltan colecciones obligatorias o tienen tipo inválido.',
        'SNAPSHOT_VALIDATION_ERROR',
      );
    }

    if (parsed.dailyLedgers.length > maxDailyLedgersLimit) {
      throw new PersistenceError(
        `Snapshot excede capacidad máxima de ledgers diarios (${parsed.dailyLedgers.length} > ${maxDailyLedgersLimit}).`,
        'SNAPSHOT_VALIDATION_ERROR',
      );
    }
    if (parsed.activeReservations.length > maxActiveReservationsLimit) {
      throw new PersistenceError(
        `Snapshot excede capacidad de reservas activas (${parsed.activeReservations.length} > ${maxActiveReservationsLimit}).`,
        'SNAPSHOT_VALIDATION_ERROR',
      );
    }
    if (
      parsed.pendingUsages.length + parsed.activeReservations.length >
      maxPendingEntriesLimit
    ) {
      throw new PersistenceError(
        `Snapshot excede capacidad máxima de registros pendientes (${parsed.pendingUsages.length + parsed.activeReservations.length} > ${maxPendingEntriesLimit}).`,
        'SNAPSHOT_VALIDATION_ERROR',
      );
    }
    if (parsed.protectedIpBuckets.length > protectedIpCapLimit) {
      throw new PersistenceError(
        `Snapshot excede capacidad de buckets protegidos (${parsed.protectedIpBuckets.length} > ${protectedIpCapLimit}).`,
        'SNAPSHOT_VALIDATION_ERROR',
      );
    }
    if (parsed.coldIpBuckets.length > coldIpCapLimit) {
      throw new PersistenceError(
        `Snapshot excede capacidad de buckets fríos (${parsed.coldIpBuckets.length} > ${coldIpCapLimit}).`,
        'SNAPSHOT_VALIDATION_ERROR',
      );
    }
    if (parsed.subnetBuckets.length > subnetCapLimit) {
      throw new PersistenceError(
        `Snapshot excede capacidad de subredes (${parsed.subnetBuckets.length} > ${subnetCapLimit}).`,
        'SNAPSHOT_VALIDATION_ERROR',
      );
    }
    if (parsed.completedIdempotency.length > maxCompletedIdempotencyLimit) {
      throw new PersistenceError(
        `Snapshot excede capacidad de idempotencia (${parsed.completedIdempotency.length} > ${maxCompletedIdempotencyLimit}).`,
        'SNAPSHOT_VALIDATION_ERROR',
      );
    }

    // Construir íntegramente en estado temporal antes de reemplazar estado activo
    const stagedLedgers = new Map<string, DailyTokenLedger>();
    for (const rawLedger of parsed.dailyLedgers) {
      if (!rawLedger || typeof rawLedger !== 'object') {
        throw new PersistenceError(
          'Ledger diario inválido en snapshot.',
          'SNAPSHOT_VALIDATION_ERROR',
        );
      }
      const l = rawLedger as Record<string, unknown>;
      const utcDate = typeof l.utcDate === 'string' ? l.utcDate : '';
      if (!isValidUtcDateString(utcDate)) {
        throw new PersistenceError(
          `Fecha UTC inválida en ledger: "${utcDate}".`,
          'SNAPSHOT_VALIDATION_ERROR',
        );
      }
      if (stagedLedgers.has(utcDate)) {
        throw new PersistenceError(
          `Ledger duplicado para fecha UTC "${utcDate}".`,
          'SNAPSHOT_VALIDATION_ERROR',
        );
      }
      stagedLedgers.set(utcDate, {
        utcDate,
        confirmedTokens: assertFiniteNonNegativeInt(
          l.confirmedTokens,
          `dailyLedgers[${utcDate}].confirmedTokens`,
        ),
        estimatedTokens: assertFiniteNonNegativeInt(
          l.estimatedTokens,
          `dailyLedgers[${utcDate}].estimatedTokens`,
        ),
        pendingTokens: assertFiniteNonNegativeInt(
          l.pendingTokens,
          `dailyLedgers[${utcDate}].pendingTokens`,
        ),
        reservedTokens: assertFiniteNonNegativeInt(
          l.reservedTokens,
          `dailyLedgers[${utcDate}].reservedTokens`,
        ),
      });
    }

    const stagedPending = new Map<string, PendingTokenUsageEntry>();
    for (const rawPending of parsed.pendingUsages) {
      if (!rawPending || typeof rawPending !== 'object') {
        throw new PersistenceError(
          'Registro pendiente inválido en snapshot.',
          'SNAPSHOT_VALIDATION_ERROR',
        );
      }
      const p = rawPending as Record<string, unknown>;
      const entryId = typeof p.entryId === 'string' ? p.entryId.trim() : '';
      const utcDate = typeof p.utcDate === 'string' ? p.utcDate : '';
      const reason = typeof p.reason === 'string' ? p.reason.trim() : '';
      if (!entryId || !reason || !isValidUtcDateString(utcDate)) {
        throw new PersistenceError(
          'Registro pendiente incompleto en snapshot.',
          'SNAPSHOT_VALIDATION_ERROR',
        );
      }
      if (stagedPending.has(entryId)) {
        throw new PersistenceError(
          `entryId pendiente duplicado: "${entryId}".`,
          'SNAPSHOT_VALIDATION_ERROR',
        );
      }
      if (!stagedLedgers.has(utcDate)) {
        throw new PersistenceError(
          `Registro pendiente "${entryId}" referencia fecha inexistente "${utcDate}".`,
          'SNAPSHOT_VALIDATION_ERROR',
        );
      }
      stagedPending.set(entryId, {
        entryId,
        utcDate,
        tokens: assertFiniteNonNegativeInt(
          p.tokens,
          `pendingUsages[${entryId}].tokens`,
        ),
        reason,
        createdAtMs: assertValidTimestamp(
          p.createdAtMs,
          `pendingUsages[${entryId}].createdAtMs`,
          maxTs,
        ),
      });
    }

    // Promover reservas activas de una ejecución previa reiniciada a consumos pendientes
    // para no perder posible consumo en vuelo tras un reinicio/crash.
    const seenResIds = new Set<string>();
    const promotedByDate = new Map<string, number>();
    let promotedReservations = 0;

    for (const rawRes of parsed.activeReservations) {
      if (!rawRes || typeof rawRes !== 'object') {
        throw new PersistenceError(
          'Reserva activa inválida en snapshot.',
          'SNAPSHOT_VALIDATION_ERROR',
        );
      }
      const r = rawRes as Record<string, unknown>;
      const reservationId =
        typeof r.reservationId === 'string' ? r.reservationId.trim() : '';
      const utcDate = typeof r.utcDate === 'string' ? r.utcDate : '';
      if (!reservationId || !isValidUtcDateString(utcDate)) {
        throw new PersistenceError(
          'Reserva activa con campos inválidos en snapshot.',
          'SNAPSHOT_VALIDATION_ERROR',
        );
      }
      if (seenResIds.has(reservationId) || stagedPending.has(reservationId)) {
        throw new PersistenceError(
          `reservationId duplicado en snapshot: "${reservationId}".`,
          'SNAPSHOT_VALIDATION_ERROR',
        );
      }
      seenResIds.add(reservationId);
      const targetLedger = stagedLedgers.get(utcDate);
      if (!targetLedger) {
        throw new PersistenceError(
          `Reserva activa "${reservationId}" referencia fecha inexistente "${utcDate}".`,
          'SNAPSHOT_VALIDATION_ERROR',
        );
      }
      const reservedTokens = assertFiniteNonNegativeInt(
        r.reservedTokens,
        `activeReservations[${reservationId}].reservedTokens`,
      );
      const createdAtMs = assertValidTimestamp(
        r.createdAtMs,
        `activeReservations[${reservationId}].createdAtMs`,
        maxTs,
      );

      stagedPending.set(reservationId, {
        entryId: reservationId,
        utcDate,
        tokens: reservedTokens,
        reason: 'restarted-with-active-reservation',
        createdAtMs,
      });
      promotedByDate.set(
        utcDate,
        (promotedByDate.get(utcDate) ?? 0) + reservedTokens,
      );
      promotedReservations += 1;
    }

    for (const [utcDate, ledger] of stagedLedgers.entries()) {
      const promotedSum = promotedByDate.get(utcDate) ?? 0;
      if (ledger.reservedTokens < promotedSum) {
        throw new PersistenceError(
          `Inconsistencia relacional en "${utcDate}": reservedTokens (${ledger.reservedTokens}) < suma de reservas activas (${promotedSum}).`,
          'SNAPSHOT_VALIDATION_ERROR',
        );
      }
      const pendingSumForDate = Array.from(stagedPending.values())
        .filter((e) => e.utcDate === utcDate && e.reason !== 'restarted-with-active-reservation')
        .reduce((acc, e) => acc + e.tokens, 0);
      if (ledger.pendingTokens < pendingSumForDate) {
        throw new PersistenceError(
          `Inconsistencia relacional en "${utcDate}": pendingTokens (${ledger.pendingTokens}) < suma de registros pendientes (${pendingSumForDate}).`,
          'SNAPSHOT_VALIDATION_ERROR',
        );
      }
      ledger.pendingTokens += promotedSum;
      ledger.reservedTokens = Math.max(0, ledger.reservedTokens - promotedSum);
    }

    const parseIpMap = (
      rawArr: unknown[],
      label: string,
    ): Map<string, IpRateState> => {
      const out = new Map<string, IpRateState>();
      for (const item of rawArr) {
        if (!item || typeof item !== 'object') {
          throw new PersistenceError(
            `Entrada inválida en ${label}.`,
            'SNAPSHOT_VALIDATION_ERROR',
          );
        }
        const rec = item as Record<string, unknown>;
        const ip = typeof rec.ip === 'string' ? rec.ip.trim() : '';
        const dayUtcDate =
          typeof rec.dayUtcDate === 'string' ? rec.dayUtcDate : '';
        if (!ip || !isValidUtcDateString(dayUtcDate) || !Array.isArray(rec.minuteTimestamps)) {
          throw new PersistenceError(
            `Registro IP inválido en ${label}.`,
            'SNAPSHOT_VALIDATION_ERROR',
          );
        }
        if (out.has(ip)) {
          throw new PersistenceError(
            `IP duplicada "${ip}" en ${label}.`,
            'SNAPSHOT_VALIDATION_ERROR',
          );
        }
        const timestamps = rec.minuteTimestamps.map((ts, idx) =>
          assertValidTimestamp(ts, `${label}[${ip}].minuteTimestamps[${idx}]`, maxTs),
        );
        out.set(ip, {
          minuteTimestamps: timestamps,
          dayUtcDate,
          dayCount: assertFiniteNonNegativeInt(
            rec.dayCount,
            `${label}[${ip}].dayCount`,
          ),
        });
      }
      return out;
    };

    const stagedProtected = parseIpMap(
      parsed.protectedIpBuckets,
      'protectedIpBuckets',
    );
    const stagedCold = parseIpMap(parsed.coldIpBuckets, 'coldIpBuckets');

    for (const ip of stagedProtected.keys()) {
      if (stagedCold.has(ip)) {
        throw new PersistenceError(
          `La IP "${ip}" aparece simultáneamente en buckets protegidos y fríos.`,
          'SNAPSHOT_VALIDATION_ERROR',
        );
      }
    }

    const stagedSubnets = new Map<string, SubnetRateState>();
    for (const item of parsed.subnetBuckets) {
      if (!item || typeof item !== 'object') {
        throw new PersistenceError(
          'Entrada de subred inválida en snapshot.',
          'SNAPSHOT_VALIDATION_ERROR',
        );
      }
      const rec = item as Record<string, unknown>;
      const subnet = typeof rec.subnet === 'string' ? rec.subnet.trim() : '';
      const dayUtcDate =
        typeof rec.dayUtcDate === 'string' ? rec.dayUtcDate : '';
      if (!subnet || !isValidUtcDateString(dayUtcDate) || !Array.isArray(rec.minuteTimestamps)) {
        throw new PersistenceError(
          'Registro de subred inválido en snapshot.',
          'SNAPSHOT_VALIDATION_ERROR',
        );
      }
      if (stagedSubnets.has(subnet)) {
        throw new PersistenceError(
          `Subred duplicada "${subnet}" en snapshot.`,
          'SNAPSHOT_VALIDATION_ERROR',
        );
      }
      const timestamps = rec.minuteTimestamps.map((ts, idx) =>
        assertValidTimestamp(ts, `subnetBuckets[${subnet}].minuteTimestamps[${idx}]`, maxTs),
      );
      stagedSubnets.set(subnet, {
        minuteTimestamps: timestamps,
        dayUtcDate,
        dayCount: assertFiniteNonNegativeInt(
          rec.dayCount,
          `subnetBuckets[${subnet}].dayCount`,
        ),
      });
    }

    const stagedIdempotency = new Map<string, CachedIdempotentResponse>();
    for (const item of parsed.completedIdempotency) {
      if (!item || typeof item !== 'object') {
        throw new PersistenceError(
          'Entrada de idempotencia inválida en snapshot.',
          'SNAPSHOT_VALIDATION_ERROR',
        );
      }
      const rec = item as Record<string, unknown>;
      const key = typeof rec.key === 'string' ? rec.key.trim() : '';
      const payloadHash =
        typeof rec.payloadHash === 'string' ? rec.payloadHash.trim() : '';
      const status = typeof rec.status === 'number' ? rec.status : -1;
      const expiresAt = typeof rec.expiresAt === 'number' ? rec.expiresAt : -1;
      if (!key || !SHA256_HEX_RE.test(payloadHash)) {
        throw new PersistenceError(
          `Entrada de idempotencia "${key}" con hash o clave inválida.`,
          'SNAPSHOT_VALIDATION_ERROR',
        );
      }
      if (!Number.isInteger(status) || status < 200 || status >= 300) {
        throw new PersistenceError(
          `Entrada de idempotencia "${key}" solo puede almacenar estados 2xx.`,
          'SNAPSHOT_VALIDATION_ERROR',
        );
      }
      if (
        !Number.isFinite(expiresAt) ||
        expiresAt <= 0 ||
        expiresAt > maxTs + IDEMPOTENCY_TTL_MS + MAX_CLOCK_SKEW_MS
      ) {
        throw new PersistenceError(
          `Entrada de idempotencia "${key}" con expiresAt inválido.`,
          'SNAPSHOT_VALIDATION_ERROR',
        );
      }
      if (stagedIdempotency.has(key)) {
        throw new PersistenceError(
          `Clave de idempotencia duplicada "${key}".`,
          'SNAPSHOT_VALIDATION_ERROR',
        );
      }
      stagedIdempotency.set(key, {
        payloadHash,
        expiresAt,
        status,
        body: rec.body,
      });
    }

    const stagedGlobalMinutes = parsed.globalMinuteTimestamps.map((ts, idx) =>
      assertValidTimestamp(ts, `globalMinuteTimestamps[${idx}]`, maxTs),
    );

    // Intercambio atómico una vez validado el 100 % del snapshot
    dailyLedgers = stagedLedgers;
    activeReservations = new Map();
    pendingUsages = stagedPending;
    protectedIpBuckets = stagedProtected;
    coldIpBuckets = stagedCold;
    subnetBuckets = stagedSubnets;
    completedIdempotency = stagedIdempotency;
    globalMinuteTimestamps = stagedGlobalMinutes;
    persistenceCorruptLock = false;
    persistenceCorruptMessage = null;

    return { promotedReservations };
  } catch (err) {
    persistenceCorruptLock = true;
    persistenceCorruptMessage =
      err instanceof Error ? err.message : 'Snapshot persistido inválido.';
    if (err instanceof PersistenceError) {
      throw new PersistenceError(err.message, 'PERSISTENCE_CORRUPT_LOCK', err.details);
    }
    throw new PersistenceError(
      `Snapshot corrupto o no legible: ${persistenceCorruptMessage}`,
      'PERSISTENCE_CORRUPT_LOCK',
    );
  }
}

export function initializeRateLimiterPersistence(nowMs = Date.now()): {
  restored: boolean;
  promotedReservations: number;
} {
  const statePath = getEffectiveStatePath();
  if (!statePath) {
    return { restored: false, promotedReservations: 0 };
  }
  const resolved = path.resolve(statePath);
  if (!fs.existsSync(resolved)) {
    return { restored: false, promotedReservations: 0 };
  }
  const raw = fs.readFileSync(resolved, 'utf8');
  const { promotedReservations } = restoreRateLimiterStateFromSnapshot(raw, nowMs);
  if (promotedReservations > 0) {
    persistRateLimiterStateOrLock(nowMs);
  }
  return { restored: true, promotedReservations };
}

export function normalizeClientIp(rawIp: string | undefined): string {
  const trimmed = (rawIp ?? '').trim();
  if (!trimmed) {
    return 'unknown';
  }
  const normalized = normalizeLookupIp(trimmed);
  if (normalized) {
    return normalized.ip.slice(0, 96);
  }
  return trimmed.slice(0, 96);
}

export function getNormalizedSubnetKey(clientIp: string): string {
  const normalized = normalizeLookupIp(clientIp);
  if (!normalized) {
    return 'unknown-subnet';
  }
  if (normalized.family === 'ipv4') {
    const octets = normalized.ip.split('.');
    return `v4:${octets[0]}.${octets[1]}.${octets[2]}.0/24`;
  }
  const expanded = normalized.ip.split(':').slice(0, 3).join(':');
  return `v6:${expanded}::/48`;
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

function cleanupExpiredMinutesAndIdempotency(nowMs = Date.now()): void {
  for (const [key, entry] of completedIdempotency.entries()) {
    if (entry.expiresAt <= nowMs) {
      completedIdempotency.delete(key);
    }
  }
  globalMinuteTimestamps = globalMinuteTimestamps.filter(
    (ts) => nowMs - ts < MINUTE_WINDOW_MS,
  );

  const today = getUtcDateKey(nowMs);
  for (const [ip, state] of protectedIpBuckets.entries()) {
    state.minuteTimestamps = state.minuteTimestamps.filter(
      (ts) => nowMs - ts < MINUTE_WINDOW_MS,
    );
    if (state.dayUtcDate !== today && state.minuteTimestamps.length === 0) {
      protectedIpBuckets.delete(ip);
      if (coldIpBuckets.size < coldIpCapLimit) {
        coldIpBuckets.set(ip, {
          minuteTimestamps: [],
          dayUtcDate: state.dayUtcDate,
          dayCount: state.dayCount,
        });
      }
    }
  }

  for (const [subnet, state] of subnetBuckets.entries()) {
    state.minuteTimestamps = state.minuteTimestamps.filter(
      (ts) => nowMs - ts < MINUTE_WINDOW_MS,
    );
    if (state.dayUtcDate !== today && state.minuteTimestamps.length === 0) {
      subnetBuckets.delete(subnet);
    }
  }

  while (coldIpBuckets.size > coldIpCapLimit) {
    const oldest = coldIpBuckets.keys().next().value;
    if (!oldest) {
      break;
    }
    coldIpBuckets.delete(oldest);
  }
}

export function getQuotaSnapshot(nowMs = Date.now()): QuotaSnapshot {
  const cfg = getServerAiConfig();
  const today = getUtcDateKey(nowMs);
  const ledger = dailyLedgers.get(today) ?? {
    utcDate: today,
    confirmedTokens: 0,
    estimatedTokens: 0,
    pendingTokens: 0,
    reservedTokens: 0,
  };
  const usedTokens = getLedgerTotalExposure(ledger);
  const ratio =
    cfg.globalDailyTokenQuota > 0
      ? usedTokens / cfg.globalDailyTokenQuota
      : 1;
  return {
    utcDate: today,
    usedTokens,
    confirmedTokens: ledger.confirmedTokens,
    estimatedTokens: ledger.estimatedTokens,
    pendingTokens: ledger.pendingTokens,
    reservedTokens: ledger.reservedTokens,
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
  assertPersistenceUnlocked();
  cleanupExpiredMinutesAndIdempotency(nowMs);
  const cfg = getServerAiConfig();
  const quota = getQuotaSnapshot(nowMs);

  if (quota.blocked100Reached) {
    return {
      allowed: false,
      reason: 'global-quota',
      message:
        'Se alcanzó el 100 % de la cuota global diaria de 500.000 tokens (incluyendo reservas activas y consumos pendientes). El servicio se restablecerá automáticamente al cambiar el día UTC.',
      retryAfterSeconds: getSecondsUntilNextUtcDay(nowMs),
      quota,
    };
  }

  if (globalMinuteTimestamps.length >= cfg.globalRequestsPerMinute) {
    const oldest = globalMinuteTimestamps[0] ?? nowMs;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((MINUTE_WINDOW_MS - (nowMs - oldest)) / 1000),
    );
    return {
      allowed: false,
      reason: 'global-minute',
      message: `Límite global por minuto alcanzado (${cfg.globalRequestsPerMinute} req/min). Espera ${retryAfterSeconds} s.`,
      retryAfterSeconds,
      quota,
    };
  }

  const today = getUtcDateKey(nowMs);
  const subnetKey = getNormalizedSubnetKey(clientIp);
  let subnetState = subnetBuckets.get(subnetKey);
  if (!subnetState) {
    if (subnetBuckets.size >= subnetCapLimit) {
      return {
        allowed: false,
        reason: 'capacity-exhausted',
        message:
          'Capacidad máxima de seguimiento por subred alcanzada (fail-closed sin expulsión de límites activos).',
        retryAfterSeconds: 60,
        quota,
      };
    }
    subnetState = { minuteTimestamps: [], dayUtcDate: today, dayCount: 0 };
  }
  if (subnetState.dayUtcDate !== today) {
    subnetState.dayUtcDate = today;
    subnetState.dayCount = 0;
  }
  subnetState.minuteTimestamps = subnetState.minuteTimestamps.filter(
    (ts) => nowMs - ts < MINUTE_WINDOW_MS,
  );

  if (subnetState.minuteTimestamps.length >= cfg.rateLimitPerMinutePerSubnet) {
    const oldest = subnetState.minuteTimestamps[0] ?? nowMs;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((MINUTE_WINDOW_MS - (nowMs - oldest)) / 1000),
    );
    subnetBuckets.set(subnetKey, subnetState);
    return {
      allowed: false,
      reason: 'subnet-minute',
      message: `Límite por minuto de subred alcanzado (${cfg.rateLimitPerMinutePerSubnet} req/min). Espera ${retryAfterSeconds} s.`,
      retryAfterSeconds,
      quota,
    };
  }
  if (subnetState.dayCount >= cfg.rateLimitPerDayPerSubnet) {
    subnetBuckets.set(subnetKey, subnetState);
    return {
      allowed: false,
      reason: 'subnet-day',
      message: `Límite diario de subred alcanzado (${cfg.rateLimitPerDayPerSubnet} req/día).`,
      retryAfterSeconds: getSecondsUntilNextUtcDay(nowMs),
      quota,
    };
  }

  let ipState = protectedIpBuckets.get(clientIp);
  if (!ipState) {
    const cold = coldIpBuckets.get(clientIp);
    if (protectedIpBuckets.size >= protectedIpCapLimit) {
      return {
        allowed: false,
        reason: 'capacity-exhausted',
        message:
          'Capacidad máxima de seguimiento diario por IP alcanzada (fail-closed sin expulsión de buckets activos).',
        retryAfterSeconds: getSecondsUntilNextUtcDay(nowMs),
        quota,
      };
    }
    if (cold) {
      coldIpBuckets.delete(clientIp);
      ipState = {
        minuteTimestamps: [...cold.minuteTimestamps],
        dayUtcDate: cold.dayUtcDate,
        dayCount: cold.dayCount,
      };
    } else {
      ipState = { minuteTimestamps: [], dayUtcDate: today, dayCount: 0 };
    }
  }

  if (ipState.dayUtcDate !== today) {
    ipState.dayUtcDate = today;
    ipState.dayCount = 0;
  }
  ipState.minuteTimestamps = ipState.minuteTimestamps.filter(
    (ts) => nowMs - ts < MINUTE_WINDOW_MS,
  );

  if (ipState.minuteTimestamps.length >= cfg.rateLimitPerMinutePerIp) {
    const oldest = ipState.minuteTimestamps[0] ?? nowMs;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((MINUTE_WINDOW_MS - (nowMs - oldest)) / 1000),
    );
    protectedIpBuckets.set(clientIp, ipState);
    return {
      allowed: false,
      reason: 'ip-minute',
      message: `Límite temporal alcanzado (${cfg.rateLimitPerMinutePerIp} solicitudes por minuto por IP). Espera ${retryAfterSeconds} s antes de reintentar.`,
      retryAfterSeconds,
      quota,
    };
  }

  if (ipState.dayCount >= cfg.rateLimitPerDayPerIp) {
    protectedIpBuckets.set(clientIp, ipState);
    return {
      allowed: false,
      reason: 'ip-day',
      message: `Se alcanzó el límite diario de ${cfg.rateLimitPerDayPerIp} solicitudes por IP.`,
      retryAfterSeconds: getSecondsUntilNextUtcDay(nowMs),
      quota,
    };
  }

  ipState.minuteTimestamps.push(nowMs);
  ipState.dayCount += 1;
  protectedIpBuckets.set(clientIp, ipState);

  subnetState.minuteTimestamps.push(nowMs);
  subnetState.dayCount += 1;
  subnetBuckets.set(subnetKey, subnetState);

  globalMinuteTimestamps.push(nowMs);
  persistRateLimiterStateOrLock(nowMs);

  return { allowed: true, quota };
}

export function reserveTokenBudget(
  requestedTokens: number,
  options?: {
    operationKind?: 'edit' | 'validate' | 'other';
    nowMs?: number;
  },
): TokenReservationResult {
  const nowMs = options?.nowMs ?? Date.now();
  assertPersistenceUnlocked();
  const cfg = getServerAiConfig();
  const today = getUtcDateKey(nowMs);

  const normalizedRequested = Math.max(
    1,
    Number.isFinite(requestedTokens) ? Math.ceil(requestedTokens) : 1,
  );

  if (activeReservations.size >= maxActiveReservationsLimit) {
    throw new PersistenceError(
      'Capacidad máxima de reservas concurrentes activas alcanzada.',
      'PENDING_LEDGER_CAPACITY_EXCEEDED',
    );
  }
  if (activeReservations.size + pendingUsages.size >= maxPendingEntriesLimit) {
    throw new PersistenceError(
      'Capacidad máxima de registros pendientes/activos alcanzada sin compactación segura; reconcilia los registros pendientes antes de aceptar nuevas solicitudes.',
      'PENDING_LEDGER_CAPACITY_EXCEEDED',
    );
  }

  const ledger = ensureLedgerForDate(today, nowMs);
  const currentExposure = getLedgerTotalExposure(ledger);
  if (currentExposure + normalizedRequested > cfg.globalDailyTokenQuota) {
    const quota = getQuotaSnapshot(nowMs);
    return {
      reserved: false,
      reason: 'global-quota',
      message:
        'El presupuesto diario global de 500.000 tokens no tiene saldo suficiente para esta operación (considerando consumos confirmados, pendientes y reservas activas).',
      retryAfterSeconds: getSecondsUntilNextUtcDay(nowMs),
      quota,
    };
  }

  const reservationId = `res-${crypto.randomUUID()}`;
  const reservation: ActiveTokenReservation = {
    reservationId,
    utcDate: today,
    reservedTokens: normalizedRequested,
    createdAtMs: nowMs,
    operationKind: options?.operationKind ?? 'other',
  };

  activeReservations.set(reservationId, reservation);
  ledger.reservedTokens += normalizedRequested;
  persistRateLimiterStateOrLock(nowMs);

  return {
    reserved: true,
    reservationId,
    utcDate: today,
    reservedTokens: normalizedRequested,
    quota: getQuotaSnapshot(nowMs),
  };
}

export function commitTokenReservation(
  reservationId: string,
  actualUsage: {
    confirmedTokens?: number;
    estimatedTokens?: number;
  },
  nowMs = Date.now(),
): QuotaSnapshot {
  const existing = activeReservations.get(reservationId);
  if (!existing) {
    // Idempotente: una segunda llamada sobre la misma reserva no vuelve a descontar ni sumar
    return getQuotaSnapshot(nowMs);
  }

  activeReservations.delete(reservationId);
  const ledger = ensureLedgerForDate(existing.utcDate, nowMs);
  ledger.reservedTokens = Math.max(
    0,
    ledger.reservedTokens - existing.reservedTokens,
  );

  const confirmed = Math.max(
    0,
    Math.round(actualUsage.confirmedTokens ?? 0),
  );
  const estimated = Math.max(
    0,
    Math.round(actualUsage.estimatedTokens ?? 0),
  );
  ledger.confirmedTokens += confirmed;
  ledger.estimatedTokens += estimated;

  persistRateLimiterStateOrLock(nowMs);
  return getQuotaSnapshot(nowMs);
}

export function releaseTokenReservation(
  reservationId: string,
  nowMs = Date.now(),
): QuotaSnapshot {
  const existing = activeReservations.get(reservationId);
  if (!existing) {
    return getQuotaSnapshot(nowMs);
  }

  activeReservations.delete(reservationId);
  const ledger = ensureLedgerForDate(existing.utcDate, nowMs);
  ledger.reservedTokens = Math.max(
    0,
    ledger.reservedTokens - existing.reservedTokens,
  );

  persistRateLimiterStateOrLock(nowMs);
  return getQuotaSnapshot(nowMs);
}

export function failAmbiguousTokenReservation(
  reservationId: string,
  ambiguousTokens: number,
  reason: string,
  nowMs = Date.now(),
): QuotaSnapshot {
  const existing = activeReservations.get(reservationId);
  if (!existing) {
    return getQuotaSnapshot(nowMs);
  }

  activeReservations.delete(reservationId);
  const ledger = ensureLedgerForDate(existing.utcDate, nowMs);
  ledger.reservedTokens = Math.max(
    0,
    ledger.reservedTokens - existing.reservedTokens,
  );

  const conservativeExposure = Math.max(
    existing.reservedTokens,
    Number.isFinite(ambiguousTokens) && ambiguousTokens > 0
      ? Math.round(ambiguousTokens)
      : 0,
  );

  ledger.pendingTokens += conservativeExposure;
  pendingUsages.set(reservationId, {
    entryId: reservationId,
    utcDate: existing.utcDate,
    tokens: conservativeExposure,
    reason: reason.slice(0, 120),
    createdAtMs: nowMs,
  });

  persistRateLimiterStateOrLock(nowMs);
  return getQuotaSnapshot(nowMs);
}

export function reconcilePendingTokenUsage(
  entryId: string,
  finalConfirmedTokens: number,
  nowMs = Date.now(),
): QuotaSnapshot {
  assertPersistenceUnlocked();
  const entry = pendingUsages.get(entryId);
  if (!entry) {
    throw new PersistenceError(
      `No existe ningún registro pendiente con ID "${entryId}".`,
      'PENDING_ENTRY_NOT_FOUND',
    );
  }
  const confirmed = Math.max(
    0,
    Number.isFinite(finalConfirmedTokens) ? Math.round(finalConfirmedTokens) : 0,
  );

  const ledger = ensureLedgerForDate(entry.utcDate, nowMs);
  pendingUsages.delete(entryId);
  ledger.pendingTokens = Math.max(0, ledger.pendingTokens - entry.tokens);
  ledger.confirmedTokens += confirmed;

  pruneOldLedgers(nowMs);
  persistRateLimiterStateOrLock(nowMs);
  return getQuotaSnapshot(nowMs);
}

export function recordGlobalTokenUsage(
  tokensUsed: number,
  nowMs = Date.now(),
): QuotaSnapshot {
  assertPersistenceUnlocked();
  const today = getUtcDateKey(nowMs);
  const ledger = ensureLedgerForDate(today, nowMs);
  if (Number.isFinite(tokensUsed) && tokensUsed > 0) {
    ledger.confirmedTokens += Math.round(tokensUsed);
    persistRateLimiterStateOrLock(nowMs);
  }
  return getQuotaSnapshot(nowMs);
}

export function computePayloadSha256(payload: unknown): string {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(payload ?? null))
    .digest('hex');
}

export async function runWithIdempotencyLock(
  idempotencyKey: string,
  payloadHash: string,
  executor: () => Promise<{ status: number; body: unknown }>,
  nowMs = Date.now(),
): Promise<{ status: number; body: unknown; deduplicated: boolean }> {
  assertPersistenceUnlocked();
  cleanupExpiredMinutesAndIdempotency(nowMs);

  const cached = completedIdempotency.get(idempotencyKey);
  if (cached && cached.expiresAt > nowMs) {
    if (cached.payloadHash !== payloadHash) {
      return {
        status: 409,
        body: {
          error:
            'El mismo requestId se reutilizó con un cuerpo de solicitud diferente (conflicto de idempotencia).',
          code: 'IDEMPOTENCY_CONFLICT',
        },
        deduplicated: false,
      };
    }
    return { status: cached.status, body: cached.body, deduplicated: true };
  }

  const active = inFlightRequests.get(idempotencyKey);
  if (active) {
    if (active.payloadHash !== payloadHash) {
      return {
        status: 409,
        body: {
          error:
            'Ya existe una solicitud en curso con el mismo requestId pero parámetros diferentes.',
          code: 'IDEMPOTENCY_CONFLICT',
        },
        deduplicated: false,
      };
    }
    const shared = await active.promise;
    return { status: shared.status, body: shared.body, deduplicated: true };
  }

  const executionPromise = Promise.resolve()
    .then(() => executor())
    .then((result) => {
      if (result.status >= 200 && result.status < 300) {
        if (completedIdempotency.size >= maxCompletedIdempotencyLimit) {
          const oldestKey = completedIdempotency.keys().next().value;
          if (oldestKey) {
            completedIdempotency.delete(oldestKey);
          }
        }
        completedIdempotency.set(idempotencyKey, {
          payloadHash,
          expiresAt: Date.now() + IDEMPOTENCY_TTL_MS,
          status: result.status,
          body: result.body,
        });
        persistRateLimiterStateOrLock();
      }
      return result;
    })
    .finally(() => {
      const current = inFlightRequests.get(idempotencyKey);
      if (current?.promise === executionPromise) {
        inFlightRequests.delete(idempotencyKey);
      }
    });

  inFlightRequests.set(idempotencyKey, {
    payloadHash,
    promise: executionPromise,
  });

  const result = await executionPromise;
  return { ...result, deduplicated: false };
}

export function getRateLimiterDiagnostics(): {
  ledgerDates: string[];
  activeReservationIds: string[];
  pendingEntries: PendingTokenUsageEntry[];
  protectedIpCount: number;
  coldIpCount: number;
  subnetCount: number;
  inFlightKeys: string[];
  completedIdempotencyKeys: string[];
} {
  return {
    ledgerDates: Array.from(dailyLedgers.keys()).sort(),
    activeReservationIds: Array.from(activeReservations.keys()),
    pendingEntries: Array.from(pendingUsages.values()),
    protectedIpCount: protectedIpBuckets.size,
    coldIpCount: coldIpBuckets.size,
    subnetCount: subnetBuckets.size,
    inFlightKeys: Array.from(inFlightRequests.keys()),
    completedIdempotencyKeys: Array.from(completedIdempotency.keys()),
  };
}

export function resetRateLimiterStateForTests(
  overrides?: RateLimiterLimitsOverride,
): void {
  dailyLedgers = new Map();
  activeReservations = new Map();
  pendingUsages = new Map();
  protectedIpBuckets = new Map();
  coldIpBuckets = new Map();
  subnetBuckets = new Map();
  completedIdempotency = new Map();
  globalMinuteTimestamps = [];
  inFlightRequests.clear();
  persistenceWriteFailedLock = false;
  persistenceWriteFailureMessage = null;
  persistenceCorruptLock = false;
  persistenceCorruptMessage = null;

  maxDailyLedgersLimit = overrides?.maxDailyLedgers ?? DEFAULT_MAX_DAILY_LEDGERS;
  maxPendingEntriesLimit =
    overrides?.maxPendingEntries ?? DEFAULT_MAX_PENDING_ENTRIES;
  maxActiveReservationsLimit =
    overrides?.maxActiveReservations ?? DEFAULT_MAX_ACTIVE_RESERVATIONS;
  maxCompletedIdempotencyLimit =
    overrides?.maxCompletedIdempotency ?? DEFAULT_MAX_COMPLETED_IDEMPOTENCY;
  protectedIpCapLimit = overrides?.protectedIpCap ?? DEFAULT_PROTECTED_IP_CAP;
  coldIpCapLimit = overrides?.coldIpCap ?? DEFAULT_COLD_IP_CAP;
  subnetCapLimit = overrides?.subnetCap ?? DEFAULT_SUBNET_CAP;
  configuredStatePathOverride = overrides?.statePath;
  configuredWriteFileOverride = overrides?.writeFileFn;
}
