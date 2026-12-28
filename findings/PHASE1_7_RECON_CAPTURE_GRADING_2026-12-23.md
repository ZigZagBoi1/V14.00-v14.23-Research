# Phase 1-7 recon capture grading (offline)

Date: 2026-12-23. Offline only: no console runs, no payload transfer, no remote posts.
This grades the ledger's oldest 64 still-open `?` rows -- `details/INDEX.md` lines 12-75,
the 2026-10-15 bench session (phases 1-7: identity/layout, kernel objects, signals,
IPC/network, buffer I/O, heap/GPU boundary) -- from their committed captures, in the
merged-PR-#418 discipline. Head at writing: `fe59dd2b`.

Every one of the 64 original rows carried claim `-` / result `-`, so there was no ledger
overclaim to reconcile; the overclaim flags below are internal to the captures' own
labels. The 64 historical `?` rows are left byte-identical in place (append-only
convention); this batch appends 64 new graded rows, each with a unique
`<probe>-<clock>-grading-2026-12-23` name and a Recon: pointer to this doc.

## Method

Each capture was read in full (the 2.5 MB device-ioctl capture was analyzed
programmatically: section map, rv/first-mod/flag distributions, DONE-absence verified in
raw bytes; the seven text+binary hybrid captures were read via byte offsets). Verdicts
cite the capture's own lines (or byte offsets for hybrids). Every verdict was validated
against a per-row manifest (INDEX line number + capture path), and the decisive captures
(01 @184244, 12 @190720, 26b @195125, 26c @195234) were re-read directly during
assembly. Beacon semantics were grounded against the committed probe sources in
`probes/phase1_identity_layout/`, `probes/phase2_kernel_objects/`,
`probes/phase3_signals_codexec/`, `probes/phase4_ipc_network/`,
`probes/phase5_buffer_io/`, `probes/phase7_heap_exploitation/`.

Grade vocabulary: **M** = the committed raw capture itself backs the PROVES statements
(a full run, or a completed sub-sweep with its own beacons when the run later died --
scoping is stated in DOES NOT PROVE); **V** = the run died before its result beacon
(incomplete, NOT a dead end); **S**/**I**/**D** unused this batch (no reconstructed
captures, no static-only rows, no recorded dead ends).

## Summary

64 rows: 42 [M], 22 [V], 0 [S]/[I]/[D].

| Phase directory | Rows | M | V |
|---|---:|---:|---:|
| phase1_identity_layout | 15 | 10 | 5 |
| phase2_kernel_objects | 22 | 15 | 7 |
| phase3_signals_codexec | 12 | 3 | 9 |
| phase4_ipc_network | 9 | 9 | 0 |
| phase5_buffer_io | 2 | 2 | 0 |
| phase7_heap_exploitation | 4 | 3 | 1 |
| **total** | **64** | **42** | **22** |

## Notable measured outcomes

- **Identity baseline (01@184244):** the Lua loader exposes module bases
  (eboot 0x1a964000 / libc 0x1e3528000 / libkernel 0x80b8e4000), 223 loader globals, a
  34-entry registered syscall table, and a kernel table whose `kernel.addr` is EMPTY --
  the staged offset kit covers only FW 1.00-12.02 (verified in the 08 readback), so no
  14.10 kernel offsets existed on the bench date.
- **Syscall resolution (02@185021):** all 59 enumerated names resolve to loader-registered
  wrappers, 0 missing; the three safe calls enter the kernel (getpid=168, issetugid=0,
  thr_self tid=0). `AVAILABLE` means wrapper-registered (resolve binds
  `fcall(syscall.syscall_address, num)`), not kernel-verified.
- **vmmap (03@185027):** KERN_PROC_VMMAP works -- 309 VMAs, 41 executable regions, zero
  RWX VMAs in this process map, a 4.3 GB DEVICE mapping.
- **Kernel surface (04@185213):** umtx_op ops 0-26 callable (15/15 without ENOSYS/loader
  error); IPv6 HOPOPTS accepted at 4096 bytes with GET PKTOPTIONS returning 4096 bytes;
  `kern.version = r230171/releases/14.10 Sep 28 2026`; dmem0-2/gc/hid/ajm/camera device
  nodes open while klog/console/deci_tty6-7 are denied; mprotect-RWX denied; shm_open2 -1.
- **Sandbox file map (05@185219):** / = 8 entries, /dev = 79 nodes, savedata0 = the
  operator's own staged toolkit, /system /data /mnt /proc zero-entry via getdents;
  /.. mirrors / (no parent-escape listing).
- **IPV6_HOPLIMIT leak refuted (07@185335):** 8192-byte readback all zeros, zero
  pointer-like values -- a byte-verified negative closing the 8192B-length lead.
- **umtx stress vs controlled sweep (10 vs 12):** probe 10's ANALYSIS section claims
  (NWAKE INT_MAX integer overflow; robust oversized copyin overflow) do NOT survive
  probe 12's controlled same-day sweep: rv=-1 for every NWAKE count 0..0x7fffffff
  including the 0x20000000/0x20000001 boundary, flat 0.0000 s timing at 16M, robust
  sizes 0-65536 all ret=-1 with copyin-only/no-copyout. Read 10's FINDING 1/3 as
  inference, not measurement.
- **dmem0 (17@192017):** a kernel-high qword 0xffffffff2ec47fc0 at dmem0+0x18, stable
  across 3 read rounds; the capture's KASLR section is assumed-base arithmetic, not a
  slide measurement.
- **kqueue (20/21@193640):** functional map -- EVFILT_SIGNAL 31/31, EVFILT_USER 20/20,
  2000-knote churn with 500/500 clean reuse, nested kqueues, closed-with-pending survival;
  PID scan 1-500: 50 live / 420 dead-error.
- **sigaltstack (22/23 vs 25b):** registration accepts kernel-text/DMAP/PML4-range sp
  with no validation (12 tested values rv=0). 25b's direct measurement -- SIG_IGN+ONSTACK
  delivery leaves the user altstack at 0 modified dwords -- refutes 23's
  "SIGNAL FRAME WRITTEN" beacon (same boot, 8 minutes earlier).
- **W^X pair (26b/26c):** mprotect prot-escalation is blocked (RX/X/RWX all rv=-1) but a
  DIRECT RWX mmap succeeds (0x311628000, first byte 0xc3). "W^X enforced" holds only for
  mprotect on existing mappings, not for fresh mappings -- do not cite either capture alone.
- **Device ioctl sweep (14@191602):** 27,328 commands across 10 devices, every one
  erroring (rv=-1 on 8 devices; hid uniform 0x803b0004; camera uniform rv=22 including its
  "ACCEPTED"-labelled IOW(64) lines). The capture's LEAK/HITS flags are a detector
  artifact (they fire on raw cmd=0; first_mod values are the probe's own 0xdeadbeef
  sentinels). Run died at the /dev/rng header -- rng/urandom uncovered.
- **pid-350 phase-4 session (30b/30c/31/31b/31c):** fcntl map (F_SETFL returns rv=-1 yet
  the flag verifies applied; F_SETOWN/F_SETFD genuinely blocked), writev/readv to 1024
  iovs, SCM_RIGHTS refcounting 5/5, 23 accessible SOL_SOCKET option ids, PS5 options
  0x2000/0x10000/0x20000/0x40000/0x100000 behaving as 4-byte boolean flags, TCP_INFO 236
  bytes (its "POSSIBLE PTR" flags are an unvalidated heuristic), TCP_CONGESTION "newreno".
- **Phase 5/7 negatives:** SO_SETFIB/SO_USER_COOKIE rejected with get=0; MSG_DONTWAIT
  safe-stress 100/100 + 50/50 clean; dmem allocs rejected from the game process
  (4KB/64KB/2MB all rv=-1, pool stats error-shaped); 16KB CPU+GPU-RW mmaps verified
  CPU-side (0x310DF0000/4000/8000 R=Y W=Y).

## Capture-internal overclaim flags (kept as records, not graded as fact)

- 22's "*** KERNEL LEAK ***" line reads all-ones (0xffffffffffffffff) padding, not a pointer.
- 23's "SIGNAL FRAME WRITTEN TO ALTSTACK" is contradicted by its own uniform-marker dump
  and by 25b's direct 0-modified-dwords measurement.
- 10's ANALYSIS findings 1/3 are contradicted by 12's controlled sweep (see above).
- 14's LEAK/HITS counts are detector artifacts; its camera "ACCEPTED" lines carry rv=22.
- 31b's "POSSIBLE PTR" qwords are an unvalidated heuristic (tick/limit-shaped values).
- 08 is a readback of the operator's own staged Lua toolkit (offsets covering FW
  1.00-12.02 only) -- it documents the kit and the file-read path, not a kernel measurement.
- 06's "Priority targets" summary line and 09's "kernel handles it" tail are hardcoded
  script text; the measured parts are the counters around them.

## The 22 [V] rows

Every V is a failed first attempt, not a dead end: a Lua-loader maxsize rejection
(01@184155), banner-only sweep starts (02@184327/184857/184940), fragments from probe
revisions that are not the committed source (04@185036; 19a/19d/19e), a script-load
syntax error (11@190341; 21@193631; 40@225541 -- each superseded by a successful re-run
minutes later), AIO attempts dying before their first functional measurement (19f/19g),
the marker-prefixed raw-dump cutoff family (24/25/25b@part4/25c/26/26b/26d/26e), and the
kernel-altstack crash test stopping at its send marker (26f). None carries a verdict
line, so none is graded D.

## Caveats

- **Single-boot scope.** The captures span a handful of console sessions on 2026-10-15
  (pids rise monotonically within each session: 147->196 phase 1-2, 252-315 phase 2-3,
  322-360 phase 4-5). Every verdict is scoped to this bench and the tested ids only;
  nothing transfers to other boots or consoles by construction.
- **Wrapper-vs-kernel semantics.** `AVAILABLE` = loader wrapper registered;
  `OK`/`ACCEPTED` = pcall completed (no ENOSYS/loader error). Kernel-semantic acceptance
  is claimed only where a readback shows it (e.g. GET PKTOPTIONS 4096B).
- **Hybrid captures.** Seven captures (24, 25, 25c, 26, 26b, 26d, 26e) mix text with a
  raw binary region; their evidence cites byte offsets, not line numbers. The
  0x13371337-magic ~280-byte trailer appears only in runs that stopped without COMPLETE
  beacons (26e/29/41/41b-era); it is treated as a session artifact and excluded from
  evidence.
- **Phase 7 captures carry no fw/pid header**; their 14.10 association rests on the
  filename date and the sibling series.
- **Probe 40@225641's 14.10 label** likewise rests on the series; its dmem pool stats
  are error-shaped (all-Fs total) and must not be cited as real pool numbers.
- **Remaining backlog.** After this batch the ledger still carries 3,300 open `?` rows
  with committed captures (3,364 minus these 64), plus 76 zero-byte captures that can
  only ever grade V/D. This batch covers INDEX lines 12-75 only.

## Per-capture verdicts (64)

### idx 12 - probe 01 @ 184155 - V

- capture: `details/phase1_identity_layout/01_identity_20261015_184155.txt`
- phase: Phase 1 - identity/layout recon
- PROVES: Nothing — the identity probe never executed; the capture's sole line is the payload loader's rejection.
- DOES NOT PROVE: Any 14.10 identity fact; no beacon from probe 01 exists in this file.
- evidence: Sole line L1: 'error: lua code exceed maxsize (given 0x30312e3431202e00 maxsize 0x7d000)' — the loader rejected the payload before any probe code ran; nothing else in the file.
- notes: Run stops at the loader error: payload size cap 0x7d000 (512000 bytes); the 'given' value embeds ASCII '. 14.10' bytes, suggesting a malformed payload-header size field rather than a genuinely oversized script. Not a dead end — superseded 80 s later by the successful run (row 13, 01_identity_20261015_184244.txt). Original claim/result were '-', no mismatch.

### idx 13 - probe 01 @ 184244 - M

- capture: `details/phase1_identity_layout/01_identity_20261015_184244.txt`
- phase: Phase 1 - identity/layout recon
- PROVES: On this 14.10 boot the payload process (PID 147, PPID 53, uid/gid/euid/egid all 1) runs a Lua loader exposing eboot/libc/libkernel bases 0x1a964000/0x1e3528000/0x80b8e4000, 223 loader globals, 34 registered syscall-table entries, a 16-function memory API and PAGE_SIZE 16384, with the kernel table present but kernel.addr empty (no kernel exploit or offsets initialized).
- DOES NOT PROVE: Functional kernel read/write — kernel.addr has zero entries (the staged offset kit has no 14.10 offsets; see capture 08) and no kernel access is exercised here; other boots/consoles.
- evidence: 'PLATFORM: ps5' L5, 'FW_VERSION: 14.10' L6, 'PID: 147' L7, uid/gid lines L9-12; module bases L15-17; loader globals L20-242; registered syscalls L244-278; 'kernel table exists'/'kernel.read_dword: available'/'kernel.addr entries:' with zero entries following L281-283; 'PAGE_SIZE: 16384' L303; '=== IDENTITY PROBE DONE ===' L305.
- notes: Complete run (DONE beacon). kernel.addr exists but is EMPTY — consistent with the staged kernel_offset.lua covering only FW 1.00-12.02 (capture 08, group keys at ~L930-1445), so no 14.10 kernel offsets were initialized on the bench date. Same boot as the 18:43-18:56 probes (pids rise 147->168->175->196 across the session). Original claim/result '-', no mismatch.

### idx 14 - probe 02 @ 184327 - V

- capture: `details/phase1_identity_layout/02_syscall_sweep_20261015_184327.txt`
- phase: Phase 1 - identity/layout recon
- PROVES: Nothing measured — the capture contains only the probe banner and the sweep's start line; no syscall result follows.
- DOES NOT PROVE: Any syscall availability fact for 14.10; the sweep never reported a single id.
- evidence: L1-2 header + 'fw: 14.10'; L4 'sweeping syscalls 0-600...' is the last line — zero per-syscall results, no DONE beacon.
- notes: Run stops immediately after the start banner of a numeric 0-600 sweep. Output format does not match the committed probes/phase1_identity_layout/02_syscall_sweep.lua (which resolves a fixed 59-name list and prints 'resolve: OK'/'AVAILABLE'), so this is an earlier, uncommitted revision. Not a dead end — superseded by the 18:48-18:50 retries (rows 15-17), the last of which produced the complete sweep.

### idx 15 - probe 02 @ 184857 - V

- capture: `details/phase1_identity_layout/02_syscall_sweep_20261015_184857.txt`
- phase: Phase 1 - identity/layout recon
- PROVES: Nothing measured — banner only; the sweep never began in this run.
- DOES NOT PROVE: Any syscall fact; no resolve result, no sweep output, no DONE beacon.
- evidence: L1-2 '=== 14.10 RECON: SYSCALL SWEEP ===' / 'fw: 14.10' are the file's entire content (46 B, 3 lines incl. blank).
- notes: Thinnest capture of the batch: stops right after the fw banner, before the resolve stage. Format predates the committed script (no 'resolve:' line anywhere in the repo's probe source). Not a dead end — superseded 42 s later by 184940 and then by the complete 185021 run (row 17).

### idx 16 - probe 02 @ 184940 - V

- capture: `details/phase1_identity_layout/02_syscall_sweep_20261015_184940.txt`
- phase: Phase 1 - identity/layout recon
- PROVES: Nothing verifiable — the run's only substantive line is a single 'sc_aio_read: OK' printed by a script revision that is not committed, so the beacon's meaning (wrapper registered vs syscall actually called) cannot be pinned to source.
- DOES NOT PROVE: The syscall sweep's results — no AVAILABLE/MISSING table, no safe-call values, no DONE beacon ever appeared.
- evidence: L3 'resolve done', L5 '--- AIO ---', L6 'sc_aio_read: OK' is the last line — the run died after the first item of the AIO section.
- notes: Output format ('resolve done', per-subsystem AIO section) matches no committed probe source — the committed 02 script prints 'resolve: OK' and a name-table sweep — so this capture is from an earlier revision and its 'OK' semantics are unverifiable; the single measured datum (aio_read reported OK on 14.10 in this run) is recorded here so it is not lost, but it cannot carry an M. Run incomplete; superseded 41 s later by the complete 185021 sweep (row 17).

### idx 17 - probe 02 @ 185021 - M

- capture: `details/phase1_identity_layout/02_syscall_sweep_20261015_185021.txt`
- phase: Phase 1 - identity/layout recon
- PROVES: All 59 enumerated syscall names (sc_aio_read 454 through sc_pdkill 476) resolve to loader-registered callable wrappers on 14.10 with 0 missing, and the three safe calls actually enter the kernel returning getpid=168, issetugid=0, thr_self tid=0.
- DOES NOT PROVE: That the 56 never-called wrappers correspond to live kernel implementations (on PS5 resolve just binds fcall(syscall.syscall_address, num) per the dumped syscall.lua), any kqueue/kqueueex/kldnext behavior (the run died there), untested ids, or other boots.
- evidence: 'resolve: OK' L3; '--- AVAILABLE (59) ---' L5 with 59 names L6-64; '--- MISSING (0) ---' L66; SAFE CALL TESTS L68-71: 'getpid: 168', 'issetugid: 0', 'thr_self: tid=0'. File ends at L71 — no DONE beacon.
- notes: The sweep table itself is complete and matches the committed 02_syscall_sweep.lua format, so the core result is beacon-backed. The run died at the kqueue-family safe call that follows thr_self in the script: no kqueue/kqueueex/kqueuex/kldnext lines and no 'SYSCALL SWEEP DONE'; the committed 04 script's comment ('TEST 2: kqueue — skipped (crashes Lua loader)') identifies the kqueue family as the loader-crashing call. AVAILABLE means wrapper-registered, not kernel-verified. getpid 168 vs PID 147 (probe 01) = fresh process per probe on the same boot.

### idx 18 - probe 03 @ 185027 - M

- capture: `details/phase1_identity_layout/03_vmmap_layout_20261015_185027.txt`
- phase: Phase 1 - identity/layout recon
- PROVES: sysctl KERN_PROC_VMMAP works on 14.10 and returned this process's (pid 175) complete map — 309 VMAs over 44496 bytes with 41 executable regions and no VMA carrying RWX protection, plus a 4.3GB DEVICE mapping at 0x2006e0000-0x3106e0000 and two 16MB rw-DEFAULT regions at 0x880550000 and 0xf00144000.
- DOES NOT PROVE: The kernel's own address space or any other process; W^X on other boots/processes — the 'W^X enforced' label is the probe's inference from zero RWX VMAs in this one map, and the measured fact is that absence.
- evidence: 'pid: 175' L3, 'vmmap size: 44496' L4, 'actual: 44496 bytes' L5; VMA table L9-317; 'total VMAs: 309' L319; executable regions L322-362; 'no RWX regions (W^X enforced)' L364; '=== VMMAP PROBE DONE ===' L489.
- notes: Complete run (DONE beacon). Sony module regions carry GUARD-type guard pages; the parse loop breaks on a malformed entry (entry_sz 0 or >4096) but the full 44496 bytes were consumed into 309 entries, so no truncation is evident. Consistent with 04/06's mprotect RWX: -1 denials. Original claim/result '-', no mismatch. Same boot as pids 147/168 (this run pid 175).

### idx 19 - probe 04 @ 185036 - V

- capture: `details/phase1_identity_layout/04_kernel_surface_20261015_185036.txt`
- phase: Phase 1 - identity/layout recon
- PROVES: Nothing verifiable — one 'sc_aio_read (454): OK' line printed by a script revision that is not committed; the run died after the first item of its TEST 1.
- DOES NOT PROVE: The kernel attack surface map — no other test executed, no DONE beacon.
- evidence: L4 '--- TEST 1: aio subsystem ---', L5 'sc_aio_read (454): OK' is the file's last line.
- notes: The committed 04_kernel_surface.lua has umtx_op as TEST 1 and no 'aio subsystem' section — this capture is from an earlier revision whose 'OK' semantics (resolve vs call) cannot be verified against source. Single datum recorded: syscall 454 (aio_read) reported OK before the run stopped. Not a dead end — superseded within ~60 s by rows 20-22.

### idx 20 - probe 04 @ 185134 - M

- capture: `details/phase1_identity_layout/04_kernel_surface_20261015_185134.txt`
- phase: Phase 1 - identity/layout recon
- PROVES: umtx_op (557) ops 0,1,3,9,10,15,16,17,18,20,21,22,24,25,26 all complete without ENOSYS/loader error when invoked on a zeroed 256-byte scratch buffer on 14.10 — a complete 15/15 TEST 1 result.
- DOES NOT PROVE: Anything past TEST 1 — the run died at the '--- TEST 2: kqueue family ---' header (kqueue is the documented loader-crasher), so no IPv6/sysctl/device/mmap results and no DONE beacon.
- evidence: TEST 1 results L5-19: 'LOCK (0): OK' through 'ROBUST_LISTS (26): OK' (all 15 ops in the committed script's table); L21 '--- TEST 2: kqueue family ---' is the file's last line.
- notes: TEST 1 is complete and its format matches the committed 04 script exactly, so 'OK' = pcall-succeeded call of sc_umtx_op (the script comment notes the expected return is EINVAL — the ops are callable, not that they did useful work). The TEST 2 header exists only in an earlier script revision; the committed script skips TEST 2 with the comment 'crashes Lua loader'. Byte-identical to row 21's capture — the same probe re-run 19 s later with the same outcome.

### idx 21 - probe 04 @ 185153 - M

- capture: `details/phase1_identity_layout/04_kernel_surface_20261015_185153.txt`
- phase: Phase 1 - identity/layout recon
- PROVES: umtx_op (557) ops 0,1,3,9,10,15,16,17,18,20,21,22,24,25,26 all complete without ENOSYS/loader error when invoked on a zeroed 256-byte scratch buffer on 14.10 — a complete 15/15 TEST 1 result.
- DOES NOT PROVE: Anything past TEST 1 — the run died at the '--- TEST 2: kqueue family ---' header, so no IPv6/sysctl/device/mmap results and no DONE beacon.
- evidence: TEST 1 results L5-19: 'LOCK (0): OK' through 'ROBUST_LISTS (26): OK'; L21 '--- TEST 2: kqueue family ---' is the file's last line.
- notes: Content is byte-identical to row 20's capture (185134) — a re-run 19 s apart producing the same TEST-1-complete/TEST-2-crash outcome, which itself corroborates that TEST 2 (kqueue family) was the deterministic kill point; the committed script now skips it ('crashes Lua loader'). Same earlier-revision caveat as row 20.

### idx 22 - probe 04 @ 185213 - M

- capture: `details/phase1_identity_layout/04_kernel_surface_20261015_185213.txt`
- phase: Phase 1 - identity/layout recon
- PROVES: A measured 14.10 userland attack-surface map for this process: 15 umtx_op ops callable; IPv6 HOPOPTS/DSTOPTS/RTHDR/PKTOPTIONS/RECV* settable with HOPOPTS accepted up to 4096 bytes and GET PKTOPTIONS returning 4096 bytes; sysctl reporting FreeBSD 'r230171/releases/14.10 Sep 28 2026 02:18:33' on amd64 hw.model 100-000000189; device nodes dmem0-2/dipsw/gc/hid/ajm/notification0/camera openable while klog/console/deci_tty6/7 are denied; anon mmap working with mprotect-RWX denied; shm_open2 returning -1.
- DOES NOT PROVE: kqueue-family behavior (TEST 2 is skipped in the script that produced this capture), exploitability of the oversized-HOPOPTS acceptance, or anything beyond this single boot.
- evidence: TEST 1 umtx OKs L5-19; TEST 3 'IPv6 UDP socket: fd=22' L22, SETTABLE L23-29, 'HOPOPTS size=4096: ACCEPTED (!)' L30-32, 'GET IPV6_PKTOPTIONS: 4096 bytes returned' L33; TEST 4 'kern.version = r230171/releases/14.10 Sep 28 2026 02:18:33' L41; TEST 5 DENIED lines L53-54 (klog/console) and L64-65 (deci_tty6/7); TEST 6 'mprotect RWX: -1 (denied)' L69; TEST 7 'shm_open2: -1' L72; '=== KERNEL SURFACE DONE ===' L74.
- notes: Complete run matching the committed 04 script (which logs no TEST 2 header — kqueue skipped as the loader-crasher). hw.ncpu printed as raw control char 0x10 (=16) and hw.pagesize came back empty — the script's string extraction garbles int-typed sysctls; kern.proc.pathname(self) size=0. All device OPENs print fd=22 because each fd is closed before the next open. The '(!)' flags are operator emphasis; kernel-side semantic acceptance is shown only by the GET PKTOPTIONS 4096B readback.

### idx 23 - probe 05 @ 185219 - M

- capture: `details/phase1_identity_layout/05_file_recon_20261015_185219.txt`
- phase: Phase 1 - identity/layout recon
- PROVES: The sandbox filesystem visible to the payload process on 14.10 maps as: / holds 8 entries (system_tmp, DHanI5vJKq, dev, app0, savedata0, av_contents); /dev exposes 79 nodes (incl. dmem0-2, gc, hid, ajm, notification0-7, camera, deci_tty*, hmd*); /system, /data, /mnt, /proc and /system_ex yield zero entries via getdents; savedata0 contains the staged exploit kit (27 files incl. ps5-kexp.bin, elfldr.elf, kernel.lua, ropchain.lua); app0 is the host game (eboot.bin, root.pfs, 10 libSce*.prx); and directory reads of /.. return the same 8 entries as /.
- DOES NOT PROVE: The contents or true existence of the zero-entry paths — the probe's 'empty/inaccessible' cannot distinguish denied vs empty vs getdents-blocked — nor any file contents beyond listings (probe 08's scope), or other boots.
- evidence: '--- / (8 entries) ---' L4-12; '/dev (79 entries)' L14-94; '/system: empty/inaccessible' and siblings L95-105; '/savedata0 (27 entries)' L107-134; '/app0 (8 entries)' L136-144; '/app0/sce_module (13 entries)' L146-159; '/data' through '/system_ex/app' L161-175; sandbox check '/: 8 entries' and '/..: 8 entries' L193-194 with NPXS20001/user/home/pfsmnt at 0 entries L195-197; '=== FILE RECON DONE ===' L199.
- notes: Complete run. The '--- version files ---' section (L177) logged nothing — all 6 version-file paths (/system/common/lib/build_tag.txt, /system/common/lib/version.txt, /system/build_tag, /system/version, /system/sys/version, /savedata0/version.txt) were unreadable (open failed or zero-byte read). /.. mirroring / means no parent-escape listing. savedata0's content is the operator's own staged toolkit, not a Sony surface. Original claim/result '-', no mismatch.

### idx 24 - probe 06 @ 185224 - M

- capture: `details/phase1_identity_layout/06_bug_hunt_20261015_185224.txt`
- phase: Phase 1 - identity/layout recon
- PROVES: On 14.10 (pid 196) the enumerated surfaces behave as measured: aio_read on a pipe fd completes and aio_multi_wait(NULL)/aio_multi_cancel complete without loader error; 7 IPv6 options at sizes 4/256/4096 all complete via setsockopt with GET PKTINFO returning 20B, GET HOPLIMIT 8192B, GET AUTOFLOWLABEL 4B; MAP_SHARED|MAP_ANON and MAP_FIXED@0x10000 mappings succeed while mprotect-RWX is denied; no ioctl cmd 0-50 returns 0 on /dev/null, /dev/zero, /dev/urandom; 100 sequential pipe create/close cycles complete.
- DOES NOT PROVE: Any memory-corruption bug or leak — every result is a no-crash/no-error-path observation; kqueue/kevent behavior (HUNT 1 printed zero lines because the loader had no kqueue entry, so its block was skipped).
- evidence: HUNT 1 header L5 with no results; HUNT 2 'aio_read(pipe): accepted' L8, 'aio_multi_wait(NULL): OK' L9, 'aio_multi_cancel(pipe): OK' L10; HUNT 3 fd=24 L13, 21 ACCEPTED lines L14-34, 'GET IPV6_HOPLIMIT: returned 8192 bytes' L36; HUNT 4 'mprotect RWX: -1' L41, 'MAP_FIXED@0x10000: 0x10000' L42; HUNT 5 'no ioctls accepted' L45-47; HUNT 6 '100 pipes created (fd=0)' L51, 'max pipes before failure: 100' L52; '=== BUG HUNT DONE ===' L58.
- notes: Complete run (DONE beacon). The '=== BUG HUNT SUMMARY ===' block L54-56 ('Priority targets: aio_multi_*, kqueueex, IPv6 opts, umtx_op') is hardcoded script text printed unconditionally — not evidence-derived and not backed by HUNT 1's empty section. '100 pipes' are sequential create+close cycles (each closed before the next), not 100 concurrent fds. ACCEPTED = pcall-ok (no ENOSYS), not verified semantic acceptance. The 8192B HOPLIMIT GET anomaly is what probe 07 chased and found zeroed. fd=24 could be the raw-IPv6 (proto 255) first call or the UDP fallback — indistinguishable in the capture.

### idx 25 - probe 07 @ 185335 - M

- capture: `details/phase1_identity_layout/07_ipv6_leak_20261015_185335.txt`
- phase: Phase 1 - identity/layout recon
- PROVES: The suspected IPV6_HOPLIMIT info leak is refuted for the tested state: getsockopt(IPV6_HOPLIMIT) into a pre-zeroed 8192-byte buffer on a fresh IPv6 UDP socket (fd 226, with RECVHOPLIMIT=1 and HOPLIMIT=64 pre-set) leaves all 8192 bytes zero with zero pointer-like values, and the per-option size probe returns PKTINFO 20B, HOPLIMIT 8192B, PKTOPTIONS 8192B, NEXTHOP/HOPOPTS/DSTOPTS/RTHDR 0B, AUTOFLOWLABEL 4B.
- DOES NOT PROVE: Leak absence under groomed/heap-sprayed socket states or on other boots; the origin of the 8192B length is also not resolved (optlen was preset to 8192 and read back 8192, so kernel-reported vs untouched preset is indistinguishable — though the all-zero content is decisive either way).
- evidence: 'socket fd: 226' L3; 'getsockopt ret: OK' L4; 'returned length: 8192' L5; 'hoplimit value: 0' L6; 'total pointer-like values: 0' L10; hex dump L13-28 all-zero; qword dump L31-286 covering all 8192 bytes, every qword 0000000000000000; option-size table L289-296; '=== IPV6 LEAK DUMP DONE ===' L298.
- notes: Complete run closing the HOPLIMIT-8192B lead opened by probe 06: a byte-verified measured negative, no kernel pointers. The probe pre-zeroed the buffer, so the precise measured fact is 'the kernel wrote no nonzero bytes'. 'hoplimit value: 0' despite HOPLIMIT=64 being set shows the get did not return the set value. The pointer scan is the script's hi-dword classifier (KTEXT/DMAP/KHIGH/UMOD/HEAP) over the full 8192 bytes — 0 hits, consistent with the visible all-zero dump. Original claim/result '-', no mismatch.

### idx 26 - probe 08 @ 185427 - M

- capture: `details/phase1_identity_layout/08_read_offsets_20261015_185427.txt`
- phase: Phase 1 - identity/layout recon
- PROVES: The exploit kit's 7 staged files are present and readable via open/read syscalls from the payload process on this console, and the committed capture preserves their content as of the bench date: /savedata0/offsets.lua (32768 B logged), kernel_offset.lua (15754 B), kernel.lua (13531 B), main.lua (9161 B), ropchain.lua (18338 B), memory.lua (3229 B), syscall.lua (3031 B).
- DOES NOT PROVE: Any console-derived 14.10 kernel offset — the dumped kernel_offset.lua's ps5_kernel_offset_list covers only FW 1.00-12.02 (credited to hammer-83's ps5-jar-loader) with no 14.10 entry, so this is a readback of the toolkit's own offline-authored database, not an on-device kernel measurement; also nothing about kernel R/W functionality.
- evidence: Section headers with sizes: offsets.lua L4-5, kernel_offset.lua L920-921, kernel.lua L1455-1456, main.lua L1930-1931, ropchain.lua L2272-2273, memory.lua L2938-2939, syscall.lua L3070-3071; FW group keys '1.00'-'12.02' at L930-1445 (no 14.10 key); '=== OFFSET FILES DONE ===' L3168.
- notes: Complete run. offsets.lua logged exactly 32768 bytes — the probe's read cap — so that dump is truncated at 32KB (true size >=32768); reads also stop at the first NUL byte per chunk, so logged 'size' is content length, not necessarily file size. Value of the capture: documents which kit version was staged on the console at the bench date, confirms the file-read path works, and its FW 1.00-12.02-only offset coverage corroborates probe 01's empty kernel.addr. Interior verified structurally (all 7 headers, sizes, DONE) plus sampled segments; the body is verbatim Lua source of the toolkit's own files. Original claim/result '-', no mismatch.

### idx 27 - probe 09 @ 185645 - M

- capture: `details/phase2_kernel_objects/09_ipv6_stress_20261015_185645.txt`
- phase: Phase 2 - kernel objects
- PROVES: All five IPv6 stress patterns complete without crash on 14.10 with measured negatives: 200/200 HOPOPTS sets succeed in alloc/free churn; cross-option reads show 0 nonzero bytes with no 0xDEADBEEF marker and no kernel-pointer qwords (PKTINFO 20B, HOPLIMIT 8192B, PKTOPTIONS 8192B, all zero); 32 sockets' PKTINFO ifindex markers read back with no cross-socket leak and no UAF signs or kernel pointers after closing the upper 16 in reverse order; PKTOPTIONS after 50 A/B churn rounds has 0 nonzero bytes and no stale 0xAA/0xBB; RTHDR setsockopt at sizes 8 through 8184 completes without loader error at every size, with readback reporting 0 bytes each time.
- DOES NOT PROVE: A general dead end for the IPv6 surface — only these enumerated patterns on one socket set and one boot were tested; kernel-side semantic acceptance of the oversized RTHDR is unverified ('ACCEPTED' is pcall-ok and the 0-byte readback suggests the sets never took effect).
- evidence: STRESS 1 'socket fd: 226' L5, '200 alloc/free rounds: 200 set-ok, no crash = kernel handles it' L6; STRESS 2 'PKTINFO: 20B, 0 nonzero'/'HOPLIMIT: 8192B, 0 nonzero'/'PKTOPTIONS: 8192B, 0 nonzero' L9-11 with no MARKER_FOUND/KPTRS flags; STRESS 3 'created 32 sockets with PKTINFO' L14, 'no cross-socket leaks in PKTINFO' L15, 'no UAF signs after partial close' L17; STRESS 4 'PKTOPTIONS after churn: 8192B, 0 nonzero' L20 with no STALE_A/STALE_B; STRESS 5 ten 'ACCEPTED readback=0(!)' lines L23-32 (sizes 8,24,56,120,248,504,1016,2040,4088,8184); '=== IPV6 STRESS DONE ===' L34.
- notes: Complete run; consistent with probe 07's all-zero HOPLIMIT dump (same boot, fd 226 in both runs). Per the committed script the nonzero/pointer scans cover only the first 256 bytes of each readback (64 bytes for the partial-close check), so a leak deeper than that window would not have been counted — 07's full 8192-byte dump is the deeper check. 'no crash' is corroborated by the probe surviving to the DONE beacon. The 'kernel handles it' tail on L6 is hardcoded text; the measured parts are 200 set-ok and survival. Original claim/result '-', no mismatch.

### idx 28 - probe 10 @ 190047 - M

- capture: `details/phase2_kernel_objects/10_umtx_stress_20261015_190047.txt`
- phase: Phase 2 - kernel objects
- PROVES: On 14.10 (pid 196) the full umtx stress battery runs to its DONE beacon (L46) with measured counters: SHM create/lookup/destroy 100 rounds all-100 with create_fail=0 (L7), 200/200 rapid SHM creates without destroy (L10), double-destroy then lookup-after-double-destroy succeeding (L13-15), robust-list register accepted per probe labels including oversized 4096 and zero-size (L18-21), 500/500 wait/wake with 0 timeouts (L24), mutex trylock/unlock and double-unlock OK (L27-29), 200/200 lock/unlock rounds (L32), 100/100 SEM2_WAKE (L35), nwake labelled OK at counts 4/1000/0/INT_MAX (L38-41) and 100/100 CV signal+broadcast (L44).
- DOES NOT PROVE: Does not prove the ANALYSIS section's exploitability claims (L49-56: NWAKE INT_MAX 'kernel reads count*8 bytes, potential integer overflow'; SHM double-destroy as 'exact CVE-2024-43102 pattern'; robust oversized as 'potential copyin overflow / info leak'; mutex double-unlock 'exploitable under contention') — those are capture inference, and the controlled follow-up 12_nwake_robust_20261015_190720 returns rv=-1 for every NWAKE count 0..0x7fffffff with 0.0000s timing at count=16M and ret=-1 for every robust size 0..65536 with no copyout, contradicting the accepted/leak readings.
- evidence: L7 create=100 lookup=100 alive=100 destroy=100 create_fail=0; L13-15 destroy 2: OK / lookup after dd: OK(!); L19 oversized robust: ACCEPTED(!); L29 double unlock: OK(!); L38-41 nwake 4/1000/0/INT_MAX OK; L44 signal=100 broadcast=100; L46 === UMTX STRESS DONE ===; L49-56 ANALYSIS findings (inference only).
- notes: Original row (line 28) claim/result are '-' so no ledger overclaim; the overclaim risk is capture-internal: OK(!)/ACCEPTED(!) labels print no rv, and probe 12's same-day controlled sweep (rv=-1 uniformly, flat timing, zero copyout) shows FINDING 1 and FINDING 3 do not survive as stated. pid 196 is the same console process as probes 11-13 and 14.

### idx 29 - probe 11 @ 190341 - V

- capture: `details/phase2_kernel_objects/11_umtx_race_20261015_190341.txt`
- phase: Phase 2 - kernel objects
- PROVES: Nothing on-device — the file is a single Lua load-error line ('error loading script: ...:102: '=' expected near 'strategy_b'', L1); the probe script never ran, so no kernel or umtx behavior was measured.
- DOES NOT PROVE: Does not prove anything about UMTX_OP_SHM races on 14.10, and it is not a dead end for the probe idea — it is a script syntax error, fixed and re-run 96 seconds later as 11_umtx_race_20261015_190437.txt (graded M).
- evidence: L1 is the file's only line: error loading script: [string "-- 14.10 Recon Probe 11: UMTX_OP_SHM race condition trigger..."]:102: '=' expected near 'strategy_b'; no header, no pid line, no beacons of any kind.
- notes: Died at script load before any beacon — the V case of 'only an error line'. Too thin to grade anything else; no pid/session identifier exists in the capture.

### idx 30 - probe 11 @ 190437 - M

- capture: `details/phase2_kernel_objects/11_umtx_race_20261015_190437.txt`
- phase: Phase 2 - kernel objects
- PROVES: On 14.10 (pid 196) rfork returns -1 from this environment (L7-8) and the single-threaded SHM battery completes to its DONE beacon with measured counters — create-destroy-create-lookup 200/200, destroy-diff-same-addr 100/100, burst create/LIFO destroy 500/500, interleave k1/k2 lookup 0/300 (L11-14) — with the process surviving destruction of an SHM registered under a robust list (L17-19; DONE L21, pid final L22).
- DOES NOT PROVE: Does not prove any race or UAF: rfork failed so no true concurrency was ever created, and the 0/300 interleave k1/k2 lookup failures are raw counters with no mechanism identified in the capture.
- evidence: L7-8 rfork returned: -1 / rfork error code: -1; L11-14 strategy-B counters (200/200, 100/100, 500/500, 0/300); L17 register robust -> SHM: OK; L18-19 destroyed SHM under robust list / still alive: pid=196; L21 === UMTX RACE DONE ===; L22 pid final: 196.
- notes: The counters flip in the 19:04 re-run (190449: 0/200 and 0/100), so neither run alone establishes stable SHM lookup behavior; original row claim '-' means nothing downstream cited this as reproducible.

### idx 31 - probe 11 @ 190449 - M

- capture: `details/phase2_kernel_objects/11_umtx_race_20261015_190449.txt`
- phase: Phase 2 - kernel objects
- PROVES: On 14.10 (pid 196) the same single-threaded SHM battery re-run two minutes later completes to its DONE beacon but measures create-destroy-create-lookup 0/200 and destroy-diff-same-addr 0/100, while burst create/LIFO destroy still hits 500/500 and interleave k1/k2 lookup stays 0/300 (L11-14), with the process again surviving SHM destruction under a robust list (L17-19; DONE L21, pid final L22).
- DOES NOT PROVE: Does not prove a race, UAF, or stable SHM semantics — the 0/200 and 0/100 counters contradict the 190437 run's 200/200 and 100/100 two minutes earlier, and the capture offers no explanation for the flip.
- evidence: L7-8 rfork returned: -1; L11 create-destroy-create-lookup: 0/200; L12 destroy diff value same addr: 0/100; L13 burst: 500/500; L14 interleave: 0/300; L17-19 robust->SHM OK / destroyed / still alive; L21 === UMTX RACE DONE ===; L22 pid final: 196.
- notes: The run-to-run counter flip vs 190437 (same pid 196) is the notable measured fact; any downstream citation of 'SHM lookup 200/200' from the 190437 run must not be read as reproducible, and neither run identifies the mechanism.

### idx 32 - probe 11 @ 190539 - M

- capture: `details/phase2_kernel_objects/11_race2_20261015_190539.txt`
- phase: Phase 2 - kernel objects
- PROVES: Two sequential racer passes complete on-device with measured counters — racer A create_ok=1000/destroy_ok=1000 (L5-6) and racer B destroy_ok=5000/destroy_fail=0 (L16-17) — each ending in its own DONE and 'status: done' beacons (L8/L10, L19/L21) with pid 196 alive throughout (L3, L7, L14, L18).
- DOES NOT PROVE: Does not prove a concurrent race or any UAF: both racer sections report the same pid 196 (L3, L14), i.e. one process with no fork (probe 11's rfork returned -1), and no anomaly or crash beacon appears anywhere in the file.
- evidence: L5-6 create_ok: 1000 / destroy_ok: 1000; L8 === RACER A DONE ===; L10 status: done; L16-17 destroy_ok: 5000 / destroy_fail: 0; L19 === RACER B DONE ===; L21 status: done; L3/L14 pid: 196; L7/L18 pid after: 196.
- notes: 'Racer A/B' naming suggests concurrency the bytes do not show (same pid, no successful fork, no rfork attempt logged here); treat as sequential SHM churn counters only. No overall ANALYSIS or final-DONE summary section, but each pass carries its own DONE + status beacons.

### idx 33 - probe 12 @ 190720 - M

- capture: `details/phase2_kernel_objects/12_nwake_robust_20261015_190720.txt`
- phase: Phase 2 - kernel objects
- PROVES: On 14.10 (pid 196) this controlled NWAKE/ROBUST deep-dive runs to its DONE beacon (L88-89) and maps, in this probe's setup: NWAKE_PRIVATE returned rv=-1 for every tested count 0x00000000 through 0x7fffffff including the 0x20000000/0x20000001 overflow boundary and an unmapped array (L7-32), with 0.0000s measured for both count=256 and count=0x01000000 (L35-36); ROBUST_LISTS registration returned ret=-1 for every size 0-65536 (L40-59) with 'no modifications beyond struct (copyin only, no copyout)' (L62) and alive=true at every size (L70-78); crafted NWAKE arrays containing NULL, addr=4, 0x7FFFFFFFFFFF and a kernel-text address all left the process alive (L81-85).
- DOES NOT PROVE: Does not prove the L86 claim '*** kernel processes array past bad addresses! ***' — no beacon distinguishes that from an early error return, since every rv in the count sweep is -1; and it does not establish why every count/size returns -1 in this setup, which cuts against probe 10's FINDING 1/3 (NWAKE INT_MAX 'accepted, reads count*8 bytes'; robust oversized 'ACCEPTED, copyin overflow').
- evidence: L7-24 count=0x00000000..0x7fffffff all ': -1'; L27-28 unmapped array -1; L31-32 boundary counts -1; L35-36 timing 0.0000 sec for 256 and 16M; L40-59 size=0..65536 all 'OK (ret=-1)'; L62 no-modifications line; L70-78 alive=true; L81-85 crafted-array OKs; L88 === NWAKE + ROBUST DEEP DIVE DONE ===; L89 pid final: 196.
- notes: This capture is the corrective to 10_umtx_stress' ANALYSIS: uniform rv=-1, flat 0.0000s timing even at count=16M, and zero copyout leave no measured integer-overflow or leak; the first-24-bytes dump (L64-67) shows only the probe's own registered values. pid 196, same console process as probes 10-11 and 13.

### idx 34 - probe 13 @ 190841 - M

- capture: `details/phase2_kernel_objects/13_nwake_oracle_20261015_190841.txt`
- phase: Phase 2 - kernel objects
- PROVES: On 14.10 (pid 196) the wake-based address-oracle attempt ran to its DONE beacon (L74-75) and produced no signal: every tested address class — valid userspace, kernel text, DMAP base/+4/8/16/32GB, NULL, addr=1, unmapped high — returned rv=-1 (L58-72), and timing medians cluster at ~66-69us for all classes (L6-17, L39-55).
- DOES NOT PROVE: Does not prove any kernel address is mapped, any KASLR slide, or a usable timing/return-value oracle — the 'fastest (possibly mapped)' vs 'slowest (possibly unmapped)' split (67756 ns at 0xffffffff8a200000, L21, vs 74893 ns at 0xffffffff83e00000, L32) is a ~10% spread inside the run's own noise, where the baseline already shows unmapped (med 67596 ns) faster than valid userspace (med 68238 ns) (L6-9).
- evidence: L6-9 baseline medians (userspace 68238 / kernel text 68478 / unmapped 67596 / NULL 67757 ns); L12-17 single-addr oracle medians 65832-69441 ns; L20-36 KASLR scan with 'possibly mapped/unmapped' hedges; L39-55 DMAP scan ~68us everywhere; L58-72 rv=-1 for all 15 categories; L74 === NWAKE ORACLE DONE ===; L75 pid final: 196.
- notes: Honest negative: the oracle idea is refuted for this syscall on this boot — rv=-1 for mapped-looking and unmapped alike, and timing does not separate them; the 'possibly mapped/unmapped' labels are the capture's own hedge, not beacons. pid 196, same session as probes 10-12.

### idx 35 - probe 14 @ 191602 - M

- capture: `details/phase2_kernel_objects/14_device_ioctl_20261015_191602.txt`
- phase: Phase 2 - kernel objects
- PROVES: On 14.10 (pid 196) 12 named /dev nodes open with fds 226-237 (L6-18, 'opened 12/14') and the per-device ioctl sweep measured 27,328 commands across the 10 swept devices (dmem0/dmem1/dmem2/gc/hid/ajm/camera/dce/dipsw/notification0; 2,704 per device, 2,992 on camera), every one erroring: rv=-1 for all commands on the 8 non-camera/hid devices, rv=0x803b0004 (= -2143617020) for all 2,592 hid group commands plus 45/48 high-bit commands (first at L21224; its 64 raw cmds 0-63 rv=-1), and rv=22 for all 2,880 camera group commands including the 288 'ACCEPTED' IOW(64) ones (first at L31824/L31842).
- DOES NOT PROVE: Does not prove any kernel info leak — the 'LEAK:32qw' flag fires on all ~27k commands including definitely-invalid raw cmd=0 (L5209), and its 'first_mod@+0' values are only the probe's own sentinel fills (0xdeadbeefdeadc000 x21,312; 0xdeadbeef00000000 x576; 0x0 x4,032, varying only with the probe's sz in hid/camera), so the LEAK/HITS labels are a detector artifact; and it does not cover /dev/rng (section header at L53310 with zero results) or /dev/urandom (never started) — the run died mid-sweep with no DONE/pid-final beacon, and the 2 of 14 failed opens are unnamed.
- evidence: L18 opened 12/14; device sections at L22/L5322/L10622/L15922/L21222/L26522/L31822/L37410/L42710/L48010 with HITS: 5184 (camera 5472 at L31823); L21224 first hid rv=-2143617020 line; L31824 first camera rv=22 line; L31842 first 'IOW(64) rv=22 ACCEPTED'; L5209 'raw cmd=0 (0x0) rv=-1 LEAK:32qw'; L53310 '== /dev/rng (fd=236) ==' is the file's last line; DONE/pid-final absent from all 53,310 lines (verified programmatically, rv distribution {-1: 21766, 22: 2925, -2143617020: 2637}).
- notes: 2.5MB/53,310-line capture analyzed programmatically (section map, rv/first_mod/LEAK distributions), never dumped. Camera lines labelled OK/ACCEPTED contradict their own rv=22; 'HITS' equals the artifact-flag count, not real hits; hid's 0x803b0004 is a real, distinct per-device error return. Same pid 196 process as probes 10-13. Run incomplete: died at the rng header; rng/urandom and the 2 unnamed failed opens are unmapped.

### idx 36 - probe 15 @ 191724 - M

- capture: `details/phase2_kernel_objects/15_dmem_deep_20261015_191724.txt`
- phase: Phase 2 - kernel objects
- PROVES: On 14.10 (pid 203) every tested device ioctl returns rv=-1 — dipsw IOR('S','D','d','s', nums 0-31, sz=4) at L16-143, gc IOR('G','g', 0-15, sz=256) at L147-178, dce IOR('D','d','E', 0-15, sz=64) at L185-232, notification0 IOR('N', 0-15, sz=256) at L237-252, and 12 guessed PS5 direct-memory ioctls at L255-266 — while read() fails on dipsw (L15), gc (L146) and notification0 (L236), and both dmem0 and gc mmap successfully (dmem0 at 0x3115a8000 readable showing 0x80000000c0012800/c000120080000000 at L11-12; gc first qword 0xffffffffffffffff at L181-182); DONE L268, pid final 203.
- DOES NOT PROVE: Does not prove the swept devices are ioctl-free — only these magic/number/size combinations were tried; the announced 'raw sequential scan 0-255' on dmem0 (L8) has no result lines in the capture (its body is absent between L8 and L10), and the dipsw read() error string is truncated mid-script-name (L15), leaving dipsw read semantics unresolved.
- evidence: L4 device fd map (dmem0=22 gc=23 dce=24 ajm=25 hid=26 dipsw=27); L8 raw-scan header with no body; L11-12 dmem0 mmap SUCCESS + data; L15 truncated 'read() failed:'; L16-143 all rv=-1; L146 read(): FAIL; L181-182 gc mmap SUCCESS + 0xffffffffffffffff; L236 read(): FAIL; L255-266 named guesses all rv=-1; L268 === DEVICE DEEP DIVE DONE ===; L269 pid final: 203.
- notes: Full DONE + pid-final run; pid 203 is a new process vs 196 in probes 10-14. The absent raw-scan body is a thin-section caveat: the 0-255 sequential scan this probe announces is not evidenced in the committed bytes and must not be cited.

### idx 37 - probe 17 @ 192017 - M

- capture: `details/phase2_kernel_objects/17_dmem_kptr_20261015_192017.txt`
- phase: Phase 2 - kernel objects
- PROVES: On 14.10 (pid 210) the dmem0 mapping (mapped at 0x311000000, L7) contains a kernel-high value 0xffffffff2ec47fc0 at +0x18 that is stable across 3 read rounds (L11, L241-243), plus four more [KHIGH]-tagged qwords (+0x318, +0x330, +0x378, +0x3f0 at L49/L52/L61/L76), with 228 nonzero qwords and 'kernel pointers: 5' at offset 0 (L237-238) and a 0-256KB fine scan finding kptr_samples=0 at all four scanned offsets (L268-271); DONE L286, pid final 210.
- DOES NOT PROVE: Does not prove the +0x18 value is a live kernel text/heap pointer or any KASLR slide — the KASLR section (L274-284) is arithmetic on three assumed kernel bases, the line labelled 'kernel pointers: +0050: 0xffffffffffffffff' at the 0x10000 dump (L247) is all-ones rather than a pointer, and the fine scan's kptr_samples=0 conflicts with PART 1's 'kernel pointers: 5', so the kernel-shaped-value count is heuristic-dependent.
- evidence: L11 +0018: ffffffff2ec47fc0 [KHIGH]; L49/L52/L61/L76 further [KHIGH] qwords; L237-238 nonzero qwords: 228 / kernel pointers: 5; L241-243 three identical stability rounds; L247 all-ones value labelled kernel pointer; L268-271 kptr_samples=0 at off 0x0/0xc000/0x10000/0x14000; L274-284 assumed-base slide arithmetic; L286 === DMEM KPTR DUMP DONE ===; L287 pid final: 210.
- notes: The stable 0xffffffff2ec47fc0 is a genuine leak-candidate measurement and the citable fact; everything past PART 1's dump (slide values, kernel-pointer labels) is capture inference. pid 210 = same session as probe 18. Downstream citations should reference the stable qword, not the slide arithmetic or the 5-pointer count.

### idx 38 - probe 18 @ 192222 - M

- capture: `details/phase2_kernel_objects/18_dmem_phys_20261015_192222.txt`
- phase: Phase 2 - kernel objects
- PROVES: On 14.10 (pid 210) the dmem0 GPU tables yield probe-extracted physical-looking addresses — off=0x10000 gives 1963 nonzero qwords/210 new addresses and off=0x14000 gives 1356/311, 'total unique physical addresses found: 311' (L7-10, list L11-71) — and 3 of the 6 planned page-aligned physical-offset mmaps succeeded reading zero nonzero qwords: phys 0x2c0000, 0x10000000 and 0x100000000 all 'MAPPED nz=0' (L74-77).
- DOES NOT PROVE: Does not prove the remaining 3 of 6 planned mmaps, any completed scan, or anything about the trailing 279 bytes of raw binary (file offsets ~2659-2938) — the run died before its DONE beacon (no 'DMEM PHYS ADDR SCAN DONE', no pid-final, verified in raw bytes), and 'physical address' identity is the probe's parsing of GPU-table qwords, not independently verified.
- evidence: L7-8 per-offset nonzero/addr counts; L10 'total unique physical addresses found: 311'; L11-71 address list with source offsets; L74 'testing 6 page-aligned addresses...'; L75-77 three 'MAPPED nz=0' lines; printable ASCII ends at byte 2659 immediately after the third MAPPED line, followed by 279 bytes of raw binary; DONE absent.
- notes: Incomplete run graded M only for the completed PART 1 total (311) and the three recorded mmaps, per the #418 practice of scoping M to reached beacons; the binary tail is committed raw bytes, uninterpreted (possibly a raw memory dump from the 4th mmap or console corruption). pid 210 matches probe 17 (same session).

### idx 39 - probe 19 @ 192707 - V

- capture: `details/phase2_kernel_objects/19_aio_stress_20261015_192707.txt`
- phase: Phase 2 - kernel objects
- PROVES: Nothing about AIO — the file contains only the header (pid 217) and setup beacons (20/20 pipe pairs created, 64 bytes written into each, L6-7) and stops at the '--- PART 2: basic aio_read ---' header (L9) with no aio_read result, no DONE and no pid-final.
- DOES NOT PROVE: Does not prove any aio_read behavior, a crash, or a dead end — the run died before its first AIO measurement; per ledger rule V marks an incomplete run, not a negative result.
- evidence: L6 'created 20/20 pipe pairs'; L7 'wrote 64 bytes into each pipe'; L9 '--- PART 2: basic aio_read ---' is the last line; DONE/pid-final absent from the raw bytes (verified).
- notes: Stops exactly at the PART 2 header, 171 bytes total. The pid sequence (217 here, then 224/231/238/245 for 19b-19e) shows each AIO retry ran in a fresh process, consistent with earlier runs dying.

### idx 40 - probe 19b @ 192814 - M

- capture: `details/phase2_kernel_objects/19b_aio_safe_20261015_192814.txt`
- phase: Phase 2 - kernel objects
- PROVES: On 14.10 (pid 224) all 13 tested AIO syscall ids resolve as available per the probe's OK labels — 255 aio_read, 256 aio_write, 314 aio_return, 315 aio_error, 316 aio_cancel, 317 aio_error_alt, 321 aio_waitcomplete, 341 aio_suspend, 359 aio_waitcomplete2, 587/588/589/590 aio_multi_wait/cancel/delete/poll (L6-18).
- DOES NOT PROVE: Does not prove functional AIO operation — the pipe+aiocb layout test stops at 'trying layout A (FreeBSD standard)...' (L23) after pipe rfd=0/wfd=0 and write: -1 (L21-22), with no result beacon, no DONE and no pid-final; and the capture prints no raw rv per syscall, so the 'OK' criterion (not-ENOSYS vs something weaker) is unstated.
- evidence: L6-18 thirteen 'NNN name  OK' resolution lines (255 through 590); L21 'pipe: rfd=0 wfd=0'; L22 'write: -1'; L23 'trying layout A (FreeBSD standard)...' is the last line; DONE absent (verified in raw bytes).
- notes: M scoped to the completed PART 1 syscall-presence sweep (recon-sweep rule); PART 2 onward never completed. The rfd=0/wfd=0 pipe oddity is what 19c then diagnosed. Untested AIO ids and other boots/sessions are not covered by this capture.

### idx 41 - probe 19c @ 192919 - M

- capture: `details/phase2_kernel_objects/19c_aio_pipes_20261015_192919.txt`
- phase: Phase 2 - kernel objects
- PROVES: On 14.10 (pid 231) the three tested IPC-creation methods were measured: pipe() returned rv=22 leaving the supplied buffer untouched (ptr[0]=65535 ptr[1]=65535, L6-8); socketpair(AF_UNIX, SOCK_STREAM) succeeded rv=0 with fd[0]=22 fd[1]=24 (L11-12); /dev/null opened fd=25 (L15); and a 32-byte write on the socketpair returned rv=32 (L18-19).
- DOES NOT PROVE: Does not prove any aio_read behavior — the file stops at 'submitting aio_read...' (L20) with no submission result, no DONE and no pid-final; and the capture's own text hedges whether pipe's rv=22 is an error (EINVAL) or the read fd (L7-8), so pipe() semantics stay unresolved.
- evidence: L6 'pipe(ptr): rv=22 ptr[0]=65535 ptr[1]=65535'; L7-8 probe hedges 'rv=22 might be rfd' / 'wfd lost'; L11-12 'socketpair: rv=0 fd[0]=22 fd[1]=24' / 'socketpair works!'; L15 '/dev/null fd=25'; L18-19 'using socketpair fds' / 'write 32 bytes: rv=32'; L20 'submitting aio_read...' is the last line; DONE absent.
- notes: M scoped to the completed PART 1 pipe-creation sweep; the socketpair finding is load-bearing (later runs 19d/19e use socketpair 22/23). The pipe() non-conformance echoes 19b's rfd=0/wfd=0 and is a real 14.10 environment fact, but its interpretation (error code vs fd) is left open by the capture itself.

### idx 42 - probe 19d @ 193005 - V

- capture: `details/phase2_kernel_objects/19d_aio_minimal_20261015_193005.txt`
- phase: Phase 2 - kernel objects
- PROVES: Nothing about aio_cancel — the file contains only setup beacons (socketpair 22,23 and 32 bytes written, L4-5) and stops at the '--- PART 1: aio_cancel(fd, NULL) ---' header (L7) with zero aio measurements, no DONE and no pid-final.
- DOES NOT PROVE: Does not prove aio_cancel semantics, a crash, or a dead end — the run died before its first measurement; V marks incomplete, not negative.
- evidence: L4 'socketpair: 22, 23'; L5 'wrote 32 bytes'; L7 '--- PART 1: aio_cancel(fd, NULL) ---' is the last line; DONE/pid-final absent from the raw bytes (verified).
- notes: Stops exactly at the PART 1 header, 124 bytes total, pid 238. Fourth consecutive AIO attempt (19a, 19b PART 2, 19c PART 2, 19d) to die before producing a functional AIO result.

### idx 43 - probe 19e @ 193047 - V

- capture: `details/phase2_kernel_objects/19e_aio_nocrash_20261015_193047.txt`
- phase: Phase 2 - kernel objects
- PROVES: Only a single ambiguous measurement — aio_error on a zeroed aiocb returned rv=-1 (L8), with the process alive at that print — before the file stops; the planned aio_error/aio_return sequence never completed (no DONE, no ALIVE beacon, no pid-final).
- DOES NOT PROVE: Does not prove aio_error semantics or the probe's implied no-crash verdict: rv=-1 without errno cannot distinguish an aio-style rejection from a harness-level failure, and aliveness after the single call is not beaconed anywhere.
- evidence: L4 'socketpair: 22, 23'; L5 'wrote 32 bytes'; L7 '--- PART 1: aio_error / aio_return (single ptr) ---'; L8 'aio_error(zeroed_aiocb): rv=-1' is the last line; DONE/pid-final absent from the raw bytes (verified).
- notes: One result line then death — graded V rather than M because a lone rv=-1 with no completion beacon and no errno is too thin to map syscall 315's behavior (do-not-inflate rule); the measurement itself is preserved here. Fifth consecutive incomplete AIO run (pid 245); no capture in this slice ever shows a completed functional AIO test.

### idx 44 - probe 19f @ 193137 - V

- capture: `details/phase2_kernel_objects/19f_aio_read_only_20261015_193137.txt`
- phase: Phase 2 - kernel objects
- PROVES: The probe launched on fw 14.10 (pid 252), created a socketpair (fds 22/23) and wrote 32 bytes to it before announcing its first test.
- DOES NOT PROVE: Any aio_read behavior on 14.10 — the file ends at the PART 1 header with no rv, no result beacon and no DONE banner.
- evidence: L1-3 header/fw/pid; L4 'socketpair: 22, 23'; L5 'wrote 32 bytes'; L7 '--- PART 1: aio_read ---' is the last line of this 7-line, 114-byte file.
- notes: Thinnest capture in the slice: the run died before its first result beacon, so this is incomplete, not a dead end. INDEX claim/result columns are '-', nothing to reconcile. Bench session 2026-10-15 19:31, pid 252.

### idx 45 - probe 19g @ 193320 - V

- capture: `details/phase2_kernel_objects/19g_aio_debug_20261015_193320.txt`
- phase: Phase 2 - kernel objects
- PROVES: One measured syscall result on 14.10 (pid 259): the aio_error baseline call returned rv=-1.
- DOES NOT PROVE: The alternate aio_read numbers or any aio behavior beyond that single baseline call — the file stops at the PART 2 header with no Part-2 values and no DONE banner.
- evidence: L6 'aio_error: rv=-1'; L8 '--- PART 2: alternate aio_read numbers ---' is the last line of this 8-line, 149-byte file.
- notes: Single data point only; run incomplete. INDEX claim/result '-'. Bench session 19:33, pid 259.

### idx 46 - probe 20 @ 193513 - M

- capture: `details/phase2_kernel_objects/20_kqueue_stress_20261015_193513.txt`
- phase: Phase 2 - kernel objects
- PROVES: A complete, crash-free kqueue stress run on 14.10 (pid 266, DONE banner + final pid): kqueue fd=22; 10 socketpair READ kevents registered rv=0 and polled 3 events with data=8 and udata 1-3 preserved; closing a registered fd drops it from polls and re-registering the closed fd errors rv=1; 200-round register/delete churn ok=200 err=0; the same fd on 5 kqueues fires 1 event each and 0 after target close; closing a kqueue with 8 pending events left the process alive; EVFILT_PROC on self and pid 1 (NOTE_FORK) registered rv=0; EVFILT_TIMER 50/50 registered, 9 fired, 50 deleted.
- DOES NOT PROVE: Any exploitation-relevant kqueue behavior — no crash, UAF or stale-knote disclosure was observed; EVFILT_PROC rv=0 is registration only (no fork event delivery shown); coverage is this boot and these tested filters (READ on socketpairs, PROC registration, TIMER) only.
- evidence: L6 'kqueue: fd=22'; L14 'kevent register 10 READ filters: rv=0'; L17-20 event[0..2] fd=23/25/27 filter=0xffff data=8; L24-27 'after close: 2 events' + 're-register closed fd: rv=1'; L30 '200 rounds: ok=200 err=0'; L33-49 five-kqueue registers OK, 1 event each, 0 after close; L52-53 'closed kqueue with 8 pending events / alive: true'; L56-57 EVFILT_PROC rv=0 x2; L60-62 timers 50/50, 9 events, deleted 50; L64-65 '=== KQUEUE STRESS DONE ===' + 'pid final: 266'.
- notes: Despite the 'stress' framing, all beacons are functional: this maps ordinary kqueue/kevent behavior on 14.10 for one bench session, nothing crash-adjacent. INDEX claim/result '-'. 19:35, pid 266.

### idx 47 - probe 21 @ 193631 - V

- capture: `details/phase2_kernel_objects/21_kqueue_deep_20261015_193631.txt`
- phase: Phase 2 - kernel objects
- PROVES: Nothing kernel-side — the entire capture is one script-load error line: the probe failed to parse ('malformed number near 0xNEST' at script line 292) and never executed on device.
- DOES NOT PROVE: Any kqueue-deep behavior; there is not even a probe-start beacon, so no kernel surface was touched by this file.
- evidence: L1 (sole line, 130 bytes): 'error loading script: [string "-- 14.10 Recon Probe 21: Deep kqueue exploitation attempts..."]:292: malformed number near '0xNEST''.
- notes: Failed launch, not a dead end: an unfilled placeholder token in the probe source. Superseded 9 s later by 21_kqueue_deep_20261015_193640.txt (row line 48), the executed re-run. INDEX claim/result '-'.

### idx 48 - probe 21 @ 193640 - M

- capture: `details/phase2_kernel_objects/21_kqueue_deep_20261015_193640.txt`
- phase: Phase 2 - kernel objects
- PROVES: A complete deep-kqueue run on 14.10 (pid 266, DONE + final pid): the PID scan of 1-500 reported 50 live / 420 dead-error PIDs (listed 1-50); EVFILT_SIGNAL registered 31/31; EVFILT_USER registered 20/20 with 0 events triggered; 2000 knotes registered then deleted with 500/500 clean reuse; a nested kqueue (inner=25 on outer=23) registered rv=0 and the outer polled 0 events both before and after the inner was closed; the post-close events buffer printed residual qwords +0:0x19, +8:0xffff, +16:0x20, +24:0x1.
- DOES NOT PROVE: Any exploitation primitive — the printed 'stale data' (fd=0x19, filter=0xffff, data=0x20, udata=1) is the userspace events buffer retaining an earlier kevent result, expected residue rather than a kernel-mediated leak; and the exactly sequential 1..50 live-PID list is more plausibly a scan-method artifact (cap or early stop) than the true process table, with 50 live + 420 dead/error also leaving 30 of 500 unaccounted.
- evidence: L7-10 PID enumeration ('scanned PIDs 1-500 / live PIDs found: 50 / dead/error: 420'); L13 'signals registered: 31/31'; L16-17 'user events registered: 20/20 / triggered events: 0'; L20-22 'max knotes registered: 2000 / deleted: 2000 / reused after delete: 500/500'; L25-29 nested kqueue 'register inner on outer: rv=0', 'outer poll: 0 events', 'outer after inner close: 0 events'; L32-36 buffer qwords; L38-39 '=== KQUEUE DEEP DONE ===' + 'pid final: 266'.
- notes: Executed re-run of the 19:31 Lua-load failure (row 47). Recon-sweep scope: maps EVFILT_SIGNAL (31 ids), EVFILT_USER, knote churn/reuse and nesting for this one boot; other signal ids, other boots untested.

### idx 49 - probe 22 @ 193830 - M

- capture: `details/phase3_signals_codexec/22_signal_stress_20261015_193830.txt`
- phase: Phase 3 - signals/code-exec surfaces
- PROVES: A complete signal-recon run on 14.10 (pid 266, DONE + final pid): sigaction survey DFL=26 IGN=0 custom=5 with old_sa padding +16 reading 0xffffffffffffffff; sigaltstack initially disabled (sp=0 size=0 flags=0x4); size threshold measured (0/1/256 rv=-1, 2048-65536 rv=0); sigaltstack accepted kernel-text, DMAP-base and low addresses as sp with rv=0 each (no range validation at registration); sigprocmask current mask 0x0 and block-all OK; sigreturn (syscall 417) resolved but deliberately not called; all 14 sysctl names returned len=4096 int=0 — no version data extracted.
- DOES NOT PROVE: The capture's own '*** KERNEL LEAK ***' label — +16 = 0xffffffffffffffff is all-ones (-1) padding, not a kernel pointer; PART 6 'sysctl scan' printed its header and nothing else before DONE, so that sweep has no captured rows; no signal delivery or altstack-write test happened in this run.
- evidence: L6 'summary: DFL=26 IGN=0 custom=5'; L8 '+16: 0xffffffffffffffff *** KERNEL LEAK ***'; L11 current altstack sp=0 size=0 flags=0x4; L14-22 size sweep rv=-1 x3 then rv=0 x6; L25-27 'kernel text rv=0 / DMAP base rv=0 / low addr rv=0'; L30-31 sigprocmask; L34-35 'sigreturn syscall 417 resolved: OK / (not calling...)'; L38-51 sysctl len=4096 int=0 (0x0) x14; L53 'PART 6: sysctl scan' header with zero rows; L55-56 DONE + pid final 266.
- notes: Overclaim flag: the file labels an all-ones padding read as KERNEL LEAK — not graded as a leak. The load-bearing recon result is unvalidated sigaltstack sp registration (kernel/DMAP sp accepted); actual delivery on such stacks is only tested later (25b). INDEX claim/result '-'. 19:38, pid 266.

### idx 50 - probe 23 @ 193944 - M

- capture: `details/phase3_signals_codexec/23_sigalt_exploit_20261015_193944.txt`
- phase: Phase 3 - signals/code-exec surfaces
- PROVES: A complete run on 14.10 (pid 266, DONE + final pid): sigaction dump shows 5 custom handlers (sig 4/10/11 handler=0x533118f4; sig 9/17 handler=0xdededededededede) with three +16 padding reads of 0xffffffffffffffff self-labelled 'LEAK?'; 14 sysctl names all len=4096 with no content; sigaltstack accepted all 12 tested sp values (user low/1GB/stack-top, kernel base-2M/text/+16M/high, DMAP base/+4G, VM page array, kernel map, PML4 self-map) with rv=0 each; SIGUSR1 with IGN|ONSTACK delivered (kill rv=0) with the probe reporting 256 modified 64B blocks and 'SIGNAL FRAME WRITTEN TO ALTSTACK', and the 0x800-byte dump region reading 0xaaaaaaaaaaaaa800 at every 8-byte word.
- DOES NOT PROVE: That a signal frame was actually written where dumped — with SIG_IGN no frame construction is expected, and the dump is uniform marker fill showing no frame structure (no saved-register or pointer words), so the frame either landed outside the dump window or the modified-block count reflects the probe's own prefill; the 'LEAK?' values are all-ones padding, not pointers; no kernel pointer is disclosed anywhere in this capture.
- evidence: L6/L12/L13 '*** +16: 0xffffffffffffffff LEAK? ***' x3; L7-11 handler table; L16-29 sysctl len=4096 x14; L32-43 'rv=0' x12 altstack registrations; L46-50 'set altstack: OK / kill(self, SIGUSR1): rv=0 / altstack modified 64B blocks: 256 / *** SIGNAL FRAME WRITTEN TO ALTSTACK ***'; L52-307 uniform 0xaaaaaaaaaaaaa800 x128 qwords; L309-310 DONE + pid final 266.
- notes: Title says EXPLOIT but nothing exploitation-relevant is measured. The 'SIGNAL FRAME WRITTEN' beacon is contradicted internally (uniform-marker dump) and cross-capture: 25b at 19:47 directly measured 0 modified dwords for IGN+ONSTACK delivery on the same boot. The durable result is the 12 unvalidated altstack registrations. sig 9 (SIGKILL) 'handler' 0xdededede is unexplained residue, not an installed handler.

### idx 51 - probe 24 @ 194200 - V

- capture: `details/phase3_signals_codexec/24_sigalt_kwrite_20261015_194200.txt`
- phase: Phase 3 - signals/code-exec surfaces
- PROVES: Pre-cut beacons on 14.10 (pid 266): 12 sysctl names each returned rv=-1; a user altstack was set OK and a SIGUSR1 handler+ONSTACK installed OK; SIGUSR1 was sent to self; a marker-prefixed raw dump (0x13371337 at 0x276) of about 0x230 bytes followed, containing user pointers 0x03114b1298 (x4) and 0x03114b0868/78.
- DOES NOT PROVE: The 'KWRITE' objective — no kernel-write attempt or result beacon exists; the run ends mid-dump at EOF (0x4a5) with no DONE banner or pid-final, and the dump itself is cut mid-structure.
- evidence: Binary-hybrid file read via xxd/strings: 12 'rv=-1' sysctl lines span ~0x5f-0x1b8 (kern.ostype..hw.pagesize); 'set user altstack: OK' ~0x1d5; 'sending SIGUSR1 to self (pid=266)...' ends 0x275; 0x13371337 marker at 0x276; qwords 0x03114b1298 at 0x42d/0x445/0x48d/0x49d; EOF 0x4a5.
- notes: The rv=-1 sysctl result agrees with 22's len=4096/int=0 negative via a different call form. Only the baseline frame arm ran; the kwrite arm never started. Incomplete, not a dead end.

### idx 52 - probe 25 @ 194601 - V

- capture: `details/phase3_signals_codexec/25_sigalt_safe_20261015_194601.txt`
- phase: Phase 3 - signals/code-exec surfaces
- PROVES: The 'signal frame baseline' probe launched on 14.10 (pid 273) with SIGUSR1 blocked, and about 0x119 bytes of a marker-prefixed raw region dump were captured: 0x13371337 at 0x6d, user pointers 0x03110e2c70 (0x95) and 0x03110e2770 (0x9d), and the handler 0x533118f4 appearing 4x (0x10d-0x17d) among unidentified values (0x219a2976, 0x07ef7f6890, 0x2186c042 x2).
- DOES NOT PROVE: A completed baseline — the file ends at 0x185 mid-qword (the final handler word is cut) with no alive/DONE beacon, and the unidentified values are undecoded by the capture, so no pointer-leak claim can rest on them.
- evidence: Binary-hybrid file read via xxd/strings: text 'blocked SIGUSR1' ends 0x6c; 0x13371337 marker at 0x6d; qwords 0x03110e2c70 at 0x95, 0x03110e2770 at 0x9d, 0x03110e2728 at 0x13d, 0x533118f4 at 0x10d/0x125/0x16d/0x17d; EOF 0x185.
- notes: Same marker-prefixed raw-dump pattern as the 24/25c/26-series probe family. Run died before any result beacon; incomplete, not a dead end.

### idx 53 - probe 25b @ 194744 - V

- capture: `details/phase3_signals_codexec/25b_sigalt_ign_20261015_194744.txt`
- phase: Phase 3 - signals/code-exec surfaces
- PROVES: Three completed sub-tests on 14.10 (pid 280): SIG_IGN+ONSTACK delivery verified read-back (handler=0x1 flags=0x1) left the USER altstack unmodified (0 dwords) with the process alive; SIG_IGN delivery with a kernel DMAP altstack (sp=0xfffff80010000000) returned kill rv=0 and stayed alive; SIG_IGN delivery with a kernel TEXT altstack returned rv=0 and stayed alive.
- DOES NOT PROVE: The PART 4 outcome — SIG_DFL + kernel altstack (announced with 'WARNING: this may kill the process') produced no result; the file ends at that warning line with no alive check and no DONE banner, so kernel-range altstack behavior under a real handler is unmeasured here.
- evidence: L8-11 'verify: handler=0x0000000000000001 flags=0x1 / kill(SIGUSR1): rv=0 / user altstack modified dwords: 0 / alive: true'; L15-17 DMAP altstack 'kill(SIGUSR1) with kernel altstack: rv=0 / alive: true'; L20-22 ktext altstack 'kill rv=0 / alive: true'; L24-25 'PART 4: SIG_DFL + kernel altstack (SIGUSR2) / WARNING: this may kill the process' = EOF.
- notes: Part-1's 0-modified-dwords measurement directly contradicts 23's 'SIGNAL FRAME WRITTEN / 256 blocks modified' beacon for an IGN handler (same boot, 8 min earlier) — 25b is the cleaner measurement. IGN delivery onto kernel-address altstacks staying alive is expected (no frame built for SIG_IGN) and does not show such altstacks safe for real handlers.

### idx 54 - probe 25c @ 194850 - V

- capture: `details/phase3_signals_codexec/25c_sigprocmask_20261015_194850.txt`
- phase: Phase 3 - signals/code-exec surfaces
- PROVES: Completed sigprocmask sub-tests on 14.10 (pid 287): current mask 0x0 rv=0; 'block bit29' returned rv=0 while the queried mask-after-block still read 0x00000000 with bit29 clear; kill of blocked+IGN SIGUSR1 rv=0 with pending mask 0x0 bit29 clear; alive after unblock true.
- DOES NOT PROVE: The PART 4 outcome — with a block plus real handler (no ONSTACK) set, the capture ends inside its marker-prefixed raw dump (0x13371337 at 0x1fc, handler 0x533118f4 x4 at 0x299-0x309) at EOF 0x311 with no DONE banner; also the mask-after-block oddity is undecidable from this file (probe bit-numbering artifact vs mask not persisting).
- evidence: Binary-hybrid file read via xxd/strings: 'current mask: 0x0000000000000000 rv=0'; 'block bit29: rv=0 / mask after block: 0x00000000 (bit29=clear)'; 'kill(SIGUSR1) blocked+IGN: rv=0 / pending: 0x00000000 (bit29=clear) / alive: true / unblocked all / alive after unblock: true'; 'set real handler (no ONSTACK)' ends 0x1fb; 0x13371337 marker at 0x1fc; EOF 0x311.
- notes: The 'bit29' labelling for SIGUSR1 (signal 10 on FreeBSD) is a probe-internal convention the capture never explains; recorded as printed. Parts 1-3 are real measured negatives; the run is incomplete at Part 4's raw dump.

### idx 55 - probe 26 @ 195024 - V

- capture: `details/phase3_signals_codexec/26_gadget_scan_20261015_195024.txt`
- phase: Phase 3 - signals/code-exec surfaces
- PROVES: The gadget-scan probe launched on 14.10 (pid 294) and announced 'scan near 0x533118f4'; a marker-prefixed raw dump (0x13371337 at 0x5d) of about 0x115 bytes was captured, containing 0x533117f4 (0x100 below the crash handler) 4x (0x82/0xea/0xfa/0x16a), user pointers 0x0310ca7fe0 (x3) and 0x0310bf8xxx, and unidentified values (0x384faa87, 0x38512490).
- DOES NOT PROVE: Any gadget-scan result — no decoded scan output (no found addresses or code bytes as text) and no DONE banner exist; the raw blob is unlabeled, so even its identity (signal-frame dump vs scanned code bytes) is unestablished from this file.
- evidence: Binary-hybrid file read via xxd/strings: '--- PART 1: scan near 0x533118f4 ---' ends 0x5c; 0x13371337 marker at 0x5d; qwords 0x533117f4 at 0x82/0xea/0xfa/0x16a, 0x384faa87 at 0x15c, 0x38512490 at 0x164; EOF 0x172.
- notes: Same marker-dump pattern as the 24/25 family — grading the blob as a scan result would be interpretation beyond beacons. Run died before any result beacon; incomplete, not a dead end.

### idx 56 - probe 26b @ 195125 - V

- capture: `details/phase3_signals_codexec/26b_ret_gadget_20261015_195125.txt`
- phase: Phase 3 - signals/code-exec surfaces
- PROVES: Two real pre-cut results on 14.10 (pid 301): an RWX mmap succeeded at 0x311628000 and its first byte read back as 0xc3 (RET opcode); the ret-handler + user-altstack test then began with SIGUSR1 sent, and the marker-prefixed raw dump that followed contains the RWX page address 0x0311628000 four times (0x175/0x18d/0x1d5/0x1e5) alongside the handler 0x533118f4 and user pointers 0x0311597xxx.
- DOES NOT PROVE: That the RET-gadget handler executed or that execution survived — the capture ends mid-dump at EOF 0x1ed with no post-signal, alive or DONE beacon.
- evidence: Binary-hybrid file read via xxd/strings: 'RWX mmap: 0x311628000' and 'verify byte: 0xc3' in the Part-1 text; 'sending SIGUSR1...' ends 0xd7; 0x13371337 marker at 0xd8; qwords 0x0311628000 at 0x175/0x18d/0x1d5/0x1e5; EOF 0x1ed mid-qword.
- notes: Load-bearing despite the V: RWX mmap WORKS on 14.10 — a direct RWX mapping succeeded, qualifying any blanket 'W^X enforced' reading of 26c (whose mprotect rv=-1 results are mprotect-specific, one minute later, pid 308). Incomplete run, not a dead end.

### idx 57 - probe 26c @ 195234 - M

- capture: `details/phase3_signals_codexec/26c_wxor_gadget_20261015_195234.txt`
- phase: Phase 3 - signals/code-exec surfaces
- PROVES: A complete W^X probe run on 14.10 (pid 308, DONE + final pid): an RW mapping was obtained at 0x310a10000; mprotect of that mapping to RX, to X-only and to RWX each failed rv=-1; a direct RX mmap succeeded at 0x310a14000 with byte[0]=0x00; the handler test was skipped ('no gadget available').
- DOES NOT PROVE: That W^X is enforced generally — only three mprotect prots on one RW mapping plus one zero-filled RX mmap were tested, and no code-execution or handler behavior was measured (the test arm was skipped).
- evidence: L6 'RW mmap: 0x310a10000'; L7-9 'mprotect(RX): rv=-1 / mprotect(X only): rv=-1 / mprotect(RWX): rv=-1'; L12 'RX mmap: 0x310a14000'; L13 'byte[0]: 0x00'; L16 'no gadget available, skipping handler test'; L18-19 '=== W^X GADGET DONE ===' + 'pid final: 308'.
- notes: Do not read this row as W^X holds on 14.10: sibling 26b (pid 301, same boot) measured a direct RWX mmap SUCCEEDING at 0x311628000. The pair maps the actual behavior — mprotect prot-escalation blocked, fresh RWX mmap allowed. INDEX claim/result '-'. 19:52.

### idx 58 - probe 26d @ 195332 - V

- capture: `details/phase3_signals_codexec/26d_find_ret_20261015_195332.txt`
- phase: Phase 3 - signals/code-exec surfaces
- PROVES: The address-layout arm printed on 14.10 (pid 308): heap1=0x3109cbee0, heap2=0x3109cc600, crash handler=0x533118f4, offset-to-code -11767883244 (0xfffffffd42945a14) — arithmetically exact as handler minus heap1 (verified); a marker-prefixed raw dump followed (0x13371337 at 0xce) containing the handler 0x533118f4 4x, user pointers 0x03109xxxxx and 0x03109c2f60 (x3), and unidentified values (0x4c44aa87, 0x4c462490).
- DOES NOT PROVE: Any 'find ret' result — no ret-gadget address or code-read beacon appears; the run ends mid-dump at EOF 0x1e3 with no DONE banner.
- evidence: Binary-hybrid file read via xxd/strings: layout lines end 0xcd ('offset to code: 0xfffffffd42945a14 (-11767883244)'); 0x13371337 marker at 0xce; handler qwords at 0xf3/0x15b/0x16b/0x1db; EOF 0x1e3.
- notes: Printed offset verified: 0x533118f4 - 0x3109cbee0 = -11767883244 exactly, so the layout line is internally consistent. Same marker-dump family; incomplete, not a dead end.

### idx 59 - probe 26e @ 195541 - V

- capture: `details/phase3_signals_codexec/26e_code_read_20261015_195541.txt`
- phase: Phase 3 - signals/code-exec surfaces
- PROVES: The completed Part-1 low-hint sweep on 14.10 (pid 315): each of the five mmap hints (0x10000, 0x100000, 0x1000000, 0x10000000, 0x20000000) returned exactly the hinted address — mmap honors arbitrary low addresses including 0x10000; best low ptr 0x10000 with offset-to-crash-handler 0x533018f4 (= 0x533118f4 - 0x10000, arithmetic verified); a marker-prefixed raw dump then began (0x13371337 at 0x14f) containing the handler 0x533118f4 4x and user pointers 0x0311086xxx/0x03116f220.
- DOES NOT PROVE: The 'CODE READ' objective — no read of code at the computed offset is beaconed; the capture ends mid-dump at EOF 0x267 with no DONE banner, so whether any code byte was read is unestablished.
- evidence: Binary-hybrid file read via xxd/strings: five hint-to-result pairs span ~0x55-0x104 (each 'hint X -> X'); 'best low ptr: 0x10000' ~0x103; 'offset to crash handler: 0x533018f4 (1395661044)' ends 0x14e; 0x13371337 marker at 0x14f; handler qwords at 0x177/0x1df/0x1ef/0x25f; EOF 0x267.
- notes: The five hint-result pairs are real measured mmap returns, though the print format (result equals hint on the same line) is the sole evidence with no separate rv beacon. Same mid-dump cut as the rest of the family; incomplete, not a dead end.

### idx 60 - probe 26f @ 195707 - V

- capture: `details/phase3_signals_codexec/26f_kstack_crash_20261015_195707.txt`
- phase: Phase 3 - signals/code-exec surfaces
- PROVES: Only the pre-send setup on 14.10 (pid 322): sigaltstack accepted a kernel-DMAP-range altstack (set: true, read back 'verified: 0xfffff80010000000') and a SIGUSR1 crash handler at 0x533118f4 was registered with SA_ONSTACK|SA_SIGINFO.
- DOES NOT PROVE: Any outcome of the kernel-altstack crash test: the file ends at the '>>> SENDING SIGUSR1 WITH KERNEL ALTSTACK <<<' marker with none of the source's post-send beacons (*** SURVIVED ***, kill rv, alive, post-signal altstack), so whether sendsig fell back or copyout rejected the kernel address is unrecorded.
- evidence: L2-3 fw:14.10/pid:322; L12-14 'set kernel altstack: true', 'verified: 0xfffff80010000000', 'handler=0x533118f4 SA_ONSTACK|SA_SIGINFO'; L16 '>>> SENDING SIGUSR1 WITH KERNEL ALTSTACK <<<' is the last line; expected beacons at probes/phase3_signals_codexec/26f_kstack_crash.lua:115-131 are absent.
- notes: Orig claim/result are '-'. The file's own rubric (L10-11) defines both outcomes (crash-handler output = sendsig fell back; connection drop = copyout rejected kernel addr) but records neither; the mid-kill stop suggests the process died there, but the next probe (27, 19:59) ran under a new pid 329, so no death/alive evidence is committed. Not a recorded dead end (no verdict line exists) - V, incomplete.

### idx 61 - probe 27 @ 195948 - M

- capture: `details/phase4_ipc_network/27_thread_and_fd_20261015_195948.txt`
- phase: Phase 4 - IPC/network
- PROVES: On 14.10 (pid 329) the tested userland surface maps: thr_self works (rv=0 tid=0) while fork/rfork(PROC|MEM|NOWAIT)/thr_new all return rv=-1; SCM_RIGHTS fd passing works end-to-end (sendmsg rv=1, recvmsg cmsg_len=20 level=0xffff type=1, passed fd writable, 8-byte sentinel 0xdeadbeefcafe1000 round-trips); dup/dup2/fstat return -1 while fcntl GETFL works (flags=2); AF_UNIX/AF_INET/AF_INET6 open in STREAM/DGRAM/RAW forms while AF_LINK STREAM and AF_NETGRAPH DGRAM fail rv=-1.
- DOES NOT PROVE: Part 5 (shm + special files) never ran - the file ends at its header with no results - and the THREAD+FD DONE/pid-final beacons are absent, so shm_open and special-file behavior, untested flags/domains, and other boots are uncovered.
- evidence: L6-9 threading rvs; L13-16 SCM_RIGHTS round-trip; L19-23 fd ops; L26-35 socket-type table (8 ok, AF_LINK/AF_NETGRAPH rv=-1); L37 '--- PART 5: shm + special files ---' is the last line; expected '=== THREAD+FD DONE ===' per probes/phase4_ipc_network/27_thread_and_fd.lua:399 absent.
- notes: Run stopped at the Part 5 header (mid-run cutoff, but Parts 1-4 are fully measured, hence M scoped). Every successful socket row prints fd=26 - the same fd number reused across sequential tests, a display quirk, not 8 simultaneous sockets. Orig claim '-'.

### idx 62 - probe 28 @ 200134 - M

- capture: `details/phase4_ipc_network/28_ipv6_scmrights_20261015_200134.txt`
- phase: Phase 4 - IPC/network
- PROVES: A complete on-device sweep (pid 336, DONE + pid final 336): 18 IPV6_* options get/set on a raw6 socket return the listed per-option rvs (e.g. IPV6_RECVRTHDR get rv=0 val=1 / set rv=0; IPV6_UNICAST_HOPS and most others rv=-1), HBH ancillary sendmsg attempts all fail rv=-1, SCM_RIGHTS passes 16 fds in one message (received as 44-59), and closed/invalid fds (24, -1, 9999) are rejected rv=-1.
- DOES NOT PROVE: Kernel-internal handling of the accepted options, behavior of untested options/lengths/payload shapes, and anything about other boots.
- evidence: L7-24 per-option get/set rv table; L27-29 three HBH sendmsg rv=-1; L34-35 16 fds sent/received; L38-40 bad-fd rejections rv=-1; L42-43 '=== IPV6+SCM DONE ===' + 'pid final: 336' matching header pid at L3.
- notes: Complete per probes/phase4_ipc_network/28_ipv6_scmrights.lua design (no transport wrapper - direct log). 'sendmsg 16 fds: rv=4' is the 4-byte data return; 20 fds were created, 16 passed. Orig claim '-'.

### idx 63 - probe 29 @ 200310 - M

- capture: `details/phase4_ipc_network/29_rthdr_mmap_20261015_200310.txt`
- phase: Phase 4 - IPC/network
- PROVES: On 14.10 in the same process as probe 28 (pid 336): raw6 sendmsg with RTHDR type0/type2 and DSTOPTS all return rv=-1 while connect(::1) rv=0 and bind(::) rv=0 (sendto(::1) rv=-1); MAP_FIXED at 0x40000000 succeeds and remapping the same address yields a fresh zero page ('after remap: 0x00000000', 0=fresh not DEAD1111-stale), MAP_FIXED at 0x40000800 fails (0xffffffffffffffff), and an 8192-byte 'UAF test page' maps at 0x310af8000.
- DOES NOT PROVE: The read-after-munmap UAF outcome (the next step in source), the madvise/minherit sub-tests, Part 3 writev/readv, Part 4 fcntl, and any RTHDR kernel parsing beyond the rv=-1 rejections - the file stops at 'UAF test page: 0x310af8000' with no DONE/pid-final beacon.
- evidence: Byte offsets (od/strings, text region): 'sendmsg RTHDR type0: rv=-1' @104, type2 @133, DSTOPTS @162, 'connect(::1): rv=0' @187, 'sendto(::1): rv=-1' @208, 'bind(::): rv=0' @229, 'MAP_FIXED 0x40000000: 0x40000000' @276, 'after remap: 0x00000000' @341, 'MAP_FIXED 0x40000800: 0xffffffffffffffff' @393, 'UAF test page: 0x310af8000' @436 = last text.
- notes: File is a text header plus ~280 bytes of raw binary from file offset ~465 (magic 0x13371337, 0x0310xxxx-range pointers) - the same trailer that ends 26e/41/41b/41c/41f-era runs which stopped without COMPLETE beacons; it is NOT the UAF page dump (source writes only 0xBEEF2222 and never dumps), so it is excluded as a session artifact. Expected-but-absent beacons per probes/phase4_ipc_network/29_rthdr_mmap.lua:233-396. Orig claim '-'.

### idx 64 - probe 30 @ 200421 - M

- capture: `details/phase4_ipc_network/30_mmap_fcntl_deep_20261015_200421.txt`
- phase: Phase 4 - IPC/network
- PROVES: The madvise sub-sweep on 14.10 (pid 343): ten advice values (NORMAL/RANDOM/SEQUENTIAL/WILLNEED/DONTNEED/FREE/NOSYNC/AUTOSYNC/NOCORE/CORE) return rv=0, MADV_PROTECT returns rv=-1, and mlock succeeds (rv=0).
- DOES NOT PROVE: Everything else the probe's title promises: Part 2 writev/readv, Part 3 fcntl deep, Part 4 pipe2, Part 5 SCM double-recv, and the DONE/pid-final beacons are all absent - the file ends at 'mlock: rv=0'.
- evidence: L6-16 per-flag rv table (MADV_PROTECT rv=-1 at L16); L17 'mlock: rv=0' is the last line; expected beacons per probes/phase4_ipc_network/30_mmap_fcntl_deep.lua:119-323 absent.
- notes: Run stopped between Part 1 and Part 2, but the madvise/mlock sub-sweep itself is complete (11/11 flags + mlock), so M is scoped to it. No transport wrapper; pid 343. Orig claim '-'.

### idx 65 - probe 30b @ 201028 - M

- capture: `details/phase4_ipc_network/30b_fcntl_scm_20261015_201028.txt`
- phase: Phase 4 - IPC/network
- PROVES: A complete on-device sweep (pid 350, DONE + pid final 350): writev/readv work up to 1024x1 bytes (rv=1024) while 1025 iovs fails rv=-1; the fcntl surface maps with F_GETFL rv=2, F_SETFL(NONBLK) returning rv=-1 yet F_GETFL verify showing 6 (flag silently applied), F_DUPFD/F_GETFD/F_SETFD/F_GETOWN/F_SETOWN/F_READAHEAD/F_GET_SEALS and FIONREAD/FIONBIO all -1, shutdown(WR) rv=0; pipe2 returns -1 without writing the fd pointer (fds stay 57005); SCM_RIGHTS refcounting works (fd passed 5x, original closed, 5/5 received fds usable, 20 bytes read); SO_SNDBUF/SO_RCVBUF read as 32768/65536 with set SNDBUF=MAX rejected.
- DOES NOT PROVE: The mechanism behind the rv=-1-but-applied F_SETFL behavior, untested fcntl/ioctl commands, and other boots.
- evidence: L10-13 writev rvs; L16-28 fcntl table (F_SETFL(NONBLK) rv=-1 at L21, verify rv=6 at L22); L33 shutdown(WR) rv=0; L36-39 pipe2 fds=[57005,57005]; L43-47 SCM 'working received fds: 5/5'; L51-59 SO opts; L61-62 '=== FCNTL+SCM DEEP DONE ===' + 'pid final: 350' matching L6.
- notes: Transport wrapper present (Connecting to 203.0.113.21:9026, 1401 bytes received). The F_SETFL rv=-1 vs verify=6 discrepancy is the measured fact; the capture does not explain it. Same pid-350 session as 30c/31/31b/31c. Orig claim '-'.

### idx 66 - probe 30c @ 201500 - M

- capture: `details/phase4_ipc_network/30c_fcntl_bypass_20261015_201500.txt`
- phase: Phase 4 - IPC/network
- PROVES: A complete on-device run (pid 350, DONE + pid final 350): F_SETFL returns rv=-1 for NONBLK/APPEND/ASYNC yet F_GETFL verifies each flag landed (2 to 6 to 10 to 66, only O_ASYNC persisting in the final breakdown), F_SETOWN and F_SETFD are genuinely blocked (verify rv=-1), the process survives a peer write with O_ASYNC active and SIG_IGN installed, poll works (rv=1 revents=0x0001, read rv=8), and kqueue() returns fd=24 while kevent(add+poll) returns rv=-1.
- DOES NOT PROVE: SIGIO delivery semantics - the capture's own line concedes 'SIG_IGN caught or no signal' is indistinguishable - plus F_SETOWN bypass, working kevent filtering, and other boots.
- evidence: L9-15 F_SETFL rv=-1 with verifies 6/10/66; L19-27 SETOWN/SETFD blocked (verify -1); L30-39 SIGIO survive test ('O_ASYNC active: true', write rv=8, survived); L42-44 poll rvs; L47-48 kqueue fd=24 / kevent rv=-1; L50-51 DONE + pid final 350.
- notes: L16 'flags breakdown: O_ASYNC=SET O_NONBLK=no O_APPEND=no' is the capture's own readout of final state 66 - consistent with the verifies (earlier flags did not persist across subsequent F_SETFL calls) but an inference line, not a raw beacon. Same pid-350 session as 30b/31/31b/31c. Orig claim '-'.

### idx 67 - probe 31 @ 202000 - M

- capture: `details/phase4_ipc_network/31_sockopt_fuzz_20261015_202000.txt`
- phase: Phase 4 - IPC/network
- PROVES: A complete on-device sockopt sweep (pid 350, DONE + pid final 350): per-option get/set rvs for TCP (NODELAY/MAXSEG=0x218/NOPUSH/NOOPT/KEEPINIT gettable, MD5SIG/KEEPIDLE/KEEPINTVL/KEEPCNT/FASTOPEN/FUNCTION_BLK rv=-1, TCP_INFO len up to 236, TCP_CONGESTION len=8), IP (TTL gettable and settable 0-256/-1, HDRINCL settable on RAW, OPTIONS 40/44 rejected), IPv6 (CHECKSUM/RECVTCLASS/RECVRTHDR/USE_MIN_MTU/ORIGDSTADDR/PKTINFO gettable), and SOL_SOCKET edges (SNDBUF/RCVBUF accept 1 and read back 1 but reject 0/MAX/NEG; LINGER(on,0) ok; RCVLOWAT 1/MAX ok; SNDTIMEO(0,0) ok; unknown opts SOL 0x2000/0x10000 get rv=0 val=0).
- DOES NOT PROVE: Memory-safety of any tested path (no crash/OOB is observed or asserted), untested options/lengths/values, and other boots.
- evidence: L10-39 TCP block (TCP_MAXSEG sets rejected L24-27, get=536 L28; NODELAY len=0/1 rv=-1 vs len=4096 rv=0 L33-35); L43-70 IP block; L74-94 IPv6 block; L97-119 SOL edges; L121-122 '=== SOCKOPT FUZZ DONE ===' + pid final 350.
- notes: TCP_CONGESTION val 0x7277656e/0x006f6e65 at L16 decodes to 'newreno'. KEEPINIT=MAX is accepted and reads back 65536 (L29) while KEEPIDLE/INTVL/CNT gets leave the 0xdeadbeef canary untouched (get=3735937024, L30-32) - get failure without buffer write. Orig claim '-'.

### idx 68 - probe 31b @ 202500 - M

- capture: `details/phase4_ipc_network/31b_tcpinfo_dump_20261015_202500.txt`
- phase: Phase 4 - IPC/network
- PROVES: A complete on-device run (pid 350, DONE + pid final 350): TCP_INFO returns 236 bytes on a fresh socket (rv=0, hex-dumped, parsed state=0 rto=1000000, pointer scan empty) and on a loopback-connected socket (bind/listen ok, bound port 59260, connect rv=0) with six qwords the probe flags 'POSSIBLE PTR'; IP_HDRINCL round-trips 0 to 8 and back to 0; PS5 custom options SOL 0x1001-0x1008/0x2000/0x10000 are gettable with the listed lens/vals (0x1001=0x2000, 0x1003=0x800, 0x1004/0x1008=1, 0x1005/0x1006 len=16).
- DOES NOT PROVE: That the 'POSSIBLE PTR' qwords are real kernel pointers - values like 0x3fffc0000003d000 and 0x00007f983fffc000 look like tick counts/limits and the heuristic validates nothing - nor anything about untested options.
- evidence: L9-39 fresh TCP_INFO (rv=0 actual_len=236; pointer scan empty L31); L42-80 connected dump with six POSSIBLE PTR lines at L64-69; L83-97 HDRINCL 0/8/0; L100-112 PS5 opts; L114-115 '=== TCP_INFO DUMP DONE ===' + pid final 350.
- notes: Same pid-350 session as 31/31c. The pointer-scan flags are the capture's own inference - this file must not be cited as a kernel-pointer leak. Orig claim '-'.

### idx 69 - probe 31c @ 203000 - M

- capture: `details/phase4_ipc_network/31c_ps5opts_fuzz_20261015_203000.txt`
- phase: Phase 4 - IPC/network
- PROVES: A complete on-device fuzz (pid 350, DONE + pid final 350): a SOL_SOCKET scan finds 23 accessible option ids with per-id lens (0x0001-0x0080 plus PS5 ids 0x1001-0x1008 and 0x1011-0x1013), and the five PS5 opts 0x2000/0x10000/0x20000/0x40000/0x100000 act as 4-byte boolean flags - get with len<4 returns rv=0 without writing the buffer (val stays 0xdeade000), set of any nonzero value pins readback at the option's own bit, set len=0/1 is rejected rv=-1, and set len=8 writes only the low dword (qword readback keeps DEADDEAD high half); the same opts set and read back on TCP and RAW sockets and are gettable on IPv6 RAW.
- DOES NOT PROVE: What any of these options semantically do, IPv6-RAW set behavior, other protocol levels (the 'PART 4: PS5 custom at other levels' header prints with zero results), and memory safety.
- evidence: L9-32 23-option scan; L36-55 opt 0x2000 semantics (set(0x1) readback=0x00002000 at L44, set len=0/1 rv=-1 at L51-52, qword readback 0xdeaddead00002000 at L54); L56-139 identical pattern for 0x10000/0x20000/0x40000/0x100000; L142-151 TCP; L154-163 RAW; L166-170 V6RAW get; L174-175 DONE + pid final 350.
- notes: Part 4 header at L172 yields no results before DONE - the other-levels arm produced nothing; whether by design or cutoff is not determinable from the bytes. Same pid-350 session. Orig claim '-'.

### idx 70 - probe 32c @ 204500 - M

- capture: `details/phase5_buffer_io/32c_safe_stress_20261015_204500.txt`
- phase: Phase 5 - buffer I/O
- PROVES: A complete on-device run (pid 355, DONE + pid final 355): SO_SETFIB and SO_USER_COOKIE set attempts are all rejected (srv=-1 across the tested value ranges) with get reading back 0; poll edge semantics measured (nfds=0 rv=0; fd=9999 rv=1 rev=0x0020; fd=-1 rv=0; closed peer rv=1 rev=0x0051 then read rv=0; 3-mixed rv=2); SO_TIMESTAMP is settable (rv=0) while TS_CLOCK 0-3 sets are rejected and a subsequent recvmsg (rv=8) delivers no timestamp cmsg (len=0 level=0 type=0).
- DOES NOT PROVE: Why the sets are rejected, any FIB/routing or cookie effect, untested values/options, and other boots.
- evidence: L9-20 SETFIB srv=-1 get=0; L24-30 USER_COOKIE; L33-38 poll edges; L41-47 SO_TIMESTAMP=1 rv=0, TS_CLOCK 0-3 srv=-1, recvmsg cmsg len=0; L49-50 '=== SAFE STRESS DONE ===' + pid final 355 matching L6.
- notes: New process (pid 355) versus the pid-350 phase4 session; transport wrapper present (1174 bytes received). A measured negative sweep - the rejects are the result. Orig claim '-'.

### idx 71 - probe 33f @ 210000 - M

- capture: `details/phase5_buffer_io/33f_dontwait_20261015_210000.txt`
- phase: Phase 5 - buffer I/O
- PROVES: A complete stress run (pid 360, DONE beacon is the source's final line): basic socketpair round-trip (send 8 / recv 8), SNDBUF=1 partial-send behavior (send while full rv=-1, drain ok, 4-byte send accepts 1), 100/100 rapid send-drain cycles and 50/50 both-SNDBUF=1-RCVBUF=1 cycles all ok.
- DOES NOT PROVE: Any OOB/bug/leak - a clean negative stress run - and per-call MSG_DONTWAIT flag semantics (the capture prints cycle counts, not flags); other buffer sizes/flags untested.
- evidence: L10-13 basic rvs; L17-22 SNDBUF=1 block ending 'rapid 100x: 100 ok'; L25-26 '50x both=1: 50 ok'; L28 '=== DONTWAIT SAFE DONE ==='; L30 transport trailer (360 bytes received).
- notes: No pid-final line because probes/phase5_buffer_io/33f_dontwait_safe.lua:131 ends at DONE - complete by design, not a cutoff. DONTWAIT semantics are implicit from the probe name/source rather than printed flags. Orig claim '-'.

### idx 72 - probe 40 @ 225541 - V

- capture: `details/phase7_heap_exploitation/40_gpu_dmem_boundary_20261015_225541.txt`
- phase: Phase 7 - heap/GPU boundary
- PROVES: Nothing - the capture is a single Lua load-error line; the probe never executed and produced zero output.
- DOES NOT PROVE: Any GPU/CPU dmem boundary statement: there is no header, no fw/pid, no section output, and no result beacon of any kind.
- evidence: L1 (the only line): error loading script: [string '-- CRASH_CLASS: SAFE...']:170: '=' expected near 'next_size'.
- notes: Load-time syntax failure at script line 170 - the run died before starting (V: incomplete, not a recorded dead end). Superseded 60 seconds later by row 73's 22:56:41 capture of the same probe, which ran to COMPLETE. Orig claim '-'.

### idx 73 - probe 40 @ 225641 - M

- capture: `details/phase7_heap_exploitation/40_gpu_dmem_boundary_20261015_225641.txt`
- phase: Phase 7 - heap/GPU boundary
- PROVES: A complete per-source run on this boot: the direct-memory syscalls as invoked from this game process (alloc=547, total=549, avail=552 per probes/phase7_heap_exploitation/40_gpu_dmem_boundary.lua) all fail - dmem alloc attempts at 4KB/64KB/2MB return -1 (the probe skips its boundary walk each time), a GPU-only alloc fails (0xffffffffffffffffffffffff), and pool stats read total=0xFFFFFFFFFFFFFFFFFFFFFFFF / available=0 both before and after release.
- DOES NOT PROVE: Any actual dmem pool geometry or GPU/CPU boundary (nothing was ever allocated to walk around), other dmem types/flags, whether the stats values are real pool numbers rather than error returns (the all-Fs total is error-shaped and prints as -0.0 MB), and other boots.
- evidence: L4-5 pool stats; L8-20 three alloc rv=-1 with 'alloc returned non-zero, skipping'; L23 gpu-only alloc failed; L26-27 post-release stats unchanged; L29 '=== PROBE 40 COMPLETE ===' matching source line 492.
- notes: No fw/pid header and no transport wrapper in this capture - the 14.10 association rests on filename/date and the sibling series. An honest measured negative (allocs rejected from this process context); it does not by itself establish that dmem allocation is impossible system-wide. Orig claim '-'.

### idx 74 - probe 41 @ 225812 - M

- capture: `details/phase7_heap_exploitation/41_mmap_gpu_boundary_20261015_225812.txt`
- phase: Phase 7 - heap/GPU boundary
- PROVES: Partial section-1 results on this boot: three prot combos - CPU_RW (0x03), CPU_RW+GPU_R (0x13), CPU_RW+GPU_RW (0x33) - each successfully mmap one 16KB page (addresses 0x4000 apart: 0x310DF0000, 0x310DF4000, 0x310DF8000) with CPU read and write verified (R=Y W=Y for each).
- DOES NOT PROVE: Any GPU-boundary conclusion: sweep combos 4-8 (GPU_RW-only, CPU_R+GPU_RW, 0x37, 0x3F), the 'working combos' summary, and sections 2-5 (shared-vs-private, boundary probing, GPU-only mmap, double-map alias) plus the COMPLETE beacon are all absent, and GPU-side visibility of the three mappings is untested.
- evidence: Byte offsets (od/strings, text region): 'CPU_RW prot=0x03 -> 0x310DF0000 R=Y W=Y' @81, 'CPU_RW+GPU_R prot=0x13 -> 0x310DF4000 R=Y W=Y' @136, 'CPU_RW+GPU_RW prot=0x33 -> 0x310DF8000 R=Y W=Y' @191 = last text; expected remaining output per probes/phase7_heap_exploitation/41_mmap_gpu_boundary.lua:74-357 absent.
- notes: File ends with the ~278-byte raw binary trailer (magic 0x13371337 at file offset 246) shared by era runs that stopped without COMPLETE (26e/29/41b/41c/41f) - treated as a session artifact, not evidence; provenance unresolved. No fw/pid header. Orig claim '-'.

### idx 75 - probe 41b @ 225905 - M

- capture: `details/phase7_heap_exploitation/41b_mmap_gpu_boundary_20261015_225905.txt`
- phase: Phase 7 - heap/GPU boundary
- PROVES: Partial SIZE-1 results on this boot: a 16KB prot-0x33 (CPU+GPU RW) mmap lands at 0x310E78000-0x310E7C000, 1/1 pages take the markers, the base qword reads back the marker pair (verify: DEAD0001_CAFE0041), and the four pages immediately below the mapping are readable and read as zeros (no guard page below).
- DOES NOT PROVE: The after/guard side above the mapping - the '-- after --' header is the last text with no read results following - plus sizes 2-4 (64KB-1MB), the marker-leak and next-mmap-gap checks, sections 2-3 (contiguity, VA-space layout), and the COMPLETE beacon.
- evidence: Byte offsets (od/strings, text region): 'base=0x310E78000 end=0x310E7C000' @73, 'pages marked: 1/1' @108, 'verify: DEAD0001_CAFE0041' @128, four '[FFFFFFFFFFFFC000..FFFFFFFFFFFFF000] 00000000_00000000 READABLE' @171/@221/@271/@321, '-- after --' @371 = last text.
- notes: The '[FFFFFFFFFFFFxxxx]' labels are the probe's string.format('%+06X', negative offset) rendering of va_base-0x4000..-0x1000, NOT reads at the top of the address space - do not cite them as such. Same 0x13371337-magic binary trailer at EOF (file offset 385); no fw/pid header. Orig claim '-'.
