import { useState, type FormEvent, type KeyboardEvent } from 'react';
import type { VersionCheckpoint, VersionId } from '../types';
import { MAX_CHECKPOINTS_PER_VERSION } from '../../features/preview/externalResourcePolicy';
import { HistoryIcon, RotateCcwIcon, XIcon } from './VersionBIcons';

interface CheckpointsDialogProps {
  versionId: VersionId;
  checkpoints: VersionCheckpoint[];
  canCreateCheckpoint: boolean;
  isBusy: boolean;
  onClose: () => void;
  onCreateCheckpoint: (summary: string) => Promise<void>;
  onRestoreCheckpoint: (checkpointId: string) => Promise<void>;
}

function formatCheckpointDate(timestamp: number): string {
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

export function CheckpointsDialog({
  versionId,
  checkpoints,
  canCreateCheckpoint,
  isBusy,
  onClose,
  onCreateCheckpoint,
  onRestoreCheckpoint,
}: CheckpointsDialogProps) {
  const [summary, setSummary] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMsg(null);
    try {
      await onCreateCheckpoint(summary);
      setSummary('');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No se pudo guardar el checkpoint.',
      );
    }
  };

  const handleRestore = async (checkpointId: string) => {
    setErrorMsg(null);
    try {
      await onRestoreCheckpoint(checkpointId);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No se pudo restaurar el checkpoint.',
      );
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' && !isBusy) {
      event.stopPropagation();
      onClose();
    }
  };

  const reversed = [...checkpoints].reverse();

  return (
    <div
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !isBusy) {
          onClose();
        }
      }}
      onKeyDown={handleKeyDown}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#000000]/75 p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="checkpoints-dialog-title"
        className="flex max-h-[85dvh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-[#242428] bg-[#111113] text-[#F5F5F5]"
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#242428] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <HistoryIcon className="h-4 w-4 text-[#FF3B3B]" />
            <h2
              id="checkpoints-dialog-title"
              className="text-base font-semibold"
            >
              Checkpoints · Diseño {versionId}
            </h2>
            <span className="tabular-nums text-xs text-[#A1A1AA]">
              ({checkpoints.length}/{MAX_CHECKPOINTS_PER_VERSION})
            </span>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            aria-label="Cerrar historial de checkpoints"
            className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-[#A1A1AA] hover:text-[#F5F5F5]"
          >
            <XIcon className="h-4 w-4" />
          </button>
        </div>

        {canCreateCheckpoint ? (
          <form
            onSubmit={handleCreate}
            className="flex shrink-0 items-center gap-2 border-b border-[#242428] px-5 py-3"
          >
            <label htmlFor="checkpoint-summary-input" className="sr-only">
              Descripción del checkpoint
            </label>
            <input
              id="checkpoint-summary-input"
              type="text"
              maxLength={80}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="Nota opcional del checkpoint..."
              className="min-h-[40px] min-w-0 flex-1 rounded-lg border border-[#242428] bg-[#08080A] px-3 text-sm text-[#F5F5F5] placeholder:text-[#A1A1AA]"
            />
            <button
              type="submit"
              disabled={isBusy}
              className="min-h-[40px] shrink-0 rounded-lg border border-[#FF3B3B] bg-[#1C1C20] px-3 text-xs font-medium text-[#F5F5F5] hover:bg-[#26262C] disabled:opacity-50"
            >
              Guardar
            </button>
          </form>
        ) : (
          <p className="shrink-0 border-b border-[#242428] px-5 py-2.5 text-xs text-[#A1A1AA]">
            Importa archivos estáticos HTML/CSS/JS en este proyecto para crear
            y restaurar checkpoints de código.
          </p>
        )}

        {errorMsg && (
          <p role="alert" className="shrink-0 px-5 pt-3 text-xs text-[#FCA5A5]">
            {errorMsg}
          </p>
        )}

        <div className="studio-scrollbar min-h-0 flex-1 overflow-y-auto p-3">
          {reversed.length === 0 ? (
            <p className="px-3 py-8 text-center text-sm text-[#A1A1AA]">
              No hay checkpoints guardados para Diseño {versionId}.
            </p>
          ) : (
            <ul className="space-y-1.5">
              {reversed.map((cp) => (
                <li
                  key={cp.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[#242428] bg-[#0B0B0D] px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-[#F5F5F5]">
                      {cp.summary}
                    </div>
                    <div className="tabular-nums mt-0.5 text-xs text-[#A1A1AA]">
                      {cp.entryFile} · {cp.files.length} archivos ·{' '}
                      {formatCheckpointDate(cp.createdAt)}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleRestore(cp.id)}
                    className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg border border-[#242428] bg-[#141417] px-3 text-xs font-medium text-[#F5F5F5] hover:border-[#FF3B3B] disabled:opacity-50"
                  >
                    <RotateCcwIcon className="h-3.5 w-3.5" />
                    <span>Restaurar</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
