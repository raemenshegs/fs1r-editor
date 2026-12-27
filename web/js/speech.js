// Phonemes -> FS1R formant-sequence keyframes.
//
// Input is ARPAbet (as in the CMU Pronouncing Dictionary), with stress digits on vowels and "_" for a
// pause, e.g. "P AY1 P ER0 _ L AY1 L AH0". Output is a list of keyframes { at: ms, f0: Hz,
// v: [[Hz, level] x4], u: [[Hz, level] x4] } (levels 0-127, 127 = loudest) that tools/fseq-word.mjs
// turns into Fseq frames by interpolation. Formant values are adult-male averages (Peterson & Barney,
// Hillenbrand); consonants follow the usual acoustic-phonetics cues: stop closure + short burst whose
// spectrum depends on place (labial low and weak, alveolar high, velar mid), aspiration shaped like the
// next vowel, and formant transitions toward a place "locus" at each consonant-vowel boundary.

const V4 = 3400; // default F4
const VOWELS = {
  AA: [730, 1090, 2440], AE: [660, 1720, 2410], AH: [640, 1190, 2390], AO: [570, 840, 2410],
  EH: [530, 1840, 2480], ER: [490, 1350, 1690], IH: [390, 1990, 2550], IY: [270, 2290, 3010],
  UH: [440, 1020, 2240], UW: [300, 870, 2240],
  AX: [560, 1250, 2450], // unstressed "uh" (schwa): a high F2 (~1500) drifts toward "ih", so keep it low
};
const DIPH = { AY: ["AA", "IH"], EY: ["EH", "IY"], OW: ["AO", "UH"], AW: ["AA", "UH"], OY: ["AO", "IY"] };
// stops: place, voiced, burst spectrum (unvoiced formants), F2 locus
const STOPS = {
  P: { place: "lab", voiced: false }, B: { place: "lab", voiced: true },
  T: { place: "alv", voiced: false }, D: { place: "alv", voiced: true },
  K: { place: "vel", voiced: false }, G: { place: "vel", voiced: true },
};
const BURST = {
  lab: [[450, 62], [950, 58], [1800, 40], [3000, 26]],     // soft, low, diffuse: a "p" is a gentle pop
  alv: [[2600, 52], [3800, 74], [4800, 80], [6200, 70]],   // high, sharp
  vel: [[1500, 60], [2100, 80], [2900, 66], [4000, 46]],   // compact mid peak
};
const LOCUS = { lab: 0.72, alv: 1800, vel: 2100 }; // labial: F2 dips; alveolar/velar: F2 heads to a fixed locus
const FRIC = {
  S: { u: [[4200, 70], [5400, 92], [6800, 98], [8200, 86]], voiced: false },
  Z: { u: [[4200, 58], [5400, 80], [6800, 86], [8200, 74]], voiced: true },
  SH: { u: [[1900, 60], [2600, 92], [3600, 96], [5000, 80]], voiced: false },
  ZH: { u: [[1900, 50], [2600, 80], [3600, 84], [5000, 70]], voiced: true },
  F: { u: [[1500, 46], [3000, 52], [5000, 56], [7500, 58]], voiced: false },
  V: { u: [[1500, 36], [3000, 42], [5000, 46], [7500, 48]], voiced: true },
  TH: { u: [[1400, 44], [2800, 50], [4500, 54], [7000, 56]], voiced: false },
  DH: { u: [[1400, 34], [2800, 40], [4500, 44], [7000, 46]], voiced: true },
  HH: { u: null, voiced: false }, // shaped like the next vowel
};
const NASAL = { M: [250, 1000, 2400], N: [250, 1500, 2600], NG: [250, 2000, 2700] };
const LIQUID = { L: [360, 1150, 2800], R: [420, 1150, 1650], W: [300, 700, 2300], Y: [270, 2200, 3000] };
const VLEV = [124, 114, 100, 84];

const isVowel = p => !!(VOWELS[p.base] || DIPH[p.base]);
const z4 = f => f.map(x => [x, 0]);

export function parse(text) {
  return String(text).trim().toUpperCase().split(/[\s,]+/).filter(Boolean).map((t, src) => {
    if (t === "_" || t === "|" || t === ".") return { base: "_", src, label: "_" };
    const m = t.match(/^([A-Z]+)([012])?$/); if (!m) throw new Error(`not a phoneme: ${t}`);
    let base = m[1]; if (base === "AH" && m[2] === "0") base = "AX"; // unstressed AH = schwa
    if (!(VOWELS[base] || DIPH[base] || STOPS[base] || FRIC[base] || NASAL[base] || LIQUID[base] || base === "CH" || base === "JH"))
      throw new Error(`unknown phoneme: ${t}`);
    return { base, stress: m[2] == null ? null : +m[2], src, label: t };
  }).flatMap(p => p.base === "CH" ? [{ base: "T", src: p.src, label: p.label }, { base: "SH", affricate: true, src: p.src, label: p.label }]
    : p.base === "JH" ? [{ base: "D", src: p.src, label: p.label }, { base: "ZH", affricate: true, src: p.src, label: p.label }] : [p]);
}
function vowelFormants(base, which = 0) {
  const f = VOWELS[base] || VOWELS[DIPH[base][which]];
  return [...f, V4];
}
let LVL = 1; // per-sound level multiplier while building
function voiced(f, k = 1) { return f.map((hz, i) => [hz, Math.min(127, Math.round(VLEV[i] * k * LVL))]); }

export function phonemesToKeys(text, opts = {}) { return phonemesToFseq(text, opts).keys; }

// Build keyframes and the time span of each sound.
// opts: { f0: base pitch Hz, rate: speaking-rate factor (1 = normal), depth: formant scale (<1 deeper, >1 smaller voice),
//         edits: { [sound index]: { len, stress, f: [m1..m4], lvl, pitch } } }   (index = position in the phoneme text)
export function phonemesToFseq(text, opts = {}) {
  const ph = parse(text), base = opts.f0 || 120, rate = opts.rate || 1, depth = opts.depth || 1, edits = opts.edits || {};
  for (const p of ph) { const e = edits[p.src]; if (e && e.stress != null && p.stress != null) p.stress = e.stress; }
  let LEN = 1; const D = ms => ms * LEN / rate;
  const segs = [];
  const keys = []; let t = 0;
  const lastV = { f: vowelFormants("AX") };          // formants carried through silences
  // a silent noise band keeps its last frequency, so fading noise doesn't sweep
  let lastU = [3000, 3800, 4600, 5400];
  const push = (at, v, u, f0) => { if (u) lastU = u.map(([hz]) => hz); keys.push({ at: Math.round(at), f0, v, u: u || z4(lastU) }); };
  // pitch: stressed vowels peak, unstressed lower, gentle declination, final fall
  const vowelIdx = ph.map((p, i) => isVowel(p) ? i : -1).filter(i => i >= 0);
  const lastVowel = vowelIdx[vowelIdx.length - 1];
  // last vowel of a phrase (before a pause or the end)
  const phraseFinal = i => { for (let j = i + 1; j < ph.length; j++) { if (ph[j].base === "_") return true; if (isVowel(ph[j])) return false; } return true; };
  const pitchFor = (i, pos) => {
    const p = ph[i], decl = 1 - 0.06 * (vowelIdx.indexOf(i) / Math.max(1, vowelIdx.length - 1));
    let f = p?.stress === 1 ? base * (1.04 + 0.1 * Math.sin(Math.PI * pos)) : p?.stress === 2 ? base * 1.02 : base * 0.94;
    if (phraseFinal(i)) f *= 1 - (i === lastVowel ? 0.18 : 0.1) * pos; // phrase-final fall
    return f * decl;
  };
  let f0 = base;
  push(0, z4(lastV.f), null, f0); t = D(40); push(t, z4(lastV.f), null, f0);

  const FM = [1, 1, 1, 1]; // per-sound formant multipliers while building
  const scaleF = f => f.map((hz, k) => hz * depth * FM[k]);
  for (let i = 0; i < ph.length; i++) {
    const p = ph[i], prev = ph[i - 1], next = ph[i + 1], e = edits[p.src] || {};
    LEN = e.len || 1; LVL = e.lvl ?? 1; for (let k = 0; k < 4; k++) FM[k] = e.f?.[k] || 1;
    const PM = e.pitch || 1, segStart = t, keyStart = keys.length;
    const done = () => {
      for (let k = keyStart; k < keys.length; k++) keys[k].f0 *= PM;
      const last = segs[segs.length - 1];
      if (last && last.src === p.src) last.end = t; else segs.push({ src: p.src, label: p.label, start: segStart, end: t, kind: p.base === "_" ? "pause" : isVowel(p) ? "vowel" : "cons" });
    };
    const nE = next ? edits[next.src] || {} : {};
    const nextV = next && isVowel(next) ? vowelFormants(next.base, 0).map((hz, k) => hz * depth * (nE.f?.[k] || 1)) : null;
    const wordStart = !prev || prev.base === "_";

    if (p.base === "_") {                       // pause: fade quickly, hold silence
      push(t + D(25), z4(lastV.f), null, f0); t += D(190); f0 = base; push(t, z4(lastV.f), null, f0); done(); continue;
    }
    if (isVowel(p)) {
      const diph = !!DIPH[p.base], final = phraseFinal(i);
      let d = D(diph ? 210 : p.stress === 1 ? 160 : p.stress === 2 ? 120 : 85) + (final ? D(50) : 0);
      const A = scaleF(vowelFormants(p.base, 0)), B = diph ? scaleF(vowelFormants(p.base, 1)) : A;
      const s = t, e = t + d;
      push(s + Math.min(D(40), d * 0.3), voiced(A), null, (f0 = pitchFor(i, 0.15)));
      if (diph) push(s + d * 0.35, voiced(A), null, (f0 = pitchFor(i, 0.4)));
      push(e - Math.min(D(30), d * 0.2), voiced(B, final && !next ? 0.85 : 1), null, (f0 = pitchFor(i, 0.85)));
      if (!next || next.base === "_") { push(e + D(60), z4(B), null, (f0 = pitchFor(i, 1))); t = e + D(60); }
      else t = e;
      lastV.f = B; done(); continue;
    }
    if (STOPS[p.base]) {
      const st = STOPS[p.base], loc = LOCUS[st.place];
      const toward = f => f.map((hz, k) => k === 1 ? (typeof loc === "number" && loc < 10 ? hz * loc : loc) : k === 0 ? 260 : hz);
      // closure: formants move toward the place locus as the voice stops
      const closure = wordStart ? D(35) : D(st.voiced ? 55 : 70);
      if (!wordStart) {
        push(t + D(15), voiced(toward(lastV.f), 0.35), null, f0);
        push(t + D(25), st.voiced ? [[200, 70], ...toward(lastV.f).slice(1).map(hz => [hz, 0])] : z4(toward(lastV.f)), null, f0);
      }
      t += closure;
      push(t - 1, st.voiced ? [[200, 70], ...z4(toward(nextV || lastV.f)).slice(1)] : z4(toward(nextV || lastV.f)), null, f0);
      // burst: short; labial soft and low
      const burst = BURST[st.place].map(([hz, l]) => [hz * depth, Math.min(127, Math.round(l * (wordStart ? 1 : 0.85) * LVL))]);
      const burstMs = Math.max(15, D(st.place === "lab" ? 10 : 14)); // never shorter than one Fseq frame
      push(t, z4(toward(nextV || lastV.f)), burst, f0);
      push(t + burstMs - 1, z4(toward(nextV || lastV.f)), burst, f0);
      t += burstMs;
      // aspiration (voiceless): noise shaped like the coming vowel, softer and shorter than you'd think
      const stressedNext = next && next.stress === 1;
      const asp = st.voiced ? 0 : D(stressedNext ? 32 : 14);
      const target = nextV || lastV.f;
      if (asp) {
        push(t + 2, z4(toward(target)), target.map((hz, k) => [hz, [52, 62, 58, 46][k]]), f0);
        t += asp;
      }
      // voicing onset at the locus, then the vowel's own keyframe completes the transition
      push(t, voiced(toward(target), 0.6), asp ? target.map((hz, k) => [hz, [20, 26, 24, 18][k]]) : null, f0);
      lastV.f = toward(target); done(); continue;
    }
    if (FRIC[p.base]) {
      const fr = FRIC[p.base], d = D(p.affricate ? 70 : 105);
      const shape = (fr.u || (nextV || lastV.f).map((hz, k) => [hz, [56, 66, 62, 50][k]])).map(([hz, l]) => [hz * (fr.u ? depth * FM[0] : 1), Math.min(127, Math.round(l * LVL))]);
      const vbar = fr.voiced ? [[220, 80], ...z4(lastV.f).slice(1)] : z4(lastV.f);
      push(t + D(15), vbar, shape, f0); push(t + d - D(15), vbar, shape, f0);
      t += d; push(t, vbar, null, f0); done(); continue;
    }
    if (NASAL[p.base]) {
      const f = scaleF([...NASAL[p.base], V4]), d = D(75);
      const nl = [112, 70, 64, 50].map(l => Math.min(127, Math.round(l * LVL)));
      push(t + D(12), f.map((hz, k) => [hz, nl[k]]), null, f0);
      push(t + d - D(12), f.map((hz, k) => [hz, nl[k]]), null, f0);
      t += d; lastV.f = f; done(); continue;
    }
    if (LIQUID[p.base]) {
      const f0s = [...LIQUID[p.base], V4]; if (p.base === "L" && wordStart) f0s[1] = 1300; // clear initial l
      const f = scaleF(f0s);
      const d = D(p.base === "W" || p.base === "Y" ? 60 : 75), lv = [114, 96, 82, 66];
      push(t + d * 0.35, f.map((hz, k) => [hz, Math.min(127, Math.round(lv[k] * LVL))]), null, f0);
      push(t + d * 0.7, f.map((hz, k) => [hz, Math.min(127, Math.round(lv[k] * LVL))]), null, f0);
      t += d; lastV.f = f; done(); continue;
    }
  }
  LEN = 1; LVL = 1;
  push(t + D(40), z4(lastV.f), null, f0); push(t + D(80), z4(lastV.f), null, f0);
  return { keys, segs, sounds: ph };
}

export const PHONEME_HELP = "Vowels (add 1 = stressed, 0 = unstressed): AA father, AE cat, AH cut, AO law, AW cow, AY my, EH bed, ER her, EY say, IH sit, IY see, OW go, OY boy, UH book, UW blue. Consonants: P B T D K G, F V TH DH S Z SH ZH CH JH HH, M N NG, L R W Y. Pause: _";
