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

export const sounds = {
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
