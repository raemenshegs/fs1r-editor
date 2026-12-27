// Test pack: three Fseqs for internal slots 1-3 that answer "which way round are the level bytes?"
//   1 PIPER-R  Piper with levels written raw (127 = loud)
//   2 AH-RAW   a steady 2 s "ah", levels raw
//   3 AH-INV   the same "ah", levels inverted (127 = silent, as Edisyn writes them)
// plus the Piper performance (internal Fseq 1). Whichever makes sound tells us the right encoding.
//   node tools/fseq-testpack.mjs out.syx
import fs from "fs";
import { render, fseqBulk, performance } from "./fseq-word.mjs";
const piper = JSON.parse(fs.readFileSync(new URL("../words/piper.json", import.meta.url)));
const A = [[730, 124], [1090, 116], [2440, 102], [3400, 88], [4200, 55]];
const ah = (name, levels) => ({ name, levels, uLevels: levels === "raw" ? "raw" : "inverted", note: 48, speed: 100, keys: [
  { at: 0, f0: 125, v: A.map(([f]) => [f, 0]), u: [] },
  { at: 60, f0: 125, v: A, u: [] },
  { at: 1900, f0: 125, v: A, u: [] },
  { at: 2000, f0: 125, v: A.map(([f]) => [f, 0]), u: [] }] });
const items = [[{ ...piper, name: "PIPER-R", levels: "raw", uLevels: "raw" }, 0], [ah("AH-RAW", "raw"), 1], [ah("AH-INV", "inverted"), 2]];
const out = [];
for (const [w, slot] of items) out.push(...fseqBulk(w, render(w), 0, slot));
out.push(...performance(piper, 0).toBulk(0));
fs.writeFileSync(process.argv[2] || "fseq-test.syx", Buffer.from(out));
console.log("wrote", process.argv[2], out.length, "bytes");
