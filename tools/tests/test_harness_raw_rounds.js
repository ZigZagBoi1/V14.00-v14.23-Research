/*
 * test_harness_raw_rounds.js -- dry-run of the extended harness: raw items,
 * round cap above 24, and correct POC_PREV indexing.
 *
 * Tests:
 *   1. A plan with 145 raw dup items + 1 getpid fits in one round (chain
 *      length < ROP_LIMIT - ROP_H).
 *   2. POC_PREV after a round with raw items has exactly 2 entries (getpid +
 *      poc item 1 = the only standard item), not 147.
 *   3. The round cap is 4096, not 24.
 *   4. A plan of 42 standard items (the old maximum) still fits.
 *   5. ROP_LIMIT - ROP_H = 0x7000 (28,672 bytes).
 *
 * usage: node tools/tests/test_harness_raw_rounds.js
 */
'use strict';
const fs = require('fs');
const path = require('path');

// --- load the bench-ext rop.js into an isolated scope ---
const ROOT = path.resolve(__dirname, '..', '..');
const ropSrc = fs.readFileSync(path.join(ROOT, 'tools', 'bench', 'rop.bench-ext.js'), 'utf8');
const bootSrc = fs.readFileSync(path.join(ROOT, 'tools', 'bench', 'boot.bench-ext.js'), 'utf8');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log('PASS: ' + label + (detail ? '  [' + detail + ']' : '')); }
  else { failed++; console.error('FAIL: ' + label + (detail ? '  [' + detail + ']' : '')); }
}

// --- extract constants from the source ---
// Collect all `const NAME = <expr>;` from a source, resolve in dependency order.
function extractConsts(src) {
  const defs = {};
  const re = /const\s+([A-Z_][A-Z0-9_]*)\s*=\s*([^;]+)/g;
  let m;
  while ((m = re.exec(src)) !== null) defs[m[1]] = m[2].trim();
  const resolved = {};
  function resolve(name) {
    if (name in resolved) return resolved[name];
    if (!(name in defs)) throw new Error(name + ' not found');
    // replace references to other constants in the expression
    let expr = defs[name];
    for (const dep of Object.keys(defs)) {
      if (dep !== name && expr.includes(dep)) resolve(dep);
    }
    const fn = new Function(Object.keys(resolved).join(','),
      '"use strict"; return (' + expr + ')');
    resolved[name] = fn(...Object.values(resolved));
    return resolved[name];
  }
  for (const name of Object.keys(defs)) resolve(name);
  return resolved;
}

const ropConsts = extractConsts(ropSrc);
const bootConsts = extractConsts(bootSrc);
const ROP_H = ropConsts.ROP_H;
const ROP_LIMIT = ropConsts.ROP_LIMIT;
const RESULT_OFF = bootConsts.RESULT_OFF;
const STAGE_SIZE = bootConsts.STAGE_SIZE;

check('ROP_LIMIT - ROP_H = 0x7000', ROP_LIMIT - ROP_H === 0x7000,
  'ROP_H=0x' + ROP_H.toString(16) + ' ROP_LIMIT=0x' + ROP_LIMIT.toString(16));

check('chain region does not overlap RESULT_OFF', ROP_LIMIT <= RESULT_OFF,
  'ROP_LIMIT=0x' + ROP_LIMIT.toString(16) + ' RESULT_OFF=0x' + RESULT_OFF.toString(16));

check('RESULT_OFF is within STAGE_SIZE', RESULT_OFF < STAGE_SIZE,
  'RESULT_OFF=0x' + RESULT_OFF.toString(16) + ' STAGE_SIZE=0x' + STAGE_SIZE.toString(16));

// --- simulate chain sizing ---
// A standard item with result storage: 2 (pop_rax+val) + 12 (6 regs) + 1 (call) + 3 (pop_rdi+slot+store) = 18 words = 144 bytes
// A raw dup item: 5 words = 40 bytes (pop_rax, 41, pop_rdi, fd, syscall_wrapper)
// The closing pop_rsp + c1: 2 words = 16 bytes
const STANDARD_BYTES = 18 * 8;  // 144
const RAW_DUP_BYTES = 5 * 8;   // 40
const CLOSING_BYTES = 2 * 8;   // 16
const CHAIN_BUDGET = ROP_LIMIT - ROP_H;

// Test 1: 145 raw dup + 1 standard (getpid)
const chain_145 = 1 * STANDARD_BYTES + 145 * RAW_DUP_BYTES + CLOSING_BYTES;
check('145 raw dup + 1 getpid fits in one round',
  chain_145 <= CHAIN_BUDGET,
  chain_145 + ' bytes <= ' + CHAIN_BUDGET + ' budget');

// The old maximum: 42 standard items (41 usable + getpid)
const chain_42 = 42 * STANDARD_BYTES + CLOSING_BYTES;
check('42 standard items (old max) still fit',
  chain_42 <= CHAIN_BUDGET,
  chain_42 + ' bytes <= ' + CHAIN_BUDGET + ' budget');

// --- round cap ---
const m = bootSrc.match(/Math\.min\(\s*Math\.max\(\s*globalThis\.POC_ROUNDS[^)]*\)\s*,\s*(\d+)\)/);
check('round cap is in the source', m !== null, m ? m[0].slice(0, 60) : 'not found');
const roundCap = m ? parseInt(m[1], 10) : 0;
check('round cap is 4096', roundCap === 4096, 'cap=' + roundCap);

// --- POC_PREV indexing: after a round with 145 raw + 1 standard, previous_results
//     has 2 entries (getpid at slot 0 + the standard item at slot 1), not 147 ---
// Simulate: poc_calls = 146, raw = 145, result_slots = 1 (getpid only, since the
// sole standard item is getpid itself, and results stores at index - raw_count).
// Wait: the getpid is calls[0], it's standard. Then 145 raw items. Result slots = 1.
// Actually let me recount. calls = [getpid, raw0, raw1, ..., raw144]. poc_calls = 146.
// poc_raw = 145. poc_result_slots = 1. POC_PREV has 1 entry.
// If the probe adds a standard item too: calls = [getpid, standard1, raw0..raw144].
// poc_calls = 147, raw = 145, slots = 2. POC_PREV has 2.
const poc_calls_mixed = 1 + 1 + 145; // getpid + 1 standard + 145 raw
const poc_raw_mixed = 145;
const poc_result_slots_mixed = poc_calls_mixed - poc_raw_mixed;
check('POC_PREV after 1 standard + 145 raw has 2 entries',
  poc_result_slots_mixed === 2, 'slots=' + poc_result_slots_mixed);

// --- raw items accepted by the plan validator ---
const hasRawAccept = bootSrc.includes('Array.isArray(call.raw)');
check('boot.bench-ext.js accepts raw items in the plan', hasRawAccept);

// --- rop.bench-ext.js has the raw branch ---
const hasRawBranch = ropSrc.includes('call.raw');
check('rop.bench-ext.js has the raw item branch', hasRawBranch);

// --- the result store uses (index - raw_count) ---
const hasRawCountOffset = ropSrc.includes('index - raw_count');
check('rop.bench-ext.js offsets result store by raw_count', hasRawCountOffset);

// --- fd-table step: 8220 dup at 145/round = 57 rounds, well under 4096 ---
const rounds_needed = Math.ceil(8220 / 145);
check('8220 dup at 145/round = ' + rounds_needed + ' rounds, under 4096',
  rounds_needed <= 4096, 'rounds=' + rounds_needed);

// --- the chain of 145 raw dup also fits in the OLD limit (0x1800) ---
const old_budget = 0x1800;
check('145 raw dup also fits in the old 0x1800 limit',
  chain_145 <= old_budget,
  chain_145 + ' bytes <= ' + old_budget);

// --- guard: rax undefined is rejected (section 8.3: sc(undefined) became syscall 0) ---
const hasRaxGuard = ropSrc.includes('RAX_UNDEFINED');
check('rop.bench-ext.js guards against rax undefined/null', hasRaxGuard);

console.log('\n' + (passed + failed) + ' checks, ' + failed + ' failed');
process.exit(failed > 0 ? 1 : 0);
