# PS5 14.23 full-chain candidate from PR #415

This directory is an isolated 14.23 adaptation of [Unkown607's 14.20 full-chain
payload in PR #415](https://github.com/ZigZagBoi1/V14.00-v14.23-Research/pull/415).
It contains the FontRanges WebKit entry, native chain, kernel read/write path,
GPU security-flags write, sandbox escape, JIT execution, and ELF loader. The
14.20 chain authors deserve credit for that work; the changes here select 14.23,
retain the 14.20-derived geometry and offsets as candidates, and patch three
firmware comparison bytes in the ELF.

## Status and limits

- **One completed cold run** on 2026-12-22, run
  `rmxxyz6e1-04b8069dcd2a4d24`, after a full PS5 restart with User's Guide
  opened as the first browser page. The operator reported firmware 14.23;
  a console-version photograph was not captured.
- The run logged UID 0, a GPU write and restored page-table leaf, an SDK
  kernel-address read/write check, eight-byte copyout and copyin checks, ELF
  fetch/mapping, and ELF entry returning 0. A separate console photograph
  showed `★Debug Settings` after the run. See
  [sanitized evidence](evidence/14.23-verified-run.log).
- The operator saw an ELF bootstrap message, but the message text in the
  photographs is overexposed. The entry-return beacon is the stronger evidence
  for ELF execution.
- TCP 9021 accepting a second ELF, a HEN or kstuff payload, package
  installation, persistence across reboot, and repeatability on another
  14.23 unit **have not been verified** by this run.
- Both `src/firmware/offsets/14.23.js` and
  `src/firmware/calibration/14.23.js` deliberately retain
  `calibrated: false`. One working path does not validate every unused
  offset or a general 14.23 calibration.
- A previous trial with the original 14.20 ELF reached `elx-pre` and then
  produced a System Software Error. A patched warm trial stopped earlier at
  `P12FD_ENTRY_MISS`. The patched cold trial succeeded. Firmware-selector
  bytes and cold/warm state changed between trials, so the result does not
  isolate which difference caused the ELF return.

## Files and provenance

The executable JavaScript under `src/` and the entry HTML files are identical
to PR #415's 14.20 bundle except for `src/main.js` and the added
`14.23.js` firmware files. The latter copy 14.20 values with a 14.23
selector. The bundled `14.20.js` files are unchanged provenance references;
the 14.23 loader selects only `14.23.js`.

`elfldr.elf` is 394,480 bytes. Compared byte for byte with PR #415's
`elfldr.elf`, exactly three bytes differ: file offsets `0xAB3A`,
`0x2282A`, and `0x3C06A`, each changed from `0x22` to `0x23` in a
firmware comparison. `tools/patch_elf_selector.py` applies those changes
only to the SHA-256-verified original and checks the expected output hash.
`elfldr-src/` is the upstream reference source from PR #415; it was not
rebuilt for this trial, so it is not represented as independently rebuilt
14.23 source.

| File | SHA-256 |
| --- | --- |
| PR #415 original `elfldr.elf` | `414b08604a058c6a464b13bdbc43b1cc200096bdbd1b16412b31c360e3856b84` |
| This candidate `elfldr.elf` | `8e38f8ad0c7e4ebab399c80db11a659496e0ca7420d0bcb0986b667150533dbb` |

The included `host.py` is the trial host with site-specific certificate
paths and PS5 IP replaced by portable configuration. It keeps the one-entry
gate. The **exact public host configuration has not been rerun on the PS5**;
the successful run used the same host logic with private LAN values. Raw
beacons, console identifiers, TLS keys, and private LAN addresses are not
included.

## One-shot setup for a new session

1. On the PC, install Python 3 and OpenSSL. From this directory, start
   `host.py` with the PC and PS5 LAN addresses. For example, replace both
   documentation addresses in:

   ```sh
   python3 host.py --ip 192.0.2.10 --ps5-ip 192.0.2.20
   ```

   The host binds HTTPS TCP 443 and, unless `--no-dns` is used, DNS UDP 53.
   Those ports may require administrator/root rights. It creates a local
   self-signed certificate in `certs/` on first use. The cert and beacon log
   are ignored by Git.

2. Set the PS5's primary DNS to the PC's LAN IP and use the User's Guide
   route. If DNS is provided separately, add `--no-dns`. Accept the
   certificate prompt if the console shows one. Keep the LAN private.
3. Fully restart the PS5, return to Home, and open User's Guide as the first
   browser page. The page runs automatically. Avoid Reload or repeated Guide
   opens during the same trial. The host permits one Guide entry from
   `--ps5-ip` per process; another returns HTTP 410.
4. Preserve the beacon log and record the last marker if the Guide closes or
   shows a memory/system error. Do not count a page that simply stays open
   as a success. This chain can crash the console.

A separate, fresh process and a new run log are needed for a deliberate
rerun. This published snapshot is evidence of one successful path, not a
measured hit rate. The live successful host was left running on the operator's
PC and is separate from this copy.

## Success markers from the completed run

The log records these milestones in order:

```text
1121 p12fd-root-check|getuid=0x00000000|geteuid=0x00000000
1143 p12fd-gpu-leaf-verified|ok=1
1144 p12fd-gpu-srccheck|srcFlags=0x100000000000017|want=0x100000000000017
1330 p12esc2-sdk-rw|val=0x1122334455667788|expect=0x1122334455667788|ok=1
1331 p12esc2-sdk-copyout|rv=8|ok=1
1332 p12esc2-sdk-copyin|wrv=8|ok=1
1336 p12esc2-elx-fetch|status=200|len=394480|magic=7f454c46
1337 p12esc2-elx-loaded|mainRet=0|stopSys=0|stopKernel=0|stopInit=0
1343 p12esc2-elx-ret|out=0
1344 VERDICT|P12FD_GPU_WRITE|jxOk=1
```

`p12esc2-elx-ret|out=0` establishes an ELF entry return in this process;
it does not alone establish that TCP 9021 accepted a payload or that any
additional ELF ran. Those are separate tests.

## Credits and licenses

- Original full-chain design and 14.20 payload: [Unkown607's
  PR #415](https://github.com/ZigZagBoi1/V14.00-v14.23-Research/pull/415).
- The underlying 14.x research and repository:
  [ZigZagBoi1/V14.00-v14.23-Research](https://github.com/ZigZagBoi1/V14.00-v14.23-Research).
- The original bundle credits Andrew-dll's Galberik userland.
- ELF loader reference source: [ps5-payload-dev/elfldr](https://github.com/ps5-payload-dev/elfldr),
  GPL-3.0-or-later; see `elfldr-src/LICENSE`.

This bundle's MIT license is in `LICENSE`; the ELF loader source keeps its
separate GPL license. Use this only on a console you control.
