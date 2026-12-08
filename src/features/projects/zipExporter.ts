import { strToU8, zipSync, type Zippable } from 'fflate';
import type {
  DesignVersion,
  StoredBlobRecord,
  VersionId,
} from '../../version-b/types';
import { normalizeProjectPath } from '../preview/externalResourcePolicy';

export interface ZipExportResult {
  blob: Blob;
  filename: string;
  fileCount: number;
  skippedAssets: number;
}

function sanitizeDownloadSlug(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || 'proyecto';
}

export async function buildVersionZipArchive(options: {
  projectName: string;
  versionId: VersionId;
  version: DesignVersion;
  blobsByHash: Map<string, StoredBlobRecord>;
}): Promise<ZipExportResult> {
  const { projectName, versionId, version, blobsByHash } = options;
  if (!version.files || version.files.length === 0) {
    throw new Error(
      `Diseño ${versionId} no contiene archivos disponibles para exportar.`,
    );
  }

  const entries: Zippable = {};
  let fileCount = 0;
  let skippedAssets = 0;

  for (const file of version.files) {
    const safePath = normalizeProjectPath(file.path);
    if (!safePath) {
      continue;
    }

    if (file.type === 'asset') {
      const record = blobsByHash.get(file.blobHash);
      if (!record) {
        skippedAssets += 1;
        continue;
      }
      const buffer = await record.blob.arrayBuffer();
      entries[safePath] = new Uint8Array(buffer);
      fileCount += 1;
      continue;
    }

    entries[safePath] = strToU8(file.content);
    fileCount += 1;
  }

  if (fileCount === 0) {
    throw new Error(
      `No se encontraron archivos válidos en Diseño ${versionId} para generar el ZIP.`,
    );
  }

  const zipped = zipSync(entries, { level: 6 });
  const ownedBytes = new Uint8Array(zipped);
  const blob = new Blob([ownedBytes], { type: 'application/zip' });
  const filename = `${sanitizeDownloadSlug(projectName)}-diseno-${versionId.toLowerCase()}.zip`;

  return {
    blob,
    filename,
    fileCount,
    skippedAssets,
  };
}

export function triggerZipBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1500);
}
