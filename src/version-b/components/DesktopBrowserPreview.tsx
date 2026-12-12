import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import type {
  CompareMode,
  StoredBlobRecord,
  VersionBProject,
  VersionId,
  ViewportPreset,
  ZoomMode,
  ZoomPercent,
} from '../types';
import {
  PREVIEW_PROTOCOL_CHANNEL,
  PREVIEW_PROTOCOL_VERSION,
  type PreviewStatus,
  type ScrollCommandAction,
} from '../../types/previewProtocol';
import {
  parseIframeToStudioMessage,
  postMessageToIframe,
} from '../../features/preview/postMessageBridge';
import { buildStaticPreviewBundleAsync } from '../../features/preview/previewBundler';
import { buildSamplePreviewHtml } from '../../features/preview/samplePreviewDocuments';
import { getVersionSummary } from '../../features/versions/versionManager';
import { ABCompare } from './ABCompare';
import {
  AlertTriangleIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  ChevronsDownIcon,
  ChevronsUpIcon,
  GlobeIcon,
  HandIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  ShieldAlertIcon,
} from './VersionBIcons';

interface DesktopBrowserPreviewProps {
  project?: VersionBProject | null;
  blobsByHash?: Map<string, StoredBlobRecord>;
  viewportWidth: ViewportPreset;
  zoomMode: ZoomMode;
  zoomPercent: ZoomPercent;
  activeVersion: VersionId;
  compareMode: CompareMode;
  isMobilePortrait: boolean;
  compactHeader?: boolean;
  centeredFrame?: boolean;
  fitHeroVertically?: boolean;
  showCompactVersionTabs?: boolean;
  onFitScaleComputed?: (percent: number) => void;
  onScrollPercentChange?: (percent: number) => void;
  onAuthorizeExternalScript?: (scriptUrl: string) => void;
  onSelectVersion?: (version: VersionId) => void;
  onOpenCheckpointsForVersion?: (version: VersionId) => void;
  onRequestDuplicate?: (
    sourceVersion: VersionId,
    targetVersion: VersionId,
  ) => void;
  onOpenImport?: () => void;
}

interface BrowserWindowPaneProps {
  project?: VersionBProject | null;
  blobsByHash?: Map<string, StoredBlobRecord>;
  version: VersionId;
  viewportWidth: ViewportPreset;
  zoomMode: ZoomMode;
  zoomPercent: ZoomPercent;
  compactHeader: boolean;
  fitHeroVertically: boolean;
  reportMetrics: boolean;
  showCompactVersionTabs?: boolean;
  onFitComputed?: (percent: number) => void;
  onScrollComputed?: (percent: number) => void;
  onAuthorizeExternalScript?: (scriptUrl: string) => void;
  onSelectVersion?: (version: VersionId) => void;
}

function BrowserWindowPane({
  project,
  blobsByHash,
  version,
  viewportWidth,
  zoomMode,
  zoomPercent,
  compactHeader,
  fitHeroVertically,
  reportMetrics,
  showCompactVersionTabs = false,
  onFitComputed,
  onScrollComputed,
  onAuthorizeExternalScript,
  onSelectVersion,
}: BrowserWindowPaneProps) {
  const previewId = useId();
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const dragPointerRef = useRef<{
    active: boolean;
    pointerId: number;
    lastX: number;
    lastY: number;
  }>({ active: false, pointerId: -1, lastX: 0, lastY: 0 });

  const [containerSize, setContainerSize] = useState<{
    width: number;
    height: number;
  }>({ width: 0, height: 0 });
  const [heroHeight, setHeroHeight] = useState<number>(800);
  const [scrollPct, setScrollPct] = useState<number>(0);
  const [previewStatus, setPreviewStatus] = useState<PreviewStatus>('loading');
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const [dragMode, setDragMode] = useState<boolean>(false);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [scrollBarOpen, setScrollBarOpen] = useState<boolean>(!compactHeader);
  const [reloadNonce, setReloadNonce] = useState<number>(0);

  const [bundledHtml, setBundledHtml] = useState<string>('');
  const [blockedExternalCss, setBlockedExternalCss] = useState<string[]>([]);
  const [blockedExternalScripts, setBlockedExternalScripts] = useState<
    string[]
  >([]);
  const [previewWarnings, setPreviewWarnings] = useState<string[]>([]);

  const studioOrigin =
    typeof window !== 'undefined' ? window.location.origin : '*';

  const isExternalUrl =
    project?.sourceKind === 'external-url' && Boolean(project.externalUrl);
  const versionObj = project?.versions?.[version];
  const hasProjectFiles =
    project?.sourceKind !== 'external-url' &&
    Boolean(versionObj && versionObj.files.length > 0);
  const isSampleFallback =
    project?.sourceKind === 'sample' && !isExternalUrl && !hasProjectFiles;
  const isBlankEmpty =
    !isExternalUrl && !hasProjectFiles && !isSampleFallback;

  // Construir documento aislado para archivos del proyecto, muestra legacy o estado vacío sin contenido ficticio
  useEffect(() => {
    if (isExternalUrl) {
      setBundledHtml('');
      setBlockedExternalCss([]);
      setBlockedExternalScripts([]);
      setPreviewWarnings([]);
      setPreviewStatus('loading');
      setRuntimeError(null);
      setScrollPct(0);
      if (reportMetrics && onScrollComputed) {
        onScrollComputed(0);
      }
      return;
    }

    if (hasProjectFiles && versionObj) {
      let cancelled = false;
      let createdObjectUrls: string[] = [];

      void buildStaticPreviewBundleAsync({
        version: versionObj,
        blobsByHash: blobsByHash ?? new Map(),
        previewId,
        studioOrigin,
        allowedExternalScripts: project?.allowedExternalScripts ?? [],
      }).then((result) => {
        if (cancelled) {
          for (const url of result.objectUrls) {
            URL.revokeObjectURL(url);
          }
          return;
        }
        createdObjectUrls = result.objectUrls;
        setBundledHtml(result.html);
        setBlockedExternalCss(result.blockedExternalCss);
        setBlockedExternalScripts(result.blockedExternalScripts);
        setPreviewWarnings(
          result.warnings.filter(
            (w) => !w.includes('Hoja de estilos externa bloqueada'),
          ),
        );
        setPreviewStatus('loading');
        setRuntimeError(null);
        setScrollPct(0);
        if (reportMetrics && onScrollComputed) {
          onScrollComputed(0);
        }
      });

      return () => {
        cancelled = true;
        for (const url of createdObjectUrls) {
          URL.revokeObjectURL(url);
        }
      };
    }

    if (isSampleFallback) {
      setBundledHtml(
        buildSamplePreviewHtml({
          version,
          previewId,
          studioOrigin,
        }),
      );
      setBlockedExternalCss([]);
      setBlockedExternalScripts([]);
      setPreviewWarnings([]);
      setPreviewStatus('loading');
      setRuntimeError(null);
      setScrollPct(0);
      if (reportMetrics && onScrollComputed) {
        onScrollComputed(0);
      }
      return;
    }

    setBundledHtml('');
    setBlockedExternalCss([]);
    setBlockedExternalScripts([]);
    setPreviewWarnings([]);
    setPreviewStatus('ready');
    setRuntimeError(null);
    setScrollPct(0);
    if (reportMetrics && onScrollComputed) {
      onScrollComputed(0);
    }
  }, [
    isExternalUrl,
    hasProjectFiles,
    isSampleFallback,
    versionObj,
    blobsByHash,
    project?.allowedExternalScripts,
    version,
    previewId,
    studioOrigin,
    reloadNonce,
    onScrollComputed,
    reportMetrics,
  ]);

  // Medición del contenedor del viewport sin tocar el DOM interno del iframe
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) {
      return;
    }
    const update = () => {
      const nextW = Math.round(el.clientWidth);
      const nextH = Math.round(el.clientHeight);
      setContainerSize((prev) =>
        Math.abs(prev.width - nextW) <= 1 && Math.abs(prev.height - nextH) <= 1
          ? prev
          : { width: nextW, height: nextH },
      );
    };
    update();

    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update);
      return () => window.removeEventListener('resize', update);
    }
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) {
        return;
      }
      const nextW = Math.round(entry.contentRect.width);
      const nextH = Math.round(entry.contentRect.height);
      setContainerSize((prev) =>
        Math.abs(prev.width - nextW) <= 1 && Math.abs(prev.height - nextH) <= 1
          ? prev
          : { width: nextW, height: nextH },
      );
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Puente receptor del protocolo postMessage cerrado
  useEffect(() => {
    const handleMessage = (event: MessageEvent<unknown>) => {
      const iframeWindow = iframeRef.current?.contentWindow;
      if (!iframeWindow || event.source !== iframeWindow) {
        return;
      }
      const message = parseIframeToStudioMessage(event.data, previewId);
      if (!message) {
        return;
      }

      switch (message.type) {
        case 'PREVIEW_READY': {
          setPreviewStatus('ready');
          setRuntimeError(null);
          if (typeof message.payload.heroHeight === 'number') {
            setHeroHeight(message.payload.heroHeight);
          }
          break;
        }
        case 'HEIGHT_CHANGE': {
          if (typeof message.payload.heroHeight === 'number') {
            setHeroHeight(message.payload.heroHeight);
          }
          break;
        }
        case 'SCROLL_INFO': {
          const pct = message.payload.scrollPercent;
          setScrollPct(pct);
          if (reportMetrics && onScrollComputed) {
            onScrollComputed(pct);
          }
          break;
        }
        case 'PREVIEW_ERROR': {
          setPreviewStatus('error');
          setRuntimeError(message.payload.message);
          break;
        }
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [previewId, onScrollComputed, reportMetrics]);

  const widthScale =
    containerSize.width > 0 ? containerSize.width / viewportWidth : 0.25;
  const heightScale =
    fitHeroVertically && containerSize.height > 0 && heroHeight > 0
      ? Math.max(containerSize.height - 8, 120) / heroHeight
      : 1;
  const rawFit = fitHeroVertically
    ? Math.min(widthScale, heightScale)
    : widthScale;
  const fitScale =
    containerSize.width > 0 ? Math.min(Math.max(rawFit, 0.05), 1) : 0.25;

  const activeScale = zoomMode === 'fit' ? fitScale : zoomPercent / 100;
  const scalePercent = Math.round(activeScale * 100);
  const fitPercent = Math.round(fitScale * 100);

  useEffect(() => {
    if (reportMetrics && onFitComputed) {
      onFitComputed(fitPercent);
    }
  }, [fitPercent, onFitComputed, reportMetrics]);

  const sendScrollCommand = useCallback(
    (
      action: ScrollCommandAction,
      options?: { percent?: number; deltaX?: number; deltaY?: number },
    ) => {
      if (isBlankEmpty) {
        return;
      }
      if (action === 'reset' && scrollerRef.current) {
        scrollerRef.current.scrollTo({ top: 0, left: 0, behavior: 'auto' });
      }
      postMessageToIframe(iframeRef.current, {
        channel: PREVIEW_PROTOCOL_CHANNEL,
        version: PREVIEW_PROTOCOL_VERSION,
        type: 'SCROLL_TO',
        payload: {
          action,
          percent: options?.percent,
          deltaX: options?.deltaX,
          deltaY: options?.deltaY,
        },
      });
    },
    [isBlankEmpty],
  );

  const handleRefreshPreview = useCallback(() => {
    if (isBlankEmpty) {
      return;
    }
    if (isExternalUrl || previewStatus === 'error') {
      setReloadNonce((prev) => prev + 1);
      return;
    }
    postMessageToIframe(iframeRef.current, {
      channel: PREVIEW_PROTOCOL_CHANNEL,
      version: PREVIEW_PROTOCOL_VERSION,
      type: 'PREVIEW_REFRESH',
      payload: {
        requestId: `refresh-${Date.now()}`,
      },
    });
  }, [isBlankEmpty, isExternalUrl, previewStatus]);

  const handleDragPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    dragPointerRef.current = {
      active: true,
      pointerId: event.pointerId,
      lastX: event.clientX,
      lastY: event.clientY,
    };
    setIsDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handleDragPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const state = dragPointerRef.current;
    if (!state.active || state.pointerId !== event.pointerId) {
      return;
    }
    const dx = event.clientX - state.lastX;
    const dy = event.clientY - state.lastY;
    state.lastX = event.clientX;
    state.lastY = event.clientY;

    const scroller = scrollerRef.current;
    let remainingDx = dx;
    if (scroller && scroller.scrollWidth > scroller.clientWidth) {
      const prevLeft = scroller.scrollLeft;
      scroller.scrollLeft -= dx;
      const consumed = prevLeft - scroller.scrollLeft;
      remainingDx = dx - consumed;
    }

    const scaleFactor = activeScale > 0 ? activeScale : 1;
    sendScrollCommand('delta', {
      deltaX: Math.round(-remainingDx / scaleFactor),
      deltaY: Math.round(-dy / scaleFactor),
    });
  };

  const handleDragPointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    if (dragPointerRef.current.pointerId === event.pointerId) {
      dragPointerRef.current.active = false;
      setIsDragging(false);
    }
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handleDragKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      setDragMode(false);
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      sendScrollCommand('up');
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      sendScrollCommand('down');
    } else if (event.key === 'Home') {
      event.preventDefault();
      sendScrollCommand('top');
    } else if (event.key === 'End') {
      event.preventDefault();
      sendScrollCommand('bottom');
    }
  };

  const scaledW = Math.max(Number((viewportWidth * activeScale).toFixed(2)), 1);
  const minCssHeight = zoomMode === 'manual' ? 720 : 240;
  const iframeCssHeight =
    containerSize.height > 0
      ? Math.max(Math.round(containerSize.height / activeScale), minCssHeight)
      : 720;
  const scaledH = Math.max(
    Number((iframeCssHeight * activeScale).toFixed(2)),
    1,
  );

  return (
    <div className="flex min-h-0 w-full min-w-0 flex-1 flex-col bg-[#0B0B0D]">
      {/* Cabecera de ventana de navegador */}
      <div
        className={`flex shrink-0 items-center justify-between gap-2 rounded-t-[11px] border-b border-[#242428] bg-[#141417] ${
          compactHeader ? 'px-2.5 py-1 text-[11px]' : 'px-3.5 py-1.5 text-xs'
        }`}
      >
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex shrink-0 items-center gap-1" aria-hidden="true">
            <span className="h-2 w-2 rounded-full bg-[#3A3A40]" />
            <span className="h-2 w-2 rounded-full bg-[#3A3A40]" />
            <span className="h-2 w-2 rounded-full bg-[#3A3A40]" />
          </div>
          {isExternalUrl && (
            <GlobeIcon
              aria-hidden="true"
              className="h-3 w-3 shrink-0 text-[#FF3B3B]"
            />
          )}
          {showCompactVersionTabs && !isExternalUrl && onSelectVersion ? (
            <div
              role="tablist"
              aria-label="Cambiar entre Diseño A y Diseño B"
              className="inline-flex shrink-0 items-center rounded border border-[#242428] bg-[#0B0B0D] p-0.5"
            >
              {(['A', 'B'] as const).map((v) => {
                const selected = version === v;
                return (
                  <button
                    key={v}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    aria-label={`Diseño ${v}`}
                    onClick={() => onSelectVersion(v)}
                    className={`min-h-[24px] rounded px-1.5 text-[11px] font-semibold transition-colors ${
                      selected
                        ? 'border border-[#FF3B3B] bg-[#1C1C20] text-[#F5F5F5]'
                        : 'border border-transparent text-[#A1A1AA] hover:text-[#F5F5F5]'
                    }`}
                  >
                    {v}
                  </button>
                );
              })}
            </div>
          ) : null}
          <span
            title={
              isExternalUrl && project?.externalUrl
                ? `Solo visualización (no editable): ${project.externalUrl}`
                : undefined
            }
            className="truncate font-medium text-[#F5F5F5]"
          >
            {isExternalUrl
              ? `Solo lectura · ${project?.externalUrl}`
              : hasProjectFiles && versionObj
                ? `${showCompactVersionTabs ? '' : `Diseño ${version} · `}${versionObj.entryFile}`
                : isSampleFallback
                  ? `${showCompactVersionTabs ? '' : `Diseño ${version} · `}atelierkinetik.es`
                  : `${showCompactVersionTabs ? '' : `Diseño ${version} · `}Proyecto en blanco`}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {previewStatus === 'loading' && !isBlankEmpty && (
            <span
              role="status"
              aria-live="polite"
              className="hidden whitespace-nowrap text-[11px] text-[#A1A1AA] sm:inline"
            >
              Cargando…
            </span>
          )}

          <span className="tabular-nums whitespace-nowrap text-[#A1A1AA]">
            {viewportWidth} px · {scalePercent}%
          </span>

          {isExternalUrl && project?.externalUrl && (
            <a
              href={project.externalUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Abrir URL externa en nueva pestaña"
              className="inline-flex min-h-[28px] shrink-0 items-center rounded border border-[#2A2A2E] bg-[#1C1C20] px-2 text-[11px] font-medium text-[#F5F5F5] transition-colors hover:border-[#FF3B3B]"
            >
              Abrir
            </a>
          )}

          {!isExternalUrl && (
            <button
              type="button"
              onClick={() => setScrollBarOpen((prev) => !prev)}
              aria-expanded={scrollBarOpen}
              aria-label={
                scrollBarOpen
                  ? `Ocultar controles de scroll de Diseño ${version}`
                  : `Mostrar controles de scroll de Diseño ${version}`
              }
              className={`tabular-nums inline-flex min-h-[28px] shrink-0 items-center gap-1 rounded border px-1.5 text-[11px] font-medium transition-colors ${
                scrollBarOpen
                  ? 'border-[#FF3B3B] bg-[#1C1C20] text-[#F5F5F5]'
                  : 'border-[#2A2A2E] bg-[#1C1C20] text-[#F5F5F5] hover:border-[#A1A1AA]'
              }`}
            >
              <span>Scroll {scrollPct}%</span>
            </button>
          )}

          <button
            type="button"
            disabled={isBlankEmpty}
            onClick={handleRefreshPreview}
            aria-label={`Refrescar vista previa Diseño ${version}`}
            className="inline-flex min-h-[28px] min-w-[28px] shrink-0 items-center justify-center rounded border border-[#2A2A2E] bg-[#1C1C20] px-1.5 text-[11px] text-[#F5F5F5] hover:border-[#A1A1AA] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCwIcon className="h-3 w-3" />
          </button>

          {!isExternalUrl && !isBlankEmpty && scrollPct > 0 && (
            <button
              type="button"
              onClick={() => sendScrollCommand('reset')}
              aria-label={`Reiniciar scroll en Diseño ${version}`}
              className="inline-flex min-h-[28px] shrink-0 items-center gap-1 rounded border border-[#2A2A2E] bg-[#1C1C20] px-1.5 text-[11px] text-[#F5F5F5] hover:border-[#A1A1AA]"
            >
              <RotateCcwIcon className="h-3 w-3" />
              <span className="hidden sm:inline">Reinicio</span>
            </button>
          )}
        </div>
      </div>

      {/* Política de recursos externos y avisos de activos locales */}
      {(blockedExternalCss.length > 0 ||
        blockedExternalScripts.length > 0 ||
        previewWarnings.length > 0) && (
        <div
          role="region"
          aria-label="Política de recursos y avisos de vista previa"
          className="flex shrink-0 flex-col gap-1 border-b border-[#F59E0B]/40 bg-[#17130E] px-3 py-1.5 text-[11px] text-[#F5F5F5]"
        >
          {blockedExternalCss.length > 0 && (
            <div className="flex items-center gap-1.5 text-[#FDE68A]">
              <ShieldAlertIcon className="h-3.5 w-3.5 shrink-0 text-[#F59E0B]" />
              <span>
                CSS externo bloqueado por dominio no autorizado (
                {blockedExternalCss.length}).
              </span>
            </div>
          )}
          {blockedExternalScripts.map((scriptUrl) => (
            <div
              key={scriptUrl}
              className="flex flex-wrap items-center justify-between gap-2"
            >
              <span className="flex min-w-0 items-center gap-1.5 truncate text-[#FDE68A]">
                <ShieldAlertIcon className="h-3.5 w-3.5 shrink-0 text-[#FF3B3B]" />
                <span className="truncate">
                  JavaScript externo bloqueado: {scriptUrl}
                </span>
              </span>
              {onAuthorizeExternalScript && (
                <button
                  type="button"
                  onClick={() => onAuthorizeExternalScript(scriptUrl)}
                  className="shrink-0 rounded border border-[#FF3B3B] bg-[#1C1C20] px-2 py-0.5 text-[11px] font-medium text-[#F5F5F5] hover:bg-[#26262C]"
                >
                  Autorizar script
                </button>
              )}
            </div>
          ))}
          {previewWarnings.slice(0, 2).map((warning) => (
            <div
              key={warning}
              className="flex min-w-0 items-center gap-1.5 text-[#FDE68A]"
            >
              <AlertTriangleIcon className="h-3.5 w-3.5 shrink-0 text-[#F59E0B]" />
              <span className="truncate">{warning}</span>
            </div>
          ))}
          {previewWarnings.length > 2 && (
            <span className="text-[10px] text-[#A1A1AA]">
              +{previewWarnings.length - 2} aviso(s) adicional(es) de recursos.
            </span>
          )}
        </div>
      )}

      {previewStatus === 'error' && runtimeError && (
        <div
          role="alert"
          aria-live="assertive"
          className="flex shrink-0 items-center justify-between gap-2 border-b border-[#EF4444]/60 bg-[#1B1214] px-3 py-1.5 text-xs text-[#F5F5F5]"
        >
          <span className="flex min-w-0 items-center gap-1.5 truncate">
            <AlertTriangleIcon className="h-3.5 w-3.5 shrink-0 text-[#FF3B3B]" />
            <span className="truncate">{runtimeError}</span>
          </span>
          <button
            type="button"
            onClick={handleRefreshPreview}
            className="shrink-0 rounded border border-[#2A2A2E] bg-[#1C1C20] px-2 py-1 text-[11px] font-medium text-[#F5F5F5] hover:border-[#FF3B3B]"
          >
            Reintentar
          </button>
        </div>
      )}

      {/* Lienzo scrollable: superficie blanca pura (#FFFFFF) en blanco o iframe aislado (sandbox="allow-scripts") */}
      <div
        ref={scrollerRef}
        className={`studio-scrollbar relative min-h-0 min-w-0 flex-1 overflow-auto overscroll-contain ${
          isBlankEmpty
            ? 'bg-[#FFFFFF]'
            : 'bg-[#08080A] bg-[radial-gradient(#242429_1px,transparent_1px)] [background-size:18px_18px]'
        }`}
      >
        {isBlankEmpty ? (
          <div
            role="region"
            aria-label={`Vista previa en blanco de Diseño ${version}`}
            className="h-full w-full bg-[#FFFFFF]"
          />
        ) : (
          <div
            className="relative mx-auto bg-[#FFFFFF]"
            style={{ width: scaledW, height: scaledH }}
          >
            {isExternalUrl && project?.externalUrl ? (
              <iframe
                key={`${project.externalUrl}-${reloadNonce}`}
                ref={iframeRef}
                title={`Vista previa externa de solo lectura: ${project.externalUrl}`}
                sandbox="allow-scripts"
                referrerPolicy="no-referrer"
                src={project.externalUrl}
                onLoad={() => setPreviewStatus('ready')}
                style={{
                  width: viewportWidth,
                  height: iframeCssHeight,
                  transform: `scale(${activeScale})`,
                  transformOrigin: 'top left',
                  border: 0,
                }}
                className="absolute left-0 top-0 block bg-[#FFFFFF]"
              />
            ) : (
              <iframe
                ref={iframeRef}
                title={`Vista previa desktop Diseño ${version}, ancho ${viewportWidth} píxeles`}
                sandbox="allow-scripts"
                referrerPolicy="no-referrer"
                srcDoc={bundledHtml}
                style={{
                  width: viewportWidth,
                  height: iframeCssHeight,
                  transform: `scale(${activeScale})`,
                  transformOrigin: 'top left',
                  border: 0,
                }}
                className="absolute left-0 top-0 block bg-[#FFFFFF]"
              />
            )}

            {dragMode && !isExternalUrl && (
              <div
                role="application"
                tabIndex={0}
                aria-label={`Modo arrastre activo en Diseño ${version}. Arrastra para desplazar o usa flechas arriba y abajo. Pulsa Escape para salir.`}
                onPointerDown={handleDragPointerDown}
                onPointerMove={handleDragPointerMove}
                onPointerUp={handleDragPointerEnd}
                onPointerCancel={handleDragPointerEnd}
                onKeyDown={handleDragKeyDown}
                className={`absolute inset-0 z-10 touch-none bg-[#080808]/10 ${
                  isDragging ? 'cursor-grabbing' : 'cursor-grab'
                }`}
              />
            )}
          </div>
        )}
      </div>

      {/* Barra con los 7 controles de scroll aprobados (arriba, abajo, arrastre, inicio, final, reinicio y porcentaje) */}
      {scrollBarOpen && !isExternalUrl && (
        <div
          role="toolbar"
          aria-label={`Controles de desplazamiento Diseño ${version}`}
          className="studio-scrollbar flex shrink-0 items-center justify-between gap-2 overflow-x-auto border-t border-[#242428] bg-[#111113] px-2.5 py-1.5"
        >
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              disabled={isBlankEmpty}
              onClick={() => sendScrollCommand('top')}
              aria-label="Ir al inicio del documento"
              className="inline-flex min-h-[44px] items-center gap-1 whitespace-nowrap rounded-md border border-[#242428] bg-[#141417] px-2 text-xs font-medium text-[#F5F5F5] transition-colors hover:border-[#A1A1AA] disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-[32px]"
            >
              <ChevronsUpIcon className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Inicio</span>
            </button>

            <button
              type="button"
              disabled={isBlankEmpty}
              onClick={() => sendScrollCommand('up')}
              aria-label="Desplazar arriba"
              className="inline-flex min-h-[44px] items-center gap-1 whitespace-nowrap rounded-md border border-[#242428] bg-[#141417] px-2 text-xs font-medium text-[#F5F5F5] transition-colors hover:border-[#A1A1AA] disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-[32px]"
            >
              <ArrowUpIcon className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">Arriba</span>
            </button>

            <button
              type="button"
              disabled={isBlankEmpty}
              onClick={() => sendScrollCommand('down')}
              aria-label="Desplazar abajo"
              className="inline-flex min-h-[44px] items-center gap-1 whitespace-nowrap rounded-md border border-[#242428] bg-[#141417] px-2 text-xs font-medium text-[#F5F5F5] transition-colors hover:border-[#A1A1AA] disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-[32px]"
            >
              <ArrowDownIcon className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">Abajo</span>
            </button>

            <button
              type="button"
              disabled={isBlankEmpty}
              onClick={() => sendScrollCommand('bottom')}
              aria-label="Ir al final del documento"
              className="inline-flex min-h-[44px] items-center gap-1 whitespace-nowrap rounded-md border border-[#242428] bg-[#141417] px-2 text-xs font-medium text-[#F5F5F5] transition-colors hover:border-[#A1A1AA] disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-[32px]"
            >
              <ChevronsDownIcon className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Final</span>
            </button>

            <button
              type="button"
              disabled={isBlankEmpty}
              onClick={() => sendScrollCommand('reset')}
              aria-label="Reiniciar desplazamiento"
              className="inline-flex min-h-[44px] items-center gap-1 whitespace-nowrap rounded-md border border-[#242428] bg-[#141417] px-2 text-xs font-medium text-[#F5F5F5] transition-colors hover:border-[#A1A1AA] disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-[32px]"
            >
              <RotateCcwIcon className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">Reinicio</span>
            </button>

            <button
              type="button"
              disabled={isBlankEmpty}
              onClick={() => setDragMode((prev) => !prev)}
              aria-pressed={dragMode}
              aria-label={
                dragMode
                  ? 'Desactivar modo arrastre'
                  : 'Activar modo arrastre táctil o puntero'
              }
              className={`inline-flex min-h-[44px] items-center gap-1 whitespace-nowrap rounded-md border px-2 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-[32px] ${
                dragMode
                  ? 'border-[#FF3B3B] bg-[#1C1C20] text-[#F5F5F5]'
                  : 'border-[#242428] bg-[#141417] text-[#A1A1AA] hover:border-[#A1A1AA] hover:text-[#F5F5F5]'
              }`}
            >
              <HandIcon className="h-3.5 w-3.5" />
              <span>Arrastre</span>
            </button>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <label
              htmlFor={`scroll-pct-${previewId}`}
              className="sr-only"
            >
              Porcentaje de desplazamiento de Diseño {version}
            </label>
            <input
              id={`scroll-pct-${previewId}`}
              type="range"
              min={0}
              max={100}
              step={1}
              disabled={isBlankEmpty}
              value={scrollPct}
              aria-valuetext={`${scrollPct} por ciento`}
              onChange={(event) => {
                const nextPct = Number(event.target.value);
                setScrollPct(nextPct);
                sendScrollCommand('percent', { percent: nextPct });
              }}
              className="h-2 w-24 cursor-pointer accent-[#FF3B3B] disabled:cursor-not-allowed disabled:opacity-50 sm:w-32"
            />
            <span className="tabular-nums w-9 text-right text-xs font-medium text-[#A1A1AA]">
              {scrollPct}%
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

export function DesktopBrowserPreview({
  project,
  blobsByHash,
  viewportWidth,
  zoomMode,
  zoomPercent,
  activeVersion,
  compareMode,
  isMobilePortrait,
  compactHeader = false,
  centeredFrame = false,
  fitHeroVertically = false,
  showCompactVersionTabs = false,
  onFitScaleComputed,
  onScrollPercentChange,
  onAuthorizeExternalScript,
  onSelectVersion,
  onOpenCheckpointsForVersion,
  onRequestDuplicate,
}: DesktopBrowserPreviewProps) {
  if (compareMode === 'split' && project?.sourceKind !== 'external-url') {
    const summaryA = getVersionSummary(project, 'A');
    const summaryB = getVersionSummary(project, 'B');

    return (
      <ABCompare
        activeVersion={activeVersion}
        summaryA={summaryA}
        summaryB={summaryB}
        compactHeader={compactHeader}
        onSelectVersion={(v) => onSelectVersion?.(v)}
        onOpenCheckpointsForVersion={(v) => onOpenCheckpointsForVersion?.(v)}
        onRequestDuplicate={(src, dst) => onRequestDuplicate?.(src, dst)}
        paneA={
          <BrowserWindowPane
            project={project}
            blobsByHash={blobsByHash}
            version="A"
            viewportWidth={viewportWidth}
            zoomMode={zoomMode}
            zoomPercent={zoomPercent}
            compactHeader={compactHeader}
            fitHeroVertically={fitHeroVertically}
            reportMetrics
            onFitComputed={onFitScaleComputed}
            onScrollComputed={onScrollPercentChange}
            onAuthorizeExternalScript={onAuthorizeExternalScript}
          />
        }
        paneB={
          <BrowserWindowPane
            project={project}
            blobsByHash={blobsByHash}
            version="B"
            viewportWidth={viewportWidth}
            zoomMode={zoomMode}
            zoomPercent={zoomPercent}
            compactHeader={compactHeader}
            fitHeroVertically={fitHeroVertically}
            reportMetrics={false}
            onAuthorizeExternalScript={onAuthorizeExternalScript}
          />
        }
      />
    );
  }

  return (
    <div
      className={`flex min-h-0 w-full min-w-0 flex-1 flex-col bg-[#080808] bg-[radial-gradient(#202025_1px,transparent_1px)] [background-size:18px_18px] ${
        isMobilePortrait || compactHeader ? 'p-2' : 'p-3'
      }`}
    >
      <div className="flex min-h-0 w-full min-w-0 flex-1 items-center justify-center [container-type:size]">
        <div
          className={`flex max-h-full w-full flex-col rounded-xl border border-[#242428] bg-[#0B0B0D] pb-3 ${
            centeredFrame
              ? 'max-w-[min(1440px,calc((100cqh-16px)*1.6))]'
              : 'max-w-[calc((100cqh-16px)*1.6)]'
          }`}
        >
          <div className="relative flex aspect-[16/10] min-h-0 w-full flex-col">
            <div className="absolute inset-0 flex flex-col">
              <BrowserWindowPane
                project={project}
                blobsByHash={blobsByHash}
                version={activeVersion}
                viewportWidth={viewportWidth}
                zoomMode={zoomMode}
                zoomPercent={zoomPercent}
                compactHeader={compactHeader}
                fitHeroVertically={fitHeroVertically}
                reportMetrics
                showCompactVersionTabs={showCompactVersionTabs}
                onFitComputed={onFitScaleComputed}
                onScrollComputed={onScrollPercentChange}
                onAuthorizeExternalScript={onAuthorizeExternalScript}
                onSelectVersion={onSelectVersion}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
