// AI sound-design assistant: Claude via the Anthropic Messages API, called from the browser
// with the user's own API key. The model edits the patch through tools.
// Relies on: COMMON, VOICED, UNVOICED, byId, toRaw, fromRaw, rangeText, ALGORITHMS, KNOWLEDGE,
//            ratioToCoarseFine, hzToCoarseFine, Voice

const AI_TOOLS = [
  {
    name: "set_parameters",
    description: "Change one or more parameters of the voice being edited. Changes are sent to the FS1R immediately so the user can hear them. Use display values exactly as shown in the patch summary (signed numbers for +/- params, enum labels for lists, algorithm 1-88, operators 1-8). Pseudo-params: 'ratio' (voiced op frequency ratio, e.g. 1.41; sets Ratio mode), 'fixedHz' (voiced op fixed frequency in Hz; sets Fixed mode; use for Formant ops), 'noiseHz' (unvoiced op centre frequency in Hz).",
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
    out.push(`OP${op + 1} voiced [${role}${a.fb && a.fb[0] === op + 1 ? ", feedback source" : ""}] (${freq}): ` + pairs(VOICED, op));
    if (v.get("uLevel", op) > 0) out.push(`OP${op + 1} unvoiced (noise ${v.uFreqText(op)}): ` + pairs(UNVOICED, op));
    else out.push(`OP${op + 1} unvoiced: off (uLevel=0)`);
  }
  return out.join("\n");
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
${paramReference()}`;
}

export class Assistant {
  constructor(getVoice, applyChanges, onInit, onRename) {
    this.getVoice = getVoice; this.applyChanges = applyChanges; this.onInit = onInit; this.onRename = onRename;
    this.messages = [];
    this._sys = null;
  }
  get apiKey() { try { return localStorage.getItem("fs1r.apiKey") || ""; } catch { return ""; } }
  set apiKey(k) { try { localStorage.setItem("fs1r.apiKey", k); } catch {} }
  get model() { try { return localStorage.getItem("fs1r.model") || "claude-sonnet-5-5"; } catch { return "claude-sonnet-5-5"; } }
  set model(m) { try { localStorage.setItem("fs1r.model", m); } catch {} }
  reset() { this.messages = []; }

  // Drop Claude's earlier reasoning blocks from the history (used only to recover from a rejected history)
  stripThinking() {
    for (const m of this.messages) if (m.role === "assistant" && Array.isArray(m.content))
      m.content = m.content.filter(b => b.type !== "thinking" && b.type !== "redacted_thinking");
  }
  async callSafe() {
    try { return await this.call(); }
    catch (e) {
      if (e.status === 400 && /thinking|signature/i.test(e.message)) { this.stripThinking(); return await this.call(); }
      throw e;
    }
  }
  stop() { this._stopped = true; if (this._abort) this._abort(); }
  async call() {
    if (!this._sys) this._sys = systemPrompt();
    // Each request gets 2 minutes; Stop aborts it immediately
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort("timeout"), 120000);
    this._abort = () => ctl.abort("stopped");
    let res;
    try { res = await this._fetch(ctl.signal); }
    catch (e) {
      if (ctl.signal.aborted) throw new Error(ctl.signal.reason === "timeout" ? "No answer from Claude after 2 minutes. Check your internet connection and try again." : "Stopped.");
      throw new Error("Couldn't reach Claude (" + (e.message || "network error") + "). Check your internet connection.");
    } finally { clearTimeout(timer); this._abort = null; }
    return this._read(res);
  }
  _fetch(signal) {
    return fetch("https://api.anthropic.com/v1/messages", {
      method: "POST", signal,
      headers: {
        "content-type": "application/json",
        "x-api-key": this.apiKey,
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
      },
      body: JSON.stringify({
        model: this.model,
        max_tokens: 4096,
        system: [
          { type: "text", text: this._sys, cache_control: { type: "ephemeral" } },
        ],
        tools: AI_TOOLS,
        messages: this.messages,
      }),
    });
  }
  async _read(res) {
    const j = await res.json().catch(() => ({}));
    if (!res.ok) { const e = new Error(j.error?.message || `API error ${res.status}`); e.status = res.status; throw e; }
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
    if (!this.apiKey) throw new Error("Add your Anthropic API key in AI settings first.");
    // The live patch travels with each user message, so the system prompt never changes
    this.messages.push({ role: "user", content: [
      { type: "text", text: "=== CURRENT PATCH (live, as of this message) ===\n" + patchSummary(this.getVoice()) },
      { type: "text", text },
    ] });
    for (let turn = 0; turn < 8; turn++) {
      if (this._stopped) throw new Error("Stopped.");
      onEvent({ type: "status", text: turn ? "working on the next step" : "asking Claude" });
      const r = await this.callSafe();
      this.messages.push({ role: "assistant", content: r.content });
      for (const b of r.content) if (b.type === "text" && b.text.trim()) onEvent({ type: "text", text: b.text });
      const uses = r.content.filter(b => b.type === "tool_use");
      if (!uses.length) return;
      const results = [];
      for (const u of uses) {
        let out;
        try {
          if (u.name === "set_parameters") {
            const log = this.applyChanges(u.input.changes || []);
            onEvent({ type: "changes", log, summary: u.input.summary });
            out = "Applied: " + log.map(l => l.text).join("; ");
          } else if (u.name === "init_voice") { this.onInit(); onEvent({ type: "changes", log: [{ text: "Voice reset to INIT" }] }); out = "Voice reset to INIT. New patch:\n" + patchSummary(this.getVoice()); }
          else if (u.name === "rename_voice") { this.onRename(u.input.name); out = "Renamed."; }
          else out = "Unknown tool";
          results.push({ type: "tool_result", tool_use_id: u.id, content: out });
        } catch (e) {
          results.push({ type: "tool_result", tool_use_id: u.id, content: "Error: " + e.message, is_error: true });
        }
      }
      this.messages.push({ role: "user", content: results });
    }
  }
}
