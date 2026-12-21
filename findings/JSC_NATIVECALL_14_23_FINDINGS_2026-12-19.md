# PS5 14.23 — JSC Native-Call Route Findings (2026-12-19)

Status: **paused** with full state documented. Target: retail PS5 on firmware **14.23**.
Harness: `recon/host/station.py --phase 08_krecon --variant sread2` (`PRESETS["sread2"] = {"groomCount":0,"sprayCount":2048,"sprayAt":4,"fastStages":1,"fastJsc":1}`), payload in `recon/agent/phases/08_krecon.js`.

Evidence grades: **[M]** = measured on retail 14.23 via beacon logs; **[S]** = derived from the public WebKit-1400 source (not Sony's exact build); **[I]** = inference or open hypothesis. Sanitized beacon excerpts are in `recon/evidence/jsc_nativecall_proof_20261219.jsonl`; full station captures stay local (`recon/captures/` is gitignored).

---

## 1. Executive summary

Working primitive:
- **Userland arbitrary R/W** via the CSSFontFace/FontRanges UAF (`sread2`, stages 0–3) — reliable when the same-origin iframe is NOT created early.
- **Arbitrary native entry call** on 14.23 via JSC `NativeExecutable::m_function` redirect:
  - `Math.cos(0)` after copying `Math.sin`'s `m_function` returns `0` instead of `1` (byte-exact redirect works).
  - Setting `Math.cos.m_function = GOT[14] getpid` survives (`surv=1`), restores cleanly.
  - No CFI blocker on this path (unlike FontFace `CallableWrapper` vcall/bind routes).

Blockers / unresolved:
- Need a **native RIP/RSP pivot** (longjmp or another path) before controlled syscall/kernel phase.
- `setjmp` capture via the host-JSFunction native call trampoline **cannot return safely** when `rdi` (= `JSFunction::m_scope`) is also the `jmp_buf`/fake-global target, because setjmp overwrites offset `+0x38` (R15 slot) which the trampoline re-reads as `JSGlobalObject::m_vm` after the call; on x86-64 LLInt r15 is `notCellMaskRegister` (invalid pointer) → crash.
- Forged `longjmp` attempts over main GO have crashed; station72 left `GO+0x38` (`m_vm`) intact so it likely reached `longjmp`, making the **actual 14.23 libc jmp_buf layout / pointer mangling** the top suspect. The 14.00 probe layout was assumed (`+0x00 RIP, +0x08 RBX, +0x10 RSP, +0x18 RBP, +0x20..0x38 R12..R15, +0x40 x87cw`, plaintext).
- Worker liveness oracle is **not usable** in this guide WebView (zero `KRECON_WORKER_ALIVE` beacons even after event loop yield with Blob+async XHR); rely on station beacons + user visual (frozen green vs crash).

---

## 2. ARW chain preconditions and hazards

- `06_fontseg`/`08_krecon` only run the ARW chain for `variant === 'sread2'`.
- Keep the **early heap allocation sequence unchanged**:
  - Do **not** create an iframe/realm before the stage0/1 triggers. Doing so shifts stage2 layout to `moff=700288`, `acc2=0x10_007df000`, magic count 251 or 0 (`FONTSEG_S2_RESULT ok=0|reason=no_magic` in station64). Proven good layout: `moff` 4.8–5.9M, `magic` ~1147–1706, `acc2` `0x10_002f2000` or `0x10_003f6000`.
  - Creating an iframe late (right after `FONTSEG_S2_PROBE`) **crashes the WebProcess** (station65) — no FNLEAK beacons.
- Current approach leaks only main-realm `Math.sin` / `Math.cos` via the stage2 `probeArr[1] = obj` oracle at `hitStr` (`FONTSEG_FNLEAK`). No iframe needed.
- Note `fjR64(addr,off)` returns a **single JS number** (not `[lo,hi]`). Treating it as an array makes `undefined >>> 0 == 0` (caused several false "restore zeros over GO" crashes). Use raw `s3Put64`+`bView` loops or split the number with `%` / `/` + `>>>0`.
- `fjW64`/`fSplit` call `Math.floor` (a host builtin). While `hostFunctionStructure` or `JSFunction::m_scope` is redirected, calling `Math.floor`/`fSplit`/`sb` can crash because it is itself a host call. Use host-free raw helpers (`fjW64Pair` after removing `Math.floor`, or inline `lensView[fVecIdx..]` + `bView[0..7]` writes).
- Worker disabled (`KRECON_JSC_WORKER res=off`); earlier Blob/network workers produced `res=started` but zero `KRECON_WORKER_ALIVE` beacons, even after `setTimeout(1200)` yielded the event loop.

---

## 3. Confirmed 14.23 JSC native-call primitive

### Leaks / call setup (station63–74, consistent)
- Stage2 `FONTSEG_FNLEAK` leaks:
  - `mainSin` `JSFunction` ≈ `0x10_008a1500`
  - `mainCos` `JSFunction` ≈ `0x10_008a12e0`
  (addresses vary slightly per run, same layout).
- `JSFunction` layout confirmed:
  - `+0x00`: JSCell header qword (low32 StructureID = `0x00005b40`, high32 type info `0x010e1a00`)
  - `+0x08`: `m_butterfly`
  - `+0x10`: `m_scope` = **main JSGlobalObject** (`0x10_004fce68` in all runs)
  - `+0x18`: `m_executableOrRareData` → `NativeExecutable`
  - `+0x20`: next cell header (JSFunction cell size is 0x20)
- `NativeExecutable` layout confirmed:
  - `+0x08`, `+0x10`: JITCode objects
  - `+0x18`, `+0x20`: shared call/construct thunk entrypoints (same for sin/cos)
  - `+0x28`: **`m_function`** (differs sin vs cos; byte-exact copy swaps behavior)
  - `+0x30`: another code ptr
  - `+0x40`: name string/other heap pointer
- Swap test: `Math.cos.m_function = Math.sin.m_function` → `Math.cos(0)` returns `0`; restore returns `1` (`KRECON_JSC_SWAP_POST ok=1`, `SWAP_RESTORE ok=1`).
- Getpid test: `Math.cos.m_function = GOT[14] getpid` → call survives; restore works (`KRECON_JSC_PID_POST surv=1`).
- Local alias helper `fjDoNatCall(){ return fCallFn(0); }` with `fCallFn = Math.cos` works with original Math.cos (`KRECON_JSC_ALIAS v=1|ok=1`) and was used for redirected calls.

### GOT slots (from 14.00 NID map, corroborated on 14.23 by low12/stability)
- GOT array base = `M + 0x3352240`; `M` from `fClientVt - 0x324db90` or `fPrimVt - 0x324db28`.
- Confirmed/used slots:
  - `GOT[14]` = `getpid` (libkernel, `libkernel+0xf890`)
  - `GOT[339]` = `time` (libc, `libc+0x64cb0`)
  - `GOT[392]` = `sleep`
  - `GOT[663]` = `longjmp`
  - `GOT[668]` = `setjmp`
  - `GOT[1231]` = `memcpy` (`GOT[1231] == GOT[339] - 0x9f30` guard; GOT page is RELRO).
- Low12 of `setjmp` (0x530) and `longjmp` (0xf20) matched 14.00 live addresses in every run, suggesting same libc offsets; slot identity is strongly likely but not NID-resolved live.

---

## 4. Host JSFunction call path — critical trampoline discovery

Source: `webkit-1400/.../Source/JavaScriptCore/llint/LowLevelInterpreter64.asm` (`nativeCallTrampoline`), `LLIntSlowPaths.cpp` (`setUpCall`/`handleHostCall`), `JSFunction.cpp`.

`Math.cos`/`Math.sin` are `JSFunction` cells with host `NativeExecutable`. In `setUpCall`, a host JSFunction takes:

```
executable->entrypointFor(kind, MustCheckArity)
  -> LLInt llint_native_call_trampoline
  -> nativeCallTrampoline(NativeExecutable::m_function)
```

Trampoline (conceptually):

```
a0 = Callee[cfr]                          ; JSFunction*
a2 = Callee::m_executableOrRareData       ; -> NativeExecutable
  (handle rareData tag if set)
a0 = JSFunction::m_scope[a0]              ; rdi = callee->m_scope (NOT structure()->globalObject!)
a1 = JSGlobalObject::m_vm[a0]             ; dereference m_scope+offset(m_vm)
storep cfr, VM::topCallFrame[a1]
a1 = cfr                                  ; rsi = CallFrame*
call m_function[a2]                       ; target(rdi=m_scope, rsi=cfr)
...
t3 = Callee[cfr]
t3 = JSFunction::m_scope[t3]
t3 = JSGlobalObject::m_vm[t3]             ; dereference m_scope+offset(m_vm) again!
btpnz VM::m_exception[t3], .handleException
functionEpilogue(); ret
```

Consequences (all confirmed by station crashes):
1. **rdi for target is `JSFunction::m_scope` (`jf+0x10`)**, not `Structure->m_globalObject`.
   - Redirecting `Structure->m_globalObject` (station73/74) did **not** change rdi; setjmp still received main GO.
2. The trampoline dereferences `m_scope + JSGlobalObject::m_vm offset` **before and after** the native call.
   - On our 14.23 build, `JSGlobalObject::m_vm` offset is **0x38** (verified from GO dump, see §5).
   - If `m_scope` is redirected to a fake buffer, that buffer must contain the real `VM*` at `+0x38` at call time.
   - On x86-64 LLInt, `r15 = notCellMaskRegister` (holds `JSValue::NotCellMask`-type constant). A jmp_buf written by setjmp stores saved R15 at `+0x38` (per 14.00 layout), so **setjmp overwrites the m_vm slot**; the trampoline's post-call `m_scope->m_vm` load then gets an invalid pointer and crashes at `VM::m_exception[...]`. This makes `setjmp` unable to return normally through this trampoline unless the call path is changed.
3. `handleHostCall` (LLIntSlowPaths.cpp) is the alternative non-JSFunction host path. It passes `asObject(callee)->globalObject()` (Structure field) and after the call uses caller CodeBlock's globalObject/vm (`LLINT_CALL_RETURN(globalObject=callerGO,...)`), with **no callee `m_scope->m_vm` reload**. If a reachable non-JSFunction native-callable object (e.g., JSCallbackFunction/API/DOM wrapper, or another object with Native CallData) can be used, setjmp capture with `Structure->m_globalObject = scratch` (scratch+0x38 = real VM) should return safely.
4. **14.00 warning (STATE.md p1225–p1227):** on 14.00, writing `m_scope` (`ifjf+0x10`) appeared to break subsequent calls even for a same-value no-op write. In hindsight that test may have crashed because m_scope was pointed at memory without a valid `m_vm` at +0x38, or because of their write primitive/GC. On 14.23, `m_scope` is confirmed as the actual rdi source, so the next resume test should validate a scratch `m_scope` redirect with a benign target (`getpid`) and valid `scratch+0x38 = real VM` before relying on it.

---

## 5. JSGlobalObject / Structure heap discoveries (station73/74)

### JSGlobalObject layout from live GO dump (main GO `0x10_004fce68`, station74)
First 32 qwords (`KRECON_GO_DUMP_0`), printed as `lo:hi` where value = `hi<<32 | lo`:

```
0x00: 00005520:022a3320   JSCell header (StructureID 0x5520, type info 0x022a3320)
0x08: 007de8b8:00000010   m_butterfly
0x10: 00000000:00000000   m_next (JSScope, null)
0x18: 0021c7f8:00000010   m_symbolTable
0x20: 0000011b:00000000   m_variables.m_size (0x11b)
0x28: 002f9500:00000010   m_variables.m_segments buffer
0x30: 00000015:00000012   m_segments m_size/m_capacity
0x38: 00200000:00000010   **m_vm = 0x10_00200000**
0x40: 00193788:00000010   m_globalThis
0x48: 003208a8:00000010
0x50: 00000000:00000000
...
```
- Offsets match WebKit-1400 layout: JSCell 0x00, JSObject butterfly 0x08, JSScope m_next 0x10, JSSymbolTableObject m_symbolTable 0x18, SegmentedVector m_variables 0x20..0x37 (size 0x18), `JSGlobalObject::m_vm` **0x38**, m_globalThis 0x40.
- Real VM pointer is at `GO+0x38` (observed `0x10_00200000` in stations73 and 74; read it at runtime rather than assume).
- HostFunctionStructure ID: mainCos/mainSin cell q0 low32 = `0x5b40`; `StructureID::encode` on PS5 uses 128MB-aligned structure heap, no shift (`PLATFORM(PLAYSTATION)` → `structureHeapAddressSize = 128MB`, `ENABLE_STRUCTURE_ID_WITH_SHIFT` only on Darwin ARM64). Structure address = `startOfStructureHeap + (structureID & 0x7ffffff)`.

### Structure heap base discovery (works in-process)
GO dump scanner (0x800 bytes read-only):
- Count 128MB-aligned bases of pointer-like qwords in GO dump, excluding cell heap base (`0x10_00000000`) and module-region bases (`0x8_..`/`0x9_..`).
- Station73/74 results:
  - `KRECON_GO_SCAN cellBase=0x10_00000000|structOff=0x5b40|best=0x10_08000000|cnt=18|ex=0x10_08008a30|sec=...|scnt=2|nb=19`
  - → structure heap base **0x10_08000000**, 18 raw `Structure*` pointers in GO (initialized `LazyProperty<JSGlobalObject, Structure>` fields).
- mainCos hostFunctionStructure address: `0x10_08000000 + 0x5b40 = 0x10_08005b40`.
- Structure memory scan (0x100 bytes) found `fGo` (`0x10_004fce68`) at offset **0x28 (40 decimal)**:
  - `KRECON_STRUCT found=1|addr=08005b40:00000010|mgoff=40`.
  - Structure dump starts `00004170:02000100,010e1a00:00000405,c0202190:00410041,009478a8:00000000,002bbfe8:00000010,004fce68:00000010,...` (q5 at 0x28 = m_globalObject; q6 at 0x30 = prototype etc.).
- This discovery is reliable and was reproduced in station73 and station74.

---

## 6. Station history (JSC route)

- **Station63** (local session 20261219-051043):
  - ARW ok; leaked mainSin/mainCos/ifrSin/ifrCos (iframe created early).
  - `KRECON_JSC_SWAP_PRE sinNx=007062a0|cosNx=00705d50|sinMf=2874b8a8|cosMf=2874b828|pre=1`
  - `KRECON_JSC_SWAP_POST pre=1|post=0|ok=1`; `SWAP_RESTORE val=1|ok=1`
  - `KRECON_JSC_PID_PRE target=2e72b890:00000008|old=2874b828:00000008`; `PID_POST surv=1`; `PID_RESTORE old=2874b828:00000008`
  - `KRECON_JSC_IFGO go=004f9a68:00000010` (iframe GO); `SETJMP_META setjmp=1e336530:00000008|longjmp=2bf56f20:00000008`; `SETJMP_PRE` then crash (iframe GO overwritten, old code allocated strings before restore).
- **Station64** (local session 20261219-053136): r0001/r0002 both `FONTSEG_S2_ANCHOR moff=700288|magic=0` → `no_magic`. Cause: early iframe creation shifted heap layout.
- **Station65** (local session 20261219-053511): iframe moved to right after `FONTSEG_S2_PROBE` restored good ARW layout (`moff=4823936|magic=1165`, `S2_PROBE` ok) but crashed with no FNLEAK beacons — creating iframe after corruption is fatal.
- **Station66** (local session 20261219-053907): iframe removed; ARW ok (`moff=5872512|magic=1147`), FNLEAK mainSin/mainCos ok, S3_ARW ok, worker res=started, swap/pid ok, `GO_META go=004fce68`, `SETJMP_PRE go=004fce68|fn=34696530`, crash no POST, zero worker beacons.
- **Station67** (local session 20261219-054720): added time(GO) write test; `GO_META ... time=3f09ccb0|setjmp=287de530|longjmp=14a06f20|...`; `TIME_PRE go=004fce68|fn=3f09ccb0|old=00000000:00000000` then crash no POST, zero worker beacons.
- **Station68** (local session 20261219-055303): removed `Math.floor` from post-call loops; Blob+async worker; `TIME_PRE old=0` then crash no POST, still zero WORKER_ALIVE.
- **Station69** (local session 20261219-060107): added getpid snapshot test; `SNAP_PRE go=004fce68|fn=15943890|old0=00000000:00000000` then crash no POST. **Root cause found:** `fjR64` returns a number, but snapshot code did `fgq[0]/fgq[1]` → zeros; restore wrote 0x100 zero bytes over GO; subsequent `fjW64Pair` with `Math.floor` crashed on corrupted GO. Also `fjW64Pair` still had `Math.floor`.
- **Station70** (local session 20261219-060533): fixed raw snapshot; GO snapshot `go0=00005520:022a3320` (valid JSCell header); alias `v=1|ok=1`; `LJ_ARMED ok=1|go=004fce68|rip=2ce8b890|rsp=00893e80|chain0=1c9eb0b0|longjmp=30712f20`; `LJ_PRE layout=fbsd` after 1200ms timeout; then crash/no beacons; guide reloaded r0002 ~2s after LJ_PRE. Forge had zeroed q1..q15 via `fjW64Pair` function calls → **q7 at GO+0x38 (m_vm) zeroed → native trampoline crashed before/during call**.
- **Station71** (local session 20261219-061000): setjmp capture at main GO with fixed raw snapshot and inline no-call loops; `SETJMP_PRE go=004fce68|fn=13b52530|go0=00005520:022a3320` then crash no POST. Now explained by trampoline post-call m_vm reload.
- **Station72** (local session 20261219-061925): inline 14.00-layout forge over GO, leaving q7/m_vm intact: wrote q9..q15=0, q8=0x1f80_0000_037f, q2=RSP S+0x300, q0=getpid last; `LJ_PRE layout=fbsd-inline|rip=048ab890|rsp=00893e80|chain0=04c930b0|longjmp=1a70af20`; no beacons/reload 2+ min then reported **crashed**. Since m_vm at GO+0x38 was intact, trampoline likely reached longjmp → **jmp_buf layout/mangling or chain/rdi issue is the main suspect** (or inline write routine not validated).
- **Station73** (local session 20261219-063536): GO dump/scan worked; struct heap base `0x10_08000000` cnt=18; Structure `0x10_08005b40`, m_globalObject offset 0x28; `SCRATCH_PRE ok=1|scratch=0088f900|st=08005b40|mgoff=40|setjmp=162ca530|longjmp=3b1fef20`; crash before SCRATCH_POST. Cause: structure->m_globalObject redirect didn't affect rdi (trampoline uses m_scope), and restore `fjW64` called Math.floor; main GO got overwritten by setjmp and trampoline post-call m_vm reload crashed.
- **Station74** (local session 20261219-075212): same structure discovery; replaced structure-field set/restore with host-free `fjW64Pair`. Still crashed at `SCRATCH_PRE ok=1|scratch=0088b900|st=08005b40|mgoff=40|setjmp=266ce530|longjmp=1de5af20` with no SCRATCH_POST. Cause: **structure->m_globalObject is not where the trampoline reads rdi/m_vm; it uses `JSFunction::m_scope`**. setjmp still received main GO and overwrote GO+0x38 (m_vm), crashing the post-call trampoline.

---

## 7. Key hypotheses / what is now known

1. **Native call primitive is solid**: `JSFunction::m_scope` is rdi, `m_function` at `NativeExecutable+0x28` is the call target; getpid/swap prove it.
2. **Pivot path must not corrupt GO+0x38 (`m_vm`) before/during the call**: the native trampoline loads `m_scope->m_vm` before and after the call.
3. **To redirect rdi to a scratch jmp_buf**: overwrite `JSFunction::m_scope` (`jf+0x10`), NOT `Structure->m_globalObject`. The trampoline will then do:
   - `a0 = m_scope` (rdi = scratch)
   - `a1 = *(scratch+0x38)` → must be a valid `VM*` (read real VM from `GO+0x38`; observed `0x10_00200000`)
   - store topCallFrame into VM, call target with rdi=scratch.
   - after call, reload `m_scope` and `m_vm` (scratch+0x38) to check `VM::m_exception`.
4. **setjmp capture problem**: setjmp writes jmp_buf at rdi=scratch, clobbering scratch+0x38 (saved R15 = LLInt `notCellMaskRegister` constant) → trampoline post-call `m_vm` load gets invalid pointer. Therefore:
   - `setjmp` cannot return through the JSFunction native trampoline if its argument is also the fake JSGlobalObject.
   - `longjmp` can work through this trampoline because it never returns (post-call reload not executed), as long as pre-call `scratch+0x38` is a valid VM pointer.
5. **Longjmp over GO (station72)**: GO+0x38 m_vm was untouched, so trampoline should have called longjmp. Failure means we need to validate:
   - Actual 14.23 `jmp_buf` layout and whether RIP/RSP are pointer-mangled. The 14.00 state claimed plaintext `+0x00 RIP, +0x08 RBX, +0x10 RSP, +0x18 RBP, +0x20..0x38 R12-R15, +0x40 x87 cw 0x037F` (probe 836c, loader libc). It may differ for the WebProcess's libc or 14.23.
   - Our `fjW64Pair` / inline `lensView[fVecIdx]` forge writes actually landing (not yet independently validated with a beacon).
   - Post-longjmp chain assumption: RSP=S+0x300, RIP=getpid, chain slots alternating sleep/getpid. If `rdi` after longjmp is 0/small instead of env pointer (so `sleep(0)` returns immediately), the chain runs off the buffer in microseconds and crashes; that can mimic a longjmp failure. A more reliable park target or a controlled rdi is needed.
6. **Worker oracle unavailable**; getpid/swap controls and station beacons are reliable; user visual distinguishes frozen dark-green (`RC-ARMED`) vs crash/reload.

---

## 8. Prioritized next steps after resume

1. **Validate the native call/redirect mechanics without GO corruption**:
   - Test overwriting `Math.cos.m_scope` (`jf+0x10`) to a scratch buffer whose `+0x38` contains the real VM pointer (`*(GO+0x38)`), set `m_function=getpid`, call via `fjDoNatCall()`, restore m_scope using host-free raw writes (`fjW64Pair` / inline), and emit a beacon. This verifies `m_scope` redirect works and no post-call crash for a returning native function that ignores rdi.
   - Test `fjW64Pair`/inline write routine by toggling a benign field (e.g., m_function to getpid) and calling, with beacon before/after.
2. **Capture the real 14.23 jmp_buf through a path that does not reload `m_scope->m_vm`**:
   - Look for a non-JSFunction native-callable object/callee that goes through `handleHostCall` (LLIntSlowPaths.cpp) rather than `nativeCallTrampoline`: e.g., JSCallbackFunction/API/DOM wrapper or another object whose `getCallData` returns Native but `getJSFunction(callee)` is null. `handleHostCall` passes `asObject(callee)->globalObject()` (Structure->m_globalObject) and after return uses caller CodeBlock's globalObject/vm only. If found, set Structure->m_globalObject = scratch (scratch+0x38 = real VM), set its function pointer to `GOT[668] setjmp`, call, restore, and dump the real jmp_buf to learn layout/mangling.
   - Alternative: find an offline 14.00/14.23 `libSceLibcInternal`/`libSceNKWebKit`/FreeBSD-derived setjmp.S or external source confirming jmp_buf layout/mangling (public research forks/artifacts, not Sony firmware images).
3. **Once layout/mangling is known, do longjmp via `m_scope = scratch` (not GO, not Structure)**:
   - `scratch = S+0x100` (16-aligned, S = stage0 848-byte buffer at `s0.baseLo/Hi`).
   - Write real VM pointer at `scratch+0x38` (read from `GO+0x38`), forged jmp_buf fields at the verified offsets (RIP/q0=getpid or another entry, RSP/q2=S+0x300, x87cw/mxcsr as required, others copied from a real jmp_buf if captured).
   - Prepare fake stack at `S+0x300` with a park chain; use `fjW64Pair`/inline raw writes for `m_scope` set+restore only if the call returns.
   - Set `Math.cos.m_function = GOT[663] longjmp` before the redirect.
   - On success, main parks (sleep with `rdi` = env pointer low32 huge) or another reliable blocking target; guide should stay frozen dark-green `RC-ARMED`.
4. **Avoid GO corruption in all future return-to-JS paths**: GO `m_vm` at `+0x38` must stay intact; setjmp cannot return via the JSFunction trampoline due to R15 clobber of `+0x38`.
5. Once RIP/RSP control is achieved, next gaps remain: controlled syscall arguments (rdi/rsi/rdx), setcontext/sigreturn not imported, libkernel `.text` XOM/no 14.23 binary; then port 14.00 Debug Menu kernel route (stale-GPU-PTE kernel R/W, GPU-vmid leaf write, `jitshm` syscalls 533/534, ELF64 loader) with 14.23 calibration.

---

## 9. Files, captures, commands

Key files:
- `recon/agent/phases/08_krecon.js` — current fastJsc block (station74 payload: GO dump/scan, structure discovery, scratch setjmp attempt using structure redirect; needs m_scope-based redirect next).
- `recon/agent/phases/06_fontseg.js` — working ARW chain reference.
- `recon/host/station.py` — station; preset `sread2` has `fastStages:1, fastJsc:1`.
- `findings/state/STATE.md` — 14.00 JSC/ROP history and 14.00 setjmp probe notes.
- WebKit source (public WebKit-1400 tree used for reference): `Source/JavaScriptCore/llint/LowLevelInterpreter64.asm` (`nativeCallTrampoline`), `LLIntSlowPaths.cpp` (`setUpCall`, `handleHostCall`), `runtime/JSFunction.h`, `runtime/JSCallee.h`, `runtime/Structure.h`, `runtime/JSGlobalObject.h`, `runtime/LazyProperty.h`, `runtime/StructureID.h`, `heap/StructureAlignedMemoryAllocator.cpp`.

Evidence/captures:
- Sanitized beacon excerpts: `recon/evidence/jsc_nativecall_proof_20261219.jsonl` (stations63/72/74 key beacons).
- Full station captures remain local under `recon/captures/` (gitignored; they contain LAN IPs and session metadata).

Station restart pattern (only when resuming live tests):
```
sudo pkill -f '[p]ython3 recon/host/station.py' || true
sudo python3 recon/host/station.py --phase 08_krecon --variant sread2
```
Station is currently **stopped**. When ready for a new live test, fully close and reopen the PS5 User's Guide after each run and report whether the screen stays frozen dark green `RC-ARMED` or crashes/reloads; the guide does not reliably auto-reload.
