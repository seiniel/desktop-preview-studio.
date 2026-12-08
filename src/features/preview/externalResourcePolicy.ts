export const STORAGE_WARNING_BYTES = 40 * 1024 * 1024; // 40 MB
export const STORAGE_LIMIT_BYTES = 50 * 1024 * 1024; // 50 MB
export const MAX_CHECKPOINTS_PER_VERSION = 20;

export const ALLOWED_EXTERNAL_CSS_HOSTS: readonly string[] = [
  'fonts.googleapis.com',
  'cdn.jsdelivr.net',
  'unpkg.com',
  'cdnjs.cloudflare.com',
];

export type StaticTextExtension = 'html' | 'css' | 'js' | 'other';

const TEXT_EXTENSIONS = new Set([
  '.html',
  '.htm',
  '.css',
  '.js',
  '.mjs',
  '.cjs',
  '.json',
  '.svg',
  '.txt',
]);

const ASSET_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.ico',
  '.avif',
  '.woff2',
  '.woff',
  '.ttf',
  '.otf',
]);

export function getFileExtension(path: string): string {
  const clean = path.split(/[?#]/)[0].toLowerCase();
  const dot = clean.lastIndexOf('.');
  return dot >= 0 ? clean.slice(dot) : '';
}

export function isZipFileName(name: string): boolean {
  return getFileExtension(name) === '.zip';
}

export function isTextProjectExtension(ext: string): boolean {
  return TEXT_EXTENSIONS.has(ext);
}

export function isSupportedAssetExtension(ext: string): boolean {
  return ASSET_EXTENSIONS.has(ext);
}

export function classifyTextFileType(path: string): StaticTextExtension {
  const ext = getFileExtension(path);
  if (ext === '.html' || ext === '.htm') {
    return 'html';
  }
  if (ext === '.css') {
    return 'css';
  }
  if (ext === '.js' || ext === '.mjs' || ext === '.cjs') {
    return 'js';
  }
  return 'other';
}

/**
 * Normaliza rutas de archivos importados eliminando prefijos inseguros o traversal (../).
 */
export function normalizeProjectPath(rawPath: string): string | null {
  const replaced = rawPath.replace(/\\/g, '/').trim();
  if (!replaced || replaced.includes('\0')) {
    return null;
  }
  const segments = replaced.split('/');
  const safeSegments: string[] = [];
  for (const seg of segments) {
    if (!seg || seg === '.') {
      continue;
    }
    if (seg === '..') {
      return null;
    }
    safeSegments.push(seg);
  }
  if (safeSegments.length === 0) {
    return null;
  }
  return safeSegments.join('/');
}

export function resolveRelativeProjectPath(
  baseFilePath: string,
  targetRef: string,
): string | null {
  const cleanRef = targetRef.split(/[?#]/)[0].trim();
  if (!cleanRef || cleanRef.startsWith('#')) {
    return null;
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(cleanRef) || cleanRef.startsWith('//')) {
    return null;
  }

  if (cleanRef.startsWith('/')) {
    return normalizeProjectPath(cleanRef.slice(1));
  }

  const baseDirParts = baseFilePath.split('/').slice(0, -1);
  const combined = [...baseDirParts, ...cleanRef.split('/')];
  const resolved: string[] = [];
  for (const part of combined) {
    if (!part || part === '.') {
      continue;
    }
    if (part === '..') {
      if (resolved.length === 0) {
        return null;
      }
      resolved.pop();
    } else {
      resolved.push(part);
    }
  }
  return resolved.length > 0 ? resolved.join('/') : null;
}

export function isValidExternalPreviewUrl(rawUrl: string): {
  valid: boolean;
  normalized?: string;
  error?: string;
} {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, error: 'Introduce una URL válida.' };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return {
        valid: false,
        error: 'Solo se permiten URLs con protocolo http:// o https://.',
      };
    }
    return { valid: true, normalized: parsed.toString() };
  } catch {
    return {
      valid: false,
      error: 'La URL introducida no tiene un formato válido (ej. https://ejemplo.com).',
    };
  }
}

export function isHttpsUrl(rawRef: string): boolean {
  try {
    const parsed = new URL(rawRef);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isAllowedExternalCssUrl(rawRef: string): boolean {
  try {
    const parsed = new URL(rawRef);
    if (parsed.protocol !== 'https:') {
      return false;
    }
    const hostname = parsed.hostname.toLowerCase();
    return ALLOWED_EXTERNAL_CSS_HOSTS.some(
      (allowed) => hostname === allowed || hostname.endsWith(`.${allowed}`),
    );
  } catch {
    return false;
  }
}
