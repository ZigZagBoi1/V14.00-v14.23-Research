# Unsigned code execution, compiled C payload, and ELF64 loader proof on PS5 14.00

**Verified on retail PS5 firmware 14.00 — 2026-12-19.**

Starting from `probe722`'s true physical write to the protected `LOAD2`
debug-flag page, `probe723` through `probe730` extend the chain with unsigned
userland code execution in `jitshm`, a compiled freestanding C payload, and a
working **ELF64 loader proof**: `probe730` parses an ELF64 executable, maps its
RX `PT_LOAD` through `jitshm`, copies the file in, and calls its entry point.

> **Is this "full ELF loading"?** It is a **minimal ELF64 loader proof**, not a
> general dynamic loader yet. `probe730` parses the ELF64 header and program
> header(s) and loads one static, position-fixed `ET_EXEC` with a single RX
> `PT_LOAD` into a `jitshm` RX mapping (`entry = rx + (e_entry - p_vaddr)`). It
> does not yet implement multiple `PT_LOAD` segments, load bias/PIE relocations,
> a dynamic linker (`PT_DYNAMIC`/PLT), libc, or process/argv setup. It does prove
> the chain can parse and execute a real compiled ELF64 binary end-to-end.

## Milestones

| Probe | Result | Key evidence |
|---|---|---|
| `probe723` | First unsigned userland code execution on 14.00 (`jitshm` RX page) | `P723JX step=call eax=0x41414141 CODEEXEC=1`; `VERDICT 101` |
| `probe724` | Raw `syscall` from `jitshm` shellcode | Hit full JIT setup, but WebContent crashed after return (`CE-108262-9`; console ping alive) |
| `probe725` | SysV args + stage memory write + exact 64-bit return | `P725JX step=call ret=0x1122334455667788 retOk=1 mem=0x1122334455667788 memOk=1 CODEEXEC=1`; `VERDICT 110` |
| `probe726` | Shellcode calls libkernel `syscall_wrapper` via function pointer | `P726JX step=call eax=0x71 ret=0x71 pid=113 pidOk=1 memOk=1 CODEEXEC=1`; `VERDICT 113` |
| `probe727` | Shellcode calls `notify_fn` with four SysV args | `P727JX step=call eax=0x0 notifyOk=1 memOk=1 CODEEXEC=1`; `VERDICT 120` |
| `probe728` | Compiled freestanding C payload executes from `jitshm` | `P728JX step=call eax=0x484f4d45 pid=122 pidRet=122 notifyRet=0 sum=500500 memOk=1 CODEEXEC=1`; `VERDICT 122` |
| `probe729` | ELF64 parser added; top-level typed array reduced tail hits | Retries hit tails but tableB missed; `probe730` moved the ELF array lazy |
| `probe730` | **ELF64 loader proof**: parse header/`PT_LOAD`, copy 346-byte ELF, call entry | `P730JX map elfOk=1 eEntry=0x90 ePh=1 pFilesz=0x15a entry=0x2008b0090`; `write=346/346`; `call ret=0x484f4d45 pid=134 sum=500500 notifyRet=0 CODEEXEC=1`; `VERDICT 134` |

Selected successful-run beacons:
[`evidence/14.00-codeexec-milestones.log`](evidence/14.00-codeexec-milestones.log).
Full successful `probe730` host output:
[`evidence/14.00-elf-loader-host.log`](evidence/14.00-elf-loader-host.log).

## probe730 successful run

- Boot: `slide=0x413f0000`, `pid=134`, `VERDICT 134`, cleanup `8234`, console
  alive.
- Priming: c2 tail fallback `p17` (`0xffffff801d91c000`, zero tail 2046),
  `hitFd=3072`; the lazy ELF `Uint8Array` allocation inside the map step keeps
  the earlier heap/tail behavior.
- Parsed ELF: `ELF64`, x86-64, `ET_EXEC`, `e_entry=0x90`, 1 program header,
  `PT_LOAD` `p_offset=0`, `p_vaddr=0`, `p_filesz=p_memsz=0x15a`, flags `R|X`.
- Execution:

```text
P730JX step=create|execFd=8234
P730JX step=alias|execFd=8234|writeFd=8235
P730JX step=map|rx=0x2008b0000|rw=0x2008b4000|rxOk=1|rwOk=1|wrote=1
       |elfOk=1|eEntry=0x90|ePh=1|pFilesz=0x15a|entry=0x2008b0090
P730JX step=write|seek=0,0|w=346|r=346|ok=1
P730JX step=call|eax=0x484f4d45|ret=0x484f4d45|retOk=1|pid=134|pidRet=134
       |pidOk=1|notifyRet=0|notifyOk=1|sum=500500|sumOk=1
       |mem=0x1122334455667788|magicOut=0x1122334455667788|memOk=1|CODEEXEC=1
P730K ...|readMatch=1|rootFinal=1|verifyOk=1
P730$ ...|gpuDirect=1|jxOk=1|elfOk=1|phase=cleanup|err=0
POC_DONE round=89|rounds=90
VERDICT 134
```

The payload returned **`0x484f4d45` (`"HOME"`)** only after validating all
checks: it computed `sum(1..1000)=500500`, wrote/read memory magic
`0x1122334455667788`, called the libkernel syscall wrapper (`getpid() = 134`),
and called `notify_fn` (returning `0`).

## How to run it

### Host side

```sh
git clone https://github.com/MotoSquid/PS5-14.00-Debug-Menu.git
cd PS5-14.00-Debug-Menu
sudo python3 host.py --ip <HOST_LAN_IP>
```

`document/en/ps5/index.html` is already set to:

```js
window.POC_SCRIPT = 'payload.probe730.js';
```

### Console side (PS5 14.00)

1. Set the console DNS primary to the host IP and secondary to `0.0.0.0`.
2. Open **Settings → Guide & Tips, Health & Safety, and Other Information →
   User's Guide** (accept the self-signed certificate once if prompted).
3. Wait for the run to finish. Success ends with `P730JX step=call ...
   CODEEXEC=1`, `P730K ... verifyOk=1`, `P730$ ... elfOk=1`, and
   `VERDICT <pid>`.
4. The same tail miss caveat applies: if priming fails (`P730F ready=0`,
   `P730$ leak=none` / `ready=0`, or tableB miss `hit=-1`), close and reopen the
   User's Guide for a fresh WebContent process and retry. Avoid
   `location.reload()`; a hard power-cycle between stubborn runs is fine.

The Debug Settings physical write (`probe722`) is still included in the same
run: `P730G2 ... match=1` confirms the `LOAD2` flags page was written, and
`P730K ... rootFinal=1` confirms root cleanup.

## How it works

### 1. Unlock `jitshm` and execute unsigned code

After the `probe722` GPU-DMA physical write (`P730G2 match=1`), the probe keeps
the forged-file table live and:

1. Reads the **live active credential** pointer from the process at
   `proc+0x40` / `proc+0x44` (`P730J0 liveCred=0xffffb3a62d3ff800`; this differs
   from the earlier file credential).
2. Patches credential flags via forged `fchown`:
   - `cred+0x68` high bits 61/62: `0x80000000 -> 0xe0000000` (`b6f=0xe0`);
   - `cred+0x82 |= 0x80` preserving adjacent bytes:
     `0x40008000 -> 0x40008080` (`P730J2 bitsOk=1`).
3. Creates a JIT shared memory object and alias:
   - `jitshm_create(533, 0, 0x4000, 7)` → fd `8234`;
   - `jitshm_alias(534, fd, 3)` → fd `8235`;
   - maps RX (`PROT_READ|PROT_EXEC`, `MAP_SHARED`) on fd 8234 and RW
     (`PROT_READ|PROT_WRITE`, `MAP_SHARED`) on alias fd 8235.
4. Copies the payload bytes into the RW alias through `xferFd`
   (`lseek/write/lseek/read`) and calls the RX mapping.

### 2. Compiled freestanding C payload

`document/en/ps5/src/poc/probe728_payload.c` is a freestanding C payload
(`gcc -O2 -fPIC -ffreestanding -fno-stack-protector -nostdlib`) with:

- a naked `hb_call_sys` trampoline that loads a syscall id into `rax` and jumps
  through a libkernel function pointer;
- `hb_payload(struct hb_ctx *c)` which runs a real loop (`sum(1..1000)`), writes
  and reads a magic value, calls `syscall_wrapper` for `getpid`, calls
  `notify_fn` with a stage-prepared request (`"FORGE ELF HOME"`), validates
  all results and returns `"HOME"` (`0x484f4d45`).

The 218-byte flat blob is kept at
`document/en/ps5/src/poc/probe728_payload.bin` (`probe728` executed it
directly).

### 3. ELF64 loader proof (`probe730`)

`probe730_payload.elf` is a 346-byte static `ELF64` x86-64 executable:
`ET_EXEC`, `e_entry=0x90`, one `PT_LOAD` (`p_offset=0`, `p_vaddr=0`,
`p_filesz=p_memsz=0x15a`, `R|X`), containing the compiled `hb_payload` at
offset `0x90` (with `hb_call_sys` at offset `0x80`).

In the `jit_exec` map step, `probe730` creates the ELF `Uint8Array` lazily,
reads the ELF header and program header with `DataView`, validates:

- magic `0x464c457f`, `e_type=ET_EXEC (2)`, `e_machine=x86-64 (62)`;
- `e_phentsize=56`, `e_phnum>=1`, `e_entry` inside the mapped page;
- a `PT_LOAD` with `p_offset`, `p_vaddr`, `p_filesz`, `p_memsz` within bounds;

then sets `entry = rx + (e_entry - p_vaddr)`, copies the 346-byte ELF through
`xferFd` into the RW alias of the `jitshm` mapping, and calls `entry` with the
context pointer in `rdi`.

## Files added

| Path | Purpose |
|---|---|
| `document/en/ps5/src/poc/payload.probe723.js` … `payload.probe730.js` | milestone probes (JIT executable → ELF64 loader proof) |
| `document/en/ps5/src/poc/probe728_payload.c` | freestanding C homebrew payload source |
| `document/en/ps5/src/poc/probe728_payload.bin` | 218-byte compiled flat payload blob |
| `document/en/ps5/src/poc/probe730_payload.elf` | 346-byte static ELF64 used by `probe730` |
| `document/en/ps5/index.html` | selects `payload.probe730.js` |
| `evidence/14.00-elf-loader-host.log` | full successful `probe730` host log |
| `evidence/14.00-codeexec-milestones.log` | selected beacons for probe723–730 |

## Next steps

- Expand the loader to multiple `PT_LOAD` segments, PIE/relocations, a stack/
  argv/auxv setup, and a dynamic linker or libc.
- Keep the chain moving toward full jailbreak/homebrew (AniketosHEN-style
  payload stack is a useful reference; its upstream currently tops out at
  13.60).

## Credits

**Huge thanks to [Andrew-dll](https://github.com/Andrew-dll) (`@Andriushkajs`)**
for the original [galberik-userland](https://github.com/Andrew-dll/galberik-userland)
exploit. **Huge respect and thanks to
[mja00](https://gist.github.com/mja00/f9c4c2d551e1d85cdaff38d8aad3a76e)** for
the public PS5 14.00 stale-GPU-PTE / PF_ROUTE KASLR writeup and the
`jitshm`/one-shot JIT path idea.
