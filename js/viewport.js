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
let guarded = false; // a guarded screen is showing
let armed = false; // our extra history entry is in place
let ignoreNextPop = false;
let onBlockedBack = () => {};

function arm() {
  if (!guarded || armed) return;
  history.pushState({ backGuard: true }, '');
  armed = true;
}

export function initBackGuard(onBlocked) {
  onBlockedBack = onBlocked;
  window.addEventListener('popstate', () => {
    if (ignoreNextPop) {
      ignoreNextPop = false;
      return;
    }
    if (armed) {
      armed = false;
      if (guarded) onBlockedBack();
    }
  });
  // Re-arm on the next tap. Chrome only honours history entries added after a user gesture,
  // and players tap constantly, so the guard is back in place almost immediately.
  window.addEventListener('pointerup', arm, true);
  window.addEventListener('touchend', arm, true);
}

// Called on every screen change.
export function setBackGuard(on) {
  guarded = on;
  if (on) {
    arm();
  } else if (armed) {
    // Leaving the game normally: remove our extra entry so "back" works as usual on the menu.
    armed = false;
    ignoreNextPop = true;
    history.back();
  }
}
