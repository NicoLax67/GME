// "Kristallinsel": Gelände, Meer, Gras, Wald, Figuren, Glas, Boot, Tag und Nacht, Mehrspieler.
import { Scene } from '../engine/scene.js';
import { auto, boot } from './bausteine.js';
import { noise2, random, terrainOf } from '../engine/terrain.js';

const REGELN = `// Kristalle sammeln, auf Wunsch gemeinsam. Hängt am Spieler.
return {
  start() {
    this.offen = new Map(this.scene.findAll('Kristall').map((k) => [k.name, k]));
    this.gesamt = this.offen.size;
    this.weg = [];
    this.text('Finde alle ' + this.gesamt + ' Kristalle! WASD laufen, Umschalt rennen, Leertaste springen, X einsteigen, F winken, G tanzen, K Wetter', 9);
    const net = this.engine.network;
    if (!net?.connected) return;
    this.off = net.on((m) => {
      if (!this.engine.playing || !this.engine.body(this.entity)) { this.off(); return; }
      if (m.typ === 'neu') { this.text('Ein Mitspieler ist da!', 4); net.send('kristalle', this.weg); } // Neue auf den Stand bringen
      if (m.typ === 'daten' && m.art === 'kristalle' && Array.isArray(m.daten)) for (const n of m.daten) this.nehmen(n);
    });
  },
  text(t, dauer) { this.engine.hud.meldung = t; this.ende = this.engine.time + dauer; },
  nehmen(name) {
    const k = this.offen.get(name);
    if (!k) return false;
    this.offen.delete(name);
    this.weg.push(name);
    const p = k.position;
    this.engine.particles.emit(p, { count: 90, speed: 6, color: [0.3, 0.9, 1], size: 0.12, gravity: -5 });
    this.engine.audio?.play('pickup', { pitch: 1 + this.weg.length * 0.05 });
    this.scene.destroy(k);
    if (!this.offen.size) {
      this.engine.hud.gewonnen = true;
      this.text('Alle Kristalle gefunden! Die Insel gehört dir.', 1e9);
      this.engine.audio?.play('win');
      this.feuerwerk = 8;
    }
    return true;
  },
  update(dt) {
    if (this.engine.time > this.ende) this.engine.hud.meldung = '';
    this.engine.hud.Kristalle = this.weg.length + ' / ' + this.gesamt;
    if (this.feuerwerk > 0 && Math.floor(this.feuerwerk * 3) !== Math.floor((this.feuerwerk -= dt) * 3)) {
      const p = v3.add(this.entity.position, [Math.random() * 30 - 15, 12 + Math.random() * 8, Math.random() * 30 - 15]);
      this.engine.particles.emit(p, { count: 260, speed: 11, lifetime: 2, gravity: -5, size: 0.2, color: [Math.random(), Math.random(), 1] });
    }
    if (this.entity.position[1] < -40) this.entity.teleport([0, 30, 0]);
  },
  onTrigger(other) {
    if (this.nehmen(other.name)) this.engine.network?.send('kristalle', [other.name]);
  },
};
`;

const GRUESSEN = `// Bewohner drehen sich um und winken, wenn der Spieler nahe kommt.
return {
  update() {
    const s = this.scene.find('Spieler'), lauf = this.engine.script(this.entity, 'Umherlaufen');
    if (!s || !lauf) return;
    const d = v3.sub(s.position, this.entity.position), nah = v3.len(d) < 5;
    lauf.gruss = nah ? 'Winken' : null;
    if (nah) {
      lauf.goal = null;
      lauf.wait = 2;
      lauf.yaw = Math.atan2(-d[0], -d[2]) * 180 / Math.PI;
      this.entity.rotation = quat.fromEuler([0, lauf.yaw, 0]);
    }
  },
};
`;

export function insel() {
  const s = new Scene('Kristallinsel'), rand = random(42);
  Object.assign(s.environment, {
    zenith: [0.22, 0.44, 0.78], horizon: [0.7, 0.83, 0.93], ground: [0.42, 0.55, 0.6], sunColor: [1, 0.94, 0.82],
    sunIntensity: 4.6, clouds: 0.55, fogDensity: 0.0022, volumetric: 0.05, bloom: 0.07, exposure: 1, ambient: 1.5,
  });
  s.scripts.Kristallregeln = REGELN;
  s.scripts.Gruessen = GRUESSEN;
  const land = s.spawn({
    name: 'Gelände', terrain: { seed: 21, size: 280, height: 30, hills: 75, resolution: 224, strokes: [[24, 6, 24, 8.5, 1]],
      rivers: [{ points: [[43, 56], [33, 69], [25, 78], [17, 87], [13, 98], [18, 111], [24, 132]], width: 6.5, depth: 1.1, speed: 2.4, step: 3.5 }] },
    grass: { color: [0.25, 0.4, 0.13], tip: [0.62, 0.74, 0.3] }, script: [{ name: 'Wetter' }, { name: 'Tageszeit', params: { uhrzeit: 9.5, minutenProTag: 14 } }], sound: { file: 'regen', volume: 0, range: 5000 },
  });
  const terrain = terrainOf(land.get('terrain')), H = (x, z) => terrain.height(x, z);
  s.spawn({ name: 'Meer', position: [0, 0, 0], water: {} });

  // Vom Inselinneren nach außen gehen, bis der Boden die gewünschte Höhe erreicht.
  const shore = (angle, height) => {
    const d = [Math.sin(angle), Math.cos(angle)];
    let r = 135;
    while (r > 20 && H(d[0] * r, d[1] * r) < height) r -= 0.5;
    return [d[0] * r, d[1] * r];
  };
  const used = []; // freie Flächen, auf denen nichts wachsen soll: [x, z, Radius]
  const free = (x, z, r) => used.every(([a, b, q]) => Math.hypot(a - x, b - z) > q + r);

  const [px, pz] = shore(0, 1.9);
  used.push([px, pz, 6], [24, 6, 13]);
  s.spawn({ name: 'Kamera', position: [px, H(px, pz) + 4, pz + 9], euler: [-14, 0, 0], camera: { fov: 62 }, script: { name: 'Verfolgerkamera', params: { ziel: 'Spieler', abstand: 5.5, neigung: 14 } } });
  s.spawn({
    name: 'Spieler', position: [px, H(px, pz) + 1.05, pz], scale: 1.8, mesh: { shape: 'figure', color: [0.85, 0.25, 0.2] }, animation: {},
    body: { type: 'dynamic', shape: 'capsule', width: 0.36, mass: 2, friction: 0, restitution: 0, fixedRotation: true, buoyancy: 1.25 },
    script: [{ name: 'Figurensteuerung' }, { name: 'Kristallregeln' }, { name: 'Mehrspieler' }],
  });

  let n = 0;
  const crystal = (x, y, z, parent) => s.spawn({
    name: `Kristall ${++n}`, position: [x, y, z], scale: [0.7, 1.1, 0.7],
    mesh: { shape: 'crystal', color: [0.3, 0.85, 1], emissive: [0.2, 0.8, 1], emissiveStrength: 2.2, roughness: 0.1 },
    body: { type: 'kinematic', shape: 'sphere', trigger: true }, light: { color: [0.3, 0.85, 1], intensity: 5, range: 7 },
    script: { name: 'Drehen', params: { y: 80 } }, parent,
  });

  // Glaspavillon auf der eingeebneten Lichtung
  const gx = 24, gz = 6, gy = H(gx, gz);
  land.get('terrain').clear.push([gx, gz, 6.6]);
  const wood = { color: [0.62, 0.44, 0.28], roughness: 0.7 };
  s.spawn({ name: 'Pavillonboden', position: [gx, gy + 0.05, gz], scale: [9, 0.5, 9], mesh: { color: [0.78, 0.75, 0.7], roughness: 0.4, pattern: 'checker' }, body: { friction: 0.8 } });
  for (const x of [-4.2, 4.2]) for (const z of [-4.2, 4.2]) s.spawn({ name: 'Säule', position: [gx + x, gy + 1.9, gz + z], scale: [0.35, 3.4, 0.35], mesh: wood, body: {} });
  for (const x of [-4.2, 4.2]) s.spawn({ name: 'Balken', position: [gx + x, gy + 3.7, gz], scale: [0.3, 0.3, 9], mesh: wood, body: {} });
  for (const z of [-4.2, 4.2]) s.spawn({ name: 'Balken', position: [gx, gy + 3.7, gz + z], scale: [9, 0.3, 0.3], mesh: wood, body: {} });
  const glass = (name, position, scale, color, extra = {}) => s.spawn({ name, position, scale, mesh: { color, opacity: 0.1, roughness: 0.05, ...extra }, body: {} });
  glass('Glaswand links', [gx - 4.2, gy + 1.9, gz], [0.08, 3.2, 8], [0.75, 0.95, 0.9]);
  glass('Glaswand rechts', [gx + 4.2, gy + 1.9, gz], [0.08, 3.2, 8], [0.75, 0.95, 0.9]);
  glass('Glaswand hinten', [gx, gy + 1.9, gz - 4.2], [8, 3.2, 0.08], [1, 0.7, 0.55], { opacity: 0.18 });
  glass('Glasdach', [gx, gy + 3.9, gz], [9, 0.08, 9], [0.8, 0.95, 1]);
  s.spawn({ name: 'Glaskugel', position: [gx - 2.4, gy + 1.05, gz - 2], scale: 1.4, mesh: { shape: 'sphere', color: [0.85, 0.95, 1], opacity: 0.04, roughness: 0.05 }, body: { shape: 'sphere' } });
  s.spawn({ name: 'Glaskegel', position: [gx + 2.5, gy + 1.05, gz - 2.2], scale: 1.4, mesh: { shape: 'cone', color: [0.6, 0.4, 0.95], opacity: 0.25, roughness: 0.05 }, body: {} });
  crystal(gx, gy + 1.3, gz - 1);

  // Steg, schwimmende Kisten und ein Floß
  const [sx, sz] = shore(0.45, 0.9), a = 0.45, dx = Math.sin(a), dz = Math.cos(a);
  used.push([sx, sz, 5]);
  s.spawn({ name: 'Steg', position: [sx + dx * 9, 0.95, sz + dz * 9], scale: [2.6, 0.2, 22], euler: [0, 25.8, 0], mesh: { ...wood, pattern: 'brick' }, body: { friction: 0.8 } });
  for (let i = 0; i < 5; i++) {
    for (const o of [-1.1, 1.1]) s.spawn({ name: 'Pfosten', position: [sx + dx * i * 4.6 + dz * o, -0.9, sz + dz * i * 4.6 - dx * o], scale: [0.28, 4.4, 0.28], mesh: { ...wood, shape: 'cylinder' } });
  }
  const out = (d, side = 0) => [sx + dx * d + dz * side, sz + dz * d - dx * side];
  const [fx, fz] = out(28, 1);
  s.spawn({ name: 'Floß', position: [fx, 0.3, fz], scale: [4.5, 0.5, 4.5], mesh: { ...wood, pattern: 'brick' }, body: { type: 'dynamic', mass: 40, buoyancy: 2.2, friction: 0.9, angularDamping: 1 } });
  crystal(fx, 1.7, fz);
  const [bx, bz] = out(15, -3.2);
  boot(s, [bx, 0.4, bz], { yaw: 205 });
  // Autos auf der ebensten Stelle in der Nähe parken
  for (const [cx, cz, color] of [[-14, 92, [0.85, 0.16, 0.1]], [36, 16, [0.95, 0.7, 0.1]], [-60, -10, [0.12, 0.4, 0.75]]]) {
    let best = null;
    for (let i = 0; i < 400; i++) {
      const x = cx + (rand() - 0.5) * 40, z = cz + (rand() - 0.5) * 40, h = H(x, z);
      const rough = Math.max(...[[2, 0], [-2, 0], [0, 2], [0, -2]].map(([a, b]) => Math.abs(H(x + a, z + b) - h)));
      if (h > 2 && free(x, z, 3) && !terrain.rivers[0].nearest(x, z, 8) && (!best || rough < best[2])) best = [x, z, rough];
    }
    used.push([best[0], best[1], 4]);
    auto(s, [best[0], H(best[0], best[1]) + 1, best[1]], { color, yaw: rand() * 360 });
  }
  for (const f of terrain.rivers[0].falls) s.spawn({ name: 'Wasserfall', position: f.position, sound: { file: 'wasserfall', volume: 0.6, range: 45 } });
  // Spiegel im Pavillon
  s.spawn({ name: 'Spiegel', position: [gx + 1.6, gy + 1.75, gz + 3.95], scale: [3, 2.8, 0.1], mesh: { pattern: 'mirror', color: [0.9, 0.9, 0.92] }, body: {} });
  for (let i = 0; i < 6; i++) {
    const [x, z] = out(12 + i * 1.7, 3.5 + rand() * 3);
    s.spawn({ name: 'Treibkiste', position: [x, 0.6, z], scale: 0.8 + rand() * 0.4, euler: [0, rand() * 90, 0], mesh: { color: [0.7, 0.5, 0.3], roughness: 0.8 }, body: { type: 'dynamic', mass: 0.6 } });
  }

  // Lagerfeuer mit Bewohnern
  const [lx, lz] = shore(-0.35, 2.6), ly = H(lx, lz);
  used.push([lx, lz, 5]);
  s.spawn({
    name: 'Lagerfeuer', position: [lx, ly + 0.25, lz], light: { color: [1, 0.55, 0.2], intensity: 22, range: 14 }, script: { name: 'Autolicht', params: { tempo: 3, staerke: 0.15 } },
    particles: { rate: 60, lifetime: 1, speed: 1.6, spread: 0.3, size: 0.24, gravity: 1.5, color: [1, 0.4, 0.1], brightness: 2.2 }, sound: { file: 'feuer', volume: 0.6, range: 16 },
  });
  for (let i = 0; i < 5; i++) {
    const w = (i / 5) * Math.PI;
    s.spawn({ name: 'Holzscheit', position: [lx, ly + 0.15, lz], scale: [0.18, 1.3, 0.18], euler: [78, (w * 180) / Math.PI, 0], mesh: { shape: 'cylinder', color: [0.25, 0.16, 0.1], roughness: 0.95 } });
  }
  [[2.2, 0.4, 'Mira', [0.95, 0.75, 0.2]], [-1.8, 1.6, 'Jonas', [0.2, 0.55, 0.8]]].forEach(([x, z, name, color]) => s.spawn({
    name, position: [lx + x, H(lx + x, lz + z) + 0.88, lz + z], scale: 1.76, euler: [0, (Math.atan2(x, z) * 180) / Math.PI, 0], mesh: { shape: 'figure', color }, animation: { clip: 'Tanzen', speed: name === 'Mira' ? 1 : 0.9 },
  }));
  crystal(lx - 1, ly + 1.2, lz - 3.5);
  [[0.2, [0.4, 0.75, 0.4]], [2.4, [0.7, 0.4, 0.8]], [-2, [0.95, 0.55, 0.3]], [1.2, [0.85, 0.85, 0.9]]].forEach(([w, color], i) => {
    const [x, z] = shore(w, 3.2);
    s.spawn({
      name: `Bewohner ${i + 1}`, position: [x, H(x, z) + 1, z], scale: 1.65 + i * 0.05, mesh: { shape: 'figure', color }, animation: {},
      body: { type: 'dynamic', shape: 'capsule', width: 0.36, mass: 2, friction: 0.2, fixedRotation: true, buoyancy: 1.3 },
      script: [{ name: 'Umherlaufen', params: { umkreis: 14 } }, { name: 'Gruessen' }],
    });
  });

  // Kristalle rund um die Insel, einer auf dem höchsten Punkt, einer unter Wasser
  let top = [0, 0, -Infinity];
  for (let x = -100; x <= 100; x += 2) for (let z = -100; z <= 100; z += 2) if (H(x, z) > top[2]) top = [x, z, H(x, z)];
  crystal(top[0], top[2] + 1.1, top[1]);
  for (const [w, h] of [[1.7, 2.4], [3.1, 2], [4.2, 5], [5.1, 2.5], [2.5, 6]]) {
    const [x, z] = shore(w, h);
    crystal(x, H(x, z) + 1.1, z);
    used.push([x, z, 2]);
  }
  const [ux, uz] = shore(-0.8, -2.4);
  crystal(ux, H(ux, uz) + 0.9, uz);

  // Bewuchs: Palmen am Strand, Laubwald in der Mitte, Nadelbäume oben, dazu Büsche und Felsen
  const grow = (name, shape, count, min, max, size, options = {}) => {
    for (let i = 0, tries = 0; i < count && tries < count * 40; tries++) {
      const x = (rand() - 0.5) * 250, z = (rand() - 0.5) * 250, y = H(x, z), k = size * (0.7 + rand() * 0.6);
      if (y < min || y > max || terrain.normal(x, z)[1] < (options.steep ?? 0.86) || terrain.rivers.some((r) => r.nearest(x, z, r.half + 2)) || !free(x, z, options.space ?? 1.2)) continue;
      if (options.forest && noise2(x * 0.03 + 5, z * 0.03, 9) < options.forest) continue;
      used.push([x, z, options.space ?? 1.2]);
      const w = k * (options.wide ?? 1), tint = 0.8 + rand() * 0.35;
      s.spawn({
        name, position: [x, y + k * 0.5 - k * (options.sink ?? 0.01), z], scale: [w, k, w], euler: [0, rand() * 360, 0],
        mesh: { shape, color: [tint, tint * (0.95 + rand() * 0.1), tint * 0.95] }, ...(options.body ? { body: options.body } : {}),
      });
      i++;
    }
  };
  grow('Palme', 'palm', 42, 1.2, 3.2, 8.5, { body: { width: 0.07 }, space: 2.2 });
  grow('Baum', 'tree', 130, 3.4, 14, 9, { body: { width: 0.06 }, space: 2.4, forest: 0.42 });
  grow('Kiefer', 'pine', 80, 9, 40, 10, { body: { width: 0.05 }, space: 1.7, steep: 0.78 });
  grow('Busch', 'bush', 90, 2.6, 16, 1.5, { space: 0.8, sink: 0.12 });
  grow('Fels', 'rock', 60, -3, 40, 1.7, { body: { width: 0.75 }, space: 1.2, steep: 0.55, sink: 0.25, wide: 1.25 });

  for (let i = 0; i < 6; i++) {
    const [x, z] = shore((i / 6) * Math.PI * 2, 0);
    s.spawn({ name: `Brandung ${i + 1}`, position: [x, 0, z], sound: { file: 'meer', volume: 0.7, range: 70 } });
  }
  return s;
}
