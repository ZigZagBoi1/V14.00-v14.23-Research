# FW 14.20 PS5 Pro — Canvas2D UAF bidirectional R/W CONFIRMED on retail console (2026-12-19)

Status: **[M] measured on device**, reporter-grade POSITIVE result, with committed beacon logs.

The Canvas2D desynchronized-getter UAF (CVE-2026-43720 family, p552/p553 mechanism, f3
discriminator) is ALIVE on a retail **PS5 Pro (CFI-7000 series)** on FW **14.20**
(WebKit 605.1.15 / Safari 17.0 UA). The WebKit UA string is identical across PS5 models;
the unit was identified as Pro out-of-band from console settings. Reported by
elanonimo832 — the same reporter of the original external 14.20 confirmation (3/3 cold
boots, incorporated 2026-11-09, see `ISSUE_RESPONSES_2026-11-09.md`); this is a second
run by that reporter, now with the console model pinned (Pro) and the full beacon log
committed. It also independently reproduces the 2026-12-18 14.23 confirmation
(`FW1423_CANVAS_RW_CONFIRMED_2026-12-18.md`) on a different hardware variant than the
fat/slim boards the repo benches on.

## Evidence

Probe: `probes/fw1423/f3-canvas-discriminator.html` (unmodified, defaults spray=80/rounds=3).
Delivery: direct Ethernet PC↔PS5 (no router), dns_hijack + serve.py --port 443 + User's Guide.
Log: `details/fw1420_f3_canvas_rw_20261219.log` (server-timestamped, 30 beacons).

One session, three rounds, spray=80:

- `F3-START ua=Mozilla/5.0 (PlayStation; PlayStation 5/14.20) AppleWebKit/605.1.15`
- Every round: `TRIGGER getter=1|inner=true|outer=true|same=false` — reentrant getContext
  yields a DISTINCT wrapper (unpatched signature).
- Every round: `ALIAS-FOUND` (spray canvas shows values written through the stale wrapper;
  N=7, 6, 11) AND `REVERSE-OK` (writes through a spray canvas visible through the stale
  wrapper) = FULL BIDIRECTIONAL R/W, 3/3 rounds.
- Every round: `PROP-ALIAS` (lineWidth=31337.5 written via stale reads back via alias).
- `F3-ALIVE: probe completed`, zero renderer crashes, `F3-VERDICT: RW_CONFIRMED`.

## What this establishes

- The 14.20 WebKit entry point is the Canvas2D channel, same as 14.23 (FontFace entry
  state on 14.20 untested here — this run only proves the canvas channel).
- The p635 escalation family (info-leak → addrof → ArrayBuffer, `f5`/`f4`/`f6`/`f7`,
  `p629` offset map) can be run against 14.20 over this channel; VP-relative vtable
  offsets transfer across firmwares per the repo's cross-FW notes, base-relative do not.
- Kernel side unchanged: AIO hardened on 14.20 (cancel/delete always -1), IPMI H5
  double-free (syscall 622) analyzed for 14.10/14.22 but not verified on 14.20.

## What this does NOT prove

- No kernel read/write, no code execution, no privilege escalation — userland canvas
  R/W only (6-double transform matrix channel + shared state fields).
- Single session, 3 rounds, spray=80. No cold-boot battery, no spray=300 arm, no
  cross-boot reclaim statistics. Hit-rate claims for 14.20 beyond the external 3/3
  cold-boot report remain [R].

## Repro notes

Direct Ethernet, PC static 192.168.50.1/24, PS5 192.168.50.2, gateway+DNS primary = PC.
DNAT everything from the PS5 subnet to the PC (udp/tcp 53, tcp 443) so the fire does not
depend on the console's DNS settings. UFW (or equivalent) must allow the subnet on the
wired interface — DNAT'ed packets die at FILTER INPUT otherwise, and the console silently
retries via its secondary DNS after ~8s.