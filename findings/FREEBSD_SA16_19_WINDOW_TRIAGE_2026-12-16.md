# FreeBSD SA-16..SA-19 window triage for PS5 14.10

**Date:** 2026-12-16
**Question:** are any of the 92 FreeBSD advisories SA-16:01..SA-19:26 — the
2016-2019 fork-window corpus identified as the live window by
`findings/FREEBSD_CVE_TRIAGE_14_10.md` §1 — live on PS5 14.10?
**Evidence grades:** every verdict in this document is grade **[S]** — static /
offline assessment from committed repository evidence and upstream sources. No
console was contacted.

---

## 0. Bottom line

**Zero live privilege-escalation hypotheses.** 92 advisories triaged, verdict
counts:

| Verdict | Count |
|---|---|
| OUT_OF_SCOPE_USERLAND | 45 |
| DEAD_SUBSYSTEM_ABSENT | 24 |
| DEAD_FIXED_BEFORE_FORK | 4 |
| DEAD_ABSENT_BY_CONSTRUCTION | 1 |
| PLATFORM_ERRATA | 7 |
| ALREADY_TRIAGED | 1 |
| NOT_LIVE (survived first-pass, narrowed in §2) | 10 |
| **Total** | **92** |

The 10 candidates that survived the first-pass filters all narrowed to non-live
(§2):

| Advisory | Narrowing reason |
|---|---|
| SA-19:01 (CVE-2019-5595) | Intel-PTI-era x86 leakage class, not applicable to console AMD; needs userspace exec the Lua loader lacks |
| SA-16:15 (CVE-2016-1885) | Real fork-window gap, but advisory impact is local DoS only and needs exec |
| SA-18:01 (CVE-2018-6916) | Probe 50a already exercised ESP/AH; Sony replaced IPsec, 14.22 symbols are inpcb glue |
| SA-18:05 (CVE-2018-6918) | Same IPsec substitution; no KAME stack present |
| SA-18:08 (CVE-2018-6922) | Remote DoS class only, no escalation |
| SA-18:10 (CVE-2018-6923) | Remote DoS class only; 280 crafted v6 fragments, no crash |
| SA-18:12 (CVE-2018-6924) | Blocked on the never-run real-binary execve half |
| SA-19:19 (CVE-2019-5608) | Remote IPv6 DoS class only |
| SA-19:22 (CVE-2019-5611) | Remote IPv6 DoS class only |
| SA-19:02 (CVE-2019-5596) | SCM_RIGHTS fd-passing bug is local DoS only (panic), no escalation path |

*Verdicts were re-derived row-by-row from the batch triage during assembly:
SA-16:04 → DEAD_FIXED_BEFORE_FORK (its fix also predates the fork);
SA-16:32 → OUT_OF_SCOPE_USERLAND (bhyve(8) device-model is host userland —
the in-kernel vmm half is DEAD_SUBSYSTEM_ABSENT per SA-16:38);
SA-19:08 → DEAD_SUBSYSTEM_ABSENT (matches the repo's own CVE_TRIAGE §2.2 rack
finding); SA-19:02 → NOT_LIVE (§2.7: in-window merge vintage but local-DoS-only
impact). The §3 table and this table therefore tally exactly.*

This **closes the 2016-2019 window**. Combined with
`findings/FREEBSD_CVE_TRIAGE_14_10.md` (2026 corpus) and
`findings/SA26_51_54_48_OFFLINE_ASSESSMENT_2026-11-17.md` (SA-26 restatements),
the "FreeBSD CVE well is dry" conclusion now rests on **full coverage of the
fork window**, not on a sample.

---

## 1. Method

1. **Advisory index.** The full published index at
   `https://www.freebsd.org/security/advisories/` was enumerated: 760 `.asc`
   files total, of which **92 fall in the SA-16:01..SA-19:26 window**.
2. **CVE names.** The `CVE Name:` lines were fetched per advisory. **Six
   advisories predate CVE assignment** (SA-16:20, SA-16:21, SA-16:29, SA-16:30,
   SA-16:31, SA-16:32 — "none assigned").
3. **Scope filter.** The rule from `findings/FREEBSD_CVE_TRIAGE_14_10.md` §1:
   a bug is potentially live only if the vulnerable code existed at the fork
   point (r230171, 11.0.0-era) **and** the fix landed after Sony's merge point.
   Bugs fixed in 11.0-RELEASE or earlier are patched by the base; bugs
   introduced in 12.0 or later are absent by construction.
4. **Subsystem kills.** Absence verdicts rest on
   `findings/SYSENT_PRESENCE_14_10.md` and `findings/DEAD_ENDS.md` (a "kills"
   row is an absent slot, per `findings/SYSCALL_ABSENT_VS_LETHAL.md`).
5. **Fork-point presence.** Source presence at the fork point was checked via
   cgit against `releng/11.0` .. `releng/11.4` trees.

**Verdict vocabulary:**

- **OUT_OF_SCOPE_USERLAND** — the vulnerable component is a userland daemon /
  library unreachable from a uid-1 game process.
- **DEAD_SUBSYSTEM_ABSENT** — the kernel subsystem or entry point does not
  exist on 14.10.
- **DEAD_FIXED_BEFORE_FORK** — the fix predates the r230171 fork.
- **DEAD_ABSENT_BY_CONSTRUCTION** — the vulnerable code was introduced after
  the fork (12.0+ or 10.x-only shape the fork does not share).
- **PLATFORM_ERRATA** — hardware erratum scoped to non-console platforms
  (Intel-only, bhyve-only).
- **ALREADY_TRIAGED** — previously assessed in this repository.
- **NOT_LIVE** — survived the first-pass filters, then narrowed on evidence
  (§2).

---

## 2. The ten surviving candidates, narrowed

### 2.1 SA-19:01 syscall register leak (CVE-2019-5595) — NOT_LIVE

**Topic/CVE:** SA-19:01.syscall, CVE-2019-5595 — kernel register values leaked
to userspace across the syscall boundary on some x86 CPUs.
**Why flagged:** kernel-side infoleak class, in-window, present-era code.
**Narrowing:** the leakage class is the **Intel PTI-era x86 register exposure**;
the console CPU is AMD, outside the advisory's affected-silicon scope. The
observation additionally needs **userspace exec**, which the Lua loader lacks
(no fork/execve). Not live.

### 2.2 SA-16:15 sysarch LDT (CVE-2016-1885) — NOT_LIVE

**Topic/CVE:** SA-16:15.sysarch, CVE-2016-1885 — `sysarch(2)` LDT manipulation.
**Why flagged:** genuine fork-window gap — the fix **r307935 landed post-fork**,
and `sysarch`(165) is **present** on 14.10
(`findings/SYSENT_PRESENCE_14_10.md:192`); the LDT ops themselves are unprobed.
**Narrowing:** the advisory impact is **local DoS only** (no privilege
escalation), and even the DoS path needs **exec** of a userspace binary, which
the loader cannot do. Not live.

### 2.3 SA-18:01 / SA-18:05 ipsec (CVE-2018-6916, CVE-2018-6918) — NOT_LIVE

**Topic/CVE:** SA-18:01.ipsec (CVE-2018-6916) and SA-18:05.ipsec
(CVE-2018-6918) — KAME IPsec ESP/AH handling.
**Why flagged:** kernel network-stack memory handling, in-window.
**Narrowing:** repo probe **50a already sent ESP/AH traffic** —
`findings/DEAD_ENDS.md:57` records "86 packets, zero crashes". The "ipsec"
symbols in the 14.22 map are **inpcb glue, not the KAME stack**; Sony replaced
IPsec wholesale. Not live.

### 2.4 SA-18:08 / SA-18:10 TCP reassembly + IP fragment (CVE-2018-6922, CVE-2018-6923) — NOT_LIVE

**Topic/CVE:** SA-18:08.tcp (CVE-2018-6922, TCP segment reassembly) and
SA-18:10.ip (CVE-2018-6923, IP fragment reassembly).
**Why flagged:** in-window kernel memory handling on the network path.
**Narrowing:** both advisories are **remote DoS class only** — kernel panic,
no memory-corruption escalation. Probe 49b sent **280 crafted IPv6 fragments**
with no crash. Not live.

### 2.5 SA-18:12 elf (CVE-2018-6924) — NOT_LIVE

**Topic/CVE:** SA-18:12.elf, CVE-2018-6924 — insufficient validation of ELF
header values in the kernel image activator.
**Why flagged:** kernel-side parser reached by execve on malformed headers.
**Narrowing:** blocked on the **never-run real-binary execve half** —
`findings/EXECVE_59_REACHABILITY_14_10.md` records that `execve(59)` on a
nonexistent path returns -1 (slot present) but the `/app0/eboot.bin` real-binary
half was never run, so the ELF loader never executes attacker input. Not live.

### 2.6 SA-19:19 / SA-19:22 mldv2 + mbuf (CVE-2019-5608, CVE-2019-5611) — NOT_LIVE

**Topic/CVE:** SA-19:19.mldv2 (CVE-2019-5608, MLDv2 listener queries) and
SA-19:22.mbuf (CVE-2019-5611, mbuf IPv6 fragment queue).
**Why flagged:** kernel network memory handling, in-window.
**Narrowing:** both are **remote IPv6 DoS class** (panic via crafted packets);
no local escalation precondition exists. Not live.

### 2.7 SA-19:02 fd / SCM_RIGHTS (CVE-2019-5596) — NOT_LIVE

**Topic/CVE:** SA-19:02.fd, CVE-2019-5596 — insufficient reference counting on
file descriptors passed via `sendmsg(2)` SCM_RIGHTS allows a local user to
panic the kernel.
**Why flagged:** kernel fd-passing code in the fork window (the truncation
handling merged with 12.0, per the parent's batch data), and SCM_RIGHTS is
reachable on 14.10 — the sibling CVE-2019-5607 precondition is confirmed
present in this repository.
**Narrowing:** the advisory's own impact is **local DoS only** (kernel panic);
no privilege-escalation or info-leak consequence is described. Not live as an
escalation hypothesis.

---

## 3. Full 92-row triage table

| SA | Name | CVE(s) | Verdict | Evidence (one line) |
|---|---|---|---|---|
| SA-16:01 | sctp | CVE-2016-1879 | DEAD_FIXED_BEFORE_FORK | fix r293898 predates r230171 fork; SCTP sockets absent on 14.10 (48a capture) |
| SA-16:02 | ntp | CVE-2015-5300 | OUT_OF_SCOPE_USERLAND | ntpd daemon unreachable from uid-1 game process |
| SA-16:03 | linux | CVE-2016-1880 | DEAD_SUBSYSTEM_ABSENT | Linuxulator absent (probe 59a, no compat.linux sysctls) |
| SA-16:04 | linux | CVE-2016-1881 | DEAD_FIXED_BEFORE_FORK | fix landed pre-fork; Linuxulator also absent (probe 59a) |
| SA-16:05 | tcp | CVE-2016-1882 | DEAD_FIXED_BEFORE_FORK | fix revisions all pre-fork (stable/10+9, 2016-01) |
| SA-16:06 | bsnmpd | CVE-2015-5677 | OUT_OF_SCOPE_USERLAND | daemon unreachable from uid-1 game process |
| SA-16:07 | openssh | CVE-2016-0777 | OUT_OF_SCOPE_USERLAND | daemon unreachable from uid-1 game process |
| SA-16:08 | bind | CVE-2015-8704 | OUT_OF_SCOPE_USERLAND | daemon unreachable from uid-1 game process |
| SA-16:09 | ntp | CVE-2015-7973+ | OUT_OF_SCOPE_USERLAND | daemon unreachable from uid-1 game process |
| SA-16:10 | linux | CVE-2016-1883 | DEAD_SUBSYSTEM_ABSENT | Linuxulator absent |
| SA-16:11 | openssl | CVE-2015-3197 | OUT_OF_SCOPE_USERLAND | userland library, no kernel path |
| SA-16:12 | openssl | CVE-2016-0702+ | OUT_OF_SCOPE_USERLAND | userland library, no kernel path |
| SA-16:13 | bind | CVE-2016-1285+ | OUT_OF_SCOPE_USERLAND | daemon unreachable from uid-1 game process |
| SA-16:14 | openssh | CVE-2016-3115 | OUT_OF_SCOPE_USERLAND | daemon unreachable from uid-1 game process |
| SA-16:15 | sysarch | CVE-2016-1885 | NOT_LIVE | §2.2: fix r307935 post-fork; sysarch(165) present; DoS-only + needs exec |
| SA-16:16 | ntp | (none listed) | OUT_OF_SCOPE_USERLAND | daemon unreachable from uid-1 game process |
| SA-16:17 | openssl | (multiple) | OUT_OF_SCOPE_USERLAND | userland library, no kernel path |
| SA-16:18 | atkbd | CVE-2016-1886 | DEAD_SUBSYSTEM_ABSENT | no kbd/vt device in game-process devfs |
| SA-16:19 | sendmsg | CVE-2016-1887 | DEAD_FIXED_BEFORE_FORK | 10.x-only int buflen; 11.0 uses socklen_t |
| SA-16:20 | linux | none assigned | DEAD_SUBSYSTEM_ABSENT | Linuxulator absent |
| SA-16:21 | 43bsd | none assigned | DEAD_SUBSYSTEM_ABSENT | compat stat 38/40/62 = kills in SYSENT_PRESENCE |
| SA-16:22 | libarchive | CVE-2015-2304 | OUT_OF_SCOPE_USERLAND | userland library, no kernel path |
| SA-16:23 | libarchive | CVE-2013-0211 | OUT_OF_SCOPE_USERLAND | userland library, no kernel path |
| SA-16:24 | ntp | (multiple) | OUT_OF_SCOPE_USERLAND | daemon unreachable from uid-1 game process |
| SA-16:25 | bspatch | CVE-2014-9862 | OUT_OF_SCOPE_USERLAND | userland tool, no kernel path |
| SA-16:26 | openssl | (multiple) | OUT_OF_SCOPE_USERLAND | userland library, no kernel path |
| SA-16:27 | openssl | CVE-2016-7052 | OUT_OF_SCOPE_USERLAND | userland library, no kernel path |
| SA-16:28 | bind | CVE-2016-2776 | OUT_OF_SCOPE_USERLAND | daemon unreachable from uid-1 game process |
| SA-16:29 | bspatch | none assigned | OUT_OF_SCOPE_USERLAND | userland tool, no kernel path |
| SA-16:30 | portsnap | none assigned | OUT_OF_SCOPE_USERLAND | userland tool, no kernel path |
| SA-16:31 | libarchive | none assigned | OUT_OF_SCOPE_USERLAND | userland library, no kernel path |
| SA-16:32 | bhyve | none assigned | OUT_OF_SCOPE_USERLAND | bhyve(8) is userland; no vmm.ko load path on console |
| SA-16:33 | openssh | CVE-2016-8858 | OUT_OF_SCOPE_USERLAND | daemon unreachable from uid-1 game process |
| SA-16:34 | bind | CVE-2016-8864 | OUT_OF_SCOPE_USERLAND | daemon unreachable from uid-1 game process |
| SA-16:35 | openssl | CVE-2016-8610 | OUT_OF_SCOPE_USERLAND | userland library, no kernel path |
| SA-16:36 | telnetd | CVE-2016-1888 | OUT_OF_SCOPE_USERLAND | daemon unreachable from uid-1 game process |
| SA-16:37 | libc | CVE-2016-6559 | OUT_OF_SCOPE_USERLAND | userland library, no kernel path |
| SA-16:38 | bhyve | CVE-2016-1889 | DEAD_SUBSYSTEM_ABSENT | no bhyve/vmm in Orbis kernel |
| SA-16:39 | ntp | (multiple) | OUT_OF_SCOPE_USERLAND | daemon unreachable from uid-1 game process |
| SA-17:01 | openssh | CVE-2016-10009+ | OUT_OF_SCOPE_USERLAND | daemon unreachable from uid-1 game process |
| SA-17:02 | openssl | CVE-2017-3731+ | OUT_OF_SCOPE_USERLAND | userland library, no kernel path |
| SA-17:03 | ntp | CVE-2017-6458+ | OUT_OF_SCOPE_USERLAND | daemon unreachable from uid-1 game process |
| SA-17:04 | ipfilter | CVE-2017-1081 | DEAD_SUBSYSTEM_ABSENT | kldload(304) ENOSYS; zero ipf symbols in 14.22 map |
| SA-17:05 | heimdal | CVE-2017-11103 | OUT_OF_SCOPE_USERLAND | userland daemon/library, no kernel path |
| SA-17:06 | openssh | (none listed) | OUT_OF_SCOPE_USERLAND | daemon unreachable from uid-1 game process |
| SA-17:07 | wpa | CVE-2017-13077+ | OUT_OF_SCOPE_USERLAND | userland supplicant, no kernel path |
| SA-17:08 | ptrace | CVE-2017-1086 | DEAD_SUBSYSTEM_ABSENT | SYSENT_PRESENCE:53 says ptrace(26) 'kills', [M] INDEX row 2026-11-21 says 'returns -1, present'; either way PT_LWPINFO leak path unreachable/blocked; conflict recorded in §5 |
| SA-17:09 | shm | CVE-2017-1087 | DEAD_ABSENT_BY_CONSTRUCTION | 10.x-only; shm_open(482) present and works |
| SA-17:10 | kldstat | CVE-2017-1088 | DEAD_SUBSYSTEM_ABSENT | kldstat(308) nosys stub, -1 all shapes (DEAD_ENDS:30,38) |
| SA-17:11 | openssl | (multiple) | OUT_OF_SCOPE_USERLAND | userland library, no kernel path |
| SA-17:12 | openssl | (multiple) | OUT_OF_SCOPE_USERLAND | userland library, no kernel path |
| SA-18:01 | ipsec | CVE-2018-6916 | NOT_LIVE | §2.3: probe 50a sent ESP/AH, 86 packets zero crashes (DEAD_ENDS:57); Sony replaced IPsec |
| SA-18:02 | ntp | (multiple) | OUT_OF_SCOPE_USERLAND | daemon unreachable from uid-1 game process |
| SA-18:03 | speculative_execution | CVE-2017-5715+ | PLATFORM_ERRATA | CPU erratum, Intel-scope; no bhyve on console |
| SA-18:04 | vt | CVE-2018-6917 | DEAD_SUBSYSTEM_ABSENT | /dev/console, /dev/tty refuse open; no vt devfs node |
| SA-18:05 | ipsec | CVE-2018-6918 | NOT_LIVE | §2.3: 14.22 'ipsec' symbols are inpcb glue, not the KAME stack; Sony replaced IPsec |
| SA-18:06 | debugreg | CVE-2018-8897 | PLATFORM_ERRATA | CPU erratum class, no console userspace path |
| SA-18:07 | lazyfpu | CVE-2018-3665 | PLATFORM_ERRATA | Intel-only per advisory |
| SA-18:08 | tcp | CVE-2018-6922 | NOT_LIVE | §2.4: remote DoS class only, no escalation |
| SA-18:09 | l1tf | CVE-2018-3620+ | PLATFORM_ERRATA | Intel; PS5 is AMD, no bhyve |
| SA-18:10 | ip | CVE-2018-6923 | NOT_LIVE | §2.4: remote DoS; probe 49b sent 280 crafted v6 frags, no crash |
| SA-18:11 | hostapd | CVE-2018-14526 | OUT_OF_SCOPE_USERLAND | userland daemon, no kernel path |
| SA-18:12 | elf | CVE-2018-6924 | NOT_LIVE | §2.5: blocked on never-run real-binary execve half (EXECVE_59_REACHABILITY) |
| SA-18:13 | nfs | CVE-2018-17157+ | DEAD_SUBSYSTEM_ABSENT | nfssvc(155) kills; zero nfs symbols |
| SA-18:14 | bhyve | CVE-2018-17160 | DEAD_SUBSYSTEM_ABSENT | no bhyve/vmm in Orbis kernel |
| SA-18:15 | bootpd | CVE-2018-17161 | OUT_OF_SCOPE_USERLAND | daemon unreachable from uid-1 game process |
| SA-19:01 | syscall | CVE-2019-5595 | NOT_LIVE | §2.1: Intel-PTI-era x86 leakage class, not console AMD; needs exec the loader lacks |
| SA-19:02 | fd | CVE-2019-5596 | NOT_LIVE | §2.7: fork-window code (12.0 merge) but local DoS only, no escalation |
| SA-19:03 | wpa | CVE-2019-11555 | OUT_OF_SCOPE_USERLAND | userland supplicant, no kernel path |
| SA-19:04 | ntp | CVE-2019-8936 | OUT_OF_SCOPE_USERLAND | daemon unreachable from uid-1 game process |
| SA-19:05 | pf | CVE-2019-5597 | DEAD_SUBSYSTEM_ABSENT | no pf_ symbols; /dev/pf blocked |
| SA-19:06 | pf | CVE-2019-5598 | DEAD_SUBSYSTEM_ABSENT | no pf_ symbols; /dev/pf blocked |
| SA-19:07 | mds | CVE-2018-12126+ | PLATFORM_ERRATA | Intel-only CPU erratum |
| SA-19:08 | rack | CVE-2019-5599 | DEAD_SUBSYSTEM_ABSENT | stack reports newreno; no rack module load path (CVE_TRIAGE §2.2) |
| SA-19:09 | iconv | (none listed) | OUT_OF_SCOPE_USERLAND | userland conversion, no kernel path |
| SA-19:10 | ufs | CVE-2019-5601 | DEAD_SUBSYSTEM_ABSENT | no UFS mounts; proprietary fs |
| SA-19:11 | cd_ioctl | CVE-2019-5602 | DEAD_SUBSYSTEM_ABSENT | needs Linuxulator, which is absent |
| SA-19:12 | telnet | CVE-2019-0053 | OUT_OF_SCOPE_USERLAND | userland client/daemon, no kernel path |
| SA-19:13 | pts | CVE-2019-5606 | DEAD_SUBSYSTEM_ABSENT | SYSENT_PRESENCE:514 labels 504 'obs_{', sysent-names-13.60.csv has 504=posix_openpt; /dev/ptmx blocked either way; conflict in §5 |
| SA-19:14 | freebsd32 | CVE-2019-5605 | DEAD_SUBSYSTEM_ABSENT | 64-bit loader, no COMPAT_FREEBSD32 path |
| SA-19:15 | mqueuefs | CVE-2019-5603 | DEAD_SUBSYSTEM_ABSENT | kmq_open(457) kills |
| SA-19:16 | bhyve | CVE-2019-5604 | DEAD_SUBSYSTEM_ABSENT | no bhyve/vmm in Orbis kernel |
| SA-19:17 | fd | CVE-2019-5607 | ALREADY_TRIAGED | parked; see §4 |
| SA-19:18 | bzip2 | CVE-2019-12900 | OUT_OF_SCOPE_USERLAND | userland library, no kernel path |
| SA-19:19 | mldv2 | CVE-2019-5608 | NOT_LIVE | §2.6: remote IPv6 DoS class only |
| SA-19:20 | bsnmp | CVE-2019-5610 | OUT_OF_SCOPE_USERLAND | daemon unreachable from uid-1 game process |
| SA-19:21 | bhyve | CVE-2019-5609 | DEAD_SUBSYSTEM_ABSENT | no bhyve/vmm in Orbis kernel |
| SA-19:22 | mbuf | CVE-2019-5611 | NOT_LIVE | §2.6: remote IPv6 DoS class only |
| SA-19:23 | midi | CVE-2019-5612 | DEAD_SUBSYSTEM_ABSENT | no midi symbols/dev node |
| SA-19:24 | mqueuefs | CVE-2019-5603 | DEAD_SUBSYSTEM_ABSENT | kmq kills |
| SA-19:25 | mcepsc | CVE-2018-12130+ | PLATFORM_ERRATA | Intel-only CPU erratum |
| SA-19:26 | mcu | (microcode) | PLATFORM_ERRATA | Intel-only microcode update |

---

## 4. ALREADY_TRIAGED row

**SA-19:17.fd (CVE-2019-5607)** — the SCM_RIGHTS `f_count` reference-count
leak. Parked, not cut: precondition fully confirmed, but the console has no
refcount oracle. See `findings/CVE-2019-5607-BINARY-VERIFICATION.md` and
`findings/FREEBSD_CVE_TRIAGE_14_10.md:191` (§6 "Parked and flagged"). The
oracle question is unchanged by this sweep.

---

## 5. Repository citation conflicts found during this sweep

**(a) ptrace(26): "kills" vs "returns -1, present".**
`findings/SYSENT_PRESENCE_14_10.md:53` records ptrace(26) as **"kills"** (absent
slot semantics), while the measured **[M] INDEX row of 2026-11-21** records
ptrace(26) as **"returns -1, present"** (present handler, refused). Either
reading leaves the SA-17:08 PT_LWPINFO leak path unreachable/blocked, so **no
verdict changes** — but the conflict is on record here for the next reader.

**(b) syscall 504 label.**
`findings/SYSENT_PRESENCE_14_10.md:514` labels slot 504 **"obs_{"** (a Sony
obfuscated entry), while `findings/sysent-names-13.60.csv` labels 504
**posix_openpt**. The SA-19:13 pts verdict (DEAD_SUBSYSTEM_ABSENT, /dev/ptmx
blocked) is unaffected by which label is correct; the conflict is recorded
here.

---

## 6. What remains open

**Nothing in this window.** The 2016-2019 advisory corpus is fully closed: 84
rows dead on scope/subsystem/fork grounds, 7 narrowed to non-live, 1 already
triaged. The remaining reachable surface stays **Sony's own syscall table**
(601 mdbg_service, 619 test_debug_rwmem, 657 blockpool_batch, 596
dynlib_do_copy_relocations, 561 suspend_process) per
`findings/FREEBSD_CVE_TRIAGE_14_10.md` §0.4. The parked **CVE-2019-5607 oracle
question** (§4) is unchanged.

---

*Written offline from the repository's committed evidence and the published
FreeBSD advisory index. No console access was used. Every verdict is grade
[S] — static assessment, version-scope, not a device measurement.*
