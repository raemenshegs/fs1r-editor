// English words -> ARPAbet phonemes for the speech editor.
// Uses the CMU Pronouncing Dictionary (packed by tools/build-dict.mjs, embedded as CMUDICT_B64 / CMUDICT_CODES
// by the build) and falls back to rough spelling rules for words it doesn't know (marked as guessed).

let DICT = null, DECODE = null;
export async function loadDict() {
  if (DICT) return DICT;
  if (typeof CMUDICT_B64 === "undefined") { DICT = new Map(); return DICT; }
  const bin = Uint8Array.from(atob(CMUDICT_B64), c => c.charCodeAt(0));
  const text = await new Response(new Blob([bin]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
  DECODE = Object.fromEntries(Object.entries(CMUDICT_CODES).map(([ph, ch]) => [ch, ph]));
  DICT = new Map();
  for (const line of text.split("\n")) { const sp = line.indexOf(" "); if (sp > 0) DICT.set(line.slice(0, sp), line.slice(sp + 1)); }
  return DICT;
}
const lookup = w => { const c = DICT?.get(w); return c ? [...c].map(ch => DECODE[ch]).join(" ") : null; };

// Rough letter-to-sound rules for names and made-up words (first match wins at each position).
const RULES = [
  ["tch", "CH"], ["igh", "AY1"], ["sch", "S K"], ["tion", "SH AH0 N"], ["sion", "ZH AH0 N"], ["ough", "AO1"],
  ["ch", "CH"], ["sh", "SH"], ["th", "TH"], ["ph", "F"], ["ck", "K"], ["ng", "NG"], ["qu", "K W"], ["wh", "W"], ["kn", "N"], ["wr", "R"],
  ["ee", "IY1"], ["ea", "IY1"], ["oo", "UW1"], ["ai", "EY1"], ["ay", "EY1"], ["oa", "OW1"], ["ow", "OW1"], ["ou", "AW1"],
  ["oi", "OY1"], ["oy", "OY1"], ["au", "AO1"], ["aw", "AO1"], ["er", "ER0"], ["ir", "ER1"], ["ur", "ER1"], ["ar", "AA1 R"], ["or", "AO1 R"],
  ["a", "AE1"], ["e", "EH1"], ["i", "IH1"], ["o", "AA1"], ["u", "AH1"], ["y", "IY0"],
  ["b", "B"], ["c", "K"], ["d", "D"], ["f", "F"], ["g", "G"], ["h", "HH"], ["j", "JH"], ["k", "K"], ["l", "L"], ["m", "M"], ["n", "N"],
  ["p", "P"], ["r", "R"], ["s", "S"], ["t", "T"], ["v", "V"], ["w", "W"], ["x", "K S"], ["z", "Z"],
];
const LONG = { a: "EY1", e: "IY1", i: "AY1", o: "OW1", u: "UW1" };
export function guess(word) {
  let w = word.toLowerCase().replace(/[^a-z]/g, ""), out = [];
  // silent final e makes the vowel before it long: "lane", "mike", "tone"
  const m = w.match(/([aeiou])([^aeiouy])e$/);
  let longAt = -1; if (m && w.length > 3) { longAt = w.length - 3; w = w.slice(0, -1); }
  for (let i = 0; i < w.length;) {
    if (i === longAt) { out.push(LONG[w[i]]); i++; continue; }
    const r = RULES.find(([g]) => w.startsWith(g, i)); if (!r) { i++; continue; }
    // "y" at the start is a consonant
    out.push(r[0] === "y" && i === 0 ? "Y" : r[1]); i += r[0].length;
  }
  // keep stress only on the first vowel
  let stressed = false;
  return out.join(" ").split(" ").map(p => { const v = p.match(/^([A-Z]+)([012])$/); if (!v) return p; if (!stressed && v[2] !== "0") { stressed = true; return v[1] + "1"; } return v[1] + "0"; }).join(" ");
}
// "Piper, Lilah." -> { phonemes: "P AY1 P ER0 _ L IH1 L AH0", words: [{ word, phonemes, guessed }] }
export function wordsToPhonemes(text) {
  const words = [], parts = [];
  for (const tok of String(text).toLowerCase().match(/[a-z']+|[,.;:!?]+/g) || []) {
    if (/^[,.;:!?]+$/.test(tok)) { if (parts.length && parts[parts.length - 1] !== "_") parts.push("_"); continue; }
    const known = lookup(tok), ph = known || guess(tok);
    words.push({ word: tok, phonemes: ph, guessed: !known });
    if (ph) parts.push(ph);
  }
  while (parts[parts.length - 1] === "_") parts.pop();
  return { phonemes: parts.join(" "), words };
}
