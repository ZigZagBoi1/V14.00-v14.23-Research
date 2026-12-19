# Bench runbook: 2027-01-04 return

> Pre-flight checklist and run order for the first bench session after the break.
> Every item that says **MUST** is a gate: if it fails, stop and investigate.

## 0. Before powering on the console

- [ ] DNS: the console's primary DNS points to this host; secondary is `0.0.0.0`.
      PSN update DNS (`*.playstation.net` for update endpoints) is **blocked** by the
      host's DNS rules (verify: `dns.conf` has the update hostnames returning `0.0.0.0`).
- [ ] Host: `python tools/bench/prerun_payload_check.py <probe>.js --insecure --boot
      tools/bench/boot.bench-ext.js` **MUST** pass for the first probe (p922).
- [ ] The host serves from `gpu-stale-pte-14.10` (or its successor), not `bench-1211c`.
      The branch has the BOOT_UA beacon, the semantic lint, the raw-item harness and
      the rop.bench-ext.js.
- [ ] `tools/bench/rop.bench-ext.js` is installed as `native/rop.js` in the galberik
      tree the host serves. `boot.bench-ext.js` is installed as `native/boot.js`.

## 1. First run: firmware confirmation (**MUST**)

Power on the console. Open the User's Guide. The first `BOOT_UA` beacon says:

```
BOOT_UA fw=<version>|fw_offsets=<version>|ua=<user agent>|done=1
```

- `fw` **MUST** be `14.10`. If it says anything else, **the console updated**. Stop.
- `fw_offsets` **MUST** be `14.10`. If it differs from `fw`, the page loaded the wrong
  offsets file (a host misconfiguration).

Write the first ledger row of the session:

```
python tools/state.py row boot-confirm-20270104 --claim "first boot after break: firmware 14.10 confirmed by BOOT_UA" --result "fw=14.10|fw_offsets=14.10|ua=..." --grade M --capture <log>
```

## 2. Run order

| # | Probe | What it answers | On failure |
|---|---|---|---|
| **1** | p922 | Does the GPU read a GPU-bit page on 14.10? (`GPU_SEES_GPU_PAGE` or refused) | If `dest_mmap_refused` or `cmd_mmap_refused`: run p923 (the mprotect fallback). If `GU_SUBMIT_REFUSED`: the GPU line may be closed on 14.10 — record and stop. |
| **2** | p925 | Do the 12 credential-gated syscalls return EPERM from WebContent? (section 5 closure) | If any returns something other than -1/EPERM, the group reopens. Record the result. |
| **3** | p924 | fd-table reclaim: 8,220 dup + COW + `ftruncate(0)` + GPU DMA + F_GETFL scan. **The round-17 ioctl is WITHHELD by default** (a wrong `f_ops` is a kernel indirect call = panic). Answers two things safely: does the process survive the stale-PTE path, and does a forged fd land (`P924_SCAN hitFd=N`)? | See §3. |
| **4** | **p926 (TO BUILD)** | GPU-DMA bootstrap kernel read: DMA-copy kernel pages to userland and emit the bytes -- **no forged file, no `f_ops`, no indirect call**. Scan the bytes offline to MEASURE the 14.10 `shm_ops`. First real kernel read; the bootstrap §7.3 prescribes. | See `findings/P926_GPU_DMA_BOOTSTRAP_DESIGN.md`. |
| **5** | p924 (measured) | Re-run p924 with the measured `shm_ops` injected as `globalThis.P924_SHM_OPS_14_10`. Now `fo_ioctl` is the real `shm_ioctl` and the ioctl is a kernel read, not a blind call. | If it crashes, the measured value is wrong -- **do not brute-force** (each wrong value panics); re-derive from p926. |

**Order rationale:** step 3 confirms the reclaim; the kernel-read bootstrap is p926 (step 4); the forged-file ioctl (step 5) is last, only after `shm_ops` is measured. Never run step 5 with the 14.00 default RVA.

**Between runs:** close and reopen the User's Guide (new WebProcess). Never `location.reload()`.

## 3. Reading p924's result

| Beacon | Meaning | Next |
|---|---|---|
| `P924_STOP` with `open_failed` | A setup fd failed. Record the errno and investigate. | — |
| `P924_DONE` with `hitFd=-1` | No candidate fd returned the planted flags. The fd-table did not land on the freed pages. | Re-run (probabilistic). After 3 misses, record as the result. |
| `P924_SCAN hitFd=N hitSlot=0` | A candidate fd returned the planted flags. The reclaim worked. | Default run: `P924_BLOCKED` follows and the ioctl is withheld (safe). This is the signal to build/run p926. |
| `P924_BLOCKED` | Reclaim landed but the ioctl was withheld: no measured 14.10 `shm_ops`. | Expected on the default run. Go to p926 (step 4), then step 5. |
| `P924_DONE` with `hitFd>0` and no crash, **measured run only** | The ioctl read completed. The beacon carries the read value. | If the value looks like a kernel pointer (`0xffffffff8XXXXXXX` after adding the slide), the RVA was right. If it looks like garbage, adjust `SHM_OPS_RVA` and re-run. |
| Crash after `P924_SCAN` | Only possible on the measured run (step 5): the injected `shm_ops` is wrong, so the ioctl called through a bad `f_ops`. | Do **not** brute-force the RVA -- each wrong value is a panic. Re-derive `shm_ops` from p926's dumped bytes. The default run cannot reach here (ioctl withheld). |
| Crash in R9 (no `P924_SCAN`) | `ftruncate(0)` or the stale PTE handling killed the process. The GPU line may differ from 14.00. | Record as the result (the stale-PTE question is answered negatively). |

## 4. After every run

```
python tools/state.py row <probe> --claim "<what>" --result "<beacon summary>" --grade M --capture <log>
```

One line per run. Grade `V` for a probe that died before reaching the handler. Grade `D` for
a dead end with the reason. Never grade a failure `M` on a run that died.

## 5. Safety rules

- **Never run a kernel write on 14.10.** The D1 probe (p924) reads only.
- **One probe per page load.** Close and reopen the Guide between runs.
- **Never power off the console from the host.** Close the Guide, let the console rest.
- **If the console crashes (CE-108262-9),** wait 60 seconds, reopen the Guide. If it
  crashes again on the same probe, record it and move to the next probe.
- **Never run with a stale payload.** Use `prerun_payload_check.py` before every probe change.
