// "Ambient pad": the FM8 ambient-pad tutorial (youtube 79bVqC1g9Qk) translated to the FS1R.
//   FM8 ops -> FS1R algorithm 30 (7>8, 3>4/5/6; carriers 1 2 4 5 6 8):
//     F square 0.5            -> op1 carrier, Odd 1 form            (sharp attack, decays to a lower sustain)
//     E saw 2.5 (detuned)     -> op2 carrier, All 1 form  + op6 a second saw detuned the other way
//     D triangle 3 (detuned)  -> op5 carrier, Odd 2 form             (slow curved attack, held)
//     C "TX wave" 1.5 (det.)  -> op4 carrier, All 2 form             (slow curved attack, held)
//     B soft wave 1.5         -> op8 carrier, sine                   (organ-style hold)
//     F -> B (71)             -> op7 (copy of F, 0.5) modulating op8, with F's decaying envelope
//     B -> C (16), B -> D (23)-> op3 (copy of B, 1.5) lightly modulating ops 4, 5 (and 6)
//   Filter LPF 24 with full EG: bright at the start, closing over a few seconds. LFO1 synced to the key:
//   vibrato + tremolo. Unison/width: the same voice on parts 1 and 2, detuned and panned apart.
//   "Analog" warmth: Overdrive insertion, lightly. Reverb: long, bright, quite wet. Low shelf cut on the master EQ.
//   node tools/preset-ambient-pad.mjs -> presets/fm8-ambient-pad.syx and presets/fm8-ambient-pad.recipe.json
import fs from "fs";
const dir = new URL("../web/js/", import.meta.url).pathname;
let src = 'const KNOWLEDGE="";\n';
for (const f of ["freqtable.js", "algorithms.js", "initvoice.js", "fxtables.js", "params.js", "perf.js", "voice.js", "ai.js"]) src += fs.readFileSync(dir + f, "utf8").replace(/^export\s+/gm, "").replace(/^import .*$/gm, "") + "\n";
const { Voice, Performance, patchSummary, CATEGORIES, ratioToCoarseFine, fxParams } = new Function(src + "return { Voice, Performance, patchSummary, CATEGORIES, ratioToCoarseFine, fxParams };")();

const v = Voice.init(); v.name = "AmbientPad";
const S = (id, op, raw) => v.set(id, op, raw);
S("category", 0, CATEGORIES.indexOf("Synth Pad"));
S("algorithm", 0, 29); S("feedback", 0, 1);                       // alg 30
const WAVE = { Sine: 0, All1: 1, All2: 2, Odd1: 3, Odd2: 4 };
const EG = {
  hold: { vT1: 22, vL1: 99, vT2: 30, vL2: 99, vT3: 30, vL3: 99, vT4: 56, vL4: 0 },   // B: organ hold
  slow: { vT1: 56, vL1: 99, vT2: 66, vL2: 93, vT3: 72, vL3: 89, vT4: 60, vL4: 0 },   // C, D: curved attack, sustain
  decay: { vT1: 12, vL1: 99, vT2: 62, vL2: 80, vT3: 74, vL3: 70, vT4: 52, vL4: 0 },  // E, F: sharp attack, decay, hold
};
//            op: [ratio, form, level, detune, EG, role]
const OPS = {
  0: [0.5, "Odd1", 80, 0, "decay"],   // F square (carrier)
  1: [2.5, "All1", 74, 3, "decay"],   // E saw (carrier)
  2: [1.5, "Sine", 62, 0, "hold"],    // B copy -> C, D (modulator)
  3: [1.5, "All2", 84, -2, "slow"],   // C (carrier)
  4: [3.0, "Odd2", 76, -3, "slow"],   // D (carrier)
  5: [2.5, "All1", 64, -4, "decay"],  // E second saw (carrier, unison)
  6: [0.5, "Odd2", 80, 0, "decay"],   // F copy -> B (modulator, the "71")
  7: [1.5, "Sine", 90, 0, "hold"],    // B (carrier)
};
for (const [k, [r, form, lvl, det, eg]] of Object.entries(OPS)) {
  const op = +k, [c, f] = ratioToCoarseFine(r);
  S("vMode", op, 0); S("vCoarse", op, c); S("vFine", op, f); S("vForm", op, WAVE[form]); S("vDetune", op, 15 + det);
  S("vLevel", op, lvl); S("uLevel", op, 0);
  for (const [p, x] of Object.entries(EG[eg])) S(p, op, x);
  const carrier = [0, 1, 3, 4, 5, 7].includes(op);
  S("vVel", op, carrier ? 7 : 9);
  if (carrier) { S("vPms", op, 2); S("vAms", op, 2); }          // LFO1: vibrato + tremolo on the audible ops
}
for (const [id, x] of Object.entries({
  lfo1Wave: 0, lfo1Speed: 58, lfo1Delay: 18, lfo1Sync: 1, lfo1Pmd: 10, lfo1Amd: 28,   // key-synced vibrato + tremolo
  lfo2Wave: 4, lfo2Speed: 9, lfo2Sync: 0,                                              // slow extra filter drift
  filterType: 0, filterCutoff: 62, filterRes: 44, filterLfo2: 12, filterLfo1: 0,
  fegDepth: 64 + 46, fegT1: 4, fegL1: 100, fegT2: 70, fegL2: 76, fegT3: 82, fegL3: 64, fegT4: 62, fegL4: 50, // open, then close
  filterKsDepth: 64 + 12, filterKsPoint: 60,
  fmCtl1Dest: 1, fmCtl1Uv: 0, fmCtl1Op: 6, fmCtl1Depth: 64 + 30,    // FM knob = the F->B amount (the tutorial's "71")
  fmCtl2Dest: 1, fmCtl2Uv: 0, fmCtl2Op: 2, fmCtl2Depth: 64 + 24,    // ... and B->C/D
})) S(id, 0, x);

// ---- performance
const p = new Performance(); p.name = "AmbientPad";
const P = (id, part, raw) => { if (p.set(id, part, raw) == null && p.get(id, part) !== raw) console.warn("perf: could not set", id, part, raw); };
for (const [part, pan, det] of [[0, 30, 64 - 6], [1, 98, 64 + 6]]) {
  P("partBank", part, 1); P("partProgram", part, part);
  P("partRcvCh", part, 0); P("partRcvChMax", part, 0); P("partMono", part, 1); P("partNoteReserve", part, 16);
  P("partFilterSw", part, 1); P("partInsSw", part, 1);
  P("partVolume", part, 96); P("partPan", part, pan); P("partDetune", part, det);
  P("partRevSend", part, 112); P("partVarSend", part, 0); P("partDry", part, 127);
  P("partNoteLow", part, 0); P("partNoteHigh", part, 127);
}
const fx = (kind, typeId, type, sets) => { P(typeId, 0, type); p.applyFxDefaults(kind); for (const [label, raw] of Object.entries(sets)) { const q = fxParams(p, kind).find(q => q.label === label); if (!q) throw new Error("no fx param " + label); P(q.id, 0, raw); } };
fx(2, "insType", 30, { "Drive": 34, "EQ LowGain": 8, "EQ MidGain": 14, "LPF Cutoff": 18, "Output Level": 74, "Dry/Wet": 54 });   // Overdrive, gentle
fx(0, "revType", 2, { "Reverb Time": 44, "LPF Cutoff": 20, "HPF Cutoff": 14, "High Damp": 10 });                               // long, bright Hall2
P("varType", 0, 0); P("revReturn", 0, 104); P("insLevel", 0, 100); P("insToRev", 0, 112); P("insToVar", 0, 0); // with Insertion on, the parts reach the reverb through the insertion's sends
P("eqLowShape", 0, 0); P("eqLowFreq", 0, 16); P("eqLowGain", 0, 0x34);   // low shelf -12 dB at 125 Hz

const out = [...p.toBulk(0), ...v.toBulk(0, 0x40, 0, 0), ...v.toBulk(0, 0x41, 0, 0)];
fs.writeFileSync(new URL("../presets/fm8-ambient-pad.syx", import.meta.url), Buffer.from(out));
const fxText = "\nEffects: insertion Overdrive (gentle, both parts), reverb Hall2 long and bright, wet; master EQ low shelf -12 dB at 125 Hz. Same voice on parts 1+2, ch 1, detuned and panned L/R.";
fs.writeFileSync(new URL("../presets/fm8-ambient-pad.recipe.json", import.meta.url), JSON.stringify({ fs1rRecipes: 1, recipes: [{
  id: Date.now(), title: "Ambient pad (FM8 tutorial style)", prompt: "ambient pad like the fm8 tutorial", category: CATEGORIES.indexOf("Synth Pad"),
  notes: "FM8 recipe on the FS1R: shaped waves (Odd/All forms) at ratios 0.5, 1.5, 2.5, 3 summed; a 0.5 square copy FM-ing the 1.5 sine (the big timbre move), a 1.5 sine copy lightly FM-ing the 1.5 and 3 layers. LPF EG bright then closing; key-synced vibrato + tremolo; unison via two detuned parts; overdrive + big bright reverb.",
  tags: "ambient, pad, fm8, evolving, warm", data: Buffer.from(v.d).toString("base64"), summary: patchSummary(v) + fxText, created: new Date().toISOString(), uses: 0,
}] }, null, 1));
console.log("wrote", out.length, "bytes");
console.log(patchSummary(v).split("\n")[0]);
for (let op = 0; op < 8; op++) console.log("op" + (op + 1), v.show("vCoarse", op), v.show("vFine", op), v.show("vForm", op), "lvl", v.get("vLevel", op), "det", v.show("vDetune", op));
for (const k of [2, 0]) for (const q of fxParams(p, k)) console.log(q.label, p.show(q.id, 0));
for (const id of ["insType", "revType", "varType", "eqLowFreq", "eqLowGain"]) console.log(id, p.show(id, 0));
