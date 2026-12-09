import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const EPHEMERAL_PREFIXES = ['/tmp', '/var/tmp', '/dev/shm'];

function extractContainerEnvMap(container) {
  const envList = Array.isArray(container?.env) ? container.env : [];
  const map = new Map();
  for (const item of envList) {
    if (item && typeof item.name === 'string') {
      map.set(item.name, typeof item.value === 'string' ? item.value : '');
    }
  }
  return map;
}

function parseIpv4Uint32(ip) {
  if (!net.isIPv4(ip)) {
    return null;
  }
  const parts = ip.split('.').map(Number);
  return (
    ((parts[0] << 24) >>> 0) +
    ((parts[1] << 16) >>> 0) +
    ((parts[2] << 8) >>> 0) +
    (parts[3] >>> 0)
  );
}

function isIpv4InCidr(ipUint32, netAddr, prefix) {
  const netUint32 = parseIpv4Uint32(netAddr);
  if (netUint32 === null) {
    return false;
  }
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return (ipUint32 & mask) === (netUint32 & mask);
}

function validateCidrEntry(rawEntry) {
  const trimmed = String(rawEntry ?? '').trim();
  if (!trimmed) {
    return 'CIDR vacío en TRUSTED_PROXY_CIDRS.';
  }
  const parts = trimmed.split('/');
  if (parts.length > 2) {
    return `CIDR inválido "${trimmed}".`;
  }
  const rawIp = parts[0].trim();
  const ver = net.isIP(rawIp);
  if (ver === 0) {
    return `IP inválida en CIDR "${trimmed}".`;
  }
  const maxPrefix = ver === 4 ? 32 : 128;
  const prefix = parts.length === 2 ? Number(parts[1].trim()) : maxPrefix;
  if (!Number.isInteger(prefix) || prefix <= 0 || prefix > maxPrefix) {
    return `Prefijo inválido o comodín en "${trimmed}".`;
  }
  if (ver === 4) {
    const ipInt = parseIpv4Uint32(rawIp);
    const mask = (0xffffffff << (32 - prefix)) >>> 0;
    if (((ipInt & mask) >>> 0) !== ipInt) {
      return `CIDR no canónico "${trimmed}".`;
    }
    if (prefix < 16) {
      return `CIDR IPv4 demasiado amplio "${trimmed}" (mínimo /16).`;
    }
    const isPrivate =
      isIpv4InCidr(ipInt, '10.0.0.0', 8) ||
      isIpv4InCidr(ipInt, '172.16.0.0', 12) ||
      isIpv4InCidr(ipInt, '192.168.0.0', 16) ||
      isIpv4InCidr(ipInt, '169.254.0.0', 16) ||
      isIpv4InCidr(ipInt, '100.64.0.0', 10);
    if (isPrivate && prefix < 24) {
      return `No se permite confiar en redes privadas completas ("${trimmed}").`;
    }
  } else {
    if (prefix < 32) {
      return `CIDR IPv6 demasiado amplio "${trimmed}" (mínimo /32).`;
    }
    const bl = new net.BlockList();
    bl.addSubnet('fc00::', 7, 'ipv6');
    bl.addSubnet('fe80::', 10, 'ipv6');
    if (bl.check(rawIp, 'ipv6') && prefix < 64) {
      return `No se permite confiar en bloques IPv6 privados/link-local amplios ("${trimmed}").`;
    }
  }
  return null;
}

function classifyVolume(volume) {
  if (!volume || typeof volume !== 'object') {
    return { durable: false, type: 'unknown', reason: 'Definición de volumen inválida.' };
  }
  if (volume.emptyDir !== undefined) {
    return {
      durable: false,
      type: 'emptyDir',
      reason: 'El volumen usa emptyDir (memoria temporal/ephemeral), se pierde al reiniciar la instancia.',
    };
  }
  if (volume.cloudStorage !== undefined || volume.gcs !== undefined) {
    return {
      durable: false,
      type: 'cloudStorage',
      reason:
        'Cloud Storage FUSE (cloudStorage) no garantiza atomicidad POSIX ni fsync(dir) durable ante escrituras/reinicios de cuotas.',
    };
  }
  if (volume.secret !== undefined || volume.configMap !== undefined) {
    return {
      durable: false,
      type: 'read-only-config',
      reason: 'Los volúmenes Secret/ConfigMap son de solo lectura.',
    };
  }
  if (volume.nfs && typeof volume.nfs.server === 'string' && volume.nfs.server.trim()) {
    return {
      durable: true,
      type: 'nfs',
      reason: `Volumen NFS persistente (${volume.nfs.server}:${volume.nfs.path ?? '/'}).`,
    };
  }
  return {
    durable: false,
    type: 'unverified',
    reason: 'Tipo de volumen sin garantías verificables de persistencia POSIX durable.',
  };
}

export function verifyCloudRunServiceDescriptor(serviceJson) {
  const errors = [];
  const warnings = [];

  if (!serviceJson || typeof serviceJson !== 'object') {
    return {
      ok: false,
      errors: ['El descriptor del servicio Cloud Run está vacío o no es un objeto JSON válido.'],
      warnings,
      effective: null,
    };
  }

  // Soporta formato Cloud Run Knative v1 (gcloud run services describe --format=json)
  // y Cloud Run Admin API v2.
  const isV1 = Boolean(serviceJson?.spec?.template);
  const isV2 = Boolean(serviceJson?.template);
  if (!isV1 && !isV2) {
    return {
      ok: false,
      errors: [
        'Formato desconocido de servicio Cloud Run: faltan spec.template (v1) y template (v2).',
      ],
      warnings,
      effective: null,
    };
  }

  let rawMaxInstances = null;
  let containers = [];
  let volumes = [];

  if (isV1) {
    const ann = serviceJson.spec.template?.metadata?.annotations ?? {};
    rawMaxInstances = ann['autoscaling.knative.dev/maxScale'] ?? null;
    containers = Array.isArray(serviceJson.spec.template?.spec?.containers)
      ? serviceJson.spec.template.spec.containers
      : [];
    volumes = Array.isArray(serviceJson.spec.template?.spec?.volumes)
      ? serviceJson.spec.template.spec.volumes
      : [];
  } else {
    rawMaxInstances = serviceJson.template?.scaling?.maxInstanceCount ?? null;
    containers = Array.isArray(serviceJson.template?.containers)
      ? serviceJson.template.containers
      : [];
    volumes = Array.isArray(serviceJson.template?.volumes)
      ? serviceJson.template.volumes
      : [];
  }

  const primaryContainer = containers[0];
  if (!primaryContainer) {
    return {
      ok: false,
      errors: ['El servicio Cloud Run no declara ningún contenedor en el template efectivo.'],
      warnings,
      effective: null,
    };
  }

  const envMap = extractContainerEnvMap(primaryContainer);
  const storageMode = (envMap.get('RATE_LIMIT_STORAGE_MODE') ?? 'local')
    .trim()
    .toLowerCase();

  if (storageMode === 'shared') {
    errors.push(
      'RATE_LIMIT_STORAGE_MODE=shared no está soportado porque no existe implementación real de Redis/DB transaccional.',
    );
  } else if (storageMode !== 'local') {
    errors.push(`RATE_LIMIT_STORAGE_MODE inválido: "${storageMode}".`);
  }

  const parsedMaxInstances =
    rawMaxInstances === null || rawMaxInstances === undefined || rawMaxInstances === ''
      ? null
      : Number(rawMaxInstances);

  if (storageMode === 'local') {
    if (parsedMaxInstances !== 1) {
      errors.push(
        `Configuración efectiva insegura de Cloud Run: maxScale/maxInstanceCount=${String(
          rawMaxInstances ?? 'sin definir (por defecto hasta 100 instancias)',
        )}. Con almacenamiento local es obligatorio max-instances=1 en el servicio Cloud Run real.`,
      );
    }
  }

  const statePath = (envMap.get('RATE_LIMIT_STATE_PATH') ?? '').trim();
  const volumeMounts = Array.isArray(primaryContainer.volumeMounts)
    ? primaryContainer.volumeMounts
    : [];
  const volumeByName = new Map(
    volumes
      .filter((v) => v && typeof v.name === 'string')
      .map((v) => [v.name, v]),
  );

  let matchedVolumeInfo = null;
  if (!statePath) {
    errors.push(
      'Falta RATE_LIMIT_STATE_PATH en el contenedor efectivo de Cloud Run; en producción no puede operarse sin almacenamiento durable verificado.',
    );
  } else if (!path.posix.isAbsolute(statePath)) {
    errors.push(`RATE_LIMIT_STATE_PATH="${statePath}" debe ser una ruta absoluta.`);
  } else if (
    EPHEMERAL_PREFIXES.some(
      (p) => statePath === p || statePath.startsWith(`${p}/`),
    )
  ) {
    errors.push(
      `RATE_LIMIT_STATE_PATH="${statePath}" apunta a un directorio efímero del contenedor.`,
    );
  } else {
    let bestMount = null;
    let bestLen = -1;
    for (const vm of volumeMounts) {
      const mp = typeof vm?.mountPath === 'string' ? vm.mountPath.trim() : '';
      if (!mp) {
        continue;
      }
      const matches =
        statePath === mp ||
        statePath.startsWith(mp.endsWith('/') ? mp : `${mp}/`);
      if (matches && mp.length > bestLen) {
        bestMount = vm;
        bestLen = mp.length;
      }
    }
    if (!bestMount) {
      errors.push(
        `RATE_LIMIT_STATE_PATH="${statePath}" apunta al rootfs efímero (overlay) del contenedor Cloud Run; no corresponde a ningún volumeMount persistente.`,
      );
    } else {
      const volDef = volumeByName.get(bestMount.name);
      const classified = classifyVolume(volDef);
      matchedVolumeInfo = {
        mountPath: bestMount.mountPath,
        volumeName: bestMount.name,
        ...classified,
      };
      if (!classified.durable) {
        errors.push(
          `El volumen montado en "${bestMount.mountPath}" (${classified.type}) no garantiza persistencia durable: ${classified.reason}`,
        );
      }
      if (bestMount.readOnly === true) {
        errors.push(`El volumen "${bestMount.mountPath}" está montado como solo lectura.`);
      }
    }
  }

  const trustHops = (envMap.get('TRUST_PROXY_HOPS') ?? '').trim();
  const trustDisabled =
    (envMap.get('TRUST_PROXY_DISABLED') ?? '').trim().toLowerCase() === 'true';
  const trustedCidrsRaw = (envMap.get('TRUSTED_PROXY_CIDRS') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (trustHops) {
    errors.push('TRUST_PROXY_HOPS está prohibido en producción.');
  } else if (trustDisabled && trustedCidrsRaw.length > 0) {
    errors.push('No se puede combinar TRUST_PROXY_DISABLED=true con TRUSTED_PROXY_CIDRS.');
  } else if (!trustDisabled) {
    if (trustedCidrsRaw.length === 0) {
      errors.push(
        'Falta TRUSTED_PROXY_CIDRS en el contenedor Cloud Run (se exigen CIDR específicos y validados o TRUST_PROXY_DISABLED=true).',
      );
    } else {
      for (const cidr of trustedCidrsRaw) {
        const cidrErr = validateCidrEntry(cidr);
        if (cidrErr) {
          errors.push(cidrErr);
        }
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    effective: {
      storageMode,
      maxInstances: parsedMaxInstances,
      statePath: statePath || null,
      matchedVolume: matchedVolumeInfo,
      trustedCidrs: trustedCidrsRaw,
      trustProxyDisabled: trustDisabled,
    },
  };
}

function parseCliArgs(argv) {
  const args = new Map();
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith('--') && i + 1 < argv.length) {
      args.set(token.slice(2), argv[i + 1]);
      i += 1;
    }
  }
  return args;
}

function runCli() {
  const args = parseCliArgs(process.argv.slice(2));
  const serviceJsonPath = args.get('service-json');
  const serviceName = args.get('service') || process.env.CLOUD_RUN_SERVICE;
  const region = args.get('region') || process.env.CLOUD_RUN_REGION;
  const project = args.get('project') || process.env.GOOGLE_CLOUD_PROJECT;

  let rawJsonText = '';
  try {
    if (serviceJsonPath) {
      rawJsonText = fs.readFileSync(path.resolve(serviceJsonPath), 'utf8');
    } else {
      if (!serviceName || !region) {
        console.error(
          'FAIL-CLOSED: Debes especificar --service <nombre> --region <región> (o --service-json <archivo>) para verificar la configuración efectiva en Cloud Run.',
        );
        process.exit(1);
      }
      const gcloudArgs = [
        'run',
        'services',
        'describe',
        serviceName,
        '--region',
        region,
        '--platform=managed',
        '--format=json',
      ];
      if (project) {
        gcloudArgs.push('--project', project);
      }
      rawJsonText = execFileSync('gcloud', gcloudArgs, {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    }
  } catch (err) {
    console.error(
      `FAIL-CLOSED: No se pudo inspeccionar el servicio Cloud Run: ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
    process.exit(1);
  }

  let parsedService;
  try {
    parsedService = JSON.parse(rawJsonText);
  } catch {
    console.error('FAIL-CLOSED: La salida de gcloud no es JSON válido.');
    process.exit(1);
  }

  const report = verifyCloudRunServiceDescriptor(parsedService);
  if (!report.ok) {
    console.error(
      JSON.stringify({ status: 'REJECTED', ...report }, null, 2),
    );
    process.exit(1);
  }

  console.log(JSON.stringify({ status: 'VERIFIED', ...report }, null, 2));
}

const isDirectEntry =
  Boolean(process.argv[1]) &&
  fs.realpathSync(process.argv[1]) ===
    fs.realpathSync(fileURLToPath(import.meta.url));

if (isDirectEntry) {
  runCli();
}
