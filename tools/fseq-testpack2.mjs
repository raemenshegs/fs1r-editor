// Test pack 2: is the UNVOICED (noise) level byte inverted while the voiced one is plain?
//   slot 1 PIPER-U   Piper: voiced plain, unvoiced inverted
//   slot 2 AH-UINV   steady "ah": voiced plain, unvoiced inverted (noise levels 0 -> bytes 127)
//   slot 3 AH-URAW   same "ah": voiced plain, unvoiced plain (noise levels 0 -> bytes 0), the harsh one
//   node tools/fseq-testpack2.mjs out.syx
import fs from "fs";
import { render, fseqBulk, performance } from "./fseq-word.mjs";
const piper = JSON.parse(fs.readFileSync(new URL("../words/piper.json", import.meta.url)));
const A = [[730, 124], [1090, 116], [2440, 102], [3400, 88], [4200, 55]];
const ah = (name, uLevels) => ({ name, levels: "raw", uLevels, note: 48, speed: 100, keys: [
  { at: 0, f0: 125, v: A.map(([f]) => [f, 0]), u: [] },
  { at: 60, f0: 125, v: A, u: [] },
  { at: 1900, f0: 125, v: A, u: [] },
  { at: 2000, f0: 125, v: A.map(([f]) => [f, 0]), u: [] }] });
const items = [[{ ...piper, name: "PIPER-U", levels: "raw", uLevels: "inverted" }, 0], [ah("AH-UINV", "inverted"), 1], [ah("AH-URAW", "raw"), 2]];
const out = [];
for (const [w, slot] of items) out.push(...fseqBulk(w, render(w), 0, slot));
out.push(...performance(piper, 0).toBulk(0));
fs.writeFileSync(process.argv[2] || "fseq-test2.syx", Buffer.from(out));
console.log("wrote", process.argv[2], out.length, "bytes");
