import type { ReactNode } from 'react';
import type { VersionId } from '../types';
import type { VersionSummaryInfo } from '../../features/versions/versionManager';
import { CopyIcon, HistoryIcon } from './VersionBIcons';

interface ABCompareProps {
  activeVersion: VersionId;
  summaryA: VersionSummaryInfo;
  summaryB: VersionSummaryInfo;
  compactHeader: boolean;
  paneA: ReactNode;
  paneB: ReactNode;
  onSelectVersion: (version: VersionId) => void;
  onOpenCheckpointsForVersion: (version: VersionId) => void;
  onRequestDuplicate: (
    sourceVersion: VersionId,
    targetVersion: VersionId,
  ) => void;
}

interface CompareColumnProps {
  summary: VersionSummaryInfo;
  otherVersion: VersionId;
  isActive: boolean;
  pane: ReactNode;
  onSelect: () => void;
  onOpenCheckpoints: () => void;
  onDuplicateToOther: () => void;
}

function CompareColumn({
  summary,
  otherVersion,
  isActive,
  pane,
  onSelect,
  onOpenCheckpoints,
  onDuplicateToOther,
}: CompareColumnProps) {
  const statusLabel = summary.isSampleFallback
    ? 'Plantilla base'
    : summary.isEmpty
      ? 'En blanco (sin archivos)'
      : `${summary.entryFile} · ${summary.fileCount} arch.`;

  return (
    <section
      aria-label={`Comparación ${summary.name}`}
      className="flex min-h-0 min-w-0 flex-col gap-2"
    >
      {/* Cabecera de variante con estado, acceso a 20 checkpoints y duplicación aislada */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-[#242428] bg-[#111113] px-3 py-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-semibold ${
              isActive
                ? 'border-[#FF3B3B] bg-[#1C1C20] text-[#F5F5F5]'
                : 'border-[#242428] bg-[#141417] text-[#A1A1AA]'
            }`}
          >
            {summary.name}
          </span>
          <span className="truncate text-xs text-[#A1A1AA]">{statusLabel}</span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onOpenCheckpoints}
            aria-label={`Checkpoints de ${summary.name} (${summary.checkpointsCount})`}
            className="tabular-nums inline-flex min-h-[30px] items-center gap-1 rounded border border-[#242428] bg-[#141417] px-2 text-[11px] font-medium text-[#F5F5F5] transition-colors hover:border-[#A1A1AA]"
          >
            <HistoryIcon className="h-3 w-3" />
            <span>Checkpoints ({summary.checkpointsCount})</span>
          </button>

          {!summary.isExternalReadOnly && (
            <button
              type="button"
              onClick={onDuplicateToOther}
              aria-label={`Duplicar ${summary.name} en Diseño ${otherVersion}`}
              className="inline-flex min-h-[30px] items-center gap-1 rounded border border-[#242428] bg-[#141417] px-2 text-[11px] font-medium text-[#F5F5F5] transition-colors hover:border-[#FF3B3B]"
            >
              <CopyIcon className="h-3 w-3 text-[#FF3B3B]" />
              <span>→ {otherVersion}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onSelect}
            aria-label={`Enfocar vista única en ${summary.name}`}
            className="inline-flex min-h-[30px] items-center rounded border border-[#242428] bg-[#141417] px-2 text-[11px] font-medium text-[#A1A1AA] transition-colors hover:border-[#A1A1AA] hover:text-[#F5F5F5]"
          >
            Enfocar
          </button>
        </div>
      </div>

      <div className="flex min-h-0 min-w-0 flex-1 items-center justify-center [container-type:size]">
        <div className="flex max-h-full w-full max-w-[calc((100cqh-16px)*1.6)] flex-col rounded-xl border border-[#242428] bg-[#0B0B0D] pb-3">
          <div className="relative flex aspect-[16/10] min-h-0 w-full flex-col">
            <div className="absolute inset-0 flex flex-col">{pane}</div>
          </div>
        </div>
      </div>
    </section>
  );
}

export function ABCompare({
  activeVersion,
  summaryA,
  summaryB,
  compactHeader,
  paneA,
  paneB,
  onSelectVersion,
  onOpenCheckpointsForVersion,
  onRequestDuplicate,
}: ABCompareProps) {
  return (
    <div
      className={`grid min-h-0 w-full min-w-0 flex-1 grid-cols-2 grid-rows-[minmax(0,1fr)] bg-[#080808] bg-[radial-gradient(#202025_1px,transparent_1px)] [background-size:18px_18px] ${
        compactHeader ? 'gap-2 p-2' : 'gap-3 p-3'
      }`}
    >
      <CompareColumn
        summary={summaryA}
        otherVersion="B"
        isActive={activeVersion === 'A'}
        pane={paneA}
        onSelect={() => onSelectVersion('A')}
        onOpenCheckpoints={() => onOpenCheckpointsForVersion('A')}
        onDuplicateToOther={() => onRequestDuplicate('A', 'B')}
      />
      <CompareColumn
        summary={summaryB}
        otherVersion="A"
        isActive={activeVersion === 'B'}
        pane={paneB}
        onSelect={() => onSelectVersion('B')}
        onOpenCheckpoints={() => onOpenCheckpointsForVersion('B')}
        onDuplicateToOther={() => onRequestDuplicate('B', 'A')}
      />
    </div>
  );
}
