// Build a spoken-word formant sequence (Fseq) for the FS1R from phoneme keyframes, plus a performance
// that plays it through one of Yamaha's FseqBase voices (preset bank B 115-128).
//
//   node tools/fseq-word.mjs words/piper.json out/
//
// Fseq format (FS1R data list Table 3, encodings from Edisyn's YamahaFS1RFseq, Apache-2.0):
//   32-byte header + 50 bytes per frame (128/256/384/512 frames)
//   frame: pitch hi,lo | voiced freq hi x8 | voiced freq lo x8 | voiced level x8
//          | unvoiced freq hi x8 | unvoiced freq lo x8 | unvoiced level x8
//   Level bytes are inverted for voiced AND unvoiced: 127 = silent, low = loud (as Edisyn writes them;
//   confirmed by fs1r-wav2syx's hardware-tested FseqTestPerformance.syx, where the sounding track is 2-9).
//   Loop points matter: loop start/end 0/0 (in the Fseq header and the performance) makes the FS1R play
//   frame 0 only and hold it, which is what fooled the first level tests. Here the loop sits on the
//   word's last (silent) frames, so it plays once and then stays quiet while the key is held.
//   freq/pitch value = 738.662 * ln(181752 * Hz), 14 bits
// Frame time at 100% speed is about 27.75 ms (measured on hardware by the fs1r-wav2syx project).
import fs from "fs";
import path from "path";

const dir = new URL("../web/js/", import.meta.url).pathname;
let src = 'const KNOWLEDGE="";\n';
for (const f of ["freqtable.js", "algorithms.js", "initvoice.js", "fxtables.js", "params.js", "perf.js", "voice.js"]) src += fs.readFileSync(dir + f, "utf8").replace(/^export\s+/gm, "") + "\n";
src += "return { Performance };";
const { Performance } = new Function(src)();

const FRAME_MS_100 = 27.75;
const hzToInt = hz => Math.max(0, Math.min(16383, Math.round(738.662 * Math.log(181752 * hz))));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const lerpLog = (a, b, t) => Math.exp(lerp(Math.log(a), Math.log(b), t)); // formants glide in log frequency

// A keyframe: { at: ms, f0, v: [[hz, level] x up to 8], u: [[hz, level] x up to 8] } (levels 0-127)
// Frames between keyframes are interpolated.
function render(word) {
  const speed = word.speed || 100, frameMs = FRAME_MS_100 * 100 / speed;
  const keys = word.keys.slice().sort((a, b) => a.at - b.at);
  const lastMs = keys[keys.length - 1].at, nFrames = Math.ceil(lastMs / frameMs) + 1;
  const format = nFrames <= 128 ? 0 : nFrames <= 256 ? 1 : nFrames <= 384 ? 2 : 3, total = (format + 1) * 128;
  if (nFrames > 512) throw new Error("word too long for 512 frames at this speed");
  const pad = (list, n, fill) => Array.from({ length: n }, (_, i) => list?.[i] ?? fill(i));
  const norm = k => ({ ...k, v: pad(k.v, 8, i => [4500 + 600 * i, 0]), u: pad(k.u, 8, i => [3000 + 800 * i, 0]) });
  const K = keys.map(norm);
  const frames = [];
  for (let i = 0; i < total; i++) {
    const t = Math.min(i * frameMs, lastMs);
    let j = K.findIndex(k => k.at >= t); if (j <= 0) j = Math.max(1, j === -1 ? K.length - 1 : 1);
    const a = K[j - 1], b = K[j], x = b.at === a.at ? 1 : clamp((t - a.at) / (b.at - a.at), 0, 1);
    const mix = (pa, pb) => pa.map((p, n) => [lerpLog(p[0], pb[n][0], x), lerp(p[1], pb[n][1], x)]);
    frames.push({ f0: lerpLog(a.f0, b.f0, x), v: mix(a.v, b.v), u: mix(a.u, b.u), silent: i >= nFrames });
  }
  return { frames, format, nFrames, frameMs };
}

// "levels"/"uLevels": "raw" write plain levels instead (only for tests; the FS1R wants them inverted)
function loopOf(word, r) { const end = r.nFrames - 1; return word.loop || [Math.max(1, end - 1), end]; }
function fseqBulk(word, r, dev = 0, slot = 0, current = false) {
  const inv = word.levels !== "raw", uinv = (word.uLevels || word.levels) !== "raw";
  const hdr = new Array(32).fill(0);
  (word.name || "WORD").padEnd(8).slice(0, 8).split("").forEach((c, i) => hdr[i] = c.charCodeAt(0));
  const [ls, le] = loopOf(word, r);
  hdr[0x10] = (ls >> 7) & 127; hdr[0x11] = ls & 127;  // loop start
  hdr[0x12] = (le >> 7) & 127; hdr[0x13] = le & 127;  // loop end
  hdr[0x14] = 0;                       // loop mode: one way
  hdr[0x15] = 0;                       // speed adjust (0 as in wav2syx's tested file; frames ~27.75 ms at 100%)
  hdr[0x17] = 0;                       // formant pitch mode: pitch (the sequence's pitch is played)
  hdr[0x18] = word.note ?? 48;         // the key that plays the sequence at its own pitch
  hdr[0x19] = 63;                      // pitch tuning 0
  hdr[0x1B] = r.format;
  hdr[0x1E] = ((r.nFrames - 1) >> 7) & 127; hdr[0x1F] = (r.nFrames - 1) & 127; // last frame
  const data = [...hdr];
  for (const f of r.frames) {
    const fr = new Array(50).fill(0), p = hzToInt(f.f0);
    fr[0] = (p >> 7) & 127; fr[1] = p & 127;
    for (let n = 0; n < 8; n++) {
      const vf = hzToInt(f.v[n][0]), uf = hzToInt(f.u[n][0]);
      const vl = f.silent ? 0 : clamp(Math.round(f.v[n][1]), 0, 127), ul = f.silent ? 0 : clamp(Math.round(f.u[n][1]), 0, 127);
      fr[2 + n] = (vf >> 7) & 127; fr[10 + n] = vf & 127; fr[18 + n] = inv ? 127 - vl : vl;
      fr[26 + n] = (uf >> 7) & 127; fr[34 + n] = uf & 127; fr[42 + n] = uinv ? 127 - ul : ul;
    }
    data.push(...fr);
  }
  const head = [(data.length >> 7) & 127, data.length & 127, current ? 0x60 : 0x61, 0, current ? 0 : slot];
  let sum = head.reduce((a, b) => a + b, 0); for (const b of data) sum += b;
  return [0xF0, 0x43, dev & 15, 0x5E, ...head, ...data, (128 - (sum & 127)) & 127, 0xF7];
}

function performance(word, slot = 0, r = render(word)) {
  const p = new Performance();
  p.name = (word.name || "WORD").slice(0, 12);
  const set = (id, part, v) => { if (p.set(id, part, v) == null && !(p.get(id, part) === v)) console.warn("could not set", id, v); };
  set("partBank", 0, 3);                         // preset bank B
  set("partProgram", 0, 113 + (word.fseqBase || 1)); // B115 = FseqBase01 ... B128 = FseqBase14
  set("partNoteReserve", 0, 32);
  set("partMono", 0, 0);                         // mono: one voice speaks at a time
  set("fseqPart", 0, 1);                         // part 1 plays the sequence
  set("fseqBank", 0, 0);                         // internal
  set("fseqNumber", 0, slot);
  set("fseqSpeed", 0, Math.round((word.speed || 100) * 10 - 95));
  set("fseqLoopMode", 0, 0);
  set("fseqPlayMode", 0, 1);                     // Fseq (plays by itself on key-on)
  set("fseqPitchMode", 0, 0);                    // pitch follows the sequence (transposed by the key)
  set("fseqTrigger", 0, 0);
  const [ls, le] = loopOf(word, r);
  set("fseqStart", 0, 0); set("fseqLoopStart", 0, ls); set("fseqLoopEnd", 0, le);
  set("fseqLevelVel", 0, 64);                    // level velocity sensitivity 0 (raw 0 = -64 can mute the sequence)
  set("fseqVelTempo", 0, 0);
  set("partVelDepth", 0, 64); set("partVelOffset", 0, 64);
  return p;
}

export { render, fseqBulk, performance };
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) main();
function main() {
const [, , wordFile, outDir = "."] = process.argv;
if (!wordFile) { console.log("usage: node tools/fseq-word.mjs word.json [outdir]"); process.exit(1); }
const word = JSON.parse(fs.readFileSync(wordFile, "utf8"));
const r = render(word), slot = (word.slot || 1) - 1, base = (word.name || "word").trim().toLowerCase();
fs.mkdirSync(outDir, { recursive: true });
const neutral = fs.readFileSync(new URL("../words/fseq-neutral-voice.syx", import.meta.url));
const both = [...fseqBulk(word, r, 0, slot), ...performance(word, slot, r).toBulk(0), ...(word.neutralVoice === false ? [] : neutral)];
fs.writeFileSync(path.join(outDir, `${base}-fseq-slot${slot + 1}.syx`), Buffer.from(fseqBulk(word, r, 0, slot)));
fs.writeFileSync(path.join(outDir, `${base}-fseq-audition.syx`), Buffer.from(fseqBulk(word, r, 0, 0, true)));
fs.writeFileSync(path.join(outDir, `${base}-performance.syx`), Buffer.from(performance(word, slot, r).toBulk(0)));
fs.writeFileSync(path.join(outDir, `${base}-all.syx`), Buffer.from(both));
console.log(`${word.name}: ${r.nFrames} frames of ${r.frameMs.toFixed(1)} ms = ${(r.nFrames * r.frameMs / 1000).toFixed(2)} s, format ${r.format}, slot ${slot + 1}`);
}
