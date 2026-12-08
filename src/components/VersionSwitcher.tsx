import type { ABViewMode, VersionId } from '../types/studio';
import { ColumnsIcon } from './Icons';

interface VersionSwitcherProps {
  activeVersion: VersionId;
  abViewMode: ABViewMode;
  isDesktopLayout: boolean;
  onSelectVersion: (version: VersionId) => void;
  onToggleSplitView: () => void;
}

const VERSIONS: readonly VersionId[] = ['A', 'B'];

export function VersionSwitcher({
  activeVersion,
  abViewMode,
  isDesktopLayout,
  onSelectVersion,
  onToggleSplitView,
}: VersionSwitcherProps) {
  const isSplitActive = isDesktopLayout && abViewMode === 'split';

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div
        className="inline-flex rounded-lg border border-[#2A2A2A] bg-[#080808] p-0.5"
        role="group"
        aria-label="Selector de versiones A y B"
      >
        {VERSIONS.map((version) => {
          const isSelected = !isSplitActive && activeVersion === version;
          return (
            <button
              key={version}
              type="button"
              onClick={() => onSelectVersion(version)}
              aria-pressed={isSelected}
              className={`min-h-[44px] min-w-[44px] rounded-md px-3 text-xs font-medium transition-colors ${
                isSelected
                  ? 'border border-[#FF3B3B] bg-[#202020] text-[#F5F5F5]'
                  : 'border border-transparent text-[#A1A1AA] hover:text-[#F5F5F5]'
              }`}
            >
              Diseño {version}
            </button>
          );
        })}
      </div>

      {isDesktopLayout ? (
        <button
          type="button"
          onClick={onToggleSplitView}
          aria-pressed={isSplitActive}
          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors ${
            isSplitActive
              ? 'border-[#FF3B3B] bg-[#202020] text-[#F5F5F5]'
              : 'border-[#2A2A2A] bg-[#202020] text-[#F5F5F5] hover:border-[#A1A1AA]'
          }`}
        >
          <ColumnsIcon className="h-4 w-4" />
          <span>Comparación dividida</span>
        </button>
      ) : (
        <span className="text-xs text-[#A1A1AA]">
          Pestañas A/B activas (&lt; 1024 px)
        </span>
      )}
    </div>
  );
}
