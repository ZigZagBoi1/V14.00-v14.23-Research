# EVF UAF Return-Path Analysis — Field Map and Post-Free Read Window (14.22 Statics)

**Date:** 2026-12-18
**Author:** MTulioDSpirito (offline contribution, no console)
**Grades used:** [S] source-derived (committed Ghidra decompilations of the 14.22 dump),
[I] inferred (arithmetic/interpretation on [S] data), [M] measured (cited from prior
bench records only — nothing in this document is a new measurement)

> **Scope.** This document analyzes the four committed EVF helper decompilations in
> `details/kernel-decomp/decomp_syscalls_p10a/` to build (1) a field map of the 0x58-byte
> evf object and its waiter element, (2) the exact destroy-side protocol, and (3) the
> candidate post-free read/write windows of the evf_wait + evf_delete race proven to fire
> without panic on the 14.00 bench. All conclusions are static; none is a demonstration
> of a UAF, a kernel read/write, or a cross-firmware carry. The 14.22 dump is used as the
> only decompiled source available in-repo; per `JAILBREAK_CHAIN_14_10.md`, 14.22 statics
> do not by themselves establish 14.00/14.10 exploitability.

## Inputs (committed in-repo)

| File | Role | RVA (14.22) |
|------|------|-------------|
| `details/kernel-decomp/decomp_syscalls_p10a/evf_set_dda940.c` | event-set / waiter-wake side (wakes waiters on event fire) | `ffffffff80dda940` |
| `details/kernel-decomp/decomp_syscalls_p10a/evf_trywait_dda870.c` | non-blocking wait (pattern match + optional copyout) | `ffffffff80dda870` |
| `details/kernel-decomp/decomp_syscalls_p10a/evf_destroy_ddacb0.c` | destroy helper called by the sys539 path (unlinks waiters, drains, then the wrapper frees) | `ffffffff80ddacb0` |
| `details/kernel-decomp/decomp_syscalls_p10a/evf_cancel_ddab70.c` | cancel path (same list mechanics, not re-analyzed here) | `ffffffff80ddab70` |

Committed 14.00 bench measurements this analysis is reconciled against ([M], cited, from
`findings/state/HANDOFF_2026-12-05.md`): evf object = 0x58 bytes + 0x20 name, evf zone
`0x82e34220`; `evf_wait` ABI `542(evf_id, pattern, flags=0x11, 0, out)`; `evf_create`
(538) / `evf_delete` (539) / `evf_wait` (542) unauthenticated; the wait+delete race fired
twice with no kernel panic; namedobj object = 0x18 with 8 user-controlled bytes at
obj+0x08 plus a 0x20 name.

## 1. evf object field map (0x58 bytes) [S]

Derived by cross-reading the three helpers (all lock the same object, all reference the
same offsets):

| Offset | Type | Meaning | Evidence |
|--------|------|---------|----------|
| +0x00 | u64 | event flags (merged with the new pattern on set; returned/copyout by trywait via `*param_4 = *evf`) | `evf_set: param_2 \| *param_1`; `evf_trywait: uVar1 = *param_1; *param_4 = uVar1` |
| +0x08 | u64 | second lock: `cv_wait_sig` inside destroy is called with `(cv=evf+0x28, lock=evf+0x08)` — distinct from the primary lock | `evf_destroy: maybe__cv_wait_sig(param_1+0x28, param_1+8, 0)` |
| +0x20 | lock | primary rwlock, held across set/trywait/destroy list walks (`param_1 + 4` qwords) | all three helpers: `mtx_lock_flags(param_1+4, ...)` |
| +0x28 | cv | condition variable; `cv_broadcastpri` on destroy, target of `FUN_ffffffff8094cd00` wake calls from set | `evf_set: FUN_...94cd00(param_1+5, waiter[2])`; `evf_destroy: cv_broadcastpri(param_1+0x28, 0)` |
| +0x38 | ptr | waiter list head (`param_1[7]`); TAILQ-like doubly-linked list of waiter elements | `evf_set: puVar9 = param_1[7]`; `evf_destroy: plVar3 = *(long**)(param_1+0x38)` |
| +0x40 | ptr | waiter list tail (`param_1[8]`); written when a waiter is linked into an empty list | `evf_set: param_1[8] = puVar6` |
| +0x48 | u32 | flags; bit `0x1000` = DESTROYED (set by destroy before broadcasting) | `evf_destroy: *(uint*)(param_1+0x48) \|= 0x1000`; `evf_trywait: (param_1[9]&0x1000)` early-exit |
| +0x4c | u32 | waiter count; destroy blocks until it reaches 0 | `evf_destroy: while (*(int*)(param_1+0x4c) != 0) cv_wait_sig(...)` |
| +0x49 | u8 | state byte; bit `0x10` checked by set before processing (disabled?) | `evf_set: (*(byte*)(param_1+0x49) & 0x10)` |

Consistency check [I]: total 0x58 bytes matches the 14.00 bench object size [M]; the
`param_1[9]` (=+0x48) qword access in trywait overlaps the +0x48 u32 flags and +0x4c u32
count as one 8-byte word, which is the natural packing.

## 2. Waiter element layout [S]

The waiter element is linked into the evf list (evf+0x38) while a thread is blocked in
evf_wait. Fields, from `evf_set`'s list traversal and wake sequence:

| Offset | Type | Meaning | Evidence |
|--------|------|---------|----------|
| +0x00 | ptr | next | `puVar1 = (ulong*)*puVar9` |
| +0x08 | ptr | prev | `puVar9[1]` checks `next->prev`/`prev->next` with panic on mismatch |
| +0x10 | ptr | thread (or wait slot) — second arg of the wake call `FUN_ffffffff8094cd00(evf+0x28, waiter+0x10)` | `evf_set: puVar9[2]` |
| +0x18 | u64 | pattern mask the waiter requested | `uVar5 = puVar9[3]`; match test `(uVar5 & param_2)` |
| +0x20 | u64 | result flags (written with the matched pattern on wake) | `puVar9[4] = param_2` |
| +0x28 | u64 | waiter flags: bit 0 = inverse match, `0x10` = consume-on-wake?, `0x20` = retain-pattern? | `uVar3 = puVar9[5]` branch structure |
| +0x29 | u8 | woken/destroyed byte; destroy ORs bit 2 (`\|= 2`) | `evf_destroy: *(byte*)(plVar3+0x29) \|= 2` |
| +0x2c | u32 | signal flag; set to 1 on wake by both set and destroy | `puVar9[4]... *(uint*)(plVar3+0x2c) = 1` |

Both set and destroy write `+0x2c = 1` and destroy additionally sets `+0x29 |= 2` — a
waiter woken by destroy can distinguish that it was destroyed (bit 2) from a normal event
wake [I].

## 3. Destroy protocol and the UAF window [S] + [I]

`evf_destroy` (the helper behind sys539 `evf_delete`) executes, in order, while holding
the evf+0x20 lock:

1. If `evf+0x48 & 0x1000` is clear, set DESTROYED (`evf+08 |= 0x1000`).
2. Walk the waiter list from `evf+0x38`; for each waiter: unlink (writing `evf+0x40`
   tail or the neighbors' next/prev), `waiter+0x29 |= 2`, `waiter+0x2c = 1`.
3. `cv_broadcastpri(evf+0x28, 0)` — wakes all blocked waiters.
4. **Drain gate:** `while (evf+0x4c != 0) cv_wait_sig(evf+0x28, evf+0x08)` — the child
   blocks until every waiter's return path has decremented the count.
5. Unlock; the sys539 wrapper then frees the 0x58 object and the 0x20 name.

Consequences [I]:

- **The pre-free window is closed by the drain gate.** The parent's wake-path reads of
  `evf+0x48` (DESTROYED), the count decrement at `evf+0x4c`, and any `evf+0x00` flag
  copyout all complete before the child's free, because the child cannot leave step 4
  until the count reaches 0. This is consistent with the observed "no panic" behavior:
  the common case never touches freed memory.
- **The post-free window is in the sys542 wrapper, not in the helper.** Anything the
  sys542 handler does *after* the wait helper returns — re-validation of the evf id, a
  second lock/unlock on `evf+0x20` (a write into freed memory), reading the name pointer
  for error reporting, or the copyout of event flags to the 5th syscall arg — runs in a
  race against the child's free. The helper decompilation does not contain the wrapper,
  so this is the open question, not a settled fact.
- **The +0x49 disabled byte** (bit 0x10) is checked by set but its writer is not in the
  committed set; if destroy (or the wrapper) sets it before the wake, the parent's
  return path may early-exit — shrinking or widening the read surface depending on where
  the copyout sits.
- **The waiter element is a second reclaim target.** It is allocated at evf_wait entry
  (zone unknown — not in the committed data) and freed at wait exit, i.e. *after* the
  count decrement and possibly *after* the child's object free. Delayed wake-queue or
  softdep worklist operations on the waiter (the `maybe_softdep_flushworklist` call sites
  visible in both list-corruption paths) would then touch a freed element. Probes
  `69h`/`69h2` (`probes/phase16_kwrite/`) already measure slab size classes via the
  sys-624 page-fault counter and drain UMA caches with 4096-object sprays — the same
  machinery applies to the evf and waiter zones.
- **Lock-identity question:** destroy's drain uses `cv_wait_sig(cv=evf+0x28, lock=evf+0x08)`
  while the list walk holds `evf+0x20`. Either the evf carries two locks (0x08 and 0x20)
  or the decompiler mis-attributed the argument. If 0x08 is a real lock field, a
  cross-zone spray that controls `evf+0x08` after the object free but before a delayed
  `cv_wait_sig` would feed an attacker-controlled lock pointer into `mtx_lock` — a
  kernel dereference of a chosen pointer. Unverified; requires the wrapper.

## 4. What this does NOT prove

- No UAF is demonstrated. No post-free access is measured. No kernel read, write,
  corruption, or panic is claimed.
- The 14.22 layout is not established as the 14.00/14.10 layout. Offsets must be
  re-verified per firmware before any payload is built against them (the committed
  14.00 size measurements agree, which is necessary, not sufficient).
- The sys542 wrapper behavior is unknown. Every window identified in §3 is a hypothesis
  to be discriminated by the probes below, not a finding.

## 5. Proposed bench probes (Lua, 14.00 bench) — for maintainer review

All three reuse the proven 14.00 race scaffold (parent `evf_wait`, child `evf_delete`,
socketpair gates; see `HANDOFF_2026-12-05.md`). No new syscalls beyond the already-proven
538/539/542/557/558 set.

- **E1 — post-free read surface (CRASH_CLASS: LOW).** Parent blocks in `542(id, 1, 0x11, 0, outbuf)`;
  child deletes; child immediately re-creates evf objects with distinct `initial_bits`
  patterns (same-zone, evf_create's user bits land at known offsets) and reads the
  parent's `outbuf` + return code after each of N spray rounds. If the returned error or
  copied-out flag value tracks the spray pattern, the sys542 wrapper read happens
  post-free. Negative result (constant values) closes the copyout hypothesis and narrows
  the window to lock-only access.
- **E2 — waiter-element zone identification (CRASH_CLASS: LOW).** Reuse `69h`'s
  sys-624 counter: create evf objects until a page fills, then measure the 624 delta
  around a single `542` block/exit cycle to separate (a) evf object allocation, (b) waiter
  element allocation, (c) the two frees' order. Yields the waiter's size class and the
  exact free sequence needed to design the cross-zone spray.
- **E3 — +0x08 lock identity (CRASH_CLASS: HIGH, run last, single attempt per boot).**
  After delete+free, spray the evf zone so the reclaimed slot's +0x08 qword holds a
  canary (mapped user page address). If the child's own delayed `cv_wait_sig`/`mtx_lock`
  dereferences it, the child faults observably (or hangs) while the parent returns
  cleanly — a crash-side-channel discriminator for the two-lock hypothesis. Stopping
  rule: first fault or 3 clean boots, then stop.

Sequencing: E1 → E2 → (only if E1/E2 stay ambiguous) E3. E3 is the only HIGH-crash probe
and is intentionally last because it is the only one that can take the game process down
mid-race.

## References

- `details/kernel-decomp/decomp_syscalls_p10a/evf_{set,trywait,destroy,cancel}*.c` (14.22)
- `findings/state/HANDOFF_2026-12-05.md` (14.00 bench ABI + race results, [M] citations)
- `probes/phase16_kwrite/69h_zone_size_map.lua`, `69h2_evf_namedobj_volume_spray.lua`
- `JAILBREAK_CHAIN_14_10.md` (evidence-gate rules), `CONTRIBUTING.md` (grades)
