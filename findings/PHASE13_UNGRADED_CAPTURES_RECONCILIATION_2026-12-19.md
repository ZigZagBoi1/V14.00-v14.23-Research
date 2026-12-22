# Phase 13 Ungraded Capture Reconciliation — 2026-12-19

## Scope and method

Thirteen `details/INDEX.md` rows (lines 3424-3436, dated 2026-11-03 / 2026-11-05) were left at grade `?` even though each binds a committed raw capture under `details/phase13_webkit/`. This document re-derives a verdict for each from the capture bytes, states what each capture proves and does **not** prove, and assigns the grade supported by that evidence.

Method rules applied:

- All 13 raw captures were read in full; the load-bearing ones (`p588d v6`, `p632`, `p636`, plus `p588d v7/v8b`, `p589`, `p631`, `p635`) were spot-checked directly against the quoted beacons before writing.
- `details/INDEX.md` is append-only: the 13 historical `?` rows at lines 3424-3436 are left byte-identical. The grade corrections are **new appended rows** with unique probe names that point at the same committed captures. No historical row is edited in place.
- Grade **M** requires a committed raw capture — all 12 M rows below have one. `p632` is grade **S** because its verdict is a *static version-scope* conclusion (the vulnerable escape analysis post-dates the 605.1.15 branch point); the capture's `gc()` was unavailable, so the CVE trigger path was never actually exercised on device. Calling that an M would overstate the measurement.
- Every count in this document is re-derived programmatically from the data table below (anchored to the `proposed grade` cell), not copied from prose or from a subagent's summary. The generator block is reproduced verbatim in the count section.

## Data table (13 rows)

| probe | capture path | re-derived verdict: what it proves and does NOT prove | proposed grade |
|---|---|---|---|
| p588d v6 definitive null test | details/phase13_webkit/p588d_v6_definitive_null_test_20261103.txt | PROVES: style setter survives on a zeroed +0x08..+0x50 buffer (hit34 rc=3, STYLE_OK, all pre-dump qwords zero) and never dereferences the reclaimed region. DOES NOT PROVE: 'writes nothing' or backing()==null — there is no post-dump; those are the capture's own inference, not measured bytes. | M |
| p588d v7 trigger sweep | details/phase13_webkit/p588d_v7_trigger_sweep_20261103.txt | PROVES: a 0xDEADDEADDEADDEAD sentinel at +0x58 survives all three FontFace IDL triggers (LOAD_OK/ADD_OK/STYLE_OK, hit60 rc=3), so none of load/add/style reads +0x58. DOES NOT PROVE: closure of *all* entry points — FontFaceSet C++ paths and FontFace::adopt were not exercised here (see p589). | M |
| p588d v8b engine write map | details/phase13_webkit/p588d_v8b_engine_write_map_20261103.txt | PROVES: the trap continuation changes exactly 10 bytes (rc +0x00 2->3; T at +0x58; W at +0x68; byte +0x85 zeroed) and +0x82 stays Pending, so setStatus/iterateClients never run. DOES NOT PROVE: the +0x68 label — capture calls it m_wrapper/FontFace*, while the pinned source calls the field m_wrapper/WeakPtrImpl; field identity is unresolved. | M |
| p589 alpha FontFaceSet trigger | details/phase13_webkit/p589_alpha_fontfaceset_trigger_20261103.txt | PROVES: the full 8-byte DEAD sentinel at +0x58 is unchanged at four checkpoints (POST_A, POST_B, POST_C, FINAL) with +0x85=AA and +0x82=0; VERDICT=BETA_GATE. No tested FontFaceSet C++ path touches the freed buffer. DOES NOT PROVE: 'ALL entry points' — FontFace::adopt (FontFace.cpp:325-330) was not tested directly; the set was simply empty (FSIZE=0). | M |
| p590 two-UAF test | details/phase13_webkit/p590_two_uaf_test_20261103.txt | PROVES: TWO_UAF=YES in run 2 with a distinct object (BH50 rc=3, T/W/B and TAG=34 differ from run-1 AH56 TAG=17); run 1 itself is L2-FAIL. Two independent UAF events were observed. DOES NOT PROVE: a same-buffer double reclaim — the second UAF lands on a different object, not a second reclaim of the first freed slot. | M |
| p629 Canvas2D offset map | details/phase13_webkit/p629_canvas2d_offset_map_20261105.txt | PROVES: 13/13 readable numeric properties match spray values exactly with zero pointer-shaped values, and all reads are C++-state-stack mediated — a same-type bidirectional R/W alias. DOES NOT PROVE: a pointer leak via the tested surface; no vtable/m_canvas/m_stateStack buffer pointer is reachable. A separate info-leak is still required. | M |
| p630 text-base survey | details/phase13_webkit/p630_textbase_leak_survey_20261105.txt | PROVES: eight enumerated routes yield no native address (Error.stack url:line:col only, quantized performance.now, DFG OSR exit correct, no debug APIs, native toString clean, no regex anomaly on the simple trigger, zeroed navigation timing, performance.memory absent). DOES NOT PROVE: deadness of untested regex patterns (route G was only a simple global-exec trigger) or of FinalizationRegistry as a callback oracle — H-CALLBACK fired=false, so FR never fired during the probe. | M |
| p631 webp CVE-2023-4863 | details/phase13_webkit/p631_webp_cve_2023_4863_20261105.txt | PROVES: all four named PoCs are handled without a crash (three LOADED, talbeerysec DECODE ERROR). DOES NOT PROVE: 'Sony patched/updated libwebp past 1.3.2' — that is a build-date inference (Sep 2026 vs Sep 2023); WEBKIT_FINDINGS.md:1214-15 attributes rejection to the demuxed rect check before applyPostProcessing, a different mechanism from a Huffman-table version fix. | M |
| p632 CVE-2025-43529 DFG StoreBarrier | details/phase13_webkit/p632_cve_2025_43529_dfg_storebarrier_20261105.txt | PROVES: zero type-confusion hits in 350 attempts and a correct weak-reference track in every case; the vulnerable potentialStackEscapes/PhaseMode::Global escape analysis post-dates the 605.1.15 branch point. DOES NOT PROVE: a device trigger of the CVE — gc() is unavailable in the production build (PHASE5), so the CVE path was never exercised; verdict rests on static version scope, hence S not M. | S |
| p633 DOM stale / CSS sidechannel | details/phase13_webkit/p633_dom_stale_css_sidechannel_20261105.txt | PROVES: 9 DOM routes (D1-D9) and 5 CSS routes (E1-E5) return sanitized values with no native addresses; D2-PTR is identified as an IEEE-754 artifact of normal layout coordinates, not a pointer. DOES NOT PROVE: absence of every possible DOM/CSS surface, only of the enumerated and tested ones. | M |
| p634 CVE-2018-4416 | details/phase13_webkit/p634_cve_2018_4416_structureid_20261105.txt | PROVES: 0/450 type-confusion hits across six phases including a cross-type for-in cache (0/20). DOES NOT PROVE: the mitigation attribution — 'Sony patched the for-in enumerator or implemented StructureID randomization' is speculative from build date; the capture measures absence, not the mechanism of absence. | M |
| p635 CVE-2026-43720 canvas reentry | details/phase13_webkit/p635_cve_2026_43720_canvas_reentry_20261105.txt | PROVES: a measured UAF with same-type reclaim (alias at spray[9] of 150) and bidirectional R/W of typed fields (transform 6 doubles, 7 doubles, fillStyle, save/restore); pixel buffer is not shared and DAZ flushes pointer doubles to 0. DOES NOT PROVE: arbitrary-address R/W or general 'exploitable' status — it is a control primitive only and still needs a text-base info-leak. | M |
| p636 IsoHeap / Gigacage / JIT | details/phase13_webkit/p636_isoheap_gigacage_jit_20261105.txt | PROVES: AB-first spray crashes 3/3 loads while the no-AB control aliases 100%, so an ArrayBuffer at the same size class consumes the freed 768B slot before Canvas2D — same-size cross-type reclaim works. DOES NOT PROVE: 'JIT (DFG) ACTIVE' — timing cannot name a tier and the 2-5 s interpreter control was never measured (LLInt-only evidence stands); allocator label is disputed (EXPLOITATION_CHAIN_PLAN.md:199: no IsoHeap instantiated); Gigacage was not retested. | M |

## Programmatically derived count table

The following block is generated from the data table above by parsing only the `proposed grade` column (a data-only column, not a row-prefix regex, so this document's own summary tables cannot inflate the count). The generator is kept here so the numbers can be re-derived, not trusted.

```python
import re
doc = open("findings/PHASE13_UNGRADED_CAPTURES_RECONCILIATION_2026-12-19.md").read()
section = doc.split("## Data table (13 rows)", 1)[1].split("## Programmatically", 1)[0]
rows = []
for line in section.splitlines():
    if not line.startswith("|"):
        continue
    cells = [c.strip() for c in line.strip().strip("|").split("|")]
    if len(cells) != 4:
        continue
    if cells[3] in ("M", "S"):
        rows.append(cells)
counts = {g: sum(1 for r in rows if r[3] == g) for g in ("M", "S")}
print(len(rows), counts)
```

<!-- BEGIN DERIVED COUNTS -->
| derived count | value |
|---|---|
| rows in data table | 13 |
| grade M | 12 |
| grade S | 1 |
| M + S | 13 |
| distinct probe names | 13 |
| distinct committed capture paths | 13 |
<!-- END DERIVED COUNTS -->

## Unresolvable as claimed

These claims cannot be resolved in the affirmative from the committed captures; the capture narrows or refutes them but does not supply the asserted mechanism:

- **backing() == null / 'writes nothing'** (p588d v6): survival plus pre-dump zeros is measured; a post-dump is absent, so 'writes nothing' and the null-backing explanation are inference, not bytes.
- **'ALL JS entry points' closure of the setter walk** (p588d v7, p589): `FontFace::adopt` (FontFace.cpp:325-330) was never driven; the FontFaceSet set was empty (FSIZE=0), so the C++ paths were gated by membership, not proven absent at the C++ layer.
- **+0x68 field identity** (p588d v8b): capture label `m_wrapper`/`FontFace*` conflicts with the pinned source's `m_wrapper`/`WeakPtrImpl`; the write is measured, the field name is not.
- **Same-buffer double reclaim** (p590): only a distinct-object second UAF was observed; the same freed slot being reclaimed twice is unmeasured.
- **Pointer leak through Canvas2D properties** (p629): no pointer-shaped readable value exists; escalation still needs a separate info-leak.
- **All regex / FinalizationRegistry routes dead** (p630): route G used only the simple global-exec trigger; the FR callback never fired (`H-CALLBACK fired=false`), so the callback-oracle claim is unresolved, not closed.
- **'Sony patched libwebp past 1.3.2'** (p631): build-date inference; the measured rejection mechanism in WEBKIT_FINDINGS.md:1214-15 is a demuxed-rect check before applyPostProcessing, not a Huffman fix.
- **CVE-2018-4416 mitigation attribution** (p634): zero hits measured; which mitigation (enumerator patch vs StructureID randomization) is speculative.
- **'exploitable' / arbitrary R/W** (p635): measured primitive is a control-only same-type alias under DAZ, not arbitrary-address R/W.
- **JIT tier identity, allocator label, Gigacage state** (p636): timing cannot name a tier; "no IsoHeap instantiated" vs "IsoHeap isolation holds" is disputed; Gigacage was not retested.
- **CVE-2025-43529 CVE path exercised** (p632): `gc()` unavailable, so version-scope DEAD is the only supportable verdict (S).

## Four contradictions (both sides cited)

### C1 — "Route (d) viable" vs the setter-walk closure

- **Side A:** `findings/ATTACK_PRIORITY_REFERENCE.md:145` — "Route (d) discriminator — DONE (P588/P588b, 2026-11-03): Route (d) is viable on 14.10."
- **Side B:** `details/phase13_webkit/p588d_v6_definitive_null_test_20261103.txt` (STYLE_OK on a zeroed buffer, hit34 rc=3), `p588d_v7_trigger_sweep_20261103.txt` (DEAD at +0x58 survives load/add/style), and `p589_alpha_fontfaceset_trigger_20261103.txt` (BETA_GATE, sentinel unchanged at four checkpoints). The SAME doc concedes the closure at `findings/ATTACK_PRIORITY_REFERENCE.md:146` — "Second walk via face.style — RETRACTED (v6/v7/p589 2026-11-03): Unreachable from ALL known JS entry points."
- **Resolution:** `route (d) viable` survives only as the *null discriminator* (the UAF slot is reachable and identifiable). The *second walk / setter-walk* arm that :145 is read to endorse is closed by the M captures. The headline at :145 must be read narrowly or it contradicts :146 and the captures.

### C2 — IsoHeap isolation inferred from p658 vs p636 / chain-plan correction / crossref

- **Side A:** `findings/ATTACK_PRIORITY_REFERENCE.md:130` — "IsoHeap isolation holds: freed Vector buffers don't land in AB's pool ... pastawithpesto's three assumptions (IsoHeap OFF, Gigacage OFF, pool sharing) are ALL false on 14.10" (probe p658).
- **Side B:** `details/phase13_webkit/p636_isoheap_gigacage_jit_20261105.txt` prints "IsoHeap: OFF" and shows AB-first spray crashing 3/3 loads vs a 100%-reliable no-AB alias; `findings/EXPLOITATION_CHAIN_PLAN.md:199` corrects the row to same-size-class routing (`OptionsPlayStation.cmake:210-211` sets `USE_ISO_MALLOC PRIVATE OFF`; IsoMalloc.h collapses to fastMalloc) and notes p658 has no committed capture; `findings/PASTAWITHPESTO_CROSSREF_2026-12-05.md:90` marks it "Open locally ... do not cite either as closed."
- **Resolution:** the isolation inference from p658 is withdrawn. p636 proves cross-type reclaim within one size class; the governing law is libpas per-size directory routing, not IsoHeap isolation. Cross-*size-class* spray remains impossible; same-class cross-type reclaim is device-proven.

### C3 — Unretracted JIT erratum vs p636's "JIT ACTIVE"

- **Side A:** `details/phase13_webkit/p636_isoheap_gigacage_jit_20261105.txt:9,16-17` — "JIT (DFG): ACTIVE — pastawithpesto WRONG"; "Verdict: unmistakably JIT-compiled. Interpreter would take 2-5 seconds. DFG tier confirmed from p602 (49ms)."
- **Side B:** `findings/EXPLOITATION_CHAIN_PLAN.md:203` — the chain's "No JIT (LLInt only)" row now agrees with `OptionsPlayStation.cmake:205-207`, but p636 "still prints the opposite verdict line ('JIT (DFG): ACTIVE') argued from timing alone. A dated erratum stamp inside that capture closes the internal contradiction: timing never names a tier — roughly 25M LLInt instruction dispatches at 140-200 M/s lands inside the observed 176-189 ms, and the 'interpreter would take 2-5 seconds' control was never measured." No such erratum stamp is present in the committed capture.
- **Resolution:** retract "JIT ACTIVE." The measured fact is a 176-189 ms loop; the tier is unproven and LLInt-only evidence stands. The erratum at :203 is unretracted in the capture it names — this reconciliation is the correction of record.

### C4 — "updated past 1.3.2 fix" as build-date inference

- **Side A:** `findings/ATTACK_PRIORITY_REFERENCE.md:117` — "PS5 14.10 build (Sep 2026) updated libwebp past the 1.3.2 fix (Sep 2023)" (probe p631). The p631 capture itself says "Sony almost certainly updated libwebp independently of the WebKit fork."
- **Side B:** `details/phase13_webkit/p631_webp_cve_2023_4863_20261105.txt` measures only four PoCs with no crash (talbeerysec DECODE ERROR); `findings/WEBKIT_FINDINGS.md:1214-15` gives a different rejection mechanism — "Sony's libwebp rejects the demuxed rect before `applyPostProcessing` runs."
- **Resolution:** the no-crash result is M-grade and stands; the patch-plus-version attribution is an inference from build date and must be labelled as such. A demuxed-rect rejection does not establish that the VP8L Huffman fix of 1.3.2 is present.

## Ledger effect

Thirteen new graded rows are appended to `details/INDEX.md` with unique probe names, each carrying the exact committed capture path. The 13 original `?` rows at lines 3424-3436 are untouched. Grade distribution: 12 x M, 1 x S (`p632`), matching the data table exactly (12 M + 1 S = 13 rows).
