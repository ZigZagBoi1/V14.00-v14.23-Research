# Research state

Rewrite this block with `python tools/state.py set key=value`. It is the
only memory that survives a context compaction, so keep it current and
short. Volatile values (kernel base, console liveness) carry the time they
were measured; they are measurements, not truths.

<!-- STATE:BEGIN -->
- console: PS5 rebooting from rest mode (2026-11-14 12:05 UTC). Chiaki restarted, attempting wake+connect.
- kernel_text: 0xFFFFFFFFD5000000 (measured 2026-11-10, probe 1199b, slide +0x55000000)
- kernel_data: 0xFFFFFFFFD5CE0000 (TEXT + 0xCE0000, SDK v0.45)
- allproc: 0xFFFFFFFFD85B9EA0
- security_flags: 0xFFFFFFFFD6A84064
- rootvnode: 0xFFFFFFFFD8E3B510
- last_probe: eval-1407a-1408a-1409a-offline
- active_question: BROWSER PATH EXHAUSTED locally; no 14.10 console unit. Offline anchor SETTLED 2026-12-09: BASE = VP - 0x324DB28 (issue #339, hypothesis C) - 14.10 VP_RVA measurement via data-gather tester rig now confirmatory, not blocking. Local blockers unchanged: no console, browser path dead.
- race_assessment: ALL DEAD: PKTINFO=embedded struct, SNDBUF=mbuf logical overflow, close+setsockopt=fget blocks, 16 CVEs blocked. See findings/KERNEL_RACE_OFFLINE_ASSESSMENT_2026-11-10.md
- cve_assessment: 17 FreeBSD kernel CVEs (2019-2026) checked; ALL blocked on 14.10 (feature removal, missing prereqs, zone isolation, existing locks). See findings/CVE_KERNEL_RW_ASSESSMENT_2026-11-10.md; CVE-2026-45256 assessed separately: findings/CVE-2026-45256-PS5-14.10.md
- cve_2020_7457: SA-20:20 patch adds INP_WLOCK only around ip6_pcbopts (2292 path). PKTINFO already locked in ip6_ctloutput. Sony blocked 2292 entirely. 91d/92c tested PKTINFO race to 11K+ calls = clean.
- next_action: 2026-12-12: upstream ZigZagBoi1/V14.00-v14.23-Research; local master clean and fast-forward at e7f02fe55, no divergence. 12-11 merge batch (#364/#365/#366/#368) landed. Only open PRs repo-wide: #369 (kernel-decomp manifest cross-check tool) and #370 (kernel-recon citation repoint), both CI-green, no reviews/comments, blocked on owner sign-off. Offline S-grade work landed locally (not pushed): findings/KERNEL_1422_SYMBOL_CROSSWALK_2026-12-12.md and findings/CANARY_RVA_CORRECTION_2026-12-12.md, both gated in tools/verify_offline.py. P0 remains bench-blocked (no 14.10 console, browser path exhausted); do not merge pre-rewrite orphaned branches.
- queued_probes: p832_apng_malformed_decoder.html bench run pending (CRASH_CLASS MODERATE); p567_feature_detect.js residue rows bench pending
- notes: all kernel addresses valid this boot only; if rebooted re-measure with fault oracle first
- ipv6_options: 2292PKTOPTIONS(6)=BLOCKED, PKTINFO(46)=OK, TCLASS(61)=OK, RTHDR(51)=partial, DSTOPTS/HOPOPTS=BLOCKED
- phase34_results: 56 captures examined 2026-11-10; 0 anomalies across all SHM/socket/VM/mmap races
- repo_overhaul: Phases 0-4 COMPLETE 2026-11-11: CLAUDE.md slim, PRs resolved, search index, capability graph, autonomous runner (54 tasks, 3 validated)
- chiaki_mcp: validated 2026-11-12, PostMessage automation working, Enter+2 refresh sequence confirmed
<!-- STATE:END -->

Session start: this block, then the last ten rows of `details/INDEX.md`,
then only the document section the active question names.
