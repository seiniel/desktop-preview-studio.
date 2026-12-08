import { unzipSync } from 'fflate';
import type {
  BinaryAssetRef,
  ProjectFile,
  StoredBlobRecord,
  TextProjectFile,
} from '../../version-b/types';
import {
  STORAGE_LIMIT_BYTES,
  classifyTextFileType,
  getFileExtension,
  isSupportedAssetExtension,
  isTextProjectExtension,
  isZipFileName,
  normalizeProjectPath,
} from '../preview/externalResourcePolicy';
import { computeSha256Hex, computeUtf8ByteLength } from '../../utils/sha256';

export interface StaticImportResult {
  files: ProjectFile[];
  blobs: StoredBlobRecord[];
  entryFile: string;
  warnings: string[];
}

const MAX_ZIP_ENTRIES = 1000;
const MAX_ZIP_UNCOMPRESSED_BYTES = 80 * 1024 * 1024; // Protección anti zip-bomb (80 MB sin comprimir)

const ASSET_MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.avif': 'image/avif',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
};

function inferAssetMimeType(ext: string, fallbackType?: string): string {
  if (fallbackType && fallbackType.trim()) {
    return fallbackType;
  }
  return ASSET_MIME_BY_EXT[ext] ?? 'application/octet-stream';
}

function isIgnoredMetadataPath(rawPath: string): boolean {
  const normalized = rawPath.replace(/\\/g, '/');
  const lower = normalized.toLowerCase();
  if (
    lower.startsWith('__macosx/') ||
    lower.includes('/__macosx/') ||
    lower.endsWith('/.ds_store') ||
    lower === '.ds_store' ||
    lower.endsWith('/thumbs.db') ||
    lower === 'thumbs.db'
  ) {
    return true;
  }
  return false;
}

function stripSharedRootFolder(paths: string[]): string[] {
  if (paths.length === 0) {
    return paths;
  }
  const split = paths.map((p) => p.split('/'));
  if (split.some((parts) => parts.length < 2)) {
    return paths;
  }
  const firstSegment = split[0][0];
  if (split.every((parts) => parts[0] === firstSegment)) {
    return split.map((parts) => parts.slice(1).join('/'));
  }
  return paths;
}

async function parseZipArchiveFile(zipFile: File): Promise<StaticImportResult> {
  if (zipFile.size <= 0) {
    throw new Error('El archivo ZIP seleccionado está vacío.');
  }
  if (zipFile.size > STORAGE_LIMIT_BYTES) {
    throw new Error(
      'El archivo ZIP supera el tamaño máximo permitido de 50 MB por proyecto.',
    );
  }

  const zipBytes = new Uint8Array(await zipFile.arrayBuffer());
  let entryCount = 0;
  let declaredUncompressedTotal = 0;

  let extracted: Record<string, Uint8Array>;
  try {
    extracted = unzipSync(zipBytes, {
      filter: (fileInfo) => {
        if (fileInfo.name.endsWith('/') || isIgnoredMetadataPath(fileInfo.name)) {
          return false;
        }
        entryCount += 1;
        if (entryCount > MAX_ZIP_ENTRIES) {
          throw new Error(
            `El ZIP contiene más de ${MAX_ZIP_ENTRIES} archivos y supera el límite seguro.`,
          );
        }
        declaredUncompressedTotal += fileInfo.originalSize ?? 0;
        if (declaredUncompressedTotal > MAX_ZIP_UNCOMPRESSED_BYTES) {
          throw new Error(
            'El contenido descomprimido del ZIP supera el límite de seguridad de 80 MB.',
          );
        }
        return true;
      },
    });
  } catch (err) {
    if (err instanceof Error && err.message.includes('límite')) {
      throw err;
    }
    throw new Error(
      'No se pudo descomprimir el archivo ZIP. Verifica que sea un archivo .zip estándar sin contraseña.',
    );
  }

  const validPairs: Array<{ bytes: Uint8Array; rawPath: string }> = [];
  const warnings: string[] = [];
  let actualTotalBytes = 0;

  for (const [rawEntryName, rawBytes] of Object.entries(extracted)) {
    if (isIgnoredMetadataPath(rawEntryName)) {
      continue;
    }
    actualTotalBytes += rawBytes.byteLength;
    if (actualTotalBytes > MAX_ZIP_UNCOMPRESSED_BYTES) {
      throw new Error(
        'El contenido descomprimido del ZIP supera el límite de seguridad de 80 MB.',
      );
    }

    const normalized = normalizeProjectPath(rawEntryName);
    if (!normalized) {
      warnings.push(`Ruta omitida por seguridad: ${rawEntryName}`);
      continue;
    }
    if (isZipFileName(normalized)) {
      warnings.push(`Archivo ZIP anidado omitido: ${normalized}`);
      continue;
    }
    validPairs.push({ bytes: rawBytes, rawPath: normalized });
  }

  if (validPairs.length === 0) {
    throw new Error('El archivo ZIP no contiene archivos válidos para importar.');
  }

  const cleanedPaths = stripSharedRootFolder(validPairs.map((p) => p.rawPath));
  const textDecoder = new TextDecoder('utf-8');
  const projectFiles: ProjectFile[] = [];
  const blobsByHash = new Map<string, StoredBlobRecord>();

  for (let i = 0; i < validPairs.length; i += 1) {
    const { bytes } = validPairs[i];
    const relPath = cleanedPaths[i];
    const ext = getFileExtension(relPath);

    if (isTextProjectExtension(ext)) {
      const content = textDecoder.decode(bytes).replace(/^\uFEFF/, '');
      const sizeBytes = computeUtf8ByteLength(content);
      const textEntry: TextProjectFile = {
        path: relPath,
        type: classifyTextFileType(relPath),
        content,
        sizeBytes,
      };
      projectFiles.push(textEntry);
      continue;
    }

    if (isSupportedAssetExtension(ext)) {
      const mimeType = inferAssetMimeType(ext);
      const ownedBytes = new Uint8Array(bytes);
      const blob = new Blob([ownedBytes], { type: mimeType });
      const sha256 = await computeSha256Hex(blob);
      if (!blobsByHash.has(sha256)) {
        blobsByHash.set(sha256, {
          sha256,
          blob,
          mimeType,
          sizeBytes: blob.size,
          refCount: 0,
        });
      }
      const assetEntry: BinaryAssetRef = {
        path: relPath,
        type: 'asset',
        blobHash: sha256,
        mimeType,
        sizeBytes: blob.size,
      };
      projectFiles.push(assetEntry);
      continue;
    }

    warnings.push(`Tipo de archivo no compatible omitido: ${relPath}`);
  }

  const htmlCandidates = projectFiles.filter(
    (f): f is TextProjectFile => f.type === 'html',
  );
  if (htmlCandidates.length === 0) {
    throw new Error(
      'El archivo ZIP debe contener al menos un archivo HTML (.html o .htm).',
    );
  }

  const rootIndex = htmlCandidates.find(
    (f) => f.path.toLowerCase() === 'index.html',
  );
  const entryFile = rootIndex ? rootIndex.path : htmlCandidates[0].path;

  return {
    files: projectFiles,
    blobs: Array.from(blobsByHash.values()),
    entryFile,
    warnings,
  };
}

export async function parseImportedStaticFiles(
  fileList: FileList | File[],
): Promise<StaticImportResult> {
  const inputFiles = Array.from(fileList);
  if (inputFiles.length === 0) {
    throw new Error('No se seleccionó ningún archivo.');
  }

  const zipFiles = inputFiles.filter((file) => isZipFileName(file.name));
  if (zipFiles.length > 0) {
    if (inputFiles.length > 1) {
      throw new Error(
        'Selecciona un único archivo .zip por importación, o bien archivos sueltos / carpeta HTML, CSS y JS.',
      );
    }
    return parseZipArchiveFile(zipFiles[0]);
  }

  const rawPaths = inputFiles.map((file) => {
    const withRel = file as File & { webkitRelativePath?: string };
    return withRel.webkitRelativePath && withRel.webkitRelativePath.length > 0
      ? withRel.webkitRelativePath
      : file.name;
  });

  const normalizedRawPaths = rawPaths.map((p) => normalizeProjectPath(p));
  const validPairs: Array<{ file: File; rawPath: string }> = [];
  const warnings: string[] = [];

  for (let i = 0; i < inputFiles.length; i += 1) {
    const normalized = normalizedRawPaths[i];
    if (!normalized) {
      warnings.push(`Ruta omitida por seguridad: ${rawPaths[i]}`);
      continue;
    }
    validPairs.push({ file: inputFiles[i], rawPath: normalized });
  }

  const cleanedPaths = stripSharedRootFolder(validPairs.map((p) => p.rawPath));

  const projectFiles: ProjectFile[] = [];
  const blobsByHash = new Map<string, StoredBlobRecord>();

  for (let i = 0; i < validPairs.length; i += 1) {
    const { file } = validPairs[i];
    const relPath = cleanedPaths[i];
    const ext = getFileExtension(relPath);

    if (isTextProjectExtension(ext)) {
      const rawContent = await file.text();
      const content = rawContent.replace(/^\uFEFF/, '');
      const sizeBytes = computeUtf8ByteLength(content);
      const textEntry: TextProjectFile = {
        path: relPath,
        type: classifyTextFileType(relPath),
        content,
        sizeBytes,
      };
      projectFiles.push(textEntry);
      continue;
    }

    if (isSupportedAssetExtension(ext)) {
      const sha256 = await computeSha256Hex(file);
      const mimeType = inferAssetMimeType(ext, file.type);
      if (!blobsByHash.has(sha256)) {
        blobsByHash.set(sha256, {
          sha256,
          blob: file,
          mimeType,
          sizeBytes: file.size,
          refCount: 0,
        });
      }
      const assetEntry: BinaryAssetRef = {
        path: relPath,
        type: 'asset',
        blobHash: sha256,
        mimeType,
        sizeBytes: file.size,
      };
      projectFiles.push(assetEntry);
      continue;
    }

    warnings.push(`Tipo de archivo no compatible omitido: ${relPath}`);
  }

  const htmlCandidates = projectFiles.filter(
    (f): f is TextProjectFile => f.type === 'html',
  );
  if (htmlCandidates.length === 0) {
    throw new Error(
      'Debes incluir al menos un archivo HTML (.html o .htm) para crear o importar el proyecto.',
    );
  }

  const rootIndex = htmlCandidates.find(
    (f) => f.path.toLowerCase() === 'index.html',
  );
  const entryFile = rootIndex ? rootIndex.path : htmlCandidates[0].path;

  return {
    files: projectFiles,
    blobs: Array.from(blobsByHash.values()),
    entryFile,
    warnings,
  };
}
