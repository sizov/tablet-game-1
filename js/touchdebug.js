// Touch debug overlay: shows every touch on screen and what the game did with it.
//
// Counters (top-left, under FPS):
//   touch   – finger-downs the browser received (raw touchstart events)
//   ptr     – pointerdown events (what the game listens to). Should equal "touch".
//   cancel  – touches the browser cancelled (gesture/palm handling). Should be 0.
//   max     – most fingers on screen at the same time
//   hit / miss            – taps the game scored
//   gap / out / idle      – taps the game ignored: between lights / outside a circle / not playing
//   bounce                – ignored 2nd touch on the light just hit (finger bounce)
//
// Markers: a ring at every touch, colored by result (green hit, red miss, yellow ignored,
// blue bounce, magenta cancelled). A touch you made that has NO ring never reached the browser
// (the tablet itself dropped it, e.g. palm rejection).

const COLORS = {
  hit: '#3dff6e',
  miss: '#ff3b3b',
  gap: '#ffe600',
  out: '#ffe600',
  idle: '#888888',
  cancel: '#ff3df2',
  bounce: '#3db8ff',
};

let enabled = false;
let layer, statsEl;
const down = new Set();
let stats;

function resetStats() {
  stats = { touch: 0, ptr: 0, cancel: 0, max: 0, hit: 0, miss: 0, gap: 0, out: 0, idle: 0, bounce: 0 };
  render();
}

export function initTouchDebug(on) {
  layer = document.createElement('div');
  layer.id = 'touch-debug-layer';
  statsEl = document.createElement('div');
  statsEl.id = 'touch-debug-stats';
  document.body.append(layer, statsEl);

  const opts = { capture: true, passive: true };
  window.addEventListener('touchstart', (e) => {
    if (!enabled) return;
    stats.touch += e.changedTouches.length;
    render();
  }, opts);
  window.addEventListener('pointerdown', (e) => {
    if (!enabled || e.pointerType !== 'touch') return;
    stats.ptr++;
    down.add(e.pointerId);
    stats.max = Math.max(stats.max, down.size);
    render();
  }, opts);
  const up = (e) => down.delete(e.pointerId);
  window.addEventListener('pointerup', up, opts);
  window.addEventListener('pointercancel', (e) => {
    up(e);
    if (!enabled) return;
    stats.cancel++;
    mark(e.clientX, e.clientY, 'cancel');
    render();
  }, opts);

  resetStats();
  setTouchDebug(on);
}

export function setTouchDebug(on) {
  enabled = on;
  layer.classList.toggle('hidden', !on);
  statsEl.classList.toggle('hidden', !on);
}

export function resetTouchStats() {
  down.clear();
  resetStats();
}

// Called by the board for every touch it handles. result: hit | miss | gap | out | idle
export function reportTap(e, result) {
  if (!enabled) return;
  stats[result]++;
  mark(e.clientX, e.clientY, result);
  render();
}

function mark(x, y, result) {
  const m = document.createElement('div');
  m.className = 'touch-mark';
  m.style.left = `${x}px`;
  m.style.top = `${y}px`;
  m.style.borderColor = COLORS[result];
  layer.appendChild(m);
  m.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 1500, easing: 'ease-in' }).onfinish = () => m.remove();
}

function render() {
  if (!statsEl || !enabled) return;
  const s = stats;
  statsEl.textContent =
    `touch ${s.touch} · ptr ${s.ptr} · cancel ${s.cancel} · max ${s.max}\n` +
    `hit ${s.hit} · miss ${s.miss} · gap ${s.gap} · out ${s.out} · idle ${s.idle} · bounce ${s.bounce}`;
}
