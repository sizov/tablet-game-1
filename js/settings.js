// Persistent user settings (saved in the browser's localStorage).
const KEY = 'reaction-lights-settings';
const DEFAULTS = { sound: true };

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
