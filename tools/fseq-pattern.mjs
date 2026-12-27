// Pattern test: big, slow, unmistakable steps at 100% speed, written to internal slot 2, with a
// performance that plays Int 02 at 100%. Tells us whether frames advance as timed, whether formant
// frequencies move (ah vs ee), whether noise works, and what happens after the sequence ends.
//   0.0-0.5 s silence | 0.5-1.5 "ah" | 1.5-2.0 silence | 2.0-3.0 "ee" | 3.0-3.5 silence
//   3.5-4.0 "shh" (noise only) | 4.0-4.5 silence, end
//   node tools/fseq-pattern.mjs out.syx
import fs from "fs";
import { render, fseqBulk, performance } from "./fseq-word.mjs";
const AH = [[730, 120], [1090, 112], [2440, 96], [3400, 80]], EE = [[270, 120], [2290, 108], [3010, 96], [3600, 80]];
const SH = [[2500, 110], [3200, 115], [4200, 110], [5500, 100]];
const z = s => s.map(([f]) => [f, 0]);
const k = (at, v, u = z(SH)) => ({ at, f0: 125, v, u });
const word = { name: "PATTERN", note: 48, speed: 100, keys: [
  k(0, z(AH)), k(480, z(AH)), k(520, AH), k(1480, AH), k(1520, z(AH)),
  k(1980, z(EE)), k(2020, EE), k(2980, EE), k(3020, z(EE)),
  k(3480, z(EE)), k(3520, z(EE), SH), k(3980, z(EE), SH), k(4020, z(EE)), k(4500, z(EE))] };
const r = render(word), neutral = fs.readFileSync(new URL("../words/fseq-neutral-voice.syx", import.meta.url));
const out = [...fseqBulk(word, r, 0, 1), ...performance(word, 1, r).toBulk(0), ...neutral];
fs.writeFileSync(process.argv[2] || "fseq-pattern.syx", Buffer.from(out));
console.log("wrote", process.argv[2], out.length, "bytes");
