import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  buildUniqueCopyName,
  createExternalUrlProject,
  createProject,
  createStaticProject,
  deleteProject,
  duplicateDesignVersion,
  duplicateProject,
  getLastProjectId,
  getProjectBlobsMap,
  getProjectById,
  listProjects,
  openProject,
  ProjectRevisionConflictError,
  overwriteProjectAfterConflict,
  renameProject,
  restoreVersionCheckpoint,
  saveProject,
  saveVersionCheckpoint,
  validateProjectName,
} from '../src/version-b/services/projectStorage.ts';
import {
  buildDuplicatedProjectState,
  getVersionSummary,
} from '../src/features/versions/versionManager.ts';
import type {
  BinaryAssetRef,
  StoredBlobRecord,
  TextProjectFile,
  VersionBProject,
} from '../src/version-b/types.ts';
import { DesktopBrowserPreview } from '../src/version-b/components/DesktopBrowserPreview.tsx';
import { VersionBHome } from '../src/version-b/components/VersionBHome.tsx';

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
        transaction(storeNames: string | string[], _mode?: string) {
          const names = Array.isArray(storeNames) ? storeNames : [storeNames];
          const queue: Array<() => void> = [];
          let pumpScheduled = false;
          let closedOrCompleted = false;

          const tx: Record<string, unknown> = {
            error: null,
            abort() {
              if (closedOrCompleted) return;
              closedOrCompleted = true;
              tx.error = new Error('Transaction aborted');
              queue.length = 0;
              if (typeof tx.onabort === 'function') {
                (tx.onabort as (ev: unknown) => void)({ target: tx });
              }
            },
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
    dumpStore(storeName: string, dbName = 'desktop-preview-studio-b') {
      const schema = databases.get(dbName)?.get(storeName);
      if (!schema) {
        return new Map<string, Record<string, unknown>>();
      }
      return new Map(schema.records);
    },
  };
}

function withMockIndexedDB() {
  const env = createMockIndexedDBEnvironment();
  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window: unknown }).window = {
    indexedDB: env.factory,
    location: { origin: 'http://localhost:3000' },
  };
  return {
    env,
    restore() {
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = prevWindow;
      }
    },
  };
}

function makeTextFile(path: string, content: string): TextProjectFile {
  const type = path.endsWith('.html')
    ? 'html'
    : path.endsWith('.css')
      ? 'css'
      : path.endsWith('.js')
        ? 'js'
        : 'other';
  return {
    path,
    type,
    content,
    sizeBytes: new TextEncoder().encode(content).byteLength,
  };
}

async function waitNextTickMs(ms = 5): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

test('Fase 2.1 y 2.2: creación y persistencia de proyectos completamente vacíos sin archivos de muestra', async () => {
  const harness = withMockIndexedDB();
  try {
    const created = await createProject('   Estudio Cero   ');
    assert.equal(created.name, 'Estudio Cero');
    assert.equal(created.sourceKind, 'blank');
    assert.equal(created.totalSizeBytes, 0);
    assert.equal(created.activeVersion, 'A');
    assert.deepEqual(created.allowedExternalScripts, []);

    for (const vId of ['A', 'B'] as const) {
      const ver = created.versions[vId];
      assert.equal(ver.id, vId);
      assert.equal(ver.name, `Diseño ${vId}`);
      assert.equal(ver.entryFile, 'index.html');
      assert.deepEqual(ver.files, []);
      assert.deepEqual(ver.checkpoints, []);
    }

    assert.equal(created.messages.length, 1);
    assert.match(created.messages[0].content, /en blanco/i);

    const fetched = await getProjectById(created.id);
    assert.ok(fetched);
    assert.equal(fetched.id, created.id);
    assert.equal(fetched.sourceKind, 'blank');
    assert.equal(fetched.versions.A.files.length, 0);
    assert.equal(fetched.versions.B.files.length, 0);
    assert.equal(fetched.versions.A.checkpoints.length, 0);
    assert.equal(fetched.versions.B.checkpoints.length, 0);

    const listed = await listProjects();
    assert.equal(listed.length, 1);
    assert.equal(listed[0].id, created.id);

    const lastId = await getLastProjectId();
    assert.equal(lastId, created.id);

    const reopened = await openProject(created.id);
    assert.ok(reopened);
    assert.equal(reopened.sourceKind, 'blank');
    assert.equal(reopened.versions.A.files.length, 0);
    assert.equal(reopened.versions.B.files.length, 0);
  } finally {
    harness.restore();
  }
});

test('Control de concurrencia: rechaza revisiones obsoletas y permite sobrescribir con comprobación CAS', async () => {
  const harness = withMockIndexedDB();
  try {
    const original = await createProject('Proyecto concurrente');
    const firstSave = await saveProject({
      ...original,
      messages: [...original.messages, {
        id: 'first-write',
        role: 'assistant',
        targetVersion: 'A',
        timestamp: '10:00',
        content: 'Primera sesión',
      }],
    });
    assert.equal(firstSave.revision, 1);

    const staleSession = {
      ...original,
      messages: [...original.messages, {
        id: 'stale-write',
        role: 'assistant',
        targetVersion: 'A',
        timestamp: '10:01',
        content: 'Cambios de la segunda sesión',
      }],
    };

    await assert.rejects(
      () => saveProject(staleSession),
      (error: unknown) => {
        assert.ok(error instanceof ProjectRevisionConflictError);
        assert.equal(error.latestProject.revision, 1);
        assert.equal(error.latestProject.messages[error.latestProject.messages.length - 1]?.content, 'Primera sesión');
        return true;
      },
    );

    const overwritten = await overwriteProjectAfterConflict(staleSession, 1);
    assert.equal(overwritten.revision, 2);
    assert.equal(overwritten.messages[overwritten.messages.length - 1]?.content, 'Cambios de la segunda sesión');

    const thirdSession = await getProjectById(original.id);
    assert.ok(thirdSession);
    assert.equal(thirdSession.revision, 2);
    assert.equal(thirdSession.messages[thirdSession.messages.length - 1]?.content, 'Cambios de la segunda sesión');

    await assert.rejects(
      () => overwriteProjectAfterConflict(firstSave, 1),
      (error: unknown) => error instanceof ProjectRevisionConflictError && error.latestProject.revision === 2,
    );
  } finally {
    harness.restore();
  }
});

test('Fase 2.3 y 2.4: renombrado persistente, actualización de updatedAt y rechazo de nombres inválidos', async () => {
  const harness = withMockIndexedDB();
  try {
    const original = await createProject('Proyecto Inicial');
    const createdSnapshot = { ...original };

    await waitNextTickMs(6);
    const renamed = await renameProject(
      original.id,
      '   Landing Renovada 2026   ',
    );
    assert.equal(renamed.id, original.id);
    assert.equal(renamed.name, 'Landing Renovada 2026');
    assert.equal(renamed.createdAt, createdSnapshot.createdAt);
    assert.ok(
      renamed.updatedAt > createdSnapshot.updatedAt,
      'updatedAt debe avanzar al renombrar',
    );
    assert.equal(renamed.sourceKind, 'blank');

    const persisted = await getProjectById(original.id);
    assert.ok(persisted);
    assert.equal(persisted.name, 'Landing Renovada 2026');
    assert.equal(persisted.updatedAt, renamed.updatedAt);

    const listed = await listProjects();
    assert.equal(listed[0].name, 'Landing Renovada 2026');

    const exactMax = 'X'.repeat(80);
    assert.equal(validateProjectName(`  ${exactMax}  `), exactMax);

    for (const invalidName of [
      '',
      '    ',
      '\t\n',
      'Linea 1\nLinea 2',
      'Nombre\u0000Nulo',
      'A'.repeat(81),
    ]) {
      await assert.rejects(() => createProject(invalidName));
      await assert.rejects(() => renameProject(original.id, invalidName));
    }

    await assert.rejects(() => renameProject('', 'Nombre Válido'));
    await assert.rejects(() => renameProject('proj-inexistente', 'Nombre Válido'));

    // Ningún rechazo debe haber corrompido el registro guardado
    const intact = await getProjectById(original.id);
    assert.ok(intact);
    assert.equal(intact.name, 'Landing Renovada 2026');
  } finally {
    harness.restore();
  }
});

test('Fase 2.5, 2.6, 2.7 y 2.8: duplicación completa con copias inequívocas, aislamiento profundo y refCounts íntegros en blobs', async () => {
  const harness = withMockIndexedDB();
  try {
    const blobBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const sharedHash =
      'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const blobRecord: StoredBlobRecord = {
      sha256: sharedHash,
      blob: new Blob([blobBytes], { type: 'image/png' }),
      mimeType: 'image/png',
      sizeBytes: blobBytes.byteLength,
      refCount: 1,
    };

    const htmlA = makeTextFile(
      'index.html',
      '<!doctype html><html><body><h1>Diseño A</h1><img src="assets/logo.png"></body></html>',
    );
    const cssA = makeTextFile('styles.css', 'body { color: #f5f5f5; }');
    const assetRef: BinaryAssetRef = {
      path: 'assets/logo.png',
      type: 'asset',
      blobHash: sharedHash,
      mimeType: 'image/png',
      sizeBytes: blobBytes.byteLength,
    };

    const staticOrig = await createStaticProject({
      name: 'Landing Estudio',
      files: [htmlA, cssA, assetRef],
      blobs: [blobRecord],
      entryFile: 'index.html',
    });

    // Añadir checkpoint extra en A y mensajes enriquecidos + script externo autorizado
    const withCp = await saveVersionCheckpoint({
      project: {
        ...staticOrig,
        activeVersion: 'B',
        allowedExternalScripts: ['https://cdn.example.com/widget.js'],
        messages: [
          ...staticOrig.messages,
          {
            id: 'msg-user-1',
            role: 'user',
            targetVersion: 'B',
            timestamp: '10:15',
            content: 'Ajusta el contraste del héroe',
            attachments: [
              {
                id: 'att-1',
                name: 'ref.png',
                mimeType: 'image/png',
                dataUrl: 'data:image/png;base64,AAAA',
                sizeBytes: 120,
              },
            ],
            webSources: [{ title: 'Guía WCAG', url: 'https://www.w3.org/WAI/' }],
            webSearchQueries: ['contraste wcag aa'],
          },
        ],
      },
      versionId: 'A',
      summary: 'Versión antes de duplicar',
    });

    // Guardar explícitamente en IndexedDB para confirmar lectura directa desde almacén
    await saveProject(withCp);

    const blobsAfterOrig = harness.env.dumpStore('blobs');
    const origBlobRecord = blobsAfterOrig.get(sharedHash) as
      | StoredBlobRecord
      | undefined;
    assert.ok(origBlobRecord);
    // A(files:1 + cp1:1 + cp2:1) + B(files:1 + cp1:1) = 5 referencias
    assert.equal(origBlobRecord.refCount, 5);

    await waitNextTickMs(6);
    const copy1 = await duplicateProject(withCp.id);
    assert.notEqual(copy1.id, withCp.id);
    assert.equal(copy1.name, 'Landing Estudio (copia)');
    assert.equal(copy1.sourceKind, 'static');
    assert.equal(copy1.activeVersion, 'B');
    assert.ok(copy1.createdAt >= withCp.createdAt);
    assert.ok(copy1.updatedAt >= copy1.createdAt);
    assert.deepEqual(copy1.allowedExternalScripts, [
      'https://cdn.example.com/widget.js',
    ]);
    assert.equal(copy1.versions.A.files.length, 3);
    assert.equal(copy1.versions.A.checkpoints.length, 2);
    assert.equal(copy1.versions.B.files.length, 3);
    assert.equal(copy1.versions.B.checkpoints.length, 1);
    assert.equal(copy1.messages.length, 2);
    assert.equal(copy1.messages[1].attachments?.[0].name, 'ref.png');
    assert.equal(copy1.messages[1].webSources?.[0].title, 'Guía WCAG');
    assert.deepEqual(copy1.messages[1].webSearchQueries, ['contraste wcag aa']);

    const blobsAfterCopy1 = harness.env.dumpStore('blobs');
    const copy1BlobRecord = blobsAfterCopy1.get(sharedHash) as
      | StoredBlobRecord
      | undefined;
    assert.ok(copy1BlobRecord);
    assert.equal(copy1BlobRecord.refCount, 10);

    // Segunda duplicación del original -> "(copia 2)"
    const copy2 = await duplicateProject(withCp.id);
    assert.notEqual(copy2.id, withCp.id);
    assert.notEqual(copy2.id, copy1.id);
    assert.equal(copy2.name, 'Landing Estudio (copia 2)');

    // Duplicar directamente la primera copia -> "(copia 3)" sin "(copia) (copia)"
    const copyFromCopy1 = await duplicateProject(copy1.id);
    assert.equal(copyFromCopy1.name, 'Landing Estudio (copia 3)');

    // Nombres muy largos respetan máximo 80 caracteres
    const longCopyName = buildUniqueCopyName('Z'.repeat(80), ['Z'.repeat(80)]);
    assert.ok(longCopyName.length <= 80);
    assert.ok(longCopyName.endsWith(' (copia)'));

    // Independencia entre copia y original ante mutaciones en memoria y persistencia
    (copy1.versions.A.files[0] as TextProjectFile).content = '<h1>Mutado A</h1>';
    (copy1.versions.A.checkpoints[0].files[0] as TextProjectFile).content =
      '<h1>Mutado CP</h1>';
    copy1.allowedExternalScripts.push('https://otro.example.com/script.js');
    copy1.messages[1].attachments![0].name = 'modificado.png';
    copy1.messages[1].webSources![0].title = 'Cambiado';
    copy1.messages[1].webSearchQueries!.push('extra query');
    await saveProject(copy1);

    const origReloaded = await getProjectById(withCp.id);
    assert.ok(origReloaded);
    assert.equal(
      (origReloaded.versions.A.files[0] as TextProjectFile).content,
      htmlA.content,
    );
    assert.equal(
      (origReloaded.versions.A.checkpoints[0].files[0] as TextProjectFile)
        .content,
      htmlA.content,
    );
    assert.deepEqual(origReloaded.allowedExternalScripts, [
      'https://cdn.example.com/widget.js',
    ]);
    assert.equal(origReloaded.messages[1].attachments?.[0].name, 'ref.png');
    assert.equal(origReloaded.messages[1].webSources?.[0].title, 'Guía WCAG');
    assert.deepEqual(origReloaded.messages[1].webSearchQueries, [
      'contraste wcag aa',
    ]);

    // Renombrar el original no afecta a la copia
    await renameProject(withCp.id, 'Landing Renombrada');
    const copy1Reloaded = await getProjectById(copy1.id);
    assert.ok(copy1Reloaded);
    assert.equal(copy1Reloaded.name, 'Landing Estudio (copia)');

    // Eliminación progresiva mantiene refCount exacto hasta llegar a 0
    await deleteProject(withCp.id);
    const blobsAfterDelOrig = harness.env.dumpStore('blobs');
    assert.equal(
      (blobsAfterDelOrig.get(sharedHash) as StoredBlobRecord | undefined)
        ?.refCount,
      15,
    );

    const copyBlobsMap = await getProjectBlobsMap(copy1Reloaded);
    assert.equal(copyBlobsMap.has(sharedHash), true);

    await deleteProject(copy1.id);
    await deleteProject(copy2.id);
    assert.equal(
      (harness.env.dumpStore('blobs').get(sharedHash) as StoredBlobRecord | undefined)
        ?.refCount,
      5,
    );

    await deleteProject(copyFromCopy1.id);
    assert.equal(harness.env.dumpStore('blobs').has(sharedHash), false);

    // Duplicar URL externa conserva sourceKind y externalUrl
    const ext = await createExternalUrlProject(
      'Sitio Público',
      'https://example.org',
    );
    const extCopy = await duplicateProject(ext.id);
    assert.notEqual(extCopy.id, ext.id);
    assert.equal(extCopy.name, 'Sitio Público (copia)');
    assert.equal(extCopy.sourceKind, 'external-url');
    assert.equal(extCopy.externalUrl, 'https://example.org/');

    await assert.rejects(() => duplicateProject('proj-no-existe'));
  } finally {
    harness.restore();
  }
});

test('Fase 2.9: compatibilidad con versiones A/B, checkpoints, datos legacy y estado vacío en UI', async () => {
  const harness = withMockIndexedDB();
  try {
    const blankProject = await createProject('Lienzo Nuevo');
    const summaryA = getVersionSummary(blankProject, 'A');
    const summaryB = getVersionSummary(blankProject, 'B');
    assert.equal(summaryA.isEmpty, true);
    assert.equal(summaryA.isSampleFallback, false);
    assert.equal(summaryB.isEmpty, true);
    assert.equal(summaryB.isSampleFallback, false);

    // Duplicar A -> B en un proyecto vacío NO genera archivos HTML/CSS/JS ficticios
    const duplicatedABBlank = buildDuplicatedProjectState({
      project: blankProject,
      sourceVersion: 'A',
      targetVersion: 'B',
      now: Date.now() + 10,
    });
    assert.equal(duplicatedABBlank.sourceKind, 'blank');
    assert.deepEqual(duplicatedABBlank.versions.A.files, []);
    assert.deepEqual(duplicatedABBlank.versions.B.files, []);
    assert.deepEqual(duplicatedABBlank.versions.B.checkpoints, []);

    // Duplicar A -> B en proyecto estático + checkpoint restore siguen funcionando
    const staticProj = await createStaticProject({
      name: 'Sitio A/B',
      files: [makeTextFile('index.html', '<h1>Original</h1>')],
      blobs: [],
      entryFile: 'index.html',
    });
    const cp1Id = staticProj.versions.A.checkpoints[0].id;
    const editedProj: VersionBProject = {
      ...staticProj,
      versions: {
        ...staticProj.versions,
        A: {
          ...staticProj.versions.A,
          files: [makeTextFile('index.html', '<h1>Editado</h1>')],
        },
      },
    };
    const savedCp = await saveVersionCheckpoint({
      project: editedProj,
      versionId: 'A',
      summary: 'Cambio v2',
    });
    assert.equal(savedCp.versions.A.checkpoints.length, 2);

    const dupStaticAB = await duplicateDesignVersion({
      project: savedCp,
      sourceVersion: 'A',
      targetVersion: 'B',
    });
    assert.equal(
      (dupStaticAB.versions.B.files[0] as TextProjectFile).content,
      '<h1>Editado</h1>',
    );

    const restoredA = await restoreVersionCheckpoint({
      project: dupStaticAB,
      versionId: 'A',
      checkpointId: cp1Id,
    });
    assert.equal(
      (restoredA.versions.A.files[0] as TextProjectFile).content,
      '<h1>Original</h1>',
    );

    // Proyecto legacy sin sourceKind sigue interpretándose como 'sample'
    const legacyRaw: VersionBProject = {
      ...blankProject,
      id: 'legacy-sample-1',
      name: 'Legacy Sample',
      sourceKind: 'sample',
    };
    const legacySummary = getVersionSummary(legacyRaw, 'A');
    assert.equal(legacySummary.isSampleFallback, true);
    assert.equal(legacySummary.isEmpty, false);

    // Verificación SSR de interfaz accesible y estado vacío sin muestra ficticia
    const blankPreviewHtml = renderToStaticMarkup(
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
      blankPreviewHtml,
      /<div role="region" aria-label="Vista previa en blanco de Diseño A" class="h-full w-full bg-\[#FFFFFF\]"><\/div>/,
    );
    assert.match(blankPreviewHtml, /Proyecto en blanco/);
    assert.match(blankPreviewHtml, /Scroll 0%/);
    assert.doesNotMatch(
      blankPreviewHtml,
      /Diseño A en blanco|Importar HTML|atelierkinetik\.es/,
    );

    const samplePreviewHtml = renderToStaticMarkup(
      React.createElement(DesktopBrowserPreview, {
        project: legacyRaw,
        viewportWidth: 1440,
        zoomMode: 'fit',
        zoomPercent: 50,
        activeVersion: 'A',
        compareMode: 'single',
        isMobilePortrait: false,
      }),
    );
    assert.match(samplePreviewHtml, /atelierkinetik\.es/);

    const homeHtml = renderToStaticMarkup(
      React.createElement(VersionBHome, {
        projects: [blankProject],
        isBusy: false,
        errorMessage: null,
        onDismissError: () => {},
        onCreateProject: async () => {},
        onOpenProject: async () => {},
        onRenameProject: async (id, name) => ({ ...blankProject, id, name }),
        onDuplicateProject: async () => blankProject,
        onDeleteProject: async () => {},
        onOpenImportModal: () => {},
      }),
    );
    assert.match(homeHtml, /En blanco/);
    assert.match(homeHtml, /Renombrar proyecto Lienzo Nuevo/);
    assert.match(homeHtml, /Duplicar proyecto Lienzo Nuevo/);
    assert.match(homeHtml, /Eliminar proyecto Lienzo Nuevo/);
    assert.match(homeHtml, /Crear nuevo proyecto/);
  } finally {
    harness.restore();
  }
});
