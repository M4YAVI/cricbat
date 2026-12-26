/* Every sound is synthesised, so the game ships as one file. */
let ctx: AudioContext | null = null;
let master: GainNode, crowdBus: GainNode, crowdGain: GainNode;
let noise: AudioBuffer;
let vol = 0.8, crowdVol = 0.7;

function init() {
  if (ctx) return;
  ctx = new AudioContext();
  master = ctx.createGain();
  const comp = ctx.createDynamicsCompressor();
  master.connect(comp).connect(ctx.destination);
  noise = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  crowdBus = ctx.createGain();
  crowdBus.connect(master);
  crowdGain = ctx.createGain();
  crowdGain.gain.value = 0.05;
  crowdGain.connect(crowdBus);
  // crowd bed: several detuned noise bands with slow wobble, close to a murmur
  [[320, 0.8, 0.13], [620, 1.2, 0.21], [1050, 1.6, 0.31], [1900, 1.2, 0.17]].forEach(([f, q, w], i) => {
    const s = ctx!.createBufferSource();
    s.buffer = noise;
    s.loop = true;
    s.playbackRate.value = 0.8 + i * 0.13;
    const b = ctx!.createBiquadFilter();
    b.type = "bandpass";
    b.frequency.value = f;
    b.Q.value = q;
    const g = ctx!.createGain();
    g.gain.value = [1, 0.9, 0.5, 0.2][i];
    const lfo = ctx!.createOscillator();
    lfo.frequency.value = w;
    const lg = ctx!.createGain();
    lg.gain.value = 0.25;
    lfo.connect(lg).connect(g.gain);
    lfo.start();
    s.connect(b).connect(g).connect(crowdGain);
    s.start(0, i);
  });
  apply();
}
function apply() {
  if (!ctx) return;
  master.gain.value = vol;
  crowdBus.gain.value = crowdVol * 1.4;
}
function burst(f: number, q: number, dur: number, gain: number, type: BiquadFilterType = "bandpass", delay = 0, out?: AudioNode) {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const s = ctx.createBufferSource();
  s.buffer = noise;
  const b = ctx.createBiquadFilter();
  b.type = type;
  b.frequency.value = f;
  b.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  s.connect(b).connect(g).connect(out ?? master);
  s.start(t, Math.random() * 3);
  s.stop(t + dur);
}
function tone(f0: number, f1: number, dur: number, gain: number, type: OscillatorType = "sine", delay = 0) {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.02);
}
function swell(peak: number, hold: number, tail: number) {
  if (!ctx) return;
  const g = crowdGain.gain, t = ctx.currentTime;
  g.cancelScheduledValues(t);
  g.setValueAtTime(g.value, t);
  g.linearRampToValueAtTime(peak, t + 0.25);
  g.setValueAtTime(peak, t + 0.25 + hold);
  g.exponentialRampToValueAtTime(0.05, t + 0.25 + hold + tail);
}

export const audio = {
  unlock() { init(); if (ctx!.state === "suspended") void ctx!.resume(); },
  volume(v: number, c: number) { vol = v; crowdVol = c; apply(); },
  hush(on: boolean) { if (ctx) master.gain.setTargetAtTime(on ? vol * 0.25 : vol, ctx.currentTime, 0.1); },
  bat(power: number, clean: boolean) {
    if (clean) {
      burst(1500, 1.4, 0.07, 1.5 * power + 0.3);
      burst(3800, 0.8, 0.025, 0.9 * power);
      tone(420, 190, 0.11, 0.8 * power, "triangle");
      tone(150, 70, 0.14, 0.6 * power);
    } else {
      burst(2600, 3, 0.04, 0.6);
      tone(700, 420, 0.05, 0.25, "triangle");
    }
  },
  whoosh() { burst(700, 0.7, 0.2, 0.22, "bandpass"); },
  bounce() { tone(110, 55, 0.08, 0.3); burst(500, 1, 0.05, 0.15); },
  pad() { tone(170, 80, 0.12, 0.7); burst(380, 1, 0.09, 0.6); },
  gloves() { burst(900, 1, 0.07, 0.5); tone(190, 90, 0.07, 0.3); },
  stumps() {
    [0, 0.035, 0.09, 0.15].forEach((d, i) => { tone(900 - i * 130, 500, 0.09, 0.5, "triangle", d); burst(2300, 3, 0.05, 0.7, "bandpass", d); });
  },
  cheer(level: number) { swell(0.18 + level * 0.32, 0.8 + level * 1.4, 1.6 + level * 2); for (let i = 0; i < level * 34; i++) burst(1400 + Math.random() * 1400, 2, 0.03, 0.05, "bandpass", 0.3 + Math.random() * 2.6, crowdBus); },
  groan() { swell(0.26, 0.4, 1.6); tone(260, 150, 0.9, 0.05, "sawtooth"); },
  anticipation(k: number) { if (ctx) crowdGain.gain.setTargetAtTime(0.05 + k * 0.09, ctx.currentTime, 0.5); },
  appeal() { [0, 0.05, 0.1].forEach((d, i) => tone(300 + i * 60, 480 + i * 70, 0.5, 0.07, "sawtooth", d)); swell(0.3, 0.6, 1.4); },
  click() { tone(1400, 900, 0.03, 0.12, "triangle"); },
  tick() { tone(2100, 1800, 0.02, 0.08, "square"); },
  horn() {
    // original stadium brass call: rising fourths then a crowd stab
    const n = [392, 523, 659, 523, 784];
    const at = [0, 0.16, 0.32, 0.48, 0.64];
    n.forEach((f, i) => { const d = i === 4 ? 0.55 : 0.15; tone(f, f * 0.995, d, 0.09, "sawtooth", at[i]); tone(f / 2, f / 2, d, 0.08, "square", at[i]); });
    burst(300, 0.6, 0.6, 0.4, "bandpass", 1.05);
  },
  drum() { [0, 0.18, 0.36, 0.45, 0.54].forEach((d) => { tone(130, 60, 0.13, 0.35, "sine", d); }); },
};

export function speak(text: string, on: boolean) {
  if (!on || typeof speechSynthesis === "undefined") return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.rate = 1.12;
  u.pitch = 1;
  speechSynthesis.speak(u);
}
