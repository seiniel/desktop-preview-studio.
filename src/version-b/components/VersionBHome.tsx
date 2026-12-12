import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import type { VersionBProject } from '../types';
import {
  CopyIcon,
  FolderOpenIcon,
  MonitorIcon,
  PencilIcon,
  PlusIcon,
  TrashIcon,
  XIcon,
} from './VersionBIcons';

interface VersionBHomeProps {
  projects: VersionBProject[];
  isBusy: boolean;
  errorMessage: string | null;
  onDismissError: () => void;
  onCreateProject: (name: string) => Promise<void>;
  onOpenProject: (projectId: string) => Promise<void>;
  onRenameProject: (
    projectId: string,
    nextName: string,
  ) => Promise<VersionBProject>;
  onDuplicateProject: (projectId: string) => Promise<VersionBProject>;
  onDeleteProject: (projectId: string) => Promise<void>;
  onOpenImportModal: () => void;
}

const MAX_PROJECT_NAME_LENGTH = 80;
const CONTROL_CHARS_REGEX = /[\u0000-\u001F\u007F]/;

function validateHomeProjectName(rawName: string): string | null {
  const trimmed = rawName.trim();
  if (!trimmed) {
    return 'Escribe un nombre para el proyecto.';
  }
  if (CONTROL_CHARS_REGEX.test(trimmed)) {
    return 'El nombre contiene caracteres de control o saltos de línea no permitidos.';
  }
  if (trimmed.length > MAX_PROJECT_NAME_LENGTH) {
    return `El nombre no puede superar los ${MAX_PROJECT_NAME_LENGTH} caracteres.`;
  }
  return null;
}

function formatLastAccess(timestamp: number): string {
  try {
    return new Intl.DateTimeFormat('es-ES', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(timestamp));
  } catch {
    return '';
  }
}

function formatSourceKind(project: VersionBProject): string {
  if (project.sourceKind === 'blank') {
    return 'En blanco';
  }
  if (project.sourceKind === 'static') {
    return 'HTML/CSS/JS';
  }
  if (project.sourceKind === 'external-url') {
    return 'URL externa';
  }
  return `Diseño ${project.activeVersion}`;
}

export function VersionBHome({
  projects,
  isBusy,
  errorMessage,
  onDismissError,
  onCreateProject,
  onOpenProject,
  onRenameProject,
  onDuplicateProject,
  onDeleteProject,
  onOpenImportModal,
}: VersionBHomeProps) {
  const [createOpen, setCreateOpen] = useState<boolean>(false);
  const [openPickerOpen, setOpenPickerOpen] = useState<boolean>(false);
  const [newProjectName, setNewProjectName] = useState<string>('');
  const [formError, setFormError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [renameTarget, setRenameTarget] = useState<VersionBProject | null>(
    null,
  );
  const [renameValue, setRenameValue] = useState<string>('');
  const [renameError, setRenameError] = useState<string | null>(null);
  const [isRenaming, setIsRenaming] = useState<boolean>(false);

  const [duplicatingId, setDuplicatingId] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<{
    message: string;
    openProjectId?: string;
  } | null>(null);

  const createInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (createOpen) {
      createInputRef.current?.focus();
    }
  }, [createOpen]);

  useEffect(() => {
    if (openPickerOpen && !renameTarget) {
      searchInputRef.current?.focus();
    }
  }, [openPickerOpen, renameTarget]);

  useEffect(() => {
    if (renameTarget) {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    }
  }, [renameTarget]);

  const anyBusy = isBusy || isRenaming || duplicatingId !== null;

  const handleOpenCreateModal = () => {
    setFormError(null);
    setNewProjectName('');
    setCreateOpen(true);
  };

  const handleCloseCreateModal = () => {
    if (anyBusy) {
      return;
    }
    setCreateOpen(false);
    setFormError(null);
  };

  const handleSubmitCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const validationError = validateHomeProjectName(newProjectName);
    if (validationError) {
      setFormError(validationError);
      createInputRef.current?.focus();
      return;
    }
    setFormError(null);
    try {
      await onCreateProject(newProjectName.trim());
      setCreateOpen(false);
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : 'No se pudo crear el proyecto en IndexedDB.',
      );
      createInputRef.current?.focus();
    }
  };

  const handleOpenRenameModal = (project: VersionBProject) => {
    setRenameError(null);
    setConfirmDeleteId(null);
    setRenameValue(project.name);
    setRenameTarget(project);
  };

  const handleCloseRenameModal = () => {
    if (isRenaming || isBusy) {
      return;
    }
    setRenameTarget(null);
    setRenameError(null);
  };

  const handleSubmitRename = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!renameTarget || isRenaming) {
      return;
    }
    const validationError = validateHomeProjectName(renameValue);
    if (validationError) {
      setRenameError(validationError);
      renameInputRef.current?.focus();
      return;
    }
    setRenameError(null);
    setIsRenaming(true);
    try {
      const updated = await onRenameProject(
        renameTarget.id,
        renameValue.trim(),
      );
      setRenameTarget(null);
      setStatusNotice({
        message: `Proyecto renombrado a «${updated.name}».`,
      });
    } catch (err) {
      setRenameError(
        err instanceof Error
          ? err.message
          : 'No se pudo renombrar el proyecto.',
      );
      renameInputRef.current?.focus();
    } finally {
      setIsRenaming(false);
    }
  };

  const handleDuplicate = async (project: VersionBProject) => {
    if (anyBusy) {
      return;
    }
    setConfirmDeleteId(null);
    setDuplicatingId(project.id);
    try {
      const copy = await onDuplicateProject(project.id);
      setStatusNotice({
        message: `Proyecto duplicado como «${copy.name}».`,
        openProjectId: copy.id,
      });
    } catch {
      // El error queda comunicado en errorMessage por el contenedor superior
    } finally {
      setDuplicatingId(null);
    }
  };

  const handleModalKeyDown = (
    event: KeyboardEvent<HTMLDivElement>,
    onClose: () => void,
  ) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();
    }
  };

  const recentProjects = projects.slice(0, 5);
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredProjects = normalizedQuery
    ? projects.filter((p) => p.name.toLowerCase().includes(normalizedQuery))
    : projects;

  const renderProjectRow = (project: VersionBProject, compactSpacing: boolean) => {
    const confirmingDelete = confirmDeleteId === project.id;
    const isThisDuplicating = duplicatingId === project.id;

    return (
      <li
        key={project.id}
        className={`flex flex-wrap items-center justify-between gap-2 ${
          compactSpacing
            ? 'rounded-lg border border-[#242428] bg-[#0B0B0D] px-3 py-2'
            : 'px-4 py-2.5 transition-colors hover:bg-[#141417]'
        }`}
      >
        <button
          type="button"
          disabled={anyBusy}
          onClick={() => {
            setOpenPickerOpen(false);
            void onOpenProject(project.id);
          }}
          aria-label={`Abrir proyecto ${project.name}`}
          className="min-h-[44px] min-w-[140px] flex-1 rounded-md px-1 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF3B3B] disabled:opacity-60"
        >
          <div className="truncate text-sm font-medium text-[#F5F5F5]">
            {project.name}
          </div>
          <div className="tabular-nums mt-0.5 text-xs text-[#A1A1AA]">
            {formatSourceKind(project)} · {formatLastAccess(project.lastOpenedAt)}
          </div>
        </button>

        {confirmingDelete ? (
          <div
            role="group"
            aria-label={`Confirmar eliminación de ${project.name}`}
            className="flex shrink-0 items-center gap-1.5"
          >
            <button
              type="button"
              disabled={anyBusy}
              onClick={() => {
                setConfirmDeleteId(null);
                void onDeleteProject(project.id);
              }}
              className="min-h-[44px] rounded-md border border-[#EF4444] bg-[#251517] px-3 text-xs font-medium text-[#F5F5F5] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF3B3B] sm:min-h-[36px]"
            >
              Confirmar
            </button>
            <button
              type="button"
              disabled={anyBusy}
              onClick={() => setConfirmDeleteId(null)}
              className="min-h-[44px] rounded-md border border-[#242428] bg-[#141417] px-2.5 text-xs text-[#A1A1AA] hover:text-[#F5F5F5] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF3B3B] sm:min-h-[36px]"
            >
              No
            </button>
          </div>
        ) : (
          <div
            role="group"
            aria-label={`Acciones para ${project.name}`}
            className="flex shrink-0 items-center gap-1"
          >
            <button
              type="button"
              disabled={anyBusy}
              onClick={() => handleOpenRenameModal(project)}
              aria-label={`Renombrar proyecto ${project.name}`}
              title="Renombrar proyecto"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-transparent text-[#A1A1AA] transition-colors hover:border-[#242428] hover:bg-[#17171B] hover:text-[#F5F5F5] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF3B3B] disabled:opacity-50 sm:min-h-[36px] sm:min-w-[36px]"
            >
              <PencilIcon className="h-4 w-4" />
            </button>

            <button
              type="button"
              disabled={anyBusy}
              aria-busy={isThisDuplicating}
              onClick={() => void handleDuplicate(project)}
              aria-label={
                isThisDuplicating
                  ? `Duplicando proyecto ${project.name}`
                  : `Duplicar proyecto ${project.name}`
              }
              title="Duplicar proyecto"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-transparent text-[#A1A1AA] transition-colors hover:border-[#242428] hover:bg-[#17171B] hover:text-[#F5F5F5] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF3B3B] disabled:opacity-50 sm:min-h-[36px] sm:min-w-[36px]"
            >
              <CopyIcon
                className={`h-4 w-4 ${isThisDuplicating ? 'text-[#FF3B3B]' : ''}`}
              />
            </button>

            <button
              type="button"
              disabled={anyBusy}
              onClick={() => setConfirmDeleteId(project.id)}
              aria-label={`Eliminar proyecto ${project.name}`}
              title="Eliminar proyecto"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-transparent text-[#A1A1AA] transition-colors hover:border-[#242428] hover:bg-[#17171B] hover:text-[#F5F5F5] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF3B3B] disabled:opacity-50 sm:min-h-[36px] sm:min-w-[36px]"
            >
              <TrashIcon className="h-4 w-4" />
            </button>
          </div>
        )}
      </li>
    );
  };

  return (
    <div className="flex h-[min(100%,100dvh)] min-h-0 w-full flex-col overflow-y-auto bg-[#080808] bg-[radial-gradient(#202025_1px,transparent_1px)] [background-size:18px_18px] text-[#F5F5F5]">
      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center px-5 py-10 sm:px-8">
        {/* Identidad minimalista */}
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#242428] bg-[#111113]">
            <MonitorIcon className="h-5 w-5 text-[#FF3B3B]" />
          </span>
          <span className="text-sm font-semibold tracking-tight text-[#F5F5F5] sm:text-base">
            Desktop Preview Studio
          </span>
        </div>

        {/* Mensaje principal */}
        <h1 className="mt-6 text-3xl font-semibold tracking-tight text-[#F5F5F5] sm:text-4xl">
          Diseña. Previsualiza. Mejora.
        </h1>

        {errorMessage && (
          <div
            role="alert"
            aria-live="assertive"
            className="mt-6 flex items-start justify-between gap-3 rounded-xl border border-[#EF4444]/60 bg-[#181214] px-4 py-3 text-xs text-[#F5F5F5] sm:text-sm"
          >
            <span>{errorMessage}</span>
            <button
              type="button"
              onClick={onDismissError}
              aria-label="Cerrar aviso de error"
              className="inline-flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-md text-[#A1A1AA] hover:text-[#F5F5F5]"
            >
              <XIcon className="h-4 w-4" />
            </button>
          </div>
        )}

        {(duplicatingId !== null || statusNotice) && (
          <div
            role="status"
            aria-live="polite"
            className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#242428] bg-[#111113] px-4 py-2.5 text-xs text-[#F5F5F5] sm:text-sm"
          >
            <span>
              {duplicatingId !== null
                ? 'Duplicando proyecto y actualizando referencias en IndexedDB...'
                : statusNotice?.message}
            </span>
            {duplicatingId === null && statusNotice && (
              <div className="flex items-center gap-2">
                {statusNotice.openProjectId && (
                  <button
                    type="button"
                    disabled={anyBusy}
                    onClick={() => {
                      const targetId = statusNotice.openProjectId;
                      setStatusNotice(null);
                      if (targetId) {
                        void onOpenProject(targetId);
                      }
                    }}
                    className="min-h-[36px] rounded-lg border border-[#FF3B3B] bg-[#1C1C20] px-3 text-xs font-medium text-[#F5F5F5] hover:bg-[#26262C]"
                  >
                    Abrir copia
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setStatusNotice(null)}
                  aria-label="Cerrar notificación"
                  className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md text-[#A1A1AA] hover:text-[#F5F5F5]"
                >
                  <XIcon className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* Acciones principales */}
        <div className="mt-8 flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={anyBusy}
            onClick={handleOpenCreateModal}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#FF3B3B] bg-[#1C1C20] px-4 text-sm font-medium text-[#F5F5F5] transition-colors hover:bg-[#26262C] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF3B3B] disabled:opacity-60"
          >
            <PlusIcon className="h-4 w-4 text-[#FF3B3B]" />
            <span>Crear nuevo proyecto</span>
          </button>

          <button
            type="button"
            disabled={anyBusy}
            onClick={() => {
              setSearchQuery('');
              setConfirmDeleteId(null);
              setOpenPickerOpen(true);
            }}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#242428] bg-[#111113] px-4 text-sm font-medium text-[#F5F5F5] transition-colors hover:border-[#A1A1AA] hover:bg-[#17171B] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF3B3B] disabled:opacity-60"
          >
            <FolderOpenIcon className="h-4 w-4 text-[#A1A1AA]" />
            <span>Abrir proyecto</span>
          </button>
        </div>

        {/* Sección de proyectos recientes */}
        <section
          aria-labelledby="recent-projects-heading"
          className="mt-10 border-t border-[#242428] pt-6"
        >
          <h2
            id="recent-projects-heading"
            className="text-xs font-medium uppercase tracking-wider text-[#A1A1AA]"
          >
            Proyectos recientes
          </h2>

          {recentProjects.length === 0 ? (
            <p className="mt-4 rounded-xl border border-[#242428] bg-[#0B0B0D] px-4 py-4 text-sm text-[#A1A1AA]">
              No hay proyectos recientes todavía. Crea uno nuevo para comenzar.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-[#242428] overflow-hidden rounded-xl border border-[#242428] bg-[#0B0B0D]">
              {recentProjects.map((project) => renderProjectRow(project, false))}
            </ul>
          )}
        </section>
      </main>

      {/* Modal: Crear nuevo proyecto (en blanco) */}
      {createOpen && (
        <div
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              handleCloseCreateModal();
            }
          }}
          onKeyDown={(event) =>
            handleModalKeyDown(event, handleCloseCreateModal)
          }
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#000000]/75 p-4"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-project-title"
            className="w-full max-w-md rounded-xl border border-[#242428] bg-[#111113] p-5 text-[#F5F5F5]"
          >
            <div className="flex items-center justify-between gap-2">
              <h2
                id="create-project-title"
                className="text-base font-semibold text-[#F5F5F5]"
              >
                Crear nuevo proyecto
              </h2>
              <button
                type="button"
                disabled={anyBusy}
                onClick={handleCloseCreateModal}
                aria-label="Cerrar diálogo de creación"
                className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-[#A1A1AA] hover:text-[#F5F5F5]"
              >
                <XIcon className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitCreate} className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor="new-project-name"
                  className="block text-xs font-medium text-[#A1A1AA]"
                >
                  Nombre del proyecto
                </label>
                <input
                  ref={createInputRef}
                  id="new-project-name"
                  type="text"
                  maxLength={MAX_PROJECT_NAME_LENGTH}
                  value={newProjectName}
                  onChange={(event) => {
                    setNewProjectName(event.target.value);
                    if (formError) {
                      setFormError(null);
                    }
                  }}
                  placeholder="Ej. Landing Estudio Norte"
                  className="mt-1.5 min-h-[44px] w-full rounded-lg border border-[#242428] bg-[#08080A] px-3 text-sm text-[#F5F5F5] placeholder:text-[#A1A1AA]"
                />
                <p className="mt-1.5 text-xs text-[#A1A1AA]">
                  El proyecto se creará completamente en blanco (Diseño A y
                  Diseño B vacíos, sin contenido de muestra).
                </p>
              </div>

              {formError && (
                <p role="alert" className="text-xs text-[#FCA5A5]">
                  {formError}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#242428] pt-3">
                <button
                  type="button"
                  disabled={anyBusy}
                  onClick={() => {
                    setCreateOpen(false);
                    onOpenImportModal();
                  }}
                  className="min-h-[44px] rounded-lg border border-[#242428] bg-[#0B0B0D] px-3 text-xs font-medium text-[#F5F5F5] hover:border-[#A1A1AA]"
                >
                  Importar ZIP, HTML/CSS/JS o URL
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={anyBusy}
                    onClick={handleCloseCreateModal}
                    className="min-h-[44px] rounded-lg border border-[#242428] bg-[#141417] px-4 text-xs font-medium text-[#A1A1AA] hover:text-[#F5F5F5]"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={anyBusy}
                    className="min-h-[44px] rounded-lg border border-[#FF3B3B] bg-[#1C1C20] px-4 text-xs font-medium text-[#F5F5F5] hover:bg-[#26262C] disabled:opacity-60"
                  >
                    {isBusy ? 'Creando...' : 'Crear proyecto'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Abrir proyecto */}
      {openPickerOpen && (
        <div
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget && !anyBusy) {
              setOpenPickerOpen(false);
            }
          }}
          onKeyDown={(event) =>
            handleModalKeyDown(event, () => {
              if (!anyBusy) {
                setOpenPickerOpen(false);
              }
            })
          }
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#000000]/75 p-4"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="open-project-title"
            className="flex max-h-[85dvh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-[#242428] bg-[#111113] text-[#F5F5F5]"
          >
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#242428] px-5 py-3.5">
              <h2
                id="open-project-title"
                className="text-base font-semibold text-[#F5F5F5]"
              >
                Abrir o gestionar proyectos
              </h2>
              <button
                type="button"
                disabled={anyBusy}
                onClick={() => setOpenPickerOpen(false)}
                aria-label="Cerrar selector de proyectos"
                className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-[#A1A1AA] hover:text-[#F5F5F5]"
              >
                <XIcon className="h-4 w-4" />
              </button>
            </div>

            {projects.length > 0 && (
              <div className="shrink-0 border-b border-[#242428] px-5 py-3">
                <label htmlFor="search-projects-input" className="sr-only">
                  Filtrar proyectos por nombre
                </label>
                <input
                  ref={searchInputRef}
                  id="search-projects-input"
                  type="search"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder="Buscar proyecto..."
                  className="min-h-[40px] w-full rounded-lg border border-[#242428] bg-[#08080A] px-3 text-sm text-[#F5F5F5] placeholder:text-[#A1A1AA]"
                />
              </div>
            )}

            <div className="studio-scrollbar min-h-0 flex-1 overflow-y-auto p-3">
              {projects.length === 0 ? (
                <div className="px-3 py-8 text-center">
                  <p className="text-sm text-[#A1A1AA]">
                    Todavía no hay proyectos guardados en este dispositivo.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenPickerOpen(false);
                      handleOpenCreateModal();
                    }}
                    className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#FF3B3B] bg-[#1C1C20] px-4 text-xs font-medium text-[#F5F5F5]"
                  >
                    <PlusIcon className="h-4 w-4 text-[#FF3B3B]" />
                    <span>Crear nuevo proyecto</span>
                  </button>
                </div>
              ) : filteredProjects.length === 0 ? (
                <p className="px-3 py-6 text-center text-sm text-[#A1A1AA]">
                  No hay proyectos que coincidan con «{searchQuery}».
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {filteredProjects.map((project) =>
                    renderProjectRow(project, true),
                  )}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Renombrar proyecto */}
      {renameTarget && (
        <div
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              handleCloseRenameModal();
            }
          }}
          onKeyDown={(event) =>
            handleModalKeyDown(event, handleCloseRenameModal)
          }
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#000000]/80 p-4"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="rename-project-title"
            className="w-full max-w-md rounded-xl border border-[#242428] bg-[#111113] p-5 text-[#F5F5F5]"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <PencilIcon className="h-4 w-4 text-[#FF3B3B]" />
                <h2
                  id="rename-project-title"
                  className="text-base font-semibold text-[#F5F5F5]"
                >
                  Renombrar proyecto
                </h2>
              </div>
              <button
                type="button"
                disabled={isRenaming || isBusy}
                onClick={handleCloseRenameModal}
                aria-label="Cerrar diálogo de renombrado"
                className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-[#A1A1AA] hover:text-[#F5F5F5]"
              >
                <XIcon className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitRename} className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor="rename-project-input"
                  className="block text-xs font-medium text-[#A1A1AA]"
                >
                  Nuevo nombre del proyecto
                </label>
                <input
                  ref={renameInputRef}
                  id="rename-project-input"
                  type="text"
                  maxLength={MAX_PROJECT_NAME_LENGTH}
                  value={renameValue}
                  disabled={isRenaming || isBusy}
                  onChange={(event) => {
                    setRenameValue(event.target.value);
                    if (renameError) {
                      setRenameError(null);
                    }
                  }}
                  placeholder="Nombre del proyecto"
                  className="mt-1.5 min-h-[44px] w-full rounded-lg border border-[#242428] bg-[#08080A] px-3 text-sm text-[#F5F5F5] placeholder:text-[#A1A1AA]"
                />
              </div>

              {renameError && (
                <p role="alert" className="text-xs text-[#FCA5A5]">
                  {renameError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 border-t border-[#242428] pt-3">
                <button
                  type="button"
                  disabled={isRenaming || isBusy}
                  onClick={handleCloseRenameModal}
                  className="min-h-[44px] rounded-lg border border-[#242428] bg-[#141417] px-4 text-xs font-medium text-[#A1A1AA] hover:text-[#F5F5F5]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isRenaming || isBusy}
                  className="min-h-[44px] rounded-lg border border-[#FF3B3B] bg-[#1C1C20] px-4 text-xs font-medium text-[#F5F5F5] hover:bg-[#26262C] disabled:opacity-60"
                >
                  {isRenaming ? 'Guardando...' : 'Guardar nombre'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
