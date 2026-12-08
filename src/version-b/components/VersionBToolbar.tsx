import type {
  CompareMode,
  VersionId,
  ViewportPreset,
  ZoomMode,
  ZoomPercent,
} from '../types';
import { VIEWPORT_PRESETS, ZOOM_LEVELS } from '../data/versionBData';
import {
  DownloadIcon,
  HistoryIcon,
  MaximizeIcon,
  UploadIcon,
} from './VersionBIcons';
import { VersionSwitcher } from './VersionSwitcher';

interface VersionBToolbarProps {
  viewportWidth: ViewportPreset;
  zoomMode: ZoomMode;
  zoomPercent: ZoomPercent;
  fitPercent: number;
  activeVersion: VersionId;
  compareMode: CompareMode;
  allowSplitCompare: boolean;
  allowDuplicate?: boolean;
  allowExport?: boolean;
  compact?: boolean;
  embedded?: boolean;
  hideFullscreenControls?: boolean;
  checkpointsCount?: number;
  projectSizeLabel?: string;
  onSelectViewport: (width: ViewportPreset) => void;
  onSelectFit: () => void;
  onSelectZoomPercent: (percent: ZoomPercent) => void;
  onSelectVersion: (version: VersionId) => void;
  onToggleCompare: () => void;
  onToggleCleanMode: () => void;
  onToggleFullscreen: () => void;
  onOpenImport?: () => void;
  onExportZip?: () => void;
  onOpenCheckpoints?: () => void;
  onRequestDuplicate?: (
    sourceVersion: VersionId,
    targetVersion: VersionId,
  ) => void;
}

export function VersionBToolbar({
  viewportWidth,
  zoomMode,
  zoomPercent,
  fitPercent,
  activeVersion,
  compareMode,
  allowSplitCompare,
  allowDuplicate = false,
  allowExport = false,
  compact = false,
  embedded = false,
  hideFullscreenControls = false,
  checkpointsCount,
  projectSizeLabel,
  onSelectViewport,
  onSelectFit,
  onSelectZoomPercent,
  onSelectVersion,
  onToggleCompare,
  onToggleCleanMode,
  onToggleFullscreen,
  onOpenImport,
  onExportZip,
  onOpenCheckpoints,
  onRequestDuplicate,
}: VersionBToolbarProps) {
  return (
    <div
      className={`flex items-center justify-between gap-2 bg-[#111113] ${
        embedded
          ? 'min-w-0 flex-nowrap overflow-x-auto py-0'
          : 'flex-wrap border-b border-[#242428]'
      } ${compact ? 'px-2.5 py-2' : embedded ? '' : 'px-4 py-2'}`}
    >
      <div
        className={`flex items-center gap-2 ${
          embedded ? 'shrink-0 flex-nowrap' : 'flex-wrap'
        }`}
      >
        {/* Resoluciones */}
        <div
          role="group"
          aria-label="Resolución de escritorio"
          className="inline-flex shrink-0 rounded-lg border border-[#242428] bg-[#08080A] p-0.5"
        >
          {VIEWPORT_PRESETS.map((preset) => {
            const active = viewportWidth === preset;
            return (
              <button
                key={preset}
                type="button"
                onClick={() => onSelectViewport(preset)}
                aria-pressed={active}
                className={`tabular-nums min-h-[44px] whitespace-nowrap rounded-md px-2 text-xs font-medium transition-colors sm:min-h-[36px] sm:px-2.5 ${
                  active
                    ? 'border border-[#FF3B3B] bg-[#1C1C20] text-[#F5F5F5]'
                    : 'border border-transparent text-[#A1A1AA] hover:text-[#F5F5F5]'
                }`}
              >
                {preset}
              </button>
            );
          })}
        </div>

        {/* Zoom y Fit */}
        <div
          role="group"
          aria-label="Zoom y ajuste automático"
          className="inline-flex shrink-0 rounded-lg border border-[#242428] bg-[#08080A] p-0.5"
        >
          <button
            type="button"
            onClick={onSelectFit}
            aria-pressed={zoomMode === 'fit'}
            className={`tabular-nums min-h-[44px] whitespace-nowrap rounded-md px-2 text-xs font-medium transition-colors sm:min-h-[36px] sm:px-2.5 ${
              zoomMode === 'fit'
                ? 'border border-[#FF3B3B] bg-[#1C1C20] text-[#F5F5F5]'
                : 'border border-transparent text-[#A1A1AA] hover:text-[#F5F5F5]'
            }`}
          >
            Fit ({fitPercent}%)
          </button>
          {ZOOM_LEVELS.map((level) => {
            const active = zoomMode === 'manual' && zoomPercent === level;
            return (
              <button
                key={level}
                type="button"
                onClick={() => onSelectZoomPercent(level)}
                aria-pressed={active}
                className={`tabular-nums min-h-[44px] whitespace-nowrap rounded-md px-2 text-xs font-medium transition-colors sm:min-h-[36px] ${
                  active
                    ? 'border border-[#FF3B3B] bg-[#1C1C20] text-[#F5F5F5]'
                    : 'border border-transparent text-[#A1A1AA] hover:text-[#F5F5F5]'
                }`}
              >
                {level}%
              </button>
            );
          })}
        </div>
      </div>

      {/* Selector A/B, Comparación, Modo limpio y Fullscreen */}
      <div
        className={`flex items-center gap-2 ${
          embedded ? 'shrink-0 flex-nowrap' : 'flex-wrap'
        }`}
      >
        <VersionSwitcher
          activeVersion={activeVersion}
          compareMode={compareMode}
          allowSplitCompare={allowSplitCompare}
          allowDuplicate={allowDuplicate}
          onSelectVersion={onSelectVersion}
          onToggleCompare={onToggleCompare}
          onRequestDuplicate={onRequestDuplicate}
        />

        {(onOpenImport || (allowExport && onExportZip) || onOpenCheckpoints) && (
          <div
            role="group"
            aria-label="Importación, exportación e historial del proyecto"
            className="inline-flex shrink-0 items-center rounded-lg border border-[#242428] bg-[#08080A] p-0.5"
          >
            {onOpenImport && (
              <button
                type="button"
                onClick={onOpenImport}
                className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent px-2.5 text-xs font-medium text-[#F5F5F5] transition-colors hover:border-[#242428] hover:bg-[#141417] sm:min-h-[36px]"
              >
                <UploadIcon className="h-3.5 w-3.5 text-[#FF3B3B]" />
                <span>Importar</span>
              </button>
            )}
            {allowExport && onExportZip && (
              <button
                type="button"
                onClick={onExportZip}
                aria-label={`Exportar Diseño ${activeVersion} en ZIP`}
                className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent px-2.5 text-xs font-medium text-[#F5F5F5] transition-colors hover:border-[#242428] hover:bg-[#141417] sm:min-h-[36px]"
              >
                <DownloadIcon className="h-3.5 w-3.5 text-[#A1A1AA]" />
                <span>Exportar ZIP</span>
              </button>
            )}
            {onOpenCheckpoints && (
              <button
                type="button"
                onClick={onOpenCheckpoints}
                className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent px-2.5 text-xs font-medium text-[#F5F5F5] transition-colors hover:border-[#242428] hover:bg-[#141417] sm:min-h-[36px]"
              >
                <HistoryIcon className="h-3.5 w-3.5" />
                <span>
                  Checkpoints
                  {typeof checkpointsCount === 'number'
                    ? ` (${checkpointsCount})`
                    : ''}
                </span>
              </button>
            )}
            {projectSizeLabel && (
              <span className="tabular-nums px-2 text-[11px] font-medium text-[#A1A1AA]">
                {projectSizeLabel}
              </span>
            )}
          </div>
        )}

        {!hideFullscreenControls && (
          <>
            <button
              type="button"
              onClick={onToggleCleanMode}
              className="inline-flex min-h-[44px] shrink-0 items-center whitespace-nowrap rounded-lg border border-[#242428] bg-[#1C1C20] px-2.5 text-xs font-medium text-[#F5F5F5] hover:border-[#A1A1AA] sm:min-h-[36px]"
            >
              Modo limpio
            </button>

            <button
              type="button"
              onClick={onToggleFullscreen}
              aria-label="Pantalla completa"
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#242428] bg-[#1C1C20] px-2.5 text-xs font-medium text-[#F5F5F5] hover:border-[#A1A1AA] sm:min-h-[36px]"
            >
              <MaximizeIcon className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">Pantalla completa</span>
            </button>
          </>
        )}
      </div>
    </div>
  );
}
