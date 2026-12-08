import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type InputHTMLAttributes,
  type KeyboardEvent,
} from 'react';
import type { VersionId } from '../types';
import {
  parseImportedStaticFiles,
  type StaticImportResult,
} from '../../features/projects/staticImporter';
import {
  STORAGE_LIMIT_BYTES,
  STORAGE_WARNING_BYTES,
  isValidExternalPreviewUrl,
} from '../../features/preview/externalResourcePolicy';
import { formatBytes } from '../../utils/sha256';
import { GlobeIcon, UploadIcon, XIcon } from './VersionBIcons';

type ImportTab = 'static' | 'external-url';

interface ImportProjectDialogProps {
  mode: 'create' | 'replace-in-editor';
  activeVersion?: VersionId;
  currentProjectBytes?: number;
  isBusy: boolean;
  onClose: () => void;
  onSubmitStatic: (payload: {
    projectName?: string;
    targetVersion: VersionId;
    imported: StaticImportResult;
  }) => Promise<void>;
  onSubmitExternalUrl: (payload: {
    projectName?: string;
    url: string;
  }) => Promise<void>;
}

const FOLDER_INPUT_ATTRS = {
  webkitdirectory: '',
  directory: '',
} as unknown as InputHTMLAttributes<HTMLInputElement>;

export function ImportProjectDialog({
  mode,
  activeVersion = 'A',
  currentProjectBytes = 0,
  isBusy,
  onClose,
  onSubmitStatic,
  onSubmitExternalUrl,
}: ImportProjectDialogProps) {
  const [tab, setTab] = useState<ImportTab>('static');
  const [projectName, setProjectName] = useState<string>('');
  const [targetVersion, setTargetVersion] = useState<VersionId>(activeVersion);
  const [imported, setImported] = useState<StaticImportResult | null>(null);
  const [externalUrl, setExternalUrl] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isParsing, setIsParsing] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const urlInputRef = useRef<HTMLInputElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (mode === 'create') {
      nameInputRef.current?.focus();
    }
  }, [mode]);

  useEffect(() => {
    if (tab === 'external-url' && mode === 'replace-in-editor') {
      urlInputRef.current?.focus();
    }
  }, [tab, mode]);

  const handleFilesSelected = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files || files.length === 0) {
      return;
    }
    setErrorMsg(null);
    setIsParsing(true);
    try {
      const parsed = await parseImportedStaticFiles(files);
      setImported(parsed);
      if (mode === 'create' && !projectName.trim()) {
        const firstHtml = parsed.entryFile.replace(/\.(html?|htm)$/i, '');
        setProjectName(firstHtml === 'index' ? 'Proyecto estático' : firstHtml);
      }
    } catch (err) {
      setImported(null);
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No se pudieron procesar los archivos seleccionados.',
      );
    } finally {
      setIsParsing(false);
      event.target.value = '';
    }
  };

  const estimatedBytes = imported
    ? imported.files.reduce(
        (acc, f) => (f.type === 'asset' ? acc : acc + f.sizeBytes),
        0,
      ) + imported.blobs.reduce((acc, b) => acc + b.sizeBytes, 0)
    : 0;

  const projectedTotal =
    mode === 'replace-in-editor'
      ? currentProjectBytes + estimatedBytes
      : estimatedBytes;
  const exceedsLimit = projectedTotal > STORAGE_LIMIT_BYTES;
  const nearLimit =
    !exceedsLimit && projectedTotal >= STORAGE_WARNING_BYTES;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMsg(null);

    if (mode === 'create' && !projectName.trim()) {
      setErrorMsg('Escribe un nombre para el proyecto.');
      nameInputRef.current?.focus();
      return;
    }

    if (tab === 'static') {
      if (!imported) {
        setErrorMsg(
          'Selecciona archivos o una carpeta HTML/CSS/JS antes de importar.',
        );
        return;
      }
      if (exceedsLimit) {
        setErrorMsg(
          `El tamaño estimado (${formatBytes(projectedTotal)}) supera el máximo de 50 MB por proyecto.`,
        );
        return;
      }
      try {
        await onSubmitStatic({
          projectName: mode === 'create' ? projectName.trim() : undefined,
          targetVersion,
          imported,
        });
        onClose();
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'No se pudo guardar el proyecto estático.',
        );
      }
      return;
    }

    const urlCheck = isValidExternalPreviewUrl(externalUrl);
    if (!urlCheck.valid || !urlCheck.normalized) {
      setErrorMsg(urlCheck.error ?? 'URL externa inválida.');
      urlInputRef.current?.focus();
      return;
    }

    try {
      await onSubmitExternalUrl({
        projectName: mode === 'create' ? projectName.trim() : undefined,
        url: urlCheck.normalized,
      });
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No se pudo cargar la URL externa.',
      );
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' && !isBusy && !isParsing) {
      event.stopPropagation();
      onClose();
    }
  };

  return (
    <div
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !isBusy && !isParsing) {
          onClose();
        }
      }}
      onKeyDown={handleKeyDown}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#000000]/75 p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-dialog-title"
        className="flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-[#242428] bg-[#111113] text-[#F5F5F5]"
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#242428] px-5 py-3.5">
          <h2 id="import-dialog-title" className="text-base font-semibold">
            {mode === 'create'
              ? 'Importar proyecto o URL externa'
              : 'Importar contenido al proyecto'}
          </h2>
          <button
            type="button"
            disabled={isBusy || isParsing}
            onClick={onClose}
            aria-label="Cerrar diálogo de importación"
            className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-[#A1A1AA] hover:text-[#F5F5F5]"
          >
            <XIcon className="h-4 w-4" />
          </button>
        </div>

        {/* Pestañas de origen MVP */}
        <div className="flex shrink-0 gap-2 border-b border-[#242428] px-5 py-2.5">
          <button
            type="button"
            onClick={() => {
              setTab('static');
              setErrorMsg(null);
            }}
            aria-pressed={tab === 'static'}
            className={`inline-flex min-h-[40px] flex-1 items-center justify-center gap-2 rounded-lg border px-3 text-xs font-medium transition-colors ${
              tab === 'static'
                ? 'border-[#FF3B3B] bg-[#1C1C20] text-[#F5F5F5]'
                : 'border-[#242428] bg-[#0B0B0D] text-[#A1A1AA] hover:text-[#F5F5F5]'
            }`}
          >
            <UploadIcon className="h-3.5 w-3.5" />
            <span>HTML / CSS / JS / ZIP</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('external-url');
              setErrorMsg(null);
            }}
            aria-pressed={tab === 'external-url'}
            className={`inline-flex min-h-[40px] flex-1 items-center justify-center gap-2 rounded-lg border px-3 text-xs font-medium transition-colors ${
              tab === 'external-url'
                ? 'border-[#FF3B3B] bg-[#1C1C20] text-[#F5F5F5]'
                : 'border-[#242428] bg-[#0B0B0D] text-[#A1A1AA] hover:text-[#F5F5F5]'
            }`}
          >
            <GlobeIcon className="h-3.5 w-3.5" />
            <span>URL externa</span>
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="studio-scrollbar min-h-0 flex-1 space-y-4 overflow-y-auto p-5"
        >
          {mode === 'create' && (
            <div>
              <label
                htmlFor="import-project-name"
                className="block text-xs font-medium text-[#A1A1AA]"
              >
                Nombre del proyecto
              </label>
              <input
                ref={nameInputRef}
                id="import-project-name"
                type="text"
                maxLength={80}
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                placeholder="Ej. Portfolio estudio"
                className="mt-1.5 min-h-[44px] w-full rounded-lg border border-[#242428] bg-[#08080A] px-3 text-sm text-[#F5F5F5] placeholder:text-[#A1A1AA]"
              />
            </div>
          )}

          {tab === 'static' ? (
            <div className="space-y-3">
              <p className="text-xs leading-relaxed text-[#A1A1AA]">
                Importa proyectos estáticos{' '}
                <strong>HTML, CSS, JavaScript o paquetes .zip</strong> con
                imágenes o fuentes locales (deduplicados con SHA-256, máximo{' '}
                <strong>50 MB</strong>).
              </p>

              {mode === 'replace-in-editor' && (
                <div>
                  <span className="block text-xs font-medium text-[#A1A1AA]">
                    Variante destino
                  </span>
                  <div className="mt-1.5 inline-flex rounded-lg border border-[#242428] bg-[#08080A] p-0.5">
                    {(['A', 'B'] as const).map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setTargetVersion(v)}
                        aria-pressed={targetVersion === v}
                        className={`min-h-[38px] rounded-md px-3 text-xs font-medium transition-colors ${
                          targetVersion === v
                            ? 'border border-[#FF3B3B] bg-[#1C1C20] text-[#F5F5F5]'
                            : 'border border-transparent text-[#A1A1AA] hover:text-[#F5F5F5]'
                        }`}
                      >
                        Diseño {v}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".html,.htm,.css,.js,.mjs,.cjs,.json,.svg,.txt,.png,.jpg,.jpeg,.webp,.gif,.ico,.avif,.woff2,.woff,.ttf,.otf,.zip"
                onChange={handleFilesSelected}
                className="hidden"
              />
              <input
                ref={folderInputRef}
                type="file"
                multiple
                onChange={handleFilesSelected}
                className="hidden"
                {...FOLDER_INPUT_ATTRS}
              />

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={isParsing || isBusy}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg border border-[#242428] bg-[#141417] px-3 text-xs font-medium text-[#F5F5F5] hover:border-[#A1A1AA]"
                >
                  <UploadIcon className="h-4 w-4 text-[#FF3B3B]" />
                  <span>Archivos o .zip</span>
                </button>
                <button
                  type="button"
                  disabled={isParsing || isBusy}
                  onClick={() => folderInputRef.current?.click()}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg border border-[#242428] bg-[#141417] px-3 text-xs font-medium text-[#F5F5F5] hover:border-[#A1A1AA]"
                >
                  <span>Seleccionar carpeta</span>
                </button>
              </div>

              {isParsing && (
                <p role="status" className="text-xs text-[#A1A1AA]">
                  Desempaquetando, validando archivos y calculando SHA-256...
                </p>
              )}

              {imported && (
                <div className="rounded-lg border border-[#242428] bg-[#0B0B0D] p-3 text-xs">
                  <div className="flex items-center justify-between gap-2 text-[#F5F5F5]">
                    <span>Entrada: {imported.entryFile}</span>
                    <span className="tabular-nums text-[#A1A1AA]">
                      {imported.files.length} archivos ·{' '}
                      {formatBytes(estimatedBytes)}
                    </span>
                  </div>
                  {imported.blobs.length > 0 && (
                    <p className="mt-1 text-[#A1A1AA]">
                      {imported.blobs.length} activos binarios deduplicados por
                      SHA-256.
                    </p>
                  )}
                  {imported.warnings.length > 0 && (
                    <p className="mt-1.5 text-[#F59E0B]">
                      {imported.warnings[0]}
                    </p>
                  )}
                  {nearLimit && (
                    <p className="mt-1.5 text-[#F59E0B]">
                      Aviso de almacenamiento: el proyecto supera los 40 MB (
                      {formatBytes(projectedTotal)} de 50 MB).
                    </p>
                  )}
                  {exceedsLimit && (
                    <p className="mt-1.5 text-[#FCA5A5]">
                      Límite excedido: el proyecto alcanzaría{' '}
                      {formatBytes(projectedTotal)} y el máximo permitido es 50
                      MB.
                    </p>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-xs leading-relaxed text-[#A1A1AA]">
                Las URLs externas se muestran en modo{' '}
                <strong>solo visualización</strong> dentro del{' '}
                <code>iframe</code> aislado (sin edición IA). Algunos sitios
                pueden bloquear su carga mediante{' '}
                <code>X-Frame-Options</code> o <code>CSP frame-ancestors</code>.
              </p>

              <div>
                <label
                  htmlFor="external-url-input"
                  className="block text-xs font-medium text-[#A1A1AA]"
                >
                  Dirección web (http:// o https://)
                </label>
                <input
                  ref={urlInputRef}
                  id="external-url-input"
                  type="url"
                  value={externalUrl}
                  onChange={(e) => setExternalUrl(e.target.value)}
                  placeholder="https://ejemplo.com"
                  className="mt-1.5 min-h-[44px] w-full rounded-lg border border-[#242428] bg-[#08080A] px-3 text-sm text-[#F5F5F5] placeholder:text-[#A1A1AA]"
                />
              </div>
            </div>
          )}

          {errorMsg && (
            <p role="alert" className="text-xs text-[#FCA5A5]">
              {errorMsg}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-[#242428] pt-3">
            <button
              type="button"
              disabled={isBusy || isParsing}
              onClick={onClose}
              className="min-h-[44px] rounded-lg border border-[#242428] bg-[#141417] px-4 text-xs font-medium text-[#A1A1AA] hover:text-[#F5F5F5]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={
                isBusy || isParsing || (tab === 'static' && exceedsLimit)
              }
              className="min-h-[44px] rounded-lg border border-[#FF3B3B] bg-[#1C1C20] px-4 text-xs font-medium text-[#F5F5F5] hover:bg-[#26262C] disabled:opacity-50"
            >
              {isBusy
                ? 'Guardando...'
                : tab === 'static'
                  ? 'Importar proyecto'
                  : 'Cargar URL'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
