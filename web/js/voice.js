// Voice model + SysEx encoding for the FS1R.
// Relies on: COMMON, VOICED, UNVOICED, byId, getField, setField, display, VOICE_BYTES,
//            COMMON_BYTES, OP_BYTES, FIXED_FREQ, ALGORITHMS, INIT_VOICE_SYX

export class Voice {
  constructor(bytes) {
    this.d = new Uint8Array(VOICE_BYTES);
    if (bytes) this.d.set(bytes.slice(0, VOICE_BYTES));
  }
  static init() {
    // Start from a blank FS1R voice and make it audible and neutral:
    // algorithm 1, op1 sine carrier at full level, organ-style envelopes, filter open.
    const v = Voice.fromBulk(INIT_VOICE_SYX);
    v.name = "INIT VOICE";
    v.set("algorithm", 0, 0); v.set("feedback", 0, 0);
    v.set("filterCutoff", 0, 127); v.set("filterType", 0, 0);
    for (let op = 0; op < 8; op++) {
      for (const [k, x] of [["vL1", 99], ["vL2", 99], ["vL3", 99], ["vL4", 0], ["vT1", 0], ["vT2", 0], ["vT3", 0], ["vT4", 20],
                            ["vMode", 0], ["vCoarse", 1], ["vFine", 0], ["vForm", 0], ["vLevel", op === 0 ? 99 : 0],
                            ["uL1", 99], ["uL2", 99], ["uL3", 99], ["uL4", 0], ["uT1", 0], ["uT4", 20], ["uLevel", 0], ["uBw", 20]])
        v.set(k, op, x);
    }
    return v;
  }
  clone() { return new Voice(this.d); }

  get name() { return String.fromCharCode(...this.d.slice(0, 10)).replace(/\s+$/, ""); }
  set name(s) {
    s = (s || "").replace(/[^\x20-\x7e]/g, "?").padEnd(10, " ").slice(0, 10);
    for (let i = 0; i < 10; i++) this.d[i] = s.charCodeAt(i);
  }

  // Absolute byte index of a field
  idx(p, op) { return p.scope === "common" ? p.off : COMMON_BYTES + op * OP_BYTES + p.off; }

  get(id, op = 0) {
    const p = byId[id]; if (!p) throw new Error("Unknown parameter " + id);
    return getField(this.d[this.idx(p, op)], p);
  }
  // Returns {index, byte} of the byte that changed (for SysEx), or null if unchanged
  set(id, op, value) {
    const p = byId[id]; if (!p) throw new Error("Unknown parameter " + id);
    const i = this.idx(p, op);
    const nb = setField(this.d[i], p, value);
    if (nb === this.d[i]) return null;
    this.d[i] = nb;
    return { index: i, byte: nb };
  }
  show(id, op = 0) { return display(byId[id], this.get(id, op)); }

  get algorithm() { return ALGORITHMS[this.get("algorithm")]; }

  // Frequency helpers --------------------------------------------------
  opFreqText(op) {
    const c = this.get("vCoarse", op), f = this.get("vFine", op);
    if (this.get("vMode", op) === 0) return ratioOf(c, f).toFixed(3).replace(/0$/, "");
    return fixedHz(c, f) + " Hz";
  }
  uFreqText(op) { return fixedHz(this.get("uCoarse", op), this.get("uFine", op)) + " Hz"; }

  // ---- SysEx -------------------------------------------------------------
  // Bulk dump: F0 43 0n 5E bh bl ah am al data cs F7
  toBulk(dev, addrHigh, addrMid, addrLow) {
    const n = VOICE_BYTES;
    const head = [(n >> 7) & 127, n & 127, addrHigh, addrMid, addrLow];
    let sum = head.reduce((a, b) => a + b, 0);
    for (const b of this.d) sum += b;
    const cs = (128 - (sum & 127)) & 127;
    return [0xF0, 0x43, dev & 15, 0x5E, ...head, ...this.d, cs, 0xF7];
  }
  static fromBulk(msg) {
    const body = msg.slice(9, 9 + VOICE_BYTES);
    return new Voice(body);
  }
}

export function ratioOf(c, f) { return c === 0 ? 0.5 + f * 0.005 : c * (1 + f / 100); }
export function fixedHz(c, f) {
  if (c === 0) return 0;
  const v = FIXED_FREQ[f][Math.min(c, 21) - 1];
  return v >= 100 ? Math.round(v) : +v.toPrecision(3);
}
export function ratioToCoarseFine(r) {
  r = Math.max(0.5, Math.min(70, r));
  if (r < 1) return [0, Math.max(0, Math.min(127, Math.round((r - 0.5) / 0.005)))];
  const c = Math.min(31, Math.floor(r));
  return [c, Math.max(0, Math.min(127, Math.round((r / c - 1) * 100)))];
}
export function hzToCoarseFine(hz) {
  let best = [1, 0], bd = Infinity;
  if (hz <= 0) return [0, 0];
  for (let c = 1; c <= 21; c++) for (let f = 0; f < 128; f++) {
    const d = Math.abs(Math.log(FIXED_FREQ[f][c - 1] / hz));
    if (d < bd) { bd = d; best = [c, f]; }
  }
  return best;
}

// Parse every FS1R voice bulk (part edit buffer 0x40-0x43 or internal 0x51) out of a .syx byte array
export function parseVoicesFromSyx(bytes) {
  const out = [];
  let i = 0;
  while (i < bytes.length) {
    if (bytes[i] !== 0xF0) { i++; continue; }
    let j = i + 1; while (j < bytes.length && bytes[j] !== 0xF7) j++;
    const m = bytes.slice(i, j + 1);
    if (m.length >= 9 + VOICE_BYTES + 2 && m[1] === 0x43 && (m[2] & 0xF0) === 0 && m[3] === 0x5E &&
        ((m[6] >= 0x40 && m[6] <= 0x43) || m[6] === 0x51)) {
      out.push({ voice: Voice.fromBulk(m), slot: m[6] === 0x51 ? m[8] : null });
    }
    i = j + 1;
  }
  return out;
}

export function b64(u8) { let s = ""; for (const b of u8) s += String.fromCharCode(b); return btoa(s); }
export function unb64(s) { return Uint8Array.from(atob(s), c => c.charCodeAt(0)); }
