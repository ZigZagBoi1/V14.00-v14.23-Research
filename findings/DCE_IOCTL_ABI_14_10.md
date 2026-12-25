# PS5 14.10 — `/dev/dce` ioctl ABI and the op-0x38 64-bit index check defect

Status: measured on retail 14.10, December 2026.

This note records the `/dev/dce` ioctl surface on 14.10, the object-create
call, and the op-0x38 index-width result. It documents an additional
`/dev/dce` primitive for 14.10; other 14.10 kernel read/write methods exist
and are not discussed here. It supplements
[`DEVICE_IOCTL_14_10.md`](./DEVICE_IOCTL_14_10.md): that document's sweeps used
whole-request-number ioctls with zero/guessed argument shapes and did not
reach the `0x80308217` sub-dispatch, which this work does.

## Evidence grades

- **[M]** measured on the console (probe beacons from a root/cap62 WebProcess
  after the root escalation stage).
- **[I]** inferred from arithmetic and offline disassembly of the public 13.60
  kernel dump. No 14.10 kernel `.text` image was available for disassembly; the
  node-address math below is a 13.60-derived inference for 14.10.

## Device and ABI [M]

### Open

`/dev/dce` opens from the root/cap62 WebProcess.

### `0x80208218` — object create ("makeOn") [M]

32-byte (0x20) request:

```
{ u32 1, u32 port /* 1 */, u32 0, u32 8, u64 out_ptr, u64 0 }
```

`ioctl(fd, 0x80208218, &req)` returns `0` and writes the handle to `out_ptr`
as an 8-byte zero-extended value (prefill `0xffffffffffffffff` becomes
`0x000000002babcdc9`). Observed handle: `0x2babcdc9` (stable across runs).
On a fresh port, `+0x08=1` is accepted (rc 0, handle `0x2babcdc8`), so `+0x08`
is not required to be 0.

Measured field requirements: `+0x00=1` and `+0x0c=8` are accepted, while the
tested other values (`+0x00=0/2`, `+0x0c=0/7/9`) return `EINVAL`; `+0x04` is a
port selector. A second create on
port 1 returns `EBUSY`; port 0 returns `EBUSY`; ports 2 and 3 create new
objects (`0x2babcdc8`, `0x2babcdcb`). `op 1` teardown frees the port so it can
be created again; the observed handle sequence is consistent with the 13.60
counter/xor formula [I].

### `0x80308217` — 48-byte (0x30) request [M]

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
  fields zero returned `0` for:

  ```
  0x06, 0x07, 0x15, 0x25, 0x28, 0x2c, 0x33, 0x34, 0x3a, 0x3e, 0x40, 0x43
  ```

- `op 1` is teardown: it returns `0`, destroys the handle, and later `0x3e` /
  `0x38` calls on that handle return `EINVAL`. It was excluded from the sweep.
- An unknown handle in `+0x08` returns `EINVAL`.
- A rerun leak sweep (`ps5-host-dceedge.log`, `P1410DCE163`) called each
  accepted op with a zeroed 0x60-byte output buffer and `len=0x60`: `rc=0`
  for `0x15`, `0x28`, `0x3e`; `-1` for the other nine; none of the twelve
  buffers contained non-zero bytes afterwards (`nz0`). No pointer leak was
  observed for the three calls that succeeded in this argument shape.

## `op 0x38` and the index-width defect

### Request and record [M]

```
+0x00 u32 0x38
+0x08 u32 handle
+0x0c u32 0x60          (length; >= 0x60 accepted, < 0x60 EINVAL; 0x60 cap [I])
+0x10 u64 record_ptr    (0x60-byte DCE_RECORD)
+0x18 u64 index         (64-bit field)
+0x20 u64 0
+0x28 u64 0
```

A minimal valid 0x60-byte record was found (rest zero). On fresh indices,
`+0x14=0`, `+0x18=0` and `+0x30=0` are rejected (`rc=-1`), while
**`+0x1c=0` is accepted** (`rc=0`). A value of `0x2001` at each of
`+0x14/+0x18/+0x1c` returns `EINVAL`, while the base values below are
accepted; values between the tested points were not swept:

```
+0x14 u32 0x2000
+0x18 u32 0x1000
+0x1c u32 0x0870
+0x30 u64 0x8000040200000000
```

### Result [M]

| index | result |
|---:|---|
| `0` | rc `0` |
| `1` | rc `0` |
| `2` | rc `0` |
| `3` | rc `0` |
| `4` | `-1` / `EINVAL` (errno 22) |
| `5` | `-1` / `EINVAL` |
| `0xffffffff` | `-1` / `EINVAL` |
| `0x100000004` | `-1` / `EINVAL` (no crash) |
| `0x100000000` | no post-call beacon; console crash observed during the run |

Beacons from `ps5-host-dcetest.log` (`P1410DCE30` pre / `P1410DCE31` call;
the `0`/`1`/`4` rows shown):

```
P1410DCE31 call|i=0|name=idx0|index=0x0|len=0x60|rc=0|err=22
P1410DCE31 call|i=1|name=idx1|index=0x1|len=0x60|rc=0|err=22
P1410DCE31 call|i=4|name=idx4|index=0x4|len=0x60|rc=-1|err=22
```

For the high-index run (`ps5-host-dcehigh.log`), the log has the idx-0 control
(`rc=0`), then the pre-call beacon for `index=0x100000000` (low 32 bits = 0) and
then ends. The post-call `P1410DCE31` beacon was never emitted. Two crashes
were reported; only this one high-index crash log was preserved, and no
panic/backtrace text was captured. An `EINVAL`
refusal would have emitted the post-call beacon. The inference from the 13.60
check arithmetic [I] is that low32=0 passed the `<= 3` check and reached an
out-of-range node write; that mechanism is not directly observed on 14.10.

### What the defect is

The measured behavior is: indices `0..3` are accepted, `4`, `5`, `0xffffffff`
and `0x100000004` return `EINVAL`, and `0x100000000` does not return and is
followed by a reported console crash. The defect inferred from the 13.60
handler [I] is the **width of the check**: the index field is 64 bits, but the
validator compares only the **low 32 bits** against `3`, while the node-address
calculation uses the full 64-bit index. A high index whose low 32 bits are in
range would therefore pass the validator and make the driver write outside the
intended node array. On 14.10 the low-32-bit-pass and write address are [I];
the measured facts are the `EINVAL`/no-return split and the reported crash.

## Offline context from the 13.60 kernel dump [I]

The public 13.60 dump (danthespal/ps5-13.60-kernel-dump, text base
`0xffffffff9e3f0000`) contains:

- `ioctl__dce` at `0xffffffff9ea85800`
- `0x80308217` dispatch at `0xffffffff9ec55380`, 68-op jump table at
  `0xffffffff9fb7abf8` (index `op - 1`, signed 32-bit relative offsets)
- `0x80208218` dispatch at `0xffffffff9ec56000`, 42-op jump table at
  `0xffffffff9fb7ad08`
- object create (op 1) computes the handle at `obj + 0x58` as
  `(counter & 0x7fffffff) ^ 0x2babcdcd`; sets `obj + 0xcb031 = 1`
- lookup `0x9ec588e0` -> `0x9e8c7fe0`: matches `obj + 0x58 == handle`, checks
  `obj + 0xcb028 != 2` and `obj + 0x14 == 0`, then calls
  `0x9e8ca7e0(entry, 2, op)`
- `op 0x38` handler at `0x9ec55c19` -> `0x9ec58ca0` (copies `min(fieldC,
  0x60)` bytes from `field + 0x10` to a stack buffer) -> `0x9e8c9ee0(obj,
  index = field + 0x18, rec)`
- `0x9e8c9ee0`: `imul $0x20a68, index`; node = `obj + 0x388 +
  index * 0x20a68`; validator `0x9eeba130` checks index `<= 3` on the low 32
  bits and checks record constraints (bytes `+9/+10/+11`, dwords
  `+0x14/+0x18/+0x1c <= 0x2000`, etc.); qword `record + 0x38` is stored at
  `node + 0xbc8`, qword `record + 0x30` at `node + 0x290`, etc.

The measured 14.10 record constraints (fresh indices/objects) are:

- `+9=1` and `+9=2` are rejected (`EINVAL`), while the base record's `+9=0` is
  accepted (values above 2 were not tested). This differs from 13.60, which
  allows `+9 <= 1`.
- `+10=1` is accepted (`rc=0`); `+10=2` is rejected.
- `+11=1` and `+11=2` are rejected with `+0x2c=0`; the rejection was not
  isolated from `+0x2c` (no nonzero-`+0x2c` test).
- `+0x20=1` and `+0x21=1` are rejected; only value `1` was tested.
- The minimal record above was tuned until the 14.10 op-0x38 call returned
  `0`.

## Remaining / open

- Porting the op-0x38 write to a chosen page-table page on 14.10 (the
  PTE-plant step) is not part of this note; this PR covers the ioctl ABI and
  the index-width defect only.
- The 14.10 `DCE_RECORD` validator/layout is only partially mapped: the
  measured checks are the `+9/+10/+11` tests above, `+0x14/+0x18/+0x30 != 0`
  vs `+0x1c=0` accepted, the `0x2001` rejection at `+0x14/+0x18/+0x1c`, and
  `+0x20=1`/`+0x21=1` rejection. Other offsets and untested values remain
  unmapped.
- The 14.10 DCE object address has not been located yet. Measured negative
  probes: `f_data`/file chains and thread/TLS scans did not yield the object or
  handle; the thread getter-chain search found no PID match at `+0x80`
  (`dcechain`), and `dcechain3` checked 12 D candidates at `+0x58` with no
  handle match (`dcechain2` crashed before completing that check). A
  14.22-decompiled public analysis [I] describes a 0x98-byte per-thread context
  (TLS/global list) whose `+0x18` is the dispatcher object and whose `+0x80` is
  the creating PID, but that layout is not yet confirmed on 14.10.
- `op 0x38` reusing an index after a successful write can return `EBUSY(16)`;
  use distinct indices or freshly created objects for repeated tests.
- No preserved 14.10 kernel `.text` dump was captured; the offline disassembly
  in this note comes from the public 13.60 dump only.
