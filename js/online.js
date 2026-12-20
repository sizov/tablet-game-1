// Online multiplayer: room logic + the "Play online" and lobby screens.
//
// The host is the authority: it keeps the player list and everyone's scores, and relays them.
// Each player plays on their own device; only these small messages travel:
//   guest → host : hello {name} · score {score, final}
//   host → guest : lobby {players, rules, code} · start {rules, seed, players}
//                  scores {scores} · full · busy · closed
import { hostRoom, joinRoom, normalizeCode, networkCheck, describeNetworkCheck } from './net.js';
import { settings, saveSettings } from './settings.js';

const MAX_PLAYERS = 6;
const BROADCAST_MS = 100; // host sends score updates at most 10x per second

const $ = (sel) => document.querySelector(sel);
const nameInput = $('#online-name');
const codeInput = $('#join-code');
const statusEl = $('#online-status');

let hooks; // provided by main.js
let role = null; // 'host' | 'guest' | null
let room = null; // network handle from net.js
let code = '';
let myId = null;
let players = []; // [{ id, name }]
let scores = {}; // id -> { score, final, left }
let rules = null;
let playing = false; // host: a round is in progress (no joining)
let broadcastTimer = 0;
let busy = false; // creating/joining in progress
let attempts = new Map(); // host diagnostics: guest id -> 'connecting' | 'failed'

export function initOnline(h) {
  hooks = h;
  nameInput.value = settings.name || '';
  nameInput.addEventListener('input', () => {
    settings.name = nameInput.value.trim().slice(0, 12);
    saveSettings();
  });
  codeInput.addEventListener('input', () => (codeInput.value = normalizeCode(codeInput.value)));

  $('#open-online').addEventListener('click', () => {
    setStatus('');
    hooks.showScreen('online');
  });
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-online]');
    if (!btn) return;
    const action = btn.dataset.online;
    if (action === 'back') hooks.showScreen('menu');
    if (action === 'create') create();
    if (action === 'join') join();
    if (action === 'start') hostStart();
    if (action === 'leave') {
      leaveOnline();
      hooks.showScreen('online');
    }
  });
}

export function isOnlineHost() {
  return role === 'host';
}

function myName() {
  return settings.name || (role === 'host' ? 'Host' : 'Player');
}

function setStatus(text, isError = false) {
  statusEl.textContent = text;
  statusEl.classList.toggle('error', isError);
}

// ---------- Create / join / leave ----------
async function create() {
  if (busy) return;
  busy = true;
  hooks.prepare(); // user gesture: unlock audio + fullscreen
  setStatus('Creating game…');
  try {
    attempts = new Map();
    room = await hostRoom({ onJoin: hostOnJoin, onMessage: hostOnMessage, onLeave: hostOnLeave, onAttempt: hostOnAttempt });
    role = 'host';
    myId = 'host';
    code = room.code;
    players = [{ id: 'host', name: myName() }];
    rules = hooks.getRules();
    playing = false;
    setStatus('');
    renderLobby();
    hooks.showScreen('lobby');
  } catch (err) {
    setStatus(err.message, true);
  } finally {
    busy = false;
  }
}

async function join() {
  if (busy) return;
  const c = normalizeCode(codeInput.value);
  if (c.length < 4) return setStatus('Enter the 4-character code.', true);
  busy = true;
  hooks.prepare();
  setStatus('Connecting…');
  try {
    room = await joinRoom(c, {
      onMessage: guestOnMessage,
      onClose: () => closedByHost('Lost connection to the host.'),
      onProgress: (text) => setStatus(text),
    });
    role = 'guest';
    code = c;
    room.send({ t: 'hello', name: myName() });
    setStatus('Joined. Waiting for the lobby…');
  } catch (err) {
    setStatus(`${err.message}\nRunning a network check…`, true);
    const check = await networkCheck();
    setStatus(`${err.message}\n${describeNetworkCheck(check)}`, true);
  } finally {
    busy = false;
  }
}

export function leaveOnline() {
  if (!room) return;
  if (role === 'host') room.broadcast({ t: 'closed' });
  room.close();
  reset();
}

function reset() {
  clearTimeout(broadcastTimer);
  broadcastTimer = 0;
  role = null;
  room = null;
  myId = null;
  players = [];
  scores = {};
  playing = false;
}

function closedByHost(message) {
  if (!room) return;
  reset();
  hooks.exitGame();
  hooks.showScreen('online');
  setStatus(message, true);
}

// ---------- Host ----------
function hostOnJoin(id) {
  if (players.length >= MAX_PLAYERS) {
    room.sendTo(id, { t: 'full' });
    room.kick(id);
  } else if (playing) {
    room.sendTo(id, { t: 'busy' });
    room.kick(id);
  }
  // otherwise wait for "hello" with the name
}

function hostOnMessage(id, msg) {
  if (msg.t === 'hello') {
    if (players.some((p) => p.id === id) || players.length >= MAX_PLAYERS) return;
    players.push({ id, name: String(msg.name || 'Player').slice(0, 12) });
    sendLobby();
  } else if (msg.t === 'score' && scores[id]) {
    scores[id] = { score: Number(msg.score) || 0, final: !!msg.final, left: false };
    scheduleBroadcast();
  }
}

function hostOnAttempt(id, state) {
  if (state === 'open') attempts.delete(id);
  else attempts.set(id, state);
  renderLobby();
}

function hostOnLeave(id) {
  players = players.filter((p) => p.id !== id);
  if (scores[id]) {
    scores[id].left = true;
    scheduleBroadcast();
  }
  sendLobby();
}

function sendLobby() {
  rules = playing ? rules : hooks.getRules();
  players.forEach((p) => {
    if (p.id !== 'host') room.sendTo(p.id, { t: 'lobby', players, rules, code, you: p.id });
  });
  renderLobby();
}

export function hostStart() {
  if (role !== 'host') return;
  hooks.prepare();
  rules = hooks.getRules();
  const seed = Math.floor(Math.random() * 2 ** 32);
  scores = {};
  players.forEach((p) => (scores[p.id] = { score: 0, final: false, left: false }));
  playing = true;
  room.broadcast({ t: 'start', rules, seed, players });
  hooks.startRound({ rules, seed, name: myName() });
  hooks.updateScores(view());
}

function scheduleBroadcast() {
  hooks.updateScores(view());
  if (broadcastTimer) return;
  broadcastTimer = setTimeout(() => {
    broadcastTimer = 0;
    if (room && role === 'host') room.broadcast({ t: 'scores', scores, players });
  }, BROADCAST_MS);
}

// ---------- Guest ----------
function guestOnMessage(msg) {
  switch (msg.t) {
    case 'lobby':
      myId = msg.you;
      players = msg.players;
      rules = msg.rules;
      code = msg.code;
      renderLobby();
      if (!hooks.isPlaying()) hooks.showScreen('lobby');
      break;
    case 'start':
      players = msg.players;
      rules = msg.rules;
      scores = {};
      players.forEach((p) => (scores[p.id] = { score: 0, final: false, left: false }));
      hooks.startRound({ rules: msg.rules, seed: msg.seed, name: myName() });
      hooks.updateScores(view());
      break;
    case 'scores': {
      const mine = scores[myId]; // our own score is more up to date locally
      scores = msg.scores;
      if (mine) scores[myId] = mine;
      hooks.updateScores(view());
      break;
    }
    case 'full':
      closedByHost('That game is full (6 players).');
      break;
    case 'busy':
      closedByHost('That game is in the middle of a round. Try again in a moment.');
      break;
    case 'closed':
      closedByHost('The host ended the game.');
      break;
  }
}

// ---------- Both ----------
// Called by the game on every score change, and once more with final=true at the end.
export function reportScore(score, final = false) {
  if (!room) return;
  scores[myId] = { score, final, left: false };
  if (role === 'host') {
    if (final) playing = false; // round over on the host: others may join for the next one
    scheduleBroadcast();
  } else {
    room.send({ t: 'score', score, final });
    hooks.updateScores(view());
  }
}

// Scores as a sorted list for display.
function view() {
  return Object.entries(scores)
    .map(([id, s]) => ({
      id,
      name: players.find((p) => p.id === id)?.name || 'Player',
      ...s,
      me: id === myId,
    }))
    .sort((a, b) => b.score - a.score);
}

function renderLobby() {
  $('#lobby-code').textContent = code;
  $('#lobby-hint').textContent =
    role === 'host' ? 'Share this code with the other players' : 'You are in! Waiting for the host to start…';
  $('#lobby-rules').textContent = rules ? hooks.describeRules(rules) : '';
  $('#lobby-players').innerHTML = players
    .map(
      (p) =>
        `<li>${escapeHtml(p.name)}${p.id === 'host' ? ' <span class="tag">host</span>' : ''}${
          p.id === myId ? ' <span class="tag you">you</span>' : ''
        }</li>`
    )
    .join('');
  const connecting = [...attempts.values()].filter((s) => s === 'connecting').length;
  const failed = [...attempts.values()].filter((s) => s === 'failed').length;
  $('#lobby-count').textContent =
    `${players.length} / ${MAX_PLAYERS} players` +
    (role === 'host' && connecting ? ` · ${connecting} connecting…` : '') +
    (role === 'host' && failed ? ` · ${failed} failed to connect` : '');
  $('#lobby-start').classList.toggle('hidden', role !== 'host');
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
