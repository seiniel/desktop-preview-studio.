import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import type {
  AITargetVersion,
  AltChatMessage,
  AltCheckpoint,
  CompareMode,
  ExperienceMode,
  MobileViewTab,
  ScrollAction,
  ScrollInstruction,
  VersionId,
  ViewportPreset,
  ZoomMode,
  ZoomPercent,
} from './types';
import {
  INITIAL_ALT_MESSAGES,
  SAMPLE_CHECKPOINTS,
  SAMPLE_PROJECT_NAME,
  VIEWPORT_PRESETS,
  ZOOM_LEVELS,
} from './data/sampleStudioData';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ColumnsIcon,
  EyeIcon,
  HandIcon,
  HistoryIcon,
  MaximizeIcon,
  MessageSquareIcon,
  MinimizeIcon,
  MonitorIcon,
  RotateCcwIcon,
  SmartphoneIcon,
  SmartphoneLandscapeIcon,
} from './components/AltIcons';
import { AltChatPanel } from './components/AltChatPanel';
import { AltPreviewCanvas } from './components/AltPreviewCanvas';
import { AltHistoryPanel } from './components/AltHistoryPanel';

const EXPERIENCE_MODES: ReadonlyArray<{
  id: ExperienceMode;
  label: string;
  shortLabel: string;
}> = [
  {
    id: 'desktop-fullscreen',
    label: 'Escritorio horizontal (30/70)',
    shortLabel: 'Escritorio',
  },
  {
    id: 'mobile-portrait',
    label: 'Móvil vertical (Portrait)',
    shortLabel: 'Móvil vertical',
  },
  {
    id: 'mobile-landscape',
    label: 'Móvil horizontal (Landscape)',
    shortLabel: 'Móvil horizontal',
  },
];

function getInitialExperience(): ExperienceMode {
  if (typeof window === 'undefined') {
    return 'desktop-fullscreen';
  }
  if (window.innerWidth >= 1024) {
    return 'desktop-fullscreen';
  }
  return window.innerWidth > window.innerHeight
    ? 'mobile-landscape'
    : 'mobile-portrait';
}

export function AltStudioApp() {
  const studioRootRef = useRef<HTMLDivElement | null>(null);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const draggingSplitterRef = useRef<boolean>(false);

  const [experience, setExperience] = useState<ExperienceMode>(
    getInitialExperience,
  );
  const [viewportWidth, setViewportWidth] = useState<ViewportPreset>(1440);
  const [zoomMode, setZoomMode] = useState<ZoomMode>('fit');
  const [zoomPercent, setZoomPercent] = useState<ZoomPercent>(50);
  const [fitPercent, setFitPercent] = useState<number>(48);
  const [scrollPercent, setScrollPercent] = useState<number>(0);
  const [isDragMode, setIsDragMode] = useState<boolean>(false);
  const [scrollInstruction, setScrollInstruction] =
    useState<ScrollInstruction | null>(null);

  const [activeVersion, setActiveVersion] = useState<VersionId>('A');
  const [compareMode, setCompareMode] = useState<CompareMode>('single');
  const [mobileTab, setMobileTab] = useState<MobileViewTab>('preview');
  const [isHistoryOpen, setIsHistoryOpen] = useState<boolean>(false);
  const [isCleanMode, setIsCleanMode] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [apiNotice, setApiNotice] = useState<string | null>(null);

  // Porcentajes ajustables: Escritorio ~30% Chat / 70% Preview; Móvil Landscape ~38% Chat / 62% Preview
  const [desktopChatRatio, setDesktopChatRatio] = useState<number>(30);
  const [landscapeChatRatio, setLandscapeChatRatio] = useState<number>(38);

  const [targetVersion, setTargetVersion] = useState<AITargetVersion>('A');
  const [messages, setMessages] =
    useState<AltChatMessage[]>(INITIAL_ALT_MESSAGES);
  const [selectedCheckpointByVersion, setSelectedCheckpointByVersion] =
    useState<Record<VersionId, string>>({
      A: 'cp-a3',
      B: 'cp-b2',
    });

  useEffect(() => {
    const onFullscreenChange = () => {
      const active = Boolean(document.fullscreenElement);
      setIsFullscreen(active);
      if (!active) {
        setIsCleanMode(false);
      }
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () =>
      document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  const triggerScroll = useCallback((action: ScrollAction, percent?: number) => {
    setScrollInstruction({
      id: Date.now() + Math.random(),
      action,
      percent,
    });
  }, []);

  const handleSendMessage = useCallback(
    (content: string, target: AITargetVersion) => {
      const time = new Date().toLocaleTimeString('es-ES', {
        hour: '2-digit',
        minute: '2-digit',
      });
      const userMessage: AltChatMessage = {
        id: `alt-u-${Date.now()}`,
        role: 'user',
        targetVersion: target,
        timestamp: time,
        content,
      };
      const assistantMessage: AltChatMessage = {
        id: `alt-a-${Date.now() + 1}`,
        role: 'assistant',
        targetVersion: target,
        timestamp: time,
        content:
          'Ejemplo de respuesta en la exploración visual alternativa. En implementación real, aquí se presentaría el Unified Diff para revisión antes de aplicarlo sobre ' +
          (target === 'both' ? 'A y B.' : `Diseño ${target}.`),
      };
      setMessages((prev) => [...prev, userMessage, assistantMessage]);
    },
    [],
  );

  const handleToggleFullscreen = useCallback(async () => {
    setApiNotice(null);
    if (document.fullscreenElement) {
      try {
        await document.exitFullscreen();
        setIsFullscreen(false);
        setIsCleanMode(false);
      } catch {
        setIsFullscreen(false);
        setIsCleanMode(false);
      }
      return;
    }

    const target = studioRootRef.current ?? document.documentElement;
    if (typeof target.requestFullscreen !== 'function') {
      setIsCleanMode(true);
      setApiNotice(
        'Fullscreen API no disponible; se activó Modo limpio para despejar la vista previa.',
      );
      return;
    }
    try {
      await target.requestFullscreen();
      setIsFullscreen(true);
      setIsCleanMode(true);
    } catch {
      setIsCleanMode(true);
      setApiNotice(
        'El entorno embebido bloqueó Fullscreen API; se activó Modo limpio como alternativa.',
      );
    }
  }, []);

  const handleExitExtendedView = useCallback(async () => {
    if (document.fullscreenElement) {
      try {
        await document.exitFullscreen();
      } catch {
        // fallback below
      }
    }
    setIsFullscreen(false);
    setIsCleanMode(false);
    setApiNotice(null);
  }, []);

  const handleSelectCheckpoint = useCallback((cp: AltCheckpoint) => {
    setSelectedCheckpointByVersion((prev) => ({
      ...prev,
      [cp.version]: cp.id,
    }));
    setActiveVersion(cp.version);
    setApiNotice(
      `Vista previa actualizada al ${cp.label} de Diseño ${cp.version}: "${cp.summary}".`,
    );
  }, []);

  // Control del separador ajustable (Escritorio y Móvil horizontal)
  const updateRatioFromClientX = useCallback(
    (clientX: number) => {
      const container = splitContainerRef.current;
      if (!container) {
        return;
      }
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) {
        return;
      }
      const pct = ((clientX - rect.left) / rect.width) * 100;
      if (experience === 'desktop-fullscreen') {
        setDesktopChatRatio(Math.min(Math.max(Math.round(pct), 22), 45));
      } else if (experience === 'mobile-landscape') {
        setLandscapeChatRatio(Math.min(Math.max(Math.round(pct), 28), 55));
      }
    },
    [experience],
  );

  const handleSplitterPointerDown = (
    event: PointerEvent<HTMLButtonElement>,
  ) => {
    draggingSplitterRef.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    updateRatioFromClientX(event.clientX);
  };

  const handleSplitterPointerMove = (
    event: PointerEvent<HTMLButtonElement>,
  ) => {
    if (!draggingSplitterRef.current) {
      return;
    }
    updateRatioFromClientX(event.clientX);
  };

  const handleSplitterPointerUp = (event: PointerEvent<HTMLButtonElement>) => {
    draggingSplitterRef.current = false;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handleSplitterKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const step = 2;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      if (experience === 'desktop-fullscreen') {
        setDesktopChatRatio((prev) => Math.max(prev - step, 22));
      } else {
        setLandscapeChatRatio((prev) => Math.max(prev - step, 28));
      }
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      if (experience === 'desktop-fullscreen') {
        setDesktopChatRatio((prev) => Math.min(prev + step, 45));
      } else {
        setLandscapeChatRatio((prev) => Math.min(prev + step, 55));
      }
    }
  };

  const checkpointA =
    SAMPLE_CHECKPOINTS.find(
      (cp) => cp.id === selectedCheckpointByVersion.A,
    ) ?? SAMPLE_CHECKPOINTS[0];
  const checkpointB =
    SAMPLE_CHECKPOINTS.find(
      (cp) => cp.id === selectedCheckpointByVersion.B,
    ) ?? SAMPLE_CHECKPOINTS[3];

  const showChrome = !isCleanMode && !isFullscreen;
  const activeRatio =
    experience === 'desktop-fullscreen' ? desktopChatRatio : landscapeChatRatio;

  return (
    <div
      ref={studioRootRef}
      className="flex h-dvh flex-col overflow-hidden bg-[#080808] text-[#F5F5F5]"
    >
      {/* Selector de exploración de las 3 experiencias (Móvil vertical, Móvil horizontal, Escritorio) */}
      {showChrome && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#242428] bg-[#0B0B0D] px-3 py-1.5 sm:px-4">
          <div className="flex items-center gap-2 text-xs">
            <span className="font-semibold text-[#F5F5F5]">
              Propuesta B · Exploración UX/UI
            </span>
            <span className="hidden text-[#A1A1AA] md:inline">
              · Compara los 3 formatos sin modificar la versión actual
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Seleccionar experiencia de pantalla a explorar"
              className="inline-flex rounded-lg border border-[#242428] bg-[#121214] p-0.5"
            >
              {EXPERIENCE_MODES.map((mode) => {
                const selected = experience === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => {
                      setExperience(mode.id);
                      setIsHistoryOpen(false);
                      if (mode.id === 'mobile-portrait') {
                        setCompareMode('single');
                      }
                    }}
                    aria-pressed={selected}
                    className={`inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-xs font-medium transition-colors ${
                      selected
                        ? 'border border-[#FF3B3B] bg-[#1C1C20] text-[#F5F5F5]'
                        : 'border border-transparent text-[#A1A1AA] hover:text-[#F5F5F5]'
                    }`}
                  >
                    {mode.id === 'desktop-fullscreen' && (
                      <MonitorIcon className="h-3.5 w-3.5" />
                    )}
                    {mode.id === 'mobile-portrait' && (
                      <SmartphoneIcon className="h-3.5 w-3.5" />
                    )}
                    {mode.id === 'mobile-landscape' && (
                      <SmartphoneLandscapeIcon className="h-3.5 w-3.5" />
                    )}
                    <span className="hidden sm:inline">{mode.label}</span>
                    <span className="sm:hidden">{mode.shortLabel}</span>
                  </button>
                );
              })}
            </div>

            <a
              href="/"
              className="inline-flex min-h-[36px] items-center whitespace-nowrap rounded-lg border border-[#242428] bg-[#121214] px-2.5 text-xs font-medium text-[#A1A1AA] transition-colors hover:border-[#A1A1AA] hover:text-[#F5F5F5]"
            >
              Ver interfaz actual
            </a>
          </div>
        </div>
      )}

      {apiNotice && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center justify-between gap-2 border-b border-[#242428] bg-[#18181B] px-4 py-1.5 text-xs text-[#F5F5F5]"
        >
          <span>{apiNotice}</span>
          <button
            type="button"
            onClick={() => setApiNotice(null)}
            className="min-h-[32px] px-2 text-xs text-[#A1A1AA] hover:text-[#F5F5F5]"
          >
            Cerrar
          </button>
        </div>
      )}

      {/* Barra accesible de salida cuando Modo limpio o Fullscreen está activo */}
      {(isCleanMode || isFullscreen) && (
        <div className="flex items-center justify-between gap-2 border-b border-[#242428] bg-[#121214] px-4 py-2">
          <div className="flex items-center gap-2 text-xs text-[#F5F5F5]">
            <EyeIcon className="h-4 w-4 text-[#FF3B3B]" />
            <span>
              {isFullscreen
                ? `Pantalla completa · ${SAMPLE_PROJECT_NAME}`
                : `Modo limpio · ${SAMPLE_PROJECT_NAME}`}
            </span>
          </div>
          <button
            type="button"
            onClick={handleExitExtendedView}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#FF3B3B] bg-[#1C1C20] px-3 text-xs font-medium text-[#F5F5F5] hover:bg-[#27272C]"
          >
            <MinimizeIcon className="h-4 w-4" />
            <span>
              {isFullscreen ? 'Salir de pantalla completa' : 'Salir de modo limpio'}
            </span>
          </button>
        </div>
      )}

      {/* ==================== 1. ESCRITORIO HORIZONTAL (30% CHAT / 70% PREVIEW) ==================== */}
      {experience === 'desktop-fullscreen' && (
        <div className="flex min-h-0 flex-1 flex-col">
          {showChrome && (
            <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#242428] bg-[#121214] px-4 py-2">
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#242428] bg-[#1C1C20]">
                  <MonitorIcon className="h-4 w-4 text-[#FF3B3B]" />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h1 className="truncate text-sm font-semibold text-[#F5F5F5]">
                      {SAMPLE_PROJECT_NAME}
                    </h1>
                    <span className="text-xs text-[#A1A1AA]">
                      · Desktop Preview Studio
                    </span>
                  </div>
                </div>
              </div>

              {/* Herramientas centradas: Resolución, Zoom y Comparación A/B */}
              <div className="flex flex-wrap items-center gap-2">
                <div
                  role="group"
                  aria-label="Resolución desktop"
                  className="inline-flex rounded-lg border border-[#242428] bg-[#09090B] p-0.5"
                >
                  {VIEWPORT_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setViewportWidth(preset)}
                      aria-pressed={viewportWidth === preset}
                      className={`tabular-nums min-h-[36px] rounded-md px-2.5 text-xs font-medium transition-colors ${
                        viewportWidth === preset
                          ? 'border border-[#FF3B3B] bg-[#1C1C20] text-[#F5F5F5]'
                          : 'border border-transparent text-[#A1A1AA] hover:text-[#F5F5F5]'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>

                <div
                  role="group"
                  aria-label="Zoom y ajuste automático"
                  className="inline-flex rounded-lg border border-[#242428] bg-[#09090B] p-0.5"
                >
                  <button
                    type="button"
                    onClick={() => setZoomMode('fit')}
                    aria-pressed={zoomMode === 'fit'}
                    className={`tabular-nums min-h-[36px] rounded-md px-2.5 text-xs font-medium transition-colors ${
                      zoomMode === 'fit'
                        ? 'border border-[#FF3B3B] bg-[#1C1C20] text-[#F5F5F5]'
                        : 'border border-transparent text-[#A1A1AA] hover:text-[#F5F5F5]'
                    }`}
                  >
                    Fit ({fitPercent}%)
                  </button>
                  {ZOOM_LEVELS.map((level) => (
                    <button
                      key={level}
                      type="button"
                      onClick={() => {
                        setZoomMode('manual');
                        setZoomPercent(level);
                      }}
                      aria-pressed={zoomMode === 'manual' && zoomPercent === level}
                      className={`tabular-nums min-h-[36px] rounded-md px-2 text-xs font-medium transition-colors ${
                        zoomMode === 'manual' && zoomPercent === level
                          ? 'border border-[#FF3B3B] bg-[#1C1C20] text-[#F5F5F5]'
                          : 'border border-transparent text-[#A1A1AA] hover:text-[#F5F5F5]'
                      }`}
                    >
                      {level}%
                    </button>
                  ))}
                </div>

                <div
                  role="group"
                  aria-label="Versiones A y B"
                  className="inline-flex rounded-lg border border-[#242428] bg-[#09090B] p-0.5"
                >
                  {(['A', 'B'] as const).map((v) => {
                    const selected =
                      compareMode === 'single' && activeVersion === v;
                    return (
                      <button
                        key={v}
                        type="button"
                        onClick={() => {
                          setActiveVersion(v);
                          setCompareMode('single');
                        }}
                        aria-pressed={selected}
                        className={`min-h-[36px] rounded-md px-2.5 text-xs font-medium transition-colors ${
                          selected
                            ? 'border border-[#FF3B3B] bg-[#1C1C20] text-[#F5F5F5]'
                            : 'border border-transparent text-[#A1A1AA] hover:text-[#F5F5F5]'
                        }`}
                      >
                        Diseño {v}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() =>
                      setCompareMode((prev) =>
                        prev === 'split' ? 'single' : 'split',
                      )
                    }
                    aria-pressed={compareMode === 'split'}
                    className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors ${
                      compareMode === 'split'
                        ? 'border border-[#FF3B3B] bg-[#1C1C20] text-[#F5F5F5]'
                        : 'border border-transparent text-[#A1A1AA] hover:text-[#F5F5F5]'
                    }`}
                  >
                    <ColumnsIcon className="h-3.5 w-3.5" />
                    <span>Comparar</span>
                  </button>
                </div>
              </div>

              {/* Acciones de historial, modo limpio y fullscreen */}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setIsHistoryOpen((prev) => !prev)}
                  aria-pressed={isHistoryOpen}
                  className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors ${
                    isHistoryOpen
                      ? 'border-[#FF3B3B] bg-[#1C1C20] text-[#F5F5F5]'
                      : 'border-[#242428] bg-[#1C1C20] text-[#F5F5F5] hover:border-[#A1A1AA]'
                  }`}
                >
                  <HistoryIcon className="h-3.5 w-3.5" />
                  <span>Historial</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsCleanMode(true)}
                  className="inline-flex min-h-[36px] items-center rounded-lg border border-[#242428] bg-[#1C1C20] px-2.5 text-xs font-medium text-[#F5F5F5] hover:border-[#A1A1AA]"
                >
                  Modo limpio
                </button>

                <button
                  type="button"
                  onClick={handleToggleFullscreen}
                  aria-label="Pantalla completa"
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#242428] bg-[#1C1C20] px-2.5 text-xs font-medium text-[#F5F5F5] hover:border-[#A1A1AA]"
                >
                  <MaximizeIcon className="h-3.5 w-3.5" />
                  <span>Pantalla completa</span>
                </button>
              </div>
            </header>
          )}

          <div
            ref={splitContainerRef}
            className="flex min-h-0 flex-1 overflow-hidden"
          >
            {showChrome && (
              <>
                <div
                  style={{ width: `${activeRatio}%` }}
                  className="flex min-h-0 min-w-[260px] shrink-0 flex-col border-r border-[#242428]"
                >
                  <AltChatPanel
                    messages={messages}
                    targetVersion={targetVersion}
                    onChangeTargetVersion={setTargetVersion}
                    onSendMessage={handleSendMessage}
                  />
                </div>

                <button
                  type="button"
                  role="separator"
                  aria-orientation="vertical"
                  aria-label={`Ajustar ancho del chat (${activeRatio}% actual)`}
                  aria-valuemin={22}
                  aria-valuemax={45}
                  aria-valuenow={activeRatio}
                  onPointerDown={handleSplitterPointerDown}
                  onPointerMove={handleSplitterPointerMove}
                  onPointerUp={handleSplitterPointerUp}
                  onPointerCancel={handleSplitterPointerUp}
                  onKeyDown={handleSplitterKeyDown}
                  className="group relative flex w-2 shrink-0 cursor-col-resize items-center justify-center bg-[#0B0B0D] transition-colors hover:bg-[#1C1C20]"
                >
                  <span className="h-10 w-0.5 rounded-full bg-[#323238] group-hover:bg-[#FF3B3B]" />
                </button>
              </>
            )}

            {/* ~70% Vista previa protagonista */}
            <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-[#080808]">
              <AltPreviewCanvas
                viewportWidth={viewportWidth}
                zoomMode={zoomMode}
                zoomPercent={zoomPercent}
                activeVersion={activeVersion}
                compareMode={compareMode}
                isDragMode={isDragMode}
                scrollInstruction={scrollInstruction}
                checkpointA={checkpointA}
                checkpointB={checkpointB}
                onMeasuredFitPercent={setFitPercent}
                onScrollPercentChange={setScrollPercent}
              />

              {/* Barra inferior sutil para scroll discreto en escritorio */}
              {showChrome && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#242428] bg-[#101012] px-4 py-1.5 text-xs text-[#A1A1AA]">
                  <div className="tabular-nums flex items-center gap-2">
                    <span>Proporción: {activeRatio}% Chat / {100 - activeRatio}% Preview</span>
                    <span>·</span>
                    <span>Scroll {scrollPercent}%</span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => triggerScroll('up')}
                      aria-label="Desplazar arriba"
                      className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-[#242428] bg-[#18181B] px-2 text-[#F5F5F5] hover:border-[#A1A1AA]"
                    >
                      <ArrowUpIcon className="h-3.5 w-3.5" />
                      <span>Arriba</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => triggerScroll('down')}
                      aria-label="Desplazar abajo"
                      className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-[#242428] bg-[#18181B] px-2 text-[#F5F5F5] hover:border-[#A1A1AA]"
                    >
                      <ArrowDownIcon className="h-3.5 w-3.5" />
                      <span>Abajo</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => triggerScroll('reset')}
                      aria-label="Reiniciar desplazamiento"
                      className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-[#242428] bg-[#18181B] px-2 text-[#F5F5F5] hover:border-[#A1A1AA]"
                    >
                      <RotateCcwIcon className="h-3.5 w-3.5" />
                      <span>Inicio</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsDragMode((prev) => !prev)}
                      aria-pressed={isDragMode}
                      className={`inline-flex min-h-[32px] items-center gap-1 rounded-md border px-2 ${
                        isDragMode
                          ? 'border-[#FF3B3B] bg-[#1C1C20] text-[#F5F5F5]'
                          : 'border-[#242428] bg-[#18181B] text-[#F5F5F5] hover:border-[#A1A1AA]'
                      }`}
                    >
                      <HandIcon className="h-3.5 w-3.5" />
                      <span>Arrastre</span>
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={scrollPercent}
                      onChange={(event) =>
                        triggerScroll('percent', Number(event.target.value))
                      }
                      aria-label="Porcentaje de scroll"
                      className="h-1.5 w-24 accent-[#FF3B3B]"
                    />
                  </div>
                </div>
              )}
            </div>

            <AltHistoryPanel
              isOpen={isHistoryOpen && showChrome}
              activeVersion={activeVersion}
              checkpoints={SAMPLE_CHECKPOINTS}
              selectedCheckpointByVersion={selectedCheckpointByVersion}
              onSelectCheckpoint={handleSelectCheckpoint}
              onClose={() => setIsHistoryOpen(false)}
            />
          </div>
        </div>
      )}

      {/* ==================== 2. MÓVIL VERTICAL (PORTRAIT) ==================== */}
      {experience === 'mobile-portrait' && (
        <div className="flex min-h-0 flex-1 items-center justify-center bg-[#060608] p-0 sm:p-4">
          <div className="relative flex h-full w-full max-w-[412px] flex-col overflow-hidden bg-[#080808] sm:max-h-[844px] sm:rounded-2xl sm:border sm:border-[#242428]">
            {/* Barra superior compacta */}
            {showChrome && (
              <header className="flex items-center justify-between gap-2 border-b border-[#242428] bg-[#121214] px-3 py-2">
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-[#F5F5F5]">
                    Nordik Forma
                  </div>
                  <div className="tabular-nums text-[11px] text-[#A1A1AA]">
                    Móvil vertical · {viewportWidth} px · {zoomMode === 'fit' ? `Fit ${fitPercent}%` : `${zoomPercent}%`}
                  </div>
                </div>

                <div className="flex items-center gap-1">
                  <div
                    role="group"
                    aria-label="Versión activa A o B"
                    className="inline-flex rounded-lg border border-[#242428] bg-[#09090B] p-0.5"
                  >
                    {(['A', 'B'] as const).map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => {
                          setActiveVersion(v);
                          setCompareMode('single');
                        }}
                        aria-pressed={activeVersion === v}
                        className={`min-h-[44px] min-w-[44px] rounded-md px-2 text-xs font-semibold ${
                          activeVersion === v
                            ? 'border border-[#FF3B3B] bg-[#1C1C20] text-[#F5F5F5]'
                            : 'border border-transparent text-[#A1A1AA]'
                        }`}
                      >
                        {v}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => setIsHistoryOpen((prev) => !prev)}
                    aria-label="Abrir historial de cambios"
                    aria-pressed={isHistoryOpen}
                    className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border ${
                      isHistoryOpen
                        ? 'border-[#FF3B3B] bg-[#1C1C20] text-[#F5F5F5]'
                        : 'border-[#242428] bg-[#1C1C20] text-[#F5F5F5]'
                    }`}
                  >
                    <HistoryIcon className="h-4 w-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsCleanMode(true)}
                    aria-label="Activar modo limpio"
                    className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-[#242428] bg-[#1C1C20] text-[#F5F5F5]"
                  >
                    <MaximizeIcon className="h-4 w-4" />
                  </button>
                </div>
              </header>
            )}

            {/* Contenido principal: Vista previa protagonista o Chat */}
            <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
              {isHistoryOpen && showChrome ? (
                <AltHistoryPanel
                  isOpen
                  activeVersion={activeVersion}
                  checkpoints={SAMPLE_CHECKPOINTS}
                  selectedCheckpointByVersion={selectedCheckpointByVersion}
                  onSelectCheckpoint={(cp) => {
                    handleSelectCheckpoint(cp);
                    setIsHistoryOpen(false);
                  }}
                  onClose={() => setIsHistoryOpen(false)}
                />
              ) : mobileTab === 'preview' || !showChrome ? (
                <AltPreviewCanvas
                  viewportWidth={viewportWidth}
                  zoomMode={zoomMode}
                  zoomPercent={zoomPercent}
                  activeVersion={activeVersion}
                  compareMode="single"
                  isDragMode={isDragMode}
                  scrollInstruction={scrollInstruction}
                  checkpointA={checkpointA}
                  checkpointB={checkpointB}
                  compactChrome
                  onMeasuredFitPercent={setFitPercent}
                  onScrollPercentChange={setScrollPercent}
                />
              ) : (
                <AltChatPanel
                  messages={messages}
                  targetVersion={targetVersion}
                  onChangeTargetVersion={setTargetVersion}
                  onSendMessage={handleSendMessage}
                />
              )}
            </div>

            {/* Barra inferior organizada: Resolución, Zoom y Pestañas Chat / Preview */}
            {showChrome && (
              <footer className="border-t border-[#242428] bg-[#121214] px-2.5 pb-2 pt-2">
                {mobileTab === 'preview' && (
                  <div className="mb-2 flex items-center justify-between gap-1.5 overflow-x-auto pb-0.5">
                    <div
                      role="group"
                      aria-label="Resolución"
                      className="inline-flex shrink-0 rounded-lg border border-[#242428] bg-[#09090B] p-0.5"
                    >
                      {VIEWPORT_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setViewportWidth(preset)}
                          aria-pressed={viewportWidth === preset}
                          className={`tabular-nums min-h-[44px] rounded-md px-2 text-xs font-medium ${
                            viewportWidth === preset
                              ? 'border border-[#FF3B3B] bg-[#1C1C20] text-[#F5F5F5]'
                              : 'border border-transparent text-[#A1A1AA]'
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>

                    <div
                      role="group"
                      aria-label="Zoom"
                      className="inline-flex shrink-0 rounded-lg border border-[#242428] bg-[#09090B] p-0.5"
                    >
                      <button
                        type="button"
                        onClick={() => setZoomMode('fit')}
                        aria-pressed={zoomMode === 'fit'}
                        className={`min-h-[44px] rounded-md px-2 text-xs font-medium ${
                          zoomMode === 'fit'
                            ? 'border border-[#FF3B3B] bg-[#1C1C20] text-[#F5F5F5]'
                            : 'border border-transparent text-[#A1A1AA]'
                        }`}
                      >
                        Fit
                      </button>
                      {ZOOM_LEVELS.map((level) => (
                        <button
                          key={level}
                          type="button"
                          onClick={() => {
                            setZoomMode('manual');
                            setZoomPercent(level);
                          }}
                          aria-pressed={zoomMode === 'manual' && zoomPercent === level}
                          className={`tabular-nums min-h-[44px] rounded-md px-2 text-xs font-medium ${
                            zoomMode === 'manual' && zoomPercent === level
                              ? 'border border-[#FF3B3B] bg-[#1C1C20] text-[#F5F5F5]'
                              : 'border border-transparent text-[#A1A1AA]'
                          }`}
                        >
                          {level}%
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div
                  role="tablist"
                  aria-label="Navegación principal móvil"
                  className="grid grid-cols-2 gap-2"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mobileTab === 'preview'}
                    onClick={() => {
                      setMobileTab('preview');
                      setIsHistoryOpen(false);
                    }}
                    className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border text-xs font-semibold transition-colors ${
                      mobileTab === 'preview'
                        ? 'border-[#FF3B3B] bg-[#1C1C20] text-[#F5F5F5]'
                        : 'border-[#242428] bg-[#09090B] text-[#A1A1AA]'
                    }`}
                  >
                    <MonitorIcon className="h-4 w-4" />
                    <span>Vista previa</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mobileTab === 'chat'}
                    onClick={() => {
                      setMobileTab('chat');
                      setIsHistoryOpen(false);
                    }}
                    className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border text-xs font-semibold transition-colors ${
                      mobileTab === 'chat'
                        ? 'border-[#FF3B3B] bg-[#1C1C20] text-[#F5F5F5]'
                        : 'border-[#242428] bg-[#09090B] text-[#A1A1AA]'
                    }`}
                  >
                    <MessageSquareIcon className="h-4 w-4" />
                    <span>Chat IA</span>
                  </button>
                </div>
              </footer>
            )}
          </div>
        </div>
      )}

      {/* ==================== 3. MÓVIL HORIZONTAL (LANDSCAPE) ==================== */}
      {experience === 'mobile-landscape' && (
        <div className="flex min-h-0 flex-1 items-center justify-center bg-[#060608] p-0 sm:p-4">
          <div className="flex h-full w-full max-w-[900px] flex-col overflow-hidden bg-[#080808] sm:max-h-[440px] sm:rounded-2xl sm:border sm:border-[#242428]">
            {/* Barra compacta en Landscape */}
            {showChrome && (
              <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[#242428] bg-[#121214] px-3 py-1">
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-semibold text-[#F5F5F5]">
                    Nordik Forma
                  </span>
                  <span className="tabular-nums text-[#A1A1AA]">
                    · {activeRatio}% / {100 - activeRatio}%
                  </span>
                </div>

                <div className="flex items-center gap-1.5 overflow-x-auto">
                  <div
                    role="group"
                    aria-label="Resolución compacta"
                    className="inline-flex rounded-md border border-[#242428] bg-[#09090B] p-0.5"
                  >
                    {VIEWPORT_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setViewportWidth(preset)}
                        aria-pressed={viewportWidth === preset}
                        className={`tabular-nums min-h-[44px] rounded px-2 text-[11px] font-medium ${
                          viewportWidth === preset
                            ? 'border border-[#FF3B3B] bg-[#1C1C20] text-[#F5F5F5]'
                            : 'border border-transparent text-[#A1A1AA]'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setZoomMode((prev) => (prev === 'fit' ? 'manual' : 'fit'))
                    }
                    className="tabular-nums min-h-[44px] rounded-md border border-[#242428] bg-[#1C1C20] px-2.5 text-[11px] font-medium text-[#F5F5F5]"
                  >
                    {zoomMode === 'fit' ? `Fit (${fitPercent}%)` : `${zoomPercent}%`}
                  </button>

                  <div
                    role="group"
                    aria-label="Selector A y B compacto"
                    className="inline-flex rounded-md border border-[#242428] bg-[#09090B] p-0.5"
                  >
                    {(['A', 'B'] as const).map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => {
                          setActiveVersion(v);
                          setCompareMode('single');
                        }}
                        aria-pressed={
                          compareMode === 'single' && activeVersion === v
                        }
                        className={`min-h-[44px] min-w-[44px] rounded px-2 text-[11px] font-semibold ${
                          compareMode === 'single' && activeVersion === v
                            ? 'border border-[#FF3B3B] bg-[#1C1C20] text-[#F5F5F5]'
                            : 'border border-transparent text-[#A1A1AA]'
                        }`}
                      >
                        {v}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => setIsCleanMode(true)}
                    aria-label="Modo limpio"
                    className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-[#242428] bg-[#1C1C20] px-2 text-[11px] font-medium text-[#F5F5F5]"
                  >
                    <MaximizeIcon className="h-3.5 w-3.5" />
                  </button>
                </div>
              </header>
            )}

            {/* Chat izquierda + Separador ajustable + Preview derecha */}
            <div
              ref={splitContainerRef}
              className="flex min-h-0 flex-1 overflow-hidden"
            >
              {showChrome && (
                <>
                  <div
                    style={{ width: `${activeRatio}%` }}
                    className="flex min-h-0 min-w-[200px] shrink-0 flex-col border-r border-[#242428]"
                  >
                    <AltChatPanel
                      messages={messages}
                      targetVersion={targetVersion}
                      compact
                      onChangeTargetVersion={setTargetVersion}
                      onSendMessage={handleSendMessage}
                    />
                  </div>

                  <button
                    type="button"
                    role="separator"
                    aria-orientation="vertical"
                    aria-label={`Separador ajustable entre chat y vista previa (${activeRatio}% actual)`}
                    aria-valuemin={28}
                    aria-valuemax={55}
                    aria-valuenow={activeRatio}
                    onPointerDown={handleSplitterPointerDown}
                    onPointerMove={handleSplitterPointerMove}
                    onPointerUp={handleSplitterPointerUp}
                    onPointerCancel={handleSplitterPointerUp}
                    onKeyDown={handleSplitterKeyDown}
                    className="group flex w-2.5 shrink-0 cursor-col-resize items-center justify-center bg-[#0B0B0D] hover:bg-[#1C1C20]"
                  >
                    <span className="h-8 w-0.5 rounded-full bg-[#323238] group-hover:bg-[#FF3B3B]" />
                  </button>
                </>
              )}

              <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-[#080808]">
                <AltPreviewCanvas
                  viewportWidth={viewportWidth}
                  zoomMode={zoomMode}
                  zoomPercent={zoomPercent}
                  activeVersion={activeVersion}
                  compareMode="single"
                  isDragMode={isDragMode}
                  scrollInstruction={scrollInstruction}
                  checkpointA={checkpointA}
                  checkpointB={checkpointB}
                  compactChrome
                  onMeasuredFitPercent={setFitPercent}
                  onScrollPercentChange={setScrollPercent}
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
