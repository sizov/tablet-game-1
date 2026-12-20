// Screen flow: menu → countdown → play → results.
// Local rounds (1-2 players on this device) and online rounds (each player on their own device).
import { CONFIG } from './config.js';
import { settings, saveSettings } from './settings.js';
import { unlockAudio, setSoundEnabled, sounds } from './audio.js';
import { Board } from './board.js';
import { startFpsMeter } from './fps.js';
import { getBest, submitScore } from './scores.js';
import { VERSION } from './version.js';
import { initViewport, initBackGuard, setBackGuard } from './viewport.js';
import { initInstall, isInstalledApp } from './install.js';
import { initTouchDebug, setTouchDebug, resetTouchStats, reportTap } from './touchdebug.js';
import { initOnline, reportScore as reportOnlineScore, leaveOnline, hostStart, isOnlineHost, escapeHtml } from './online.js';

const $ = (sel) => document.querySelector(sel);
const menuEl = $('#menu');
const gameEl = $('#game');
const settingsEl = $('#settings');
const soundToggle = $('#sound-toggle');
const touchDebugToggle = $('#touchdebug-toggle');
const SCREENS = ['menu', 'game', 'online', 'lobby'];

let players = []; // [{ panel, board, scoreEl, timeEl, overlay, scoreboardEl }]
let playerCount = 1;
let rules = null; // { mode, shape, color, lights, durationSec } for the current round
let online = false; // current round is an online round
let myName = '';
let seed = null; // online: shared random seed so everyone gets the same lights
let onlineView = []; // latest online scores (sorted)
let endTime = 0;
let lastShownSec = -1;
let rafId = 0;
let timers = [];
let bestAtStart = 0;

// ---------- Setup ----------
initViewport();
initInstall($('#install-app'));
initBackGuard(() => showToast('Back is disabled during the game. Use ⌂ to leave.'));
startFpsMeter($('#fps-value'));
$('#app-version').textContent = VERSION;
setSoundEnabled(settings.sound);
soundToggle.checked = settings.sound;
touchDebugToggle.checked = settings.touchDebug;
initTouchDebug(settings.touchDebug);
document.addEventListener('contextmenu', (e) => e.preventDefault());
updateMenuBest();

initOnline({
  prepare() {
    unlockAudio();
    enterFullscreen();
  },
  getRules: localRules,
  describeRules,
  showScreen,
  isPlaying: () => !gameEl.classList.contains('hidden'),
  startRound: ({ rules, seed, name }) => startGame(1, { online: true, rules, seed, name }),
  updateScores: renderOnlineScores,
  exitGame,
});

menuEl.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-start]');
  if (btn) startGame(Number(btn.dataset.start));
});

gameEl.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  const action = btn.dataset.action;
  if (action === 'restart' && !online) startGame(playerCount);
  if (action === 'again') startGame(playerCount);
  if (action === 'online-again') hostStart();
  if (action === 'menu') {
    if (online) leaveOnline();
    goToMenu();
  }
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
  const label = online ? escapeHtml(myName) : playerCount === 2 ? `P${index + 1}` : '';
  panel.innerHTML = `
    <header class="hud">
      <div class="hud-left">
        <button class="hud-btn" data-action="menu" aria-label="${online ? 'Leave game' : 'Main menu'}">⌂</button>
        ${online ? '' : '<button class="hud-btn" data-action="restart" aria-label="Restart">↻</button>'}
        ${label ? `<span class="label">${label}</span>` : ''}
        <span class="best">BEST ${bestAtStart}</span>
      </div>
      <span class="score">0</span>
      <span class="time"></span>
    </header>
    ${online ? '<div class="scoreboard"></div>' : ''}
    <div class="board"></div>
    <div class="panel-overlay hidden"></div>`;

  const p = {
    panel,
    scoreEl: panel.querySelector('.score'),
    timeEl: panel.querySelector('.time'),
    overlay: panel.querySelector('.panel-overlay'),
    scoreboardEl: panel.querySelector('.scoreboard'),
  };
  const report = (score) => {
    showScore(p, score);
    if (online) reportOnlineScore(score);
  };
  p.board = new Board(panel.querySelector('.board'), {
    ...grid,
    missPenalty: CONFIG.missPenalty,
    shape: shapeOf(rules),
    colors: rules.mode !== 'bubble' && rules.color === 'random' ? CONFIG.randomColors : null,
    litCount: rules.lights,
    rng: seed != null ? seededRandom(seed) : Math.random,
    onHit: (score) => {
      if (rules.mode === 'bubble') sounds.pop();
      else sounds.hit(index);
      report(score);
    },
    onTap: reportTap,
    onMiss: (score) => {
      sounds.miss();
      report(score);
    },
  });
  return p;
}

// opts (online rounds): { online: true, rules, seed, name }
function startGame(count, opts = {}) {
  unlockAudio();
  enterFullscreen();
  resetRound();
  resetTouchStats();

  online = !!opts.online;
  rules = opts.rules || localRules();
  seed = online ? opts.seed : null;
  myName = opts.name || '';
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
  players.forEach((p) => (p.timeEl.textContent = formatTime(rules.durationSec)));
  if (online) renderOnlineScores(onlineView);

  showScreen('game');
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
  endTime = performance.now() + rules.durationSec * 1000;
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
  if (online) return endOnlineGame();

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
  revealResultButtons();
}

function endOnlineGame() {
  const myScore = players[0].board.score;
  const isRecord = submitScore(currentMode(), myScore);
  showOverlays(
    () => `
      <div class="result-title online-place">Time's up!</div>
      ${isRecord ? '<div class="result-record">New online record!</div>' : ''}
      <ol class="ranking"></ol>
      <div class="overlay-buttons" style="visibility:hidden">
        ${
          isOnlineHost()
            ? '<button class="btn primary" data-action="online-again">Play again</button>'
            : '<span class="waiting">Waiting for the host…</span>'
        }
        <button class="btn" data-action="menu">Leave</button>
      </div>`
  );
  reportOnlineScore(myScore, true); // triggers renderOnlineScores → fills the ranking
  revealResultButtons();
}

// Show result buttons after a short delay so frantic last taps don't hit them.
function revealResultButtons() {
  timers.push(
    setTimeout(() => {
      gameEl.querySelectorAll('.overlay-buttons').forEach((b) => (b.style.visibility = 'visible'));
    }, CONFIG.resultButtonsDelayMs)
  );
}

// Live scores of the other players (during play) and the ranking (on the results screen).
function renderOnlineScores(view) {
  onlineView = view;
  if (!online || !players[0]) return;
  const p = players[0];
  const top = view.length ? view[0].score : 0;

  p.scoreboardEl.innerHTML = view
    .filter((v) => !v.me)
    .map(
      (v) =>
        `<span class="chip${v.score === top && top > 0 ? ' leader' : ''}${v.left ? ' left' : ''}">${escapeHtml(
          v.name
        )} <b>${v.score}</b></span>`
    )
    .join('');

  const ranking = p.overlay.querySelector('.ranking');
  if (!ranking) return;
  const place = (v) => 1 + view.filter((o) => o.score > v.score).length;
  const medals = ['🥇', '🥈', '🥉'];
  ranking.innerHTML = view
    .map((v) => {
      const pl = place(v);
      const status = v.left ? ' (left)' : v.final ? '' : ' …';
      return `<li class="${v.me ? 'me' : ''}"><span>${medals[pl - 1] || pl + '.'} ${escapeHtml(v.name)}</span><b>${
        v.score
      }${status}</b></li>`;
    })
    .join('');

  const me = view.find((v) => v.me);
  const allDone = view.every((v) => v.final || v.left);
  const title = p.overlay.querySelector('.online-place');
  if (me && title) {
    const pl = place(me);
    const tied = view.filter((v) => v.score === me.score).length > 1;
    title.textContent = !allDone
      ? 'Waiting for scores…'
      : pl === 1
        ? tied
          ? 'Tied for 1st!'
          : 'You win!'
        : `${pl}${['st', 'nd', 'rd'][pl - 1] || 'th'} place`;
  }
}

function exitGame() {
  resetRound();
  gameEl.innerHTML = '';
  players = [];
  online = false;
  rules = null;
  onlineView = [];
}

function goToMenu() {
  exitGame();
  showScreen('menu');
}

function resetRound() {
  timers.forEach(clearTimeout);
  timers = [];
  cancelAnimationFrame(rafId);
  players.forEach((p) => p.board.stop());
}

function showScreen(name) {
  SCREENS.forEach((s) => $('#' + s).classList.toggle('hidden', s !== name));
  if (name === 'menu') updateMenuBest();
  setBackGuard(name === 'game' || name === 'lobby'); // swipe-back must not leave a game
}

let toastTimer = 0;
function showToast(text) {
  const el = $('#toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2500);
}

// ---------- Helpers ----------
// Rules from this device's settings (the host's rules are used for online rounds).
function localRules() {
  return {
    mode: settings.mode,
    shape: settings.shape,
    color: settings.color,
    lights: settings.lights,
    durationSec: CONFIG.durationSec,
  };
}

function describeRules(r) {
  const look =
    r.mode === 'bubble'
      ? 'Bubble wrap'
      : `${r.color === 'random' ? 'Colored' : 'Single-color'} ${r.shape === 'square' ? 'squares' : 'circles'}`;
  return `${look} · ${r.lights} at once · ${r.durationSec}s`;
}

// Bubble wrap mode overrides the shape (and color) settings.
function shapeOf(r) {
  return r.mode === 'bubble' ? 'bubble' : r.shape;
}

// High-score key. Online records are separate ("online high score").
function currentMode(count = playerCount, r = rules || localRules(), isOnline = online) {
  const grid = count === 2 ? CONFIG.twoPlayerGrid : CONFIG.onePlayerGrid;
  return {
    players: isOnline ? 'online' : count,
    durationSec: r.durationSec,
    ...grid,
    shape: shapeOf(r),
    lights: r.lights,
  };
}

function showScore(p, score) {
  p.scoreEl.textContent = score;
  p.scoreEl.classList.toggle('record', score > bestAtStart);
}

function updateMenuBest() {
  const r = localRules();
  const b1 = getBest(currentMode(1, r, false));
  const b2 = getBest(currentMode(2, r, false));
  const bo = getBest(currentMode(1, r, true));
  const parts = [];
  if (b1) parts.push(`1 player: ${b1}`);
  if (b2) parts.push(`2 players: ${b2}`);
  if (bo) parts.push(`online: ${bo}`);
  $('#menu-best').textContent = parts.length ? `Best — ${parts.join(' · ')}` : '';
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

// Small deterministic random generator (mulberry32): same seed → same sequence on every device.
function seededRandom(s) {
  let a = s >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function enterFullscreen() {
  const el = document.documentElement;
  if (isInstalledApp() || document.fullscreenElement || !el.requestFullscreen) return; // installed app is already fullscreen
  el.requestFullscreen({ navigationUI: 'hide' })
    .then(() => screen.orientation?.lock?.('portrait')?.catch(() => {}))
    .catch(() => {});
}
