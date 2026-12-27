import { mat4, quat, v3 } from './math.js';

export const COMPONENTS = {
  mesh: {
    shape: 'box', color: [0.8, 0.8, 0.85], metallic: 0, roughness: 0.5,
    emissive: [0, 0, 0], emissiveStrength: 1, pattern: 'none', opacity: 1, castShadow: true,
  },
  body: {
    type: 'static', shape: 'box', mass: 1, friction: 0.6, restitution: 0.1,
    trigger: false, fixedRotation: false, linearDamping: 0.02, angularDamping: 0.05,
    width: 1, size: [0, 0, 0], buoyancy: 1.6, // Größe 0 = wie das Objekt; Breite relativ zum Objekt; Auftrieb 0 = sinkt, 1 = schwebt
  },
  terrain: {
    seed: 7, size: 240, height: 26, hills: 70, resolution: 192, island: true,
    sand: 1.6, snow: 60, strokes: [], rivers: [], clear: [], // clear: [x, z, Radius] ohne Gras; Höhen über dem Wasser; strokes: Pinselstriche; rivers: siehe river.js
  },
  grass: {
    density: 42, height: 0.5, color: [0.2, 0.34, 0.1], tip: [0.55, 0.66, 0.26],
    flowers: 0.5, distance: 75, minHeight: 2, maxHeight: 24,
  },
  water: { size: 3000, color: [0.05, 0.36, 0.42], clarity: 7, waves: 0.35, foam: 1 },
  voxel: { seed: 4711, water: [0.07, 0.36, 0.46], clarity: 6, edits: {} }, // Blockwelt; edits: Änderungen gegenüber der erzeugten Welt
  animation: { clip: 'Stehen', speed: 1, loop: true, fade: 0.2 },
  sound: { file: 'meer', volume: 0.5, pitch: 1, range: 25, loop: true, autoplay: true },
  light: { color: [1, 1, 1], intensity: 10, range: 10 },
  camera: { fov: 60 },
  particles: {
    rate: 30, lifetime: 1.5, speed: 2, spread: 0.5, size: 0.15,
    gravity: 0, color: [1, 0.6, 0.2], brightness: 3,
  },
  script: { list: [] }, // [{name, params}]; Kurzform beim Anlegen: {name, params} oder ein Array
};

export const DEFAULT_ENVIRONMENT = {
  zenith: [0.3, 0.5, 0.8], horizon: [0.74, 0.83, 0.92], ground: [0.52, 0.54, 0.58],
  sunColor: [1, 0.95, 0.87], sunIntensity: 4, sunAzimuth: 35, sunElevation: 45,
  ambient: 1, fogDensity: 0.004, volumetric: 0.1, stars: 0, clouds: 0.5,
  wind: 1, rain: 0, snow: 0, exposure: 1, bloom: 0.08, ssao: true, ssr: true, gravity: -20,
};

const clone = (v) => structuredClone(v);
let nextId = 1;

export class Entity {
  constructor(name = 'Objekt', id = null) {
    this.id = id ?? nextId++;
    if (this.id >= nextId) nextId = this.id + 1;
    this.name = name;
    this.position = [0, 0, 0];
    this.rotation = [0, 0, 0, 1];
    this.scale = [1, 1, 1];
    this.components = {};
    this.parent = null;
    this.children = [];
    this.scene = null;
    this.active = true;
    this.world = mat4.create();
    this.savePrevious();
  }

  add(type, props = {}) {
    if (!COMPONENTS[type]) throw new Error(`Unbekannte Komponente: ${type}`);
    if (type === 'script') {
      const list = Array.isArray(props) ? props : props.name ? [props] : props.list ?? [];
      props = { list: list.map(({ name, params = {} }) => ({ name, params })) };
    }
    this.components[type] = { ...clone(COMPONENTS[type]), ...clone(props) };
    if (this.scene) this.scene.landscapeCache = null;
    return this;
  }

  get(type) { return this.components[type]; }
  remove(type) { delete this.components[type]; if (this.scene) this.scene.landscapeCache = null; return this; }

  setParent(parent) {
    for (let p = parent; p; p = p.parent) {
      if (p === this) throw new Error('Ein Objekt kann nicht sein eigener Vorfahre sein');
    }
    if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1);
    this.parent = parent;
    if (parent) parent.children.push(this);
    return this;
  }

  // Sprung ohne Zwischenbild.
  teleport(position, rotation = this.rotation) {
    this.position = [...position];
    this.rotation = [...rotation];
    this.savePrevious();
  }

  savePrevious() {
    this.prevPosition = this.position.slice();
    this.prevRotation = this.rotation.slice();
    this.prevScale = this.scale.slice();
  }

  worldPosition() {
    let p = this.position;
    for (let e = this.parent; e; e = e.parent) {
      p = v3.add(e.position, quat.rotate(e.rotation, v3.mul(p, e.scale)));
    }
    return [...p];
  }

  serialize() {
    const out = {
      id: this.id, name: this.name, position: [...this.position],
      rotation: [...this.rotation], scale: [...this.scale], components: clone(this.components),
    };
    if (this.parent) out.parent = this.parent.id;
    return out;
  }
}

export class Scene {
  constructor(name = 'Neue Szene') {
    this.name = name;
    this.environment = clone(DEFAULT_ENVIRONMENT);
    this.scripts = {}; // Name -> Quelltext
    this.entities = [];
    this.byId = new Map();
    this.doomed = new Set();
    this.onSpawn = null;
  }

  // def: {name, position, euler|rotation, scale, parent, <Komponenten>}
  spawn(def = {}) {
    const e = new Entity(def.name, def.id);
    if (this.byId.has(e.id)) throw new Error(`Doppelte Objekt-ID ${e.id}`);
    if (def.position) e.position = [...def.position];
    if (def.rotation) e.rotation = quat.norm(def.rotation);
    if (def.euler) e.rotation = quat.fromEuler(def.euler);
    if (def.scale !== undefined) e.scale = Array.isArray(def.scale) ? [...def.scale] : [def.scale, def.scale, def.scale];
    for (const type of Object.keys(COMPONENTS)) if (def[type]) e.add(type, def[type]);
    e.savePrevious();
    e.scene = this;
    this.entities.push(e);
    if (def.terrain || def.water) this.landscapeCache = null;
    this.byId.set(e.id, e);
    if (def.parent) e.setParent(def.parent);
    this.onSpawn?.(e);
    return e;
  }

  // Wird erst am Ende des Simulationsschritts wirklich entfernt.
  destroy(entity) {
    if (!entity || this.doomed.has(entity)) return;
    this.doomed.add(entity);
    entity.active = false;
    for (const c of entity.children) this.destroy(c);
  }

  flushDestroyed() {
    if (!this.doomed.size) return;
    for (const e of this.doomed) {
      if (e.parent && !this.doomed.has(e.parent)) e.setParent(null);
      this.byId.delete(e.id);
    }
    this.entities = this.entities.filter((e) => !this.doomed.has(e));
    this.doomed.clear();
    this.landscapeCache = null;
  }

  // Objekte mit Gelände oder Wasser. Wird pro Schritt sehr oft gebraucht, daher gemerkt.
  landscape() {
    return (this.landscapeCache ??= this.entities.filter((e) => e.components.terrain || e.components.water));
  }

  find(name) { return this.entities.find((e) => e.active && e.name === name) ?? null; }
  findAll(prefix) { return this.entities.filter((e) => e.active && e.name.startsWith(prefix)); }

  updateWorld(alpha = 1) {
    const update = (e) => {
      if (alpha < 1) {
        mat4.compose(e.world, v3.lerp(e.prevPosition, e.position, alpha),
          quat.nlerp(e.prevRotation, e.rotation, alpha), v3.lerp(e.prevScale, e.scale, alpha));
      } else {
        mat4.compose(e.world, e.position, e.rotation, e.scale);
      }
      if (e.parent) mat4.mul(e.parent.world, e.world, e.world);
      for (const c of e.children) update(c);
    };
    for (const e of this.entities) if (!e.parent) update(e);
  }

  serialize() {
    return {
      format: 'gme-scene', version: 1, name: this.name, environment: clone(this.environment),
      scripts: { ...this.scripts }, entities: this.entities.map((e) => e.serialize()),
    };
  }

  static deserialize(data) {
    if (data?.format !== 'gme-scene' || !Array.isArray(data.entities)) {
      throw new Error('Das ist keine gültige GME-Szene');
    }
    const s = new Scene(data.name);
    Object.assign(s.environment, clone(data.environment ?? {}));
    s.scripts = { ...(data.scripts ?? {}) };
    for (const d of data.entities) {
      s.spawn({ id: d.id, name: d.name, position: d.position, rotation: d.rotation, scale: d.scale, ...d.components });
    }
    for (const d of data.entities) {
      if (d.parent === undefined) continue;
      const parent = s.byId.get(d.parent);
      if (!parent) throw new Error(`Elternobjekt ${d.parent} fehlt`);
      s.byId.get(d.id).setParent(parent);
    }
    return s;
  }
}
