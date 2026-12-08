import type {
  BinaryAssetRef,
  DesignVersion,
  ProjectFile,
  StoredBlobRecord,
  TextProjectFile,
} from '../../version-b/types';
import {
  isAllowedExternalCssUrl,
  isHttpsUrl,
  normalizeProjectPath,
  resolveRelativeProjectPath,
} from './externalResourcePolicy';
import { buildPreviewRuntimeScript } from './previewRuntimeScript';

export interface PreviewBundleResult {
  html: string;
  objectUrls: string[];
  blockedExternalCss: string[];
  blockedExternalScripts: string[];
  warnings: string[];
}

function isTextFile(file: ProjectFile): file is TextProjectFile {
  return file.type !== 'asset';
}

function isAssetFile(file: ProjectFile): file is BinaryAssetRef {
  return file.type === 'asset';
}

function escapeStyleClose(cssText: string): string {
  return cssText.replace(/<\/style/gi, '<\\/style');
}

function escapeScriptClose(jsText: string): string {
  return jsText.replace(/<\/script/gi, '<\\/script');
}

function isRelativeLocalReference(ref: string): boolean {
  const trimmed = ref.trim();
  if (
    !trimmed ||
    trimmed.startsWith('#') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('about:') ||
    trimmed.startsWith('//') ||
    /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)
  ) {
    return false;
  }
  return true;
}

const MAX_INLINE_DATA_URL_BYTES = 12 * 1024 * 1024;

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

async function blobToDataUrl(blob: Blob, fallbackMime: string): Promise<string> {
  if (typeof FileReader !== 'undefined') {
    try {
      return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === 'string' && reader.result.startsWith('data:')) {
            resolve(reader.result);
          } else {
            reject(new Error('FileReader sin data URL'));
          }
        };
        reader.onerror = () => reject(reader.error ?? new Error('FileReader error'));
        reader.readAsDataURL(blob);
      });
    } catch {
      // Continuar con respaldo ArrayBuffer -> base64
    }
  }
  const buffer = await blob.arrayBuffer();
  const mime = (blob.type || fallbackMime || 'application/octet-stream').trim();
  return `data:${mime};base64,${arrayBufferToBase64(buffer)}`;
}

function rewriteCssContent(options: {
  cssText: string;
  cssFilePath: string;
  resolveLocalAssetUrl: (fromPath: string, ref: string) => string | null;
  blockedExternalCss: Set<string>;
  warnings: Set<string>;
}): string {
  const {
    cssText,
    cssFilePath,
    resolveLocalAssetUrl,
    blockedExternalCss,
    warnings,
  } = options;

  // Validar @import externos en CSS
  let processed = cssText.replace(
    /@import\s+(?:url\(\s*)?['"]?([^'")\s]+)['"]?\s*\)?[^;]*;/gi,
    (fullMatch, rawRef: string) => {
      const ref = rawRef.trim();
      const localUrl = resolveLocalAssetUrl(cssFilePath, ref);
      if (localUrl) {
        return `@import url("${localUrl}");`;
      }
      if (/^https?:/i.test(ref)) {
        if (isAllowedExternalCssUrl(ref)) {
          return fullMatch;
        }
        blockedExternalCss.add(ref);
        warnings.add(`CSS externo bloqueado por dominio no autorizado: ${ref}`);
        return '/* @import externo bloqueado por política de seguridad */';
      }
      return '/* @import no resuelto */';
    },
  );

  // Resolver url(...) locales primero y permitir imágenes/fuentes HTTPS
  processed = processed.replace(
    /url\(\s*(['"]?)([^'")]+)\1\s*\)/gi,
    (fullMatch, quote: string, rawRef: string) => {
      const ref = rawRef.trim();
      if (!ref || ref.startsWith('data:') || ref.startsWith('#') || ref.startsWith('blob:')) {
        return fullMatch;
      }
      const localUrl = resolveLocalAssetUrl(cssFilePath, ref);
      if (localUrl) {
        return `url("${localUrl}")`;
      }
      if (isHttpsUrl(ref)) {
        return `url(${quote}${ref}${quote})`;
      }
      if (/^http:/i.test(ref)) {
        warnings.add(`Recurso CSS HTTP no seguro bloqueado: ${ref}`);
        return 'none';
      }
      if (/^(?:javascript|vbscript):/i.test(ref)) {
        return 'none';
      }
      if (isRelativeLocalReference(ref)) {
        warnings.add(`Recurso CSS local no encontrado en el proyecto: ${ref}`);
      }
      return fullMatch;
    },
  );

  return processed;
}

function assemblePreviewBundle(options: {
  version: DesignVersion;
  blobsByHash: Map<string, StoredBlobRecord>;
  inlinedDataUrlByHash: Map<string, string>;
  previewId: string;
  studioOrigin: string;
  allowedExternalScripts: string[];
}): PreviewBundleResult {
  const {
    version,
    blobsByHash,
    inlinedDataUrlByHash,
    previewId,
    studioOrigin,
    allowedExternalScripts,
  } = options;

  const objectUrls: string[] = [];
  const blockedExternalCss = new Set<string>();
  const blockedExternalScripts = new Set<string>();
  const warnings = new Set<string>();
  const allowedScriptSet = new Set(allowedExternalScripts);

  const textFilesByPath = new Map<string, TextProjectFile>();
  const assetFilesByPath = new Map<string, BinaryAssetRef>();
  const assetUrlCache = new Map<string, string>();

  for (const file of version.files) {
    const normalized = normalizeProjectPath(file.path);
    if (!normalized) {
      continue;
    }
    if (isTextFile(file)) {
      textFilesByPath.set(normalized, { ...file, path: normalized });
    } else if (isAssetFile(file)) {
      assetFilesByPath.set(normalized, { ...file, path: normalized });
    }
  }

  const getAssetUrlForFile = (filePath: string): string | null => {
    const cached = assetUrlCache.get(filePath);
    if (cached) {
      return cached;
    }

    const asset = assetFilesByPath.get(filePath);
    if (asset) {
      const inlinedDataUrl = inlinedDataUrlByHash.get(asset.blobHash);
      if (inlinedDataUrl) {
        assetUrlCache.set(filePath, inlinedDataUrl);
        return inlinedDataUrl;
      }
      const record = blobsByHash.get(asset.blobHash);
      if (!record) {
        return null;
      }
      const url = URL.createObjectURL(record.blob);
      objectUrls.push(url);
      assetUrlCache.set(filePath, url);
      return url;
    }

    const textFile = textFilesByPath.get(filePath);
    if (textFile) {
      const lower = filePath.toLowerCase();
      if (lower.endsWith('.svg')) {
        const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(textFile.content)}`;
        assetUrlCache.set(filePath, dataUrl);
        return dataUrl;
      }
      let mime: string | null = null;
      if (lower.endsWith('.css')) {
        mime = 'text/css';
      } else if (lower.endsWith('.js') || lower.endsWith('.mjs')) {
        mime = 'application/javascript';
      }
      if (mime) {
        const dataUrl = `data:${mime};charset=utf-8,${encodeURIComponent(textFile.content)}`;
        assetUrlCache.set(filePath, dataUrl);
        return dataUrl;
      }
    }

    return null;
  };

  const resolveLocalAssetUrl = (fromPath: string, rawRef: string): string | null => {
    const hashIdx = rawRef.indexOf('#');
    const pathPart = hashIdx >= 0 ? rawRef.slice(0, hashIdx) : rawRef;
    const fragment = hashIdx >= 0 ? rawRef.slice(hashIdx) : '';
    const targetPath = resolveRelativeProjectPath(fromPath, pathPart);
    if (!targetPath) {
      return null;
    }
    const resolved = getAssetUrlForFile(targetPath);
    return resolved ? `${resolved}${fragment}` : null;
  };

  const entryPath =
    normalizeProjectPath(version.entryFile) ??
    Array.from(textFilesByPath.keys()).find((p) =>
      p.toLowerCase().endsWith('.html'),
    ) ??
    'index.html';

  const entryFile = textFilesByPath.get(entryPath);
  const rawHtml =
    entryFile?.content ??
    `<!doctype html><html lang="es"><head><meta charset="UTF-8" /></head><body style="background:#0F1012;color:#F5F5F5;font-family:system-ui,sans-serif;padding:48px;"><h1>Sin archivo HTML de entrada</h1><p>Importa un archivo .html para visualizar este proyecto estático.</p></body></html>`;

  const parser = new DOMParser();
  const doc = parser.parseFromString(rawHtml, 'text/html');

  // Asegurar meta referrer no-referrer y base segura
  if (doc.head) {
    const baseEls = doc.head.querySelectorAll('base');
    baseEls.forEach((b) => b.remove());

    const existingReferrer = doc.head.querySelector('meta[name="referrer"]');
    if (!existingReferrer) {
      const meta = doc.createElement('meta');
      meta.setAttribute('name', 'referrer');
      meta.setAttribute('content', 'no-referrer');
      doc.head.prepend(meta);
    }
  }

  // Procesar enlaces <link> (CSS local prioritario, CSS externo allowlist, iconos locales/HTTPS)
  const links = Array.from(doc.querySelectorAll('link'));
  for (const linkEl of links) {
    const rel = (linkEl.getAttribute('rel') ?? '').toLowerCase();
    const href = (linkEl.getAttribute('href') ?? '').trim();
    if (!href) {
      continue;
    }

    if (rel.includes('stylesheet')) {
      const localPath = resolveRelativeProjectPath(entryPath, href);
      const localCss = localPath ? textFilesByPath.get(localPath) : undefined;
      if (localCss) {
        const styleEl = doc.createElement('style');
        styleEl.setAttribute('data-local-href', localCss.path);
        styleEl.textContent = escapeStyleClose(
          rewriteCssContent({
            cssText: localCss.content,
            cssFilePath: localCss.path,
            resolveLocalAssetUrl,
            blockedExternalCss,
            warnings,
          }),
        );
        linkEl.replaceWith(styleEl);
        continue;
      }

      if (/^https?:/i.test(href) || href.startsWith('//')) {
        const candidate = href.startsWith('//') ? `https:${href}` : href;
        if (isAllowedExternalCssUrl(candidate)) {
          linkEl.setAttribute('href', candidate);
          linkEl.setAttribute('referrerpolicy', 'no-referrer');
        } else {
          blockedExternalCss.add(candidate);
          warnings.add(
            `Hoja de estilos externa bloqueada (dominio no autorizado): ${candidate}`,
          );
          linkEl.remove();
        }
      } else {
        warnings.add(`CSS local no encontrado: ${href}`);
        linkEl.remove();
      }
      continue;
    }

    // Otros <link> (ej. icon, preload)
    const localUrl = resolveLocalAssetUrl(entryPath, href);
    if (localUrl) {
      linkEl.setAttribute('href', localUrl);
    } else if (/^(?:javascript|vbscript):/i.test(href)) {
      linkEl.remove();
    } else if (/^http:/i.test(href)) {
      linkEl.remove();
    }
  }

  // Procesar bloques <style> inline para resolver url(...) locales
  const styleTags = Array.from(doc.querySelectorAll('style'));
  for (const styleEl of styleTags) {
    if (styleEl.hasAttribute('data-local-href')) {
      continue;
    }
    const content = styleEl.textContent ?? '';
    styleEl.textContent = escapeStyleClose(
      rewriteCssContent({
        cssText: content,
        cssFilePath: entryPath,
        resolveLocalAssetUrl,
        blockedExternalCss,
        warnings,
      }),
    );
  }

  // Procesar scripts <script src="..."> (local prioritario; JS externo bloqueado salvo autorización)
  const scripts = Array.from(doc.querySelectorAll('script'));
  for (const scriptEl of scripts) {
    const src = (scriptEl.getAttribute('src') ?? '').trim();
    if (!src) {
      continue;
    }

    const localPath = resolveRelativeProjectPath(entryPath, src);
    const localJs = localPath ? textFilesByPath.get(localPath) : undefined;
    if (localJs) {
      const inlineScript = doc.createElement('script');
      const scriptType = scriptEl.getAttribute('type');
      if (scriptType) {
        inlineScript.setAttribute('type', scriptType);
      }
      inlineScript.setAttribute('data-local-src', localJs.path);
      inlineScript.textContent = escapeScriptClose(localJs.content);
      scriptEl.replaceWith(inlineScript);
      continue;
    }

    if (/^https?:/i.test(src) || src.startsWith('//')) {
      const candidate = src.startsWith('//') ? `https:${src}` : src;
      if (isHttpsUrl(candidate) && allowedScriptSet.has(candidate)) {
        scriptEl.setAttribute('src', candidate);
        scriptEl.setAttribute('referrerpolicy', 'no-referrer');
      } else {
        blockedExternalScripts.add(candidate);
        scriptEl.remove();
      }
      continue;
    }

    if (/^(?:javascript|vbscript|data):/i.test(src)) {
      scriptEl.remove();
    } else {
      warnings.add(`Script local no encontrado: ${src}`);
      scriptEl.remove();
    }
  }

  // Procesar atributos multimedia (src, poster, href en <image>/<use>, srcset)
  const mediaEls = Array.from(
    doc.querySelectorAll('img, source, video, audio, image, use'),
  );
  for (const el of mediaEls) {
    const tag = el.tagName.toLowerCase();
    const srcAttr = tag === 'image' || tag === 'use' ? null : 'src';

    if (srcAttr) {
      const src = el.getAttribute('src');
      if (src) {
        const trimmed = src.trim();
        const localUrl = resolveLocalAssetUrl(entryPath, trimmed);
        if (localUrl) {
          el.setAttribute('src', localUrl);
        } else if (/^(?:javascript|vbscript):/i.test(trimmed)) {
          el.removeAttribute('src');
        } else if (/^http:/i.test(trimmed)) {
          warnings.add(`Imagen/recurso HTTP no seguro bloqueado: ${trimmed}`);
          el.removeAttribute('src');
        } else if (isRelativeLocalReference(trimmed)) {
          warnings.add(`Imagen o recurso local no encontrado en el proyecto: ${trimmed}`);
        }
      }
    }

    if (tag === 'video') {
      const poster = el.getAttribute('poster');
      if (poster) {
        const trimmed = poster.trim();
        const localUrl = resolveLocalAssetUrl(entryPath, trimmed);
        if (localUrl) {
          el.setAttribute('poster', localUrl);
        } else if (/^http:/i.test(trimmed)) {
          warnings.add(`Poster HTTP no seguro bloqueado: ${trimmed}`);
          el.removeAttribute('poster');
        } else if (isRelativeLocalReference(trimmed)) {
          warnings.add(`Imagen o recurso local no encontrado en el proyecto: ${trimmed}`);
        }
      }
    }

    if (tag === 'image' || tag === 'use') {
      for (const attrName of ['href', 'xlink:href']) {
        const refVal = el.getAttribute(attrName);
        if (!refVal) {
          continue;
        }
        const trimmed = refVal.trim();
        if (trimmed.startsWith('#')) {
          continue;
        }
        const localUrl = resolveLocalAssetUrl(entryPath, trimmed);
        if (localUrl) {
          el.setAttribute(attrName, localUrl);
        } else if (/^(?:javascript|vbscript):/i.test(trimmed)) {
          el.removeAttribute(attrName);
        } else if (/^http:/i.test(trimmed)) {
          warnings.add(`Recurso HTTP no seguro bloqueado: ${trimmed}`);
          el.removeAttribute(attrName);
        } else if (isRelativeLocalReference(trimmed)) {
          warnings.add(`Imagen o recurso local no encontrado en el proyecto: ${trimmed}`);
        }
      }
    }

    const srcset = el.getAttribute('srcset');
    if (srcset) {
      const rewrittenParts = srcset
        .split(',')
        .map((part) => {
          const pieces = part.trim().split(/\s+/);
          const ref = pieces[0];
          if (!ref) {
            return '';
          }
          const localUrl = resolveLocalAssetUrl(entryPath, ref);
          if (localUrl) {
            pieces[0] = localUrl;
            return pieces.join(' ');
          }
          if (isHttpsUrl(ref) || ref.startsWith('data:')) {
            return pieces.join(' ');
          }
          if (isRelativeLocalReference(ref)) {
            warnings.add(`Imagen o recurso local no encontrado en el proyecto: ${ref}`);
          }
          return '';
        })
        .filter(Boolean);
      if (rewrittenParts.length > 0) {
        el.setAttribute('srcset', rewrittenParts.join(', '));
      } else {
        el.removeAttribute('srcset');
      }
    }
  }

  // Reescribir estilos en línea url(...) y neutralizar javascript: en enlaces
  const styledEls = Array.from(doc.querySelectorAll('[style]'));
  for (const el of styledEls) {
    const rawStyle = el.getAttribute('style');
    if (!rawStyle) {
      continue;
    }
    el.setAttribute(
      'style',
      rewriteCssContent({
        cssText: rawStyle,
        cssFilePath: entryPath,
        resolveLocalAssetUrl,
        blockedExternalCss,
        warnings,
      }),
    );
  }

  const anchorEls = Array.from(doc.querySelectorAll('a[href]'));
  for (const anchor of anchorEls) {
    const href = (anchor.getAttribute('href') ?? '').trim();
    if (/^(?:javascript|vbscript|data):/i.test(href)) {
      anchor.setAttribute('href', '#');
    }
  }

  // Inyectar script de puente postMessage cerrado al final del body
  const runtimeScriptEl = doc.createElement('script');
  runtimeScriptEl.setAttribute('data-studio-runtime', 'true');
  runtimeScriptEl.textContent = escapeScriptClose(
    buildPreviewRuntimeScript(previewId, studioOrigin),
  );
  if (doc.body) {
    doc.body.appendChild(runtimeScriptEl);
  } else {
    doc.documentElement.appendChild(runtimeScriptEl);
  }

  return {
    html: `<!doctype html>\n${doc.documentElement.outerHTML}`,
    objectUrls,
    blockedExternalCss: Array.from(blockedExternalCss),
    blockedExternalScripts: Array.from(blockedExternalScripts),
    warnings: Array.from(warnings),
  };
}

export function buildStaticPreviewBundle(options: {
  version: DesignVersion;
  blobsByHash: Map<string, StoredBlobRecord>;
  previewId: string;
  studioOrigin: string;
  allowedExternalScripts: string[];
}): PreviewBundleResult {
  return assemblePreviewBundle({
    ...options,
    inlinedDataUrlByHash: new Map(),
  });
}

export async function buildStaticPreviewBundleAsync(options: {
  version: DesignVersion;
  blobsByHash: Map<string, StoredBlobRecord>;
  previewId: string;
  studioOrigin: string;
  allowedExternalScripts: string[];
}): Promise<PreviewBundleResult> {
  const inlinedDataUrlByHash = new Map<string, string>();
  const referencedHashes = new Set<string>();

  for (const file of options.version.files) {
    if (file.type === 'asset') {
      referencedHashes.add(file.blobHash);
    }
  }

  await Promise.all(
    Array.from(referencedHashes).map(async (hash) => {
      const record = options.blobsByHash.get(hash);
      if (!record || record.sizeBytes > MAX_INLINE_DATA_URL_BYTES) {
        return;
      }
      try {
        const dataUrl = await blobToDataUrl(record.blob, record.mimeType);
        inlinedDataUrlByHash.set(hash, dataUrl);
      } catch {
        // Si falla la lectura a data URL, assemblePreviewBundle recurre a ObjectURL
      }
    }),
  );

  return assemblePreviewBundle({
    ...options,
    inlinedDataUrlByHash,
  });
}
