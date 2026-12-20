// Screen flow: menu → countdown → play → results.
import { CONFIG } from './config.js';
import { settings, saveSettings } from './settings.js';
import { unlockAudio, setSoundEnabled, sounds } from './audio.js';
import { Board } from './board.js';
import { startFpsMeter } from './fps.js';

const $ = (sel) => document.querySelector(sel);
const menuEl = $('#menu');
const gameEl = $('#game');
const settingsEl = $('#settings');
const soundToggle = $('#sound-toggle');

let players = []; // [{ panel, board, scoreEl, timeEl, overlay }]
let playerCount = 1;
let endTime = 0;
let lastShownSec = -1;
let rafId = 0;
let timers = [];

// ---------- Setup ----------
startFpsMeter($('#fps'));
setSoundEnabled(settings.sound);
soundToggle.checked = settings.sound;
document.addEventListener('contextmenu', (e) => e.preventDefault());

menuEl.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-start]');
  if (btn) startGame(Number(btn.dataset.start));
});

gameEl.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  if (btn.dataset.action === 'again') startGame(playerCount);
  if (btn.dataset.action === 'menu') goToMenu();
});

// ---------- Settings popup ----------
$('#open-settings').addEventListener('click', () => settingsEl.classList.remove('hidden'));
$('#close-settings').addEventListener('click', () => settingsEl.classList.add('hidden'));
settingsEl.addEventListener('click', (e) => {
  if (e.target === settingsEl) settingsEl.classList.add('hidden'); // tap outside closes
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
      <span class="label">${playerCount === 1 ? 'SCORE' : 'P' + (index + 1)}</span>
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
    onHit: (score) => {
      sounds.hit(index);
      p.scoreEl.textContent = score;
    },
    onMiss: (score) => {
      sounds.miss();
      p.scoreEl.textContent = score;
    },
  });
  return p;
}

function startGame(count) {
  unlockAudio();
  enterFullscreen();
  resetRound();

  playerCount = count;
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

function loop(now) {
  const remaining = Math.max(0, (endTime - now) / 1000);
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
  menuEl.classList.remove('hidden');
}

function resetRound() {
  timers.forEach(clearTimeout);
  timers = [];
  cancelAnimationFrame(rafId);
  players.forEach((p) => p.board.stop());
}

// ---------- Helpers ----------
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
