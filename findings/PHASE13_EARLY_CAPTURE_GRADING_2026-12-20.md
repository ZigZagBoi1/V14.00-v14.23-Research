# Phase 13 early WebKit capture grading — 2026-12-20

## Scope and method

Fifty-one `details/INDEX.md` rows (3372-3422, dated 2026-10-26/27/28/29) were left at grade `?` although each binds a committed capture under `details/phase13_webkit/`. This document re-derives a verdict for each from the capture itself; no console was contacted and no probe was run.

Method rules applied:

- All 51 captures were read in full by four parallel readers by contiguous row range, and the load-bearing claims were re-checked by the parent against the raw files.

- `details/INDEX.md` is append-only: the 51 historical `?` rows remain byte-identical. Grade corrections are **new appended rows** with unique probe names pointing at the same committed capture.

- Grade **M** requires a committed raw console capture; **I** marks a reconstruction from session memory or inference only; **V** means the probe died before reaching the handler carrying the claim (not a dead end). Negative results are measured absence on that bench, never proof of a Sony patch.

- Counts below are derived programmatically from the data table's grade column only, not from prose.

## Data table (51 rows)

| probe | capture path | re-derived verdict: what it proves and does NOT prove | proposed grade |
|---|---|---|---|
| p550 | details/phase13_webkit/p550_canvas_uaf_transform_leak_20261026.txt | PROVES on-device same-type reclaim: TRANSFORM-HIT plus PROPS-MATCH (lw/ml/ga) with ALIVE. DOES NOT PROVE arbitrary R/W, pointer disclosure, or cross-type reclaim. | M |
| p551 | details/phase13_webkit/p551_canvas_uaf_variants_20261026.txt | PROVES 2D-desynchronized/multi-2D yield inner!=outer with uaf=true while GL and other 2D variants are uaf=false; OffscreenCanvas unavailable. DOES NOT PROVE reclaim or a R/W primitive. | M |
| p552 | details/phase13_webkit/p552_canvas_uaf_desync_exploit_20261026.txt | PROVES WRITE-B/BIDIR-OK, a same-type sentinel and GROW-OK saves=16. DOES NOT PROVE cross-type reclaim (second run ends at XTYPE-SPRAYED) or arbitrary/pointer write. | M |
| p553 | details/phase13_webkit/p553_canvas_uaf_write_confirm_20261026.txt | PROVES nothing as a raw measurement: L7/L9-12 declare reconstruction from Engram observations/session memory with transient unpersisted beacons. DOES NOT PROVE an executed, beacon-backed write primitive; cited as [M] in findings/EXPLOITATION_STATUS.md:47, which needs a dated correction. | I |
| p554 | details/phase13_webkit/p554_canvas_crosstype_offsetmap_20261026.txt | PROVES the trigger was reached in 8 runs (getter=1, uaf=true). DOES NOT PROVE cross-type reclaim, an offset map, or any alias: only START/TRIGGER beacons persisted. | M |
| p554b | details/phase13_webkit/p554b_crosstype_lean_20261026.txt | PROVES on-device TRIGGER uaf=true. DOES NOT PROVE any spray, reclaim or alias: two beacons only (START, TRIGGER), no result beacon. | M |
| p554c | details/phase13_webkit/p554c_crosstype_safe_20261026.txt | PROVES TRIGGER uaf=true and SPRAYED n=15 size=768. DOES NOT PROVE cross-type reclaim or aliasing: no verification/ALIVE beacon. | M |
| p554d | details/phase13_webkit/p554d_sametype_deep_20261026.txt | PROVES sameAsSpray=true, aliasIsSpray=true, cross-reads of pattern/gradient/font/drawing state and ALIVE in both runs. DOES NOT PROVE cross-type reclaim, pointer disclosure or arbitrary write. | M |
| p556 | details/phase13_webkit/p556_rab_offset_race_20261026.txt | PROVES RAB-OK and observed resize behavior. DOES NOT PROVE a reliable OOB primitive: G-CLEAN reports no leak and 60 of 80 beacons are elided from the file. | M |
| p555 | details/phase13_webkit/p555_reentrancy_timing_20261027.txt | PROVES nothing as a raw measurement: L7/L9-12 declare reconstruction from Engram observation #2958. DOES NOT PROVE beacon-backed reentrancy or OOB; own verdict is no direct OOB/stale/type-confusion. | I |
| p557 | details/phase13_webkit/p557_ssv_desync_test_20261027.txt | PROVES nothing as a raw measurement: L7/L9-11 declare reconstruction from observation #2960 with zero host-beacons.log entries. DOES NOT PROVE the 'SSV DESYNC PATCHED' verdict from raw beacons. | I |
| p558 | details/phase13_webkit/p558_rab_escalation_20261027.txt | PROVES nothing as a raw measurement: L7/L9 declare reconstruction from observation #2961. DOES NOT PROVE OOB values (indices only, no val) or a write primitive; sort phase self-labelled INCONCLUSIVE. | I |
| p559 | details/phase13_webkit/p559_rab_oob_values_20261027.txt | PROVES nothing as a raw measurement: reconstructed from observation #2962; L105-107 withdraw the historical SORT OOB CONFIRMED verdict as unsupported by retained evidence. DOES NOT PROVE a post-shrink OOB read. | I |
| p560 | details/phase13_webkit/p560_sort_oob_write_20261027.txt | PROVES only a reconstructed post-sort prefix [1,2,3,4] and 36-comparator count. DOES NOT PROVE an OOB write: L9-11 declare reconstruction; the permutation interpretation is qualified away in the same file. | I |
| p561 | details/phase13_webkit/p561_transfer_sort_uaf_20261028.txt | PROVES only reconstructed reports transfer=false/clone=true and TypeError after 32 comparator calls. DOES NOT PROVE UAF absence; stale-write window left explicitly speculative. | I |
| p562 | details/phase13_webkit/p562_double_detach_uaf_20261028.txt | PROVES both detaches ok, B-SUSPECTS=0, B-SPRAY-CHECK bad=0/500, TypeError sorts and ALIVE. DOES NOT PROVE a general UAF absence or a Sony patch: one layout's complete negative. | M |
| p563 | details/phase13_webkit/p563_canvas_crosstype_reclaim_20261028.txt | PROVES A-OK stale!=live, TEST/MISS sz=128 and surviving process. DOES NOT PROVE cross-type reclaim or a leak: 127 of 147 beacons elided and D/E conclusions are event counts only. 'P563-HIT-b19-s192-o0-n9' cited at findings/WEBKIT_FINDINGS.md:660 and FONTFACE_RECLAIM_LEAK_14_10.md:52 is absent from this capture. | M |
| p564 | details/phase13_webkit/p564_canvas_force_reclaim_20261028.txt | PROVES GETTER CHECK=true, RESOLVED and FORCE POST h=21 SURVIVED in t=1/t=2. DOES NOT PROVE reclaim; t=3 ends at GETTER RETURNING. The S1/S2 beacon tags cited in FONTFACE_RECLAIM_LEAK_14_10.md:52 are absent from this capture. | M |
| p565 | details/phase13_webkit/p565_canvas_offset128_20261028.txt | PROVES a complete 12-beacon run: GETTER SPRAYED, RESOLVED survived, FORCE POST h=21 NO-CRASH, ALIVE. DOES NOT PROVE the pointer is absent at offset 128 in general; 'not the pointer' is a no-crash-oracle inference. | M |
| p566 | details/phase13_webkit/p566_canvas_full_reclaim_20261028.txt | PROVES three complete runs with CHECK true, FORCE POST h=21, VERDICT NO-RECLAIM and ALIVE. DOES NOT PROVE string reclaim impossible on all paths or a patch: negative for this payload/allocator class only. | M |
| v700b | details/phase13_webkit/v700b_string_crosstype_768_20261028.txt | PROVES 9 boots with POST-UAF ctx=OK and mode-A marker lw=7777.77 / A-RECLAIM CONFIRMED. DOES NOT PROVE string/ArrayBuffer cross-type reclaim: modes B/C/E log sprays with no marker readback. | M |
| v700c | details/phase13_webkit/v700c_string_payload_dead_20261028.txt | PROVES spray/setup across 7 boots (J/K-SPRAY, POST-UAF ctx=OK). DOES NOT PROVE any string-payload read: all runs end at J-CANVAS-PRE / K-SAVE-PRE with no post-read beacon. V, not a dead-end verdict. | V |
| v701 | details/phase13_webkit/v701_sametype_state_grow_20261028.txt | PROVES P1-RESULT CONFIRMED with lw=7777.77, P2-RESULT NOT-FREED and P2-AB-SCAN NONE-MODIFIED with DONE. DOES NOT PROVE a second reclaim/double-alias or corruption beyond numeric fields. ID collides with an unrelated external v701.html. | M |
| v702 | details/phase13_webkit/v702_gc_free_variant_a_20261028.txt | PROVES P1-RESULT CONFIRMED, P2-READ lw=20007, P2-RESULT NOT-FREED, AB-SCAN NONE-MODIFIED and DONE. DOES NOT PROVE the alias was freed or a patch: one complete negative free result. | M |
| v703 | details/phase13_webkit/v703_gc_free_variant_b_20261028.txt | PROVES P1 CONFIRMED, P2-WR alive, P2-RESULT NOT-FREED, AB-SCAN NONE and DONE. DOES NOT PROVE general GC immunity or a patch. | M |
| v704 | details/phase13_webkit/v704_ab768_direct_reclaim_20261028.txt | PROVES UAF and 500-buffer spray completed (POST-UAF ctx=OK, POST-SPRAY done). DOES NOT PROVE readback or reclaim: the log ends at PRE-READ attempting-lineWidth with no post-read/DONE/ALIVE. V. | V |
| v705 | details/phase13_webkit/v705_property_survival_scan_20261028.txt | PROVES four completed checks (typeof, toString, constructor, has-canvas) with POST-UAF ctx=OK. DOES NOT PROVE the read-canvas result: ends at T05-PRE read-canvas with no T05-OK/DONE/ALIVE. V. | V |
| v706 | details/phase13_webkit/v706_factory_method_scan_20261028.txt | PROVES typeof=object after UAF+spray. DOES NOT PROVE any factory method succeeds: ends at T02-PRE createLinearGradient with no T02-OK. V. | V |
| v707 | details/phase13_webkit/v707_ab_fill_pattern_20261028.txt | PROVES identity checks typeof/toString/constructor/in-canvas after the marked spray. DOES NOT PROVE the fill pattern: ends at T05-PRE beginPath with no T05-OK. V. | V |
| v707b | details/phase13_webkit/v707b_ab_fill_variant_b_20261028.txt | PROVES stale wrapper typeof=object after spray. DOES NOT PROVE beginPath or any pattern/leak: ends at T05-PRE beginPath with no T05-OK. V. | V |
| v707c | details/phase13_webkit/v707c_ab_fill_variant_c_20261028.txt | PROVES D1 identity and D2 override/hooked call OK. DOES NOT PROVE the D3 override: ends at D3-override: pre with no -ok. V. | V |
| v674 | details/phase13_webkit/v674_canvas_api_info_leak_20261029.txt | PROVES nothing as a raw measurement: L7/L9-11 declare reconstruction from observation #3009. DOES NOT PROVE the all-zero API verdict on device; it rests on v674b/p595/p657 (PASTAWITHPESTO_CROSSREF_2026-12-05.md:77-79). | I |
| v674b | details/phase13_webkit/v674b_apng_decoder_overread_20261029.txt | PROVES PH-C/C2/D/E/A/F/B ptrs=0 and DONE C=0,C2=0,D=0,async=0. DOES NOT PROVE nonconforming truncation or APNG x UAF combo arms (untested); agrees with crossref's [M] negative. | M |
| v675 | details/phase13_webkit/v675_same_type_alias_baseline_20261029.txt | PROVES bidirectional typed R/W (lw1/lw2/ga/ml), restore of 8 values, grow/reset and DONE alias=11,rw=OK,grow=OK. DOES NOT PROVE arbitrary-address R/W or a pointer leak. | M |
| v676 | details/phase13_webkit/v676_ab_spray_miss_20261029.txt | PROVES AB-MISS none, DONE hit=-1, AB-NOTFOUND lw=607 for n=50 size=6400. DOES NOT PROVE ABs absent from the heap generally; allocator isolation is a separate [I] inference. | M |
| v677 | details/phase13_webkit/v677_gc_pressure_free_20261029.txt | PROVES identity checks typeof/constructor/has-lineWidth/keys/isContextLost in completed boots. DOES NOT PROVE getContextAttributes or the GC-pressure outcome: ends at T06-PRE across three boots. V. | V |
| v677b | details/phase13_webkit/v677b_gc_pressure_variant_b_20261029.txt | PROVES typeof=object after spray. DOES NOT PROVE a lineWidth value: ends at T02-PRE lineWidth-read. V. | V |
| v677c | details/phase13_webkit/v677c_gc_pressure_variant_c_20261029.txt | PROVES UAF+GC spray setup completed. DOES NOT PROVE any lineWidth value: ends at T01-PRE lineWidth-self-ref. V. | V |
| v677d | details/phase13_webkit/v677d_gc_pressure_variant_d_20261029.txt | PROVES 136 scan iterations were initiated. DOES NOT PROVE any read: OK/HIT=0, FAIL/MISS=0 and final event TRY-PRE lw-read; 524 of 544 beacons elided. V. | V |
| v678 | details/phase13_webkit/v678_staged_alloc_gc_20261029.txt | PROVES four stages completed with RESULT ASLR_CHANGES ratio=1.000 counts=50000x4 and DONE stages=4. DOES NOT PROVE stable addresses, a leak, or UAF in stages 0-1 (both end at CRASH-PRE); result semantics undefined. | M |
| v679 | details/phase13_webkit/v679_aslr_spray_probabilistic_20261029.txt | PROVES 185 spray/reclaim/TRY-PRE attempts with no HIT event (OK=UAF:OK, FAIL/MISS=0, final BOOT). DOES NOT PROVE ASLR design intent: measured absence on this bench, last attempts have no post-spray result. | M |
| v679b | details/phase13_webkit/v679b_aslr_spray_1gb_20261029.txt | PROVES spray/UAF/RECLAIM/TRY-PRE across 152 attempts with OK/HIT=0 and FAIL/MISS=0. DOES NOT PROVE ASLR unbreakable: measured absence only; no outcome beacon distinguishes no-hit from no-result. | M |
| v680 | details/phase13_webkit/v680_address_space_mapper_20261029.txt | PROVES 42 addresses tested and DONE tested=42,mapped=0 with OK/HIT=0. DOES NOT PROVE no address anywhere is mapped: only READ-PRE plus a DONE summary, no per-address read result. | M |
| v681 | details/phase13_webkit/v681_aslr_zero_spray_20261029.txt | PROVES 305 spray/reclaim/TRY-PRE attempts with OK/HIT=0 and FAIL/MISS=0. DOES NOT PROVE ASLR unbreakable: measured absence ending at TRY-PRE rather than a post-attempt result. | M |
| v682 | details/phase13_webkit/v682_aslr_low_range_20261029.txt | PROVES 199 attempts with OK/HIT=0 and FAIL/MISS=0 before MAX n=200. DOES NOT PROVE ASLR design intent: measured absence within this cap on this bench only. | M |
| v683 | details/phase13_webkit/v683_oob_state_stack_20261029.txt | PROVES STALE-CHECK lw=207, identical READ-A/C/D/E, WRITE-TEST ok=true and DONE ptrs=0. DOES NOT PROVE an exploitable state-stack OOB read or pointer leak: no divergent value, one attempt. | M |
| v684 | details/phase13_webkit/v684_weakref_ab_scan_20261029.txt | PROVES GC1/GC2/GC3 wr=ALIVE, AB-DONE hitSz=0,ptrs=0 and DONE with FINAL=BASELINE. DOES NOT PROVE GC can never collect such a canvas: one attempt, no divergent view. | M |
| v685 | details/phase13_webkit/v685_opaque_root_gc_dead_20261029.txt | PROVES only that a static WebKit-source argument is written down (S-grade at best). DOES NOT PROVE on-device GC/WeakRef/info-leak/stability claims: L7/L9-11 declare reconstruction from observation #3024 with unpersisted beacons. | I |
| v707e | details/phase13_webkit/v707e_ab_fill_variant_e_20261029.txt | PROVES POST-UAF ctx=OK, POST-SPRAY done and T1-HOOK bp=OK in a 4-beacon log. DOES NOT PROVE any reclaim/leak result: no handler or post-hook beacon. V. | V |
| v707f | details/phase13_webkit/v707f_ab_fill_variant_f_20261029.txt | PROVES UAF OK, spray done, T1-HOOK bp=OK and B-PRE about-to-call-CLG. DOES NOT PROVE any AB-fill outcome: no post-call/result beacon. V. | V |
| v707g | details/phase13_webkit/v707g_ab_fill_variant_g_20261029.txt | PROVES two cycles reached PRE-SCAN nz=0 and T2-PRE native-save. DOES NOT PROVE any AB-fill or save result: PRE-SCAN is a pre-action counter and both cycles end pre-save. V. | V |

## Programmatically derived count table

```python
import re
doc = open("findings/PHASE13_EARLY_CAPTURE_GRADING_2026-12-20.md").read()
section = doc.split("## Data table (51 rows)", 1)[1].split("## Programmatically", 1)[0]
rows = []
for line in section.splitlines():
    if not line.startswith("|"):
        continue
    cells = [c.strip() for c in line.strip().strip("|").split("|")]
    if len(cells) == 4 and cells[3] in ("M", "I", "V"):
        rows.append(cells)
counts = {g: sum(1 for r in rows if r[3] == g) for g in ("M", "I", "V")}
print(len(rows), counts, len({r[0] for r in rows}), len({r[1] for r in rows}))
```

<!-- BEGIN DERIVED COUNTS -->
| derived count | value |
|---|---|
| rows in data table | 51 |
| grade M | 28 |
| grade I | 9 |
| grade V | 14 |
| M + I + V | 51 |
| distinct probe names | 51 |
| distinct committed capture paths | 51 |
<!-- END DERIVED COUNTS -->

## Contradictions and caveats to preserve

- `p553` is grade **I** here: `details/phase13_webkit/p553_canvas_uaf_write_confirm_20261026.txt:7,9-12` says it was reconstructed from Engram observations/session memory with transient unpersisted beacons. `findings/EXPLOITATION_STATUS.md:47` and `TODO.md:21-22,75-76` cite it as an executed [M] write-primitive; the primitive itself remains [M] via raw captures p635/v675, but this specific capture cannot carry that grade.

- `v674` is grade **I** for the same reason (`:7,9-11`), even though `findings/PASTAWITHPESTO_CROSSREF_2026-12-05.md:92` groups it with [M] API/APNG negatives; that document's own `:77-79` says the verdict rests on v674b/p595/p657. `v674b` is [M] and agrees with the crossref.

- `p563`/`p564` beacon tags cited elsewhere (`P563-HIT-b19-s192-o0-n9` at `findings/WEBKIT_FINDINGS.md:660` and `findings/FONTFACE_RECLAIM_LEAK_14_10.md:52`; S1/S2 tags at `findings/FONTFACE_RECLAIM_LEAK_14_10.md:52`) are absent from the INDEX-bound captures; those leak measurements belong to the separate p563/p564 HTML families. Do not merge them by probe number.

- `p557` was not on the known reconstruction list but declares zero `host-beacons.log` entries at `:9-11`, so it is **I**, not M.

- Fourteen **V** rows end at a `-PRE` marker with no result beacon. Per the ledger legend this is void, not a dead end; an async beacon queue can drop on a native crash, so the exact death point is not located.

- ASLR/spray M rows (v679-v682) record measured absence on one bench; `OK/HIT=0` and `FAIL/MISS=0` mean no outcome beacon was emitted, not that ASLR was proved undefeatable.

