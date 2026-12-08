import { useCallback, useRef, useState } from 'react';
import type {
  ABViewMode,
  AITargetVersion,
  ChatMessage,
  MobileTab,
  ScrollCommand,
  ScrollCommandType,
  ScrollMetrics,
  VersionId,
  ViewportPreset,
  ZoomMode,
  ZoomPercent,
} from '../types/studio';
import { useStudioViewport } from './useStudioViewport';
import { TopBar } from '../components/TopBar';
import { PreviewToolbar } from '../components/PreviewToolbar';
import { PreviewStage } from '../components/PreviewStage';
import { AIChatPanel } from '../components/AIChatPanel';
import { MessageSquareIcon, MonitorIcon } from '../components/Icons';

function getCurrentTimeLabel(): string {
  return new Date().toLocaleTimeString('es-ES', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

const INITIAL_MESSAGES: ChatMessage[] = [
  {
    id: 'msg-init-1',
    role: 'system',
    targetVersion: 'A',
    timestamp: 'Fase 1',
    content:
      'Interfaz conversacional preparada. En esta Fase 1 aún no hay proyecto cargado ni conexión con Gemini API o backend Express; puedes probar el selector de variantes (A, B o Ambas), la confirmación obligatoria para editar ambas y el historial accesible.',
  },
];

export function AppShell() {
  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const {
    isDesktopLayout,
    orientationPreference,
    isLandscapePriority,
    isFullscreen,
    isCleanMode,
    viewportNotice,
    setOrientationPreference,
    toggleCleanMode,
    toggleFullscreen,
    exitExtendedView,
    clearViewportNotice,
  } = useStudioViewport();

  const [mobileTab, setMobileTab] = useState<MobileTab>('preview');
  const [viewportWidth, setViewportWidth] = useState<ViewportPreset>(1440);
  const [zoomMode, setZoomMode] = useState<ZoomMode>('fit');
  const [zoomPercent, setZoomPercent] = useState<ZoomPercent>(50);
  const [effectiveScalePercent, setEffectiveScalePercent] = useState<number>(25);
  const [scrollMetrics, setScrollMetrics] = useState<ScrollMetrics>({
    scrollTop: 0,
    scrollLeft: 0,
    scrollPercentY: 0,
    maxScrollY: 0,
    maxScrollX: 0,
  });
  const [isDragMode, setIsDragMode] = useState<boolean>(false);
  const [scrollCommand, setScrollCommand] = useState<ScrollCommand | null>(null);
  const [activeVersion, setActiveVersion] = useState<VersionId>('A');
  const [abViewMode, setAbViewMode] = useState<ABViewMode>('tabs');

  const [targetVersion, setTargetVersion] = useState<AITargetVersion>('A');
  const [messages, setMessages] = useState<ChatMessage[]>(INITIAL_MESSAGES);

  const handleSelectFitZoom = useCallback(() => {
    setZoomMode('fit');
  }, []);

  const handleSelectZoomPercent = useCallback((percent: ZoomPercent) => {
    setZoomMode('manual');
    setZoomPercent(percent);
    setEffectiveScalePercent(percent);
  }, []);

  const handleTriggerScroll = useCallback(
    (type: ScrollCommandType, percent?: number) => {
      setScrollCommand({
        id: Date.now() + Math.random(),
        type,
        percent,
      });
    },
    [],
  );

  const handleSelectVersion = useCallback((version: VersionId) => {
    setActiveVersion(version);
    setAbViewMode('tabs');
  }, []);

  const handleToggleSplitView = useCallback(() => {
    setAbViewMode((prev) => (prev === 'split' ? 'tabs' : 'split'));
  }, []);

  const handleSendMessage = useCallback(
    (content: string, target: AITargetVersion) => {
      const timeLabel = getCurrentTimeLabel();
      const userMsg: ChatMessage = {
        id: `msg-user-${Date.now()}`,
        role: 'user',
        targetVersion: target,
        timestamp: timeLabel,
        content,
      };
      const assistantMsg: ChatMessage = {
        id: `msg-sys-${Date.now() + 1}`,
        role: 'assistant',
        targetVersion: target,
        timestamp: timeLabel,
        content:
          'Instrucción registrada en la interfaz de Fase 1. La generación de Unified Diff y la consulta a Gemini API desde el backend Express se conectarán en Fase 5; ningún archivo ha sido modificado.',
      };
      setMessages((prev) => [...prev, userMsg, assistantMsg]);
    },
    [],
  );

  const showChrome = !isCleanMode && !isFullscreen;

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-[#080808] text-[#F5F5F5]">
      {showChrome && (
        <TopBar
          isDesktopLayout={isDesktopLayout}
          isLandscapePriority={isLandscapePriority}
          orientationPreference={orientationPreference}
          isFullscreen={isFullscreen}
          isCleanMode={isCleanMode}
          onChangeOrientation={setOrientationPreference}
          onToggleCleanMode={toggleCleanMode}
          onToggleFullscreen={() => toggleFullscreen(stageContainerRef)}
        />
      )}

      <div aria-live="polite" className="sr-only">
        {viewportNotice ?? ''}
      </div>

      {viewportNotice && showChrome && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 border-b border-[#2A2A2A] bg-[#202020] px-3 py-1.5 text-xs text-[#F5F5F5] sm:px-4"
        >
          <span>{viewportNotice}</span>
          <button
            type="button"
            onClick={clearViewportNotice}
            className="min-h-[44px] rounded-md px-2.5 text-xs font-medium text-[#A1A1AA] hover:text-[#F5F5F5]"
          >
            Ocultar
          </button>
        </div>
      )}

      {!isDesktopLayout && showChrome && (
        <nav
          aria-label="Navegación principal en móvil"
          className="border-b border-[#2A2A2A] bg-[#151515] px-3 py-1.5"
        >
          <div
            role="tablist"
            aria-label="Cambiar entre Chat y Vista previa"
            className="grid grid-cols-2 gap-2"
          >
            <button
              id="tab-preview"
              type="button"
              role="tab"
              aria-selected={mobileTab === 'preview'}
              aria-controls="panel-preview"
              onClick={() => setMobileTab('preview')}
              className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border px-3 text-sm font-medium transition-colors ${
                mobileTab === 'preview'
                  ? 'border-[#FF3B3B] bg-[#202020] text-[#F5F5F5]'
                  : 'border-[#2A2A2A] bg-[#080808] text-[#A1A1AA] hover:text-[#F5F5F5]'
              }`}
            >
              <MonitorIcon className="h-4 w-4" />
              <span>Vista previa</span>
            </button>

            <button
              id="tab-chat"
              type="button"
              role="tab"
              aria-selected={mobileTab === 'chat'}
              aria-controls="panel-chat"
              onClick={() => setMobileTab('chat')}
              className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border px-3 text-sm font-medium transition-colors ${
                mobileTab === 'chat'
                  ? 'border-[#FF3B3B] bg-[#202020] text-[#F5F5F5]'
                  : 'border-[#2A2A2A] bg-[#080808] text-[#A1A1AA] hover:text-[#F5F5F5]'
              }`}
            >
              <MessageSquareIcon className="h-4 w-4" />
              <span>Chat</span>
            </button>
          </div>
        </nav>
      )}

      {isDesktopLayout ? (
        <main className="flex min-h-0 flex-1 overflow-hidden">
          {showChrome && (
            <aside
              aria-label="Panel lateral de chat con agente de diseño"
              className="flex min-h-0 w-[360px] shrink-0 flex-col border-r border-[#2A2A2A] xl:w-[400px]"
            >
              <AIChatPanel
                messages={messages}
                targetVersion={targetVersion}
                onChangeTargetVersion={setTargetVersion}
                onSendMessage={handleSendMessage}
              />
            </aside>
          )}

          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            {showChrome && (
              <PreviewToolbar
                viewportWidth={viewportWidth}
                zoomMode={zoomMode}
                zoomPercent={zoomPercent}
                effectiveScalePercent={effectiveScalePercent}
                scrollPercentY={scrollMetrics.scrollPercentY}
                isDragMode={isDragMode}
                activeVersion={activeVersion}
                abViewMode={abViewMode}
                isDesktopLayout={isDesktopLayout}
                isLandscapePriority={isLandscapePriority}
                onSelectViewport={setViewportWidth}
                onSelectFitZoom={handleSelectFitZoom}
                onSelectZoomPercent={handleSelectZoomPercent}
                onTriggerScroll={handleTriggerScroll}
                onToggleDragMode={() => setIsDragMode((prev) => !prev)}
                onSelectVersion={handleSelectVersion}
                onToggleSplitView={handleToggleSplitView}
                onToggleFullscreen={() => toggleFullscreen(stageContainerRef)}
              />
            )}

            <PreviewStage
              stageContainerRef={stageContainerRef}
              viewportWidth={viewportWidth}
              zoomMode={zoomMode}
              zoomPercent={zoomPercent}
              activeVersion={activeVersion}
              abViewMode={abViewMode}
              isDesktopLayout={isDesktopLayout}
              isFullscreen={isFullscreen}
              isCleanMode={isCleanMode}
              isDragMode={isDragMode}
              scrollCommand={scrollCommand}
              onEffectiveScaleChange={setEffectiveScalePercent}
              onScrollMetricsChange={setScrollMetrics}
              onExitExtendedView={exitExtendedView}
            />
          </div>
        </main>
      ) : (
        <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {mobileTab === 'chat' && showChrome ? (
            <div
              id="panel-chat"
              role="tabpanel"
              aria-labelledby="tab-chat"
              className="flex min-h-0 flex-1 flex-col"
            >
              <AIChatPanel
                messages={messages}
                targetVersion={targetVersion}
                onChangeTargetVersion={setTargetVersion}
                onSendMessage={handleSendMessage}
              />
            </div>
          ) : (
            <div
              id="panel-preview"
              role="tabpanel"
              aria-labelledby="tab-preview"
              className="flex min-h-0 flex-1 flex-col"
            >
              {showChrome && (
                <PreviewToolbar
                  viewportWidth={viewportWidth}
                  zoomMode={zoomMode}
                  zoomPercent={zoomPercent}
                  effectiveScalePercent={effectiveScalePercent}
                  scrollPercentY={scrollMetrics.scrollPercentY}
                  isDragMode={isDragMode}
                  activeVersion={activeVersion}
                  abViewMode={abViewMode}
                  isDesktopLayout={isDesktopLayout}
                  isLandscapePriority={isLandscapePriority}
                  onSelectViewport={setViewportWidth}
                  onSelectFitZoom={handleSelectFitZoom}
                  onSelectZoomPercent={handleSelectZoomPercent}
                  onTriggerScroll={handleTriggerScroll}
                  onToggleDragMode={() => setIsDragMode((prev) => !prev)}
                  onSelectVersion={handleSelectVersion}
                  onToggleSplitView={handleToggleSplitView}
                  onToggleFullscreen={() => toggleFullscreen(stageContainerRef)}
                />
              )}

              <PreviewStage
                stageContainerRef={stageContainerRef}
                viewportWidth={viewportWidth}
                zoomMode={zoomMode}
                zoomPercent={zoomPercent}
                activeVersion={activeVersion}
                abViewMode={abViewMode}
                isDesktopLayout={isDesktopLayout}
                isFullscreen={isFullscreen}
                isCleanMode={isCleanMode}
                isDragMode={isDragMode}
                scrollCommand={scrollCommand}
                onEffectiveScaleChange={setEffectiveScalePercent}
                onScrollMetricsChange={setScrollMetrics}
                onExitExtendedView={exitExtendedView}
              />
            </div>
          )}
        </main>
      )}
    </div>
  );
}
