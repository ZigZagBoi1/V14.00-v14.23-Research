# Retail PS5 14.00 kernel read/write and ELF proof

**Status: demonstrated on two retail 14.00 consoles.** The 14.00 kernel R/W milestone is complete (100%). The PID 79 run below is the original local capture ([M]); the independent PID 83 full-chain capture (`evidence/14.00-retail-probe730-pid83.log`, PR #388) was contributed by @JohnThe3rd-naaep and stays author-attributed [R] here rather than being folded into local [M] evidence. The wider 14.00–14.23 jailbreak project and reliability work remain open. No 14.10–14.23 kernel R/W result is claimed here. (status correction 2026-12-20)

The integrated code is in [`exploit/motosquid-14.00/`](../exploit/motosquid-14.00/). It is based on MotoSquid's [`14.00-elf-loader-codeexec`](https://github.com/MotoSquid/PS5-14.00-Debug-Menu/releases/tag/14.00-elf-loader-codeexec) release, commit `fcc8bd1`, with local 14.00 calibration and fd-layout changes. Credit for the underlying chain and release belongs to MotoSquid, Andrew-dll, mja00, and the contributors named in the upstream README.

## Local run evidence

The retained host log is [`evidence/14.00-local-probe730-pid79.log`](../evidence/14.00-local-probe730-pid79.log). On the local run with PID 79:

- `P730F ready=1|hit=1024` shows the forged fd was found after the donor and table scans.
- `P730G2 ... match=1` records the GPU physical write and four matching reads of the 14.00 Debug Settings flag page.
- `P730K ... readMatch=1|rootFinal=1|verifyOk=1` records readback and cleanup.
- `P730JX step=call ... CODEEXEC=1` records the compiled ELF proof returning `HOME`, with matching PID, memory, sum, and notification checks.
- `P730$ ... gpuDirect=1|jxOk=1|elfOk=1|err=0` and `VERDICT 79` close the run.

These are probe readbacks and execution markers on the tested console. They establish a working 14.00 kernel read/write chain in this run. They do not establish unlimited arbitrary kernel R/W for every process, reboot persistence, stable hit rate, package execution, or a 14.10–14.23 result. The Debug Settings menu itself should be checked after returning Home and reopening Settings; a notification alone is not proof that the menu is visible. **Update (2026-12-20):** the PID 83 capture's `P730G2 ... match=1|phase=jit_cred` proves the flag-page write/readback, not the Settings UI; commit `7b9ea5c4` reports the menu visible, which stays author-reported [R] until a raw capture of the UI is committed. The caveat above remains the record of the PID 79 run.

## Local adaptation and reliability

The console's first duplicate fd was 17; the release trace used 14. `probe730` now measures this difference and adjusts the pre-dup count. In the local run `preEndFd` became 4013, matching the release trace. The 14.00 WebKit `winner_anchor` is 43, matching repeated local winner observations. Candidate fd reads include nearby slots, and the cap16k fast path validates a table signature before selecting it.

The successful forged fd was 1024, an original candidate. Thus the adjacent-fd reads did not directly create this hit. Earlier local runs missed the donor tail or found one but missed the forged fd. One successful run after a reboot cannot separate the effect of fd alignment from probabilistic reclaim or boot state. Repeatability and hit rate remain unmeasured.

The 14.10 progress rubric in [`PROGRESS_AUDIT.md`](PROGRESS_AUDIT.md) still applies to 14.10. Its percentage must not be used as a cross-firmware project completion score.
