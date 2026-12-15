import {
  getFileExtension,
  isSupportedAssetExtension,
  isZipFileName,
  normalizeProjectPath,
} from '../preview/externalResourcePolicy';

export type DiffLineKind = 'context' | 'add' | 'remove';

export interface DiffLine {
  kind: DiffLineKind;
  content: string;
  oldLineNumber?: number;
  newLineNumber?: number;
}

export interface DiffHunk {
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  header: string;
  lines: DiffLine[];
}

export interface FileDiffPatch {
  oldPath: string | null;
  newPath: string | null;
  targetPath: string;
  action: 'create' | 'modify' | 'delete';
  hunks: DiffHunk[];
  addedLines: number;
  removedLines: number;
}

function stripDiffCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const fenceMatch = trimmed.match(/^```(?:diff|patch)?\s*\n([\s\S]*?)\n```$/i);
  const unwrapped = fenceMatch ? fenceMatch[1] : trimmed;
  return unwrapped
    .split('\n')
    .filter((line) => !/^\s*```(?:diff|patch)?\s*$/i.test(line))
    .join('\n');
}

function parseHeaderPath(rawToken: string): string | null {
  const clean = rawToken.trim().split('\t')[0]?.trim() ?? '';
  if (
    !clean ||
    clean === '/dev/null' ||
    clean === 'dev/null' ||
    clean === 'a/dev/null' ||
    clean === 'b/dev/null'
  ) {
    return null;
  }
  const withoutGitPrefix = clean.replace(/^(?:a|b)\//, '');
  const normalized = normalizeProjectPath(withoutGitPrefix);
  if (!normalized) {
    throw new Error(
      `Ruta insegura o inválida en el Unified Diff: "${rawToken.trim()}".`,
    );
  }
  if (isZipFileName(normalized)) {
    throw new Error(
      `Los archivos ZIP están fuera del alcance MVP (${normalized}).`,
    );
  }
  if (isSupportedAssetExtension(getFileExtension(normalized))) {
    throw new Error(
      `No se puede modificar un archivo binario mediante Unified Diff (${normalized}).`,
    );
  }
  return normalized;
}

export function parseUnifiedDiff(rawDiff: string): FileDiffPatch[] {
  const cleaned = stripDiffCodeFences(rawDiff).replace(/\r\n/g, '\n');
  if (!cleaned.trim()) {
    throw new Error('El Unified Diff recibido está vacío.');
  }

  const lines = cleaned.split('\n');
  const patches: FileDiffPatch[] = [];
  const seenTargetPaths = new Set<string>();

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    // Ignorar líneas de metadatos git opcionales entre archivos
    if (
      line === '' ||
      line.startsWith('diff --git ') ||
      line.startsWith('index ') ||
      line.startsWith('new file mode ') ||
      line.startsWith('deleted file mode ')
    ) {
      i += 1;
      continue;
    }

    if (!line.startsWith('--- ')) {
      throw new Error(
        `Sintaxis Unified Diff inválida en la línea ${i + 1}: se esperaba cabecera "--- ".`,
      );
    }

    const oldPath = parseHeaderPath(line.slice(4));
    i += 1;
    if (i >= lines.length || !lines[i].startsWith('+++ ')) {
      throw new Error(
        `Sintaxis Unified Diff inválida: falta cabecera "+++ " después de "${line}".`,
      );
    }

    const newPath = parseHeaderPath(lines[i].slice(4));
    i += 1;

    if (!oldPath && !newPath) {
      throw new Error(
        'Unified Diff inválido: tanto el archivo origen como el destino son /dev/null.',
      );
    }

    const action: FileDiffPatch['action'] =
      oldPath === null ? 'create' : newPath === null ? 'delete' : 'modify';
    const targetPath = (newPath ?? oldPath) as string;
    const targetPathKey = targetPath.toLocaleLowerCase('en-US');
    if (seenTargetPaths.has(targetPathKey)) {
      throw new Error(`El Unified Diff contiene más de un bloque para "${targetPath}".`);
    }
    seenTargetPaths.add(targetPathKey);

    if (action === 'modify' && oldPath !== newPath) {
      throw new Error('No se permiten renombrados de archivos mediante Unified Diff.');
    }

    const hunks: DiffHunk[] = [];
    let addedLines = 0;
    let removedLines = 0;

    while (i < lines.length) {
      const current = lines[i];
      const trimmedCurrent = current.trim();
      if (current.startsWith('diff --git ') || current.startsWith('--- ')) {
        break;
      }
      if (!trimmedCurrent.startsWith('@@')) {
        if (current === '' || current.startsWith('\\ No newline')) {
          i += 1;
          continue;
        }
        // Si el modelo omitió la cabecera @@ tras +++ b/... y empezó directo con líneas de diff
        throw new Error(
          `Sintaxis Unified Diff inválida cerca de "${current}" en ${targetPath}.`,
        );
      }

      const hunkMatch = trimmedCurrent.match(
        /^@@\s*-(\d+)(?:,(\d+))?\s+\+(\d+)(?:,(\d+))?\s*@@(.*)$/,
      );
      if (!hunkMatch) {
        throw new Error(
          `Cabecera de hunk inválida en ${targetPath}: "${current}".`,
        );
      }

      const oldStart = Number(hunkMatch[1]);
      const oldCount =
        hunkMatch[2] !== undefined ? Number(hunkMatch[2]) : 1;
      const newStart = Number(hunkMatch[3]);
      const newCount =
        hunkMatch[4] !== undefined ? Number(hunkMatch[4]) : 1;

      if (
        !Number.isSafeInteger(oldStart) ||
        !Number.isSafeInteger(newStart) ||
        !Number.isSafeInteger(oldCount) ||
        !Number.isSafeInteger(newCount) ||
        oldCount < 0 ||
        newCount < 0 ||
        (oldCount === 0 && oldStart < 0) ||
        (newCount === 0 && newStart < 0)
      ) {
        throw new Error(`Conteos de hunk inválidos en ${targetPath}.`);
      }

      const hunkLines: DiffLine[] = [];
      let oldCursor = oldStart;
      let newCursor = newStart;
      let consumedOldLines = 0;
      let consumedNewLines = 0;

      i += 1;
      while (i < lines.length) {
        const hunkLine = lines[i];
        if (hunkLine.startsWith('\\ No newline')) {
          i += 1;
          continue;
        }
        const isNextFileHeader =
          hunkLine.startsWith('diff --git ') ||
          (hunkLine.startsWith('--- ') &&
            i + 1 < lines.length &&
            lines[i + 1].startsWith('+++ '));
        if (hunkLine.trim().startsWith('@@') || isNextFileHeader) {
          break;
        }

        const prefix = hunkLine[0];
        const body = hunkLine.slice(1);

        if (prefix === '+') {
          consumedNewLines += 1;
          hunkLines.push({
            kind: 'add',
            content: body,
            newLineNumber: newCursor,
          });
          newCursor += 1;
          addedLines += 1;
        } else if (prefix === '-') {
          consumedOldLines += 1;
          hunkLines.push({
            kind: 'remove',
            content: body,
            oldLineNumber: oldCursor,
          });
          oldCursor += 1;
          removedLines += 1;
        } else if (prefix === ' ') {
          consumedOldLines += 1;
          consumedNewLines += 1;
          hunkLines.push({
            kind: 'context',
            content: body,
            oldLineNumber: oldCursor,
            newLineNumber: newCursor,
          });
          oldCursor += 1;
          newCursor += 1;
        } else {
          throw new Error(
            `Línea de hunk inválida en ${targetPath}: falta el prefijo de contexto, adición o eliminación.`,
          );
        }

        i += 1;
      }

      if (hunkLines.length === 0) {
        throw new Error(`El hunk "${current}" en ${targetPath} está vacío.`);
      }
      if (consumedOldLines !== oldCount || consumedNewLines !== newCount) {
        throw new Error(
          `Conteos inconsistentes en ${targetPath}: la cabecera declara -${oldCount}/+${newCount}, pero el bloque contiene -${consumedOldLines}/+${consumedNewLines}.`,
        );
      }

      hunks.push({
        oldStart,
        oldCount,
        newStart,
        newCount,
        header: current,
        lines: hunkLines,
      });
    }

    if (hunks.length === 0) {
      throw new Error(
        `El archivo "${targetPath}" no contiene ningún hunk aplicable.`,
      );
    }

    patches.push({
      oldPath,
      newPath,
      targetPath,
      action,
      hunks,
      addedLines,
      removedLines,
    });
  }

  if (patches.length === 0) {
    throw new Error('No se encontraron bloques Unified Diff válidos.');
  }

  return patches;
}

function matchesExpectedSequence(
  sourceLines: string[],
  startIndex: number,
  expectedOldLines: string[],
  mode: 'exact' | 'trim' | 'collapse-ws' = 'exact',
): boolean {
  if (startIndex < 0 || startIndex + expectedOldLines.length > sourceLines.length) {
    return false;
  }
  for (let idx = 0; idx < expectedOldLines.length; idx += 1) {
    const a = sourceLines[startIndex + idx];
    const b = expectedOldLines[idx];
    if (mode === 'exact') {
      if (a !== b) return false;
    } else if (mode === 'trim') {
      if (a.trim() !== b.trim()) return false;
    } else {
      if (a.replace(/\s+/g, ' ').trim() !== b.replace(/\s+/g, ' ').trim()) {
        return false;
      }
    }
  }
  return true;
}

function findHunkStartIndex(
  sourceLines: string[],
  preferredIndex: number,
  expectedOldLines: string[],
): number {
  if (expectedOldLines.length === 0) {
    return Math.min(Math.max(preferredIndex, 0), sourceLines.length);
  }
  if (matchesExpectedSequence(sourceLines, preferredIndex, expectedOldLines, 'exact')) {
    return preferredIndex;
  }
  for (let offset = 1; offset <= sourceLines.length; offset += 1) {
    if (
      matchesExpectedSequence(
        sourceLines,
        preferredIndex - offset,
        expectedOldLines,
        'exact',
      )
    ) {
      return preferredIndex - offset;
    }
    if (
      matchesExpectedSequence(
        sourceLines,
        preferredIndex + offset,
        expectedOldLines,
        'exact',
      )
    ) {
      return preferredIndex + offset;
    }
  }
  // Segundo intento tolerante a pequeños cambios de indentación en contexto generado por IA
  for (let offset = 0; offset <= sourceLines.length; offset += 1) {
    if (
      matchesExpectedSequence(
        sourceLines,
        preferredIndex - offset,
        expectedOldLines,
        'trim',
      )
    ) {
      return preferredIndex - offset;
    }
    if (
      offset > 0 &&
      matchesExpectedSequence(
        sourceLines,
        preferredIndex + offset,
        expectedOldLines,
        'trim',
      )
    ) {
      return preferredIndex + offset;
    }
  }
  // Tercer intento con espacios internos normalizados solo si existe coincidencia única
  const wsMatches: number[] = [];
  for (let idx = 0; idx <= sourceLines.length - expectedOldLines.length; idx += 1) {
    if (
      matchesExpectedSequence(
        sourceLines,
        idx,
        expectedOldLines,
        'collapse-ws',
      )
    ) {
      wsMatches.push(idx);
      if (wsMatches.length > 1) {
        break;
      }
    }
  }
  if (wsMatches.length === 1) {
    return wsMatches[0];
  }
  return -1;
}

function findUniqueBlankLineTolerantSpan(
  sourceLines: string[],
  expectedOldLines: string[],
): { startIndex: number; deleteCount: number } | null {
  const norm = (line: string) => line.replace(/\s+/g, ' ').trim();
  const needle = expectedOldLines.map(norm).filter((l) => l.length > 0);
  if (needle.length < 2) {
    return null;
  }

  const nonEmptyEntries: Array<{ lineIndex: number; text: string }> = [];
  for (let idx = 0; idx < sourceLines.length; idx += 1) {
    const t = norm(sourceLines[idx]);
    if (t.length > 0) {
      nonEmptyEntries.push({ lineIndex: idx, text: t });
    }
  }

  const matches: Array<{ startIndex: number; deleteCount: number }> = [];
  for (let i = 0; i <= nonEmptyEntries.length - needle.length; i += 1) {
    let ok = true;
    for (let j = 0; j < needle.length; j += 1) {
      if (nonEmptyEntries[i + j].text !== needle[j]) {
        ok = false;
        break;
      }
    }
    if (ok) {
      const startIndex = nonEmptyEntries[i].lineIndex;
      const endIndex = nonEmptyEntries[i + needle.length - 1].lineIndex;
      matches.push({
        startIndex,
        deleteCount: endIndex - startIndex + 1,
      });
      if (matches.length > 1) {
        return null;
      }
    }
  }

  return matches.length === 1 ? matches[0] : null;
}

function findUniqueCoreChangeSpan(
  sourceLines: string[],
  hunk: DiffHunk,
): { startIndex: number; deleteCount: number; replacementLines: string[] } | null {
  const firstChangeIdx = hunk.lines.findIndex((l) => l.kind !== 'context');
  if (firstChangeIdx === -1) {
    return null;
  }
  let lastChangeIdx = -1;
  for (let i = hunk.lines.length - 1; i >= 0; i -= 1) {
    if (hunk.lines[i].kind !== 'context') {
      lastChangeIdx = i;
      break;
    }
  }
  if (lastChangeIdx < firstChangeIdx) {
    return null;
  }

  const coreLines = hunk.lines.slice(firstChangeIdx, lastChangeIdx + 1);
  const coreOldLines = coreLines
    .filter((l) => l.kind === 'context' || l.kind === 'remove')
    .map((l) => l.content);
  const hasRemoveLines = coreLines.some((l) => l.kind === 'remove');
  if (!hasRemoveLines || coreOldLines.length === 0) {
    return null;
  }

  const nonEmptyOld = coreOldLines
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l.length > 0);
  if (nonEmptyOld.length === 0) {
    return null;
  }
  if (nonEmptyOld.length === 1 && nonEmptyOld[0].length < 20) {
    return null;
  }

  const matches: number[] = [];
  for (let idx = 0; idx <= sourceLines.length - coreOldLines.length; idx += 1) {
    if (matchesExpectedSequence(sourceLines, idx, coreOldLines, 'collapse-ws')) {
      matches.push(idx);
      if (matches.length > 1) {
        return null;
      }
    }
  }
  if (matches.length !== 1) {
    return null;
  }

  const replacementLines = coreLines
    .filter((l) => l.kind === 'context' || l.kind === 'add')
    .map((l) => l.content);

  return {
    startIndex: matches[0],
    deleteCount: coreOldLines.length,
    replacementLines,
  };
}

export function applyFilePatchToText(
  originalContent: string | null,
  patch: FileDiffPatch,
): string | null {
  if (patch.action === 'delete') {
    if (originalContent === null) {
      throw new Error(
        `No se puede eliminar "${patch.targetPath}" porque no existe en esta variante.`,
      );
    }

    const normalizedOriginal = originalContent
      .replace(/^\\uFEFF/, '')
      .replace(/\\r\\n/g, '\\n');
    const originalLines = normalizedOriginal.split('\\n');
    if (originalLines[originalLines.length - 1] === '' && normalizedOriginal.endsWith('\\n')) {
      originalLines.pop();
    }

    const deletedLines: string[] = [];
    for (const hunk of patch.hunks) {
      for (const line of hunk.lines) {
        if (line.kind !== 'remove') {
          throw new Error(
            `El parche de eliminación de "${patch.targetPath}" contiene líneas que no son eliminaciones.`,
          );
        }
        deletedLines.push(line.content);
      }
    }

    if (
      patch.hunks.length === 0 ||
      deletedLines.length !== originalLines.length ||
      deletedLines.some((line, index) => line !== originalLines[index])
    ) {
      throw new Error(
        `No se puede eliminar "${patch.targetPath}": el contenido del parche no coincide exactamente con el archivo actual.`,
      );
    }

    return null;
  }

  if (patch.action === 'create') {
    if (originalContent !== null) {
      throw new Error(
        `No se puede crear "${patch.targetPath}" porque ya existe en esta variante.`,
      );
    }
    const createdLines: string[] = [];
    for (const hunk of patch.hunks) {
      for (const line of hunk.lines) {
        if (line.kind === 'add' || line.kind === 'context') {
          createdLines.push(line.content);
        }
      }
    }
    return createdLines.join('\n');
  }

  if (originalContent === null) {
    throw new Error(
      `El archivo "${patch.targetPath}" no existe para aplicar el parche.`,
    );
  }

  const workingLines = originalContent
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .split('\n');
  let cumulativeLineDelta = 0;

  for (const hunk of patch.hunks) {
    const expectedOldLines = hunk.lines
      .filter((l) => l.kind === 'context' || l.kind === 'remove')
      .map((l) => l.content);

    const replacementLines = hunk.lines
      .filter((l) => l.kind === 'context' || l.kind === 'add')
      .map((l) => l.content);

    const baseIndex =
      Math.max(0, hunk.oldStart - 1) + cumulativeLineDelta;
    const matchIndex = findHunkStartIndex(
      workingLines,
      baseIndex,
      expectedOldLines,
    );

    if (matchIndex !== -1) {
      workingLines.splice(
        matchIndex,
        expectedOldLines.length,
        ...replacementLines,
      );
      cumulativeLineDelta += replacementLines.length - expectedOldLines.length;
      continue;
    }

    const tolerantSpan = findUniqueBlankLineTolerantSpan(
      workingLines,
      expectedOldLines,
    );
    if (tolerantSpan) {
      workingLines.splice(
        tolerantSpan.startIndex,
        tolerantSpan.deleteCount,
        ...replacementLines,
      );
      cumulativeLineDelta += replacementLines.length - tolerantSpan.deleteCount;
      continue;
    }

    const coreSpan = findUniqueCoreChangeSpan(workingLines, hunk);
    if (coreSpan) {
      workingLines.splice(
        coreSpan.startIndex,
        coreSpan.deleteCount,
        ...coreSpan.replacementLines,
      );
      cumulativeLineDelta +=
        coreSpan.replacementLines.length - coreSpan.deleteCount;
      continue;
    }

    throw new Error(
      `El hunk ${hunk.header} no coincide con el contenido actual de "${patch.targetPath}".`,
    );
  }

  return workingLines.join('\n');
}
