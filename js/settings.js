// Persistent user settings (saved in the browser's localStorage).
const KEY = 'reaction-lights-settings';
const DEFAULTS = {
  sound: true,
  mode: 'lights', // 'lights' | 'bubble' (bubble wrap: overrides shape and color)
  shape: 'square', // 'circle' | 'square'
  color: 'random', // 'single' (player color) | 'random'
  lights: 2, // how many lights are on at the same time (1-4)
  touchDebug: false, // show touch markers + counters
  name: '', // player name for online games
};

function load() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || {};
  } catch {
    return {};
  }
}

export const settings = { ...DEFAULTS, ...load() };

export function saveSettings() {
  localStorage.setItem(KEY, JSON.stringify(settings));
}
