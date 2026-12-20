/*
 * Phase 00 — environment fingerprint (no UAF, no risky allocations).
 *
 * Answers: what engine/build is this, which APIs exist, how big is the
 * viewport, is storage available, what did the navigation cost.
 */
(function () {
  'use strict';
  function b(tag, data) {
    window.recon_beacon('/beacon/' + tag, data);
  }
  function ex(fn, fallback) {
    try {
      return fn();
    } catch (e) {
      return fallback === undefined ? 'ex:' + e.name : fallback;
    }
  }

  var nav = navigator;

  // Arm the verdict first: a synchronous API failure should still produce a
  // run row instead of a silent page.
  setTimeout(function () {
    window.settle('RECON_ENV_DONE', true);
  }, 2500);

  b('ENV_UA', 'ua=' + encodeURIComponent(nav.userAgent));
  b('ENV_NAV', [
    'appVersion=' + encodeURIComponent(nav.appVersion),
    'vendor=' + encodeURIComponent(nav.vendor || ''),
    'product=' + encodeURIComponent(nav.product || ''),
    'platform=' + encodeURIComponent(nav.platform || ''),
    'lang=' + encodeURIComponent(nav.language || ''),
    'cores=' + (nav.hardwareConcurrency || '?'),
    'memory=' + (nav.deviceMemory || '?'),
    'online=' + (nav.onLine ? 1 : 0),
    'cookie=' + (nav.cookieEnabled ? 1 : 0),
    'dnt=' + (nav.doNotTrack || ''),
  ].join('|'));

  b('ENV_LOCATION', [
    'href=' + encodeURIComponent(location.href),
    'origin=' + encodeURIComponent(location.origin),
    'secure=' + (window.isSecureContext ? 1 : 0),
    'referrer=' + encodeURIComponent(document.referrer || ''),
    't=' + Date.now(),
  ].join('|'));

  var features = {
    wasm: typeof WebAssembly,
    sab: typeof SharedArrayBuffer,
    offscreen: typeof OffscreenCanvas,
    webgl: ex(function () {
      var c = document.createElement('canvas');
      return !!(c.getContext('webgl') || c.getContext('webgl2'));
    }),
    webgpu: !!nav.gpu,
    rtc: typeof RTCPeerConnection,
    audio: typeof AudioContext,
    worker: typeof Worker,
    serviceworker: 'serviceWorker' in nav,
    cache: typeof caches,
    indexeddb: typeof indexedDB,
    localstorage: ex(function () {
      localStorage.setItem('rc', '1');
      localStorage.removeItem('rc');
      return 1;
    }),
    sessionstorage: ex(function () {
      sessionStorage.setItem('rc', '1');
      sessionStorage.removeItem('rc');
      return 1;
    }),
    ab_transfer: typeof ArrayBuffer.prototype.transfer,
    ab_resize: typeof ArrayBuffer.prototype.resize,
    growable: ex(function () {
      new ArrayBuffer(8, { maxByteLength: 16 });
      return 1;
    }, 0),
    fontface: typeof FontFace,
    fontfaceset: typeof FontFaceSet,
    fonts_size: ex(function () {
      return document.fonts.size;
    }),
    thenable_fontface: ex(function () {
      return 'then' in FontFace.prototype;
    }),
    gc: typeof window.gc,
    crypto: !!(window.crypto && window.crypto.subtle),
    bigint: typeof BigInt,
    dataview: typeof DataView,
    textencoder: typeof TextEncoder,
    beacon: typeof navigator.sendBeacon,
  };
  var parts = [];
  Object.keys(features).forEach(function (key) {
    parts.push(key + '=' + features[key]);
  });
  b('ENV_FEATURES', parts.join('|'));

  b('ENV_SCREEN', [
    'w=' + screen.width,
    'h=' + screen.height,
    'avail=' + screen.availWidth + 'x' + screen.availHeight,
    'dpr=' + devicePixelRatio,
    'inner=' + innerWidth + 'x' + innerHeight,
    'outer=' + outerWidth + 'x' + outerHeight,
    'colorDepth=' + screen.colorDepth,
  ].join('|'));

  var navTiming = ex(function () {
    var t = performance.getEntriesByType('navigation')[0] || {};
    return [
      'type=' + (t.type || '?'),
      'dns=' + Math.round((t.domainLookupEnd || 0) - (t.domainLookupStart || 0)),
      'connect=' + Math.round((t.connectEnd || 0) - (t.connectStart || 0)),
      'tls=' + Math.round((t.connectEnd || 0) - (t.secureConnectionStart || 0)),
      'ttfb=' + Math.round((t.responseStart || 0) - (t.requestStart || 0)),
      'dom=' + Math.round((t.domContentLoadedEventEnd || 0) - (t.startTime || 0)),
      'load=' + Math.round((t.loadEventEnd || 0) - (t.startTime || 0)),
    ].join('|');
  }, 'ex:perf');
  b('ENV_NAV_TIMING', navTiming);

  if (nav.storage && nav.storage.estimate) {
    nav.storage.estimate().then(
      function (estimate) {
        b('ENV_STORAGE', 'quota=' + estimate.quota + '|usage=' + estimate.usage);
      },
      function (error) {
        b('ENV_STORAGE', 'ex=' + error.name);
      },
    );
  }
})();
