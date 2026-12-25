# PS5 14.10 `/dev/dce` — measured evidence

Date: 2026-12-25 (runs 2026-12-24 23:38 UTC – 2026-12-25 02:11 UTC).
Console: retail PS5 14.10.

This file is the evidence log for
[`DCE_IOCTL_ABI_14_10.md`](./DCE_IOCTL_ABI_14_10.md). Every console claim below
is backed by a preserved host-side run log and the named probe beacon, except
the `dcebscan` run, for which only manually copied beacons were preserved
(marked below). The raw host logs and probe scripts are not part of this PR;
the relevant beacon lines, parameters, and caveats are quoted below.

## Probes used

- `payload.probe1410.dcetest.js` — full non-crashing suite
- `payload.probe1410.dceclean.js` — clean valid-op sweep + record/length tests + teardown
- `payload.probe1410.dcesweep2.js` — sweep before/after a second object
- `payload.probe1410.dcevalidator.js` / `.dcevalidator2.js` — 13.60 validator constraints
- `payload.probe1410.dcelen.js` / `.dcelen2.js` — length field behaviour
- `payload.probe1410.dceports.js` — makeOn port lifecycle, teardown/reuse
- `payload.probe1410.dceb9.js` — byte `+9` check
- `payload.probe1410.dcehigh.js` — fresh-boot idx 0 control, then idx `0x100000000`
- `payload.probe1410.dcehigh4.js` — idx `0x100000004` (low32 = 4)
- `payload.probe1410.dceobj.js` / `.dceobj2.js` / `.dceobj3.js` / `.dceobj4.js` — object-pointer chain probes
- `payload.probe1410.dcedump.js` — thread + proc structure dump
- `payload.probe1410.dcetfind.js` — thread→proc offset search
- `payload.probe1410.dcescan38.js` — handle scan of `f_data` objects
- `payload.probe1410.dcectx.js` — thread before/after `/dev/dce` open
- `payload.probe1410.dcetls.js` — thread heap-pointer PID scan
- `payload.probe1410.dceptr.js` — `td_pcb` chain probe (crashed)
- `payload.probe1410.dcethreads.js` — process thread-list enumeration
- `payload.probe1410.dcechain.js` / `.dcechain2.js` / `.dcechain3.js` — thread getter-chain searches
- `payload.probe1410.dceedge.js` — fresh zero tests, `+0x08` fresh-port test, leak rerun
- `payload.probe1410.dcebscan.js` — fd→file→f_data scan (beacons-only run; full host log not saved)

## Preserved logs

Run times are the first DCE beacon timestamp (UTC), not log-file completion
times.

| Log | Run (UTC) | Purpose |
|---|---|---|
| `ps5-host-dcetest.log` | 2026-12-24 23:38 | full non-crashing suite |
| `ps5-host-dcehigh.log` | 2026-12-24 23:43 | high-index crash |
| `ps5-host-dcehigh4.log` | 2026-12-24 23:45 | low32=4 control |
| `ps5-host-dceclean.log` | 2026-12-24 23:59 | clean sweep + records + teardown |
| `ps5-host-dcesweep2.log` | 2026-12-25 00:01 | accepted-op list state check |
| `ps5-host-dcevalidator.log` | 2026-12-25 00:04 | validator constraints (initial) |
| `ps5-host-dcelen.log` | 2026-12-25 00:06 | length (initial) |
| `ps5-host-dceports.log` | 2026-12-25 00:11 | ports + teardown |
| `ps5-host-declen2.log` | 2026-12-25 00:19 | length (clean, distinct indices) |
| `ps5-host-dcevalidator2.log` | 2026-12-25 00:23 | validator (clean, 3 objects) |
| `ps5-host-dceb9.log` | 2026-12-25 00:28 | byte `+9` re-test |
| `ps5-host-dceobj.log` | 2026-12-25 00:37 | fd→file→f_data probe |
| `ps5-host-dceobj2.log` | 2026-12-25 00:42 | proc+0x38 chain (crash) |
| `ps5-host-dceobj3.log` | 2026-12-25 00:45 | f_data+0x18 probe |
| `ps5-host-dceobj4.log` | 2026-12-25 00:49 | thread→X→Y→Z probe |
| `ps5-host-dcetfind.log` | 2026-12-25 00:52 | thread field scan |
| `ps5-host-dcescan38.log` | 2026-12-25 00:59 | f_data / C handle scan |
| `ps5-host-dcedump.log` | 2026-12-25 01:06 | thread + proc dump |
| `ps5-host-dcectx.log` | 2026-12-25 01:17 | pre/post open thread diff |
| `ps5-host-dcetls.log` | 2026-12-25 01:21 | thread heap-pointer PID scan |
| `ps5-host-dceptr.log` | 2026-12-25 01:26 | td_pcb chain probe (crash) |
| `ps5-host-dcechain.log` | 2026-12-25 01:36 | thread candidate chain search |
| `ps5-host-dceedge.log` | 2026-12-25 01:50 | fresh zero tests, +0x08 fresh-port, leak rerun |
| `ps5-host-dcechain2.log` | 2026-12-25 01:53 | chain2 object check (crash) |
| `ps5-host-dcechain3.log` | 2026-12-25 02:02 | chain3 D logging + handle check (no crash) |
| `ps5-host-dcethreads.log` | 2026-12-25 02:07 | process thread-list enumeration |
| `ps5-host-dcebscan-beacons.txt` | 2026-12-25 02:11 | fd→file→f_data scan (**beacons only**; full host log not saved) |

## 1. Open and makeOn (`0x80208218`)

```
P1410DCE1 step=open|fd=8245|err=22
P1410DCE8 make|fd=8245|rc=0|out=0x2babcdc9|lo=0x2babcdc9|hi=0x0|handle=0x2babcdc9|err=22
```

- `/dev/dce` opens (`fd=8245`).
- Request `{u32 1, u32 port, u32 0, u32 8, u64 out, u64 0}` returns `rc=0`.
- **The out slot is written as an 8-byte zero-extended value**: the probe
  prefilled the 8-byte slot with `0xffffffffffffffff`; after the call it read
  back `0x000000002babcdc9` (upper 4 bytes became zero).
- Handle `0x2babcdc9` was identical in all 26 preserved host logs (and the
  beacons-only `dcebscan` file).

Field variations (`ps5-host-dcetest.log`, `P1410DCE20`), starting from a live
port-1 object:

| variation | rc | err | out |
|---|---:|---:|---|
| port 1 again (`base`) | -1 | 16 (EBUSY) | unchanged |
| port 0 | -1 | 16 | unchanged |
| port 2 | 0 | — | `0x2babcdc8` |
| `+0x0c=0` | -1 | 22 (EINVAL) | unchanged |
| `+0x0c=7` | -1 | 22 | unchanged |
| `+0x0c=9` | -1 | 22 | unchanged |
| `+0x00=0` | -1 | 22 | unchanged |
| `+0x00=2` | -1 | 22 | unchanged |
| `+0x08=1` (port 1 reused) | -1 | 16 | unchanged |

In the tested variations, `+0x00=1` and `+0x0c=8` are accepted, while
`+0x00=0/2` and `+0x0c=0/7/9` return `EINVAL`; `+0x04` is the port selector.
Port 0 returns EBUSY; ports 2 and 3 create new objects. The `+0x08=1` row is
confounded by port 1 already being in use; on a fresh port 3
(`ps5-host-dceedge.log` `P1410DCE160`) `+0x08=1` returned `rc=0`,
`out=0x2babcdc8`. `+0x08` is not required to be 0.

## 2. makeOn lifecycle, teardown, ports

`ps5-host-dceports.log` (`P1410DCE50`):

```
i=0  m_p1       make  port1   rc=-1 err=16
i=1  m_p2       make  port2   rc=0  out=0x2babcdc8
i=2  m_p0       make  port0   rc=-1 err=16
i=3  m_p3       make  port3   rc=0  out=0x2babcdcb
i=4  td_B       op=1          rc=0
i=5  use_B_3e   op=0x3e       rc=-1 err=22
i=6  use_B_38   op=0x38       rc=-1 err=22
i=7  m_p2_again make  port2   rc=0  out=0x2babcdca
i=8  td_A       op=1          rc=0
i=9  use_A_3e   op=0x3e       rc=-1 err=22
i=10 use_A_38   op=0x38       rc=-1 err=22
```

- **op 1 is teardown**: it returns `rc=0`, destroys the handle, and later
  `0x3e`/`0x38` calls on that handle return `-1/EINVAL`.
- Teardown frees the port: port 2 can be created again after `td_B`.
- Handles observed in order: `0x2babcdc9`, `0x2babcdc8`, `0x2babcdcb`,
  `0x2babcdca`, consistent with the 13.60 counter/xor formula [I].

## 3. `0x80308217` sweeps and request fields

`ps5-host-dcetest.log`:

```
P1410DCE21 sw0|handle=0|zeros=0x35|n0=1|nneg1=67|nother=0|err=22
P1410DCE22 sw1|handle=0x2babcdc9|zeros=0x6,0x7,0x15,0x25,0x28,0x2c,0x33,0x34,0x3a,0x3e,0x40,0x43|n0=12|nneg1=55|nother=0|err=22
P1410DCE23 oob|rcs=0x45:-1,0x46:-1,0x100:-1|err=22
P1410DCE24 unk|handle=0xdeadbeef|rcs=0x6:-1,0x3e:-1,0x38:-1|unk38_validrec_rc=-1|err=22
P1410DCE25 fld=0|name=f04_ffffffff|op=0x3e|rc=0
P1410DCE25 fld=1|name=f18_ptr|op=0x3e|rc=0
P1410DCE25 fld=2|name=f20_ptr|op=0x3e|rc=0
P1410DCE25 fld=3|name=f28_ptr|op=0x3e|rc=0
```

- Handle 0: only op `0x35` returns 0; 67 others return `-1`, last errno 22.
- **Correct accepted-op list for a valid handle**:
  `0x06, 0x07, 0x15, 0x25, 0x28, 0x2c, 0x33, 0x34, 0x3a, 0x3e, 0x40, 0x43`
  (the note’s list containing `0x0f,0x19,0x1c` is wrong).
- `dcesweep2` confirms this list is identical before and after creating a
  second port-2 object:
  `P1410DCE60` and `P1410DCE62` both list the same 12 ops.
- out-of-range ops `0x45`, `0x46`, `0x100` return `-1`/EINVAL.
- unknown handle `0xdeadbeef` returns EINVAL for accepted ops and for op `0x38`
  with a valid record (`unk38_validrec_rc=-1`).
- `+0x04=0xffffffff` and valid pointers in `+0x18/+0x20/+0x28` do not change
  the `rc` of op `0x3e` (all still 0).

## 4. op `0x38` record requirements and index range

`ps5-host-dceclean.log` (`P1410DCE30` pre / `P1410DCE31` call):

| case | record change | rc | err |
|---|---|---:|---:|
| ctrl0 | base | 0 | — |
| zero_14 | `+0x14=0` | -1 | 22 |
| zero_18 | `+0x18=0` | -1 | 22 |
| zero_1c | `+0x1c=0` | -1 | 16 |
| zero_30 | `+0x30=0` | -1 | 22 |
| b2001_14 | `+0x14=0x2001` | -1 | 22 |
| b2001_18 | `+0x18=0x2001` | -1 | 22 |
| b2001_1c | `+0x1c=0x2001` | -1 | 22 |

The measured boundary result is: `0x2001` at each of `+0x14`, `+0x18`,
`+0x1c` returns `EINVAL`, while the base values in the minimal record are
accepted; values between the base and `0x2000` were not swept. The entire
`dceclean` row above used reused index 0; the `b2001_*` calls still returned
`EINVAL` rather than `EBUSY`, consistent with validation running before the
busy check. The fresh-index zero retest in `ps5-host-dceedge.log`
(`P1410DCE162`, A=`0x2babcdc9`, B=`0x2babcdcb`) shows:

```
A_ctrl0:0  A_zero14:-1  A_zero18:-1  B_ctrl0:0  B_zero30:-1  A_zero1c:0
```

The six calls used fresh indices on their objects (`A`: 0,1,2,3; `B`: 0,1).
So `+0x14=0`, `+0x18=0` and `+0x30=0` are rejected (`rc=-1`), while
**`+0x1c=0` is accepted** (index 3, rc 0). `+0x1c` is not required to be
nonzero; whether the other zero rejections are a lower-bound check or another
validator condition was not isolated.

Index range (`dcetest`/`dceclean`):

| index | rc |
|---:|---:|
| 0, 1, 2, 3 | 0 |
| 4, 5, `0xffffffff` | -1 / EINVAL |

Record byte/validator constraints (`ps5-host-dcevalidator2.log`), using fresh
indices/objects:

- `b9=1` rejected, `b9=2` rejected.
- `b10=1` **accepted**, `b10=2` rejected.
- `b11=1`/`b11=2` rejected with `d2c=0`; not isolated from `+0x2c`
  (no nonzero-`+0x2c` test was run).
- `b20=1` rejected, `b21=1` rejected; only value `1` was tested.
- base controls at fresh indices all accepted (rc 0).

Byte `+9` re-test (`ps5-host-dceb9.log`) on three fresh objects:

```
P1410DCE31 call|i=0|name=A_b9_1|index=0x0|len=0x60|rc=-1|err=22
P1410DCE31 call|i=1|name=B_b9_1|index=0x0|len=0x60|rc=-1|err=22
P1410DCE31 call|i=2|name=C_b9_1|index=0x0|len=0x60|rc=-1|err=22
P1410DCE31 call|i=3|name=A_ctrl|index=0x1|len=0x60|rc=0|err=22
P1410DCE31 call|i=4|name=B_ctrl|index=0x1|len=0x60|rc=0|err=22
P1410DCE31 call|i=5|name=C_ctrl|index=0x1|len=0x60|rc=0|err=22
```

Measured: the base record has `+9=0` and is accepted; `+9=1` and `+9=2` are
rejected with `EINVAL` on fresh objects; values above 2 were not tested. This
differs from 13.60, which allows `+9 <= 1`.

## 5. op `0x38` length field (`+0x0c`)

`ps5-host-declen2.log` (distinct indices/objects, so index reuse cannot
interfere):

| object | index | len | rc |
|---|---:|---:|---:|
| A `0x2babcdc9` | 0 | `0x60` | 0 |
| A | 1 | `0x61` | 0 |
| A | 2 | `0x100` | 0 |
| A | 3 | `0x30` | -1 / 22 |
| B `0x2babcdc8` | 0 | `0x60` | 0 |
| B | 1 | `0` | -1 / 22 |
| B | 2 | `0x30` | -1 / 22 |
| B | 3 | `0x100` | 0 |

Lengths `>= 0x60` are accepted and lengths below `0x60` are rejected with
EINVAL. The `min(len, 0x60)` copy cap matches the 13.60 handler and is inferred
from that disassembly [I]; the 14.10 probe did not read back a buffer to
measure the cap directly.

## 6. op `0x38` index reuse behaviour (new)

- After a successful write at an index, a repeated valid call on that same
  index can return `-1 err=16 (EBUSY)`:
  `ps5-host-dceclean.log` `call|i=12|name=ctrl0b|index=0x0|rc=-1|err=16`;
  `ps5-host-dcelen.log` `call|i=5|name=len60b|index=0x0|rc=-1|err=16`.
  Distinct indices `1,2,3` still succeeded.
- This is why the earlier length/validator runs (which reused index 0) were
  not reliable.

## 7. High-index defect (critical result)

`ps5-host-dcehigh.log` (fresh boot):

- Negative control idx `0` returned `rc=0` at `ts=1798155800385`
  (2026-12-24T23:43:20.385Z).
- Pre-call beacon for idx `0x100000000` (exact request and 0x60 record read
  back from memory):
  `P1410DCE30 pre|i=1|name=hi_100000000|index=0x100000000|...|ts=1798155800744`
- **No post-call `P1410DCE31` for the high-index case.** The log ends at that
  pre-call beacon. Two crashes were reported; only this one log was preserved,
  and no panic/backtrace text was captured.
- **Inference [I], from the 13.60 check:** `0x100000000` has low32 = 0, so it
  would pass the `<= 3` check and reach the out-of-range node write; no
  `EINVAL` refusal is seen. The pass and write address were not directly
  observed on 14.10.

`ps5-host-dcehigh4.log` (after recovery):

```
P1410DCE30 pre|i=0|name=hi_100000004|index=0x100000004|...|ts=1798155924091
P1410DCE31 call|i=0|name=hi_100000004|index=0x100000004|len=0x60|rc=-1|err=22|ts=1798155924164
```

So idx `0x100000004` (low32 = 4) is rejected with EINVAL and no crash. The
measured contrast is: low32=4 returns `EINVAL`; low32=0 (`0x100000000`) does
not return. The low-32-bit-check mechanism explaining that contrast is [I].

## 8. Offline 13.60 kernel dump verification

Note: the dump is not present in this workspace; the SHA-256 and disassembly
results below were not independently re-verified here.

Dump: `danthespal/ps5-13.60-kernel-dump`, `kernel-13.60-live.bin.gz`
(SHA-256 of the decompressed image matched the published
`c3f745e25dc25ee7afef89eb418b295b6334bbefe8aa17e6886483c35d78cddd`).
Text base `0xffffffff9e3f0000`, data base `0xffffffff9f0b0000`.

Verified against the dump:

- `ioctl__dce` at `0xffffffff9ea85800` (request-number switch, reaches the
  `0x80308217` dispatcher).
- `0x80308217` dispatcher at `0xffffffff9ec55380`; table at
  `0xffffffff9fb7abf8`, 68 entries, `(op-1) <= 0x43`.
  op `0x38` table entry -> `0xffffffff9ec55c19`.
- `0x80208218` dispatcher at `0xffffffff9ec56000`; table at
  `0xffffffff9fb7ad08`, 42 entries, `(op-1) <= 0x29`.
- handle construction at `0x9e8c8800..0x9e8c8828`:
  `obj+0x58 = (counter & 0x7fffffff) ^ 0x2babcdcd`; `obj+0xcb031 = 1`.
- lookup `0x9ec588e0` calls `0x9e8c7fe0`.
- op `0x38` chain: `0x9ec55c19` -> `0x9ec58ca0`
  (`cmp $0x60,%ecx; mov $0x60,%r12d; cmovb %ecx,%r12d` = `min(len,0x60)`)
  -> `0x9e8c9ee0`.
- `0x9e8c9ee0`: `imul $0x20a68,%r12,%rax`; node =
  `obj + 0x388 + index*0x20a68`; calls validator `0x9eeba130`.
- validator `0x9eeba130`: `cmp $0x3,%edi; ja` (low 32-bit index check),
  record `+0x14/+0x18/+0x1c <= 0x2000`, bytes `+9/+10/+11 <= 1`,
  `+0x20/+0x21 == 0`; stores `record+0x38 -> node+0xbc8`,
  `record+0x30 -> node+0x290`.

## 9. DCE object-location probes (negative / exploratory)

After the ABI verification, probes tried to locate the per-process DCE object
needed to convert the op-0x38 write into an aimed write. None found it.

- **fd table → file → f_data chains**:
  - `ps5-host-dceobj.log` `P1410DCE70/71/72`: `fd 8245` file → `f_data`;
    `f_data+0x18` → a heap object whose `+0x58` was a pointer (`0x…`) not the
    handle `0x2babcdc9`, and `+0xcb030` was `0xb100b1`.
  - `ps5-host-dceobj3.log` `P1410DCE77-80`: `f_data+0x18` = C; `C+0x58 = 0xf`.
  - `ps5-host-dcescan38.log` `P1410DCE94-99`: first 0x200 bytes of `f_data`
    and C contain no `0x2babcdc9`.
  - `ps5-host-dcebscan-beacons.txt` `P1410DCE190-192/197` (**beacons only**;
    full host log was not saved): the `f_data` walk yielded 15 heap candidates;
    none had the process PID at `+0x80` (`nomatch`).
  - `ps5-host-dceobj2.log` `P1410DCE73`: `proc+0x38 = 0x4`; reading `0x4+0x8`
    is followed by no post-read beacon and a console crash observed during the
    run (see caveats).
- **Thread list** (`ps5-host-dcethreads.log` `P1410DCE180-187`): the process has
  8 threads; `thread+0x10` is the list next link; every thread's `td_proc`
  matched `proc` and every `thread+0x2b8` was `0`. The 13.60 getter-chain start
  offset is therefore not `0x2b8` on 14.10.
- **Thread / proc layout**:
  - `ps5-host-dcetfind.log`: `td_proc = thread+0x8` (measured; also
    `thread+0xd0 = proc`); no pointer to `proc` was found in `thread+0x200..0x3ff`.
  - `ps5-host-dcechain.log` `P1410DCE150-155`: tested the 13.60 getter-chain
    shape against 16 thread heap pointers (A=16 → B=20 → C=27); no candidate C
    matched PID at `+0x80` (`nomatch`). No crash.
  - `ps5-host-dcedump.log`: full `thread+0x000..0x1ff` and `proc+0x000..0x1ff`
    dump; `thread+0x8` and `thread+0xd0` matched `proc`; no handle in either
    dump.
  - `ps5-host-dcectx.log` `P1410DCE120-122`: thread dump before/after
    `/dev/dce` open; many fields changed (offsets 0x0, 0x20, 0x30, 0x70,
    0x150, 0x190, 0x1a0, 0x1d0, 0x1e0, 0x1f0), but the first canonical
    candidate was an image pointer, and its `+0x18` read back `0x4`.
  - `ps5-host-dcetls.log` `P1410DCE130-133`: 15 heap pointers were found in the
    thread; none had the process PID at `+0x80`.
  - `ps5-host-dceptr.log` `P1410DCE140-142`: `thread+0x3f8` gave
    `0xffffff80ab897a40`; `+0x38` of that gave `0xffffffffd0550f04` (image
    pointer) and `+0x8` gave `0`. The next read of that image pointer produced
    no post-read beacon and ended with host read timeouts; a crash was observed
    during the run (see caveats).

Public 14.22 decompile analysis (not measured on 14.10): `dce_open` allocates a
0x98-byte context, stores it in TLS and a global list (`ctx+0x70` next,
`ctx+0x68` list head, `ctx+0x80` PID); the `0x80308217` dispatcher is called
with `*(ctx+0x18)`. This was used as a hypothesis for the negative probes
above and is not yet confirmed on 14.10. The 13.60 getter chain is
`thread+0x2b8 → +0x38 → +0x8`; its 14.10 offsets are unknown.

## 10. Corrections to `docs/DCE_IOCTL_ABI_14_10.md`

1. Accepted-op list: replace
   `0x06,0x07,0x0f,0x19,0x1c,0x2c,0x33,0x34,0x3a,0x3e,0x40,0x43` with
   `0x06,0x07,0x15,0x25,0x28,0x2c,0x33,0x34,0x3a,0x3e,0x40,0x43`.
2. makeOn handle store is 64-bit zero-extended, not a 4-byte write.
3. Length wording: `>=0x60` accepted and `<0x60` rejected; the `0x60` copy cap
   is inferred from 13.60 [I], not measured directly on 14.10.
4. Record byte `+9=1` and `+9=2` are rejected (`EINVAL`) on 14.10 while
   `+9=0` is accepted (13.60 allowed `<=1`); state this specific difference
   and that values above 2 were not tested.
5. Add the new index-reuse EBUSY behaviour and port semantics (port 0 EBUSY,
   ports 1/2/3 usable, teardown frees the port).

## 11. Edge retests and chain2/chain3

`ps5-host-dceedge.log`:

```
P1410DCE160 edge|mkf2_f2_1_port3|rc=0|out=0x2babcdc8|err=22
P1410DCE161 edge|mkb_port2|rc=0|handleB=0x2babcdcb|err=22
P1410DCE162 edge|zeros|A_ctrl0:0|A_zero14:-1|A_zero18:-1|B_ctrl0:0|B_zero30:-1|A_zero1c:0|last_err=22
P1410DCE163 edge|leak|0x6:-1:nz0|0x7:-1:nz0|0x15:0:nz0|0x25:-1:nz0|0x28:0:nz0|0x2c:-1:nz0|0x33:-1:nz0|0x34:-1:nz0|0x3a:-1:nz0|0x3e:0:nz0|0x40:-1:nz0|0x43:-1:nz0|err=22
```

- `+0x08=1` on fresh port 3 succeeds (rc 0, handle `0x2babcdc8`), while the
  base control on port 2 creates `B=0x2babcdcb`. This confirms the earlier
  port-1 `EBUSY` was a port-reuse confound.
- Fresh-index record zero tests (object A=`0x2babcdc9`, object B=`0x2babcdcb`):
  `+0x1c=0` is accepted; `+0x14=0`, `+0x18=0`, `+0x30=0` are rejected (rc -1;
  `last_err=22`).
- Leak-sweep rerun used handle A (`0x2babcdc9`) with zeroed 0x60-byte buffers
  and `len=0x60`: `rc=0` for `0x15`, `0x28`, `0x3e`; `-1` for the other nine;
  none of the twelve buffers contained a non-zero byte afterwards (`nz0`
  everywhere). The no-leak conclusion applies to the three calls that
  succeeded with this argument shape; the other nine returned `-1` and their
  buffers also read back zero. The earlier saved note's "all -1 except 0x3e"
  sentence is not reproduced by this run.

`ps5-host-dcechain2.log` `P1410DCE150/151/152/153/157`: the chain search found
16 A, 20 B, 27 C and 13 D (`C+0x18`) candidates. After `P1410DCE157` the log
has no further DCE beacon, no `P1410RT` cleanup, and ends with a host read
timeout. The probe's next action was to read each `D+0x58`; a crash was
observed during that read, and the crashing D index is not logged
(chain2 did not emit the D list or per-read beacons). The D filter accepts only
the kernel-heap range (`0xffff800000000000..0xffffffff00000000`), so calling the
faulting candidate "non-heap" is not established.

`ps5-host-dcechain3.log` final run `P1410DCE150-173`: repeated the chain search,
emitted the 12 D candidate addresses and a pre-read beacon for each, then
checked every `D+0x58` against the handle. **No handle match**; all 12 reads
completed, `P1410DCE173` was emitted and `P1410RT restored=33` followed. D
candidates included `0xffffff80a2ae7700` and eleven `0xffff833c…`/`0xffff8340…`
addresses; the run still ended `VERDICT 87 / PROBE_FAIL 87` (the `P1410$`
summary has `verifyOk=0`; this is reported as the expected JIT-ELF verify
miss, not a DCE-phase failure). This rules out the 13.60 getter-chain
shape over the inspected thread for the handle at `+0x58`. (The log file also
contains earlier aborted runs before this final run starting at
`ts=1798164126385`.)

## 12. Evidence caveats

- Error numbers on `rc=0` calls can be stale (e.g. `P1410DCE8 ... rc=0 ...
  err=22`); use `rc` for success/failure and `err` only on `rc<0`.
- The earliest `dcevalidator` run’s `b9_1 rc=0` was an index-0 reuse artifact;
  the clean three-object `dceb9` run is authoritative (all rejected).
- Crash/panic attribution is based on the log ending without a post-call beacon
  (or with a host timeout) and console observation; no panic screen/backtrace
  text was captured. This applies to the high-index run (`P1410DCE30` pre, no
  `P1410DCE31` post), `dceobj2` (ends after `P1410DCE73` with no post-read
  beacon, no timeout lines), `dcechain2` (ends after `P1410DCE157` with a host
  timeout, no `P1410RT`), and `dceptr` (ends after `P1410DCE142` with three host
  timeouts, no `P1410RT`).
- `ps5-host-dcebscan-beacons.txt` is manually copied beacon text because the
  original host log was not saved; its header records the reason and the
  cleanup/verdict lines.
- The 13.60 dump is not present in this workspace; the SHA-256 and disassembly
  in section 8 are reported from the earlier offline analysis and were not
  re-verified here.
- **Dereferencing an invalid pointer via the fake-fd read path faults the
  console**: `ps5-host-dceobj2.log` (attempted read of `0x4+8`, a low
  invalid/unmapped address) and `ps5-host-dceptr.log` (attempted read of
  `0xffffffffd0550f04+8`, a kernel-image-range pointer) both ended with no
  post-read beacon; the dceptr log has three host read timeouts after
  `P1410DCE142`. Probes that follow unknown pointers should validate them
  before dereferencing (reject low/non-canonical values and image-range
  pointers).
