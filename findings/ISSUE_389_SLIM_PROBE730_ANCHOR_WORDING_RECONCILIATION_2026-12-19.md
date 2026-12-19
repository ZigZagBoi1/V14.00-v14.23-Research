# Cross-check: issue #389 slim 14.00 replication, winner_anchor wording and hit-rate claims (offline, 2026-12-19)

Date: 2026-12-19
Type: offline reconciliation of upstream issue #389 (Dinfcs/Lucho, 2026-12-19 15:35Z) and PR #388 (JohnThe3rd-naaep) against committed source and local records at `origin/master` `ea5c5fdbf`.
Grades: all source conclusions here **[S]**. The reporter's counts and the PR author's on-device capture stay external **[R]** attributed to their authors; the inference "43 may not be fat-specific" stays **[I]**. No local grade is created or promoted, and no console was contacted.

## 1. Claim matrix

| Claim | Source | Verdict |
|---|---|---|
| `winner_anchor` selects the WINNER carrier / makes the exploit fire on fat | `README.md:31,71-76`, `RELEASE_NOTES.md:19` | Unsupported by source: the anchor is a diagnostic label only (§2) |
| WINNER idx=43 in 49/49 attempts on a slim 14.00 | issue #389, external | Reported [R]; consistent with a first-match reclaim lottery, not evidence of a calibration input |
| "43 may not be fat-specific" | issue #389, author-labeled [I] | Retained [I]; no local measurement decides it |
| 2/50 (4%) successes; 8 tail-found with `slot=-1` | issue #389, external | Reported [R]; no local hit-rate captures exist to compare |
| "May take 1-5 attempts" | `RELEASE_NOTES.md:45`, `README.md:31,76` | Advisory, not measured (§3) |
| Independent 14.00 chain success, `CODEEXEC=1`, `VERDICT 83` | PR #388 evidence log, external | Author's [M] capture; corroborates the existing 14.00 record, adds no local milestone |

## 2. `winner_anchor` is a diagnostic label, not a selector [S]

`exploit/motosquid-14.00/document/en/ps5/src/webkit/arw.js`:

- `:13-15` — comment: "Historical reference only (logged as `a=` in `WINNER_SCAN`). The carrier index is a reclaim-site lottery and is not a calibration input." `WINNER_ANCHOR = GEOMETRY.winner_anchor`.
- `:1234-1239` — the anchor's only use is the `a=${WINNER_ANCHOR}` field of the `WINNER_SCAN` beacon.
- `:1244-1246` — `find_winner()` returns the first carrier view whose `WRAPPER_OFFSET` pointer and `TABLE_OFFSET` contents match; it does not consult the anchor.
- `:1270` — `winner = find_winner()`; `:1308-1311` — the `WINNER` beacon's `idx=` is that actual matched index.

Therefore changing 41 to 43 cannot select a different carrier, and the causal wording in `RELEASE_NOTES.md:19` and `README.md:71-76` is unsupported by the shipped code. The calibration actually served is `exploit/motosquid-14.00/document/en/ps5/src/firmware/calibration/14.00.js:11` (`winner_anchor: 43`) loaded by `main.js:90`; a different, older tree at `exploit/firmware/calibration/14.00.js:15-18` still holds 41 with 670/673 indices. `RELEASE_NOTES.md:17` cites `calibration/14.00.js`, a path that does not exist at this tip.

## 3. Hit-rate provenance [S]

- `RELEASE_NOTES.md:45` says "May take 1-5 attempts. A fresh reboot before attempting improves odds"; `README.md:31,76` also quote ~3 fires after reboot on fat. `exploit/motosquid-14.00/README.md:57,61` and `DEBUG_SETTINGS_14.00.md:125-130` only say to expect "a few attempts" because reclaim is probabilistic.
- `findings/RETAIL_14_00_KERNEL_RW_2026-12-18.md:17,23` explicitly says one success does not establish a stable hit rate and that "Repeatability and hit rate remain unmeasured."
- `POCs/12-gpu-stale-pte-kernel-read.md:279` gives a coarse primitive-level rate (one-third to one-half), not a probe730 end-to-end rate.
- The only local full-chain capture, `evidence/14.00-local-probe730-pid79.log:3,7,14-15`, is one success with `firstDup=17` (fat-like geometry), `slot=0 hit=1024`, `verifyOk=1 rootFinal=1 gpuDirect=1 jxOk=1 elfOk=1 CODEEXEC=1`. It is not a hit-rate measurement and cannot validate or refute slim reliability.

The 1–5 attempt figure should be read as advisory. Issue #389's 2/50 is attributed external data, not a local grade.

## 4. Failure-mode mapping [S]

`exploit/motosquid-14.00/document/en/ps5/src/poc/payload.probe730.js`:

- `:1262` — `note=no-tail-or-tb`, matching the reporter's 37/50 failures; this is the kernel fd-table tail stage, not the WebKit winner.
- `:1270-1281` — `hit`/`hitSlot` start at `-1`, are set only on a forged-fd signature match, then cleared when outside the fd range; `slot=-1 hit=-1` after a tail is a tableB signature/range-guard miss.
- `:112` (`P730_REFERENCE_FIRST_DUP = 14`) and `:1071` (`fdAlign = clamp(firstDup - 14, -8, 8)`) — the reporter's `firstDup=14` gives `fdAlign=0`, so the fat fd compensation is a no-op on that unit.

PR #388's committed log (`evidence/14.00-retail-probe730-pid83.log`, 89,389 bytes / 1,076 lines, SHA-256 `d2da8d3f70064b3c478ea872d0f83ea19fa9c111a4c6426df091a1b5308c8981`) is a separate retail 14.00 run with `CODEEXEC=1` and `VERDICT 83`; it corroborates `findings/RETAIL_14_00_KERNEL_RW_2026-12-18.md:9-17` without adding a local milestone.

## 5. Bookkeeping

- One grade-S reconciliation row appended to `details/INDEX.md`; this doc is its citation.
- Reply draft: `.local/issue389-reply-2026-12-19.md` (gitignored); posting requires separate approval.
- README/RELEASE_NOTES wording changes are NOT in this diff: six open PRs (#385-#392) touch README, and the owner just authored those files. They are deferred until those PRs merge; the stale calibration comment is already corrected in #390.
- No console work, no grade-M claim, no external number folded into local evidence.
