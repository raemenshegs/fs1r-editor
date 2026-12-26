// AI sound-design assistant: Claude via the Anthropic Messages API, called from the browser
// with the user's own API key. The model edits the patch through tools.
// Relies on: COMMON, VOICED, UNVOICED, byId, toRaw, fromRaw, rangeText, ALGORITHMS, KNOWLEDGE,
//            ratioToCoarseFine, hzToCoarseFine, Voice

const AI_TOOLS = [
  {
    name: "set_parameters",
    description: "Change one or more parameters of the voice being edited, or of the performance (effects, parts). Changes are sent to the FS1R immediately so the user can hear them. Use display values exactly as shown in the patch summary (signed numbers for +/- params, enum labels for lists, algorithm 1-88, operators 1-8). Pseudo-params: 'ratio' (voiced op frequency ratio, e.g. 1.41; sets Ratio mode), 'fixedHz' (voiced op fixed frequency in Hz; sets Fixed mode; use for Formant ops), 'noiseHz' (unvoiced op centre frequency in Hz).",
    input_schema: {
      type: "object",
      properties: {
        changes: {
          type: "array",
          items: {
            type: "object",
            properties: {
              param: { type: "string", description: "Parameter id from the reference, e.g. vLevel, algorithm, feedback, ratio, fixedHz" },
              op: { type: "integer", minimum: 1, maximum: 8, description: "Operator number for per-operator params (omit for common params)" },
              part: { type: "integer", minimum: 1, maximum: 4, description: "Part number for part parameters (part*). Defaults to the part being edited." },
              value: { type: ["number", "string"] },
            },
            required: ["param", "value"],
          },
        },
        summary: { type: "string", description: "One short line describing what these changes do to the sound" },
      },
      required: ["changes"],
    },
  },
  {
    name: "init_voice",
    description: "Reset the voice to a clean INIT patch (one sine carrier) before building a new sound from scratch. Ask before doing this if the user has an existing patch they might want to keep.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "rename_voice",
    description: "Set the voice name (max 10 characters).",
    input_schema: { type: "object", properties: { name: { type: "string" } }, required: ["name"] },
  },
];

function paramReference() {
  const line = p => `${p.id} (${p.label}): ${rangeText(p)}${p.hint ? " — " + p.hint : ""}`;
  return [
    "COMMON PARAMETERS (no op):", ...COMMON.map(line),
    "", "VOICED OPERATOR PARAMETERS (op 1-8):", ...VOICED.map(line),
    "", "UNVOICED (NOISE) OPERATOR PARAMETERS (op 1-8):", ...UNVOICED.map(line),
  ].join("\n");
}
function algorithmReference() {
  return ALGORITHMS.map(a => `${a.n}: ${a.edges.map(e => e[0] + ">" + e[1]).join(" ") || "(all parallel)"} | carriers ${a.carriers.join(",")} | fb ${a.fb ? a.fb[0] + ">" + a.fb[1] : "none"}`).join("\n");
}

export function patchSummary(v) {
  const a = v.algorithm;
  const val = (id, op) => fromRaw(byId[id], v.get(id, op));
  const pairs = (list, op, skip = []) => list.filter(p => !skip.includes(p.id)).map(p => `${p.id}=${val(p.id, op)}`).join(" ");
  const out = [];
  out.push(`Voice "${v.name}". Algorithm ${a.n}: ${a.edges.map(e => e[0] + ">" + e[1]).join(" ") || "all ops parallel"}; carriers ${a.carriers.join(",")}; feedback loop ${a.fb ? a.fb[0] + ">" + a.fb[1] : "none"}.`);
  out.push("COMMON: " + pairs(COMMON.filter(p => !/^(formant|fm)Ctl/.test(p.id) || v.get(p.id.replace(/(Dest|Uv|Op|Depth)$/, "Dest")) !== 0)));
  for (let op = 0; op < 8; op++) {
    const role = a.carriers.includes(op + 1) ? "CARRIER" : "modulator of " + a.edges.filter(e => e[0] === op + 1).map(e => "op" + e[1]).join(",");
    const freq = v.get("vMode", op) === 0 ? `ratio ${v.opFreqText(op)}` : `fixed ${v.opFreqText(op)}`;
    if (v.get("vLevel", op) === 0 && v.get("uLevel", op) === 0) { out.push(`OP${op + 1} [${role}] silent (vLevel=0, uLevel=0, ${freq}, form ${val("vForm", op)})`); continue; }
    out.push(`OP${op + 1} voiced [${role}${a.fb && a.fb[0] === op + 1 ? ", feedback source" : ""}] (${freq}): ` + pairs(VOICED, op));
    if (v.get("uLevel", op) > 0) out.push(`OP${op + 1} unvoiced (noise ${v.uFreqText(op)}): ` + pairs(UNVOICED, op));
    else out.push(`OP${op + 1} unvoiced: off (uLevel=0)`);
  }
  return out.join("\n");
}

// Performance: only what matters for sound design, and only active parts
export function perfSummary(pf) {
  if (!pf) return "";
  const sh = (id, part = 0) => pf.show(id, part);
  const out = [`PERFORMANCE "${pf.name}": pVolume=${sh("pVolume")} pPan=${sh("pPan")} pNoteShift=${sh("pNoteShift")} fseqPart=${sh("fseqPart")}`];
  FX_KINDS.forEach((k, i) => {
    const typeId = ["revType", "varType", "insType"][i], fixed = [["revReturn", "revPan"], ["varReturn", "varPan", "varToRev"], ["insLevel", "insPan", "insToRev", "insToVar"]][i];
    const ps = fxParams(pf, i);
    out.push(`${FX_KIND_NAMES[i].toUpperCase()}: ${typeId}=${sh(typeId)} ` + fixed.map(id => `${id}=${sh(id)}`).join(" ") + (ps.length ? " | " + ps.map(p => `${p.id}(${p.label})=${sh(p.id)}`).join(" ") : ""));
  });
  out.push("EQ: " + ["eqLowGain", "eqLowFreq", "eqMidGain", "eqMidFreq", "eqMidQ", "eqHighGain", "eqHighFreq"].map(id => `${id}=${sh(id)}`).join(" "));
  for (let p = 0; p < 4; p++) {
    if (pf.get("partBank", p) === 0) { out.push(`PART${p + 1}: off`); continue; }
    out.push(`PART${p + 1}: ` + PART.filter(q => !q.center || pf.get(q.id, p) !== q.center).map(q => `${q.id}=${sh(q.id, p)}`).join(" ") + " (offsets not listed are 0)");
  }
  return out.join("\n");
}
function perfReference() {
  const line = p => `${p.id} (${p.label}): ${p.list ? p.list.slice(0, 12).join("|") + (p.list.length > 12 ? "|…" : "") : p.center !== undefined ? `${p.min - p.center}..${p.max - p.center}` : `${p.min}..${p.max}`}${p.hint ? " — " + p.hint : ""}`;
  return ["PERFORMANCE COMMON / EFFECTS (no part):", ...PERF_COMMON.filter(p => !/^ctl\d/.test(p.id)).map(line), ...PERF_FX.map(line),
    "Effect-type parameters are revP1.., varP1.., insP1.. — their meaning depends on the effect type and is listed in the patch summary with current values. Give values in the same units as shown; changing an effect type loads its defaults.",
    "", "PART PARAMETERS (give part 1-4):", ...PART.map(line)].join("\n");
}

// Smaller models don't always follow the schema: accept other key names, a JSON string, or a {param: value} map
function normalizeChanges(raw) {
  let ch = raw;
  if (typeof ch === "string") { try { ch = JSON.parse(ch); } catch { ch = []; } }
  if (ch && !Array.isArray(ch) && typeof ch === "object") ch = Object.entries(ch).map(([param, value]) => (value && typeof value === "object" ? { param, ...value } : { param, value }));
  return (Array.isArray(ch) ? ch : []).map(c => {
    if (!c || typeof c !== "object") return { param: "" };
    const param = c.param ?? c.id ?? c.parameter ?? c.name ?? c.key ?? c.param_id ?? c.parameter_id ?? "";
    const value = c.value ?? c.val ?? c.to ?? c.new_value ?? c.setting;
    const op = c.op ?? c.operator ?? c.op_number, part = c.part ?? c.part_number;
    return { param: String(param).trim(), value, ...(op != null && op !== "" ? { op: Number(op) } : {}), ...(part != null && part !== "" ? { part: Number(part) } : {}) };
  });
}
const CHANGE_FORMAT = 'Each change must be an object like {"param": "vLevel", "op": 1, "value": 80}, using parameter ids exactly as written in the patch summary.';

// ---- OpenAI-format conversion (Groq). The conversation is stored in Anthropic's format.
function toOpenAI(system, msgs) {
  const out = [{ role: "system", content: system }];
  for (const m of msgs) {
    const blocks = Array.isArray(m.content) ? m.content : [{ type: "text", text: m.content }];
    if (m.role === "assistant") {
      const text = blocks.filter(b => b.type === "text").map(b => b.text).join("\n");
      const calls = blocks.filter(b => b.type === "tool_use").map(b => ({ id: b.id, type: "function", function: { name: b.name, arguments: JSON.stringify(b.input || {}) } }));
      out.push({ role: "assistant", content: text || null, ...(calls.length ? { tool_calls: calls } : {}) });
    } else {
      for (const b of blocks.filter(b => b.type === "tool_result")) out.push({ role: "tool", tool_call_id: b.tool_use_id, content: String(b.content) });
      const text = blocks.filter(b => b.type === "text").map(b => b.text).join("\n\n");
      if (text) out.push({ role: "user", content: text });
    }
  }
  return out;
}
// Ollama's native chat format: like OpenAI's, but tool arguments are objects, and tool results carry the tool name
function toOllama(system, msgs) {
  const names = {};
  return toOpenAI(system, msgs).map(m => {
    if (m.tool_calls) { m.tool_calls.forEach(c => names[c.id] = c.function.name); return { role: "assistant", content: m.content || "", tool_calls: m.tool_calls.map(c => ({ function: { name: c.function.name, arguments: JSON.parse(c.function.arguments) } })) }; }
    if (m.role === "tool") return { role: "tool", tool_name: names[m.tool_call_id], content: m.content };
    return m;
  });
}
function fromOllama(j) {
  const msg = j.message || {};
  // some local models wrap their reasoning in <think> tags; don't show it
  const text = String(msg.content || "").replace(/<think>[\s\S]*?<\/think>/g, "").trim();
  return fromOpenAI({ choices: [{ message: { content: text, tool_calls: (msg.tool_calls || []).map(c => ({ function: { name: c.function?.name, arguments: typeof c.function?.arguments === "string" ? c.function.arguments : JSON.stringify(c.function?.arguments || {}) } })) } }] });
}
function fromOpenAI(j) {
  const msg = j.choices?.[0]?.message || {}, content = [];
  if (msg.content) content.push({ type: "text", text: msg.content });
  for (const c of msg.tool_calls || []) {
    let input = {}; try { input = JSON.parse(c.function?.arguments || "{}"); } catch { input = { changes: [] }; }
    content.push({ type: "tool_use", id: c.id || "call_" + Math.random().toString(36).slice(2), name: c.function?.name, input });
  }
  return { content, stop_reason: content.some(b => b.type === "tool_use") ? "tool_use" : "end_turn" };
}
// A much shorter prompt for providers with small per-minute token limits (Groq free tier)
export function systemPromptLite() {
  const ids = list => list.map(p => `${p.id}:${p.list ? p.list.join("|") : p.center !== undefined ? `${p.min - p.center}..${p.max - p.center}` : `${p.min}..${p.max}`}`).join(" ");
  return `You are the sound-design assistant in a Yamaha FS1R editor (8-operator FM + formant synth). Change the patch with the set_parameters tool; changes go straight to the synth. Each user message starts with the live patch. Make a few purposeful changes, say what changed and what to listen for, keep replies short. You can't hear: ask the user to describe the result.
FM essentials: carriers (ops with nothing below them in the algorithm) set loudness; modulators set brightness via their vLevel (modulation index, ~doubles every 8 steps). Ratios: 1:1 all harmonics (brass, strings), 1:2 odd harmonics (clarinet), 2:1/3:1 emphasise upper harmonics, non-integer ratios (1.41, 3.5) = bells/metal. Feedback brightens toward saw. Modulator envelope = brightness over time; carrier envelope = loudness. Put velocity (vVel) on modulators for expression. FS1R EG values are TIMES (bigger = slower); levels 0-99. vForm Formant + vMode Fixed + fixedHz = a fixed resonance (vowels: ah 730/1090/2440 Hz, ee 270/2290/3010, oo 300/870/2240). Unvoiced (u*) params are noise bands for breath. Silence unused ops (vLevel=0, uLevel=0). The voice filter needs the part's partFilterSw On.
Use the exact parameter ids listed below (e.g. vDetune, vLevel). To switch an effect off use revType/varType "No Effect", insType "Thru". Pseudo-params: ratio (op freq ratio, e.g. 1.41), fixedHz (op fixed Hz), noiseHz (noise centre Hz). Give op 1-8 for per-operator params, part 1-4 for part* params. Use display values (signed for +/- params, labels for lists). Example call: set_parameters({"changes":[{"param":"vLevel","op":2,"value":72},{"param":"ratio","op":2,"value":2},{"param":"revType","value":"Hall1"}],"summary":"brighter"}). The FS1R has no PWM or analog oscillators; use FM, formants and the filter.
VOICE: ${ids(COMMON.filter(p => !/^(formant|fm)Ctl|^fseq|^carrierCorr/.test(p.id)))}
OP voiced: ${ids(VOICED)}
OP noise: ${ids(UNVOICED)}
PERF/FX: ${ids(PERF_FX.filter(p => /Type|Return|Level$|Send|Gain/.test(p.id)))} — effect-type params revP1.., varP1.., insP1.. are listed with their meaning in the patch.
PART: ${ids(PART.filter(p => /Volume|Pan|FilterSw|InsSw|RevSend|VarSend|Attack|Release|Formant|Fm$|Cutoff|Reso|NoteShift|Detune|Mono|Porta/.test(p.id)))}`;
}

export function systemPrompt() {
  return `You are the sound-design assistant inside an editor for the Yamaha FS1R (FM + formant synthesizer, 1998). You help the user design and understand patches. You can change the patch directly with tools; every change is sent to the synth so the user hears it right away.

How to work:
- Each user message starts with the live patch as it is at that moment (the user may have edited it by hand). Read it before changing anything. Keep what the user likes and say what you changed.
- Make a small number of purposeful changes per step, then tell the user what to listen for and invite feedback. For a from-scratch sound, it's fine to set up the whole skeleton (algorithm, ratios, levels, envelopes) in one step.
- Explain in plain musical terms first, theory second. The user wants to learn FM and formant synthesis, so brief explanations of *why* are welcome.
- Silence unused operators (vLevel=0, uLevel=0) so they don't add mud.
- Remember: carriers = loudness, modulators = brightness/timbre. FS1R EG values are TIMES (bigger = slower).
- You can't hear the result. Ask the user to describe what they hear and adjust from that.
- Keep replies short enough to read on a phone: a few sentences plus, when useful, a compact list of what changed.

=== SOUND DESIGN KNOWLEDGE ===
${KNOWLEDGE}

=== ALGORITHMS (edges are modulator>target; carriers go to the output; fb = feedback loop) ===
${algorithmReference()}

=== PARAMETER REFERENCE (id (label): range in display units) ===
${paramReference()}

${perfReference()}`;
}

export class Assistant {
  constructor(getVoice, applyChanges, onInit, onRename, getPerf) {
    this.getPerf = getPerf || (() => null);
    this.getVoice = getVoice; this.applyChanges = applyChanges; this.onInit = onInit; this.onRename = onRename;
    this.messages = [];
    this._sys = null;
  }
  _get(k, d) { try { return localStorage.getItem(k) || d; } catch { return d; } }
  _set(k, v) { try { localStorage.setItem(k, v); } catch {} }
  get provider() { return this._get("fs1r.provider", "anthropic"); }
  set provider(v) { this._set("fs1r.provider", v); this._sys = null; }
  get apiKey() { return this._get("fs1r.apiKey", ""); }
  set apiKey(k) { this._set("fs1r.apiKey", k); }
  get model() { return this._get("fs1r.model", "claude-haiku-5-5"); }
  set model(m) { this._set("fs1r.model", m); }
  get groqKey() { return this._get("fs1r.groqKey", ""); }
  set groqKey(k) { this._set("fs1r.groqKey", k); }
  get groqModel() { return this._get("fs1r.groqModel", "openai/gpt-oss-120b"); }
  set groqModel(m) { this._set("fs1r.groqModel", m); }
  get ollamaUrl() { return this._get("fs1r.ollamaUrl", "http://localhost:11434"); }
  set ollamaUrl(u) { this._set("fs1r.ollamaUrl", u.replace(/\/+$/, "")); }
  get ollamaModel() { return this._get("fs1r.ollamaModel", "qwen3:8b"); }
  set ollamaModel(m) { this._set("fs1r.ollamaModel", m); }
  get local() { return this.provider === "ollama"; }
  get who() { return { groq: "Groq", ollama: "Ollama" }[this.provider] || "Claude"; }
  get providerName() {
    if (this.provider === "groq") return "Groq · " + this.groqModel.replace(/^.*\//, "");
    if (this.local) return "Ollama · " + this.ollamaModel;
    return "Claude · " + this.model.replace(/^claude-/, "");
  }
  // Installed Ollama models (for the settings box)
  async ollamaModels() {
    const r = await this._http(this.ollamaUrl + "/api/tags", { "content-type": "application/json" }, null, new AbortController().signal, "GET");
    if (!r.ok) throw new Error("Ollama answered " + r.status);
    return ((await r.json()).models || []).map(m => m.name);
  }
  reset() { this.messages = []; }

  // Drop Claude's earlier reasoning blocks from the history (used only to recover from a rejected history)
  stripThinking() {
    for (const m of this.messages) if (m.role === "assistant" && Array.isArray(m.content))
      m.content = m.content.filter(b => b.type !== "thinking" && b.type !== "redacted_thinking");
  }
  async callSafe(onEvent) {
    for (let attempt = 0; ; attempt++) {
      try { return await this.call(); }
      catch (e) {
        if (e.status === 400 && /thinking|signature/i.test(e.message)) { this.stripThinking(); return await this.call(); }
        // a local model occasionally writes a broken tool call and Ollama answers 500; one retry usually fixes it
        if (this.local && e.status >= 500 && attempt < 1 && !this._stopped) { onEvent?.({ type: "status", text: "Ollama hit an error, retrying once" }); continue; }
        if (e.status === 429 && attempt < 4 && !this._stopped) {
          const wait = Math.min(65, Math.ceil(e.retryAfter || 20));
          onEvent?.({ type: "status", text: `${this.provider === "groq" ? "Groq's free" : "the"} rate limit was hit — waiting ${wait}s, then retrying` });
          await new Promise(r => setTimeout(r, wait * 1000));
          continue;
        }
        if (e.status === 429) e.message = (this.provider === "groq" ? "Groq's free-tier limit is used up for now (per minute or per day). Try again later, or switch to Claude in ⚙. " : "") + e.message;
        throw e;
      }
    }
  }
  // Messages as sent: drop our private markers, and mark the end of the history for prompt caching
  // so each step of a multi-step answer re-reads the earlier part at the cached (much cheaper) rate.
  wireMessages(lite = false) {
    let src = this.messages;
    if (lite) {
      // keep the last few exchanges only, starting at a plain user message (not a tool result)
      let i = Math.max(0, src.length - 10);
      while (i > 0 && !(src[i].role === "user" && Array.isArray(src[i].content) && src[i].content[0]?.snapshot !== undefined)) i--;
      src = src.slice(i);
    }
    const msgs = src.map(m => Array.isArray(m.content) ? { ...m, content: m.content.map(({ snapshot, examples, ...b }) => b) } : m);
    if (lite) return msgs;
    const last = msgs[msgs.length - 1];
    if (last && Array.isArray(last.content) && last.content.length) {
      const i = last.content.length - 1; last.content[i] = { ...last.content[i], cache_control: { type: "ephemeral" } };
    }
    return msgs;
  }
  stop() { this._stopped = true; if (this._abort) this._abort(); }
  async call() {
    if (!this._sys) this._sys = this.provider === "anthropic" ? systemPrompt() : systemPromptLite();
    // Each request gets 2 minutes (10 for a local model, which can be slow); Stop aborts it immediately
    const ctl = new AbortController(), limit = this.local ? 600000 : 120000;
    const timer = setTimeout(() => ctl.abort("timeout"), limit);
    this._abort = () => ctl.abort("stopped");
    let res;
    try { res = await this._fetch(ctl.signal); }
    catch (e) {
      if (ctl.signal.aborted) throw new Error(ctl.signal.reason === "timeout" ? "No answer from " + this.who + ` after ${limit / 60000} minutes. ` + (this.local ? "Try a smaller model, or check that Ollama is running." : "Check your internet connection and try again.") : "Stopped.");
      throw new Error("Couldn't reach " + this.who + " (" + (e.message || "network error") + "). " + (this.local ? `Check that the Ollama app is running and its address is ${this.ollamaUrl}.` : "Check your internet connection."));
    } finally { clearTimeout(timer); this._abort = null; }
    return this._read(res);
  }
  async _http(url, headers, body, signal, method = "POST") {
    if (window.fs1r?.http) {
      const r = await Promise.race([window.fs1r.http({ url, headers, body, method }), new Promise((_, rej) => signal.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError")), { once: true }))]);
      return { ok: r.status >= 200 && r.status < 300, status: r.status, headers: { get: k => r.headers[k.toLowerCase()] ?? null }, json: async () => JSON.parse(r.text || "{}") };
    }
    return fetch(url, { method, headers, body, signal });
  }
  _fetch(signal) {
    if (this.local) return this._http(this.ollamaUrl + "/api/chat", { "content-type": "application/json" },
      JSON.stringify({ model: this.ollamaModel, stream: false, think: false, options: { num_ctx: 16384, temperature: 0.4 }, messages: toOllama(this._sys, this.wireMessages(true)),
        tools: AI_TOOLS.map(t => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.input_schema } })) }), signal);
    if (this.provider === "groq") return this._http("https://api.groq.com/openai/v1/chat/completions",
      { "content-type": "application/json", authorization: "Bearer " + this.groqKey },
      JSON.stringify({ model: this.groqModel, max_tokens: 2048, messages: toOpenAI(this._sys, this.wireMessages(true)), tools: AI_TOOLS.map(t => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.input_schema } })), tool_choice: "auto" }), signal);
    return this._http("https://api.anthropic.com/v1/messages", {
        "content-type": "application/json",
        "x-api-key": this.apiKey,
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
      },
      JSON.stringify({
        model: this.model,
        max_tokens: 4096,
        system: [
          { type: "text", text: this._sys, cache_control: { type: "ephemeral" } },
        ],
        tools: AI_TOOLS,
        messages: this.wireMessages(),
      }), signal);
  }
  async _read(res) {
    const j = await res.json().catch(() => ({}));
    if (!res.ok) {
      // Ollama sends {error: "text"}, the cloud APIs {error: {message}}
      const msg = typeof j.error === "string" ? j.error : j.error?.message;
      const e = new Error(msg ? (this.local ? "Ollama: " : "") + msg : `API error ${res.status}`); e.status = res.status;
      if (this.local && res.status === 404 && /not found/i.test(msg || "")) e.message += `. Check the model name in ⚙ (installed models are listed by "check"), or run: ollama pull ${this.ollamaModel}`;
      if (this.local && /does not support tools/i.test(msg || "")) e.message += ". Pick a model with tool support, e.g. qwen3:30b or gpt-oss:20b.";
      if (res.status === 429) {
        // Groq's message says e.g. "Please try again in 7.66s" / "in 1m2.5s"; the header may be hidden from the page
        const m = /try again in (?:(\d+)m)?([\d.]+)s/i.exec(e.message);
        e.retryAfter = parseFloat(res.headers.get("retry-after")) || (m ? (+(m[1] || 0)) * 60 + parseFloat(m[2]) : 20);
      }
      throw e;
    }
    if (this.provider === "groq") return fromOpenAI(j);
    if (this.local) return fromOllama(j);
    return j;
  }

  // Send a user message; onEvent({type:'text'|'changes'|'error', ...}) for UI updates
  async send(text, onEvent) {
    // On stop or error, roll the history back so the next message starts clean
    const mark = this.messages.length;
    this._stopped = false;
    try { await this._send(text, onEvent); }
    catch (e) { this.messages.length = mark; throw e; }
  }
  async _send(text, onEvent) {
    if (!this.local && (this.provider === "groq" ? !this.groqKey : !this.apiKey)) throw new Error(`Add your ${this.provider === "groq" ? "Groq" : "Anthropic"} API key in the assistant settings (⚙) first.`);
    // The live patch travels with each user message, so the system prompt never changes
    // Only the newest snapshot of the patch is kept in full: older ones are shortened, so long chats stay cheap
    for (const m of this.messages) if (m.role === "user" && Array.isArray(m.content)) m.content = m.content.map(c =>
      c.snapshot ? { type: "text", text: "[earlier patch snapshot omitted — see the latest one]", snapshot: true } :
      c.examples ? { type: "text", text: "[saved recipes shown earlier omitted]", examples: true } : c);
    // saved recipes that match this request (from the editor's recipe book), as worked examples
    const examples = this.getExamples?.(text) || "";
    this.messages.push({ role: "user", content: [
      { type: "text", snapshot: true, text: "=== CURRENT PATCH (live, as of this message) ===\n" + patchSummary(this.getVoice()) + "\n\n" + perfSummary(this.getPerf()) },
      ...(examples ? [{ type: "text", examples: true, text: examples }] : []),
      { type: "text", text },
    ] });
    let failedCalls = 0;
    for (let turn = 0; turn < 8; turn++) {
      if (this._stopped) throw new Error("Stopped.");
      onEvent({ type: "status", text: turn ? "working on the next step" : "asking " + this.who });
      const r = await this.callSafe(onEvent);
      this.messages.push({ role: "assistant", content: r.content });
      for (const b of r.content) if (b.type === "text" && b.text.trim()) onEvent({ type: "text", text: b.text });
      const uses = r.content.filter(b => b.type === "tool_use");
      if (!uses.length) return;
      const results = [];
      for (const u of uses) {
        let out;
        try {
          if (u.name === "set_parameters") {
            const log = this.applyChanges(normalizeChanges(u.input.changes ?? u.input.parameters ?? u.input));
            const ok = log.filter(l => !l.error), bad = log.filter(l => l.error);
            // show repeated identical errors once
            const shown = ok.concat([...new Map(bad.map(l => [l.text, l])).values()]).map(l => bad.filter(b => b.text === l.text).length > 1 ? { ...l, text: `${l.text} (×${bad.filter(b => b.text === l.text).length})` } : l);
            onEvent({ type: "changes", log: shown, summary: u.input.summary });
            out = (ok.length ? "Applied: " + ok.map(l => l.text).join("; ") : "Nothing was applied.") + (bad.length ? "\nFAILED: " + bad.map(l => l.text.replace(/^⚠ /, "")).join("; ") + "\n" + CHANGE_FORMAT : "");
            failedCalls = ok.length ? 0 : failedCalls + 1;
          } else if (u.name === "init_voice") { this.onInit(); onEvent({ type: "changes", log: [{ text: "Voice reset to INIT" }] }); out = "Voice reset to INIT. New patch:\n" + patchSummary(this.getVoice()); }
          else if (u.name === "rename_voice") { this.onRename(u.input.name); out = "Renamed."; }
          else out = "Unknown tool";
          results.push({ type: "tool_result", tool_use_id: u.id, content: out });
        } catch (e) {
          results.push({ type: "tool_result", tool_use_id: u.id, content: "Error: " + e.message, is_error: true });
        }
      }
      this.messages.push({ role: "user", content: results });
      // a model that keeps sending changes that can't be applied is stuck; stop instead of looping
      if (failedCalls >= 2) { onEvent({ type: "text", text: `${this.who} kept sending changes the editor couldn't apply, so I stopped it. Try rephrasing, or a stronger model.` }); return; }
    }
  }
}
