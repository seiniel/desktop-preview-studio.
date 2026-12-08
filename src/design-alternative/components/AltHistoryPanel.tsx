import type { AltCheckpoint, VersionId } from '../types';
import { HistoryIcon, RotateCcwIcon, XIcon } from './AltIcons';

interface AltHistoryPanelProps {
  isOpen: boolean;
  activeVersion: VersionId;
  checkpoints: AltCheckpoint[];
  selectedCheckpointByVersion: Record<VersionId, string>;
  onSelectCheckpoint: (checkpoint: AltCheckpoint) => void;
  onClose: () => void;
}

export function AltHistoryPanel({
  isOpen,
  activeVersion,
  checkpoints,
  selectedCheckpointByVersion,
  onSelectCheckpoint,
  onClose,
}: AltHistoryPanelProps) {
  if (!isOpen) {
    return null;
  }

  const versionCheckpoints = checkpoints.filter(
    (cp) => cp.version === activeVersion,
  );
  const currentId = selectedCheckpointByVersion[activeVersion];

  return (
    <aside
      aria-label={`Historial de cambios de Diseño ${activeVersion}`}
      className="flex w-full shrink-0 flex-col border-l border-[#242428] bg-[#121214] sm:w-80"
    >
      <div className="flex items-center justify-between border-b border-[#242428] px-4 py-3">
        <div className="flex items-center gap-2">
          <HistoryIcon className="h-4 w-4 text-[#FF3B3B]" />
          <div>
            <h2 className="text-sm font-semibold text-[#F5F5F5]">
              Historial · Diseño {activeVersion}
            </h2>
            <p className="tabular-nums text-xs text-[#A1A1AA]">
              {versionCheckpoints.length} de 20 checkpoints máx.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar historial de cambios"
          className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-[#242428] bg-[#1C1C20] text-[#F5F5F5] hover:border-[#A1A1AA]"
        >
          <XIcon className="h-4 w-4" />
        </button>
      </div>

      <div className="studio-scrollbar flex-1 space-y-2 overflow-y-auto p-3">
        {versionCheckpoints.map((checkpoint) => {
          const isCurrent = checkpoint.id === currentId;
          return (
            <button
              key={checkpoint.id}
              type="button"
              onClick={() => onSelectCheckpoint(checkpoint)}
              aria-pressed={isCurrent}
              className={`w-full rounded-xl border p-3 text-left transition-colors ${
                isCurrent
                  ? 'border-[#FF3B3B] bg-[#1C1C20]'
                  : 'border-[#242428] bg-[#0B0B0D] hover:border-[#3A3A40]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#F5F5F5]">
                  {checkpoint.label}
                </span>
                <span className="tabular-nums text-[#A1A1AA]">
                  {checkpoint.timestamp}
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-[#D4D4D8]">
                {checkpoint.summary}
              </p>
              <div className="mt-2 flex items-center gap-1.5 text-xs font-medium text-[#A1A1AA]">
                <RotateCcwIcon className="h-3.5 w-3.5" />
                <span>
                  {isCurrent ? 'Estado activo en vista previa' : 'Previsualizar punto'}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </aside>
  );
}
