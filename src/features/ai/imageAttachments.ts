import type { SupportedReferenceImageMime } from '../../version-b/types';

export const MAX_REFERENCE_IMAGES = 3;
export const MAX_SINGLE_IMAGE_BYTES = 1_800_000;
const MAX_UPLOAD_SOURCE_BYTES = 15_000_000;
const MAX_AI_IMAGE_EDGE_PX = 1440;
const MAX_HISTORY_THUMB_EDGE_PX = 360;

export const ALLOWED_REFERENCE_IMAGE_MIMES: readonly SupportedReferenceImageMime[] =
  ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

export interface PreparedReferenceImage {
  id: string;
  name: string;
  mimeType: SupportedReferenceImageMime;
  base64Data: string;
  previewDataUrl: string;
  sizeBytes: number;
  width: number;
  height: number;
}

const TRANSCODABLE_RASTER_MIMES = new Set([
  'image/avif',
  'image/bmp',
  'image/x-ms-bmp',
  'image/heic',
  'image/heif',
  'image/tiff',
  'image/x-icon',
  'image/vnd.microsoft.icon',
]);

const TRANSCODABLE_EXTENSIONS = [
  '.avif',
  '.bmp',
  '.heic',
  '.heif',
  '.tif',
  '.tiff',
  '.ico',
];

function sniffMimeFromBytes(
  bytes: Uint8Array,
): SupportedReferenceImageMime | 'svg' | 'heic' | null {
  if (bytes.length < 4) {
    return null;
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }

  // GIF87a / GIF89a
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return 'image/gif';
  }

  // WEBP: RIFF....WEBP
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }

  // ISO BMFF (HEIC/HEIF/AVIF): ....ftyp(heic|heix|hevc|mif1|msf1)
  if (
    bytes.length >= 12 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]).toLowerCase();
    if (
      brand === 'heic' ||
      brand === 'heix' ||
      brand === 'hevc' ||
      brand === 'mif1' ||
      brand === 'msf1'
    ) {
      return 'heic';
    }
  }

  // Detectar SVG textual para rechazarlo explícitamente
  const headText = new TextDecoder('utf-8', { fatal: false })
    .decode(bytes.subarray(0, Math.min(bytes.length, 256)))
    .trimStart()
    .toLowerCase();
  if (headText.startsWith('<svg') || headText.includes('<svg')) {
    return 'svg';
  }

  return null;
}

function classifyDeclaredMime(
  file: File,
): { kind: 'native'; mime: SupportedReferenceImageMime } | { kind: 'transcode'; mime: string } | { kind: 'svg' } | null {
  const rawType = file.type.toLowerCase().trim();
  const lowerName = file.name.toLowerCase();

  if (rawType === 'image/svg+xml' || lowerName.endsWith('.svg')) {
    return { kind: 'svg' };
  }
  if (
    rawType === 'image/png' ||
    rawType === 'image/jpeg' ||
    rawType === 'image/webp' ||
    rawType === 'image/gif'
  ) {
    return { kind: 'native', mime: rawType };
  }
  if (rawType === 'image/jpg' || rawType === 'image/pjpeg') {
    return { kind: 'native', mime: 'image/jpeg' };
  }
  if (TRANSCODABLE_RASTER_MIMES.has(rawType)) {
    return { kind: 'transcode', mime: rawType };
  }

  if (lowerName.endsWith('.png')) return { kind: 'native', mime: 'image/png' };
  if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) {
    return { kind: 'native', mime: 'image/jpeg' };
  }
  if (lowerName.endsWith('.webp')) return { kind: 'native', mime: 'image/webp' };
  if (lowerName.endsWith('.gif')) return { kind: 'native', mime: 'image/gif' };
  if (TRANSCODABLE_EXTENSIONS.some((ext) => lowerName.endsWith(ext))) {
    return { kind: 'transcode', mime: rawType || 'image/avif' };
  }

  if (!rawType || rawType === 'application/octet-stream') {
    return null;
  }
  if (rawType.startsWith('image/')) {
    return { kind: 'transcode', mime: rawType };
  }
  return null;
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('No se pudo leer la imagen seleccionada.'));
      }
    };
    reader.onerror = () =>
      reject(new Error('No se pudo leer la imagen seleccionada.'));
    reader.readAsDataURL(blob);
  });
}

function loadImageElement(
  srcUrl: string,
): Promise<{ source: HTMLImageElement; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      if (w > 0 && h > 0) {
        resolve({ source: img, width: w, height: h });
      } else {
        reject(new Error('La imagen tiene dimensiones vacías.'));
      }
    };
    img.onerror = () =>
      reject(new Error('No se pudo decodificar la imagen en el navegador.'));
    img.src = srcUrl;
  });
}

async function decodeRasterBlob(blob: Blob): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  release: () => void;
}> {
  // 1) createImageBitmap decodifica directamente desde memoria sin depender de blob: URLs en Android
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob);
      if (bitmap.width > 0 && bitmap.height > 0) {
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          release: () => bitmap.close(),
        };
      }
      bitmap.close();
    } catch {
      // Continuar con respaldo DataURL / ObjectURL
    }
  }

  // 2) DataURL (evita bloqueos de blob: en WebViews o iframes estrictos)
  try {
    const dataUrl = await readBlobAsDataUrl(blob);
    const loaded = await loadImageElement(dataUrl);
    return {
      source: loaded.source,
      width: loaded.width,
      height: loaded.height,
      release: () => {},
    };
  } catch {
    // Continuar con ObjectURL como último intento
  }

  // 3) ObjectURL clásico
  const objectUrl = URL.createObjectURL(blob);
  try {
    const loaded = await loadImageElement(objectUrl);
    return {
      source: loaded.source,
      width: loaded.width,
      height: loaded.height,
      release: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

function renderScaledDataUrl(
  source: CanvasImageSource,
  naturalWidth: number,
  naturalHeight: number,
  maxEdge: number,
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp',
  quality: number,
): { dataUrl: string; width: number; height: number } {
  const longest = Math.max(naturalWidth, naturalHeight);
  const scale = longest > maxEdge ? maxEdge / longest : 1;
  const targetWidth = Math.max(1, Math.round(naturalWidth * scale));
  const targetHeight = Math.max(1, Math.round(naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('No se pudo procesar la imagen en el navegador.');
  }

  if (mimeType === 'image/jpeg') {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
  }
  ctx.drawImage(source, 0, 0, targetWidth, targetHeight);

  return {
    dataUrl: canvas.toDataURL(mimeType, quality),
    width: targetWidth,
    height: targetHeight,
  };
}

function extractBase64Parts(dataUrl: string): {
  base64: string;
  approxBytes: number;
} {
  const commaIdx = dataUrl.indexOf(',');
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const approxBytes = Math.floor((base64.length * 3) / 4);
  return { base64, approxBytes };
}

export interface ReferenceImageBatchResult {
  accepted: PreparedReferenceImage[];
  errors: string[];
  shouldOfferFilePicker: boolean;
}

class AttachmentReadBlockedError extends Error {
  readonly shouldOfferFilePicker = true;

  constructor(message: string) {
    super(message);
    this.name = 'AttachmentReadBlockedError';
  }
}

interface ByteReadResult {
  buffer: ArrayBuffer | null;
  errorName: string | null;
}

function captureErrorName(err: unknown): string | null {
  if (err && typeof err === 'object' && 'name' in err) {
    const name = (err as { name?: unknown }).name;
    if (typeof name === 'string' && name.trim()) {
      return name.trim();
    }
  }
  return null;
}

async function readStreamBytes(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.stream !== 'function') {
    throw new Error('ReadableStream no disponible');
  }
  const reader = blob.stream().getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (!value || value.byteLength === 0) {
        continue;
      }
      total += value.byteLength;
      if (total > MAX_UPLOAD_SOURCE_BYTES) {
        throw new Error('Archivo demasiado grande al leer flujo');
      }
      chunks.push(value);
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Ignorar si ya fue liberado
    }
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged.buffer;
}

async function readFileBytesResilient(file: File): Promise<ByteReadResult> {
  let lastErrorName: string | null = null;

  const attempts: Array<() => Promise<ArrayBuffer>> = [
    () => file.arrayBuffer(),
    () => file.slice(0, file.size).arrayBuffer(),
    () => new Response(file).arrayBuffer(),
    () =>
      new Promise<ArrayBuffer>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          if (reader.result instanceof ArrayBuffer) {
            resolve(reader.result);
          } else {
            reject(new Error('FileReader sin ArrayBuffer'));
          }
        };
        reader.onerror = () =>
          reject(reader.error ?? new Error('FileReader error'));
        reader.readAsArrayBuffer(file);
      }),
    () => readStreamBytes(file),
  ];

  for (const attempt of attempts) {
    try {
      const buf = await attempt();
      if (buf && buf.byteLength > 0) {
        return { buffer: buf, errorName: null };
      }
    } catch (err) {
      lastErrorName = captureErrorName(err) ?? lastErrorName;
    }
  }

  return { buffer: null, errorName: lastErrorName };
}

function buildReadBlockedMessage(errorName: string | null): string {
  const isOffline =
    typeof navigator !== 'undefined' && navigator.onLine === false;

  if (isOffline) {
    return 'El dispositivo aparece sin conexión: las fotos solo en la nube (Google Photos) no se pueden descargar ahora. Conéctate o usa «Elegir desde Archivos» con una imagen guardada en el teléfono.';
  }

  if (
    errorName === 'NotReadableError' ||
    errorName === 'SecurityError' ||
    errorName === 'NotFoundError'
  ) {
    return 'El selector del sistema bloqueó la lectura de esa imagen (puede estar en la nube o sin permiso temporal). Toca «Elegir desde Archivos» para abrirla desde Descargas o Almacenamiento.';
  }

  return 'El sistema bloqueó la lectura de ese archivo (puede estar solo en la nube o sin permiso temporal). Prueba «Elegir desde Archivos» o guárdalo localmente en Descargas.';
}

async function prepareSingleImage(
  file: File,
): Promise<PreparedReferenceImage> {
  if (file.size <= 0) {
    throw new AttachmentReadBlockedError(
      `«${file.name || 'imagen'}» está vacía o aún no se ha descargado en el dispositivo. Usa «Elegir desde Archivos» con una copia local.`,
    );
  }
  if (file.size > MAX_UPLOAD_SOURCE_BYTES) {
    throw new Error(
      `«${file.name || 'imagen'}» supera el máximo inicial de 15 MB.`,
    );
  }

  const declared = classifyDeclaredMime(file);
  if (declared?.kind === 'svg') {
    throw new Error(
      'Por seguridad, no se permiten archivos SVG como imagen de referencia. Usa PNG, JPG o WEBP.',
    );
  }

  const { buffer: rawBuffer, errorName } = await readFileBytesResilient(file);

  if (rawBuffer) {
    const rawBytes = new Uint8Array(rawBuffer);
    const sniffed = sniffMimeFromBytes(rawBytes);

    if (sniffed === 'svg') {
      throw new Error(
        'Por seguridad, no se permiten archivos SVG como imagen de referencia. Usa PNG, JPG o WEBP.',
      );
    }

    const nativeMime: SupportedReferenceImageMime | null =
      sniffed && sniffed !== 'heic'
        ? sniffed
        : declared?.kind === 'native'
          ? declared.mime
          : null;

    if (!nativeMime && !declared && sniffed !== 'heic') {
      throw new Error(
        `«${file.name || 'archivo'}» no es una imagen compatible. Usa PNG, JPG, WEBP o GIF.`,
      );
    }

    const blobMime =
      nativeMime ??
      (declared?.kind === 'transcode' ? declared.mime : 'image/heic');
    const memoryBlob = new Blob([rawBuffer], { type: blobMime });

    let decoded: Awaited<ReturnType<typeof decodeRasterBlob>>;
    try {
      decoded = await decodeRasterBlob(memoryBlob);
    } catch {
      if (
        sniffed === 'heic' ||
        declared?.mime?.includes('heic') ||
        declared?.mime?.includes('heif')
      ) {
        throw new Error(
          'Esta foto está en formato HEIC/HEIF y tu navegador no puede convertirla. Haz una captura de pantalla o guárdala como JPG/PNG.',
        );
      }
      throw new Error(
        'El navegador no pudo abrir esta imagen. Prueba convertirla o hacer una captura en PNG o JPG.',
      );
    }

    try {
      const { source, width, height } = decoded;

      const previewRendered = renderScaledDataUrl(
        source,
        width,
        height,
        MAX_HISTORY_THUMB_EDGE_PX,
        'image/jpeg',
        0.78,
      );

      const needsResize = Math.max(width, height) > MAX_AI_IMAGE_EDGE_PX;
      const isSmallNative =
        Boolean(nativeMime) &&
        sniffed !== null &&
        sniffed !== 'heic' &&
        !needsResize &&
        rawBuffer.byteLength <= 700_000 &&
        nativeMime !== 'image/gif';

      let finalMime: SupportedReferenceImageMime;
      let finalDataUrl: string;
      let finalWidth = width;
      let finalHeight = height;

      if (
        nativeMime === 'image/gif' &&
        sniffed === 'image/gif' &&
        rawBuffer.byteLength <= MAX_SINGLE_IMAGE_BYTES
      ) {
        finalMime = 'image/gif';
        finalDataUrl = await readBlobAsDataUrl(memoryBlob);
      } else if (isSmallNative && nativeMime) {
        finalMime = nativeMime;
        finalDataUrl = await readBlobAsDataUrl(memoryBlob);
      } else {
        const targetFormat: 'image/png' | 'image/jpeg' | 'image/webp' =
          nativeMime === 'image/webp'
            ? 'image/webp'
            : nativeMime === 'image/png' &&
                rawBuffer.byteLength <= 900_000 &&
                !needsResize
              ? 'image/png'
              : 'image/jpeg';

        let rendered = renderScaledDataUrl(
          source,
          width,
          height,
          MAX_AI_IMAGE_EDGE_PX,
          targetFormat,
          0.86,
        );
        let parts = extractBase64Parts(rendered.dataUrl);

        if (parts.approxBytes > MAX_SINGLE_IMAGE_BYTES) {
          rendered = renderScaledDataUrl(
            source,
            width,
            height,
            1080,
            'image/jpeg',
            0.76,
          );
          finalMime = 'image/jpeg';
          parts = extractBase64Parts(rendered.dataUrl);
        } else {
          finalMime = targetFormat;
        }

        if (parts.approxBytes > MAX_SINGLE_IMAGE_BYTES) {
          throw new Error(
            `«${file.name || 'imagen'}» sigue siendo demasiado pesada tras optimizarla.`,
          );
        }

        finalDataUrl = rendered.dataUrl;
        finalWidth = rendered.width;
        finalHeight = rendered.height;
      }

      const { base64, approxBytes } = extractBase64Parts(finalDataUrl);
      if (!base64 || approxBytes > MAX_SINGLE_IMAGE_BYTES) {
        throw new Error(
          `«${file.name || 'imagen'}» supera el límite permitido para el envío al chat.`,
        );
      }

      const cleanName = (file.name || 'referencia.png').trim().slice(0, 80);
      const id =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? `img-${crypto.randomUUID()}`
          : `img-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

      return {
        id,
        name: cleanName,
        mimeType: finalMime,
        base64Data: base64,
        previewDataUrl: previewRendered.dataUrl,
        sizeBytes: approxBytes,
        width: finalWidth,
        height: finalHeight,
      };
    } finally {
      decoded.release();
    }
  }

  // Respaldo directo con el File si arrayBuffer/FileReader fueron bloqueados por el selector
  if (!declared) {
    throw new AttachmentReadBlockedError(buildReadBlockedMessage(errorName));
  }

  let decodedDirect: Awaited<ReturnType<typeof decodeRasterBlob>>;
  try {
    decodedDirect = await decodeRasterBlob(file);
  } catch {
    throw new AttachmentReadBlockedError(buildReadBlockedMessage(errorName));
  }

  try {
    const { source, width, height } = decodedDirect;
    const previewRendered = renderScaledDataUrl(
      source,
      width,
      height,
      MAX_HISTORY_THUMB_EDGE_PX,
      'image/jpeg',
      0.78,
    );
    const targetFormat: 'image/png' | 'image/jpeg' | 'image/webp' =
      declared.kind === 'native' && declared.mime !== 'image/gif'
        ? declared.mime
        : 'image/jpeg';
    let rendered = renderScaledDataUrl(
      source,
      width,
      height,
      MAX_AI_IMAGE_EDGE_PX,
      targetFormat,
      0.86,
    );
    let finalMime: SupportedReferenceImageMime = targetFormat;
    let parts = extractBase64Parts(rendered.dataUrl);
    if (parts.approxBytes > MAX_SINGLE_IMAGE_BYTES) {
      rendered = renderScaledDataUrl(
        source,
        width,
        height,
        1080,
        'image/jpeg',
        0.76,
      );
      finalMime = 'image/jpeg';
      parts = extractBase64Parts(rendered.dataUrl);
    }
    if (!parts.base64 || parts.approxBytes > MAX_SINGLE_IMAGE_BYTES) {
      throw new Error(
        `«${file.name || 'imagen'}» supera el límite permitido para el envío al chat.`,
      );
    }
    const cleanName = (file.name || 'referencia.png').trim().slice(0, 80);
    const id =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `img-${crypto.randomUUID()}`
        : `img-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    return {
      id,
      name: cleanName,
      mimeType: finalMime,
      base64Data: parts.base64,
      previewDataUrl: previewRendered.dataUrl,
      sizeBytes: parts.approxBytes,
      width: rendered.width,
      height: rendered.height,
    };
  } finally {
    decodedDirect.release();
  }
}

export async function prepareReferenceImageFiles(
  inputFiles: FileList | File[],
  existingCount: number,
): Promise<ReferenceImageBatchResult> {
  const candidates = Array.from(inputFiles);
  const availableSlots = Math.max(0, MAX_REFERENCE_IMAGES - existingCount);
  const accepted: PreparedReferenceImage[] = [];
  const errors: string[] = [];
  let shouldOfferFilePicker = false;

  if (availableSlots === 0 && candidates.length > 0) {
    errors.push(
      `Puedes adjuntar hasta ${MAX_REFERENCE_IMAGES} imágenes de referencia por mensaje.`,
    );
    return { accepted, errors, shouldOfferFilePicker };
  }

  if (candidates.length > availableSlots) {
    errors.push(
      `Solo se adjuntaron ${availableSlots} imagen(es) porque el máximo es ${MAX_REFERENCE_IMAGES} por mensaje.`,
    );
  }

  for (const file of candidates.slice(0, availableSlots)) {
    try {
      const prepared = await prepareSingleImage(file);
      accepted.push(prepared);
    } catch (err) {
      if (err instanceof AttachmentReadBlockedError) {
        shouldOfferFilePicker = true;
      }
      errors.push(
        err instanceof Error
          ? err.message
          : 'No se pudo adjuntar una de las imágenes seleccionadas.',
      );
    }
  }

  return { accepted, errors, shouldOfferFilePicker };
}
