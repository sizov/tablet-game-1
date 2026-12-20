// Screen flow: menu → countdown → play → results.
import { CONFIG } from './config.js';
import { settings, saveSettings } from './settings.js';
import { unlockAudio, setSoundEnabled, sounds } from './audio.js';
import { Board } from './board.js';
import { startFpsMeter } from './fps.js';
import { getBest, submitScore } from './scores.js';
import { initTouchDebug, setTouchDebug, resetTouchStats, reportTap } from './touchdebug.js';

const $ = (sel) => document.querySelector(sel);
const menuEl = $('#menu');
const gameEl = $('#game');
const settingsEl = $('#settings');
const soundToggle = $('#sound-toggle');
const touchDebugToggle = $('#touchdebug-toggle');

let players = []; // [{ panel, board, scoreEl, timeEl, overlay }]
let playerCount = 1;
let endTime = 0;
let lastShownSec = -1;
let rafId = 0;
let timers = [];
let bestAtStart = 0;

// ---------- Setup ----------
startFpsMeter($('#fps'));
setSoundEnabled(settings.sound);
soundToggle.checked = settings.sound;
touchDebugToggle.checked = settings.touchDebug;
initTouchDebug(settings.touchDebug);
document.addEventListener('contextmenu', (e) => e.preventDefault());
updateMenuBest();

menuEl.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-start]');
  if (btn) startGame(Number(btn.dataset.start));
});

gameEl.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  if (btn.dataset.action === 'again' || btn.dataset.action === 'restart') startGame(playerCount);
  if (btn.dataset.action === 'menu') goToMenu();
});

// ---------- Settings popup ----------
$('#open-settings').addEventListener('click', () => settingsEl.classList.remove('hidden'));
$('#close-settings').addEventListener('click', () => settingsEl.classList.add('hidden'));
settingsEl.addEventListener('click', (e) => {
  if (e.target === settingsEl) settingsEl.classList.add('hidden'); // tap outside closes
});
// Segmented choices (mode, shape, color, lights): <div class="segmented" data-setting="key"><button data-value>
function refreshSegmented() {
  settingsEl.classList.toggle('bubble-mode', settings.mode === 'bubble');
  settingsEl.querySelectorAll('.segmented').forEach((group) => {
    group.querySelectorAll('button').forEach((b) =>
      b.classList.toggle('active', String(settings[group.dataset.setting]) === b.dataset.value)
    );
  });
}
refreshSegmented();
settingsEl.addEventListener('click', (e) => {
  const btn = e.target.closest('.segmented button');
  if (!btn) return;
  const value = btn.dataset.value;
  settings[btn.closest('.segmented').dataset.setting] = /^\d+$/.test(value) ? Number(value) : value;
  saveSettings();
  refreshSegmented();
  updateMenuBest(); // records depend on mode, shape and number of lights
});
touchDebugToggle.addEventListener('change', () => {
  settings.touchDebug = touchDebugToggle.checked;
  saveSettings();
  setTouchDebug(settings.touchDebug);
});
soundToggle.addEventListener('change', () => {
  settings.sound = soundToggle.checked;
  saveSettings();
  setSoundEnabled(settings.sound);
  if (settings.sound) {
    unlockAudio();
    sounds.tick(); // audible confirmation
  }
});

// ---------- Game flow ----------
function buildPanel(index, grid, flipped) {
  const panel = document.createElement('section');
  panel.className = 'panel' + (flipped ? ' flipped' : '');
  panel.dataset.player = index;
  panel.innerHTML = `
    <header class="hud">
      <div class="hud-left">
        <button class="hud-btn" data-action="menu" aria-label="Main menu">⌂</button>
        <button class="hud-btn" data-action="restart" aria-label="Restart">↻</button>
        ${playerCount === 2 ? `<span class="label">P${index + 1}</span>` : ''}
        <span class="best">BEST ${bestAtStart}</span>
      </div>
      <span class="score">0</span>
      <span class="time"></span>
    </header>
    <div class="board"></div>
    <div class="panel-overlay hidden"></div>`;

  const p = {
    panel,
    scoreEl: panel.querySelector('.score'),
    timeEl: panel.querySelector('.time'),
    overlay: panel.querySelector('.panel-overlay'),
  };
  p.board = new Board(panel.querySelector('.board'), {
    ...grid,
    missPenalty: CONFIG.missPenalty,
    shape: currentShape(),
    colors: settings.mode !== 'bubble' && settings.color === 'random' ? CONFIG.randomColors : null,
    litCount: settings.lights,
    onHit: (score) => {
      if (settings.mode === 'bubble') sounds.pop();
      else sounds.hit(index);
      showScore(p, score);
    },
    onTap: reportTap,
    onMiss: (score) => {
      sounds.miss();
      showScore(p, score);
    },
  });
  return p;
}

function startGame(count) {
  unlockAudio();
  enterFullscreen();
  resetRound();
  resetTouchStats();

  playerCount = count;
  bestAtStart = getBest(currentMode());
  gameEl.innerHTML = '';
  if (count === 1) {
    players = [buildPanel(0, CONFIG.onePlayerGrid, false)];
    gameEl.append(players[0].panel);
  } else {
    // P2 sits at the top, facing the opposite way.
    players = [buildPanel(0, CONFIG.twoPlayerGrid, false), buildPanel(1, CONFIG.twoPlayerGrid, true)];
    gameEl.append(players[1].panel, players[0].panel);
  }
  players.forEach((p) => (p.timeEl.textContent = formatTime(CONFIG.durationSec)));

  menuEl.classList.add('hidden');
  gameEl.classList.remove('hidden');
  runCountdown();
}

function runCountdown() {
  let n = CONFIG.countdownSec;
  const step = () => {
    if (n > 0) {
      showOverlays(() => `<div class="big">${n}</div>`);
      sounds.tick();
      n--;
      timers.push(setTimeout(step, 1000));
    } else {
      hideOverlays();
      sounds.go();
      beginPlay();
    }
  };
  step();
}

function beginPlay() {
  endTime = performance.now() + CONFIG.durationSec * 1000;
  lastShownSec = -1;
  players.forEach((p) => p.board.start());
  rafId = requestAnimationFrame(loop);
}

function loop() {
  // performance.now(), not the rAF timestamp: the rAF timestamp is the frame start and can be
  // slightly earlier than when endTime was set, which would briefly show 31s.
  const remaining = Math.max(0, (endTime - performance.now()) / 1000);
  const sec = Math.ceil(remaining);
  if (sec !== lastShownSec) {
    lastShownSec = sec;
    const text = formatTime(sec);
    players.forEach((p) => (p.timeEl.textContent = text));
  }
  if (remaining <= 0) {
    endGame();
  } else {
    rafId = requestAnimationFrame(loop);
  }
}

function endGame() {
  players.forEach((p) => p.board.stop());
  sounds.end();

  const scores = players.map((p) => p.board.score);
  const top = Math.max(...scores);
  const isRecord = submitScore(currentMode(), top);
  showOverlays((p, i) => {
    let title, detail;
    if (playerCount === 1) {
      title = "Time's up!";
      detail = `Score: ${scores[0]}`;
    } else {
      const mine = scores[i];
      const theirs = scores[1 - i];
      title = mine > theirs ? 'You win!' : mine < theirs ? 'You lose' : 'Draw';
      detail = `You: ${mine} &nbsp;·&nbsp; Opponent: ${theirs}`;
    }
    return `
      <div class="result-title">${title}</div>
      <div class="result-score">${detail}</div>
      ${isRecord && scores[i] === top ? '<div class="result-record">New record!</div>' : ''}
      <div class="overlay-buttons" style="visibility:hidden">
        <button class="btn primary" data-action="again">Play again</button>
        <button class="btn" data-action="menu">Menu</button>
      </div>`;
  });

  // Show buttons after a short delay so frantic last taps don't hit them.
  timers.push(
    setTimeout(() => {
      gameEl.querySelectorAll('.overlay-buttons').forEach((b) => (b.style.visibility = 'visible'));
    }, CONFIG.resultButtonsDelayMs)
  );
}

function goToMenu() {
  resetRound();
  gameEl.classList.add('hidden');
  gameEl.innerHTML = '';
  players = [];
  updateMenuBest();
  menuEl.classList.remove('hidden');
}

function resetRound() {
  timers.forEach(clearTimeout);
  timers = [];
  cancelAnimationFrame(rafId);
  players.forEach((p) => p.board.stop());
}

// ---------- Helpers ----------
function currentMode(count = playerCount) {
  const grid = count === 1 ? CONFIG.onePlayerGrid : CONFIG.twoPlayerGrid;
  return { players: count, durationSec: CONFIG.durationSec, ...grid, shape: currentShape(), lights: settings.lights };
}

// Bubble wrap mode overrides the shape (and color) settings.
function currentShape() {
  return settings.mode === 'bubble' ? 'bubble' : settings.shape;
}

function showScore(p, score) {
  p.scoreEl.textContent = score;
  p.scoreEl.classList.toggle('record', score > bestAtStart);
}

function updateMenuBest() {
  const b1 = getBest(currentMode(1));
  const b2 = getBest(currentMode(2));
  $('#menu-best').textContent = b1 || b2 ? `Best — 1 player: ${b1} · 2 players: ${b2}` : '';
}

function showOverlays(render) {
  players.forEach((p, i) => {
    p.overlay.innerHTML = render(p, i);
    p.overlay.classList.remove('hidden');
  });
}

function hideOverlays() {
  players.forEach((p) => p.overlay.classList.add('hidden'));
}

function formatTime(sec) {
  return `${sec}s`;
}

function enterFullscreen() {
  const el = document.documentElement;
  if (document.fullscreenElement || !el.requestFullscreen) return;
  el.requestFullscreen({ navigationUI: 'hide' })
    .then(() => screen.orientation?.lock?.('portrait')?.catch(() => {}))
    .catch(() => {});
}
