# PS5 14.10 — `/dev/dce` ioctl ABI and the op-0x38 64-bit index check defect

Status: measured on retail 14.10, December 2026.

This note documents an additional `/dev/dce` primitive for 14.10: the
`0x80208218` object-create call, the `0x80308217` op dispatcher, and the
op-0x38 index-width behavior. Other 14.10 kernel read/write methods exist and
are not discussed here. It supplements
[`DEVICE_IOCTL_14_10.md`](./DEVICE_IOCTL_14_10.md): that document's sweeps
used whole-request-number ioctls with zero/guessed argument shapes and did not
reach the `0x80308217` sub-dispatch, which this work does.

This document is self-contained: it gives the ABI specification and the
observed beacon evidence for each measured claim. The raw host captures and
probe harness are not included in this PR.

## Evidence grades

- **[M]** measured on the console. Probe beacons were emitted from a
  root/cap62 WebProcess after the root escalation stage.
- **[I]** inferred from arithmetic and offline disassembly of the public 13.60
  kernel dump. No 14.10 kernel `.text` image was available for disassembly;
  the node-address math below is a 13.60-derived inference for 14.10.

Beacon lines below are excerpts (`...` marks omitted fields/timestamps). On
successful calls the `err` field can hold a stale errno; use `rc` for
success/failure and `err` only when `rc < 0`.

## Reproduction outline [M]

The probe harness and raw host captures are not included in this PR; these are
the steps and inputs needed to reimplement the measurements. Results were
observed via beacons emitted from the same root/cap62 WebProcess around each
`ioctl` (`rc` and `errno`).

1. From a root/cap62 WebProcess, open `/dev/dce`.
2. Create an object with `ioctl(fd, 0x80208218, &make_req)` using the fresh-port
   field values in the `0x80208218` section below. Verify the 8-byte handle
   written to `out_ptr` (e.g. `0x2babcdc9`).
3. Call `ioctl(fd, 0x80308217, &op_req)` with `op=0x38`, that handle,
   `length=0x60`, `buf` pointing to the minimal valid record below, and `index`
   set to the value under test.
4. Observe the beacon after the call and record `rc`/`errno`. Indices `0..3`
   return `0`; `4`, `5`, `0xffffffff`, and `0x100000004` return `-1`/`EINVAL`.
5. Test `index=0x100000000` last: no post-call beacon or return was observed,
   and the console crashed. Power-cycle the console to recover; no panic text
   was captured.
6. Use a fresh object and fresh index for each independent test. A reused index
   after a successful call returned `-1`/`EBUSY` (16).

## Device open [M]

`/dev/dce` opens from the root/cap62 WebProcess:

```
P1410DCE1 step=open|fd=8245|err=22
```

## `0x80208218` — object create ("makeOn") [M]

32-byte (0x20) request:

```
+0x00 u32 1
+0x04 u32 port
+0x08 u32 flags        (0 in the base case; 1 accepted on a fresh port)
+0x0c u32 8
+0x10 u64 out_ptr
+0x18 u64 0
```

`ioctl(fd, 0x80208218, &req)` returns `0` and writes the handle to `out_ptr` as
an 8-byte zero-extended value: a prefill of `0xffffffffffffffff` reads back as
`0x000000002babcdc9`. The observed handle is `0x2babcdc9` (stable across runs).

```
P1410DCE8 make|fd=8245|rc=0|out=0x2babcdc9|lo=0x2babcdc9|hi=0x0|handle=0x2babcdc9|err=22
```

Measured field requirements:

- `+0x00=1` and `+0x0c=8` are accepted; tested other values (`+0x00=0/2`,
  `+0x0c=0/7/9`) return `EINVAL`.
- `+0x04` selects the port. A create on an in-use port returns `EBUSY`; port 0
  returns `EBUSY`; ports 2 and 3 create new objects.
- On a fresh port 3, `+0x08=1` is accepted (`rc=0`, handle `0x2babcdc8`);
  `+0x08` is not required to be 0.

Evidence (field variations on a live port-1 object):

| input | rc | errno | out |
|---|---:|---:|---|
| port 1 again (`+0x04=1`) | -1 | 16 (EBUSY) | unchanged |
| port 0 (`+0x04=0`) | -1 | 16 | unchanged |
| port 2 (`+0x04=2`) | 0 | — | `0x2babcdc8` |
| `+0x0c=0` | -1 | 22 (EINVAL) | unchanged |
| `+0x0c=7` | -1 | 22 | unchanged |
| `+0x0c=9` | -1 | 22 | unchanged |
| `+0x00=0` | -1 | 22 | unchanged |
| `+0x00=2` | -1 | 22 | unchanged |
| `+0x08=1` (port 1 reused) | -1 | 16 | unchanged |

```
P1410DCE20 dm=0|tag=base|f0=1|f1=1|f2=0|f3=8|rc=-1|err=16|out=0xffffffffffffffff
P1410DCE20 dm=1|tag=port0|f0=1|f1=0|f2=0|f3=8|rc=-1|err=16|out=0xffffffffffffffff
P1410DCE20 dm=2|tag=port2|f0=1|f1=2|f2=0|f3=8|rc=0|err=16|out=0x2babcdc8|lo=0x2babcdc8|hi=0x0
P1410DCE20 dm=3|tag=f3_0|f0=1|f1=1|f2=0|f3=0|rc=-1|err=22|out=0xffffffffffffffff
P1410DCE20 dm=4|tag=f3_7|f0=1|f1=1|f2=0|f3=7|rc=-1|err=22|out=0xffffffffffffffff
P1410DCE20 dm=5|tag=f3_9|f0=1|f1=1|f2=0|f3=9|rc=-1|err=22|out=0xffffffffffffffff
P1410DCE20 dm=6|tag=f0_0|f0=0|f1=1|f2=0|f3=8|rc=-1|err=22|out=0xffffffffffffffff
P1410DCE20 dm=7|tag=f0_2|f0=2|f1=1|f2=0|f3=8|rc=-1|err=22|out=0xffffffffffffffff
P1410DCE20 dm=8|tag=f2_1|f0=1|f1=1|f2=1|f3=8|rc=-1|err=16|out=0xffffffffffffffff
```

Fresh-port `+0x08=1` evidence:

```
P1410DCE160 edge|mkf2_f2_1_port3|rc=0|out=0x2babcdc8|err=22
P1410DCE161 edge|mkb_port2|rc=0|handleB=0x2babcdcb|err=22
```

Port lifecycle and teardown (`0x80208218` create, op `0x1` teardown):

| step | operation | rc | errno | out |
|---|---|---:|---:|---|
| 0 | create port 1 (already in use) | -1 | 16 | unchanged |
| 1 | create port 2 | 0 | — | `0x2babcdc8` |
| 2 | create port 0 | -1 | 16 | unchanged |
| 3 | create port 3 | 0 | — | `0x2babcdcb` |
| 4 | teardown B (`op=1`) | 0 | — | — |
| 5 | op `0x3e` on B | -1 | 22 | — |
| 6 | op `0x38` on B | -1 | 22 | — |
| 7 | create port 2 again | 0 | — | `0x2babcdca` |
| 8 | teardown A (`op=1`) | 0 | — | — |
| 9 | op `0x3e` on A | -1 | 22 | — |
| 10 | op `0x38` on A | -1 | 22 | — |

```
P1410DCE50 ports|i=1|name=m_p2|kind=make|op=0x80208218|rc=0|err=16|out=0x2babcdc8
P1410DCE50 ports|i=3|name=m_p3|kind=make|op=0x80208218|rc=0|err=16|out=0x2babcdcb
P1410DCE50 ports|i=4|name=td_B|kind=op|op=0x1|rc=0|err=16|out=0x0
P1410DCE50 ports|i=5|name=use_B_3e|kind=op|op=0x3e|rc=-1|err=22|out=0x0
P1410DCE50 ports|i=6|name=use_B_38|kind=op38|op=0x38|rc=-1|err=22|out=0x0
P1410DCE50 ports|i=7|name=m_p2_again|kind=make|op=0x80208218|rc=0|err=22|out=0x2babcdca
```

Observed handle order: `0x2babcdc9`, `0x2babcdc8`, `0x2babcdcb`, `0x2babcdca`.
This is consistent with the 13.60 counter/xor formula [I].

## `0x80308217` — 48-byte (0x30) request [M]

```
+0x00  u32  op           1..0x44 (68 commands)
+0x04  u32  (unused/flags)
+0x08  u32  handle       object id; 0 selects the no-handle path
+0x0c  u32  length       argument/record length
+0x10  u64  buf          pointer to record buffer
+0x18  u64  x            argument
+0x20  u64  y            argument
+0x28  u64  z            argument
```

- With `handle = 0`, sweeping `op = 1..0x44` with all other fields zero
  returned `0` only for **op `0x35`**; every other op returned `EINVAL`.
- With the makeOn handle in `+0x08`, sweeping `op = 2..0x44` with all other
  fields zero returned `0` for exactly these 12 ops:

  ```
  0x06, 0x07, 0x15, 0x25, 0x28, 0x2c, 0x33, 0x34, 0x3a, 0x3e, 0x40, 0x43
  ```

- The accepted-op list is identical before and after creating a second
  port-2 object.
- `op 1` is teardown: it returns 0, destroys the handle, and later `0x3e` /
  `0x38` calls on that handle return `EINVAL`.
- An unknown handle (`0xdeadbeef`) returns `EINVAL`, including op `0x38` with a
  valid record.
- Out-of-range ops (`0x45`, `0x46`, `0x100`) return `EINVAL`.
- `+0x04=0xffffffff` and valid pointers in `+0x18/+0x20/+0x28` do not change
  the `rc` of op `0x3e` (still 0).

```
P1410DCE21 sw0|handle=0|zeros=0x35|n0=1|nneg1=67|nother=0|err=22
P1410DCE22 sw1|handle=0x2babcdc9|zeros=0x6,0x7,0x15,0x25,0x28,0x2c,0x33,0x34,0x3a,0x3e,0x40,0x43|n0=12|nneg1=55|nother=0|err=22
P1410DCE60 sw1a_before|handle=0x2babcdc9|zeros=0x6,0x7,0x15,0x25,0x28,0x2c,0x33,0x34,0x3a,0x3e,0x40,0x43|n0=12|nneg1=55|nother=0|err=22
P1410DCE62 sw1b_after_port2|handle=0x2babcdc9|zeros=0x6,0x7,0x15,0x25,0x28,0x2c,0x33,0x34,0x3a,0x3e,0x40,0x43|n0=12|nneg1=55|nother=0|err=22
P1410DCE23 oob|rcs=0x45:-1,0x46:-1,0x100:-1|err=22
P1410DCE24 unk|handle=0xdeadbeef|rcs=0x6:-1,0x3e:-1,0x38:-1|unk38_validrec_rc=-1|err=22
P1410DCE25 fld=0|name=f04_ffffffff|op=0x3e|rc=0|err=22
P1410DCE25 fld=1|name=f18_ptr|op=0x3e|rc=0|err=22
P1410DCE25 fld=2|name=f20_ptr|op=0x3e|rc=0|err=22
P1410DCE25 fld=3|name=f28_ptr|op=0x3e|rc=0|err=22
```

Leak-sweep rerun: each accepted op called with a zeroed 0x60-byte output
buffer and `len=0x60`:

```
P1410DCE163 edge|leak|0x6:-1:nz0|0x7:-1:nz0|0x15:0:nz0|0x25:-1:nz0|0x28:0:nz0|0x2c:-1:nz0|0x33:-1:nz0|0x34:-1:nz0|0x3a:-1:nz0|0x3e:0:nz0|0x40:-1:nz0|0x43:-1:nz0|err=22
```

`rc=0` for `0x15`, `0x28`, `0x3e`; `-1` for the other nine; all twelve buffers
were still zero (`nz0`). No pointer leak was observed for the three calls that
succeeded in this argument shape.

## op `0x38` — request, record, and length [M]

### Request

```
+0x00 u32 0x38
+0x08 u32 handle
+0x0c u32 length         (>= 0x60 accepted; < 0x60 EINVAL)
+0x10 u64 record_ptr     (0x60-byte DCE_RECORD)
+0x18 u64 index          (64-bit field)
+0x20 u64 0
+0x28 u64 0
```

### Minimal valid record

A minimal valid 0x60-byte record was found (all other bytes zero):

```
+0x14 u32 0x2000
+0x18 u32 0x1000
+0x1c u32 0x0870
+0x30 u64 0x8000040200000000
```

Length behavior, using distinct objects/indices:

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

```
P1410DCE31 call|i=0|name=A_len60|index=0x0|len=0x60|rc=0|err=22
P1410DCE31 call|i=1|name=A_len61|index=0x1|len=0x61|rc=0|err=22
P1410DCE31 call|i=2|name=A_len100|index=0x2|len=0x100|rc=0|err=22
P1410DCE31 call|i=3|name=A_len30|index=0x3|len=0x30|rc=-1|err=22
P1410DCE31 call|i=4|name=B_len60|index=0x0|len=0x60|rc=0|err=22
P1410DCE31 call|i=5|name=B_len0|index=0x1|len=0x0|rc=-1|err=22
P1410DCE31 call|i=6|name=B_len30|index=0x2|len=0x30|rc=-1|err=22
P1410DCE31 call|i=7|name=B_len100|index=0x3|len=0x100|rc=0|err=22
```

Lengths `>= 0x60` are accepted and lengths `< 0x60` return `EINVAL`. The 14.10
probe did not read back a buffer to measure a copy cap; the `min(len, 0x60)`
copy cap is inferred from the 13.60 handler [I].

### Record constraints

On fresh indices/objects:

- `+0x14=0`, `+0x18=0`, and `+0x30=0` are rejected (`rc=-1`).
- **`+0x1c=0` is accepted** (`rc=0`).
- `0x2001` at each of `+0x14`, `+0x18`, `+0x1c` returns `EINVAL`; the base
  values above are accepted. Values between the base and `0x2001` were not
  swept.
- `+9=1` and `+9=2` are rejected; the base record's `+9=0` is accepted (values
  above 2 were not tested). 13.60 allows `+9 <= 1`.
- `+10=1` is accepted; `+10=2` is rejected.
- `+11=1` and `+11=2` are rejected with `+0x2c=0`; the rejection was not
  isolated from `+0x2c` (no nonzero-`+0x2c` test).
- `+0x20=1` and `+0x21=1` are rejected; only value `1` was tested.

Fresh-index zero tests (A=`0x2babcdc9`, indices 0..3;
B=`0x2babcdcb`, indices 0..1):

```
P1410DCE162 edge|zeros|A_ctrl0:0|A_zero14:-1|A_zero18:-1|B_ctrl0:0|B_zero30:-1|A_zero1c:0|last_err=22
```

`0x2001` boundary evidence (reused index 0; rejected with `EINVAL`):

```
P1410DCE31 call|i=5|name=b2001_14|index=0x0|len=0x60|rc=-1|err=22
P1410DCE31 call|i=6|name=b2001_18|index=0x0|len=0x60|rc=-1|err=22
P1410DCE31 call|i=7|name=b2001_1c|index=0x0|len=0x60|rc=-1|err=22
```

Validator byte tests on three fresh objects:

```
P1410DCE31 call|i=0|name=A_ctrl|index=0x0|len=0x60|rc=0|err=0
P1410DCE31 call|i=1|name=A_b9_1|index=0x1|len=0x60|rc=-1|err=22
P1410DCE31 call|i=2|name=A_b9_2|index=0x2|len=0x60|rc=-1|err=22
P1410DCE31 call|i=3|name=A_b10_1|index=0x3|len=0x60|rc=0|err=22
P1410DCE31 call|i=4|name=B_ctrl|index=0x0|len=0x60|rc=0|err=22
P1410DCE31 call|i=5|name=B_b10_2|index=0x1|len=0x60|rc=-1|err=22
P1410DCE31 call|i=6|name=B_b11_1|index=0x2|len=0x60|rc=-1|err=22
P1410DCE31 call|i=7|name=B_b11_2|index=0x3|len=0x60|rc=-1|err=22
P1410DCE31 call|i=8|name=C_ctrl|index=0x0|len=0x60|rc=0|err=22
P1410DCE31 call|i=9|name=C_b20_1|index=0x1|len=0x60|rc=-1|err=22
P1410DCE31 call|i=10|name=C_b21_1|index=0x2|len=0x60|rc=-1|err=22
P1410DCE31 call|i=11|name=C_ctrl2|index=0x3|len=0x60|rc=0|err=22
```

Independent `+9` re-test on three fresh objects:

```
P1410DCE31 call|i=0|name=A_b9_1|index=0x0|len=0x60|rc=-1|err=22
P1410DCE31 call|i=1|name=B_b9_1|index=0x0|len=0x60|rc=-1|err=22
P1410DCE31 call|i=2|name=C_b9_1|index=0x0|len=0x60|rc=-1|err=22
P1410DCE31 call|i=3|name=A_ctrl|index=0x1|len=0x60|rc=0|err=22
P1410DCE31 call|i=4|name=B_ctrl|index=0x1|len=0x60|rc=0|err=22
P1410DCE31 call|i=5|name=C_ctrl|index=0x1|len=0x60|rc=0|err=22
```

Index reuse: after a successful write at an index, a repeated valid call on
that same index can return `-1` / `EBUSY` (16):

```
P1410DCE31 call|i=12|name=ctrl0b|index=0x0|len=0x60|rc=-1|err=16
```

Distinct indices 1, 2, 3 still succeeded. Earlier reused-index tests are
consequently not reliable for validation conclusions.

## op `0x38` index result and the defect [M] / [I]

| index | result |
|---:|---|
| `0` | rc 0 |
| `1` | rc 0 |
| `2` | rc 0 |
| `3` | rc 0 |
| `4` | `-1` / `EINVAL` (22) |
| `5` | `-1` / `EINVAL` |
| `0xffffffff` | `-1` / `EINVAL` |
| `0x100000004` | `-1` / `EINVAL` (no crash) |
| `0x100000000` | no post-call beacon; console crash observed |

Evidence for the indices `0..5` and `0xffffffff`:

```
P1410DCE31 call|i=0|name=idx0|index=0x0|len=0x60|rc=0|err=22
P1410DCE31 call|i=1|name=idx1|index=0x1|len=0x60|rc=0|err=22
P1410DCE31 call|i=2|name=idx2|index=0x2|len=0x60|rc=0|err=22
P1410DCE31 call|i=3|name=idx3|index=0x3|len=0x60|rc=0|err=22
P1410DCE31 call|i=4|name=idx4|index=0x4|len=0x60|rc=-1|err=22
P1410DCE31 call|i=5|name=idx5|index=0x5|len=0x60|rc=-1|err=22
P1410DCE31 call|i=6|name=idxffffffff|index=0xffffffff|len=0x60|rc=-1|err=22
```

High-index controls:

```
P1410DCE30 pre|i=0|name=ctrl_idx0|index=0x0|len=0x60|...|q18=0x0000000000000000|...
P1410DCE31 call|i=0|name=ctrl_idx0|index=0x0|len=0x60|rc=0|err=22
P1410DCE30 pre|i=1|name=hi_100000000|index=0x100000000|len=0x60|...|q18=0x0000000100000000|...
```

The high-index run has the index-0 control (`rc=0`), then the pre-call beacon
for `index=0x100000000` (low 32 bits = 0), and then ends: the post-call
`P1410DCE31` beacon was never emitted. Two crashes were reported; only this one
high-index crash capture was preserved, and no panic/backtrace text was
captured. An `EINVAL` refusal would have emitted the post-call beacon.

The low-32-bit contrast control:

```
P1410DCE30 pre|i=0|name=hi_100000004|index=0x100000004|len=0x60|...|q18=0x0000000100000004|...
P1410DCE31 call|i=0|name=hi_100000004|index=0x100000004|len=0x60|rc=-1|err=22
```

`0x100000004` (low32 = 4) returns `EINVAL` with no crash.

### What the defect is

Measured: indices `0..3` are accepted; `4`, `5`, `0xffffffff`, and
`0x100000004` return `EINVAL`; `0x100000000` does not return and is followed by
a reported console crash.

Inferred from the 13.60 handler [I]: the index field is 64 bits, but the
validator compares only the **low 32 bits** against `3`, while the node-address
calculation uses the full 64-bit index. A high index whose low 32 bits are in
range would therefore pass the validator and make the driver write outside the
intended node array. On 14.10 the low-32-bit-pass and write address are [I];
the measured facts are the `EINVAL`/no-return split and the reported crash.

## Offline 13.60 kernel dump context [I]

The public 13.60 dump (`danthespal/ps5-13.60-kernel-dump`, text base
`0xffffffff9e3f0000`, data base `0xffffffff9f0b0000`) contains:

- `ioctl__dce` at `0xffffffff9ea85800`.
- `0x80308217` dispatch at `0xffffffff9ec55380`; 68-op jump table at
  `0xffffffff9fb7abf8` (`(op - 1) <= 0x43`).
- `0x80208218` dispatch at `0xffffffff9ec56000`; 42-op table at
  `0xffffffff9fb7ad08`.
- Handle construction at `0x9e8c8800..0x9e8c8828`:
  `obj+0x58 = (counter & 0x7fffffff) ^ 0x2babcdcd`; `obj+0xcb031 = 1`.
- Lookup `0x9ec588e0` -> `0x9e8c7fe0`.
- op `0x38` chain `0x9ec55c19` -> `0x9ec58ca0`
  (`cmp $0x60,%ecx; mov $0x60,%r12d; cmovb %ecx,%r12d`) -> `0x9e8c9ee0`.
- `0x9e8c9ee0`: `imul $0x20a68,%r12,%rax`; node =
  `obj + 0x388 + index*0x20a68`; calls validator `0x9eeba130`.
- Validator `0x9eeba130`: `cmp $0x3,%edi; ja` (low 32-bit index check),
  record `+0x14/+0x18/+0x1c <= 0x2000`, bytes `+9/+10/+11 <= 1`,
  `+0x20/+0x21 == 0`; stores `record+0x38 -> node+0xbc8`,
  `record+0x30 -> node+0x290`.

The dump is not included or re-verified in this PR; these are reported from the
earlier offline analysis of the public 13.60 dump.

## Additional negative observations [M]

After the ABI work, probes tried to locate the per-process DCE object needed to
turn the op-0x38 write into an aimed write. None found it.

- **fd table -> file -> f_data chains:** file -> f_data yields a heap object
  whose `+0x58` is a pointer (not the handle) and whose `+0xcb030` is
  `0xb100b1`; `f_data+0x18` = C with `C+0x58 = 0xf`; the first 0x200 bytes of
  `f_data` and C contain no `0x2babcdc9`. A later `f_data` walk found 15 heap
  candidates, none with the process PID at `+0x80` (that scan preserved only
  copied beacons; no crash).

  ```
  P1410DCE8 make|fd=8245|rc=0|out=0x2babcdc9|...|handle=0x2babcdc9
  P1410DCE72 obj|obj=0xffff90bb75407c00|h58=0xffff90bb75407c50|cb030=0xb100b1|err=22
  P1410DCE80 obj3|C=0xfffff21c4841a700|h58=0xf|cb030=0x88a93a4f8|err=22
  P1410DCE192 bscan|scan_done|cands=15
  P1410DCE197 bscan|nomatch|cands=15
  ```

- **Thread list:** the process has 8 threads; `thread+0x10` is the list next
  link; every thread's `td_proc` matched `proc` and every `thread+0x2b8` was
  0, so the 13.60 getter-chain start offset is not `0x2b8` on 14.10.

  ```
  P1410DCE181 threads|chk|i=0|t=0xffff89f372100000|proc=0xffff89f351c819e0|match=1|tls2b8=0x0
  P1410DCE187 threads|end|seen=8|tlsA=0x0|tlsThread=0x0
  ```

- **Thread/process layout and chains:** `td_proc = thread+0x8`; a thread
  getter-chain search over 16 heap pointers (A=16 -> B=20 -> C=27) found no
  candidate with PID at `+0x80`; a later chain pass checked 12 D candidates at
  `+0x58` and found no handle match; a separate thread heap-pointer scan found
  15 candidates, none with PID at `+0x80`; `dce_open` before/after thread
  dumps changed many fields but did not yield the object.
- **Invalid-pointer reads:** `proc+0x38` read as `0x4`; reading `0x4+0x8`
  produced no post-read beacon and a console crash was observed. In another
  chain, `thread+0x3f8` -> `0xffffff80ab897a40`, `+0x38` ->
  `0xffffffffd0550f04` (image-range pointer), `+0x8` -> 0; reading the
  image-range pointer produced no post-read beacon and three host read
  timeouts, with a crash observed during the run. No panic/backtrace text was
  captured for either.

A public 14.22 decompile analysis (not measured on 14.10, [I]) describes a
0x98-byte per-process context with TLS/global-list links, `+0x80` PID, and
`+0x18` as the dispatcher object. It was used as a hypothesis for the negative
probes above and is not confirmed on 14.10. The 13.60 getter chain is
`thread+0x2b8 -> +0x38 -> +0x8`; its 14.10 offsets are unknown.

## Note

This document was written by an AI model. The measurements and `[I]` inferences
are reported as-is and should be independently verified before relying on them.

If you need help reproducing the measurements or have questions about the ABI,
open an issue or reach out — I'm happy to help.
