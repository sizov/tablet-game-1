// Networking layer: device-to-device connections with PeerJS (WebRTC).
// The free public PeerJS server only introduces devices; game messages then go directly
// between devices. Everything network-specific lives here, so this file can be replaced
// (e.g. with Firebase/Supabase) without touching the game.
//
// Star topology: the host accepts connections from guests; guests only talk to the host.

const PREFIX = 'rlights-v1-'; // namespaces our room ids on the shared PeerJS server
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I/L confusion
const CODE_LENGTH = 4;
const CONNECT_TIMEOUT_MS = 12000;

function randomCode() {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i++) code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return code;
}

export function normalizeCode(text) {
  return text.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH);
}

function newPeer(id) {
  if (!window.Peer) throw new Error('Online play could not load. Check the internet connection.');
  return id ? new window.Peer(id) : new window.Peer();
}

// Resolves when the peer is registered with the PeerJS server.
function openPeer(peer) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Could not reach the online server.')), CONNECT_TIMEOUT_MS);
    peer.once('open', () => {
      clearTimeout(timer);
      resolve();
    });
    peer.once('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

// Host: create a room with a fresh code.
// handlers: onJoin(id), onMessage(id, msg), onLeave(id)
export async function hostRoom({ onJoin, onMessage, onLeave }) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = randomCode();
    const peer = newPeer(PREFIX + code);
    try {
      await openPeer(peer);
    } catch (err) {
      peer.destroy();
      if (err.type === 'unavailable-id') continue; // code taken, try another
      throw new Error(err.message || 'Could not create a game.');
    }

    const conns = new Map(); // guest id -> connection
    peer.on('connection', (conn) => {
      const drop = () => {
        if (conns.delete(conn.peer)) onLeave(conn.peer);
      };
      conn.on('open', () => {
        conns.set(conn.peer, conn);
        onJoin(conn.peer);
      });
      conn.on('data', (msg) => onMessage(conn.peer, msg));
      conn.on('close', drop);
      conn.on('error', drop);
    });
    // Losing the PeerJS server doesn't break existing connections, but reconnect so new guests can join.
    peer.on('disconnected', () => {
      try {
        peer.reconnect();
      } catch {}
    });
    peer.on('error', () => {}); // per-guest errors are handled on their connections

    return {
      code,
      sendTo(id, msg) {
        conns.get(id)?.send(msg);
      },
      broadcast(msg) {
        conns.forEach((c) => c.send(msg));
      },
      kick(id) {
        const c = conns.get(id);
        conns.delete(id);
        setTimeout(() => c?.close(), 300); // let a last message (e.g. "full") arrive first
      },
      close() {
        setTimeout(() => peer.destroy(), 300);
      },
    };
  }
  throw new Error('Could not create a game code. Try again.');
}

// Guest: join a room by code.
// handlers: onMessage(msg), onClose()   (onClose only when the host goes away, not when we leave)
export async function joinRoom(code, { onMessage, onClose }) {
  const peer = newPeer();
  try {
    await openPeer(peer);
  } catch (err) {
    peer.destroy();
    throw new Error(err.message || 'Could not reach the online server.');
  }

  return new Promise((resolve, reject) => {
    let opened = false;
    let leaving = false;
    const conn = peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });

    const fail = (message) => {
      clearTimeout(timer);
      peer.destroy();
      reject(new Error(message));
    };
    const timer = setTimeout(
      () => fail("Couldn't connect to that game. Check the code, or try both devices on the same Wi-Fi."),
      CONNECT_TIMEOUT_MS
    );

    peer.on('error', (err) => {
      if (opened) return;
      fail(err.type === 'peer-unavailable' ? `No game found with code ${code}.` : err.message || 'Connection failed.');
    });
    conn.on('open', () => {
      opened = true;
      clearTimeout(timer);
      resolve({
        send(msg) {
          conn.send(msg);
        },
        close() {
          leaving = true;
          peer.destroy();
        },
      });
    });
    conn.on('data', onMessage);
    conn.on('close', () => {
      if (opened && !leaving) onClose();
    });
  });
}
