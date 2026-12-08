import type { ProjectFile } from '../../version-b/types';
import type { FileDiffPatch } from './unifiedDiff';

export type DestructiveReasonCode =
  | 'file-deletion'
  | 'component-deletion'
  | 'function-deletion'
  | 'excessive-line-changes'
  | 'security-or-config-change';

export interface DestructiveFinding {
  code: DestructiveReasonCode;
  filePath: string;
  title: string;
  detail: string;
  severity: 'high' | 'critical';
}

export interface DestructiveAnalysisResult {
  isDestructive: boolean;
  requiresExplicitConfirmation: boolean;
  findings: DestructiveFinding[];
}

const LANDMARK_TAGS = [
  'header',
  'nav',
  'main',
  'form',
  'footer',
  'section',
  'aside',
  'dialog',
  'button',
];

const SECURITY_CONFIG_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
  {
    pattern: /content-security-policy|http-equiv\s*=\s*["']?content-security-policy/i,
    label: 'Directiva Content-Security-Policy',
  },
  {
    pattern: /\bsandbox\s*=/i,
    label: 'Atributo sandbox de aislamiento',
  },
  {
    pattern: /\breferrerpolicy\s*=/i,
    label: 'Política referrerPolicy',
  },
  {
    pattern: /window\.postMessage|\.postMessage\s*\(|addEventListener\s*\(\s*['"]message['"]/i,
    label: 'Canal de mensajería postMessage',
  },
  {
    pattern: /<script[^>]+src\s*=\s*["']https?:\/\//i,
    label: 'Referencia a script externo HTTPS',
  },
  {
    pattern: /<link[^>]+href\s*=\s*["']https?:\/\//i,
    label: 'Referencia a hoja de estilos externa HTTPS',
  },
  {
    pattern: /\beval\s*\(|new\s+Function\s*\(|document\.write\s*\(/i,
    label: 'Ejecución dinámica de código o escritura directa en documento',
  },
];

function extractRemovedAndAddedLines(patch: FileDiffPatch): {
  removed: string[];
  added: string[];
} {
  const removed: string[] = [];
  const added: string[] = [];
  for (const hunk of patch.hunks) {
    for (const line of hunk.lines) {
      if (line.kind === 'remove') {
        removed.push(line.content);
      } else if (line.kind === 'add') {
        added.push(line.content);
      }
    }
  }
  return { removed, added };
}

function countTagOpenings(lines: string[], tag: string): number {
  const regex = new RegExp(`<${tag}\\b`, 'gi');
  let count = 0;
  for (const line of lines) {
    const matches = line.match(regex);
    if (matches) {
      count += matches.length;
    }
  }
  return count;
}

function extractFunctionIdentifiers(lines: string[]): string[] {
  const names = new Set<string>();
  const joined = lines.join('\n');

  const fnDecl = /\b(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/g;
  for (const m of joined.matchAll(fnDecl)) {
    if (m[1]) {
      names.add(m[1]);
    }
  }

  const varFn =
    /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/g;
  for (const m of joined.matchAll(varFn)) {
    if (m[1]) {
      names.add(m[1]);
    }
  }

  const listener = /\baddEventListener\s*\(\s*['"]([^'"]+)['"]/g;
  for (const m of joined.matchAll(listener)) {
    if (m[1]) {
      names.add(`listener:${m[1]}`);
    }
  }

  return Array.from(names);
}

export function analyzeDestructiveChanges(options: {
  patches: FileDiffPatch[];
  originalFiles: ProjectFile[];
}): DestructiveAnalysisResult {
  const findings: DestructiveFinding[] = [];
  const fileMap = new Map<string, ProjectFile>();
  for (const file of options.originalFiles) {
    fileMap.set(file.path, file);
  }

  for (const patch of options.patches) {
    const original = fileMap.get(patch.targetPath);
    const originalText =
      original && original.type !== 'asset' ? original.content : '';
    const originalLineCount = originalText
      ? originalText.replace(/\r\n/g, '\n').split('\n').length
      : 0;

    // 1. Eliminación de archivos
    if (patch.action === 'delete') {
      findings.push({
        code: 'file-deletion',
        filePath: patch.targetPath,
        title: 'Eliminación de archivo del proyecto',
        detail: `Se eliminará completamente el archivo "${patch.targetPath}".`,
        severity: 'critical',
      });
      continue;
    }

    const { removed, added } = extractRemovedAndAddedLines(patch);

    // 2. Modificación o eliminación de más del 30 % de líneas de un archivo
    if (patch.action === 'modify' && originalLineCount > 0) {
      const impactedLines = Math.max(patch.removedLines, patch.addedLines);
      const ratio = impactedLines / originalLineCount;
      if (ratio > 0.3) {
        const pct = Math.round(ratio * 100);
        findings.push({
          code: 'excessive-line-changes',
          filePath: patch.targetPath,
          title: `Modificación masiva (${pct} % del archivo)`,
          detail: `Se alteran o eliminan ${impactedLines} de ${originalLineCount} líneas (${pct} %, superior al umbral de 30 %).`,
          severity: pct >= 60 ? 'critical' : 'high',
        });
      }
    }

    // 3. Eliminación o alteración destructiva de componentes estructurales HTML
    const removedComponents: string[] = [];
    for (const tag of LANDMARK_TAGS) {
      const removedCount = countTagOpenings(removed, tag);
      const addedCount = countTagOpenings(added, tag);
      if (removedCount > addedCount) {
        removedComponents.push(`<${tag}>`);
      }
    }
    if (removedComponents.length > 0) {
      findings.push({
        code: 'component-deletion',
        filePath: patch.targetPath,
        title: 'Eliminación o alteración destructiva de componentes',
        detail: `Se reducen o eliminan bloques estructurales (${removedComponents.join(', ')}) sin reemplazo equivalente.`,
        severity: 'high',
      });
    }

    // 4. Eliminación o alteración destructiva de funciones o manejadores importantes
    const removedFns = extractFunctionIdentifiers(removed);
    const addedFns = new Set(extractFunctionIdentifiers(added));
    const missingFns = removedFns.filter((fn) => !addedFns.has(fn));
    if (missingFns.length > 0) {
      findings.push({
        code: 'function-deletion',
        filePath: patch.targetPath,
        title: 'Eliminación de funciones o manejadores JS',
        detail: `Se eliminan definiciones o escuchadores existentes (${missingFns.join(', ')}).`,
        severity: 'high',
      });
    }

    // 5. Cambios de configuración o seguridad
    const isConfigFile =
      patch.targetPath.toLowerCase().endsWith('.json') ||
      patch.targetPath.toLowerCase().endsWith('.config.js');
    const securityMatches = new Set<string>();
    for (const line of [...removed, ...added]) {
      for (const rule of SECURITY_CONFIG_PATTERNS) {
        if (rule.pattern.test(line)) {
          securityMatches.add(rule.label);
        }
      }
    }
    if (isConfigFile || securityMatches.size > 0) {
      const reasons = [
        ...(isConfigFile ? [`Archivo de configuración (${patch.targetPath})`] : []),
        ...Array.from(securityMatches),
      ];
      findings.push({
        code: 'security-or-config-change',
        filePath: patch.targetPath,
        title: 'Cambios de configuración o seguridad',
        detail: `Se detectaron modificaciones sensibles: ${reasons.join('; ')}.`,
        severity: 'critical',
      });
    }
  }

  return {
    isDestructive: findings.length > 0,
    requiresExplicitConfirmation: findings.length > 0,
    findings,
  };
}
