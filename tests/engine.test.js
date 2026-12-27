import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../engine/engine.js';
import { Scene } from '../engine/scene.js';
import { SHAPES } from '../engine/geometry.js';
import { parseGLB } from '../engine/gltf.js';
import { v3 } from '../engine/math.js';
import { TEMPLATES, neonDrift } from '../games/templates.js';

function setup(scene) {
  const errors = [];
  const engine = new Engine({ log: { error: (m) => errors.push(m) } });
  engine.load(scene);
  engine.play();
  return { engine, errors };
}

test('Alle Vorlagen laufen fehlerfrei und überstehen Speichern', () => {
  for (const [name, [, make]] of Object.entries(TEMPLATES)) {
    const { engine, errors } = setup(Scene.deserialize(JSON.parse(JSON.stringify(make().serialize()))));
    for (let i = 0; i < 60; i++) engine.step();
    assert.deepEqual(errors, [], name);
  }
});

test('Pyramide im Physik-Labor steht ohne Eingriff', () => {
  const { engine } = setup(TEMPLATES['physik-labor'][1]());
  const crates = engine.scene.findAll('Kiste');
  const before = crates.map((c) => c.position[1]);
  for (let i = 0; i < 300; i++) engine.step();
  crates.forEach((c, i) => assert.ok(Math.abs(c.position[1] - before[i]) < 0.1, `Kiste ${i} ist verrutscht`));
});

test('Skriptfehler stoppen nur das betroffene Skript', () => {
  const s = new Scene();
  s.scripts.Kaputt = 'return { update() { throw new Error("bumm"); } };';
  s.scripts.Syntax = 'return {{';
  s.scripts.Gut = 'return { update(dt) { this.entity.position[0] += dt; } };';
  const e = s.spawn({ name: 'X', script: [{ name: 'Kaputt' }, { name: 'Gut' }, { name: 'Syntax' }] });
  const { engine, errors } = setup(s);
  for (let i = 0; i < 60; i++) engine.step();
  assert.ok(Math.abs(e.position[0] - 1) < 1e-6);
  assert.equal(errors.filter((m) => m.includes('bumm')).length, 1);
  assert.ok(errors.some((m) => m.includes('Syntax')));
});

test('Spawnen und Zerstören während des Spiels', () => {
  const { engine } = setup(new Scene());
  const e = engine.scene.spawn({ name: 'Neu', body: { type: 'dynamic' } });
  engine.step();
  assert.ok(engine.body(e));
  engine.scene.destroy(e);
  engine.step();
  assert.equal(engine.body(e), null);
  assert.equal(engine.physics.bodies.length, 0);
});

test('Dreiecke aller Grundformen zeigen nach außen', () => {
  for (const [name, make] of Object.entries(SHAPES)) {
    const { positions: p, normals: n, indices } = make();
    const at = (a, i) => a.slice(i * 3, i * 3 + 3);
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = indices.slice(i, i + 3);
      const face = v3.cross(v3.sub(at(p, b), at(p, a)), v3.sub(at(p, c), at(p, a)));
      if (v3.len(face) < 1e-9) continue;
      assert.ok(v3.dot(face, v3.add(v3.add(at(n, a), at(n, b)), at(n, c))) > 0, `${name}, Dreieck ${i / 3}`);
    }
  }
});

test('GLB-Import liest Geometrie, Transformation und Material', () => {
  const pos = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), idx = new Uint16Array([0, 1, 2, 0]);
  const json = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, translation: [5, 0, 0], scale: [2, 2, 2] }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [1, 0, 0, 1], metallicFactor: 0, roughnessFactor: 0.4 } }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }, { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' }],
    bufferViews: [{ buffer: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 6 }], buffers: [{ byteLength: 44 }],
  };
  let text = JSON.stringify(json);
  text += ' '.repeat((4 - (text.length % 4)) % 4);
  const out = Buffer.alloc(12 + 8 + text.length + 8 + 44);
  [0x46546c67, 2, out.length, text.length, 0x4e4f534a].forEach((v, i) => out.writeUInt32LE(v, i * 4));
  out.write(text, 20);
  const o = 20 + text.length;
  out.writeUInt32LE(44, o);
  out.writeUInt32LE(0x004e4942, o + 4);
  Buffer.from(pos.buffer).copy(out, o + 8);
  Buffer.from(idx.buffer).copy(out, o + 44);
  const [p] = parseGLB(out.buffer.slice(out.byteOffset, out.byteOffset + out.length));
  assert.deepEqual(p.positions, [5, 0, 0, 7, 0, 0, 5, 2, 0]);
  assert.deepEqual(p.normals.slice(0, 3), [0, 0, 1]);
  assert.deepEqual(p.color, [1, 0, 0]);
  assert.equal(p.roughness, 0.4);
  assert.throws(() => parseGLB(new ArrayBuffer(8)));
});

// Ein Bot spielt das Level durch: beweist, dass es schaffbar ist.
test('Neon Drift ist von Start bis Ziel spielbar', () => {
  const { engine, errors } = setup(neonDrift());
  const { scene, input } = engine, player = scene.find('Spieler'), ferry = scene.find('Fähre');
  const route = [[0, -5], [0, -17], [4.4, -22], [4.4, -33.5], [0, -34.3]];
  let phase = 0, deaths = 0, lastZ = 0;
  const go = (x, z, speed = 1) => {
    const p = player.position, d = [x - p[0], z - p[2]], l = Math.hypot(...d);
    const v = engine.body(player).v;
    const want = [d[0] * 2 - v[0] * 0.5, d[1] * 2 - v[2] * 0.5], w = Math.max(1, Math.hypot(...want));
    input.virtual = { x: (want[0] / w) * speed, y: (-want[1] / w) * speed };
    return l < 0.8;
  };
  for (let i = 0; i < 60 * 120 && !engine.hud.gewonnen; i++) {
    const p = player.position;
    if (p[2] - lastZ > 8) { deaths++; phase = lastZ < -52 ? 7 : 0; }
    lastZ = p[2];
    if (phase < route.length) { if (go(...route[phase])) phase++; }
    else if (phase === 5) { // auf die Fähre warten und aufspringen
      go(0, -34.6);
      if (ferry.position[2] > -38.8) phase = 6;
    } else if (phase === 6) { // mitfahren, dann weiter
      go(0, ferry.position[2] < -47.3 || p[2] < -49.5 ? -54 : ferry.position[2]);
      if (p[2] < -51 && p[1] > 0) phase = 7;
    } else if (phase === 7) { if (go(0, -60)) phase = 8; if (p[1] > 6.3) phase = 8; }
    else if (phase === 8) { go(0, p[1] > 6 ? -71 : -60); if (p[2] < -69 && p[1] < 7) phase = 9; }
    else if (phase === 9) { if (go(4.6, -73)) phase = 10; }
    else if (phase === 10) { if (go(4.6, -88)) phase = 11; }
    else if (phase === 11) { if (go(0, -89)) phase = 12; }
    else go(0, -113);
    engine.step();
    input.consume();
  }
  assert.deepEqual(errors, []);
  assert.ok(engine.hud.gewonnen, `Bot hängt in Phase ${phase} bei ${player.position.map((v) => v.toFixed(1))}, Stürze: ${deaths}`);
  assert.ok(parseInt(engine.hud.Kerne, 10) > 0);
});
