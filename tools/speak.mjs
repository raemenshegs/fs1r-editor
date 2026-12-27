// Speak: phonemes -> Fseq + performance + neutral voice, ready for the editor's restore button.
//   node tools/speak.mjs "P AY1 P ER0 _ L AY1 L AH0" --name "PIPER LILAH" --slot 1 --speed 200 --f0 120 --out words/piper-lilah.syx
import fs from "fs";
import { phonemesToKeys } from "../web/js/speech.js";
import { render, fseqBulk, performance } from "./fseq-word.mjs";

const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf("--" + k); return i >= 0 ? args[i + 1] : d; };
const text = args.find(a => !a.startsWith("--") && !args[args.indexOf(a) - 1]?.startsWith("--"));
if (!text) { console.log('usage: node tools/speak.mjs "P AY1 P ER0" [--name NAME] [--slot 1-6] [--speed 200] [--f0 120] [--out file.syx]'); process.exit(1); }
const name = opt("name", "WORD"), slot = +opt("slot", 1), speed = +opt("speed", 200), f0 = +opt("f0", 120);
const word = { name: name.replace(/\s+/g, "").slice(0, 8), perfName: name, note: 48, speed, slot, keys: phonemesToKeys(text, { f0 }) };
const r = render(word), perf = performance(word, slot - 1, r); perf.name = name.slice(0, 12);
const neutral = fs.readFileSync(new URL("../words/fseq-neutral-voice.syx", import.meta.url));
const out = [...fseqBulk(word, r, 0, slot - 1), ...perf.toBulk(0), ...neutral];
const file = opt("out", `words/${name.toLowerCase().replace(/\W+/g, "-")}.syx`);
fs.writeFileSync(file, Buffer.from(out));
fs.writeFileSync(file.replace(/\.syx$/, ".json"), JSON.stringify({ text, name, speed, f0, slot }, null, 1));
console.log(`${name}: "${text}" -> ${r.nFrames} frames, ${(r.nFrames * r.frameMs / 1000).toFixed(2)} s, slot ${slot} -> ${file}`);
