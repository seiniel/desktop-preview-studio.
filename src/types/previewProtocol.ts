export const PREVIEW_PROTOCOL_CHANNEL = 'desktop-preview-studio' as const;
export const PREVIEW_PROTOCOL_VERSION = 1 as const;

export type PreviewStatus = 'loading' | 'ready' | 'error';

export type ScrollCommandAction =
  | 'up'
  | 'down'
  | 'top'
  | 'bottom'
  | 'reset'
  | 'percent'
  | 'delta';

export interface ScrollToMessage {
  channel: typeof PREVIEW_PROTOCOL_CHANNEL;
  version: typeof PREVIEW_PROTOCOL_VERSION;
  type: 'SCROLL_TO';
  payload: {
    action: ScrollCommandAction;
    percent?: number;
    deltaX?: number;
    deltaY?: number;
  };
}

export interface PreviewRefreshMessage {
  channel: typeof PREVIEW_PROTOCOL_CHANNEL;
  version: typeof PREVIEW_PROTOCOL_VERSION;
  type: 'PREVIEW_REFRESH';
  payload: {
    requestId: string;
  };
}

export type StudioToIframeMessage = ScrollToMessage | PreviewRefreshMessage;

export interface PreviewReadyMessage {
  channel: typeof PREVIEW_PROTOCOL_CHANNEL;
  version: typeof PREVIEW_PROTOCOL_VERSION;
  type: 'PREVIEW_READY';
  payload: {
    previewId: string;
    documentHeight: number;
    viewportHeight: number;
    heroHeight?: number;
  };
}

export interface PreviewErrorMessage {
  channel: typeof PREVIEW_PROTOCOL_CHANNEL;
  version: typeof PREVIEW_PROTOCOL_VERSION;
  type: 'PREVIEW_ERROR';
  payload: {
    previewId: string;
    message: string;
    source?: string;
    line?: number;
  };
}

export interface ScrollInfoMessage {
  channel: typeof PREVIEW_PROTOCOL_CHANNEL;
  version: typeof PREVIEW_PROTOCOL_VERSION;
  type: 'SCROLL_INFO';
  payload: {
    previewId: string;
    scrollTop: number;
    scrollLeft: number;
    maxScrollTop: number;
    maxScrollLeft: number;
    scrollPercent: number;
  };
}

export interface HeightChangeMessage {
  channel: typeof PREVIEW_PROTOCOL_CHANNEL;
  version: typeof PREVIEW_PROTOCOL_VERSION;
  type: 'HEIGHT_CHANGE';
  payload: {
    previewId: string;
    documentHeight: number;
    viewportHeight: number;
    heroHeight?: number;
  };
}

export type IframeToStudioMessage =
  | PreviewReadyMessage
  | PreviewErrorMessage
  | ScrollInfoMessage
  | HeightChangeMessage;
