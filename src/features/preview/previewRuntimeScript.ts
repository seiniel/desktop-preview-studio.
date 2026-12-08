import {
  PREVIEW_PROTOCOL_CHANNEL,
  PREVIEW_PROTOCOL_VERSION,
} from '../../types/previewProtocol';

function safeJson(value: unknown): string {
  return JSON.stringify(value).replace(/<\//g, '<\\/');
}

export function buildPreviewRuntimeScript(
  previewId: string,
  studioOrigin: string,
): string {
  const safePreviewId = safeJson(previewId);
  const safeStudioOrigin = safeJson(studioOrigin || '*');
  const safeChannel = safeJson(PREVIEW_PROTOCOL_CHANNEL);

  return `(function () {
  'use strict';
  var PREVIEW_ID = ${safePreviewId};
  var STUDIO_ORIGIN = ${safeStudioOrigin};
  var TARGET_ORIGIN = STUDIO_ORIGIN && STUDIO_ORIGIN !== 'null' ? STUDIO_ORIGIN : '*';
  var CHANNEL = ${safeChannel};
  var VERSION = ${PREVIEW_PROTOCOL_VERSION};
  var scrollRaf = 0;
  var lastHeight = -1;
  var lastHeroHeight = -1;

  function sendToStudio(type, payload) {
    if (!window.parent || window.parent === window) {
      return;
    }
    var body = Object.assign({ previewId: PREVIEW_ID }, payload || {});
    window.parent.postMessage(
      {
        channel: CHANNEL,
        version: VERSION,
        type: type,
        payload: body
      },
      TARGET_ORIGIN
    );
  }

  function getDocMetrics() {
    var docEl = document.documentElement;
    var body = document.body;
    var documentHeight = Math.max(
      docEl ? docEl.scrollHeight : 0,
      body ? body.scrollHeight : 0,
      0
    );
    var documentWidth = Math.max(
      docEl ? docEl.scrollWidth : 0,
      body ? body.scrollWidth : 0,
      0
    );
    var viewportHeight = Math.max(window.innerHeight || 0, 1);
    var viewportWidth = Math.max(window.innerWidth || 0, 1);
    var maxScrollTop = Math.max(documentHeight - viewportHeight, 0);
    var maxScrollLeft = Math.max(documentWidth - viewportWidth, 0);
    var heroEl = document.querySelector('[data-hero-region="true"]');
    var heroHeight = heroEl ? Math.round(heroEl.getBoundingClientRect().height) : undefined;
    return {
      documentHeight: Math.round(documentHeight),
      viewportHeight: Math.round(viewportHeight),
      maxScrollTop: Math.round(maxScrollTop),
      maxScrollLeft: Math.round(maxScrollLeft),
      heroHeight: heroHeight && heroHeight > 0 ? heroHeight : undefined
    };
  }

  function emitScrollInfo() {
    scrollRaf = 0;
    var m = getDocMetrics();
    var scrollTop = Math.max(Math.round(window.scrollY || window.pageYOffset || 0), 0);
    var scrollLeft = Math.max(Math.round(window.scrollX || window.pageXOffset || 0), 0);
    var pct = m.maxScrollTop > 0
      ? Math.min(Math.max(Math.round((scrollTop / m.maxScrollTop) * 100), 0), 100)
      : 0;
    sendToStudio('SCROLL_INFO', {
      scrollTop: Math.min(scrollTop, m.maxScrollTop),
      scrollLeft: Math.min(scrollLeft, m.maxScrollLeft),
      maxScrollTop: m.maxScrollTop,
      maxScrollLeft: m.maxScrollLeft,
      scrollPercent: pct
    });
  }

  function scheduleScrollInfo() {
    if (scrollRaf) {
      return;
    }
    scrollRaf = window.requestAnimationFrame(emitScrollInfo);
  }

  function emitHeightChange(forceReady) {
    var m = getDocMetrics();
    var payload = {
      documentHeight: m.documentHeight,
      viewportHeight: m.viewportHeight
    };
    if (typeof m.heroHeight === 'number') {
      payload.heroHeight = m.heroHeight;
    }
    if (forceReady) {
      sendToStudio('PREVIEW_READY', payload);
      lastHeight = m.documentHeight;
      lastHeroHeight = m.heroHeight || -1;
      return;
    }
    if (m.documentHeight !== lastHeight || (m.heroHeight || -1) !== lastHeroHeight) {
      lastHeight = m.documentHeight;
      lastHeroHeight = m.heroHeight || -1;
      sendToStudio('HEIGHT_CHANGE', payload);
    }
  }

  function handleScrollCommand(payload) {
    if (!payload || typeof payload.action !== 'string') {
      return;
    }
    var m = getDocMetrics();
    var currentX = window.scrollX || window.pageXOffset || 0;
    var step = Math.max(Math.round(m.viewportHeight * 0.3), 160);

    switch (payload.action) {
      case 'up':
        window.scrollBy({ top: -step, left: 0, behavior: 'auto' });
        break;
      case 'down':
        window.scrollBy({ top: step, left: 0, behavior: 'auto' });
        break;
      case 'top':
        window.scrollTo({ top: 0, left: currentX, behavior: 'auto' });
        break;
      case 'bottom':
        window.scrollTo({ top: m.maxScrollTop, left: currentX, behavior: 'auto' });
        break;
      case 'reset':
        window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
        break;
      case 'percent': {
        if (typeof payload.percent !== 'number' || !isFinite(payload.percent)) {
          return;
        }
        var clamped = Math.min(Math.max(payload.percent, 0), 100);
        var targetTop = Math.round((clamped / 100) * m.maxScrollTop);
        window.scrollTo({ top: targetTop, left: currentX, behavior: 'auto' });
        break;
      }
      case 'delta': {
        var dx = typeof payload.deltaX === 'number' && isFinite(payload.deltaX) ? payload.deltaX : 0;
        var dy = typeof payload.deltaY === 'number' && isFinite(payload.deltaY) ? payload.deltaY : 0;
        window.scrollBy({ top: dy, left: dx, behavior: 'auto' });
        break;
      }
      default:
        return;
    }
    scheduleScrollInfo();
  }

  window.addEventListener('message', function (event) {
    if (event.source !== window.parent) {
      return;
    }
    if (STUDIO_ORIGIN && STUDIO_ORIGIN !== 'null' && event.origin !== STUDIO_ORIGIN) {
      return;
    }
    var data = event.data;
    if (
      !data ||
      typeof data !== 'object' ||
      data.channel !== CHANNEL ||
      data.version !== VERSION ||
      typeof data.type !== 'string' ||
      !data.payload ||
      typeof data.payload !== 'object'
    ) {
      return;
    }
    if (data.type === 'SCROLL_TO') {
      handleScrollCommand(data.payload);
    } else if (data.type === 'PREVIEW_REFRESH') {
      emitHeightChange(true);
      emitScrollInfo();
    }
  });

  window.addEventListener('error', function (event) {
    var msg = event && event.message ? String(event.message) : 'Error de ejecución en la vista previa.';
    sendToStudio('PREVIEW_ERROR', {
      message: msg.slice(0, 400),
      source: event && event.filename ? String(event.filename).slice(0, 200) : undefined,
      line: event && typeof event.lineno === 'number' && event.lineno >= 0 ? event.lineno : undefined
    });
  });

  window.addEventListener('unhandledrejection', function (event) {
    var reason = event && event.reason ? String(event.reason) : 'Promesa rechazada en la vista previa.';
    sendToStudio('PREVIEW_ERROR', {
      message: reason.slice(0, 400)
    });
  });

  window.addEventListener('scroll', scheduleScrollInfo, { passive: true });
  window.addEventListener('resize', function () {
    emitHeightChange(false);
    scheduleScrollInfo();
  });

  function init() {
    emitHeightChange(true);
    emitScrollInfo();
    if (typeof ResizeObserver === 'function' && document.documentElement) {
      var ro = new ResizeObserver(function () {
        emitHeightChange(false);
        scheduleScrollInfo();
      });
      ro.observe(document.documentElement);
      if (document.body) {
        ro.observe(document.body);
      }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();`;
}
