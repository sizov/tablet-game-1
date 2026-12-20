// Debug overlay: frames per second, updated twice a second.
export function startFpsMeter(el) {
  let frames = 0;
  let last = performance.now();
  function frame(now) {
    frames++;
    if (now - last >= 500) {
      el.textContent = `${Math.round((frames * 1000) / (now - last))} fps`;
      frames = 0;
      last = now;
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
