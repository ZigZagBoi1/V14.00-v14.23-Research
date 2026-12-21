# Validation criteria for the first kernel read on 14.10

> Written before the measurement. These criteria define what a valid read looks like,
> so the first result is validated against expectations registered in advance.

## What p924 reads

The ioctl `0x4004a101` (shm_mmap_ioctl on 14.00) copies a **u32** from `f_data + 0xbc` to
userland. On 14.00, `f_data` points to a `struct shmfd`, and `+0xbc` is a field of that
struct. The probe's slot 0 sets `f_data = shm_ops - 0xbc`, so the read returns the u32 at
`shm_ops + 0x00`: the **first dword of the shm_ops table** (a function pointer, low 32 bits).

## What a valid result looks like

### Case 1: the read makes sense (the RVA is right for 14.10)

The first dword of `shm_ops` is the low 32 bits of the first function pointer in the fileops
table. On FreeBSD, a `struct fileops` starts with `fo_read`:

```c
struct fileops {
    fo_rdwr_t   *fo_read;      // +0x00
    fo_rdwr_t   *fo_write;     // +0x08
    fo_truncate_t *fo_truncate; // +0x10
    fo_ioctl_t  *fo_ioctl;     // +0x18
    ...
};
```

A valid `fo_read` pointer on 14.10 is `0xffffffff8XXXXXXX + slide`, so its low 32 bits are
`0x8XXXXXXX + (slide & 0xFFFFFFFF)`. With a slide of `0x413f0000` (a 14.00 value), the low
dword of `fo_read` would be around `0xC0000000`-`0xCFFFFFFF`.

**Criteria for "looks right":**
- The u32 is in the range `0x80000000`-`0xFFFFFFFF` (kernel text, any slide).
- Subtracting `(slide & 0xFFFFFFFF)` from the u32 gives a value in `0x80000000`-`0x8FFFFFFF`
  (the TEXT segment, before slide).
- The value is NOT `0x00000000`, `0xFFFFFFFF`, `0xDEADBEEF` or `0xCAFECAFE` (markers/poison).
- Repeating the read on the next boot gives a different value (because the slide changed),
  and subtracting the new slide gives the **same** RVA.

### Case 2: the read returns garbage (the RVA is wrong)

The u32 does not look like a kernel pointer. This means `shm_ops` on 14.10 is at a different
RVA than on 14.00. The value itself is a u32 from an arbitrary kernel address (the wrong one),
and it is not useful.

**What to do:** compute the RVA offset between 14.00 and 14.10 from the AF_ROUTE pointers
(which are measured on both), and adjust `SHM_OPS_RVA` by that offset. If the offset is
consistent across the three AF_ROUTE pointers, the adjusted RVA should be right.

### Case 3: the ioctl returns -1

Either `f_ops` does not point to `shm_ops` (the table moved or the pointer is wrong), or the
command number `0x4004a101` is different on 14.10.

**What to do:** try the ioctl on a real shm fd (not a forged one) to confirm the command number
works. If it does, the `f_ops` pointer is wrong. If it doesn't, the command number changed.

### Case 4: the probe crashes after F_GETFL

The forged `struct file` is invalid in a way that the ioctl handler cannot recover from. The
most likely cause is `f_ops` pointing to unreadable memory. The `shm_ops` address is so wrong
that it falls outside the kernel text.

**What to do:** the same as case 2, but with more caution: start with smaller RVA adjustments.

## What the probe beacons

```
P924_SCAN hitFd=N|hitSlot=S|shmOps=0x...|slide=0x...|candFds=8
P924_DONE phase=...|stop=...|hitFd=N|hitSlot=S|shmOps=0x...
```

The `shmOps` field is the absolute address used (RVA + KERNBASE + slide). The `slide` field
is what the probe had at the time (0 if not set, which means the read addresses are wrong
by the slide). The `hitFd` and `hitSlot` identify which fake file was found.

## Cross-check with 14.00

If a tester with a 14.00 console runs the same probe (the `SHM_OPS_RVA` default is the 14.00
value), the read should return the low 32 bits of `shm_read` or whatever `fo_read` points to
in the shm fileops. That value, minus the 14.00 slide, is the RVA of `shm_read`.
