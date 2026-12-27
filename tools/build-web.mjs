// Bundles web/ into one self-contained page: dist/fs1r-editor.html
import fs from "fs";
const root = new URL("../", import.meta.url);
const read = p => fs.readFileSync(new URL(p, root), "utf8");
// Fonts are embedded so the app works offline (both SIL OFL 1.1)
const fontFace = (family, file, weight) => {
  const f = new URL("node_modules/@fontsource/" + file, root);
  if (!fs.existsSync(f)) { console.warn(`! Font ${family} ${weight} not installed. Run "npm install" (using fallback fonts for now).`); return ""; }
  const b = fs.readFileSync(f).toString("base64");
  return `@font-face{font-family:${family};font-style:normal;font-weight:${weight};font-display:swap;src:url(data:font/woff2;base64,${b}) format("woff2")}`;
};
const fonts = [200, 300, 400, 500].map(w => fontFace("Jost", `jost/files/jost-latin-${w}-normal.woff2`, w))
  .concat(fontFace("VT323", "vt323/files/vt323-latin-400-normal.woff2", 400)).join("\n");
const order = ["freqtable.js", "algorithms.js", "initvoice.js", "fxtables.js", "params.js", "perf.js", "hints.js", "voice.js", "midi.js", "ai.js",
  "speech.js", "fseq.js", "dict.js", "app.js", "speakui.js"];
const parts = ["const KNOWLEDGE = " + JSON.stringify(read("web/knowledge/fs1r-sound-design.md")) + ";"];
// speech editor data: the CMU Pronouncing Dictionary (packed, gzip+base64; see web/data/CMUDICT-LICENSE) and the
// neutral Fseq voice from fs1r-wav2syx (MIT)
parts.push("const CMUDICT_B64 = " + JSON.stringify(read("web/data/cmudict.gz.b64").trim()) + ";");
parts.push("const CMUDICT_CODES = " + read("web/data/cmudict-codes.json").trim() + ";");
parts.push("const NEUTRAL_VOICE_B64 = " + JSON.stringify(fs.readFileSync(new URL("words/fseq-neutral-voice.syx", root)).toString("base64")) + ";");
for (const f of order) {
  const s = read("web/js/" + f).replace(/^import .*?;\s*$/gm, "").replace(/^export\s+/gm, "");
  parts.push(`// ===== ${f} =====\n` + s);
}
const js = parts.join("\n").replaceAll("</script", "<\\/script");
const html = read("web/src.html").replace("/*__FONTS__*/", () => fonts).replace("/*__SCRIPTS__*/", () => "(() => {\n'use strict';\n" + js + "\n})();");
fs.mkdirSync(new URL("dist/", root), { recursive: true });
fs.writeFileSync(new URL("dist/fs1r-editor.html", root), html);
console.log(`dist/fs1r-editor.html (${(html.length / 1024).toFixed(0)} KB)`);
