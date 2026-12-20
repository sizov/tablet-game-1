// High scores, stored on this device (localStorage).
// Keyed by game mode (players, duration, grid), so changing the rules later
// doesn't compare scores from different games.
const PREFIX = 'reaction-lights-best:';

function key({ players, durationSec, cols, rows, shape, lights }) {
  // Squares are easier to hit, so they keep separate records. (Circles keep the original key.)
  const shapePart = shape && shape !== 'circle' ? `:${shape}` : '';
  // More lights at once = easier, so separate records too. (1 light keeps the original key.)
  const lightsPart = lights && lights !== 1 ? `:${lights}lights` : '';
  return `${PREFIX}${players}p:${durationSec}s:${cols}x${rows}${shapePart}${lightsPart}`;
}

export function getBest(mode) {
  return Number(localStorage.getItem(key(mode))) || 0;
}

// Saves the score if it beats the record. Returns true if it's a new record.
export function submitScore(mode, score) {
  if (score > getBest(mode)) {
    localStorage.setItem(key(mode), String(score));
    return true;
  }
  return false;
}
