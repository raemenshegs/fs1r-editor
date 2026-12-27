// ------------------------------------------------------------------ speak mode (speech editor)
// Type words (or phonemes), shape each sound, see the formant/pitch timeline, send the result to the FS1R as an
// internal Fseq with the performance set to play it. Engine: speech.js (phonemes -> keyframes), fseq.js (-> SysEx).
// Only function declarations here: this file is appended after app.js in the build.

function speakState() {
  if (!S.speak) {
    S.speak = store.get("fs1r.speak", null) || { text: "Piper, Lilah", phonemes: "", phonOverride: false, edits: {}, name: "PIPRLILA", slot: 1, speed: 200, f0: 120, depth: 1, rate: 1, neutral: true, sel: null };
    if (!S.speak.phonemes) speakFromWords();
  }
  return S.speak;
}
function speakSave() { store.set("fs1r.speak", S.speak); }
function speakFromWords() {
  const sp = S.speak;
  if (!sp._dictReady) {
    loadDict().then(() => { sp._dictReady = true; if (!sp.phonOverride) { speakFromWords(); if (S.tab === "speak") renderEditor(); } });
  }
  const r = wordsToPhonemes(sp.text);
  sp.words = r.words; if (!sp.phonOverride) sp.phonemes = r.phonemes;
}
function speakWord() {
  const sp = speakState();
  const built = phonemesToFseq(sp.phonemes || "AX0", { f0: sp.f0, rate: sp.rate, depth: sp.depth, edits: sp.edits });
  return { word: { name: (sp.name || "WORD").toUpperCase().slice(0, 8), note: 48, speed: sp.speed, keys: built.keys }, built };
}
function speakRender() {
  try { const { word, built } = speakWord(); return { word, built, r: render(word), err: null }; }
  catch (e) { return { err: e.message }; }
}

function renderSpeak() {
  const sp = speakState(), R = speakRender();
  const set = (k, v, rebuildWords) => { sp[k] = v; if (rebuildWords) speakFromWords(); speakSave(); renderEditor(); };
  const slider = (label, k, min, max, step, fmt, hint) => h("label", { class: "sp-sl", title: hint || "" },
    h("span", {}, label), h("input", { type: "range", min, max, step, value: sp[k], oninput: e => { sp[k] = +e.target.value; e.target.nextSibling.textContent = fmt(sp[k]); speakSave(); speakRedraw(); }, onchange: () => renderEditor() }),
    h("output", {}, fmt(sp[k])));

  // what to say
  const unknown = (sp.words || []).filter(w => w.guessed);
  const say = card("say", COLORS.osc,
    h("label", { class: "sp-lab" }, "words"),
    h("input", { type: "text", class: "sp-text", value: sp.text, placeholder: "Type what the FS1R should say. Commas and periods add pauses.",
      onchange: e => { sp.text = e.target.value; sp.phonOverride = false; sp.edits = {}; speakFromWords(); speakSave(); renderEditor(); } }),
    h("label", { class: "sp-lab" }, "sounds ", h("span", { class: "dim" }, sp.phonOverride ? "(edited by hand)" : "(from the dictionary)")),
    h("div", { class: "sp-phrow" },
      h("input", { type: "text", class: "sp-ph", value: sp.phonemes, spellcheck: false,
        onchange: e => { sp.phonemes = e.target.value.trim().toUpperCase(); sp.phonOverride = true; speakSave(); renderEditor(); } }),
      sp.phonOverride ? h("button", { title: "Go back to the dictionary's sounds for the words", onclick: () => { sp.phonOverride = false; sp.edits = {}; speakFromWords(); speakSave(); renderEditor(); } }, "reset to words") : ""),
    unknown.length ? h("p", { class: "sp-warn" }, `Not in the dictionary, so guessed from the spelling: ${unknown.map(w => `${w.word} → ${w.phonemes}`).join(", ")}. Check the sounds and fix them if needed.`) : "",
    R.err ? h("p", { class: "sp-warn" }, R.err) : "",
    h("details", { class: "sp-help" }, h("summary", {}, "sound chart"), h("p", {}, PHONEME_HELP),
      h("p", {}, "Add 1 to a vowel to stress it (the loud syllable), 0 for unstressed. A low F3 gives an R colour; L and R glide into the next vowel.")));

  // the sounds, one chip each
  const segs = R.built ? R.built.segs : [];
  const selSeg = segs.find(s => s.src === sp.sel);
  const chips = h("div", { class: "sp-chips" }, ...segs.map(s => h("button", {
    class: "sp-chip k-" + s.kind + (s.src === sp.sel ? " on" : "") + (sp.edits[s.src] ? " edited" : ""),
    title: s.kind === "pause" ? "pause" : `${s.label}: ${Math.round(s.end - s.start)} ms`,
    onclick: () => { sp.sel = sp.sel === s.src ? null : s.src; speakSave(); renderEditor(); } }, s.label === "_" ? "·" : s.label)));
  let selPanel = h("p", { class: "dim sp-tip" }, "Click a sound to change its length, emphasis, loudness, pitch and formants, or drag its lines on the timeline.");
  if (selSeg) {
    const e = sp.edits[selSeg.src] || {}, vowel = selSeg.kind === "vowel";
    const upd = (k, v, i) => {
      const cur = sp.edits[selSeg.src] = { ...(sp.edits[selSeg.src] || {}) };
      if (i != null) { cur.f = (cur.f || [1, 1, 1, 1]).slice(); cur.f[i] = v; } else cur[k] = v;
      speakSave(); speakRedraw();
    };
    const rng = (label, k, min, max, step, val, fmt, i) => h("label", { class: "sp-sl" }, h("span", {}, label),
      h("input", { type: "range", min, max, step, value: val, oninput: ev => { upd(k, +ev.target.value, i); ev.target.nextSibling.textContent = fmt(+ev.target.value); }, onchange: () => renderEditor() }), h("output", {}, fmt(val)));
    const pct = v => Math.round(v * 100) + "%";
    selPanel = h("div", { class: "sp-sel" },
      h("div", { class: "sp-selhead" }, h("b", {}, selSeg.label === "_" ? "pause" : selSeg.label), h("span", { class: "dim" }, ` ${Math.round(selSeg.end - selSeg.start)} ms`),
        h("button", { onclick: () => { delete sp.edits[selSeg.src]; speakSave(); renderEditor(); } }, "reset this sound")),
      rng("length", "len", 0.4, 2.5, 0.05, e.len || 1, pct),
      vowel ? h("label", { class: "sp-sl" }, h("span", {}, "emphasis"), h("select", { onchange: ev => { upd("stress", +ev.target.value); renderEditor(); } },
        ...[["1", "stressed"], ["2", "secondary"], ["0", "unstressed"]].map(([v, l]) => h("option", { value: v, selected: String(e.stress ?? (selSeg.label.match(/\d/) || ["1"])[0]) === v }, l)))) : "",
      selSeg.kind !== "pause" ? rng("loudness", "lvl", 0.4, 1.3, 0.02, e.lvl ?? 1, pct) : "",
      selSeg.kind !== "pause" ? rng("pitch", "pitch", 0.7, 1.4, 0.01, e.pitch || 1, pct) : "",
      ...(selSeg.kind !== "pause" ? [0, 1, 2, 3].map(i => rng("F" + (i + 1), "f", 0.6, 1.6, 0.01, e.f?.[i] || 1, pct, i)) : []));
  }
  const sounds = card("sounds", COLORS.mod, chips, selPanel);

  // timeline
  const canvas = h("canvas", { id: "sp-canvas", height: 230 });
  const tl = card("timeline", COLORS.lvl, canvas,
    h("p", { class: "dim sp-tip" }, "Lines are the formants F1-F4 (brighter = louder), shaded bands are noise, the bottom lane is pitch. Drag a line inside a sound to move that formant or the pitch for that sound."),
    R.r ? h("p", { class: "dim" }, `${R.r.nFrames} frames · ${(R.r.nFrames * R.r.frameMs / 1000).toFixed(2)} s at ${sp.speed}% speed` + (R.r.nFrames > 512 ? " · too long: shorten the text or raise the speed" : "")) : "");

  // voice and send
  const midiNote = 12 * Math.log2(sp.f0 / 440) + 69;
  const send = card("voice & send", COLORS.noise,
    slider("pitch", "f0", 70, 320, 1, v => `${v} Hz (${noteName(Math.round(12 * Math.log2(v / 440) + 69))})`, "The voice's base pitch when you play the note-assign key (C2). Other keys transpose it."),
    slider("voice depth", "depth", 0.8, 1.25, 0.01, v => (v < 0.97 ? "deeper " : v > 1.03 ? "smaller " : "") + Math.round(v * 100) + "%", "Moves all formants: lower = bigger, deeper voice; higher = smaller, younger voice."),
    slider("pace", "rate", 0.6, 1.6, 0.01, v => Math.round(v * 100) + "%", "Speaking rate built into the sequence."),
    slider("Fseq speed", "speed", 50, 400, 5, v => v + "%", "Playback speed set in the performance. 200% gives finer timing for short sounds; the word's length stays the same."),
    h("div", { class: "sp-row" },
      h("label", {}, "name ", h("input", { type: "text", maxLength: 8, value: sp.name, class: "sp-name", onchange: e => set("name", e.target.value.toUpperCase().slice(0, 8)) })),
      h("label", {}, "slot ", h("select", { onchange: e => set("slot", +e.target.value) }, ...[1, 2, 3, 4, 5, 6].map(n => h("option", { value: n, selected: sp.slot === n }, "Int " + n))))),
    h("label", { class: "sp-check", title: "Sends a neutral voice (every operator in formant mode, no modulation) to part 1. Based on fs1r-wav2syx's test voice." },
      h("input", { type: "checkbox", checked: sp.neutral, onchange: e => set("neutral", e.target.checked) }), " load the neutral speech voice into part 1"),
    h("div", { class: "sp-row" },
      h("button", { class: "primary", onclick: speakSend, disabled: !R.r }, "send to fs1r"),
      h("button", { onclick: speakToLibrary, disabled: !R.r }, "save to library"),
      h("button", { onclick: speakExport, disabled: !R.r, title: "Save the Fseq, its performance and the neutral voice as one .syx file (load it later with restore)" }, "export word .syx")),
    h("p", { class: "dim sp-tip" }, "Internal Fseq slots need UTILITY → SYSTEM → Others → Mem = IntVoice64 on the FS1R. After sending, hold C2 (the C an octave below middle C)."));

  const root = h("div", { class: "speak" }, tl, h("div", { class: "sp-cols" }, say, sounds, send));
  requestAnimationFrame(() => speakDraw(R));
  return root;
}

// redraw the timeline only (fast path while dragging sliders)
function speakRedraw() { if (S.tab === "speak") speakDraw(speakRender()); }

const SP_TRACK = ["#e8a33d", "#e05d5d", "#58b47a", "#4fb3d9"];
function speakDraw(R) {
  const cv = $("#sp-canvas"); if (!cv || !R.r) return;
  const W = cv.clientWidth || 600, H = cv.height, dpr = window.devicePixelRatio || 1;
  if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.style.height = H + "px"; }
  const g = cv.getContext("2d"); g.setTransform(cv.width / W, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  const { r, built } = R, n = r.nFrames, ms = n * r.frameMs;
  const top = 20, fH = H - 20 - 62, pTop = top + fH + 12, pH = H - pTop - 4;
  const fy = hz => top + fH - (Math.log(Math.max(100, Math.min(8000, hz)) / 100) / Math.log(80)) * fH;
  const py = hz => pTop + pH - (Math.log(Math.max(60, Math.min(400, hz)) / 60) / Math.log(400 / 60)) * pH;
  const tx = t => (t / ms) * W;
  S.speakGeom = { W, top, fH, pTop, pH, fy, py, tx, ms, n, frameMs: r.frameMs };
  // sound bands + labels
  g.font = "11px Jost, sans-serif"; g.textBaseline = "top";
  for (const s of built.segs) {
    const x0 = tx(s.start), x1 = tx(s.end), on = s.src === S.speak.sel;
    g.fillStyle = on ? "rgba(255,255,255,.08)" : s.kind === "pause" ? "rgba(0,0,0,.25)" : "rgba(255,255,255,.02)";
    g.fillRect(x0, top, x1 - x0, H - top);
    g.strokeStyle = "rgba(255,255,255,.08)"; g.beginPath(); g.moveTo(x0 + .5, 0); g.lineTo(x0 + .5, H); g.stroke();
    g.fillStyle = on ? "#fff" : "rgba(255,255,255,.6)"; if (x1 - x0 > 10) g.fillText(s.label === "_" ? "·" : s.label, x0 + 3, 4);
  }
  // grid
  g.fillStyle = "rgba(255,255,255,.35)"; g.font = "10px Jost, sans-serif";
  for (const hz of [250, 500, 1000, 2000, 4000]) { const y = fy(hz); g.fillRect(0, y, W, 0.5); g.fillText(hz >= 1000 ? hz / 1000 + "k" : hz, 2, y - 11); }
  g.fillRect(0, pTop - 7, W, 0.5);
  // noise bands
  for (let i = 0; i < n; i++) {
    const f = r.frames[i], x = tx(i * r.frameMs), w = Math.max(1, tx(r.frameMs));
    for (let k = 0; k < 4; k++) { const [hz, lv] = f.u[k]; if (lv < 4) continue;
      g.fillStyle = `rgba(200,200,255,${(lv / 127) * 0.35})`; const y = fy(hz); g.fillRect(x, y - 9, w, 18); }
  }
  // formant lines, alpha = level
  for (let k = 0; k < 4; k++) {
    for (let i = 1; i < n; i++) {
      const a = r.frames[i - 1], b = r.frames[i], lv = (a.v[k][1] + b.v[k][1]) / 2;
      g.strokeStyle = SP_TRACK[k]; g.globalAlpha = 0.12 + 0.88 * (lv / 127); g.lineWidth = 1 + 2.5 * (lv / 127);
      g.beginPath(); g.moveTo(tx((i - 1) * r.frameMs), fy(a.v[k][0])); g.lineTo(tx(i * r.frameMs), fy(b.v[k][0])); g.stroke();
    }
  }
  g.globalAlpha = 1;
  // pitch lane (drawn where the voice sounds)
  g.strokeStyle = "#ddd"; g.lineWidth = 1.5;
  for (let i = 1; i < n; i++) {
    const a = r.frames[i - 1], b = r.frames[i], on = Math.max(...a.v.map(v => v[1])) > 8;
    g.globalAlpha = on ? 1 : 0.2; g.beginPath(); g.moveTo(tx((i - 1) * r.frameMs), py(a.f0)); g.lineTo(tx(i * r.frameMs), py(b.f0)); g.stroke();
  }
  g.globalAlpha = 1; g.fillStyle = "rgba(255,255,255,.4)"; g.fillText("pitch", 2, pTop);
  for (let k = 0; k < 4; k++) { g.fillStyle = SP_TRACK[k]; g.fillText("F" + (k + 1), W - 22, top + 4 + k * 13); }
  if (!cv._wired) { cv._wired = true; speakWireCanvas(cv); }
}

// drag a formant line (or the pitch line) inside a sound to change that sound's multiplier
function speakWireCanvas(cv) {
  const at = ev => { const b = cv.getBoundingClientRect(); return { x: ev.clientX - b.left, y: ev.clientY - b.top }; };
  const hit = ({ x, y }) => {
    const G = S.speakGeom, R = speakRender(); if (!G || !R.r) return null;
    const t = (x / G.W) * G.ms, seg = R.built.segs.find(s => t >= s.start && t < s.end && s.kind !== "pause");
    if (!seg) return null;
    const f = R.r.frames[Math.min(R.r.nFrames - 1, Math.max(0, Math.round(t / G.frameMs)))];
    if (y >= G.pTop - 7) return { seg, track: "pitch", hz: f.f0 };
    let best = null;
    for (let k = 0; k < 4; k++) { const d = Math.abs(G.fy(f.v[k][0]) - y); if (d < 14 && (!best || d < best.d)) best = { d, k }; }
    return best ? { seg, track: best.k, hz: f.v[best.k][0] } : { seg, track: null };
  };
  let drag = null;
  cv.addEventListener("pointerdown", ev => {
    const p = hit(at(ev)); if (!p) return;
    const sp = S.speak; sp.sel = p.seg.src;
    if (p.track === null) { speakSave(); renderEditor(); return; }
    const e = sp.edits[p.seg.src] || {};
    drag = { ...p, m0: p.track === "pitch" ? (e.pitch || 1) : (e.f?.[p.track] || 1) };
    cv.setPointerCapture(ev.pointerId); ev.preventDefault();
  });
  cv.addEventListener("pointermove", ev => {
    const G = S.speakGeom; if (!G) return;
    if (!drag) { const p = hit(at(ev)); cv.style.cursor = p && p.track !== null ? "ns-resize" : p ? "pointer" : "default"; return; }
    const { y } = at(ev), sp = S.speak;
    const cur = sp.edits[drag.seg.src] = { ...(sp.edits[drag.seg.src] || {}) };
    if (drag.track === "pitch") {
      const hz = 60 * Math.pow(400 / 60, (G.pTop + G.pH - y) / G.pH);
      cur.pitch = Math.max(0.7, Math.min(1.4, drag.m0 * hz / drag.hz));
    } else {
      const hz = 100 * Math.pow(80, (G.top + G.fH - y) / G.fH);
      cur.f = (cur.f || [1, 1, 1, 1]).slice(); cur.f[drag.track] = Math.max(0.6, Math.min(1.6, drag.m0 * hz / drag.hz));
    }
    if (!S._spRaf) S._spRaf = requestAnimationFrame(() => { S._spRaf = null; speakRedraw(); });
  });
  const end = () => { if (drag) { drag = null; speakSave(); renderEditor(); } };
  cv.addEventListener("pointerup", end); cv.addEventListener("pointercancel", end);
}

function speakPerfBulk(word, r, slot) {
  const p = new Performance(S.perf.d.slice());
  for (const [id, part, v] of fseqPerfSettings(word, slot, r)) p.set(id, part, v);
  return p;
}
function neutralVoiceBulk() { const m = Array.from(unb64(NEUTRAL_VOICE_B64)); m[2] = midi.deviceId; m[6] = 0x40; return m; }
// Sending order matters:
// 1. the Fseq bulk (~6 KB, about 2 s over MIDI), then a pause so the FS1R can store it;
// 2. point the performance at a preset Fseq and back, so the FS1R reloads the slot (re-sending the same
//    Fseq number changes nothing, and it keeps playing the copy it loaded before);
// 3. every Fseq setting, then the neutral voice.
async function speakSend() {
  if (!midi.ready) return status("Connect MIDI to send to the FS1R.", "err");
  if (S.speakBusy) return;
  const sp = speakState(), R = speakRender(); if (!R.r) return;
  if (R.r.nFrames > 512) return status("Too long for one Fseq (512 frames). Shorten the text or raise the Fseq speed.", "err");
  const wait = ms => new Promise(r => setTimeout(r, ms)), slot = sp.slot - 1;
  const btn = $$("button").find(b => b.textContent === "send to fs1r");
  S.speakBusy = true; if (btn) { btn.disabled = true; btn.textContent = "sending…"; }
  try {
    const bulk = fseqBulk(R.word, R.r, midi.deviceId, slot);
    status(`Sending "${R.word.name}" to internal Fseq ${sp.slot}…`);
    midi.lastLocal = Date.now(); midi.send(bulk);
    await wait(bulk.length / 3.1 + 500);                 // MIDI carries ~3.1 bytes per ms
    pushUndo();
    midi.sendChange(S.perf.force("fseqBank", 0, 1));     // preset bank for a moment...
    await wait(150);
    for (const [id, part, v] of fseqPerfSettings(R.word, slot, R.r)) midi.sendChange(S.perf.force(id, part, v)); // ...then back to Int, slot, settings
    savePerf();
    await wait(400);
    if (sp.neutral) midi.send(neutralVoiceBulk());
    status(`Sent "${R.word.name}" to internal Fseq ${sp.slot} and set the performance to play it on part 1${sp.neutral ? " with the neutral speech voice" : ""}. Hold C2 to hear it.`, "ok");
  } finally {
    S.speakBusy = false; if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = "send to fs1r"; }
  }
}
function speakToLibrary() {
  const sp = speakState(), R = speakRender(); if (!R.r) return;
  const { _dictReady, words, ...design } = sp;
  S.library.unshift(libItem("fseq", R.word.name, fseqBulk(R.word, R.r, 0, sp.slot - 1), { tags: "speech", notes: sp.text, speech: JSON.parse(JSON.stringify(design)) }));
  saveLib(); renderLibrary(); status(`Saved "${R.word.name}" to the library. Click it there to open it here again.`, "ok");
}
function speakExport() {
  const sp = speakState(), R = speakRender(); if (!R.r) return;
  const bytes = [...fseqBulk(R.word, R.r, midi.deviceId, sp.slot - 1), ...speakPerfBulk(R.word, R.r, sp.slot - 1).toBulk(midi.deviceId), ...(sp.neutral ? neutralVoiceBulk() : [])];
  saveFile(bytes, `${R.word.name.toLowerCase()}.syx`);
  status(`Exported ${R.word.name.toLowerCase()}.syx (Fseq for slot ${sp.slot}, performance${sp.neutral ? ", neutral voice" : ""}). Load it with restore.`, "ok");
}
function openSpeech(design) {
  S.speak = { ...JSON.parse(JSON.stringify(design)) }; speakFromWords(); speakSave();
  S.tab = "speak"; renderEditor(); status(`Opened "${S.speak.name}" in the speech editor.`, "ok");
}
