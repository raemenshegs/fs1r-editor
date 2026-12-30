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
  libFilter: "", libKind: "all", libShow: 300, selectedLib: null,
  autoSend: store.get("fs1r.autoSend", true),
  octave: 0,
  hints: store.get("fs1r.hints", true), more: store.get("fs1r.more", false), kbd: store.get("fs1r.kbd", true),
  perf: (() => { const s = store.get("fs1r.perf", null); try { return s ? new Performance(unb64(s)) : new Performance(); } catch { return new Performance(); } })(),
  sys: (() => { const s = store.get("fs1r.sys", null); try { return s ? new SystemSettings(unb64(s)) : null; } catch { return null; } })(),
  panel: store.get("fs1r.panel", true), knobMode: "edit", last: null,
};
if (!S.sys) { S.sys = new SystemSettings(); for (const p of SYSTEM) S.sys.set(p.id, 0, p.center ?? (p.id.startsWith("sysCc") ? [16, 17, 18, 19, 20, 21, 22, 13, 4, 2, 80, 81][SYSTEM.filter(q => q.id.startsWith("sysCc")).indexOf(p)] : p.min)); S.sysFetched = false; } else S.sysFetched = true;
// Which pages belong to which mode (the front panel's EDIT buttons switch mode; the tabs under them are its pages)
const MODES = {
  voice: { label: "voice", pages: [["overview", "overview"], ["operator", "operator"], ["common", "pitch · lfo · filter"], ["knobs", "knobs · fseq"]] },
  perform: { label: "perform", pages: [["parts", "parts"], ["controllers", "controllers"], ["fseq", "common · fseq"]] },
  effect: { label: "effect", pages: [["reverb", "reverb"], ["variation", "variation"], ["insertion", "insertion"], ["eq", "eq"]] },
  util: { label: "util", pages: [["system", "system"], ["monitor", "midi monitor"]] },
  speak: { label: "speak", pages: [["speak", "speech editor"]] },
};
const modeOf = tab => Object.keys(MODES).find(m => MODES[m].pages.some(p => p[0] === tab)) || "voice";
const midi = new FS1RMidi();
const ai = new Assistant(() => S.voice, aiApply, () => { pushUndo(); S.voice = Voice.init(); afterLoad(); }, n => { S.voice.name = n; renderAll(); saveCurrent(); }, () => S.perf);

function saveCurrent() { store.set("fs1r.current", b64(S.voice.d)); }
function savePerf() { store.set("fs1r.perf", b64(S.perf.d)); }
function saveSys() { store.set("fs1r.sys", b64(S.sys.d)); }
// Where a parameter lives: the voice, the performance (incl. parts and effects) or the system settings
function src(id) {
  if (byId[id]) return { m: S.voice, p: byId[id], kind: "voice" };
  if (SYS_INDEX[id]) return { m: S.sys, p: SYS_INDEX[id], kind: "sys" };
  const p = S.perf.param(id); if (p) return { m: S.perf, p, kind: "perf" };
  return null;
}
const getVal = (id, op = 0) => src(id).m.get(id, op);
const showVal = (id, op = 0) => src(id).m.show(id, op);
function status(msg, kind = "") { const el = $("#status"); el.textContent = msg; el.className = "status " + kind; }

const snap = () => ({ v: S.voice.d.slice(), p: S.perf.d.slice() });
function pushUndo() { S.undo.push(snap()); if (S.undo.length > 100) S.undo.shift(); S.redo = []; }
function restore(x) {
  midi.queue.clear(); // stale knob changes must not land after the restored patch
  const perfChanged = x.p.some((b, i) => b !== S.perf.d[i]);
  S.voice = new Voice(x.v); S.perf = new Performance(x.p); savePerf();
  if (perfChanged && midi.ready) midi.sendPerformance(S.perf);
  afterLoad(true);
}
function undo() { if (!S.undo.length) return; S.redo.push(snap()); restore(S.undo.pop()); status(`Undone (${S.undo.length} more step${S.undo.length === 1 ? "" : "s"} back, ${S.redo.length} to redo)`); }
function redo() { if (!S.redo.length) return; S.undo.push(snap()); restore(S.redo.pop()); status(`Redone (${S.redo.length} more to redo)`); }

// Set a parameter in the model and on the synth
function setParam(id, op, raw) {
  const where = src(id);
  if (where.kind !== "voice") {
    const c = where.m.set(id, op, raw); if (!c) return null;
    midi.sendChange(c);
    if (where.kind === "perf") {
      if (id === "partBank" || id === "partProgram") partVoiceChanged(op);
      // a new effect type loads that effect's default settings, as on the FS1R
      const kind = ["revType", "varType", "insType"].indexOf(id);
      if (kind >= 0) for (const d of S.perf.applyFxDefaults(kind)) midi.sendChange(d);
      savePerf();
    } else saveSys();
    return c;
  }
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

// The assistant sometimes uses a label ("Detune"), a bare word ("detune") or the wrong case for a parameter id.
// Map those to the real id; if nothing fits, suggest the nearest ids so it can correct itself.
const PSEUDO = ["ratio", "fixedHz", "noiseHz", "name"];
function resolveParam(name, hasOp, hasPart) {
  name = String(name || "").trim();
  if (!name) throw new Error("a change with no parameter name");
  if (PSEUDO.includes(name) || byId[name] || src(name)) return name;
  const norm = x => String(x).toLowerCase().replace(/[^a-z0-9]/g, "");
  const n = norm(name);
  const pseudo = PSEUDO.find(x => norm(x) === n); if (pseudo) return pseudo;
  const pools = [Object.values(byId), Object.values(PERF_INDEX), FX_KINDS.flatMap((_, k) => fxParams(S.perf, k))];
  const all = pools.flat();
  // operator params first when an op number was given
  const pref = hasOp ? "op" : hasPart ? "part" : null;
  const ordered = pref ? [...all.filter(p => p.scope === pref), ...all.filter(p => p.scope !== pref)] : all;
  for (const test of [p => norm(p.id) === n, p => norm(p.id) === "v" + n, p => norm(p.label) === n, p => norm(p.label) === n.replace(/^op\d*/, "")]) {
    const hit = ordered.find(test); if (hit) return hit.id;
  }
  const near = all.map(p => p.id).filter(id => norm(id).includes(n) || n.includes(norm(id).replace(/^[vu]/, ""))).slice(0, 5);
  throw new Error(`unknown parameter "${name}"${near.length ? ` — did you mean ${near.join(", ")}?` : ""}`);
}
// "Off"/"None"/"Bypass" for an effect type means its first entry (No Effect / Thru)
function listIndex(p, v) {
  const norm = x => String(x).toLowerCase().replace(/\s/g, "");
  let i = p.list.findIndex(x => norm(x) === norm(v));
  if (i < 0 && /^(off|none|noeffect|thru|through|bypass)$/.test(norm(v)) && /^(No Effect|Thru)$/.test(p.list[0])) i = 0;
  if (i < 0) i = p.list.findIndex(x => norm(x).startsWith(norm(v)) || norm(v).startsWith(norm(x)));
  if (i < 0) throw new Error(`${p.id}: "${v}" is not one of ${p.list.slice(0, 12).join(", ")}${p.list.length > 12 ? "…" : ""}`);
  return i;
}

// AI tool: apply a list of {param, op, value}
function aiApply(changes) {
  if (!S.aiBatch) pushUndo(); // during a chat reply, the snapshot was taken once when the reply started
  const log = [];
  const opName = op => op != null ? `Op${op + 1} ` : "";
  for (const c of changes) {
    try {
      c.param = resolveParam(c.param, c.op != null, c.part != null);
      const op = c.op != null ? c.op - 1 : null;
      if (c.param === "ratio" || c.param === "fixedHz" || c.param === "noiseHz") {
        if (op == null || op < 0 || op > 7) throw new Error(`${c.param} needs op 1-8`);
        const before = c.param === "noiseHz" ? S.voice.uFreqText(op) : S.voice.opFreqText(op);
        if (c.param === "noiseHz") {
          const [co, fi] = hzToCoarseFine(+c.value);
          setParam("uMode", op, 0); setParam("uCoarse", op, co); setParam("uFine", op, fi);
          log.push({ text: `${opName(op)}noise freq ${before} → ${S.voice.uFreqText(op)}`, id: "uCoarse", op });
        } else {
          const fixed = c.param === "fixedHz";
          const [co, fi] = fixed ? hzToCoarseFine(+c.value) : ratioToCoarseFine(+c.value);
          setParam("vMode", op, fixed ? 1 : 0); setParam("vCoarse", op, co); setParam("vFine", op, fi);
          log.push({ text: `${opName(op)}freq ${before} → ${S.voice.opFreqText(op)}${fixed ? "" : " (ratio)"}`, id: "vCoarse", op });
        }
        continue;
      }
      if (c.param === "name") { S.voice.name = String(c.value); log.push({ text: `Name → ${S.voice.name}` }); continue; }
      if (!byId[c.param]) {
        // performance, effect or part parameter
        const w = src(c.param);
        if (!w || w.kind === "sys") throw new Error(`unknown parameter "${c.param}"`);
        const part = w.p.scope === "part" ? (c.part != null ? c.part - 1 : midi.part) : 0;
        if (part < 0 || part > 3) throw new Error(`${c.param} needs part 1-4`);
        const before = S.perf.show(c.param, part);
        let v = c.value;
        if (w.p.list && typeof v === "string" && !/^-?\d+$/.test(v)) v = listIndex(w.p, v);
        else { v = Number(v); if (!Number.isFinite(v)) throw new Error(`${c.param}: value must be a number`); if (w.p.oneBased) v -= 1; if (w.p.center !== undefined) v += w.p.center; }
        setParam(c.param, part, v);
        log.push({ text: `${w.p.scope === "part" ? `Part ${part + 1} ` : ""}${w.p.label} ${before} → ${S.perf.show(c.param, part)}`, id: c.param, op: part });
        continue;
      }
      const p = byId[c.param];
      if (p.scope === "op" && (op == null || op < 0 || op > 7)) throw new Error(`${c.param} needs op 1-8`);
      const o = p.scope === "op" ? op : 0;
      const before = S.voice.show(p.id, o);
      const val = p.list && typeof c.value === "string" && !/^-?\d+$/.test(c.value) ? p.list[listIndex(p, c.value)] : c.value;
      setParam(p.id, o, toRaw(p, val));
      const after = S.voice.show(p.id, o);
      log.push({ text: `${p.scope === "op" ? opName(o) : ""}${p.label} ${before} → ${after}`, id: p.id, op: o });
    } catch (e) { log.push({ text: "⚠ " + e.message, error: true }); }
  }
  renderEditor(); renderHeader();
  setTimeout(() => log.forEach(l => l.id && flash(l.id, l.op, false)), 30);
  return log;
}
// ------------------------------------------------------------------ controls
const COLORS = { osc: "var(--c-osc)", lvl: "var(--c-lvl)", env: "var(--c-env)", noise: "var(--c-noise)", mod: "var(--c-lfo)" };
const KNOB_A0 = -225, KNOB_SWEEP = 270;

function knobArc(frac, r = 22, c = 28) {
  const rad = d => d * Math.PI / 180, pt = d => [c + r * Math.cos(rad(d)), c + r * Math.sin(rad(d))];
  const arc = (d1, d2) => { const [x1, y1] = pt(d1), [x2, y2] = pt(d2); return `M${x1.toFixed(1)} ${y1.toFixed(1)} A${r} ${r} 0 ${d2 - d1 > 180 ? 1 : 0} 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`; };
  const a = KNOB_A0 + frac * KNOB_SWEEP, ind = [c + (r - 8) * Math.cos(rad(a)), c + (r - 8) * Math.sin(rad(a))];
  return { track: arc(KNOB_A0, KNOB_A0 + KNOB_SWEEP), val: frac > 0.003 ? arc(KNOB_A0, a) : "M0 0", ix: ind[0].toFixed(1), iy: ind[1].toFixed(1) };
}
function knobFrac(p, raw) {
  // bipolar params fill from the centre
  if (p.center !== undefined) return { from: (p.center - p.min) / (p.max - p.min), to: (raw - p.min) / (p.max - p.min) };
  return { from: 0, to: (raw - p.min) / (p.max - p.min) };
}
function knobSvgHTML(p, raw) {
  const f = knobFrac(p, raw), k = knobArc(f.to);
  let val = k.val;
  if (p.center !== undefined) {
    const a = Math.min(f.from, f.to), b = Math.max(f.from, f.to);
    const ka = knobArc(a), kb = knobArc(b);
    // draw the arc between centre and value
    const rad = d => d * Math.PI / 180, pt = d => [28 + 22 * Math.cos(rad(d)), 28 + 22 * Math.sin(rad(d))];
    const d1 = KNOB_A0 + a * KNOB_SWEEP, d2 = KNOB_A0 + b * KNOB_SWEEP, [x1, y1] = pt(d1), [x2, y2] = pt(d2);
    val = b - a > 0.003 ? `M${x1.toFixed(1)} ${y1.toFixed(1)} A22 22 0 ${d2 - d1 > 180 ? 1 : 0} 1 ${x2.toFixed(1)} ${y2.toFixed(1)}` : "M0 0";
    void ka; void kb;
  }
  return `<svg viewBox="0 0 56 56" aria-hidden="true"><circle cx="28" cy="28" r="17" class="kcap"/><path d="${k.track}" class="ktrack"/><path d="${val}" class="kval"/><line x1="28" y1="28" x2="${k.ix}" y2="${k.iy}" class="kind"/></svg>`;
}
function control(id, op = 0, opts = {}) {
  const { p } = src(id), raw = getVal(id, op);
  if (p.dynList === "ctlDest") p.list = ctlDestList(S.perf);
  const label = opts.label ?? p.label;
  if (p.list) {
    if (p.list.length <= 4 && !opts.select) {
      const seg = h("div", { class: "seg", role: "group", "aria-label": label, "data-id": id, "data-op": op });
      p.list.forEach((t, i) => seg.append(h("button", { type: "button", class: i === raw ? "on" : "", "data-v": i, "aria-pressed": i === raw ? "true" : "false" }, t)));
      return h("div", { class: "ctl segctl", "data-id": id, "data-op": op }, label ? h("span", { class: "lbl" }, label) : null, seg);
    }
    const sel = h("select", { "data-id": id, "data-op": op, "aria-label": label || p.label });
    p.list.forEach((t, i) => sel.append(h("option", { value: i, selected: i === raw }, t)));
    return h("div", { class: "ctl selctl", "data-id": id, "data-op": op }, label ? h("span", { class: "lbl" }, label) : null, sel);
  }
  const size = opts.size || "md";
  const k = h("div", {
    class: `knob ${size}`, tabindex: 0, role: "slider", "aria-label": p.label + (p.scope === "op" ? ` op ${op + 1}` : ""),
    "aria-valuemin": p.min, "aria-valuemax": p.max, "aria-valuenow": raw, "aria-valuetext": showVal(id, op),
    "data-id": id, "data-op": op, style: `--kc:${opts.color || COLORS.osc}`,
  });
  k.innerHTML = knobSvgHTML(p, raw);
  k.append(h("output", {}, showVal(id, op)));
  if (label) k.append(h("span", { class: "lbl" }, label));
  return k;
}
function updateControl(id, op) {
  const { p } = src(id), raw = getVal(id, op), txt = showVal(id, op);
  $$(`[data-id="${id}"][data-op="${op}"]`).forEach(el => {
    if (el.classList.contains("knob")) {
      el.querySelector("svg").outerHTML = knobSvgHTML(p, raw);
      el.querySelector("output").textContent = txt;
      el.setAttribute("aria-valuenow", raw); el.setAttribute("aria-valuetext", txt);
    } else if (el.tagName === "SELECT") el.value = raw;
    else if (el.classList.contains("seg")) $$("button", el).forEach(b => { const on = +b.dataset.v === raw; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); });
  });
}
const STRUCTURAL = ["algorithm", "vMode", "vForm", "uMode", "vLevel", "uLevel", "revType", "varType", "insType", "fseqBank", "partBank"];
function change(id, op, raw, { live = false } = {}) {
  const p = src(id).p;
  raw = Math.max(p.min, Math.min(p.max, Math.round(raw)));
  if (raw === getVal(id, op)) { S.last = { id, op }; updatePanel(); return; } // nothing would change: keep undo/redo as they are
  if (!S._dragUndo) { pushUndo(); S._dragUndo = true; }
  S.last = { id, op };
  if (!setParam(id, op, raw)) { updatePanel(); return; }
  updateControl(id, op);
  updatePanel();
  liveRefresh(id, op);
  if (!live) endChange(id);
}
function endChange(id) {
  S._dragUndo = false;
  if (id && (STRUCTURAL.includes(id) || /Dest$/.test(id))) renderEditor();
  renderHeader();
}

// Knob dragging / wheel / keys (delegated on the editor)
function bindKnobs(root) {
  let drag = null;
  root.addEventListener("pointerdown", e => {
    // only the dial itself grabs the pointer, not the value or name
    const k = e.target.closest(".knob"); if (!k || e.button !== 0 || !e.target.closest("svg")) return;
    e.preventDefault(); k.focus(); k.setPointerCapture(e.pointerId);
    drag = { k, id: k.dataset.id, op: +k.dataset.op, y: e.clientY, raw: getVal(k.dataset.id, +k.dataset.op) };
    k.classList.add("drag");
  });
  root.addEventListener("pointermove", e => {
    if (!drag) return;
    const p = src(drag.id).p, span = p.max - p.min;
    const px = e.shiftKey ? 600 : Math.max(120, Math.min(220, span * 3)); // pixels for the full range; shift = fine
    const raw = Math.round(drag.raw + (drag.y - e.clientY) * span / px);
    change(drag.id, drag.op, Math.max(p.min, Math.min(p.max, raw)), { live: true });
  });
  const end = () => { if (!drag) return; drag.k.classList.remove("drag"); endChange(drag.id); drag = null; };
  root.addEventListener("pointerup", end); root.addEventListener("pointercancel", end);
  // Scroll wheel: a dial only takes over when the wheel gesture starts on it.
  // A page scroll that passes over a dial keeps scrolling the page.
  let pageScrollUntil = 0, wheelAcc = 0, wheelKnob = null;
  root.addEventListener("wheel", e => {
    const k = e.target.closest(".knob"), onDial = k && e.target.closest("svg");
    const now = performance.now();
    if (!onDial || (now < pageScrollUntil && wheelKnob !== k)) { pageScrollUntil = now + 350; wheelKnob = null; wheelAcc = 0; return; }
    e.preventDefault();
    if (wheelKnob !== k) { wheelKnob = k; wheelAcc = 0; }
    pageScrollUntil = now + 350;
    // normalise mouse wheels (big deltas) and trackpads (many small ones): ~40px per step
    wheelAcc += e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY;
    const steps = Math.trunc(wheelAcc / 40); if (!steps) return;
    wheelAcc -= steps * 40;
    const id = k.dataset.id, op = +k.dataset.op;
    change(id, op, getVal(id, op) - steps);
  }, { passive: false });
  root.addEventListener("keydown", e => {
    const k = e.target.closest(".knob"); if (!k) return;
    const id = k.dataset.id, op = +k.dataset.op, p = src(id).p, v = getVal(id, op);
    const step = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10 }[e.key];
    if (step) { e.preventDefault(); change(id, op, v + step); }
    else if (e.key === "Home") { e.preventDefault(); change(id, op, p.min); }
    else if (e.key === "End") { e.preventDefault(); change(id, op, p.max); }
  });
  root.addEventListener("dblclick", async e => {
    const k = e.target.closest(".knob"); if (!k) return;
    const id = k.dataset.id, op = +k.dataset.op, p = src(id).p;
    const v = await askText(`${p.label}`, String(fromRaw(p, getVal(id, op))), `Type a value (${rangeText(p)})`);
    if (v == null || v === "") return;
    try { change(id, op, toRaw(p, v)); } catch (err) { status(err.message, "err"); }
  });
  root.addEventListener("click", e => {
    const t = e.target.closest(".tgl"); if (t) { change(t.dataset.id, +t.dataset.op, getVal(t.dataset.id, +t.dataset.op) ? 0 : 1); t.classList.toggle("on", !!getVal(t.dataset.id, +t.dataset.op)); return; }
    const b = e.target.closest(".seg button"); if (!b) return;
    const seg = b.closest(".seg"); change(seg.dataset.id, +seg.dataset.op, +b.dataset.v);
  });
  root.addEventListener("change", e => {
    const s = e.target; if (s.tagName !== "SELECT" || !s.dataset.id) return;
    change(s.dataset.id, +s.dataset.op, +s.value);
  });
}

// light updates while dragging
function liveRefresh(id, op) {
  if (id === "vCoarse" || id === "vFine" || id === "vMode") $$(`[data-freq="${op}"]`).forEach(el => el.textContent = S.voice.opFreqText(op));
  if (id === "uCoarse" || id === "uFine") $$(`[data-ufreq="${op}"]`).forEach(el => el.textContent = S.voice.uFreqText(op));
  for (const [kind, spec] of Object.entries(EG)) {
    if ([...spec.L, ...spec.T, spec.start, spec.hold].includes(id)) $$(`.egwrap[data-eg="${kind}"]`).forEach(w => drawEg(w));
  }
  if (id === "algorithm" || id === "feedback" || id === "vLevel") { const a = $("#algo-svg"); if (a) a.replaceWith(algoSvg()); }
}

// ------------------------------------------------------------------ jump to a control
const FX_KINDS_TAB = ["reverb", "variation", "insertion"];
const TAB_FOR_GROUP = { Voice: "overview", "Pitch EG": "common", LFO: "common", Filter: "common", "Filter EG": "common", Levels: "common", "Formant Knob": "knobs", "FM Knob": "knobs", Fseq: "knobs" };
function controlEl(id, op) {
  return $$(`#editor [data-id="${id}"][data-op="${op}"]`).find(el => el.classList.contains("knob") || el.classList.contains("seg") || el.tagName === "SELECT") || null;
}
function flash(id, op, scroll = true) {
  const el = controlEl(id, op); if (!el) return false;
  if (scroll) el.scrollIntoView({ block: "center", behavior: "smooth" });
  el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash");
  setTimeout(() => el.classList.remove("flash"), 2200);
  return true;
}
function reveal(id, op = 0) {
  const where = src(id); if (!where) return;
  const p = where.p;
  if (where.kind === "sys") S.tab = "system";
  else if (where.kind === "perf") S.tab = p.kind !== undefined ? FX_KINDS_TAB[p.kind] : p.scope === "part" ? "parts" : ({ Controllers: "controllers", Reverb: "reverb", Variation: "variation", Insertion: "insertion", EQ: "eq" })[p.group] || "fseq";
  else if (p.scope === "op") { S.tab = "operator"; S.op = op; }
  else S.tab = TAB_FOR_GROUP[p.group] || "overview";
  renderEditor();
  if (!controlEl(id, op) && p.scope === "op" && !S.more) { S.more = true; store.set("fs1r.more", true); renderEditor(); }
  requestAnimationFrame(() => flash(id, op));
}

// ------------------------------------------------------------------ hover hints
function showHint(el) {
  const bar = $("#hintbar"); if (!S.hints || !bar) return;
  let title = "", text = "";
  if (el?.dataset.hint) { title = el.dataset.hintTitle || ""; text = el.dataset.hint; }
  else if (el?.dataset.id && src(el.dataset.id)) { const p = src(el.dataset.id).p; title = p.label; text = byId[p.id] ? hintFor(p) : (p.hint || `${p.label}.`); }
  if (!text) { title = "hints on"; text = "Hover over any control to see what it does. Drag knobs up and down (hold Shift for fine steps), scroll on them, or double-click to type a value."; }
  $("#hint-title").textContent = title; $("#hint-text").textContent = text;
}
function bindHints() {
  document.addEventListener("mouseover", e => {
    if (!S.hints) return;
    showHint(e.target.closest("[data-id], [data-hint]"));
  });
  document.addEventListener("focusin", e => { if (S.hints) showHint(e.target.closest("[data-id], [data-hint]")); });
}
function setHints(on) {
  S.hints = on; store.set("fs1r.hints", on);
  $("#hintbar").hidden = !on; $("#hints").setAttribute("aria-pressed", on); $("#hints").classList.toggle("on", on);
  if (on) showHint(null);
}

// ------------------------------------------------------------------ in-app text dialog (Electron has no prompt())
function askText(title, value = "", help = "") {
  return new Promise(resolve => {
    const d = $("#askdlg");
    $("#ask-title").textContent = title; $("#ask-help").textContent = help;
    const inp = $("#ask-input"); inp.value = value;
    d.returnValue = "";
    d.onclose = () => resolve(d.returnValue === "ok" ? inp.value : null);
    d.showModal(); inp.select();
  });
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
function algoSvg() {
  const a = S.voice.algorithm, L = algoLayout(a);
  const cw = 40, rh = 42, bw = 26;
  const W = Math.max(L.cols * cw + 24, 140), H = (L.maxL + 1) * rh + 30;
  const px = o => 12 + L.x[o] * cw + cw / 2, py = o => H - 28 - L.level[o] * rh;
  const svg = sv("svg", { viewBox: `0 0 ${W} ${H}`, class: "algo", id: "algo-svg", role: "img", "aria-label": `Algorithm ${a.n}` });
  for (const [m, t] of a.edges) svg.append(sv("line", { x1: px(m), y1: py(m) + bw / 2, x2: px(t), y2: py(t) - bw / 2, class: "edge" }));
  for (const o of a.carriers) svg.append(sv("line", { x1: px(o), y1: py(o) + bw / 2, x2: px(o), y2: H - 10, class: "edge" }));
  svg.append(sv("line", { x1: 8, y1: H - 10, x2: W - 8, y2: H - 10, class: "edge" }));
  if (a.fb) {
    const [f, t] = a.fb, x0 = px(f) + bw / 2, x1 = x0 + 7;
    svg.append(sv("path", { d: `M${x0} ${py(f) + 4} H${x1} V${py(t) - bw / 2 - 5} H${px(t)} V${py(t) - bw / 2}`, class: "fb" }));
  }
  for (let o = 1; o <= 8; o++) {
    const silent = S.voice.get("vLevel", o - 1) === 0, carrier = a.carriers.includes(o);
    const g = sv("g", { class: `opbox ${carrier ? "car" : "mod"} ${silent ? "silent" : ""} ${S.op === o - 1 ? "sel" : ""}`, "data-op": o - 1 });
    g.append(sv("rect", { x: px(o) - bw / 2, y: py(o) - bw / 2, width: bw, height: bw, rx: 5 }));
    const t = sv("text", { x: px(o), y: py(o) + 6 }); t.textContent = o; g.append(t);
    svg.append(g);
  }
  svg.addEventListener("click", e => { const g = e.target.closest(".opbox"); if (g) { S.op = +g.dataset.op; S.tab = "operator"; renderEditor(); } });
  return svg;
}

// ---- draggable envelopes
const EG = {
  v: { L: ["vL1", "vL2", "vL3", "vL4"], T: ["vT1", "vT2", "vT3", "vT4"], start: "vL4", hold: "vHold", max: 99 },
  u: { L: ["uL1", "uL2", "uL3", "uL4"], T: ["uT1", "uT2", "uT3", "uT4"], start: "uL4", hold: "uHold", max: 99 },
  peg: { L: ["pegL1", "pegL2", "pegL3", "pegL4"], T: ["pegT1", "pegT2", "pegT3", "pegT4"], start: "pegL0", max: 100, center: true },
  feg: { L: ["fegL1", "fegL2", "fegL3", "fegL4"], T: ["fegT1", "fegT2", "fegT3", "fegT4"], start: "fegL4", max: 100, center: true },
};
const EGW = 640, EGH = 170, EGTOP = 16, EGBOT = 156;
function egGeom(kind, op) {
  const s = EG[kind], g = id => S.voice.get(id, kind === "v" || kind === "u" ? op : 0);
  const Y = l => EGBOT - (l / s.max) * (EGBOT - EGTOP), tw = t => 14 + t * 1.3;
  const x0 = 12, xh = x0 + (s.hold ? g(s.hold) * 0.5 : 0);
  const pts = [], starts = [];
  let x = xh;
  for (let i = 0; i < 3; i++) { starts.push(x); x += tw(g(s.T[i])); pts.push([x, Y(g(s.L[i]))]); }
  const susEnd = x + 80; starts.push(susEnd);
  const xr = Math.min(EGW - 12, susEnd + tw(g(s.T[3]))); pts.push([xr, Y(g(s.L[3]))]);
  const startY = Y(g(s.start));
  const line = [[x0, startY], [xh, startY], pts[0], pts[1], pts[2], [susEnd, pts[2][1]], pts[3]];
  return { pts, starts, line, susX: [pts[2][0], susEnd], Y, s };
}
function egEditor(kind, op = 0) {
  const w = h("div", { class: "egwrap", "data-eg": kind, "data-op": op, "data-hint": "Drag a point: up/down sets its level, left/right sets its time. Times are FS1R times: further right = slower.", "data-hint-title": "envelope" });
  const svg = sv("svg", { viewBox: `0 0 ${EGW} ${EGH}`, class: "eg", role: "img", "aria-label": "Envelope editor" });
  w.append(svg); drawEg(w);
  let drag = null;
  svg.addEventListener("pointerdown", e => {
    const hnd = e.target.closest(".handle"); if (!hnd) return;
    e.preventDefault(); svg.setPointerCapture(e.pointerId); pushUndo(); S._dragUndo = true;
    drag = +hnd.dataset.i; w.classList.add("drag");
  });
  svg.addEventListener("pointermove", e => {
    if (drag == null) return;
    const r = svg.getBoundingClientRect(), px = (e.clientX - r.left) / r.width * EGW, py = (e.clientY - r.top) / r.height * EGH;
    const G = egGeom(kind, op), s = G.s, o = kind === "v" || kind === "u" ? op : 0;
    const lvl = Math.round(Math.max(0, Math.min(s.max, (EGBOT - py) / (EGBOT - EGTOP) * s.max)));
    const t = Math.round(Math.max(0, Math.min(99, (px - G.starts[drag] - 14) / 1.3)));
    for (const [id, v] of [[s.L[drag], lvl], [s.T[drag], t]]) if (setParam(id, o, v)) { updateControl(id, o); }
    $$(`.egwrap[data-eg="${kind}"]`).forEach(x => drawEg(x));
  });
  const end = () => { if (drag == null) return; drag = null; w.classList.remove("drag"); endChange(); };
  svg.addEventListener("pointerup", end); svg.addEventListener("pointercancel", end);
  return w;
}
function drawEg(w) {
  const kind = w.dataset.eg, op = +w.dataset.op, svg = w.querySelector("svg"), G = egGeom(kind, op);
  const d = G.line.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
  svg.replaceChildren(
    sv("line", { x1: 0, x2: EGW, y1: EGBOT, y2: EGBOT, class: "base" }),
    ...(G.s.center ? [sv("line", { x1: 0, x2: EGW, y1: G.Y(G.s.max / 2), y2: G.Y(G.s.max / 2), class: "mid" })] : []),
    sv("line", { x1: G.susX[0], x2: G.susX[0], y1: 8, y2: EGBOT, class: "mid" }),
    sv("line", { x1: G.susX[1], x2: G.susX[1], y1: 8, y2: EGBOT, class: "mid" }),
    (() => { const t = sv("text", { x: (G.susX[0] + G.susX[1]) / 2, y: 22, class: "egtxt" }); t.textContent = "key held"; return t; })(),
    sv("path", { d: d + ` L${G.line[G.line.length - 1][0].toFixed(1)} ${EGBOT} L12 ${EGBOT} Z`, class: "envfill" }),
    sv("path", { d, class: "env" }),
    ...G.pts.flatMap((p, i) => {
      const lab = sv("text", { x: p[0], y: p[1] < 46 ? p[1] + 28 : p[1] - 16, class: "egtxt num" }); lab.textContent = i + 1;
      return [sv("circle", { cx: p[0], cy: p[1], r: 10, class: "handle", "data-i": i }), lab];
    }),
  );
}

// ------------------------------------------------------------------ editor tabs
function card(title, color, ...kids) {
  return h("section", { class: "card" }, h("h2", {}, h("span", { class: "dot", style: `background:${color}` }), title), ...kids);
}
function row(...kids) { return h("div", { class: "krow" }, ...kids); }
function lcd(text, sub, attrs = {}) { return h("div", { class: "lcd", ...attrs }, h("span", { class: "big" }, text), sub ? h("span", { class: "sub" }, sub) : null); }

function renderOverview() {
  const v = S.voice, a = v.algorithm;
  const algoNav = h("div", { class: "algo-nav" },
    h("button", { class: "icon", "aria-label": "Previous algorithm", onclick: () => stepAlgo(-1) }, "‹"),
    h("span", { class: "lcdnum" }, "alg ", String(a.n).padStart(2, "0")),
    h("button", { class: "icon", "aria-label": "Next algorithm", onclick: () => stepAlgo(1) }, "›"));
  const left = card("algorithm", COLORS.osc,
    h("div", { class: "screen", "data-hint": "How the 8 operators connect. Ops on the bottom line are carriers you hear; ops above are modulators that change their tone. The orange loop is feedback. Click an op to edit it.", "data-hint-title": "algorithm" }, algoNav, algoSvg()),
    h("div", { class: "algo-ctl" }, control("feedback", 0, { color: COLORS.lvl, size: "sm" }), control("noteShift", 0, { size: "sm" })));

  const rows = [];
  for (let op = 0; op < 8; op++) {
    const carrier = a.carriers.includes(op + 1);
    const role = carrier ? "out" : "→ " + a.edges.filter(e => e[0] === op + 1).map(e => e[1]).join(",");
    rows.push(h("tr", { class: (isSilenced(op) ? "muted " : "") + (S.op === op ? "sel" : "") },
      h("td", {}, h("button", { class: "opkey sm " + (carrier ? "car" : "mod"), "aria-label": `Edit operator ${op + 1}`, onclick: () => { S.op = op; S.tab = "operator"; renderEditor(); } }, op + 1)),
      h("td", { class: "role" }, role, a.fb && a.fb[0] === op + 1 ? h("span", { class: "fbtag", title: "Feedback source" }, "fb") : null),
      h("td", { class: "lcdnum", "data-freq": op }, v.opFreqText(op)),
      h("td", {}, control("vForm", op, { label: "", select: true })),
      h("td", {}, control("vLevel", op, { label: "", size: "xs", color: COLORS.lvl })),
      h("td", {}, control("uLevel", op, { label: "", size: "xs", color: COLORS.noise })),
      h("td", { class: "ms" },
        h("button", { class: "tog" + (S.muted.has(op) ? " on" : ""), "aria-pressed": S.muted.has(op), "aria-label": `Mute op ${op + 1}`, onclick: () => { S.muted.has(op) ? S.muted.delete(op) : S.muted.add(op); applyMutes(); renderEditor(); } }, "m"),
        h("button", { class: "tog" + (S.solo === op ? " on" : ""), "aria-pressed": S.solo === op, "aria-label": `Solo op ${op + 1}`, onclick: () => { S.solo = S.solo === op ? null : op; applyMutes(); renderEditor(); } }, "s"))));
  }
  const table = h("table", { class: "ops" },
    h("thead", {}, h("tr", {}, h("th", {}, "op"), h("th", { title: "Carriers go to the output; modulators feed the listed ops" }, "to"), h("th", {}, "freq"), h("th", {}, "form"), h("th", {}, "level"), h("th", {}, "noise"), h("th", {}, ""))),
    h("tbody", {}, rows));
  const opsCard = card("operators", COLORS.lvl, h("div", { class: "tablewrap" }, table));
  // voice category sits in the operators card's title line, to keep the overview within one screen
  opsCard.querySelector("h2").append(h("span", { class: "h2ctl" }, control("category", 0, { select: true })));
  return h("div", { class: "overview" }, left, opsCard);
}
function stepAlgo(d) { change("algorithm", 0, (S.voice.get("algorithm") + d + 88) % 88); }

function renderOperator() {
  const op = S.op, v = S.voice, a = v.algorithm, isCar = a.carriers.includes(op + 1);
  const keys = h("div", { class: "opkeys", role: "group", "aria-label": "Operator" }, [...Array(8)].map((_, i) => {
    const car = a.carriers.includes(i + 1);
    return h("button", { class: `opkey ${car ? "car" : "mod"} ${i === op ? "on" : ""} ${v.get("vLevel", i) === 0 ? "silent" : ""}`, "aria-pressed": i === op, "aria-label": `Operator ${i + 1}`, onclick: () => { S.op = i; renderEditor(); } }, i + 1);
  }));
  const targets = a.edges.filter(e => e[0] === op + 1).map(e => e[1]);
  const head = h("div", { class: "ophead" },
    h("h1", {}, `operator ${op + 1}`),
    h("span", { class: "badge " + (isCar ? "car" : "mod") }, isCar ? "carrier" : `modulator → op ${targets.join(", ")}`),
    h("span", { class: "dim" }, isCar ? "its level sets loudness" : "its level shapes brightness"), keys);

  const fixed = v.get("vMode", op) === 1, form = v.get("vForm", op);
  const freqIn = h("input", { class: "freqin", type: "text", value: "", placeholder: fixed ? "type Hz" : "type ratio", "aria-label": fixed ? "Frequency in Hz" : "Frequency ratio" });
  freqIn.addEventListener("change", () => {
    const n = parseFloat(freqIn.value); if (!Number.isFinite(n)) return;
    pushUndo(); S._dragUndo = true;
    const [c, f] = fixed ? hzToCoarseFine(n) : ratioToCoarseFine(n);
    setParam("vCoarse", op, c); setParam("vFine", op, f); endChange(); renderEditor();
  });
  const osc = card("oscillator", COLORS.osc,
    h("div", { class: "cardtop" }, control("vMode", op, { label: "" })),
    h("div", { class: "lcd" }, h("span", { class: "big", "data-freq": op }, v.opFreqText(op)), h("span", { class: "sub" }, fixed ? "fixed" : "ratio"), freqIn),
    row(control("vCoarse", op), control("vFine", op), control("vDetune", op)),
    h("span", { class: "lbl block" }, "spectral form"),
    formPicker(op),
    form !== 0 ? row(control("vBandRatio", op, { label: form === 7 ? "Bandwidth" : form >= 5 ? "Resonance" : "Band" }), control("vSkirt", op)) : null);

  const lvl = card("level", COLORS.lvl,
    row(control("vLevel", op, { size: "lg", color: COLORS.lvl, label: "Output" }), control("vVel", op, { color: COLORS.lvl, label: "Velocity" }), control("vRDepth", op, { color: COLORS.lvl, label: "Key scale" })),
    h("h2", { class: "sub2" }, h("span", { class: "dot", style: `background:${COLORS.noise}` }), "noise (unvoiced)"),
    row(control("uLevel", op, { size: "sm", color: COLORS.noise, label: "Level" }), control("uBw", op, { size: "sm", color: COLORS.noise, label: "Width" }), control("uRes", op, { size: "sm", color: COLORS.noise, label: "Reso" }), control("uCoarse", op, { size: "sm", color: COLORS.noise, label: "Octave" })),
    h("div", { class: "lcd small" }, h("span", { class: "big", "data-ufreq": op }, v.uFreqText(op)), h("span", { class: "sub" }, "noise centre")),
    control("uMode", op, { label: "" }));

  const env = card("envelope", COLORS.env, h("span", { class: "dim right" }, "drag the points"),
    egEditor("v", op), egKnobs("v", op, COLORS.env),
    row(control("vHold", op, { size: "sm", color: COLORS.env }), control("vTimeScale", op, { size: "sm", color: COLORS.env })));

  const moreBtn = h("button", { class: "more", "aria-expanded": S.more, onclick: () => { S.more = !S.more; store.set("fs1r.more", S.more); renderEditor(); } },
    S.more ? "− less" : "+ more", h("span", { class: "dim" }, "  level scaling · sensitivity · freq EG · noise envelope"));
  const more = S.more ? h("div", { class: "cols" },
    card("level scaling", COLORS.lvl, row(control("vBreak", op, { size: "sm", color: COLORS.lvl, label: "break point" }), control("vLDepth", op, { size: "sm", color: COLORS.lvl, label: "left depth" }), control("vRDepth", op, { size: "sm", color: COLORS.lvl, label: "right depth" })),
      control("vLCurve", op, { label: "left curve" }), control("vRCurve", op, { label: "right curve" })),
    card("sensitivity", COLORS.mod, row(...["vPms", "vAms", "vFms", "vFreqVel", "vFreqBias", "vBwBias", "vEgBias"].map(id => control(id, op, { size: "sm", color: COLORS.mod })))),
    card("frequency EG · extras", COLORS.osc, row(...["vFegInit", "vFegAtkVal", "vFegAtkTime", "vFegDecTime", "vTranspose", "vNoteScale"].map(id => control(id, op, { size: "sm", label: byId[id].label.replace(/^Freq EG /, "") }))),
      control("vKeySync", op), control("vFseqTrack", op, { select: true })),
    card("noise envelope & detail", COLORS.noise, egEditor("u", op),
      egKnobs("u", op, COLORS.noise),
      row(...["uFine", "uSkirt", "uTranspose", "uNoteScale", "uHold", "uTimeScale", "uVel", "uLevelKs", "uAms", "uFms", "uFreqVel", "uFreqBias", "uBwBias", "uEgBias", "uFegInit", "uFegAtkVal", "uFegAtkTime", "uFegDecTime"].map(id => control(id, op, { size: "sm", color: COLORS.noise }))))) : null;

  return h("div", { class: "oppage" }, head, h("div", { class: "opgrid" }, osc, lvl), env, moreBtn, more);
}
function formPicker(op) {
  const raw = S.voice.get("vForm", op);
  return h("div", { class: "seg forms", role: "group", "aria-label": "Spectral form", "data-id": "vForm", "data-op": op },
    WAVES.map((w, i) => h("button", { type: "button", class: i === raw ? "on" : "", "data-v": i, "aria-pressed": i === raw ? "true" : "false" }, w)));
}

// FS1R EG: T1 attack to L1, T2 to L2, T3 to L3 (held while the key is down), T4 release to L4
const EG_T = ["attack time", "decay 1 time", "decay 2 time", "release time"];
const EG_L = ["attack level", "decay 1 level", "sustain level", "release level"];
function egKnobs(prefix, op, color, startId) {
  const o = prefix === "v" || prefix === "u" ? op : 0;
  const cols = [];
  if (startId) cols.push([null, control(startId, o, { size: "xs", color, label: "start level" })]);
  for (let i = 0; i < 4; i++) cols.push([control(prefix + "T" + (i + 1), o, { size: "xs", color, label: EG_T[i] }), control(prefix + "L" + (i + 1), o, { size: "xs", color, label: EG_L[i] })]);
  return h("div", { class: "egknobs", style: `grid-template-columns:repeat(${cols.length},minmax(0,1fr))` },
    cols.map(c => c[0] || h("span")), cols.map(c => c[1]));
}
function groupKnobs(g, color, size = "md", strip = null) { return row(...COMMON.filter(p => p.group === g).map(p => control(p.id, 0, { color, size, label: strip ? p.label.replace(strip, "") : undefined }))); }
function knobsFor(ids, color, size, strip) { return row(...ids.map(id => control(id, 0, { color, size, label: strip ? byId[id].label.replace(strip, "") : undefined }))); }
function renderCommon() {
  const peg = COMMON.filter(p => p.group === "Pitch EG" && !/^peg[LT]\d$/.test(p.id));
  const feg = COMMON.filter(p => p.group === "Filter EG" && !/^feg[LT]\d$/.test(p.id));
  return h("div", { class: "cols" },
    card("pitch EG", COLORS.env, egEditor("peg"),
      egKnobs("peg", 0, COLORS.env, "pegL0"),
      row(...peg.sort((x, y) => !!x.list - !!y.list).map(p => control(p.id, 0, { size: "sm", color: COLORS.env, label: p.label.replace(/^Pitch EG /, "") })))),
    card("lfo", COLORS.mod,
      h("span", { class: "lbl block" }, "lfo 1 · vibrato, tremolo, formant wobble"), knobsFor(["lfo1Speed", "lfo1Delay", "lfo1Pmd", "lfo1Amd", "lfo1Fmd"], COLORS.mod, "sm", /^LFO1 /),
      row(control("lfo1Wave", 0, { label: "wave", select: true }), control("lfo1Sync", 0, { label: "key sync" })),
      h("span", { class: "lbl block" }, "lfo 2 · moves the filter"), knobsFor(["lfo2Speed"], COLORS.mod, "sm", /^LFO2 /),
      row(control("lfo2Wave", 0, { label: "wave", select: true }), control("lfo2Phase", 0, { label: "phase" }), control("lfo2Sync", 0, { label: "key sync" }))),
    card("filter", COLORS.osc, h("p", { class: "dim" }, "Only acts when the part's Filter Sw is on (set on the FS1R: EDIT › PART › Filter Sw)."), groupKnobs("Filter", COLORS.osc, "sm", /^Cutoff (?=LFO|Key)/)),
    card("filter EG", COLORS.env, egEditor("feg"),
      egKnobs("feg", 0, COLORS.env),
      row(...feg.map(p => control(p.id, 0, { size: "sm", color: COLORS.env, label: p.label.replace(/^(Filter )?EG /, "") })))),
    card("carrier level correction", COLORS.lvl, h("p", { class: "dim" }, "Turns carriers down when many play at once and clip."), groupKnobs("Levels", COLORS.lvl, "sm", / Carrier Level Corr$/)));
}
function renderKnobs() {
  const knob = name => {
    const k = name.toLowerCase(), rows = [];
    for (let i = 1; i <= 5; i++) rows.push(h("div", { class: "knobrow" }, h("span", { class: "lcdnum" }, i),
      control(`${k}Ctl${i}Dest`, 0, { label: "" }), control(`${k}Ctl${i}Uv`, 0, { label: "" }), control(`${k}Ctl${i}Op`, 0, { size: "xs", label: "op" }), control(`${k}Ctl${i}Depth`, 0, { size: "xs", label: "depth", color: COLORS.lvl })));
    return card(`${name.toLowerCase()} knob`, COLORS.mod, h("p", { class: "dim" }, `What the FS1R's ${name.toUpperCase()} knob (and its MIDI controller) moves in this voice.`), ...rows);
  };
  const fseq = h("div", { class: "fseqgrid" }, [...Array(8)].map((_, i) => h("div", { class: "fseqcol" }, h("span", { class: "lcdnum" }, i + 1), control(`fseqV${i + 1}`, 0, { label: "" }), control(`fseqU${i + 1}`, 0, { label: "" }))));
  return h("div", { class: "cols" }, knob("Formant"), knob("FM"),
    card("fseq switches", COLORS.env, h("p", { class: "dim" }, "Which operators follow the formant sequence (Fseq). Top row voiced, bottom row noise."), fseq));
}


// ------------------------------------------------------------------ performance, effects, system pages
function toggle(id, op, label) {
  const on = getVal(id, op) === 1;
  return h("button", { type: "button", class: "tgl" + (on ? " on" : ""), "data-id": id, "data-op": op, "aria-pressed": on, "data-tgl": "1" }, label);
}
function partHeads() {
  return [...Array(4)].map((_, p) => h("button", { class: "parthead" + (midi.part === p ? " on" : ""), "aria-pressed": midi.part === p, title: "Edit this part's voice", onclick: () => selectPart(p) },
    h("span", { class: "lcdnum" }, "part " + (p + 1)), h("span", { class: "dim" }, `${S.perf.show("partBank", p)} ${S.perf.get("partBank", p) ? S.perf.show("partProgram", p) : ""}`), partVoiceName(p)));
}
function selectPart(p) {
  midi.part = p; $("#part").value = p + 1; store.set("fs1r.part", p + 1);
  renderEditor(); renderPanelSafe(); loadPartVoice(p);
}
// Bring part p's voice into the voice editor: from the FS1R's edit buffer if connected (includes unsaved edits),
// otherwise from the library copy of the voice the part points at.
async function loadPartVoice(p) {
  if (midi.ready) {
    status(`Loading part ${p + 1}'s voice from the FS1R…`);
    const ticket = S.partLoad = (S.partLoad || 0) + 1;
    try { const m = await midi.requestPartVoice(p); if (midi.part !== p || ticket !== S.partLoad) return; pushUndo(); S.voice = Voice.fromBulk(m); afterLoad(false); status(`Editing part ${p + 1}: "${S.voice.name}". Changes go to part ${p + 1}.`, "ok"); return; }
    catch (e) { if (ticket !== S.partLoad) return; status(`Couldn't load part ${p + 1}'s voice (${e.message}). The editor still holds the previous voice; edits now go to part ${p + 1}.`, "err"); return; }
  }
  if (S.perfParts?.[p]) { pushUndo(); S.voice = new Voice(unb64(S.perfParts[p])); afterLoad(false); return status(`Editing part ${p + 1}: "${S.voice.name}" (the voice saved with this performance).`, "ok"); }
  const r = voiceNameFor(S.perf.get("partBank", p), S.perf.get("partProgram", p));
  if (r.i != null) { pushUndo(); S.voice = new Voice(unb64(S.library[r.i].data)); afterLoad(false); status(`Editing part ${p + 1}: "${S.voice.name}" (library copy; connect MIDI to edit the FS1R's own).`, "ok"); }
  else status(`Part ${p + 1} selected. Connect MIDI to load its voice.`);
}
// ---- edits made on the FS1R itself
// The FS1R sends a parameter change for each front-panel edit. Write it into the matching data and
// redraw. Addresses are the same as the editor sends, so this just runs the other direction.
function perfParamAt(off, part) {
  if (part != null) return Object.values(PERF_INDEX).find(p => p.scope === "part" && p.off === off);
  return Object.values(PERF_INDEX).find(p => p.scope === "perf" && p.off === off) ||
    FX_KINDS.flatMap(k => fxParams(S.perf, k)).find(p => p.off === off);
}
function writeRaw(bytes, base, p, off, value) {
  if (p?.wide) { bytes[base + p.off] = (value >> 7) & 127; bytes[base + p.off + 1] = value & 127; }
  else bytes[base + off] = value & 127;
}
function onFs1rParam(hh, mm, ll, value) {
  let what = null;
  if (hh === 0x10) { const off = mm * 128 + ll, p = perfParamAt(off); writeRaw(S.perf.d, 0, p, off, value); savePerf(); what = p?.label || "performance"; }
  else if (hh >= 0x30 && hh <= 0x33) { const part = hh - 0x30, p = perfParamAt(ll, part); writeRaw(S.perf.d, S.perf.base({ scope: "part" }, part), p, ll, value); savePerf(); what = `part ${part + 1} ${p?.label || ""}`; if (p && (p.id === "partBank" || p.id === "partProgram")) partVoiceChanged(part); }
  else if (hh === 0x00) { const p = Object.values(SYS_INDEX).find(q => q.off === ll); writeRaw(S.sys.d, 0, p, ll, value); saveSys(); what = p?.label || "system"; }
  else if ((hh >= 0x40 && hh <= 0x43) || (hh >= 0x60 && hh <= 0x63)) {
    const part = hh & 3; if (part !== midi.part) return; // the editor holds the selected part's voice only
    const i = hh < 0x60 ? ll : 112 + mm * 62 + ll; if (i < VOICE_BYTES) S.voice.d[i] = value & 127;
    what = hh < 0x60 ? "voice" : `op ${mm + 1}`;
  } else return;
  clearTimeout(S.fromUnitTimer);
  S.fromUnitTimer = setTimeout(() => { renderEditor(); renderHeader(); renderPanelSafe(); status(`Updated from the FS1R: ${what}.`); }, 60);
}
function refreshVoiceNames() {
  $$("[data-vname]").forEach(el => el.replaceWith(partVoiceName(+el.dataset.vname)));
}
function partVoiceChanged(p) {
  if (S.perfParts) delete S.perfParts[p]; // the part now points at a bank/number voice instead
  queueMicrotask(refreshVoiceNames);
  if (p !== midi.part) return;
  // knob drags send many numbers; load the voice once the value settles
  clearTimeout(S.partVoiceTimer); S.partVoiceTimer = setTimeout(() => loadPartVoice(p), 450);
}
function renderPanelSafe() { try { updatePanel(); } catch {} }
midi.onParam = onFs1rParam;
// A matrix: one row per parameter, one column per part (like the FS1R's part-assign view)
function partMatrix(title, color, ids) {
  const rows = ids.map(id => id === "voiceName" ? h("div", { class: "prow" }, h("span", { class: "plabel" }, "voice name"), ...[0, 1, 2, 3].map(p => h("div", { class: "pcell" + (midi.part === p ? " on" : "") }, partVoiceName(p)))) : h("div", { class: "prow" },
    h("span", { class: "plabel", "data-id": id, "data-op": 0 }, PERF_INDEX[id].label.toLowerCase()),
    ...[0, 1, 2, 3].map(p => h("div", { class: "pcell" + (midi.part === p ? " on" : "") }, control(id, p, { label: "", size: "xs", color, select: true })))));
  return card(title, color, h("div", { class: "pmatrix" }, h("div", { class: "prow head" }, h("span"), ...partHeads()), ...rows));
}
function renderParts() {
  return h("div", {},
    h("p", { class: "dim" }, "Each column is one of the performance's 4 parts. Click a part's header to load its voice into the voice editor. Voice names come from patches you've fetched; * means an internal voice as last fetched. The Filter switch must be on for a voice's filter to work."),
    partMatrix("voice & channel", COLORS.osc, ["partBank", "partProgram", "voiceName", "partRcvCh", "partMono", "partFilterSw", "partInsSw"]),
    partMatrix("mix", COLORS.lvl, ["partVolume", "partPan", "partDry", "partRevSend", "partVarSend"]),
    partMatrix("tone offsets", COLORS.env, ["partAttack", "partDecay", "partRelease", "partFormant", "partFm", "partCutoff", "partReso", "partFegDepth", "partVnBalance"]),
    partMatrix("pitch & play", COLORS.mod, ["partNoteShift", "partDetune", "partPbHigh", "partPbLow", "partPortaSw", "partPortaMode", "partPortaTime", "partPriority", "partNoteReserve"]),
    partMatrix("key & velocity range", COLORS.noise, ["partNoteLow", "partNoteHigh", "partVelLow", "partVelHigh", "partVelDepth", "partVelOffset"]),
    partMatrix("modulation offsets", COLORS.mod, ["partLfo1Rate", "partLfo1Pitch", "partLfo1Delay", "partLfo2Rate", "partLfo2Depth", "partPegInit", "partPegAttack", "partPegRelLvl", "partPegRelTime", "partPanScaling", "partPanLfo"]),
    partMatrix("midi", COLORS.osc, ["partRcvChMax", "partExprLow", "partSustainRcv"]));
}
function renderControllers() {
  const cards = [];
  for (let c = 1; c <= 8; c++) {
    cards.push(card(`controller ${c}`, COLORS.mod,
      row(control(`ctl${c}Dest`, 0, { label: "destination" }), control(`ctl${c}Depth`, 0, { size: "sm", color: COLORS.mod, label: "depth" })),
      h("span", { class: "lbl block" }, "parts"), h("div", { class: "tgls" }, [1, 2, 3, 4].map(p => toggle(`ctl${c}Part${p}`, 0, String(p)))),
      h("span", { class: "lbl block" }, "sources"), h("div", { class: "tgls" }, CTL_SOURCES.map(n => toggle(`ctl${c}Src${n}`, 0, n.toLowerCase())))));
  }
  return h("div", {}, h("p", { class: "dim" }, "Each controller set sends one or more sources (knobs KN1–4, MC1–4, pitch bend, aftertouch, foot and breath controllers, mod wheel) to a destination in the chosen parts. The first 14 destinations change with the insertion effect."), h("div", { class: "cols" }, cards));
}
function renderFseq() {
  const bank = S.perf.get("fseqBank"), num = S.perf.get("fseqNumber");
  const fseqSel = h("select", { "aria-label": "Formant sequence" });
  FXX.FSEQS.forEach((n, i) => fseqSel.append(h("option", { value: i, selected: (bank ? num + 6 : num) === i }, n)));
  fseqSel.addEventListener("change", () => { const v = +fseqSel.value; pushUndo(); S._dragUndo = true; setParam("fseqBank", 0, v < 6 ? 0 : 1); setParam("fseqNumber", 0, v < 6 ? v : v - 6); endChange(); });
  return h("div", { class: "cols" },
    card("performance", COLORS.lvl, h("div", { class: "lcd small" }, h("span", { class: "big" }, S.perf.name || "—"), h("span", { class: "sub" }, "performance name")),
      row(control("pVolume", 0, { color: COLORS.lvl }), control("pPan", 0, { color: COLORS.lvl }), control("pNoteShift", 0)), control("pCategory", 0, { select: true }), control("pIndivOut", 0, { label: "individual out" })),
    card("formant sequence", COLORS.env, h("p", { class: "dim" }, "Plays a recorded movement of formants (speech, singing, rhythms) through the operators whose Fseq switches are on in the voice."),
      control("fseqPart", 0, { select: true, label: "part" }), h("span", { class: "lbl block" }, "sequence"), fseqSel,
      row(control("fseqSpeed", 0, { color: COLORS.env, label: "speed" }), control("fseqStart", 0, { size: "sm", label: "start step" }), control("fseqLoopStart", 0, { size: "sm", label: "loop start" }), control("fseqLoopEnd", 0, { size: "sm", label: "loop end" })),
      row(control("fseqLoopMode", 0, { label: "loop" }), control("fseqPlayMode", 0, { label: "play" }), control("fseqPitchMode", 0, { label: "pitch" }), control("fseqTrigger", 0, { label: "trigger" })),
      row(control("fseqVelTempo", 0, { size: "sm" }), control("fseqDelay", 0, { size: "sm" }), control("fseqLevelVel", 0, { size: "sm" }))));
}
function fxControl(p) {
  return p.list ? control(p.id, 0, { label: p.label.toLowerCase(), select: true }) : control(p.id, 0, { label: p.label.toLowerCase(), size: "sm", color: COLORS.mod });
}
function renderFx(kind) {
  const name = FX_KIND_NAMES[kind].toLowerCase(), params = fxParams(S.perf, kind);
  const fixed = [["revReturn", "revPan"], ["varReturn", "varPan", "varToRev"], ["insLevel", "insPan", "insToRev", "insToVar"]][kind];
  const typeId = ["revType", "varType", "insType"][kind];
  const note = ["Reverb is shared by all parts; each part sets how much it sends (Reverb Send on the parts page).", "Variation is shared by all parts (Variation Send per part) and can feed the reverb.", "Insertion affects only the parts whose Insertion switch is on, and can feed reverb and variation."][kind];
  return h("div", {},
    card(name, COLORS.mod, h("p", { class: "dim" }, note),
      h("div", { class: "lcd small" }, h("span", { class: "big" }, S.perf.show(typeId)), h("span", { class: "sub" }, "type")),
      control(typeId, 0, { label: "type", select: true }), row(...fixed.map(id => control(id, 0, { size: "sm", color: COLORS.lvl, label: PERF_INDEX[id].label.replace(/^(Reverb|Variation|Insertion) /, "").toLowerCase() })))),
    params.length ? card(`${name} settings`, COLORS.mod, row(...params.map(fxControl))) : h("p", { class: "dim" }, "No effect selected."));
}
function renderEq() {
  const band = (n, k) => card(`${n} band`, COLORS.osc, row(control(`eq${k}Gain`, 0, { label: "gain", color: COLORS.osc }), control(`eq${k}Freq`, 0, { label: "freq", color: COLORS.osc }), control(`eq${k}Q`, 0, { label: "q", size: "sm", color: COLORS.osc })),
    k !== "Mid" ? control(`eq${k}Shape`, 0, { label: "shape" }) : null);
  return h("div", {}, h("p", { class: "dim" }, "3-band EQ on the performance's main output."), h("div", { class: "cols" }, band("low", "Low"), band("mid", "Mid"), band("high", "High")));
}
// ---- MIDI monitor: everything that arrives on the MIDI input, decoded where possible
const MON = [];
const hex = a => Array.from(a, b => b.toString(16).toUpperCase().padStart(2, "0")).join(" ");
function describeMidi(d) {
  const st = d[0] & 0xF0, ch = (d[0] & 15) + 1;
  if (d[0] === 0xF0) {
    if (d[1] !== 0x43 || d[3] !== 0x5E) return "SysEx (not FS1R)";
    const k = d[2] & 0xF0, hh = d[4], mm = d[5], ll = d[6];
    if (k === 0x10) {
      let what = "";
      if (hh === 0x10) what = perfParamAt(mm * 128 + ll)?.label || `performance offset ${mm * 128 + ll}`;
      else if (hh >= 0x30 && hh <= 0x33) what = `part ${hh - 0x2F} ` + (perfParamAt(ll, hh - 0x30)?.label || `offset ${ll}`);
      else if (hh >= 0x40 && hh <= 0x43) what = `part ${hh - 0x3F} voice common ${ll}`;
      else if (hh >= 0x60 && hh <= 0x63) what = `part ${hh - 0x5F} voice op ${mm + 1} offset ${ll}`;
      else if (hh === 0x00) what = Object.values(SYS_INDEX).find(q => q.off === ll)?.label || `system ${ll}`;
      else what = `address ${hex([hh, mm, ll])}`;
      return `parameter change (device ${(d[2] & 15) + 1}): ${what}`;
    }
    if (k === 0x00) return `bulk dump, address ${hex([d[6], d[7], d[8]])}, ${d.length} bytes`;
    if (k === 0x20) return "dump request";
    return "FS1R SysEx";
  }
  if (st === 0xB0) return `control change ch ${ch}: CC ${d[1]} = ${d[2]}`;
  if (st === 0xC0) return `program change ch ${ch}: ${d[1] + 1}`;
  if (st === 0x90) return d[2] ? `note on ch ${ch}` : `note off ch ${ch}`;
  if (st === 0x80) return `note off ch ${ch}`;
  if (st === 0xE0) return `pitch bend ch ${ch}`;
  return "";
}
midi.onAny = data => {
  if (data[0] === 0xF8 || data[0] === 0xFE) return; // clock / active sensing
  MON.unshift({ t: new Date().toLocaleTimeString(), raw: data.length > 24 ? hex(data.slice(0, 16)) + ` … (${data.length} bytes)` : hex(data), what: describeMidi(data) });
  MON.length = Math.min(MON.length, 200);
  if (S.tab === "monitor") { clearTimeout(S.monTimer); S.monTimer = setTimeout(renderEditor, 80); }
};
function renderMonitor() {
  const inName = midi.input ? midi.input.name : "none selected";
  return h("div", {}, card("midi monitor", COLORS.osc,
    h("p", { class: "dim" }, `Shows everything arriving on the MIDI input (${inName}). Turn a knob or change a setting on the FS1R: each edit should appear here as a "parameter change". If nothing appears, the FS1R isn't sending: check its MIDI OUT cable and that Device No. isn't Off (UTILITY → MIDI).`),
    h("div", { class: "row" }, h("button", { onclick: () => { MON.length = 0; renderEditor(); } }, "clear")),
    h("div", { class: "monlist" }, MON.length ? MON.map(m => h("div", { class: "monrow" }, h("span", { class: "dim" }, m.t), h("span", {}, m.what || "—"), h("code", {}, m.raw))) : h("p", { class: "dim" }, "Nothing received yet."))));
}
function renderSystem() {
  const grp = (g, color) => row(...SYSTEM.filter(p => p.group === g).map(p => control(p.id, 0, { color, size: "sm", select: true })));
  return h("div", {},
    S.sysFetched ? null : h("p", { class: "warnline" }, "These are default values, not your FS1R's settings yet. Press fetch (with this page open) to load them from the synth."),
    // two columns, each stacking its own cards, so a short card doesn't leave a gap under it
    h("div", { class: "stack2" },
      h("div", {}, card("master", COLORS.lvl, grp("Master", COLORS.lvl)), card("controller numbers", COLORS.mod, grp("Controller numbers", COLORS.mod))),
      h("div", {}, card("midi", COLORS.osc, grp("MIDI", COLORS.osc), h("p", { class: "dim" }, "Receive SysEx isn't shown: switching it off from here would cut the editor off from the synth.")))));
}

// ------------------------------------------------------------------ render
function renderHeader() {
  $("#vname").value = S.voice.name;
  $("#undo").disabled = !S.undo.length; $("#redo").disabled = !S.redo.length;
  $("#undo").title = `Undo (Ctrl/Cmd+Z) — ${S.undo.length} step${S.undo.length === 1 ? "" : "s"}`; $("#redo").title = `Redo (Shift+Ctrl/Cmd+Z) — ${S.redo.length} step${S.redo.length === 1 ? "" : "s"}`;
}
function renderEditor() {
  const ed = $("#editor"), mode = modeOf(S.tab);
  $$("#modes button").forEach(b => { const on = b.dataset.mode === mode; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); });
  $("#pages").replaceChildren(...MODES[mode].pages.map(([id, label]) => h("button", { class: id === S.tab ? "on" : "", onclick: () => { S.tab = id; renderEditor(); } }, label)));
  const body = { overview: renderOverview, operator: renderOperator, common: renderCommon, knobs: renderKnobs, parts: renderParts, controllers: renderControllers, fseq: renderFseq,
    reverb: () => renderFx(0), variation: () => renderFx(1), insertion: () => renderFx(2), eq: renderEq, system: renderSystem, monitor: renderMonitor, speak: renderSpeak }[S.tab]();
  const scroll = ed.scrollTop; ed.replaceChildren(body); ed.scrollTop = scroll;
  const what = mode === "voice" ? "voice" : mode === "util" ? "system" : "performance";
  $("#fetch").textContent = "fetch " + (what === "performance" ? "perf" : what); $("#send").textContent = "send " + (what === "performance" ? "perf" : what);
  $("#write").hidden = what !== "voice";
  renderHeader(); updatePanel();
}
const KIND_LABEL = { voice: "voice", perf: "perf", fseq: "fseq" };
function libShown() {
  const q = S.libFilter.toLowerCase(), kind = S.libKind;
  return S.library.map((it, i) => ({ it, i })).filter(({ it }) => (kind === "all" || (it.kind || "voice") === kind) &&
    (!q || (it.name + " " + (it.tags || "") + " " + (it.notes || "") + " " + (CATEGORIES[it.category] || "")).toLowerCase().includes(q)));
}
function editLibItem(i) {
  const it = S.library[i], k = it.kind || "voice", d = $("#libeditdlg"); S.editingLib = i; $("#le-recipe").hidden = k !== "voice";
  $("#le-name").value = it.name || ""; $("#le-name").maxLength = k === "voice" ? 10 : k === "perf" ? 12 : 8;
  $("#le-cat").replaceChildren(...CATEGORIES.map((c, n) => h("option", { value: n, selected: (it.category || 0) === n }, c)));
  $("#le-catrow").hidden = k === "fseq";
  $("#le-tags").value = it.tags || ""; $("#le-notes").value = it.notes || "";
  $("#le-src").textContent = it.src ? "From the FS1R: " + it.tags : "";
  d.onclose = () => {
    if (d.returnValue !== "ok") return;
    it.name = $("#le-name").value.trim() || it.name; it.tags = $("#le-tags").value.trim(); it.notes = $("#le-notes").value.trim();
    if (k !== "fseq") it.category = +$("#le-cat").value;
    // keep the stored patch in step, so the name and category go to the FS1R with it
    if (k === "voice") { const v = new Voice(unb64(it.data)); v.name = it.name; v.set("category", 0, it.category); it.data = b64(v.d); }
    if (k === "perf") { const p = new Performance(unb64(it.data)); p.name = it.name; p.set("pCategory", 0, it.category); it.data = b64(p.d); }
    saveLib(); renderLibrary(); renderEditor();
  };
  d.returnValue = ""; d.showModal(); $("#le-notes").focus();
}
// Name of the voice a part plays, from fetched patches in the library. Preset banks never change;
// internal voices are as of the last fetch.
function voiceNameFor(bank, num) {
  if (!bank) return { name: "—" };
  const b = bank === 1 ? "INT" : "ABCDEFGHIJK"[bank - 2], it = S.library.find(x => x.src === `voice:${b}:${num}`);
  if (!it) return { name: "?", hint: bank === 1 ? "Fetch internal voices to see names" : `Fetch preset bank ${b} to see names` };
  return { name: it.name, hint: bank === 1 ? "Internal voice, as last fetched (it may have changed on the FS1R since)" : `Preset ${b}${num + 1}` + (it.notes ? " · " + it.notes : ""), stale: bank === 1, i: S.library.indexOf(it) };
}
function partVoiceName(p) {
  const own = S.perfParts?.[p] && new Voice(unb64(S.perfParts[p]));
  const r = own ? { name: own.name, hint: "Voice saved with this performance (sent to the part's edit buffer)" } : voiceNameFor(S.perf.get("partBank", p), S.perf.get("partProgram", p));
  return h("span", { class: "vname" + (r.stale ? " stale" : ""), title: r.hint || "", "data-vname": p }, r.name + (r.stale ? "*" : ""));
}
function deleteShown() {
  const items = libShown(); if (!items.length) return;
  const filtered = S.libFilter || S.libKind !== "all";
  if (!confirm(filtered ? `Delete the ${items.length} item${items.length > 1 ? "s" : ""} shown from the library?` : `Nothing is filtered, so this deletes your whole library (${items.length} items). Continue?`)) return;
  const gone = new Set(items.map(x => x.i)); S.library = S.library.filter((_, i) => !gone.has(i)); S.selectedLib = null;
  saveLib(); renderLibrary(); status(`Deleted ${gone.size} item${gone.size > 1 ? "s" : ""} from the library. (Nothing on the FS1R was changed.)`, "ok");
}
function renderLibrary() {
  const kind = S.libKind;
  const list = $("#liblist"); list.replaceChildren();
  $$("#libkinds button").forEach(b => { const on = b.dataset.kind === kind; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); });
  const items = libShown();
  $("#libdel").textContent = items.length === S.library.length ? "delete all" : `delete ${items.length} shown`; $("#libdel").disabled = !items.length;
  if (!items.length) list.append(h("p", { class: "hint pad" }, S.library.length ? "No matches." : "Your library is empty. Save the current voice, import a .syx file, or fetch from the FS1R."));
  for (const { it, i } of items.slice(0, S.libShow)) {
    const k = it.kind || "voice";
    list.append(h("div", { class: "libitem" + (S.selectedLib === i ? " sel" : ""), onclick: () => loadLib(i), title: it.notes || "" },
      h("div", { class: "ln" }, h("span", { class: "kind k-" + k }, KIND_LABEL[k]), it.name || "(no name)"),
      h("div", { class: "lm" }, [k !== "fseq" && it.category ? CATEGORIES[it.category] : "", it.tags].filter(Boolean).join(" · ")),
      it.notes ? h("div", { class: "lnote" }, it.notes) : "",
      h("button", { class: "icon edit", title: "Edit name, category, tags and notes", onclick: e => { e.stopPropagation(); editLibItem(i); } }, "✎"),
      h("button", { class: "icon del", title: "Delete", onclick: e => { e.stopPropagation(); if (confirm(`Delete "${it.name}" from the library?`)) { S.library.splice(i, 1); saveLib(); renderLibrary(); } } }, "×")));
  }
  if (items.length > S.libShow) list.append(h("button", { class: "more pad", onclick: () => { S.libShow += 300; renderLibrary(); } }, `show more (${items.length - S.libShow} left)`));
  $("#libcount").textContent = S.library.length + (S.library.length === 1 ? " item" : " items");
}
function renderPorts() {
  const { inputs, outputs } = midi.ports();
  const fill = (sel, ports, cur, key, optional) => {
    const saved = store.get(key, "");
    sel.replaceChildren(h("option", { value: "" }, optional ? "none" : ports.length ? "— choose —" : "none found"), ...ports.map(p => h("option", { value: p.id, selected: (cur ? cur.id : saved) === p.id }, p.name)));
  };
  fill($("#min"), inputs, midi.input, "fs1r.in"); fill($("#mout"), outputs, midi.output, "fs1r.out");
  if (!midi.input && $("#min").value) midi.setInput($("#min").value);
  fill($("#mkeys"), inputs, midi.keysIn, "fs1r.keys", true);
  if (!midi.keysIn && $("#mkeys").value) midi.setKeys($("#mkeys").value);
  if (!midi.output && $("#mout").value) midi.setOutput($("#mout").value);
  $("#midi-led").className = "led" + (midi.ready ? " on" : "");
}
function renderAll() { renderEditor(); renderLibrary(); }

// ------------------------------------------------------------------ library
// The library lives in IndexedDB (fetching presets can mean thousands of patches, more than localStorage holds)
const libDB = {
  open() { return this._db ??= new Promise((res, rej) => { const r = indexedDB.open("fs1r", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); },
  async get(k) { const db = await this.open(); return new Promise((res, rej) => { const r = db.transaction("kv").objectStore("kv").get(k); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); },
  async put(k, v) { const db = await this.open(); return new Promise((res, rej) => { const t = db.transaction("kv", "readwrite"); t.objectStore("kv").put(v, k); t.oncomplete = () => res(); t.onerror = () => rej(t.error); }); },
};
async function loadLibrary() {
  try {
    const saved = await libDB.get("library");
    if (Array.isArray(saved)) S.library = saved;
    else if (S.library.length) await libDB.put("library", S.library); // first run: move it over from localStorage
    localStorage.removeItem("fs1r.library");
  } catch (e) { console.warn("library storage", e); }
  renderLibrary();
}
function saveLib() { libDB.put("library", S.library).catch(() => status("Couldn't save the library (storage full or blocked).", "err")); }
function loadLib(i) {
  const it = S.library[i], k = it.kind || "voice";
  if (k === "fseq") return it.speech ? openSpeech(it.speech) : writeFseq(it);
  pushUndo(); S.selectedLib = i;
  const send = midi.ready && S.autoSend;
  if (k === "perf") {
    S.perf = new Performance(unb64(it.data)); savePerf();
    S.perfParts = { ...(it.parts || {}) }; // voices that came with this performance, by part
    const own = Object.keys(S.perfParts).map(Number);
    if (send) {
      midi.sendPerformance(S.perf);
      // the part voices go after the performance (which resets the part edit buffers to the bank/number slots)
      setTimeout(() => own.forEach(p => midi.send(new Voice(unb64(S.perfParts[p])).toBulk(midi.deviceId, 0x40 + p, 0, 0))), 400);
    }
    if (modeOf(S.tab) === "voice") goMode("perform"); else renderEditor();
    // keep the voice editor in step: it now holds the selected part's voice
    if (S.perfParts[midi.part]) { S.voice = new Voice(unb64(S.perfParts[midi.part])); afterLoad(false); }
    else setTimeout(() => loadPartVoice(midi.part), send ? 900 : 0);
    status(`Loaded performance "${S.perf.name}"${send ? " and sent it to the FS1R" : ""}.` + (own.length ? ` It brings its own voice${own.length > 1 ? "s" : ""} for part ${own.map(p => p + 1).join(" & ")}.` : " Its parts play the voices stored at those bank/number slots on the FS1R."), "ok");
  } else {
    S.voice = new Voice(unb64(it.data)); if (it.name) S.voice.name = it.name; afterLoad();
    status(`Loaded "${S.voice.name}"${send ? ` and sent it to part ${midi.part + 1}` : ""}.`, "ok");
  }
  renderLibrary();
}
async function writeFseq(it) {
  if (!midi.ready) return status("Connect MIDI to send an Fseq to the FS1R.", "err");
  const n = await askText(`Send Fseq "${it.name}" to the FS1R`, "0", "0 = audition: send it to the FS1R's Fseq edit buffer, overwriting nothing. 1-6 = write it to that internal Fseq slot (the FS1R's memory must be set to IntVoice64 for internal Fseqs).");
  if (n == null || n.trim() === "") return;
  const slot = parseInt(n, 10); if (!(slot >= 0 && slot <= 6)) return status("Enter 0 to audition, or a slot from 1 to 6.", "err");
  if (slot === 0) { midi.sendFseqToEditBuffer(unb64(it.data)); return status(`Sent Fseq "${it.name}" to the FS1R's Fseq edit buffer (nothing overwritten).`, "ok"); }
  midi.writeFseqToInternal(unb64(it.data), slot - 1);
  status(`Wrote Fseq "${it.name}" to internal Fseq ${slot}. Choose it in perform → fseq.`, "ok");
}
function libItem(kind, name, data, extra = {}) {
  return { id: Date.now() + Math.random(), kind, name, tags: "", notes: "", data: b64(data), created: new Date().toISOString(), ...extra };
}
function addToLib(voice, extra = {}) { S.library.unshift(libItem("voice", voice.name, voice.d, { category: voice.get("category"), ...extra })); }
const fseqName = msg => String.fromCharCode(...Array.from(msg.slice(9, 17)).map(c => (c >= 32 && c < 127 ? c : 32))).trim() || "Fseq";
// Pull every FS1R voice, performance and Fseq bulk out of a .syx file
function parseSyx(bytes) {
  const out = []; let perf = null; // part edit-buffer voices (0x40-0x43) right after a performance belong to it
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] !== 0xF0) continue;
    let j = i + 1; while (j < bytes.length && bytes[j] !== 0xF7) j++;
    const m = bytes.slice(i, j + 1); i = j;
    if (m[1] !== 0x43 || (m[2] & 0xF0) !== 0 || m[3] !== 0x5E) continue;
    const a = m[6];
    if (((a >= 0x40 && a <= 0x43) || a === 0x51) && m.length >= 9 + VOICE_BYTES + 2) {
      const v = Voice.fromBulk(m); out.push(libItem("voice", v.name, v.d, { category: v.get("category") }));
      if (a <= 0x43 && perf) (perf.parts ||= {})[a - 0x40] = b64(v.d); else perf = null;
    }
    else if ((a === 0x10 || a === 0x11) && m.length >= 9 + PERF_BYTES + 2) { const p = new Performance(m.slice(9, 9 + PERF_BYTES)); out.push(perf = libItem("perf", p.name, p.d, { category: p.get("pCategory") })); }
    else if (a === 0x60 || a === 0x61) out.push(libItem("fseq", fseqName(m), m));
  }
  return out;
}
function exportSyx(voices, filename) {
  const bytes = [];
  voices.forEach((v, n) => bytes.push(...v.toBulk(midi.deviceId, 0x51, 0, n % 128)));
  const a = h("a", { href: URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: "application/octet-stream" })), download: filename });
  document.body.append(a); a.click(); a.remove();
}

// ---- full backup / restore of the FS1R's memory as one .syx file
function saveFile(bytes, name) {
  const a = h("a", { href: URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: "application/octet-stream" })), download: name });
  document.body.append(a); a.click(); a.remove();
}
async function runBackup() {
  if (S.fetching) { S.fetchStop = true; status("Stopping the backup after this item…"); return; }
  if (!midi.ready) return status("Connect MIDI first.", "err");
  if (!confirm("Back up the FS1R's system settings, 128 internal performances, internal voices and internal Fseqs to one .syx file?\n\nThis reads everything fresh from the unit and takes around 10-15 minutes. Nothing on the FS1R is changed.")) return;
  S.fetching = true; S.fetchStop = false; $("#libbackup").textContent = "stop backup"; $("#libbackup").classList.add("busy");
  const jobs = [{ label: "system settings", run: () => midi.requestSystem() }];
  for (let n = 0; n < 128; n++) jobs.push({ label: `performance ${n + 1}`, run: () => midi.requestInternalPerformance(n) });
  for (let n = 0; n < 128; n++) jobs.push({ label: `voice ${n + 1}`, t: "voice", n, run: () => midi.requestInternalVoice(n) });
  for (let n = 0; n < 6; n++) jobs.push({ label: `Fseq ${n + 1}`, t: "fseq", run: () => midi.requestInternalFseq(n) });
  const got = [], missed = []; let misses = 0, voicesDone = false, noFseq = false, failed = null; const t0 = Date.now();
  for (let k = 0; k < jobs.length && !S.fetchStop; k++) {
    const j = jobs[k], left = k ? (Date.now() - t0) / k * (jobs.length - k) / 1000 : jobs.length * 2.5;
    status(`Backing up ${j.label} (${k + 1}/${jobs.length}) · ${mmss(left)} left`);
    try { got.push(await j.run()); misses = 0; }
    catch (e) {
      // with Mem = IntVoice64 the FS1R has 64 voices (65-128 don't answer); with IntVoice128 it has no Fseqs
      if (j.t === "fseq") { noFseq = true; while (jobs[k + 1]?.t === "fseq") k++; continue; }
      if (j.t === "voice" && j.n >= 64 && got.some(m => m[6] === 0x51)) { voicesDone = true; while (jobs[k + 1]?.t === "voice") k++; continue; }
      missed.push(j.label); if (++misses >= 3) { failed = `${j.label}: ${e.message}`; break; }
    }
  }
  S.fetching = false; $("#libbackup").textContent = "backup"; $("#libbackup").classList.remove("busy");
  if (!got.length) return status("Backup failed: " + (failed || "nothing received"), "err");
  const bytes = got.flatMap(m => Array.from(m)), d = new Date(), stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  saveFile(bytes, `fs1r-backup-${stamp}${failed || S.fetchStop ? "-partial" : ""}.syx`);
  const c = a => got.filter(m => a.includes(m[6])).length;
  const summary = `Saved a backup: system ${c([0x00])}, ${c([0x11])} performances, ${c([0x51])} voices, ${c([0x61])} Fseqs` + (noFseq ? " (none on the unit)" : "") + (missed.length ? `. Missing: ${missed.join(", ")}` : "") + (failed ? `. Stopped at ${failed}` : S.fetchStop ? " (stopped early)" : "") + ".";
  status(summary, failed || missed.length || S.fetchStop ? "err" : "ok");
}
async function runRestore(file) {
  if (!midi.ready) return status("Connect MIDI first.", "err");
  const bytes = new Uint8Array(await file.arrayBuffer()), msgs = [];
  for (let i = 0; i < bytes.length; i++) if (bytes[i] === 0xF0) { let j = i + 1; while (j < bytes.length && bytes[j] !== 0xF7) j++; const m = Array.from(bytes.slice(i, j + 1)); i = j; if (m[1] === 0x43 && (m[2] & 0xF0) === 0 && m[3] === 0x5E) msgs.push(m); }
  const c = a => msgs.filter(m => a.includes(m[6])).length;
  if (!msgs.length) return status("No FS1R data found in that file.", "err");
  if (!confirm(`Restore "${file.name}" to the FS1R?\n\nIt contains: system ${c([0x00])}, ${c([0x10, 0x11])} performances, ${c([0x40, 0x41, 0x42, 0x43, 0x51])} voices, ${c([0x60, 0x61])} Fseqs.\n\nThis OVERWRITES those slots on the FS1R. Memory Protect must be off. Fseqs only restore when Mem is IntVoice64, and with IntVoice64 only voices 1-64 are kept.`)) return;
  S.fetching = true; S.fetchStop = false;
  for (let k = 0; k < msgs.length && !S.fetchStop; k++) {
    const m = msgs[k]; m[2] = midi.deviceId; midi.lastLocal = Date.now(); midi.send(m);
    status(`Restoring ${k + 1}/${msgs.length}…`);
    await new Promise(r => setTimeout(r, 120 + m.length / 3)); // give the FS1R time to receive and store each one
  }
  S.fetching = false;
  status(`Restored ${msgs.length} items from "${file.name}". Fetch to check them in the editor.`, "ok");
}

// ---- fetch from the FS1R
const BANKS = "ABCDEFGHIJK".split("");
const FETCH_SECS = { voice: 2, perf: 2, fseq: 8, pvoice: 2.5, pperf: 2.5 }; // rough, per patch
function fetchJobs(f) {
  const jobs = [], r128 = fn => [...Array(128)].map((_, n) => fn(n));
  if (f.ivoice) jobs.push(...r128(n => ({ t: "voice", src: `voice:INT:${n}`, tag: `INT ${n + 1}`, label: `internal voice ${n + 1}`, run: () => midi.requestInternalVoice(n) })));
  if (f.iperf) jobs.push(...r128(n => ({ t: "perf", src: `perf:INT:${n}`, tag: `INT ${n + 1}`, label: `internal performance ${n + 1}`, run: () => midi.requestInternalPerformance(n) })));
  if (f.ifseq) for (let n = 0; n < 6; n++) jobs.push({ t: "fseq", src: `fseq:INT:${n}`, tag: `INT ${n + 1}`, label: `internal Fseq ${n + 1}`, run: () => midi.requestInternalFseq(n) });
  BANKS.forEach((b, bi) => { if (f["pv" + b]) jobs.push(...r128(n => ({ t: "pvoice", src: `voice:${b}:${n}`, tag: `PRE ${b} ${n + 1}`, label: `preset voice ${b}${n + 1}`, run: () => midi.requestPresetVoice(bi + 1, n) }))); });
  "ABC".split("").forEach((b, bi) => { if (f["pp" + b]) jobs.push(...r128(n => ({ t: "pperf", src: `perf:${b}:${n}`, tag: `PRE ${b} ${n + 1}`, label: `preset performance ${b}${n + 1}`, run: () => midi.requestPresetPerformance(bi, n, S.fetchCh) }))); });
  return jobs;
}
const mmss = s => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
function fetchChoices() { const f = {}; $$("#fetchdlg input[type=checkbox]").forEach(c => f[c.name] = c.checked); return f; }
function updateFetchEstimate() {
  const jobs = fetchJobs(fetchChoices());
  $("#fetchest").textContent = jobs.length ? `${jobs.length} patches · about ${mmss(jobs.reduce((t, j) => t + FETCH_SECS[j.t], 0))} min` : "Nothing selected.";
  $("#fetchgo").disabled = !jobs.length;
}
function openFetch() {
  if (S.fetching) { S.fetchStop = true; status("Stopping after this patch…"); return; }
  if (!midi.ready) return status("Connect MIDI first.", "err");
  updateFetchEstimate(); $("#fetchdlg").showModal();
}
async function runFetch() {
  const f = fetchChoices(), skipInit = f.skipinit, jobs = fetchJobs(f);
  if (!jobs.length) return;
  const isPreset = j => j.t === "pvoice" || j.t === "pperf", presets = jobs.some(isPreset);
  S.fetching = true; S.fetchStop = false; $("#libfetch").textContent = "stop fetch"; $("#libfetch").classList.add("busy");
  const recent = [], missed = []; let noFseq = false, sysNote = "", misses = 0, lastErr = "", backup = null, added = 0, skipped = 0, at = 0, failed = null, lastData = null, sameRun = 0;
  const t0 = Date.now();
  try {
    if (presets) {
      status("Saving the FS1R's current performance so it can be put back afterwards…");
      try { backup = (await midi.requestPerformance()).slice(9, 9 + PERF_BYTES); }
      catch (e) { throw new Error("The FS1R didn't send its current performance, which is needed before copying presets: " + e.message); }
      if (jobs.some(j => j.t === "pperf")) {
        if (!S.sysFetched) {
          status("Reading the FS1R's Performance Channel…");
          try { const m = await midi.requestSystem(); S.sys = new SystemSettings(m.slice(9, 9 + SYS_BYTES)); S.sysFetched = true; saveSys(); }
          catch { sysNote = ` (the FS1R didn't send its system settings, so preset performances used Performance Ch ${S.sys.show("sysPerfCh")} from util → system)`; }
        }
        const ch = S.sys.get("sysPerfCh");
        if (ch === 17) throw new Error("The FS1R's Performance Ch is Off, so it can't be told to switch to the preset performances. Set it in util → system, or untick the preset performances.");
        S.fetchCh = ch >= 16 ? 0 : ch;
      }
    }
    for (let k = 0; k < jobs.length; k++) {
      if (S.fetchStop) break;
      const j = jobs[k], done = Date.now() - t0, left = k ? done / k * (jobs.length - k) / 1000 : jobs.slice(k).reduce((t, x) => t + FETCH_SECS[x.t], 0);
      status(`Fetching ${j.label} (${k + 1}/${jobs.length}) · ${mmss(left)} left`);
      let m;
      try { m = await j.run(); misses = 0; } catch (e) {
        // with Mem set to 128 internal voices the FS1R has no internal Fseqs and ignores those requests:
        // note it, skip the remaining Fseqs and carry on with the rest of the fetch
        if (j.t === "fseq") { if (!noFseq) { noFseq = true; while (jobs[k + 1]?.t === "fseq") k++; } misses = 0; continue; }
        missed.push(j.label); lastErr = e.message; if (++misses >= 3) { failed = `${j.label}: ${e.message} (3 in a row, so the FS1R seems to have stopped answering)`; break; } continue;
      }
      let item;
      if (j.t === "voice" || j.t === "pvoice") { const v = Voice.fromBulk(m); item = libItem("voice", v.name, v.d, { category: v.get("category") }); if (skipInit && /^init ?voice$/i.test(v.name.trim())) item = null; }
      else if (j.t === "perf" || j.t === "pperf") { const p = new Performance(m.slice(9, 9 + PERF_BYTES)); item = libItem("perf", p.name, p.d, { category: p.get("pCategory") }); if (skipInit && /^init ?perf/i.test(p.name.trim())) item = null; }
      else item = libItem("fseq", fseqName(m), m);
      // presets are selected indirectly; if the unit keeps sending the same patch, it isn't switching
      const data = m.slice(9, -2).join();
      if (isPreset(j)) {
        sameRun = data === lastData ? sameRun + 1 : 0;
        if (sameRun >= 3) { S.library = S.library.filter(x => !recent.includes(x.src)); added -= recent.length; failed = j.t === "pperf" ? "The FS1R kept sending the same performance, so it isn't switching programs. On the FS1R set Program Change Rcv and Bank Select Rcv to on, put it in PLAY (performance) mode, and try again." : "The FS1R kept sending the same voice, so part 1 isn't switching voices."; break; }
      }
      if (!isPreset(j) || !sameRun) recent.length = 0;
      lastData = data;
      if (!item) { skipped++; continue; }
      item.tags = j.tag; item.src = j.src; recent.push(j.src);
      const old = S.library.findIndex(x => x.src === j.src);
      if (old >= 0) { S.library[old] = { ...item, tags: S.library[old].tags || item.tags, notes: S.library[old].notes }; }
      else S.library.splice(at++, 0, item);
      added++;
      if (added % 24 === 0) { saveLib(); renderLibrary(); }
    }
  } catch (e) { failed = e.message; }
  if (backup) midi.sendPerformance(new Performance(backup));
  S.fetching = false; $("#libfetch").textContent = "fetch from fs1r"; $("#libfetch").classList.remove("busy");
  saveLib(); renderLibrary();
  const summary = `Fetched ${added} patch${added === 1 ? "" : "es"}${sysNote}` + (skipped ? `, skipped ${skipped} empty Init slot${skipped === 1 ? "" : "s"}` : "") + (backup ? ". The FS1R's performance edit buffer was put back" : "") + (noFseq ? ". No internal Fseqs: the FS1R only has them when UTILITY → SYSTEM → Others → Mem is IntVoice64, so there were none to copy" : "");
  const missNote = missed.length && !failed ? `. ${missed.length} didn't arrive (${missed.slice(0, 4).join(", ")}${missed.length > 4 ? "…" : ""}: ${lastErr}); fetch again to fill them in` : "";
  if (failed) status(`${summary}. Stopped at ${failed}`, "err");
  else if (missNote) status(summary + missNote + ".", "err");
  else status(summary + (S.fetchStop ? " (stopped)." : "."), "ok");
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
function setKeyboard(on) {
  S.kbd = on; store.set("fs1r.kbd", on);
  $("#kbd").hidden = !on; $("#kbdtoggle").setAttribute("aria-pressed", on); $("#kbdtoggle").classList.toggle("on", on);
  if (!on) midi.allNotesOff();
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
// ------------------------------------------------------------------ recipe book
// Sounds that worked, saved with the request that produced them. Matching recipes go to the assistant
// as worked examples, so it can adapt one instead of designing from scratch (fewer turns, better results
// from small models). Matching is plain word overlap, done here, with no AI.
S.recipes = [];
const STOP = new Set("a an the and or of for to with in on into my me i it its this that some like more less make give create want need sound patch voice please can you something kind sort bit".split(" "));
const SYN = { rhodes: "ep", wurli: "ep", wurlitzer: "ep", "e-piano": "ep", epiano: "ep", electric: "ep", dx: "ep", keys: "piano", bells: "bell", chime: "bell", chimes: "bell", glock: "bell", basses: "bass", sub: "bass", pads: "pad", strings: "string", horn: "brass", horns: "brass", trumpet: "brass", vox: "vocal", voice: "vocal", choir: "vocal", vowel: "vocal", formant: "vocal", leads: "lead", plucked: "pluck", plucks: "pluck", organs: "organ", drums: "perc", drum: "perc", percussion: "perc", fx: "sfx" };
const words = t => String(t || "").toLowerCase().replace(/[^a-z0-9\- ]+/g, " ").split(/\s+/).filter(w => w.length > 1 && !STOP.has(w)).map(w => SYN[w] || w.replace(/s$/, ""));
async function loadRecipes() { try { const r = await libDB.get("recipes"); if (Array.isArray(r)) S.recipes = r; } catch {} }
function saveRecipes() { libDB.put("recipes", S.recipes).catch(() => status("Couldn't save recipes.", "err")); }
function findRecipes(text, n) {
  const q = new Set(words(text)); if (!q.size) return [];
  return S.recipes.map(r => {
    const title = new Set(words(r.title)), body = new Set(words([r.prompt, r.tags, r.notes, CATEGORIES[r.category]].join(" ")));
    let score = 0; for (const w of q) score += title.has(w) ? 3 : body.has(w) ? 1 : 0;
    return { r, score };
  }).filter(x => x.score >= 2).sort((a, b) => b.score - a.score || (b.r.uses || 0) - (a.r.uses || 0)).slice(0, n).map(x => x.r);
}
function recipeExamples(hits) {
  return "=== SAVED RECIPES (sounds the user saved from earlier sessions because they worked) ===\n" +
    "If one is close to the request, adapt it: copy its key settings (algorithm, ratios, levels, envelopes, effects) into the patch, then adjust. Ignore any that don't fit.\n\n" +
    hits.map(r => `### ${r.title}${r.category ? ` (${CATEGORIES[r.category]})` : ""}\nRequest: ${r.prompt}${r.notes ? `\nNotes: ${r.notes}` : ""}\n${r.summary.slice(0, 1800)}`).join("\n\n");
}
let pendingExamples = "";
ai.getExamples = () => pendingExamples;
function fxLine() { return `Effects: reverb ${S.perf.show("revType")}, variation ${S.perf.show("varType")}, insertion ${S.perf.show("insType")}.`; }
function recipeFromCurrent(prompt) {
  return { id: Date.now() + Math.random(), title: (S.voice.name || prompt).trim(), prompt, category: S.voice.get("category"), notes: "", tags: "", data: b64(S.voice.d), summary: patchSummary(S.voice) + "\n" + fxLine(), created: new Date().toISOString(), uses: 0 };
}
function editRecipe(r, isNew) {
  const d = $("#recipedlg");
  $("#rc-title").value = r.title; $("#rc-prompt").value = r.prompt; $("#rc-notes").value = r.notes || ""; $("#rc-tags").value = r.tags || "";
  $("#rc-cat").replaceChildren(...CATEGORIES.map((c, n) => h("option", { value: n, selected: (r.category || 0) === n }, c)));
  d.onclose = () => {
    if (d.returnValue !== "ok") return;
    Object.assign(r, { title: $("#rc-title").value.trim() || r.title, prompt: $("#rc-prompt").value.trim(), notes: $("#rc-notes").value.trim(), tags: $("#rc-tags").value.trim(), category: +$("#rc-cat").value });
    if (isNew) S.recipes.unshift(r);
    saveRecipes(); if ($("#recipesdlg").open) renderRecipes();
    status(isNew ? `Saved recipe "${r.title}". Requests with similar words will use it as an example.` : `Updated recipe "${r.title}".`, "ok");
  };
  d.returnValue = ""; d.showModal(); $("#rc-title").focus();
}
function renderRecipes() {
  const q = words($("#rc-search").value), list = $("#rc-list");
  const items = S.recipes.filter(r => !q.length || q.every(w => words([r.title, r.prompt, r.notes, r.tags, CATEGORIES[r.category]].join(" ")).some(x => x.includes(w))));
  list.replaceChildren(...(items.length ? items.map(r => h("div", { class: "rcitem" },
    h("div", {}, h("b", {}, r.title), r.category ? h("span", { class: "dim" }, " · " + CATEGORIES[r.category]) : "", r.uses ? h("span", { class: "dim" }, ` · used ${r.uses}×`) : "",
      h("div", { class: "dim" }, "“" + r.prompt + "”"), r.notes ? h("div", { class: "lnote" }, r.notes) : ""),
    h("div", { class: "rcbtns" },
      h("button", { title: "Load this sound into the voice editor (and the selected part) to start from it", onclick: () => { pushUndo(); S.voice = new Voice(unb64(r.data)); afterLoad(); $("#recipesdlg").close(); status(`Loaded recipe "${r.title}". Ask the assistant to adjust it from here.`, "ok"); } }, "load"),
      h("button", { onclick: () => editRecipe(r, false) }, "edit"),
      h("button", { class: "icon", title: "Delete", onclick: () => { if (confirm(`Delete recipe "${r.title}"?`)) { S.recipes.splice(S.recipes.indexOf(r), 1); saveRecipes(); renderRecipes(); } } }, "×"))))
    : [h("p", { class: "dim" }, S.recipes.length ? "No matches." : "No recipes yet. When the assistant makes a sound you like, click “save as recipe” under its reply. You can also save any library voice as a recipe from its ✎ box.")]));
  $("#rc-count").textContent = S.recipes.length + (S.recipes.length === 1 ? " recipe" : " recipes");
}
function exportRecipes() {
  const a = h("a", { href: URL.createObjectURL(new Blob([JSON.stringify({ fs1rRecipes: 1, recipes: S.recipes }, null, 1)], { type: "application/json" })), download: "fs1r-recipes.json" });
  document.body.append(a); a.click(); a.remove();
}
async function importRecipes(file) {
  try {
    const j = JSON.parse(await file.text()), got = (j.recipes || []).filter(r => r && r.data && r.summary);
    const have = new Set(S.recipes.map(r => r.data + r.prompt)); const fresh = got.filter(r => !have.has(r.data + r.prompt));
    S.recipes.unshift(...fresh); saveRecipes(); renderRecipes(); status(`Imported ${fresh.length} recipe${fresh.length === 1 ? "" : "s"}${got.length > fresh.length ? ` (${got.length - fresh.length} already here)` : ""}.`, "ok");
  } catch (e) { status("That isn't a recipes file: " + e.message, "err"); }
}

function chatMsg(kind, html) { const el = h("div", { class: "msg " + kind }); el.innerHTML = html; $("#chatlog").append(el); el.scrollIntoView({ block: "end" }); return el; }
async function sendChat(text) {
  text = text.trim(); if (!text || S.chatBusy) return;
  $("#chatin").value = ""; $("#chips").hidden = true;
  chatMsg("user", esc(text));
  const hits = findRecipes(text, ai.provider === "anthropic" ? 3 : 2);
  pendingExamples = hits.length ? recipeExamples(hits) : "";
  if (hits.length) { hits.forEach(r => r.uses = (r.uses || 0) + 1); saveRecipes(); chatMsg("note", "using saved recipe" + (hits.length > 1 ? "s" : "") + ": " + hits.map(r => `<b>${esc(r.title)}</b>`).join(", ")); }
  const thinking = chatMsg("ai thinking", "");
  const who = ai.who, via = ai.providerName.toLowerCase();
  const t0 = Date.now(); let step = "asking " + who;
  const tick = () => { thinking.textContent = `${step}… ${Math.round((Date.now() - t0) / 1000)}s`; };
  tick(); const timer = setInterval(tick, 1000);
  S.chatBusy = true; $("#chatsend").textContent = "stop"; $("#chatsend").classList.remove("primary");
  // the whole reply (however many steps it takes) is one undo step
  const before = snap(); let changedAny = false; S.aiBatch = true;
  status("Assistant is working…");
  try {
    await ai.send(text, ev => {
      if (ev.type === "status") { step = ev.text; tick(); }
      if (ev.type === "text") { chatMsg("ai", md(ev.text) + `<span class="via">via ${esc(via)}</span>`); $("#chatlog").append(thinking); }
      if (ev.type === "changes") { changedAny = true; chatMsg("changes", (ev.summary ? `<b>${esc(ev.summary)}</b>` : "<b>Changes</b>") + "<ul>" + ev.log.map(l => l.id ? `<li><button type="button" class="golink" data-go-id="${l.id}" data-go-op="${l.op}" title="Show this control">${esc(l.text)}</button></li>` : `<li class="${l.error ? "err" : ""}">${esc(l.text)}</li>`).join("") + "</ul>"); $("#chatlog").append(thinking); }
    });
    status("Assistant done.", "ok");
  } catch (e) { chatMsg("error", esc(e.message)); status(e.message, "err"); }
  S.aiBatch = false;
  if (changedAny) { S.undo.push(before); if (S.undo.length > 100) S.undo.shift(); S.redo = []; renderHeader(); }
  pendingExamples = "";
  clearInterval(timer); thinking.remove();
  if (changedAny) {
    // offer to keep this result; the recipe stores the sound as it is when the button is clicked
    const offer = chatMsg("recipe-offer", "");
    offer.append(h("button", { title: "Like this sound? Save it with your request, so similar requests start from it", onclick: () => editRecipe(recipeFromCurrent(text), true) }, "save as recipe"));
  }
  S.chatBusy = false; $("#chatsend").textContent = "send"; $("#chatsend").classList.add("primary");
}


// ------------------------------------------------------------------ front panel banner
// Mirrors the FS1R's own panel: LCD, mode buttons, PART, CURSOR, VALUE, ENTER/EXIT, SEARCH, MUTE/SOLO and the
// four knobs (edit mode: part/op, group, cursor, value; tone mode: attack, release, formant, FM; assign: KN1-4).
const PANEL_ICONS = ["PART", "MIDI", "BANK/PGM", "VOL", "FLT", "PAN", "REV", "VAR", "INS", "KEY"];
function goMode(mode) {
  const pages = MODES[mode].pages, cur = modeOf(S.tab);
  if (cur !== mode) S.tab = (mode === "voice" && S._lastVoiceTab) || pages[0][0];
  renderEditor();
}
function cursor(d) {
  const pages = MODES[modeOf(S.tab)].pages, i = pages.findIndex(p => p[0] === S.tab);
  S.tab = pages[(i + d + pages.length) % pages.length][0]; renderEditor();
}
function partOrOp(d) {
  if (modeOf(S.tab) === "voice") { S.op = (S.op + d + 8) % 8; if (S.tab === "overview") S.tab = "operator"; renderEditor(); }
  else selectPart((midi.part + d + 4) % 4);
}
function nudgeLast(d) {
  if (!S.last) { status("Touch a control first, then VALUE changes it.", "err"); return; }
  const { id, op } = S.last; change(id, op, getVal(id, op) + d);
  controlEl(id, op)?.scrollIntoView({ block: "nearest" });
}
// GROUP: step through the controls on the current page (selects the one VALUE changes)
function stepGroup(d) {
  const els = $$("#editor .knob, #editor .seg, #editor select[data-id]").filter(e => e.dataset.id);
  if (!els.length) return;
  let i = S.last ? els.findIndex(e => e.dataset.id === S.last.id && +e.dataset.op === S.last.op) : -1;
  i = (i + d + els.length) % els.length;
  S.last = { id: els[i].dataset.id, op: +els[i].dataset.op }; flash(S.last.id, S.last.op); updatePanel();
}
function panelKnob(i, steps) {
  if (S.knobMode === "tone") {
    const id = ["partAttack", "partRelease", "partFormant", "partFm"][i];
    change(id, midi.part, getVal(id, midi.part) + steps); return;
  }
  if (S.knobMode === "assign") {
    S.kn = S.kn || [64, 64, 64, 64];
    S.kn[i] = Math.max(0, Math.min(127, S.kn[i] + steps));
    midi.cc(S.sys.get(["sysCcKN1", "sysCcKN2", "sysCcKN3", "sysCcKN4"][i]), S.kn[i]);
    S.lcdOverride = [`KN${i + 1}`, String(S.kn[i])]; updatePanel(); return;
  }
  const d = Math.sign(steps);
  if (i === 0) partOrOp(d); else if (i === 1) stepGroup(d); else if (i === 2) cursor(d); else nudgeLast(steps);
}
function buildPanel() {
  const P = $("#panel");
  // one grid cell: a label above one or two buttons (as on the mockup / the hardware)
  const cell = (label, keys, blue = false) => h("div", { class: "pcell2" }, h("span", { class: "plab" + (blue ? " blue" : "") }, label), h("div", { class: "pair" }, keys));
  const key = (text, title, fn, cls = "", short = "") => h("button", { type: "button", class: "pbtn " + cls, title, "aria-label": title, "data-short": short, "data-hint": title, "data-hint-title": text || short, onclick: fn }, text);
  const dragKnob = (cls, onStep, pxPerStep) => {
    const k = h("div", { class: cls, role: "slider", tabindex: 0 }, h("div", { class: "pind" }));
    let y = null;
    k.addEventListener("pointerdown", e => { e.preventDefault(); k.setPointerCapture(e.pointerId); y = e.clientY; S._dragUndo = false; });
    k.addEventListener("pointermove", e => { if (y == null) return; const px = pxPerStep(), st = Math.trunc((y - e.clientY) / px); if (st) { y -= st * px; onStep(st); k.style.setProperty("--rot", ((parseFloat(k.style.getPropertyValue("--rot")) || 0) + st * 6) + "deg"); } });
    const end = () => { if (y == null) return; y = null; S.lcdOverride = null; endChange(S.last?.id); };
    k.addEventListener("pointerup", end); k.addEventListener("pointercancel", end);
    k.addEventListener("keydown", e => { const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); onStep(d); endChange(S.last?.id); } });
    return k;
  };
  const vol = dragKnob("pknob vol", st => change("pVolume", 0, getVal("pVolume") + st), () => 4);
  vol.setAttribute("aria-label", "Volume (performance volume)"); vol.dataset.hint = "Performance volume."; vol.dataset.hintTitle = "volume";
  const tops = ["attack", "release", "formant", "fm"], bots = ["part/op", "group", "cursor", "value"];
  const knobs = [0, 1, 2, 3].map(i => {
    const k = dragKnob("pknob big", st => panelKnob(i, st), () => (i === 3 || S.knobMode !== "edit" ? 4 : 18));
    k.setAttribute("aria-label", `Panel knob ${i + 1}`);
    return h("div", { class: "pk" }, h("span", { class: "ptop", "data-k": i }, tops[i]), k, h("span", { class: "pbot", "data-k": i }, `${i + 1} · ${bots[i]}`));
  });
  const voice = () => modeOf(S.tab) === "voice";
  P.replaceChildren(
    h("div", { class: "pcard" },
      h("div", { class: "pvol" }, vol, h("span", { class: "plab" }, "volume")),
      h("div", { class: "plcdwrap" },
        h("div", { class: "plcd", "data-hint": "Shows the mode, the page, and the last control you touched with its value.", "data-hint-title": "lcd" },
          h("div", { class: "l1" }, h("span", { id: "lcd1" }), h("span", { id: "lcdPart" })),
          h("div", { class: "l2", id: "lcdPage" }),
          h("div", { class: "l3" }, h("span", { id: "lcdParam" }), h("span", { id: "lcdVal" }))),
        h("div", { class: "picons" }, PANEL_ICONS.map(n => h("span", { "data-icon": n }, n)))),
      h("div", { class: "pgrid" },
        cell("play", [key("", "PLAY: back to the voice overview", () => { S.tab = "overview"; renderEditor(); }, "lamp", "play")]),
        cell("edit perform", [key("", "EDIT PERFORM: parts, controllers, Fseq", () => goMode("perform"), "lamp mode-perform", "perform")], true),
        cell("mute / solo", [key("m/s", "Mute the selected operator (voice edit)", () => { if (!voice()) { status("Mute/solo works on operators in voice edit.", "err"); return; } S.muted.has(S.op) ? S.muted.delete(S.op) : S.muted.add(S.op); applyMutes(); renderEditor(); })]),
        cell("part · all", [key("−", "Previous part (operator in voice edit)", () => partOrOp(-1)), key("+", "Next part (operator in voice edit)", () => partOrOp(1))]),
        cell("util", [key("", "UTIL: system settings", () => goMode("util"), "lamp mode-util", "util")]),
        cell("edit effect", [key("", "EDIT EFFECT: reverb, variation, insertion, EQ", () => goMode("effect"), "lamp mode-effect", "effect")], true),
        cell("enter", [key("ent", "Open what's selected", () => { if (S.tab === "overview") { S.tab = "operator"; renderEditor(); } })]),
        cell("cursor", [key("◀", "Previous page", () => cursor(-1)), key("▶", "Next page", () => cursor(1))]),
        cell("search", [key("", "SEARCH: the library search box", () => { document.body.dataset.pane = "lib"; $("#libsearch").focus(); }, "lamp", "search")]),
        cell("edit voice", [key("", "EDIT VOICE: the voice editor", () => goMode("voice"), "lamp mode-voice", "voice")], true),
        cell("exit", [key("exit", "Back to the voice overview", () => { S.tab = "overview"; renderEditor(); })]),
        cell("value", [key("−", "Lower the value on the LCD", () => { nudgeLast(-1); endChange(S.last?.id); }), key("+", "Raise the value on the LCD", () => { nudgeLast(1); endChange(S.last?.id); })])),
      h("div", { class: "pleds" },
        h("button", { type: "button", class: "pled", id: "ledTone", "aria-label": "Knobs: attack, release, formant, FM", "data-hint": "Top light: the knobs become ATTACK, RELEASE, FORMANT and FM for the current part, like the hardware.", "data-hint-title": "knob mode", onclick: () => { S.knobMode = S.knobMode === "tone" ? "edit" : "tone"; updatePanel(); } }),
        h("button", { type: "button", class: "pled", id: "ledAssign", "aria-label": "Knobs: KN1 to KN4", "data-hint": "Bottom light: the knobs send the assignable controls KN1–KN4 (their CC numbers are on the UTIL page).", "data-hint-title": "knob mode", onclick: () => { S.knobMode = S.knobMode === "assign" ? "edit" : "assign"; updatePanel(); } })),
      h("div", { class: "pknobs" }, knobs)),
    h("button", { type: "button", id: "panelToggle", class: "icon", title: "Collapse or expand the front panel", "aria-label": "Collapse or expand the front panel", onclick: () => setPanel(!S.panel) }, "▴"));
}
function setPanel(open) { S.panel = open; store.set("fs1r.panel", open); $("#panel").classList.toggle("collapsed", !open); $("#panelToggle").textContent = open ? "▴" : "▾"; }
function updatePanel() {
  if (!$("#lcd1")) return;
  const mode = modeOf(S.tab), page = MODES[mode].pages.find(p => p[0] === S.tab)?.[1] || "";
  if (mode === "voice") S._lastVoiceTab = S.tab;
  $("#lcd1").textContent = mode === "util" ? "UTILITY" : "EDIT " + mode.toUpperCase();
  $("#lcdPart").textContent = mode === "voice" && S.tab === "operator" ? "OP" + (S.op + 1) : "P" + (midi.part + 1);
  $("#lcdPage").textContent = page.toUpperCase();
  let lp = mode === "voice" ? S.voice.name : S.perf.name, lv = "";
  if (S.lcdOverride) [lp, lv] = S.lcdOverride;
  else if (S.last && src(S.last.id)) { const w = src(S.last.id); lp = (w.p.scope === "op" ? `OP${S.last.op + 1} ` : w.p.scope === "part" ? `P${S.last.op + 1} ` : "") + w.p.label.toUpperCase(); lv = showVal(S.last.id, S.last.op); }
  $("#lcdParam").textContent = lp; $("#lcdVal").textContent = lv;
  const lit = { PART: mode === "perform", MIDI: mode === "util", "BANK/PGM": S.tab === "parts", VOL: S.tab === "parts", PAN: S.tab === "parts", FLT: S.tab === "common", REV: S.tab === "reverb", VAR: S.tab === "variation", INS: S.tab === "insertion", KEY: S.knobMode !== "edit" };
  $$("[data-icon]").forEach(e => e.classList.toggle("on", !!lit[e.dataset.icon]));
  for (const m of Object.keys(MODES)) $$(".mode-" + m).forEach(b => b.classList.toggle("on", m === mode));
  const vk = $(".pknob.vol"); if (vk) vk.style.setProperty("--rot", (S.perf.get("pVolume") / 127 * 270 - 135) + "deg");
  $("#ledTone").classList.toggle("on", S.knobMode === "tone"); $("#ledAssign").classList.toggle("on", S.knobMode === "assign");
  $$(".ptop").forEach(e => { e.classList.toggle("on", S.knobMode !== "edit"); e.textContent = S.knobMode === "assign" ? "kn" + (+e.dataset.k + 1) : ["attack", "release", "formant", "fm"][+e.dataset.k]; });
  $$(".pbot").forEach(e => e.classList.toggle("on", S.knobMode === "edit"));
}

// ------------------------------------------------------------------ init
function bind() {
  bindKnobs($("#editor")); bindHints();
  $("#hints").onclick = () => setHints(!S.hints);
  $("#kbdtoggle").onclick = () => setKeyboard(!S.kbd);
  $$("#modes button").forEach(b => b.addEventListener("click", () => goMode(b.dataset.mode)));
  buildPanel(); setPanel(S.panel);
  $("#vname").addEventListener("change", e => { pushUndo(); S.voice.name = e.target.value; for (let i = 0; i < 10; i++) midi.sendVoiceByte(i, S.voice.d[i]); saveCurrent(); });
  $("#undo").onclick = undo; $("#redo").onclick = redo;
  window.addEventListener("keydown", e => { if ((e.metaKey || e.ctrlKey) && e.key === "z" && !e.target.matches("input,textarea")) { e.preventDefault(); e.shiftKey ? redo() : undo(); } });

  $("#connect").onclick = async () => {
    try { await midi.connect(); renderPorts(); status("MIDI ready. Choose the ports your FS1R is on.", "ok"); }
    catch (e) { status(e.message || "MIDI access was refused.", "err"); }
  };
  midi.onPorts = renderPorts;
  $("#min").onchange = e => { midi.setInput(e.target.value); store.set("fs1r.in", e.target.value); renderPorts(); };
  $("#mkeys").onchange = e => { midi.setKeys(e.target.value); store.set("fs1r.keys", e.target.value); renderPorts(); status(midi.keysIn ? `Playing the FS1R from ${midi.keysIn.name} (channel ${midi.channel + 1}).` : "Controller keyboard off."); };
  $("#mout").onchange = e => { midi.setOutput(e.target.value); store.set("fs1r.out", e.target.value); renderPorts(); };
  $("#devid").value = store.get("fs1r.dev", 1); midi.deviceId = $("#devid").value - 1;
  $("#devid").onchange = e => { midi.deviceId = Math.max(0, Math.min(15, e.target.value - 1)); store.set("fs1r.dev", midi.deviceId + 1); };
  $("#part").value = store.get("fs1r.part", 1); midi.part = $("#part").value - 1;
  $("#part").onchange = e => selectPart(Math.max(0, Math.min(3, e.target.value - 1)));
  $("#chan").value = store.get("fs1r.chan", 1); midi.channel = $("#chan").value - 1;
  $("#chan").onchange = e => { midi.channel = e.target.value - 1; store.set("fs1r.chan", +e.target.value); };
  $("#autosend").checked = S.autoSend;
  $("#autosend").onchange = e => { S.autoSend = e.target.checked; store.set("fs1r.autoSend", S.autoSend); };

  // fetch / send act on what the current mode edits: the voice, the performance, or the system settings
  $("#fetch").onclick = async () => {
    const mode = modeOf(S.tab);
    try {
      if (mode === "util") { status("Fetching system settings…"); const m = await midi.requestSystem(); S.sys = new SystemSettings(m.slice(9, 9 + SYS_BYTES)); S.sysFetched = true; saveSys(); renderEditor(); status("Fetched the FS1R's system settings.", "ok"); }
      else if (mode !== "voice") { status("Fetching performance…"); const m = await midi.requestPerformance(); pushUndo(); S.perf = new Performance(m.slice(9, 9 + PERF_BYTES)); savePerf(); renderEditor(); status(`Fetched performance "${S.perf.name}".`, "ok"); }
      else { status("Fetching voice from the FS1R…"); const m = await midi.requestPartVoice(); pushUndo(); S.voice = Voice.fromBulk(m); afterLoad(false); status(`Fetched "${S.voice.name}" from part ${midi.part + 1}.`, "ok"); }
    } catch (e) { status(e.message, "err"); }
  };
  $("#send").onclick = () => {
    if (!midi.ready) return status("Connect MIDI first.", "err");
    const mode = modeOf(S.tab);
    if (mode === "util") { for (const p of SYSTEM) midi.sendChange({ hh: 0, mm: 0, ll: p.off, value: p.wide ? (S.sys.d[p.off] << 7) | S.sys.d[p.off + 1] : S.sys.d[p.off] }); status("Sent system settings.", "ok"); }
    else if (mode !== "voice") { midi.sendPerformance(S.perf); status(`Sent performance "${S.perf.name}" to the FS1R's edit buffer.`, "ok"); }
    else { midi.sendVoiceToPart(S.voice); status(`Sent "${S.voice.name}" to part ${midi.part + 1} (edit buffer).`, "ok"); }
  };
  $("#write").onclick = async () => {
    if (!midi.ready) return status("Connect MIDI first.", "err");
    const n = await askText("Write to internal slot", "", "Slot 1-128. This overwrites that voice on the FS1R.");
    const slot = parseInt(n, 10); if (!(slot >= 1 && slot <= 128)) return;
    midi.writeVoiceToInternal(S.voice, slot - 1); status(`Wrote "${S.voice.name}" to internal voice ${slot}. (Memory protect must be off.)`, "ok");
  };
  $("#init").onclick = () => { if (!confirm("Replace the current voice with INIT?")) return; pushUndo(); S.voice = Voice.init(); afterLoad(); status("INIT voice"); };
  $("#panic").onclick = () => { midi.allNotesOff(); for (let n = 0; n < 128; n++) midi.noteOff(n); };

  $("#libsearch").addEventListener("input", e => { S.libFilter = e.target.value; renderLibrary(); });
  $("#libsave").onclick = async () => {
    const tags = await askText(`Save "${S.voice.name}" to the library`, "", 'Tags (optional), e.g. "brass, warm"');
    if (tags === null) return;
    addToLib(S.voice, { tags }); S.selectedLib = 0; saveLib(); renderLibrary(); status("Saved to library.", "ok");
  };
  $("#libimport").onclick = () => $("#file").click();
  $("#file").onchange = async e => {
    const found = [];
    for (const f of e.target.files) parseSyx(new Uint8Array(await f.arrayBuffer())).forEach(it => found.push({ ...it, tags: f.name.replace(/\.syx$/i, "") }));
    e.target.value = ""; S.library.unshift(...found); saveLib(); renderLibrary();
    const c = k => found.filter(x => x.kind === k).length, parts = [["voice", "voice"], ["perf", "performance"], ["fseq", "Fseq"]].map(([k, w]) => c(k) ? `${c(k)} ${w}${c(k) > 1 ? "s" : ""}` : "").filter(Boolean);
    status(found.length ? `Imported ${parts.join(", ")}.` : "No FS1R voices, performances or Fseqs found in that file. (DX7 files: send them to the FS1R directly; it converts them.)", found.length ? "ok" : "err");
  };
  $("#libexport").onclick = () => { const v = S.library.filter(it => (it.kind || "voice") === "voice"); if (!v.length) return; exportSyx(v.slice(0, 128).map(it => new Voice(unb64(it.data))), "fs1r-library.syx"); };
  $("#exportone").onclick = () => exportSyx([S.voice], (S.voice.name || "voice").replace(/\W+/g, "_") + ".syx");
  $("#libfetch").onclick = openFetch;
  $("#libbackup").onclick = runBackup;
  $("#librestore").onclick = () => $("#restorefile").click();
  $("#restorefile").onchange = e => { const f = e.target.files[0]; e.target.value = ""; if (f) runRestore(f); };
  $("#libdel").onclick = deleteShown;
  $("#fetchdlg").addEventListener("change", updateFetchEstimate);
  $$("#fetchdlg [data-all]").forEach(b => b.onclick = () => { const boxes = $$(`#fetchdlg input[name^=${b.dataset.all}]`), on = !boxes.every(c => c.checked); boxes.forEach(c => c.checked = on); updateFetchEstimate(); });
  $("#fetchgo").onclick = () => { $("#fetchdlg").close(); runFetch(); };
  $$("#libkinds button").forEach(b => b.onclick = () => { S.libKind = b.dataset.kind; S.libShow = 300; renderLibrary(); });

  $("#chatlog").addEventListener("click", e => { const b = e.target.closest(".golink"); if (b) reveal(b.dataset.goId, +b.dataset.goOp); });
  $("#chatform").addEventListener("submit", e => { e.preventDefault(); if (S.chatBusy) ai.stop(); else sendChat($("#chatin").value); });
  $("#chatin").addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendChat($("#chatin").value); } });
  $$("#chips button").forEach(b => b.onclick = () => sendChat(b.textContent));
  // Provider: switch in the chat header, or the settings box; every change is saved immediately
  const showProv = () => { const v = $("#provider").value; $("#cfg-groq").hidden = v !== "groq"; $("#cfg-ollama").hidden = v !== "ollama"; $("#cfg-anthropic").hidden = v !== "anthropic"; };
  const checkOllama = async () => {
    $("#ollamastat").textContent = "checking…";
    try {
      const names = await ai.ollamaModels();
      $("#ollamamodels").replaceChildren(...names.map(n => h("option", { value: n })));
      $("#ollamastat").textContent = !names.length ? "Ollama is running, but no models are installed yet. In Terminal: ollama pull qwen3:8b"
        : names.some(n => n === ai.ollamaModel || n === ai.ollamaModel + ":latest") ? `Ready. Installed: ${names.join(", ")}` : `"${ai.ollamaModel}" isn't installed. Installed: ${names.join(", ")}. Pick one, or run: ollama pull ${ai.ollamaModel}`;
    } catch (e) { $("#ollamastat").textContent = `Couldn't reach Ollama at ${ai.ollamaUrl}. Is the Ollama app running? (${e.message})`; }
  };
  $("#ollamacheck").onclick = checkOllama;
  $("#ollamamodel").addEventListener("change", e => { ai.ollamaModel = e.target.value.trim() || "qwen3:8b"; showSwitch(); checkOllama(); });
  $("#ollamaurl").addEventListener("change", e => { ai.ollamaUrl = e.target.value.trim() || "http://localhost:11434"; checkOllama(); });
  const showSwitch = () => { $("#provsw").value = ai.provider; $("#provsw").title = "Answering: " + ai.providerName; };
  const setProvider = v => { if (ai.provider === v) return; ai.provider = v; showSwitch(); status(`Assistant now uses ${ai.providerName}.`, "ok"); };
  $("#provsw").onchange = e => setProvider(e.target.value);
  $("#provider").onchange = () => { showProv(); setProvider($("#provider").value); if (ai.local) checkOllama(); };
  $("#apikey").addEventListener("input", e => ai.apiKey = e.target.value.trim());
  $("#model").addEventListener("change", e => { ai.model = e.target.value; showSwitch(); });
  $("#groqkey").addEventListener("input", e => ai.groqKey = e.target.value.trim());
  $("#groqmodel").addEventListener("input", e => { ai.groqModel = e.target.value.trim() || "openai/gpt-oss-120b"; showSwitch(); });
  $("#aisettings").onclick = () => {
    $("#provider").value = ai.provider; $("#apikey").value = ai.apiKey; $("#model").value = ai.model;
    $("#groqkey").value = ai.groqKey; $("#groqmodel").value = ai.groqModel;
    $("#ollamamodel").value = ai.ollamaModel; $("#ollamaurl").value = ai.ollamaUrl; $("#ollamastat").textContent = "";
    showProv(); $("#aidlg").showModal(); if (ai.local) checkOllama();
  };
  $("#aidlg").addEventListener("close", showSwitch);
  showSwitch();
  $("#recipes").onclick = () => { $("#rc-search").value = ""; renderRecipes(); $("#recipesdlg").showModal(); };
  $("#rc-search").oninput = renderRecipes;
  $("#rc-export").onclick = exportRecipes;
  $("#rc-import").onclick = () => $("#rc-file").click();
  $("#rc-file").onchange = e => { const f = e.target.files[0]; e.target.value = ""; if (f) importRecipes(f); };
  $("#rc-save").onclick = () => editRecipe(recipeFromCurrent(""), true);
  $("#le-recipe").onclick = () => {
    const it = S.library[S.editingLib]; if (!it) return;
    const v = new Voice(unb64(it.data)); $("#libeditdlg").close();
    editRecipe({ ...recipeFromCurrent(it.name), title: it.name, category: it.category || 0, notes: it.notes || "", tags: it.tags || "", data: it.data, summary: patchSummary(v) }, true);
  };
  $("#newchat").onclick = () => { ai.reset(); $("#chatlog").replaceChildren(); $("#chips").hidden = false; };
  $$(".mobnav button").forEach(b => b.onclick = () => { document.body.dataset.pane = b.dataset.pane; $$(".mobnav button").forEach(x => x.classList.toggle("on", x === b)); });
  $("#oct").textContent = octLabel();
  $("#octdn").onclick = () => { S.octave = Math.max(-3, S.octave - 1); $("#oct").textContent = octLabel(); };
  $("#octup").onclick = () => { S.octave = Math.min(3, S.octave + 1); $("#oct").textContent = octLabel(); };
}

bind(); buildKeyboard(); renderAll(); loadLibrary(); loadRecipes(); setHints(S.hints); setKeyboard(S.kbd);
if (!midi.supported) status("This browser has no Web MIDI. Open the editor in Chrome or Edge on a computer to talk to the FS1R. Editing, library and AI still work.", "err");
else navigator.permissions?.query({ name: "midi", sysex: true }).then(p => { if (p.state === "granted") $("#connect").click(); }).catch(() => {});
// for automated tests only (open the page with #test)
if (location.hash === "#test") window.__t = { S, Voice, Performance, b64, unb64, libDB };
