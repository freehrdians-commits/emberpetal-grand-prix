// Emberpetal Grand Prix — synthesised WebAudio, no audio files.
// A little engine hum that follows the player's speed, countdown beeps,
// pickup chimes, boost whooshes, bumps and a finish fanfare. Everything
// is oscillators and filtered noise created on the first user gesture.

let ctx = null;
let engine = null;
let engineGain = null;
let muted = false;

export function initAudio() {
  if (ctx) {
    if (ctx.state === "suspended") ctx.resume();
    return;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  engine = ctx.createOscillator();
  engine.type = "sawtooth";
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 620;
  engineGain = ctx.createGain();
  engineGain.gain.value = 0;
  engine.connect(filter).connect(engineGain).connect(ctx.destination);
  engine.start();
}

export function setMuted(m) {
  muted = m;
  if (engineGain && ctx) engineGain.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
}
export function isMuted() { return muted; }

// speedRatio 0..1.4, racing whether the engine should be audible at all.
export function engineSound(speedRatio, racing, boosting) {
  if (!ctx || muted) return;
  const t = ctx.currentTime;
  const target = racing ? 0.028 + Math.min(0.05, speedRatio * 0.045) : 0;
  engineGain.gain.setTargetAtTime(target, t, 0.09);
  engine.frequency.setTargetAtTime(52 + speedRatio * 118 + (boosting ? 26 : 0), t, 0.07);
}

function tone(freq, dur, type = "sine", vol = 0.16, when = 0, slideTo = null) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + when;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  gain.gain.setValueAtTime(vol, t0);
  gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

function noise(dur, vol = 0.2, freq = 900, when = 0) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + when;
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.value = freq;
  const gain = ctx.createGain();
  gain.gain.value = vol;
  src.connect(filter).connect(gain).connect(ctx.destination);
  src.start(t0);
}

export function playEvent(ev) {
  if (!ctx || muted) return;
  switch (ev.type) {
    case "beep": tone(440, 0.16, "square", 0.12); break;
    case "go": tone(880, 0.42, "square", 0.16); tone(1320, 0.42, "sine", 0.1, 0.02); break;
    case "pickup":
      tone(784, 0.12, "sine", 0.16);
      tone(1046, 0.12, "sine", 0.16, 0.09);
      tone(1568, 0.2, "sine", 0.14, 0.18);
      break;
    case "boost": noise(0.7, 0.22, 1400); tone(220, 0.6, "sawtooth", 0.07, 0, 660); break;
    case "miniturbo": noise(0.4, 0.16, 1800); tone(520, 0.3, "triangle", 0.12, 0, 980); break;
    case "shield": tone(523, 0.3, "triangle", 0.14); tone(784, 0.36, "triangle", 0.12, 0.1); break;
    case "shieldblock": tone(392, 0.18, "triangle", 0.16); noise(0.15, 0.1, 700); break;
    case "drop": tone(330, 0.16, "sine", 0.12, 0, 196); break;
    case "spin": tone(660, 0.7, "square", 0.1, 0, 110); noise(0.5, 0.14, 500); break;
    case "bump": noise(0.12, 0.18, 300); tone(98, 0.14, "sine", 0.18); break;
    case "barrier": noise(0.1, 0.12, 420); break;
    case "lap": tone(659, 0.14, "triangle", 0.15); tone(988, 0.22, "triangle", 0.15, 0.12); break;
    case "finish":
      [523, 659, 784].forEach((f, i) => tone(f, 0.3, "triangle", 0.16, i * 0.16));
      break;
    case "win":
      [523, 659, 784, 1046, 784, 1046, 1318].forEach((f, i) =>
        tone(f, 0.34, "triangle", 0.17, i * 0.17));
      noise(1.2, 0.05, 3200, 0.2);
      break;
  }
}
