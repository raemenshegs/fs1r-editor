// Performance (400 bytes), effects and system (76 bytes) for the FS1R, from the Data List
// (MIDI Data Tables 1 and 4). Effect parameter layouts come from fxtables.js.
// Relies on: FXT, FXX, CATEGORIES, display/toRaw/fromRaw conventions from params.js

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const noteName = n => NOTE_NAMES[n % 12] + (Math.floor(n / 12) - 2);
const g = (id, label, off, min, max, opts = {}) => ({ id, label, off, min, max, ...opts });

// ---- byte-level helpers shared by performance/system params
// opts.wide: 2 bytes (hi 7 bits, lo 7 bits). opts.shift/bits: packed field. opts.enc/dec: stored value <-> UI value.
function rawGet(bytes, base, p) {
  let v = p.wide ? (bytes[base + p.off] << 7) | bytes[base + p.off + 1] : bytes[base + p.off];
  if (p.bits !== undefined) v = (v >> p.shift) & ((1 << p.bits) - 1);
  return p.dec ? p.dec(v) : v;
}
function rawSet(bytes, base, p, v) {
  v = Math.max(p.min, Math.min(p.max, Math.round(v)));
  let s = p.enc ? p.enc(v) : v;
  if (p.bits !== undefined) {
    const cur = p.wide ? (bytes[base + p.off] << 7) | bytes[base + p.off + 1] : bytes[base + p.off];
    const mask = ((1 << p.bits) - 1) << p.shift;
    s = (cur & ~mask) | ((s << p.shift) & mask);
  }
  const before = p.wide ? (bytes[base + p.off] << 7) | bytes[base + p.off + 1] : bytes[base + p.off];
  if (before === s) return null;
  if (p.wide) { bytes[base + p.off] = (s >> 7) & 127; bytes[base + p.off + 1] = s & 127; }
  else bytes[base + p.off] = s & 127;
  return s; // value to send in a parameter change (14-bit for wide)
}

// ---------------------------------------------------------------- performance common
const OFF_ON = ["Off", "On"];
export const PERF_COMMON = [
  g("pVolume", "Volume", 0x10, 0, 127, { group: "Performance", hint: "Overall level of the performance." }),
  g("pPan", "Pan", 0x11, 1, 127, { group: "Performance", center: 64 }),
  g("pNoteShift", "Note Shift", 0x12, 0, 48, { group: "Performance", center: 24 }),
  g("pCategory", "Category", 0x0E, 0, 22, { group: "Performance", list: CATEGORIES }),
  g("pIndivOut", "Individual Out", 0x14, 0, 2, { group: "Performance", list: ["Off", "Pre Ins", "Post Ins"], hint: "Which signal goes to the rear INDIVIDUAL OUTPUT jacks." }),
  g("fseqPart", "Fseq Part", 0x15, 0, 4, { group: "Fseq", list: ["Off", "1", "2", "3", "4"], hint: "Which part plays the formant sequence." }),
  g("fseqBank", "Fseq Bank", 0x16, 0, 1, { group: "Fseq", list: ["Internal", "Preset"] }),
  g("fseqNumber", "Fseq Number", 0x17, 0, 89, { group: "Fseq", oneBased: true }),
  g("fseqSpeed", "Fseq Speed", 0x18, 0, 4905, { group: "Fseq", wide: true,
    enc: v => (v < 5 ? v : v + 95), dec: r => (r < 5 ? r : Math.max(5, r - 95)),
    fmt: v => (v < 5 ? ["midi 1/4", "midi 1/2", "midi", "midi 2/1", "midi 4/1"][v] : ((v + 95) / 10).toFixed(1) + "%"),
    hint: "Playback speed: 10–500% of the original, or locked to MIDI clock." }),
  g("fseqStart", "Start Step", 0x1A, 0, 511, { group: "Fseq", wide: true }),
  g("fseqLoopStart", "Loop Start", 0x1C, 0, 511, { group: "Fseq", wide: true }),
  g("fseqLoopEnd", "Loop End", 0x1E, 0, 511, { group: "Fseq", wide: true }),
  g("fseqLoopMode", "Loop Mode", 0x20, 0, 1, { group: "Fseq", list: ["One Way", "Round"] }),
  g("fseqPlayMode", "Play Mode", 0x21, 0, 1, { group: "Fseq", list: ["Scratch", "Fseq"], enc: v => v + 1, dec: r => Math.max(0, r - 1) }),
  g("fseqVelTempo", "Vel → Tempo", 0x22, 0, 7, { group: "Fseq" }),
  g("fseqPitchMode", "Pitch Mode", 0x23, 0, 1, { group: "Fseq", list: ["Fseq", "Fixed"], hint: "Fseq: pitch follows the sequence. Fixed: the keyboard sets the pitch." }),
  g("fseqTrigger", "Key-on Trigger", 0x24, 0, 1, { group: "Fseq", list: ["First", "All"] }),
  g("fseqDelay", "Delay", 0x26, 0, 99, { group: "Fseq" }),
  g("fseqLevelVel", "Level Vel Sens", 0x27, 0, 127, { group: "Fseq", center: 64 }),
];
// 8 controller "sets": which parts, which sources, destination, depth
export const CTL_SOURCES = ["KN1", "KN2", "KN3", "KN4", "MC1", "MC2", "PB", "CAT", "PAT", "FC", "BC", "MC3", "MW", "MC4"];
for (let c = 0; c < 8; c++) {
  for (let p = 0; p < 4; p++) PERF_COMMON.push(g(`ctl${c + 1}Part${p + 1}`, `Ctl${c + 1} Part ${p + 1}`, 0x28 + c, 0, 1, { group: "Controllers", shift: p, bits: 1, list: OFF_ON }));
  CTL_SOURCES.forEach((s, b) => PERF_COMMON.push(g(`ctl${c + 1}Src${s}`, `Ctl${c + 1} ${s}`, 0x30 + c * 2, 0, 1, { group: "Controllers", wide: true, shift: b, bits: 1, list: OFF_ON })));
  PERF_COMMON.push(g(`ctl${c + 1}Dest`, `Ctl${c + 1} Destination`, 0x40 + c, 0, 47, { group: "Controllers", dynList: "ctlDest" }));
  PERF_COMMON.push(g(`ctl${c + 1}Depth`, `Ctl${c + 1} Depth`, 0x48 + c, 0, 127, { group: "Controllers", center: 64 }));
}

// ---------------------------------------------------------------- effects (fixed part of the effect block)
// Offsets are linear: address mid * 128 + low (the effect block sits at 0x50..0xBF of the performance)
const L = (mid, low) => mid * 128 + low;
const EQ_FREQ = v => { const f = FXX.EQ_FREQUENCIES[v - 4]; return f >= 1000 ? (f / 1000).toFixed(f % 1000 ? 1 : 0) + "k" : String(f); };
export const PERF_FX = [
  g("revType", "Reverb Type", L(1, 0x28), 0, 16, { group: "Reverb", list: FXT.effectNameTable[0] }),
  g("revPan", "Reverb Pan", L(1, 0x29), 1, 127, { group: "Reverb", center: 64 }),
  g("revReturn", "Reverb Return", L(1, 0x2A), 0, 127, { group: "Reverb" }),
  g("varType", "Variation Type", L(1, 0x2B), 0, 28, { group: "Variation", list: FXT.effectNameTable[1] }),
  g("varPan", "Variation Pan", L(1, 0x2C), 1, 127, { group: "Variation", center: 64 }),
  g("varReturn", "Variation Return", L(1, 0x2D), 0, 127, { group: "Variation" }),
  g("varToRev", "Variation → Reverb", L(1, 0x2E), 0, 127, { group: "Variation" }),
  g("insType", "Insertion Type", L(1, 0x2F), 0, 40, { group: "Insertion", list: FXT.effectNameTable[2] }),
  g("insPan", "Insertion Pan", L(1, 0x30), 1, 127, { group: "Insertion", center: 64 }),
  g("insToRev", "Insertion → Reverb", L(1, 0x31), 0, 127, { group: "Insertion" }),
  g("insToVar", "Insertion → Variation", L(1, 0x32), 0, 127, { group: "Insertion" }),
  g("insLevel", "Insertion Level", L(1, 0x33), 0, 127, { group: "Insertion" }),
  g("eqLowGain", "Low Gain", L(1, 0x34), 0x34, 0x4C, { group: "EQ", center: 0x40, unit: " dB" }),
  g("eqLowFreq", "Low Freq", L(1, 0x35), 4, 40, { group: "EQ", fmt: EQ_FREQ }),
  g("eqLowQ", "Low Q", L(1, 0x36), 1, 120, { group: "EQ", fmt: v => (v / 10).toFixed(1) }),
  g("eqLowShape", "Low Shape", L(1, 0x37), 0, 1, { group: "EQ", list: ["Shelving", "Peaking"] }),
  g("eqMidGain", "Mid Gain", L(1, 0x38), 0x34, 0x4C, { group: "EQ", center: 0x40, unit: " dB" }),
  g("eqMidFreq", "Mid Freq", L(1, 0x39), 14, 54, { group: "EQ", fmt: EQ_FREQ }),
  g("eqMidQ", "Mid Q", L(1, 0x3A), 1, 120, { group: "EQ", fmt: v => (v / 10).toFixed(1) }),
  g("eqHighGain", "High Gain", L(1, 0x3B), 0x34, 0x4C, { group: "EQ", center: 0x40, unit: " dB" }),
  g("eqHighFreq", "High Freq", L(1, 0x3C), 28, 58, { group: "EQ", fmt: EQ_FREQ }),
  g("eqHighQ", "High Q", L(1, 0x3D), 1, 120, { group: "EQ", fmt: v => (v / 10).toFixed(1) }),
  g("eqHighShape", "High Shape", L(1, 0x3E), 0, 1, { group: "EQ", list: ["Shelving", "Peaking"] }),
];

// ---------------------------------------------------------------- effect parameters that depend on the effect type
// kind: 0 reverb, 1 variation, 2 insertion. Edisyn's tables: names/addresses [param][version], types [version][param].
const FXK = [
  { key: "rev", names: FXT.revEffectNameTable, msb: null, lsb: FXT.revEffectParaLSBTable, types: FXT.revParaTypeTable, init: FXT.revParaInitValueTable, stop: "Reverb Pan", typeId: "revType" },
  { key: "var", names: FXT.varEffectNameTable, msb: FXT.varEffectParaMSBTable, lsb: FXT.varEffectParaLSBTable, types: FXT.varParaTypeTable, init: FXT.varParaInitValueTable, stop: "Var Pan", typeId: "varType" },
  { key: "ins", names: FXT.insEffectNameTable, msb: null, lsb: FXT.insEffectParaLSBTable, types: FXT.insParaTypeTable, init: FXT.insParaInitValueTable, stop: "Ins Pan", typeId: "insType" },
];
const MSB_FIXED = [0, null, 1];
function sysexMin(kind, version, type) { return kind === 2 && version === 13 && type === 12 ? 0x34 : FXT.sysexMinTable[type]; }
const colList = type => { const out = []; for (const row of FXT.effectParaValueTable) { if (row[type] === "" || row[type] === undefined) break; out.push(row[type]); } return out; };
const sided = (a, b) => v => (v === 63 ? "--" : v < 63 ? `${a}<${63 - v}` : `${v - 63}>${b}`);
// A value scale for each Edisyn parameter type: { max, fmt } or { list }
function fxScale(type) {
  if (type === 53) type = 1; else if (type === 54 || type === 55) type = 4; else if (type === 34 || type === 35) type = 5;
  if (type === 9 || type === 14 || type === 19 || type === 20) return { list: colList(type) };
  if (type < 21) { const l = colList(type); return { min: 0, max: l.length - 1, fmt: v => l[v] }; }
  switch (type) {
    case 21: case 41: case 43: case 44: case 46: case 47: return { min: 0, max: 127 };
    case 48: return { min: 0, max: 123, fmt: v => String(v + 4) };
    case 49: return { min: 0, max: 124, fmt: v => String(v + 3) };
    case 58: return { min: 0, max: 127, fmt: v => String(v + 1) };
    case 22: return { min: 0, max: 126, fmt: sided("", "") };
    case 23: return { min: 0, max: 126, fmt: sided("E", "R") };
    case 38: return { min: 0, max: 126, fmt: sided("D", "W") };
    case 51: return { min: 0, max: 126, fmt: sided("L", "H") };
    case 25: return { min: 0, max: 126, center: 63 };
    case 24: return { min: 0, max: 10, fmt: v => ((v + 1) * 0.1).toFixed(1) };
    case 27: return { min: 0, max: 24, center: 12 };
    case 29: return { list: ["Mono", "Stereo"] };
    case 42: return { list: OFF_ON };
    case 45: return { list: ["Type A", "Type B"] };
    case 56: return { list: ["Normal", "Inverse"] };
    case 57: return { list: ["L", "R", "L & R"] };
    case 30: return { min: 0, max: 120, fmt: v => String((v - 60) * 3) };
    case 31: return { min: 0, max: 6, fmt: v => String(v + 4) };
    case 32: return { min: 0, max: 2, fmt: v => String(v + 3) };
    case 33: return { min: 0, max: 110, fmt: v => ((v + 10) * 0.1).toFixed(1) };
    case 36: return { min: 0, max: 42, fmt: v => (v - 72) + " dB" };
    case 37: return { min: 0, max: 42, fmt: v => (v - 48) + " dB" };
    case 39: return { min: 0, max: 100, center: 50 };
    case 40: return { min: 0, max: 12, center: 6 };
    case 50: return { min: 0, max: 50, center: 25 };
    case 52: return { min: 0, max: 60, fmt: v => String(v * 3) };
    case 26: return { min: 1, max: 13650, fmt: v => (v * 0.1).toFixed(1) + " ms" };
    case 28: return { min: 1, max: 6820, fmt: v => (v * 0.1).toFixed(1) + " ms" };
    default: return { min: 0, max: 127 };
  }
}
export const FX_KINDS = ["rev", "var", "ins"];
export const FX_KIND_NAMES = ["Reverb", "Variation", "Insertion"];
// The parameter list for one effect block given the performance's current effect type.
export function fxParams(perf, kind) {
  const K = FXK[kind], type = perf.get(K.typeId), version = FXT.FX_VERSIONS[kind][type];
  if (version < 0) return [];
  const out = [];
  for (let i = 0; i < K.names.length; i++) {
    const name = K.names[i][version];
    if (!name || name === K.stop) break;
    const ptype = K.types[version][i], lsb = K.lsb[i][version];
    const msb = MSB_FIXED[kind] ?? K.msb[i][version];
    const sc = fxScale(ptype), min0 = sysexMin(kind, version, ptype);
    const lo = sc.list ? 0 : sc.min, hi = sc.list ? sc.list.length - 1 : sc.max;
    out.push({
      id: `${K.key}P${i + 1}`, label: name, kind, index: i, off: msb * 128 + lsb,
      wide: kind !== 0 || lsb <= 0x60, min: lo, max: hi, list: sc.list, fmt: sc.fmt, center: sc.center,
      enc: v => v + min0, dec: r => r - min0, group: FX_KIND_NAMES[kind], init: (K.init[type] || [])[i],
    });
  }
  return out;
}
// Controller destinations: 14 that depend on the insertion effect, then a fixed list
export function ctlDestList(perf) {
  const version = FXT.FX_VERSIONS[2][perf.get("insType")] + 1, out = ["Off"];
  for (let i = 0; i < 14; i++) out.push(FXT.ctrlDestNameTable[i][version] || `Ins ${i + 1} —`);
  return out.concat(FXX.CONTROL_DESTINATIONS);
}

// ---------------------------------------------------------------- parts (52 bytes each, from offset 192)
const c64 = { center: 64 };
export const PART = [
  g("partBank", "Voice Bank", 0x01, 0, 12, { group: "Voice", list: FXX.VOICE_BANKS }),
  g("partProgram", "Voice Number", 0x02, 0, 127, { group: "Voice", oneBased: true }),
  g("partRcvCh", "Receive Ch", 0x04, 0, 17, { group: "MIDI", list: [...Array(16)].map((_, i) => "A" + (i + 1)).concat(["Pfm", "Off"]), enc: v => (v === 17 ? 0x7F : v), dec: r => (r === 0x7F ? 17 : Math.min(r, 16)) }),
  g("partRcvChMax", "Receive Ch Max", 0x03, 0, 16, { group: "MIDI", list: [...Array(16)].map((_, i) => "A" + (i + 1)).concat(["Off"]), enc: v => (v === 16 ? 0x7F : v), dec: r => (r === 0x7F ? 16 : Math.min(r, 15)) }),
  g("partVolume", "Volume", 0x0B, 0, 127, { group: "Mix" }),
  g("partPan", "Pan", 0x0E, 0, 127, { group: "Mix", fmt: v => (v === 0 ? "rnd" : v === 64 ? "C" : v < 64 ? "L" + (64 - v) : "R" + (v - 64)) }),
  g("partDry", "Dry Level", 0x11, 0, 127, { group: "Mix" }),
  g("partRevSend", "Reverb Send", 0x13, 0, 127, { group: "Mix" }),
  g("partVarSend", "Variation Send", 0x12, 0, 127, { group: "Mix" }),
  g("partInsSw", "Insertion", 0x14, 0, 1, { group: "Mix", list: OFF_ON, hint: "Route this part through the insertion effect." }),
  g("partNoteShift", "Note Shift", 0x08, 0, 48, { group: "Pitch", center: 24 }),
  g("partDetune", "Detune", 0x09, 0, 127, { group: "Pitch", ...c64 }),
  g("partPbHigh", "Bend Up", 0x26, 16, 88, { group: "Pitch", center: 64 }),
  g("partPbLow", "Bend Down", 0x27, 16, 88, { group: "Pitch", center: 64 }),
  g("partMono", "Mono/Poly", 0x05, 0, 1, { group: "Play", list: ["Mono", "Poly"] }),
  g("partPriority", "Mono Priority", 0x06, 0, 3, { group: "Play", list: ["Last", "Top", "Bottom", "First"] }),
  g("partPortaSw", "Portamento", 0x24, 0, 1, { group: "Play", shift: 0, bits: 1, list: OFF_ON }),
  g("partPortaMode", "Porta Mode", 0x24, 0, 1, { group: "Play", shift: 1, bits: 1, list: ["Fingered", "Full Time"] }),
  g("partPortaTime", "Porta Time", 0x25, 0, 127, { group: "Play" }),
  g("partNoteReserve", "Note Reserve", 0x00, 0, 32, { group: "Play" }),
  g("partNoteLow", "Note Low", 0x0F, 0, 127, { group: "Range", fmt: noteName }),
  g("partNoteHigh", "Note High", 0x10, 0, 127, { group: "Range", fmt: noteName }),
  g("partVelLow", "Vel Low", 0x2A, 1, 127, { group: "Range" }),
  g("partVelHigh", "Vel High", 0x2B, 1, 127, { group: "Range" }),
  g("partVelDepth", "Vel Sens Depth", 0x0C, 0, 127, { group: "Range" }),
  g("partVelOffset", "Vel Sens Offset", 0x0D, 0, 127, { group: "Range" }),
  g("partFilterSw", "Filter", 0x07, 0, 1, { group: "Tone", list: OFF_ON, hint: "Must be on for the voice's filter to do anything." }),
  g("partCutoff", "Cutoff", 0x18, 0, 127, { group: "Tone", ...c64 }),
  g("partReso", "Resonance", 0x19, 0, 127, { group: "Tone", ...c64 }),
  g("partFegDepth", "Filter EG Depth", 0x1F, 0, 127, { group: "Tone", ...c64 }),
  g("partAttack", "Attack", 0x1A, 0, 127, { group: "Tone", ...c64, hint: "Offsets all envelope attacks of this part (like the ATTACK knob)." }),
  g("partDecay", "Decay", 0x1B, 0, 127, { group: "Tone", ...c64 }),
  g("partRelease", "Release", 0x1C, 0, 127, { group: "Tone", ...c64, hint: "Offsets all envelope releases of this part (like the RELEASE knob)." }),
  g("partFormant", "Formant", 0x1D, 0, 127, { group: "Tone", ...c64, hint: "Offset for the voice's Formant knob routing (like the FORMANT knob)." }),
  g("partFm", "FM", 0x1E, 0, 127, { group: "Tone", ...c64, hint: "Offset for the voice's FM knob routing (like the FM knob)." }),
  g("partVnBalance", "V/N Balance", 0x0A, 0, 127, { group: "Tone", ...c64, hint: "Balance between voiced (tone) and unvoiced (noise) operators." }),
  g("partLfo1Rate", "LFO1 Rate", 0x15, 0, 127, { group: "Mod", ...c64 }),
  g("partLfo1Pitch", "LFO1 Pitch", 0x16, 0, 127, { group: "Mod", ...c64 }),
  g("partLfo1Delay", "LFO1 Delay", 0x17, 0, 127, { group: "Mod", ...c64 }),
  g("partLfo2Rate", "LFO2 Rate", 0x2E, 0, 127, { group: "Mod", ...c64 }),
  g("partLfo2Depth", "LFO2 Depth", 0x2F, 0, 127, { group: "Mod", ...c64 }),
  g("partPegInit", "PEG Init Level", 0x20, 0, 127, { group: "Mod", ...c64 }),
  g("partPegAttack", "PEG Attack", 0x21, 0, 127, { group: "Mod", ...c64 }),
  g("partPegRelLvl", "PEG Release Level", 0x22, 0, 127, { group: "Mod", ...c64 }),
  g("partPegRelTime", "PEG Release Time", 0x23, 0, 127, { group: "Mod", ...c64 }),
  g("partPanScaling", "Pan Scaling", 0x28, 0, 100, { group: "Mix" }),
  g("partPanLfo", "Pan LFO", 0x29, 0, 99, { group: "Mix" }),
  g("partExprLow", "Expression Low", 0x2C, 0, 127, { group: "MIDI" }),
  g("partSustainRcv", "Sustain Rcv", 0x2D, 0, 1, { group: "MIDI", list: OFF_ON }),
];

// ---------------------------------------------------------------- system (76 bytes)
export const SYSTEM = [
  g("sysTune", "Master Tune", 0x00, 0, 127, { group: "Master", center: 64, hint: "Fine-tunes the whole FS1R." }),
  g("sysNoteShift", "Master Note Shift", 0x06, 0, 127, { group: "Master", center: 64 }),
  g("sysVelCurve", "Velocity Curve", 0x0E, 0, 4, { group: "Master", list: ["Thru", "Soft 1", "Soft 2", "Wide", "Hard"] }),
  g("sysBcCurve", "Breath Curve", 0x0D, 0, 3, { group: "Master", list: ["Thru", "1", "2", "3"] }),
  g("sysPerfCh", "Performance Ch", 0x09, 0, 17, { group: "MIDI", list: [...Array(16)].map((_, i) => String(i + 1)).concat(["All", "Off"]), enc: v => (v === 17 ? 0x7F : v), dec: r => (r === 0x7F ? 17 : Math.min(r, 16)) }),
  g("sysPgmMode", "Program Change Mode", 0x08, 0, 1, { group: "MIDI", list: ["Performance", "Multi"] }),
  g("sysNoteRcv", "Note Receive", 0x11, 0, 2, { group: "MIDI", list: ["All", "Odd", "Even"] }),
  g("sysBankRcv", "Bank Select Rcv", 0x12, 0, 1, { group: "MIDI", list: OFF_ON }),
  g("sysPgmRcv", "Program Change Rcv", 0x13, 0, 1, { group: "MIDI", list: OFF_ON }),
  g("sysKnobRcv", "Knob Receive", 0x14, 0, 1, { group: "MIDI", list: OFF_ON }),
  g("sysKnobTx", "Knob Transmit", 0x15, 0, 1, { group: "MIDI", list: OFF_ON }),
  g("sysKnobMode", "Knob Mode", 0x0B, 0, 1, { group: "MIDI", list: ["Absolute", "Relative"] }),
  g("sysDumpInterval", "Dump Interval", 0x07, 0, 4, { group: "MIDI", list: ["50 ms", "100 ms", "150 ms", "200 ms", "300 ms"] }),
  ...["KN1", "KN2", "KN3", "KN4", "MC1", "MC2", "MC3", "MC4", "FC", "BC", "Formant", "FM"].map((n, i) =>
    g("sysCc" + n.replace(/\W/g, ""), n + " CC", 0x16 + i, 1, 95, { group: "Controller numbers", fmt: v => (v === 32 ? "—" : "CC " + v), hint: "MIDI control-change number the FS1R uses for this controller." })),
];

// ---------------------------------------------------------------- models
export const PERF_BYTES = 400, PART_BASE = 192, PART_BYTES = 52, SYS_BYTES = 76;
const fmtVal = (p, v) => {
  if (p.list) return p.list[v] ?? String(v);
  if (p.fmt) return p.fmt(v);
  if (p.oneBased) return String(v + 1);
  if (p.center !== undefined) { const d = v - p.center; return (d > 0 ? "+" + d : String(d)) + (p.unit || ""); }
  return String(v);
};
export class Performance {
  constructor(bytes) { this.d = new Uint8Array(PERF_BYTES); if (bytes) this.d.set(bytes.slice(0, PERF_BYTES)); else this.defaults(); }
  defaults() {
    this.name = "INIT PERF";
    for (const [id, v] of [["pVolume", 100], ["pPan", 64], ["pNoteShift", 24], ["eqLowGain", 0x40], ["eqMidGain", 0x40], ["eqHighGain", 0x40], ["eqLowFreq", 12], ["eqMidFreq", 28], ["eqHighFreq", 46], ["eqLowQ", 7], ["eqMidQ", 10], ["eqHighQ", 7], ["revPan", 64], ["varPan", 64], ["insPan", 64], ["revReturn", 64], ["varReturn", 64], ["insLevel", 100], ["fseqSpeed", 905], ["fseqPlayMode", 1]]) this.set(id, 0, v);
    for (let c = 1; c <= 8; c++) this.set(`ctl${c}Depth`, 0, 64);
    const PART_DEFAULTS = { partVolume: 100, partNoteHigh: 127, partVelHigh: 127, partVelLow: 1, partPbHigh: 66, partPbLow: 62, partMono: 1, partPan: 64, partDry: 127, partRevSend: 40, partVelDepth: 64, partVelOffset: 64, partNoteReserve: 0 };
    for (let p = 0; p < 4; p++) for (const q of PART) {
      const v = q.id === "partRcvCh" ? p : q.id === "partBank" ? (p === 0 ? 1 : 0) : PART_DEFAULTS[q.id] ?? q.center ?? q.min;
      this.set(q.id, p, v);
    }
  }
  get name() { return String.fromCharCode(...this.d.slice(0, 12)).replace(/\s+$/, ""); }
  set name(s) { s = (s || "").replace(/[^\x20-\x7e]/g, "?").padEnd(12, " ").slice(0, 12); for (let i = 0; i < 12; i++) this.d[i] = s.charCodeAt(i); }
  param(id) {
    if (PERF_INDEX[id]) return PERF_INDEX[id];
    const kind = FX_KINDS.indexOf(String(id).slice(0, 3));
    return kind < 0 ? undefined : fxParams(this, kind).find(p => p.id === id);
  }
  base(p, part) { return p.scope === "part" ? PART_BASE + part * PART_BYTES : 0; }
  get(id, part = 0) { const p = this.param(id); return rawGet(this.d, this.base(p, part), p); }
  // returns {hh, mm, ll, value} for a parameter change, or null if unchanged
  set(id, part, v) {
    const p = this.param(id); if (!p) throw new Error("Unknown performance parameter " + id);
    const sent = rawSet(this.d, this.base(p, part), p, v); if (sent == null) return null;
    if (p.scope === "part") return { hh: 0x30 + part, mm: 0, ll: p.off, value: sent };
    return { hh: 0x10, mm: p.off >> 7, ll: p.off & 127, value: sent };
  }
  // set a value and always return its parameter change, even when the stored value was already right
  // (for settings the FS1R must have, whatever the editor's copy says)
  force(id, part, v) {
    const p = this.param(id), other = v > (p.min ?? 0) ? v - 1 : v + 1;
    this.set(id, part, other); return this.set(id, part, v);
  }
  show(id, part = 0) { const p = this.param(id); return fmtVal(p, this.get(id, part)); }
  // Changing an effect type resets its parameters to that effect's defaults, like the hardware
  applyFxDefaults(kind) { const out = []; for (const p of fxParams(this, kind)) if (p.init !== undefined) { const c = this.set(p.id, 0, p.init); if (c) out.push(c); } return out; }
  toBulk(dev) { return bulk(dev, 0x10, 0, 0, this.d); }
}
export class SystemSettings {
  constructor(bytes) { this.d = new Uint8Array(SYS_BYTES); if (bytes) this.d.set(bytes.slice(0, SYS_BYTES)); }
  get(id) { return rawGet(this.d, 0, SYS_INDEX[id]); }
  set(id, _, v) { const p = SYS_INDEX[id]; const s = rawSet(this.d, 0, p, v); return s == null ? null : { hh: 0x00, mm: 0, ll: p.off, value: s }; }
  show(id) { const p = SYS_INDEX[id]; return fmtVal(p, this.get(id)); }
}
function bulk(dev, h, m, l, data) {
  const head = [(data.length >> 7) & 127, data.length & 127, h, m, l];
  let sum = head.reduce((a, b) => a + b, 0); for (const b of data) sum += b;
  return [0xF0, 0x43, dev & 15, 0x5E, ...head, ...data, (128 - (sum & 127)) & 127, 0xF7];
}
export const PERF_INDEX = {}, SYS_INDEX = {};
for (const p of PERF_COMMON) PERF_INDEX[p.id] = { ...p, scope: "perf" };
for (const p of PERF_FX) PERF_INDEX[p.id] = { ...p, scope: "perf" };
for (const p of PART) PERF_INDEX[p.id] = { ...p, scope: "part" };
for (const p of SYSTEM) SYS_INDEX[p.id] = { ...p, scope: "sys" };
export { fmtVal, noteName };
