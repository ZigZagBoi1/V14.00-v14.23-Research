/*
 * Self-test of tools/tests/semantic_lint.js -- no console, no galberik checkout, no network.
 *
 * Each rule is run on the smallest plan that shows it, in both directions: the shape of the
 * historical mistake must be flagged, and the shape that is right must not be. The dry-runs of
 * p903 and p914-p923 run the same rules on the real payloads (p915/p916: store-needs-write;
 * p915/p919/p920: pm4-count; p903: errno-after-minus1). This file is what CI runs, through
 * tools/test_semantic_lint.py.
 * usage: node tools/tests/test_semantic_lint.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const L = require('./semantic_lint');

const ROOT = path.resolve(__dirname, '..', '..');
const BACKING = 0x10003a6000, SIZE = 0x40000;
const T = { syscall_wrapper: 0x820000000n, errno_fn: 0x820001000n, store_rax: 0x820003000n };
const NEG1 = 0xffffffffffffffffn;
const ERRNO = BigInt(BACKING + 0x2000);
const A = off => BigInt(BACKING + off);

const results = [];
const check = (tag, ok, detail) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ': ' + tag + (detail !== undefined && detail !== '' ? '  [' + detail + ']' : '')); };

/* A world: a stage, a lint over it, and a kernel whose answers the test scripts call by call. */
function world() {
  const view = new DataView(new ArrayBuffer(SIZE));
  const mem = L.stageMem(view, BACKING);
  const lint = L.makeLint({ targets: T, mem });
  const answers = [];
  const kernel = {
    calls: 0,
    sys(address, rax, args) {
      this.calls++;
      if (BigInt(address) === T.errno_fn) return ERRNO;
      const a = answers.shift();
      if (a === undefined) throw new Error('TEST: no answer scripted');
      if (a.errno !== undefined) view.setUint32(0x2000, a.errno, true);
      if (a.kill) throw new Error('PROCESS-KILLED');
      return a.ret;
    },
  };
  const w = {
    view, mem, lint, kernel, beacons: [],
    answer(ret, extra) { answers.push(Object.assign({ ret: BigInt.asUintN(64, BigInt(ret)) }, extra || {})); return w; },
    sc(rax, args) { return lint.sys(kernel, T.syscall_wrapper, rax, args); },
    err() { return lint.sys(kernel, T.errno_fn, 0, []); },
    store(val, addr) { return lint.sys(kernel, T.store_rax, val, [addr]); },
    slot() { return view.getUint32(0x2000, true); },
    w32(addr, v) { view.setUint32(Number(BigInt(addr) - BigInt(BACKING)), v >>> 0, true); },
    w64(addr, v) { view.setBigUint64(Number(BigInt(addr) - BigInt(BACKING)), BigInt.asUintN(64, BigInt(v)), true); },
    done() { lint.finish(w.beacons); return lint; },
  };
  return w;
}
const rules = lint => lint.rules().join(',') || 'none';

/* ---------- store-needs-write (2n, 2o, 5.2) ---------- */
{
  const w = world();
  lint_round(w, 0);
  w.answer(A(0x10000)); w.sc(477, [0, 0x4000, 0x11, 2, 6, 0]);           // P = mmap(shm, 0x11, MAP_PRIVATE): the p915 mapping
  lint_round(w, 1);
  w.answer(0x4141414141414141n); w.store(0x4141414141414141n, A(0x11000)); // the p915 sentinel store, P+0x1000
  const l = w.done();
  check('store-needs-write: a store into a page mapped 0x11 is flagged (the p915/p916 plan)', rules(l) === 'store-needs-write' && /prot 0x11, without PROT_WRITE/.test(l.text()), l.text());
}
{
  const w = world();
  w.answer(A(0x10000)); w.sc(477, [0, 0x4000, 0x13, 2, 6, 0]);
  w.answer(1n); w.store(1n, A(0x11000));
  check('store-needs-write: the same store into a page mapped 0x13 (R|W|GPU_R) is not flagged', rules(w.done()) === 'none', w.lint.text());
}
{
  const w = world();
  w.answer(A(0x10000)); w.sc(477, [0, 0x4000, 0x11, 2, 6, 0]);
  w.answer(0n); w.sc(74, [A(0x10000), 0x4000, 0x13]);                     // mprotect raises W first (MotoSquid's order)
  w.answer(1n); w.store(1n, A(0x11000));
  check('store-needs-write: 0x11, then mprotect(0x13) returning 0, then the store: not flagged', rules(w.done()) === 'none', w.lint.text());
}
{
  const w = world();
  w.answer(A(0x10000)); w.sc(477, [0, 0x4000, 0x11, 2, 6, 0]);
  w.answer(NEG1, { errno: 13 }); w.sc(74, [A(0x10000), 0x4000, 0x13]);     // the raise is refused
  w.answer(1n); w.store(1n, A(0x11000));
  check('store-needs-write: an mprotect that returned -1 changes nothing: the store is flagged', rules(w.done()) === 'store-needs-write', w.lint.text());
}
{
  const w = world();
  w.answer(NEG1, { errno: 12 }); w.sc(477, [0, 0x4000, 0x11, 0x1000, -1, 0]); // a refused mmap maps nothing
  w.answer(1n); w.store(1n, A(0x10000));                                      // a store into the stage, never mapped by a plan
  check('store-needs-write: stores outside every mapping a plan made are not judged; a refused mmap tracks nothing', rules(w.done()) === 'none', w.lint.text());
}
{
  const w = world();
  w.answer(A(0x10000)); w.sc(477, [0, 0x4000, 0x11, 2, 6, 0]);
  w.answer(0n); w.sc(73, [A(0x10000), 0x4000]);                             // munmap
  w.answer(1n); w.store(1n, A(0x11000));
  check('store-needs-write: after munmap the page is no longer judged by its old prot', rules(w.done()) === 'none', w.lint.text());
}
{
  const w = world();
  w.answer(A(0x10000)); w.sc(477, [0, 0x4000, 3, 0x1000, -1, 0]);
  w.answer(A(0x14000)); w.sc(477, [0, 0x4000, 0x11, 2, 6, 0]);
  w.answer(1n); w.store(1n, A(0x13ffc));                                    // 8 bytes: the last 4 of an RW page, the first 4 of 0x11
  check('store-needs-write: a store that crosses into a page without PROT_WRITE is flagged', rules(w.done()) === 'store-needs-write', w.lint.text());
}
{
  // the models' addresses are 4 KiB aligned, not 16 KiB (BACKING = 0x...6000): a 0x11 page followed by an
  // RW page 0x4000 later must keep its own prot (a 16 KiB granule would let the RW mmap overwrite it)
  const w = world();
  w.answer(A(0x14000)); w.sc(477, [0, 0x4000, 0x11, 2, 6, 0]);
  w.answer(A(0x18000)); w.sc(477, [0, 0x4000, 3, 1, 6, 0]);
  w.answer(1n); w.store(1n, A(0x17000));                                    // the last 4 KiB of the 0x11 page
  w.answer(1n); w.store(1n, A(0x19000));                                    // inside the RW page
  const l = w.done();
  check('store-needs-write: adjacent mappings at 4 KiB-aligned addresses keep their own prot', rules(l) === 'store-needs-write' && l.violations.length === 1 && /to 0x10003bd000:/.test(l.text()), l.text());
}
{
  const w = world();
  w.answer(A(0x10000)); w.sc(477, [0, 0x4000, 0x11, 2, 6, 0]);
  w.answer(0n, { kill: true });
  let died = null;
  try { w.store(1n, A(0x11000)); } catch (e) { died = e.message; }
  check('store-needs-write: the check runs before the store, so a modelled death still leaves the violation', died === 'PROCESS-KILLED' && rules(w.done()) === 'store-needs-write', (died || 'alive') + ' ' + w.lint.text());
}

/* ---------- pm4-count (6.1) ---------- */
function submit(w, header, ndw, extra) {
  const arg = A(0x10040), ibd = A(0x100c0), pkt = A(0x20000);
  w.w64(arg, 0x0000000100000000n); w.w64(arg + 8n, ibd);
  w.w64(ibd, 0xc0023f00n); w.w64(ibd + 8n, pkt); w.w64(ibd + 0x10n, ndw);
  w.w32(pkt, header); w.w32(pkt + 4n, 0x8c00c000);
  for (let i = 2; i < 7; i++) w.w32(pkt + BigInt(4 * i), 0x1000 + i);
  if (extra) extra(pkt);
  w.answer(0n); w.sc(54, [5, 0xc0108102, arg]);
  return w.done();
}
{
  const l = submit(world(), 0xc0055002, 7);
  const s = l.submits[0];
  check('pm4-count: the p922 packet (0xc0055002, count 5) in a 7-dword buffer passes', rules(l) === 'none' && s.packets.length === 1 && s.packets[0].count === 5 && s.packets[0].dwords === 7, JSON.stringify(l.submits));
}
{
  const l = submit(world(), 0xdec05005, 7);
  check('pm4-count: the p919/p920 header 0xdec05005 (count 7872) in a 7-dword buffer is flagged', rules(l) === 'pm4-count' && /count 7872\) declares 7873 dwords after it; the buffer holds 6/.test(l.text()), l.text());
}
{
  const l = submit(world(), 0xc0045002, 7);                                   // count 4: one dword short
  check('pm4-count: a count one short leaves a dword that is not a header: flagged', rules(l) === 'pm4-count' && /PM4 type 0/.test(l.text()), l.text());
}
{
  const l = submit(world(), 0xc0055002, 8);                                   // the 8 dwords p919/p920 painted, declared as 8
  check('pm4-count: a count-5 packet declared as 8 dwords (the pad counted) is flagged', rules(l) === 'pm4-count', l.text());
}
{
  const w = world();
  const arg = A(0x10040), ibd = A(0x100c0), pkt = A(0x20000);
  w.w64(arg, 0x0000000100000000n); w.w64(arg + 8n, ibd);
  w.w64(ibd, 0xc0023f00n); w.w64(ibd + 8n, pkt); w.w64(ibd + 0x10n, 14n);
  for (const base of [pkt, pkt + 28n]) { w.w32(base, 0xc0055002); w.w32(base + 4n, 0x8c00c000); }
  w.answer(0n); w.sc(54, [5, 0xc0108102, arg]);
  const l = w.done();
  check('pm4-count: two 7-dword packets chained in a 14-dword buffer (probe722 chains pages*7) pass', rules(l) === 'none' && l.submits[0].packets.length === 2, JSON.stringify(l.submits));
}
{
  const l = submit(world(), 0x00055002, 7);
  check('pm4-count: a header that is not type 3 is flagged', rules(l) === 'pm4-count' && /PM4 type 0/.test(l.text()), l.text());
}
{
  const w = world();
  const arg = A(0x10040);
  w.w64(arg, 0x0000000200000000n); w.w64(arg + 8n, A(0x100c0));            // two descriptors: a shape this repo never sent
  w.answer(0n); w.sc(54, [5, 0xc0108102, arg]);
  const l = w.done();
  check('pm4-count: an argument shape the lint cannot read is flagged, not passed', rules(l) === 'pm4-count' && /reads only \{0, 1, ibd\}/.test(l.text()), l.text());
}
{
  const w = world();
  w.answer(0n); w.sc(54, [5, 0xc0108103, A(0x10040)]);                     // another request: not a submit
  const l = w.done();
  check('pm4-count: only ioctl 0xC0108102 is read', rules(l) === 'none' && l.submits.length === 0, JSON.stringify(l.submits));
}
check('pm4Count: 0xdec05005 -> 7872 and 0xc0055002 -> 5, as a Number and as a BigInt',
  L.pm4Count(0xdec05005) === 7872 && L.pm4Count(0xdec05005n) === 7872 && L.pm4Count(0xc0055002) === 5 && L.pm4Count(0xc0055002n) === 5 && L.pm4Opcode(0xc0055002) === 0x50 && L.pm4Type(0xc0055002) === 3);

/* the source of the convention, pinned: the console's own /savedata0/gpu.lua, as captured */
{
  const SRC = path.join(ROOT, 'details', 'phase17_new_vectors', '125i_read_all_sources_20261020_040030.txt');
  const lines = fs.existsSync(SRC) ? fs.readFileSync(SRC, 'utf8').split(/\r?\n/) : [];
  const at = n => lines[n - 1] || '';
  check('the cited source still says it: gpu.lua pm4_type3_header writes count - 1, "Number of DWORDs - 1 in the information body" (125i:705, 718)',
    /function gpu\.pm4_type3_header\(opcode, count\)/.test(at(705)) && /bit32\.band\(count - 1, 0x3fff\), 16\).*Number of DWORDs - 1 in the information body/.test(at(718)), at(718).trim());
  check('the cited source still says it: pm4_dma_data passes count 6 and submits 4 * (count + 1) bytes = 7 dwords (125i:725-726)',
    /local count = 6\b/.test(at(725)) && /local bufsize = 4 \* \(count \+ 1\)/.test(at(726)), at(725).trim() + ' ' + at(726).trim());
  // gpu.lua's own formulas, evaluated: they give exactly the two dwords p922 sends
  const hdr = ((0 & 0) | ((1 & 1) << 1) | ((0x50 & 0xff) << 8) | (((6 - 1) & 0x3fff) << 16) | ((3 & 3) << 30)) >>> 0;
  const dma = ((0 & 1) | ((0 & 1) << 12) | ((2 & 3) << 13) | ((1 & 1) << 15) | ((0 & 3) << 20) | ((0 & 1) << 24) | ((2 & 3) << 25) | ((1 & 1) << 27) | ((0 & 3) << 29) | ((1 & 1) << 31)) >>> 0;
  check('gpu.lua\'s formulas give 0xc0055002 and 0x8c00c000, the header and control p922 sends', hdr === 0xc0055002 && dma === 0x8c00c000, '0x' + hdr.toString(16) + ' 0x' + dma.toString(16));
  check('and its count 6 is the body: 7 dwords = header + 6, so the field holds 5 and the lint\'s rule is count = dwords after the header - 1', L.pm4Count(hdr) === 7 - 2, 'count=' + L.pm4Count(hdr));
}

/* ---------- errno-after-minus1 (2f, 3) ---------- */
{
  const w = world();
  w.answer(NEG1, { errno: 9 }); w.sc(6, [-1]); w.err();                  // control: close(-1) -> EBADF, read right after
  lint_round(w, 1);
  w.beacons.push('X_CTL ctl=-1|errno_ctl=' + w.slot());
  w.answer(8n); w.sc(141, [0, 0, 0, 0]); w.err();                          // kqueueex -> 8, and __error() anyway (p903)
  lint_round(w, 2);
  w.beacons.push('X_SUM kqx=8|errno_kqx=' + w.slot() + '|done=1');        // reported without looking at the return
  const l = w.done();
  check('errno-after-minus1: errno reported after kqueueex returned 8 is flagged (the p903 plan, 2f)', rules(l) === 'errno-after-minus1' && /X_SUM reports the errno slot in "errno_kqx=" after a call that did not return -1: syscall 141 returned 8/.test(l.text()), l.text());
  check('errno-after-minus1: the control read right after its -1 is not flagged', !/X_CTL/.test(l.text()) && w.beacons[0] === 'X_CTL ctl=-1|errno_ctl=9', w.beacons[0]);
}
{
  const w = world();
  w.answer(0n); w.sc(482, [1, 2, 0]); w.err();
  const ret = 0, e = w.slot();
  w.beacons.push('Y_R2 shm_open=' + ret + '|errno=' + ((ret === -1) ? e : '0'));  // the code(ret, e) helper of p914-p923
  const l = w.done();
  check('errno-after-minus1: the slot read after a success but reported only on -1 (code(ret, e)) is not flagged', rules(l) === 'none' && l.stale.length === 1, 'stale=' + l.stale.length + ' ' + w.beacons[0]);
}
{
  const w = world();
  w.answer(0n); w.sc(363, [5, 0, 1, 0, 0, 0]); w.err();
  w.beacons.push('Z_SUM verdict=unclassified_' + w.slot());                 // a verdict built from a stale errno (the p906 dry-run's catch)
  const l = w.done();
  check('errno-after-minus1: a stale errno folded into a verdict word is flagged too', rules(l) === 'errno-after-minus1', l.text());
}
{
  const w = world();
  w.beacons.push('Q_ID value=1358942|hex=0x57a1e0');                        // digits that merely contain the mark
  const l = w.done();
  check('errno-after-minus1: a number that only contains the mark is not a match', rules(l) === 'none', l.text());
}
{
  const view = new DataView(new ArrayBuffer(SIZE));
  const lint = L.makeLint({ targets: T, mem: L.stageMem(view, BACKING) });
  const k = { sys(address) { return BigInt(address) === T.errno_fn ? 0n : 0n; } };
  lint.sys(k, T.syscall_wrapper, 20, []); lint.sys(k, T.errno_fn, 0, []);
  lint.finish([]);
  check('errno-after-minus1: __error() returning 0 writes nothing and does not throw', lint.stale.length === 0 && rules(lint) === 'none');
}

/* ---------- expectRules: the wiring guard ---------- */
{
  const got = [];
  const c = (tag, ok, d) => got.push(ok);
  const w = world();
  w.answer(0n); w.sc(20, []);
  L.expectRules(c, '', w.lint, []);                                        // finish() never called
  w.done();
  L.expectRules(c, '', w.lint, []);
  L.expectRules(c, '', w.lint, ['store-needs-write']);                     // expected, absent
  let threw = false;
  try { L.expectRules(c, '', w.lint, ['no-such-rule']); } catch (e) { threw = true; }
  const empty = L.makeLint({ targets: T, mem: w.mem }).finish([]);
  L.expectRules(c, '', empty, []);                                         // finished but no call went through it
  check('expectRules fails when finish() was not called, passes when wired, fails on a missing expected rule, refuses an unknown rule, fails when no call passed through the lint',
    got.join(',') === 'false,true,false,false' && threw, got.join(',') + ' threw=' + threw);
}

function lint_round(w, r) { w.lint.round(r); }

const failed = results.filter(x => !x).length;
console.log('\n' + results.length + ' checks, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
