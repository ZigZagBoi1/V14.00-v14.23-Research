/*
 * Phase 01 — FontFace/FontFaceSet semantics without the UAF.
 *
 * This is the guard oracle from the issue #371 triage:
 *  - a real CSS-connected face added to a fresh FontFaceSet;
 *  - a real CSS-connected face added to document.fonts (its own set);
 *  - a script-created face added to a fresh set;
 *  - has()/delete()/check() return values around each step.
 *
 * Nothing here removes a stylesheet while the engine holds a stale reference,
 * so it is safe to run repeatedly. The exception names/messages tell us
 * whether 14.23's add() guard differs from the public WebKit source.
 */
(function () {
  'use strict';
  function b(tag, data) {
    window.recon_beacon('/beacon/' + tag, data);
  }
  function enc(value) {
    return encodeURIComponent(String(value === undefined ? '' : value).slice(0, 160));
  }
  function fmt(value) {
    if (value === undefined) return 'undefined';
    if (value === null) return 'null';
    if (typeof value === 'object') {
      try {
        if (typeof value.length === 'number') return 'len:' + value.length;
      } catch (e) {}
      return 'object';
    }
    return String(value);
  }
  function attempt(tag, fn) {
    try {
      var value = fn();
      b(tag, 'ok=1|ret=' + enc(fmt(value)));
      return value;
    } catch (error) {
      b(tag, 'ok=0|name=' + enc(error.name) + '|msg=' + enc(error.message));
      return undefined;
    }
  }

  b('FONT_BASELINE', [
    'document_fonts=' + !!document.fonts,
    'size=' + (document.fonts ? document.fonts.size : '?'),
    'status=' + (document.fonts ? document.fonts.status : '?'),
    'then_descriptor=' + enc(
      (function () {
        var descriptor = Object.getOwnPropertyDescriptor(FontFace.prototype, 'then');
        return descriptor ? Object.keys(descriptor).join(',') : 'none';
      })(),
    ),
  ].join('|'));

  // Arm the verdict before anything that could throw synchronously, so a
  // missing API still produces a run row instead of a silent black page.
  setTimeout(function () {
    window.settle('RECON_FONT_DONE|faces=' + (cssFaces ? cssFaces.length : '?'), true);
  }, 6000);

  // 1. Script-created face in a fresh set.
  var setA = attempt('FONT_NEW_SET', function () {
    return new FontFaceSet([]);
  });
  var faceA = attempt('FONT_NEW_FACE', function () {
    return new FontFace('reconA', 'local(Arial)');
  });
  if (setA && faceA) {
    attempt('FONT_A_ADD', function () {
      setA.add(faceA);
      return setA.has(faceA);
    });
    b('FONT_A_STATE', 'has=' + enc(setA.has(faceA)) + '|status=' + enc(faceA.status));
    attempt('FONT_A_DELETE', function () {
      return setA.delete(faceA);
    });
    b('FONT_A_AFTER_DELETE', 'has=' + enc(setA.has(faceA)) + '|status=' + enc(faceA.status));
  }

  // 2. A face produced by a real @font-face rule: this is the CSS-connected
  //    shape the chain's target has. document.fonts.load() hands us the object.
  var style = document.createElement('style');
  style.textContent = '@font-face{font-family:reconcss;src:local(Arial);unicode-range:U+0043;}';
  document.head.appendChild(style);

  var cssFaces = null;
  var loadStarted = Date.now();
  var loadPromise = null;
  try {
    loadPromise = document.fonts.load('1em reconcss', 'C');
  } catch (loadError) {
    b('FONT_CSS_LOAD', 'ok=0|ms=0|name=' + enc(loadError.name) + '|msg=' + enc(loadError.message));
  }
  if (!loadPromise) {
    b('FONT_LOAD_API', 'missing=1');
  } else {
    Promise.resolve(loadPromise).then(
    function (faces) {
      cssFaces = faces;
      b('FONT_CSS_LOAD', 'ok=1|ms=' + (Date.now() - loadStarted) + '|count=' + (faces ? faces.length : -1));
      if (!faces || !faces.length) {
        b('FONT_CSS_FACE', 'none=1');
        return;
      }
      var face = faces[0];
      var descriptor = {};
      ['family', 'style', 'weight', 'stretch', 'unicodeRange', 'featureSettings', 'display', 'status'].forEach(function (key) {
        try {
          descriptor[key] = face[key];
        } catch (e) {
          descriptor[key] = 'ex:' + e.name;
        }
      });
      var keys = [];
      Object.keys(descriptor).forEach(function (key) {
        keys.push(key + '=' + enc(descriptor[key]));
      });
      b('FONT_CSS_FACE', keys.join('|'));

      b('FONT_CSS_OWN', 'has=' + enc(document.fonts.has(face)) + '|check=' + enc(document.fonts.check('1em reconcss')));
      attempt('FONT_CSS_READD_OWN', function () {
        document.fonts.add(face);
        return document.fonts.has(face);
      });

      var fresh = attempt('FONT_CSS_FRESH_SET', function () {
        return new FontFaceSet([]);
      });
      if (fresh) {
        attempt('FONT_CSS_ADD_FRESH', function () {
          fresh.add(face);
          return fresh.has(face);
        });
        b('FONT_CSS_FRESH_STATE', 'size=' + fresh.size + '|has=' + enc(fresh.has(face)));
      }
    },
    function (error) {
      b('FONT_CSS_LOAD', 'ok=0|ms=' + (Date.now() - loadStarted) + '|name=' + enc(error.name) + '|msg=' + enc(error.message));
    },
    );
  }

  // 3. Thenable access on a plain face. No layout, no removal: only whether
  //    the getter is reachable and what kind of value it produces.
  var thenFace = attempt('FONT_THEN_FACE', function () {
    return new FontFace('reconThen', 'local(Arial)');
  });
  if (thenFace) {
    b('FONT_THEN_DESC', 'before=' + enc(Object.prototype.hasOwnProperty.call(thenFace, 'then')));
    attempt('FONT_THEN_GET', function () {
      return thenFace.then;
    });
    b('FONT_THEN_AFTER', 'has=' + enc(thenFace.then !== undefined) + '|status=' + enc(thenFace.status));
  }
})();
