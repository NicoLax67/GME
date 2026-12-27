// Laufzeit: fester Simulationstakt (60 Hz) mit interpolierter Darstellung.
// Läuft auch ohne Renderer, z. B. in Tests.
import { quat, v3 } from './math.js';
import { Scene } from './scene.js';
import { Body, PhysicsWorld } from './physics.js';
import { ParticleSystem } from './particles.js';
import { Input } from './input.js';
import { BUILTIN_SCRIPTS } from './scripts.js';
import { AnimationSystem } from './animation.js';
import { terrainOf } from './terrain.js';
import { waterAt, waterHeight } from './water.js';
import { dropVoxel, voxelOf } from './voxel.js';

export const STEP = 1 / 60;
const MAX_STEPS = 5;
const PHYSICS_KEYS = ['type', 'shape', 'mass', 'friction', 'restitution', 'trigger', 'fixedRotation', 'linearDamping', 'angularDamping'];

export class Engine {
  constructor({ renderer = null, input = new Input(), audio = null, network = null, log = console } = {}) {
    Object.assign(this, { renderer, input, audio, network, log });
    this.animation = new AnimationSystem();
    this.particles = new ParticleSystem();
    this.scene = new Scene();
    this.hud = {}; // frei beschreibbar, wird von der Oberfläche angezeigt
    this.playing = false;
    this.paused = false;
    this.time = 0;
    this.clock = 0;
    this.accumulator = 0;
    this.timings = { sim: 0, render: 0 };
  }

  load(scene) {
    this.stop();
    for (const e of this.scene.entities) if (e.components.voxel) dropVoxel(e.components.voxel);
    this.scene = scene;
    this.particles.clear();
  }

  play() {
    this.stop();
    Object.assign(this, { playing: true, paused: false, time: 0, accumulator: 0, hud: {} });
    this.physics = new PhysicsWorld({ gravity: [0, this.scene.environment.gravity, 0] });
    this.bodies = new Map();
    this.instances = new Map();
    this.starting = [];
    this.scriptClasses = this.compileScripts();
    for (const e of this.scene.entities) this.attach(e);
    this.scene.onSpawn = (e) => this.attach(e);
    this.input.reset();
    this.input.enabled = true;
    this.startScripts();
  }

  stop() {
    if (!this.playing) return;
    this.playing = false;
    this.audio?.stopLoops();
    this.input.enabled = false;
    this.input.reset();
    this.scene.onSpawn = null;
    this.particles.clear();
  }

  // Ein Skript ist der Rumpf einer Funktion, die ein Objekt mit
  // start(), update(dt), onCollision(other, info), onTrigger(other) zurückgibt.
  compileScripts() {
    const out = { ...BUILTIN_SCRIPTS };
    for (const [name, source] of Object.entries(this.scene.scripts)) {
      try {
        out[name] = new Function('v3', 'quat', `"use strict";\n${source}\n//# sourceURL=gme-${encodeURIComponent(name)}.js`).bind(null, v3, quat);
      } catch (err) {
        this.log.error(`Skript "${name}": ${err.message}`);
      }
    }
    return out;
  }

  attach(e) {
    e.savePrevious();
    const c = e.components;
    if (c.terrain) this.addTerrain(e); else if (c.body) this.addBody(e);
    for (const { name, params } of c.script?.list ?? []) {
      const make = this.scriptClasses[name];
      if (!make) { this.log.error(`${e.name}: Skript "${name}" nicht gefunden`); continue; }
      try {
        const s = make();
        if (!s || typeof s !== 'object') throw new Error('Skript muss ein Objekt zurückgeben');
        s.params = { ...(s.defaults ?? {}), ...params };
        Object.assign(s, { entity: e, engine: this, scene: this.scene, input: this.input, scriptName: name });
        if (!this.instances.has(e)) this.instances.set(e, new Map());
        this.instances.get(e).set(name, s);
        this.starting.push(s);
      } catch (err) {
        this.log.error(`${e.name}, Skript "${name}": ${err.message}`);
      }
    }
  }

  // Zugriff auf ein anderes Skript: engine.script(objekt, 'Name')
  script(entity, name) { return this.instances?.get(entity)?.get(name) ?? null; }

  addBody(e) {
    if (e.parent) { this.log.error(`${e.name}: Physikkörper müssen auf oberster Ebene liegen`); return; }
    const c = e.components.body, w = c.width, half = v3.mul(c.size.some((x) => x > 0) ? c.size : e.scale, [w / 2, 0.5, w / 2]).map(Math.abs), opts = Object.fromEntries(PHYSICS_KEYS.map((k) => [k, c[k]]));
    const body = this.physics.add(new Body({
      ...opts, half, radius: c.shape === 'capsule' ? Math.min(half[1], Math.max(half[0], half[2])) : Math.max(...half),
      position: e.position, rotation: e.rotation, user: e,
    }));
    this.bodies.set(e, body);
  }

  addTerrain(e) {
    if (e.parent) { this.log.error(`${e.name}: Gelände muss auf oberster Ebene liegen`); return; }
    this.bodies.set(e, this.physics.add(new Body({
      type: 'static', shape: 'terrain', friction: 0.9, field: terrainOf(e.components.terrain), position: e.position, user: e,
    })));
  }

  body(entity) { return this.bodies?.get(entity) ?? null; }

  // Blockwelt der Szene oder null.
  get voxel() { const e = this.scene.entities.find((x) => x.active && x.components.voxel); return e ? voxelOf(e.components.voxel) : null; }

  // Beginnt die Blockwelt neu, z. B. mit einem gespeicherten Stand.
  newVoxel(values) {
    const c = this.scene.entities.find((x) => x.active && x.components.voxel)?.components.voxel;
    if (!c) return;
    dropVoxel(c);
    Object.assign(c, values);
  }

  // Höhe des Geländes bzw. der Wasseroberfläche an einer Stelle, sonst null.
  groundHeight(x, z) {
    for (const e of this.scene.landscape()) {
      const c = e.components.terrain, t = c && e.active && terrainOf(c);
      if (t?.inside(x - e.position[0], z - e.position[2])) return e.position[1] + t.height(x - e.position[0], z - e.position[2]);
    }
    return null;
  }

  waterHeight(x, z) { return waterHeight(this.scene, x, z, this.time); }

  // Auftrieb: Boxen an vier Stellen, damit sie mit den Wellen kippen.
  float() {
    const top = Math.max(...this.scene.landscape().map((e) => (!e.active ? -Infinity : e.components.water ? e.position[1] + e.components.water.waves
      : e.components.terrain?.rivers.length ? Infinity : -Infinity)));
    if (top === -Infinity) return;
    const g = -this.physics.gravity[1];
    for (const [e, b] of this.bodies) {
      const lift = e.components.body?.buoyancy ?? 0;
      if (!b.im || b.trigger || b.min[1] > top) continue;
      const box = b.shape === 'box', points = box
        ? [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([x, z]) => v3.add(b.p, quat.rotate(b.q, [x * b.half[0], 0, z * b.half[2]]))) : [b.p];
      const reach = box ? b.half[1] : (b.max[1] - b.min[1]) / 2;
      let wet = 0, flow = null;
      for (const p of points) {
        const water = waterAt(this.scene, p[0], p[2], this.time);
        if (!water) continue;
        const part = Math.min(1, Math.max(0, (water.y - p[1] + reach) / (2 * reach))) / points.length;
        if (!part) continue;
        wet += part;
        flow = water.flow ?? flow;
        if (lift) b.applyImpulse([0, b.mass * g * lift * part * STEP, 0], p);
      }
      if (!wet) continue;
      const drag = Math.exp(-1.6 * wet * STEP);
      const [fx, , fz] = flow ?? [0, 0, 0]; // Strömung nimmt Körper mit
      if (flow) b.wake();
      b.v = [fx + (b.v[0] - fx) * drag, b.v[1] * Math.exp(-3 * wet * STEP), fz + (b.v[2] - fz) * drag];
      b.w = v3.scale(b.w, Math.exp(-2 * wet * STEP));
    }
  }

  // Fehler in einem Skript halten nur dieses Skript an, nicht das Spiel.
  run(s, method, ...args) {
    if (!s[method]) return;
    try { s[method](...args); } catch (err) {
      this.instances.get(s.entity)?.delete(s.scriptName);
      this.log.error(`${s.entity.name}, Skript "${s.scriptName}" in ${method}(): ${err.message}`);
    }
  }

  startScripts() {
    while (this.starting.length) {
      const s = this.starting.shift();
      if (this.instances.has(s.entity)) this.run(s, 'start');
    }
  }

  call(e, method, ...args) {
    for (const s of [...(this.instances.get(e)?.values() ?? [])]) if (e.active) this.run(s, method, ...args);
  }

  step() {
    const { scene, physics } = this;
    for (const e of scene.entities) e.savePrevious();
    this.startScripts();
    for (const e of [...this.instances.keys()]) this.call(e, 'update', STEP);

    for (const [e, b] of this.bodies) {
      const moved = v3.dist(e.position, b.p) > 1e-9;
      const turned = Math.abs(e.rotation[0] * b.q[0] + e.rotation[1] * b.q[1] + e.rotation[2] * b.q[2] + e.rotation[3] * b.q[3]) < 1 - 1e-12;
      if (b.type === 'kinematic') {
        // Bewegung als Geschwindigkeit übergeben, damit Reibung andere Körper mitnimmt.
        b.v = v3.scale(v3.sub(e.position, b.p), 1 / STEP);
        let d = turned ? quat.mul(e.rotation, quat.conj(b.q)) : [0, 0, 0, 1];
        if (d[3] < 0) d = d.map((x) => -x);
        const s = Math.hypot(d[0], d[1], d[2]);
        b.w = s > 1e-9 ? v3.scale([d[0], d[1], d[2]], (2 * Math.atan2(s, d[3])) / (s * STEP)) : [0, 0, 0];
      } else if (moved || turned) {
        b.p = [...e.position];
        b.q = quat.norm(e.rotation);
        b.refresh();
        b.wake();
      }
    }
    this.float();
    physics.step(STEP);
    for (const [e, b] of this.bodies) {
      if (b.type === 'static' || b.sleeping) continue;
      if (b.type === 'dynamic') { e.position = [...b.p]; e.rotation = [...b.q]; } else {
        b.p = [...e.position]; b.q = quat.norm(e.rotation); b.refresh(); // Integrationsfehler verwerfen
      }
    }
    for (const ev of [...physics.events]) {
      const method = ev.trigger ? 'onTrigger' : 'onCollision';
      this.call(ev.a.user, method, ev.b.user, ev);
      this.call(ev.b.user, method, ev.a.user, ev);
      if (!ev.trigger && ev.impulse > 1.5) this.audio?.play('hit', { position: ev.point, volume: Math.min(1, ev.impulse / 25) });
    }
    for (const e of scene.doomed) {
      const b = this.bodies.get(e);
      if (b) physics.remove(b);
      this.bodies.delete(e);
      this.instances.delete(e);
    }
    scene.flushDestroyed();
    this.time += STEP;
  }

  // Ein Bild. camera überschreibt die Szenenkamera (Editor).
  frame(dt, camera = null) {
    dt = Math.min(dt, 0.25);
    this.clock += dt;
    let alpha = 1;
    const t0 = performance.now();
    if (this.playing && !this.paused) {
      this.input.poll(dt);
      this.accumulator += dt;
      let steps = 0;
      while (this.accumulator >= STEP && steps < MAX_STEPS) {
        this.step();
        this.input.consume();
        this.accumulator -= STEP;
        steps++;
      }
      if (steps === MAX_STEPS) this.accumulator = Math.min(this.accumulator, STEP);
      alpha = Math.min(1, this.accumulator / STEP);
    }
    this.scene.updateWorld(alpha);
    if (!this.paused) this.particles.update(this.scene, dt);
    if (this.renderer) this.animation.update(this.scene, (shape) => this.renderer.model(shape)?.skeleton, this.paused ? 0 : dt);
    const t1 = performance.now();
    this.timings.sim = t1 - t0;
    const cam = camera ?? this.sceneCamera();
    if (this.audio) {
      this.audio.setListener(cam.position, quat.rotate(cam.rotation, [0, 0, -1]), quat.rotate(cam.rotation, [0, 1, 0]));
      if (this.playing && !this.paused) this.audio.updateLoops(this.scene); else this.audio.stopLoops();
    }
    this.lastView = this.renderer?.render(this.scene, cam, this.particles, this.playing ? this.time + this.accumulator : this.clock, this.animation);
    this.timings.render = performance.now() - t1;
    return this.lastView;
  }

  // Strahl durch den Mauszeiger, z. B. zum Zielen oder Anklicken.
  mouseRay(x = this.input.mouse.x, y = this.input.mouse.y) {
    const v = this.lastView;
    if (!v) return { origin: [0, 0, 0], dir: [0, 0, -1] };
    const r = this.renderer.canvas.getBoundingClientRect();
    const nx = ((x - r.left) / r.width) * 2 - 1, ny = 1 - ((y - r.top) / r.height) * 2;
    return { origin: v.position, dir: v3.norm(quat.rotate(v.rotation, [nx * v.projInfo[0], ny * v.projInfo[1], -1])) };
  }

  sceneCamera() {
    const e = this.scene.entities.find((x) => x.active && x.components.camera);
    if (!e) return { position: [8, 6, 12], rotation: quat.look([-8, -5, -12]), fov: 60 };
    const w = e.world;
    let rotation = e.rotation;
    for (let p = e.parent; p; p = p.parent) rotation = quat.mul(p.rotation, rotation);
    if (this.playing && !e.parent) rotation = quat.nlerp(e.prevRotation, e.rotation, Math.min(1, this.accumulator / STEP));
    return { position: [w[12], w[13], w[14]], rotation, fov: e.components.camera.fov };
  }
}
