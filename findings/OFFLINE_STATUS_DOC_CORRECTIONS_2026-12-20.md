# Offline status-document corrections (2026-12-20)

Scope: offline reconciliation from committed files only. No console was contacted, no probe was run, and nothing was posted remotely. Grade convention: [M] = raw capture from this bench; [R] = author-reported external/on-device result; [S] = static/offline conclusion. An external bench's capture is not promoted into local [M] evidence.

## 1. Retail 14.00 milestone report still described one console

- Live claim: `findings/RETAIL_14_00_KERNEL_RW_2026-12-18.md:3` said "demonstrated on one retail 14.00 console"; `:17` left the Debug Settings menu check open.
- Superseding committed record: PR #388 (merged as `d5b9857e`) added `evidence/14.00-retail-probe730-pid83.log`, an independent retail 14.00 full-chain capture contributed by @JohnThe3rd-naaep. Its `:944` is `P730JX ... elfOk=1`, `:986` is `P730K ... readMatch=1`, `:1073` is `P730$ ... rootFinal=1|verifyOk=1|cleanup=8234`, and `:1076` is `VERDICT 83`. The PID 79 local run in that same document keeps its original [M] row; the PID 83 data is kept author-attributed [R] here, not folded into local [M].
- Correction in place: the status line now says two retail consoles, names the PID 83 contributor and capture, and preserves the original "notification alone is not proof" caveat as the PID 79 run's record.
- Menu visibility: `:869` `P730G2 ... match=1|phase=jit_cred` proves the Debug Settings flag-page write/readback, not the Settings UI. Commit `7b9ea5c4` reports "debug menu visible" in its message; that stays [R] until a raw capture of the UI is committed.

## 2. DEAD_ENDS falsely said the 546e file did not exist

- Live claim: `findings/DEAD_ENDS.md:177` said "There is no `546e` file, so 'MapDirectMemory was never called' and 'fixed in 546e (untested)' are both wrong." `TODO.md:166` repeated the same claim as a caveat on the retirement.
- Checked facts: `probes/phase30_mapdirect_loader/546e_mapdm_writeback.lua` exists (11,647 bytes) and has no INDEX run row or matching `details/` capture. The same DEAD_ENDS row already records that 546c reaches stage C and 552a/552c/552e reach the MapDM call; the dead end rests on the mmap(477)+dmem0 (545h) supersession, not on a missing file.
- Correction in place: a dated file-existence correction in DEAD_ENDS and a resolved caveat in TODO. No dead-end verdict changes.

## Overlap checks that shaped this branch

- Open PR #394 touches `README.md`, `details/INDEX.md`, `findings/POST_MARHEN_STATUS_RECONCILIATION_2026-12-19.md`, `findings/state/DISCOVERIES.md`, and `findings/state/STATUS.md`. None of its content files are edited here.
- `findings/SESSION_2026-12-14.md` section 9 also carries a retired fd-table harness blocker, but open PR #398 edits that file; it is deliberately left to that PR.
- `findings/progress.json` has a stale tooling-count note, but open PR #400 edits that file; it is deliberately left for a separate follow-up.
- Only an append-only `details/INDEX.md` row is added here; it may need a tail merge when PR #394 lands.
