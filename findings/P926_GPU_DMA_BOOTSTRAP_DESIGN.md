# p926 -- GPU-DMA bootstrap kernel read (design; offline, not yet built)

**Status:** design. Written 2026-12-19 after the p924 review (ps5-validacao-caminho-2026-12-19).
No console. This probe does not exist yet; this doc is its spec, to build and dry-run offline.

## Why it exists

p924 reaches a forged-file ioctl kernel read, but that read dispatches through `f_ops`
(`kern_ioctl -> fp->f_ops->fo_ioctl`). On 14.10 we do not know `shm_ops`, and a wrong `f_ops`
is a kernel indirect call = panic, not a read. So p924's ioctl is now withheld until a 14.10
`shm_ops` is measured (`P924_BLOCKED`). The record already names the bootstrap that does not need
`shm_ops` (SESSION_2026-12-14 section 7.3): the **stale-PTE GPU DMA read** reads kernel pages
directly -- the GPU engine copies physical/kernel bytes to a page we read by the CPU, with no
`struct file`, no `f_ops`, and no indirect call. p926 is that read, used to LEARN `shm_ops`.

## Precondition it also measures

p926 is built on the same stale PTE as p924 rounds 0-15 (`mmap` GPU-bit page, `mlock`,
`mprotect` COW, `ftruncate(0)`, reclaim). It therefore answers, as a side effect, the open
question of SESSION_2026-12-14 section 5.3 / p921: **does the GPU PTE survive `ftruncate(0)` on
14.10 so the GPU reads the freed page's new (kernel) occupant?** If it does not, the whole GPU
line is closed on 14.10 and p924 step 5 is moot. That verdict is worth a boot on its own.

## What it does (no forged file, no ioctl dispatch)

1. Rounds 0-15: identical to p924 -- grow the fd table, build the stale PTE, `ftruncate(0)` the
   donor, let the kernel reclaim the freed pages (fd-table tail, thread stacks, or any kernel
   allocation). **Do not plant any `struct file`.**
2. The GPU DMA copies the reclaimed (now kernel-owned) page into a plain CPU-readable
   destination page -- the same `0xC0108102` submit p919/p922 measured, with a **valid** PM4
   packet (7-dword, `0xc0055002`), src = the stale-PTE page, dst = a plain RW page.
3. The CPU reads the destination page and emits it in bounded windows as beacons
   (`P926_DUMP off=.. hex=..`), e.g. 64 bytes per beacon over the first few KB, plus a hash.
4. Offline, scan the dumped bytes for a **fileops table**: a run of 8-byte pointers all in the
   kernel text band (`0xffffffff8xxxxxxx` after removing the slide) in the known `struct fileops`
   order (`fo_read, fo_write, fo_truncate, fo_ioctl, fo_poll, fo_kqfilter, fo_stat, fo_close,
   fo_chmod, fo_chown, fo_sendfile, fo_fill_kinfo, fo_flags`). `shm_ops` is the table whose
   `fo_ioctl` is the handler of command `0x4004a101`; cross-check against the 14.00 table's
   relative shape (the ORDER is stable across firmwares even though the addresses are not).
5. Output: the measured 14.10 `shm_ops` RVA (address minus the p901 slide), to inject into p924
   step 5 as `globalThis.P924_SHM_OPS_14_10`, and the measured `struct file` / shm-object field
   offsets if they are visible, so p924 does not inherit the 14.00 `0xbc`/`0x14` either.

## Controls (one trivial-explanation control per claim -- the review's rule)

- **No-ftruncate control:** same run without `ftruncate(0)`. The dumped page must then be the
  donor's own userland bytes, not kernel pointers. If kernel pointers appear without the free,
  the "stale PTE reads kernel" reading is wrong.
- **Known-marker control:** before `ftruncate`, write a known u32 marker into the donor page; it
  must be ABSENT from the post-free dump (the page was really freed and reused), or its presence
  means the page was not reclaimed.
- **Slide control:** the band test uses the p901-measured slide; a dump with no 8-pointer run in
  the kernel band is `V` (reclaim did not land a pointer-bearing kernel page), not a dead end.

## Grades

- "stale PTE survives `ftruncate(0)` and the GPU reads the reclaimed page": `[M]` if the dump
  shows kernel bytes with the no-ftruncate control clean.
- "`shm_ops` RVA for 14.10 = X": `[M]` for the bytes read, `[I]` for the identification of which
  table is `shm_ops` (an inference from the fileops order + the `0x4004a101` handler), until
  p924 step 5 confirms it reads a sane value.

## What it does NOT do

- No `struct file` is forged and no ioctl is issued on a forged fd (that is p924 step 5).
- No kernel write.
- It does not assume any 14.10 address; every number it reports is read this session.

## Build notes

- Reuse p924 rounds 0-15 verbatim (the reclaim is identical); add the dump rounds.
- The PM4 packet is the corrected 7-dword form (`0xc0055002`), src = stale page, dst = RW page;
  the `gpu.lua` convention (count-1) is in `details/phase17_new_vectors/125i_read_all_sources_20261020_040030.txt:705-726`.
- Dry-run: model the GPU copy as "dst = whatever bytes the model places in the reclaimed page",
  assert the dump beacons are emitted, the no-ftruncate control differs, and no `struct file` is
  planted and no `0x4004a101` ioctl is issued.
