/*
 * Phase 04 — one variant per page load.
 *
 * The station arms a variant preset (exact / exactD / ref3 / raw / exactW /
 * tag0 / status3 / maxop0 / has / noadd ...). This page just runs phase 03's
 * logic with that preset. When RC.autoReload is set, compat.js reloads the
 * page 2.5 s after the verdict so the operator only has to restart the guide
 * after a crash.
 */
(function () {
  'use strict';
  window.recon_beacon(
    '/beacon/PHASE_START',
    'phase=04_sweep|variant=' + window.RC.variant + '|stopAt=caladd|freeMode=' + window.RC.freeMode,
  );
  setTimeout(function () {
    window.settle('RECON_PHASE_TIMEOUT|04_sweep', false);
  }, 180000);
  arw_main();
})();
