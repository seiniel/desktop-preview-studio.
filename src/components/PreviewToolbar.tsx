import type {
  ABViewMode,
  ScrollCommandType,
  VersionId,
  ViewportPreset,
  ZoomMode,
  ZoomPercent,
} from '../types/studio';
import {
  VIEWPORT_PRESETS,
  ZOOM_LEVELS,
} from '../features/preview/viewportPresets';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ChevronsDownIcon,
  ChevronsUpIcon,
  HandIcon,
  MaximizeIcon,
  RotateCcwIcon,
} from './Icons';
import { VersionSwitcher } from './VersionSwitcher';

interface PreviewToolbarProps {
  viewportWidth: ViewportPreset;
  zoomMode: ZoomMode;
  zoomPercent: ZoomPercent;
  effectiveScalePercent: number;
  scrollPercentY: number;
  isDragMode: boolean;
  activeVersion: VersionId;
  abViewMode: ABViewMode;
  isDesktopLayout: boolean;
  isLandscapePriority: boolean;
  onSelectViewport: (width: ViewportPreset) => void;
  onSelectFitZoom: () => void;
  onSelectZoomPercent: (percent: ZoomPercent) => void;
  onTriggerScroll: (type: ScrollCommandType, percent?: number) => void;
  onToggleDragMode: () => void;
  onSelectVersion: (version: VersionId) => void;
  onToggleSplitView: () => void;
  onToggleFullscreen: () => void;
}

export function PreviewToolbar({
  viewportWidth,
  zoomMode,
  zoomPercent,
  effectiveScalePercent,
  scrollPercentY,
  isDragMode,
  activeVersion,
  abViewMode,
  isDesktopLayout,
  isLandscapePriority,
  onSelectViewport,
  onSelectFitZoom,
  onSelectZoomPercent,
  onTriggerScroll,
  onToggleDragMode,
  onSelectVersion,
  onToggleSplitView,
  onToggleFullscreen,
}: PreviewToolbarProps) {
  return (
    <section
      aria-label="Controles de vista previa de escritorio"
      className={`border-b border-[#2A2A2A] bg-[#151515] px-3 ${
        isLandscapePriority ? 'py-1.5' : 'py-2.5 sm:px-4'
      }`}
    >
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            className="flex flex-wrap items-center gap-1.5"
            role="group"
            aria-label="Ancho de viewport de escritorio"
          >
            <span className="mr-1 text-xs font-medium text-[#A1A1AA]">
              Ancho:
            </span>
            {VIEWPORT_PRESETS.map((preset) => {
              const selected = viewportWidth === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => onSelectViewport(preset)}
                  aria-pressed={selected}
                  className={`tabular-nums min-h-[44px] rounded-lg border px-2.5 text-xs font-medium transition-colors ${
                    selected
                      ? 'border-[#FF3B3B] bg-[#202020] text-[#F5F5F5]'
                      : 'border-[#2A2A2A] bg-[#080808] text-[#A1A1AA] hover:border-[#A1A1AA] hover:text-[#F5F5F5]'
                  }`}
                >
                  {preset} px
                </button>
              );
            })}
          </div>

          <div
            className="flex flex-wrap items-center gap-1.5"
            role="group"
            aria-label="Controles de zoom y ajuste"
          >
            <span className="mr-1 text-xs font-medium text-[#A1A1AA]">
              Zoom:
            </span>
            <button
              type="button"
              onClick={onSelectFitZoom}
              aria-pressed={zoomMode === 'fit'}
              className={`min-h-[44px] rounded-lg border px-2.5 text-xs font-medium transition-colors ${
                zoomMode === 'fit'
                  ? 'border-[#FF3B3B] bg-[#202020] text-[#F5F5F5]'
                  : 'border-[#2A2A2A] bg-[#080808] text-[#A1A1AA] hover:border-[#A1A1AA] hover:text-[#F5F5F5]'
              }`}
            >
              Fit ({effectiveScalePercent}%)
            </button>
            {ZOOM_LEVELS.map((level) => {
              const selected = zoomMode === 'manual' && zoomPercent === level;
              return (
                <button
                  key={level}
                  type="button"
                  onClick={() => onSelectZoomPercent(level)}
                  aria-pressed={selected}
                  className={`tabular-nums min-h-[44px] rounded-lg border px-2.5 text-xs font-medium transition-colors ${
                    selected
                      ? 'border-[#FF3B3B] bg-[#202020] text-[#F5F5F5]'
                      : 'border-[#2A2A2A] bg-[#080808] text-[#A1A1AA] hover:border-[#A1A1AA] hover:text-[#F5F5F5]'
                  }`}
                >
                  {level} %
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#2A2A2A] pt-2">
          <div
            className="flex flex-wrap items-center gap-1.5"
            role="group"
            aria-label="Controles de desplazamiento del documento"
          >
            <span className="mr-1 text-xs font-medium text-[#A1A1AA]">
              Scroll:
            </span>
            <button
              type="button"
              onClick={() => onTriggerScroll('top')}
              aria-label="Ir al inicio del documento"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-lg border border-[#2A2A2A] bg-[#080808] px-2.5 text-xs font-medium text-[#F5F5F5] transition-colors hover:border-[#A1A1AA]"
            >
              <ChevronsUpIcon className="h-3.5 w-3.5" />
              <span>Inicio</span>
            </button>
            <button
              type="button"
              onClick={() => onTriggerScroll('up')}
              aria-label="Desplazar hacia arriba"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-lg border border-[#2A2A2A] bg-[#080808] px-2.5 text-xs font-medium text-[#F5F5F5] transition-colors hover:border-[#A1A1AA]"
            >
              <ArrowUpIcon className="h-3.5 w-3.5" />
              <span>Arriba</span>
            </button>
            <button
              type="button"
              onClick={() => onTriggerScroll('down')}
              aria-label="Desplazar hacia abajo"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-lg border border-[#2A2A2A] bg-[#080808] px-2.5 text-xs font-medium text-[#F5F5F5] transition-colors hover:border-[#A1A1AA]"
            >
              <ArrowDownIcon className="h-3.5 w-3.5" />
              <span>Abajo</span>
            </button>
            <button
              type="button"
              onClick={() => onTriggerScroll('bottom')}
              aria-label="Ir al final del documento"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-lg border border-[#2A2A2A] bg-[#080808] px-2.5 text-xs font-medium text-[#F5F5F5] transition-colors hover:border-[#A1A1AA]"
            >
              <ChevronsDownIcon className="h-3.5 w-3.5" />
              <span>Final</span>
            </button>
            <button
              type="button"
              onClick={() => onTriggerScroll('reset')}
              aria-label="Reiniciar posición de desplazamiento a origen"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-lg border border-[#2A2A2A] bg-[#080808] px-2.5 text-xs font-medium text-[#F5F5F5] transition-colors hover:border-[#A1A1AA]"
            >
              <RotateCcwIcon className="h-3.5 w-3.5" />
              <span>Reinicio</span>
            </button>
            <button
              type="button"
              onClick={onToggleDragMode}
              aria-pressed={isDragMode}
              aria-label="Activar o desactivar desplazamiento por arrastre"
              className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-lg border px-2.5 text-xs font-medium transition-colors ${
                isDragMode
                  ? 'border-[#FF3B3B] bg-[#202020] text-[#F5F5F5]'
                  : 'border-[#2A2A2A] bg-[#080808] text-[#F5F5F5] hover:border-[#A1A1AA]'
              }`}
            >
              <HandIcon className="h-3.5 w-3.5" />
              <span>Arrastre</span>
            </button>

            <label className="flex min-h-[44px] items-center gap-2 rounded-lg border border-[#2A2A2A] bg-[#080808] px-2.5 text-xs text-[#F5F5F5]">
              <span className="text-[#A1A1AA]">Porcentaje</span>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={scrollPercentY}
                onChange={(event) =>
                  onTriggerScroll('percent', Number(event.target.value))
                }
                aria-label="Porcentaje de desplazamiento vertical"
                className="h-2 w-20 accent-[#FF3B3B] sm:w-28"
              />
              <span className="tabular-nums w-9 text-right font-medium text-[#F5F5F5]">
                {scrollPercentY}%
              </span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <VersionSwitcher
              activeVersion={activeVersion}
              abViewMode={abViewMode}
              isDesktopLayout={isDesktopLayout}
              onSelectVersion={onSelectVersion}
              onToggleSplitView={onToggleSplitView}
            />

            <button
              type="button"
              onClick={onToggleFullscreen}
              aria-label="Ampliar vista previa en pantalla completa"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-lg border border-[#2A2A2A] bg-[#080808] px-2.5 text-xs font-medium text-[#F5F5F5] transition-colors hover:border-[#A1A1AA]"
            >
              <MaximizeIcon className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">Ampliar</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
