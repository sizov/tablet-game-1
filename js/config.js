// Tunable game parameters. Change these to adjust the mechanics.
export const CONFIG = {
  durationSec: 60,
  countdownSec: 3,
  onePlayerGrid: { cols: 4, rows: 6 },
  twoPlayerGrid: { cols: 6, rows: 4 }, // each half of the portrait screen is wide, so 6 x 4
  missPenalty: 1,
  resultButtonsDelayMs: 1200, // avoid accidental "Play again" taps right at the end
};
