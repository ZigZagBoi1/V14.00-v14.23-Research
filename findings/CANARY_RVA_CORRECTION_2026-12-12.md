# Canary RVA correction (offline, 2026-12-12)

Grade **[S]** — arithmetic from committed constants. No console was used and
no payload was sent.

## The correction

The committed 14.22 stack-canary absolute is `0xffffffff83b5c310`
(`findings/kernel/verified_offsets_14.22.md:246`, confirmed decompile reference)
and the committed 14.22 first PT_LOAD / text base is `0xffffffff80210000`
(`kernel-recon/NEAR_SOURCE_INDEX.md`, ELF layout). Therefore:

```
0xffffffff83b5c310 - 0xffffffff80210000 = 0x394C310
```

Older records gave a different RVA for this same address pair, `0x60000` too
high. Every occurrence of that contradicted constant has been corrected or
superseded; `tools/validate_canary_rva.py` fails closed if one returns.

## Scope: what did and did not change

- The runtime KASLR math in `exploit/native/kernel.js` computes
  `slide = leaked_ptr - 0xffffffff83b5c310` and
  `kbase = 0xffffffff80210000 + slide`. It uses absolutes, so the stale RVA was
  a comment/documentation defect only. No console result is invalidated by
  this correction.
- The collab row `findings/state/DISCOVERIES.md:207` is historical and remains
  in place. A dated correction row was appended after it; the old row is not
  rewritten.
- `kernel-recon/OFFSETS_14.22_AND_1400_PORT.md` had already flagged the
  mismatch as open item 3; that item is now closed with the computed value.
- Also swept: `findings/kernel/insane_ideas_BANK_2026-12-07.md` and
  `findings/kernel/kaslr_defeat_strategy.md`, which carried the same stale
  RVA under two different spellings.

## Still open

- The firmware-stability claim from the collab row (14.00↔14.22 absolute) is
  unchanged and stays reporter-grade `[R]` where it was; this is a static
  correction, not a new boot measurement.
- The separate `allproc_lock` absolute-vs-RVA gap (`0x10000`) listed in
  `kernel-recon/OFFSETS_14.22_AND_1400_PORT.md` open item 2 is NOT closed here.
- The 14.00 kernel base remains a per-boot slide measurement; none of this
  provides a kernel read primitive.

## Verify

```
.venv/bin/python tools/validate_canary_rva.py
.venv/bin/python tools/verify_offline.py
```
