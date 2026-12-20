// Mobile screen handling:
//  1. Real screen height. Phones change the visible height when the address bar hides, fullscreen
//     starts/ends or the keyboard closes, and often report the new size a moment late. We measure
//     it ourselves (and again shortly after each change) and expose it as the CSS var --app-height.
//  2. Back-gesture guard. A web page can't disable Android's swipe-back gesture, but it can catch
//     the "back" before it leaves the page: while a guarded screen is shown we keep one extra
//     history entry; a back swipe only removes that entry and we show a hint instead of leaving.

// ---------- 1. Screen height ----------
function measure() {
  const h = window.visualViewport ? window.visualViewport.height : window.innerHeight;
  document.documentElement.style.setProperty('--app-height', `${Math.round(h)}px`);
}

function measureSoon() {
  measure();
  // Android often reports the final size only after the transition finishes.
  [100, 300, 700].forEach((ms) => setTimeout(measure, ms));
}

export function initViewport() {
  measure();
  window.addEventListener('resize', measureSoon);
  window.visualViewport?.addEventListener('resize', measureSoon);
  window.addEventListener('orientationchange', measureSoon);
  document.addEventListener('fullscreenchange', measureSoon);
  document.addEventListener('visibilitychange', measureSoon);
}

// ---------- 2. Back-gesture guard ----------
// Two layers, both topped up on every tap (Chrome only honours them after a user gesture, and
// players tap constantly):
//  - spare history entries: each back swipe only removes one of them (up to MAX_ENTRIES in a row)
//  - CloseWatcher (Chrome 120+): Android's back gesture closes a watcher instead of navigating
const MAX_ENTRIES = 5;
const MAX_WATCHERS = 3;

let guarded = false; // a guarded screen is showing
let entries = 0; // our spare history entries currently in place
let ignorePops = 0;
let watchers = [];
let onBlockedBack = () => {};

function arm() {
  if (!guarded) return;
  if (entries < MAX_ENTRIES) {
    history.pushState({ backGuard: true }, '');
    entries++;
  }
  if ('CloseWatcher' in window && watchers.length < MAX_WATCHERS) {
    try {
      const w = new window.CloseWatcher();
      w.onclose = () => {
        watchers = watchers.filter((x) => x !== w);
        if (guarded) onBlockedBack();
      };
      watchers.push(w);
    } catch {}
  }
}

export function initBackGuard(onBlocked) {
  onBlockedBack = onBlocked;
  window.addEventListener('popstate', () => {
    if (ignorePops > 0) {
      ignorePops--;
      return;
    }
    if (entries > 0) {
      entries--;
      if (guarded) onBlockedBack();
    }
  });
  window.addEventListener('pointerup', arm, true);
  window.addEventListener('touchend', arm, true);
}

// Called on every screen change.
export function setBackGuard(on) {
  guarded = on;
  if (on) {
    arm();
    return;
  }
  // Leaving the game normally: remove our guards so "back" works as usual on the menu.
  watchers.forEach((w) => w.destroy());
  watchers = [];
  if (entries > 0) {
    ignorePops = 1;
    history.go(-entries);
    entries = 0;
  }
}
