import type {
  BinaryAssetRef,
  DesignVersion,
  ProjectFile,
  ProjectSourceKind,
  StoredBlobRecord,
  VersionBChatMessage,
  VersionBProject,
  VersionCheckpoint,
  VersionId,
} from '../types';
import {
  MAX_CHECKPOINTS_PER_VERSION,
  STORAGE_LIMIT_BYTES,
  isValidExternalPreviewUrl,
} from '../../features/preview/externalResourcePolicy';
import {
  buildDuplicatedProjectState,
  cloneDesignVersion,
} from '../../features/versions/versionManager';
import { formatBytes } from '../../utils/sha256';

const MAX_PROJECT_NAME_LENGTH = 80;
const CONTROL_CHARS_REGEX = /[\u0000-\u001F\u007F]/;

const DB_NAME = 'desktop-preview-studio-b';
const DB_VERSION = 2;
const STORE_PROJECTS = 'projects';
const STORE_META = 'meta';
const STORE_BLOBS = 'blobs';
const KEY_LAST_PROJECT_ID = 'lastProjectId';

const PROJECT_SYNC_CHANNEL = 'desktop-preview-studio-project-sync';

function broadcastProjectRevision(project: Pick<VersionBProject, 'id' | 'revision'>): void {
  if (typeof BroadcastChannel === 'undefined') return;
  try {
    const channel = new BroadcastChannel(PROJECT_SYNC_CHANNEL);
    channel.postMessage({
      type: 'project-revision-updated',
      projectId: project.id,
      revision: project.revision ?? 0,
    });
    channel.close();
  } catch {
    // La sincronización es una notificación auxiliar; CAS sigue protegiendo los guardados.
  }
}


interface MetaRecord {
  key: string;
  value: string | null;
}

function getIndexedDB(): IDBFactory {
  if (typeof window === 'undefined' || !window.indexedDB) {
    throw new Error(
      'IndexedDB no está disponible en este navegador o entorno.',
    );
  }
  return window.indexedDB;
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let factory: IDBFactory;
    try {
      factory = getIndexedDB();
    } catch (err) {
      reject(err);
      return;
    }

    const request = factory.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        const projectStore = db.createObjectStore(STORE_PROJECTS, {
          keyPath: 'id',
        });
        projectStore.createIndex('lastOpenedAt', 'lastOpenedAt', {
          unique: false,
        });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_BLOBS)) {
        db.createObjectStore(STORE_BLOBS, { keyPath: 'sha256' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(
        request.error ??
          new Error('No se pudo abrir la base de datos local IndexedDB.'),
      );
  });
}

function createEmptyVersion(id: VersionId, now: number): DesignVersion {
  return {
    id,
    name: `Diseño ${id}`,
    files: [],
    entryFile: 'index.html',
    checkpoints: [],
    updatedAt: now,
  };
}

export function calculateProjectDeduplicatedSize(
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

function collectProjectBlobHashes(project: VersionBProject): string[] {
  const hashes = new Set<string>();
  const scan = (files: ProjectFile[]) => {
    for (const file of files) {
      if (file.type === 'asset') {
        hashes.add(file.blobHash);
      }
    }
  };
  for (const vId of ['A', 'B'] as const) {
    const ver = project.versions[vId];
    if (!ver) {
      continue;
    }
    scan(ver.files);
    for (const cp of ver.checkpoints) {
      scan(cp.files);
    }
  }
  return Array.from(hashes);
}

/**
 * Normaliza proyectos guardados antes de la Fase 3 para mantener compatibilidad total.
 */
function normalizeProject(raw: Partial<VersionBProject>): VersionBProject {
  const now = raw.updatedAt ?? Date.now();
  const versions: Record<VersionId, DesignVersion> = {
    A: raw.versions?.A ?? createEmptyVersion('A', now),
    B: raw.versions?.B ?? createEmptyVersion('B', now),
  };
  const sourceKind = raw.sourceKind ?? 'sample';
  return {
    id: raw.id ?? generateProjectId(),
    name: raw.name ?? 'Proyecto sin título',
    sourceKind,
    externalUrl: raw.externalUrl,
    createdAt: raw.createdAt ?? now,
    updatedAt: now,
    revision: Number.isSafeInteger(raw.revision) && (raw.revision ?? -1) >= 0 ? raw.revision : 0,
    lastOpenedAt: raw.lastOpenedAt ?? now,
    activeVersion: raw.activeVersion ?? 'A',
    versions,
    totalSizeBytes:
      typeof raw.totalSizeBytes === 'number'
        ? raw.totalSizeBytes
        : calculateProjectDeduplicatedSize(versions),
    allowedExternalScripts: Array.isArray(raw.allowedExternalScripts)
      ? raw.allowedExternalScripts
      : [],
    messages: Array.isArray(raw.messages) ? raw.messages : [],
  };
}

function cloneChatMessages(
  messages: VersionBChatMessage[],
): VersionBChatMessage[] {
  return messages.map((msg) => ({
    ...msg,
    ...(msg.attachments
      ? { attachments: msg.attachments.map((att) => ({ ...att })) }
      : {}),
    ...(msg.webSources
      ? { webSources: msg.webSources.map((src) => ({ ...src })) }
      : {}),
    ...(msg.webSearchQueries
      ? { webSearchQueries: [...msg.webSearchQueries] }
      : {}),
  }));
}

export function validateProjectName(rawName: string): string {
  if (typeof rawName !== 'string') {
    throw new Error('El nombre del proyecto no es válido.');
  }
  const trimmed = rawName.trim();
  if (!trimmed) {
    throw new Error('El nombre del proyecto no puede estar vacío.');
  }
  if (CONTROL_CHARS_REGEX.test(trimmed)) {
    throw new Error(
      'El nombre del proyecto contiene caracteres de control o saltos de línea no permitidos.',
    );
  }
  if (trimmed.length > MAX_PROJECT_NAME_LENGTH) {
    throw new Error(
      `El nombre del proyecto no puede superar los ${MAX_PROJECT_NAME_LENGTH} caracteres.`,
    );
  }
  return trimmed;
}

export function buildUniqueCopyName(
  sourceName: string,
  existingNames: Iterable<string>,
): string {
  const existingSet = new Set<string>();
  for (const name of existingNames) {
    const clean = typeof name === 'string' ? name.trim().toLocaleLowerCase('es') : '';
    if (clean) {
      existingSet.add(clean);
    }
  }

  const trimmedSource = sourceName.trim() || 'Proyecto';
  const copySuffixMatch = /^(.*?)\s*\(copia(?:\s+\d+)?\)$/i.exec(trimmedSource);
  const baseName =
    copySuffixMatch && copySuffixMatch[1].trim()
      ? copySuffixMatch[1].trim()
      : trimmedSource;

  const formatWithSuffix = (suffix: string): string => {
    const maxBaseLength = Math.max(1, MAX_PROJECT_NAME_LENGTH - suffix.length);
    const truncatedBase =
      baseName.length > maxBaseLength
        ? baseName.slice(0, maxBaseLength).trimEnd()
        : baseName;
    return `${truncatedBase || 'Proyecto'}${suffix}`;
  };

  if (!copySuffixMatch) {
    const firstCandidate = formatWithSuffix(' (copia)');
    if (!existingSet.has(firstCandidate.toLocaleLowerCase('es'))) {
      return firstCandidate;
    }
  }

  let index = 2;
  while (index < 10_000) {
    const candidate = formatWithSuffix(` (copia ${index})`);
    if (!existingSet.has(candidate.toLocaleLowerCase('es'))) {
      return candidate;
    }
    index += 1;
  }

  return formatWithSuffix(` (copia ${Date.now()})`);
}

function createInitialMessages(
  projectName: string,
  kind: ProjectSourceKind,
): VersionBChatMessage[] {
  const time = new Date().toLocaleTimeString('es-ES', {
    hour: '2-digit',
    minute: '2-digit',
  });
  let text = `Proyecto en blanco «${projectName}» creado. Describe directamente en este chat lo que quieres diseñar para generar archivos desde cero en Diseño A o Diseño B, o importa código desde Herramientas si lo prefieres.`;
  if (kind === 'sample') {
    text = `Proyecto «${projectName}» listo en Desktop Preview Studio. Puedes alternar entre Diseño A y Diseño B o registrar instrucciones en este chat.`;
  } else if (kind === 'static') {
    text = `Proyecto estático «${projectName}» importado en IndexedDB con deduplicación SHA-256. Ya puedes inspeccionar su diseño en dimensiones reales de escritorio.`;
  } else if (kind === 'external-url') {
    text = `URL externa cargada en «${projectName}» (modo solo visualización). Las URLs externas no se modifican desde el chat IA y pueden estar sujetas a restricciones X-Frame-Options o CSP del sitio remoto.`;
  }
  return [
    {
      id: `vb-init-${Date.now()}`,
      role: 'assistant',
      targetVersion: 'A',
      timestamp: time,
      content: text,
    },
  ];
}

function generateProjectId(): string {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.randomUUID === 'function'
  ) {
    return `proj-${crypto.randomUUID()}`;
  }
  return `proj-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function enforceProjectSizeLimit(totalSizeBytes: number): void {
  if (totalSizeBytes > STORAGE_LIMIT_BYTES) {
    throw new Error(
      `El proyecto alcanza ${formatBytes(totalSizeBytes)} y supera el límite máximo permitido de 50 MB por proyecto.`,
    );
  }
}

function reconcileBlobRefCountsInTx(
  projectStore: IDBObjectStore,
  blobStore: IDBObjectStore,
): void {
  const allProjectsReq = projectStore.getAll();
  const allBlobsReq = blobStore.getAll();

  let projectsData: VersionBProject[] | null = null;
  let blobsData: StoredBlobRecord[] | null = null;

  const tryReconcile = () => {
    if (!projectsData || !blobsData) {
      return;
    }
    const counts = new Map<string, number>();
    const countList = (files: ProjectFile[]) => {
      for (const f of files) {
        if (f.type === 'asset') {
          counts.set(f.blobHash, (counts.get(f.blobHash) ?? 0) + 1);
        }
      }
    };

    for (const rawProj of projectsData) {
      const proj = normalizeProject(rawProj);
      for (const vId of ['A', 'B'] as const) {
        const ver = proj.versions[vId];
        countList(ver.files);
        for (const cp of ver.checkpoints) {
          countList(cp.files);
        }
      }
    }

    for (const record of blobsData) {
      const nextCount = counts.get(record.sha256) ?? 0;
      if (nextCount === 0) {
        blobStore.delete(record.sha256);
      } else if (record.refCount !== nextCount) {
        blobStore.put({ ...record, refCount: nextCount });
      }
    }
  };

  allProjectsReq.onsuccess = () => {
    projectsData = (allProjectsReq.result as VersionBProject[]) ?? [];
    tryReconcile();
  };
  allBlobsReq.onsuccess = () => {
    blobsData = (allBlobsReq.result as StoredBlobRecord[]) ?? [];
    tryReconcile();
  };
}

export async function getLastProjectId(): Promise<string | null> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_META, 'readonly');
    const store = tx.objectStore(STORE_META);
    const req = store.get(KEY_LAST_PROJECT_ID);

    req.onsuccess = () => {
      const record = req.result as MetaRecord | undefined;
      resolve(record?.value ?? null);
    };
    req.onerror = () =>
      reject(req.error ?? new Error('No se pudo leer el último proyecto.'));
    tx.oncomplete = () => db.close();
  });
}

export async function setLastProjectId(
  projectId: string | null,
): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_META, 'readwrite');
    const store = tx.objectStore(STORE_META);
    const record: MetaRecord = {
      key: KEY_LAST_PROJECT_ID,
      value: projectId,
    };
    const req = store.put(record);

    req.onerror = () =>
      reject(
        req.error ??
          new Error('No se pudo guardar el identificador del último proyecto.'),
      );
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Error de transacción en IndexedDB.'));
    };
  });
}

export async function listProjects(): Promise<VersionBProject[]> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, 'readonly');
    const store = tx.objectStore(STORE_PROJECTS);
    const req = store.getAll();

    req.onsuccess = () => {
      const rawItems = (req.result as Partial<VersionBProject>[]) ?? [];
      const items = rawItems.map(normalizeProject);
      items.sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);
      resolve(items);
    };
    req.onerror = () =>
      reject(
        req.error ?? new Error('No se pudieron recuperar los proyectos.'),
      );
    tx.oncomplete = () => db.close();
  });
}

export async function getProjectById(
  id: string,
): Promise<VersionBProject | null> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, 'readonly');
    const store = tx.objectStore(STORE_PROJECTS);
    const req = store.get(id);

    req.onsuccess = () => {
      const found = req.result as Partial<VersionBProject> | undefined;
      resolve(found ? normalizeProject(found) : null);
    };
    req.onerror = () =>
      reject(req.error ?? new Error('No se pudo recuperar el proyecto.'));
    tx.oncomplete = () => db.close();
  });
}

export async function getProjectBlobsMap(
  project: VersionBProject,
): Promise<Map<string, StoredBlobRecord>> {
  const hashes = collectProjectBlobHashes(project);
  const result = new Map<string, StoredBlobRecord>();
  if (hashes.length === 0) {
    return result;
  }

  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_BLOBS, 'readonly');
    const store = tx.objectStore(STORE_BLOBS);

    for (const hash of hashes) {
      const req = store.get(hash);
      req.onsuccess = () => {
        const record = req.result as StoredBlobRecord | undefined;
        if (record) {
          result.set(hash, record);
        }
      };
    }

    tx.oncomplete = () => {
      db.close();
      resolve(result);
    };
    tx.onerror = () => {
      db.close();
      reject(
        tx.error ??
          new Error('No se pudieron leer los activos binarios desde IndexedDB.'),
      );
    };
  });
}

export async function createProject(name: string): Promise<VersionBProject> {
  const trimmed = validateProjectName(name);
  const now = Date.now();
  const versions: Record<VersionId, DesignVersion> = {
    A: createEmptyVersion('A', now),
    B: createEmptyVersion('B', now),
  };
  const project: VersionBProject = {
    id: generateProjectId(),
    name: trimmed,
    sourceKind: 'blank',
    createdAt: now,
    updatedAt: now,
    lastOpenedAt: now,
    activeVersion: 'A',
    versions,
    totalSizeBytes: 0,
    allowedExternalScripts: [],
    messages: createInitialMessages(trimmed, 'blank'),
  };

  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_PROJECTS, STORE_META], 'readwrite');
    tx.objectStore(STORE_PROJECTS).put(project);
    tx.objectStore(STORE_META).put({
      key: KEY_LAST_PROJECT_ID,
      value: project.id,
    } satisfies MetaRecord);

    tx.oncomplete = () => {
      db.close();
      resolve(project);
    };
    tx.onerror = () => {
      db.close();
      reject(
        tx.error ?? new Error('No se pudo guardar el proyecto en IndexedDB.'),
      );
    };
  });
}

export async function createExternalUrlProject(
  name: string,
  rawUrl: string,
): Promise<VersionBProject> {
  const trimmedName = validateProjectName(name);
  const urlCheck = isValidExternalPreviewUrl(rawUrl);
  if (!urlCheck.valid || !urlCheck.normalized) {
    throw new Error(urlCheck.error ?? 'URL externa inválida.');
  }

  const now = Date.now();
  const versions: Record<VersionId, DesignVersion> = {
    A: createEmptyVersion('A', now),
    B: createEmptyVersion('B', now),
  };

  const project: VersionBProject = {
    id: generateProjectId(),
    name: trimmedName,
    sourceKind: 'external-url',
    externalUrl: urlCheck.normalized,
    createdAt: now,
    updatedAt: now,
    lastOpenedAt: now,
    activeVersion: 'A',
    versions,
    totalSizeBytes: 0,
    allowedExternalScripts: [],
    messages: createInitialMessages(trimmedName, 'external-url'),
  };

  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_PROJECTS, STORE_META], 'readwrite');
    tx.objectStore(STORE_PROJECTS).put(project);
    tx.objectStore(STORE_META).put({
      key: KEY_LAST_PROJECT_ID,
      value: project.id,
    } satisfies MetaRecord);

    tx.oncomplete = () => {
      db.close();
      resolve(project);
    };
    tx.onerror = () => {
      db.close();
      reject(
        tx.error ?? new Error('No se pudo guardar la URL externa en IndexedDB.'),
      );
    };
  });
}

export async function createStaticProject(options: {
  name: string;
  files: ProjectFile[];
  blobs: StoredBlobRecord[];
  entryFile: string;
}): Promise<VersionBProject> {
  const trimmedName = validateProjectName(options.name);

  const now = Date.now();
  const initialCheckpoint: VersionCheckpoint = {
    id: `cp-${now}`,
    createdAt: now,
    summary: 'Importación inicial',
    files: options.files,
    entryFile: options.entryFile,
  };

  const versionA: DesignVersion = {
    id: 'A',
    name: 'Diseño A',
    files: options.files,
    entryFile: options.entryFile,
    checkpoints: [initialCheckpoint],
    updatedAt: now,
  };

  const versionB: DesignVersion = {
    id: 'B',
    name: 'Diseño B',
    files: options.files,
    entryFile: options.entryFile,
    checkpoints: [
      {
        ...initialCheckpoint,
        id: `cp-${now}-b`,
      },
    ],
    updatedAt: now,
  };

  const versions: Record<VersionId, DesignVersion> = {
    A: versionA,
    B: versionB,
  };
  const totalSizeBytes = calculateProjectDeduplicatedSize(versions);
  enforceProjectSizeLimit(totalSizeBytes);

  const project: VersionBProject = {
    id: generateProjectId(),
    name: trimmedName,
    sourceKind: 'static',
    createdAt: now,
    updatedAt: now,
    lastOpenedAt: now,
    activeVersion: 'A',
    versions,
    totalSizeBytes,
    allowedExternalScripts: [],
    messages: createInitialMessages(trimmedName, 'static'),
  };

  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(
      [STORE_PROJECTS, STORE_META, STORE_BLOBS],
      'readwrite',
    );
    const projectStore = tx.objectStore(STORE_PROJECTS);
    const metaStore = tx.objectStore(STORE_META);
    const blobStore = tx.objectStore(STORE_BLOBS);

    for (const blobRec of options.blobs) {
      const getReq = blobStore.get(blobRec.sha256);
      getReq.onsuccess = () => {
        const existing = getReq.result as StoredBlobRecord | undefined;
        if (existing) {
          blobStore.put({
            ...existing,
            refCount: existing.refCount + 1,
          });
        } else {
          blobStore.put({
            ...blobRec,
            refCount: 1,
          });
        }
      };
    }

    projectStore.put(project);
    metaStore.put({
      key: KEY_LAST_PROJECT_ID,
      value: project.id,
    } satisfies MetaRecord);

    reconcileBlobRefCountsInTx(projectStore, blobStore);

    tx.oncomplete = () => {
      db.close();
      resolve(project);
    };
    tx.onerror = () => {
      db.close();
      reject(
        tx.error ??
          new Error('No se pudo guardar el proyecto estático en IndexedDB.'),
      );
    };
  });
}

function appendCheckpointFifo(
  checkpoints: VersionCheckpoint[],
  nextCheckpoint: VersionCheckpoint,
): VersionCheckpoint[] {
  const combined = [...checkpoints, nextCheckpoint];
  if (combined.length <= MAX_CHECKPOINTS_PER_VERSION) {
    return combined;
  }
  return combined.slice(combined.length - MAX_CHECKPOINTS_PER_VERSION);
}

export async function importStaticFilesIntoProject(options: {
  project: VersionBProject;
  targetVersion: VersionId;
  files: ProjectFile[];
  blobs: StoredBlobRecord[];
  entryFile: string;
  summary?: string;
}): Promise<VersionBProject> {
  const now = Date.now();
  const currentVer = options.project.versions[options.targetVersion];
  const checkpoint: VersionCheckpoint = {
    id: `cp-${now}`,
    createdAt: now,
    summary: options.summary ?? 'Importación de archivos estáticos',
    files: options.files,
    entryFile: options.entryFile,
  };

  const nextVersion: DesignVersion = {
    ...currentVer,
    files: options.files,
    entryFile: options.entryFile,
    checkpoints: appendCheckpointFifo(currentVer.checkpoints, checkpoint),
    updatedAt: now,
  };

  const nextVersions: Record<VersionId, DesignVersion> = {
    ...options.project.versions,
    [options.targetVersion]: nextVersion,
  };

  // Si el proyecto era 'sample' y la otra variante está vacía, copiar la base importada para no dejarla sin archivos
  const otherId: VersionId = options.targetVersion === 'A' ? 'B' : 'A';
  if (
    options.project.sourceKind === 'sample' &&
    nextVersions[otherId].files.length === 0
  ) {
    nextVersions[otherId] = {
      ...nextVersions[otherId],
      files: options.files,
      entryFile: options.entryFile,
      checkpoints: [
        {
          ...checkpoint,
          id: `cp-${now}-${otherId.toLowerCase()}`,
        },
      ],
      updatedAt: now,
    };
  }

  const totalSizeBytes = calculateProjectDeduplicatedSize(nextVersions);
  enforceProjectSizeLimit(totalSizeBytes);

  const updatedProject: VersionBProject = {
    ...options.project,
    sourceKind: 'static',
    externalUrl: undefined,
    activeVersion: options.targetVersion,
    versions: nextVersions,
    totalSizeBytes,
    updatedAt: now,
  };

  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_PROJECTS, STORE_BLOBS], 'readwrite');
    const projectStore = tx.objectStore(STORE_PROJECTS);
    const blobStore = tx.objectStore(STORE_BLOBS);
    let operationError: Error | null = null;

    const currentRequest = projectStore.get(options.project.id);
    currentRequest.onsuccess = () => {
      const raw = currentRequest.result as Partial<VersionBProject> | undefined;
      if (!raw) {
        operationError = new Error('El proyecto ya no existe o fue eliminado.');
        tx.abort();
        return;
      }
      const latest = normalizeProject(raw);
      if (latest.revision !== (options.project.revision ?? 0)) {
        operationError = new ProjectRevisionConflictError(latest);
        tx.abort();
        return;
      }

    for (const blobRec of options.blobs) {
      const getReq = blobStore.get(blobRec.sha256);
      getReq.onsuccess = () => {
        const existing = getReq.result as StoredBlobRecord | undefined;
        if (!existing) {
          blobStore.put({ ...blobRec, refCount: 1 });
        }
      };
    }

    const savedProject = { ...updatedProject, revision: latest.revision + 1 };
    projectStore.put(savedProject);
    reconcileBlobRefCountsInTx(projectStore, blobStore);
    Object.assign(updatedProject, savedProject);
    };
    tx.oncomplete = () => {
      db.close();
      broadcastProjectRevision(updatedProject);
      resolve(updatedProject);
    };
    tx.onabort = () => {
      db.close();
      reject(operationError ?? tx.error ?? new Error('No se pudieron guardar los archivos importados.'));
    };
    tx.onerror = () => {
      db.close();
      reject(operationError ?? tx.error ?? new Error('No se pudieron guardar los archivos importados.'));
    };
  });
}

export async function saveVersionCheckpoint(options: {
  project: VersionBProject;
  versionId: VersionId;
  summary: string;
}): Promise<VersionBProject> {
  const now = Date.now();
  const targetVer = options.project.versions[options.versionId];
  const checkpoint: VersionCheckpoint = {
    id: `cp-${now}`,
    createdAt: now,
    summary: options.summary.trim() || `Checkpoint ${targetVer.checkpoints.length + 1}`,
    files: targetVer.files,
    entryFile: targetVer.entryFile,
  };

  const nextVersions: Record<VersionId, DesignVersion> = {
    ...options.project.versions,
    [options.versionId]: {
      ...targetVer,
      checkpoints: appendCheckpointFifo(targetVer.checkpoints, checkpoint),
      updatedAt: now,
    },
  };

  const totalSizeBytes = calculateProjectDeduplicatedSize(nextVersions);
  enforceProjectSizeLimit(totalSizeBytes);

  const updatedProject: VersionBProject = {
    ...options.project,
    versions: nextVersions,
    totalSizeBytes,
    updatedAt: now,
  };

  return saveProject(updatedProject);
}

export async function restoreVersionCheckpoint(options: {
  project: VersionBProject;
  versionId: VersionId;
  checkpointId: string;
}): Promise<VersionBProject> {
  const targetVer = options.project.versions[options.versionId];
  const found = targetVer.checkpoints.find(
    (cp) => cp.id === options.checkpointId,
  );
  if (!found) {
    throw new Error('El checkpoint seleccionado ya no existe.');
  }

  const now = Date.now();
  const nextVersions: Record<VersionId, DesignVersion> = {
    ...options.project.versions,
    [options.versionId]: {
      ...targetVer,
      files: found.files,
      entryFile: found.entryFile,
      updatedAt: now,
    },
  };

  const totalSizeBytes = calculateProjectDeduplicatedSize(nextVersions);
  enforceProjectSizeLimit(totalSizeBytes);

  const updatedProject: VersionBProject = {
    ...options.project,
    versions: nextVersions,
    totalSizeBytes,
    updatedAt: now,
  };

  return saveProject(updatedProject);
}

export async function duplicateDesignVersion(options: {
  project: VersionBProject;
  sourceVersion: VersionId;
  targetVersion: VersionId;
}): Promise<VersionBProject> {
  const updatedProject = buildDuplicatedProjectState(options);
  return saveProject(updatedProject);
}

export async function openProject(
  id: string,
): Promise<VersionBProject | null> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_PROJECTS, STORE_META], 'readwrite');
    const projectStore = tx.objectStore(STORE_PROJECTS);
    const metaStore = tx.objectStore(STORE_META);
    const req = projectStore.get(id);

    let updated: VersionBProject | null = null;

    req.onsuccess = () => {
      const raw = req.result as Partial<VersionBProject> | undefined;
      if (!raw) {
        updated = null;
        return;
      }
      updated = {
        ...normalizeProject(raw),
        lastOpenedAt: Date.now(),
      };
      projectStore.put(updated);
      metaStore.put({
        key: KEY_LAST_PROJECT_ID,
        value: updated.id,
      } satisfies MetaRecord);
    };

    tx.oncomplete = () => {
      db.close();
      resolve(updated);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('No se pudo abrir el proyecto.'));
    };
  });
}

export class ProjectRevisionConflictError extends Error {
  readonly latestProject: VersionBProject;

  constructor(latestProject: VersionBProject) {
    super('Este proyecto fue modificado en otra sesión. Revisa la versión guardada antes de continuar.');
    this.name = 'ProjectRevisionConflictError';
    this.latestProject = latestProject;
  }
}

async function persistProjectWithRevision(
  project: VersionBProject,
  expectedRevision: number,
): Promise<VersionBProject> {
  const totalSizeBytes = calculateProjectDeduplicatedSize(project.versions);
  enforceProjectSizeLimit(totalSizeBytes);

  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_PROJECTS, STORE_BLOBS], 'readwrite');
    const projectStore = tx.objectStore(STORE_PROJECTS);
    const blobStore = tx.objectStore(STORE_BLOBS);
    let savedProject: VersionBProject | null = null;
    let operationError: Error | null = null;

    const request = projectStore.get(project.id);
    request.onsuccess = () => {
      const raw = request.result as Partial<VersionBProject> | undefined;
      if (!raw) {
        operationError = new Error('El proyecto ya no existe o fue eliminado.');
        tx.abort();
        return;
      }

      const latest = normalizeProject(raw);
      if (latest.revision !== expectedRevision) {
        operationError = new ProjectRevisionConflictError(latest);
        tx.abort();
        return;
      }

      savedProject = {
        ...project,
        revision: latest.revision + 1,
        totalSizeBytes,
        updatedAt: Date.now(),
      };
      projectStore.put(savedProject);
      reconcileBlobRefCountsInTx(projectStore, blobStore);
    };

    request.onerror = () => {
      operationError = request.error ?? new Error('No se pudo comprobar la revisión del proyecto.');
      tx.abort();
    };
    tx.oncomplete = () => {
      db.close();
      if (savedProject) {
        broadcastProjectRevision(savedProject);
        resolve(savedProject);
      } else {
        reject(operationError ?? new Error('No se pudo guardar el proyecto.'));
      }
    };
    tx.onabort = () => {
      db.close();
      reject(operationError ?? tx.error ?? new Error('La transacción de guardado fue cancelada.'));
    };
    tx.onerror = () => {
      db.close();
      reject(operationError ?? tx.error ?? new Error('No se pudo actualizar el proyecto.'));
    };
  });
}

export async function saveProject(project: VersionBProject): Promise<VersionBProject> {
  return persistProjectWithRevision(project, project.revision ?? 0);
}

/** Sobrescribe solo si la revisión observada al mostrar el conflicto sigue vigente. */
export async function overwriteProjectAfterConflict(
  project: VersionBProject,
  expectedLatestRevision: number,
): Promise<VersionBProject> {
  return persistProjectWithRevision(project, expectedLatestRevision);
}

export async function renameProject(
  projectId: string,
  nextName: string,
): Promise<VersionBProject> {
  const cleanId = projectId.trim();
  if (!cleanId) {
    throw new Error('Identificador de proyecto no válido.');
  }
  const validatedName = validateProjectName(nextName);

  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, 'readwrite');
    const projectStore = tx.objectStore(STORE_PROJECTS);
    const req = projectStore.get(cleanId);

    let updatedProject: VersionBProject | null = null;
    let operationError: Error | null = null;

    req.onsuccess = () => {
      const raw = req.result as Partial<VersionBProject> | undefined;
      if (!raw) {
        operationError = new Error(
          'El proyecto seleccionado ya no existe o fue eliminado.',
        );
        return;
      }
      const normalized = normalizeProject(raw);
      updatedProject = {
        ...normalized,
        revision: normalized.revision + 1,
        name: validatedName,
        updatedAt: Date.now(),
      };
      projectStore.put(updatedProject);
    };

    req.onerror = () => {
      operationError =
        req.error ?? new Error('No se pudo leer el proyecto para renombrarlo.');
    };

    tx.oncomplete = () => {
      db.close();
      if (operationError) {
        reject(operationError);
        return;
      }
      if (!updatedProject) {
        reject(new Error('No se pudo completar el renombrado del proyecto.'));
        return;
      }
      broadcastProjectRevision(updatedProject);
      resolve(updatedProject);
    };
    tx.onerror = () => {
      db.close();
      reject(
        operationError ??
          tx.error ??
          new Error('No se pudo guardar el nuevo nombre en IndexedDB.'),
      );
    };
  });
}

export async function duplicateProject(
  projectId: string,
): Promise<VersionBProject> {
  const cleanId = projectId.trim();
  if (!cleanId) {
    throw new Error('Identificador de proyecto no válido.');
  }

  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_PROJECTS, STORE_BLOBS], 'readwrite');
    const projectStore = tx.objectStore(STORE_PROJECTS);
    const blobStore = tx.objectStore(STORE_BLOBS);

    const allProjectsReq = projectStore.getAll();
    let duplicatedProject: VersionBProject | null = null;
    let operationError: Error | null = null;

    allProjectsReq.onsuccess = () => {
      const rawList =
        (allProjectsReq.result as Array<Partial<VersionBProject>>) ?? [];
      const rawSource = rawList.find((item) => item.id === cleanId);
      if (!rawSource) {
        operationError = new Error(
          'El proyecto que deseas duplicar ya no existe o fue eliminado.',
        );
        return;
      }

      try {
        const source = normalizeProject(rawSource);
        const now = Date.now();
        let nextId = generateProjectId();
        while (nextId === source.id) {
          nextId = generateProjectId();
        }

        const copyName = buildUniqueCopyName(
          source.name,
          rawList
            .map((p) => p.name)
            .filter((name): name is string => typeof name === 'string'),
        );

        const clonedVersions: Record<VersionId, DesignVersion> = {
          A: cloneDesignVersion(source.versions.A),
          B: cloneDesignVersion(source.versions.B),
        };
        const totalSizeBytes = calculateProjectDeduplicatedSize(clonedVersions);
        enforceProjectSizeLimit(totalSizeBytes);

        duplicatedProject = {
          id: nextId,
          name: copyName,
          sourceKind: source.sourceKind,
          ...(source.externalUrl ? { externalUrl: source.externalUrl } : {}),
          createdAt: now,
          updatedAt: now,
          lastOpenedAt: now,
          activeVersion: source.activeVersion,
          versions: clonedVersions,
          totalSizeBytes,
          allowedExternalScripts: [...source.allowedExternalScripts],
          messages: cloneChatMessages(source.messages),
        };

        projectStore.put(duplicatedProject);
        reconcileBlobRefCountsInTx(projectStore, blobStore);
      } catch (err) {
        operationError =
          err instanceof Error
            ? err
            : new Error('No se pudo preparar la duplicación del proyecto.');
        duplicatedProject = null;
      }
    };

    allProjectsReq.onerror = () => {
      operationError =
        allProjectsReq.error ??
        new Error('No se pudieron consultar los proyectos para duplicar.');
    };

    tx.oncomplete = () => {
      db.close();
      if (operationError) {
        reject(operationError);
        return;
      }
      if (!duplicatedProject) {
        reject(new Error('No se pudo duplicar el proyecto en IndexedDB.'));
        return;
      }
      resolve(duplicatedProject);
    };
    tx.onerror = () => {
      db.close();
      reject(
        operationError ??
          tx.error ??
          new Error('Error en la transacción de duplicación en IndexedDB.'),
      );
    };
  });
}

export async function deleteProject(id: string): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(
      [STORE_PROJECTS, STORE_META, STORE_BLOBS],
      'readwrite',
    );
    const projectStore = tx.objectStore(STORE_PROJECTS);
    const metaStore = tx.objectStore(STORE_META);
    const blobStore = tx.objectStore(STORE_BLOBS);

    projectStore.delete(id);
    const metaReq = metaStore.get(KEY_LAST_PROJECT_ID);
    metaReq.onsuccess = () => {
      const record = metaReq.result as MetaRecord | undefined;
      if (record?.value === id) {
        metaStore.put({
          key: KEY_LAST_PROJECT_ID,
          value: null,
        } satisfies MetaRecord);
      }
    };

    reconcileBlobRefCountsInTx(projectStore, blobStore);

    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('No se pudo eliminar el proyecto.'));
    };
  });
}

export type { BinaryAssetRef };
