// FS1R voice parameter map, built from the Yamaha FS1R Data List (MIDI Data Tables, Table 2).
// A voice is 608 bytes: 112 common bytes + 8 operators x 62 bytes (35 voiced + 27 unvoiced).
// Some bytes pack several fields; each field below says which byte, bit shift and width it uses.
//
// Field spec: [id, label, byte offset, min, max, opts]
//   opts.shift / opts.bits  -> packed sub-field (default: whole byte)
//   opts.center             -> displayed value = raw - center (signed params)
//   opts.list               -> enum labels
//   opts.group              -> UI section
//   opts.hint               -> short explanation (shown in UI and given to the AI)

export const WAVES = ["Sine", "All 1", "All 2", "Odd 1", "Odd 2", "Res 1", "Res 2", "Formant"];
export const FILTERS = ["LPF 24", "LPF 18", "LPF 12", "HPF", "BPF", "BEF"];
export const LFO_WAVES = ["Triangle", "Saw Down", "Saw Up", "Square", "Sine", "S&H"];
export const CATEGORIES = ["None", "Piano", "Chrom Perc", "Organ", "Guitar", "Bass", "Strings/Orch", "Ensemble", "Brass", "Reed", "Pipe", "Synth Lead", "Synth Pad", "Synth FX", "Ethnic", "Percussive", "Sound FX", "Drums", "Synth Comp", "Vocal", "Combination", "Material Wave", "Sequence"];
export const KS_CURVES = ["-Lin", "-Exp", "+Exp", "+Lin"];
export const CTRL_DEST = ["Off", "Out", "Freq", "Width"];
export const PITCH_EG_RANGE = ["8 oct", "2 oct", "1 oct", "1/2 oct"];
export const UV_PITCH_MODE = ["Normal", "Link FO", "Link FF"];

const f = (id, label, off, min, max, opts = {}) => ({ id, label, off, min, max, ...opts });

// ---------- Voice common (offsets 0x00..0x6F) ----------
export const COMMON = [
  f("category", "Category", 0x0E, 0, 22, { group: "Voice", list: CATEGORIES }),
  f("algorithm", "Algorithm", 0x2C, 0, 87, { group: "Voice", oneBased: true, hint: "One of 88 operator routings (1-88)." }),
  f("feedback", "Feedback", 0x3D, 0, 7, { group: "Voice", hint: "Feedback on the algorithm's feedback operator. Higher = brighter, toward saw/noise." }),
  f("noteShift", "Note Shift", 0x1E, 0, 48, { group: "Voice", center: 24 }),

  f("lfo1Wave", "LFO1 Wave", 0x10, 0, 5, { group: "LFO", list: LFO_WAVES }),
  f("lfo1Speed", "LFO1 Speed", 0x11, 0, 99, { group: "LFO" }),
  f("lfo1Delay", "LFO1 Delay", 0x12, 0, 99, { group: "LFO" }),
  f("lfo1Sync", "LFO1 Key Sync", 0x13, 0, 1, { group: "LFO", list: ["Off", "On"] }),
  f("lfo1Pmd", "LFO1 Pitch Depth", 0x15, 0, 99, { group: "LFO", hint: "Vibrato depth." }),
  f("lfo1Amd", "LFO1 Amp Depth", 0x16, 0, 99, { group: "LFO", hint: "Tremolo depth (per-op Amp Mod Sens decides which ops)." }),
  f("lfo1Fmd", "LFO1 Freq Depth", 0x17, 0, 99, { group: "LFO", hint: "Modulates formant/operator frequency (per-op Freq Mod Sens)." }),
  f("lfo2Wave", "LFO2 Wave", 0x18, 0, 5, { group: "LFO", list: LFO_WAVES }),
  f("lfo2Speed", "LFO2 Speed", 0x19, 0, 99, { group: "LFO" }),
  f("lfo2Phase", "LFO2 Phase", 0x1C, 0, 3, { group: "LFO", list: ["0", "90", "180", "270"] }),
  f("lfo2Sync", "LFO2 Key Sync", 0x1D, 0, 1, { group: "LFO", list: ["Off", "On"] }),

  f("pegL0", "Pitch EG L0", 0x1F, 0, 100, { group: "Pitch EG", center: 50 }),
  f("pegL1", "Pitch EG L1", 0x20, 0, 100, { group: "Pitch EG", center: 50 }),
  f("pegL2", "Pitch EG L2", 0x21, 0, 100, { group: "Pitch EG", center: 50 }),
  f("pegL3", "Pitch EG L3", 0x3E, 0, 100, { group: "Pitch EG", center: 50 }),
  f("pegL4", "Pitch EG L4", 0x22, 0, 100, { group: "Pitch EG", center: 50 }),
  f("pegT1", "Pitch EG T1", 0x23, 0, 99, { group: "Pitch EG" }),
  f("pegT2", "Pitch EG T2", 0x24, 0, 99, { group: "Pitch EG" }),
  f("pegT3", "Pitch EG T3", 0x25, 0, 99, { group: "Pitch EG" }),
  f("pegT4", "Pitch EG T4", 0x26, 0, 99, { group: "Pitch EG" }),
  f("pegVel", "Pitch EG Vel Sens", 0x27, 0, 7, { group: "Pitch EG" }),
  f("pegRange", "Pitch EG Range", 0x3B, 0, 3, { group: "Pitch EG", list: PITCH_EG_RANGE }),
  f("pegTimeScale", "Pitch EG Time Scale", 0x3C, 0, 7, { group: "Pitch EG" }),

  f("filterType", "Filter Type", 0x54, 0, 5, { group: "Filter", list: FILTERS }),
  f("filterRes", "Resonance", 0x55, 0, 116, { group: "Filter", center: 16 }),
  f("filterResVel", "Res Vel Sens", 0x56, 0, 14, { group: "Filter", center: 7 }),
  f("filterCutoff", "Cutoff", 0x57, 0, 127, { group: "Filter" }),
  f("filterEgVel", "EG Depth Vel Sens", 0x58, 0, 14, { group: "Filter", center: 7 }),
  f("filterLfo1", "Cutoff LFO1 Depth", 0x59, 0, 99, { group: "Filter" }),
  f("filterLfo2", "Cutoff LFO2 Depth", 0x5A, 0, 99, { group: "Filter" }),
  f("filterKsDepth", "Cutoff Key Scale", 0x5B, 0, 127, { group: "Filter", center: 64 }),
  f("filterKsPoint", "Key Scale Point", 0x5C, 0, 127, { group: "Filter" }),
  f("filterGain", "Input Gain", 0x5D, 0, 24, { group: "Filter", center: 12 }),
  f("fegDepth", "Filter EG Depth", 0x64, 0, 127, { group: "Filter EG", center: 64 }),
  f("fegL1", "Filter EG L1", 0x66, 0, 100, { group: "Filter EG", center: 50 }),
  f("fegL2", "Filter EG L2", 0x67, 0, 100, { group: "Filter EG", center: 50 }),
  f("fegL3", "Filter EG L3", 0x68, 0, 100, { group: "Filter EG", center: 50 }),
  f("fegL4", "Filter EG L4", 0x65, 0, 100, { group: "Filter EG", center: 50 }),
  f("fegT1", "Filter EG T1", 0x69, 0, 99, { group: "Filter EG" }),
  f("fegT2", "Filter EG T2", 0x6A, 0, 99, { group: "Filter EG" }),
  f("fegT3", "Filter EG T3", 0x6B, 0, 99, { group: "Filter EG" }),
  f("fegT4", "Filter EG T4", 0x6C, 0, 99, { group: "Filter EG" }),
  f("fegAtkVel", "EG Attack Vel", 0x6E, 0, 7, { group: "Filter EG", shift: 3, bits: 3 }),
  f("fegTimeScale", "EG Time Scale", 0x6E, 0, 7, { group: "Filter EG", shift: 0, bits: 3 }),
];

// Carrier level correction, op 1..8 (0x2D..0x34)
for (let i = 0; i < 8; i++) COMMON.push(f(`carrierCorr${i + 1}`, `Op${i + 1} Carrier Level Corr`, 0x2D + i, 0, 15, { group: "Levels" }));

// Fseq switches (which ops follow the formant sequence)
for (let i = 0; i < 7; i++) {
  COMMON.push(f(`fseqV${i + 1}`, `Fseq Voiced Op${i + 1}`, 0x29, 0, 1, { group: "Fseq", shift: i, bits: 1, list: ["Off", "On"] }));
  COMMON.push(f(`fseqU${i + 1}`, `Fseq Unvoiced Op${i + 1}`, 0x2B, 0, 1, { group: "Fseq", shift: i, bits: 1, list: ["Off", "On"] }));
}
COMMON.push(f("fseqV8", "Fseq Voiced Op8", 0x28, 0, 1, { group: "Fseq", list: ["Off", "On"] }));
COMMON.push(f("fseqU8", "Fseq Unvoiced Op8", 0x2A, 0, 1, { group: "Fseq", list: ["Off", "On"] }));

// Formant / FM control destinations (the FS1R's FORMANT and FM knobs), 5 each
for (const [base, depthBase, name] of [[0x40, 0x45, "Formant"], [0x4A, 0x4F, "FM"]]) {
  for (let i = 0; i < 5; i++) {
    const g = `${name} Knob`;
    const k = name.toLowerCase();
    COMMON.push(f(`${k}Ctl${i + 1}Dest`, `${name} Ctl${i + 1} Dest`, base + i, 0, 3, { group: g, shift: 4, bits: 2, list: CTRL_DEST }));
    COMMON.push(f(`${k}Ctl${i + 1}Uv`, `${name} Ctl${i + 1} V/N`, base + i, 0, 1, { group: g, shift: 3, bits: 1, list: ["Voiced", "Unvoiced"] }));
    COMMON.push(f(`${k}Ctl${i + 1}Op`, `${name} Ctl${i + 1} Op`, base + i, 0, 7, { group: g, shift: 0, bits: 3, oneBased: true }));
    COMMON.push(f(`${k}Ctl${i + 1}Depth`, `${name} Ctl${i + 1} Depth`, depthBase + i, 0, 127, { group: g, center: 64 }));
  }
}

// ---------- Per-operator: voiced (0x00..0x22) ----------
export const VOICED = [
  f("vKeySync", "Osc Key Sync", 0x00, 0, 1, { shift: 6, bits: 1, list: ["Off", "On"] }),
  f("vTranspose", "Transpose", 0x00, 0, 48, { shift: 0, bits: 6, center: 24 }),
  f("vCoarse", "Coarse", 0x01, 0, 31, { hint: "Ratio mode: 0=0.5, 1..31 = harmonic number. Fixed mode: 1..21 octave steps." }),
  f("vFine", "Fine", 0x02, 0, 127, { hint: "Ratio = coarse x (1 + fine/100); coarse 0: 0.5 + fine x 0.005." }),
  f("vNoteScale", "Freq Note Scaling", 0x03, 0, 99, { hint: "How much the frequency tracks the keyboard (99 = normal; used mostly with Fixed/formant)." }),
  f("vBwBias", "BW Bias Sense", 0x04, 0, 14, { shift: 3, bits: 4, center: 7 }),
  f("vForm", "Spectral Form", 0x04, 0, 7, { shift: 0, bits: 3, list: WAVES, hint: "Sine = classic FM. All1/All2 = all harmonics (wide/narrow band). Odd1/Odd2 = odd harmonics. Res1/Res2 = resonant peak (wide/narrow). Formant = a band of harmonics of the played note centred on this operator's frequency (use Fixed mode for a fixed body/vowel resonance)." }),
  f("vMode", "Osc Mode", 0x05, 0, 1, { shift: 6, bits: 1, list: ["Ratio", "Fixed"] }),
  f("vSkirt", "Spectral Skirt", 0x05, 0, 7, { shift: 3, bits: 3, hint: "Widens the base of the spectrum for non-sine forms." }),
  f("vFseqTrack", "Fseq Track", 0x05, 0, 7, { shift: 0, bits: 3, oneBased: true }),
  f("vBandRatio", "Bandwidth / Resonance", 0x06, 0, 99, { hint: "Formant form: width of the formant band. Res1/Res2: which harmonic the resonance peak sits on (value+1)." }),
  f("vDetune", "Detune", 0x07, 0, 30, { center: 15 }),
  f("vFegInit", "Freq EG Initial", 0x08, 0, 100, { center: 50 }),
  f("vFegAtkVal", "Freq EG Attack Val", 0x09, 0, 100, { center: 50 }),
  f("vFegAtkTime", "Freq EG Attack Time", 0x0A, 0, 99),
  f("vFegDecTime", "Freq EG Decay Time", 0x0B, 0, 99),
  f("vL1", "EG L1", 0x0C, 0, 99), f("vL2", "EG L2", 0x0D, 0, 99), f("vL3", "EG L3", 0x0E, 0, 99), f("vL4", "EG L4", 0x0F, 0, 99),
  f("vT1", "EG T1", 0x10, 0, 99), f("vT2", "EG T2", 0x11, 0, 99), f("vT3", "EG T3", 0x12, 0, 99), f("vT4", "EG T4", 0x13, 0, 99),
  f("vHold", "EG Hold", 0x14, 0, 99),
  f("vTimeScale", "EG Time Scaling", 0x15, 0, 7, { hint: "Higher = envelopes run faster on higher notes." }),
  f("vLevel", "Output Level", 0x16, 0, 99, { hint: "For a carrier: loudness. For a modulator: modulation index (brightness)." }),
  f("vBreak", "Level Scale Break Point", 0x17, 0, 99),
  f("vLDepth", "Level Scale L Depth", 0x18, 0, 99),
  f("vRDepth", "Level Scale R Depth", 0x19, 0, 99),
  f("vLCurve", "Level Scale L Curve", 0x1A, 0, 3, { list: KS_CURVES }),
  f("vRCurve", "Level Scale R Curve", 0x1B, 0, 3, { list: KS_CURVES }),
  f("vFreqBias", "Freq Bias Sense", 0x1F, 0, 14, { shift: 3, bits: 4, center: 7 }),
  f("vPms", "Pitch Mod Sens", 0x1F, 0, 7, { shift: 0, bits: 3 }),
  f("vFms", "Freq Mod Sens", 0x20, 0, 7, { shift: 4, bits: 3 }),
  f("vFreqVel", "Freq Vel Sens", 0x20, 0, 14, { shift: 0, bits: 4, center: 7 }),
  f("vAms", "Amp Mod Sens", 0x21, 0, 7, { shift: 4, bits: 3 }),
  f("vVel", "Amp Vel Sens", 0x21, 0, 14, { shift: 0, bits: 4, center: 7, hint: "Velocity -> level. On modulators this makes harder playing brighter." }),
  f("vEgBias", "EG Bias Sens", 0x22, 0, 14, { center: 7 }),
];

// ---------- Per-operator: unvoiced / noise formant (0x23..0x3D) ----------
export const UNVOICED = [
  f("uTranspose", "Transpose", 0x23, 0, 48, { center: 24 }),
  f("uMode", "Pitch Mode", 0x24, 0, 2, { shift: 5, bits: 2, list: UV_PITCH_MODE }),
  f("uCoarse", "Coarse", 0x24, 0, 21, { shift: 0, bits: 5 }),
  f("uFine", "Fine", 0x25, 0, 127),
  f("uNoteScale", "Note Scaling", 0x26, 0, 99),
  f("uBw", "Bandwidth", 0x27, 0, 99, { hint: "Width of the noise formant band." }),
  f("uBwBias", "BW Bias Sense", 0x28, 0, 14, { center: 7 }),
  f("uRes", "Resonance", 0x29, 0, 7, { shift: 3, bits: 3 }),
  f("uSkirt", "Skirt", 0x29, 0, 7, { shift: 0, bits: 3 }),
  f("uFegInit", "Freq EG Initial", 0x2A, 0, 100, { center: 50 }),
  f("uFegAtkVal", "Freq EG Attack Val", 0x2B, 0, 100, { center: 50 }),
  f("uFegAtkTime", "Freq EG Attack Time", 0x2C, 0, 99),
  f("uFegDecTime", "Freq EG Decay Time", 0x2D, 0, 99),
  f("uLevel", "Output Level", 0x2E, 0, 99, { hint: "Noise-formant level. Unvoiced ops never modulate; they always go to the output." }),
  f("uLevelKs", "Level Key Scaling", 0x2F, 0, 14, { center: 7 }),
  f("uL1", "EG L1", 0x30, 0, 99), f("uL2", "EG L2", 0x31, 0, 99), f("uL3", "EG L3", 0x32, 0, 99), f("uL4", "EG L4", 0x33, 0, 99),
  f("uT1", "EG T1", 0x34, 0, 99), f("uT2", "EG T2", 0x35, 0, 99), f("uT3", "EG T3", 0x36, 0, 99), f("uT4", "EG T4", 0x37, 0, 99),
  f("uHold", "EG Hold", 0x38, 0, 99),
  f("uTimeScale", "EG Time Scaling", 0x39, 0, 7),
  f("uFreqBias", "Freq Bias Sense", 0x3A, 0, 14, { center: 7 }),
  f("uFms", "Freq Mod Sens", 0x3B, 0, 7, { shift: 4, bits: 3 }),
  f("uFreqVel", "Freq Vel Sens", 0x3B, 0, 14, { shift: 0, bits: 4, center: 7 }),
  f("uAms", "Amp Mod Sens", 0x3C, 0, 7, { shift: 4, bits: 3 }),
  f("uVel", "Amp Vel Sens", 0x3C, 0, 14, { shift: 0, bits: 4, center: 7 }),
  f("uEgBias", "EG Bias Sens", 0x3D, 0, 14, { center: 7 }),
];

export const COMMON_BYTES = 112;
export const OP_BYTES = 62;
export const VOICE_BYTES = COMMON_BYTES + 8 * OP_BYTES; // 608

export const byId = {};
for (const p of COMMON) byId[p.id] = { ...p, scope: "common" };
for (const p of VOICED) byId[p.id] = { ...p, scope: "op" };
for (const p of UNVOICED) byId[p.id] = { ...p, scope: "op" };

// Read / write a field within a byte
export function getField(byte, p) {
  if (p.bits === undefined) return byte;
  return (byte >> p.shift) & ((1 << p.bits) - 1);
}
export function setField(byte, p, v) {
  v = Math.max(p.min, Math.min(p.max, Math.round(v)));
  if (p.bits === undefined) return v;
  const mask = ((1 << p.bits) - 1) << p.shift;
  return (byte & ~mask) | ((v << p.shift) & mask);
}
export function display(p, raw) {
  if (p.list) return p.list[raw] ?? raw;
  if (p.oneBased) return String(raw + 1);
  if (p.center !== undefined) { const d = raw - p.center; return d > 0 ? "+" + d : String(d); }
  return String(raw);
}

// "User/AI" value (what the UI shows, as a number or enum label) -> raw stored value
export function toRaw(p, v) {
  if (p.list && typeof v === "string") {
    const i = p.list.findIndex(x => x.toLowerCase().replace(/\s/g, "") === v.toLowerCase().replace(/\s/g, ""));
    if (i < 0) throw new Error(`${p.id}: "${v}" is not one of ${p.list.join(", ")}`);
    return i;
  }
  v = Number(v);
  if (!Number.isFinite(v)) throw new Error(`${p.id}: value must be a number`);
  if (p.oneBased) v -= 1;
  if (p.center !== undefined) v += p.center;
  return Math.max(p.min, Math.min(p.max, Math.round(v)));
}
export function fromRaw(p, raw) {
  if (p.list) return p.list[raw];
  if (p.oneBased) return raw + 1;
  if (p.center !== undefined) return raw - p.center;
  return raw;
}
export function rangeText(p) {
  if (p.list) return p.list.join("|");
  const lo = fromRaw(p, p.min), hi = fromRaw(p, p.max);
  return `${lo}..${hi}`;
}
