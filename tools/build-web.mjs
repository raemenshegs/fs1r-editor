// Bundles web/ into one self-contained page: dist/fs1r-editor.html
import fs from "fs";
const root = new URL("../", import.meta.url);
const read = p => fs.readFileSync(new URL(p, root), "utf8");
const order = ["freqtable.js", "algorithms.js", "initvoice.js", "params.js", "voice.js", "midi.js", "ai.js", "app.js"];
const parts = ["const KNOWLEDGE = " + JSON.stringify(read("web/knowledge/fs1r-sound-design.md")) + ";"];
for (const f of order) {
  const s = read("web/js/" + f).replace(/^import .*?;\s*$/gm, "").replace(/^export\s+/gm, "");
  parts.push(`// ===== ${f} =====\n` + s);
}
const js = parts.join("\n").replaceAll("</script", "<\\/script");
const html = read("web/src.html").replace("/*__SCRIPTS__*/", () => "(() => {\n'use strict';\n" + js + "\n})();");
fs.mkdirSync(new URL("dist/", root), { recursive: true });
fs.writeFileSync(new URL("dist/fs1r-editor.html", root), html);
console.log(`dist/fs1r-editor.html (${(html.length / 1024).toFixed(0)} KB)`);
