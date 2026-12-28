# Contributors

Thanks to everyone who has contributed to the PS5 14.10 kernel research project.

## Project Lead

- **ZigZagBoi1** — [@ZigZagBoi1](https://github.com/ZigZagBoi1)

## Contributors

- **Rithik Janarthanan** — [@ng643](https://github.com/ng643) — WebKit engine fingerprint, capability map, crash oracle, metadata overflow ceiling analysis
- **4TheDoctor** — [@4TheDoctor](https://github.com/4TheDoctor)
- **Portablelle** — [@Portablelle](https://github.com/Portablelle) — p161 blob fix, 81400 false-positive retraction
- **Unkown607** — [@Unkown607](https://github.com/Unkown607) — merged PRs #9, #31, #34-35, #58 (13.60 syscall name maps, compat-table capture identification, thr_create panic root-cause analysis)
- **Unkown607** — [@Unkown607](https://github.com/Unkown607) — additional merged PRs: #397 (14.20 Debug Settings physical-write result; landed wsjardijn's authored commit fe5a8fea via the Unkown607/fw1420-debug-settings-20261219 branch) and #415 (verified PS5 14.20 full WebKit chain, payloads/14.20-full/, commit 0a877198)
- **cobrajet302gt** — [@cobrajet302gt](https://github.com/cobrajet302gt)
- **kaydzer0305-png** — [@kaydzer0305-png](https://github.com/kaydzer0305-png)
- **pastawithpesto** — [@pastawithpesto](https://github.com/pastawithpesto) — upstream WebKit research, false-positive analysis
- **wsjardijn** — [@wsjardijn](https://github.com/wsjardijn) — commit author of fe5a8fea "docs(fw1420): add Debug Settings physical LOAD2 write result [M]" (2026-12-19), the FW 14.20 ★ Debug Settings unlock, landed via Unkown607's PR #397 branch (merge 46da0ee4)
- **Arjun Dhir** — [@ArjunD717](https://github.com/ArjunD717) — send_probe tooling parity, Lua 5.1 syntax gate in CI, probe-ID and count corrections, AIO double-free retraction
- **Rajkamal** — [@jsrkamal2002](https://github.com/jsrkamal2002) — p817 magic-gated base discovery, `parse_beacons` analyzer, boundary() polarity fix, sys 601 limits-of-evidence, sysent tail contracts, galberik cross-check, STATE/TODO status refresh, #357 14.00 RTM_GET verdict (PARTIAL S)
- **sanechkin79** — [@sanechkin79](https://github.com/sanechkin79) — retail 14.00 console datapoints (galberik calibration/VERDICT 88, AIO batch 661-670, reproducible delete-vs-delete double free) attributed as external [M]
- **Guilherme Athayde** — [@guiathayde](https://github.com/guiathayde) — collision-capture path fix (keep capture paths relative when mkdtemp returns an absolute path)
- **hex0x42424242** — [@hex0x42424242](https://github.com/hex0x42424242) — offline bench 12-11: EVFILT-15 lead assessment, sys622 reachability probe (p900), commit.js stdout fix
- **elanonimo832** — [@elanonimo832](https://github.com/elanonimo832) — PRs #396 (FW 14.20 Pro Canvas2D bidirectional R/W confirmed, findings/FW1420_CANVAS_RW_CONFIRMED_2026-12-19.md) and #413 (Canvas2D chain probe results, findings/FW1420_CANVAS_CHAIN_PROBE_2026-12-20.md; run-level grades regraded [R] pending committed beacons)
- **gringoestrangeiro** — [@gringoestrangeiro](https://github.com/gringoestrangeiro) — PR #404: 14.23 FontSeg ARW findings (findings/WEBKIT_14_23_FONTSEG_ARW_2026-12-16.md) and JSC native-call route findings (findings/JSC_NATIVECALL_14_23_FINDINGS_2026-12-19.md); the PR-branch commit b0a26457 is authored in git as "confiacomcompany"
- **JohnThe3rd-naaep** — [@JohnThe3rd-naaep](https://github.com/JohnThe3rd-naaep) — PR #388: independent second-console retail 14.00 full-chain reproduction, evidence/14.00-retail-probe730-pid83.log (PID 83; cited as [M] in findings/POST_MARHEN_STATUS_RECONCILIATION_2026-12-19.md)
