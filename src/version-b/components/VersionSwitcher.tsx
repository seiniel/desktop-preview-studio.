import type { CompareMode, VersionId } from '../types';
import { ColumnsIcon, CopyIcon } from './VersionBIcons';

interface VersionSwitcherProps {
  activeVersion: VersionId;
  compareMode: CompareMode;
  allowSplitCompare: boolean;
  allowDuplicate?: boolean;
  onSelectVersion: (version: VersionId) => void;
  onToggleCompare: () => void;
  onRequestDuplicate?: (
    sourceVersion: VersionId,
    targetVersion: VersionId,
  ) => void;
}

export function VersionSwitcher({
  activeVersion,
  compareMode,
  allowSplitCompare,
  allowDuplicate = false,
  onSelectVersion,
  onToggleCompare,
  onRequestDuplicate,
}: VersionSwitcherProps) {
  const otherVersion: VersionId = activeVersion === 'A' ? 'B' : 'A';

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div
        role="tablist"
        aria-label="Selector de versiones A y B"
        className="inline-flex shrink-0 rounded-lg border border-[#242428] bg-[#08080A] p-0.5"
      >
        {(['A', 'B'] as const).map((v) => {
          const active = compareMode === 'single' && activeVersion === v;
          return (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onSelectVersion(v)}
              className={`min-h-[44px] whitespace-nowrap rounded-md px-2.5 text-xs font-medium transition-colors sm:min-h-[36px] ${
                active
                  ? 'border border-[#FF3B3B] bg-[#1C1C20] text-[#F5F5F5]'
                  : 'border border-transparent text-[#A1A1AA] hover:text-[#F5F5F5]'
              }`}
            >
              Diseño {v}
            </button>
          );
        })}

        {allowSplitCompare && (
          <button
            type="button"
            onClick={onToggleCompare}
            aria-pressed={compareMode === 'split'}
            className={`inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-xs font-medium transition-colors ${
              compareMode === 'split'
                ? 'border border-[#FF3B3B] bg-[#1C1C20] text-[#F5F5F5]'
                : 'border border-transparent text-[#A1A1AA] hover:text-[#F5F5F5]'
            }`}
          >
            <ColumnsIcon className="h-3.5 w-3.5" />
            <span>Comparar A/B</span>
          </button>
        )}
      </div>

      {allowDuplicate && onRequestDuplicate && (
        <button
          type="button"
          onClick={() => onRequestDuplicate(activeVersion, otherVersion)}
          aria-label={`Duplicar Diseño ${activeVersion} en Diseño ${otherVersion}`}
          className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#242428] bg-[#08080A] px-2.5 text-xs font-medium text-[#F5F5F5] transition-colors hover:border-[#A1A1AA] sm:min-h-[36px]"
        >
          <CopyIcon className="h-3.5 w-3.5 text-[#FF3B3B]" />
          <span>
            Duplicar {activeVersion} → {otherVersion}
          </span>
        </button>
      )}
    </div>
  );
}
