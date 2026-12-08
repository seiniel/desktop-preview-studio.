import type { OrientationPreference } from '../types/studio';
import {
  MaximizeIcon,
  MinimizeIcon,
  MonitorIcon,
  RotateCwIcon,
} from './Icons';

interface TopBarProps {
  isDesktopLayout: boolean;
  isLandscapePriority: boolean;
  orientationPreference: OrientationPreference;
  isFullscreen: boolean;
  isCleanMode: boolean;
  onChangeOrientation: (next: OrientationPreference) => void;
  onToggleCleanMode: () => void;
  onToggleFullscreen: () => void;
}

const ORIENTATION_OPTIONS: ReadonlyArray<{
  value: OrientationPreference;
  label: string;
}> = [
  { value: 'auto', label: 'Auto' },
  { value: 'portrait', label: 'Vertical' },
  { value: 'landscape', label: 'Horizontal' },
];

export function TopBar({
  isDesktopLayout,
  isLandscapePriority,
  orientationPreference,
  isFullscreen,
  isCleanMode,
  onChangeOrientation,
  onToggleCleanMode,
  onToggleFullscreen,
}: TopBarProps) {
  return (
    <header
      className={`border-b border-[#2A2A2A] bg-[#151515] px-3 ${
        isLandscapePriority ? 'py-1.5' : 'py-2.5 sm:px-4'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#2A2A2A] bg-[#202020] text-[#F5F5F5]"
            aria-hidden="true"
          >
            <MonitorIcon className="h-4 w-4 text-[#FF3B3B]" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <h1 className="truncate text-sm font-semibold tracking-tight text-[#F5F5F5] sm:text-base">
                Desktop Preview Studio
              </h1>
              <span className="text-xs text-[#A1A1AA]">
                Fase 1 · Sin proyecto cargado
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isDesktopLayout && (
            <div
              className="flex items-center rounded-lg border border-[#2A2A2A] bg-[#080808] p-0.5"
              role="group"
              aria-label="Preferencia de orientación en móvil"
            >
              <span
                className="hidden items-center px-2 text-xs text-[#A1A1AA] sm:inline-flex"
                aria-hidden="true"
              >
                <RotateCwIcon className="mr-1 h-3.5 w-3.5" />
                Orientación
              </span>
              {ORIENTATION_OPTIONS.map((option) => {
                const active = orientationPreference === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => onChangeOrientation(option.value)}
                    aria-pressed={active}
                    className={`min-h-[44px] rounded-md px-2.5 text-xs font-medium transition-colors ${
                      active
                        ? 'border border-[#FF3B3B] bg-[#202020] text-[#F5F5F5]'
                        : 'border border-transparent text-[#A1A1AA] hover:text-[#F5F5F5]'
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          )}

          <button
            type="button"
            onClick={onToggleCleanMode}
            aria-pressed={isCleanMode}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors ${
              isCleanMode
                ? 'border-[#FF3B3B] bg-[#202020] text-[#F5F5F5]'
                : 'border-[#2A2A2A] bg-[#202020] text-[#F5F5F5] hover:border-[#A1A1AA]'
            }`}
          >
            <span>{isCleanMode ? 'Mostrar barras' : 'Modo limpio'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleFullscreen}
            aria-pressed={isFullscreen}
            aria-label={
              isFullscreen
                ? 'Salir de pantalla completa'
                : 'Activar pantalla completa'
            }
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-lg border border-[#2A2A2A] bg-[#202020] px-3 text-xs font-medium text-[#F5F5F5] transition-colors hover:border-[#A1A1AA]"
          >
            {isFullscreen ? (
              <MinimizeIcon className="h-4 w-4" />
            ) : (
              <MaximizeIcon className="h-4 w-4" />
            )}
            <span className="hidden sm:inline">
              {isFullscreen ? 'Salir' : 'Pantalla completa'}
            </span>
          </button>
        </div>
      </div>
    </header>
  );
}
