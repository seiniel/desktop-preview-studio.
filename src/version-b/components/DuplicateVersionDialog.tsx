import { useState, type KeyboardEvent } from 'react';
import type { VersionId } from '../types';
import type { VersionSummaryInfo } from '../../features/versions/versionManager';
import { formatBytes } from '../../utils/sha256';
import { CopyIcon, XIcon } from './VersionBIcons';

interface DuplicateVersionDialogProps {
  sourceSummary: VersionSummaryInfo;
  targetSummary: VersionSummaryInfo;
  isBusy: boolean;
  onClose: () => void;
  onConfirm: (
    sourceVersion: VersionId,
    targetVersion: VersionId,
  ) => Promise<void>;
}

export function DuplicateVersionDialog({
  sourceSummary,
  targetSummary,
  isBusy,
  onClose,
  onConfirm,
}: DuplicateVersionDialogProps) {
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleConfirm = async () => {
    setErrorMsg(null);
    try {
      await onConfirm(sourceSummary.id, targetSummary.id);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No se pudo completar la duplicación aislada.',
      );
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' && !isBusy) {
      event.stopPropagation();
      onClose();
    }
  };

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
        aria-labelledby="duplicate-version-title"
        className="w-full max-w-md rounded-xl border border-[#242428] bg-[#111113] p-5 text-[#F5F5F5]"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CopyIcon className="h-4 w-4 text-[#FF3B3B]" />
            <h2
              id="duplicate-version-title"
              className="text-base font-semibold"
            >
              Duplicar Diseño {sourceSummary.id} → Diseño {targetSummary.id}
            </h2>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            aria-label="Cerrar confirmación de duplicación"
            className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-[#A1A1AA] hover:text-[#F5F5F5]"
          >
            <XIcon className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-3 text-xs leading-relaxed text-[#A1A1AA] sm:text-sm">
          Se creará una copia independiente de{' '}
          <strong className="text-[#F5F5F5]">Diseño {sourceSummary.id}</strong>{' '}
          sobre{' '}
          <strong className="text-[#F5F5F5]">Diseño {targetSummary.id}</strong>.
          Las ediciones futuras en una variante no afectarán a la otra.
        </p>

        <div className="mt-3 rounded-lg border border-[#242428] bg-[#0B0B0D] p-3 text-xs text-[#A1A1AA]">
          <div className="flex items-center justify-between gap-2 text-[#F5F5F5]">
            <span>Origen: Diseño {sourceSummary.id}</span>
            <span className="tabular-nums text-[#A1A1AA]">
              {sourceSummary.fileCount > 0
                ? `${sourceSummary.fileCount} archivos · ${formatBytes(sourceSummary.sizeBytes)}`
                : sourceSummary.isSampleFallback
                  ? 'Plantilla base'
                  : 'En blanco (0 archivos)'}
            </span>
          </div>
          <p className="mt-1.5 leading-relaxed">
            Los activos binarios se comparten sin duplicación mediante SHA-256 y
            se registrará un checkpoint en Diseño {targetSummary.id} (máximo 20).
          </p>
        </div>

        {errorMsg && (
          <p role="alert" className="mt-3 text-xs text-[#FCA5A5]">
            {errorMsg}
          </p>
        )}

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            className="min-h-[44px] rounded-lg border border-[#242428] bg-[#141417] px-4 text-xs font-medium text-[#A1A1AA] hover:text-[#F5F5F5]"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleConfirm()}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#FF3B3B] bg-[#1C1C20] px-4 text-xs font-medium text-[#F5F5F5] hover:bg-[#26262C] disabled:opacity-50"
          >
            <CopyIcon className="h-3.5 w-3.5 text-[#FF3B3B]" />
            <span>
              {isBusy
                ? 'Duplicando...'
                : `Duplicar en Diseño ${targetSummary.id}`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
