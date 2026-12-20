// Sound effects synthesized with the Web Audio API.
// No audio files to load or decode, so playback starts with minimal delay.

let ctx = null;
let enabled = true;

// Must be called from a user gesture (e.g. tapping "Start") — browsers block audio until then.
export function unlockAudio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC({ latencyHint: 'interactive' });
  }
  if (ctx.state === 'suspended') ctx.resume();
}

export function setSoundEnabled(on) {
  enabled = on;
}

function tone(freq, durSec, { type = 'sine', gain = 0.25, slideTo = null } = {}) {
  if (!enabled || !ctx) return;
  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + durSec);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + durSec);
  osc.connect(g).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + durSec + 0.02);
}

// Bubble-wrap pop: a very short burst of filtered noise (the "crack") + a tiny low thump.
// Randomized a little each time so consecutive pops don't sound identical.
let noiseBuffer = null;
function getNoise() {
  if (!noiseBuffer) {
    const len = Math.floor(ctx.sampleRate * 0.25);
    noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  }
  return noiseBuffer;
}

function pop() {
  if (!enabled || !ctx) return;
  const t = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = getNoise();
  src.playbackRate.value = 0.8 + Math.random() * 0.5;

  const band = ctx.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = 1600 + Math.random() * 2000;
  band.Q.value = 0.8;

  const g = ctx.createGain();
  const decay = 0.035 + Math.random() * 0.03;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(1.0, t + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, t + decay);

  src.connect(band).connect(g).connect(ctx.destination);
  src.start(t, Math.random() * 0.15);
  src.stop(t + decay + 0.02);

  tone(160 + Math.random() * 80, 0.035, { type: 'sine', gain: 0.35, slideTo: 70 });
}

export const sounds = {
  pop,
  hit: (player = 0) =>
    player === 0
      ? tone(1046, 0.09, { type: 'triangle', gain: 0.35, slideTo: 1568 })
      : tone(784, 0.09, { type: 'triangle', gain: 0.35, slideTo: 1175 }),
  miss: () => tone(200, 0.16, { type: 'sawtooth', gain: 0.12, slideTo: 90 }),
  tick: () => tone(660, 0.12, { type: 'sine', gain: 0.3 }),
  go: () => tone(1320, 0.3, { type: 'sine', gain: 0.35 }),
  end: () => {
    tone(880, 0.25, { type: 'square', gain: 0.12 });
    setTimeout(() => tone(587, 0.4, { type: 'square', gain: 0.12 }), 220);
  },
};
