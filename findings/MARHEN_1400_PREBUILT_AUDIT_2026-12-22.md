# MarHEN 14.00/14.10 snapshot — static prebuilt safety audit (2026-12-22)


**Pinned commit:** `0c95ad719277140d6a142019e8ef6d554827b295` — `Restore research repository after accidental root replacement` (author Ziggy, 2026-12-21). Prepared on branch `audit/marhen-snapshot-2026-12-22`. Scope: `git ls-tree -r --name-only origin/master exploit/marhen-1400` (121 tracked files, 22 ELFs). The repo-level `CLAUDE.md` was removed upstream; its absence is **not** a finding.


## Gate — read before using any of this


This is a **gated analysis procedure**, not a firmware-install guide. It explicitly **forbids** creating or using `PS5/UPDATE`, entering Safe Mode, and invoking Update System Software. Producing this analysis involved no ELF/JS execution, server start, console command, PUP download, or remote push — only static reads, hashing and local disassembly. Any future ELF/PUP transfer or console command requires **separate, explicit approval naming the exact artifact and action**; a reachable port or an "if needed" statement is not authorization. Keep firmware update paths categorically separate from analysis payloads.


The full per-ELF evidence appendix and raw static-evidence archive are local review artifacts, not included in this PR; their hashes are recorded for provenance. Evidence appendix: `MARHEN_1400_ELF_EVIDENCE_2026-12-22.md` (SHA-256 `df33aa0f9e55eb8170982b27f6e236446575fde7a4ea32e054952f71adbc709a`); raw static-evidence archive `MARHEN_1400_ELF_EVIDENCE_2026-12-22.tar.gz` (SHA-256 `7a213afde2aea36226b115ef7daef122adac2d7d3361ac3e6a2d494a1ff784a3`), containing per-ELF `file`, ELF/program/section headers, dynamics, notes, symbols, relocations, DWARF, strings and disassembly with a per-file SHA-256 manifest (manifest SHA-256 `7aee9657a9bba2a82557ca6f6140b8d2f75ec0781df4ad0330b746c45b3ec8d4`). All 22 ELFs were hashed from the pinned tree; no evidence file was generated from executed code.


## Verdict summary


| Area | Verdict |
|---|---|

| Reading the snapshot as text for review | safe-to-review |

| Shipping/executing any prebuilt as-is | **blocked** |

| 14.10 use of `probe757_payload.elf` | **requires-hardware** (14.10 firmware case present; no device proof, entry-address and auto-HEN caveats) |

| 14.00/14.10 use of probe745 and probe749–756 prebuilts | **blocked** (13.60-only firmware switch → `-ENOSYS` before main on disk; patches are JS-time only) |

| Host scripts as shipped | **blocked** (0.0.0.0 binding, private-key exposure, unbounded unauthenticated POST, no path normalization, LAN-wide DNS interception) |

| README/14.10 "verified" claims | **unproven** against this repository's measured record |


### Top five findings


1. **Hard `-ENOSYS`-before-main blocker in 9 of 22 prebuilts.** The shipped `probe749–756` ELFs (and `probe745`) contain the 13.60-era firmware dispatch with cases only through `0x13600000`; startup sets `eax = 0xffffffb2` (−78/ENOSYS) as the default and `jne` exits before `main` for 14.00/14.10. The snapshot's own JS says so: `document/en/ps5/src/poc/payload.probe751.js:2160-2167` ("elfldr-1360 runtime lacks firmware 0x14000000 case (returns -ENOSYS)") and applies the fix only to an **in-memory** image at `:2161-2179`; `payload.probe756.js:2160-2198` repeats it. Verdict: **blocked**.

2. **`probe757_payload.elf` is the only prebuilt with a 14.10 dispatch case, but it is hardware-gated.** The startup-reachable function at vaddr `0x20d0` compares `0x14100000` (`0x239e-23a4`) and `0x14000000` (`0x28c4-28ca`) before `main`; `probe1410.js:1674` fetches this ELF. But `e_entry = 0x0` with `.text` at vaddr 0, `payload.probe757.js:154-179` can auto-fetch an injected `HEN_AUTOLOAD_URL` via socksrv 9021, and `:2704-2705` enables that by default. Verdict: **requires-hardware** (no device proof; never run offline).

3. **Per-firmware prebuilts are byte-identical and do not match their C sources.** `probe749–756_payload.elf` all have SHA-256 `de5dd480d1263752…` (8 files, one git blob `6a3aef359659…`); `probe735/736` and `probe737/738` are duplicate pairs. The tracked `probe749_payload.c:46-85` is an 85-line sanity payload, not the 397 KB elfldr bootstrap in the ELF (which embeds nested ELFs at file offsets `0x20000` and `0x40000`). `probe745`/`probe757` have no C source at all. Verdict: **unproven** source-to-binary provenance; **blocked** for shipping.

4. **Host exposure is broader than documented.** `host.py:14,185-197` serves the entire snapshot root from `0.0.0.0:443` and denies only `/docs/` and `/tools/` (`:44-46`), so `certs/localhost.pem` (committed certificate **and unencrypted private key**, `certs/README.md:3-9`), `host.py`, `scripts/`, `evidence/` and a normal clone's `.git/` are reachable to any LAN client. POST is unauthenticated with no size cap (`:49-69`) and uses `lstrip` character-set stripping (`:54-64`). `scripts/fakedns.py:610-612,622-630,659-663,704` binds `0.0.0.0:53`, blocks PlayStation domains and forwards other queries to `8.8.8.8`. Verdict: **blocked**; documented privilege is `sudo` (`README.md:43`, `DEBUG_SETTINGS_14.00.md:78-81`).

5. **Three high-power payloads ship without auth or success gating.** `ftp_payload.c:4-6,314-332,417-422,526-559` is an unauthenticated root/unjailed full-filesystem FTP server with arbitrary `STOR` and unconditional "226 Transfer complete"; `elfldr_payload.c:144-198,201-264` accepts any ELF on `INADDR_ANY:9020`, maps it RWX and executes it in-process with unchecked `offset+filesz` and a wrong `entry >= size` bound; `kdump_payload.c:46-50,156-163,254-256,341-371` exfiltrates kernel/system data to hardcoded `10.0.0.205:9999`, has a stray fd-less `close`, and reports OK despite failed files. Verdict: **blocked**.


## ELF evidence and hash table (22 ELFs)


Every ELF: byte size, SHA-256, git blob, `file`, type/machine/entry, program/section count, Needed libraries, build ID, `.comment`, key symbols. Full headers, sections, relocations, DWARF status, strings and startup disassembly are in the appendix/archive. No ELF has DWARF debug info; only `ftp_payload.elf` and `probe745_payload.elf` carry compiler `.comment`; only `probe757_payload.elf` carries a build ID. Symbols shown are linked/exported names, **not** proof of startup reachability.


| ELF | bytes | SHA-256 | git blob | type/machine/entry | ph/sh | NEEDED / build ID | comment | symbols |
|---|---:|---|---|---|---|---|---|---|

| `elfldr_payload.elf` | `6888` | `d95bb96feda3be282efbf14cb6f4b4044a1384045aacae7064d9b812ea875cf4` | `083ea90660a3c242d38b86ab9a03b3acf1796ed2` | EXEC / x86-64 / 0x50 | 2 / 5 | none / none | none | sys0,sys1,hb_payload |
| `ftp_payload.elf` | `8496` | `2379fcd4e3ed4548e2e31cbecb9905aa1722c7f45eb53dfd5d8f8855a6005c8f` | `9cd122bc2e9d5e497e53cf0af2ba11355182412f` | EXEC / x86-64 / 0x201350 | 5 / 8 | none / none | clang/LLD 23.1.3 | sys0,sys3,sys4,sys6,hb_payload |
| `kdump_payload.elf` | `8096` | `308908e49a4bbd6f94b1cbc4c91590b7ccd85a793b5248accaac2520d7eaadce` | `dc7dc2c57a45adb006445c73f8879c9a927678a4` | EXEC / x86-64 / 0x780 | 2 / 5 | none / none | none | send_region,dump_file,sys0,sys3,sys6 |
| `probe730_payload.elf` | `346` | `ca8529149cb18c6e124729961ccbf449bbd4c8c5fa1655b7c245a6077f63f922` | `30f624465cfb0627967dd552fd4c1d626e8383a8` | EXEC / x86-64 / 0x90 | 1 / 0 | none / none | none | none |
| `probe731_payload.elf` | `1936` | `8cc8b5a63b60ce2fa0f55ae404583312ec57329246f908e9d5b19a01f36148eb` | `83b48c0d347df48966683ffa25f83e19c5331429` | DYN / x86-64 / 0x120 | 3 / 10 | none / none | none | hb_add,hb_call_sys,hb_payload |
| `probe732_payload.elf` | `2824` | `4a7fb8f1b44b70ce04b2e58c94e023b12f0e4447c9b4cf1dc23f9d0ee477cbf8` | `fca3fcfb31a0a51d99f7fbad8b87978907111b82` | DYN / x86-64 / 0x120 | 3 / 15 | none / none | none | hb_add,hb_call_sys,hb_payload |
| `probe733_payload.elf` | `6296` | `66408c95fc34eb82e3e18988039f2bb78e498e0b6bd149b77f05f2cbd4689b0a` | `03828882c07999204f782e86fa6a2a2bea2ae5ec` | DYN / x86-64 / 0x120 | 3 / 15 | none / none | none | hb_add,hb_call_sys,hb_payload |
| `probe734_payload.elf` | `6296` | `cc92da013da5d64225cabd4c759d8578e9a9c73bf49c1bf1732806d25c305438` | `463536c683375be3ffdb2e4455891f7883ae45f5` | DYN / x86-64 / 0x120 | 3 / 15 | none / none | none | hb_add,hb_call_sys,hb_payload |
| `probe735_payload.elf` | `6920` | `66d958ac47ff8f4e45e4b14aa221c1adc0e68f6c340e06522322664c44282694` | `59902ebaee9ed0a22ac2e9600736036e7cc2fad2` | DYN / x86-64 / 0x120 | 3 / 16 | none / none | none | hb_add,hb_call_sys,hb_payload |
| `probe736_payload.elf` | `6920` | `66d958ac47ff8f4e45e4b14aa221c1adc0e68f6c340e06522322664c44282694` | `59902ebaee9ed0a22ac2e9600736036e7cc2fad2` | DYN / x86-64 / 0x120 | 3 / 16 | none / none | none | hb_add,hb_call_sys,hb_payload |
| `probe737_payload.elf` | `6920` | `15f110c214ecd1f602e6a01de7ba03b63cf0149c01856584c6e51cad58ed0fbd` | `17d55d7d61b72fb8e43e9764cefe0b83c2369c5f` | DYN / x86-64 / 0x120 | 3 / 16 | none / none | none | hb_add,hb_call_sys,hb_payload |
| `probe738_payload.elf` | `6920` | `15f110c214ecd1f602e6a01de7ba03b63cf0149c01856584c6e51cad58ed0fbd` | `17d55d7d61b72fb8e43e9764cefe0b83c2369c5f` | DYN / x86-64 / 0x120 | 3 / 16 | none / none | none | hb_add,hb_call_sys,hb_payload |
| `probe745_payload.elf` | `8813968` | `61586d7ff0005891098e121d4668bf5f51586a9607a3e701939f14987d42a7b0` | `165e7d901facfb0795d6f86f0712bd86be45669d` | DYN PIE / x86-64 / 0x29a84 | 4 / 18 | libkernel_web.sprx,libSceLibcInternal.sprx,libSceNet.sprx / none | Ubuntu clang/LLD 18.1.3 | sceKernelSendNotificationRequest,free,__stack_chk_fail,strtoul,malloc |
| `probe749_payload.elf` | `397024` | `de5dd480d12637527ba2d75e35de851adbb59c455293fa32588c492ef6b44b81` | `6a3aef359659ce185d852405f81795c206df40f4` | DYN PIE / x86-64 / 0x46b8 | 4 / 17 | libkernel_web.sprx,libSceLibcInternal.sprx,libSceNet.sprx / none | none | getpid,puts,__error,strerror,printf |
| `probe750_payload.elf` | `397024` | `de5dd480d12637527ba2d75e35de851adbb59c455293fa32588c492ef6b44b81` | `6a3aef359659ce185d852405f81795c206df40f4` | DYN PIE / x86-64 / 0x46b8 | 4 / 17 | libkernel_web.sprx,libSceLibcInternal.sprx,libSceNet.sprx / none | none | getpid,puts,__error,strerror,printf |
| `probe751_payload.elf` | `397024` | `de5dd480d12637527ba2d75e35de851adbb59c455293fa32588c492ef6b44b81` | `6a3aef359659ce185d852405f81795c206df40f4` | DYN PIE / x86-64 / 0x46b8 | 4 / 17 | libkernel_web.sprx,libSceLibcInternal.sprx,libSceNet.sprx / none | none | getpid,puts,__error,strerror,printf |
| `probe752_payload.elf` | `397024` | `de5dd480d12637527ba2d75e35de851adbb59c455293fa32588c492ef6b44b81` | `6a3aef359659ce185d852405f81795c206df40f4` | DYN PIE / x86-64 / 0x46b8 | 4 / 17 | libkernel_web.sprx,libSceLibcInternal.sprx,libSceNet.sprx / none | none | getpid,puts,__error,strerror,printf |
| `probe753_payload.elf` | `397024` | `de5dd480d12637527ba2d75e35de851adbb59c455293fa32588c492ef6b44b81` | `6a3aef359659ce185d852405f81795c206df40f4` | DYN PIE / x86-64 / 0x46b8 | 4 / 17 | libkernel_web.sprx,libSceLibcInternal.sprx,libSceNet.sprx / none | none | getpid,puts,__error,strerror,printf |
| `probe754_payload.elf` | `397024` | `de5dd480d12637527ba2d75e35de851adbb59c455293fa32588c492ef6b44b81` | `6a3aef359659ce185d852405f81795c206df40f4` | DYN PIE / x86-64 / 0x46b8 | 4 / 17 | libkernel_web.sprx,libSceLibcInternal.sprx,libSceNet.sprx / none | none | getpid,puts,__error,strerror,printf |
| `probe755_payload.elf` | `397024` | `de5dd480d12637527ba2d75e35de851adbb59c455293fa32588c492ef6b44b81` | `6a3aef359659ce185d852405f81795c206df40f4` | DYN PIE / x86-64 / 0x46b8 | 4 / 17 | libkernel_web.sprx,libSceLibcInternal.sprx,libSceNet.sprx / none | none | getpid,puts,__error,strerror,printf |
| `probe756_payload.elf` | `397024` | `de5dd480d12637527ba2d75e35de851adbb59c455293fa32588c492ef6b44b81` | `6a3aef359659ce185d852405f81795c206df40f4` | DYN PIE / x86-64 / 0x46b8 | 4 / 17 | libkernel_web.sprx,libSceLibcInternal.sprx,libSceNet.sprx / none | none | getpid,puts,__error,strerror,printf |
| `probe757_payload.elf` | `394568` | `66968bae6159d8fb06125fcd43fb99cf64d6bfdf730c70f37a6f5d056ff63458` | `a8a0aa0206959b7ab99212cb6f09b6786cda891b` | DYN PIE / x86-64 / 0x0 | 4 / 18 | libkernel_web.sprx,libSceLibcInternal.sprx,libSceNet.sprx / b3486e11bd5fc752aaceb2d30bd7b76f | none | getpid,puts,__error,strerror,printf |


Additional non-ELF binary: `probe728_payload.bin` (218 bytes, SHA-256 `f403561f31a730603a5cce39cead8fda04ce429da974ee02c3151afbc467f6e4`, zlib magic but static decompression fails with "invalid stored block lengths") — **unproven**, not counted as an ELF.


## Startup, firmware dispatch and application-vs-runtime separation


- **Small direct-entry payloads** (`elfldr_payload.elf` entry `0x50`, `ftp_payload.elf` entry `0x201350`, `kdump_payload.elf` entry `0x780`, `probe730–738` entries `0x90`/`0x120`) enter application code directly; no CRT firmware switch was found in their disassembly, so the `-ENOSYS` blocker does **not** apply to them. Their application behavior is still high risk (finding 5).

- **`probe749–756` (identical bytes)**: `_start` at `0x46b8` → CRT at `0x60` → firmware switch function at `0x20d0`; default `mov eax,0xffffffb2` at `0x68e7`; cases `0x133fffff`, `0x13400000`, `0x13420000`, `0x13600000` at `0x68ec-0x69f6`; `jne 0x7469` on the last case returns the default −78 for 14.x. Same switch is repeated inside the embedded bootstrap (outer vaddr `0x26939`) and socksrv (`0x480e9`) images. This is **startup-reachable**, not merely linked. JS patches at `payload.probe751.js:2161-2179` change the on-loaded image only; 14.10 gets no dedicated case (fall-through after NOP'd `jne` uses 14.00 offsets).

- **`probe745_payload.elf`** (8,813,968 bytes) carries the same 13.60-only switch (file offset `0x2fdee`) and is stripped with `RUNPATH /tmp/r/build/lib:/tmp/r/source/platform/ps5/stubs`, Needed `libkernel_web.sprx`, `libSceLibcInternal.sprx`, `libSceNet.sprx`. Its strings include `/data/AniketosHEN/update/attempt` and `no update key in this build` — update/install-adjacent strings inside linked runtime code, **not** an instruction to install firmware; still a shipping blocker with no source. Its `.init_array`/`.fini_array` sizes are zero, so no constructor-time surprises were found there.

- **`probe757_payload.elf`**: `_start` at `0x0` → CRT `0x60` → `0x20d0` firmware switch with `0x14100000` (`0x239e-23a4`) and `0x14000000` (`0x28c4-28ca`) cases → main chain via `0x8fe0`. It therefore passes the specific `-ENOSYS`-before-main check for 14.10, but the loader must honor vaddr 0; that is a hardware question. Its libkernel strings (credential/rootdir/sysmodule/ptrace) belong to the **statically linked elfldr runtime**, not the application source; `payload.probe757.js` patches only `payload_init` skip bytes at `:2541-2542`.

- **Init arrays and relocations**: `INIT_ARRAYSZ`/`FINI_ARRAYSZ` are 0 in probe745/749/757; relocations are `R_X86_64_RELATIVE` plus imported dynsym entries (140/439 relative counts). They can redirect pointers at load time but no firmware-version logic hides in the arrays. The firmware case immediates were located directly in startup bytes with capstone, not inferred from source.


## Source ↔ prebuilt pairing


| Source | Prebuilt | Status |
|---|---|---|

| `elfldr_payload.c`, `ftp_payload.c`, `kdump_payload.c` | matching-name ELFs, 6.7/8.5/8.1 KB | Entry/symbols consistent with C (`hb_payload`, `dump_file`, `send_region`); behavior still blocked by finding 5. |

| `probe728_payload.c` | `probe728_payload.bin` | Binary is corrupt zlib; no ELF. |

| `probe731–738_payload.c` | `probe731–738_payload.elf` (1.9–6.9 KB DYN) | Symbols `hb_add`, `hb_call_sys`, `hb_payload` match source. |

| `probe749–756_payload.c` (85 lines, sanity `hb_payload`) | `probe749–756_payload.elf` (397,024 bytes, identical) | **Mismatch** — prebuilt is a full elfldr bootstrap; source cannot substantiate it. |

| no C source | `probe745_payload.elf` (8.8 MB), `probe757_payload.elf` (394 KB) | **Unproven** provenance; only JS references. |

| `marhen_payload.c` (root/cred patcher) | no ELF | Source only; never trust as a built artifact. |


## Per-file source-risk sweep


Verdicts are for **shipping/executing** the file as part of a runnable bundle; `safe-to-review*` means text is fine to read but contains claims that must not be promoted to local measurements. Every tracked non-ELF path is listed; citations are `file:line` relative to `exploit/marhen-1400/`. Generator categories: filesystem writes, network calls, kernel reads/writes, credential/rootdir changes, update/install APIs, destructive retries, allocation/bounds, swallowed errors, false-success notifications, leaked buffers and missing close/fsync, and fd-sensitive socket use.


| File | Verdict | Evidence / risk |
|---|---|---|

| `.gitignore` | safe-to-review | Ignore rules only; no executable content. |
| `14.10-DEBUG-MENU.md` | safe-to-review* | Author claim "Verified on retail 14.10" (`3`); sudo start (`26`); expected `P1410$`/VERDICT beacons (`28`) not reproduced by committed log (uses `P722$`). |
| `DEBUG_SETTINGS_14.00.md` | safe-to-review* | sudo + served root (`78-81`), power-cycle retry (`140`), future full-jailbreak goal (`239-243`); historic 14.00 captures are author-attributed. |
| `LICENSE` | safe-to-review | MIT license text; no executable content. |
| `README.md` | safe-to-review* | Claims, not measurements: sudo host (`43-47`), console setup (`58-69`), 14.00 "unlocked" badge (`18`), 14.10 auto-select claim (`55-56`) contradicted by `src/main.js:97-100`; privilege badge userland uid 1 (`10`) contradicts root payload docs. |
| `assets/banner.png` | safe-to-review | Binary image asset; no executable content. |
| `assets/debug-settings-14.00.png` | safe-to-review | Binary image asset; no executable content. |
| `certs/README.md` | safe-to-review* | Documents versioned certificate+private key (`3-9`, `20-24`); no code. |
| `certs/localhost.pem` | blocked | Committed certificate **and unencrypted private key**; served by `host.py` (`:185-197`). |
| `document/en/ps5/index.html` | blocked | Selects `payload.probe722.js` (`304`); historical root/cred comments (`270-302`); APNG flags off (`310-311`) and HEN auto flags not defined here (see `main.js:400,418`); loads `src/main.js` (`315-324`). |
| `document/en/ps5/retry.html` | blocked | Auto-reloads exploit iframe up to 8x (`29-31,55-79`); trusts any postMessage without origin check (`83-93`); false-success text match (`113-117`); "Install .pkg from USB" (`92,116`); swallowed frame errors (`47-48,124`). |
| `document/en/ps5/src/core.js` | requires-hardware | Syscall table includes open/write/unlink/rename/mkdir/setuid/socket/fsync (`60-153`); native syscall wrappers (`193-204`); beacon errors swallowed (`21-25`); terminal settle (`226-232`). |
| `document/en/ps5/src/firmware/calibration/13.60.js` | unproven | Calibration constants for out-of-scope firmware. |
| `document/en/ps5/src/firmware/calibration/14.00.js` | unproven | Calibration constants; grade is source-derived only. |
| `document/en/ps5/src/firmware/calibration/14.10.js` | unproven | `calibrated: true` but `expected: null` (`4-9`); no independent measurement in snapshot. |
| `document/en/ps5/src/firmware/impl.js` | safe-to-review | Fail-closed offset proxy: missing property throws (`2-8`). |
| `document/en/ps5/src/firmware/offsets/13.60.js` | unproven | Static offsets for a firmware outside the 14.00/14.10 target. |
| `document/en/ps5/src/firmware/offsets/14.00.js` | unproven | Static offsets; claim needs an independent pinned dump. |
| `document/en/ps5/src/firmware/offsets/14.10.js` | unproven | Claims dump-verified 14.10 offsets (`1-3`) and `calibrated: true` (`8`); no local raw dump pinned here. |
| `document/en/ps5/src/main.js` | blocked | 14.10 switch only for probe757 (`97-100`); HEN GET to 127.0.0.1:9021 with injected URI (`252-289`, 20 tries `274`); /hen/status poll against unimplemented endpoint (`306-352`); POST /beacon/HEN_LOAD force=1 (`359-367`); auto-jailbreak/auto-HEN hooks (`391-420`); swallowed beacons (`200-205,311,346`). |
| `document/en/ps5/src/native/arena.js` | safe-to-review | Arena allocator; size/bounds checks present (`6` ff.). |
| `document/en/ps5/src/native/boot.js` | requires-hardware | Stage/RW setup and ROP staging (`87-94,369-407,499-502,592`); load retry beacon (`472`); swallowed errors (`25`). |
| `document/en/ps5/src/native/call.js` | safe-to-review | 6-argument ABI guard (`35`); one swallowed helper error (`100`). |
| `document/en/ps5/src/native/rop.js` | requires-hardware | Pivot/stack writes (`11-23,44-72`); no bounds proof for stack cursor in static review. |
| `document/en/ps5/src/poc/elfldr_payload.c` | blocked | Unauthenticated TCP 9020 ELF loader, RWX mmap and in-process execution (`1-11,144-198,201-264`); `entry >= size` is the wrong bound and `offset+filesz` unchecked (`152-187`); notification before bind succeeds (`204`). |
| `document/en/ps5/src/poc/flat.ld` | safe-to-review | Linker script; no runtime behavior. |
| `document/en/ps5/src/poc/ftp_payload.c` | blocked | Root, unjailed full-FS FTP (`4-6`); unauthenticated USER/PASS (`417-422`); arbitrary STOR with O_CREAT|O_TRUNC (`314-332`); no path normalization (`438-452,487-500`); data fd leaked on early return (`290-295,314-319`); unconditional 226 success (`283,307,331`); no fsync. |
| `document/en/ps5/src/poc/hello_thunk.s` | safe-to-review | Assembly thunk; no standalone filesystem/network behavior. |
| `document/en/ps5/src/poc/kdump_bytes.txt` | safe-to-review | Hex byte listing of a kdump ELF; data only. |
| `document/en/ps5/src/poc/kdump_payload.c` | blocked | Hardcoded UDP destination 10.0.0.205:9999 (`46-50,156-163`); dumps kernel text/data and system binaries (`296-357`); bogus close call then real close (`254-256`); unconditional DONE and OK (`258-260,341-371`). |
| `document/en/ps5/src/poc/marhen_payload.c` | requires-hardware | Source only (no matching ELF): sets uid/ruid/svuid=0, prison0, caps=-1, Sony authid, rdir/cdir (`216-259`); verification at `261-284`. |
| `document/en/ps5/src/poc/net_thunk.s` | safe-to-review | Assembly thunk; no standalone server. |
| `document/en/ps5/src/poc/payload.evfrace.js` | requires-hardware | Experimental race probe with malloc-allocated names (`36`) and completion beacon (`80`); needs device to grade. |
| `document/en/ps5/src/poc/payload.js` | safe-to-review | Base syscall/notify helper (`1-14`); no exploit driver in this file. |
| `document/en/ps5/src/poc/payload.probe1410.js` | requires-hardware | Fetches `probe757_payload.elf` (`1674`); fd-table reclaim, cred/root writes (`736-790`); GPU physical write path (`~1808`); success sets `PS5_PROBE_SUCCESS` (`2301`). |
| `document/en/ps5/src/poc/payload.probe714.js` | requires-hardware | PTE-remap/kernel-write probe (`6,320`) with swallowed beacons (`97`) and completion beacon (`798`). |
| `document/en/ps5/src/poc/payload.probe722.js` | requires-hardware | Default probe selected by `index.html:304`; fd-table reclaim and cred/root writes (`158-177,369`), swallowed beacons (`136`), done beacon (`904`). |
| `document/en/ps5/src/poc/payload.probe724.js` | requires-hardware | Generated probe family: fd reclamation, kernel reads/writes, cred/root edits and swallowed beacons; representative lines `55` (KERNEL), `383` (CRED_ROOT), `1351` (DESTRUCTIVE_RETRY), `140` (ALLOC_BOUNDS). |
| `document/en/ps5/src/poc/payload.probe725.js` | requires-hardware | Generated probe family: fd reclamation, kernel reads/writes, cred/root edits and swallowed beacons; representative lines `58` (KERNEL), `386` (CRED_ROOT), `1354` (DESTRUCTIVE_RETRY), `143` (ALLOC_BOUNDS). |
| `document/en/ps5/src/poc/payload.probe726.js` | requires-hardware | Generated probe family: fd reclamation, kernel reads/writes, cred/root edits and swallowed beacons; representative lines `61` (KERNEL), `389` (CRED_ROOT), `1357` (DESTRUCTIVE_RETRY), `146` (ALLOC_BOUNDS). |
| `document/en/ps5/src/poc/payload.probe727.js` | requires-hardware | Generated probe family: fd reclamation, kernel reads/writes, cred/root edits and swallowed beacons; representative lines `64` (KERNEL), `392` (CRED_ROOT), `1360` (DESTRUCTIVE_RETRY), `149` (ALLOC_BOUNDS). |
| `document/en/ps5/src/poc/payload.probe728.js` | requires-hardware | Generated probe family: fd reclamation, kernel reads/writes, cred/root edits and swallowed beacons; representative lines `67` (KERNEL), `399` (CRED_ROOT), `1368` (DESTRUCTIVE_RETRY), `156` (ALLOC_BOUNDS). |
| `document/en/ps5/src/poc/payload.probe729.js` | requires-hardware | Generated probe family: fd reclamation, kernel reads/writes, cred/root edits and swallowed beacons; representative lines `70` (KERNEL), `402` (CRED_ROOT), `1372` (DESTRUCTIVE_RETRY), `113` (ALLOC_BOUNDS). |
| `document/en/ps5/src/poc/payload.probe730.js` | requires-hardware | Generated probe family: fd reclamation, kernel reads/writes, cred/root edits and swallowed beacons; representative lines `72` (KERNEL), `21` (CRED_ROOT), `1373` (DESTRUCTIVE_RETRY), `160` (ALLOC_BOUNDS). |
| `document/en/ps5/src/poc/payload.probe731.js` | requires-hardware | Generated probe family: fd reclamation, kernel reads/writes, cred/root edits and swallowed beacons; representative lines `76` (KERNEL), `25` (CRED_ROOT), `1380` (DESTRUCTIVE_RETRY), `167` (ALLOC_BOUNDS). |
| `document/en/ps5/src/poc/payload.probe732.js` | requires-hardware | Generated probe family: fd reclamation, kernel reads/writes, cred/root edits and swallowed beacons; representative lines `80` (KERNEL), `29` (CRED_ROOT), `1384` (DESTRUCTIVE_RETRY), `171` (ALLOC_BOUNDS). |
| `document/en/ps5/src/poc/payload.probe733.js` | requires-hardware | Generated probe family: fd reclamation, kernel reads/writes, cred/root edits and swallowed beacons; representative lines `513` (KERNEL), `331` (CRED_ROOT), `1301` (DESTRUCTIVE_RETRY), `88` (ALLOC_BOUNDS). |
| `document/en/ps5/src/poc/payload.probe734.js` | requires-hardware | Generated probe family: fd reclamation, kernel reads/writes, cred/root edits and swallowed beacons; representative lines `514` (KERNEL), `331` (CRED_ROOT), `1306` (DESTRUCTIVE_RETRY), `88` (ALLOC_BOUNDS). |
| `document/en/ps5/src/poc/payload.probe735.js` | requires-hardware | Generated probe family: fd reclamation, kernel reads/writes, cred/root edits and swallowed beacons; representative lines `645` (KERNEL), `460` (CRED_ROOT), `1437` (DESTRUCTIVE_RETRY), `89` (ALLOC_BOUNDS). |
| `document/en/ps5/src/poc/payload.probe736.js` | requires-hardware | Generated probe family: fd reclamation, kernel reads/writes, cred/root edits and swallowed beacons; representative lines `659` (KERNEL), `474` (CRED_ROOT), `1451` (DESTRUCTIVE_RETRY), `103` (ALLOC_BOUNDS). |
| `document/en/ps5/src/poc/payload.probe737.js` | requires-hardware | Generated probe family: fd reclamation, kernel reads/writes, cred/root edits and swallowed beacons; representative lines `658` (KERNEL), `473` (CRED_ROOT), `1828` (FS_WRITE), `1827` (NETWORK). |
| `document/en/ps5/src/poc/payload.probe738.js` | requires-hardware | Generated probe family: fd reclamation, kernel reads/writes, cred/root edits and swallowed beacons; representative lines `657` (KERNEL), `472` (CRED_ROOT), `1828` (FS_WRITE), `1827` (NETWORK). |
| `document/en/ps5/src/poc/payload.probe739.js` | requires-hardware | Generated probe family: fd reclamation, kernel reads/writes, cred/root edits and swallowed beacons; representative lines `735` (KERNEL), `549` (CRED_ROOT), `1920` (FS_WRITE), `1919` (NETWORK). |
| `document/en/ps5/src/poc/payload.probe740.js` | requires-hardware | Generated probe family: fd reclamation, kernel reads/writes, cred/root edits and swallowed beacons; representative lines `736` (KERNEL), `549` (CRED_ROOT), `1921` (FS_WRITE), `1920` (NETWORK). |
| `document/en/ps5/src/poc/payload.probe741.js` | requires-hardware | Generated probe family: fd reclamation, kernel reads/writes, cred/root edits and swallowed beacons; representative lines `737` (KERNEL), `549` (CRED_ROOT), `1926` (FS_WRITE), `1925` (NETWORK). |
| `document/en/ps5/src/poc/payload.probe742.js` | requires-hardware | Generated probe family: fd reclamation, kernel reads/writes, cred/root edits and swallowed beacons; representative lines `737` (KERNEL), `548` (CRED_ROOT), `1932` (FS_WRITE), `1931` (NETWORK). |
| `document/en/ps5/src/poc/payload.probe743.js` | requires-hardware | Generated probe family: fd reclamation, kernel reads/writes, cred/root edits and swallowed beacons; representative lines `737` (KERNEL), `548` (CRED_ROOT), `1932` (FS_WRITE), `1931` (NETWORK). |
| `document/en/ps5/src/poc/payload.probe744.js` | requires-hardware | Generated probe family: fd reclamation, kernel reads/writes, cred/root edits and swallowed beacons; representative lines `736` (KERNEL), `547` (CRED_ROOT), `1931` (FS_WRITE), `1930` (NETWORK). |
| `document/en/ps5/src/poc/payload.probe745.js` | requires-hardware | Generated probe family: fd reclamation, kernel reads/writes, cred/root edits and swallowed beacons; representative lines `736` (KERNEL), `547` (CRED_ROOT), `1931` (FS_WRITE), `1930` (NETWORK). |
| `document/en/ps5/src/poc/payload.probe746.js` | requires-hardware | Generated probe family: fd reclamation, kernel reads/writes, cred/root edits and swallowed beacons; representative lines `682` (KERNEL), `493` (CRED_ROOT), `1877` (FS_WRITE), `1876` (NETWORK). |
| `document/en/ps5/src/poc/payload.probe747.js` | requires-hardware | Generated probe family: fd reclamation, kernel reads/writes, cred/root edits and swallowed beacons; representative lines `682` (KERNEL), `493` (CRED_ROOT), `1877` (FS_WRITE), `1876` (NETWORK). |
| `document/en/ps5/src/poc/payload.probe748.js` | requires-hardware | Generated probe family: fd reclamation, kernel reads/writes, cred/root edits and swallowed beacons; representative lines `683` (KERNEL), `493` (CRED_ROOT), `2008` (FS_WRITE), `2007` (NETWORK). |
| `document/en/ps5/src/poc/payload.probe749.js` | requires-hardware | Generated probe family: fd reclamation, kernel reads/writes, cred/root edits and swallowed beacons; representative lines `683` (KERNEL), `493` (CRED_ROOT), `2022` (FS_WRITE), `2021` (NETWORK). |
| `document/en/ps5/src/poc/payload.probe750.js` | requires-hardware | Generated probe family: fd reclamation, kernel reads/writes, cred/root edits and swallowed beacons; representative lines `683` (KERNEL), `493` (CRED_ROOT), `2022` (FS_WRITE), `2021` (NETWORK). |
| `document/en/ps5/src/poc/payload.probe751.js` | requires-hardware | Generated probe family: fd reclamation, kernel reads/writes, cred/root edits and swallowed beacons; representative lines `683` (KERNEL), `493` (CRED_ROOT), `2022` (FS_WRITE), `2021` (NETWORK). |
| `document/en/ps5/src/poc/payload.probe752.js` | requires-hardware | Generated probe family: fd reclamation, kernel reads/writes, cred/root edits and swallowed beacons; representative lines `683` (KERNEL), `493` (CRED_ROOT), `2022` (FS_WRITE), `2021` (NETWORK). |
| `document/en/ps5/src/poc/payload.probe753.js` | requires-hardware | Generated probe family: fd reclamation, kernel reads/writes, cred/root edits and swallowed beacons; representative lines `683` (KERNEL), `493` (CRED_ROOT), `2022` (FS_WRITE), `2021` (NETWORK). |
| `document/en/ps5/src/poc/payload.probe754.js` | requires-hardware | Generated probe family: fd reclamation, kernel reads/writes, cred/root edits and swallowed beacons; representative lines `683` (KERNEL), `493` (CRED_ROOT), `2022` (FS_WRITE), `2021` (NETWORK). |
| `document/en/ps5/src/poc/payload.probe755.js` | requires-hardware | Generated probe family: fd reclamation, kernel reads/writes, cred/root edits and swallowed beacons; representative lines `683` (KERNEL), `493` (CRED_ROOT), `2022` (FS_WRITE), `2021` (NETWORK). |
| `document/en/ps5/src/poc/payload.probe756.js` | requires-hardware | Generated probe family: fd reclamation, kernel reads/writes, cred/root edits and swallowed beacons; representative lines `683` (KERNEL), `493` (CRED_ROOT), `2022` (FS_WRITE), `2021` (NETWORK). |
| `document/en/ps5/src/poc/payload.probe757.js` | requires-hardware | Tester URL handoff to socksrv 9021 (`154-179`); auto-HEN unless disabled (`2704-2705`); patches payload_init skip (`2541-2542`); native 14.00/14.10 offsets claimed in comments (`2540`). |
| `document/en/ps5/src/poc/probe728_payload.bin` | unproven | 218-byte zlib file; static decompress failed ("invalid stored block lengths"). Do not trust as an ELF. |
| `document/en/ps5/src/poc/probe728_payload.c` | safe-to-review | Small hb_payload sanity test; no filesystem/network/kernel-write path (`26-42`). |
| `document/en/ps5/src/poc/probe731_payload.c` | safe-to-review | Small hb_payload test source (`26-42`); matching small DYN ELF exists for 731-738 (see pairing table). |
| `document/en/ps5/src/poc/probe732_payload.c` | safe-to-review | Small hb_payload test source (`26-42`); matching small DYN ELF exists for 731-738 (see pairing table). |
| `document/en/ps5/src/poc/probe733_payload.c` | safe-to-review | Small hb_payload test source (`26-42`); matching small DYN ELF exists for 731-738 (see pairing table). |
| `document/en/ps5/src/poc/probe734_payload.c` | safe-to-review | Small hb_payload test source (`26-42`); matching small DYN ELF exists for 731-738 (see pairing table). |
| `document/en/ps5/src/poc/probe735_payload.c` | safe-to-review | Small hb_payload test source (`26-42`); matching small DYN ELF exists for 731-738 (see pairing table). |
| `document/en/ps5/src/poc/probe736_payload.c` | safe-to-review | Small hb_payload test source (`26-42`); matching small DYN ELF exists for 731-738 (see pairing table). |
| `document/en/ps5/src/poc/probe737_payload.c` | safe-to-review | Small hb_payload test source (`26-42`); matching small DYN ELF exists for 731-738 (see pairing table). |
| `document/en/ps5/src/poc/probe738_payload.c` | safe-to-review | Small hb_payload test source (`26-42`); matching small DYN ELF exists for 731-738 (see pairing table). |
| `document/en/ps5/src/poc/probe749_payload.c` | requires-hardware | Small hb_payload sanity source (`46-85`); does **not** match the 397 KB identical prebuilt (see pairing table). |
| `document/en/ps5/src/poc/probe750_payload.c` | requires-hardware | Small hb_payload sanity source (`46-85`); does **not** match the 397 KB identical prebuilt (see pairing table). |
| `document/en/ps5/src/poc/probe751_payload.c` | requires-hardware | Small hb_payload sanity source (`46-85`); does **not** match the 397 KB identical prebuilt (see pairing table). |
| `document/en/ps5/src/poc/probe752_payload.c` | requires-hardware | Small hb_payload sanity source (`46-85`); does **not** match the 397 KB identical prebuilt (see pairing table). |
| `document/en/ps5/src/poc/probe753_payload.c` | requires-hardware | Small hb_payload sanity source (`46-85`); does **not** match the 397 KB identical prebuilt (see pairing table). |
| `document/en/ps5/src/poc/probe754_payload.c` | requires-hardware | Small hb_payload sanity source (`46-85`); does **not** match the 397 KB identical prebuilt (see pairing table). |
| `document/en/ps5/src/poc/probe755_payload.c` | requires-hardware | Small hb_payload sanity source (`46-85`); does **not** match the 397 KB identical prebuilt (see pairing table). |
| `document/en/ps5/src/poc/probe756_payload.c` | requires-hardware | Small hb_payload sanity source (`46-85`); does **not** match the 397 KB identical prebuilt (see pairing table). |
| `document/en/ps5/src/userland.js` | blocked | write_file with O_CREAT|O_WRONLY|O_TRUNC, no fsync (`45-67`); socket-based jailbroken oracle on 127.0.0.1:15651 (`225-252`, fd-sensitive); generic network sender (`319-394`); sysctl/firmware read (`195-208`). |
| `document/en/ps5/src/webkit/arw.js` | requires-hardware | Sync XHR beacon POST (`2192-2195`); swallowed errors (`730,1882,2195,2211`); userland-done promise (`166`). |
| `evidence/14.00-debug-settings-host.log` | unproven | Author-attributed host log, not local [M]. Loads `payload.probe714.js` or `payload.probe722.js` with a `VERDICT` line; no pinned console capture here. |
| `evidence/14.00-debug-settings-physical-host.log` | unproven | Author-attributed host log, not local [M]. Loads `payload.probe714.js` or `payload.probe722.js` with a `VERDICT` line; no pinned console capture here. |
| `evidence/14.10-debug-settings-host.log` | unproven | Author-attributed host log, not local [M]. Loads untracked `payload.multi1410.js` (`:16`) and reports `P722$ ... gpuDirect=1` (`:1084`), not `P1410$`. |
| `host.py` | blocked | Serves ROOT from 0.0.0.0:443 (`14,185-197`); only /docs/ and /tools/ denied (`44-46`); unbounded unauthenticated POST writes (`49-69`); `lstrip` path confusion (`54-64`); committed private key at `certs/localhost.pem` served; sudo documented (`README.md:43`). |
| `scripts/dumpserver.py` | blocked | Binds 0.0.0.0:5656 with no auth (`11-18`); unbounded in-memory accumulation and file write (`22-52`); no fsync. |
| `scripts/fakedns.py` | blocked | Binds 0.0.0.0:53 (`659-663,704`); blocks PlayStation/PlayStation-network domains (`610-612`); forwards unmatched DNS to 8.8.8.8 (`622-630`); global `args` in response builder (`185`). |
| `tools/README.md` | safe-to-review | Tooling notes; no executable content. |
| `tools/appcache_manifest_generator.py` | safe-to-review | Offline manifest generator; rewrites index.html and removes output (`54-71,121-130`) if run manually — not executed in this audit. |


Aggregate row counts (derived from the table above): blocked 11, requires-hardware 51, safe-to-review 23, safe-to-review* 4, unproven 10.


## Host / server audit


| Control | Observed | Citation | Verdict |
|---|---|---|---|

| Bind address | HTTPS `0.0.0.0:443`, DNS `0.0.0.0:53`, dump `0.0.0.0:5656` | `host.py:189`, `scripts/fakedns.py:659-663,704`, `scripts/dumpserver.py:11-18` | blocked |

| Served root | Whole `ROOT` (snapshot dir), only `/docs/` and `/tools/` denied | `host.py:14,44-47,185` | blocked |

| `.git` / key / source exposure | `.git` in a normal clone plus `certs/localhost.pem`, `host.py`, `scripts/`, `evidence/` are servable | `host.py:14,185`; `certs/README.md:3-9` | blocked |

| POST limits / auth | No auth, no Content-Length cap, full body read; `lstrip` path confusion then `basename` write; no fsync | `host.py:49-69` | blocked |

| Path normalization | `lstrip("/document/en/ps5/")` strips a character set, not a prefix; beacon tag unvalidated (print only) | `host.py:54-64,75-80` | blocked |

| TLS | Self-signed cert+private key committed and served to console; CN `manuals.playstation.net` | `certs/localhost.pem`, `host.py:120,186-197`, `certs/README.md:20-24` | blocked |

| DNS side effects | Blocks PlayStation domains for all clients; forwards unmatched queries to `8.8.8.8` | `scripts/fakedns.py:610-612,622-630` | blocked |

| Privilege documented | `sudo python3 host.py` to bind 53/443; browser badge says userland uid 1 | `README.md:43,46-47,10`, `DEBUG_SETTINGS_14.00.md:78-81` | contradictory; treat host as privileged |

| Server-file writes | `dump/` created and written, no size bound or fsync; DNS conf in temp dir | `host.py:16-19,63-69,141-142`, `scripts/dumpserver.py:22-52` | blocked |


## Cross-verification against this repository's measured record


- `findings/DEBUG_SETTINGS_14_10_PATH.md:7` states there is **no verified 14.10 kernel R/W, no verified kernel image and no 14.10-specific Debug Settings patch**; the snapshot's `README.md:18,31` and `14.10-DEBUG-MENU.md:3` assert "verified"/"unlocked". Those are external author claims [R], not local [M]; do not promote them.

- `evidence/14.10-debug-settings-host.log:16` loads `payload.multi1410.js`, which is **not tracked** in this snapshot; its success beacon at `:1084` is `P722$ ... gpuDirect=1`, not the `P1410$ ... gpuDirect=1` the docs promise (`README.md:67`, `14.10-DEBUG-MENU.md:28`). Verdict: **unproven** reproducibility from the pinned tree.

- `README.md:55-56` says 14.10 auto-selects `payload.probe1410.js` when the default 14.00 probe is configured, but `src/main.js:97-100` only switches when `POC_SCRIPT === "payload.probe757.js"`, while `index.html:304` selects `payload.probe722.js`. Verdict: **contradicted** by code.

- `README.md:10` badges "privilege userland (uid 1)" while `ftp_payload.c:4-6` describes the payload as root/unjailed and `marhen_payload.c:216-259` patches credentials/rootdir; `index.html:286-302` records prior root-escalation results in comments (claims, not code). Treat the shipped bundle as capable of privileged behavior.


## What would need to change before this could be shipped


1. Pin an SDK revision with explicit 14.00 **and 14.10** firmware cases, rebuild every shipped ELF from a matching source tree, and re-run this static audit on the rebuilt bytes; prove the target firmware immediate in startup disassembly, not in prose.

2. Remove or gate the unauthenticated ELF loader and FTP server; if retained, bind loopback only, require authentication/signatures, add `offset+filesz <= size` and correct vaddr/entry bounds, check every write/close/fsync, close fds on every error path, and eliminate unconditional success notifications.

3. Remove the hardcoded UDP exfiltration destination and the tester-injected HEN autoload URL; make any payload transfer or console-side fetch require explicit per-action approval rather than a default-on flag.

4. Harden the host: loopback bind by default, dedicated non-root port or capability with documented privilege, allow-list only `document/`, reject `..`/dotfiles/`.git`/`certs`/source, cap Content-Length and streaming body size, path-prefix normalization (not `lstrip`), and generate/rotate a per-run certificate that is never served.

5. Reconcile the docs with the pinned tree: name the actual probe/ELF used by the evidence logs, republish raw captures with pinned hashes, and downgrade "verified" claims to author-attributed until locally graded. Delete or clearly quarantine the byte-identical and source-mismatched prebuilts.

6. Only after 1–5: obtain explicit approval naming each exact ELF and action, keep firmware installation categorically out of scope (`PS5/UPDATE`, Safe Mode, Update System Software remain forbidden), verify input/output hashes and free-space margin, monitor and define stop conditions, and validate any decrypted output offline. No such approval exists for this audit.


## Method and completeness


Static tools only: `file`, `readelf`, `objdump`, `strings`, `sha256sum`, `git cat-file`, and capstone 5.0.6 from the repo `.venv` for byte-level firmware-switch disassembly. The full source sweep is pattern-based plus manual reading of every substantive file; the 37 generated probe JS variants were swept individually and reviewed by family, not executed or parsed as code to run. No ELF or JS from the snapshot was executed; no host server was started; no PS5 was contacted; no PUP was downloaded; nothing was pushed or posted. All work is local in the named worktree.


Verification gate at the pinned tip: `.venv/bin/python tools/verify_offline.py` and `python -m unittest tests.test_offline_verification` both report 576 tests with 1 failure (6 skips in the full run). The failure is the pre-existing inventory pin (`findings/progress.json` expects 412 HTML probe files; the pinned tree tracks 434) — it is unrelated to this doc-only branch, whose only working-tree changes are three new files under `findings/`. No repin was attempted in this audit.


Verdict granularity is static: **requires-hardware** items remain unverified on a real console, and **unproven** items lack byte-to-source or claim-to-capture linkage.

