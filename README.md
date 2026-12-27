# FS1R Editor

An editor, librarian and AI sound-design assistant for the Yamaha FS1R (FM + formant synthesizer).

- **Editor:** every voice parameter for all 8 operators (voiced and unvoiced), pitch EG, LFOs, filter, Formant/FM knob routing and Fseq switches. Edits are sent to the synth live.
- **Controls:** drag knobs up/down (Shift = fine), scroll on them, use arrow keys, or double-click to type a value. Drag envelope points to set levels and times.
- **Pages:** VOICE (overview, operator, pitch/LFO/filter, knobs/Fseq), PERFORM (4 parts, controllers, common/Fseq), EFFECT (reverb, variation, insertion, EQ) and UTIL (system). Fetch/Send act on whatever the current mode edits.
- **Front panel:** a collapsible strip that works like the FS1R's own panel (LCD, mode buttons, PART, CURSOR, VALUE, ENTER/EXIT, and the four knobs in edit, tone or assign mode).
- **Hints:** the `? hints` button explains whatever control you hover. The `keyboard` button shows or hides the on-screen keyboard.
- **Algorithm view:** all 88 algorithms drawn from data, with carriers and modulators colour-coded and mute/solo per operator.
- **Library:** voices, performances and Fseqs; save, tag and search; import `.syx` (all three kinds) and export voice banks. **Fetch from FS1R** copies internal voices, performances and Fseqs, plus any preset voice banks (A–K) and preset performance banks (A–C). Presets are copied by loading each one on the unit and dumping it, then the current performance is put back. Preset Fseqs are in ROM and can't be dumped. Stored in IndexedDB.
- **AI assistant:** a chat that reads the current patch and edits it through tools. Choose the provider under ⚙: **Claude** (your Anthropic API key; Haiku by default to keep costs low) or **Groq** (free key from console.groq.com; free use is rate-limited, and the assistant waits and retries when a limit is hit). Its knowledge comes from `web/knowledge/fs1r-sound-design.md`; Groq gets a shorter version to fit its free-tier limits.
- **Ollama (local, free):** install the Ollama app from ollama.com and run `ollama pull qwen3:8b` (or `gpt-oss:20b` / `qwen3:30b` on Macs with 32 GB+). Then pick **local** in the chat header. Nothing leaves your Mac; replies take longer and are simpler than Claude's.
- **Recipe book:** click **save as recipe** under an assistant reply you liked (or **save as AI recipe** on a library voice). Later requests with similar words get the closest 2–3 recipes as worked examples, matched locally with no extra AI call, so the assistant adapts a known-good sound instead of starting from scratch. **recipes** in the chat header lists, loads, edits, exports and imports them.
- **Speak mode (speech editor):** type words (CMU Pronouncing Dictionary, with spelling-rule guesses for names) or ARPAbet sounds, shape each sound (length, emphasis, loudness, pitch, formants) or drag its formant and pitch lines on the timeline, then **send to fs1r**: the word goes to an internal Fseq slot, the performance is set to play it on part 1, and a neutral speech voice is loaded. Needs Mem = IntVoice64 on the FS1R. Also on the command line: `node tools/speak.mjs "P AY1 P ER0"`.

## Run it

**As a Mac app (Electron):**

```sh
npm install
npm start          # build the page and open the app
npm run dist:mac   # build a .dmg in release/
```

**In a browser:** run `npm run build:web` and open `dist/fs1r-editor.html` in Chrome or Edge. Safari and Firefox have no Web MIDI with SysEx.

Run `npm test` to check the SysEx encoding, parameter packing and frequency conversions.

## FS1R setup

On the FS1R (UTILITY > MIDI):
- Turn on **Rcv SysEx** and **Rcv Bulk**.
- Set **Device No.** to match the **Dev** box in the editor.
- To write voices into internal slots, turn memory protect off.

The voice filter only acts when the performance part's **Filter Sw** is on.

## Layout

```
web/src.html          page shell + CSS
web/js/params.js      voice parameter map (from the FS1R Data List)
web/js/perf.js        performance, part, effect and system parameters
web/js/fxtables.js    effect type tables (converted from Edisyn)
web/js/voice.js       voice model, bulk dump encode/decode, frequency helpers
web/js/midi.js        Web MIDI: throttled parameter changes, dump requests, notes
web/js/ai.js          Claude assistant: system prompt, patch summary, tools
web/js/app.js         UI (knobs, envelope editors, pages)
web/js/hints.js       hover-hint text
web/js/algorithms.js  88 algorithm topologies
web/knowledge/        sound-design notes the assistant loads
tools/build-web.mjs   bundles web/ into dist/fs1r-editor.html
electron/main.js      Mac app shell (grants MIDI + SysEx; makes AI requests for the page)
electron/preload.js   exposes only the AI request bridge to the page
```

## Status

The first version has been tested against a simulated FS1R only; it still needs a session with real hardware.

Next steps:
- Store the library as files and the API key in the macOS Keychain.
- Fseq editing.

See `NOTICE` for credits. Fonts: Jost and VT323 (SIL Open Font License), embedded at build time.
