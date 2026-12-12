import type {
  DesignVersion,
  ProjectFile,
  TextProjectFile,
  VersionBProject,
  VersionCheckpoint,
  VersionId,
} from '../../version-b/types';
import {
  STORAGE_LIMIT_BYTES,
  STORAGE_WARNING_BYTES,
  classifyTextFileType,
} from '../preview/externalResourcePolicy';
import {
  appendVersionCheckpointFifo,
  calculateDeduplicatedVersionsBytes,
  cloneProjectFiles,
} from '../versions/versionManager';
import { formatBytes } from '../../utils/sha256';
import {
  analyzeDestructiveChanges,
  type DestructiveAnalysisResult,
} from './destructiveDetector';
import {
  applyFilePatchToText,
  parseUnifiedDiff,
  type FileDiffPatch,
} from './unifiedDiff';

export interface PreparedVariantPatch {
  versionId: VersionId;
  patches: FileDiffPatch[];
  destructive: DestructiveAnalysisResult;
  validationErrors: string[];
  validationChecksPassed: string[];
  nextFiles: ProjectFile[];
  nextEntryFile: string;
  nextCheckpoint: VersionCheckpoint;
}

export interface PreparedProjectPatchBundle {
  valid: boolean;
  variantPatches: PreparedVariantPatch[];
  projectedProjectBytes: number;
  storageWarning40MB: boolean;
  exceedsLimit50MB: boolean;
  hasAnyDestructiveChanges: boolean;
  globalErrors: string[];
}

function measureUtf8Bytes(text: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(text).byteLength;
  }
  return text.length;
}

function validateBalancedSyntax(
  content: string,
  filePath: string,
  kind: 'css' | 'js',
): string | null {
  const stack: string[] = [];
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  let inLineComment = false;
  let inBlockComment = false;
  let escaped = false;

  for (let i = 0; i < content.length; i += 1) {
    const ch = content[i];
    const next = content[i + 1] ?? '';

    if (inLineComment) {
      if (ch === '\n') {
        inLineComment = false;
      }
      continue;
    }

    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i += 1;
      }
      continue;
    }

    if (inSingle || inDouble || inTemplate) {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        escaped = true;
        continue;
      }
      if (inSingle && ch === "'") {
        inSingle = false;
      } else if (inDouble && ch === '"') {
        inDouble = false;
      } else if (inTemplate && ch === '`') {
        inTemplate = false;
      }
      continue;
    }

    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i += 1;
      continue;
    }
    if (kind === 'js' && ch === '/' && next === '/') {
      inLineComment = true;
      i += 1;
      continue;
    }

    if (ch === "'") {
      inSingle = true;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      continue;
    }
    if (kind === 'js' && ch === '`') {
      inTemplate = true;
      continue;
    }

    if (ch === '{') {
      stack.push('}');
    } else if (kind === 'js' && ch === '(') {
      stack.push(')');
    } else if (kind === 'js' && ch === '[') {
      stack.push(']');
    } else if (ch === '}' || (kind === 'js' && (ch === ')' || ch === ']'))) {
      const expected = stack.pop();
      if (expected !== ch) {
        return `Error de sintaxis ${kind.toUpperCase()} en "${filePath}": delimitador inesperado "${ch}".`;
      }
    }
  }

  if (inBlockComment) {
    return `Error de sintaxis ${kind.toUpperCase()} en "${filePath}": comentario /* sin cerrar.`;
  }
  if (inSingle || inDouble || inTemplate) {
    return `Error de sintaxis ${kind.toUpperCase()} en "${filePath}": cadena de texto sin cerrar.`;
  }
  if (stack.length > 0) {
    return `Error de sintaxis ${kind.toUpperCase()} en "${filePath}": faltan delimitadores de cierre (${stack.join(' ')}).`;
  }
  return null;
}

function validateTempProjectFiles(options: {
  files: ProjectFile[];
  touchedPaths: Set<string>;
  entryFile: string;
}): { errors: string[]; passed: string[] } {
  const errors: string[] = [];
  const passed: string[] = [];

  const entryExists = options.files.some(
    (f) => f.path === options.entryFile && f.type === 'html',
  );
  if (!entryExists) {
    errors.push(
      `El archivo de entrada "${options.entryFile}" ya no existe o dejó de ser HTML válido.`,
    );
  } else {
    passed.push(`Archivo de entrada "${options.entryFile}" presente`);
  }

  for (const file of options.files) {
    if (!options.touchedPaths.has(file.path) || file.type === 'asset') {
      continue;
    }

    const lowerPath = file.path.toLowerCase();
    if (file.type === 'html') {
      if (!file.content.trim()) {
        errors.push(`El archivo HTML "${file.path}" quedó vacío.`);
        continue;
      }
      if (typeof DOMParser !== 'undefined') {
        const doc = new DOMParser().parseFromString(file.content, 'text/html');
        const parseErr = doc.querySelector('parsererror');
        if (parseErr) {
          errors.push(`HTML inválido en "${file.path}".`);
          continue;
        }
        if (file.path === options.entryFile && !doc.body) {
          errors.push(`El HTML principal "${file.path}" carece de cuerpo <body>.`);
          continue;
        }
      }
      passed.push(`HTML validado en "${file.path}"`);
    } else if (file.type === 'css') {
      const cssErr = validateBalancedSyntax(file.content, file.path, 'css');
      if (cssErr) {
        errors.push(cssErr);
      } else {
        passed.push(`Sintaxis CSS validada en "${file.path}"`);
      }
    } else if (file.type === 'js') {
      const jsErr = validateBalancedSyntax(file.content, file.path, 'js');
      if (jsErr) {
        errors.push(jsErr);
      } else {
        passed.push(`Sintaxis JS validada en "${file.path}"`);
      }
    } else if (lowerPath.endsWith('.json')) {
      try {
        JSON.parse(file.content);
        passed.push(`JSON validado en "${file.path}"`);
      } catch {
        errors.push(`JSON inválido en "${file.path}".`);
      }
    }
  }

  return { errors, passed };
}

export function prepareValidatedPatchBundle(options: {
  project: VersionBProject;
  patchRequests: Array<{
    versionId: VersionId;
    unifiedDiff: string;
    summary: string;
  }>;
  now?: number;
}): PreparedProjectPatchBundle {
  const now = options.now ?? Date.now();
  const variantPatches: PreparedVariantPatch[] = [];
  const globalErrors: string[] = [];

  if (options.project.sourceKind === 'external-url') {
    return {
      valid: false,
      variantPatches: [],
      projectedProjectBytes: options.project.totalSizeBytes,
      storageWarning40MB: false,
      exceedsLimit50MB: false,
      hasAnyDestructiveChanges: false,
      globalErrors: [
        'Las URLs externas están en modo solo visualización y no aceptan parches Unified Diff.',
      ],
    };
  }

  const simulatedVersions: Record<VersionId, DesignVersion> = {
    A: {
      ...options.project.versions.A,
      files: cloneProjectFiles(options.project.versions.A.files),
      checkpoints: [...options.project.versions.A.checkpoints],
    },
    B: {
      ...options.project.versions.B,
      files: cloneProjectFiles(options.project.versions.B.files),
      checkpoints: [...options.project.versions.B.checkpoints],
    },
  };

  for (const req of options.patchRequests) {
    const currentVer = simulatedVersions[req.versionId];
    const originalFiles = cloneProjectFiles(currentVer.files);
    const tempFilesMap = new Map<string, ProjectFile>();
    for (const file of originalFiles) {
      tempFilesMap.set(file.path, { ...file });
    }

    let parsedPatches: FileDiffPatch[] = [];
    const validationErrors: string[] = [];
    const validationChecksPassed: string[] = [];

    try {
      parsedPatches = parseUnifiedDiff(req.unifiedDiff);
    } catch (err) {
      validationErrors.push(
        err instanceof Error
          ? err.message
          : 'No se pudo analizar el Unified Diff recibido.',
      );
      variantPatches.push({
        versionId: req.versionId,
        patches: [],
        destructive: {
          isDestructive: false,
          requiresExplicitConfirmation: false,
          findings: [],
        },
        validationErrors,
        validationChecksPassed,
        nextFiles: originalFiles,
        nextEntryFile: currentVer.entryFile,
        nextCheckpoint: {
          id: `cp-${now}-${req.versionId.toLowerCase()}`,
          createdAt: now,
          summary: req.summary,
          files: originalFiles,
          entryFile: currentVer.entryFile,
        },
      });
      continue;
    }

    const destructive = analyzeDestructiveChanges({
      patches: parsedPatches,
      originalFiles,
    });

    const touchedPaths = new Set<string>();

    for (const patch of parsedPatches) {
      touchedPaths.add(patch.targetPath);
      const existing = tempFilesMap.get(patch.targetPath);
      if (existing && existing.type === 'asset') {
        validationErrors.push(
          `El archivo "${patch.targetPath}" es binario y no puede editarse con Unified Diff.`,
        );
        continue;
      }

      const originalText = existing ? existing.content : null;
      try {
        const nextText = applyFilePatchToText(originalText, patch);
        if (nextText === null) {
          tempFilesMap.delete(patch.targetPath);
        } else {
          const nextFile: TextProjectFile = {
            path: patch.targetPath,
            type: existing?.type ?? classifyTextFileType(patch.targetPath),
            content: nextText,
            sizeBytes: measureUtf8Bytes(nextText),
          };
          tempFilesMap.set(patch.targetPath, nextFile);
        }
      } catch (err) {
        validationErrors.push(
          err instanceof Error
            ? err.message
            : `No se pudo aplicar el parche sobre "${patch.targetPath}".`,
        );
      }
    }

    const nextFiles = Array.from(tempFilesMap.values());
    let nextEntryFile = currentVer.entryFile || 'index.html';
    if (
      originalFiles.length === 0 &&
      !nextFiles.some((f) => f.path === nextEntryFile && f.type === 'html')
    ) {
      const createdHtml = nextFiles.find((f) => f.type === 'html');
      if (createdHtml) {
        nextEntryFile = createdHtml.path;
      }
    }

    if (validationErrors.length === 0) {
      const syntaxResult = validateTempProjectFiles({
        files: nextFiles,
        touchedPaths,
        entryFile: nextEntryFile,
      });
      validationErrors.push(...syntaxResult.errors);
      validationChecksPassed.push(...syntaxResult.passed);
    }

    const nextCheckpoint: VersionCheckpoint = {
      id: `cp-${now}-${req.versionId.toLowerCase()}`,
      createdAt: now,
      summary: req.summary || `Edición IA en Diseño ${req.versionId}`,
      files: cloneProjectFiles(nextFiles),
      entryFile: nextEntryFile,
    };

    simulatedVersions[req.versionId] = {
      ...currentVer,
      files: nextFiles,
      entryFile: nextEntryFile,
      checkpoints: appendVersionCheckpointFifo(
        currentVer.checkpoints,
        nextCheckpoint,
      ),
      updatedAt: now,
    };

    variantPatches.push({
      versionId: req.versionId,
      patches: parsedPatches,
      destructive,
      validationErrors,
      validationChecksPassed,
      nextFiles,
      nextEntryFile,
      nextCheckpoint,
    });
  }

  const projectedProjectBytes =
    calculateDeduplicatedVersionsBytes(simulatedVersions);
  const storageWarning40MB = projectedProjectBytes >= STORAGE_WARNING_BYTES;
  const exceedsLimit50MB = projectedProjectBytes > STORAGE_LIMIT_BYTES;

  if (exceedsLimit50MB) {
    globalErrors.push(
      `El proyecto alcanzaría ${formatBytes(projectedProjectBytes)} y supera el máximo de 50 MB en IndexedDB.`,
    );
  }

  const hasAnyDestructiveChanges = variantPatches.some(
    (vp) => vp.destructive.isDestructive,
  );
  const valid =
    globalErrors.length === 0 &&
    variantPatches.length > 0 &&
    variantPatches.every((vp) => vp.validationErrors.length === 0);

  return {
    valid,
    variantPatches,
    projectedProjectBytes,
    storageWarning40MB,
    exceedsLimit50MB,
    hasAnyDestructiveChanges,
    globalErrors,
  };
}

export function buildCommittedProjectFromPreparedPatches(options: {
  project: VersionBProject;
  bundle: PreparedProjectPatchBundle;
  now?: number;
}): VersionBProject {
  if (!options.bundle.valid) {
    throw new Error(
      'No se pueden guardar cambios que no hayan superado la validación previa.',
    );
  }
  const now = options.now ?? Date.now();
  const nextVersions: Record<VersionId, DesignVersion> = {
    A: options.project.versions.A,
    B: options.project.versions.B,
  };

  for (const vp of options.bundle.variantPatches) {
    const prev = nextVersions[vp.versionId];
    nextVersions[vp.versionId] = {
      ...prev,
      files: cloneProjectFiles(vp.nextFiles),
      entryFile: vp.nextEntryFile,
      checkpoints: appendVersionCheckpointFifo(
        prev.checkpoints,
        vp.nextCheckpoint,
      ),
      updatedAt: now,
    };
  }

  const totalSizeBytes = calculateDeduplicatedVersionsBytes(nextVersions);
  const hasAnyFiles =
    nextVersions.A.files.length > 0 || nextVersions.B.files.length > 0;
  const nextSourceKind =
    options.project.sourceKind === 'sample'
      ? 'static'
      : options.project.sourceKind === 'blank'
        ? hasAnyFiles
          ? 'static'
          : 'blank'
        : options.project.sourceKind;

  return {
    ...options.project,
    sourceKind: nextSourceKind,
    versions: nextVersions,
    totalSizeBytes,
    updatedAt: now,
  };
}
