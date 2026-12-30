// "Lush synthwave pad" v2: two voices layered on one channel, panned apart and drifting.
//   Part 1 "LushWavPad": three detuned saw-like FM pairs + an octave pair (alg 67), low-pass that blooms open.
//   Part 2 "LushAir":    glassy upper harmonics through a high-pass filter, slow shimmer at a different rate.
//   Performance: low shelf -12 dB at 160 Hz (keeps the low end clean), a little top lift, Symphonic + Hall2, pan LFOs.
//   node tools/preset-lush-pad.mjs  -> presets/lush-synthwave-pad.syx and presets/lush-synthwave-pad.recipe.json
import fs from "fs";
const dir = new URL("../web/js/", import.meta.url).pathname;
let src = 'const KNOWLEDGE="";\n';
for (const f of ["freqtable.js", "algorithms.js", "initvoice.js", "fxtables.js", "params.js", "perf.js", "voice.js", "ai.js"]) src += fs.readFileSync(dir + f, "utf8").replace(/^export\s+/gm, "").replace(/^import .*$/gm, "") + "\n";
const { Voice, Performance, patchSummary, CATEGORIES } = new Function(src + "return { Voice, Performance, patchSummary, CATEGORIES };")();
const MODS = [0, 2, 4, 6], CARS = [1, 3, 5, 7];

function makeVoice(name, o) {
  const v = Voice.init(); v.name = name;
  const S = (id, op, raw) => v.set(id, op, raw), each = (id, ops, raw) => ops.forEach(op => S(id, op, raw));
  S("category", 0, CATEGORIES.indexOf("Synth Pad"));
  S("algorithm", 0, 66); S("feedback", 0, o.feedback);          // alg 67: 1>2, 3>4, 5>6, 7>8
  for (let op = 0; op < 8; op++) {
    const [c, f] = o.ratio[op]; S("vMode", op, 0); S("vForm", op, 0); S("vCoarse", op, c); S("vFine", op, f);
    S("vDetune", op, 15 + (o.detune[op] || 0)); S("vLevel", op, o.level[op]); S("uLevel", op, 0);
  }
  for (const op of CARS) for (const [k, x] of Object.entries(o.carEG)) S(k, op, x);
  for (const op of MODS) for (const [k, x] of Object.entries(o.modEG)) S(k, op, x);
  each("vVel", MODS, 10); each("vVel", CARS, 8);
  each("vPms", CARS, 2);                                         // pitch drift from LFO1
  each("vAms", MODS, o.modAms);                                  // LFO1 on the modulators = brightness that breathes
  each("vRDepth", MODS, 14); each("vBreak", MODS, 0x3C); each("vRCurve", MODS, 0);
  for (const [k, x] of Object.entries(o.common)) S(k, 0, x);
  // FM knob opens the modulators of the first two pairs (live brightness)
  S("fmCtl1Dest", 0, 1); S("fmCtl1Uv", 0, 0); S("fmCtl1Op", 0, 0); S("fmCtl1Depth", 0, 64 + 30);
  S("fmCtl2Dest", 0, 1); S("fmCtl2Uv", 0, 0); S("fmCtl2Op", 0, 2); S("fmCtl2Depth", 0, 64 + 30);
  return v;
}

// ---- voice 1: the body. Three saw pairs at 1:1 spread -6/0/+6 + an octave pair; brighter than v1, no sub.
const pad = makeVoice("LushWavPad", {
  feedback: 7,
  ratio: [[1, 0], [1, 0], [1, 0], [1, 1], [2, 0], [2, 0], [1, 0], [1, 0]],   // [coarse, fine]
  detune: { 1: 5, 3: -5, 5: 2, 7: 1 },
  level: [80, 92, 78, 92, 68, 82, 76, 88],
  carEG: { vT1: 60, vL1: 99, vT2: 70, vL2: 97, vT3: 78, vL3: 94, vT4: 66, vL4: 0 },
  modEG: { vT1: 66, vL1: 99, vT2: 76, vL2: 90, vT3: 82, vL3: 84, vT4: 68, vL4: 0 },
  modAms: 2,
  common: {
    lfo1Wave: 0, lfo1Speed: 24, lfo1Delay: 40, lfo1Pmd: 5, lfo1Amd: 22, lfo1Sync: 0,
    lfo2Wave: 0, lfo2Speed: 11, lfo2Sync: 0,
    filterType: 0, filterCutoff: 98, filterRes: 40, filterLfo2: 30, filterLfo1: 0,          // LPF 24, swept by LFO2
    fegDepth: 64 + 26, fegT1: 66, fegL1: 100, fegT2: 78, fegL2: 84, fegT3: 86, fegL3: 76, fegT4: 70, fegL4: 50,
    filterKsDepth: 64 + 10, filterKsPoint: 60,
  },
});
// ---- voice 2: the air. Upper partials (2, 3, 4, 6 x) through a high-pass, its own slower shimmer.
const air = makeVoice("LushAir", {
  feedback: 3,
  ratio: [[3, 0], [2, 0], [1, 0], [3, 0], [7, 0], [4, 0], [2, 0], [6, 0]],
  detune: { 1: -3, 3: 4, 5: -2, 7: 3 },
  level: [60, 86, 58, 84, 46, 76, 40, 70],
  carEG: { vT1: 54, vL1: 99, vT2: 66, vL2: 94, vT3: 80, vL3: 90, vT4: 62, vL4: 0 },   // fades in a bit later than it's audible
  modEG: { vT1: 62, vL1: 99, vT2: 74, vL2: 84, vT3: 84, vL3: 76, vT4: 64, vL4: 0 },
  modAms: 3,
  common: {
    lfo1Wave: 0, lfo1Speed: 15, lfo1Delay: 25, lfo1Pmd: 4, lfo1Amd: 30, lfo1Sync: 0,
    lfo2Wave: 0, lfo2Speed: 7, lfo2Sync: 0,
    filterType: 3, filterCutoff: 58, filterRes: 30, filterLfo2: 26, filterLfo1: 0,          // HPF: no low end at all
    fegDepth: 64, fegL1: 50, fegL2: 50, fegL3: 50, fegL4: 50,
    filterKsDepth: 64, filterKsPoint: 60,
  },
});

// ---- performance: both parts on channel 1, panned apart, slow pan LFOs, low cut on the master EQ
const p = new Performance();
p.name = "LushWavPad";
const P = (id, part, raw) => { if (p.set(id, part, raw) == null && p.get(id, part) !== raw) console.warn("perf: could not set", id, part, raw); };
for (const [part, o] of [[0, { pan: 46, vol: 100, lfo: 30, rev: 86, varS: 105, det: 64 - 2 }], [1, { pan: 82, vol: 84, lfo: 40, rev: 100, varS: 115, det: 64 + 2 }]]) {
  P("partBank", part, 1); P("partProgram", part, part);    // placeholders; the voices go to the part edit buffers
  P("partRcvCh", part, 0); P("partRcvChMax", part, 0);    // both parts play from MIDI channel 1
  P("partMono", part, 1); P("partNoteReserve", part, 16); P("partFilterSw", part, 1);
  P("partVolume", part, o.vol); P("partPan", part, o.pan); P("partPanLfo", part, o.lfo); P("partDetune", part, o.det);
  P("partRevSend", part, o.rev); P("partVarSend", part, o.varS); P("partDry", part, 127);
  P("partNoteLow", part, 0); P("partNoteHigh", part, 127);
}
P("varType", 0, 4); P("varReturn", 0, 88); P("varToRev", 0, 50);   // Symphonic: wider and lusher than Chorus
P("revType", 0, 2); P("revReturn", 0, 84);                         // Hall2
P("insType", 0, 0);
P("eqLowShape", 0, 0); P("eqLowFreq", 0, 18); P("eqLowGain", 0, 0x34);   // low shelf, 160 Hz, -12 dB
P("eqHighFreq", 0, 50); P("eqHighGain", 0, 0x40 + 3);                    // +3 dB at 6.3 kHz for sparkle

const out = [...p.toBulk(0), ...pad.toBulk(0, 0x40, 0, 0), ...air.toBulk(0, 0x41, 0, 0)];
fs.writeFileSync(new URL("../presets/lush-synthwave-pad.syx", import.meta.url), Buffer.from(out));
const fx = "\nEffects: variation Symphonic, reverb Hall2, master EQ low shelf -12 dB at 160 Hz. Parts 1+2 on ch 1, panned L/R with pan LFO.";
const recipe = (v, i, title, notes) => ({ id: Date.now() + i, title, prompt: title.toLowerCase(), category: CATEGORIES.indexOf("Synth Pad"), notes,
  tags: "synthwave, pad, 80s, lush, layered, moving", data: Buffer.from(v.d).toString("base64"), summary: patchSummary(v) + fx, created: new Date().toISOString(), uses: 0 });
fs.writeFileSync(new URL("../presets/lush-synthwave-pad.recipe.json", import.meta.url), JSON.stringify({ fs1rRecipes: 1, recipes: [
  recipe(pad, 0, "Lush synthwave pad (body layer)", "Alg 67: three 1:1 saw pairs (op1 feedback 7) detuned -5/0/+5 + octave pair. LFO1 amp mod on the modulators makes the brightness breathe; LFO2 sweeps a 24 dB LPF. Layer with the air voice on part 2."),
  recipe(air, 1, "Lush synthwave pad (air layer)", "Alg 67 with upper ratios (3:2, 1:3, 7:4, 2:6) through an HPF so it adds shimmer without low end. Slower LFOs than the body so the two drift against each other."),
] }, null, 1));
console.log("wrote", out.length, "bytes");
for (const v of [pad, air]) console.log(patchSummary(v).split("\n").slice(0, 2).join("\n").slice(0, 900));
for (const id of ["eqLowShape","eqLowFreq","eqLowGain","eqHighFreq","eqHighGain","varType","revType"]) console.log(id, p.show(id, 0)); for (const id of ["partRcvCh","partPan","partPanLfo","partFilterSw","partDetune"]) console.log(id, p.show(id, 0), p.show(id, 1));
