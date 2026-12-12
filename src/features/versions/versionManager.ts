import type {
  DesignVersion,
  ProjectFile,
  VersionBProject,
  VersionCheckpoint,
  VersionId,
} from '../../version-b/types';
import {
  MAX_CHECKPOINTS_PER_VERSION,
  STORAGE_LIMIT_BYTES,
} from '../preview/externalResourcePolicy';
import { createSampleVersionFile } from '../preview/samplePreviewDocuments';
import { formatBytes } from '../../utils/sha256';

export interface VersionSummaryInfo {
  id: VersionId;
  name: string;
  fileCount: number;
  entryFile: string;
  checkpointsCount: number;
  sizeBytes: number;
  updatedAt: number;
  isExternalReadOnly: boolean;
  isSampleFallback: boolean;
  isEmpty: boolean;
}

export function cloneProjectFiles(files: ProjectFile[]): ProjectFile[] {
  return files.map((file) => ({ ...file }));
}

export function cloneVersionCheckpoints(
  checkpoints: VersionCheckpoint[],
): VersionCheckpoint[] {
  return checkpoints.map((cp) => ({
    ...cp,
    files: cloneProjectFiles(cp.files),
  }));
}

export function cloneDesignVersion(version: DesignVersion): DesignVersion {
  return {
    ...version,
    files: cloneProjectFiles(version.files),
    checkpoints: cloneVersionCheckpoints(version.checkpoints),
  };
}

export function appendVersionCheckpointFifo(
  checkpoints: VersionCheckpoint[],
  nextCheckpoint: VersionCheckpoint,
): VersionCheckpoint[] {
  const combined = [...checkpoints, nextCheckpoint];
  if (combined.length <= MAX_CHECKPOINTS_PER_VERSION) {
    return combined;
  }
  return combined.slice(combined.length - MAX_CHECKPOINTS_PER_VERSION);
}

export function calculateDeduplicatedVersionsBytes(
  versions: Record<VersionId, DesignVersion>,
): number {
  let textBytes = 0;
  const uniqueBlobs = new Map<string, number>();

  const scanFileList = (files: ProjectFile[]) => {
    for (const file of files) {
      if (file.type === 'asset') {
        if (!uniqueBlobs.has(file.blobHash)) {
          uniqueBlobs.set(file.blobHash, file.sizeBytes);
        }
      } else {
        textBytes += file.sizeBytes;
      }
    }
  };

  for (const versionId of ['A', 'B'] as const) {
    const ver = versions[versionId];
    if (!ver) {
      continue;
    }
    scanFileList(ver.files);
    for (const cp of ver.checkpoints) {
      scanFileList(cp.files);
    }
  }

  let blobBytes = 0;
  for (const size of uniqueBlobs.values()) {
    blobBytes += size;
  }

  return textBytes + blobBytes;
}

export function getVersionSummary(
  project: VersionBProject | null | undefined,
  versionId: VersionId,
): VersionSummaryInfo {
  if (!project) {
    return {
      id: versionId,
      name: `Diseño ${versionId}`,
      fileCount: 0,
      entryFile: 'index.html',
      checkpointsCount: 0,
      sizeBytes: 0,
      updatedAt: 0,
      isExternalReadOnly: false,
      isSampleFallback: false,
      isEmpty: true,
    };
  }

  const ver = project.versions[versionId];
  const isExternalReadOnly = project.sourceKind === 'external-url';
  const isSampleFallback =
    !isExternalReadOnly &&
    project.sourceKind === 'sample' &&
    ver.files.length === 0;
  const isEmpty =
    !isExternalReadOnly &&
    !isSampleFallback &&
    ver.files.length === 0;

  let textBytes = 0;
  const uniqueBlobs = new Map<string, number>();
  for (const file of ver.files) {
    if (file.type === 'asset') {
      if (!uniqueBlobs.has(file.blobHash)) {
        uniqueBlobs.set(file.blobHash, file.sizeBytes);
      }
    } else {
      textBytes += file.sizeBytes;
    }
  }
  let blobBytes = 0;
  for (const size of uniqueBlobs.values()) {
    blobBytes += size;
  }

  return {
    id: versionId,
    name: ver.name || `Diseño ${versionId}`,
    fileCount: ver.files.length,
    entryFile: ver.entryFile || 'index.html',
    checkpointsCount: ver.checkpoints.length,
    sizeBytes: textBytes + blobBytes,
    updatedAt: ver.updatedAt,
    isExternalReadOnly,
    isSampleFallback,
    isEmpty,
  };
}

export function buildDuplicatedProjectState(options: {
  project: VersionBProject;
  sourceVersion: VersionId;
  targetVersion: VersionId;
  now?: number;
}): VersionBProject {
  const { project, sourceVersion, targetVersion } = options;
  if (project.sourceKind === 'external-url') {
    throw new Error(
      'Las URLs externas están en modo solo visualización y no permiten duplicar variantes.',
    );
  }
  if (sourceVersion === targetVersion) {
    throw new Error(
      'Selecciona una variante destino distinta para realizar la duplicación.',
    );
  }

  const now = options.now ?? Date.now();
  const rawSource = project.versions[sourceVersion];
  const rawTarget = project.versions[targetVersion];

  // Solo materializar plantilla heredada si el proyecto origen es legacy 'sample'
  const shouldMaterializeLegacySample =
    project.sourceKind === 'sample' && rawSource.files.length === 0;

  const sourceFiles =
    rawSource.files.length > 0
      ? cloneProjectFiles(rawSource.files)
      : shouldMaterializeLegacySample
        ? [createSampleVersionFile(sourceVersion)]
        : [];

  const sourceVersionNormalized: DesignVersion =
    rawSource.files.length > 0 || !shouldMaterializeLegacySample
      ? {
          ...rawSource,
          files: sourceFiles,
        }
      : {
          ...rawSource,
          files: sourceFiles,
          entryFile: 'index.html',
          checkpoints: appendVersionCheckpointFifo(rawSource.checkpoints, {
            id: `cp-${now}-${sourceVersion.toLowerCase()}`,
            createdAt: now,
            summary: `Base inicial Diseño ${sourceVersion}`,
            files: cloneProjectFiles(sourceFiles),
            entryFile: 'index.html',
          }),
          updatedAt: now,
        };

  const clonedTargetFiles = cloneProjectFiles(sourceFiles);
  const targetEntryFile = rawSource.entryFile || 'index.html';

  // Conservar copia de seguridad previa del destino si tenía contenido aún no guardado en checkpoint
  let targetCheckpoints = cloneVersionCheckpoints(rawTarget.checkpoints);
  if (rawTarget.files.length > 0 && targetCheckpoints.length === 0) {
    targetCheckpoints = appendVersionCheckpointFifo(targetCheckpoints, {
      id: `cp-${now - 1}-${targetVersion.toLowerCase()}`,
      createdAt: now - 1,
      summary: `Estado previo de Diseño ${targetVersion}`,
      files: cloneProjectFiles(rawTarget.files),
      entryFile: rawTarget.entryFile || 'index.html',
    });
  } else if (
    rawTarget.files.length === 0 &&
    project.sourceKind === 'sample' &&
    targetCheckpoints.length === 0
  ) {
    const legacyTargetFile = createSampleVersionFile(targetVersion);
    targetCheckpoints = appendVersionCheckpointFifo(targetCheckpoints, {
      id: `cp-${now - 1}-${targetVersion.toLowerCase()}`,
      createdAt: now - 1,
      summary: `Base previa de Diseño ${targetVersion}`,
      files: [legacyTargetFile],
      entryFile: 'index.html',
    });
  }

  const nextCheckpoint: VersionCheckpoint = {
    id: `cp-${now}-${targetVersion.toLowerCase()}`,
    createdAt: now,
    summary: `Duplicado desde Diseño ${sourceVersion}`,
    files: cloneProjectFiles(clonedTargetFiles),
    entryFile: targetEntryFile,
  };

  const nextTargetVersion: DesignVersion = {
    ...rawTarget,
    files: clonedTargetFiles,
    entryFile: targetEntryFile,
    checkpoints:
      clonedTargetFiles.length > 0 || targetCheckpoints.length > 0
        ? appendVersionCheckpointFifo(targetCheckpoints, nextCheckpoint)
        : [],
    updatedAt: now,
  };

  const nextVersions: Record<VersionId, DesignVersion> = {
    ...project.versions,
    [sourceVersion]: sourceVersionNormalized,
    [targetVersion]: nextTargetVersion,
  };

  const totalSizeBytes = calculateDeduplicatedVersionsBytes(nextVersions);
  if (totalSizeBytes > STORAGE_LIMIT_BYTES) {
    throw new Error(
      `No se pudo duplicar la variante porque el proyecto alcanzaría ${formatBytes(totalSizeBytes)} (máximo 50 MB).`,
    );
  }

  const nextSourceKind =
    project.sourceKind === 'sample'
      ? 'sample'
      : project.sourceKind === 'blank' && sourceFiles.length === 0
        ? 'blank'
        : 'static';

  return {
    ...project,
    sourceKind: nextSourceKind,
    activeVersion: targetVersion,
    versions: nextVersions,
    totalSizeBytes,
    updatedAt: now,
  };
}
