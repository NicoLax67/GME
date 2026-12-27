import { quat, v3 } from './math.js';
import { terrainOf } from './terrain.js';
import { emitSpray } from './river.js';

export const MAX_PARTICLES = 12000;

export class ParticleSystem {
  constructor() {
    this.items = [];
    this.data = new Float32Array(MAX_PARTICLES * 8); // xyz, Größe, rgb, Alpha
    this.count = 0;
    this.debt = new WeakMap();
  }

  clear() { this.items.length = 0; this.count = 0; this.debt = new WeakMap(); }

  emit(position, {
    count = 20, speed = 4, spread = 1, direction = [0, 1, 0], lifetime = 0.8,
    size = 0.15, gravity = 0, color = [1, 1, 1], brightness = 4,
  } = {}) {
    for (let i = 0; i < count && this.items.length < MAX_PARTICLES; i++) {
      const y = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - y * y);
      const d = v3.norm(v3.lerp(direction, [r * Math.cos(a), y, r * Math.sin(a)], spread));
      const life = lifetime * (0.6 + Math.random() * 0.4);
      this.items.push({
        p: [...position], v: v3.scale(d, speed * (0.5 + Math.random() * 0.5)),
        life, max: life, size, gravity, color, brightness,
      });
    }
  }

  update(scene, dt) {
    for (const e of scene.entities) {
      const t = e.components.terrain;
      if (t?.rivers.length && e.active) for (const r of terrainOf(t).rivers) emitSpray(this, r, e.position, dt);
      const c = e.components.particles;
      if (!c || !e.active) continue;
      const due = (this.debt.get(e) ?? 0) + c.rate * dt, count = Math.floor(due);
      this.debt.set(e, due - count);
      if (count) this.emit([e.world[12], e.world[13], e.world[14]], { ...c, count, direction: quat.rotate(e.rotation, [0, 1, 0]) });
    }
    let n = 0;
    for (const p of this.items) {
      p.life -= dt;
      if (p.life <= 0) continue;
      p.v[1] += p.gravity * dt;
      p.p = v3.addScaled(p.p, p.v, dt);
      const t = p.life / p.max, b = p.brightness;
      this.data.set([p.p[0], p.p[1], p.p[2], p.size * (0.3 + 0.7 * t), p.color[0] * b, p.color[1] * b, p.color[2] * b, t], n * 8);
      this.items[n++] = p;
    }
    this.items.length = n;
    this.count = n;
  }
}
