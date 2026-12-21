/*
 * semantic_lint.js -- checks of MEANING for the p9xx dry-runs. Offline: no console, no network.
 *
 * The dry-runs (tools/tests/test_p9xx_*_logic.js) check plumbing: the payload builds the plans it
 * should, in the order it should, against a model that answers the way the console might. They do
 * not check that a plan can mean what its verdict will say. Four errors recorded in
 * findings/SESSION_2026-12-14.md passed every check of their dry-runs. This module turns three of
 * them into rules that run on the calls a dry-run makes, as the model's kernel sees them:
 *
 *   store-needs-write    (2n, 2o, 5.2) p915 and p916 mapped a shm page PROT_READ|PROT_GPU_READ
 *                        (0x11, no PROT_WRITE) and then stored into it with store_rax. A CPU store
 *                        into a page without PROT_WRITE ends the process on any FreeBSD; 53 such
 *                        deaths were read as a fact about the GPU bit. Rule: every store_rax item
 *                        whose target lies in a page the plan mapped must find PROT_WRITE in effect
 *                        there, after every mmap, mprotect and munmap that returned success.
 *
 *   pm4-count            (6.1) p919 and p920 sent the header 0xdec05005 (count 7872) in an indirect
 *                        buffer of 7 dwords. Rule: at every ioctl(fd, 0xC0108102, arg) the lint
 *                        reads the argument {0, 1, ibd}, the descriptor {0xc0023f00, buf, ndw}, and
 *                        walks the buffer: each header must be PM4 type 3, its count (bits 29..16)
 *                        must equal the number of dwords that FOLLOW it minus 1, and the packets
 *                        must use the ndw dwords exactly. Source of the convention, read from the
 *                        console's own /savedata0/gpu.lua:
 *                        details/phase17_new_vectors/125i_read_all_sources_20261020_040030.txt:705-726
 *                        (pm4_type3_header writes "count - 1", commented "Number of DWORDs - 1 in
 *                        the information body"; pm4_dma_data passes count 6 and submits
 *                        4 * (count + 1) bytes = 7 dwords). So the DMA packet is the header plus 6
 *                        dwords, its count field is 5, and the descriptor says 7: 0xc0055002 passes.
 *                        0xdec05005 declares 7873 dwords after the header where the buffer has 6.
 *
 *   errno-after-minus1   (2f, 3) p903 logged errno after kqueueex returned 8; the slot still held
 *                        the EBADF the close(-1) control had left there. A successful call does not
 *                        write the errno slot, so its content after a success belongs to an earlier
 *                        call. Rule: no beacon may report the slot for a call that did not return
 *                        -1. Mechanism: when __error() (targets.errno_fn) follows a call that did
 *                        NOT return -1 in the same round, the lint writes STALE_ERRNO into the slot
 *                        the call returned. No kernel writes that number. A payload that reads the
 *                        slot and reports it only after a -1 (the code(ret, e) helper of
 *                        p914-p923) never prints it; one that reports it anyway does, and finish()
 *                        finds it in the beacons. This is the only thing the lint changes in the
 *                        model; everything else is observation.
 *
 * The fourth error (section 3: twelve runs of a stale payload) is host-side and cannot be seen
 * from a dry-run: tools/bench/prerun_payload_check.py fetches the served payload before a run.
 *
 * Wiring, in a dry-run's runScenario (all of p914-p923 do this):
 *   const lint = semantic.makeLint({ targets: T, mem: semantic.stageMem(stage_view, BACKING) });
 *   per round, after rounds.push(...):  lint.round(round);
 *   per call, in place of kernel.sys(address, rax, args):  lint.sys(kernel, address, rax, args)
 *   after the round loop (also after a modelled death):  lint.finish(beacons);
 * and in the checks:  semantic.expectRules(check, tag, s.lint, [])
 * A withdrawn probe lists the rules it is known to break, so its dry-run keeps the historical
 * mistake visible instead of hiding it: semantic.expectRules(check, tag, s.lint, ['store-needs-write']).
 *
 * Self-test: node tools/tests/test_semantic_lint.js
 */
'use strict';

const PROT_READ = 0x1, PROT_WRITE = 0x2, PROT_GPU_READ = 0x10, PROT_GPU_WRITE = 0x20;
const SYS = { IOCTL: 54, MUNMAP: 73, MPROTECT: 74, MMAP: 477 };
const GC_SUBMIT = 0xc0108102;          // ioctl(/dev/gc): the submit of 2r, 2s, 6
const IBD_OP = 0xc0023f00n;            // the descriptor's first qword in probe722 and in p915-p923
const STALE_ERRNO = 0x57a1e;           // 358942: not an errno any kernel writes ("STALE")
// The granule prot is tracked at. 4 KiB, not the 16 KiB of a p9xx mapping: the models return addresses
// inside a stage whose backing is 4 KiB aligned (0x10003a6000), so two adjacent 16 KiB mappings would
// share a 16 KiB-aligned granule and the second mmap would overwrite the first one's prot. Every
// address a model or the console returns is a multiple of 4 KiB, so this granule is exact for both.
const PAGE_SIZE = 0x1000;
const RULES = ['errno-after-minus1', 'pm4-count', 'store-needs-write'];

const big = v => (typeof v === 'bigint' ? v : BigInt(v));
const u64 = v => BigInt.asUintN(64, big(v));
const s64 = v => BigInt.asIntN(64, big(v));
const hex = v => '0x' + u64(v).toString(16);

// PM4 type-3 header fields: bits 31..30 type, 29..16 count, 15..8 opcode. h: a Number or a BigInt.
const dw = h => Number(BigInt.asUintN(32, big(h)));
function pm4Type(h) { return (dw(h) >>> 30) & 0x3; }
function pm4Count(h) { return (dw(h) >>> 16) & 0x3fff; }
function pm4Opcode(h) { return (dw(h) >>> 8) & 0xff; }

/* A memory reader over a dry-run's modelled stage: addresses outside it read as null. */
function stageMem(view, backing) {
  const base = BigInt(backing), size = BigInt(view.byteLength);
  const off = (addr, n) => {
    const r = u64(addr) - base;
    return (r < 0n || r + BigInt(n) > size) ? null : Number(r);
  };
  return {
    u32(addr) { const o = off(addr, 4); return o === null ? null : view.getUint32(o, true); },
    u64(addr) { const o = off(addr, 8); return o === null ? null : view.getBigUint64(o, true); },
    w32(addr, v) { const o = off(addr, 4); if (o === null) return false; view.setUint32(o, v >>> 0, true); return true; },
  };
}

/* Walk an indirect buffer of ndw dwords at addr. Every packet must be type 3 and the counts must
   use the buffer exactly. Returns { packets, problems }. */
function walkIndirectBuffer(mem, addr, ndw) {
  const packets = [], problems = [];
  if (!Number.isSafeInteger(ndw) || ndw <= 0 || ndw > 0x100000) {
    problems.push('the descriptor declares ' + ndw + ' dwords');
    return { packets, problems };
  }
  let at = u64(addr), left = ndw;
  while (left > 0) {
    const h = mem.u32(at);
    if (h === null) { problems.push('the dword at ' + hex(at) + ' is outside the modelled memory'); break; }
    if (pm4Type(h) !== 3) {
      problems.push('the dword at ' + hex(at) + ' is ' + hex(h) + ', PM4 type ' + pm4Type(h) + ', where a type-3 header must start' +
        (packets.length ? ' (the previous header\'s count ended its packet ' + left + ' dword(s) before the end of the buffer)' : ''));
      break;
    }
    const count = pm4Count(h), dwords = count + 2;
    packets.push({ at: hex(at), header: hex(h), opcode: pm4Opcode(h), count, dwords });
    if (dwords > left) {
      problems.push('header ' + hex(h) + ' (opcode ' + hex(pm4Opcode(h)) + ', count ' + count + ') declares ' + (count + 1) +
        ' dwords after it; the buffer holds ' + (left - 1) + ' (count must be ' + (left - 2) + ' for a packet that fills it)');
      break;
    }
    at += BigInt(dwords * 4);
    left -= dwords;
  }
  return { packets, problems };
}

/* Decode the 0xC0108102 argument in the one shape this repository documents ({0, 1, ibd} and
   {0xc0023f00, buf, ndw}: probe722, and the p915-p923 models). Any other shape is a problem: the
   lint does not pass what it cannot read. */
function decodeSubmit(mem, argPtr) {
  const a0 = mem.u64(argPtr), a1 = mem.u64(u64(argPtr) + 8n);
  if (a0 === null || a1 === null) return { packets: [], problems: ['the argument at ' + hex(argPtr) + ' is outside the modelled memory'] };
  if (a0 !== 0x0000000100000000n) return { packets: [], problems: ['the argument starts ' + hex(a0) + '; the lint reads only {0, 1, ibd} (one descriptor)'] };
  const op = mem.u64(a1), buf = mem.u64(a1 + 8n), ndw = mem.u64(a1 + 0x10n);
  if (op === null || buf === null || ndw === null) return { packets: [], problems: ['the descriptor at ' + hex(a1) + ' is outside the modelled memory'] };
  if (op !== IBD_OP) return { packets: [], problems: ['the descriptor at ' + hex(a1) + ' starts ' + hex(op) + ', not 0xc0023f00'] };
  return walkIndirectBuffer(mem, buf, Number(ndw));
}

function makeLint(opts) {
  const T = opts.targets, mem = opts.mem;
  const page = BigInt(opts.pageSize || PAGE_SIZE);
  const W = big(T.syscall_wrapper), E = big(T.errno_fn);
  const S = T.store_rax === undefined ? null : big(T.store_rax);
  const prot = new Map();              // page base -> prot in effect, for pages a plan mapped
  const violations = [], stale = [], submits = [];
  let round = 0, index = -1, last = null;
  const pagesOf = (addr, len) => {
    const out = [], a = u64(addr), end = a + BigInt(Math.max(1, len));
    for (let p = a - (a % page); p < end; p += page) out.push(p);
    return out;
  };
  const flag = (rule, detail, where) => violations.push(Object.assign({ rule, round, index, detail }, where || {}));

  const lint = {
    violations, stale, submits, prot, calls: 0, stores: 0, finished: false,
    round(r) { round = r; index = -1; last = null; },
    sys(kernel, address, rax, args) {
      index++;
      lint.calls++;
      const addr = big(address), a = args || [];
      // store-needs-write: checked before the store runs, as the CPU would fault before it lands
      if (S !== null && addr === S) {
        lint.stores++;
        const dst = u64(a[0]);
        for (const p of pagesOf(dst, 8)) {
          if (prot.has(p) && !(prot.get(p) & PROT_WRITE)) {
            flag('store-needs-write', 'store of ' + hex(rax) + ' to ' + hex(dst) + ': the page ' + hex(p) + ' is mapped prot ' + hex(prot.get(p)) + ', without PROT_WRITE');
          }
        }
      }
      // pm4-count: checked on the bytes the model's kernel is about to be handed
      if (addr === W && Number(rax) === SYS.IOCTL && a.length >= 3 && Number(u64(a[1]) & 0xffffffffn) === GC_SUBMIT) {
        const r = decodeSubmit(mem, u64(a[2]));
        submits.push({ round, index, packets: r.packets, problems: r.problems });
        for (const p of r.problems) flag('pm4-count', p);
      }
      const ret = kernel.sys(address, rax, args);      // a modelled death throws here: the checks above already ran
      const sret = s64(ret);
      if (addr === W) {
        const id = Number(rax);
        if (id === SYS.MMAP && sret !== -1n) {
          const len = Number(u64(a[1])), pr = Number(u64(a[2]) & 0xffffffffn);
          for (const p of pagesOf(ret, len)) prot.set(p, pr);
        } else if (id === SYS.MPROTECT && sret === 0n) {
          const pr = Number(u64(a[2]) & 0xffffffffn);
          for (const p of pagesOf(a[0], Number(u64(a[1])))) prot.set(p, pr);
        } else if (id === SYS.MUNMAP && sret === 0n) {
          for (const p of pagesOf(a[0], Number(u64(a[1])))) prot.delete(p);
        }
        last = { rax: id, ret: sret };
      } else if (addr === E) {
        // errno-after-minus1: the slot after a success is somebody else's errno
        if (last !== null && last.ret !== -1n && u64(ret) !== 0n && mem.w32(u64(ret), STALE_ERRNO)) {
          stale.push({ round, index, rax: last.rax, ret: last.ret.toString(), slot: hex(ret) });
        }
      }
      return ret;
    },
    finish(beacons) {
      const re = new RegExp('(^|[^0-9A-Za-z])(' + STALE_ERRNO + '|0x' + STALE_ERRNO.toString(16) + ')(?![0-9A-Za-z])');
      for (const b of beacons || []) {
        const m = re.exec(String(b));
        if (!m) continue;
        const head = String(b).slice(0, m.index + m[1].length);
        const field = head.split(/[| ]/).pop();
        const tag = String(b).split(' ')[0];
        const why = stale.map(x => 'syscall ' + x.rax + ' returned ' + x.ret + ' (round ' + x.round + ')').join(', ');
        flag('errno-after-minus1', 'beacon ' + tag + ' reports the errno slot in "' + field + '" after a call that did not return -1: ' + (why || 'no -1 before __error()'), { round: 'beacons' });
      }
      lint.finished = true;
      return lint;
    },
    rules() { return [...new Set(violations.map(v => v.rule))].sort(); },
    text() { return violations.map(v => v.rule + ' @' + (typeof v.round === 'number' ? 'r' + v.round : v.round) + ': ' + v.detail).join(' / '); },
  };
  return lint;
}

/* One check per scenario: the rules hit are exactly `expected` (an empty list for a probe that is
   meant to run), and the lint saw the calls and the beacons. */
function expectRules(check, tag, lint, expected) {
  const want = [...new Set(expected || [])].sort();
  for (const r of want) if (!RULES.includes(r)) throw new Error('semantic_lint: unknown rule ' + r);
  const got = lint ? lint.rules() : [];
  const wired = !!lint && lint.finished && lint.calls > 0;
  const same = got.length === want.length && got.every((r, i) => r === want[i]);
  const name = want.length ? 'flags exactly ' + want.join(', ') + ' (a withdrawn probe: the mistake is kept visible)' : 'no rule broken';
  const detail = !wired ? 'lint not wired (finished=' + (lint && lint.finished) + ', calls=' + (lint && lint.calls) + ')'
    : (lint.text() || 'clean: ' + lint.stores + ' stores, ' + lint.submits.length + ' submits, ' + lint.stale.length + ' errno slots marked stale and none reported');
  check(tag + 'semantic lint ' + name, wired && same, detail);
}

module.exports = {
  PROT_READ, PROT_WRITE, PROT_GPU_READ, PROT_GPU_WRITE, SYS, GC_SUBMIT, IBD_OP, STALE_ERRNO, PAGE_SIZE, RULES,
  pm4Type, pm4Count, pm4Opcode, stageMem, walkIndirectBuffer, decodeSubmit, makeLint, expectRules,
};
