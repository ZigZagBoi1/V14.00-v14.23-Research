# POC 12: Kernel memory read from a stale GPU PTE (14.00, reported)

**Status: [R] reported** - measured on a retail 14.00 console, with a host-side beacon log collected during
the runs; the raw capture is not committed in this PR. Static mechanism analysis against the 14.22 kernel
is **[I]**. This is a **physical-page kernel memory read plus a deterministic KASLR slide leak**. It is
**not** an arbitrary virtual-address kernel read, **not** kernel write, and **not** a jailbreak.

---

## Summary

Starting from an unprivileged, sandboxed `WebContent` process on PS5 firmware 14.00:

1. A WebKit userland bug (Galberik Userland `CSSFontFace` lifetime UAF; see
   [`POCs/06-webkit-codeexec-14.00.md`](06-webkit-codeexec-14.00.md)) gives a native syscall/ROP call
   batch inside WebContent.
2. A bug in the kernel `mprotect` COW upgrade on a **USER_WIRED (`mlock`), GPU-mapped** `MAP_PRIVATE`
   shared-memory page unwires and replaces the physical page **without refreshing the GPU page table**.
   The GPU PTE remains pointed at the old page, and `ftruncate()`/`close()` frees that page to the
   container-0 buddy allocator.
3. The freed physical pages are reclaimed with **kernel thread stacks** (`thr_new` threads parked in
   blocking `select()`).
4. The reclaimed pages are read through the stale GPU mapping with a **PM4 DMA packet**, returning
   16 KiB of live kernel stack: saved kernel return addresses, `curthread` (`TD`), a kernel stack
   pointer (`rbp`), and kernel heap/cred pointers. **[R]**
5. Independently, an unprivileged `PF_ROUTE` `RTM_GET` stack over-read leaks
   `r15 = &__stack_chk_guard + slide`. This recovers the exact per-boot KASLR slide and validates the
   reclaimed frame against it. **[R]** (the same AF_ROUTE over-read class is tracked in
   [`findings/kernel/af_route_leak_status.md`](../findings/kernel/af_route_leak_status.md) and issue #357).

---

## What this proves

- **Kernel memory disclosure from the sandboxed `WebContent` process (uid 1) on retail 14.00.** The
  probe reports `GKPTR_VERDICT KSTACK_RECLAIM_OK ... kernel read + KASLR CONFIRMED` with live kernel
  pointers in the reclaimed stack frame. **[R]**
- **The stale GPU PTE trigger works from syscalls reachable in WebContent.** `shm_open`, `ftruncate`,
  `mmap`, `mlock`, `mprotect`, `thr_new`, `select`, and `PF_ROUTE` sockets are all reachable on 14.00;
  `mlock()` succeeds in WebContent on 14.00. **[R]** reachability; **[I]** mechanism.
- **Cross-cache reclaim of the freed pages by kernel thread stacks.** Successful loads show a live
  `select` kernel frame with three consistent return-address anchors; misses show either the `PAT`
  sentinel or non-pointer data, and the control run reports `QAT_CONTROL_FAIL`. **[R]**
- **Deterministic per-boot KASLR slide leak via `PF_ROUTE` `RTM_GET`.** After fixing the 14.00 guard
  anchor, every reported load in the log gave `F12=OK` (65 beacons); the frame-derived slide agrees on
  every `CLEAN` reclaim across boots (observed slides include `0x43cc8f0`, `0x1e32c8f0`, `0x1a82c8f0`,
  `0x4812c8f0`, `0x66ec8f0`, `0x6e2c8f0`). **[R]**
- **A reusable primitive.** The leaked frame gives the kernel base plus heap/thread pointers, and the
  same stale PTE can be made GPU-writable by a post-reclaim attribute-only `mprotect` (the `LATEGPUW`
  path) for separate write experiments. The confirmed read itself does not require kernel writes. **[R]**

## What this does NOT prove

- **Not an arbitrary virtual-address read.** The primitive reads the **physical pages that reclaim the
  pages we freed**. We control what allocates them (thread stacks, file slabs, etc.), not which kernel
  virtual address is read. An address-selected kernel-VA read requires a separate in-kernel ROP exfil
  chain; it is built and staged but its on-console confirmation is still pending. **[I]/[R]**
- **Kernel `.text` is unreadable (execute-only).** Kernel `.text` is mapped execute-only by the
  hypervisor NPT. A data read of `.text` is an XOM fault that panics the console. We cannot dump kernel
  code, read gadget bytes from the live kernel, or verify 14.00 gadget RVAs by code read; static
  14.22/13.60 analysis plus the runtime frame anchors are used instead. **[I]**
- **Not a reliable write or root.** The write/root path has its own blockers (upper-frame GPU-write
  incoherence and the IF=0/spinlock body hazard) and is not claimed here. **[I]/[R]**
- **Not a general kernel dump.** Only the four freed pages (16 KiB) are read, only at the moment of the
  DMA, and only what the reclaiming allocation contains. **[R]/[I]**

---

## 1. The bug: stale GPU PTE outlives the page's wire

Static analysis is against the 14.22 kernel ELF (link base `0xffffffff80210000`); addresses and
structure behaviour are `[I]`.

- A normal (non-dmem) page becomes GPU-visible through a GPU PTE established while the page is wired.
  GPU PTEs are not tracked in the VM page's pv list.
- `vm_page_free_toq` (`0xffffffff80db3860`) checks CPU mappings, wire count and busy state; it does not
  check for live GPU PTEs.
- On a **USER_WIRED** entry that gains CPU write protection (`NEEDS_COPY`), the kernel `mprotect`
  (`vm_map_protect_range`, `0xffffffff804d4170`) calls `vm_map_copy_entry_clone`
  (`vm_fault_copy_entry`, `0xffffffff80915650`):
  - it allocates a new object, copies the pages, and calls `vm_page_unwire()` on the old pages;
  - it refreshes the GPU mirror only when the GPU protection bits change - the `(old ^ new) & 0x30`
    check at `0xffffffff804d5036`.
- A CPU-only protection change does not change the GPU bits. The GPU PTEs still point at the old pages,
  now unwired.
- `ftruncate(fd, 0)` / `close(fd)` tears down the shm object and frees the old pages while the GPU PTEs
  still map them.
- A later `mprotect` that adds `PROT_GPU_WRITE` goes through `gbase_gvmsw_set_attr` ->
  `gbase_vm_set_attr_range` (`0xffffffff80bf8810`), rewriting the existing stale PTEs in place
  (attribute-only, no rewire).

### Trigger sequence (reachable in WebContent on 14.00) [R] reachability / [I] mechanism

1. `fd = shm_open(SHM_ANON, O_RDWR)`; `ftruncate(fd, N * 0x4000)`.
2. `p = mmap(0, N * 0x4000, PROT_READ | PROT_GPU_READ, MAP_PRIVATE, fd, 0)`. `MAP_PRIVATE` on a non-anon
   fd gives COW + `NEEDS_COPY`; the GPU fault warms and maps the pages.
3. `mlock(p, N * 0x4000)` -> entry becomes USER_WIRED.
4. `mprotect(p, N * 0x4000, PROT_READ | PROT_WRITE | PROT_GPU_READ)` -> copy-on-write clone unwires the
   old pages; no GPU refresh because GPU protection bits did not change.
5. `ftruncate(fd, 0)` / `close(fd)` -> object termination frees the old pages to container-0 buddy lists.
6. Optional (write path): `mprotect` adding `PROT_GPU_WRITE` -> attribute-only rewrite makes the stale
   PTEs GPU-writable in place.
7. Spray to reclaim the freed pages; read through the GPU (leak) or write through the GPU.

Steps 4-6 are deterministic; only the reclaim in step 7 is probabilistic. A read-path miss is harmless
and retryable.

### Key static addresses (14.22 unslid; runtime = static + slide)

| Routine | Address | Role |
|---|---|---|
| `vm_map_protect_range` | `0xffffffff804d4170` | `mprotect` implementation (syscall 74) |
| `(old ^ new) & 0x30` test | `0xffffffff804d5036` | GPU refresh only when GPU prot bits change |
| `vm_map_copy_entry_clone` | `0xffffffff80915650` | Copies object, unwires old pages |
| `gbase_vm_set_attr_range` | `0xffffffff80bf8810` | Attribute-only rewrite of existing GPU PTEs |
| `vm_page_free_toq` | `0xffffffff80db3860` | Frees without GPU-PTE awareness |

---

## 2. Reclaim target: kernel thread stacks

- Probe layout: victim mapping `P = 0x600100000`, 4 pages (`SZ = 0x4000`); readback destination
  `DST = 0x600010000`; command buffer `CMD = 0x600000000`; fill mapping `FILL = 0x600200000`.
- Fill the victim pages with `PAT = 0x4141414141414141` before the COW/free step to separate
  `PAT` (nothing reclaimed), userland anon (`QAT_CONTROL_FAIL`), and kernel objects.
- After the free, spray **`thr_new` threads** (syscall `0x1c7`; 128 in the confirmed leak runs, 64 in
  later builds after unrelated batch-stall tuning). Each thread's kernel stack comes from
  `vm_thread_new` -> `vm_page_grab(container-0 kstack object, pool 0)`, the same container-0 pool the
  freed pages return to. **[I]** allocator path; **[R]** observed reclaim.
- Each child parks in blocking `select(0, NULL, NULL, NULL, NULL)`. The parked syscall frame holds saved
  kernel return addresses, `curthread` (`TD`), stack pointers, and kernel heap/cred pointers.
- Sleep briefly (`nanosleep`; 15-100 ms across builds) after the spray. `thr_new` returns before the
  child is scheduled and blocked; without the settle the GPU read races thread entry and sees
  `RECLAIMED_NONPTR`. **[R]**

---

## 3. GPU DMA readback

From the same native batch:

- Open `/dev/gc`; PM4 indirect-buffer submission uses `ioctl(fd, 0xc0108102, arg)` with indirect
  descriptor `0xc0023f00` and `arg = {0, 1, ibd}`.
- Build a PM4 type-3 **DMA data** packet in `CMD`: `pm4_type3_header(opcode 0x50, count 6)` combined
  with `dma_data_header() = (2<<13)|(1<<15)|(2<<25)|(1<<27)|(1<<31)` = `0x8c00c000`; `src = P`,
  `dst = DST`, `length = 0x4000`.
- Read `DST` from JS; the GPU has copied the reclaimed pages through the stale PTEs.

A successful reclaim reports:

```
beacon GKPTR_VERDICT KSTACK_RECLAIM_OK text(KASLR)=0 data(ucred)=N => kernel read + KASLR CONFIRMED
```

`N` was typically 20-33 kernel pointers per leak in the host log (range 12-56). (`text(KASLR)=0` is a
classifier artifact in the beacon's own range check; the `WEAPON` dump contains `.text`-range return
addresses as well as heap pointers.) **[R]**

---

## 4. Leaked `select` frame layout

The leaked frame is identical across the parked threads. Base is `WOFF = 0x34b8` (page 3 + 0x4b8).
Offsets are 14.22 static values; observed runtime values matched them on 14.00 **[R]**.

| DST offset | Frame field | Meaning / expected value |
|---|---|---|
| `0x34b8` (`S+0x00`) | saved RIP (`cpu_switch` return) | `0xffffffff80e32b24 + slide` - KASLR anchor 1 |
| `0x34c0` (`S+0x08`) | saved `rbx` | `0x20` in a clean frame |
| `0x34d0` (`S+0x18`) | saved `r14` | kernel pointer |
| `0x34d8` (`S+0x20`) | `TD` (`curthread`) | kernel heap pointer |
| `0x34e0` (`S+0x28`) | saved `rbp` | `0xffffff80...` kernel stack pointer |
| `0x34e8` (`S+0x30`) | return into `sleepq_catch_signals` | `0xffffffff80e472c7 + slide` - KASLR anchor 2 |
| `0x3508` (`S+0x50`) | saved `rbx` | `0x20` |
| `0x3510` (`S+0x58`) | saved `r12` | `TD` |
| `0x3518` (`S+0x60`) | saved `r13` | kernel pointer |
| `0x3530` (`S+0x78`) | saved `rbp` | `S+0x98` (kernel stack) |
| `0x3538` (`S+0x80`) | return to `sleepq_wait_thread_resume_status` | `0xffffffff80e4710c + slide` - KASLR anchor 3 |

Example confirmed load (verbatim host-side beacon log, not committed):

```
[16:17:58.359] [LOG] beacon F12SLIDE F12=OK K=0x43cc8f0 | RECLAIM=CLEAN (frame rtSlide=0x43cc8f0 frameOK=true)
[16:17:58.688] [LOG] beacon WEAPON S@0x34b8=ffffffff851ff414|rbx=ffffd6e63a835a40|r14=ffffffff883fd668|TD=ffffd6e21590bbc0|rbp=ffffff809df6f530|sleepqRA=ffffffff85213bb7|SP50=0000000000000020|SP78=ffffff809df6f550|SP80=ffffffff852139fc(SP80 want 0x80e4710c+slide=80e4710c)
[16:17:58.698] [LOG] beacon GKPTR_VERDICT KSTACK_RECLAIM_OK text(KASLR)=0 data(ucred)=28 => kernel read + KASLR CONFIRMED
```

Anchor check for that load:

- `S = 0xffffffff851ff414 = 0xffffffff80e32b24 + 0x43cc8f0`
- `sleepqRA = 0xffffffff85213bb7 = 0xffffffff80e472c7 + 0x43cc8f0`
- `SP80 = 0xffffffff852139fc = 0xffffffff80e4710c + 0x43cc8f0`

---

## 5. Deterministic KASLR bypass (PF_ROUTE `RTM_GET`)

This is the same missing-FreeBSD-SA-26:05-backport class summarized in
[`findings/kernel/af_route_leak_status.md`](../findings/kernel/af_route_leak_status.md) (issue #357). In
our request:

1. `socket(AF_ROUTE = 17, SOCK_RAW = 3, 0)`.
2. `setsockopt(fd, SOL_SOCKET = 0xffff, SO_USELOOPBACK = 0x40, 1)` - required for `route_output` to
   deliver the reply instead of freeing it.
3. Send `RTM_GET` (`RTM_VERSION = 5`, `RTM_GET = 4`, flags `RTA_DST | RTA_GENMASK | RTA_AUTHOR`):
   - `DST` = `AF_INET` `127.0.0.1`;
   - a large `GENMASK` sockaddr pads `AUTHOR` past the reply's write extent (~0x1e0);
   - `AUTHOR` has `sa_len = 0xff`, `sa_family = AF_INET6 (28)` - the over-read.
4. `nanosleep(2 ms)`, then `recvfrom(fd, RTREPLY, 0x800, MSG_DONTWAIT)`.

Parsing:

- Scan the reply from `RTM_HDR_F = 0x98` for the author marker `ff 1c`.
- `r15 = &__stack_chk_guard + slide` is at `author + 0xa8`.
- On 14.00 the unslid global is `0xffffffff83b5fa20` (14.22 has `0xffffffff83b5c310`, shifted `+0x3710`
  on 14.00, measured on-console): `slide = r15 - 0xffffffff83b5fa20`.
- Gate: slide must be 32-bit with image-fixed low 16 bits `0xc8f0` (`(K >> 32) == 0 && (K & 0xffff) ==
  0xc8f0`); otherwise it is `F12=MISS` and unused. **[I]** request layout; **[R]** measured slide.

The same over-read exposes the stack canary at `author+0x80`, the reply-buffer DMAP VA at `+0x88`, the
allocation size at `+0x90`, and the leaked `struct socket *` at `+0x98`/`+0xa0` (`so -> so_cred` at
`so + 0x318`; `td_ucred` is not leaked directly). **[I]**

On-console results:

- After fixing the 14.00 guard anchor, every reported load gave `F12=OK` (65 OK beacons in the host-side
  log; the 9 earlier `F12=MISS` lines were from the pre-fix wrong anchor run with `K=0x43d0000`, same
  boot). **[R]**
- Slide is independent of the GPU reclaim: it works even when the frame reclaim is `NOFRAME`. **[R]**
- The frame-derived slide (`S - 0xffffffff80e32b24`) is computed as a cross-check and classifies each
  load as `CLEAN` / `PARTIAL` / `NOFRAME`. **[I]**

---

## 6. Evidence summary

Host-side beacon log counts at the time of writing **[R]**:

| Verdict | Count |
|---|---:|
| `GKPTR_VERDICT KSTACK_RECLAIM_OK` (successful kernel-stack read) | 143 |
| `F12SLIDE F12=OK` (deterministic slide leak, after anchor fix) | 65 |
| `F12SLIDE F12=MISS` (earlier wrong guard anchor, same boot) | 9 |
| `GKPTR_VERDICT RECLAIMED_NONPTR` (page reclaimed, no kernel frame) | 97 |
| `GKPTR_VERDICT RECLAIMED_ZERO` (pages zeroed) | 11 |
| `QAT_CONTROL_FAIL` (even userland anon did not reclaim) | 4 |

Controls confirm the attribution: the read sees the `PAT` sentinel when nothing reclaims, userland anon
pages when reclaimed by non-kernel data, and the kernel-stack frame only when a parked thread's stack
lands on the freed page. **[R]**

### Grade note

The raw capture log is not committed in this PR, so the on-device results are graded **[R]**, not
**[M]**, following [`POCs/README.md`](README.md). Static mechanism/offset statements from the 14.22
kernel ELF are **[I]**.

---

## 7. Strengths and limits

**Strengths**

- Reachable from the sandboxed WebContent process (uid 1) using ordinary WebContent-reachable syscalls.
- Deterministic stale-PTE setup; read-path failures are benign and retryable.
- Real live kernel stack memory (16 KiB) with consistent return-address anchors, `curthread`, stack and
  heap pointers - not a pointer-only leak.
- Deterministic per-boot KASLR slide leak independent of the GPU reclaim, cross-checked against the
  frame.
- The leaked kernel base + pointers and the same stale-PTE primitive are a building block for further
  work (separate write path).

**Limits**

- **Physical-page read, not VA-selected arbitrary read.** Address selection requires a separate
  in-kernel ROP exfil, unconfirmed on console.
- **`.text` is execute-only (XOM).** Data reads of kernel text fault and panic; no kernel code dump or
  runtime gadget-verification from this read.
- **Probabilistic reclaim and heap freshness.** Hit rate was roughly one-third to one-half in our runs;
  many misses were `RECLAIMED_NONPTR`/zeroed pages. A good reclaim needs a fresh WebProcess heap
  (host-driven re-entry of the User's Guide; in-page `location.reload()` reuses the stale heap).
  `PF_ROUTE` allocations also groom the heap and improve hit rate.
- **Other allocators win the race.** Network/TLS buffers, file slabs, and other kernel traffic can take
  the freed pages instead of our thread stacks.
- **Cache incoherence.** The GPU view can be stale relative to CPU caches; the upper part of the frame
  reads stale and GPU writes there are unreliable. The lower frame region (`S..S+0x80`, plus
  `C = S-0x400`) is the reliable read/plant area.
- **Bounded leak.** Only four freed pages, one point in time, no pointer chasing without a separate
  VA-read primitive.
- **Firmware/offset-specific.** 14.00 WebKit offsets and 14.22-derived kernel RVAs; only 14.00 tested;
  14.22 -> 14.00 drift exists (e.g. the guard global moved `+0x3710`), so other RVAs need a same-boot
  oracle.
- **Operational cost.** Thread spray / memory pressure can fault or OOM WebProcess; repeated loads are
  needed; write experiments on the same primitive have hard-locked the console.
- **Not a jailbreak.** Kernel read is not privilege escalation; the write/root path is a separate,
  blocked problem.

---

## 8. Reproduce

1. Start from a WebKit entry giving a native syscall batch in the User's Guide `WebContent` process
   (the runs here used the Galberik Userland `CSSFontFace` UAF harness - see
   [`POCs/06-webkit-codeexec-14.00.md`](06-webkit-codeexec-14.00.md)). Serve the probe page over local
   DNS/HTTPS and collect beacons.
2. Execute one native syscall batch: the `PF_ROUTE` `RTM_GET` slide leak (§5), the stale-PTE setup/free
   (§1), the `thr_new` + blocking-`select` spray with sleep settle (§2), and the PM4 DMA readback (§3).
3. Classify results in the page/batch: scan `DST` for kernel-range qwords, extract `S`, `sleepqRA`, and
   `SP80`, compute the F12 slide, and compare the frame slide.
4. Success reports `KSTACK_RECLAIM_OK ... kernel read + KASLR CONFIRMED` and `F12=OK K=0x...` with
   `RECLAIM=CLEAN`. On a miss, reload via a fresh WebProcess (host/UI re-entry; not in-page reload) and
   retry.

Key implementation constants from the working probe:

- Victim mapping `P = 0x600100000`, 4 pages (`SZ = 0x4000`); readback `DST = 0x600010000`; command
  buffer `CMD = 0x600000000`; fill mapping `FILL = 0x600200000`.
- Protection flags: `PROT_RW = 0x1 | 0x2`, `GPU_R = 0x10`, `GPU_W = 0x20`.
- PM4 header: `pm4_type3_header(opcode 0x50, count 6)` + `dma_data_header() = 0x8c00c000`; indirect
  descriptor `0xc0023f00`; ioctl `0xc0108102`.
- Reclaim: `RECLAIM = 64`-`128` `thr_new` threads parked in blocking `select()`, with a `15`-`100 ms`
  `nanosleep` settle.
- F12 guard anchor for 14.00: `0xffffffff83b5fa20`; slide gate: `(K >> 32) == 0 && (K & 0xffff) ==
  0xc8f0`.
- Frame anchors: `S - 0xffffffff80e32b24`, `sleepqRA - 0xffffffff80e472c7`,
  `SP80 - 0xffffffff80e4710c` must all equal the slide.

---

## Related documents in this repo

- [`POCs/06-webkit-codeexec-14.00.md`](06-webkit-codeexec-14.00.md) - 14.00 WebKit code-execution path.
- [`POCs/05-kaslr-base-oracle.md`](05-kaslr-base-oracle.md) - per-boot kernel base/slide presence oracle.
- [`findings/kernel/af_route_leak_status.md`](../findings/kernel/af_route_leak_status.md) - AF_ROUTE
  `RTA_AUTHOR` over-read status and the issue #357 recipe.
- [`POCs/11-namedobj-heap-spray-primitive.md`](11-namedobj-heap-spray-primitive.md) - another
  on-console kernel-touching primitive and the repo's evidence-grade style.

---

*Disclosure note:* This is mostly **AI-derived research** and these notes are **AI-generated**. If anyone
has a problem with that, frankly, I don't give a fuck - I've got far more important things to do than a
jailbreak, so I'm letting the AI do most of the work.
