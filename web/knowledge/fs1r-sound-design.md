# FS1R Sound Design Notes

Working notes for the editor's AI assistant. Written from: Chowning & Bristow, *FM Theory & Applications* (Yamaha, 1986); Thor Zollinger, *FM Synthesis of Real Instruments* (2016); the Yamaha FS1R Owner's Manual and Data List. These are summaries and rules of thumb in our own words, not quotations. Parameter names match the editor.

---

## 1. How the FS1R is built

- **A voice has 8 operators.** Each operator has two halves:
  - **Voiced (V):** a pitched oscillator that can modulate other ops or go to the output. It has a frequency (Ratio or Fixed), a **Spectral Form**, an 8-stage-ish EG (L1-L4, T1-T4, Hold), level scaling, velocity and mod sensitivities, and a small frequency EG.
  - **Unvoiced (N):** a band of filtered noise (a "noise formant"). It never modulates anything and always goes straight to the output. It has its own frequency, bandwidth, resonance, skirt, EG and level.
- **Algorithm (1-88)** sets which voiced ops modulate which. Ops at the bottom of a stack are *carriers* (heard); ops above are *modulators* (change timbre). One op per algorithm has a **Feedback** loop (0-7). Algorithms 5 and 66 have no feedback.
- **Spectral Form** (voiced ops): `Sine` (classic FM), `All1/All2` (all harmonics, wide/narrow band), `Odd1/Odd2` (odd harmonics, wide/narrow), `Res1/Res2` (a resonant peak at a chosen harmonic, wide/narrow), `Formant` (a band of the played note's harmonics, centred on the op's frequency).
- **Bandwidth / Resonance** (same byte): with `Formant` it sets the formant's width; with `Res1/Res2` it chooses which harmonic carries the peak (peak ≈ value + 1). **Skirt** (0-7) widens the base of any non-sine spectrum; 0 = sine-like.
- **Filter** per voice (LPF24/18/12, HPF, BPF, BEF) with its own EG, key tracking and LFO depths. It only acts when the performance part's **Filter Sw** is on; this editor edits voices, not performance settings, so remind the user to switch it on at the synth if filter changes do nothing.
- **Pitch EG**, **two LFOs** (LFO1: pitch / amp / freq depth; LFO2: filter), and the **Formant** and **FM** knobs, each of which can drive up to 5 destinations (Out / Freq / Width of a chosen V or N op).
- **Fseq (formant sequences):** recorded tracks that move each op's frequency and level over time (speech, singing, sweeps). Ops opt in with the Fseq switches; each op reads one Fseq track.
- **Performance:** up to 4 parts (voices) layered or split, with effects (reverb, variation, insertion, EQ).

### Units that differ from DX synths
- **EG uses times, not rates.** FS1R time ≈ 99 − DX7 rate. Bigger number = slower. Levels match DX7.
- **Output level runs about 8 lower than a DX7.** FS1R level 99 gives roughly the modulation depth of DX7 level ~91. Modulators "bite" less. To get DX-style growl, use **two modulators in parallel** on one carrier, or add feedback.
- **Ratio:** Coarse 0 = 0.5. Coarse 1-31 = harmonic number. Ratio = Coarse × (1 + Fine/100). Coarse 0: 0.5 + Fine × 0.005.
- **Fixed:** Coarse 1-21 are octave steps (coarse 16 ≈ 440 Hz). Fine ≈ 1/128-octave steps.

---

## 2. The FM rules that matter

### Ratio sets *which* partials; index sets *how many*
- A carrier at C and a modulator at M produce partials at C ± k·M (k = 1, 2, 3 ...). Negative frequencies fold back as positive ones (reflected sidebands).
- **Modulation index** (how hard the modulator drives) sets the bandwidth. On the FS1R the index is the **modulator's Output Level × its EG × level scaling × velocity**. Raising a carrier's level makes it louder. Raising a modulator's level makes it **brighter**.
- Rough bandwidth: about (index + 1) sidebands each side of the carrier.
- Changing the ratio moves partials around but doesn't add many new ones. Changing the index adds partials.

### Ratio families (carrier : modulator)
| C:M | Result | Typical use |
|---|---|---|
| 1:1 | All harmonics, saw-like as index rises | Brass, strings, saw leads, bass |
| 1:2 | Odd harmonics only, square/pulse-like | Clarinet, hollow tones |
| 1:3 | Harmonics 1,2,4,5,7,8 (every 3rd missing) | Nasal reeds |
| 1:4 | 1,3,5,... spaced with reflections interleaved (less beating with detune) | Clean organ-ish tones |
| 2:1 | All harmonics, fundamental weak at low index (brightens as index rises) | Brass "blat", trumpet attack |
| 3:1 / 4:1 / 5:1 | Spectrum centred on harmonic 3/4/5; fundamental appears only with modulation | Formant-ish emphasis, woodwind attacks, "residual pitch" |
| 3:2 | Odd harmonics centred on the 3rd | Woodwind attack where an upper harmonic speaks first |
| 1:1.41, 1:3.5, 1:2.76 ... | Inharmonic partials | Bells, metal, gongs |
| fixed low carrier (~1-2 Hz) + ratio modulator | Pairs of partials that beat | Rotary-speaker shimmer, chorus |

- **Keep the carrier at 1.00 by default.** It is easier to fix and usually sounds best. Move it only to emphasise a higher harmonic.
- **Detune causes beating only when reflected sidebands land next to real ones** (1:1, 1:2 at moderate index). 1:4 at low index barely beats. Use this to choose where to put detune.
- **Residual pitch:** the ear hears the fundamental even when it's absent (e.g. 4:1 at index 1). Don't panic if the fundamental partial is missing.

### Stacks
- **2-op stack** (M→C): the workhorse. Most instruments start here.
- **3-op stack** (M2→M1→C): the top op puts a "fan" of partials around every partial of the pair below. Big top ratio (e.g. 1:1:5) copies the whole pattern up the spectrum. Small top ratio (1:5:1) fans each peak. At high index the order matters a lot.
- **Overlapping fans** produce random-sounding interference that changes per note. If unwanted, lower the index of the modulator with the *smallest* ratio.
- **4+ op stacks** quickly turn into noise. Use them for piano/sax "ripples on ripples", or for chaos on purpose.
- **Parallel modulators** on one carrier (two ops → one): adds index, or two different fan widths/spacings. This is the main fix for weak FS1R bite.
- **Parallel carriers sharing one modulator** (e.g. alg 7, 30): build several spectral regions with one shared harmonic spacing.

### Feedback
- Feedback on a sine op pushes it toward a saw (all harmonics, smooth linear rolloff). On a modulator it brightens the whole stack smoothly. It's the classic **brass** ingredient (1:1 pair + feedback 5-7). It gives a smoother bright-to-mellow sweep than plain index, which can sound lumpy.
- Max feedback on a 1:1 pair at moderate index = a usable sawtooth. With a 1:2 modulator it's square-ish.

---

## 3. Envelopes, dynamics and keyboard

- **Carrier EG = loudness. Modulator EG = timbre over time.** Think of the modulator EG as painting brightness onto the note and the carrier EG as cutting out its loudness shape. They are independent.
- **Start by copying the carrier EG to all modulators**, then shape the modulators separately. Natural sounds usually get brighter as they get louder.
- **Index should track effort:**
  - Put **Amp Vel Sens on modulators** so harder playing = brighter, not just louder. This is the most important expressive setting.
  - Brass gets brassier with velocity and higher notes. Most other instruments get *duller* as pitch rises.
- **Level scaling on modulators** (right depth, −Lin/−Exp curve above a break point) reduces index up the keyboard, copying real instruments and curing aliasing on bright patches. Use it on carriers for volume balance.
- **EG Time Scaling** shortens envelopes on higher notes (plucked/struck sounds decay faster up high).
- **Attack timing:**
  - Brass: the modulator EG rises slightly *slower* than the carrier, so brightness blooms in the first few tens of ms. This alone turns organ into brass.
  - Woodwinds: delay or slow the modulator so the pure tone speaks first, or use a 3:1 / 3:2 carrier so an upper harmonic speaks first.
  - Plucks / mallets / pianos: modulator decays faster than the carrier.
  - Drums: very fast index decay = a noise burst then a pitched tone.
  - Bells: carrier and modulator decay together, slowly. Tapping and holding should sound the same, so set the release time ≈ decay time.
  - Harpsichord "release click": a short burst of modulator level at key-off.
- **Long sustained notes:** let one modulator sag slightly during sustain (slow decay to a lower L3) for a gentle timbre drift.
- **Vibrato:** LFO1 pitch depth with a long delay, so vibrato only arrives on held notes. Add a little amp mod for realism (Amp Mod Sens on carriers).
- **Pitch EG:** a tiny scoop (a few units below centre, short time) adds realism to voice, brass and strings.

### Approximate FS1R modulation index by modulator level
Rough guide (derived from Chowning & Bristow's DX7 table, shifted for the FS1R's lower output scale):

| FS1R level | ~index |
|---|---|
| 99 | 6-7 |
| 95 | ~5 |
| 90 | ~3 |
| 85 | ~2 |
| 80 | ~1.3 |
| 75 | ~0.9 |
| 70 | ~0.55 |
| 60 | ~0.25 |
| 50 | ~0.1 |

Index roughly doubles every 8 levels. Treat these as starting points and trust your ears.

---

## 4. FS1R-specific tools

### Non-sine spectral forms
- **All1/All2/Odd1/Odd2:** one op = a whole FM pair. The ratio sets both the anchor harmonic and the spacing (Odd forms space by 2× ratio). As a *carrier*, Skirt sets the width of the harmonic fan (0 = sine, higher = more partials). As a *modulator* at low level (<60) they give a strong centre with a soft skirt: good for **pads and sweeps**.
- **Odd1, skirt 3-6** ≈ warm ~40% pulse. **Odd2, skirt ~4** ≈ brighter, narrower pulse.
- **Res1/Res2:** an arch (Res2) or triangle (Res1) of harmonics peaking at harmonic (Resonance + 1). Excellent as **additive carriers** for reeds and strings: one op per spectral hump on alg 1. Avoid them as modulators; the result smears and morphs.
- **Formant:** harmonics of the played note shaped by a band centred on the op's frequency.
  - **For a fixed body or vowel resonance, set Osc Mode = Fixed and dial the centre in Hz.** In Ratio mode the formant moves with the note, which defeats the point.
  - **Bandwidth** = arch width; **Skirt** = triangular flare that emphasises the centre. Too narrow sounds metallic and ringy. Too wide and the vowel drifts toward "ee".
  - Key Sync is not available with Formant.

### Formant synthesis: when to use it
- FM's harmonic pattern moves with each note, which suits instruments whose resonator changes with pitch (organ pipes, piano strings, marimba bars, brass, clarinet, flute, sax).
- Instruments with a **fixed resonating body** (violin family, acoustic guitar, bassoon, low brass, the human voice) keep their spectral humps in place as pitch changes. FM patches of these hold up for only about an octave. **Use Formant ops in Fixed mode** to model the body.
- **Method:**
  1. Spectrum-analyse a recording (mid-register note).
  2. Read off each hump's centre frequency and peak dB.
  3. On alg 1, give each hump a Formant op at that Hz.
  4. Set levels by offsetting the dB values so the loudest = 99, keeping the dB gaps.
  5. Tune each op's Bandwidth soloed, then rebalance.
  6. Detune the upper formants slightly so it isn't too clean.
- **Hybrid:** an FM pair for the sharp harmonic "spikes" plus Formant ops for the humps underneath (e.g. a voice: 1:1 sine pair + 3 formants).

### Vowel formant centres (approximate, adult male; raise ~15-20% for female)
| Vowel | F1 | F2 | F3 |
|---|---|---|---|
| "ee" (heed) | 270 | 2290 | 3010 |
| "ih" (hid) | 390 | 1990 | 2550 |
| "eh" (head) | 530 | 1840 | 2480 |
| "a" (had) | 660 | 1720 | 2410 |
| "ah" (hod) | 730 | 1090 | 2440 |
| "aw" (hawed) | 570 | 840 | 2410 |
| "oo" (hood) | 440 | 1020 | 2240 |
| "oo" (who'd) | 300 | 870 | 2240 |
| "uh" (hud) | 640 | 1190 | 2390 |
F1 and F2 mostly decide the vowel. A "singer's formant" around 2.5-3.2 kHz adds projection and rasp.

### Unvoiced (noise) operators
- **Breath and air:** a couple of N ops at moderate level with a fast attack/decay EG = chiff or breath at note start. Set **Pitch Mode = Link FF** so the noise sits in the same bands as the voiced formants (great for voices and flutes).
- **Extra sine oscillators:** N op with Bandwidth 1 and Resonance 7 becomes a near-pure tone. Set Note Scaling 99 to track the keyboard. This gives up to 16 oscillators for additive patches.
- Bandwidth 0 on an N op can make its level unstable; avoid it.

### Other tricks
- **Fixed-frequency top modulator** (a few Hz, high level) on a 3-stack = burst of high partials (factory UprightPiano uses this, then filters it down). A fixed 1 Hz carrier with a fixed ~94 Hz modulator gives a mechanical "thunk".
- **Register split inside a voice:** one stack covers the whole range; a second stack, level-scaled to the bottom two octaves, adds low-register resonance. Or use two parts in a Performance (factory piano does this).
- **Factory DX patches:** the FS1R receives DX7 VCED/ACED bulk dumps and converts them. Most DX7 patches do their work with one 3-4 op column.

---

## 5. Recipes (starting points)

Levels are FS1R values. All ratios assume a carrier at 1.00 unless noted.

**Brass (trumpet/horn).** 1:1 pair, feedback 5-7 on the modulator (e.g. alg 8: op1→op2). Modulator level 80-90 with Amp Vel Sens +3-5. Modulator attack slightly slower than the carrier (brightness blooms in ~30-80 ms). Little or no level scaling, since brass stays bright up high. Small pitch-EG scoop. Optional: a second carrier at 2.00 for a horn's emphasis on the 2nd harmonic, and a few ops at odd ratios (~0.7) for rasp.

**Clarinet.** 1:2 (odd harmonics), modulator ~70-80. Or additive: sines at 1, 3, 5, 7 with falling levels. Or one `Odd1` op. Rounded attack (T1 ~45-55), full sustain. Add vibrato only on long notes.

**Saxophone.** 1:1:5 stack or 1:5:1, plus a 2.00 modulator on the carrier for low harmonics. One modulator sags slowly during sustain. Velocity on modulators. A formant op or fixed-frequency top mod adds growl.

**Flute.** Nearly sine: 1:1 at low index (~60-65), slight 2nd harmonic. Breath from an N op (Link FF or ~1-3 kHz band) with a short chiff EG. Slow-onset vibrato.

**Oboe / English horn.** Sine at 1.00 for the fundamental, then `Res1`/`Res2` carriers on alg 1 centred on each spectral hump. Use Skirt to match the hump shape. For more movement over the note, swap the first one or two for modulated sine pairs (alg 6) so an EG can shape them.

**Bell.** Inharmonic pair (1:1.41, 1:3.5 etc.), modulator level ~80-99, fast attack, long matched decay on both ops, release ≈ decay. Richer: repeat the pair 2-3× at higher pitches (alg with independent pairs) with time scaling so the upper pairs fade faster.

**Hand drum / percussion.** Same as the bell, but the modulator decays very fast (noise burst into a decaying tone). Add a detuned second pair or a cascade with velocity on the top op for slap.

**Electric piano.** 1:1 or 1:14-ish pair for the tine "bark". Modulator decays quickly, velocity on the modulator. Add a second pair at 1:1 for body, with time scaling.

**Organ.** Additive sines on alg 1 at drawbar ratios (0.5, 1, 1.5, 2, 3, 4, 5, 6, 8). Pipe chiff: a short burst of index or noise at attack. Rotary shimmer: fixed low-Hz carriers (~1-2 Hz) with ratio modulators (index on the mod wheel).

**Harpsichord.** 3-op stack with plucked carrier EG, a second stack at 2× ratios for the octave string, time scaling on the upper stack, level scaling on high modulators to stop aliasing, and a release click.

**Strings.** 1:1 with feedback for bowed saw-like brightness, plus slow vibrato, mild detune between parallel carriers, slower attack. For realism across the range, model the body with Fixed Formant ops (cello example below).

**Bassoon (formant).** Alg 1, Formant ops in Fixed mode at roughly 200 / 460 / 1190 / 1980 Hz, with descending levels (~86 / 99 / 79 / 64) and bandwidths around 30-60. Reed-style EG. Vibrato with a long delay; small pitch and amp mod.

**Cello (formant).** Alg 1, Formant ops at roughly 260 / 590 / 1370 / 1640 / 2020 / 2600 / 3760 / 4870 Hz. Levels fall from 99 to ~40, bandwidths 35-65. Boost the lowest formant with a duplicate op (skirt ~3). Detune the upper formants a few units so it isn't too clean.

**Voice ("oo"/"ah").** Alg 6: 1:1 sine pair (carrier 99, modulator ~65) for the harmonic spikes, plus Formant ops (Fixed) at the vowel's F1/F2/F3 from the vowel table, levels ~99/80/50. Pitch-EG scoop, delayed vibrato. Breath: 1-2 N ops, low level, Link FF. **Realism comes mostly from control:** mono mode, fingered portamento (~75), generous reverb.

**Analog-style waves.**
- Saw: 1:1, mod ~75, feedback 7 (or a 3-op 1:1:1 chain without feedback).
- Square: 1:2 with feedback 7; modulator level ≈ pulse width.
- Triangle-ish: 1:2 at low index (~50).
- Pulse: `Odd1` skirt 3-6 or `Odd2` skirt ~4.
- Then use the voice filter like a subtractive synth.

**Pads and sweeps.** `All1/All2` or `Odd` forms as low-level modulators, slow modulator EGs, LFO2 on the filter, the FM/Formant knobs routed to Width/Freq for live morphing, and Fseqs for movement.

---

## 6. Troubleshooting map

| Symptom | Likely fix |
|---|---|
| Nowhere near the target | Ratios are wrong. Re-check which harmonics should be present (spectrum). |
| Too high / too bright overall | Lower modulator levels, or raise the lower carriers relative to higher ones. |
| Too thin | Raise modulator levels (more index), add a parallel modulator, or add feedback. |
| Too smooth / sterile | Detune ops ±1-3, add slight pitch EG, add velocity on modulators. |
| Lumpy, changes character per note | Overlapping fans: lower the index of the smallest-ratio modulator. |
| Ugly beating | Detune is landing near reflected sidebands. Remove detune or switch to a ratio without reflections (e.g. 1:4). |
| Harsh/aliased on high notes | Level scaling down on modulators above a break point; time scaling. |
| Weak growl vs DX | Two modulators in parallel, more feedback, slightly higher modulator velocity. |
| Wrong vowel ("mmm" instead of "ah") | Move F1/F2 formant centres (vowel table), or rebalance modulator levels. |
| Good for one octave only | The real instrument has a fixed body. Switch the body to Fixed Formant ops. |
| Slow attack sounds late in a mix | Shorten T1 even if it sounded right solo. |
| Matches the spectrum chart but sounds dull | Nudge the upper partials up a little. Charts tend to under-represent highs. |
| Distorts on alg 1 (all parallel) | Lower carrier levels / use Carrier Level Correction. 8 summed carriers clip. |

The first 3-5 harmonics carry most of the identity. Get their relative levels right before anything else.

---

## 7. How the assistant should work

1. **Ask or infer the target** (instrument, character, register, playing style).
2. **Pick the simplest algorithm that fits:**
   - one or two 2-op pairs (alg 8, 6, 13, 67);
   - a 3-stack (alg 9, 37 family);
   - additive (alg 1);
   - formant on alg 1 / hybrid on alg 6.
   Remember carriers are the ops with nothing below them in the chart.
3. **Set ratios first, then index (modulator levels), then envelopes, then dynamics** (velocity, level scaling), then **motion** (LFO, pitch EG), then filter and effects.
4. **Make a few changes at a time** and say what each should do to the sound, so the user can listen and react.
5. **Explain in musical terms** ("raising op 1 adds brightness; it's the modulator") and mention the theory briefly when it helps the user learn.
6. **Respect the current patch.** Read it before changing it, keep what the user likes, and say what you changed.
