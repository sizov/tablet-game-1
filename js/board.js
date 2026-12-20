// One player's grid of lights. Handles hit/miss logic and score.

export class Board {
  constructor(el, { cols, rows, missPenalty = 1, shape = 'circle', colors = null, onHit, onMiss }) {
    this.el = el;
    this.cols = cols;
    this.rows = rows;
    this.missPenalty = missPenalty;
    this.shape = shape;
    this.colors = colors; // null = use the player's color; array = random color per light
    this.lastColor = null;
    this.onHit = onHit || (() => {});
    this.onMiss = onMiss || (() => {});
    this.score = 0;
    this.active = -1;
    this.running = false;
    this.cells = [];

    this.build();
    // pointerdown = touch-down. Each finger fires its own event, so multi-touch just works.
    this.el.addEventListener('pointerdown', (e) => this.handlePointer(e));
  }

  build() {
    this.el.innerHTML = '';
    this.el.classList.toggle('shape-square', this.shape === 'square');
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
    this.setActive(-1);
    this.lightNext();
  }

  stop() {
    this.running = false;
    this.setActive(-1);
  }

  setActive(i) {
    if (this.active >= 0) this.cells[this.active].classList.remove('on');
    this.active = i;
    if (i < 0) return;
    if (this.colors) this.cells[i].style.setProperty('--lit', this.pickColor());
    this.cells[i].classList.add('on');
  }

  pickColor() {
    let c;
    do {
      c = this.colors[Math.floor(Math.random() * this.colors.length)];
    } while (c === this.lastColor && this.colors.length > 1);
    this.lastColor = c;
    return c;
  }

  // Circles: only a touch inside the circle counts. Squares: the whole light counts.
  isInsideLight(light, e) {
    if (this.shape !== 'circle') return true;
    const r = light.getBoundingClientRect();
    const radius = r.width / 2;
    const dx = e.clientX - (r.left + radius);
    const dy = e.clientY - (r.top + r.height / 2);
    return dx * dx + dy * dy <= radius * radius;
  }

  lightNext() {
    const n = this.cells.length;
    let i;
    do {
      i = Math.floor(Math.random() * n);
    } while (i === this.active && n > 1);
    this.setActive(i);
  }

  handlePointer(e) {
    e.preventDefault();
    if (!this.running) return;
    const cell = e.target.closest('.cell');
    if (!cell) return; // tapped the gap between lights: ignore
    const i = Number(cell.dataset.i);
    const light = cell.firstChild;
    if (!this.isInsideLight(light, e)) return; // next to the circle: ignore, like a gap

    if (i === this.active) {
      this.score += 1;
      light.animate(
        [{ transform: 'scale(1.18)', background: '#ffffff' }, { transform: 'scale(1)' }],
        { duration: 140, easing: 'ease-out' }
      );
      this.lightNext();
      this.onHit(this.score);
    } else {
      this.score = Math.max(0, this.score - this.missPenalty);
      light.animate(
        [{ background: '#ff3b3b', transform: 'scale(.92)' }, { transform: 'scale(1)' }],
        { duration: 220, easing: 'ease-out' }
      );
      this.onMiss(this.score);
    }
  }
}
