# Research state

Rewrite this block with `python tools/state.py set key=value`. It is the
only memory that survives a context compaction, so keep it current and
short. Volatile values (kernel base, console liveness) carry the time they
were measured; they are measurements, not truths.

<!-- STATE:BEGIN -->
- console: retail 14.10 bench (bench A; WebContent entry through the galberik chain from the User's Guide), away until 2027-01-04. Before the first run, confirm it is still 14.10 (UA and kernel build string) and did not update (2026-12-19)
- kernel_text: 0xFFFFFFFFD5000000 (measured 2026-11-10, probe 1199b, slide +0x55000000)
- kernel_data: 0xFFFFFFFFD5CE0000 (TEXT + 0xCE0000, SDK v0.45)
- allproc: 0xFFFFFFFFD85B9EA0
- security_flags: 0xFFFFFFFFD6A84064
- rootvnode: 0xFFFFFFFFD8E3B510
- last_probe: p920 (last console run, 2026-12-16); p921-p923 built, dry-run only
- active_question: kernel read at a chosen address on 14.10. Line: GPU stale-PTE (mja00 gist; MotoSquid 14.00 chain). p923 (dest fallback, dominates p922) is the first deciding probe on the bench; p922 (valid PM4 packet) stays as the reference the p923 dry-run is derived from. The fd-table step now fits the harness (commit 65775af88: 4096 raw rounds, 0x7000 ROP limit; dry-run 14/14 checks, 8220 dup at 145/round = 57 rounds), so it is bench-gated behind p923, not blocked by geometry. See findings/SESSION_2026-12-14.md sections 5-9 and findings/STATE_PROBE_ORDER_RECONCILIATION_2027-01-01.md. WebKit base anchor settled offline 2026-12-09: BASE = VP - 0x324DB28 (issue #339)
- race_assessment: ALL DEAD: PKTINFO=embedded struct, SNDBUF=mbuf logical overflow, close+setsockopt=fget blocks, 16 CVEs blocked. See findings/KERNEL_RACE_OFFLINE_ASSESSMENT_2026-11-10.md
- cve_assessment: 17 FreeBSD kernel CVEs (2019-2026) checked; ALL blocked on 14.10 (feature removal, missing prereqs, zone isolation, existing locks). See findings/CVE_KERNEL_RW_ASSESSMENT_2026-11-10.md; CVE-2026-45256 assessed separately: findings/CVE-2026-45256-PS5-14.10.md
- cve_2020_7457: SA-20:20 patch adds INP_WLOCK only around ip6_pcbopts (2292 path). PKTINFO already locked in ip6_ctloutput. Sony blocked 2292 entirely. 91d/92c tested PKTINFO race to 11K+ calls = clean.
- next_action: bench back 2027-01-04: verify firmware first, then p923 (SESSION_2026-12-14 8.5, 9.3), with p922 as reference and p921 next; harness fit confirmed by commit 65775af88. Reconciliation: findings/STATE_PROBE_ORDER_RECONCILIATION_2027-01-01.md. Upstream was renamed and rewritten 2026-12-11: pre-rewrite branches are orphaned, do not merge them
- queued_probes: p923 > p922 (reference) > p921 (bench A, 14.10); p913 built, not run; p832_apng_malformed_decoder.html bench run pending (CRASH_CLASS MODERATE); p567_feature_detect.js residue rows bench pending
- notes: all kernel addresses valid this boot only; if rebooted re-measure with fault oracle first
- ipv6_options: 2292PKTOPTIONS(6)=BLOCKED, PKTINFO(46)=OK, TCLASS(61)=OK, RTHDR(51)=partial, DSTOPTS/HOPOPTS=BLOCKED
- phase34_results: 56 captures examined 2026-11-10; 0 anomalies across all SHM/socket/VM/mmap races
- repo_overhaul: Phases 0-4 COMPLETE 2026-11-11: CLAUDE.md slim, PRs resolved, search index, capability graph, autonomous runner (54 tasks, 3 validated)
- chiaki_mcp: validated 2026-11-12, PostMessage automation working, Enter+2 refresh sequence confirmed
<!-- STATE:END -->

Session start: this block, then the last ten rows of `details/INDEX.md`,
then only the document section the active question names.
