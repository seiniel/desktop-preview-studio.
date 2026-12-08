import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent,
  type RefObject,
} from 'react';
import type {
  ABViewMode,
  ScrollCommand,
  ScrollMetrics,
  VersionId,
  ViewportPreset,
  ZoomMode,
  ZoomPercent,
} from '../types/studio';
import {
  DESKTOP_STAGE_BASE_HEIGHT,
  SCROLL_STEP_PX,
  calculateFitScale,
  clampPercent,
  formatScalePercent,
} from '../features/preview/viewportPresets';
import { EyeIcon, MinimizeIcon } from './Icons';

interface PreviewStageProps {
  stageContainerRef: RefObject<HTMLDivElement | null>;
  viewportWidth: ViewportPreset;
  zoomMode: ZoomMode;
  zoomPercent: ZoomPercent;
  activeVersion: VersionId;
  abViewMode: ABViewMode;
  isDesktopLayout: boolean;
  isFullscreen: boolean;
  isCleanMode: boolean;
  isDragMode: boolean;
  scrollCommand: ScrollCommand | null;
  onEffectiveScaleChange: (scalePercent: number) => void;
  onScrollMetricsChange: (metrics: ScrollMetrics) => void;
  onExitExtendedView: () => void;
}

interface PreviewPaneProps {
  version: VersionId;
  viewportWidth: ViewportPreset;
  zoomMode: ZoomMode;
  zoomPercent: ZoomPercent;
  isDragMode: boolean;
  scrollCommand: ScrollCommand | null;
  isPrimaryForMetrics: boolean;
  onScaleMeasured?: (scalePercent: number) => void;
  onMetricsUpdate?: (metrics: ScrollMetrics) => void;
}

const BLUEPRINT_SECTIONS = [
  {
    id: '0',
    percent: '0 %',
    title: 'Encabezado desktop real',
    description:
      'Espacio reservado para cabecera, navegación superior y hero del diseño importado.',
  },
  {
    id: '25',
    percent: '25 %',
    title: 'Área principal de contenido',
    description:
      'Los archivos HTML, CSS y JavaScript se ejecutarán dentro de un iframe aislado (sandbox="allow-scripts") en Fases 2–3.',
  },
  {
    id: '50',
    percent: '50 %',
    title: 'Referencia intermedia de maquetación',
    description:
      'El ancho CSS interno conserva el preset exacto seleccionado sin transformarse en diseño móvil responsive.',
  },
  {
    id: '75',
    percent: '75 %',
    title: 'Bloque inferior y grillas secundarias',
    description:
      'Usa Arriba, Abajo, Inicio, Final, Reinicio, Arrastre o Porcentaje para comprobar el desplazamiento sobre la altura completa.',
  },
  {
    id: '100',
    percent: '100 %',
    title: 'Pie del lienzo desktop',
    description:
      'Final del lienzo base de Fase 1 (sin persistencia IndexedDB ni backend Gemini activos todavía).',
  },
];

function PreviewPane({
  version,
  viewportWidth,
  zoomMode,
  zoomPercent,
  isDragMode,
  scrollCommand,
  isPrimaryForMetrics,
  onScaleMeasured,
  onMetricsUpdate,
}: PreviewPaneProps) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    startY: number;
    initialScrollLeft: number;
    initialScrollTop: number;
  }>({
    active: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    initialScrollLeft: 0,
    initialScrollTop: 0,
  });

  const [containerWidth, setContainerWidth] = useState<number>(0);
  const [localMetrics, setLocalMetrics] = useState<ScrollMetrics>({
    scrollTop: 0,
    scrollLeft: 0,
    scrollPercentY: 0,
    maxScrollY: 0,
    maxScrollX: 0,
  });
  const [isDraggingNow, setIsDraggingNow] = useState<boolean>(false);

  useEffect(() => {
    const element = scrollerRef.current;
    if (!element) {
      return;
    }

    const updateWidth = () => {
      setContainerWidth(element.clientWidth);
    };

    updateWidth();

    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateWidth);
      return () => window.removeEventListener('resize', updateWidth);
    }

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) {
        setContainerWidth(entry.contentRect.width);
      }
    });

    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const computedScale =
    zoomMode === 'fit'
      ? calculateFitScale(containerWidth, viewportWidth)
      : zoomPercent / 100;

  const scalePercent = formatScalePercent(computedScale);

  useEffect(() => {
    if (isPrimaryForMetrics && onScaleMeasured) {
      onScaleMeasured(scalePercent);
    }
  }, [isPrimaryForMetrics, onScaleMeasured, scalePercent]);

  const emitScrollMetrics = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller) {
      return;
    }
    const maxScrollY = Math.max(scroller.scrollHeight - scroller.clientHeight, 0);
    const maxScrollX = Math.max(scroller.scrollWidth - scroller.clientWidth, 0);
    const scrollPercentY =
      maxScrollY > 0
        ? clampPercent((scroller.scrollTop / maxScrollY) * 100)
        : 0;

    const nextMetrics: ScrollMetrics = {
      scrollTop: Math.round(scroller.scrollTop),
      scrollLeft: Math.round(scroller.scrollLeft),
      scrollPercentY,
      maxScrollY,
      maxScrollX,
    };

    setLocalMetrics(nextMetrics);
    if (isPrimaryForMetrics && onMetricsUpdate) {
      onMetricsUpdate(nextMetrics);
    }
  }, [isPrimaryForMetrics, onMetricsUpdate]);

  useEffect(() => {
    emitScrollMetrics();
  }, [emitScrollMetrics, viewportWidth, computedScale]);

  useEffect(() => {
    if (!scrollCommand) {
      return;
    }
    const scroller = scrollerRef.current;
    if (!scroller) {
      return;
    }
    const maxScrollY = Math.max(scroller.scrollHeight - scroller.clientHeight, 0);

    switch (scrollCommand.type) {
      case 'up':
        scroller.scrollBy({ top: -SCROLL_STEP_PX, behavior: 'smooth' });
        break;
      case 'down':
        scroller.scrollBy({ top: SCROLL_STEP_PX, behavior: 'smooth' });
        break;
      case 'top':
        scroller.scrollTo({ top: 0, behavior: 'smooth' });
        break;
      case 'bottom':
        scroller.scrollTo({ top: maxScrollY, behavior: 'smooth' });
        break;
      case 'reset':
        scroller.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
        break;
      case 'percent': {
        const targetPercent = clampPercent(scrollCommand.percent ?? 0);
        const nextTop = Math.round((targetPercent / 100) * maxScrollY);
        scroller.scrollTo({ top: nextTop, behavior: 'auto' });
        break;
      }
    }
  }, [scrollCommand]);

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (!isDragMode) {
      return;
    }
    const scroller = scrollerRef.current;
    if (!scroller) {
      return;
    }

    dragStateRef.current = {
      active: true,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      initialScrollLeft: scroller.scrollLeft,
      initialScrollTop: scroller.scrollTop,
    };
    setIsDraggingNow(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag.active) {
      return;
    }
    const scroller = scrollerRef.current;
    if (!scroller) {
      return;
    }
    const deltaX = event.clientX - drag.startX;
    const deltaY = event.clientY - drag.startY;
    scroller.scrollLeft = drag.initialScrollLeft - deltaX;
    scroller.scrollTop = drag.initialScrollTop - deltaY;
  };

  const handlePointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag.active) {
      return;
    }
    drag.active = false;
    drag.pointerId = null;
    setIsDraggingNow(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const scaledWidth = Math.max(Math.round(viewportWidth * computedScale), 1);
  const scaledHeight = Math.max(
    Math.round(DESKTOP_STAGE_BASE_HEIGHT * computedScale),
    1,
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-[#2A2A2A] bg-[#080808]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2A2A2A] bg-[#151515] px-3 py-2 text-xs">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-[#F5F5F5]">
            Diseño {version}
          </span>
          <span className="text-[#A1A1AA]">· Lienzo base (Fase 1)</span>
        </div>
        <div className="tabular-nums text-[#A1A1AA]">
          {viewportWidth} × {DESKTOP_STAGE_BASE_HEIGHT} px · Escala{' '}
          {scalePercent}% {zoomMode === 'fit' ? '(Fit)' : ''} · Scroll{' '}
          {localMetrics.scrollPercentY}%
        </div>
      </div>

      <div
        ref={scrollerRef}
        onScroll={emitScrollMetrics}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        tabIndex={0}
        aria-label={`Área de vista previa desktop del Diseño ${version}, ancho ${viewportWidth} píxeles, escala ${scalePercent} por ciento`}
        className={`studio-scrollbar relative min-h-0 flex-1 overflow-auto bg-[#080808] p-3 ${
          isDragMode
            ? isDraggingNow
              ? 'cursor-grabbing select-none touch-none'
              : 'cursor-grab select-none touch-none'
            : ''
        }`}
      >
        <div
          className="mx-auto overflow-hidden rounded-lg border border-[#2A2A2A] bg-[#151515]"
          style={{ width: scaledWidth, height: scaledHeight }}
        >
          <div
            style={{
              width: viewportWidth,
              height: DESKTOP_STAGE_BASE_HEIGHT,
              transform: `scale(${computedScale})`,
              transformOrigin: 'top left',
            }}
            className="flex flex-col justify-between bg-[#151515] p-12 text-[#F5F5F5]"
          >
            <div className="flex items-start justify-between border-b border-[#2A2A2A] pb-8">
              <div>
                <p className="text-sm font-medium uppercase tracking-wider text-[#A1A1AA]">
                  Vista previa de escritorio aislada · Variante {version}
                </p>
                <h2 className="mt-2 text-4xl font-semibold tracking-tight text-[#F5F5F5]">
                  Sin proyecto HTML/CSS/JS cargado todavía
                </h2>
                <p className="mt-3 max-w-3xl text-lg text-[#A1A1AA]">
                  Este lienzo mantiene un ancho CSS real de {viewportWidth} px
                  escalado visualmente para comprobar resolución, zoom, ajuste
                  Fit, orientación y desplazamiento en pantalla.
                </p>
              </div>
              <div className="rounded-xl border border-[#2A2A2A] bg-[#202020] px-5 py-4 text-right">
                <div className="text-sm text-[#A1A1AA]">Dimensiones CSS</div>
                <div className="tabular-nums mt-1 text-2xl font-semibold text-[#F5F5F5]">
                  {viewportWidth} × {DESKTOP_STAGE_BASE_HEIGHT} px
                </div>
              </div>
            </div>

            <div className="my-10 grid grid-cols-1 gap-8">
              {BLUEPRINT_SECTIONS.map((section) => (
                <article
                  key={section.id}
                  className="rounded-xl border border-[#2A2A2A] bg-[#202020] p-8"
                >
                  <div className="flex items-center justify-between gap-4">
                    <h3 className="text-2xl font-semibold text-[#F5F5F5]">
                      {section.title}
                    </h3>
                    <span className="tabular-nums text-base font-medium text-[#A1A1AA]">
                      Referencia vertical {section.percent}
                    </span>
                  </div>
                  <p className="mt-3 text-lg text-[#A1A1AA]">
                    {section.description}
                  </p>
                </article>
              ))}
            </div>

            <div className="flex items-center justify-between border-t border-[#2A2A2A] pt-6 text-base text-[#A1A1AA]">
              <span>
                Fase 1 · Interfaz base sin importación, iframe ni backend
                conectados
              </span>
              <span className="tabular-nums">
                Diseño {version} · {viewportWidth} px
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function PreviewStage({
  stageContainerRef,
  viewportWidth,
  zoomMode,
  zoomPercent,
  activeVersion,
  abViewMode,
  isDesktopLayout,
  isFullscreen,
  isCleanMode,
  isDragMode,
  scrollCommand,
  onEffectiveScaleChange,
  onScrollMetricsChange,
  onExitExtendedView,
}: PreviewStageProps) {
  const isSplitActive = isDesktopLayout && abViewMode === 'split';

  return (
    <div
      ref={stageContainerRef}
      className="relative flex min-h-0 flex-1 flex-col bg-[#080808] p-2 sm:p-3"
    >
      {(isFullscreen || isCleanMode) && (
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#2A2A2A] bg-[#151515] px-3 py-2">
          <div className="flex items-center gap-2 text-xs text-[#F5F5F5]">
            <EyeIcon className="h-4 w-4 text-[#FF3B3B]" />
            <span>
              {isFullscreen
                ? 'Pantalla completa activa'
                : 'Modo limpio activo (barras secundarias ocultas)'}
            </span>
          </div>
          <button
            type="button"
            onClick={onExitExtendedView}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#FF3B3B] bg-[#202020] px-3 text-xs font-medium text-[#F5F5F5] transition-colors hover:bg-[#2A2A2A]"
          >
            <MinimizeIcon className="h-4 w-4" />
            <span>
              {isFullscreen
                ? 'Salir de pantalla completa'
                : 'Salir de modo limpio'}
            </span>
          </button>
        </div>
      )}

      {isSplitActive ? (
        <div className="grid min-h-0 flex-1 grid-cols-2 gap-3">
          <PreviewPane
            version="A"
            viewportWidth={viewportWidth}
            zoomMode={zoomMode}
            zoomPercent={zoomPercent}
            isDragMode={isDragMode}
            scrollCommand={scrollCommand}
            isPrimaryForMetrics
            onScaleMeasured={onEffectiveScaleChange}
            onMetricsUpdate={onScrollMetricsChange}
          />
          <PreviewPane
            version="B"
            viewportWidth={viewportWidth}
            zoomMode={zoomMode}
            zoomPercent={zoomPercent}
            isDragMode={isDragMode}
            scrollCommand={scrollCommand}
            isPrimaryForMetrics={false}
          />
        </div>
      ) : (
        <PreviewPane
          version={activeVersion}
          viewportWidth={viewportWidth}
          zoomMode={zoomMode}
          zoomPercent={zoomPercent}
          isDragMode={isDragMode}
          scrollCommand={scrollCommand}
          isPrimaryForMetrics
          onScaleMeasured={onEffectiveScaleChange}
          onMetricsUpdate={onScrollMetricsChange}
        />
      )}
    </div>
  );
}
