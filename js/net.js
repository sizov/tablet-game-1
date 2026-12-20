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
// handlers: onJoin(id), onMessage(id, msg), onLeave(id), onAttempt(id, state)
//   onAttempt: diagnostics — a guest found the room and is connecting ('connecting'), or gave up ('failed')
export async function hostRoom({ onJoin, onMessage, onLeave, onAttempt = () => {} }) {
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
      let opened = false;
      onAttempt(conn.peer, 'connecting');
      const drop = () => {
        if (!opened) onAttempt(conn.peer, 'failed');
        if (conns.delete(conn.peer)) onLeave(conn.peer);
      };
      conn.on('open', () => {
        opened = true;
        onAttempt(conn.peer, 'open');
        conns.set(conn.peer, conn);
        onJoin(conn.peer);
      });
      // A guest that never gets through: report it, so the host can see someone tried.
      setTimeout(() => {
        if (!opened) onAttempt(conn.peer, 'failed');
      }, CONNECT_TIMEOUT_MS + 2000);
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
// handlers: onMessage(msg), onClose(), onProgress(text)
//   onClose only when the host goes away, not when we leave
export async function joinRoom(code, { onMessage, onClose, onProgress = () => {} }) {
  onProgress('Step 1/3: reaching the online server…');
  const peer = newPeer();
  try {
    await openPeer(peer);
  } catch (err) {
    peer.destroy();
    throw new Error(err.message || 'Could not reach the online server.');
  }

  onProgress(`Step 2/3: looking for game ${code}…`);
  return new Promise((resolve, reject) => {
    let opened = false;
    let leaving = false;
    let lastIce = 'none';
    const conn = peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });

    // Watch the direct-connection negotiation (ICE) to show where it gets stuck.
    const watch = setInterval(() => {
      const pc = conn.peerConnection;
      if (!pc) return;
      lastIce = pc.iceConnectionState;
      if (lastIce === 'checking' || lastIce === 'new') {
        onProgress(`Step 3/3: game found, connecting to the host… (${lastIce})`);
      } else if (lastIce === 'failed') {
        fail(`Found the game, but couldn't open a direct connection to the host (ICE ${lastIce}).`);
      }
    }, 300);

    const fail = (message) => {
      clearTimeout(timer);
      clearInterval(watch);
      peer.destroy();
      reject(new Error(message));
    };
    const timer = setTimeout(
      () =>
        fail(
          lastIce === 'none'
            ? `No answer from game ${code}. Check the code.`
            : `Found the game, but couldn't open a direct connection to the host (ICE ${lastIce}).`
        ),
      CONNECT_TIMEOUT_MS
    );

    peer.on('error', (err) => {
      if (opened) return;
      fail(err.type === 'peer-unavailable' ? `No game found with code ${code}.` : err.message || 'Connection failed.');
    });
    conn.on('open', () => {
      opened = true;
      clearTimeout(timer);
      clearInterval(watch);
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

// Diagnostics: which kinds of network paths can this device offer?
//   local  – address on the local network (needed for same-Wi-Fi connections)
//   mdns   – local address hidden behind a ".local" name (browser privacy feature)
//   stun   – public address found via a STUN server (internet path)
//   relay  – TURN relay server reachable (fallback path)
export async function networkCheck(timeoutMs = 6000) {
  const iceServers = window.peerjs?.util?.defaultConfig?.iceServers || [{ urls: 'stun:stun.l.google.com:19302' }];
  const found = { local: false, mdns: false, stun: false, relay: false };
  let pc;
  try {
    pc = new RTCPeerConnection({ iceServers });
  } catch {
    return null; // WebRTC not available in this browser
  }
  pc.createDataChannel('check');
  pc.onicecandidate = (e) => {
    const c = e.candidate?.candidate || '';
    if (/ typ host/.test(c)) {
      found.local = true;
      if (/\.local/.test(c)) found.mdns = true;
    }
    if (/ typ srflx/.test(c)) found.stun = true;
    if (/ typ relay/.test(c)) found.relay = true;
  };
  await pc.setLocalDescription(await pc.createOffer());
  await new Promise((resolve) => {
    const t = setTimeout(resolve, timeoutMs);
    pc.onicegatheringstatechange = () => {
      if (pc.iceGatheringState === 'complete') {
        clearTimeout(t);
        resolve();
      }
    };
  });
  pc.close();
  return found;
}

export function describeNetworkCheck(f) {
  if (!f) return 'Network check: this browser does not support direct connections (WebRTC).';
  const mark = (ok) => (ok ? '✓' : '✗');
  return (
    `Network check — local ${mark(f.local)}${f.mdns ? ' (hidden .local)' : ''} · ` +
    `internet ${mark(f.stun)} · relay ${mark(f.relay)}`
  );
}
