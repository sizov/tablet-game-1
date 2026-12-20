// Tunable game parameters. Change these to adjust the mechanics.
export const CONFIG = {
  durationSec: 60,
  countdownSec: 3,
  onePlayerGrid: { cols: 4, rows: 6 },
  twoPlayerGrid: { cols: 6, rows: 4 }, // each half of the portrait screen is wide, so 6 x 4
  missPenalty: 1,
  // Colors used when "Light color: Random" is selected.
  randomColors: ['#19e3ff', '#ff9f1a', '#ff3df2', '#4dff6a', '#ffe600', '#ff4d4d', '#8a7dff'],
  resultButtonsDelayMs: 1200, // avoid accidental "Play again" taps right at the end
};
