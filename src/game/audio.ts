/* Physical-modeling broadcast stump-mic & stadium acoustic cricket audio engine.
   Pre-bakes multi-variation stereo 44.1kHz PCM AudioBuffers using modal wood/ash/turf
   contact physics + open-air stadium slapback convolution reverb. */

let ctx: AudioContext | null = null;
let master: GainNode;
let sfxDry: GainNode;
let reverbSend: GainNode;
let crowdBus: GainNode;
let crowdGain: GainNode;
let noise: AudioBuffer;
let vol = 0.8;
let crowdVol = 0.7;

interface SoundBank {
  batPerfect: AudioBuffer[];
  batGood: AudioBuffer[];
  batDefense: AudioBuffer[];
  batEdge: AudioBuffer[];
  pitchFast: AudioBuffer[];
  pitchSpin: AudioBuffer[];
  stumps: AudioBuffer[];
  pad: AudioBuffer[];
  gloves: AudioBuffer[];
  footstep: AudioBuffer[];
}
let bank: SoundBank | null = null;

// Deterministic PRNG for clean, repeatable acoustic buffer baking
function mkRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Open-air cricket stadium impulse response: subtle crisp slapback off distant stands + airy bowl tail */
function buildStadiumIR(c: AudioContext): AudioBuffer {
  const sr = c.sampleRate;
  const len = Math.floor(sr * 1.15);
  const buf = c.createBuffer(2, len, sr);
  const rng = mkRng(4019);
  const L = buf.getChannelData(0);
  const R = buf.getChannelData(1);

  // Distinct stadium stand slapback reflections (65-110m round trip = ~95ms to 290ms)
  const taps: [number, number, number][] = [
    [0.018, 0.22, 0.19],
    [0.044, 0.14, 0.17],
    [0.098, 0.32, 0.25],
    [0.148, 0.24, 0.31],
    [0.215, 0.19, 0.16],
    [0.285, 0.13, 0.15],
  ];
  for (const [sec, gl, gr] of taps) {
    const idx = Math.floor(sec * sr);
    for (let k = 0; k < 28 && idx + k < len; k++) {
      const env = Math.exp(-k / 9);
      const n = (rng() * 2 - 1) * env;
      L[idx + k] += n * gl;
      R[idx + k] += (rng() * 2 - 1) * env * gr;
    }
  }

  // Diffuse warm open-air tail (low-passed via 1-pole filter)
  let lpL = 0, lpR = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const env = Math.exp(-t * 4.4) * (1 - Math.exp(-t * 40)) * 0.18;
    const rawL = (rng() * 2 - 1) * env;
    const rawR = (rng() * 2 - 1) * env;
    lpL += (rawL - lpL) * 0.18;
    lpR += (rawR - lpR) * 0.18;
    L[i] += lpL;
    R[i] += lpR;
  }
  return buf;
}

/** Synthesize realistic English willow cricket bat impact using Hertzian contact + fixed willow modes */
function bakeBatHit(
  c: AudioContext,
  kind: "perfect" | "good" | "defense" | "edge",
  variant: number,
): AudioBuffer {
  const sr = c.sampleRate;
  const dur = kind === "edge" ? 0.08 : kind === "defense" ? 0.11 : 0.22;
  const len = Math.floor(sr * dur);
  const buf = c.createBuffer(2, len, sr);
  const L = buf.getChannelData(0);
  const R = buf.getChannelData(1);
  const rng = mkRng(1000 + variant * 137 + kind.length * 41);
  const j = () => 1 + (rng() - 0.5) * 0.055; // natural wood variation

  // Modal resonator frequencies (Hz), relative amplitude, decay rate (1/s)
  type Mode = [number, number, number];
  let modes: Mode[];
  let contactMs: number;
  let crackAmt: number;
  let bodyGain: number;

  if (kind === "perfect") {
    // Iconic sweet-spot "CRACK-TOCK!" of pressed English willow
    contactMs = 1.6;
    crackAmt = 0.95;
    bodyGain = 1.15;
    modes = [
      [218 * j(), 0.48, 34],   // chesty willow fundamental
      [595 * j(), 0.92, 46],   // signature hollow willow knock
      [980 * j(), 0.62, 62],   // mid-blade body
      [1490 * j(), 0.55, 78],  // sweet-spot wood ping
      [2260 * j(), 0.42, 105], // bright crack harmonic
      [3380 * j(), 0.28, 145], // crisp upper wood snap
      [4850 * j(), 0.16, 210], // leather compression sheen
    ];
  } else if (kind === "good") {
    contactMs = 1.9;
    crackAmt = 0.72;
    bodyGain = 0.9;
    modes = [
      [235 * j(), 0.36, 40],
      [645 * j(), 0.76, 56],
      [1120 * j(), 0.48, 72],
      [1720 * j(), 0.38, 95],
      [2550 * j(), 0.26, 130],
      [3720 * j(), 0.14, 185],
    ];
  } else if (kind === "defense") {
    // Soft dead-bat "tuk"
    contactMs = 2.4;
    crackAmt = 0.28;
    bodyGain = 0.62;
    modes = [
      [195 * j(), 0.38, 52],
      [510 * j(), 0.55, 74],
      [920 * j(), 0.26, 98],
      [1460 * j(), 0.14, 140],
    ];
  } else {
    // Razor-sharp brittle outside/inside nick (UltraEdge snick!)
    contactMs = 0.9;
    crackAmt = 0.78;
    bodyGain = 0.7;
    modes = [
      [1480 * j(), 0.28, 125],
      [2450 * j(), 0.65, 160],
      [3650 * j(), 0.72, 195],
      [5200 * j(), 0.48, 250],
      [6800 * j(), 0.22, 310],
    ];
  }

  const phases = modes.map(() => rng() * 0.4);
  let lpNoise = 0;
  let hpPrev = 0;

  for (let i = 0; i < len; i++) {
    const t = i / sr;

    // 1. Hertzian leather-on-wood contact impulse (smooth half-sine spike over ~1-2ms)
    const cDur = contactMs / 1000;
    const hertz = t < cDur ? Math.pow(Math.sin((t / cDur) * Math.PI), 1.4) : 0;

    // 2. Band-shaped leather slap micro-transient
    const wn = rng() * 2 - 1;
    lpNoise += (wn - lpNoise) * (kind === "edge" ? 0.62 : 0.38);
    const hpNoise = lpNoise - hpPrev * 0.82;
    hpPrev = lpNoise;
    const transient = (hertz * 0.52 + hpNoise * Math.exp(-t * (kind === "edge" ? 320 : 185)) * 0.68) * crackAmt;

    // 3. Modal wood resonance ring (rapidly rises during contact, decays naturally)
    const excite = 1 - Math.exp(-t / (cDur * 0.45));
    let modal = 0;
    for (let m = 0; m < modes.length; m++) {
      const [freq, amp, damp] = modes[m];
      modal += amp * Math.sin(2 * Math.PI * freq * t + phases[m]) * Math.exp(-t * damp);
    }
    modal *= excite * 0.42;

    // 4. Stump-mic subtle saturation for punch without harsh clipping
    const raw = (transient + modal) * bodyGain;
    const shaped = Math.tanh(raw * 1.45) * 0.94;
    const stereoDiff = (rng() - 0.5) * 0.015 * Math.exp(-t * 90);
    L[i] = shaped + stereoDiff;
    R[i] = shaped - stereoDiff;
  }
  return buf;
}

/** Synthesize real leather ball pitching on rolled clay turf (thud + clay grit + seam bite) */
function bakePitchBounce(c: AudioContext, spin: boolean, variant: number): AudioBuffer {
  const sr = c.sampleRate;
  const dur = 0.14;
  const len = Math.floor(sr * dur);
  const buf = c.createBuffer(2, len, sr);
  const L = buf.getChannelData(0);
  const R = buf.getChannelData(1);
  const rng = mkRng(2300 + variant * 89 + (spin ? 31 : 0));

  const f1 = (spin ? 92 : 76) * (0.94 + rng() * 0.12);
  const f2 = (spin ? 195 : 158) * (0.94 + rng() * 0.12);
  let lp1 = 0, lp2 = 0, hpPrev = 0;

  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const attack = 1 - Math.exp(-t * 1400);

    // Tight compacted-earth sub-thump (fixed damped resonance, no synth laser glide!)
    const thud =
      (Math.sin(2 * Math.PI * f1 * t) * Math.exp(-t * 58) * 0.65 +
        Math.sin(2 * Math.PI * f2 * t) * Math.exp(-t * 95) * 0.34) * attack;

    // Dry clay/turf grit impact
    const wn = rng() * 2 - 1;
    lp1 += (wn - lp1) * 0.26;
    const clayGrit = lp1 * Math.exp(-t * 78) * attack * 0.52;

    // High-frequency seam-bite / rough turf skid (especially pronounced on spinning deliveries!)
    lp2 += (wn - lp2) * 0.68;
    const skid = (lp2 - hpPrev * 0.85) * Math.exp(-t * (spin ? 52 : 88)) * (spin ? 0.55 : 0.32);
    hpPrev = lp2;

    const sample = Math.tanh((thud + clayGrit + skid) * 1.45) * 0.88;
    const micro = (rng() - 0.5) * 0.02 * Math.exp(-t * 60);
    L[i] = sample + micro;
    R[i] = sample - micro;
  }
  return buf;
}

/** Synthesize authentic cricket "Death Rattle": leather smashing ash stump + bails popping & clacking + stump cartwheel! */
function bakeDeathRattle(c: AudioContext, variant: number): AudioBuffer {
  const sr = c.sampleRate;
  const dur = 0.52;
  const len = Math.floor(sr * dur);
  const buf = c.createBuffer(2, len, sr);
  const L = buf.getChannelData(0);
  const R = buf.getChannelData(1);
  const rng = mkRng(5500 + variant * 211);

  const addWoodHit = (
    startSec: number,
    gain: number,
    pan: number,
    pitchScale: number,
    isBail: boolean,
  ) => {
    const sIdx = Math.floor(startSec * sr);
    const hitLen = Math.floor((isBail ? 0.065 : 0.14) * sr);
    // Solid ash-wood cylindrical bar modes vs lightweight hardwood bail modes
    const modes: [number, number, number][] = isBail
      ? [
          [1420 * pitchScale, 0.55, 82],
          [2460 * pitchScale, 0.78, 105],
          [3780 * pitchScale, 0.64, 135],
          [5320 * pitchScale, 0.38, 175],
        ]
      : [
          [385 * pitchScale, 0.45, 42],
          [760 * pitchScale, 0.85, 55],
          [1290 * pitchScale, 0.72, 68],
          [1940 * pitchScale, 0.58, 86],
          [2820 * pitchScale, 0.44, 115],
          [4050 * pitchScale, 0.25, 160],
        ];
    const gL = gain * Math.cos((pan * 0.5 + 0.5) * Math.PI * 0.5);
    const gR = gain * Math.sin((pan * 0.5 + 0.5) * Math.PI * 0.5);
    let lp = 0;

    for (let k = 0; k < hitLen && sIdx + k < len; k++) {
      const t = k / sr;
      const imp = t < 0.0014 ? Math.sin((t / 0.0014) * Math.PI) * 0.8 : 0;
      const wn = rng() * 2 - 1;
      lp += (wn - lp) * (isBail ? 0.55 : 0.4);
      const crack = (imp + lp * Math.exp(-t * 210) * 0.55);
      let wood = 0;
      for (const [f, a, d] of modes) {
        wood += a * Math.sin(2 * Math.PI * f * t) * Math.exp(-t * d);
      }
      const v = (crack * 0.55 + wood * 0.42) * (1 - Math.exp(-t * 2200));
      L[sIdx + k] += v * gL;
      R[sIdx + k] += v * gR;
    }
  };

  // 1. Primary ball smashing middle/off ash stump (t = 0)
  addWoodHit(0.0, 1.35, -0.05, 0.96 + rng() * 0.08, false);
  // 2. Adjacent stump knock / vibration (12-22ms)
  addWoodHit(0.014 + rng() * 0.01, 0.75, 0.18, 1.06 + rng() * 0.07, false);
  // 3. First bail flying off & clacking wood (24-40ms)
  addWoodHit(0.025 + rng() * 0.015, 0.85, -0.35, 0.95 + rng() * 0.12, true);
  // 4. Second bail clack against stump/bail (48-70ms)
  addWoodHit(0.052 + rng() * 0.018, 0.72, 0.42, 1.12 + rng() * 0.12, true);
  // 5. Uprooted stump cartwheeling & bouncing on the turf (115ms, 215ms)
  addWoodHit(0.115 + rng() * 0.025, 0.52, -0.25, 0.92, false);
  addWoodHit(0.22 + rng() * 0.03, 0.32, 0.15, 0.88, false);
  // 6. Bails bouncing/skittering across the clay pitch (155ms, 260ms, 345ms)
  addWoodHit(0.155 + rng() * 0.02, 0.42, 0.48, 1.05, true);
  addWoodHit(0.265 + rng() * 0.025, 0.26, -0.42, 1.18, true);
  addWoodHit(0.35 + rng() * 0.03, 0.16, 0.3, 1.08, true);

  for (let i = 0; i < len; i++) {
    L[i] = Math.tanh(L[i] * 1.3) * 0.95;
    R[i] = Math.tanh(R[i] * 1.3) * 0.95;
  }
  return buf;
}

/** Synthesize dense foam + cane batting pad LBW impact */
function bakePadHit(c: AudioContext, variant: number): AudioBuffer {
  const sr = c.sampleRate;
  const len = Math.floor(sr * 0.14);
  const buf = c.createBuffer(2, len, sr);
  const L = buf.getChannelData(0);
  const R = buf.getChannelData(1);
  const rng = mkRng(7100 + variant * 67);
  let lp = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const attack = 1 - Math.exp(-t * 1100);
    // Dull hollow foam-and-cane thwump (zero woody brightness)
    const body =
      (Math.sin(2 * Math.PI * 96 * t) * Math.exp(-t * 42) * 0.72 +
        Math.sin(2 * Math.PI * 188 * t) * Math.exp(-t * 68) * 0.42) * attack;
    const wn = rng() * 2 - 1;
    lp += (wn - lp) * 0.22;
    const slap = lp * Math.exp(-t * 65) * 0.58 * attack;
    const s = Math.tanh((body + slap) * 1.45) * 0.9;
    L[i] = s;
    R[i] = s;
  }
  return buf;
}

/** Synthesize padded leather wicketkeeper gloves catch ("THWACK / POP!") */
function bakeGloveCatch(c: AudioContext, variant: number): AudioBuffer {
  const sr = c.sampleRate;
  const len = Math.floor(sr * 0.11);
  const buf = c.createBuffer(2, len, sr);
  const L = buf.getChannelData(0);
  const R = buf.getChannelData(1);
  const rng = mkRng(8200 + variant * 53);
  let lp = 0, hpPrev = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const att = 1 - Math.exp(-t * 1800);
    const palm = Math.sin(2 * Math.PI * 138 * t) * Math.exp(-t * 62) * 0.55 * att;
    const wn = rng() * 2 - 1;
    lp += (wn - lp) * 0.42;
    const leather = (lp - hpPrev * 0.55) * Math.exp(-t * 98) * 0.85 * att;
    hpPrev = lp;
    const s = Math.tanh((palm + leather) * 1.4) * 0.9;
    L[i] = s;
    R[i] = s;
  }
  return buf;
}

/** Subtle spikes-on-turf bowler runup stride */
function bakeFootstep(c: AudioContext, variant: number): AudioBuffer {
  const sr = c.sampleRate;
  const len = Math.floor(sr * 0.08);
  const buf = c.createBuffer(2, len, sr);
  const L = buf.getChannelData(0);
  const R = buf.getChannelData(1);
  const rng = mkRng(9300 + variant * 47);
  let lp = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const wn = rng() * 2 - 1;
    lp += (wn - lp) * 0.25;
    const thump = Math.sin(2 * Math.PI * 82 * t) * Math.exp(-t * 85) * 0.35;
    const turf = lp * Math.exp(-t * 72) * 0.38;
    const s = (thump + turf) * (1 - Math.exp(-t * 900));
    L[i] = s;
    R[i] = s;
  }
  return buf;
}

function init() {
  if (ctx) return;
  ctx = new AudioContext();
  master = ctx.createGain();
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -10;
  comp.knee.value = 14;
  comp.ratio.value = 4.5;
  comp.attack.value = 0.002;
  comp.release.value = 0.12;
  master.connect(comp).connect(ctx.destination);

  sfxDry = ctx.createGain();
  sfxDry.connect(master);

  // Stereo stadium open-air convolution reverb bus
  const conv = ctx.createConvolver();
  conv.buffer = buildStadiumIR(ctx);
  reverbSend = ctx.createGain();
  reverbSend.gain.value = 0.42;
  reverbSend.connect(conv).connect(master);

  // Pre-bake pink-tilted noise buffer for crowd & whooshes
  noise = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
  const d = noise.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < d.length; i++) {
    const w = Math.random() * 2 - 1;
    b0 = 0.997 * b0 + w * 0.029;
    b1 = 0.985 * b1 + w * 0.032;
    b2 = 0.950 * b2 + w * 0.048;
    d[i] = (b0 + b1 + b2 + w * 0.18) * 1.45;
  }

  // Warm vocal-formant stadium crowd bed (350Hz chest murmur + 880Hz crowd walla + 1850Hz airy chatter)
  crowdBus = ctx.createGain();
  crowdBus.connect(master);
  crowdGain = ctx.createGain();
  crowdGain.gain.value = 0.065;
  crowdGain.connect(crowdBus);

  const bands: [number, number, number, number, number][] = [
    [340, 0.9, 0.11, 1.0, -0.35],
    [680, 1.3, 0.19, 0.82, 0.35],
    [1180, 1.6, 0.27, 0.48, -0.2],
    [2150, 1.4, 0.16, 0.22, 0.2],
  ];
  bands.forEach(([f, q, w, amp, pan], i) => {
    const s = ctx!.createBufferSource();
    s.buffer = noise;
    s.loop = true;
    s.playbackRate.value = 0.85 + i * 0.11;
    const b = ctx!.createBiquadFilter();
    b.type = "bandpass";
    b.frequency.value = f;
    b.Q.value = q;
    const g = ctx!.createGain();
    g.gain.value = amp;
    const p = ctx!.createStereoPanner();
    p.pan.value = pan;
    const lfo = ctx!.createOscillator();
    lfo.frequency.value = w;
    const lg = ctx!.createGain();
    lg.gain.value = 0.18 * amp;
    lfo.connect(lg).connect(g.gain);
    lfo.start();
    s.connect(b).connect(g).connect(p).connect(crowdGain);
    s.start(0, i * 0.7);
  });

  // Pre-bake physical sound bank (3 variations each so impacts never sound robotic)
  bank = {
    batPerfect: [0, 1, 2].map((v) => bakeBatHit(ctx!, "perfect", v)),
    batGood: [0, 1, 2].map((v) => bakeBatHit(ctx!, "good", v)),
    batDefense: [0, 1, 2].map((v) => bakeBatHit(ctx!, "defense", v)),
    batEdge: [0, 1, 2].map((v) => bakeBatHit(ctx!, "edge", v)),
    pitchFast: [0, 1, 2].map((v) => bakePitchBounce(ctx!, false, v)),
    pitchSpin: [0, 1, 2].map((v) => bakePitchBounce(ctx!, true, v)),
    stumps: [0, 1, 2].map((v) => bakeDeathRattle(ctx!, v)),
    pad: [0, 1, 2].map((v) => bakePadHit(ctx!, v)),
    gloves: [0, 1, 2].map((v) => bakeGloveCatch(ctx!, v)),
    footstep: [0, 1, 2].map((v) => bakeFootstep(ctx!, v)),
  };

  apply();
}

function apply() {
  if (!ctx) return;
  master.gain.value = vol;
  crowdBus.gain.value = crowdVol * 1.45;
}

function playBuf(
  bufs: AudioBuffer[],
  gain: number,
  rate = 1,
  reverb = 0.45,
  pan = 0,
  delay = 0,
) {
  if (!ctx || !bufs.length) return;
  const buf = bufs[Math.floor(Math.random() * bufs.length)];
  const t = ctx.currentTime + delay;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = rate * (0.975 + Math.random() * 0.05);

  const g = ctx.createGain();
  g.gain.value = gain;

  const panner = ctx.createStereoPanner();
  panner.pan.value = Math.max(-0.85, Math.min(0.85, pan));

  src.connect(g).connect(panner);
  panner.connect(sfxDry);
  if (reverb > 0.01) {
    const revG = ctx.createGain();
    revG.gain.value = reverb;
    panner.connect(revG).connect(reverbSend);
  }
  src.start(t);
}

function burst(
  f: number,
  q: number,
  dur: number,
  gain: number,
  type: BiquadFilterType = "bandpass",
  delay = 0,
  out?: AudioNode,
  pan = 0,
) {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const s = ctx.createBufferSource();
  s.buffer = noise;
  const b = ctx.createBiquadFilter();
  b.type = type;
  b.frequency.value = f;
  b.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(gain, t + Math.min(0.006, dur * 0.2));
  g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  const p = ctx.createStereoPanner();
  p.pan.value = pan;
  s.connect(b).connect(g).connect(p).connect(out ?? sfxDry);
  s.start(t, Math.random() * 3);
  s.stop(t + dur + 0.01);
}

function tone(
  f0: number,
  f1: number,
  dur: number,
  gain: number,
  type: OscillatorType = "sine",
  delay = 0,
) {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  o.connect(g).connect(sfxDry);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function swell(peak: number, hold: number, tail: number) {
  if (!ctx) return;
  const g = crowdGain.gain;
  const t = ctx.currentTime;
  g.cancelScheduledValues(t);
  g.setValueAtTime(Math.max(0.01, g.value), t);
  g.linearRampToValueAtTime(peak, t + 0.22);
  g.setValueAtTime(peak, t + 0.22 + hold);
  g.exponentialRampToValueAtTime(0.065, t + 0.22 + hold + tail);
}

export const audio = {
  unlock() {
    init();
    if (ctx!.state === "suspended") void ctx!.resume();
  },
  volume(v: number, c: number) {
    vol = v;
    crowdVol = c;
    apply();
  },
  hush(on: boolean) {
    if (ctx) master.gain.setTargetAtTime(on ? vol * 0.22 : vol, ctx.currentTime, 0.09);
  },

  /** Authentic English willow bat contact sound */
  bat(power: number, clean: boolean, kind?: "perfect" | "good" | "ok" | "defense" | "edge") {
    if (!ctx || !bank) return;
    const mode = kind ?? (clean ? (power > 0.82 ? "perfect" : "good") : "edge");
    if (mode === "edge") {
      playBuf(bank.batEdge, 0.95, 1.0, 0.25, 0.08);
    } else if (mode === "defense") {
      playBuf(bank.batDefense, 0.72, 0.98, 0.2, 0);
    } else if (mode === "perfect") {
      playBuf(bank.batPerfect, Math.min(1.35, 0.85 + power * 0.45), 1.0, 0.78, 0);
    } else {
      playBuf(bank.batGood, Math.min(1.15, 0.65 + power * 0.42), 0.98 + power * 0.05, 0.52, 0);
    }
  },

  /** Air cut of cricket bat swinging */
  whoosh(loft = false) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const s = ctx.createBufferSource();
    s.buffer = noise;
    const b = ctx.createBiquadFilter();
    b.type = "bandpass";
    b.frequency.setValueAtTime(loft ? 420 : 320, t);
    b.frequency.exponentialRampToValueAtTime(loft ? 1150 : 760, t + 0.09);
    b.frequency.exponentialRampToValueAtTime(280, t + 0.18);
    b.Q.value = 1.2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(loft ? 0.28 : 0.19, t + 0.06);
    g.gain.exponentialRampToValueAtTime(0.0008, t + 0.19);
    s.connect(b).connect(g).connect(sfxDry);
    s.start(t, Math.random() * 2.5);
    s.stop(t + 0.21);
  },

  /** Authentic ball pitching on rolled clay turf (pace, spin, hardness responsive) */
  bounce(kph = 132, spin = false, hardness = 1) {
    if (!ctx || !bank) return;
    const g = Math.min(1.15, 0.52 + (kph / 155) * 0.5);
    const rate = 0.88 + hardness * 0.14 + (kph - 110) * 0.0015;
    playBuf(spin ? bank.pitchSpin : bank.pitchFast, g, rate, 0.28, 0);
  },

  /** Dense foam + cane batting pad impact (LBW) */
  pad() {
    if (!ctx || !bank) return;
    playBuf(bank.pad, 1.05, 1.0, 0.3, 0);
  },

  /** Wicketkeeper padded leather gloves catch */
  gloves(kph = 130) {
    if (!ctx || !bank) return;
    const g = Math.min(1.1, 0.58 + (kph / 150) * 0.45);
    playBuf(bank.gloves, g, 0.94 + (kph / 150) * 0.12, 0.34, 0);
  },

  /** Iconic bowled / run-out ash-wood stumps + bails death rattle */
  stumps() {
    if (!ctx || !bank) return;
    playBuf(bank.stumps, 1.32, 1.0, 0.85, 0);
    // Collective stadium gasp/roar behind the rattle
    swell(0.38, 0.7, 2.0);
  },

  /** Subtle spikes-on-turf bowler runup stride */
  footstep(dist = 20) {
    if (!ctx || !bank) return;
    const atten = Math.max(0.04, Math.min(0.28, 4.2 / Math.max(10, dist)));
    playBuf(bank.footstep, atten, 0.92 + Math.random() * 0.16, 0.12, 0.04);
  },

  /** Stadium cheer with stereo hand-clap applause layer */
  cheer(level: number) {
    swell(0.2 + level * 0.36, 0.9 + level * 1.4, 1.8 + level * 2.2);
    const claps = Math.floor(level * 42);
    for (let i = 0; i < claps; i++) {
      burst(
        1300 + Math.random() * 1700,
        2.4,
        0.024,
        0.055,
        "bandpass",
        0.22 + Math.random() * 2.8,
        crowdBus,
        (Math.random() - 0.5) * 1.6,
      );
    }
  },

  /** Crowd collective gasp/groan on wicket or close play-and-miss */
  groan() {
    swell(0.32, 0.45, 1.8);
    burst(420, 1.4, 0.85, 0.14, "bandpass", 0.04, crowdBus, 0);
  },

  anticipation(k: number) {
    if (ctx) crowdGain.gain.setTargetAtTime(0.065 + k * 0.085, ctx.currentTime, 0.45);
  },

  /** Multi-voice fielding team LBW appeal ("HOWZAT!") + crowd swell */
  appeal() {
    if (!ctx) return;
    [0, 0.04, 0.09].forEach((d, i) => {
      burst(520 + i * 110, 2.6, 0.48, 0.22, "bandpass", d, sfxDry, (i - 1) * 0.35);
      tone(290 + i * 48, 460 + i * 62, 0.44, 0.055, "sawtooth", d);
    });
    swell(0.34, 0.7, 1.5);
  },

  click() {
    tone(1250, 820, 0.025, 0.09, "triangle");
  },

  tick() {
    tone(1950, 1650, 0.02, 0.07, "square");
  },

  horn() {
    const n = [392, 523.25, 659.25, 523.25, 783.99];
    const at = [0, 0.15, 0.3, 0.45, 0.6];
    n.forEach((f, i) => {
      const d = i === 4 ? 0.55 : 0.14;
      tone(f, f * 0.996, d, 0.075, "sawtooth", at[i]);
      tone(f / 2, f / 2, d, 0.065, "triangle", at[i]);
    });
    burst(320, 0.7, 0.55, 0.35, "bandpass", 0.95, crowdBus);
  },

  drum() {
    [0, 0.17, 0.34, 0.43, 0.52].forEach((d) => {
      tone(125, 58, 0.13, 0.34, "sine", d);
      burst(260, 1.2, 0.05, 0.14, "bandpass", d, sfxDry);
    });
  },
};

export function speak(text: string, on: boolean) {
  if (!on || typeof speechSynthesis === "undefined") return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.rate = 1.12;
  u.pitch = 1;
  speechSynthesis.speak(u);
}
