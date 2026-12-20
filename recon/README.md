# 14.23 recon campaign

Self-contained PS5 **14.23** WebKit recon kit. It provides the live payload and
station used for two measured results:

- **2026-12-16 — WebProcess arbitrary read/write** via the
  `CSSSegmentedFontFace::fontRanges()` reentrancy UAF (`phase 06_fontseg`,
  variant `sread2`). Write-up:
  [`../findings/WEBKIT_14_23_FONTSEG_ARW_2026-12-16.md`](../findings/WEBKIT_14_23_FONTSEG_ARW_2026-12-16.md);
  sanitized beacons:
  [`evidence/fontseg_arw_proof_20261216.jsonl`](evidence/fontseg_arw_proof_20261216.jsonl).
- **2026-12-19 — JSC native-call primitive** via `NativeExecutable::m_function`
  redirect (`phase 08_krecon`, `fastJsc` branch). Write-up:
  [`../findings/JSC_NATIVECALL_14_23_FINDINGS_2026-12-19.md`](../findings/JSC_NATIVECALL_14_23_FINDINGS_2026-12-19.md);
  sanitized beacons:
  [`evidence/jsc_nativecall_proof_20261219.jsonl`](evidence/jsc_nativecall_proof_20261219.jsonl).

No kernel stage is included. Both results are WebProcess userland primitives on
retail 14.23.

## Layout

```
recon/
  agent/
    index.html          page served to the User's Guide
    compat.js           beacon tagging + settle shim
    arw23.js            recon-hooked copy of exploit/webkit/arw.js (phases 02-04)
    phases/
      00_env.js..05_entry.js, 07_xmlprobe.js  earlier calibration/XML probes
      06_fontseg.js     CSSSegmentedFontFace fontRanges UAF -> ARW
      08_krecon.js      ARW + GOT/JSC kernel-recon and fastJsc branch
  host/
    station.py          DNS + HTTPS + JSONL beacon capture + control panel
    analyze.py          session JSONL -> Markdown report
  evidence/             sanitized beacon excerpts for the two findings
  .gitignore            state/, captures/, reports/ stay local
  README.md
```

`state/`, `captures/` and `reports/` are generated locally and ignored. They
contain the self-signed TLS key and per-console data and are never committed.
The 14.23 exploit/firmware offset placeholders are intentionally not shipped as
calibrated data.

## Quick start

Requirements: Linux host and the console on the same LAN; Python 3 + OpenSSL;
root privileges on the host for ports 53/443. The station creates a self-signed
certificate on first run under `recon/state/`.

1. On the PS5, disable automatic firmware downloads/rest-mode auto-install, and
   set the console's DNS server to this host's LAN IP.
2. Start the station:

   ```sh
   # JSC native-call / structure-recon payload
   sudo python3 recon/host/station.py --phase 08_krecon --variant sread2

   # or the standalone ARW proof
   sudo python3 recon/host/station.py --phase 06_fontseg --variant sread2
   ```

   The control panel listens on `http://<host-lan-ip>:8081/`.
3. Open the PS5 **User's Guide**, accept the self-signed certificate warning
   once, and let the page run. The guide caches aggressively: fully close and
   reopen it between attempts.
4. Beacons and captures land under `recon/captures/`. Analyze locally with:

   ```sh
   python3 recon/host/analyze.py
   ```

The station's DNS server hijacks `ps5.np.playstation.net` and
`manuals.playstation.net` to the host and answers other names with NODATA; the
update-check name is sinkholed while the station is the console's resolver.

## Notes on the 14.23 findings

- **Do not create the same-origin iframe before the ARW chain.** It shifts the
  stage-2 heap layout and can make reclaim miss (`no_magic`). The current JSC
  payload leaks only `Math.sin` / `Math.cos` from the main realm.
- **Host call trampoline:** `Math.cos`/`Math.sin` are host `JSFunction`s. The
  LLInt `nativeCallTrampoline` passes `JSFunction::m_scope` (`jf+0x10`) as rdi
  and dereferences `m_scope+0x38` as `JSGlobalObject::m_vm` both before and
  after the call. Details and live layout offsets are in the 2026-12-19
  finding.
- The worker-based liveness oracle never produced beacons in this WebView;
  use the station log plus the visible page state.
- A crash only takes down the guide's WebProcess; reopen the guide to retry.
