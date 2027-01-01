# STATE.md probe-order reconciliation (2027-01-01)

`details/STATE.md:16,20,21` still mirror the earlier `findings/SESSION_2026-12-14.md`
§8.4 ordering (`p922 > p921 > p923`, "p922 decides") and §9's pre-fix harness
verdict. Both were superseded in that same session by later sections and by a
merged harness commit. This is a dated correction; the historical §8.4/§9 text
stays intact as a record.

## What changed

| Topic | Stale `details/STATE.md` text | Current evidence |
|---|---|---|
| First probe on the bench | `p922 > p921 > p923`; "p922 ... decides whether the GPU reads a GPU-bit page through the submit on 14.10"; "bench-gated behind p922" | `findings/SESSION_2026-12-14.md:2328`: "**Order on the bench is now: p923, not p922.** It makes every call p922 makes and three more only when p922 would have stopped. p922 stays in the tree as the reference the dry-run of p923 is derived from." `:2377`: "p923 ... stays the first probe on the bench." |
| Harness geometry | §9.3's "The step after it is blocked on the harness, not on an idea": 984 `dup` per round against 8,220 needed | Commit `65775af88` (`tools/bench/boot.bench-ext.js`, `tools/bench/rop.bench-ext.js`, `tools/tests/test_harness_raw_rounds.js`) added raw items, 4096 raw rounds and a `0x7000` ROP limit; `details/STATE.md:16` already records the resulting 14/14 dry-run checks and 8,220 `dup` at 145/round = 57 rounds. p923 itself never needed more than 2 items in a round (`SESSION_2026-12-14.md:2373`). |

## Corrected values (applied via `tools/state.py set`)

- `active_question`: p923 is the deciding probe; p922 remains the reference the
  p923 dry-run is derived from; the fd-table step is bench-gated behind p923,
  not blocked by harness geometry.
- `next_action`: bench back 2027-01-04 — verify firmware first, then p923, with
  p922 as reference and p921 next; no fresh build required for the harness.
- `queued_probes`: `p923 > p922 (reference) > p921`; other queued items unchanged.

No console contact occurred; all 14.10 runs remain bench-gated, and the user's
13.20 console is unaffected.
