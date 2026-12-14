import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  DeploymentPolicyError,
  getServerAiConfig,
  parseAndValidateTrustedCidr,
  validateDeploymentStoragePolicy,
} from '../server/config.ts';
import {
  clearModelValidationCacheForTests,
  generateDesignDiffWithFailover,
  validateConfiguredModels,
  type GeminiClientLike,
} from '../server/geminiClient.ts';
import {
  PersistenceError,
  checkAndConsumeIpRateLimit,
  commitTokenReservation,
  computePayloadSha256,
  exportRateLimiterSnapshot,
  failAmbiguousTokenReservation,
  getQuotaSnapshot,
  getRateLimiterDiagnostics,
  initializeRateLimiterPersistence,
  isPersistenceLocked,
  persistRateLimiterStateOrLock,
  pruneOldLedgers,
  reconcilePendingTokenUsage,
  resetRateLimiterStateForTests,
  reserveTokenBudget,
  restoreRateLimiterStateFromSnapshot,
  runWithIdempotencyLock,
} from '../server/rateLimiter.ts';
import { verifyDurableVolumeForStatePath } from '../server/storageVerification.ts';
import { createBaseExpressApp } from '../server.ts';
import { verifyCloudRunServiceDescriptor } from '../scripts/verify-cloud-run.mjs';

const BASE_NOW_MS = Date.UTC(2026, 11, 8, 12, 0, 0);
const DAY_MS = 24 * 60 * 60 * 1000;

function createDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeTempDir(prefix = 'dps-sec-test-'): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

async function withExpressServer(
  cfg: ReturnType<typeof getServerAiConfig>,
  fn: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const app = createBaseExpressApp({
    ...cfg,
    privateAccessPassword: cfg.privateAccessPassword || 'test-password-only',
  });
  app.get('/__test/ip', (req, res) => {
    res.json({ ip: req.ip, ips: req.ips });
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

test('Hallazgo 1: pruneOldLedgers nunca descarta reservas o registros pendientes y bloquea explícitamente si falta espacio', () => {
  resetRateLimiterStateForTests({ maxDailyLedgers: 3 });

  const day1 = BASE_NOW_MS;
  const res1 = reserveTokenBudget(1_500, { operationKind: 'edit', nowMs: day1 });
  assert.equal(res1.reserved, true);
  failAmbiguousTokenReservation(res1.reservationId, 1_500, 'timeout-day1', day1);

  const day2 = day1 + DAY_MS;
  const res2 = reserveTokenBudget(2_000, { operationKind: 'edit', nowMs: day2 });
  assert.equal(res2.reserved, true);

  const day3 = day1 + 2 * DAY_MS;
  const res3 = reserveTokenBudget(500, { operationKind: 'validate', nowMs: day3 });
  assert.equal(res3.reserved, true);
  commitTokenReservation(res3.reservationId, { confirmedTokens: 420 }, day3);

  const day4 = day1 + 3 * DAY_MS;
  assert.throws(
    () => reserveTokenBudget(800, { operationKind: 'edit', nowMs: day4 }),
    (err: unknown) => {
      assert.ok(err instanceof PersistenceError);
      assert.equal(err.code, 'LEDGER_COMPACTION_BLOCKED');
      assert.equal(err.status, 503);
      return true;
    },
  );

  // Confirmar que ningún ledger pendiente ni reserva activa fue descartado
  const diagBeforeReconcile = getRateLimiterDiagnostics();
  assert.equal(diagBeforeReconcile.ledgerDates.length, 3);
  assert.equal(diagBeforeReconcile.pendingEntries.length, 1);
  assert.equal(diagBeforeReconcile.activeReservationIds.length, 1);

  // Reconciliar el pendiente de day1 desbloquea compactación segura cuando ya pasó de yesterday
  reconcilePendingTokenUsage(res1.reservationId, 900, day3);
  pruneOldLedgers(day4, '2026-12-11');
  const res4 = reserveTokenBudget(800, { operationKind: 'edit', nowMs: day4 });
  assert.equal(res4.reserved, true);

  const diagAfter = getRateLimiterDiagnostics();
  assert.ok(!diagAfter.ledgerDates.includes('2026-12-08'));
  assert.ok(diagAfter.ledgerDates.includes('2026-12-09'));
  assert.ok(diagAfter.ledgerDates.includes('2026-12-11'));
});

test('Hallazgo 1b: reserva de headroom impide desbordar MAX_PENDING_ENTRIES ante fallo ambiguo', () => {
  resetRateLimiterStateForTests({ maxPendingEntries: 2 });
  const r1 = reserveTokenBudget(100, { operationKind: 'edit', nowMs: BASE_NOW_MS });
  const r2 = reserveTokenBudget(100, { operationKind: 'edit', nowMs: BASE_NOW_MS });
  assert.equal(r1.reserved, true);
  assert.equal(r2.reserved, true);

  assert.throws(
    () => reserveTokenBudget(100, { operationKind: 'edit', nowMs: BASE_NOW_MS }),
    (err: unknown) =>
      err instanceof PersistenceError &&
      err.code === 'PENDING_LEDGER_CAPACITY_EXCEEDED',
  );

  failAmbiguousTokenReservation(r1.reservationId, 100, '504', BASE_NOW_MS);
  assert.equal(getRateLimiterDiagnostics().pendingEntries.length, 1);
});

test('Hallazgo 2: rechaza explícitamente RATE_LIMIT_STORAGE_MODE=shared y múltiples instancias en modo local', () => {
  const sharedCfg = getServerAiConfig({
    NODE_ENV: 'production',
    RATE_LIMIT_STORAGE_MODE: 'shared',
    TRUSTED_PROXY_CIDRS: '127.0.0.1/32',
    RATE_LIMIT_STATE_PATH: '/mnt/persistent/state.json',
  });
  assert.throws(
    () => validateDeploymentStoragePolicy(sharedCfg),
    (err: unknown) =>
      err instanceof DeploymentPolicyError &&
      err.code === 'SHARED_STORAGE_NOT_IMPLEMENTED',
  );

  const multiCfg = getServerAiConfig({
    NODE_ENV: 'development',
    RATE_LIMIT_STORAGE_MODE: 'local',
    EXPECTED_INSTANCES: '3',
  });
  assert.throws(
    () => validateDeploymentStoragePolicy(multiCfg),
    (err: unknown) =>
      err instanceof DeploymentPolicyError &&
      err.code === 'MULTI_INSTANCE_UNSUPPORTED',
  );
});

test('Hallazgo 3: valida CIDRs específicos, rechaza redes privadas amplias o saltos, y bloquea spoofing X-Forwarded-For en Express', async () => {
  for (const badCidr of [
    '0.0.0.0/0',
    '::/0',
    '10.0.0.0/8',
    '172.16.0.0/12',
    '192.168.0.0/16',
    '169.254.0.0/16',
    'fc00::/7',
    'fe80::/10',
    '192.168.1.5/24',
    'not-an-ip',
  ]) {
    const res = parseAndValidateTrustedCidr(badCidr);
    assert.equal(res.ok, false, `Debió rechazarse ${badCidr}`);
  }

  for (const goodCidr of [
    '127.0.0.1/32',
    '::1/128',
    '35.191.0.0/16',
    '130.211.0.0/22',
    '10.20.30.0/28',
  ]) {
    const res = parseAndValidateTrustedCidr(goodCidr);
    assert.equal(res.ok, true, `Debió aceptarse ${goodCidr}`);
  }

  const hopsRejected = getServerAiConfig({
    NODE_ENV: 'production',
    TRUST_PROXY_HOPS: '1',
    RATE_LIMIT_STATE_PATH: '/mnt/nfs/state.json',
  });
  assert.ok(hopsRejected.trustedProxyConfigError);

  const missingInProd = getServerAiConfig({
    NODE_ENV: 'production',
    RATE_LIMIT_STATE_PATH: '/mnt/nfs/state.json',
  });
  assert.ok(missingInProd.trustedProxyConfigError);

  // Prueba HTTP real contra Express con TRUST_PROXY_DISABLED=true (ignora XFF falsificado)
  const disabledCfg = getServerAiConfig({
    NODE_ENV: 'development',
    TRUST_PROXY_DISABLED: 'true',
    DPS_ACCESS_PASSWORD: 'test-password-only',
  });
  await withExpressServer(disabledCfg, async (baseUrl) => {
    const resp = await fetch(`${baseUrl}/__test/ip`, {
      headers: { 'X-Forwarded-For': '8.8.8.8, 1.1.1.1' },
    });
    const data = (await resp.json()) as { ip: string };
    assert.equal(data.ip, '127.0.0.1');
  });

  // Prueba HTTP real con CIDR específico 127.0.0.1/32: solo confía en proxy 127.0.0.1 y detiene la cadena en el primer salto no confiable
  const loopbackTrustedCfg = getServerAiConfig({
    NODE_ENV: 'development',
    TRUSTED_PROXY_CIDRS: '127.0.0.1/32',
  });
  await withExpressServer(loopbackTrustedCfg, async (baseUrl) => {
    const spoofedClientResp = await fetch(`${baseUrl}/__test/ip`, {
      headers: { 'X-Forwarded-For': '9.9.9.9, 198.51.100.42' },
    });
    const spoofedData = (await spoofedClientResp.json()) as { ip: string };
    assert.equal(spoofedData.ip, '198.51.100.42');

    // Si un atacante inyecta una IP privada no autorizada en el salto intermedio, Express NO sigue confiando hacia la izquierda
    const untrustedHopResp = await fetch(`${baseUrl}/__test/ip`, {
      headers: { 'X-Forwarded-For': '9.9.9.9, 10.0.0.5' },
    });
    const untrustedData = (await untrustedHopResp.json()) as { ip: string };
    assert.equal(untrustedData.ip, '10.0.0.5');
  });
});

test('Hallazgo 4: script de verificación CI/CD Cloud Run falla cerrado ante configuraciones inseguras o ausentes y aprueba solo la válida', () => {
  const missingMaxScale = verifyCloudRunServiceDescriptor({
    spec: {
      template: {
        metadata: { annotations: {} },
        spec: {
          containers: [
            {
              env: [
                { name: 'RATE_LIMIT_STORAGE_MODE', value: 'local' },
                { name: 'RATE_LIMIT_STATE_PATH', value: '/mnt/nfs/state.json' },
                { name: 'TRUSTED_PROXY_CIDRS', value: '127.0.0.1/32' },
              ],
              volumeMounts: [{ name: 'nfs-vol', mountPath: '/mnt/nfs' }],
            },
          ],
          volumes: [
            { name: 'nfs-vol', nfs: { server: '10.1.2.3', path: '/share' } },
          ],
        },
      },
    },
  });
  assert.equal(missingMaxScale.ok, false);
  assert.ok(missingMaxScale.errors.some((e) => e.includes('maxScale')));

  const ephemeralGcsAndMulti = verifyCloudRunServiceDescriptor({
    template: {
      scaling: { maxInstanceCount: 2 },
      containers: [
        {
          env: [
            { name: 'RATE_LIMIT_STORAGE_MODE', value: 'local' },
            { name: 'RATE_LIMIT_STATE_PATH', value: '/mnt/gcs/state.json' },
            { name: 'TRUSTED_PROXY_CIDRS', value: '10.0.0.0/8' },
          ],
          volumeMounts: [{ name: 'gcs', mountPath: '/mnt/gcs' }],
        },
      ],
      volumes: [{ name: 'gcs', cloudStorage: { bucket: 'my-bucket' } }],
    },
  });
  assert.equal(ephemeralGcsAndMulti.ok, false);
  assert.ok(ephemeralGcsAndMulti.errors.length >= 3);

  const validV1 = verifyCloudRunServiceDescriptor({
    spec: {
      template: {
        metadata: {
          annotations: { 'autoscaling.knative.dev/maxScale': '1' },
        },
        spec: {
          containers: [
            {
              env: [
                { name: 'RATE_LIMIT_STORAGE_MODE', value: 'local' },
                { name: 'RATE_LIMIT_STATE_PATH', value: '/mnt/state/rl.json' },
                {
                  name: 'TRUSTED_PROXY_CIDRS',
                  value: '127.0.0.1/32,35.191.0.0/16',
                },
              ],
              volumeMounts: [{ name: 'state-nfs', mountPath: '/mnt/state' }],
            },
          ],
          volumes: [
            { name: 'state-nfs', nfs: { server: '10.10.0.2', path: '/vol' } },
          ],
        },
      },
    },
  });
  assert.equal(validV1.ok, true);
  assert.equal(validV1.errors.length, 0);

  // Comprobación real de ejecución CLI fail-closed
  assert.throws(() => {
    execFileSync('node', ['scripts/verify-cloud-run.mjs'], {
      encoding: 'utf8',
      stdio: 'pipe',
    });
  });
});

test('Hallazgo 5: verificación operativa del volumen rechaza overlay/tmpfs/gcsfuse en producción y permite ext4/nfs4', () => {
  const fakeOverlayMountInfo =
    '10 1 0:30 / / rw,relatime - overlay overlay rw,lowerdir=/a,upperdir=/b,workdir=/c\n' +
    '11 10 0:31 / /tmp rw,nosuid,nodev - tmpfs tmpfs rw\n';

  const overlayRes = verifyDurableVolumeForStatePath('/app/data/rl.json', {
    platform: 'linux',
    resolvePath: (p) => p,
    readFile: (p) => (p === '/proc/self/mountinfo' ? fakeOverlayMountInfo : ''),
  });
  assert.equal(overlayRes.durable, false);
  assert.equal(overlayRes.fsType, 'overlay');

  const tmpPathRes = verifyDurableVolumeForStatePath('/tmp/rl.json', {
    platform: 'linux',
    resolvePath: (p) => p,
    readFile: (p) => (p === '/proc/self/mountinfo' ? fakeOverlayMountInfo : ''),
  });
  assert.equal(tmpPathRes.durable, false);

  const gcsMountInfo =
    fakeOverlayMountInfo +
    '12 10 0:32 / /mnt/gcs rw - fuse.gcsfuse my-bucket rw\n';
  const gcsRes = verifyDurableVolumeForStatePath('/mnt/gcs/rl.json', {
    platform: 'linux',
    resolvePath: (p) => p,
    readFile: (p) => (p === '/proc/self/mountinfo' ? gcsMountInfo : ''),
  });
  assert.equal(gcsRes.durable, false);

  const nfsMountInfo =
    fakeOverlayMountInfo +
    '13 10 0:33 / /mnt/durable rw,relatime - nfs4 10.10.0.2:/share rw\n';
  const nfsRes = verifyDurableVolumeForStatePath('/mnt/durable/rl.json', {
    platform: 'linux',
    resolvePath: (p) => p,
    readFile: (p) => (p === '/proc/self/mountinfo' ? nfsMountInfo : ''),
  });
  assert.equal(nfsRes.durable, true);
  assert.equal(nfsRes.fsType, 'nfs4');

  const prodOverlayCfg = getServerAiConfig({
    NODE_ENV: 'production',
    TRUSTED_PROXY_CIDRS: '127.0.0.1/32',
    RATE_LIMIT_STATE_PATH: '/app/data/rl.json',
  });
  assert.throws(
    () =>
      validateDeploymentStoragePolicy(prodOverlayCfg, {
        verifyDurableVolume: () => overlayRes,
      }),
    (err: unknown) =>
      err instanceof DeploymentPolicyError &&
      err.code === 'EPHEMERAL_OR_UNVERIFIED_STORAGE',
  );
});

test('Persistencia atómica: fallo de escritura activa bloqueo 503 fail-closed y round-trip/corrupción preservan integridad', async () => {
  const dir = makeTempDir();
  const statePath = path.join(dir, 'state.json');

  try {
    resetRateLimiterStateForTests({ statePath });
    const rl = checkAndConsumeIpRateLimit('203.0.113.10', BASE_NOW_MS);
    assert.equal(rl.allowed, true);
    const activeRes = reserveTokenBudget(1_200, {
      operationKind: 'edit',
      nowMs: BASE_NOW_MS,
    });
    assert.equal(activeRes.reserved, true);
    assert.equal(fs.existsSync(statePath), true);

    // Simular reinicio cargando desde disco: la reserva activa en vuelo se promueve a pendingTokens
    const rawSaved = fs.readFileSync(statePath, 'utf8');
    resetRateLimiterStateForTests({ statePath });
    const initRes = initializeRateLimiterPersistence(BASE_NOW_MS + 1_000);
    assert.equal(initRes.restored, true);
    assert.equal(initRes.promotedReservations, 1);

    const quotaAfterRestart = getQuotaSnapshot(BASE_NOW_MS + 1_000);
    assert.equal(quotaAfterRestart.pendingTokens, 1_200);
    assert.equal(quotaAfterRestart.reservedTokens, 0);

    // Snapshot corrupto o sobre-capacidad NO muta el estado activo previo y activa PERSISTENCE_CORRUPT_LOCK
    const corruptParsed = JSON.parse(rawSaved) as Record<string, unknown>;
    corruptParsed.version = 99;
    assert.throws(
      () => restoreRateLimiterStateFromSnapshot(JSON.stringify(corruptParsed), BASE_NOW_MS),
      (err: unknown) =>
        err instanceof PersistenceError &&
        err.code === 'PERSISTENCE_CORRUPT_LOCK',
    );
    assert.equal(isPersistenceLocked().code, 'PERSISTENCE_CORRUPT_LOCK');
    assert.equal(getQuotaSnapshot(BASE_NOW_MS + 1_000).pendingTokens, 1_200);

    // Fallo de escritura activa PERSISTENCE_UNAVAILABLE_LOCK y responde HTTP 503 en rutas protegidas
    resetRateLimiterStateForTests({
      statePath,
      writeFileFn: () => {
        throw new Error('ENOSPC: no space left on device');
      },
    });
    assert.throws(
      () => persistRateLimiterStateOrLock(BASE_NOW_MS),
      (err: unknown) =>
        err instanceof PersistenceError &&
        err.code === 'PERSISTENCE_UNAVAILABLE_LOCK',
    );
    assert.equal(isPersistenceLocked().code, 'PERSISTENCE_UNAVAILABLE_LOCK');

    const cfg = getServerAiConfig({
      NODE_ENV: 'development',
      TRUST_PROXY_DISABLED: 'true',
    });
    await withExpressServer(cfg, async (baseUrl) => {
      // Authenticate first: /api/ai is intentionally protected by requireSession.
      const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: baseUrl,
        },
        body: JSON.stringify({ password: 'test-password-only' }),
      });
      assert.equal(loginRes.status, 200, 'El login de prueba debe crear una sesión válida.');
      const loginData = (await loginRes.json()) as { csrfToken: string };
      const sessionCookie = loginRes.headers.get('set-cookie')?.split(';', 1)[0];
      assert.ok(sessionCookie, 'El login debe devolver la cookie de sesión.');

      const validateRes = await fetch(`${baseUrl}/api/ai/models/validate`, {
        method: 'POST',
        headers: {
          Cookie: sessionCookie,
          Origin: baseUrl,
          'X-CSRF-Token': loginData.csrfToken,
        },
      });
      assert.equal(validateRes.status, 503);
      const valBody = (await validateRes.json()) as { code: string };
      assert.equal(valBody.code, 'PERSISTENCE_UNAVAILABLE_LOCK');
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Concurrencia determinista: idempotencia en vuelo comparte resultado o devuelve 409 ante conflicto sin temporizadores', async () => {
  resetRateLimiterStateForTests();
  const gate = createDeferred<{ status: number; body: unknown }>();
  let execCalls = 0;

  const hashA = computePayloadSha256({ instruction: 'Cambiar color', target: 'A' });
  const hashB = computePayloadSha256({ instruction: 'Borrar todo', target: 'B' });

  const firstPromise = runWithIdempotencyLock(
    '198.51.100.1:req-100',
    hashA,
    async () => {
      execCalls += 1;
      return gate.promise;
    },
    BASE_NOW_MS,
  );

  const duplicateConcurrent = runWithIdempotencyLock(
    '198.51.100.1:req-100',
    hashA,
    async () => {
      execCalls += 1;
      return { status: 200, body: { unexpected: true } };
    },
    BASE_NOW_MS,
  );

  // Conflicto con mismo key y payloadHash distinto debe resolver inmediatamente HTTP 409 sin esperar al gate
  const conflictImmediate = await runWithIdempotencyLock(
    '198.51.100.1:req-100',
    hashB,
    async () => {
      execCalls += 1;
      return { status: 200, body: { unexpected: true } };
    },
    BASE_NOW_MS,
  );
  assert.equal(conflictImmediate.status, 409);
  assert.equal(execCalls, 1);

  gate.resolve({ status: 200, body: { reply: 'ok' } });
  const [res1, res2] = await Promise.all([firstPromise, duplicateConcurrent]);
  assert.equal(res1.status, 200);
  assert.equal(res1.deduplicated, false);
  assert.equal(res2.status, 200);
  assert.equal(res2.deduplicated, true);
  assert.equal(getRateLimiterDiagnostics().inFlightKeys.length, 0);

  // Errores 500/400 y excepciones síncronas NO se cachean y limpian inFlightRequests
  await assert.rejects(() =>
    runWithIdempotencyLock(
      '198.51.100.1:req-sync-throw',
      hashA,
      () => {
        throw new Error('boom');
      },
      BASE_NOW_MS,
    ),
  );
  assert.equal(getRateLimiterDiagnostics().inFlightKeys.length, 0);

  const transientRes = await runWithIdempotencyLock(
    '198.51.100.1:req-503',
    hashA,
    async () => ({ status: 503, body: { error: 'busy' } }),
    BASE_NOW_MS,
  );
  assert.equal(transientRes.status, 503);
  assert.equal(
    getRateLimiterDiagnostics().completedIdempotencyKeys.includes(
      '198.51.100.1:req-503',
    ),
    false,
  );
});

test('Cuotas concurrentes, idempotencia de commitTokenReservation, límites sin evicción y errores ambiguos Gemini', async () => {
  resetRateLimiterStateForTests({ protectedIpCap: 3 });

  // 1) Reservas concurrentes nunca superan 500.000 tokens
  const attempts = await Promise.all(
    Array.from({ length: 12 }, () =>
      Promise.resolve().then(() =>
        reserveTokenBudget(50_000, { operationKind: 'edit', nowMs: BASE_NOW_MS }),
      ),
    ),
  );
  const granted = attempts.filter((a) => a.reserved);
  const denied = attempts.filter((a) => !a.reserved);
  assert.equal(granted.length, 10);
  assert.equal(denied.length, 2);
  assert.equal(getQuotaSnapshot(BASE_NOW_MS).usedTokens, 500_000);

  // 2) commitTokenReservation es estrictamente idempotente y respeta consumo real mayor a la reserva
  if (granted[0].reserved) {
    commitTokenReservation(granted[0].reservationId, { confirmedTokens: 55_000 }, BASE_NOW_MS);
    commitTokenReservation(granted[0].reservationId, { confirmedTokens: 55_000 }, BASE_NOW_MS);
    assert.equal(getQuotaSnapshot(BASE_NOW_MS).confirmedTokens, 55_000);
    assert.equal(getQuotaSnapshot(BASE_NOW_MS).reservedTokens, 450_000);
  }

  // 3) Rate limiter sin evicción: llenar capacidad protegida rechaza nuevas IPs fail-closed sin expulsar buckets activos
  resetRateLimiterStateForTests({ protectedIpCap: 2 });
  assert.equal(checkAndConsumeIpRateLimit('198.51.100.1', BASE_NOW_MS).allowed, true);
  assert.equal(checkAndConsumeIpRateLimit('198.51.101.1', BASE_NOW_MS).allowed, true);
  const capDenied = checkAndConsumeIpRateLimit('198.51.102.1', BASE_NOW_MS);
  assert.equal(capDenied.allowed, false);
  assert.equal(capDenied.reason, 'capacity-exhausted');

  // 4) Gemini SDK con error ambiguo 503 retiene pendingTokens conservadores y contabiliza múltiples llamadas
  resetRateLimiterStateForTests();
  clearModelValidationCacheForTests();
  const fakeAiFailover: GeminiClientLike = {
    models: {
      get: async () => ({}),
      countTokens: async () => ({ totalTokens: 100 }),
      generateContent: async ({ model }) => {
        if (model === 'gemini-4-hydrogen') {
          const err = new Error('upstream 503 unavailable') as Error & {
            status: number;
          };
          err.status = 503;
          throw err;
        }
        return {
          text: JSON.stringify({
            reply: 'Actualizado',
            summary: 'Ajuste',
            patches: [],
          }),
          usageMetadata: {
            promptTokenCount: 150,
            candidatesTokenCount: 25,
            totalTokenCount: 175,
          },
        };
      },
    },
  };

  const out = await generateDesignDiffWithFailover({
    instruction: 'Explica el diseño actual',
    targetVersion: 'A',
    variants: [
      {
        versionId: 'A',
        entryFile: 'index.html',
        files: [{ path: 'index.html', type: 'html', content: '<h1>Hola</h1>' }],
      },
    ],
    conversationHistory: [],
    webSearchEnabled: false,
    aiClientOverride: fakeAiFailover,
  });
  assert.equal(out.modelUsed, 'gemini-3.1-flash-lite');
  const qAfter = getQuotaSnapshot();
  assert.ok(qAfter.pendingTokens >= 8_000, 'Error 503 ambiguo debe retener pendingTokens conservadores');
  assert.equal(qAfter.confirmedTokens, 175);

  // Validación también respeta cache HMAC y reserva presupuesto por modelo
  const valReport = await validateConfiguredModels({
    aiClientOverride: fakeAiFailover,
    nowMs: BASE_NOW_MS,
    bypassCache: true,
  });
  assert.equal(valReport.primaryAvailable, false);
  assert.equal(valReport.results.length, 3);
});
