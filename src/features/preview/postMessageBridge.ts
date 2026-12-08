import {
  PREVIEW_PROTOCOL_CHANNEL,
  PREVIEW_PROTOCOL_VERSION,
  type IframeToStudioMessage,
  type StudioToIframeMessage,
} from '../../types/previewProtocol';

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isNonNegativeFinite(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0;
}

function isNonEmptyString(value: unknown, maxLength = 512): value is string {
  return (
    typeof value === 'string' && value.length > 0 && value.length <= maxLength
  );
}

function hasValidEnvelope(
  data: unknown,
): data is Record<string, unknown> & {
  channel: typeof PREVIEW_PROTOCOL_CHANNEL;
  version: typeof PREVIEW_PROTOCOL_VERSION;
  type: string;
  payload: Record<string, unknown>;
} {
  if (!isPlainRecord(data)) {
    return false;
  }
  return (
    data.channel === PREVIEW_PROTOCOL_CHANNEL &&
    data.version === PREVIEW_PROTOCOL_VERSION &&
    typeof data.type === 'string' &&
    isPlainRecord(data.payload)
  );
}

/**
 * Valida estrictamente los mensajes entrantes desde el iframe al estudio.
 * Rechaza cualquier discriminador fuera del protocolo cerrado o payload inválido.
 */
export function parseIframeToStudioMessage(
  data: unknown,
  expectedPreviewId: string,
): IframeToStudioMessage | null {
  if (!hasValidEnvelope(data)) {
    return null;
  }

  const { type, payload } = data;
  if (payload.previewId !== expectedPreviewId) {
    return null;
  }

  switch (type) {
    case 'PREVIEW_READY':
    case 'HEIGHT_CHANGE': {
      if (
        !isNonNegativeFinite(payload.documentHeight) ||
        !isNonNegativeFinite(payload.viewportHeight)
      ) {
        return null;
      }
      if (
        payload.heroHeight !== undefined &&
        !isNonNegativeFinite(payload.heroHeight)
      ) {
        return null;
      }
      return {
        channel: PREVIEW_PROTOCOL_CHANNEL,
        version: PREVIEW_PROTOCOL_VERSION,
        type,
        payload: {
          previewId: expectedPreviewId,
          documentHeight: payload.documentHeight,
          viewportHeight: payload.viewportHeight,
          heroHeight: payload.heroHeight,
        },
      };
    }

    case 'PREVIEW_ERROR': {
      if (!isNonEmptyString(payload.message, 1000)) {
        return null;
      }
      if (
        payload.source !== undefined &&
        (typeof payload.source !== 'string' || payload.source.length > 512)
      ) {
        return null;
      }
      if (payload.line !== undefined && !isNonNegativeFinite(payload.line)) {
        return null;
      }
      return {
        channel: PREVIEW_PROTOCOL_CHANNEL,
        version: PREVIEW_PROTOCOL_VERSION,
        type: 'PREVIEW_ERROR',
        payload: {
          previewId: expectedPreviewId,
          message: payload.message,
          source: payload.source,
          line: payload.line,
        },
      };
    }

    case 'SCROLL_INFO': {
      if (
        !isNonNegativeFinite(payload.scrollTop) ||
        !isNonNegativeFinite(payload.scrollLeft) ||
        !isNonNegativeFinite(payload.maxScrollTop) ||
        !isNonNegativeFinite(payload.maxScrollLeft) ||
        !isFiniteNumber(payload.scrollPercent) ||
        payload.scrollPercent < 0 ||
        payload.scrollPercent > 100
      ) {
        return null;
      }
      return {
        channel: PREVIEW_PROTOCOL_CHANNEL,
        version: PREVIEW_PROTOCOL_VERSION,
        type: 'SCROLL_INFO',
        payload: {
          previewId: expectedPreviewId,
          scrollTop: payload.scrollTop,
          scrollLeft: payload.scrollLeft,
          maxScrollTop: payload.maxScrollTop,
          maxScrollLeft: payload.maxScrollLeft,
          scrollPercent: payload.scrollPercent,
        },
      };
    }

    default:
      return null;
  }
}

export function postMessageToIframe(
  iframe: HTMLIFrameElement | null,
  message: StudioToIframeMessage,
): boolean {
  const targetWindow = iframe?.contentWindow;
  if (!targetWindow) {
    return false;
  }
  // El iframe usa sandbox="allow-scripts" sin allow-same-origin (origen opaco 'null').
  targetWindow.postMessage(message, '*');
  return true;
}
