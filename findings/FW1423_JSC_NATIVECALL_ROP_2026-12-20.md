# FW 14.23 WebProcess: forged-E native calls, longjmp ROP, and raw syscalls (JSC / PR #404)

Status: measured on PS5 Pro, FW 14.23, WebKit 605.1.15 (User's Guide WebView).
Follow-up to PR #404 (FontSeg ARW + JSC native-call primitive; docs re-landed via #405).
Evidence grades: **[M]** measured on-console (beacon run id given), **[S]** static/source, **[I]** inference.
Raw per-run capture rows are local-only (`recon/captures/` is gitignored); run ids `r00xx` below refer to the 2026-12-20 session capture (payload probes DQ31–DQ54).

## 1. Result summary

| Capability | Status | Key evidence |
|---|---|---|
| Arbitrary 64-bit read/write of readable/writable data pages (FontSeg ARW) | [M] | r0074–r0100; module data/GOT/heap readable, code pages fault (r0092) |
| `addrof(JSObject)` via `probeArr[1]` raw slot | [M] | r0093 `DQ49_FH` raw=`008b2a20:10` |
| Forged-E native call on a warmed `op_call` site | [M] | r0074 `DQ33_FRESH`, `DQ33_RET`, `DQ33_ZST`; r0085 `DQ42_G347` |
| Longjmp pivot: RIP/RSP/RBX/RBP/R12–R15 control | [M] | r0080 `DQ38` hang; r0081 `DQ39` hang |
| ROP gadget chain in LLInt blob (w18-relative stable offsets) | [M] | r0075 SUB50/RA10/RDISUB50; r0080 POP_RBP; r0081 POP_RSI+B_EDX |
| `mprotect` primitive via GOT slot 347 | [M] | r0085 g347=-1 on bad args; r0086 prot=0 succeeds; r0087 prot=5 fails |
| Raw syscall: RAX control + `syscall; ret` | [M] | r0096/r0097 `DQ51` hang after raw `getpid` (nr 20) |
| New executable memory / shellcode | **blocked** | module text XOM [M]; W^X VM invariant [S/I + M prot=5 fail]; JIT disabled [M] |
| `sigreturn(417)` full-frame install | **open** | r0098–r0100 OOM; gate/ABI unresolved |

No userland path to executable memory was found: anonymous and file-backed mappings cannot gain `PROT_EXEC`,
module `.text` is execute-only, and JSC JIT never leaves the shared InterpreterThunk. The working ceiling is
therefore arbitrary native code reuse (forged-E calls + longjmp ROP + raw syscalls), not custom shellcode.

## 2. Primitives and contracts

### 2.1 FontSeg ARW, GOT base, slot map

- ARW mechanism: corrupt a DataView backing pointer through `s3Put64(bVecAddr, addr)` and read/write 8 bytes
  via `bView[0..7]`; works for any mapped readable/writable data address [M].
- WebKit module base `M = fModVal`; GOT base `gb = M + 0x3352240` (slot `p` at `gb + p*8`) [M, r0074].
- Slot numbering: payload `p` = 13.60 JMPREL index `p-1` (`+1` off-by-one vs 13.60 JMPREL index directly) [M].
- GOT pages (gb offset 0x240 in its page):
  - slots 0..439 -> page A (`M+0x3352000`)
  - slots 440..951 -> page B (`M+0x3353000`, mapped; verified through slot 669)
  - slots >= 952 -> page C (`M+0x3354000`) **unmapped**; reading slot 1190 (r0088) or slot 976 (r0089)
    kills the process [M]. Never read slots >= 952.

Behaviourally confirmed payload slots on 14.23 [M]: 6 `__cxa_guard_release`, 7 strlen, 13 close, 14 `__error`,
15 getpid, 63 snprintf, 93 `__isnan`, 94 strcmp, 336 fputs, 337 clock_gettime, 339 setvbuf, 340 time,
347 mprotect, 393 sleep, 476 pthread_cond_broadcast, 477 sched_yield, 664 longjmp, 669 setjmp,
1232 memcpy, 1233 memmove, 1234 memset, 1231 tanh.
Expected from the +1 NID map but **not** individually behaviour-tested [S]: 23 munmap, 396 open, 397 read,
449 write, 456 pthread_create.
NID check formula [S/M]: `nid(name) = base64( reverse( sha1(name + salt)[:8] ) )`, salt
`518D64A635DED8C1E6B039B1C3E55230`, `'/' -> '-'`, no padding.

### 2.2 Forged-E native call (warmed `op_call` site)

`Math.cos(0)` is a native JSFunction (`jf = fIfCos.jf`) whose `NativeExecutable` is `nx = fIfCos.nx`;
`nx+0x18` is the arity-check call entry `w18` (`nx` layout: +0x08/+0x10 JITCode objects, +0x18/+0x20 call/construct
arity-check code pointers, +0x28 `m_function`, +0x30 `m_constructor`, +0x40 name).

Contract [M, r0074/r0084/r0085]:
- Warm **one** `op_call` bytecode site in a loop with 2 normal calls -> CallLinkInfo is monomorphic and its cached
  destination is w18 (LLInt `nativeCallTrampoline`).
- Arm `jf+0x10 = A` (`m_scope`), `jf+0x18 = E` (`m_executableOrRareData`; must be even, no rareData tag).
- Call the same site again: w18 reads `rdx = [jf+0x18] = E`, `rdi = A`, `rsi = cfr`, and calls `[E+0x28]`
  (`NativeExecutable::m_function`).
- At target entry: `rdi = A`, `rsi = cfr` (caller CallFrame), `rdx = E`, **`rax = jf` on the warm path**.
- Post-call, LLInt `nativeCallTrampoline` reloads `callee = [cfr+0x18]`, `m_scope = [callee+0x10] = A`,
  `vm = [A+0x38]`, checks `[vm+0x28] == 0` (VM exception). Therefore **`A` must be writable and `[A+0x38]` must
  equal the real VM pointer before and after the target call** [M, r0039–r0074].
- Returning to JS: raw RAX becomes the JS return value; raw 0 (Empty) is safe to store in `probeArr[1]`
  (r0074 `DQ33_ZST` raw=`0:0`). Storing low/unmapped cell-like raw values crashes the GC write barrier
  (r0075 ADDEAX crash) [M].
- Fresh (un-linked) site path goes through C++ `setUpCall` and requires a structurally valid ExecutableBase
  (a full copy of `nx` into `E` works, returning raw `w18`; zeroed `E` crashes) [M, r0064 vs r0074].

### 2.3 Longjmp pivot and G1

`longjmp(env, val)` via forged-E: put `[E+0x28] = g664 (longjmp)` and arm `jf+0x10 = env` (so `rdi = env`,
`[env+0x38] = vm` for the pre-call check) [M, r0058/r0061].

`jmp_buf` layout [M, r0058/r0061]:
- +0x00 saved RIP; +0x08 RBX; +0x10 saved RSP; +0x18 RBP; +0x20 R12; +0x28 R13; +0x30 R14; +0x38 R15;
  +0x40 FCW (0x037f); +0x44 MXCSR (0x1f80); +0x48 sigmask (16 zero bytes).
- Longjmp restores RIP/RSP/RBX/RBP/R12–R15 and FCW/MXCSR; it does not restore RDI/RSI/RDX to useful controlled
  values (RDI after longjmp is small/mxcsr-derived [M]; 14.23 longjmp internal offsets +0x24/+0x46 do not match the
  14.10 dump [M, r0062/r0072]).

`G1 = g669 + 0x1b` [M, r0061/r0080]:
`pop rdi; mov rcx,rdi; mov rdx,[rsp]; mov [rcx],rdx; mov [rcx+8],rbx; mov [rcx+0x10],rsp; mov [rcx+0x18],rbp;
mov [rcx+0x20],r12; mov [rcx+0x28],r13; mov [rcx+0x30],r14; mov [rcx+0x38],r15; fnstcw [rcx+0x40];
stmxcsr [rcx+0x44]; xor eax,eax; ret`.
- Requires `[rdi]` writable (writes a 0x48-byte capture) and is entered with `rsp` on a controlled fake stack:
  pops RDI = next stack qword, reads RDX = following qword (capture early return), rets to the same qword.
- Other verified entry points in the same function: `g669+0x48` = `xor rax,rax; ret`, `g669+0x4c` = `ret` [M, r0074].

Base chain (all [M]): `longjmp -> G1 -> B_RDISUB50 -> POP_RBP -> sleep` hangs (r0080); inserting
`POP_RSI -> B_EDX` with RSI=vm hangs (r0081); double-POP_RSI chain reaches `g347 mprotect` (r0084–r0087).

### 2.4 w18 identity and validated LLInt-blob gadgets

- `w18 = M + 0x2ad4cc9` [M, r0074 `w18rva=0x2ad4cc9`].
- 13.60 dump has `nativeCallTrampoline` at RVA `0x2ad5d29`; delta `-0x1060`. Relative to w18, the LLInt blob and
  post-blob tail offsets from the 13.60 dump are stable on 14.23 [M, validated by gadget execution].

| Gadget | w18-relative | Semantics | Validated |
|---|---:|---|---|
| SUB50 | -127076 | `sub rax,0x50; ret` | r0075 |
| RDISUB50 | -127079 | `mov rax,rdi; sub rax,0x50; ret` | r0075 |
| RA10 | -110324 | `mov rax,0xa; mov rsp,rbp; pop rbp; ret` | r0075 |
| B_EDX | -127239 | `mov edx,[rax+0x10]; mov [rsi+0x9cf0],rdx; mov rsp,rbp; pop rbp; ret` | r0081 |
| POP_RBP | +0x49 | `pop rbp; ret` | r0080 |
| RAXG | +21452 | `mov eax,ebx; pop rbx; pop r14; pop rbp; ret` | r0097 |
| POP_RSI | +21456 | `pop rsi; pop rbp; ret` (tail of .text) | r0081 |
| G_EDI | -35762 | `mov edi,dword [rbp-8]; mov rsp,rbp; pop rbp; ret` | [S] |
| G_RSI | -35766 | `mov esi,dword [rbp-0x10]; mov r15,[rbp-8]; mov rsp,rbp; pop rbp; ret` | [S] |
| (G_RSI backup) | -62761 | same pattern | [S] |
| SYSCALL | `g15+7` | `syscall; ret` inside posix getpid stub | r0097 |

Notes:
- B_EDX writes a zero-extended 32-bit value (`mov edx,[...]`) to `[rsi+0x9cf0]`; with RDISUB50 setting
  `rax = rdi-0x50`, the source dword is `[rdi-0x40]` (used for `prot` values) [M, r0081–r0087].
- G1 is not w18-relative (it lives in libc setjmp); no 64-bit `pop rdi` or `mov rdi, r64` exists in the scanned
  LLInt blob region [S].

### 2.5 Raw syscall primitive

- Posix GOT stubs are `mov rax, imm32; syscall; ret`; `g15+7` is `syscall; ret` (same +7 stub layout used by
  earlier loader research) [M, r0097; S].
- RAX control: `longjmp` sets RBX from `env+0x08`; `RAXG (w18+21452)` does `mov eax,ebx` (zero-extends RBX) and
  pops a new RBX/R14/RBP, so RBX can be reloaded for repeated calls.
- Combined contract: RAX = 32-bit syscall nr; RDI = writable pointer via G1; RSI = arbitrary 64-bit via POP_RSI;
  RDX = 32-bit via B_EDX; RBX/RBP/R12–R15 via `jmp_buf`; RSP/RIP via chain.
- Validation [M, r0096 & r0097]: `longjmp(RBX=20) -> G1(rdi=page) -> RAXG -> g15+7 (getpid) -> ret [0x88]=g393
  sleep(page)`; both runs hung >100 s with no SURV/OOM. DQ51_PRE confirmed `raxg=w18+21452`, `sys=g15+7`.

## 3. Measurement log (selected exact beacons)

Run ids are capture `run` indices (r00xx).

- **r0074 (DQ33, [M])** `DQ33_0`: `match=1|M=25620000:00000008|w18rva=0x2ad4cc9|w18=280f4cc9:00000008|...`.
  `DQ33_RET`: `th=0|raw=008a92e0:00000010` (=jf at call). `DQ33_ZST`: `th=0|raw=00000000:00000000`
  (RAX=0 returning target + storing empty JSValue safe). `DQ33_FRESH`: `th=0|raw=280f4cc9:00000008` (=w18,
  fresh site with full copy of `nx` E).
- **r0075 (DQ34, [M])**: `SUB50 raw=008a9290:10` (=jf-0x50); `RA10 raw=0000000a:0`; `RDISUB50 raw=008901b0:10`
  (=scratch-0x50). All as expected.
- **r0080 (DQ38, [M])**: `DQ38_0` match=1; `DQ38_PRE` `page=00890000:10|br=38b51c62:8|sl=29398070:8|...`; then HANG
  (>20 s, no OOM): longjmp -> G1 -> B_RDISUB50 -> POP_RBP(w18+0x49) -> sleep(page) confirmed.
- **r0081 (DQ39, [M])**: `DQ39_PRE`: `p40=5|prsi=31402099:8|be=313ddbc2:8|vm9cf0=08004170:10|...`; HANG >20 s:
  `POP_RSI=w18+21456` valid, B_EDX valid with controlled RSI=vm (`[vm+0x9cf0]` write).
- **r0084 (DQ41, [M])**: `DQ41_PRE` all readbacks exact (`prsi`, `be`, `sa0=0x1000`, `sb0=g347`, `scr=0000feeb`),
  then OOM: chain reached `g347 mprotect(page,0x1000,5)` or shellcode; explained by r0087.
- **r0085 (DQ42, [M])**: `DQ42_G347 => th=0|raw=ffffffff:ffffffff` (g347 returns -1 on unaligned/garbage args,
  mprotect-like). `DQ42_PRE` + W0/W1 then HANG: same double-POP_RSI chain with `[0xB0]=g393 sleep` hangs with RDI=page.
- **r0086 (DQ43, [M])**: `DQ43_PRE ... sb0=353ecb80:8|sb8=00fc1e3b:8|sc0=00898000:10|sc8=353f8070:8|p40=0|...`;
  OOM after W1. `mprotect(page,0x1000,0=PROT_NONE)` succeeded; g347's own `ret` faulted reading `[page+0xB8]`.
- **r0087 (DQ44, [M])**: `DQ44_PRE ... p40=5|sb0=36bacb80|sb8=g1|sc0=page|sc8=g393`; W0/W1 normal, then HANG.
  `mprotect(page,0x1000,5=R|X)` failed; page stayed RW; G1 capture succeeded -> sleep(page) hang.
  Combined with r0086: `g347` is functional mprotect, removal of permissions succeeds, adding `PROT_EXEC`
  to this anonymous heap VMA is refused.
- **r0088–r0089 (DQ45/DQ46, [M])**: GOT page C fault: r0088 died on `rr64(gb+1190*8)`; r0089 died on slot 976.
- **r0092 (DQ48, [M])**: `DQ48_GP np=27` (unique pages from slots <=669); `DQ48_TRY0 a=284b5e70:8` sent, no
  `DQ48_R0` -> ARW read of libc `.text` (`longjmp` entry) faults: module text is XOM.
- **r0093 (DQ49, [M])**: `DQ49_FH hsum=50000|raw=008b2a20:10|fh=008b2a20:10`;
  `DQ49_FHD ... q3=0086ab80:10` (`m_executableOrRareData` = FunctionExecutable);
  `DQ49_EXD a=0086ab80:10|e0=000046b0:01000c00|e1=0077c4b0:00000010|e2=0|e3=0|e4=0|...`
  (`e1` = `m_jitCodeForCall` = 0x10_0077c4b0, non-null).
- **r0094/r0095 (DQ50, [M])**: `DQ50_JIT jit=0077c4b0:10|c60=007e7900:10`;
  `DQ50_JITD ... j0=28fa6408:8|j1=00000077:00000102|j2=288fd722:8|j3=0|j4=288fd959:8|j5=00000004:0000000d|...`
  -> JITCode is shared DirectJITCode InterpreterThunk: bytes at +0x08 `02` (JITType 2), `01` (Shared);
  code ptrs `0x8_288fd722`/`0x8_288fd959` lie in the WebKit LLInt blob; `m_executableMemory=0`.
  All beacons arrived ~1.25 s; process OOM'd ~10 s later.
- **r0096/r0097 (DQ51, [M])**: `DQ51_PRE ... g15=2c53fa50:8|raxg=0a696095:8|sys=2c53fa57:8|sl=2c54c070:8|
  s80=sys|s88=sl|e8=0x14|...`; W0/W1 raw `00000000:3ff20000`; HANG >38 s and >100 s.
  Proves `RAXG` + `g15+7` raw syscall path (getpid nr 20) and sleep(page) hang.
- **r0098 (DQ52, [M])**: `DQ52_PRE ... f48=1|fd0=00000000:003b003b|fe0=050e0070:8|fe8=43|ff0=202|ff8=00890900:10|
  g100=3b|g108=480|g110=10002|g118=20001|...`; OOM ~2 s after W1.
  Frame `+0xD0` held `0x003b003b00000001` (copied from an older getcontext dump), violating the `< 8` gate.
- **r0099 (DQ53, [M])**: `DQ53_PRE ... fd0=0|fe0=sl|fe8=43|ff0=202|ff8=SSP|g100=3b|...`; OOM ~1–2 s after W1.
- **r0100 (DQ54, [M])**: `DQ54_0 ver=54|match=1|...|g393=3b3d4070:8|...`;
  `DQ54_PRE ... fe0=09f05e3b:8 (=G1)|ff8=00894900:10|stk0=00894000:10|stkN=0`; OOM ~1 s after W1.
  Frame RIP=G1 with RSP=page+0x900 and stack `[0x900]=page, [0x908]=g393` (no dependence on GP restore) still
  did not hang.

## 4. Platform protections measured / inferred

- **Module `.text` is execute-only (XOM) in WebProcess** [M]: ARW reads of libc `g664` (r0092) and WebKit text
  fault; only data pages are readable/writable. The 14.10 research identifies the mechanism as PKU/PKRU-style
  execute-only (`findings/EXEC_ONLY_LIBKERNEL_14_10.md`).
- **W^X is a VM-layer invariant** [M for `mprotect(5)` on anon heap r0087; S for the rest from the 14.10 work]:
  `mmap` strips `PROT_EXEC` at creation, `max_protection` equals the stored (stripped) value, so `mprotect` can
  only remove permissions and cannot add X; `MAP_FIXED` over an execute-only page does not inherit X; no writable
  executable mapping exists (`findings/RWX_ORACLE_14_10.md`, `findings/CHANGELOG.md`).
- **JIT is disabled in WebProcess** [M]: after 50,000 calls of a simple JS function, `m_jitCodeForCall` is still
  the shared InterpreterThunk JITCode (JITType=InterpreterThunk, Shared, `m_executableMemory=0`, code pointers
  inside the LLInt blob) [r0094/r0095]. Consistent with Sony's closed-port `OSAllocatorPlayStation` asserting
  `!executable` [S], which makes `vm.computeCanUseJIT` false and disables all JIT tiers.
- Consequence: custom machine code cannot be introduced via anon mmap, file mmap, `mprotect`, `MAP_FIXED`, or JIT.
  Only existing executable module pages (callable, not readable/writable) can execute.

## 5. Open item: syscall 417 (`sigreturn`) frame install

Goal: obtain full 64-bit RDI/RSI/RDX/R8–R10/RIP/RSP via PS5 `sigreturn(417)` (earlier 14.10 notes: calling 417
with a valid 0x4c0 context record installs a user-supplied register frame; gates include `user+0xD0 < 8`,
`CS&3==3`, `RFLAGS & 0xFFFFFFFFFFDAB22A == live & mask`, `user+0x110 == 0x10002`,
`user+0x118 in {0x20001,0x20002}`, plus 422's `user+0x108 == 0x480`).

Attempts [M]: r0098 (D0 wrong), r0099 (D0=0, RIP=sleep, RDI=1, RSP=page+0x900), r0100 (RIP=G1, stack-based hang
independent of GP restore, `ver=54`). All OOM ~1–2 s after W1; no hang. Whether 417 rejects the frame on 14.23
(additional/different gate or handler ABI) or installs it and then faults on `iretq` is unresolved. Follow-up
would need a live `getcontext(421)` frame from the 14.23 WebProcess or an exfiltration channel from ROP.

## 6. Dead ends (do not repeat)

- **ARW reads of module code pages**: always fault (XOM/PKU). This kills runtime gadget mining of libc/libkernel
  and code-page patching. (r0092; earlier DQ27.)
- **mprotect(5)/(7) on anon heap/page**: always fails; `max_prot` lacks X (r0087). prot=0 works (r0086).
- **JIT compile / JIT spraying**: JIT disabled; `hotf` never leaves InterpreterThunk (r0094/r0095).
  (WebKit 7616 source's 1GB RWX pool is not reachable because PlayStation `OSAllocatorPlayStation` rejects
  executable allocations.)
- **GOT slots >= 952**: GOT page C is unmapped; reading slot 1190 / 976 kills the process (r0088/r0089).
- **14.10 libc internal offsets**: longjmp +0x24 / +0x46 do not match 14.23 (r0062/r0072); only longjmp entry
  (offset 0) and setjmp in-function offsets (+0x1b/+0x48/+0x4c) transfer.
- **Returning from setjmp through the forged-E trampoline**: setjmp's register capture overwrites `[A+0x38]`,
  so the LLInt trampoline's post-call VM reload dereferences garbage (r0073).
- **Calling `g15+7` (syscall) with garbage/invalid RAX**: kills the process (r0073 SYS7). Always set RAX to a
  valid syscall number first via RAXG.
- **Storing low/cell-like raw JSValues in `probeArr[1]`**: crashes the GC write barrier (r0075 ADDEAX);
  only 0/valid JSValues are safe to store (raw capture method: `probeArr[1]=rr; raw=rp64(bfProbe+8)`).

## 7. Open items / next steps

- Solve `sigreturn(417)` (live `getcontext(421)` frame, or a ROP exfil channel using raw `socket`/`connect`/`write`
  syscalls with G_EDI/POP_RSI/B_EDX) to settle the frame ABI and obtain full 64-bit argument registers.
- Longer term, custom shellcode requires a kernel/VM-level W^X bypass; the WebProcess userland cannot create or
  modify executable memory.
- Reproduce: harness is the FontSeg stage-0 + eval'd DQ probe payload from PR #404 (not included in this repo);
  the beacon lines quoted above are sufficient to re-derive every step.
