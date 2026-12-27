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

import { render, loopOf, fseqBulk, fseqPerfSettings } from "../web/js/fseq.js";

function performance(word, slot = 0, r = render(word)) {
  const p = new Performance();
  p.name = (word.name || "WORD").slice(0, 12);
  const set = (id, part, v) => { if (p.set(id, part, v) == null && !(p.get(id, part) === v)) console.warn("could not set", id, v); };
  set("partBank", 0, 3);                         // preset bank B
  set("partProgram", 0, 113 + (word.fseqBase || 1)); // B115 = FseqBase01 ... B128 = FseqBase14 (the neutral voice replaces it)
  set("partNoteReserve", 0, 32);
  set("partMono", 0, 0);                         // mono: one voice speaks at a time
  for (const [id, part, v] of fseqPerfSettings(word, slot, r)) set(id, part, v);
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
