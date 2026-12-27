// Szenenvorlagen. Jede Funktion liefert eine fertige Szene.
import { Scene } from '../engine/scene.js';
import { quat } from '../engine/math.js';
import { insel } from './insel.js';
import { nebelring } from './nebelring.js';
import { sternbruch } from './sternbruch.js';
import { wasserlabor } from './wasserlabor.js';
import { meinSpiel } from './mein-spiel.js';

const CYAN = [0.1, 0.8, 1], PINK = [1, 0.15, 0.55], GREEN = [0.2, 1, 0.5], GOLD = [1, 0.65, 0.15];
const STAGE = { color: [0.16, 0.18, 0.25], metallic: 0.3, roughness: 0.22, pattern: 'grid', emissive: CYAN, emissiveStrength: 1.6 };

const SPIELREGELN = `// Punkte, Checkpoints, Zeit und Ziel. Hängt am Spieler.
return {
  start() {
    this.kerne = 0;
    this.gesamt = this.scene.findAll('Energiekern').length;
    this.checkpoint = [...this.entity.position];
    this.zeit = 0;
    this.fertig = false;
    this.text('Rolle los! WASD + Maus, Leertaste springt, R = Checkpoint', 6);
  },
  text(t, dauer) { this.engine.hud.meldung = t; this.ende = this.engine.time + dauer; },
  update(dt) {
    if (!this.fertig) this.zeit += dt;
    if (this.engine.time > this.ende) this.engine.hud.meldung = '';
    this.engine.hud.Kerne = this.kerne + ' / ' + this.gesamt;
    this.engine.hud.Zeit = this.zeit.toFixed(1) + ' s';
    if (this.entity.position[1] < this.checkpoint[1] - 12) this.zurueck(true);
    else if (this.input.pressed('KeyR', 'Pad3')) this.zurueck(false);
  },
  zurueck(gefallen) {
    const b = this.engine.body(this.entity);
    b.v = [0, 0, 0];
    b.w = [0, 0, 0];
    this.entity.teleport(this.checkpoint);
    if (gefallen) this.engine.audio?.play('fail');
  },
  onTrigger(other) {
    const p = other.position;
    if (other.name.startsWith('Energiekern')) {
      this.kerne++;
      this.engine.particles.emit(p, { count: 50, speed: 6, color: [1, 0.65, 0.15], size: 0.14, gravity: -6 });
      this.engine.audio?.play('pickup', { pitch: 1 + this.kerne * 0.04 });
      this.scene.destroy(other);
    } else if (other.name.startsWith('Checkpoint')) {
      if (p[2] >= this.checkpoint[2] - 1) return;
      this.checkpoint = [p[0], p[1], p[2]];
      this.text('Checkpoint!', 2);
      this.engine.audio?.play('checkpoint');
    } else if (other.name === 'Ziel' && !this.fertig) {
      this.fertig = true;
      this.engine.script(this.entity, 'Kugelsteuerung').gesperrt = true;
      this.engine.hud.gewonnen = true;
      this.text('Geschafft! ' + this.kerne + ' von ' + this.gesamt + ' Kernen in ' + this.zeit.toFixed(1) + ' s', 1e9);
      for (const c of [[0.1, 0.8, 1], [1, 0.15, 0.55], [1, 0.65, 0.15]])
        this.engine.particles.emit(p, { count: 250, speed: 14, lifetime: 2.5, gravity: -8, color: c, size: 0.18 });
      this.engine.audio?.play('win');
    }
  },
};
`;

export function neonDrift() {
  const s = new Scene('Neon Drift');
  Object.assign(s.environment, {
    zenith: [0.1, 0.1, 0.34], horizon: [0.66, 0.26, 0.42], ground: [0.13, 0.09, 0.25],
    sunColor: [1, 0.66, 0.45], sunIntensity: 4.5, sunAzimuth: 200, sunElevation: 14,
    stars: 1.4, clouds: 0.55, volumetric: 0.15, bloom: 0.12, fogDensity: 0.005, exposure: 1.05,
  });
  s.scripts.Spielregeln = SPIELREGELN;

  const stage = (name, position, scale, extra = {}) =>
    s.spawn({ name, position, scale, mesh: { ...STAGE, ...(extra.mesh ?? {}) }, body: { friction: 0.8 }, ...(extra.euler ? { euler: extra.euler } : {}) });
  let n = 0;
  const core = (x, y, z) => s.spawn({
    name: `Energiekern ${++n}`, position: [x, y, z], scale: [0.8, 1.1, 0.8],
    mesh: { shape: 'crystal', color: GOLD, emissive: GOLD, emissiveStrength: 3.5, roughness: 0.15 },
    body: { type: 'kinematic', shape: 'sphere', trigger: true }, light: { color: GOLD, intensity: 5, range: 6 },
    script: { name: 'Drehen', params: { y: 120 } },
  });
  const checkpoint = (i, x, y, z) => s.spawn({
    name: `Checkpoint ${i}`, position: [x, y, z], scale: [3.4, 3.4, 3.4],
    mesh: { shape: 'torus', color: GREEN, emissive: GREEN, emissiveStrength: 2, metallic: 0.5, roughness: 0.3 },
    body: { shape: 'box', trigger: true }, light: { color: GREEN, intensity: 9, range: 9 },
  });

  s.spawn({ name: 'Kamera', position: [0, 5, 13], euler: [-14, 0, 0], camera: { fov: 65 }, script: { name: 'Verfolgerkamera', params: { ziel: 'Spieler' } } });
  s.spawn({
    name: 'Spieler', position: [0, 0.6, 3],
    mesh: { shape: 'sphere', color: [0.95, 0.96, 1], metallic: 1, roughness: 0.12 },
    body: { type: 'dynamic', shape: 'sphere', friction: 1, restitution: 0.15, angularDamping: 0.6 },
    script: [{ name: 'Kugelsteuerung' }, { name: 'Spielregeln' }],
  });

  stage('Start', [0, -0.5, 0], [12, 1, 12]);
  core(3, 1, -2);
  stage('Brücke', [0, -0.5, -12], [3, 1, 12]);
  core(0, 1, -10);
  core(0, 1, -15);

  stage('Arena', [0, -0.5, -27], [18, 1, 18], { mesh: { emissive: PINK } });
  const crate = (x, y, z, color) => s.spawn({
    name: 'Kiste', position: [x, y, z], scale: 1,
    mesh: { color, metallic: 0.1, roughness: 0.35, emissive: color, emissiveStrength: 0.12 },
    body: { type: 'dynamic', mass: 0.35, friction: 0.6 },
  });
  for (let y = 0; y < 5; y++) for (let x = -3; x <= 3; x++) crate(x * 1.02, 0.5 + y, -31, y % 2 ? PINK : CYAN);
  for (const x of [-6, 6]) for (let y = 0; y < 6; y++) crate(x, 0.5 + y, -25, y % 2 ? GOLD : [0.5, 0.3, 1]);
  core(-7, 1, -33);
  core(7, 1, -33);
  core(0, 1, -34);

  s.spawn({
    name: 'Fähre', position: [0, -0.25, -43], scale: [4, 0.5, 4],
    mesh: { color: [0.3, 0.3, 0.4], metallic: 0.8, roughness: 0.25, pattern: 'grid', emissive: GREEN, emissiveStrength: 3 },
    body: { type: 'kinematic', friction: 1 }, script: { name: 'Pendeln', params: { y: 0, z: 4.8, periode: 8 } },
  });
  core(0, 1.4, -43);

  stage('Insel', [0, -0.5, -56], [12, 1, 12]);
  checkpoint(1, 0, 1.6, -52);
  core(4, 1, -56);
  core(-4, 1, -56);
  s.spawn({
    name: 'Sprungfeld', position: [0, 0.12, -60], scale: [3, 0.25, 2.4],
    mesh: { color: GREEN, emissive: GREEN, emissiveStrength: 3 }, body: { trigger: true },
    light: { color: GREEN, intensity: 14, range: 8 }, script: { name: 'Sprungfeld', params: { y: 20, z: -7 } },
    particles: { rate: 40, speed: 4, spread: 0.15, color: GREEN, size: 0.08, lifetime: 1 },
  });
  core(0, 10.5, -65.5);

  stage('Obere Ebene', [0, 5.5, -78], [10, 1, 24], { mesh: { emissive: [0.6, 0.25, 1] } });
  checkpoint(2, 0, 7.6, -71);
  [[-76, 1], [-84, -1]].forEach(([z, dir], i) => {
    s.spawn({
      name: `Kreisel ${i + 1}`, position: [0, 6.5, z], scale: [8, 0.5, 0.5],
      mesh: { color: PINK, emissive: PINK, emissiveStrength: 1.8, roughness: 0.3 },
      body: { type: 'kinematic', friction: 0.3 }, script: { name: 'Drehen', params: { y: 70 * dir } },
    });
    s.spawn({ name: 'Achse', position: [0, 6.6, z], scale: [0.9, 1.2, 0.9], mesh: { shape: 'cylinder', metallic: 1, roughness: 0.2 }, light: { color: PINK, intensity: 10, range: 8 } });
  });
  core(-4, 7, -80);
  core(4, 7, -80);

  stage('Rampe', [0, 3.53, -95.84], [5, 1, 12.65], { euler: [-18.43, 0, 0], mesh: { emissive: GOLD } });
  core(0, 5, -96);
  stage('Zielinsel', [0, 1.5, -110], [16, 1, 16], { mesh: { emissive: GOLD } });
  s.spawn({
    name: 'Zielring', position: [0, 5, -113], scale: 6,
    mesh: { shape: 'torus', color: CYAN, emissive: CYAN, emissiveStrength: 5 },
    light: { color: CYAN, intensity: 45, range: 18 }, script: { name: 'Drehen', params: { y: 0, z: 40 } },
  });
  s.spawn({ name: 'Ziel', position: [0, 4, -113], scale: [4, 4, 1], body: { trigger: true }, particles: { rate: 90, speed: 3, spread: 1, color: CYAN, size: 0.1, lifetime: 1.4 } });

  for (let i = 0; i < 26; i++) {
    const side = i % 2 ? 1 : -1, r = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1;
    const h = 8 + r * 26, color = [CYAN, PINK, [0.5, 0.3, 1]][i % 3];
    s.spawn({
      name: 'Monolith', position: [side * (17 + r * 22), -14 + h * 0.35, 8 - i * 5], scale: [2 + r * 3, h, 2 + r * 3], euler: [0, r * 90, 0],
      mesh: { color: [0.08, 0.08, 0.12], metallic: 0.5, roughness: 0.3, pattern: 'grid', emissive: color, emissiveStrength: 1.4 },
    });
  }
  return s;
}

export function physikLabor() {
  const s = new Scene('Physik-Labor');
  Object.assign(s.environment, { clouds: 0.5, sunElevation: 36, sunAzimuth: 110, volumetric: 0.08 });
  s.spawn({ name: 'Kamera', position: [12, 9, 18], rotation: quat.look([-12, -6.5, -18]), camera: { fov: 55 }, script: { name: 'Kanone' } });
  s.spawn({ name: 'Boden', position: [0, -0.5, 0], scale: [60, 1, 60], mesh: { color: [0.55, 0.57, 0.6], pattern: 'checker', roughness: 0.35 }, body: { friction: 0.8 } });
  s.scripts.Kanone = `// Klick schießt eine Kugel, Leertaste löst eine Explosion aus.
return {
  start() { this.input.captureMouse = false; this.engine.hud.meldung = 'Klick: Kugel schießen, Leertaste: Explosion'; },
  update() {
    const e = this.entity;
    if (this.input.pressed('Mouse0')) {
      const ziel = this.engine.mouseRay().dir;
      const k = this.scene.spawn({ name: 'Geschoss', position: v3.addScaled(e.position, ziel, 1.5), scale: 0.9,
        mesh: { shape: 'sphere', color: [0.9, 0.9, 0.95], metallic: 1, roughness: 0.1 },
        body: { type: 'dynamic', shape: 'sphere', mass: 6 } });
      this.engine.body(k).v = v3.scale(ziel, 38);
    }
    if (this.input.pressed('Space')) {
      for (const [obj, b] of this.engine.bodies) {
        const d = v3.sub(b.p, [0, -1, 0]), l = v3.len(d);
        if (b.im && l < 14) b.applyImpulse(v3.scale(v3.norm(d), b.mass * 20 * (1 - l / 14)));
      }
      this.engine.particles.emit([0, 0.5, 0], { count: 400, speed: 16, lifetime: 1.2, color: [1, 0.5, 0.1], size: 0.25 });
      this.engine.audio?.play('hit', { volume: 2, pitch: 0.4 });
    }
  },
};
`;
  const palette = [[0.9, 0.35, 0.25], [0.95, 0.7, 0.25], [0.3, 0.65, 0.6], [0.25, 0.4, 0.7]];
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8 - y; x++) {
      s.spawn({ name: 'Kiste', position: [(x - (7 - y) / 2) * 1.05, 0.5 + y, 0], mesh: { color: palette[y % 4], roughness: 0.45 }, body: { type: 'dynamic' } });
    }
  }
  for (let i = 0; i < 14; i++) {
    s.spawn({ name: 'Dominostein', position: [-9 + i * 0.9, 1, 7], scale: [0.25, 2, 1], mesh: { color: palette[i % 4], roughness: 0.3 }, body: { type: 'dynamic', friction: 0.4 } });
  }
  s.spawn({ name: 'Rampe', position: [-13.5, 2, 7], scale: [8, 0.3, 2], euler: [0, 0, -28], mesh: { color: [0.4, 0.3, 0.25], pattern: 'brick' }, body: {} });
  s.spawn({ name: 'Rollkugel', position: [-16, 4.5, 7], scale: 1.2, mesh: { shape: 'sphere', color: [0.8, 0.8, 0.85], metallic: 1, roughness: 0.2 }, body: { type: 'dynamic', shape: 'sphere', mass: 4 } });
  return s;
}

export function stresstest() {
  const s = new Scene('Stresstest 10.000');
  Object.assign(s.environment, { sunElevation: 30, volumetric: 0.05, clouds: 0.6 });
  s.spawn({ name: 'Kamera', position: [0, 32, 75], rotation: quat.look([0, -28, -75]), camera: { fov: 60 } });
  const shapes = ['box', 'sphere', 'cylinder', 'crystal'];
  for (let i = 0; i < 10000; i++) {
    const x = (i % 100) - 49.5, z = Math.floor(i / 100) - 49.5, h = Math.sin(x * 0.15) * Math.cos(z * 0.15) * 4;
    s.spawn({
      name: 'Objekt', position: [x * 1.3, h, z * 1.3], scale: 0.9,
      mesh: { shape: shapes[i % 4], color: [0.5 + x / 110, 0.35 + h / 14, 0.5 + z / 110], roughness: 0.3, metallic: i % 3 ? 0 : 1 },
    });
  }
  return s;
}

export function leer() {
  const s = new Scene('Neue Szene');
  s.spawn({ name: 'Kamera', position: [6, 5, 9], rotation: quat.look([-6, -4, -9]), camera: {} });
  s.spawn({ name: 'Boden', position: [0, -0.5, 0], scale: [20, 1, 20], mesh: { color: [0.6, 0.62, 0.66], pattern: 'checker' }, body: {} });
  s.spawn({ name: 'Würfel', position: [0, 3, 0], euler: [20, 30, 0], mesh: { color: [0.9, 0.4, 0.2] }, body: { type: 'dynamic' } });
  return s;
}

export const TEMPLATES = {
  insel: ['Kristallinsel (Spiel)', insel],
  nebelring: ['Nebelring (Battle Royale)', nebelring],
  sternbruch: ['Sternbruch (Blockwelt)', sternbruch],
  wasserlabor: ['Wasser-Labor (Blockwasser testen)', wasserlabor],
  'mein-spiel': ['Mein Spiel (zum Umbauen)', meinSpiel],
  'neon-drift': ['Neon Drift (Spiel)', neonDrift],
  'physik-labor': ['Physik-Labor', physikLabor],
  stresstest: ['Stresstest: 10.000 Objekte', stresstest],
  leer: ['Leere Szene', leer],
};
