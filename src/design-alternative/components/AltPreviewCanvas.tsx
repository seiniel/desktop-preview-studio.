import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent,
} from 'react';
import type {
  AltCheckpoint,
  CompareMode,
  ScrollInstruction,
  VersionId,
  ViewportPreset,
  ZoomMode,
  ZoomPercent,
} from '../types';
import { SampleWebsitePreview } from './SampleWebsitePreview';

interface AltPreviewCanvasProps {
  viewportWidth: ViewportPreset;
  zoomMode: ZoomMode;
  zoomPercent: ZoomPercent;
  activeVersion: VersionId;
  compareMode: CompareMode;
  isDragMode: boolean;
  scrollInstruction: ScrollInstruction | null;
  checkpointA: AltCheckpoint;
  checkpointB: AltCheckpoint;
  compactChrome?: boolean;
  onMeasuredFitPercent?: (percent: number) => void;
  onScrollPercentChange?: (percent: number) => void;
}

interface CanvasPaneProps {
  version: VersionId;
  viewportWidth: ViewportPreset;
  zoomMode: ZoomMode;
  zoomPercent: ZoomPercent;
  isDragMode: boolean;
  scrollInstruction: ScrollInstruction | null;
  checkpoint: AltCheckpoint;
  compactChrome: boolean;
  reportMetrics: boolean;
  onFitPercent?: (percent: number) => void;
  onScrollPercent?: (percent: number) => void;
}

const SAMPLE_SITE_HEIGHT = 1880;

function computeFitScale(
  containerWidth: number,
  viewportWidth: ViewportPreset,
): number {
  if (containerWidth <= 0) {
    return 0.25;
  }
  const usable = Math.max(containerWidth - 24, 140);
  return Math.min(Math.max(usable / viewportWidth, 0.14), 1);
}

function CanvasPane({
  version,
  viewportWidth,
  zoomMode,
  zoomPercent,
  isDragMode,
  scrollInstruction,
  checkpoint,
  compactChrome,
  reportMetrics,
  onFitPercent,
  onScrollPercent,
}: CanvasPaneProps) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    left: number;
    top: number;
  }>({ active: false, startX: 0, startY: 0, left: 0, top: 0 });

  const [containerWidth, setContainerWidth] = useState<number>(0);
  const [scrollPct, setScrollPct] = useState<number>(0);
  const [draggingNow, setDraggingNow] = useState<boolean>(false);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) {
      return;
    }

    const measure = () => setContainerWidth(el.clientWidth);
    measure();

    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }

    const observer = new ResizeObserver((entries) => {
      const first = entries[0];
      if (first) {
        setContainerWidth(first.contentRect.width);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const fitScale = computeFitScale(containerWidth, viewportWidth);
  const scale = zoomMode === 'fit' ? fitScale : zoomPercent / 100;
  const scalePct = Math.round(scale * 100);

  useEffect(() => {
    if (reportMetrics && onFitPercent) {
      onFitPercent(Math.round(fitScale * 100));
    }
  }, [fitScale, onFitPercent, reportMetrics]);

  const updateScroll = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller) {
      return;
    }
    const maxY = Math.max(scroller.scrollHeight - scroller.clientHeight, 0);
    const pct =
      maxY > 0 ? Math.min(Math.round((scroller.scrollTop / maxY) * 100), 100) : 0;
    setScrollPct(pct);
    if (reportMetrics && onScrollPercent) {
      onScrollPercent(pct);
    }
  }, [onScrollPercent, reportMetrics]);

  useEffect(() => {
    updateScroll();
  }, [updateScroll, scale, viewportWidth]);

  useEffect(() => {
    if (!scrollInstruction || !scrollerRef.current) {
      return;
    }
    const scroller = scrollerRef.current;
    const maxY = Math.max(scroller.scrollHeight - scroller.clientHeight, 0);

    switch (scrollInstruction.action) {
      case 'up':
        scroller.scrollBy({ top: -220, behavior: 'smooth' });
        break;
      case 'down':
        scroller.scrollBy({ top: 220, behavior: 'smooth' });
        break;
      case 'top':
        scroller.scrollTo({ top: 0, behavior: 'smooth' });
        break;
      case 'bottom':
        scroller.scrollTo({ top: maxY, behavior: 'smooth' });
        break;
      case 'reset':
        scroller.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
        break;
      case 'percent': {
        const target = Math.min(
          Math.max(scrollInstruction.percent ?? 0, 0),
          100,
        );
        scroller.scrollTo({
          top: Math.round((target / 100) * maxY),
          behavior: 'auto',
        });
        break;
      }
    }
  }, [scrollInstruction]);

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (!isDragMode || !scrollerRef.current) {
      return;
    }
    dragRef.current = {
      active: true,
      startX: event.clientX,
      startY: event.clientY,
      left: scrollerRef.current.scrollLeft,
      top: scrollerRef.current.scrollTop,
    };
    setDraggingNow(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag.active || !scrollerRef.current) {
      return;
    }
    scrollerRef.current.scrollLeft = drag.left - (event.clientX - drag.startX);
    scrollerRef.current.scrollTop = drag.top - (event.clientY - drag.startY);
  };

  const handlePointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) {
      return;
    }
    dragRef.current.active = false;
    setDraggingNow(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const scaledW = Math.max(Math.round(viewportWidth * scale), 1);
  const scaledH = Math.max(Math.round(SAMPLE_SITE_HEIGHT * scale), 1);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-[#242428] bg-[#070709]">
      <div
        className={`flex items-center justify-between gap-2 border-b border-[#242428] bg-[#101012] text-xs ${
          compactChrome ? 'px-2.5 py-1.5' : 'px-3.5 py-2'
        }`}
      >
        <div className="flex items-center gap-2">
          <span className="font-semibold text-[#F5F5F5]">Diseño {version}</span>
          <span className="text-[#A1A1AA]">· {checkpoint.label}</span>
        </div>
        <span className="tabular-nums text-[#A1A1AA]">
          {viewportWidth} px · {scalePct}% · {scrollPct}%
        </span>
      </div>

      <div
        ref={scrollerRef}
        onScroll={updateScroll}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        tabIndex={0}
        aria-label={`Vista previa de Nordik Forma, Diseño ${version}, ${viewportWidth} px`}
        className={`studio-scrollbar relative min-h-0 flex-1 overflow-auto bg-[#070709] ${
          compactChrome ? 'p-2' : 'p-3 sm:p-4'
        } ${
          isDragMode
            ? draggingNow
              ? 'cursor-grabbing select-none touch-none'
              : 'cursor-grab select-none touch-none'
            : ''
        }`}
      >
        <div
          className="mx-auto overflow-hidden rounded-lg border border-[#242428] bg-[#101012]"
          style={{ width: scaledW, height: scaledH }}
        >
          <div
            style={{
              width: viewportWidth,
              minHeight: SAMPLE_SITE_HEIGHT,
              transform: `scale(${scale})`,
              transformOrigin: 'top left',
            }}
          >
            <SampleWebsitePreview
              version={version}
              viewportWidth={viewportWidth}
              activeCheckpoint={checkpoint}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

export function AltPreviewCanvas({
  viewportWidth,
  zoomMode,
  zoomPercent,
  activeVersion,
  compareMode,
  isDragMode,
  scrollInstruction,
  checkpointA,
  checkpointB,
  compactChrome = false,
  onMeasuredFitPercent,
  onScrollPercentChange,
}: AltPreviewCanvasProps) {
  if (compareMode === 'split') {
    return (
      <div
        className={`grid min-h-0 flex-1 grid-cols-2 ${
          compactChrome ? 'gap-2 p-2' : 'gap-3 p-3'
        }`}
      >
        <CanvasPane
          version="A"
          viewportWidth={viewportWidth}
          zoomMode={zoomMode}
          zoomPercent={zoomPercent}
          isDragMode={isDragMode}
          scrollInstruction={scrollInstruction}
          checkpoint={checkpointA}
          compactChrome={compactChrome}
          reportMetrics
          onFitPercent={onMeasuredFitPercent}
          onScrollPercent={onScrollPercentChange}
        />
        <CanvasPane
          version="B"
          viewportWidth={viewportWidth}
          zoomMode={zoomMode}
          zoomPercent={zoomPercent}
          isDragMode={isDragMode}
          scrollInstruction={scrollInstruction}
          checkpoint={checkpointB}
          compactChrome={compactChrome}
          reportMetrics={false}
        />
      </div>
    );
  }

  return (
    <div
      className={`flex min-h-0 flex-1 flex-col ${
        compactChrome ? 'p-1.5' : 'p-3'
      }`}
    >
      <CanvasPane
        version={activeVersion}
        viewportWidth={viewportWidth}
        zoomMode={zoomMode}
        zoomPercent={zoomPercent}
        isDragMode={isDragMode}
        scrollInstruction={scrollInstruction}
        checkpoint={activeVersion === 'A' ? checkpointA : checkpointB}
        compactChrome={compactChrome}
        reportMetrics
        onFitPercent={onMeasuredFitPercent}
        onScrollPercent={onScrollPercentChange}
      />
    </div>
  );
}
