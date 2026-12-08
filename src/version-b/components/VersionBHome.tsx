import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import type { VersionBProject } from '../types';
import {
  FolderOpenIcon,
  MonitorIcon,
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
  onDeleteProject: (projectId: string) => Promise<void>;
  onOpenImportModal: () => void;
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
  onDeleteProject,
  onOpenImportModal,
}: VersionBHomeProps) {
  const [createOpen, setCreateOpen] = useState<boolean>(false);
  const [openPickerOpen, setOpenPickerOpen] = useState<boolean>(false);
  const [newProjectName, setNewProjectName] = useState<string>('');
  const [formError, setFormError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const createInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (createOpen) {
      createInputRef.current?.focus();
    }
  }, [createOpen]);

  useEffect(() => {
    if (openPickerOpen) {
      searchInputRef.current?.focus();
    }
  }, [openPickerOpen]);

  const handleOpenCreateModal = () => {
    setFormError(null);
    setNewProjectName('');
    setCreateOpen(true);
  };

  const handleCloseCreateModal = () => {
    if (isBusy) {
      return;
    }
    setCreateOpen(false);
    setFormError(null);
  };

  const handleSubmitCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = newProjectName.trim();
    if (!trimmed) {
      setFormError('Escribe un nombre para el proyecto.');
      createInputRef.current?.focus();
      return;
    }
    setFormError(null);
    await onCreateProject(trimmed);
    setCreateOpen(false);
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
            aria-live="polite"
            className="mt-6 flex items-start justify-between gap-3 rounded-xl border border-[#EF4444]/60 bg-[#181214] px-4 py-3 text-xs text-[#F5F5F5] sm:text-sm"
          >
            <span>{errorMessage}</span>
            <button
              type="button"
              onClick={onDismissError}
              aria-label="Cerrar aviso"
              className="inline-flex min-h-[32px] min-w-[32px] shrink-0 items-center justify-center rounded-md text-[#A1A1AA] hover:text-[#F5F5F5]"
            >
              <XIcon className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Acciones principales */}
        <div className="mt-8 flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={isBusy}
            onClick={handleOpenCreateModal}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#FF3B3B] bg-[#1C1C20] px-4 text-sm font-medium text-[#F5F5F5] transition-colors hover:bg-[#26262C] disabled:opacity-60"
          >
            <PlusIcon className="h-4 w-4 text-[#FF3B3B]" />
            <span>Crear nuevo proyecto</span>
          </button>

          <button
            type="button"
            disabled={isBusy}
            onClick={() => {
              setSearchQuery('');
              setConfirmDeleteId(null);
              setOpenPickerOpen(true);
            }}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#242428] bg-[#111113] px-4 text-sm font-medium text-[#F5F5F5] transition-colors hover:border-[#A1A1AA] hover:bg-[#17171B] disabled:opacity-60"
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
              {recentProjects.map((project) => (
                <li key={project.id}>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      void onOpenProject(project.id);
                    }}
                    className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-[#141417] disabled:opacity-60"
                  >
                    <span className="min-w-0 truncate text-sm font-medium text-[#F5F5F5]">
                      {project.name}
                    </span>
                    <span className="tabular-nums flex shrink-0 items-center gap-2 text-xs text-[#A1A1AA]">
                      <span>{formatSourceKind(project)}</span>
                      <span className="hidden sm:inline" aria-hidden="true">
                        ·
                      </span>
                      <span className="hidden sm:inline">
                        {formatLastAccess(project.lastOpenedAt)}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>

      {/* Modal: Crear nuevo proyecto */}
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
                onClick={handleCloseCreateModal}
                aria-label="Cerrar diálogo"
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
                  maxLength={80}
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
              </div>

              {formError && (
                <p role="alert" className="text-xs text-[#FCA5A5]">
                  {formError}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#242428] pt-3">
                <button
                  type="button"
                  disabled={isBusy}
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
                    onClick={handleCloseCreateModal}
                    className="min-h-[44px] rounded-lg border border-[#242428] bg-[#141417] px-4 text-xs font-medium text-[#A1A1AA] hover:text-[#F5F5F5]"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={isBusy}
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
            if (event.target === event.currentTarget && !isBusy) {
              setOpenPickerOpen(false);
            }
          }}
          onKeyDown={(event) =>
            handleModalKeyDown(event, () => {
              if (!isBusy) {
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
                Abrir proyecto
              </h2>
              <button
                type="button"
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
                  {filteredProjects.map((project) => {
                    const confirmingDelete = confirmDeleteId === project.id;
                    return (
                      <li
                        key={project.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-[#242428] bg-[#0B0B0D] px-3 py-2"
                      >
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setOpenPickerOpen(false);
                            void onOpenProject(project.id);
                          }}
                          className="min-h-[40px] min-w-0 flex-1 text-left"
                        >
                          <div className="truncate text-sm font-medium text-[#F5F5F5]">
                            {project.name}
                          </div>
                          <div className="tabular-nums mt-0.5 text-xs text-[#A1A1AA]">
                            {formatSourceKind(project)} ·{' '}
                            {formatLastAccess(project.lastOpenedAt)}
                          </div>
                        </button>

                        {confirmingDelete ? (
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setConfirmDeleteId(null);
                                void onDeleteProject(project.id);
                              }}
                              className="min-h-[36px] rounded-md border border-[#EF4444] bg-[#251517] px-2.5 text-xs font-medium text-[#F5F5F5]"
                            >
                              Confirmar
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="min-h-[36px] rounded-md border border-[#242428] px-2 text-xs text-[#A1A1AA] hover:text-[#F5F5F5]"
                            >
                              No
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmDeleteId(project.id)}
                            aria-label={`Eliminar proyecto ${project.name}`}
                            className="inline-flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-md border border-transparent text-[#A1A1AA] hover:border-[#242428] hover:text-[#F5F5F5]"
                          >
                            <TrashIcon className="h-4 w-4" />
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
