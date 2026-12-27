import crypto from 'node:crypto';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { getServerAiConfig } from './config.ts';
import {
  PersistenceError,
  commitTokenReservation,
  failAmbiguousTokenReservation,
  releaseTokenReservation,
  reserveTokenBudget,
} from './rateLimiter.ts';
import {
  instructionNeedsWebSearch,
  isSafeHttpUrl,
  performServerWebSearch,
  type WebSearchSource,
} from './webSearch.ts';

export type { WebSearchSource };

export interface VariantPromptInput {
  versionId: 'A' | 'B';
  entryFile: string;
  files: Array<{
    path: string;
    type: string;
    content: string;
  }>;
}

export interface ConversationTurnInput {
  role: 'user' | 'assistant';
  targetVersion: 'A' | 'B' | 'both';
  content: string;
}

export interface ReferenceImageInput {
  name: string;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';
  data: string;
}

/**
 * Recalcula únicamente los contadores de cada hunk a partir de sus líneas reales.
 * No modifica el contenido del parche: la validación de rutas y coincidencia exacta
 * sigue ejecutándose después, en el parser/aplicador de Unified Diff.
 */
export function normalizeUnifiedDiffHunkCounts(diff: string): string {
  const lines = diff.replace(/\r\n/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const match = lines[i].match(/^(\s*)@@\s+-(\d+)(?:,(\d+))?\s+\+(\d+)(?:,(\d+))?\s+@@(.*)$/);
    if (!match) continue;

    let oldCount = 0;
    let newCount = 0;
    let sawBody = false;
    for (let j = i + 1; j < lines.length; j += 1) {
      const line = lines[j];
      if (line.startsWith('diff --git ') || (line.startsWith('--- ') && lines[j + 1]?.startsWith('+++ '))) break;
      if (/^\s*@@/.test(line)) break;
      if (line.startsWith('\\ No newline')) continue;
      const prefix = line[0];
      if (prefix === ' ') {
        oldCount += 1;
        newCount += 1;
        sawBody = true;
      } else if (prefix === '-') {
        oldCount += 1;
        sawBody = true;
      } else if (prefix === '+') {
        newCount += 1;
        sawBody = true;
      } else if (line === '' && j === lines.length - 1) {
        continue;
      } else {
        // No "reparar" bloques ambiguos: el parser seguro debe rechazarlos.
        break;
      }
    }

    if (!sawBody) continue;
    const oldStart = Number(match[2]);
    const newStart = Number(match[4]);
    const oldRange = oldCount === 1 ? String(oldStart) : `${oldStart},${oldCount}`;
    const newRange = newCount === 1 ? String(newStart) : `${newStart},${newCount}`;
    lines[i] = `${match[1]}@@ -${oldRange} +${newRange} @@${match[6]}`;
  }
  return lines.join('\n');
}

export interface GeneratedPatchItem {
  versionId: 'A' | 'B';
  unifiedDiff: string;
  touchedPaths: string[];
}

export interface GeminiEditOutput {
  modelUsed: string;
  attemptedModels: string[];
  failoverUsed: boolean;
  reply: string;  summary: string;
  patches: GeneratedPatchItem[];
  webSources: WebSearchSource[];
  webSearchQueries: string[];
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export interface ModelValidationItem {
  model: string;
  available: boolean;
  statusCode?: number;
  error?: string;
}

export interface ModelValidationReport {
  keyConfigured: boolean;
  allModelsAvailable: boolean;
  primaryAvailable: boolean;
  checkedAt: string;
  results: ModelValidationItem[];
  suggestedAlternatives: string[];
  message: string;
}

export class GeminiBackendError extends Error {
  status: number;
  code: string;
  details?: Record<string, unknown>;

  constructor(
    message: string,
    status: number,
    code: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'GeminiBackendError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let cachedClientKey = '';
let cachedClient: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI {
  const { geminiApiKey } = getServerAiConfig();
  if (!geminiApiKey) {
    throw new GeminiBackendError(
      'Falta GEMINI_API_KEY en el servidor Express. Configura GEMINI_API_KEY en el entorno del servidor para usar el agente IA.',
      503,
      'GEMINI_KEY_MISSING',
    );
  }
  if (!cachedClient || cachedClientKey !== geminiApiKey) {
    cachedClient = new GoogleGenAI({
      apiKey: geminiApiKey,
      httpOptions: {
        timeout: 30_000,
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    cachedClientKey = geminiApiKey;
  }
  return cachedClient;
}

function redactSecretLikeTokens(text: string): string {
  return text
    .replace(/\b(?:AIza[0-9A-Za-z_-]{20,}|AQ\.[0-9A-Za-z._-]{12,}|ya29\.[0-9A-Za-z._-]{12,}|sk-[0-9A-Za-z_-]{16,})\b/g, '[CLAVE_OCULTA]');
}

function extractErrorInfo(err: unknown): {
  status?: number;
  name?: string;
  message: string;
} {
  if (err && typeof err === 'object') {
    const record = err as Record<string, unknown>;
    let status =
      typeof record.status === 'number'
        ? record.status
        : typeof record.statusCode === 'number'
          ? record.statusCode
          : undefined;
    const name = typeof record.name === 'string' ? record.name : undefined;
    let rawMessage =
      typeof record.message === 'string'
        ? record.message
        : String(err);

    const trimmed = rawMessage.trim();
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        const parsed = JSON.parse(trimmed) as {
          error?: { code?: unknown; message?: unknown; status?: unknown };
          message?: unknown;
        };
        const inner = parsed.error;
        if (inner && typeof inner.message === 'string' && inner.message.trim()) {
          rawMessage = inner.message.trim();
          if (status === undefined && typeof inner.code === 'number') {
            status = inner.code;
          }
          if (typeof inner.status === 'string' && inner.status.trim()) {
            rawMessage = `${rawMessage} (${inner.status.trim()})`;
          }
        } else if (typeof parsed.message === 'string' && parsed.message.trim()) {
          rawMessage = parsed.message.trim();
        }
      } catch {
        // Mantener mensaje original si no es JSON válido
      }
    }
