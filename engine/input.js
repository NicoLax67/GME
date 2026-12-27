// Tastatur, Maus, Gamepad und Lenkrad. Funktioniert ohne DOM (Tests), wenn kein Element übergeben wird.
const isWheel = (g) => /wheel|\bG(25|27|29|920|923)\b|driving force/i.test(g.id);

export class Input {
  constructor(element = null) {
    this.element = element;
    this.down = new Set();
    this.edges = new Set();
    this.mouse = { x: 0, y: 0, dx: 0, dy: 0, wheel: 0 };
    this.enabled = false;
    this.captureMouse = true;
    this.pad = null;
    this.wheel = null; // Lenkrad: {steer -1..1, gas 0..1, brake 0..1}
    this.rested = new Set();
    this.virtual = { x: 0, y: 0 }; // Bots, Touch, Tests
    if (!element) return;
    const typing = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
    addEventListener('keydown', (e) => {
      if (!this.enabled || typing(e) || e.ctrlKey || e.metaKey) return;
      if (/^(Space|Arrow|Tab)/.test(e.code)) e.preventDefault();
      this.press(e.code);
    });
    addEventListener('keyup', (e) => this.down.delete(e.code));
    addEventListener('blur', () => this.down.clear());
    addEventListener('mouseup', (e) => this.down.delete(`Mouse${e.button}`));
    element.addEventListener('mousedown', (e) => {
      if (!this.enabled) return;
      this.press(`Mouse${e.button}`);
      if (this.captureMouse && document.pointerLockElement !== element) element.requestPointerLock()?.catch?.(() => {});
    });
    this.lockedAt = -Infinity;
    document.addEventListener('pointerlockchange', () => { this.lockedAt = performance.now(); });
    addEventListener('mousemove', (e) => {
      this.mouse.x = e.clientX;
      this.mouse.y = e.clientY;
      if (!this.enabled || (document.pointerLockElement !== element && !e.buttons)) return;
      // Beim Einfangen des Zeigers melden Browser einzelne Riesensprünge.
      if (e.timeStamp - this.lockedAt < 150 || Math.hypot(e.movementX, e.movementY) > 400) return;
      this.mouse.dx += e.movementX;
      this.mouse.dy += e.movementY;
    });
    element.addEventListener('wheel', (e) => { if (this.enabled) { e.preventDefault(); this.mouse.wheel += Math.sign(e.deltaY); } }, { passive: false });
    element.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  press(code) {
    if (!this.down.has(code)) this.edges.add(code);
    this.down.add(code);
  }

  held(...codes) { return codes.some((c) => this.down.has(c)); }
  pressed(...codes) { return codes.some((c) => this.edges.has(c)); }

  // Bewegung als [rechts, vorwärts], Länge höchstens 1.
  axis() {
    let x = this.held('KeyD', 'ArrowRight') - this.held('KeyA', 'ArrowLeft') + this.virtual.x;
    let y = this.held('KeyW', 'ArrowUp') - this.held('KeyS', 'ArrowDown') + this.virtual.y;
    if (this.pad) { x += this.pad.axes[0]; y -= this.pad.axes[1]; }
    const l = Math.hypot(x, y);
    return l > 1 ? [x / l, y / l] : [x, y];
  }

  // Einmal pro Bild vor der Simulation.
  poll(dt) {
    const pads = this.element && this.enabled ? [...navigator.getGamepads()].filter((g) => g?.connected) : [];
    this.readWheel(pads.find(isWheel));
    // Unbekannte Geräte zählen erst, wenn ihre Sticks einmal in Ruhe waren; sonst läuft die Figur von allein.
    for (const g of pads) if (g.mapping === 'standard' || g.axes.slice(0, 4).every((a) => Math.abs(a) < 0.15)) this.rested.add(g.id);
    const p = pads.find((g) => !isWheel(g) && this.rested.has(g.id));
    if (!p) { this.pad = null; return; }
    const dead = (v) => (Math.abs(v) < 0.15 ? 0 : v);
    this.pad = { axes: p.axes.map(dead) };
    p.buttons.forEach((b, i) => (b.pressed ? this.press(`Pad${i}`) : this.down.delete(`Pad${i}`)));
    this.mouse.dx += (this.pad.axes[2] ?? 0) * 900 * dt;
    this.mouse.dy += (this.pad.axes[3] ?? 0) * 600 * dt;
  }

  // Logitech G29 und Verwandte: Achse 0 Lenkrad, 2 Gas, 5 Bremse; Pedale melden in Ruhe 1 und gedrückt -1.
  readWheel(g) {
    if (!g) { this.wheel = null; return; }
    const old = this.wheel;
    this.wheel = { steer: g.axes[0] ?? 0, gas: 0, brake: 0, awake: old?.awake ?? {} };
    for (const [name, i] of [['gas', 2], ['brake', 5]]) {
      const v = g.axes[i] ?? 1;
      if (v !== 0) this.wheel.awake[name] = true; // vor der ersten Berührung melden manche Browser 0
      const press = (1 - v) / 2;
      if (this.wheel.awake[name] && press > 0.03) this.wheel[name] = Math.min(1, press);
    }
    if (g.buttons[3]?.pressed) this.press('Pad3'); else this.down.delete('Pad3'); // Dreieck: ein- und aussteigen
  }

  // Nach einem Simulationsschritt: jeder Tastendruck zählt genau einmal.
  consume() {
    this.edges.clear();
    this.mouse.dx = this.mouse.dy = this.mouse.wheel = 0;
  }

  reset() { this.down.clear(); this.consume(); this.virtual = { x: 0, y: 0 }; }
}
