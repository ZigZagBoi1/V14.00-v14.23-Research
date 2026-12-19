# Post-MarHEN status reconciliation (offline)

Date: 2026-12-19. Offline only: no console runs, no payload transfer, no remote posts.
This reconciles the repo's current-status prose with the 14.00 evidence and code already
committed on `master` (head `1d16c26bd` at the time of writing). Historical rows in
append-only ledgers are left intact; each correction below is dated.

## Scope

- **14.00**: kernel read/write, compiled ELF execution and Debug Settings are demonstrated
  on retail consoles. MarHEN's privilege-escalation patch is shipped in the payload and
  reported as verified on a fat/launch (CFI-1000) console.
- **14.10 / 14.20–14.23**: no kernel R/W result is claimed here. `findings/RETAIL_14_00_KERNEL_RW_2026-12-18.md`
  explicitly refuses to transfer the 14.00 milestone to other firmware, and `details/STATE.md`
  keeps 14.10 open with bench A away until 2027-01-04.
- Everything is tethered: reboot clears the kernel patches. No persistence, package
  execution, or measured hit rate is claimed.

## Evidence actually committed

| Claim | Grade | Evidence |
|-------|-------|----------|
| 14.00 kernel R/W and compiled ELF execution (`P730JX CODEEXEC=1`, `elfOk=1`, `VERDICT 79`) on one retail console | [M] | `evidence/14.00-local-probe730-pid79.log`; `findings/RETAIL_14_00_KERNEL_RW_2026-12-18.md` |
| The same full chain independently reproduced on a second retail 14.00 console (PID 83) | [M] | `evidence/14.00-retail-probe730-pid83.log` (PR #388, attributed to @JohnThe3rd-naaep; the committed log's hash and gated success beacons were checked during that PR's review) |
| Debug Settings flags written and read back (`P730L ... newSf/newQa/newT/newUt`, `P730G2 match=1`) | [M] | `evidence/14.00-retail-probe730-pid83.log` lines 319 and 869; the writes are in `exploit/motosquid-14.00/document/en/ps5/src/poc/payload.probe730.js` (`P730L` beacon, ~lines 1340–1368) |
| MarHEN full ucred (prison0, caps `-1`, authId) and filesystem escape (`fd_rdir`/`fd_cdir` = rootvnode), with `getuid=0` and `sandbox=0`, on fat CFI-1000 14.00 | [R] | commit `ea5c5fdbf` message (author-reported `fpOk=1`, `prison0`, `rootvnode`, `rootFinal=1`, `elfOk=1`, `getuid=0`, `sandbox=0`) and the shipped full-patch code in `document/en/ps5/src/poc/payload.probe730.js`. No raw capture of that specific escalation run is committed, so it does not meet this repo's [M] bar. |
| FSELF/FPKG verification bypass | not shipped | no `FSELF`/`FPKG` hook exists in either shipped `payload.probe730.js`; README is correct that this remains open |

Grades follow the repo convention: [M] requires a committed raw capture, [R] is an
attributed report, [S] is a static/offline conclusion. External on-device results stay
attributed to their author and are not relabelled as local measurements.

## Stale current-status claims

- `README.md`, section "Current work: MarHEN (full jailbreak)": said the ucred patch,
  filesystem escape and qa/security flags were still to build. The ucred and filesystem
  patches are shipped and reported verified in `ea5c5fdbf`, and the flag writes appear in
  the shipped payload and the PID 83 capture. The section was replaced in place with the
  scoped status above; FSELF/FPKG and reliability remain open.
- `findings/state/STATUS.md:625-630` ("KERNEL R/W = UNSOLVED FOR THE WHOLE SCENE", "a
  kernel READ primitive that DOES NOT EXIST yet"): accurate on 2026-12-01, superseded for
  14.00 by the committed 2026-12-18 evidence. A dated 2026-12-19 pointer was added; the
  old section remains as the record of what was known then.
- `findings/state/DISCOVERIES.md:289` ("NO public kernel R/W exists above 13.60 for
  ANYONE ... The enabling kernel bug is UNDISCOVERED"): same; the 2026-12-01 row is
  retained and a dated 2026-12-19 correction was appended.
- `findings/CAPABILITY_GRAPH.md:127` ("No kernel R/W primitive to use these addresses")
  is **not** stale: those addresses are 14.10 values from `details/STATE.md`. Left unchanged.
- Historical POCs that describe earlier stages are explicitly retained by `README.md:21`;
  none were edited.

Two README build instructions also pointed at files that do not exist at the repository
root (`document/en/ps5/src/...`, `host.py`); both live under `exploit/motosquid-14.00/`.
Those paths were corrected in place.

## What remains open

- FSELF/FPKG verification bypass: no shipped hook, no package/backup loading claim.
- Reliability: hit rate and slim/fat coverage are not established by one successful run
  per console; the MarHEN escalation has an author report, not a committed raw capture.
- 14.10 kernel R/W and the WebKit-to-kernel pivot: unchanged; bench A returns 2027-01-04
  with firmware verification first (`details/STATE.md`).
- No persistence: Secure Boot and reboot defeat the tethered patches.
