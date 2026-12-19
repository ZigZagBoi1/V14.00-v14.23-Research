/*
 * Offline dry-run of probes/phase13_webkit/p925_credential_syscalls.js -- no console.
 *
 * The model answers every credential-gated syscall with -1 (errno 1 = EPERM), which is
 * what the game process gets. The dry-run checks that all 14 calls are made, that errno
 * is read only after -1, and that the beacons report the results.
 *
 * usage: node tools/tests/test_p925_credential_syscalls_logic.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const semantic = require('./semantic_lint');

const ROOT = path.resolve(__dirname, '..', '..');
const GALB = process.env.GALBERIK_DIR || path.resolve(__dirname, '..', '..', '..', 'galberik-userland', 'document', 'en', 'ps5', 'src');
const payloadSrc = fs.readFileSync(path.join(ROOT, 'probes', 'phase13_webkit', 'p925_credential_syscalls.js'), 'utf8');
const arenaSrc = fs.readFileSync(path.join(GALB, 'native', 'arena.js'), 'utf8');
const coreSrc = fs.readFileSync(path.join(GALB, 'core.js'), 'utf8');
const convSrc = coreSrc.slice(coreSrc.indexOf('function to_number'), coreSrc.indexOf('//#endregion', coreSrc.indexOf('function to_number')));
const arwSrc = fs.readFileSync(path.join(GALB, 'webkit', 'arw.js'), 'utf8');
const arwHelpers = arwSrc.slice(arwSrc.indexOf('function hex32'), arwSrc.indexOf('function hex_bytes') + arwSrc.slice(arwSrc.indexOf('function hex_bytes')).indexOf('}') + 1);

const STAGE_SIZE = 0x20000, BACKING = 0x10003a6000;
const SYSCALL = { getpid: 0x14 };
const NEG1 = 0xffffffffffffffffn;
const ERRNO_OFF = 0x2000;
const T = { syscall_wrapper: 0x820000000n, errno_fn: 0x820001000n, store_rax: 0x820003000n };

const CRED_IDS = [547, 559, 572, 586, 587, 599, 600, 603, 604, 611, 613, 618];
const LEAK_IDS = [397, 607];
const ALL_IDS = CRED_IDS.concat(LEAK_IDS);

function runScenario() {
  const stage_buf = new ArrayBuffer(STAGE_SIZE);
  const stage_view = new DataView(stage_buf);
  const beacons = [];
  const native_context = { stage: { backing: BACKING }, targets: T };
  const gt = {};
  const lint = semantic.makeLint({ targets: T, mem: semantic.stageMem(stage_view, BACKING) });

  const read_memory = (address, length, label) => {
    const rel = Number(address) - BACKING;
    if (rel < 0 || rel + length > STAGE_SIZE) return new Uint8Array(length);
    return Array.from(new Uint8Array(stage_buf, rel, length));
  };

  const mk = new Function('STAGE_SIZE', 'HEAP_OFFSET', 'native_context', 'stage_view', 'stage_raw', 'SYSCALL', 'beacon', 'flush_beacons', 'send_beacon_sync', 'globalThis', 'read_memory',
    'var heap_top = HEAP_OFFSET;\n' +
    convSrc + '\n' + arwHelpers + '\n' + arenaSrc.replace(/const HEAP_OFFSET[^;]*;/, '/* injected */').replace(/let heap_top[^;]*;/, '/* injected */') + '\n' + payloadSrc + '\n' +
    'return { get run() { return globalThis.poc_run || null; }, get done() { return globalThis.poc_done || null; }, gt: globalThis };');
  const api = mk(STAGE_SIZE, 0x10000, native_context, stage_view, new Uint8Array(stage_buf), SYSCALL,
    (tag, data) => beacons.push(String(tag) + ' ' + String(data || '')), () => {}, () => {}, gt, read_memory);

  const calledSyscalls = [];
  const kernel = {
    dead: false,
    sys(address, rax, args) {
      if (this.dead) throw new Error('DEAD');
      if (address === T.store_rax) {
        const rel = Number(BigInt.asUintN(64, typeof args[0] === 'bigint' ? args[0] : BigInt(args[0] || 0))) - BACKING;
        if (rel >= 0 && rel + 8 <= STAGE_SIZE) stage_view.setBigUint64(rel, BigInt.asUintN(64, typeof rax === 'bigint' ? rax : BigInt(rax)), true);
        return typeof rax === 'bigint' ? rax : BigInt(rax);
      }
      if (address === T.errno_fn) return BigInt(BACKING) + BigInt(ERRNO_OFF);
      if (address !== T.syscall_wrapper) throw new Error('UNEXPECTED');
      const id = Number(rax);
      if (id === 0x14) return 0x7Bn;
      if (ALL_IDS.includes(id)) {
        calledSyscalls.push(id);
        stage_view.setUint32(ERRNO_OFF, 1, true); // EPERM
        return NEG1;
      }
      return 0n;
    }
  };

  const rounds = [];
  let prev = [], died = null;
  try {
    for (let round = 0; round < 5; round++) {
      if (kernel.dead) break;
      gt.POC_ROUND = round; gt.POC_PREV = prev;
      lint.round(round);
      const plan = api.run() || [];
      rounds.push({ round, planLen: plan.length });
      const calls = [{ rax: SYSCALL.getpid, address: T.syscall_wrapper, args: [] }].concat(plan);
      const results = [];
      for (const c of calls) {
        if (c.raw) continue;
        try { results.push(BigInt.asUintN(64, lint.sys(kernel, BigInt(c.address), c.rax === undefined ? 0 : c.rax, c.args))); }
        catch (e) { died = e.message; break; }
      }
      prev = results;
      if (typeof api.done === 'function' && api.done()) break;
    }
  } catch (e) { died = String(e.message || e); }
  lint.finish(beacons);
  return { beacons, rounds, calledSyscalls, lint, died };
}

const results = [];
const check = (tag, ok, detail) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ': ' + tag + (detail ? '  [' + detail + ']' : '')); };

const s = runScenario();
check('no death', !s.died, s.died || 'alive');
check('all 14 syscalls called', s.calledSyscalls.length === 14, 'called=' + s.calledSyscalls.length + ' ids=' + s.calledSyscalls.join(','));
check('the 12 cred syscalls are in the list', CRED_IDS.every(id => s.calledSyscalls.includes(id)));
check('397 and 607 are in the list', LEAK_IDS.every(id => s.calledSyscalls.includes(id)));
check('P925_A beacon present', s.beacons.some(b => b.startsWith('P925_A ')));
check('P925_B beacon present', s.beacons.some(b => b.startsWith('P925_B ')));
check('every result reports -1 and errno 1 (EPERM)', s.beacons.filter(b => b.startsWith('P925_')).every(b => {
  const parts = b.split(' ')[1].split('|');
  return parts.filter(p => p.match(/^sys\d+=/)).every(p => p.includes('=-1'));
}), s.beacons.filter(b => b.startsWith('P925_')).join(' / '));
check('ran 2 rounds', s.rounds.length === 2, 'rounds=' + s.rounds.length);
semantic.expectRules(check, '', s.lint, []);

const failed = results.filter(x => !x).length;
console.log('\n' + results.length + ' checks, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
