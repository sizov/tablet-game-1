// One player's grid of lights. Handles hit/miss logic and score.

// A second touch on the light you just hit, within this time, is a finger bounce, not a real tap.
const BOUNCE_MS = 90;

export class Board {
  constructor(el, { cols, rows, missPenalty = 1, shape = 'circle', colors = null, litCount = 1, rng = Math.random, onHit, onMiss, onTap }) {
    this.el = el;
    this.cols = cols;
    this.rows = rows;
    this.missPenalty = missPenalty;
    this.shape = shape;
    this.colors = colors; // null = use the player's color; array = random color per light
    this.lastColor = null;
    this.rng = rng; // random source; online rounds pass a seeded one so all devices get the same lights
    this.litCount = Math.max(1, Math.min(litCount, cols * rows - 1)); // lights on at the same time
    this.onHit = onHit || (() => {});
    this.onMiss = onMiss || (() => {});
    this.onTap = onTap || (() => {}); // debug: (event, 'hit'|'miss'|'gap'|'out'|'idle')
    this.score = 0;
    this.lit = new Set(); // indices of lit cells
    this.lastHitCell = -1;
    this.lastHitTime = -Infinity;
    this.running = false;
    this.cells = [];

    this.build();
    // pointerdown = touch-down. Each finger fires its own event, so multi-touch just works.
    this.el.addEventListener('pointerdown', (e) => this.handlePointer(e));
  }

  build() {
    this.el.innerHTML = '';
    this.el.classList.toggle('shape-square', this.shape === 'square');
    this.el.classList.toggle('bubble', this.shape === 'bubble');
    this.el.style.gridTemplateColumns = `repeat(${this.cols}, 1fr)`;
    this.el.style.gridTemplateRows = `repeat(${this.rows}, 1fr)`;
    const count = this.cols * this.rows;
    for (let i = 0; i < count; i++) {
      const cell = document.createElement('div');
      cell.className = 'cell';
      cell.dataset.i = i;
      const light = document.createElement('div');
      light.className = 'light';
      cell.appendChild(light);
      this.el.appendChild(cell);
      this.cells.push(cell);
    }
  }

  start() {
    this.score = 0;
    this.running = true;
    this.clearAll();
    for (let k = 0; k < this.litCount; k++) this.lightNext();
  }

  stop() {
    this.running = false;
    this.clearAll();
  }

  clearAll() {
    this.lit.forEach((i) => this.turnOff(i));
  }

  turnOn(i) {
    const cell = this.cells[i];
    if (this.colors) {
      const color = this.pickColor();
      cell.dataset.color = color;
      cell.style.setProperty('--lit', color);
    }
    cell.classList.add('on');
    this.lit.add(i);
    if (this.shape === 'bubble') {
      // inflate
      cell.firstChild.animate([{ transform: 'scale(.7)' }, { transform: 'scale(1)' }], {
        duration: 130,
        easing: 'cubic-bezier(.3,1.6,.6,1)',
      });
    }
  }

  turnOff(i) {
    this.cells[i].classList.remove('on');
    delete this.cells[i].dataset.color;
    this.lit.delete(i);
  }

  // Random color, different from the previous one and from lights that are currently on (when possible).
  pickColor() {
    const used = new Set([this.lastColor]);
    this.lit.forEach((i) => used.add(this.cells[i].dataset.color));
    let options = this.colors.filter((c) => !used.has(c));
    if (options.length === 0) options = this.colors;
    const c = options[Math.floor(this.rng() * options.length)];
    this.lastColor = c;
    return c;
  }

  // Which cell does this touch belong to? Nearest cell center wins, so the gaps between
  // lights are split down the middle and every point on the board belongs to some light.
  // Uses the cells' layout boxes (not the animated lights), so flash animations can't interfere.
  cellAt(x, y) {
    let best = -1;
    let bestDist = Infinity;
    for (let i = 0; i < this.cells.length; i++) {
      const r = this.cells[i].getBoundingClientRect();
      const dx = x - (r.left + r.width / 2);
      const dy = y - (r.top + r.height / 2);
      const d = dx * dx + dy * dy;
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
    return best;
  }

  // Circles: only a touch inside the circle counts. Squares and bubbles: the whole area counts.
  isInsideLight(i, x, y) {
    if (this.shape !== 'circle') return true;
    const r = this.cells[i].getBoundingClientRect();
    const radius = this.cells[i].firstChild.offsetWidth / 2; // layout size, ignores animation scale
    const dx = x - (r.left + r.width / 2);
    const dy = y - (r.top + r.height / 2);
    return dx * dx + dy * dy <= radius * radius;
  }

  // Turns on a random unlit cell, never the one just hit (exclude).
  lightNext(exclude = -1) {
    const options = [];
    for (let i = 0; i < this.cells.length; i++) {
      if (!this.lit.has(i) && i !== exclude) options.push(i);
    }
    if (options.length) this.turnOn(options[Math.floor(this.rng() * options.length)]);
  }

  handlePointer(e) {
    e.preventDefault();
    if (!this.running) return this.onTap(e, 'idle');
    const i = this.cellAt(e.clientX, e.clientY);
    if (i < 0) return this.onTap(e, 'gap');
    if (!this.isInsideLight(i, e.clientX, e.clientY)) return this.onTap(e, 'out'); // beside a circle
    if (i === this.lastHitCell && e.timeStamp - this.lastHitTime < BOUNCE_MS) {
      return this.onTap(e, 'bounce');
    }
    const light = this.cells[i].firstChild;

    if (this.lit.has(i)) {
      this.score += 1;
      this.lastHitCell = i;
      this.lastHitTime = e.timeStamp;
      this.turnOff(i);
      if (this.shape === 'bubble') {
        // pop: squash quickly, then settle flat
        light.animate(
          [{ transform: 'scale(1.08)' }, { transform: 'scale(.82)' }, { transform: 'scale(1)' }],
          { duration: 160, easing: 'ease-out' }
        );
      } else {
        light.animate(
          [{ transform: 'scale(1.18)', background: '#ffffff' }, { transform: 'scale(1)' }],
          { duration: 140, easing: 'ease-out' }
        );
      }
      this.lightNext(i);
      this.onTap(e, 'hit');
      this.onHit(this.score);
    } else {
      this.score = Math.max(0, this.score - this.missPenalty);
      light.animate(
        [{ background: '#ff3b3b', transform: 'scale(.92)' }, { transform: 'scale(1)' }],
        { duration: 220, easing: 'ease-out' }
      );
      this.onTap(e, 'miss');
      this.onMiss(this.score);
    }
  }
}
