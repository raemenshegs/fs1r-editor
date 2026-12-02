// FS1R Editor UI.
// Relies on everything defined in the other modules (concatenated into one page at build time).

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") e.className = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, "");
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(k));
  return e;
};
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
};

// ------------------------------------------------------------------ state
const S = {
  voice: (() => { const s = store.get("fs1r.current", null); try { return s ? new Voice(unb64(s)) : Voice.init(); } catch { return Voice.init(); } })(),
  tab: "overview", op: 0,
  undo: [], redo: [],
  muted: new Set(), solo: null,
  library: store.get("fs1r.library", []),
  libFilter: "", selectedLib: null,
  autoSend: store.get("fs1r.autoSend", true),
  octave: 0,
};
const midi = new FS1RMidi();
const ai = new Assistant(() => S.voice, aiApply, () => { pushUndo(); S.voice = Voice.init(); afterLoad(); }, n => { S.voice.name = n; renderAll(); saveCurrent(); });

function saveCurrent() { store.set("fs1r.current", b64(S.voice.d)); }
function status(msg, kind = "") { const el = $("#status"); el.textContent = msg; el.className = "status " + kind; }

function pushUndo() { S.undo.push(S.voice.d.slice()); if (S.undo.length > 100) S.undo.shift(); S.redo = []; }
function undo() { if (!S.undo.length) return; S.redo.push(S.voice.d.slice()); S.voice = new Voice(S.undo.pop()); afterLoad(true); status("Undone"); }
function redo() { if (!S.redo.length) return; S.undo.push(S.voice.d.slice()); S.voice = new Voice(S.redo.pop()); afterLoad(true); status("Redone"); }

// Set a parameter in the model and on the synth
function setParam(id, op, raw) {
  const ch = S.voice.set(id, op, raw);
  if (ch) {
    if (S.muted.size || S.solo !== null) {
      // don't un-mute an op by sending its level while muted
      const p = byId[id];
      if ((p.id === "vLevel" || p.id === "uLevel") && isSilenced(op)) { saveCurrent(); return ch; }
    }
    midi.sendVoiceByte(ch.index, ch.byte);
    saveCurrent();
  }
  return ch;
}
function isSilenced(op) { return S.muted.has(op) || (S.solo !== null && S.solo !== op); }
function applyMutes() {
  for (let op = 0; op < 8; op++) {
    const off = isSilenced(op);
    midi.sendOpLevel(op, true, off ? 0 : S.voice.get("vLevel", op));
    midi.sendOpLevel(op, false, off ? 0 : S.voice.get("uLevel", op));
  }
}
function afterLoad(send = S.autoSend) {
  S.muted.clear(); S.solo = null;
  saveCurrent(); renderAll();
  if (send && midi.ready) midi.sendVoiceToPart(S.voice);
}

// AI tool: apply a list of {param, op, value}
function aiApply(changes) {
  pushUndo();
  const log = [];
  const opName = op => op != null ? `Op${op + 1} ` : "";
  for (const c of changes) {
    try {
      const op = c.op != null ? c.op - 1 : null;
      if (c.param === "ratio" || c.param === "fixedHz" || c.param === "noiseHz") {
        if (op == null || op < 0 || op > 7) throw new Error(`${c.param} needs op 1-8`);
        const before = c.param === "noiseHz" ? S.voice.uFreqText(op) : S.voice.opFreqText(op);
        if (c.param === "noiseHz") {
          const [co, fi] = hzToCoarseFine(+c.value);
          setParam("uMode", op, 0); setParam("uCoarse", op, co); setParam("uFine", op, fi);
          log.push({ text: `${opName(op)}noise freq ${before} → ${S.voice.uFreqText(op)}` });
        } else {
          const fixed = c.param === "fixedHz";
          const [co, fi] = fixed ? hzToCoarseFine(+c.value) : ratioToCoarseFine(+c.value);
          setParam("vMode", op, fixed ? 1 : 0); setParam("vCoarse", op, co); setParam("vFine", op, fi);
          log.push({ text: `${opName(op)}freq ${before} → ${S.voice.opFreqText(op)}${fixed ? "" : " (ratio)"}` });
        }
        continue;
      }
      if (c.param === "name") { S.voice.name = String(c.value); log.push({ text: `Name → ${S.voice.name}` }); continue; }
      const p = byId[c.param];
      if (!p) throw new Error(`unknown parameter "${c.param}"`);
      if (p.scope === "op" && (op == null || op < 0 || op > 7)) throw new Error(`${c.param} needs op 1-8`);
      const o = p.scope === "op" ? op : 0;
      const before = S.voice.show(p.id, o);
      setParam(p.id, o, toRaw(p, c.value));
      const after = S.voice.show(p.id, o);
      log.push({ text: `${p.scope === "op" ? opName(o) : ""}${p.label} ${before} → ${after}` });
    } catch (e) { log.push({ text: "⚠ " + e.message, error: true }); }
  }
  renderEditor(); renderHeader();
  return log;
}

// ------------------------------------------------------------------ controls
function control(id, op = 0, opts = {}) {
  const p = byId[id], raw = S.voice.get(id, op);
  const label = opts.label ?? p.label;
  const wrap = h("div", { class: "ctl" + (opts.wide ? " wide" : ""), title: p.hint || "" });
  wrap.append(h("label", {}, label));
  if (p.list) {
    const sel = h("select", { "data-id": id, "data-op": op });
    p.list.forEach((t, i) => sel.append(h("option", { value: i, selected: i === raw }, t)));
    wrap.append(sel);
  } else {
    const r = h("input", { type: "range", min: p.min, max: p.max, value: raw, "data-id": id, "data-op": op });
    const out = h("output", {}, display(p, raw));
    wrap.append(r, out);
  }
  return wrap;
}
function onControlInput(e) {
  const el = e.target; if (!el.dataset.id) return;
  const id = el.dataset.id, op = +el.dataset.op;
  if (!S._dragUndo) { pushUndo(); S._dragUndo = true; }
  setParam(id, op, +el.value);
  const out = el.parentElement.querySelector("output");
  if (out) out.textContent = S.voice.show(id, op);
  liveRefresh(id, op);
}
function onControlChange(e) {
  S._dragUndo = false;
  const id = e.target.dataset.id; if (!id) return;
  // structural params re-render the editor
  if (["algorithm", "vMode", "vForm", "vCoarse", "vFine", "uCoarse", "uFine", "uMode", "vLevel", "uLevel"].includes(id) || /Dest$/.test(id)) renderEditor();
}
// light updates while dragging
function liveRefresh(id, op) {
  if (id === "vCoarse" || id === "vFine" || id === "vMode") $$(`[data-freq="${op}"]`).forEach(el => el.textContent = S.voice.opFreqText(op));
  if (id === "uCoarse" || id === "uFine") $$(`[data-ufreq="${op}"]`).forEach(el => el.textContent = S.voice.uFreqText(op));
  if (/^v[LT]\d$|^vHold$/.test(id)) { const g = $(`[data-eg="v${op}"]`); if (g) g.replaceWith(egGraph("v", op)); }
  if (/^u[LT]\d$|^uHold$/.test(id)) { const g = $(`[data-eg="u${op}"]`); if (g) g.replaceWith(egGraph("u", op)); }
  if (/^peg/.test(id)) { const g = $(`[data-eg="peg"]`); if (g) g.replaceWith(pegGraph()); }
  if (/^feg/.test(id)) { const g = $(`[data-eg="feg"]`); if (g) g.replaceWith(fegGraph()); }
  if (id === "algorithm" || id === "feedback") { const a = $("#algo-svg"); if (a) a.replaceWith(algoSvg()); }
}

// ------------------------------------------------------------------ graphics
const SVGNS = "http://www.w3.org/2000/svg";
const sv = (tag, attrs = {}, ...kids) => { const e = document.createElementNS(SVGNS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); kids.forEach(k => e.append(k)); return e; };

function algoLayout(a) {
  const level = {}, targets = {};
  for (let o = 1; o <= 8; o++) targets[o] = a.edges.filter(e => e[0] === o).map(e => e[1]);
  const lv = o => level[o] ?? (level[o] = targets[o].length ? 1 + Math.max(...targets[o].map(lv)) : 0);
  for (let o = 1; o <= 8; o++) lv(o);
  const x = {};
  const carriers = [...a.carriers].sort((p, q) => q - p); // op 8 on the left, op 1 on the right
  carriers.forEach((o, i) => x[o] = i);
  const maxL = Math.max(...Object.values(level));
  for (let L = 1; L <= maxL; L++) {
    const ops = Object.keys(level).map(Number).filter(o => level[o] === L);
    ops.forEach(o => x[o] = targets[o].reduce((s, t) => s + x[t], 0) / targets[o].length);
    ops.sort((p, q) => x[p] - x[q] || q - p);
    for (let i = 1; i < ops.length; i++) if (x[ops[i]] < x[ops[i - 1]] + 1) x[ops[i]] = x[ops[i - 1]] + 1;
  }
  return { level, x, maxL, cols: Math.max(...Object.values(x)) + 1 };
}
function algoSvg(small = false) {
  const a = S.voice.algorithm, L = algoLayout(a);
  const cw = small ? 30 : 44, rh = small ? 30 : 44, bw = small ? 20 : 28;
  const W = Math.max(L.cols * cw + 20, 120), H = (L.maxL + 1) * rh + 34;
  const px = o => 10 + L.x[o] * cw + cw / 2, py = o => H - 30 - L.level[o] * rh;
  const svg = sv("svg", { viewBox: `0 0 ${W} ${H}`, class: "algo", id: small ? "" : "algo-svg", role: "img", "aria-label": `Algorithm ${a.n}` });
  for (const [m, t] of a.edges) svg.append(sv("line", { x1: px(m), y1: py(m) + bw / 2, x2: px(t), y2: py(t) - bw / 2, class: "edge" }));
  for (const o of a.carriers) svg.append(sv("line", { x1: px(o), y1: py(o) + bw / 2, x2: px(o), y2: H - 12, class: "edge out" }));
  svg.append(sv("line", { x1: 10, y1: H - 12, x2: W - 10, y2: H - 12, class: "edge out" }));
  if (a.fb) {
    const [f, t] = a.fb, x0 = px(f) + bw / 2, x1 = x0 + 7;
    svg.append(sv("path", { d: `M${x0} ${py(f) + 4} H${x1} V${py(t) - bw / 2 - 5} H${px(t)} V${py(t) - bw / 2}`, class: "fb" }));
  }
  for (let o = 1; o <= 8; o++) {
    const silent = S.voice.get("vLevel", o - 1) === 0, carrier = a.carriers.includes(o);
    const g = sv("g", { class: `opbox ${carrier ? "car" : "mod"} ${silent ? "silent" : ""} ${S.op === o - 1 ? "sel" : ""}`, "data-op": o - 1 });
    g.append(sv("rect", { x: px(o) - bw / 2, y: py(o) - bw / 2, width: bw, height: bw, rx: 4 }));
    const t = sv("text", { x: px(o), y: py(o) + (small ? 4 : 5) }); t.textContent = o; g.append(t);
    svg.append(g);
  }
  svg.addEventListener("click", e => { const g = e.target.closest(".opbox"); if (g) { S.op = +g.dataset.op; S.tab = "operator"; renderEditor(); } });
  return svg;
}
function envPath(points, W, H) {
  return points.map(([x, y], i) => `${i ? "L" : "M"}${(x * W).toFixed(1)} ${(H - 2 - y * (H - 4)).toFixed(1)}`).join(" ");
}
function envSvg(key, pts, W = 260, H = 70, center = false) {
  const total = pts[pts.length - 1][0] || 1;
  const norm = pts.map(([x, y]) => [x / total, y]);
  const s = sv("svg", { viewBox: `0 0 ${W} ${H}`, class: "eg", "data-eg": key });
  if (center) s.append(sv("line", { x1: 0, x2: W, y1: H / 2, y2: H / 2, class: "mid" }));
  s.append(sv("path", { d: envPath(norm, W, H), class: "env" }));
  return s;
}
const tw = t => 2 + t * 0.6; // EG time -> drawing width (roughly)
function egGraph(prefix, op) {
  const g = id => S.voice.get(prefix + id, op);
  const L = [g("L1"), g("L2"), g("L3"), g("L4")].map(v => v / 99);
  let x = 0; const pts = [[0, L[3]]];
  x += tw(g("Hold")) * 0.5; pts.push([x, L[3]]);
  x += tw(g("T1")); pts.push([x, L[0]]);
  x += tw(g("T2")); pts.push([x, L[1]]);
  x += tw(g("T3")); pts.push([x, L[2]]);
  x += 25; pts.push([x, L[2]]);
  x += tw(g("T4")); pts.push([x, L[3]]);
  return envSvg(prefix + op, pts);
}
function pegGraph() {
  const g = id => S.voice.get(id), lv = n => g("pegL" + n) / 100;
  let x = 0; const pts = [[0, lv(0)]];
  for (const n of [1, 2, 3]) { x += tw(g("pegT" + n)); pts.push([x, lv(n)]); }
  x += 25; pts.push([x, lv(3)]); x += tw(g("pegT4")); pts.push([x, lv(4)]);
  return envSvg("peg", pts, 260, 70, true);
}
function fegGraph() {
  const g = id => S.voice.get(id), lv = n => g("fegL" + n) / 100;
  let x = 0; const pts = [[0, lv(4)]];
  for (const n of [1, 2, 3]) { x += tw(g("fegT" + n)); pts.push([x, lv(n)]); }
  x += 25; pts.push([x, lv(3)]); x += tw(g("fegT4")); pts.push([x, lv(4)]);
  return envSvg("feg", pts, 260, 70, true);
}

// ------------------------------------------------------------------ editor tabs
function section(title, ...kids) { return h("section", { class: "card" }, h("h3", {}, title), ...kids); }
function grid(...kids) { return h("div", { class: "grid" }, ...kids); }

function renderOverview() {
  const v = S.voice, a = v.algorithm;
  const algoNav = h("div", { class: "algo-nav" },
    h("button", { class: "icon", title: "Previous algorithm", onclick: () => stepAlgo(-1) }, "‹"),
    h("span", {}, "Algorithm ", h("b", {}, a.n)),
    h("button", { class: "icon", title: "Next algorithm", onclick: () => stepAlgo(1) }, "›"));
  const left = section("Algorithm", algoNav, algoSvg(), grid(control("feedback"), control("noteShift"), control("category")),
    h("p", { class: "hint" }, "Bottom row = carriers (what you hear). Ops above are modulators (they shape brightness). Click an op to edit it."));

  const rows = [];
  for (let op = 0; op < 8; op++) {
    const carrier = a.carriers.includes(op + 1);
    const role = carrier ? "out" : "→ " + a.edges.filter(e => e[0] === op + 1).map(e => e[1]).join(",");
    rows.push(h("tr", { class: (isSilenced(op) ? "muted " : "") + (S.op === op ? "sel" : "") },
      h("td", {}, h("button", { class: "opnum", onclick: () => { S.op = op; S.tab = "operator"; renderEditor(); } }, op + 1)),
      h("td", {}, h("span", { class: "role " + (carrier ? "car" : "mod") }, role), a.fb && a.fb[0] === op + 1 ? h("span", { class: "fbtag", title: "Feedback source" }, "fb") : null),
      h("td", { class: "mono", "data-freq": op }, v.opFreqText(op)),
      h("td", {}, control("vForm", op, { label: "" })),
      h("td", {}, control("vLevel", op, { label: "" })),
      h("td", {}, control("uLevel", op, { label: "" })),
      h("td", { class: "ms" },
        h("button", { class: "tog" + (S.muted.has(op) ? " on" : ""), title: "Mute", onclick: () => { S.muted.has(op) ? S.muted.delete(op) : S.muted.add(op); applyMutes(); renderEditor(); } }, "M"),
        h("button", { class: "tog" + (S.solo === op ? " on" : ""), title: "Solo", onclick: () => { S.solo = S.solo === op ? null : op; applyMutes(); renderEditor(); } }, "S"))));
  }
  const table = h("table", { class: "ops" },
    h("thead", {}, h("tr", {}, h("th", {}, "Op"), h("th", { title: "Carriers go to the output; modulators feed the listed ops" }, "To"), h("th", {}, "Freq"), h("th", {}, "Form"), h("th", {}, "Voiced level"), h("th", {}, "Noise level"), h("th", {}, ""))),
    h("tbody", {}, rows));
  return h("div", { class: "overview" }, left, section("Operators", h("div", { class: "tablewrap" }, table)));
}
function stepAlgo(d) {
  pushUndo();
  setParam("algorithm", 0, (S.voice.get("algorithm") + d + 88) % 88);
  renderEditor();
}

function renderOperator() {
  const op = S.op, v = S.voice, a = v.algorithm;
  const tabs = h("div", { class: "optabs" }, [...Array(8)].map((_, i) =>
    h("button", { class: (i === op ? "on " : "") + (a.carriers.includes(i + 1) ? "car" : "mod"), onclick: () => { S.op = i; renderEditor(); } }, `Op ${i + 1}`)));
  const fixed = v.get("vMode", op) === 1, form = v.get("vForm", op);
  const ratioInput = h("input", { class: "num", type: "text", value: fixed ? "" : v.opFreqText(op), placeholder: fixed ? "Hz" : "ratio", title: fixed ? "Type a frequency in Hz" : "Type a ratio, e.g. 1.41" });
  ratioInput.addEventListener("change", () => {
    const n = parseFloat(ratioInput.value); if (!Number.isFinite(n)) return;
    pushUndo();
    const [c, f] = fixed ? hzToCoarseFine(n) : ratioToCoarseFine(n);
    setParam("vCoarse", op, c); setParam("vFine", op, f); renderEditor();
  });
  const role = a.carriers.includes(op + 1) ? "Carrier — its level sets loudness" : "Modulator — its level sets brightness (modulation index)";
  const voiced = section(`Op ${op + 1} · Voiced`, h("p", { class: "hint" }, role),
    h("h4", {}, "Oscillator"),
    grid(control("vMode", op), control("vCoarse", op), control("vFine", op),
      h("div", { class: "ctl" }, h("label", {}, fixed ? "Frequency (type Hz)" : "Ratio (type to set)"), h("div", { class: "freqrow" }, h("span", { class: "mono big", "data-freq": op }, v.opFreqText(op)), ratioInput)),
      control("vForm", op), form !== 0 ? control("vBandRatio", op, { label: form === 7 ? "Bandwidth" : form >= 5 ? "Resonance" : "Band Spectrum" }) : null,
      form !== 0 ? control("vSkirt", op) : null, control("vDetune", op), control("vTranspose", op), control("vNoteScale", op), control("vKeySync", op), control("vFseqTrack", op)),
    h("h4", {}, "Envelope (times: bigger = slower)"), egGraph("v", op),
    grid(control("vL1", op), control("vL2", op), control("vL3", op), control("vL4", op), control("vT1", op), control("vT2", op), control("vT3", op), control("vT4", op), control("vHold", op), control("vTimeScale", op)),
    h("h4", {}, "Level & keyboard"),
    grid(control("vLevel", op), control("vVel", op), control("vBreak", op), control("vLDepth", op), control("vRDepth", op), control("vLCurve", op), control("vRCurve", op), control("vEgBias", op)),
    h("h4", {}, "Modulation"),
    grid(control("vPms", op), control("vAms", op), control("vFms", op), control("vFreqVel", op), control("vFreqBias", op), control("vBwBias", op)),
    h("h4", {}, "Frequency EG"),
    grid(control("vFegInit", op), control("vFegAtkVal", op), control("vFegAtkTime", op), control("vFegDecTime", op)));

  const unv = section(`Op ${op + 1} · Unvoiced (noise)`, h("p", { class: "hint" }, "A band of filtered noise that goes straight to the output. Good for breath, air, and consonants."),
    grid(control("uLevel", op), control("uMode", op), control("uCoarse", op), control("uFine", op),
      h("div", { class: "ctl" }, h("label", {}, "Centre"), h("span", { class: "mono big", "data-ufreq": op }, v.uFreqText(op))),
      control("uBw", op), control("uRes", op), control("uSkirt", op), control("uTranspose", op), control("uNoteScale", op)),
    h("h4", {}, "Envelope"), egGraph("u", op),
    grid(control("uL1", op), control("uL2", op), control("uL3", op), control("uL4", op), control("uT1", op), control("uT2", op), control("uT3", op), control("uT4", op), control("uHold", op), control("uTimeScale", op)),
    h("h4", {}, "Sensitivity"),
    grid(control("uVel", op), control("uLevelKs", op), control("uAms", op), control("uFms", op), control("uFreqVel", op), control("uFreqBias", op), control("uBwBias", op), control("uEgBias", op)),
    h("h4", {}, "Frequency EG"),
    grid(control("uFegInit", op), control("uFegAtkVal", op), control("uFegAtkTime", op), control("uFegDecTime", op)));
  return h("div", {}, tabs, h("div", { class: "opcols" }, voiced, unv));
}

function groupControls(g) { return grid(...COMMON.filter(p => p.group === g).map(p => control(p.id))); }
function renderCommon() {
  return h("div", { class: "cols" },
    section("Pitch EG", pegGraph(), groupControls("Pitch EG")),
    section("LFO", groupControls("LFO")),
    section("Filter", h("p", { class: "hint" }, "The voice filter only acts when the performance part's Filter switch is on (set on the FS1R: EDIT > PART > Filter Sw)."), groupControls("Filter")),
    section("Filter EG", fegGraph(), groupControls("Filter EG")),
    section("Carrier level correction", h("p", { class: "hint" }, "Attenuates carriers. Useful when many parallel carriers clip."), groupControls("Levels")));
}
function renderKnobs() {
  const knob = name => {
    const k = name.toLowerCase(), rows = [];
    for (let i = 1; i <= 5; i++) rows.push(h("div", { class: "knobrow" }, h("span", { class: "kn" }, i),
      control(`${k}Ctl${i}Dest`, 0, { label: "Dest" }), control(`${k}Ctl${i}Uv`, 0, { label: "V/N" }), control(`${k}Ctl${i}Op`, 0, { label: "Op" }), control(`${k}Ctl${i}Depth`, 0, { label: "Depth" })));
    return section(`${name} knob destinations`, h("p", { class: "hint" }, `What the FS1R's ${name.toUpperCase()} knob (and its MIDI CC) controls in this voice.`), ...rows);
  };
  return h("div", { class: "cols" }, knob("Formant"), knob("FM"),
    section("Fseq switches", h("p", { class: "hint" }, "Ops switched on here follow the performance's formant sequence (Fseq)."), groupControls("Fseq")));
}

// ------------------------------------------------------------------ render
function renderHeader() {
  $("#vname").value = S.voice.name;
  $("#undo").disabled = !S.undo.length; $("#redo").disabled = !S.redo.length;
}
function renderEditor() {
  const ed = $("#editor");
  $$(".tabs button").forEach(b => b.classList.toggle("on", b.dataset.tab === S.tab));
  const body = { overview: renderOverview, operator: renderOperator, common: renderCommon, knobs: renderKnobs }[S.tab]();
  const scroll = ed.scrollTop; ed.replaceChildren(body); ed.scrollTop = scroll;
  renderHeader();
}
function renderLibrary() {
  const q = S.libFilter.toLowerCase();
  const list = $("#liblist"); list.replaceChildren();
  const items = S.library.map((it, i) => ({ it, i })).filter(({ it }) => !q || (it.name + " " + (it.tags || "") + " " + (CATEGORIES[it.category] || "")).toLowerCase().includes(q));
  if (!items.length) list.append(h("p", { class: "hint pad" }, S.library.length ? "No matches." : "Your library is empty. Save the current voice, import a .syx bank, or fetch the FS1R's internal voices."));
  for (const { it, i } of items) {
    list.append(h("div", { class: "libitem" + (S.selectedLib === i ? " sel" : ""), onclick: () => loadLib(i), title: it.notes || "" },
      h("div", { class: "ln" }, it.name || "(no name)"),
      h("div", { class: "lm" }, [CATEGORIES[it.category] || "", it.tags].filter(Boolean).join(" · ")),
      h("button", { class: "icon del", title: "Delete", onclick: e => { e.stopPropagation(); if (confirm(`Delete "${it.name}" from the library?`)) { S.library.splice(i, 1); saveLib(); renderLibrary(); } } }, "×")));
  }
  $("#libcount").textContent = S.library.length;
}
function renderPorts() {
  const { inputs, outputs } = midi.ports();
  const fill = (sel, ports, cur, key) => {
    const saved = store.get(key, "");
    sel.replaceChildren(h("option", { value: "" }, ports.length ? "— choose —" : "none found"), ...ports.map(p => h("option", { value: p.id, selected: (cur ? cur.id : saved) === p.id }, p.name)));
  };
  fill($("#min"), inputs, midi.input, "fs1r.in"); fill($("#mout"), outputs, midi.output, "fs1r.out");
  if (!midi.input && $("#min").value) midi.setInput($("#min").value);
  if (!midi.output && $("#mout").value) midi.setOutput($("#mout").value);
  $("#midi-led").className = "led" + (midi.ready ? " on" : "");
}
function renderAll() { renderEditor(); renderLibrary(); }

// ------------------------------------------------------------------ library
function saveLib() { if (!store.set("fs1r.library", S.library)) status("Couldn't save the library in this browser (storage full or blocked).", "err"); }
function loadLib(i) {
  pushUndo(); S.selectedLib = i;
  S.voice = new Voice(unb64(S.library[i].data)); afterLoad();
  status(`Loaded "${S.voice.name}"${midi.ready && S.autoSend ? " and sent to the FS1R" : ""}`);
  renderLibrary();
}
function addToLib(voice, extra = {}) {
  S.library.unshift({ id: Date.now() + Math.random(), name: voice.name, category: voice.get("category"), tags: "", notes: "", data: b64(voice.d), created: new Date().toISOString(), ...extra });
}
function exportSyx(voices, filename) {
  const bytes = [];
  voices.forEach((v, n) => bytes.push(...v.toBulk(midi.deviceId, 0x51, 0, n % 128)));
  const a = h("a", { href: URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: "application/octet-stream" })), download: filename });
  document.body.append(a); a.click(); a.remove();
}
async function fetchBank() {
  if (!midi.ready) return status("Connect MIDI first.", "err");
  if (!confirm("Fetch all 128 internal voices from the FS1R into your library? This takes about a minute.")) return;
  const got = [];
  for (let n = 0; n < 128; n++) {
    status(`Fetching internal voice ${n + 1}/128…`);
    try { const m = await midi.requestInternalVoice(n); got.push(Voice.fromBulk(m)); }
    catch (e) { status(`Stopped at voice ${n + 1}: ${e.message}`, "err"); break; }
  }
  got.reverse().forEach((v, i) => addToLib(v, { tags: `INT ${got.length - i}` }));
  saveLib(); renderLibrary();
  if (got.length) status(`Added ${got.length} voices to the library.`, "ok");
}

// ------------------------------------------------------------------ keyboard
const KEYMAP = "awsedftgyhujkolp;'"; // a = C
function buildKeyboard() {
  const kb = $("#keys"); kb.replaceChildren();
  const base = () => 48 + S.octave * 12;
  for (let i = 0; i < 25; i++) {
    const black = [1, 3, 6, 8, 10].includes(i % 12);
    const k = h("div", { class: "key " + (black ? "black" : "white"), "data-i": i });
    const on = e => { e.preventDefault(); k.classList.add("down"); midi.noteOn(base() + i, 100); };
    const off = () => { if (k.classList.contains("down")) { k.classList.remove("down"); midi.noteOff(base() + i); } };
    k.addEventListener("pointerdown", on); k.addEventListener("pointerup", off); k.addEventListener("pointerleave", off);
    kb.append(k);
  }
  const held = new Set();
  window.addEventListener("keydown", e => {
    if (e.target.matches("input, textarea, select") || e.metaKey || e.ctrlKey || e.altKey) return;
    const i = KEYMAP.indexOf(e.key.toLowerCase());
    if (e.key === "z") { S.octave = Math.max(-3, S.octave - 1); $("#oct").textContent = octLabel(); return; }
    if (e.key === "x") { S.octave = Math.min(3, S.octave + 1); $("#oct").textContent = octLabel(); return; }
    if (i < 0 || held.has(i)) return;
    held.add(i); midi.noteOn(base() + 12 + i, 100); $(`.key[data-i="${12 + i}"]`)?.classList.add("down");
  });
  window.addEventListener("keyup", e => {
    const i = KEYMAP.indexOf(e.key.toLowerCase()); if (i < 0 || !held.has(i)) return;
    held.delete(i); midi.noteOff(base() + 12 + i); $(`.key[data-i="${12 + i}"]`)?.classList.remove("down");
  });
}
const octLabel = () => "C" + (2 + S.octave); // FS1R/Yamaha: MIDI 60 = C3

// ------------------------------------------------------------------ chat
function md(s) {
  let t = esc(s);
  t = t.replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/`([^`]+)`/g, "<code>$1</code>");
  t = t.replace(/^#{1,4} (.+)$/gm, "<b>$1</b>");
  t = t.replace(/(^|\n)((?:[-*] .+(?:\n|$))+)/g, (m, pre, block) => pre + "<ul>" + block.trim().split("\n").map(l => "<li>" + l.replace(/^[-*] /, "") + "</li>").join("") + "</ul>");
  return t.replace(/\n/g, "<br>");
}
function chatMsg(kind, html) { const el = h("div", { class: "msg " + kind }); el.innerHTML = html; $("#chatlog").append(el); el.scrollIntoView({ block: "end" }); return el; }
async function sendChat(text) {
  text = text.trim(); if (!text) return;
  $("#chatin").value = ""; $("#chips").hidden = true;
  chatMsg("user", esc(text));
  const thinking = chatMsg("ai thinking", "Thinking…");
  $("#chatsend").disabled = true;
  try {
    await ai.send(text, ev => {
      if (ev.type === "text") chatMsg("ai", md(ev.text));
      if (ev.type === "changes") chatMsg("changes", (ev.summary ? `<b>${esc(ev.summary)}</b>` : "<b>Changes</b>") + "<ul>" + ev.log.map(l => `<li class="${l.error ? "err" : ""}">${esc(l.text)}</li>`).join("") + "</ul>");
    });
  } catch (e) { chatMsg("error", esc(e.message)); }
  thinking.remove(); $("#chatsend").disabled = false;
}

// ------------------------------------------------------------------ init
function bind() {
  $("#editor").addEventListener("input", onControlInput);
  $("#editor").addEventListener("change", e => { if (e.target.tagName === "SELECT") onControlInput(e); onControlChange(e); });
  $$(".tabs button").forEach(b => b.addEventListener("click", () => { S.tab = b.dataset.tab; renderEditor(); }));
  $("#vname").addEventListener("change", e => { pushUndo(); S.voice.name = e.target.value; for (let i = 0; i < 10; i++) midi.sendVoiceByte(i, S.voice.d[i]); saveCurrent(); });
  $("#undo").onclick = undo; $("#redo").onclick = redo;
  window.addEventListener("keydown", e => { if ((e.metaKey || e.ctrlKey) && e.key === "z" && !e.target.matches("input,textarea")) { e.preventDefault(); e.shiftKey ? redo() : undo(); } });

  $("#connect").onclick = async () => {
    try { await midi.connect(); renderPorts(); status("MIDI ready. Choose the ports your FS1R is on.", "ok"); }
    catch (e) { status(e.message || "MIDI access was refused.", "err"); }
  };
  midi.onPorts = renderPorts;
  $("#min").onchange = e => { midi.setInput(e.target.value); store.set("fs1r.in", e.target.value); renderPorts(); };
  $("#mout").onchange = e => { midi.setOutput(e.target.value); store.set("fs1r.out", e.target.value); renderPorts(); };
  $("#devid").value = store.get("fs1r.dev", 1); midi.deviceId = $("#devid").value - 1;
  $("#devid").onchange = e => { midi.deviceId = Math.max(0, Math.min(15, e.target.value - 1)); store.set("fs1r.dev", midi.deviceId + 1); };
  $("#part").value = store.get("fs1r.part", 1); midi.part = $("#part").value - 1;
  $("#part").onchange = e => { midi.part = e.target.value - 1; store.set("fs1r.part", +e.target.value); };
  $("#chan").value = store.get("fs1r.chan", 1); midi.channel = $("#chan").value - 1;
  $("#chan").onchange = e => { midi.channel = e.target.value - 1; store.set("fs1r.chan", +e.target.value); };
  $("#autosend").checked = S.autoSend;
  $("#autosend").onchange = e => { S.autoSend = e.target.checked; store.set("fs1r.autoSend", S.autoSend); };

  $("#fetch").onclick = async () => {
    try { status("Fetching voice from the FS1R…"); const m = await midi.requestPartVoice(); pushUndo(); S.voice = Voice.fromBulk(m); afterLoad(false); status(`Fetched "${S.voice.name}" from part ${midi.part + 1}.`, "ok"); }
    catch (e) { status(e.message, "err"); }
  };
  $("#send").onclick = () => { if (!midi.ready) return status("Connect MIDI first.", "err"); midi.sendVoiceToPart(S.voice); status(`Sent "${S.voice.name}" to part ${midi.part + 1} (edit buffer).`, "ok"); };
  $("#write").onclick = () => {
    if (!midi.ready) return status("Connect MIDI first.", "err");
    const n = prompt("Write this voice to which internal slot (1-128)? This overwrites the slot on the FS1R.");
    const slot = parseInt(n, 10); if (!(slot >= 1 && slot <= 128)) return;
    midi.writeVoiceToInternal(S.voice, slot - 1); status(`Wrote "${S.voice.name}" to internal voice ${slot}. (Memory protect must be off.)`, "ok");
  };
  $("#init").onclick = () => { if (!confirm("Replace the current voice with INIT?")) return; pushUndo(); S.voice = Voice.init(); afterLoad(); status("INIT voice"); };
  $("#panic").onclick = () => { midi.allNotesOff(); for (let n = 0; n < 128; n++) midi.noteOff(n); };

  $("#libsearch").addEventListener("input", e => { S.libFilter = e.target.value; renderLibrary(); });
  $("#libsave").onclick = () => {
    const tags = prompt(`Save "${S.voice.name}" to the library. Tags (optional, e.g. "brass, warm"):`, "");
    if (tags === null) return;
    addToLib(S.voice, { tags }); S.selectedLib = 0; saveLib(); renderLibrary(); status("Saved to library.", "ok");
  };
  $("#libimport").onclick = () => $("#file").click();
  $("#file").onchange = async e => {
    let n = 0;
    for (const f of e.target.files) {
      const found = parseVoicesFromSyx(new Uint8Array(await f.arrayBuffer()));
      found.reverse().forEach(({ voice }) => addToLib(voice, { tags: f.name.replace(/\.syx$/i, "") }));
      n += found.length;
    }
    e.target.value = ""; saveLib(); renderLibrary();
    status(n ? `Imported ${n} voice${n > 1 ? "s" : ""}.` : "No FS1R voices found in that file. (DX7 files: send them to the FS1R directly; it converts them.)", n ? "ok" : "err");
  };
  $("#libexport").onclick = () => { if (!S.library.length) return; exportSyx(S.library.slice(0, 128).map(it => new Voice(unb64(it.data))), "fs1r-library.syx"); };
  $("#exportone").onclick = () => exportSyx([S.voice], (S.voice.name || "voice").replace(/\W+/g, "_") + ".syx");
  $("#libfetch").onclick = fetchBank;

  $("#chatform").addEventListener("submit", e => { e.preventDefault(); sendChat($("#chatin").value); });
  $("#chatin").addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendChat($("#chatin").value); } });
  $$("#chips button").forEach(b => b.onclick = () => sendChat(b.textContent));
  $("#aisettings").onclick = () => { const d = $("#aidlg"); $("#apikey").value = ai.apiKey; $("#model").value = ai.model; d.showModal(); };
  $("#aisave").onclick = () => { ai.apiKey = $("#apikey").value.trim(); ai.model = $("#model").value; };
  $("#newchat").onclick = () => { ai.reset(); $("#chatlog").replaceChildren(); $("#chips").hidden = false; };
  $$(".mobnav button").forEach(b => b.onclick = () => { document.body.dataset.pane = b.dataset.pane; $$(".mobnav button").forEach(x => x.classList.toggle("on", x === b)); });
  $("#oct").textContent = octLabel();
  $("#octdn").onclick = () => { S.octave = Math.max(-3, S.octave - 1); $("#oct").textContent = octLabel(); };
  $("#octup").onclick = () => { S.octave = Math.min(3, S.octave + 1); $("#oct").textContent = octLabel(); };
}

bind(); buildKeyboard(); renderAll();
if (!midi.supported) status("This browser has no Web MIDI. Open the editor in Chrome or Edge on a computer to talk to the FS1R. Editing, library and AI still work.", "err");
else navigator.permissions?.query({ name: "midi", sysex: true }).then(p => { if (p.state === "granted") $("#connect").click(); }).catch(() => {});
