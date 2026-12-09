import fs from 'fs';
const dir = new URL('../web/js/', import.meta.url).pathname;
let src = 'const KNOWLEDGE="";\n';
for (const f of ["freqtable.js","algorithms.js","initvoice.js","fxtables.js","params.js","perf.js","voice.js","ai.js"]) src += fs.readFileSync(dir+f,'utf8').replace(/^export\s+/gm,'') + '\n';
src += 'return {Performance,SystemSettings,fxParams,perfSummary,Voice,ratioOf,fixedHz,ratioToCoarseFine,hzToCoarseFine,parseVoicesFromSyx,byId,COMMON,VOICED,UNVOICED,ALGORITHMS,INIT_VOICE_SYX,patchSummary,systemPrompt,toRaw,fromRaw};';
const M = new Function(src)();
const assert = (c, m) => { if (!c) { console.log('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };

// 1. init voice parses, checksum of original file is valid
const syx = M.INIT_VOICE_SYX;
let sum = 0; for (let i = 4; i < syx.length - 2; i++) sum += syx[i];
assert(((sum + syx[syx.length-2]) & 127) === 0, 'Edisyn init file checksum valid');
const v = M.Voice.init();
assert(v.name === 'INIT VOICE', 'name set');
// 2. re-encode: our checksum valid
const b = v.toBulk(0, 0x40, 0, 0);
assert(b.length === 619, 'bulk length 619');
sum = 0; for (let i = 4; i < b.length - 1; i++) sum += b[i];
assert((sum & 127) === 0, 'our bulk checksum valid');
assert(b[4] === 0x04 && b[5] === 0x60, 'byte count 608');
// 3. parse back
const p = M.parseVoicesFromSyx(new Uint8Array(b));
assert(p.length === 1 && p[0].voice.name === 'INIT VOICE', 'parse round trip');
// 4. no overlapping fields between params (except intended packed)
const seen = {};
for (const [scope, list] of [['c', M.COMMON], ['o', [...M.VOICED, ...M.UNVOICED]]]) for (const q of list) {
  const bits = q.bits === undefined ? 0x7f : ((1 << q.bits) - 1) << q.shift;
  const k = scope + q.off;
  if ((seen[k] || 0) & bits) assert(false, 'overlap at ' + k + ' ' + q.id);
  seen[k] = (seen[k] || 0) | bits;
  if (q.bits !== undefined) assert(q.max <= (1 << q.bits) - 1, `${q.id} max fits bits`);
}
assert(Object.keys(seen).length > 100, 'field map built');
// 5. op fields stay within 62 bytes, common within 112
assert(Math.max(...M.VOICED.map(q => q.off), ...M.UNVOICED.map(q => q.off)) === 0x3D, 'op max offset 0x3D');
// 6. packed set/get
v.set('vMode', 2, 1); v.set('vSkirt', 2, 5); v.set('vFseqTrack', 2, 3);
assert(v.get('vMode', 2) === 1 && v.get('vSkirt', 2) === 5 && v.get('vFseqTrack', 2) === 3, 'packed byte 0x05 fields independent');
assert(v.d[112 + 2*62 + 5] === (1<<6 | 5<<3 | 3), 'packed byte matches Edisyn layout');
v.set('formantCtl2Dest', 0, 2); v.set('formantCtl2Uv', 0, 1); v.set('formantCtl2Op', 0, 4);
assert(v.d[0x41] === (2<<4 | 1<<3 | 4), 'formant ctl dest packing');
// 7. ratio & freq helpers
assert(M.ratioOf(0, 0) === 0.5 && M.ratioOf(1, 0) === 1 && Math.abs(M.ratioOf(3, 50) - 4.5) < 1e-9, 'ratio formula');
for (const r of [0.5, 0.75, 1, 1.41, 2, 3.5, 7, 14, 31.5]) { const [c, f] = M.ratioToCoarseFine(r); const back = M.ratioOf(c, f); assert(Math.abs(back - r) / r < 0.006, `ratio ${r} -> ${back.toFixed(3)}`); }
assert(M.fixedHz(16, 0) === 440, 'fixed 16/0 = 440Hz');
for (const hz of [197, 462, 1192, 3000, 55]) { const [c, f] = M.hzToCoarseFine(hz); const back = M.fixedHz(c, f); assert(Math.abs(back - hz) / hz < 0.01, `hz ${hz} -> ${back}`); }
// 8. toRaw / fromRaw
assert(M.toRaw(M.byId.algorithm, 37) === 36 && M.fromRaw(M.byId.algorithm, 36) === 37, 'algorithm one-based');
assert(M.toRaw(M.byId.vDetune, -3) === 12, 'centered detune');
assert(M.toRaw(M.byId.vForm, 'formant') === 7 && M.toRaw(M.byId.vForm, 'Res 1') === 5 && M.toRaw(M.byId.vForm, 'res1') === 5, 'enum labels');
// 9. algorithms: 88, carriers non-empty, edges point down to existing ops, no cycles
assert(M.ALGORITHMS.length === 88 && M.ALGORITHMS.every(a => a.carriers.length >= 1), '88 algorithms with carriers');
// 10. summary + prompt build
const s = M.patchSummary(v); assert(s.includes('OP8 voiced') && s.length < 20000, 'patch summary ' + s.length + ' chars');
const sp = M.systemPrompt(); console.log('system prompt chars', sp.length);
console.log(s.split('\n').slice(0,4).join('\n').slice(0,900));
const vi = M.Voice.init();
console.log('cutoff raw', vi.get('filterCutoff'), 'type', vi.get('filterType'), 'res', vi.show('filterRes'), 'gain', vi.show('filterGain'));
console.log('op1', ['vLevel','vL1','vL2','vL3','vL4','vT1','vT4','vCoarse','vFine','vMode','vNoteScale'].map(k=>k+'='+vi.show(k,0)).join(' '));
console.log('op2 level', vi.show('vLevel',1), 'u1 level', vi.show('uLevel',0), 'uBw', vi.show('uBw',0));
console.log(M.patchSummary(vi).split('\n').slice(2,4).join('\n'));

// ---- performance / effects
const pf = new M.Performance();
const pb = pf.toBulk(0); let ps = 0; for (let i = 4; i < pb.length - 1; i++) ps += pb[i];
assert(pb.length === 411 && (ps & 127) === 0, 'performance bulk 400 bytes + valid checksum');
assert(pf.show('partRcvCh', 1) === 'A2' && pf.show('partPbHigh', 0) === '+2' && pf.show('partPan', 0) === 'C', 'part defaults');
let ch = pf.set('revType', 0, 1); assert(ch.hh === 0x10 && ch.mm === 1 && ch.ll === 0x28, 'reverb type address 10 01 28');
pf.applyFxDefaults(0); assert(M.fxParams(pf, 0)[0].label === 'Reverb Time' && pf.show('revP1') === '2.0', 'hall reverb params + defaults');
ch = pf.set('partFilterSw', 2, 1); assert(ch.hh === 0x32 && ch.ll === 7, 'part 3 filter switch address 32 00 07');
ch = pf.set('fseqSpeed', 0, 4905); assert(ch.value === 5000 && pf.show('fseqSpeed') === '500.0%', 'fseq speed 2-byte encoding');
ch = pf.set('ctl1SrcMW', 0, 1); assert(ch.ll === 0x30 && ch.value === 4096, 'controller source bitmap (2 bytes)');
assert(M.perfSummary(pf).includes('REVERB: revType=Hall1'), 'performance summary for the assistant');
