const sleep = ms => new Promise(r => setTimeout(r, ms));
// Web MIDI connection to the FS1R: parameter changes (throttled + coalesced), bulk dumps, notes.

export class FS1RMidi {
  constructor() {
    this.access = null; this.input = null; this.output = null;
    this.deviceId = 0;     // 0..15 (FS1R "Device No." minus 1)
    this.part = 0;         // 0..3 edit part
    this.channel = 0;      // note channel 0..15
    this.queue = new Map(); this.timer = null; this.gapMs = 10;
    this.pending = null;   // { match(msg) -> bool, resolve, timer }
    this.onStatus = () => {}; this.onPorts = () => {};
  }
  get supported() { return !!navigator.requestMIDIAccess; }

  async connect() {
    if (!this.supported) throw new Error("This browser has no Web MIDI. Use Chrome or Edge.");
    this.access = await navigator.requestMIDIAccess({ sysex: true });
    this.access.onstatechange = () => this.onPorts();
    this.onPorts();
  }
  ports() {
    if (!this.access) return { inputs: [], outputs: [] };
    return { inputs: [...this.access.inputs.values()], outputs: [...this.access.outputs.values()] };
  }
  // "in" is the port the FS1R answers on; "keys" is a controller keyboard whose notes are passed to the FS1R.
  // They can be the same port.
  setInput(id) { this.input = this.ports().inputs.find(p => p.id === id) || null; this._bindInputs(); }
  setKeys(id) { this.keysIn = this.ports().inputs.find(p => p.id === id) || null; this._bindInputs(); }
  _bindInputs() {
    for (const p of this.ports().inputs) if (p !== this.input && p !== this.keysIn) p.onmidimessage = null;
    for (const p of new Set([this.input, this.keysIn].filter(Boolean)))
      p.onmidimessage = e => { if (p === this.input) this._recv(e.data); if (p === this.keysIn) this._thru(e.data); };
  }
  // Pass notes, controllers, pitch bend and aftertouch through to the FS1R on the editor's note channel
  _thru(d) {
    if (!d.length || d[0] >= 0xF0 || d[0] < 0x80) return; // skip SysEx, clock, active sensing
    const st = d[0] & 0xF0;
    if (st === 0xC0) return; // program changes from the controller would switch the FS1R's performance
    const m = Array.from(d); m[0] = st | this.channel; this.send(m);
    this.onKeys?.(m);
  }
  setOutput(id) { this.output = this.ports().outputs.find(p => p.id === id) || null; }
  get ready() { return !!this.output; }

  send(bytes) { if (this.output) this.output.send(bytes); }

  // ---- parameter change: F0 43 1n 5E hh mm ll 00 vv F7 (queued so the FS1R isn't flooded)
  paramChange(hh, mm, ll, value) {
    if (!this.output) return;
    this.queue.set(`${hh}.${mm}.${ll}`, [0xF0, 0x43, 0x10 | this.deviceId, 0x5E, hh, mm, ll, (value >> 7) & 127, value & 127, 0xF7]);
    if (!this.timer) this._pump();
  }
  _pump() {
    const it = this.queue.entries().next();
    if (it.done) { this.timer = null; return; }
    const [k, msg] = it.value; this.queue.delete(k);
    this.send(msg);
    this.timer = setTimeout(() => this._pump(), this.gapMs);
  }
  // Send a changed voice byte (absolute index in the 608-byte voice) to the current part's edit buffer
  sendVoiceByte(index, byte) {
    if (index < 112) this.paramChange(0x40 + this.part, 0, index, byte);
    else { const r = index - 112; this.paramChange(0x60 + this.part, Math.floor(r / 62), r % 62, byte); }
  }
  // Temporarily set an op's level without touching the model (mute / solo)
  sendOpLevel(op, voiced, level) {
    this.paramChange(0x60 + this.part, op, voiced ? 0x16 : 0x2E, level);
  }

  // ---- bulk
  sendVoiceToPart(voice) { this.send(voice.toBulk(this.deviceId, 0x40 + this.part, 0, 0)); }
  writeVoiceToInternal(voice, slot) { this.send(voice.toBulk(this.deviceId, 0x51, 0, slot)); }

  // Dump request: F0 43 2n 5E hh mm ll F7 ; resolves with the bulk message
  // loose: accept any reply with this address-high byte, whatever the low address (some units answer
  // an internal-voice request with a different voice-number byte)
  // Dump requests run one at a time (a second request used to replace the first, and the first one's
  // timeout then cancelled the second), and only after queued parameter changes have gone out, so a
  // voice change made just before is already applied when the FS1R answers.
  request(hh, mm, ll, timeoutMs = 2000, loose = false) {
    if (!this.output) return Promise.reject(new Error("No MIDI output selected"));
    if (!this.input) return Promise.reject(new Error("Select the MIDI input the FS1R is connected to"));
    const run = async () => {
      while (this.queue.size || this.timer) await sleep(this.gapMs);
      return new Promise((resolve, reject) => {
        const pending = { match: m => m[1] === 0x43 && (m[2] & 0xF0) === 0 && m[3] === 0x5E && m[6] === hh && (loose || m[8] === ll), resolve };
        pending.timer = setTimeout(() => { if (this.pending === pending) this.pending = null; reject(new Error("No reply from the FS1R. Check MIDI cables, Device No., and that 'Rcv SysEx' is on.")); }, timeoutMs);
        this.pending = pending;
        this.send([0xF0, 0x43, 0x20 | this.deviceId, 0x5E, hh, mm, ll, 0xF7]);
      });
    };
    const p = (this._reqChain || Promise.resolve()).then(run, run);
    this._reqChain = p.catch(() => {});
    return p;
  }
  async requestPartVoice(part = this.part) {
    try { return await this.request(0x40 + part, 0, 0, 4000); }
    catch { await sleep(300); return this.request(0x40 + part, 0, 0, 8000); }
  }
  requestPerformance() { return this.request(0x10, 0, 0, 8000); }
  requestSystem() { return this.request(0x00, 0, 0, 8000); }
  sendPerformance(perf) { this.send(perf.toBulk(this.deviceId)); }
  // A performance / part / system parameter change ({hh, mm, ll, value} from the model)
  sendChange(c) { if (c) this.paramChange(c.hh, c.mm, c.ll, c.value); }
  cc(num, value) { this.send([0xB0 | this.channel, num & 127, value & 127]); }
  // Paced request with one retry: the FS1R needs a moment between dumps
  async _paced(hh, ll, timeoutMs = 8000) { // the FS1R can take a few seconds to answer
    for (let tries = 0; ; tries++) {
      await sleep(tries ? 400 : 60);
      try { return await this.request(hh, 0, ll, timeoutMs, true); } catch (e) { if (tries) throw e; }
    }
  }
  requestInternalVoice(n) { return this._paced(0x51, n); }
  requestInternalPerformance(n) { return this._paced(0x11, n); }
  // Fseq dumps can be tens of KB (several seconds at MIDI speed)
  requestInternalFseq(n) { return this._paced(0x61, n, 20000); }
  // Preset (ROM) voices can't be dumped directly: load one into part 1, then dump part 1's voice
  async requestPresetVoice(bank, n) {
    this.paramChange(0x30, 0, 0x01, bank + 1); this.paramChange(0x30, 0, 0x02, n);
    await sleep(250);
    return this._paced(0x40, 0);
  }
  // Preset performances: select with bank select + program change on the performance channel, then dump
  async requestPresetPerformance(bank, n, ch) {
    this.send([0xB0 | ch, 0x00, 0x3F]); this.send([0xB0 | ch, 0x20, 0x41 + bank]); this.send([0xC0 | ch, n]);
    await sleep(400);
    return this._paced(0x10, 0);
  }
  // Send an Fseq bulk to the current (edit buffer) Fseq, writing nothing to memory
  sendFseqToEditBuffer(msg) {
    const m = Array.from(msg); m[2] = this.deviceId; m[6] = 0x60; m[7] = 0; m[8] = 0;
    let sum = 0; for (let i = 4; i < m.length - 2; i++) sum += m[i];
    m[m.length - 2] = (128 - (sum & 127)) & 127; this.lastLocal = Date.now(); this.send(m);
  }
  // Write an Fseq bulk (as received) into internal Fseq slot 0-5
  writeFseqToInternal(msg, slot) {
    const m = Array.from(msg); m[2] = this.deviceId; m[6] = 0x61; m[7] = 0; m[8] = slot;
    let sum = 0; for (let i = 4; i < m.length - 2; i++) sum += m[i];
    m[m.length - 2] = (128 - (sum & 127)) & 127; this.send(m);
  }


  _recv(data) {
    this.onAny?.(data);
    if (data[0] !== 0xF0) return;
    const m = Array.from(data);
    // a parameter change the FS1R sends when you edit on its front panel (needs Device No. not Off)
    if (m[1] === 0x43 && (m[2] & 0xF0) === 0x10 && m[3] === 0x5E && m.length >= 9) {
      const d = m.slice(7, -1);
      this.onParam?.(m[4], m[5], m[6], d.length >= 2 ? (d[0] << 7) | d[1] : d[0]);
      return;
    }
    if (!this.pending) return;
    if (this.pending.match(m)) {
      const { resolve, timer } = this.pending; this.pending = null; clearTimeout(timer); resolve(m);
    }
  }

  // ---- notes
  noteOn(n, vel = 100) { this.send([0x90 | this.channel, n, vel]); }
  noteOff(n) { this.send([0x80 | this.channel, n, 0]); }
  allNotesOff() { this.send([0xB0 | this.channel, 123, 0]); }
}
