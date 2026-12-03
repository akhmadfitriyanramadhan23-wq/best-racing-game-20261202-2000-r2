// Neon Monsoon Grand Prix — WebAudio synth: engine hum, nitro whoosh, lap beep,
// rain noise. No audio files; everything synthesized. Silent until the player
// presses a key (browser autoplay policy); staged screenshots never start audio.

let ctx = null;
let engineOsc = null;
let engineGain = null;
let rainSrc = null;

export function ensureAudio() {
  if (ctx) return true;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    ctx = new AC();
    engineOsc = ctx.createOscillator();
    engineOsc.type = 'sawtooth';
    engineOsc.frequency.value = 60;
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.value = 900;
    engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    engineOsc.connect(filt).connect(engineGain).connect(ctx.destination);
    engineOsc.start();
    return true;
  } catch {
    return false;
  }
}

/** Engine pitch follows speed (0..1) and nitro. */
export function engine(speed01, nitroOn) {
  if (!ctx || !engineOsc || !engineGain) return;
  const f = 55 + speed01 * 165 + (nitroOn ? 45 : 0);
  engineOsc.frequency.setTargetAtTime(f, ctx.currentTime, 0.08);
  engineGain.gain.setTargetAtTime(0.02 + speed01 * 0.05 + (nitroOn ? 0.03 : 0), ctx.currentTime, 0.1);
}

/** Short beep (lap / countdown / UI). */
export function beep(freq = 880, dur = 0.12, vol = 0.12) {
  if (!ctx) return;
  try {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'square';
    o.frequency.value = freq;
    g.gain.value = vol;
    o.connect(g).connect(ctx.destination);
    o.start();
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    o.stop(ctx.currentTime + dur + 0.02);
  } catch { /* audio is best-effort */ }
}

/** Looping rain noise; call with 0 to stop. */
export function rain(level) {
  if (!ctx) return;
  try {
    if (level <= 0) {
      if (rainSrc) { try { rainSrc.stop(); } catch { /* noop */ } rainSrc = null; }
      return;
    }
    if (!rainSrc) {
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      rainSrc = ctx.createBufferSource();
      rainSrc.buffer = buf;
      rainSrc.loop = true;
      const filt = ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.frequency.value = 1400;
      const g = ctx.createGain();
      g.gain.value = 0.05 * level;
      rainSrc.connect(filt).connect(g).connect(ctx.destination);
      rainSrc.start();
    }
  } catch { /* audio is best-effort */ }
}
