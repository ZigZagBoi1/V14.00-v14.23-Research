/*
 * recon/agent/compat.js
 * Environment shim for the 14.23 recon campaign.
 *
 * arw23.js is a copy of exploit/webkit/arw.js. It expects four globals that
 * the full exploit loader normally provides: GEOMETRY (not used anymore in the
 * recon copy), logger, settle and boot_native_stage. This file supplies them,
 * wraps navigator.sendBeacon so every event is tagged with run/phase/seq, and
 * adds an on-screen panel for the non-destructive phases.
 */

(function () {
  'use strict';

  var RC = Object.assign(
    {
      mode: 'recon',
      phase: '00_env',
      variant: 'exact',
      run: 'local',
      panel: false,
      autoReload: false,
      carrierCount: 300,
      pairCount: 800,
      stageBiasCells: 11,
      earlyStringIndex: 1523,
      earlyDashIndex: 1527,
      winnerAnchor: 41,
      carrierBytes: 192,
      stopAt: 'caladd',
      dumpChunk: 96,
      freeMode: 'style',
      hasFirst: true,
      continueOnAdd: false,
      pickNth: -1,
    },
    window.RC || {},
  );
  window.RC = RC;

  var seq = 0;
  var run = String(RC.run || 'local');
  var phase = String(RC.phase || 'unknown');
  var variant = String(RC.variant || '');

  // ---- on-screen panel (only when the phase asks for it) -------------------
  var panel = null;
  var lines = [];
  window.RECON_LINES = lines;
  function paint() {
    if (!panel) return;
    panel.textContent =
      'PS5 14.23 recon  run=' + run + '\n' +
      'phase=' + phase + '  variant=' + variant + '\n' +
      '------------------------------------\n' +
      lines.join('\n');
  }
  function panelLine(text) {
    lines.push(String(text).slice(0, 160));
    while (lines.length > 16) lines.shift();
    paint();
  }
  if (RC.panel) {
    var style = document.createElement('style');
    style.textContent =
      '#recon-panel{position:fixed;left:0;top:0;z-index:2147483647;margin:0;padding:10px 12px;' +
      'background:#000d;color:#7dff9b;font:12px/1.35 monospace;white-space:pre;pointer-events:none}';
    (document.head || document.documentElement).appendChild(style);
    panel = document.createElement('pre');
    panel.id = 'recon-panel';
    (document.body || document.documentElement).appendChild(panel);
    paint();
  }

  // ---- beacon transport ----------------------------------------------------
  var nativeSend = navigator.sendBeacon ? navigator.sendBeacon.bind(navigator) : null;
  function tagged(url) {
    var sep = url.indexOf('?') >= 0 ? '&' : '?';
    return (
      url +
      sep +
      'run=' + encodeURIComponent(run) +
      '&seq=' + ++seq +
      '&phase=' + encodeURIComponent(phase) +
      '&variant=' + encodeURIComponent(variant)
    );
  }
  function send(url, body) {
    var text = body === undefined || body === null ? '' : String(body);
    panelLine('> ' + String(url).replace('/beacon/', '') + ' ' + text.slice(0, 110));
    try {
      if (nativeSend) return nativeSend(tagged(url), text);
    } catch (e) {}
    try {
      return fetch(tagged(url), { method: 'POST', body: text, keepalive: true }).then(
        function () {
          return true;
        },
        function () {
          return false;
        },
      );
    } catch (e2) {
      return false;
    }
  }
  try {
    navigator.sendBeacon = function (url, body) {
      return send(url, body);
    };
  } catch (e) {}
  window.recon_beacon = send;

  // ---- globals expected by arw23.js ---------------------------------------
  window.logger = {
    init: function () {},
    info: function (message) {
      panelLine('i ' + message);
      send('/beacon/LOG', 'level=info|msg=' + encodeURIComponent(String(message).slice(0, 300)));
    },
    error: function (message) {
      panelLine('E ' + message);
      send('/beacon/LOG', 'level=error|msg=' + encodeURIComponent(String(message).slice(0, 300)));
    },
  };

  window.settle = function (value, ok) {
    if (window.__recon_terminal) return;
    window.__recon_terminal = true;
    panelLine((ok ? 'PASS ' : 'DONE ') + value);
    send('/beacon/VERDICT', 'ok=' + (ok ? 1 : 0) + '|value=' + String(value).slice(0, 500));
    if (RC.autoReload) {
      setTimeout(function () {
        var base = location.pathname || '/';
        location.href = base + '?r=' + Date.now();
      }, 2500);
    }
  };

  // The full chain calls this only after a working ARW graph. Recon stops
  // before that point; this stub keeps arw23.js self-contained.
  window.boot_native_stage = function (handoff) {
    send(
      '/beacon/STAGE_BOOT_DISABLED',
      'recon=1|keys=' + Object.keys(handoff || {}).join(','),
    );
    return Promise.resolve();
  };

  // ---- error reporting -----------------------------------------------------
  window.addEventListener('error', function (event) {
    send(
      '/beacon/JSERROR',
      'msg=' + encodeURIComponent(String(event.message || 'error').slice(0, 200)) +
        '|line=' + event.lineno + '|col=' + event.colno,
    );
  });
  window.addEventListener('unhandledrejection', function (event) {
    var reason = event.reason;
    send(
      '/beacon/JSREJECT',
      'msg=' + encodeURIComponent(String((reason && reason.message) || reason).slice(0, 200)),
    );
  });

  send(
    '/beacon/RUN_START',
    'ua=' + encodeURIComponent(navigator.userAgent) +
      '|href=' + encodeURIComponent(location.href) +
      '|t=' + Date.now(),
  );
})();
