# OPMC/PMU reconciliation: sys 563–567 and sys 625–626 on 14.10

**Date:** 2026-12-16
**Question:** is the sys 563-567 OPMC / sys 625-626 PMU block a stub or a working
per-thread performance-counter path on 14.10, and does the TODO.md:162 side-channel
item stand?
**Scope:** static / committed-capture only. No console was contacted. Verdicts on
committed captures are grade **M** (what the captures show); kernel-statics claims
are grade **S**.

## 0. Bottom line

- **The OPMC block is a WORKING per-thread PMU, not a stub.** sys 567's correct ABI
  is (TID, counter_index, out_ptr), found 2026-10-19 in probe 94a: with the caller's
  own TID it returns 0 and writes the counter for idx 0-5, and it discriminates
  errors (ESRCH for TID 0 / PID / bogus TID, EINVAL for idx 6). Probe 94aB the same
  evening confirmed a real hardware counter: enable → configure ctl 0xC0 → zero →
  workload → read gave `0x934CA8` after 100 sys-624 calls and `0x104C62` after 10
  (linear scaling), and counter state persisted across disable (ctr0 held
  `0x1D88E1`).
- **The 177b-177d "all -1" results are not stub evidence.** Those probes never
  tried the (TID, idx, ptr) shape; every -1 they measured is the ESRCH/EINVAL
  behaviour 94aA already characterised for non-TID argument shapes. They remain
  valid only as arg-surface measurements for 563-566.
- **sys 626 is a command dispatcher** (796a-d): cmd5 reads one counter, cmd6 writes
  four live counters per page that advance with wall time. Statics show **no auth
  gate** on 625/626 (pass9).
- **The named-MSR wall stands.** LSTAR/GS_BASE/EFER are unreachable by
  construction — the kernel computes the MSR number, it does not take one
  (Finding 97). That was never the side-channel question.
- **The TODO.md:162 premise is half stale.** The "correct args not proven" clause
  is answered (94aA/B + Finding 97 statics). The side-channel *value* is unassessed:
  four residual bench-only questions remain (§3).
- **Two SYSENT_PRESENCE bullets are wrong** in their current wording ("silent-success
  stub shape", "no read path"); corrected text in §4.

## 1. Timeline and precedence

| When | Probe | What it did | Standing |
|------|-------|-------------|----------|
| 2026-10-18 08:34 | 54i | 567(PID, idx, out) → -1 for all six slots | Explained: arg1 must be TID, not PID (ESRCH). Superseded by 94a. |
| 2026-10-18 09:09 | 54k | 626/567 with named-MSR shapes → all -1 | True for MSR shapes; superseded on 626 semantics by 796a-d. |
| 2026-10-19 18:53 | 94a | Found correct 567 ABI (TID, idx, out_ptr); error discrimination | Authoritative on 567 semantics. |
| 2026-10-19 18:54 | 94aB/C | Full PMU cycle; hardware counter counting with linear scaling; state persists across disable | Authoritative on 563-566 statefulness. |
| 2026-10-20 19:12-19:17 | 177b/c/d | Re-probed the block, never used the TID shape → all 567 calls -1 | Superseded on 567 semantics; valid only as 563-566 arg/value surface. |
| 2026-10-26 10:57-10:59 | 796a-d | 626 is a command dispatcher; cmd5 read, cmd6 four live counters | Authoritative on 626; supersede 54k/54a2 on that question. |

Precedence: **94a/94aB/94aC supersede 54i and 177b/c/d on the 567 question;
796a-d supersede 54k and 54a2 on the 626 question.**

## 2. Established facts

| # | Fact | Evidence (file:line) |
|---|------|----------------------|
| F1 | **sys 567 correct layout is (TID, index, out_ptr), narg 3.** With the caller's own TID it returns 0 and writes the counter for idx 0–5 (six counters). | `details/phase17_new_vectors/94a_pmu_counter_read_20261019_185318.txt:11-17` (TID=102080, idx 0–5 all `ret=0x0 ... *** SUCCESS ***`); re-confirmed `details/phase17_new_vectors/94a_pmu_counter_read_20261020_151807.txt:11-17` (TID=101721, idx 0–5 success, idx 0/1 hold live value `0x1E4E5AC0`) |
| F2 | **567 discriminates errors:** TID=0 → -1, TID=PID → -1, idx=6 → -1 (EINVAL class), TID=99999 → -1 (ESRCH class). A real lookup with bounds checking, not a stub. | `94a_..._185318.txt:19-30` ([A3] TID=0 ret=-1; [A4] TID=PID ret=-1; [A5] idx=6 ret=-1; [A6] TID=99999 ret=-1) |
| F3 | **Full PMU cycle works and counters count.** disable→configure idx0=0xC0 (retired instructions)→zero→enable→workload→read: counter 0 = `0x934CA8` after 100 sys-624 calls ("COUNTER IS COUNTING"); re-zero + 10 calls → `0x104C62` ("LINEAR SCALING = HARDWARE COUNTER CONFIRMED"). | `details/phase17_new_vectors/94a_pmu_counter_read_sectionB_20261019_185403.txt:8-26` |
| F4 | **State is kept in the disabled state:** after disable, counter 0 still reads `0x1D88E1` while idx 1–5 read 0. 563–566 are *not* silent no-ops. | `94a_..._sectionB_..._185403.txt:27-34` ([B9]/[B10]) |
| F5 | **Per-syscall instruction counts are measurable and low-jitter** (94a Section C): getpid ~263.9k (jitter 1.0%), sys624 ~263.9k (0.3%), sysctl ~521k (0.4%), mmap ~271.5k (0.3%). sys 564/587 measured 0 on some trials. | `details/phase17_new_vectors/94a_pmu_counter_read_sectionC_20261019_185403.txt:7-40` |
| F6 | **177b arg surface:** 563(0)=0, 563(1)=-1, 563(page,0x400)=-1 (arg1 must be 0); 565/566 accept idx 0–4 with val (565 idx0 `ret=0`; 566 idx0 `ret=0`), idx 1–7 → -1 in that run; **every 567 shape tried there returns -1** — but none of those shapes is (TID,idx,ptr): they are (idx,ptr,0), (ptr,idx,0), (idx,0,0), (idx,1,0), (idx,0,ptr). | `details/phase17_new_vectors/177b_opmc_establish_20261020_191252.txt:4-27` |
| F7 | **177b shows 566(0, 24225) later returning -1** in a re-probe after 563 state fiddling, and page[0] unchanged — i.e. 177b never established the enable/workload precondition, and its set_ctr success/failure flipped with state. | `177b_..._191252.txt:29-32` |
| F8 | **177c value surface:** 563 accepts all 11 values for arg2 (v=0..0xFFFFFFFF) `ret=0`; 564 same (11/11); 565 accepts only v∈{0,1,2,3,4} (5/11); 566 accepts {0,1,2,3,4,0xFFFFFFFF} (6/11). 567 again tried only non-TID shapes ((page,len), header shapes, (0,page,len)) — all -1. | `details/phase17_new_vectors/177c_opmc_value_surface_20261020_191711.txt:5-16,19-30,33-44,47-58,61-67` |
| F9 | **177d:** enable/disable idempotent (`ret=0` repeatedly); 567(0,0) returns -1 even right after enable+set_ctl+set_ctr — consistent with F1/F2 (TID 0 is invalid, ESRCH), **not** with "no read path". | `details/phase17_new_vectors/177d_opmc_state_20261020_191735.txt:4-21` |
| F10 | **sys 626 is a command dispatcher, not an MSR-index reader.** cmd=5 with (arg2=0, idx=0..3, out, arg5=0) reads one counter (returns 0, writes 8 bytes, all zeros in 796a/b because the bank wasn't enabled); idx 4–8 → -1; arg2≠0 → -1; NULL/unmapped out → -1 (real copyout). | `details/phase17_new_vectors/796a_sys626_msr_read_20261026_105730.txt:8,12-26`; `796b_sys626_source_20261026_105806.txt:8,17-27` |
| F11 | **626 cmd=6 with (0,0,p4,p5) writes four live 32-bit counters per page** at offsets 0/8/0x10/0x18; values advance between calls in step with wall time (`405E7113 → 405ED0DA → 46DC0497…`); idx≠0 → -1; either pointer NULL/unmapped → -1. | `796c_sys626_values_20261026_105912.txt:9-23`; `796d_sys626_cmd6_shape_20261026_105940.txt:4-30`; analysis `findings/FINDINGS.md:1671-1674` |
| F12 | **Named-MSR wall stands.** 54k: 626(TSC/APIC_BASE/SYSENTER_EIP/EFER/STAR/LSTAR/CSTAR/SFMASK/FS_BASE/GS_BASE/KERNEL_GS_BASE) all -1 across two layouts; 567 with MSR-shaped args (flat and struct) all -1. 54a2 (per `findings/DEAD_ENDS.md:61`): cmd=1 -1 for all 16 PMC indices. Finding 97's disassembly shows the kernel *computes* the MSR (`(idx*2)|0xc0010241` or `idx*2+0xc0010189`), so LSTAR/GS_BASE/EFER are unreachable by construction. | `details/54k_sys649_deep_and_rdmsr_20261018_090952.txt:29-52,68-73`; `findings/DEAD_ENDS.md:61,63`; `findings/FINDINGS.md:1641-1651,1687-1689` |
| F13 | **54i used PID, not TID** — `567(pid=79, idx, out)` → -1 for all six slots before/after enable. This is the same ESRCH failure 94aA [A4] measured; 54i is *explained and superseded* by 94a, not contradicted. | `details/54i_sys567_pmc_read_20261018_083439.txt:5,12-17,30` vs `94a_..._185318.txt:23-25` |
| F14 | **Kernel-side semantics of 567** (13.60 static, quoted in Finding 97): arg1 = TID via `thr_lookup`, arg2 ≤ 5, target thread must be the caller with `[thr+0x380]==1` and `[thr+0x400]==4`; then reads MSR `0xc0010201`. It is a per-thread counter query. | `findings/FINDINGS.md:1692-1695` |
| F15 | Static review: 563/565/566 require auth ID `0x4800000000010003` (+`…811f80` for another pid; none for own threads); counter index 0..5 (−1 = all) checked before indexing `pcb+0x160/0x190`; ctl value masked. 625/626 have **no** credential check. | `findings/kernel/agent_syscalls_pass9.md:44-45,336` (table row), `findings/kernel/agent_syscalls_pass9.md:34-37,87-90` |
| F16 | 92a Section D: core PMC setup via 563–566 all ret=0; L2 PMC via sys 625 cmds 17–23 OK; counter write `0xDEADBEEF` ret=0. Orthogonal bank (L2), no read-back shown. | `details/92a_pmu_hardware_exploit_D_20261020_171914.txt:6-25` |
| F17 | `details/pmu_diag_20261020_173358.txt` is a **0-byte file** — carries no evidence either way. | read_file on the path: `total_lines: 0, file_size: 0` |

## 3. What the TODO item becomes

**Close the "correct args not proven" clause.** The correct args were found and
proven on committed captures: (TID, counter_index, output_ptr) with the caller's
own TID (94aA, F1; counting hardware counters with linear scaling and persistent
state in 94aB, F3/F4), with the semantics confirmed statically in Finding 97
(`findings/FINDINGS.md:1692-1695`: arg1 via `thr_lookup`, fixed per-thread MSR
`0xc0010201`). The error surface is fully characterised (F2).

**Re-scope the open item to the side-channel *value*, which is unassessed.** Four
residual bench-only questions:

1. **Foreign-TID observation.** 94aA only ever read the caller's own TID. Statics
   say the target thread must be the caller (`[thr+0x380]==1` / `[thr+0x400]==4`,
   FINDINGS.md:1693-1695), but no capture has ever passed another *live* thread's
   TID. This decides whether 567 can observe a victim at all.
2. **Secret-dependent workload separation.** Every measured workload is fixed and
   deterministic (94aB/C); no capture runs a secret-dependent path and measures
   whether the counter separates the two cases above the 0.3-1.0% jitter floor.
3. **Event-select semantics.** Only ctl `0xC0` (retired instructions) has been
   measured. No capture maps other ctl values (565 accepts idx 0-4; mask per
   pass9:336) to cache-miss/branch/TLB events — the ones that actually leak.
4. **626 cmd6 counter scope.** cmd6 returns four live counters with no credential
   check (F11, F15). Whether they observe *per-core/system-wide* or only
   *per-process* activity is untested — the most promising residual channel and
   the only one whose statics (no auth gate) don't already bound it to self.

## 4. Citation conflicts corrected

Two `findings/SYSENT_PRESENCE_14_10.md` bullets are contradicted by the committed
94a captures. (Edits to that file are applied separately; the correction text is
pinned here.)

**Target 1 — `SYSENT_PRESENCE_14_10.md:748-752`.** Current text:

> "- **563-566 return `0`: `opmc_enable`, `opmc_disable`, `opmc_set_ctl`, `opmc_set_ctr`.**
>   Probed in 177b-177d: argument one must be 0, argument two is ignored (enable/disable) or
>   range-checked to `{0..4}` (set_ctl/set_ctr), no call keeps state (enable answers `0` on four
>   consecutive calls) and none writes a buffer. That is the silent-success stub shape, not a
>   reachable MSR path."

Contradicted by F3/F4 (94aB): enable/configure/zero all ret=0 *and* counter 0
subsequently counts `0x934CA8` and retains `0x1D88E1` after disable — state is
kept, counters are real hardware. "No call keeps state" and "silent-success stub
shape" are false; 177d's enable-idempotence was misread as statelessness. Dated
correction:

> "**Corrected 2026-12-16:** 94aB (2026-10-19) runs the full cycle — 563 enable, 565 ctl=0xC0, 566
> zero, workload, 567 read — and counter 0 counts retired instructions with linear scaling and
> holds its value across 564 disable (`details/phase17_new_vectors/
> 94a_pmu_counter_read_sectionB_20261019_185403.txt`). 563-566 are a working per-thread PMU control
> path, not stubs; the 'no state' reading of 177d was enable idempotence."

**Target 2 — `SYSENT_PRESENCE_14_10.md:753-754`.** Current text:

> "- **567 `opmc_get_ctr` returns `-1`** for all 12 argument layouts tried, including buffered and
>   size-and-version header shapes, and has never written a byte. The block has no read path."

Contradicted by F1 (94aA: ret=0, six counters, own TID; live value `0x1E4E5AC0`
written) and statically by F14 (`thr_lookup` + fixed `0xc0010201` read).
"Never written a byte" and "no read path" are false; the 12 layouts simply never
included the (TID, idx, ptr) shape. Dated correction:

> "**Corrected 2026-12-16:** the working layout is (TID, counter_index, out_ptr) with the caller's
> own TID (94aA, 2026-10-19): ret=0 for idx 0-5, ESRCH for TID 0/PID/bogus, EINVAL for idx 6
> (`details/phase17_new_vectors/94a_pmu_counter_read_20261019_185318.txt`); semantics confirmed
> statically in Finding 97. All non-TID layouts (177b/177c) do return -1."

Note: the isolation-sweep table rows (`SYSENT_PRESENCE_14_10.md:570` 567,
`:628` 626) are true *as sweep rows*; their `return 0/-1` cells must not be read
as semantic verdicts. The correction belongs in the prose bullets.

## 5. Non-evidence and grading notes

- `details/pmu_diag_20261020_173358.txt` is a **0-byte** capture: it carries no
  evidence either way (F17). Any INDEX row for it stays grade `?` or is annotated
  "0-byte capture, no evidence".
- The grade-`?` INDEX rows for the probes below are upgraded to grade **M** by the
  accompanying `tools/state.py` rows (drafted in the analysis report; the INDEX
  edits themselves are applied separately):

| Probe | Capture | Grade |
|-------|---------|-------|
| 94a (A) | `details/phase17_new_vectors/94a_pmu_counter_read_20261019_185318.txt` | M |
| 94a (B) | `details/phase17_new_vectors/94a_pmu_counter_read_sectionB_20261019_185403.txt` | M |
| 94a (C) | `details/phase17_new_vectors/94a_pmu_counter_read_sectionC_20261019_185403.txt` | M |
| 177b | `details/phase17_new_vectors/177b_opmc_establish_20261020_191252.txt` | M |
| 177c | `details/phase17_new_vectors/177c_opmc_value_surface_20261020_191711.txt` | M |
| 177d | `details/phase17_new_vectors/177d_opmc_state_20261020_191735.txt` | M |
| 796a | `details/phase17_new_vectors/796a_sys626_msr_read_20261026_105730.txt` | M |
| 796b | `details/phase17_new_vectors/796b_sys626_source_20261026_105806.txt` | M |
| 796c | `details/phase17_new_vectors/796c_sys626_values_20261026_105912.txt` | M |
| 796d | `details/phase17_new_vectors/796d_sys626_cmd6_shape_20261026_105940.txt` | M |
| 54i | `details/54i_sys567_pmc_read_20261018_083439.txt` | M (with supersession note: PID vs TID) |
| 54k | `details/54k_sys649_deep_and_rdmsr_20261018_090952.txt` | M (named-MSR wall; 626 arg1 later shown to be a command) |
| 92a (D) | `details/92a_pmu_hardware_exploit_D_20261020_171914.txt` | M (narrow: L2 bank, no read-back) |
| pmu_diag | `details/pmu_diag_20261020_173358.txt` | stays `?` — 0-byte, no evidence |
