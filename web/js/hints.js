// Hover-hint text for controls. Plain language first, a tip second.
// Params without an entry fall back to their `hint` in params.js, then to label + range.

export const HINTS = {
  // voice
  algorithm: "How the 8 operators connect. Ops on the bottom line are carriers you hear; ops above them are modulators that change their tone.",
  feedback: "Feeds the feedback operator back into itself. Low = a touch of edge, high = saw-like brightness, max = buzzy/noisy. Classic brass ingredient.",
  noteShift: "Transposes the whole voice in semitones.",
  category: "Library category stored with the voice. Doesn't change the sound.",
  // operator: oscillator
  vMode: "Ratio follows the keyboard (the usual choice). Fixed holds one frequency in Hz whatever you play: use it for formants, drum thuds and body resonances.",
  vCoarse: "The operator's frequency as a multiple of the note you play (0 = ×0.5). On a modulator the ratio decides which harmonics appear: 1 = all harmonics, 2 = odd ones, non-whole numbers = bell-like.",
  vFine: "Nudges the ratio upward, up to about 2.27× Coarse. Small amounts thicken; larger ones turn the tone metallic and inharmonic.",
  vDetune: "A tiny pitch offset. ±1–3 against another operator gives slow, warm beating.",
  vTranspose: "Shifts this operator in semitones.",
  vForm: "The operator's basic spectrum. Sine is classic FM. The others give whole bands of harmonics from one operator; Formant shapes a resonance centred on this operator's frequency.",
  vBandRatio: "With Formant: how wide the resonance is. With Res 1/2: which harmonic carries the peak.",
  vSkirt: "Widens the base of the spectrum for non-sine forms. 0 is narrow and pure; higher adds more partials around the centre.",
  vNoteScale: "How much the frequency follows the keyboard in Fixed mode. 99 = normal tracking, 0 = stays put.",
  vKeySync: "On: the oscillator restarts at the same phase on every note, for punchier, more consistent attacks.",
  vFseqTrack: "Which formant-sequence track this operator follows when the Fseq is running.",
  // operator: level
  vLevel: "Carrier: loudness. Modulator: brightness, i.e. how hard it bends the carrier. On the FS1R every 8 steps roughly doubles the modulation.",
  vVel: "How much playing harder raises this operator. On a modulator that makes hard notes brighter: the key to expressive FM.",
  vBreak: "The key where level scaling starts working.",
  vLDepth: "How much the level changes below the break point.",
  vRDepth: "How much the level changes above the break point. On modulators, turn levels down as you go higher so bright patches don't get harsh.",
  vLCurve: "Shape of the change below the break point: minus curves turn it down, plus curves turn it up.",
  vRCurve: "Shape of the change above the break point: minus curves turn it down, plus curves turn it up.",
  // operator: envelope
  vL1: "Level reached at the end of the attack.", vL2: "Level after the decay.", vL3: "Sustain level, held while the key is down.", vL4: "Level the note starts from and returns to on release.",
  vT1: "Attack time. FS1R uses times, so bigger = slower.", vT2: "Decay time to L2.", vT3: "Time to reach the sustain level.", vT4: "Release time after the key is let go.",
  vHold: "Delay before the attack starts. Use on a modulator to let the pure tone speak first (woodwinds).",
  vTimeScale: "Makes envelopes faster on higher notes, like real plucked and struck instruments.",
  vEgBias: "How much the EG Bias controller (e.g. a pedal or knob) lowers this operator.",
  vPms: "How much LFO1 vibrato affects this operator.",
  vAms: "How much LFO1 tremolo affects this operator. On a modulator it makes the brightness wobble.",
  vFms: "How much LFO1 moves this operator's frequency (used for formant movement).",
  vFreqVel: "Velocity changes this operator's frequency: harder notes shift the formant or tone.",
  vFreqBias: "How much the frequency-bias controller shifts this operator.",
  vBwBias: "How much the bandwidth-bias controller widens or narrows this operator's band.",
  vFegInit: "Frequency envelope: where the frequency starts (± around normal).",
  vFegAtkVal: "Frequency envelope: where it moves to after the attack.",
  vFegAtkTime: "Frequency envelope: time to reach the attack value.",
  vFegDecTime: "Frequency envelope: time to settle back to normal.",
  // unvoiced
  uLevel: "Each operator also has a band of filtered noise that goes straight to the output. Use it for breath, air and consonants. 0 = off.",
  uMode: "Normal: the noise has its own frequency. Link FO / Link FF: the noise follows this operator's voiced frequency or formant, so breath sits in the same place as the tone.",
  uCoarse: "Noise band centre frequency, in octave steps.", uFine: "Fine-tunes the noise band centre.",
  uBw: "How wide the noise band is. Narrow is whistly, wide is breathy. Avoid 0, which can be unstable.",
  uRes: "Peak at the band's centre. At 7 with width 1 the noise becomes an almost pure extra oscillator.",
  uSkirt: "Widens the base of the noise band.",
  uL1: "Noise level at the end of the attack.", uL2: "Noise level after the decay.", uL3: "Noise sustain level.", uL4: "Noise start/release level.",
  uT1: "Noise attack time. A fast attack and quick decay gives a breathy 'chiff' at the note start.", uT2: "Noise decay time.", uT3: "Time to the noise sustain level.", uT4: "Noise release time.",
  // common: pitch EG, LFO, filter
  pegRange: "How far the pitch envelope can bend: 8 octaves for effects, ½ octave for realistic scoops.",
  pegL0: "Pitch the note starts at. A few steps below 0 with a short T1 gives a natural scoop.",
  lfo1Wave: "LFO1 shape. Triangle or sine for vibrato, S&H for random burbles.",
  lfo1Speed: "LFO1 rate.", lfo1Delay: "Time before LFO1 fades in, so vibrato only appears on held notes.",
  lfo1Pmd: "Vibrato depth (operators also need Pitch Mod Sens).", lfo1Amd: "Tremolo depth (operators need Amp Mod Sens).", lfo1Fmd: "Frequency/formant wobble depth (operators need Freq Mod Sens).",
  lfo2Wave: "LFO2 shape. LFO2 mainly moves the filter.", lfo2Speed: "LFO2 rate.",
  filterType: "Filter shape. LPF removes highs, HPF removes lows, BPF keeps a band, BEF removes a band. Only works if the part's Filter Sw is on.",
  filterCutoff: "Where the filter starts working. Only works if the part's Filter Sw is on (set on the FS1R).",
  filterRes: "Emphasis at the cutoff. High values whistle.",
  filterGain: "Drives the filter input. Too much distorts.",
  fegDepth: "How much the filter envelope moves the cutoff (± direction).",
  // levels
  carrierCorr1: "Turns carriers down to stop clipping when several carriers play at once.",
};

export function hintFor(p) {
  if (!p) return "";
  const base = p.id.replace(/\d+$/, "");
  return HINTS[p.id] || HINTS[base + "1"] || p.hint ||
    (/^(formant|fm)Ctl/.test(p.id) ? "Sets what the FS1R's FORMANT/FM knob (and its MIDI controller) does in this voice: destination, voiced or noise part, operator and depth." :
     /^fseq/.test(p.id) ? "Whether this operator follows the formant sequence (Fseq) when one is playing." :
     /^peg/.test(p.id) ? "Pitch envelope: drag its points in the graph." :
     /^feg/.test(p.id) ? "Filter envelope: drag its points in the graph." : `${p.label}.`);
}
