import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export interface MountInfoEntry {
  mountPoint: string;
  fsType: string;
  mountSource: string;
}

export interface DurableVolumeCheckResult {
  durable: boolean;
  resolvedTargetPath: string;
  resolvedMountPoint: string | null;
  fsType: string | null;
  mountSource: string | null;
  reason: string;
}

const EPHEMERAL_OR_NON_POSIX_FS_TYPES = new Set([
  'overlay',
  'overlayfs',
  'tmpfs',
  'ramfs',
  'aufs',
  'squashfs',
  'devtmpfs',
  'proc',
  'sysfs',
  'fuse.gcsfuse',
  'gcsfuse',
]);

const VERIFIED_DURABLE_FS_TYPES = new Set([
  'ext2',
  'ext3',
  'ext4',
  'xfs',
  'btrfs',
  'zfs',
  'nfs',
  'nfs4',
]);

const EPHEMERAL_PATH_PREFIXES = ['/tmp', '/var/tmp', '/dev/shm'];

function unescapeProcMountPath(raw: string): string {
  return raw
    .replace(/\\040/g, ' ')
    .replace(/\\011/g, '\t')
    .replace(/\\012/g, '\n')
    .replace(/\\134/g, '\\');
}

export function parseProcMountInfo(content: string): MountInfoEntry[] {
  const entries: MountInfoEntry[] = [];
  for (const rawLine of content.split('\n')) {
    const line = rawLine.trim();
    if (!line) {
      continue;
    }
    const sepIdx = line.indexOf(' - ');
    if (sepIdx === -1) {
      continue;
    }
    const leftFields = line.slice(0, sepIdx).split(' ');
    const rightFields = line.slice(sepIdx + 3).split(' ');
    if (leftFields.length < 5 || rightFields.length < 2) {
      continue;
    }
    const mountPoint = unescapeProcMountPath(leftFields[4]);
    const fsType = rightFields[0];
    const mountSource = rightFields[1];
    if (mountPoint && fsType) {
      entries.push({ mountPoint, fsType, mountSource });
    }
  }
  return entries;
}

export function parseProcMounts(content: string): MountInfoEntry[] {
  const entries: MountInfoEntry[] = [];
  for (const rawLine of content.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }
    const fields = line.split(/\s+/);
    if (fields.length < 3) {
      continue;
    }
    const mountSource = fields[0];
    const mountPoint = unescapeProcMountPath(fields[1]);
    const fsType = fields[2];
    if (mountPoint && fsType) {
      entries.push({ mountPoint, fsType, mountSource });
    }
  }
  return entries;
}

function resolveDeepestExistingPath(targetPath: string): string {
  const abs = path.resolve(targetPath);
  const trailingParts: string[] = [];
  let cursor = abs;

  while (true) {
    if (fs.existsSync(cursor)) {
      const realExisting = fs.realpathSync(cursor);
      return trailingParts.length > 0
        ? path.join(realExisting, ...trailingParts.reverse())
        : realExisting;
    }
    const parent = path.dirname(cursor);
    if (parent === cursor) {
      return abs;
    }
    trailingParts.push(path.basename(cursor));
    cursor = parent;
  }
}

export function findDeepestMountForPath(
  resolvedPath: string,
  mounts: MountInfoEntry[],
): MountInfoEntry | null {
  let best: MountInfoEntry | null = null;
  let bestLen = -1;
  const normalizedTarget = resolvedPath.replace(/\\/g, '/');

  for (const entry of mounts) {
    const mp = entry.mountPoint.replace(/\\/g, '/');
    const matches =
      mp === '/' ||
      normalizedTarget === mp ||
      normalizedTarget.startsWith(mp.endsWith('/') ? mp : `${mp}/`);
    if (matches && mp.length > bestLen) {
      best = entry;
      bestLen = mp.length;
    }
  }
  return best;
}

function defaultReadMounts(readFile: (p: string) => string): MountInfoEntry[] {
  try {
    const mountInfo = readFile('/proc/self/mountinfo');
    const parsed = parseProcMountInfo(mountInfo);
    if (parsed.length > 0) {
      return parsed;
    }
  } catch {
    // Fallback to /proc/mounts below
  }
  try {
    const procMounts = readFile('/proc/mounts');
    return parseProcMounts(procMounts);
  } catch {
    return [];
  }
}

export function verifyDurableVolumeForStatePath(
  statePath: string,
  options?: {
    platform?: NodeJS.Platform;
    readFile?: (filePath: string) => string;
    resolvePath?: (targetPath: string) => string;
  },
): DurableVolumeCheckResult {
  const trimmed = statePath.trim();
  if (!trimmed) {
    return {
      durable: false,
      resolvedTargetPath: '',
      resolvedMountPoint: null,
      fsType: null,
      mountSource: null,
      reason: 'RATE_LIMIT_STATE_PATH está vacío.',
    };
  }

  if (!path.isAbsolute(trimmed)) {
    return {
      durable: false,
      resolvedTargetPath: trimmed,
      resolvedMountPoint: null,
      fsType: null,
      mountSource: null,
      reason:
        'RATE_LIMIT_STATE_PATH debe ser una ruta absoluta apuntando a un volumen persistente verificado.',
    };
  }

  const platform = options?.platform ?? process.platform;
  const resolveFn = options?.resolvePath ?? resolveDeepestExistingPath;
  let resolvedTargetPath: string;
  try {
    resolvedTargetPath = resolveFn(trimmed);
  } catch (err) {
    return {
      durable: false,
      resolvedTargetPath: trimmed,
      resolvedMountPoint: null,
      fsType: null,
      mountSource: null,
      reason: `No se pudo resolver la ruta física de RATE_LIMIT_STATE_PATH: ${
        err instanceof Error ? err.message : String(err)
      }`,
    };
  }

  for (const ephemeralPrefix of EPHEMERAL_PATH_PREFIXES) {
    if (
      resolvedTargetPath === ephemeralPrefix ||
      resolvedTargetPath.startsWith(`${ephemeralPrefix}/`)
    ) {
      return {
        durable: false,
        resolvedTargetPath,
        resolvedMountPoint: ephemeralPrefix,
        fsType: 'ephemeral-path',
        mountSource: null,
        reason: `La ruta "${resolvedTargetPath}" apunta a un directorio efímero (${ephemeralPrefix}) que se pierde al reiniciar o reemplazar el contenedor.`,
      };
    }
  }

  if (platform !== 'linux') {
    return {
      durable: false,
      resolvedTargetPath,
      resolvedMountPoint: null,
      fsType: platform,
      mountSource: null,
      reason: `No es posible verificar operativamente puntos de montaje POSIX en la plataforma "${platform}" mediante /proc/self/mountinfo.`,
    };
  }

  const readFileFn =
    options?.readFile ?? ((p: string) => fs.readFileSync(p, 'utf8'));
  const mounts = defaultReadMounts(readFileFn);
  if (mounts.length === 0) {
    return {
      durable: false,
      resolvedTargetPath,
      resolvedMountPoint: null,
      fsType: null,
      mountSource: null,
      reason:
        'No se pudo leer /proc/self/mountinfo ni /proc/mounts para verificar si el volumen es realmente persistente.',
    };
  }

  const matched = findDeepestMountForPath(resolvedTargetPath, mounts);
  if (!matched) {
    return {
      durable: false,
      resolvedTargetPath,
      resolvedMountPoint: null,
      fsType: null,
      mountSource: null,
      reason:
        'No se encontró ningún punto de montaje verificable para RATE_LIMIT_STATE_PATH.',
    };
  }

  const fsTypeLower = matched.fsType.toLowerCase();
  if (EPHEMERAL_OR_NON_POSIX_FS_TYPES.has(fsTypeLower)) {
    return {
      durable: false,
      resolvedTargetPath,
      resolvedMountPoint: matched.mountPoint,
      fsType: matched.fsType,
      mountSource: matched.mountSource,
      reason: `El volumen en "${matched.mountPoint}" usa el sistema de archivos "${matched.fsType}", que es efímero o carece de atomicidad/bloqueo POSIX durable en contenedor Cloud Run.`,
    };
  }

  if (!VERIFIED_DURABLE_FS_TYPES.has(fsTypeLower)) {
    return {
      durable: false,
      resolvedTargetPath,
      resolvedMountPoint: matched.mountPoint,
      fsType: matched.fsType,
      mountSource: matched.mountSource,
      reason: `Tipo de sistema de archivos no reconocido o no verificado como durable en producción: "${matched.fsType}" en "${matched.mountPoint}".`,
    };
  }

  return {
    durable: true,
    resolvedTargetPath,
    resolvedMountPoint: matched.mountPoint,
    fsType: matched.fsType,
    mountSource: matched.mountSource,
    reason: `Volumen verificado (${matched.fsType} montado en ${matched.mountPoint}).`,
  };
}

export function verifyStateFileWritableAndFsyncable(statePath: string): void {
  const resolved = path.resolve(statePath);
  const parentDir = path.dirname(resolved);
  fs.mkdirSync(parentDir, { recursive: true, mode: 0o700 });

  const probeTmp = `${resolved}.${process.pid}.${crypto.randomUUID()}.probe`;
  let fd: number | null = null;
  try {
    fd = fs.openSync(probeTmp, 'wx', 0o600);
    fs.writeSync(fd, Buffer.from('probe\n', 'utf8'));
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;
    fs.unlinkSync(probeTmp);

    const dirFd = fs.openSync(parentDir, 'r');
    try {
      fs.fsyncSync(dirFd);
    } finally {
      fs.closeSync(dirFd);
    }
  } catch (err) {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // best effort close
      }
    }
    try {
      if (fs.existsSync(probeTmp)) {
        fs.unlinkSync(probeTmp);
      }
    } catch {
      // best effort cleanup
    }
    throw err;
  }
}
