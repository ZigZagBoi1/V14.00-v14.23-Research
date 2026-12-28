# Post-14.20-chain status reconciliation (offline)

Date: 2026-12-23. Offline only: no console runs, no payload transfer, no remote posts.
This reconciles the repo's current-status prose with (a) the 14.20/14.23 evidence merged
upstream 2026-12-20..22 (PRs #396, #397, #404, #413, #415) and (b) the closed-unmerged
PR #409 corrections, verified absent from master on 2026-12-23 and re-landed here. Head
at writing: `fe59dd2b`. Historical rows in append-only ledgers are left intact; every
correction below is dated.

## Scope

- **14.20**: kernel R/W + compiled ELF entry verified end-to-end on a retail PS5 Pro by
  an external bench (Unkown607, PR #415). Canvas2D userland R/W and Debug Settings are
  [M] with committed logs. Nothing here was measured on this repo's own bench.
- **14.23**: WebKit userland R/W is [M] (PR #404, committed beacon excerpt). Kernel R/W
  remains unproven.
- **14.10 / 14.22**: unchanged — kernel R/W remains unproven; bench A is away until
  2027-01-04 (`details/STATE.md`).
- FSELF/FPKG verification bypass remains unshipped.
- Everything is tethered per boot; no persistence is claimed anywhere in this doc.

## Evidence actually committed

| Claim | Grade | Evidence |
|-------|-------|----------|
| 14.20 full chain (fontRanges UAF → native ROP/SROP → GPU stale-PTE fd-table reclaim → pipe kernel R/W → ucred root → jitshm → ELF loader entry) verified end-to-end on a retail PS5 Pro, 2026-12-21 | [R] | `payloads/14.20-full/README.md:13-23` (Unkown607; PR #415, merged 2026-12-22); sanitized excerpt `payloads/14.20-full/evidence/14.20-verified-run.log` — no raw capture of the run is in the repo, so it does not meet the [M] bar |
| 14.20 Canvas2D userland R/W | [M] | `findings/FW1420_CANVAS_RW_CONFIRMED_2026-12-19.md`; committed log `details/fw1420_f3_canvas_rw_20261219.log` (elanonimo832, PR #396) |
| 14.20 Debug Settings unlocked | [M] | `findings/FW1420_DEBUG_SETTINGS_UNLOCKED_2026-12-19.md`; committed log `evidence/14.20-debug-settings-p12fd.log` (PR #397) |
| 14.20 chain re-confirmation probe | [R] (flagged) | `findings/FW1420_CANVAS_CHAIN_PROBE_2026-12-20.md` (elanonimo832, PR #413) — its run-level [M] grades cite an uncommitted scratch log (`scratch/1420-port/host-1420.log`); cite as [R] until those beacons are committed |
| 14.23 WebKit userland R/W (fontRanges reentrancy) | [M] | `findings/WEBKIT_14_23_FONTSEG_ARW_2026-12-16.md`; committed sanitized beacon excerpt `recon/evidence/fontseg_arw_proof_20261216.jsonl` (PR #404) |
| probe757 "live-tested 384-page fixes (VERDICT 83)" | [R] (commit message only) | commit `60fcdb6e` — no probe757 capture exists in the repo; per `details/INDEX.md:5-6` a row without a capture path is not evidence |

Grades follow the repo convention: [M] requires a committed raw capture, [R] is an
attributed report, [S] is a static/offline conclusion. External on-device results stay
attributed to their author and are not relabelled as local measurements.

## Re-landed corrections (PR #409, closed unmerged)

PR #409 ("docs(status): retire stale base-search and console-gate claims", head
`eae4e6a4`) was closed silently during the 2026-12-21 root-replacement incident, along
with #406/#410. Unlike #410 (whose content re-landed byte-exact via merged #418), #409's
16 added lines never landed — verified 2026-12-23: zero `2026-12-21` correction markers
in the five target files. They are re-landed here with two dated adaptations, both
disclosed:

1. `TODO.md` header correction: the original sentence named "#406/#407" as the open-PR
   queue (true on 2026-12-21, stale now). Re-anchored to the 2026-12-23 state: those PRs
   were closed during the incident and the work landed merged as #418/#419 on 2026-12-22.
2. README line references re-anchored (the "Research progress" block sits at ≈:119-134
   on current master).

The other 14 lines are byte-equivalent re-lands at:

- `TODO.md` (header snapshot correction; tail 2026-12-05 snapshot correction)
- `findings/ATTACK_PRIORITY_REFERENCE.md` (3: blocker 1 "pending RVA" retirement;
  NEXT STEPS item 2 same settlement; item 6 route-(d) narrowing to address-leak-only)
- `findings/EXPLOITATION_STATUS.md` (1: "RVA OPEN / re-run base search" framing
  retirement — RVA `0x724DB28` is [M] on 14.10 via p809v25e37/p811, image base settled
  hypothesis C)
- `findings/state/DISCOVERIES.md` (1: thr_new DISPUTE/"gate pending" retirement with
  the conflicting row-49 negative disclosed, not silently resolved)
- `findings/state/STATUS.md` (3: "NEXT SESSION: SGDT TEST" retirement via the SIDT
  hypervisor trap; "No test history yet" retirement — durable JSONL logging exists at
  `details/console-logs/events.jsonl`, 39,886 rows, tail run 1786; "Console testing —
  nothing tested on real hardware" retirement pointing at the live-console record)

All cited paths and row anchors were re-verified to exist at `fe59dd2b` before
re-landing (`findings/DEAD_ENDS.md:17/:45`, `findings/state/DISCOVERIES.md:49/:76/:119-121`,
`details/p809v25e37_try17_rodata_backwalk.md`, `details/p811_addrof_read_results.md`,
`findings/CAPABILITY_GRAPH.md`, `findings/ISSUE_339_BASE_ANCHOR_SETTLED_2026-12-09.md`,
`findings/FONTFACE_PROBE_VALIDITY_AUDIT_2026-11-05.md`,
`findings/SIDT_HYPERVISOR_TRAP_14_10.md`, `findings/state/KRECON-14.10-RESULTS.md`,
`details/console-logs/events.jsonl`).

## Stale current-status claims corrected

- `README.md` firmware-coverage row "14.20, 14.22, 14.23 | Analysis only ×4"
  (was :116): split into a 14.20 row (external [R]; Debug Settings [M]), a 14.22 row
  (Analysis only) and a 14.23 row (userland R/W [M]; kernel unproven), with an
  attribution footnote. This is the merged #415/#413/#396/#397/#404 evidence made
  visible at the top-level table.
- `findings/state/DISCOVERIES.md` 2026-12-19 row "14.10–14.23 kernel R/W remains
  unproven": superseded by a dated 2026-12-23 correction section; the 12-19 row is
  retained.
- `findings/state/STATUS.md` 2026-12-19 line "No 14.10–14.23 result is claimed":
  superseded by a dated 2026-12-23 correction; the 12-19 line is retained. `Last
  updated` bumped to 2026-12-23.

## What remains open

- 14.10 kernel R/W — unchanged; this is the repo's own active question
  (`details/STATE.md`); bench A is away until 2027-01-04. Nothing in the external 14.20
  result transfers to 14.10.
- 14.22 / 14.23 kernel R/W — unproven; 14.23 kernel-path analysis is still gated on an
  info leak (`findings/FW1423_CANVAS_RW_CONFIRMED_2026-12-18.md`).
- FSELF/FPKG verification bypass — no shipped hook in any payload.
- PR #413's beacon log is uncommitted; its run-level [M] grades should be re-graded
  [R] (or the author commits the log).
- probe757's "VERDICT 83" live-test claim has no committed capture and stays [R].
