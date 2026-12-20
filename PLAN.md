# Reaction Lights — Prototype Plan

## Goal
Fast prototype to verify that a **web app in Chrome on a Samsung Galaxy Tab S7 (12.4")** can handle
fast, multi-finger tapping with instant visual + sound feedback — including **two players at once**.

## Agreed decisions
| Topic | Decision |
|---|---|
| Technology | Plain web app: HTML + CSS + JavaScript (ES modules), no build step, no dependencies |
| Delivery | Runs in the tablet's Chrome browser (installable app via Capacitor later, if needed) |
| Orientation | Portrait only |
| Hit registration | On **touch-down** (`pointerdown`), not on release |
| Miss (tap unlit light) | Costs 1 point (score never goes below 0) |
| Round length | 30 seconds, preceded by a 3-2-1 countdown |
| 1 player | Full screen, grid 4 columns × 6 rows |
| 2 players | Screen split top/bottom, players sit **opposite** each other; top half rotated 180°; each has own 6 × 4 grid, own score, own light |
| Sound | Synthesized with Web Audio API (no audio files → lowest latency); different pitch per player; miss sound |
| Debug | FPS overlay, top-left corner, always on for now |
| Settings | Popup from main menu: Sound on/off, Light shape (circles/squares), Light color (single/random), Lights at once (1–4); saved in localStorage |

## Architecture
```
index.html        screens: menu, game, settings popup, rotate warning, fps overlay
css/style.css     all visuals (easy to restyle later)
js/config.js      tunable game parameters (duration, grid sizes, penalty...)
js/settings.js    persistent user settings (localStorage)
js/audio.js       Web Audio sound effects
js/board.js       one player's grid: lights, hit/miss logic, score
js/fps.js         FPS meter
js/main.js        screen flow: menu → countdown → play → results
serve.py          local dev server (no caching, prints tablet URL)
```
Rules (board.js / config.js), visuals (style.css) and sounds (audio.js) are separated so each can be
changed independently later.

### Performance choices
- `pointerdown` events with `touch-action: none` → no 300 ms tap delay, no scrolling/zooming, true multi-touch.
- DOM grid with class toggling + Web Animations API (no layout thrash).
- Timer runs on `requestAnimationFrame` + `performance.now()`; DOM only updated when the second changes.
- Fullscreen + portrait lock requested when a game starts.

## Milestones
1. ✅ Plan agreed (this file)
2. ✅ First implementation: menu, settings popup, 1P and 2P modes, countdown, results, FPS overlay
3. ✅ Test on the Tab S7: FPS stable, sound and colors good
   - ✅ Added restart button (↻ in each player's HUD)
   - ✅ High score per mode saved on the device; shown in HUD, results ("New record!") and menu
   - ✅ Home button (⌂) in HUD
   - ✅ Settings: light shape (circles — hit only inside the circle / squares — whole cell is the hit area)
   - ✅ Settings: light color (single player color / random color per light)
   - ✅ Settings: lights at once (1–4, default 2); default: 30 s rounds, random-colored squares
   - ✅ Touch debug overlay; hit detection by nearest cell (no dead gaps), finger-bounce filter
   - ✅ Mode: Bubble wrap (overrides shape/color; inflated bubbles to pop, synthesized pop sound)
   - ✅ Online play (2–6 players, each on own device) — see "Online play" below
   - ✅ Service worker (`sw.js`): always loads the latest files after a deploy (bypasses GitHub Pages' 10-min cache); offline fallback
4. ⬜ Decide: is web fast enough? (If sound latency is a problem → consider Godot)
5. ⬜ Iterate on mechanics & graphics (more settings: duration, grid size, difficulty, themes…)
6. ✅ Installable app (PWA): `manifest.webmanifest` + icons; fullscreen, portrait, own home-screen icon; "⬇ Install app" button on the menu when Chrome allows it
   - ✅ Back-swipe guard during games; real-viewport height fix for phones (`js/viewport.js`)

## Online play
- **Tech:** messages relayed through a free public MQTT server over secure WebSockets
  (EMQX, fallback HiveMQ; the 4-char code also encodes which server the host is on).
  First version used PeerJS (direct WebRTC), but one device on the same Wi-Fi could never connect
  ("found game, but could not open a direct connection") and PeerJS's public TURN relay no longer
  exists — so we switched to relaying. Works on practically any network.
  Network code isolated in `js/net.js`; swap for Firebase/Supabase for production
  (public servers are shared: anyone knowing a code could see names/scores).
- **Topology:** star — the host holds the player list and scores and relays them (`js/online.js`).
- **Flow:** Online → Create game (4-char code) / Join with code → lobby (up to 6) → host taps Start →
  everyone plays on own device → live scores of others shown above the board → ranking → host can
  Play again (same room).
- **Fairness:** host's settings apply to everyone; shared random seed → identical light sequence
  (exactly identical with 1 light at once; with 2–4 the order of hits makes boards drift slightly).
  Each player gets exactly the full round on their own clock; a ~100 ms start offset doesn't matter.
- **Records:** online high score stored separately on each device.
- **Not handled yet:** reconnecting after a dropped connection; host migration if the host leaves.

## Testing
### On the Mac (VS Code)
1. In the VS Code terminal: `python3 serve.py`
2. Open http://localhost:8000 in Chrome → DevTools (F12) → device toolbar (Ctrl/Cmd+Shift+M) →
   pick a tablet size in portrait.
   (Mouse = one touch at a time; real multi-touch needs the device.)

### On the Tab S7 (Wi-Fi — simplest)
1. Mac and tablet on the same Wi-Fi.
2. `python3 serve.py` — it prints a URL like `http://192.168.x.x:8000`.
3. Open that URL in Chrome on the tablet. (Allow incoming connections if macOS firewall asks.)
4. Optional: Chrome menu → "Add to Home screen" for an app-like icon.

### On the Tab S7 (USB — for debugging)
1. Tablet: Settings → About tablet → Software information → tap "Build number" 7× → Developer options →
   enable **USB debugging**.
2. Connect by USB, accept the prompt on the tablet.
3. Mac Chrome: open `chrome://inspect/#devices` → **Port forwarding**: `8000 → localhost:8000`.
4. Tablet Chrome: open `http://localhost:8000`. Click "inspect" on the Mac for live console/performance tools.

## What to evaluate on the device
- Does every tap register immediately, even when tapping very fast?
- Is sound delay noticeable?
- FPS stays at 60/120 during play?
- 2 players hammering at the same time: any missed or cross-interfering touches?
- Palm/edge touches or Android gestures interfering?
