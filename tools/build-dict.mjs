// Packs the CMU Pronouncing Dictionary (BSD-style licence, see web/data/CMUDICT-LICENSE) for the speech editor:
// one pronunciation per word, phonemes as single characters, gzipped and base64'd -> web/data/cmudict.gz.b64
//   node tools/build-dict.mjs path/to/cmudict.dict
import fs from "fs";
import zlib from "zlib";
const PH = "AA AE AH AO AW AY B CH D DH EH ER EY F G HH IH IY JH K L M N NG OW OY P R S SH T TH UH UW V W Y Z ZH".split(" ");
const VOW = new Set(["AA", "AE", "AH", "AO", "AW", "AY", "EH", "ER", "EY", "IH", "IY", "OW", "OY", "UH", "UW"]);
// code: consonants -> one char each; vowels -> one char per stress level (0/1/2)
const code = {}; let c = 48; // from "0"
for (const p of PH) { if (VOW.has(p)) for (const s of "012") code[p + s] = String.fromCharCode(c++); else code[p] = String.fromCharCode(c++); }
const src = fs.readFileSync(process.argv[2], "utf8").split("\n");
const out = [], seen = new Set();
for (const line of src) {
  const [w, ...ph] = line.replace(/#.*/, "").trim().split(/\s+/);
  if (!w || /\(\d+\)$/.test(w) || seen.has(w) || !/^[a-z']+$/.test(w)) continue; // first pronunciation, plain words only
  seen.add(w); out.push(w + " " + ph.map(p => code[p]).join(""));
}
const gz = zlib.gzipSync(out.join("\n"), { level: 9 });
fs.writeFileSync(new URL("../web/data/cmudict.gz.b64", import.meta.url), gz.toString("base64"));
fs.writeFileSync(new URL("../web/data/cmudict-codes.json", import.meta.url), JSON.stringify(code));
console.log(out.length, "words,", (gz.length / 1024).toFixed(0), "KB gzipped");
