/*
 * Phase 05 — delivery and network fingerprint.
 *
 * Measures the path that matters for this campaign: same-origin fetch, beacon
 * burst reliability, storage/cache behavior and resource timing. Safe to run
 * repeatedly. The burst is deliberately numbered so analyze.py can report
 * gaps (a gap is evidence about sendBeacon/HTTPS, not about WebKit).
 */
(function () {
  'use strict';
  function b(tag, data) {
    window.recon_beacon('/beacon/' + tag, data);
  }
  function now() {
    return Math.round(performance.now());
  }

  // Arm the verdict first; a synchronous API failure should still produce a
  // run row. The burst normally finishes well before this.
  setTimeout(function () {
    window.settle('RECON_ENTRY_DONE', true);
  }, 20000);

  b('ENTRY_START', [
    'href=' + encodeURIComponent(location.href),
    'ua=' + encodeURIComponent(navigator.userAgent),
    'referrer=' + encodeURIComponent(document.referrer || ''),
    'visibility=' + (document.visibilityState || '?'),
  ].join('|'));

  // Same-origin GET with timing.
  var started = now();
  fetch('/ping?phase=05&t=' + Date.now(), { cache: 'no-store' }).then(
    function (response) {
      b('ENTRY_FETCH', 'ok=1|status=' + response.status + '|ms=' + (now() - started) + '|type=' + response.type);
      return response.text();
    },
    function (error) {
      b('ENTRY_FETCH', 'ok=0|name=' + error.name + '|ms=' + (now() - started));
    },
  );

  // Resource timing for everything this page already loaded.
  try {
    var resources = performance.getEntriesByType('resource');
    b('ENTRY_RESOURCES', 'count=' + resources.length);
    for (var i = 0; i < resources.length && i < 24; i++) {
      var entry = resources[i];
      b(
        'ENTRY_RES',
        'i=' + i +
          '|name=' + encodeURIComponent(String(entry.name).slice(-80)) +
          '|ms=' + Math.round(entry.duration) +
          '|dns=' + Math.round((entry.domainLookupEnd || 0) - (entry.domainLookupStart || 0)) +
          '|tls=' + Math.round((entry.connectEnd || 0) - (entry.secureConnectionStart || 0)) +
          '|size=' + (entry.transferSize || 0),
      );
    }
  } catch (e) {
    b('ENTRY_RESOURCES', 'ex=' + e.name);
  }

  // Storage/cookies.
  b('ENTRY_COOKIE', 'before=' + encodeURIComponent(document.cookie || ''));
  document.cookie = 'recon=1; path=/; max-age=60';
  b('ENTRY_COOKIE', 'after=' + encodeURIComponent(document.cookie || ''));
  if (window.caches) {
    caches.keys().then(
      function (keys) {
        b('ENTRY_CACHES', 'count=' + keys.length + '|names=' + encodeURIComponent(keys.slice(0, 8).join(',')));
      },
      function (error) {
        b('ENTRY_CACHES', 'ex=' + error.name);
      },
    );
  }
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.getRegistrations().then(
      function (list) {
        b('ENTRY_SW', 'count=' + list.length);
      },
      function (error) {
        b('ENTRY_SW', 'ex=' + error.name);
      },
    );
  }

  // Beacon burst: 24 numbered events, 50 ms apart. analyze.py reports gaps.
  var n = 0;
  var timer = setInterval(function () {
    n++;
    b('ENTRY_BURST', 'n=' + n + '|t=' + now() + '|junk=' + 'x'.repeat(16));
    if (n >= 24) {
      clearInterval(timer);
      b('ENTRY_BURST_END', 'n=' + n);
      setTimeout(function () {
        window.settle('RECON_ENTRY_DONE', true);
      }, 800);
    }
  }, 50);
})();
