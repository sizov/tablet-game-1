// Networking layer: messages are relayed through a free public MQTT server (over secure
// WebSockets, like a normal website connection). Unlike direct device-to-device connections,
// this works on practically any network: no NAT, router or local-network permission issues.
// Game messages are tiny, so relaying them adds only a little delay, and taps never go over
// the network anyway.
//
// Everything network-specific lives here; online.js only uses hostRoom() / joinRoom().
//
// Topics (per game code):
//   rlights/v1/<CODE>/host      guests → host
//   rlights/v1/<CODE>/all       host → all guests
//   rlights/v1/<CODE>/to/<id>   host → one guest
//
// Note: public servers are shared. Anyone who knows a game code could see that game's names
// and scores. Fine for a prototype; move to a private service (Firebase/Supabase) for real use.

const BROKERS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
const TOPIC_ROOT = 'rlights/v1';
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I/L confusion
const CODE_LENGTH = 4;
const CONNECT_TIMEOUT_MS = 8000;
const JOIN_TIMEOUT_MS = 6000; // no reply from the host within this → "no game found"
const KEEPALIVE_SEC = 10; // a vanished device is noticed after ~1.5x this

// The code also says which server the host is on, so it stays 4 characters.
function brokerIndexOf(code) {
  let sum = 0;
  for (const ch of code) sum += ch.charCodeAt(0);
  return sum % BROKERS.length;
}

function randomCode() {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i++) code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return code;
}

function codeForBroker(index) {
  for (;;) {
    const code = randomCode();
    if (brokerIndexOf(code) === index) return code;
  }
}

function randomId() {
  return Math.random().toString(36).slice(2, 10);
}

export function normalizeCode(text) {
  return text.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH);
}

const topics = (code) => {
  const base = `${TOPIC_ROOT}/${code}`;
  return { host: `${base}/host`, all: `${base}/all`, to: (id) => `${base}/to/${id}` };
};

// Connect to one broker. Resolves with a connected client, rejects on timeout/error.
function connect(url, will) {
  return new Promise((resolve, reject) => {
    if (!window.mqtt) return reject(new Error('Online play could not load. Check the internet connection.'));
    const client = window.mqtt.connect(url, {
      clientId: 'rl_' + randomId(),
      keepalive: KEEPALIVE_SEC,
      clean: true,
      reconnectPeriod: 2000,
      connectTimeout: CONNECT_TIMEOUT_MS,
      will: will && { topic: will.topic, payload: JSON.stringify(will.payload), qos: 1, retain: false },
    });
    const timer = setTimeout(() => {
      client.end(true);
      reject(new Error('Could not reach the online server.'));
    }, CONNECT_TIMEOUT_MS);
    client.once('connect', () => {
      clearTimeout(timer);
      resolve(client);
    });
    client.on('error', () => {}); // handled by the timeout / reconnect logic
  });
}

const send = (client, topic, payload) => client.publish(topic, JSON.stringify(payload), { qos: 1 });

function parse(buf) {
  try {
    return JSON.parse(buf.toString());
  } catch {
    return null;
  }
}

// Host: create a room with a fresh code.
// handlers: onJoin(id), onMessage(id, msg), onLeave(id)
export async function hostRoom({ onJoin, onMessage, onLeave }) {
  // Try the servers in turn; the code we hand out points at the one that worked.
  let lastErr;
  for (let i = 0; i < BROKERS.length; i++) {
    const code = codeForBroker(i);
    const t = topics(code);
    let client;
    try {
      // If the host vanishes (closed tab, lost Wi-Fi), the server tells everyone.
      client = await connect(BROKERS[i], { topic: t.all, payload: { msg: { t: 'closed' } } });
    } catch (err) {
      lastErr = err;
      continue;
    }

    const guests = new Set();
    const kicked = new Set();
    client.subscribe(t.host, { qos: 1 });
    client.on('message', (_topic, buf) => {
      const env = parse(buf);
      if (!env || !env.from || !env.msg || kicked.has(env.from)) return;
      const { from, msg } = env;
      if (msg.t === 'knock') {
        send(client, t.to(from), { msg: { t: 'here' } }); // "yes, this game exists"
        return;
      }
      if (msg.t === 'bye') {
        if (guests.delete(from)) onLeave(from);
        return;
      }
      if (!guests.has(from)) {
        guests.add(from);
        onJoin(from);
      }
      onMessage(from, msg);
    });

    return {
      code,
      sendTo(id, msg) {
        send(client, t.to(id), { msg });
      },
      broadcast(msg) {
        send(client, t.all, { msg });
      },
      kick(id) {
        guests.delete(id);
        kicked.add(id);
      },
      close() {
        setTimeout(() => client.end(), 300); // let a last message (e.g. "closed") go out first
      },
    };
  }
  throw lastErr || new Error('Could not create a game.');
}

// Guest: join a room by code.
// handlers: onMessage(msg), onClose(), onProgress(text)
//   onClose only when the connection is lost, not when we leave
export async function joinRoom(code, { onMessage, onClose, onProgress = () => {} }) {
  const t = topics(code);
  const id = randomId();
  onProgress('Step 1/2: reaching the online server…');
  // If we vanish, the server tells the host we left.
  const client = await connect(BROKERS[brokerIndexOf(code)], { topic: t.host, payload: { from: id, msg: { t: 'bye' } } });

  onProgress(`Step 2/2: looking for game ${code}…`);
  return new Promise((resolve, reject) => {
    let joined = false;
    let leaving = false;

    const timer = setTimeout(() => {
      client.end(true);
      reject(new Error(`No game found with code ${code}. Check the code.`));
    }, JOIN_TIMEOUT_MS);

    const handle = {
      send(msg) {
        send(client, t.host, { from: id, msg });
      },
      close() {
        leaving = true;
        handle.send({ t: 'bye' });
        setTimeout(() => client.end(), 300);
      },
    };

    client.on('message', (_topic, buf) => {
      const env = parse(buf);
      if (!env || !env.msg) return;
      if (env.msg.t === 'here') {
        if (!joined) {
          joined = true; // the host answered: the game exists
          clearTimeout(timer);
          resolve(handle);
        }
        return;
      }
      if (joined) onMessage(env.msg);
    });

    // Losing the server for longer than a short blip counts as losing the game.
    let lostTimer = 0;
    client.on('offline', () => {
      if (!joined || leaving || lostTimer) return;
      lostTimer = setTimeout(() => {
        if (!leaving) {
          client.end(true);
          onClose();
        }
      }, 8000);
    });
    client.on('connect', () => {
      clearTimeout(lostTimer);
      lostTimer = 0;
    });

    client.subscribe([t.all, t.to(id)], { qos: 1 }, () => handle.send({ t: 'knock' }));
  });
}
