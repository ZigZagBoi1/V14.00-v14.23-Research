# FW 14.20 PS5 Pro — Canvas2D chain probe: results (2026-12-20)

## Summary
Canvas2D chain probe (`canvas-chain.js`) executed on **PS5 Pro CFI-7000 / 14.20** via the User's Guide
(launcher default `canvas2d_chain`). Two runs, same pattern. Beacons in `host-1420.log` (tags `CVX-*`).

## Results

### Canvas2D R/W — CONFIRMED [M]
- `CVX-R1-VERDICT grade=M|status=RW_CONFIRMED|getter=1` (run 1: alias=1; run 2: alias=0).
- `CVX-R1-ALIAS-FOUND` + `CVX-R1-REVERSE-OK FULL BIDIRECTIONAL R/W CONFIRMED [M]`.
- Canvas2D R/W **re-confirmed** on 14.20 Pro, grade=[M], bidirectional validation.

### Addrof/stale-state arm — candidate [M]
- `CVX-ADDROF-ALIAS-FOUND grade=M|spray=11`, `CVX-ADDROF-REVERSE-OK grade=M|spray=11|bidirectional=1`,
  `CVX-ADDROF-ALIAS grade=M|spray=11|lw=1.011|validation=BIDIRECTIONAL`.
- Bidirectionally validated alias/leak candidate, grade=[M]. Not yet a raw leaked pointer.
- `CVX-ADDROF-MSIZE grade=I|proxy=CLEAN_STATE0` — proxy, not a direct m_size read.

### Underflow arm — no-op [I]
- depths 1–5: `CVX-ADDROF-UNDERFLOW-NOOP ... stateChanged=0` in all → `restore()` no-op,
  underflow NOT proven (grade=[I]).

### GPU handoff / Debug Settings — NOT REACHED
- The log ends after the underflow arm (depth=5). No `CVX-GPU-*`, `CVX-DEBUG-*`,
  `CVX-VERDICT` or `CVX-DONE`. The chain did not reach the GPU handshake with `payload.probe730-1420.js`.
- Possible **renderer crash / out-of-memory** on the PS5 after the underflow
  ("memory message" seen on console). Both runs cut at the same point
  → deterministic stop, not a random hang.

## FontFace probe (INCONCLUSIVE) — deprioritized
- NO_RECLAIM in all 3 variants (FULL/NODELETE/NOREMOVE); valid run (getter=1, resolved=1, scans=3,
  no errors), all zeros at +0x58/+0x68 over the 192-byte size class.
- Caveats: trigger does not force the native free (style/thenFace refs retained), only 192 bytes
  (p563 swept 13 sizes on 14.10), timing window (write after 400ms outside).
- Conclusion: FontFace **not demonstrated as patched** → deprioritized / unconfirmed.
  Revisit with corrected trigger (drop style refs) + 13-size sweep.

## Final run grades
- canvas_rw: **[M]** RW_CONFIRMED (bidirectional).
- addrof alias: **[M]** candidate (bidirectional), not a raw pointer.
- underflow: **[I]** no-op.
- gpu_debug_settings: **not reached** [I]/pending (no beacons).

## Files
- Probe: `scratch/1420-port/motosquid-1420/document/en/ps5/src/webkit/canvas-chain.js`
- Harness doc: `scratch/1420-port/CANVAS2D_CHAIN_PROBE_2026-12-20.md`
- Beacons: `scratch/1420-port/host-1420.log` (tags `CVX-*`, `FFX-*`)
- Tests: `tests/test_canvas2d_chain.js`, `tests/test_canvas2d_launcher.js`, `tests/test_canvas2d_audit_blockers.js` (38/38)

## Pending / next steps
- Investigate the renderer crash / out-of-memory after the underflow (or before the GPU handoff).
- Convert the alias candidate into a raw leaked pointer (real addrof).
- Revisit FontFace with corrected trigger + 13-size sweep (deprioritized).
- `payload.probe730-1420.js` still has `calibrated: false` (placeholder offsets/geometry).
- opencode still broken: `The model 'qwen4' does not exist` (direct fallback used by the Dev).

## Audit context / design rationale

This probe was designed with controls that address error patterns found in earlier
Canvas2D addrof probes (audited 2026-12-19/20), which invalidated several earlier
conclusions:
- zero-initialized ArrayBuffer backing can mask reclaim (zero is inconclusive, not negative);
- lazy `save()` realization means "state at heap"/"m_size" labels were not direct reads;
- unidirectional alias checks produced false positives (e.g. a lineWidth coincidence).

The new probe therefore uses: bidirectional alias validation (ALIAS-FOUND + REVERSE-OK)
before any [M] grade, `zero => INCONCLUSIVE`, a generic nonzero-byte census, and honest
[I]/[M] grades. The first audit of this new probe found the same error patterns again;
they were fixed before the PS5 run (38/38 regression tests).

---

## Correction (2026-12-23): run-level grades regraded to [R] — beacons are not committed

The run-level claims above grade the two runs as measured on-device **[M]** (:9-12, :14-17, :39-43). Their beacon evidence is `scratch/1420-port/host-1420.log` (:5, :48), and the probe and harness doc cited under "Files" live under `scratch/1420-port/` (:46-47) — no `scratch/` path is tracked in this repository, and a repo-wide search finds no committed `CVX-*`/`FFX-*` capture. Per the ledger rule (`details/INDEX.md:6` — "a row without a capture path is not evidence"), the run-level grades are regraded to author-attributed **[R]** — reported by elanonimo832 (PR #413, commit 0f91cd89) — pending a committed beacon capture. The other cited files are likewise absent from the tracked tree: `tests/test_canvas2d_chain.js` and companions (:49; `tests/` contains no such files) and `payload.probe730-1420.js` (:26, :55). The methodology and audit-context commentary (:58-70) is unaffected. Committing the `CVX-*` beacon log under `details/` would restore the run-level [M] grades; the title and Summary remain accurate as a results report — this note changes only the evidence grades.
