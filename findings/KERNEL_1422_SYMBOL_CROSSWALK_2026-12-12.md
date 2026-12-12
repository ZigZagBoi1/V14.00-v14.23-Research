# 14.22 symbol-map crosswalk (offline, 2026-12-12)

Grade **[S]** — static, reproducible from committed files. No console was used;
no payload was sent; no 14.00/14.10 measurement is implied.

## Why this exists

The tree now contains two independently produced PS5 14.22 function maps, and
the newest `kernel-recon/` notes cite only one of them:

| Map | Rows | Naming style | Used by |
|-----|------|--------------|---------|
| `findings/kernel-14.22-function-names.tsv` | 25,150 | mostly descriptive (`cpu_save_context_state`, `uaccess_copyout_user_buf`); 296 `int3_trap_pad_*`, 176 `sub_*` | PR #358 body (claims 24,967 named / 99.27%) |
| `kernel-recon/symbols_named_14.22.csv` | 8,319 | mostly FreeBSD-style (`savectx`, `memcpy`, `copyout`), 4,004 marked `stock_freebsd=yes` | all `kernel-recon/` notes |

They overlap by address only partially and disagree on names at most shared
addresses. Treating a name from one map as a verified upstream symbol in the
other map is a citation error waiting to happen. This document pins the
measured overlap; `tools/validate_1422_symbol_crosswalk.py` fails closed if
the maps or this document drift.

## Pinned crosswalk counts

Recomputed from the committed files on 2026-12-12:

| Quantity | Count |
|----------|-------:|
| TSV data rows | 25,150 |
| CSV data rows | 8,319 |
| Addresses in both maps | 5,934 |
| CSV-only addresses | 2,385 |
| TSV-only addresses | 19,216 |
| Shared addresses with byte-identical names | 1,209 |

Interpretation:

- Only 1,209 of the 5,934 shared addresses carry the same name in both maps.
  The rest are not evidence of a byte mismatch — they are two naming schemes
  for the same address (one upstream-style, one descriptive).
- The 2,385 CSV-only addresses are not mostly a function-boundary shift: only
  72 fall inside a preceding TSV function interval, 589 are within 0x100 bytes
  of a TSV start, and 1,796 are more than 0x100 bytes away. These are functions
  present in one IDA pass and absent as starts in the other.
- No conclusion is drawn here about which map is "correct". The 99.27% figure
  in the PR #358 body is that PR's naming claim, not a re-derived symbol count;
  a simple non-generic-name recount of the committed TSV gives 24,854 rows that
  are not `int3_trap_pad_*` and 24,974 that are not `sub_*`.

## Pinned alias pairs at shared addresses

| Address | CSV / FreeBSD-style | TSV / descriptive |
|---------|--------------------|-------------------|
| `0xffffffff8045a3d0` | `savectx` | `cpu_save_context_state` |
| `0xffffffff8045a520` | `resumectx` | `cpu_restore_context_state` |
| `0xffffffff80460ce0` | `memcpy` | `kmem_memcpy_buf` |
| `0xffffffff80460e00` | `copyout` | `uaccess_copyout_user_buf` |

These four are pinned in the validator as a regression guard: a rename in
either committed file must be reviewed rather than silently absorbed.

## Use

- When a `kernel-recon/` note cites a function by CSV name and another repo
  doc cites the same address by TSV name, check the address first, not the
  string. Crosswalk by address; treat the name as provenance, not identity.
- Do not use the TSV's 25,150-row count as the denominator for the CSV's
  8,319 named rows, or vice versa. They are different IDA passes.
- Rerun after either corpus changes:

  ```
  .venv/bin/python tools/validate_1422_symbol_crosswalk.py
  .venv/bin/python tools/verify_offline.py
  ```

An inventory change is a deliberate event: update the pins in the validator
and add a new row here with the new counts and the reason for the change.

## Scope gates

This is static evidence only. It does not establish any 14.00 or 14.10 kernel
address, RVA, or exploitability claim, and it does not turn either map's names
into verified FreeBSD upstream symbols. No console byte was sent.
