# f12/f13 — AB-reclaim deref oracle: first measurements and redesign (2026-12-19)

## f12 run (18:15, console 14.23): all arms SEGV at the first state read

Arms A (AB-768 + forged stateStack ptr 0x4141414141, cap/size=1), B (no spray),
C (same forge, cap/size=0). Every load in every arm (12+5+4) died between the
`SPRAY` and `RESULT` beacons → the crash is at `inner.globalAlpha`, the first
state deref.

**Reading:** B crashing is the discriminator that matters — with no reclaim spray
at all, the dangling state read still SEGVs. Post-free, `m_stateStack` is null or
unmapped (crossref C5 destructor-null, now measured). Consequences:

- stateStack-based arms cannot discriminate AB reclaim on 14.23: null-stack
  crash and forged-garbage crash share one signature.
- Any stateStack forge path (gl0ry oracle, arb.js compose) requires AB reclaim to
  work first — and its failure mode on 14.23 is a silent null deref, which also
  explains the arb.js SEGV-loop from the stage-3 injection test.
- Same-type reclaim (f11) is unaffected: the reclaiming ctx supplies its own
  valid stack, which is why f11 reads were safe.

**Design flaw acknowledged:** arm C kept the garbage pointer while zeroing
cap/size, so the "does the guard consult our bytes" test never received a safe
pointer. Redesign below.

## f13 (corrected step 1): lineDash Vector @+168 discriminators

The lineDash Vector has a **safe baseline**: a stale dash read returns floats from
freed-but-mapped memory (x1423-12, 31/31). Any crash in a forged arm therefore
proves our bytes landed at +168 and the deref followed them.

| Arm | Spray | Forge @+168/+176/+180 | Expected read |
|---|---|---|---|
| H | none | — | stale floats, no crash |
| I | 200×AB(768) | 0x4141414141 / 1 / 1 | SEGV iff reclaim + unguarded deref |
| J | 200×AB(768) | 0x4141414141 / 0 / 0 | no crash iff reclaim + empty-stack guard |

Matrix: I-crash+J-nocrash → **AB reclaim works + guard exists** (step 2 opens:
mapped-address oracle via forged Vector); I-crash+J-crash → reclaim, no guard;
I-nocrash+J-nocrash → **AB(768) reclaim inert on 14.23** (chapter closes,
verdict reinforced, stateStack forge permanently gated behind reclaim).

Status: probe built, routes + launcher buttons live (`/f13?arm=H|I|J`), smoke
200. Awaiting console run.

## f13 run (18:18–18:19): ALL arms SEGV, baseline included — discriminator void

H (no spray), I (garbage forge cap=1), J (garbage forge cap=0/size=0): every load
dies at `inner.getLineDash()` — no F13-RESULT anywhere. The safe-baseline
assumption (imported from x1423-12's alpha-family stale reads) does NOT hold in
the desync family: with no reclaim, the dangling desync handle's lineDash deref
SEGVs just like its stateStack deref. Null/unmapped pointers, not stale-mapped.

**Measured family map (desync / f11 spelling):**
- no reclaim: any dangling read (stateStack or lineDash) = SEGV
- same-type reclaim: reads safe + bidi alias (f11, 53/53)
- AB(768) reclaim: untestable via reads (baseline crashes)

This also explains Kerlapse's BLOCKED stance on 14.22 (same desync spelling:
nothing readable without reclaim). Redesign: run the AB-reclaim discriminator in
the alpha/bitmaprenderer family, whose baseline is soft (stale-but-mapped dash
reads), reading ONLY the lineDash deref so null-stack crashes cannot confound →
f14.

## f14 run (18:20–18:21): alpha-family baseline ALSO crashes — read-based approach exhausted

N (no spray) 10/10 SEGV at getLineDash; M (AB forge) 8/8 SEGV. The alpha-family
"soft baseline" was a misreading: x1423-12's safe stale reads happened AFTER its
spray, never without reclaim. Measured family map, final:
- both families, no reclaim: EVERY dangling Vector deref SEGVs (null/unmapped ptrs)
- both families, same-type reclaim: reads safe + bidi alias (f11 53/53)
- AB(768) reclaim: untestable via dangling reads (crash signature shared)

## f15 reframe: same-type reclaim as the instrument

If AB(768) reclaim occupies the freed ctx slot, a LATER same-type spray cannot
reclaim it, and the dangling read (made safe by same-type reclaim in the
control) follows our forged bytes instead. K: UAF → AB forge → same-type 100 →
read: SEGV = AB reclaim confirmed, safe floats = inert. L: control (safe
expected). No third path: crash requires our AB bytes in the slot; safety
requires same-type reclaim, which f11 shows is reliable when the slot is free.

## f15 run (18:23): AB(768) RECLAIM CONFIRMED on 14.23

- **K 7/7: SEGV** at the post-same-type read. With AB(768) spray first, the
  same-type spray could not reclaim the slot → the dangling read followed our
  forged bytes at +168. Only path to that crash: slot occupied by our AB.
- **L 20/20: clean reads**, reclaiming member varies per load (dash [10.1,10.2],
  [14.1,14.2], [18.1,18.2], …) — instrument sane when slot free.
- Verdict: **ArrayBuffer backing stores reclaim the freed ctx slot on 14.23.**
  The forged-Vector path (gl0ry/arb.js premise) is measured true here; step 2
  (mapped-address oracle → heap dump → pointer leak) opens.
- Remaining unknown: gl0ry's +168 lineDash offset is 14.20-derived; if 14.23's
  layout differs, the f16 scan degenerates to uniform outcomes (all-SEGV or
  all-safe) — the scan's internal variation check detects that case.

## f16 / f17 results and the oracle's limit

- **f16**: bands 1–2 (28+ probes, 0x1000000000–0x82f000000) all-SEGV; cursor
  mechanics sound; zero HITs. Bands 3–4 (heap-mmap, sprx-load) unfinished at
  last log.
- **f17** (18:34–18:36): variants 112/160/176/168 on band-1 heads + reset-all
  continuation: all-SEGV, zero HITs.
- **Design-flaw disclosure**: getLineDash dereferences the lineDash Vector at
  its TRUE offset; a variant writing the candidate to a different offset leaves
  the true ptr field = zeroed AB bytes → null deref regardless of candidate.
  Variant 112 is therefore structurally incapable of a HIT via getLineDash;
  160/176 are valid oracles only if the true offset is 160/176. Net informative
  content: band 1 unmapped under offset hypotheses {160,168,176} — a
  re-confirmation of f16's band-1 verdict, not an independent disambiguation.
  The offset-correct-vs-no-guard question is UNANSWERABLE with this oracle
  shape: it needs a known-mapped witness address, which does not exist yet.

## Chapter verdict (pointer-channel hunt)

Closed at step 2 with these measured facts, all beacon-logged:
1. Dangling pair formation in two trigger families (f3/f14 alpha-getter,
   f11 desync-getter; 55/55, 53/53).
2. Same-type reclaim → bidi read/write channel (f3 ×5, f11).
3. AB(768) reclaim of the freed slot (f15 interference test).
4. Without reclaim, dangling reads crash; guards untrustworthy (f12/f13).
5. gl0ry's 14.10 band map unmapped on 14.23 under three offset hypotheses
   (f16/f17); bands 3–4 unfinished but no reason to expect otherwise.
6. Leak gate: six-source negative (P172 + five external benches + this hunt).
Step 3 (structure walk → pointer leak → offsets) stays DO-NOT-RUN-NATIVE.
The allocator facts (1–4) are publishable and constrain any future exploit
work on 14.23 independently of the leak verdict.