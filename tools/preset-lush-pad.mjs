// "Lush synthwave pad": four detuned saw-like FM pairs (algorithm 67), slow filter bloom, chorus + hall.
//   node tools/preset-lush-pad.mjs  -> presets/lush-synthwave-pad.syx (performance + voice for part 1) and
//                                      presets/lush-synthwave-pad.recipe.json (recipe book import)
import fs from "fs";
const dir = new URL("../web/js/", import.meta.url).pathname;
let src = 'const KNOWLEDGE="";\n';
for (const f of ["freqtable.js", "algorithms.js", "initvoice.js", "fxtables.js", "params.js", "perf.js", "voice.js", "ai.js"]) src += fs.readFileSync(dir + f, "utf8").replace(/^export\s+/gm, "").replace(/^import .*$/gm, "") + "\n";
const { Voice, Performance, patchSummary, CATEGORIES } = new Function(src + "return { Voice, Performance, patchSummary, CATEGORIES };")();

const v = Voice.init();
v.name = "LushWavPad";
const S = (id, op, raw) => v.set(id, op, raw);
const all = (id, raw, ops = [0, 1, 2, 3, 4, 5, 6, 7]) => ops.forEach(o => S(id, o, raw));
S("category", 0, CATEGORIES.indexOf("Synth Pad"));
S("algorithm", 0, 66);            // alg 67: 1>2, 3>4, 5>6, 7>8 (four pairs), feedback on op 1
S("feedback", 0, 6);              // op1 -> saw-like edge on the first pair
// frequencies: two 1:1 saw pairs detuned against each other, an octave-up pair, a sub-octave pair
const ratio = { 0: [1, 0], 1: [1, 0], 2: [1, 0], 3: [1, 1], 4: [2, 0], 5: [2, 0], 6: [0, 0], 7: [0, 0] }; // [coarse, fine]  (coarse 0 = 0.5)
for (const [op, [c, f]] of Object.entries(ratio)) { S("vMode", +op, 0); S("vCoarse", +op, c); S("vFine", +op, f); S("vForm", +op, 0); }
const det = { 1: 19, 3: 11, 5: 17, 7: 15, 0: 15, 2: 15, 4: 15, 6: 15 }; // detune, 15 = centre: +4 / -4 cents-ish on the two saw layers
for (const [op, d] of Object.entries(det)) S("vDetune", +op, d);
// levels: modulators set the brightness, carriers the mix
const lvl = { 0: 74, 2: 72, 4: 62, 6: 48, 1: 92, 3: 92, 5: 80, 7: 84 };
for (const [op, l] of Object.entries(lvl)) S("vLevel", +op, l);
// envelopes (FS1R times: bigger = slower). Carriers: slow swell, long release. Modulators: a little slower,
// settling lower, so the brightness blooms then relaxes.
const carEG = { vT1: 62, vL1: 99, vT2: 70, vL2: 96, vT3: 78, vL3: 92, vT4: 68, vL4: 0 };
const modEG = { vT1: 70, vL1: 99, vT2: 78, vL2: 86, vT3: 84, vL3: 78, vT4: 70, vL4: 0 };
for (const op of [1, 3, 5, 7]) for (const [k, x] of Object.entries(carEG)) S(k, op, x);
for (const op of [0, 2, 4, 6]) for (const [k, x] of Object.entries(modEG)) S(k, op, x);
all("vVel", 9, [0, 2, 4]);        // play harder = a bit brighter
all("vVel", 8, [1, 3, 5, 7]);
all("vPms", 2, [1, 3, 5, 7]);     // carriers follow LFO1 pitch: slow drift
all("vRDepth", 18, [0, 2, 4]); all("vBreak", 0x3C, [0, 2, 4]); all("vRCurve", 0, [0, 2, 4]); // tame brightness up high
// LFO1: slow, delayed pitch drift (tape-ish warble). LFO2: slow filter movement
S("lfo1Wave", 0, 0); S("lfo1Speed", 0, 32); S("lfo1Delay", 0, 45); S("lfo1Pmd", 0, 5); S("lfo1Amd", 0, 0);
S("lfo2Wave", 0, 0); S("lfo2Speed", 0, 14);
// filter: 24 dB low-pass that blooms open over ~1-2 s, a touch of resonance, slow LFO2 sweep
S("filterType", 0, 0); S("filterCutoff", 0, 84); S("filterRes", 0, 34); S("filterLfo2", 0, 16);
S("fegDepth", 0, 64 + 30); S("fegT1", 0, 68); S("fegL1", 0, 100); S("fegT2", 0, 78); S("fegL2", 0, 80);
S("fegT3", 0, 86); S("fegL3", 0, 72); S("fegT4", 0, 70); S("fegL4", 0, 50);
S("filterKsDepth", 0, 64 + 10); S("filterKsPoint", 0, 60);
// FM knob opens the two saw modulators (live brightness)
S("fmCtl1Dest", 0, 1); S("fmCtl1Uv", 0, 0); S("fmCtl1Op", 0, 0); S("fmCtl1Depth", 0, 64 + 30);
S("fmCtl2Dest", 0, 1); S("fmCtl2Uv", 0, 0); S("fmCtl2Op", 0, 2); S("fmCtl2Depth", 0, 64 + 30);
all("uLevel", 0);                  // no noise operators

// performance: part 1 plays it, filter switch on, chorus into a big hall
const p = new Performance();
p.name = "LushWavPad";
const P = (id, part, raw) => { if (p.set(id, part, raw) == null && p.get(id, part) !== raw) console.warn("perf: could not set", id, raw); };
P("partBank", 0, 1); P("partProgram", 0, 0);           // placeholder; the voice is sent to part 1's edit buffer
P("partFilterSw", 0, 1); P("partMono", 0, 1); P("partNoteReserve", 0, 16);
P("partVolume", 0, 100); P("partRevSend", 0, 90); P("partVarSend", 0, 110); P("partDry", 0, 127);
P("varType", 0, 1); P("varReturn", 0, 92); P("varToRev", 0, 48);   // Chorus
P("revType", 0, 2); P("revReturn", 0, 84);                         // Hall2
P("insType", 0, 0);
const voiceToPart1 = v.toBulk(0, 0x40, 0, 0);
const out = [...p.toBulk(0), ...voiceToPart1];
fs.writeFileSync(new URL("../presets/lush-synthwave-pad.syx", import.meta.url), Buffer.from(out));
const recipe = { id: Date.now(), title: "Lush synthwave pad", prompt: "lush synthwave pad", category: CATEGORIES.indexOf("Synth Pad"),
  notes: "Alg 67: two 1:1 saw pairs detuned against each other (op1 feedback 6), an octave-up pair and a sub pair. Slow swell, 24 dB low-pass blooming open, slow LFO drift. Best with chorus + Hall2. FM knob = brightness.",
  tags: "synthwave, pad, 80s, juno, warm", data: Buffer.from(v.d).toString("base64"), summary: patchSummary(v) + "\nEffects: reverb Hall2, variation Chorus, insertion Thru.", created: new Date().toISOString(), uses: 0 };
fs.writeFileSync(new URL("../presets/lush-synthwave-pad.recipe.json", import.meta.url), JSON.stringify({ fs1rRecipes: 1, recipes: [recipe] }, null, 1));
console.log("wrote presets/lush-synthwave-pad.syx", out.length, "bytes; voice", v.name, "alg", v.show("algorithm"));
console.log(patchSummary(v).split("\n").slice(0, 14).join("\n"));
