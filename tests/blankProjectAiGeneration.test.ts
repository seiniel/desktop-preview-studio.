import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createBaseExpressApp } from '../server.ts';
import { getServerAiConfig } from '../server/config.ts';
import {
  buildDesignAgentPrompt,
  normalizeUnifiedDiffHunkCounts,
  type GeminiClientLike,
} from '../server/geminiClient.ts';
import { resetRateLimiterStateForTests } from '../server/rateLimiter.ts';
import {
  buildCommittedProjectFromPreparedPatches,
  prepareValidatedPatchBundle,
} from '../src/features/diff/patchApplier.ts';
import { buildStaticPreviewBundle } from '../src/features/preview/previewBundler.ts';
import { DesktopBrowserPreview } from '../src/version-b/components/DesktopBrowserPreview.tsx';
import { VersionBToolbar } from '../src/version-b/components/VersionBToolbar.tsx';
import {
  createExternalUrlProject,
  createProject,
  createStaticProject,
  duplicateProject,
  getProjectById,
  renameProject,
  saveProject,
} from '../src/version-b/services/projectStorage.ts';
import type { TextProjectFile } from '../src/version-b/types.ts';

test('conserva líneas vacías añadidas al normalizar diffs de archivos nuevos', () => {
  const raw = [
    '--- /dev/null',
    '+++ b/index.html',
    '@@ -0,0 +1,5 @@',
    '+<main>',
    '+  <h1>Hola</h1>',
    '',
    '+  <p>Arquitectura</p>',
    '+</main>',
  ].join('\\n');
  const normalized = normalizeUnifiedDiffHunkCounts(raw);
  assert.match(normalized, /@@ -0,0 \\+1,5 @@/);
  assert.match(normalized, /<h1>Hola<\\/h1>\\n\\+\\n\\+  <p>/);
});

test('normaliza los conteos Unified Diff en bloques de creación con líneas vacías', () => {
  const raw = [
    '--- /dev/null',
    '+++ b/index.html',
    '@@ -0,0 +1,15 @@',
    '+<!doctype html>',
    '+<html lang="es">',
    '+<head>',
    '+  <meta charset="UTF-8">',
    '+</head>',
    '+<body>',
    '+  <main>',
    '+    <h1>Arquitectura</h1>',
    '+  </main>',
    '+</body>',
    '+</html>',
    '+',
  ].join('\n');
  const normalized = normalizeUnifiedDiffHunkCounts(raw);
  assert.match(normalized, /@@ -0,0 \+1,12 @@/);
  assert.doesNotMatch(normalized, /@@ -0,0 \+1,15 @@/);
});

function cloneMockIdbValue<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (typeof Blob !== 'undefined' && value instanceof Blob) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => cloneMockIdbValue(item)) as unknown as T;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (v !== undefined) {
      out[k] = cloneMockIdbValue(v);
    }
  }
  return out as T;
}

interface MockStoreSchema {
  keyPath: string;
  records: Map<string, Record<string, unknown>>;
}

function createMockIndexedDBEnvironment() {
  const databases = new Map<string, Map<string, MockStoreSchema>>();

  const ensureDbStores = (name: string): Map<string, MockStoreSchema> => {
    let stores = databases.get(name);
    if (!stores) {
      stores = new Map();
      databases.set(name, stores);
    }
    return stores;
  };

  const factory = {
    open(name: string, _version?: number) {
      const stores = ensureDbStores(name);
      const isNew = stores.size === 0;
      const openReq: Record<string, unknown> = {
        result: null,
        error: null,
        onsuccess: null,
        onerror: null,
        onupgradeneeded: null,
      };

      const dbObj = {
        name,
        version: _version ?? 1,
        objectStoreNames: {
          contains(storeName: string) {
            return stores.has(storeName);
          },
        },
        createObjectStore(storeName: string, opts?: { keyPath?: string }) {
          const schema: MockStoreSchema = {
            keyPath: opts?.keyPath ?? 'id',
            records: new Map(),
          };
          stores.set(storeName, schema);
          return {
            createIndex() {
              return {};
            },
          };
        },
        transaction(storeNames: string | string[]) {
          const names = Array.isArray(storeNames) ? storeNames : [storeNames];
          const queue: Array<() => void> = [];
          let pumpScheduled = false;
          let closedOrCompleted = false;

          const tx: Record<string, unknown> = {
            error: null,
            oncomplete: null,
            onerror: null,
            onabort: null,
            objectStore(storeName: string) {
              if (!names.includes(storeName)) {
                throw new Error(`Store "${storeName}" no pertenece a la transacción.`);
              }
              const schema = stores.get(storeName);
              if (!schema) {
                throw new Error(`Store "${storeName}" no existe.`);
              }
              const enqueueRequest = (run: () => unknown) => {
                const req: Record<string, unknown> = {
                  result: undefined,
                  error: null,
                  onsuccess: null,
                  onerror: null,
                };
                queue.push(() => {
                  try {
                    req.result = run();
                    if (typeof req.onsuccess === 'function') {
                      (req.onsuccess as (ev: unknown) => void)({ target: req });
                    }
                  } catch (err) {
                    req.error = err;
                    tx.error = err;
                    if (typeof req.onerror === 'function') {
                      (req.onerror as (ev: unknown) => void)({ target: req });
                    }
                    if (typeof tx.onerror === 'function') {
                      (tx.onerror as (ev: unknown) => void)({ target: tx });
                    }
                  }
                });
                schedulePump();
                return req;
              };

              return {
                get(key: string) {
                  return enqueueRequest(() => {
                    const hit = schema.records.get(String(key));
                    return hit === undefined ? undefined : cloneMockIdbValue(hit);
                  });
                },
                getAll() {
                  return enqueueRequest(() =>
                    Array.from(schema.records.values()).map((rec) =>
                      cloneMockIdbValue(rec),
                    ),
                  );
                },
                put(value: Record<string, unknown>) {
                  return enqueueRequest(() => {
                    const key = String(value[schema.keyPath]);
                    schema.records.set(key, cloneMockIdbValue(value));
                    return key;
                  });
                },
                delete(key: string) {
                  return enqueueRequest(() => {
                    schema.records.delete(String(key));
                    return undefined;
                  });
                },
                clear() {
                  return enqueueRequest(() => {
                    schema.records.clear();
                    return undefined;
                  });
                },
              };
            },
          };

          const schedulePump = () => {
            if (pumpScheduled || closedOrCompleted) {
              return;
            }
            pumpScheduled = true;
            queueMicrotask(() => {
              pumpScheduled = false;
              while (queue.length > 0) {
                const job = queue.shift()!;
                job();
                if (tx.error) {
                  closedOrCompleted = true;
                  return;
                }
              }
              queueMicrotask(() => {
                if (queue.length > 0) {
                  schedulePump();
                  return;
                }
                if (!closedOrCompleted && !tx.error) {
                  closedOrCompleted = true;
                  if (typeof tx.oncomplete === 'function') {
                    (tx.oncomplete as (ev: unknown) => void)({ target: tx });
                  }
                }
              });
            });
          };

          schedulePump();
          return tx;
        },
        close() {},
      };

      queueMicrotask(() => {
        openReq.result = dbObj;
        if (isNew && typeof openReq.onupgradeneeded === 'function') {
          (openReq.onupgradeneeded as (ev: unknown) => void)({
            target: openReq,
          });
        }
        if (typeof openReq.onsuccess === 'function') {
          (openReq.onsuccess as (ev: unknown) => void)({ target: openReq });
        }
      });

      return openReq;
    },
  };

  return {
    factory: factory as unknown as IDBFactory,
  };
}

function withMockBrowserGlobals() {
  const env = createMockIndexedDBEnvironment();
  const prevWindow = (globalThis as { window?: unknown }).window;
  const prevDomParser = (globalThis as { DOMParser?: unknown }).DOMParser;

  (globalThis as { window: unknown }).window = {
    indexedDB: env.factory,
    location: { origin: 'http://localhost:3000' },
  };

  class LightweightTestElement {
    tagName: string;
    attributes = new Map<string, string>();
    children: LightweightTestElement[] = [];
    parent: LightweightTestElement | null = null;
    private rawText = '';
    private rawInnerHtml: string | null = null;

    constructor(tagName: string) {
      this.tagName = tagName.toLowerCase();
    }

    set textContent(val: string) {
      this.rawText = val;
      this.rawInnerHtml = null;
    }

    get textContent(): string {
      return this.rawText;
    }

    get innerHTML(): string {
      if (this.rawInnerHtml !== null) {
        return this.rawInnerHtml;
      }
      if (this.children.length > 0) {
        return this.children.map((c) => c.outerHTML).join('');
      }
      return this.rawText;
    }

    set innerHTML(val: string) {
      this.rawInnerHtml = val;
    }

    getAttribute(name: string): string | null {
      return this.attributes.get(name.toLowerCase()) ?? null;
    }

    hasAttribute(name: string): boolean {
      return this.attributes.has(name.toLowerCase());
    }

    setAttribute(name: string, value: string): void {
      this.attributes.set(name.toLowerCase(), value);
    }

    removeAttribute(name: string): void {
      this.attributes.delete(name.toLowerCase());
    }

    appendChild(child: LightweightTestElement): void {
      child.parent = this;
      this.children.push(child);
    }

    prepend(child: LightweightTestElement): void {
      child.parent = this;
      this.children.unshift(child);
    }

    remove(): void {
      if (!this.parent) return;
      this.parent.children = this.parent.children.filter((c) => c !== this);
      this.parent = null;
    }

    replaceWith(nextEl: LightweightTestElement): void {
      if (!this.parent) return;
      const idx = this.parent.children.indexOf(this);
      if (idx !== -1) {
        nextEl.parent = this.parent;
        this.parent.children.splice(idx, 1, nextEl);
        this.parent = null;
      }
    }

    querySelector(selector: string): LightweightTestElement | null {
      return this.querySelectorAll(selector)[0] ?? null;
    }

    querySelectorAll(selector: string): LightweightTestElement[] {
      const parts = selector
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const results: LightweightTestElement[] = [];
      const visit = (node: LightweightTestElement) => {
        for (const child of node.children) {
          if (parts.some((part) => matchesSimpleSelector(child, part))) {
            results.push(child);
          }
          visit(child);
        }
      };
      visit(this);
      return results;
    }

    get outerHTML(): string {
      const attrs = Array.from(this.attributes.entries())
        .map(([k, v]) => ` ${k}="${v.replace(/"/g, '&quot;')}"`)
        .join('');
      if (this.tagName === 'meta' || this.tagName === 'link') {
        return `<${this.tagName}${attrs}>`;
      }
      return `<${this.tagName}${attrs}>${this.innerHTML}</${this.tagName}>`;
    }
  }

  function matchesSimpleSelector(el: LightweightTestElement, selector: string): boolean {
    if (selector === 'link') return el.tagName === 'link';
    if (selector === 'script') return el.tagName === 'script';
    if (selector === 'base') return el.tagName === 'base';
    if (selector === 'parsererror') return false;
    if (selector === 'meta[name="referrer"]') {
      return el.tagName === 'meta' && el.getAttribute('name') === 'referrer';
    }
    if (selector === 'a[href]') {
      return el.tagName === 'a' && el.getAttribute('href') !== null;
    }
    if (selector === '[style]') {
      return el.getAttribute('style') !== null;
    }
    if (selector === '[src]') {
      return el.getAttribute('src') !== null;
    }
    if (selector === '[srcset]') {
      return el.getAttribute('srcset') !== null;
    }
    if (selector === 'video[poster]') {
      return el.tagName === 'video' && el.getAttribute('poster') !== null;
    }
    return el.tagName === selector;
  }

  class LightweightTestDOMParser {
    parseFromString(htmlText: string) {
      const docEl = new LightweightTestElement('html');
      const head = new LightweightTestElement('head');
      const body = new LightweightTestElement('body');
      docEl.appendChild(head);
      docEl.appendChild(body);

      const linkRegex = /<link\b([^>]*)>/gi;
      for (const m of htmlText.matchAll(linkRegex)) {
        const linkEl = new LightweightTestElement('link');
        for (const attr of m[1].matchAll(/([a-zA-Z-]+)\s*=\s*"([^"]*)"/g)) {
          linkEl.setAttribute(attr[1], attr[2]);
        }
        head.appendChild(linkEl);
      }

      const bodyMatch = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(htmlText);
      body.innerHTML = bodyMatch ? bodyMatch[1] : htmlText;

      return {
        documentElement: docEl,
        head,
        body,
        createElement(tag: string) {
          return new LightweightTestElement(tag);
        },
        querySelector(sel: string) {
          return docEl.querySelector(sel);
        },
        querySelectorAll(sel: string) {
          return docEl.querySelectorAll(sel);
        },
      };
    }
  }

  (globalThis as { DOMParser: unknown }).DOMParser = LightweightTestDOMParser;

  return {
    restore() {
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = prevWindow;
      }
      if (prevDomParser === undefined) {
        delete (globalThis as { DOMParser?: unknown }).DOMParser;
      } else {
        (globalThis as { DOMParser?: unknown }).DOMParser = prevDomParser;
      }
    },
  };
}

async function withExpressAiServer(
  aiClientOverride: GeminiClientLike,
  fn: (baseUrl: string, authHeaders: Record<string, string>) => Promise<void>,
): Promise<void> {
  const previousGeminiApiKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'test-key-local-only';

  try {
    const cfg = getServerAiConfig({
      NODE_ENV: 'development',
      GEMINI_API_KEY: 'test-key-local-only',
      TRUST_PROXY_DISABLED: 'true',
      DPS_ACCESS_PASSWORD: 'test-password-only',
    });
    const app = createBaseExpressApp(cfg, { aiClientOverride });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const loginResponse = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: baseUrl,
        },
        body: JSON.stringify({ password: 'test-password-only' }),
      });
      assert.equal(loginResponse.status, 200);
      const loginData = await loginResponse.json() as { csrfToken: string };
      const cookie = loginResponse.headers.get('set-cookie')?.split(';', 1)[0];
      assert.ok(cookie);
      const authHeaders = {
        Cookie: cookie,
        Origin: baseUrl,
        'X-CSRF-Token': loginData.csrfToken,
      };
      await fn(baseUrl, authHeaders);
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
  } finally {
    if (previousGeminiApiKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = previousGeminiApiKey;
    }
  }
}

test('Proyecto en blanco: superficie #FFFFFF pura, creación desde cero con IA, actualización de vista previa, seguimiento y compatibilidad', async () => {
  resetRateLimiterStateForTests();
  const harness = withMockBrowserGlobals();

  try {
    // 1. Crear proyecto completamente en blanco
    const blankProject = await createProject('Héroe Desde Cero');
    assert.equal(blankProject.sourceKind, 'blank');
    assert.equal(blankProject.versions.A.files.length, 0);
    assert.equal(blankProject.versions.B.files.length, 0);
    assert.match(blankProject.messages[0].content, /en blanco/i);
    assert.doesNotMatch(
      blankProject.messages[0].content,
      /importa archivos.*para empezar/i,
    );

    // 2. Comprobar que la vista previa muestra ÚNICAMENTE una superficie blanca (#FFFFFF) y conserva controles exteriores
    const blankSingleHtml = renderToStaticMarkup(
      React.createElement(DesktopBrowserPreview, {
        project: blankProject,
        viewportWidth: 1440,
        zoomMode: 'fit',
        zoomPercent: 50,
        activeVersion: 'A',
        compareMode: 'single',
        isMobilePortrait: false,
      }),
    );
    assert.match(
      blankSingleHtml,
      /<div role="region" aria-label="Vista previa en blanco de Diseño A" class="h-full w-full bg-\[#FFFFFF\]"><\/div>/,
    );
    assert.match(blankSingleHtml, /Proyecto en blanco/);
    assert.match(blankSingleHtml, /Scroll 0%/);
    assert.match(blankSingleHtml, /Refrescar vista previa Diseño A/);
    assert.match(blankSingleHtml, /Controles de desplazamiento Diseño A/);
    assert.doesNotMatch(
      blankSingleHtml,
      /Diseño A en blanco|Importar HTML|atelierkinetik\.es/,
    );

    const toolbarHtml = renderToStaticMarkup(
      React.createElement(VersionBToolbar, {
        viewportWidth: 1440,
        zoomMode: 'fit',
        zoomPercent: 50,
        fitPercent: 28,
        activeVersion: 'A',
        compareMode: 'single',
        allowSplitCompare: true,
        allowDuplicate: true,
        allowExport: false,
        onSelectViewport: () => {},
        onSelectFit: () => {},
        onSelectZoomPercent: () => {},
        onSelectVersion: () => {},
        onToggleCompare: () => {},
        onToggleCleanMode: () => {},
        onToggleFullscreen: () => {},
      }),
    );
    assert.match(toolbarHtml, /1440/);
    assert.match(toolbarHtml, /Fit \(28%\)/);
    assert.match(toolbarHtml, /Diseño A/);

    // Verificar también modo dividido A/B: ambas superficies son #FFFFFF sin texto ni iconos
    const blankSplitHtml = renderToStaticMarkup(
      React.createElement(DesktopBrowserPreview, {
        project: blankProject,
        viewportWidth: 1440,
        zoomMode: 'fit',
        zoomPercent: 50,
        activeVersion: 'A',
        compareMode: 'split',
        isMobilePortrait: false,
      }),
    );
    assert.match(
      blankSplitHtml,
      /<div role="region" aria-label="Vista previa en blanco de Diseño A" class="h-full w-full bg-\[#FFFFFF\]"><\/div>/,
    );
    assert.match(
      blankSplitHtml,
      /<div role="region" aria-label="Vista previa en blanco de Diseño B" class="h-full w-full bg-\[#FFFFFF\]"><\/div>/,
    );

    // Verificar que el prompt construido para variantes vacías instruye explícitamente creación desde /dev/null
    const emptyPrompt = buildDesignAgentPrompt({
      instruction: 'Crea una sección héroe con un título y un botón',
      targetVersion: 'A',
      variants: [{ versionId: 'A', entryFile: 'index.html', files: [] }],
      conversationHistory: [],
    });
    assert.match(emptyPrompt.systemInstruction, /PROYECTOS EN BLANCO/);
    assert.match(emptyPrompt.userPrompt, /variante en blanco: 0 archivos todavía/);

    // 3. Simular flujo real HTTP /api/ai/edit para crear desde cero y luego modificar
    let capturedPrompts: string[] = [];
    const mockGeminiClient: GeminiClientLike = {
      models: {
        async get() {
          return {};
        },
        async countTokens() {
          return { totalTokens: 120 };
        },
        async generateContent(params) {
          const promptStr =
            typeof params.contents === 'string'
              ? params.contents
              : JSON.stringify(params.contents);
          capturedPrompts.push(promptStr);

          if (capturedPrompts.length === 1) {
            return {
              text: JSON.stringify({
                reply:
                  'He creado desde cero `index.html` y `styles.css` con una sección héroe semántica, título principal y botón de llamada a la acción.',
                summary: 'Crear sección héroe desde cero',
                patches: [
                  {
                    versionId: 'A',
                    touchedPaths: ['index.html', 'styles.css'],
                    diffLines: [
                      '--- /dev/null',
                      '+++ b/index.html',
                      '@@ -0,0 +1,15 @@',
                      '+<!DOCTYPE html>',
                      '+<html lang="es">',
                      '+<head>',
                      '+  <meta charset="UTF-8">',
                      '+  <meta name="viewport" content="width=device-width, initial-scale=1.0">',
                      '+  <title>Sección Héroe</title>',
                      '+  <link rel="stylesheet" href="styles.css">',
                      '+</head>',
                      '+<body>',
                      '+  <section class="hero">',
                      '+    <h1>Impulsa tu próximo proyecto digital</h1>',
                      '+    <button type="button" class="hero-cta">Comenzar ahora</button>',
                      '+  </section>',
                      '+</body>',
                      '+</html>',
                      '--- /dev/null',
                      '+++ b/styles.css',
                      '@@ -0,0 +1,4 @@',
                      '+body { margin: 0; font-family: system-ui, sans-serif; background: #ffffff; color: #111827; }',
                      '+.hero { max-width: 1120px; margin: 0 auto; padding: 96px 32px; }',
                      '+.hero h1 { font-size: 48px; line-height: 1.1; margin: 0 0 24px; }',
                      '+.hero-cta { background: #111827; color: #ffffff; border: 0; border-radius: 8px; padding: 14px 28px; font-size: 16px; cursor: pointer; }',
                    ],
                  },
                ],
              }),
              usageMetadata: {
                promptTokenCount: 150,
                candidatesTokenCount: 140,
                totalTokenCount: 290,
              },
            };
          }

          return {
            text: JSON.stringify({
              reply:
                'He actualizado la sección héroe añadiendo un subtítulo descriptivo y cambiando el texto del botón a «Empezar ahora».',
              summary: 'Añadir subtítulo y actualizar botón CTA',
              patches: [
                {
                  versionId: 'A',
                  touchedPaths: ['index.html'],
                  diffLines: [
                    '--- a/index.html',
                    '+++ b/index.html',
                    '@@ -9,6 +9,7 @@',
                    ' <body>',
                    '   <section class="hero">',
                    '     <h1>Impulsa tu próximo proyecto digital</h1>',
                    '-    <button type="button" class="hero-cta">Comenzar ahora</button>',
                    '+    <p class="hero-subtitle">Diseña interfaces rápidas y accesibles desde cero.</p>',
                    '+    <button type="button" class="hero-cta">Empezar ahora</button>',
                    '   </section>',
                    ' </body>',
                  ],
                },
              ],
            }),
            usageMetadata: {
              promptTokenCount: 210,
              candidatesTokenCount: 90,
              totalTokenCount: 300,
            },
          };
        },
      },
    };

    await withExpressAiServer(mockGeminiClient, async (baseUrl, authHeaders) => {
      // 3a. Solicitud inicial sobre proyecto completamente en blanco (0 archivos)
      const createResp = await fetch(`${baseUrl}/api/ai/edit`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId: 'req-blank-hero-001',
          instruction: 'Crea una sección héroe con un título y un botón',
          targetVersion: 'A',
          bothConfirmed: false,
          sourceKind: blankProject.sourceKind,
          variants: [
            {
              versionId: 'A',
              entryFile: 'index.html',
              files: [],
            },
          ],
          conversationHistory: [],
          webSearchEnabled: false,
        }),
      });
      const createResponseBody = await createResp.clone().text();
      assert.equal(
        createResp.status,
        200,
        `La creación desde un proyecto en blanco falló: HTTP ${createResp.status}. Respuesta: ${createResponseBody}`,
      );
      const createData = (await createResp.json()) as {
        reply: string;
        summary: string;
        sentFiles: string[];
        patches: Array<{ versionId: 'A' | 'B'; unifiedDiff: string }>;
      };
      assert.deepEqual(createData.sentFiles, []);
      assert.equal(createData.patches.length, 1);
      assert.match(createData.patches[0].unifiedDiff, /--- \/dev\/null/);
      assert.match(createData.patches[0].unifiedDiff, /\+\+\+ b\/index\.html/);
      assert.match(createData.patches[0].unifiedDiff, /\+\+\+ b\/styles\.css/);

      // 4. Validar y guardar los archivos generados en el proyecto en IndexedDB
      const createBundle = prepareValidatedPatchBundle({
        project: blankProject,
        patchRequests: createData.patches.map((p) => ({
          versionId: p.versionId,
          unifiedDiff: p.unifiedDiff,
          summary: createData.summary,
        })),
      });
      assert.equal(
        createBundle.valid,
        true,
        [
          'El bundle del proyecto en blanco no superó la validación.',
          ...createBundle.globalErrors.map((error) => `Global: ${error}`),
          ...createBundle.variantPatches.flatMap((variantPatch) =>
            variantPatch.validationErrors.map(
              (error) => `Diseño ${variantPatch.versionId}: ${error}`,
            ),
          ),
          ...createBundle.variantPatches.flatMap((variantPatch) =>
            variantPatch.validationChecksPassed.map(
              (check) => `Validación superada (${variantPatch.versionId}): ${check}`,
            ),
          ),
          ...createData.patches.map((patch) => patch.unifiedDiff),
        ].join('\\n'),
      );
      assert.equal(createBundle.hasAnyDestructiveChanges, false);

      const committedAfterCreate = buildCommittedProjectFromPreparedPatches({
        project: blankProject,
        bundle: createBundle,
      });
      await saveProject(committedAfterCreate);

      const persistedAfterCreate = await getProjectById(blankProject.id);
      assert.ok(persistedAfterCreate);
      assert.equal(persistedAfterCreate.sourceKind, 'static');
      assert.equal(persistedAfterCreate.versions.A.files.length, 2);
      assert.equal(persistedAfterCreate.versions.A.checkpoints.length, 1);
      assert.equal(persistedAfterCreate.versions.B.files.length, 0);

      // 5. Verificar que la vista previa muestra el diseño generado (y Diseño B sigue en blanco #FFFFFF)
      const generatedPreviewHtml = renderToStaticMarkup(
        React.createElement(DesktopBrowserPreview, {
          project: persistedAfterCreate,
          viewportWidth: 1440,
          zoomMode: 'fit',
          zoomPercent: 50,
          activeVersion: 'A',
          compareMode: 'single',
          isMobilePortrait: false,
        }),
      );
      assert.match(generatedPreviewHtml, /<iframe/);
      assert.doesNotMatch(
        generatedPreviewHtml,
        /Vista previa en blanco de Diseño A/,
      );

      const bundledHero = buildStaticPreviewBundle({
        version: persistedAfterCreate.versions.A,
        blobsByHash: new Map(),
        previewId: 'test-hero-a',
        studioOrigin: 'http://localhost:3000',
        allowedExternalScripts: [],
      });
      assert.match(bundledHero.html, /<h1>Impulsa tu próximo proyecto digital<\/h1>/);
      assert.match(bundledHero.html, /Comenzar ahora/);
      assert.match(bundledHero.html, /data-local-href="styles\.css"/);
      assert.match(bundledHero.html, /\.hero-cta/);

      const untouchedBPreviewHtml = renderToStaticMarkup(
        React.createElement(DesktopBrowserPreview, {
          project: persistedAfterCreate,
          viewportWidth: 1440,
          zoomMode: 'fit',
          zoomPercent: 50,
          activeVersion: 'B',
          compareMode: 'single',
          isMobilePortrait: false,
        }),
      );
      assert.match(
        untouchedBPreviewHtml,
        /<div role="region" aria-label="Vista previa en blanco de Diseño B" class="h-full w-full bg-\[#FFFFFF\]"><\/div>/,
      );

      // 6. Solicitar una modificación posterior y verificar que actualiza los archivos y el preview
      const followUpResp = await fetch(`${baseUrl}/api/ai/edit`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId: 'req-blank-hero-followup-002',
          instruction:
            'Cambia el texto del botón a Empezar ahora y añade un subtítulo',
          targetVersion: 'A',
          bothConfirmed: false,
          sourceKind: persistedAfterCreate.sourceKind,
          variants: [
            {
              versionId: 'A',
              entryFile: persistedAfterCreate.versions.A.entryFile,
              files: persistedAfterCreate.versions.A.files
                .filter((f): f is TextProjectFile => f.type !== 'asset')
                .map((f) => ({
                  path: f.path,
                  type: f.type,
                  content: f.content,
                })),
            },
          ],
          conversationHistory: [],
          webSearchEnabled: false,
        }),
      });
      assert.equal(followUpResp.status, 200);
      const followUpData = (await followUpResp.json()) as {
        summary: string;
        sentFiles: string[];
        patches: Array<{ versionId: 'A' | 'B'; unifiedDiff: string }>;
      };
      assert.deepEqual(followUpData.sentFiles, ['A:index.html', 'A:styles.css']);

      const followUpBundle = prepareValidatedPatchBundle({
        project: persistedAfterCreate,
        patchRequests: followUpData.patches.map((p) => ({
          versionId: p.versionId,
          unifiedDiff: p.unifiedDiff,
          summary: followUpData.summary,
        })),
      });
      assert.equal(followUpBundle.valid, true);

      const committedAfterEdit = buildCommittedProjectFromPreparedPatches({
        project: persistedAfterCreate,
        bundle: followUpBundle,
      });
      await saveProject(committedAfterEdit);

      const persistedAfterEdit = await getProjectById(blankProject.id);
      assert.ok(persistedAfterEdit);
      assert.equal(persistedAfterEdit.versions.A.checkpoints.length, 2);

      const bundledUpdated = buildStaticPreviewBundle({
        version: persistedAfterEdit.versions.A,
        blobsByHash: new Map(),
        previewId: 'test-hero-a-v2',
        studioOrigin: 'http://localhost:3000',
        allowedExternalScripts: [],
      });
      assert.match(bundledUpdated.html, /Empezar ahora/);
      assert.match(
        bundledUpdated.html,
        /Diseña interfaces rápidas y accesibles desde cero\./,
      );

      // 7. Regresiones de seguridad y proyectos existentes
      const extBlockedResp = await fetch(`${baseUrl}/api/ai/edit`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId: 'req-external-readonly-003',
          instruction: 'Cambia el título',
          targetVersion: 'A',
          bothConfirmed: false,
          sourceKind: 'external-url',
          variants: [{ versionId: 'A', entryFile: 'index.html', files: [] }],
        }),
      });
      assert.equal(extBlockedResp.status, 400);

      const traversalResp = await fetch(`${baseUrl}/api/ai/edit`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId: 'req-unsafe-path-004',
          instruction: 'Lee este archivo',
          targetVersion: 'A',
          bothConfirmed: false,
          sourceKind: 'static',
          variants: [
            {
              versionId: 'A',
              entryFile: 'index.html',
              files: [{ path: '../secret.html', type: 'html', content: '<p>x</p>' }],
            },
          ],
        }),
      });

      assert.equal(traversalResp.status, 400);

      const invalidPayloads = [
        {
          requestId: 'req-unsafe-entry-005',
          variants: [{ versionId: 'A', entryFile: '../outside.html', files: [] }],
        },
        {
          requestId: 'req-duplicate-file-006',
          variants: [{
            versionId: 'A',
            entryFile: 'index.html',
            files: [
              { path: 'index.html', type: 'html', content: '<h1>A</h1>' },
              { path: 'INDEX.html', type: 'html', content: '<h1>B</h1>' },
            ],
          }],
        },
        {
          requestId: 'req-duplicate-version-007',
          variants: [
            { versionId: 'A', entryFile: 'index.html', files: [] },
            { versionId: 'A', entryFile: 'index.html', files: [] },
          ],
        },
      ];

      for (const invalidPayload of invalidPayloads) {
        const invalidResp = await fetch(`${baseUrl}/api/ai/edit`, {
          method: 'POST',
          headers: { ...authHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...invalidPayload,
            instruction: 'Validación de seguridad',
            targetVersion: 'A',
            bothConfirmed: false,
            sourceKind: 'static',
          }),
        });
        assert.equal(
          invalidResp.status,
          400,
          `Se esperaba rechazar ${invalidPayload.requestId}`,
        );
      }
    });

    // Verificar compatibilidad con operaciones de proyectos existentes (estático, renombrar, duplicar, URL externa)
    const staticProj = await createStaticProject({
      name: 'Proyecto Existente',
      files: [
        {
          path: 'index.html',
          type: 'html',
          content: '<!doctype html><html><body><h1>Existente</h1></body></html>',
          sizeBytes: 61,
        },
      ],
      blobs: [],
      entryFile: 'index.html',
    });
    const renamedStatic = await renameProject(
      staticProj.id,
      'Proyecto Existente Editado',
    );
    assert.equal(renamedStatic.name, 'Proyecto Existente Editado');
    const duplicatedStatic = await duplicateProject(staticProj.id);
    assert.equal(duplicatedStatic.name, 'Proyecto Existente Editado (copia)');
    const extProj = await createExternalUrlProject(
      'Demo Externa',
      'https://example.org',
    );
    const extBundle = prepareValidatedPatchBundle({
      project: extProj,
      patchRequests: [
        {
          versionId: 'A',
          unifiedDiff: '--- /dev/null\n+++ b/index.html\n@@ -0,0 +1,1 @@\n+<h1>No</h1>',
          summary: 'No permitido',
        },
      ],
    });
    assert.equal(extBundle.valid, false);
  } finally {
    harness.restore();
  }
});
