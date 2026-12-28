import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type FormEvent,
} from 'react';
import type {
  AITargetVersion,
  CompareMode,
  ResolvedLayout,
  StoredBlobRecord,
  VersionBChatMessage,
  VersionBProject,
  VersionId,
  ViewportPreset,
  WebSearchSource,
  ZoomMode,
  ZoomPercent,
} from './types';
import type { StaticImportResult } from '../features/projects/staticImporter';
import {
  AiApiClientError,
  createClientRequestId,
  fetchAiBackendStatus,
  requestAiDesignEdit,
  validateAiModelsAvailability,
  setAiAuthCsrfToken,
  logoutAiAccess,
  type AiBackendStatusResponse,
  type AiEditVariantPayload,
  type ModelValidationResult,
} from '../features/ai/aiClient';
import type { PreparedReferenceImage } from '../features/ai/imageAttachments';
import {
  buildCommittedProjectFromPreparedPatches,
  prepareValidatedPatchBundle,
} from '../features/diff/patchApplier';
import {
  buildVersionZipArchive,
  triggerZipBrowserDownload,
} from '../features/projects/zipExporter';
import { STORAGE_WARNING_BYTES } from '../features/preview/externalResourcePolicy';
import { createSampleVersionFile } from '../features/preview/samplePreviewDocuments';
import { getVersionSummary } from '../features/versions/versionManager';
import { formatBytes } from '../utils/sha256';
import {
  AlertTriangleIcon,
  HomeIcon,
  MaximizeIcon,
  MinimizeIcon,
  MonitorIcon,
  PanelLeftIcon,
  SlidersIcon,
} from './components/VersionBIcons';
import { CheckpointsDialog } from './components/CheckpointsDialog';
import { DesktopBrowserPreview } from './components/DesktopBrowserPreview';
import {
  DiffReviewDialog,
  type PendingDiffReview,
} from './components/DiffReviewDialog';
import { DuplicateVersionDialog } from './components/DuplicateVersionDialog';
import { ImportProjectDialog } from './components/ImportProjectDialog';
import { VersionBChat } from './components/VersionBChat';
import { VersionBHome } from './components/VersionBHome';
import { VersionBToolbar } from './components/VersionBToolbar';
import {
  createExternalUrlProject,
  createProject,
  createStaticProject,
  deleteProject,
  duplicateDesignVersion,
  duplicateProject,
  getLastProjectId,
  getProjectBlobsMap,
  getProjectById,
  importStaticFilesIntoProject,
  listProjects,
  openProject,
  renameProject,
  restoreVersionCheckpoint,
  saveProject,
  overwriteProjectAfterConflict,
  ProjectRevisionConflictError,
  saveVersionCheckpoint,
  setLastProjectId,
} from './services/projectStorage';

type ScreenMode = 'loading' | 'home' | 'recovery-error' | 'editor';

function detectViewportLayout(): ResolvedLayout {
  if (typeof window === 'undefined') {
    return 'desktop-fullscreen';
  }
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (w >= 1024) {
    return 'desktop-fullscreen';
  }
  return w > h ? 'mobile-landscape' : 'mobile-portrait';
}

function VersionBAppContent() {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const splitRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef<boolean>(false);
  const activeEditRequestRef = useRef<boolean>(false);
  const activeProjectRef = useRef<VersionBProject | null>(null);
  const messagesRef = useRef<VersionBChatMessage[]>([]);

  const [screen, setScreen] = useState<ScreenMode>('loading');
  const [projects, setProjects] = useState<VersionBProject[]>([]);
  const [activeProject, setActiveProject] = useState<VersionBProject | null>(
    null,
  );
  const [blobsByHash, setBlobsByHash] = useState<Map<string, StoredBlobRecord>>(
    () => new Map(),
  );
  const [homeError, setHomeError] = useState<string | null>(null);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [isStorageBusy, setIsStorageBusy] = useState<boolean>(false);
  const [homeImportOpen, setHomeImportOpen] = useState<boolean>(false);
  const [editorImportOpen, setEditorImportOpen] = useState<boolean>(false);
  const [checkpointsVersion, setCheckpointsVersion] =
    useState<VersionId | null>(null);
  const [duplicateRequest, setDuplicateRequest] = useState<{
    source: VersionId;
    target: VersionId;
  } | null>(null);

  const [layout, setLayout] = useState<ResolvedLayout>(detectViewportLayout);

  const [viewportWidth, setViewportWidth] = useState<ViewportPreset>(1440);
  const [zoomMode, setZoomMode] = useState<ZoomMode>('fit');
  const [zoomPercent, setZoomPercent] = useState<ZoomPercent>(50);
  const [fitPercent, setFitPercent] = useState<number>(28);
  const [scrollPercent, setScrollPercent] = useState<number>(0);

  const [activeVersion, setActiveVersion] = useState<VersionId>('A');
  const [compareMode, setCompareMode] = useState<CompareMode>('single');
  const [toolsOpen, setToolsOpen] = useState<boolean>(false);

  const [isCleanMode, setIsCleanMode] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [apiNotice, setApiNotice] = useState<string | null>(null);
  const [revisionConflict, setRevisionConflict] = useState<{ local: VersionBProject; latest: VersionBProject } | null>(null);

  const [desktopChatPct, setDesktopChatPct] = useState<number>(30);
  const [landscapeChatPct, setLandscapeChatPct] = useState<number>(30);
  const [isChatOpen, setIsChatOpen] = useState<boolean>(true);

  const [targetVersion, setTargetVersion] = useState<AITargetVersion>('A');
  const [webSearchEnabled, setWebSearchEnabled] = useState<boolean>(true);
  const [messages, setMessages] = useState<VersionBChatMessage[]>([]);
  const [chatDraft, setChatDraft] = useState<string>('');
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [aiStatus, setAiStatus] = useState<AiBackendStatusResponse | null>(null);
  const [modelValidation, setModelValidation] =
    useState<ModelValidationResult | null>(null);
  const [isValidatingModels, setIsValidatingModels] = useState<boolean>(false);
  const [pendingDiffReview, setPendingDiffReview] =
    useState<PendingDiffReview | null>(null);
  const [isDiffModalOpen, setIsDiffModalOpen] = useState<boolean>(false);

  const persistProject = useCallback(async (project: VersionBProject): Promise<VersionBProject> => {
    try {
      const saved = await saveProject(project);
      if (activeProjectRef.current?.id === saved.id) {
        activeProjectRef.current = saved;
        setActiveProject(saved);
      }
      return saved;
    } catch (error) {
      if (error instanceof ProjectRevisionConflictError) {
        setRevisionConflict({ local: project, latest: error.latestProject });
        setApiNotice('Se detectaron cambios guardados desde otra sesión. Resuelve el conflicto para continuar.');
      }
      throw error;
    }
  }, []);

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;

    const channel = new BroadcastChannel('desktop-preview-studio-project-sync');
    let disposed = false;

    channel.onmessage = (event: MessageEvent<unknown>) => {
      const data = event.data as {
        type?: unknown;
        projectId?: unknown;
        revision?: unknown;
      } | null;

      if (
        !data ||
        data.type !== 'project-revision-updated' ||
        typeof data.projectId !== 'string' ||
        !Number.isSafeInteger(data.revision)
      ) return;

      const current = activeProjectRef.current;
      if (!current || current.id !== data.projectId) return;
      if ((data.revision as number) <= (current.revision ?? 0)) return;

      void getProjectById(current.id).then((latest) => {
        if (disposed || !latest) return;
        const stillCurrent = activeProjectRef.current;
        if (
          !stillCurrent ||
          stillCurrent.id !== latest.id ||
          (latest.revision ?? 0) <= (stillCurrent.revision ?? 0)
        ) return;

        setRevisionConflict((existing) => ({
          local: existing?.local ?? stillCurrent,
          latest,
        }));
        setApiNotice('Otra pestaña guardó cambios en este proyecto. Revisa el conflicto antes de continuar.');
      }).catch(() => {
        if (!disposed) {
          setApiNotice('Otra pestaña modificó el proyecto, pero no se pudo consultar la última versión. Recarga el proyecto antes de guardar.');
        }
      });
    };

    return () => {
      disposed = true;
      channel.close();
    };
  }, []);

  const handleReloadLatestProject = useCallback(() => {
    if (!revisionConflict) return;
    const latest = revisionConflict.latest;
    setRevisionConflict(null);
    activeEditRequestRef.current = false;
    setIsGenerating(false);
    setPendingDiffReview(null);
    setIsDiffModalOpen(false);
    activeProjectRef.current = latest;
    messagesRef.current = latest.messages;
    setActiveProject(latest);
    setActiveVersion(latest.activeVersion);
    setMessages(latest.messages);
    setTargetVersion(latest.activeVersion);
    setApiNotice('Se cargó la última versión guardada. Los cambios locales pendientes fueron descartados.');
  }, [revisionConflict]);

  const handleOverwriteLatestProject = useCallback(async () => {
    if (!revisionConflict) return;
    const confirmed = window.confirm('¿Sobrescribir la versión guardada con tus cambios locales? Esta acción reemplazará los cambios de la otra sesión.');
    if (!confirmed) return;
    try {
      const saved = await overwriteProjectAfterConflict(revisionConflict.local, revisionConflict.latest.revision ?? 0);
      setRevisionConflict(null);
      activeProjectRef.current = saved;
      messagesRef.current = saved.messages;
      setActiveProject(saved);
      setMessages(saved.messages);
      setActiveVersion(saved.activeVersion);
      setTargetVersion(saved.activeVersion);
      setApiNotice('Tus cambios locales se guardaron sobre la última versión.');
    } catch (error) {
      if (error instanceof ProjectRevisionConflictError) {
        setRevisionConflict({ local: revisionConflict.local, latest: error.latestProject });
        setApiNotice('El proyecto volvió a cambiar. Revisa la versión más reciente antes de sobrescribir.');
      } else {
        setApiNotice(error instanceof Error ? error.message : 'No se pudo sobrescribir el proyecto.');
      }
    }
  }, [revisionConflict]);

  const applyProjectToEditor = useCallback((project: VersionBProject) => {
    activeEditRequestRef.current = false;
    setIsGenerating(false);
    setPendingDiffReview(null);
    setIsDiffModalOpen(false);

    activeProjectRef.current = project;
    messagesRef.current = project.messages;

    setActiveProject(project);
    setActiveVersion(project.activeVersion);
    setMessages(project.messages);
    setChatDraft('');
    setTargetVersion(project.activeVersion);

    // No persistir estado de la vista previa (resolución, zoom, scroll)
    setViewportWidth(1440);
    setZoomMode('fit');
    setZoomPercent(50);
    setScrollPercent(0);
    setCompareMode('single');
    setToolsOpen(false);
    setEditorImportOpen(false);
    setCheckpointsVersion(null);
    setDuplicateRequest(null);
    setIsCleanMode(false);
    setIsFullscreen(false);
    setApiNotice(null);
  }, []);

  // Recuperación automática del último proyecto utilizado al iniciar
  useEffect(() => {
    let cancelled = false;

    const bootstrap = async () => {
      try {
        const [lastId, allProjects] = await Promise.all([
          getLastProjectId(),
          listProjects(),
        ]);
        if (cancelled) {
          return;
        }
        setProjects(allProjects);

        if (!lastId) {
          setScreen('home');
          return;
        }

        const recovered = await getProjectById(lastId);
        if (cancelled) {
          return;
        }

        if (!recovered) {
          setRecoveryError(
            'No se pudo recuperar el último proyecto utilizado porque ya no existe o fue eliminado de este dispositivo.',
          );
          setScreen('recovery-error');
          return;
        }

        applyProjectToEditor(recovered);
        setScreen('editor');
      } catch (err) {
        if (cancelled) {
          return;
        }
        setHomeError(
          err instanceof Error
            ? err.message
            : 'No se pudo acceder al almacenamiento local de proyectos.',
        );
        setScreen('home');
      }
    };

    void bootstrap();

    return () => {
      cancelled = true;
    };
  }, [applyProjectToEditor]);

  // Detección automática de orientación y ancho de pantalla (sin selector manual)
  useEffect(() => {
    const syncLayout = () => {
      setLayout(detectViewportLayout());
    };
    const orientationQuery = window.matchMedia('(orientation: landscape)');
    window.addEventListener('resize', syncLayout);
    window.addEventListener('orientationchange', syncLayout);
    orientationQuery.addEventListener('change', syncLayout);
    return () => {
      window.removeEventListener('resize', syncLayout);
      window.removeEventListener('orientationchange', syncLayout);
      orientationQuery.removeEventListener('change', syncLayout);
    };
  }, []);

  useEffect(() => {
    const handleFsChange = () => {
      const active = Boolean(document.fullscreenElement);
      setIsFullscreen(active);
      if (!active) {
        setIsCleanMode(false);
      }
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () =>
      document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let lastPingAt = 0;

    const refreshBackendStatus = (force = false) => {
      const now = Date.now();
      if (!force && now - lastPingAt < 25_000) {
        return;
      }
      lastPingAt = now;
      void fetchAiBackendStatus()
        .then((status) => {
          if (!cancelled) {
            setAiStatus(status);
          }
        })
        .catch(() => {
          // Estado inicial opcional si el backend aún está iniciando
        });
    };

    refreshBackendStatus(true);

    const onVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        refreshBackendStatus(false);
      }
    };

    document.addEventListener('visibilitychange', onVisibilityOrFocus);
    window.addEventListener('focus', onVisibilityOrFocus);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      window.removeEventListener('focus', onVisibilityOrFocus);
    };
  }, []);

  useEffect(() => {
    if (layout !== 'desktop-fullscreen' && compareMode === 'split') {
      setCompareMode('single');
    }
  }, [layout, compareMode]);

  // Cargar activos binarios deduplicados por SHA-256 desde IndexedDB cuando el proyecto activo es estático
  const activeProjectId = activeProject?.id ?? null;
  const activeProjectKind = activeProject?.sourceKind ?? null;
  const activeVersionAUpdatedAt = activeProject?.versions.A.updatedAt ?? 0;
  const activeVersionBUpdatedAt = activeProject?.versions.B.updatedAt ?? 0;

  useEffect(() => {
    let cancelled = false;
    const current = activeProjectRef.current;

    if (!current || current.sourceKind !== 'static') {
      setBlobsByHash((prev) => (prev.size === 0 ? prev : new Map()));
      return;
    }

    void getProjectBlobsMap(current)
      .then((map) => {
        if (!cancelled) {
          setBlobsByHash((prev) => {
            if (prev.size === map.size) {
              let same = true;
              for (const [key, rec] of map.entries()) {
                const existing = prev.get(key);
                if (!existing || existing.blob !== rec.blob) {
                  same = false;
                  break;
                }
              }
              if (same) {
                return prev;
              }
            }
            return map;
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setApiNotice(
            'No se pudieron cargar los activos binarios locales desde IndexedDB.',
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    activeProjectId,
    activeProjectKind,
    activeVersionAUpdatedAt,
    activeVersionBUpdatedAt,
  ]);

  const handleAcknowledgeRecoveryError = useCallback(async () => {
    setIsStorageBusy(true);
    try {
      await setLastProjectId(null);
      const refreshed = await listProjects();
      setProjects(refreshed);
    } catch {
      // Continuar hacia inicio incluso si la limpieza falla
    } finally {
      setIsStorageBusy(false);
    }
    setRecoveryError(null);
    setScreen('home');
  }, []);

  const handleCreateProject = useCallback(
    async (name: string) => {
      setIsStorageBusy(true);
      setHomeError(null);
      try {
        const created = await createProject(name);
        const refreshed = await listProjects();
        setProjects(refreshed);
        applyProjectToEditor(created);
        setScreen('editor');
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'No se pudo crear el proyecto en IndexedDB.';
        throw new Error(message);
      } finally {
        setIsStorageBusy(false);
      }
    },
    [applyProjectToEditor],
  );

  const handleOpenProject = useCallback(
    async (projectId: string) => {
      setIsStorageBusy(true);
      setHomeError(null);
      try {
        const opened = await openProject(projectId);
        const refreshed = await listProjects();
        setProjects(refreshed);
        if (!opened) {
          setRecoveryError(
            'El proyecto seleccionado ya no existe o no pudo recuperarse.',
          );
          setScreen('recovery-error');
          return;
        }
        applyProjectToEditor(opened);
        setScreen('editor');
      } catch (err) {
        setHomeError(
          err instanceof Error
            ? err.message
            : 'No se pudo abrir el proyecto seleccionado.',
        );
      } finally {
        setIsStorageBusy(false);
      }
    },
    [applyProjectToEditor],
  );

  const handleRenameProject = useCallback(
    async (projectId: string, nextName: string): Promise<VersionBProject> => {
      setIsStorageBusy(true);
      setHomeError(null);
      try {
        const updated = await renameProject(projectId, nextName);
        if (activeProjectRef.current?.id === projectId) {
          activeProjectRef.current = updated;
          setActiveProject(updated);
        }
        const refreshed = await listProjects();
        setProjects(refreshed);
        return updated;
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'No se pudo renombrar el proyecto.';
        throw new Error(message);
      } finally {
        setIsStorageBusy(false);
      }
    },
    [],
  );

  const handleDuplicateProject = useCallback(
    async (projectId: string): Promise<VersionBProject> => {
      setIsStorageBusy(true);
      setHomeError(null);
      try {
        const copy = await duplicateProject(projectId);
        const refreshed = await listProjects();
        setProjects(refreshed);
        return copy;
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'No se pudo duplicar el proyecto.';
        setHomeError(message);
        throw new Error(message);
      } finally {
        setIsStorageBusy(false);
      }
    },
    [],
  );

  const handleDeleteProject = useCallback(async (projectId: string) => {
    setIsStorageBusy(true);
    setHomeError(null);
    try {
      await deleteProject(projectId);
      if (activeProjectRef.current?.id === projectId) {
        activeProjectRef.current = null;
        setActiveProject(null);
      }
      const refreshed = await listProjects();
      setProjects(refreshed);
    } catch (err) {
      setHomeError(
        err instanceof Error
          ? err.message
          : 'No se pudo eliminar el proyecto.',
      );
    } finally {
      setIsStorageBusy(false);
    }
  }, []);

  const handleCreateStaticFromDialog = useCallback(
    async (payload: {
      projectName?: string;
      targetVersion: VersionId;
      imported: StaticImportResult;
    }) => {
      setIsStorageBusy(true);
      setHomeError(null);
      try {
        const created = await createStaticProject({
          name: payload.projectName?.trim() || 'Proyecto estático',
          files: payload.imported.files,
          blobs: payload.imported.blobs,
          entryFile: payload.imported.entryFile,
        });
        const refreshed = await listProjects();
        setProjects(refreshed);
        applyProjectToEditor(created);
        setScreen('editor');
      } finally {
        setIsStorageBusy(false);
      }
    },
    [applyProjectToEditor],
  );

  const handleCreateExternalUrlFromDialog = useCallback(
    async (payload: { projectName?: string; url: string }) => {
      setIsStorageBusy(true);
      setHomeError(null);
      try {
        const created = await createExternalUrlProject(
          payload.projectName?.trim() || 'URL externa',
          payload.url,
        );
        const refreshed = await listProjects();
        setProjects(refreshed);
        applyProjectToEditor(created);
        setScreen('editor');
      } finally {
        setIsStorageBusy(false);
      }
    },
    [applyProjectToEditor],
  );

  const handleImportIntoActiveProject = useCallback(
    async (payload: {
      projectName?: string;
      targetVersion: VersionId;
      imported: StaticImportResult;
    }) => {
      const current = activeProjectRef.current;
      if (!current) {
        return;
      }
      setIsStorageBusy(true);
      try {
        const updated = await importStaticFilesIntoProject({
          project: current,
          targetVersion: payload.targetVersion,
          files: payload.imported.files,
          blobs: payload.imported.blobs,
          entryFile: payload.imported.entryFile,
        });
        activeProjectRef.current = updated;
        setActiveProject(updated);
        setActiveVersion(updated.activeVersion);
        setTargetVersion(updated.activeVersion);
        setCompareMode('single');
        setApiNotice(
          `Archivos importados en Diseño ${payload.targetVersion} (${updated.versions[payload.targetVersion].files.length} archivos).`,
        );
        const refreshed = await listProjects();
        setProjects(refreshed);
      } finally {
        setIsStorageBusy(false);
      }
    },
    [],
  );

  const handleReplaceWithExternalUrlInEditor = useCallback(
    async (payload: { projectName?: string; url: string }) => {
      const current = activeProjectRef.current;
      if (!current) {
        return;
      }
      setIsStorageBusy(true);
      try {
        const updated: VersionBProject = {
          ...current,
          sourceKind: 'external-url',
          externalUrl: payload.url,
          updatedAt: Date.now(),
        };
        const saved = await persistProject(updated);
        activeProjectRef.current = saved;
        setActiveProject(saved);
        setCompareMode('single');
        setApiNotice(
          'URL externa cargada en modo solo visualización (sin edición IA).',
        );
        const refreshed = await listProjects();
        setProjects(refreshed);
      } finally {
        setIsStorageBusy(false);
      }
    },
    [],
  );

  const handleCreateCheckpoint = useCallback(
    async (summary: string) => {
      const current = activeProjectRef.current;
      const targetVer = checkpointsVersion ?? activeVersion;
      if (!current) {
        return;
      }
      setIsStorageBusy(true);
      try {
        const updated = await saveVersionCheckpoint({
          project: current,
          versionId: targetVer,
          summary,
        });
        activeProjectRef.current = updated;
        setActiveProject(updated);
      } finally {
        setIsStorageBusy(false);
      }
    },
    [activeVersion, checkpointsVersion],
  );

  const handleRestoreCheckpoint = useCallback(
    async (checkpointId: string) => {
      const current = activeProjectRef.current;
      const targetVer = checkpointsVersion ?? activeVersion;
      if (!current) {
        return;
      }
      setIsStorageBusy(true);
      try {
        const updated = await restoreVersionCheckpoint({
          project: current,
          versionId: targetVer,
          checkpointId,
        });
        activeProjectRef.current = updated;
        setActiveProject(updated);
        setApiNotice(`Checkpoint restaurado en Diseño ${targetVer}.`);
      } finally {
        setIsStorageBusy(false);
      }
    },
    [activeVersion, checkpointsVersion],
  );

  const handleDuplicateVersion = useCallback(
    async (sourceVersion: VersionId, targetVersion: VersionId) => {
      const current = activeProjectRef.current;
      if (!current) {
        return;
      }
      setIsStorageBusy(true);
      try {
        const updated = await duplicateDesignVersion({
          project: current,
          sourceVersion,
          targetVersion,
        });
        activeProjectRef.current = updated;
        setActiveProject(updated);
        setActiveVersion(updated.activeVersion);
        setTargetVersion(updated.activeVersion);
        setApiNotice(
          `Copia aislada creada en Diseño ${targetVersion} a partir de Diseño ${sourceVersion}.`,
        );
        const refreshed = await listProjects();
        setProjects(refreshed);
      } finally {
        setIsStorageBusy(false);
      }
    },
    [],
  );

  const handleExportZip = useCallback(async () => {
    const current = activeProjectRef.current;
    if (!current || current.sourceKind === 'external-url') {
      return;
    }
    const ver = current.versions[activeVersion];
    if (ver.files.length === 0 && current.sourceKind !== 'sample') {
      setApiNotice(
        `Diseño ${activeVersion} está en blanco y aún no tiene archivos para exportar en ZIP.`,
      );
      return;
    }
    const effectiveVer =
      ver.files.length > 0
        ? ver
        : {
            ...ver,
            files: [createSampleVersionFile(activeVersion)],
            entryFile: 'index.html',
          };

    try {
      const latestBlobs =
        current.sourceKind === 'static' && blobsByHash.size === 0
          ? await getProjectBlobsMap(current)
          : blobsByHash;
      const result = await buildVersionZipArchive({
        projectName: current.name,
        versionId: activeVersion,
        version: effectiveVer,
        blobsByHash: latestBlobs,
      });
      triggerZipBrowserDownload(result.blob, result.filename);
      setToolsOpen(false);
    } catch (err) {
      setApiNotice(
        err instanceof Error
          ? err.message
          : `No se pudo exportar Diseño ${activeVersion} en formato ZIP.`,
      );
    }
  }, [activeVersion, blobsByHash]);

  const handleAuthorizeExternalScript = useCallback(
    async (scriptUrl: string) => {
      const current = activeProjectRef.current;
      if (!current || current.allowedExternalScripts.includes(scriptUrl)) {
        return;
      }
      const updated: VersionBProject = {
        ...current,
        allowedExternalScripts: [...current.allowedExternalScripts, scriptUrl],
        updatedAt: Date.now(),
      };
      try {
        const saved = await persistProject(updated);
        activeProjectRef.current = saved;
        setActiveProject(saved);
        setApiNotice(`Script externo autorizado para este proyecto: ${scriptUrl}`);
      } catch (error) {
        if (!(error instanceof ProjectRevisionConflictError)) {
          setApiNotice(
            'No se pudo guardar la autorización del script externo en IndexedDB.',
          );
        }
      }
    },
    [],
  );

  const handleReturnHome = useCallback(async () => {
    if (document.fullscreenElement) {
      try {
        await document.exitFullscreen();
      } catch {
        // Ignorar error de salida de fullscreen
      }
    }
    activeEditRequestRef.current = false;
    setIsGenerating(false);
    setPendingDiffReview(null);
    setIsDiffModalOpen(false);
    setIsFullscreen(false);
    setIsCleanMode(false);
    setEditorImportOpen(false);
    setCheckpointsVersion(null);
    setDuplicateRequest(null);
    setHomeImportOpen(false);
    setApiNotice(null);
    setHomeError(null);

    try {
      const refreshed = await listProjects();
      setProjects(refreshed);
    } catch {
      // Conservar lista en memoria si falla la lectura
    }
    setScreen('home');
  }, []);

  const handleSelectVersion = useCallback((version: VersionId) => {
    setActiveVersion(version);
    setCompareMode('single');
    const current = activeProjectRef.current;
    if (!current) {
      return;
    }
    const updated: VersionBProject = {
      ...current,
      activeVersion: version,
      updatedAt: Date.now(),
    };
    void persistProject(updated).catch((error) => {
      if (!(error instanceof ProjectRevisionConflictError)) {
        setApiNotice('No se pudo guardar el cambio de diseño en IndexedDB.');
      }
    });
  }, []);

  const handleValidateModels = useCallback(async () => {
    setIsValidatingModels(true);
    try {
      const report = await validateAiModelsAvailability();
      setModelValidation(report);
      const latestStatus = await fetchAiBackendStatus().catch(() => null);
      if (latestStatus) {
        setAiStatus(latestStatus);
      }
    } catch (err) {
      setApiNotice(
        err instanceof Error
          ? err.message
          : 'No se pudo comprobar la disponibilidad de modelos Gemini.',
      );
    } finally {
      setIsValidatingModels(false);
    }
  }, []);

  const appendAssistantMessage = useCallback(
    (
      target: AITargetVersion,
      content: string,
      extra?: {
        boundProjectId?: string | null;
        modelUsed?: string;
        pendingReviewId?: string;
        webSources?: WebSearchSource[];
        webSearchQueries?: string[];
      },
    ) => {
      if (
        extra?.boundProjectId &&
        activeProjectRef.current?.id !== extra.boundProjectId
      ) {
        return;
      }
      const replyTime = new Date().toLocaleTimeString('es-ES', {
        hour: '2-digit',
        minute: '2-digit',
      });
      const assistantMsg: VersionBChatMessage = {
        id: `vb-a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'assistant',
        targetVersion: target,
        timestamp: replyTime,
        content,
        modelUsed: extra?.modelUsed,
        pendingReviewId: extra?.pendingReviewId,
        ...(extra?.webSources && extra.webSources.length > 0
          ? { webSources: extra.webSources }
          : {}),
        ...(extra?.webSearchQueries && extra.webSearchQueries.length > 0
          ? { webSearchQueries: extra.webSearchQueries }
          : {}),
      };
      const nextAfterAssistant = [...messagesRef.current, assistantMsg];
      messagesRef.current = nextAfterAssistant;
      setMessages(nextAfterAssistant);

      const latestProject = activeProjectRef.current;
      if (latestProject) {
        const updatedAfterAssistant: VersionBProject = {
          ...latestProject,
          messages: nextAfterAssistant,
          updatedAt: Date.now(),
        };
        void persistProject(updatedAfterAssistant).catch((error) => {
          if (!(error instanceof ProjectRevisionConflictError)) {
            setApiNotice('No se pudo guardar la respuesta en IndexedDB.');
          }
        });
      }
    },
    [],
  );

  const handleSendMessage = useCallback(
    async (
      content: string,
      target: AITargetVersion,
      bothConfirmed: boolean,
      attachments: PreparedReferenceImage[] = [],
    ) => {
      if (activeEditRequestRef.current) {
        return;
      }

      const time = new Date().toLocaleTimeString('es-ES', {
        hour: '2-digit',
        minute: '2-digit',
      });
      const userMsg: VersionBChatMessage = {
        id: `vb-u-${Date.now()}`,
        role: 'user',
        targetVersion: target,
        timestamp: time,
        content,
        ...(attachments.length > 0
          ? {
              attachments: attachments.map((img) => ({
                id: img.id,
                name: img.name,
                mimeType: img.mimeType,
                dataUrl: img.previewDataUrl,
                sizeBytes: img.sizeBytes,
              })),
            }
          : {}),
      };
      const nextAfterUser = [...messagesRef.current, userMsg];
      messagesRef.current = nextAfterUser;
      setMessages(nextAfterUser);

      const boundProject = activeProjectRef.current;
      const boundProjectId = boundProject?.id ?? null;

      if (boundProject) {
        const updatedAfterUser: VersionBProject = {
          ...boundProject,
          messages: nextAfterUser,
          updatedAt: Date.now(),
        };
        void persistProject(updatedAfterUser).catch((error) => {
          if (!(error instanceof ProjectRevisionConflictError)) {
            setApiNotice('No se pudo guardar el mensaje en IndexedDB.');
          }
        });
      }

      if (!boundProject) {
        appendAssistantMessage(
          target,
          'No hay un proyecto activo cargado para editar.',
        );
        return;
      }

      if (boundProject.sourceKind === 'external-url') {
        appendAssistantMessage(
          target,
          'Las URLs externas están en modo solo visualización y no pueden modificarse desde el chat IA. Importa archivos HTML/CSS/JS para editarlos.',
          { boundProjectId },
        );
        return;
      }

      const targetIds: VersionId[] =
        target === 'both' ? ['A', 'B'] : [target];

      const variantsPayload: AiEditVariantPayload[] = targetIds.map((vId) => {
        const ver = boundProject.versions[vId];
        const rawFiles =
          ver.files.length > 0
            ? ver.files
            : boundProject.sourceKind === 'sample'
              ? [createSampleVersionFile(vId)]
              : [];
        const textFiles = rawFiles
          .filter((f) => f.type !== 'asset')
          .map((f) => ({
            path: f.path,
            type: f.type,
            content: f.content,
          }));
        return {
          versionId: vId,
          entryFile: ver.entryFile || 'index.html',
          files: textFiles,
        };
      });

      activeEditRequestRef.current = true;
      setIsGenerating(true);
      setApiNotice(null);

      try {
        const response = await requestAiDesignEdit({
          requestId: createClientRequestId(),
          instruction: content,
          targetVersion: target,
          bothConfirmed,
          sourceKind: boundProject.sourceKind,
          variants: variantsPayload,
          webSearchEnabled,
          ...(attachments.length > 0
            ? {
                referenceImages: attachments.map((img) => ({
                  name: img.name,
                  mimeType: img.mimeType,
                  data: img.base64Data,
                })),
              }
            : {}),
          conversationHistory: nextAfterUser.slice(-8).map((m) => ({
            role: m.role,
            targetVersion: m.targetVersion,
            content:
              m.attachments && m.attachments.length > 0
                ? `${m.content} [Adjuntó ${m.attachments.length} imagen(es) de referencia]`
                : m.content,
          })),
        });

        setAiStatus((prev) =>
          prev
            ? { ...prev, keyConfigured: true, quota: response.quota }
            : prev,
        );

        const latestProject = activeProjectRef.current;
        if (!latestProject || latestProject.id !== boundProjectId) {
          return;
        }

        // Materializar archivos únicamente si provenían de una muestra legacy sin archivos guardados
        const normalizedProject: VersionBProject =
          latestProject.sourceKind === 'sample'
            ? {
                ...latestProject,
                versions: {
                  A:
                    latestProject.versions.A.files.length > 0
                      ? latestProject.versions.A
                      : {
                          ...latestProject.versions.A,
                          files: [createSampleVersionFile('A')],
                          entryFile: 'index.html',
                        },
                  B:
                    latestProject.versions.B.files.length > 0
                      ? latestProject.versions.B
                      : {
                          ...latestProject.versions.B,
                          files: [createSampleVersionFile('B')],
                          entryFile: 'index.html',
                        },
                },
              }
            : latestProject;

        if (response.patches.length === 0) {
          const notices: string[] = [response.reply];
          if (response.failoverUsed) {
            notices.push(
              `Failover aplicado: ${response.attemptedModels.join(' -> ')}.`,
            );
          }
          if (response.quota.warning80Reached) {
            notices.push(
              `Cuota global diaria al ${response.quota.usagePercent}% (${response.quota.usedTokens.toLocaleString('es-ES')} / 500.000 tokens).`,
            );
          }

          appendAssistantMessage(target, notices.join('\n\n'), {
            boundProjectId,
            modelUsed: response.modelUsed,
            webSources: response.webSources,
            webSearchQueries: response.webSearchQueries,
          });
          return;
        }

        const bundle = prepareValidatedPatchBundle({
          project: normalizedProject,
          patchRequests: response.patches.map((p) => ({
            versionId: p.versionId,
            unifiedDiff: p.unifiedDiff,
            summary: response.summary,
          })),
        });

        const reviewId = `rev-${Date.now()}`;
        const review: PendingDiffReview = {
          id: reviewId,
          baseRevision: normalizedProject.revision ?? 0,
          targetVersion: target,
          instruction: content,
          response,
          bundle,
        };

        setPendingDiffReview(review);
        setIsDiffModalOpen(true);

        const notices: string[] = [response.reply];
        if (response.failoverUsed) {
          notices.push(
            `Failover aplicado: ${response.attemptedModels.join(' -> ')}.`,
          );
        }
        if (bundle.hasAnyDestructiveChanges) {
          notices.push(
            'Alerta: el detector destructivo requiere tu confirmación explícita antes de guardar.',
          );
        }
        if (!bundle.valid) {
          notices.push(
            'Aviso: la validación sobre copia temporal detectó incidencias que debes revisar en el modal.',
          );
        }
        if (response.quota.warning80Reached) {
          notices.push(
            `Cuota global diaria al ${response.quota.usagePercent}% (${response.quota.usedTokens.toLocaleString('es-ES')} / 500.000 tokens).`,
          );
        }

        appendAssistantMessage(target, notices.join('\n\n'), {
          boundProjectId,
          modelUsed: response.modelUsed,
          pendingReviewId: reviewId,
          webSources: response.webSources,
          webSearchQueries: response.webSearchQueries,
        });
      } catch (err) {
        let errorMessage =
          'No se pudo completar la solicitud al backend de Gemini.';
        if (err instanceof AiApiClientError) {
          errorMessage = err.message;
          if (err.quota) {
            const nextQuota = err.quota;
            setAiStatus((prev) =>
              prev ? { ...prev, quota: nextQuota } : prev,
            );
          }
          if (err.code === 'GEMINI_KEY_MISSING') {
            setAiStatus((prev) =>
              prev ? { ...prev, keyConfigured: false } : prev,
            );
          }
        } else if (err instanceof Error) {
          errorMessage = err.message;
        }
        appendAssistantMessage(target, `Error: ${errorMessage}`, {
          boundProjectId,
        });
      } finally {
        activeEditRequestRef.current = false;
        setIsGenerating(false);
      }
    },
    [appendAssistantMessage, webSearchEnabled],
  );

  const handleConfirmApplyDiff = useCallback(
    async (review: PendingDiffReview) => {
      const current = activeProjectRef.current;
      if (!current) {
        throw new Error('No hay proyecto activo para guardar el cambio.');
      }
      if ((current.revision ?? 0) !== review.baseRevision) {
        throw new Error(
          'El proyecto cambió desde que se generó esta propuesta. No se aplicaron los cambios para evitar sobrescribir trabajo más reciente. Recarga el proyecto y genera una nueva propuesta.',
        );
      }
      setIsStorageBusy(true);
      try {
        const normalizedCurrent: VersionBProject =
          current.sourceKind === 'sample'
            ? {
                ...current,
                versions: {
                  A:
                    current.versions.A.files.length > 0
                      ? current.versions.A
                      : {
                          ...current.versions.A,
                          files: [createSampleVersionFile('A')],
                          entryFile: 'index.html',
                        },
                  B:
                    current.versions.B.files.length > 0
                      ? current.versions.B
                      : {
                          ...current.versions.B,
                          files: [createSampleVersionFile('B')],
                          entryFile: 'index.html',
                        },
                },
              }
            : current;

        const committed = buildCommittedProjectFromPreparedPatches({
          project: normalizedCurrent,
          bundle: review.bundle,
        });
        const saved = await persistProject(committed);
        activeProjectRef.current = saved;
        setActiveProject(saved);
        setPendingDiffReview(null);
        setIsDiffModalOpen(false);

        const touchedList = review.bundle.variantPatches
          .flatMap((vp) =>
            vp.patches.map((p) => `Diseño ${vp.versionId}:${p.targetPath}`),
          )
          .join(', ');

        setApiNotice(null);
        appendAssistantMessage(
          review.targetVersion,
          `Cambios aplicados y validados correctamente en ${
            review.targetVersion === 'both'
              ? 'Diseño A y Diseño B'
              : `Diseño ${review.targetVersion}`
          }. Archivos: ${touchedList}. Se guardó un checkpoint independiente (máx. 20 por versión).`,
          {
            boundProjectId: committed.id,
            modelUsed: review.response.modelUsed,
          },
        );
        const refreshed = await listProjects();
        setProjects(refreshed);
      } finally {
        setIsStorageBusy(false);
      }
    },
    [appendAssistantMessage],
  );

  const handleToggleFullscreen = useCallback(async () => {
    setApiNotice(null);
    if (document.fullscreenElement) {
      try {
        await document.exitFullscreen();
        setIsFullscreen(false);
        setIsCleanMode(false);
      } catch {
        setIsFullscreen(false);
        setIsCleanMode(false);
      }
      return;
    }

    const target = rootRef.current ?? document.documentElement;
    if (typeof target.requestFullscreen !== 'function') {
      setIsCleanMode(true);
      setApiNotice(
        'Fullscreen API no está disponible en este entorno; se activó vista ampliada.',
      );
      return;
    }

    try {
      await target.requestFullscreen();
      setIsFullscreen(true);
      setIsCleanMode(true);
    } catch {
      setIsCleanMode(true);
      setApiNotice(
        'El navegador o iframe bloqueó Fullscreen API; se activó vista ampliada.',
      );
    }
  }, []);

  const handleExitExtendedView = useCallback(async () => {
    if (document.fullscreenElement) {
      try {
        await document.exitFullscreen();
      } catch {
        // Fallback debajo si exitFullscreen falla
      }
    }
    setIsFullscreen(false);
    setIsCleanMode(false);
    setApiNotice(null);
  }, []);

  const updateSplitFromClientX = useCallback(
    (clientX: number) => {
      const el = splitRef.current;
      if (!el) {
        return;
      }
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) {
        return;
      }
      const pct = Math.round(((clientX - rect.left) / rect.width) * 100);
      if (layout === 'desktop-fullscreen') {
        setDesktopChatPct(Math.min(Math.max(pct, 22), 45));
      } else if (layout === 'mobile-landscape') {
        setLandscapeChatPct(Math.min(Math.max(pct, 22), 50));
      }
    },
    [layout],
  );

  const handleSplitterDown = (event: PointerEvent<HTMLButtonElement>) => {
    draggingRef.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    updateSplitFromClientX(event.clientX);
  };

  const handleSplitterMove = (event: PointerEvent<HTMLButtonElement>) => {
    if (!draggingRef.current) {
      return;
    }
    updateSplitFromClientX(event.clientX);
  };

  const handleSplitterUp = (event: PointerEvent<HTMLButtonElement>) => {
    draggingRef.current = false;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handleSplitterKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    const step = 2;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      if (layout === 'desktop-fullscreen') {
        setDesktopChatPct((prev) => Math.max(prev - step, 22));
      } else {
        setLandscapeChatPct((prev) => Math.max(prev - step, 22));
      }
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      if (layout === 'desktop-fullscreen') {
        setDesktopChatPct((prev) => Math.min(prev + step, 45));
      } else {
        setLandscapeChatPct((prev) => Math.min(prev + step, 50));
      }
    }
  };

  if (screen === 'loading') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex h-[min(100%,100dvh)] w-full items-center justify-center bg-[#080808] bg-[radial-gradient(#202025_1px,transparent_1px)] [background-size:18px_18px] px-4 text-[#F5F5F5]"
      >
        <div className="flex items-center gap-3 rounded-xl border border-[#242428] bg-[#111113] px-5 py-3.5 text-sm text-[#A1A1AA]">
          <MonitorIcon className="h-4 w-4 text-[#FF3B3B]" />
          <span>Cargando espacio de trabajo...</span>
        </div>
      </div>
    );
  }

  if (screen === 'recovery-error') {
    return (
      <div className="flex h-[min(100%,100dvh)] w-full items-center justify-center bg-[#080808] bg-[radial-gradient(#202025_1px,transparent_1px)] [background-size:18px_18px] px-4 text-[#F5F5F5]">
        <div
          role="alert"
          aria-live="polite"
          className="w-full max-w-md rounded-xl border border-[#242428] bg-[#111113] p-6"
        >
          <div className="flex items-center gap-2.5">
            <AlertTriangleIcon className="h-5 w-5 shrink-0 text-[#FF3B3B]" />
            <h1 className="text-base font-semibold text-[#F5F5F5]">
              No se pudo recuperar el proyecto
            </h1>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-[#A1A1AA]">
            {recoveryError ??
              'El último proyecto utilizado ya no está disponible en este dispositivo.'}
          </p>
          <button
            type="button"
            disabled={isStorageBusy}
            onClick={() => void handleAcknowledgeRecoveryError()}
            className="mt-5 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-[#FF3B3B] bg-[#1C1C20] px-4 text-sm font-medium text-[#F5F5F5] transition-colors hover:bg-[#26262C] disabled:opacity-60"
          >
            <HomeIcon className="h-4 w-4 text-[#FF3B3B]" />
            <span>Volver a la pantalla de inicio</span>
          </button>
        </div>
      </div>
    );
  }

  if (screen === 'home') {
    return (
      <>
        <VersionBHome
          projects={projects}
          isBusy={isStorageBusy}
          errorMessage={homeError}
          onDismissError={() => setHomeError(null)}
          onCreateProject={handleCreateProject}
          onOpenProject={handleOpenProject}
          onRenameProject={handleRenameProject}
          onDuplicateProject={handleDuplicateProject}
          onDeleteProject={handleDeleteProject}
          onOpenImportModal={() => setHomeImportOpen(true)}
        />
        {homeImportOpen && (
          <ImportProjectDialog
            mode="create"
            isBusy={isStorageBusy}
            onClose={() => setHomeImportOpen(false)}
            onSubmitStatic={handleCreateStaticFromDialog}
            onSubmitExternalUrl={handleCreateExternalUrlFromDialog}
          />
        )}
      </>
    );
  }

  const projectName = activeProject?.name ?? 'Proyecto';
  const isExtendedView = isCleanMode || isFullscreen;
  const showChrome = !isExtendedView;
  const isDesktop = layout === 'desktop-fullscreen';
  const isHorizontal = layout !== 'mobile-portrait';
  const activeRatio = isDesktop ? desktopChatPct : landscapeChatPct;
  const effectiveScale = zoomMode === 'fit' ? fitPercent : zoomPercent;

  const showChatPane = showChrome && (!isHorizontal || isChatOpen);
  const showSplitter = showChrome && isHorizontal && isChatOpen;

  return (
    <div
      ref={rootRef}
      className="flex h-[min(100%,100dvh)] min-h-0 w-full max-w-full flex-col overflow-hidden bg-[#080808] text-[#F5F5F5]"
    >
      {/* Barra superior compacta unificada */}
      {showChrome && (
        <header className="flex shrink-0 items-center justify-between gap-2 border-b border-[#242428] bg-[#0B0B0D] px-2.5 py-1.5 sm:px-4">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <button
              type="button"
              onClick={() => void handleReturnHome()}
              aria-label="Volver a la pantalla de inicio"
              className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border border-[#242428] bg-[#141417] px-2.5 text-xs font-medium text-[#A1A1AA] transition-colors hover:border-[#A1A1AA] hover:text-[#F5F5F5]"
            >
              <HomeIcon className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Inicio</span>
            </button>

            <div className="flex min-w-0 flex-1 items-center gap-2">
              <h1 className="min-w-0 truncate text-xs font-semibold tracking-tight text-[#F5F5F5] sm:text-sm">
                {projectName}
              </h1>
              <span className="tabular-nums shrink-0 rounded border border-[#242428] bg-[#141417] px-1.5 py-0.5 text-[11px] font-medium text-[#A1A1AA]">
                {viewportWidth} px · {effectiveScale}%
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {isHorizontal && (
              <button
                type="button"
                onClick={() => setIsChatOpen((prev) => !prev)}
                aria-pressed={isChatOpen}
                aria-label={isChatOpen ? 'Ocultar chat' : 'Mostrar chat'}
                className={`inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-xs font-medium transition-colors ${
                  !isChatOpen
                    ? 'border-[#FF3B3B] bg-[#1C1C20] text-[#F5F5F5]'
                    : 'border-[#242428] bg-[#141417] text-[#A1A1AA] hover:border-[#A1A1AA] hover:text-[#F5F5F5]'
                }`}
              >
                <PanelLeftIcon className="h-3.5 w-3.5" />
                <span className="hidden md:inline">
                  {isChatOpen ? 'Ocultar chat' : 'Mostrar chat'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setToolsOpen((prev) => !prev)}
              aria-expanded={toolsOpen}
              aria-controls="version-b-secondary-tools"
              aria-label={
                toolsOpen ? 'Ocultar herramientas' : 'Mostrar herramientas'
              }
              className={`inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-xs font-medium transition-colors ${
                toolsOpen
                  ? 'border-[#FF3B3B] bg-[#1C1C20] text-[#F5F5F5]'
                  : 'border-[#242428] bg-[#141417] text-[#F5F5F5] hover:border-[#A1A1AA]'
              }`}
            >
              <SlidersIcon className="h-3.5 w-3.5" />
              <span>Herramientas</span>
            </button>

            <button
              type="button"
              onClick={handleToggleFullscreen}
              aria-label="Activar pantalla completa de la vista previa"
              className="inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#242428] bg-[#141417] px-2.5 text-xs font-medium text-[#F5F5F5] transition-colors hover:border-[#FF3B3B]"
            >
              <MaximizeIcon className="h-3.5 w-3.5 text-[#FF3B3B]" />
              <span className="hidden sm:inline">Pantalla completa</span>
            </button>
          </div>
        </header>
      )}

      {/* Panel agrupado y ocultable de controles secundarios */}
      {showChrome && toolsOpen && (
        <div
          id="version-b-secondary-tools"
          className="min-w-0 shrink-0 overflow-hidden"
        >
          <VersionBToolbar
            viewportWidth={viewportWidth}
            zoomMode={zoomMode}
            zoomPercent={zoomPercent}
            fitPercent={fitPercent}
            activeVersion={activeVersion}
            compareMode={compareMode}
            allowSplitCompare={
              isDesktop && activeProject?.sourceKind !== 'external-url'
            }
            allowDuplicate={activeProject?.sourceKind !== 'external-url'}
            allowExport={
              activeProject?.sourceKind !== 'external-url' &&
              (activeProject?.sourceKind === 'sample' ||
                (activeProject?.versions[activeVersion].files.length ?? 0) > 0)
            }
            compact={!isDesktop}
            hideFullscreenControls
            checkpointsCount={
              activeProject?.versions[activeVersion].checkpoints.length
            }
            projectSizeLabel={
              activeProject && activeProject.totalSizeBytes > 0
                ? formatBytes(activeProject.totalSizeBytes)
                : undefined
            }
            onSelectViewport={setViewportWidth}
            onSelectFit={() => setZoomMode('fit')}
            onSelectZoomPercent={(lvl) => {
              setZoomMode('manual');
              setZoomPercent(lvl);
            }}
            onSelectVersion={handleSelectVersion}
            onToggleCompare={() =>
              setCompareMode((prev) => (prev === 'split' ? 'single' : 'split'))
            }
            onToggleCleanMode={() => setIsCleanMode(true)}
            onToggleFullscreen={handleToggleFullscreen}
            onOpenImport={() => {
              setToolsOpen(false);
              setEditorImportOpen(true);
            }}
            onExportZip={() => void handleExportZip()}
            onOpenCheckpoints={() => {
              setToolsOpen(false);
              setCheckpointsVersion(activeVersion);
            }}
            onRequestDuplicate={(src, dst) => {
              setToolsOpen(false);
              setDuplicateRequest({ source: src, target: dst });
            }}
          />
        </div>
      )}

      {/* Control discreto en pantalla completa (solo vista previa + salir) */}
      {isExtendedView && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#1E1E22] bg-[#080808] px-3 py-1">
          <span className="truncate text-xs text-[#A1A1AA]">
            {projectName} ·{' '}
            <span className="tabular-nums">
              {viewportWidth} px · {effectiveScale}% · {scrollPercent}%
            </span>
          </span>

          <button
            type="button"
            onClick={handleExitExtendedView}
            aria-label="Salir de pantalla completa"
            className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg border border-[#2A2A2E] bg-[#141417] px-2.5 text-xs font-medium text-[#F5F5F5] transition-colors hover:border-[#FF3B3B]"
          >
            <MinimizeIcon className="h-3.5 w-3.5 text-[#FF3B3B]" />
            <span>Salir</span>
          </button>
        </div>
      )}

      {revisionConflict && (
        <section role="alertdialog" aria-modal="true" aria-labelledby="revision-conflict-title" className="flex shrink-0 flex-col gap-2 border-b border-amber-500/40 bg-[#211A10] px-4 py-3 text-sm text-[#FDE68A]">
          <h2 id="revision-conflict-title" className="font-semibold">Conflicto de versiones</h2>
          <p>Este proyecto fue modificado en otra sesión. Tus cambios locales siguen disponibles.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={handleReloadLatestProject} className="min-h-9 rounded-md border border-[#8B6B35] px-3 font-medium hover:bg-[#352817]">Recargar versión guardada</button>
            <button type="button" onClick={() => void handleOverwriteLatestProject()} className="min-h-9 rounded-md bg-amber-500 px-3 font-semibold text-black hover:bg-amber-400">Sobrescribir versión guardada</button>
          </div>
        </section>
      )}

      {apiNotice && (
        <div
          role="status"
          aria-live="polite"
          className="flex shrink-0 items-center justify-between gap-2 border-b border-[#242428] bg-[#141417] px-3 py-1 text-xs text-[#A1A1AA]"
        >
          <span>{apiNotice}</span>
          <button
            type="button"
            onClick={() => setApiNotice(null)}
            className="min-h-[30px] px-2 text-xs text-[#F5F5F5] hover:underline"
          >
            Cerrar
          </button>
        </div>
      )}

      {showChrome &&
        activeProject &&
        activeProject.totalSizeBytes >= STORAGE_WARNING_BYTES && (
          <div
            role="status"
            aria-live="polite"
            className="flex shrink-0 items-center gap-2 border-b border-[#F59E0B]/40 bg-[#17130E] px-3 py-1 text-xs text-[#FDE68A]"
          >
            <AlertTriangleIcon className="h-3.5 w-3.5 shrink-0 text-[#F59E0B]" />
            <span>
              Advertencia de almacenamiento: el proyecto usa{' '}
              {formatBytes(activeProject.totalSizeBytes)} de 50 MB permitidos en
              IndexedDB.
            </span>
          </div>
        )}

      {/* Área de trabajo persistente única: evita desmontar vista previa o chat al rotar o ampliar */}
      <div
        ref={splitRef}
        style={
          showChrome && isHorizontal
            ? {
                gridTemplateColumns: isChatOpen
                  ? `minmax(${isDesktop ? 240 : 170}px, ${activeRatio}%) 8px minmax(0, 1fr)`
                  : 'minmax(0, 1fr)',
              }
            : undefined
        }
        className={`grid min-h-0 min-w-0 flex-1 overflow-hidden ${
          !showChrome
            ? 'grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)]'
            : !isHorizontal
              ? 'grid-cols-[minmax(0,1fr)] grid-rows-[minmax(200px,46%)_minmax(0,1fr)]'
              : 'grid-rows-[minmax(0,1fr)]'
        }`}
      >
        {/* Hijo 0: Chat IA (orden 2 abajo en vertical, orden 1 izquierda 30% en horizontal, oculto por CSS en pantalla completa) */}
        <div
          aria-hidden={!showChatPane}
          className={
            !showChatPane
              ? 'hidden'
              : isHorizontal
                ? 'order-1 flex min-h-0 min-w-0 flex-col overflow-hidden border-r border-[#242428]'
                : 'order-2 flex min-h-0 min-w-0 flex-col overflow-hidden border-t border-[#242428]'
          }
        >
          <VersionBChat
            messages={messages}
            targetVersion={targetVersion}
            webSearchEnabled={webSearchEnabled}
            isGenerating={isGenerating}
            isExternalReadOnly={activeProject?.sourceKind === 'external-url'}
            draft={chatDraft}
            compact={!isDesktop}
            aiStatus={aiStatus}
            modelValidation={modelValidation}
            isValidatingModels={isValidatingModels}
            hasPendingDiffReview={Boolean(pendingDiffReview)}
            pendingDiffId={pendingDiffReview?.id ?? null}
            onChangeDraft={setChatDraft}
            onChangeTargetVersion={setTargetVersion}
            onToggleWebSearch={() => setWebSearchEnabled((prev) => !prev)}
            onSendMessage={(text, tgt, confirmedBoth, attachments) =>
              void handleSendMessage(text, tgt, confirmedBoth, attachments)
            }
            onValidateModels={() => void handleValidateModels()}
            onDismissModelValidation={() => setModelValidation(null)}
            onReopenPendingDiff={() => setIsDiffModalOpen(true)}
            onHideChat={isHorizontal ? () => setIsChatOpen(false) : undefined}
          />
        </div>

        {/* Hijo 1: Separador horizontal redimensionable */}
        <button
          type="button"
          role="separator"
          aria-orientation="vertical"
          aria-hidden={!showSplitter}
          tabIndex={showSplitter ? 0 : -1}
          aria-label={`Separador ajustable entre chat y vista previa (${activeRatio}% actual)`}
          aria-valuemin={22}
          aria-valuemax={isDesktop ? 45 : 50}
          aria-valuenow={activeRatio}
          onPointerDown={handleSplitterDown}
          onPointerMove={handleSplitterMove}
          onPointerUp={handleSplitterUp}
          onPointerCancel={handleSplitterUp}
          onKeyDown={handleSplitterKey}
          className={
            showSplitter
              ? 'order-2 group flex h-full w-full cursor-col-resize items-center justify-center bg-[#0B0B0D] hover:bg-[#1C1C20]'
              : 'hidden'
          }
        >
          <span className="h-8 w-0.5 rounded-full bg-[#323238] group-hover:bg-[#FF3B3B]" />
        </button>

        {/* Hijo 2: Vista previa persistente (orden 1 arriba en vertical, orden 3 derecha 70% en horizontal, 100% centrada en pantalla completa) */}
        <main
          className={
            !showChrome
              ? 'flex min-h-0 min-w-0 flex-col overflow-hidden'
              : isHorizontal
                ? 'order-3 flex min-h-0 min-w-0 flex-col overflow-hidden'
                : 'order-1 flex min-h-0 min-w-0 flex-col overflow-hidden'
          }
        >
          <DesktopBrowserPreview
            key={activeProject?.id ?? 'editor-preview'}
            project={activeProject}
            blobsByHash={blobsByHash}
            viewportWidth={viewportWidth}
            zoomMode={zoomMode}
            zoomPercent={zoomPercent}
            activeVersion={activeVersion}
            compareMode={isDesktop ? compareMode : 'single'}
            isMobilePortrait={showChrome && layout === 'mobile-portrait'}
            compactHeader={!isDesktop}
            centeredFrame={!showChrome || (isHorizontal && !isChatOpen)}
            fitHeroVertically={layout === 'mobile-landscape'}
            showCompactVersionTabs={!isDesktop && showChrome}
            onFitScaleComputed={setFitPercent}
            onScrollPercentChange={setScrollPercent}
            onAuthorizeExternalScript={(url) =>
              void handleAuthorizeExternalScript(url)
            }
            onSelectVersion={handleSelectVersion}
            onOpenCheckpointsForVersion={(v) => setCheckpointsVersion(v)}
            onRequestDuplicate={(src, dst) =>
              setDuplicateRequest({ source: src, target: dst })
            }
            onOpenImport={() => setEditorImportOpen(true)}
          />
        </main>
      </div>

      {editorImportOpen && (
        <ImportProjectDialog
          mode="replace-in-editor"
          activeVersion={activeVersion}
          currentProjectBytes={activeProject?.totalSizeBytes ?? 0}
          isBusy={isStorageBusy}
          onClose={() => setEditorImportOpen(false)}
          onSubmitStatic={handleImportIntoActiveProject}
          onSubmitExternalUrl={handleReplaceWithExternalUrlInEditor}
        />
      )}

      {checkpointsVersion && activeProject && (
        <CheckpointsDialog
          versionId={checkpointsVersion}
          checkpoints={activeProject.versions[checkpointsVersion].checkpoints}
          canCreateCheckpoint={
            activeProject.sourceKind !== 'external-url' &&
            activeProject.versions[checkpointsVersion].files.length > 0
          }
          isBusy={isStorageBusy}
          onClose={() => setCheckpointsVersion(null)}
          onCreateCheckpoint={handleCreateCheckpoint}
          onRestoreCheckpoint={handleRestoreCheckpoint}
        />
      )}

      {duplicateRequest && activeProject && (
        <DuplicateVersionDialog
          sourceSummary={getVersionSummary(
            activeProject,
            duplicateRequest.source,
          )}
          targetSummary={getVersionSummary(
            activeProject,
            duplicateRequest.target,
          )}
          isBusy={isStorageBusy}
          onClose={() => setDuplicateRequest(null)}
          onConfirm={handleDuplicateVersion}
        />
      )}

      {pendingDiffReview && (isDiffModalOpen || !pendingDiffReview.bundle.valid) && (
        <DiffReviewDialog
          review={pendingDiffReview}
          isBusy={isStorageBusy}
          onDiscard={() => {
            setPendingDiffReview(null);
            setIsDiffModalOpen(false);
          }}
          onCloseWithoutDiscard={() => setIsDiffModalOpen(false)}
          onConfirmApply={handleConfirmApplyDiff}
          onRegeneratePatch={(failedReview) => {
            setPendingDiffReview(null);
            setIsDiffModalOpen(false);
            void handleSendMessage(
              failedReview.instruction,
              failedReview.targetVersion,
              failedReview.targetVersion === 'both',
              [],
            );
          }}
        />
      )}
    </div>
  );
}


export function VersionBApp() {
  const [authState, setAuthState] = useState<'checking' | 'login' | 'authenticated'>('checking');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/auth/session', {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    })
      .then(async (response) => {
        if (!response.ok) throw new Error('No se pudo comprobar la sesión.');
        return response.json() as Promise<{ authenticated: boolean; csrfToken: string | null }>;
      })
      .then((session) => {
        if (!active) return;
        if (session.authenticated && session.csrfToken) {
          setAiAuthCsrfToken(session.csrfToken);
          setAuthState('authenticated');
        } else {
          setAuthState('login');
        }
      })
      .catch(() => {
        if (active) {
          setAuthError('No se pudo conectar con el servidor. Recarga la página e inténtalo de nuevo.');
          setAuthState('login');
        }
      });
    return () => { active = false; };
  }, []);

  const handleLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!password || isSubmitting) return;
    setIsSubmitting(true);
    setAuthError(null);
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ password }),
      });
      const result = await response.json() as { authenticated?: boolean; csrfToken?: string; error?: string };
      if (!response.ok || !result.authenticated || !result.csrfToken) {
        throw new Error(result.error || 'No se pudo iniciar sesión.');
      }
      setAiAuthCsrfToken(result.csrfToken);
      setPassword('');
      setAuthState('authenticated');
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Error de autenticación.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLogout = async () => {
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    setAuthError(null);
    try {
      await logoutAiAccess();
      setAuthState('login');
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'No se pudo cerrar la sesión.');
    } finally {
      setIsLoggingOut(false);
    }
  };

  if (authState === 'checking') {
    return <main className="flex min-h-screen items-center justify-center bg-[#080808] text-[#F5F5F5]" aria-live="polite">Comprobando acceso seguro…</main>;
  }

  if (authState === 'login') {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#080808] px-4 text-[#F5F5F5]">
        <form onSubmit={handleLogin} className="w-full max-w-sm rounded-2xl border border-[#29292F] bg-[#111114] p-6 shadow-2xl">
          <h1 className="text-xl font-semibold">Desktop Preview Studio</h1>
          <p className="mt-2 text-sm text-[#A1A1AA]">Introduce la contraseña privada para continuar.</p>
          <label htmlFor="dps-access-password" className="mt-6 block text-sm font-medium">Contraseña de acceso</label>
          <input
            id="dps-access-password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="mt-2 min-h-11 w-full rounded-lg border border-[#3A3A42] bg-[#09090B] px-3 text-sm outline-none focus:border-[#FF3B3B] focus:ring-2 focus:ring-[#FF3B3B]/30"
          />
          {authError && <p role="alert" className="mt-3 text-sm text-red-400">{authError}</p>}
          <button type="submit" disabled={isSubmitting || !password} className="mt-5 min-h-11 w-full rounded-lg bg-[#FF3B3B] px-4 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50">
            {isSubmitting ? 'Verificando…' : 'Entrar'}
          </button>
        </form>
      </main>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => void handleLogout()}
        disabled={isLoggingOut}
        className="fixed right-3 top-3 z-[10000] rounded-lg border border-[#3A3A42] bg-[#111114] px-3 py-2 text-xs font-medium text-[#F5F5F5] shadow-lg hover:bg-[#222228] disabled:opacity-50"
        aria-label="Cerrar sesión"
      >
        {isLoggingOut ? 'Cerrando…' : 'Cerrar sesión'}
      </button>
      {authError && (
        <p role="alert" className="fixed right-3 top-14 z-[10000] max-w-xs rounded-lg bg-[#3A1515] px-3 py-2 text-xs text-red-200">
          {authError}
        </p>
      )}
      <VersionBAppContent />
    </>
  );
}
