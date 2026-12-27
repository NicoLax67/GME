// Tests für Gelände, Wasser, Flüsse, Figuren, Fahrzeuge, Battle Royale und Mehrspieler.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { Engine, Input, Scene, quat, terrainOf, v3 } from '../engine/index.js';
import { jointMatrices, samplePose } from '../engine/animation.js';
import { parseGLB } from '../engine/gltf.js';
import { insel } from '../games/insel.js';
import { nebelring } from '../games/nebelring.js';
import { auto, boot } from '../games/bausteine.js';

function setup(scene) {
  const errors = [];
  const engine = new Engine({ log: { error: (m) => errors.push(m) } });
  engine.load(scene);
  engine.play();
  const run = (n) => { for (let i = 0; i < n; i++) { engine.step(); engine.input.consume(); } };
  const tap = (key) => { engine.input.press(key); run(1); engine.input.down.delete(key); };
  return { engine, errors, run, tap };
}
const figur = (scene, position, script) => scene.spawn({
  name: 'Spieler', position, scale: 1.8, mesh: { shape: 'figure' }, animation: {}, script,
  body: { type: 'dynamic', shape: 'capsule', width: 0.36, mass: 2, friction: 0, fixedRotation: true, buoyancy: 1.25 },
});

test('Fluss fließt nur bergab und wird nicht vom Gelände verdeckt', () => {
  const t = terrainOf(insel().find('Gelände').get('terrain')), r = t.rivers[0];
  assert.ok(r.falls.length > 0, 'Wasserfälle fehlen');
  let last = Infinity;
  for (const [x, z] of r.points) {
    const at = t.riverAt(x, z);
    if (!at) continue;
    assert.ok(at.y <= last + 0.05, 'Wasser fließt bergauf');
    assert.ok(t.height(x, z) < at.y, 'Flussbett liegt über dem Wasser');
    last = at.y;
  }
});

test('Figur steht, läuft und schwimmt', () => {
  const { engine, run, errors } = setup(insel()), p = engine.scene.find('Spieler');
  run(120);
  const start = [...p.position];
  run(120);
  assert.ok(v3.dist(start, p.position) < 0.05, 'rutscht im Stand');
  assert.equal(p.get('animation').clip, 'Stehen');
  engine.input.virtual = { x: 0, y: 1 };
  run(60);
  assert.ok(v3.dist(start, p.position) > 1.5);
  engine.input.virtual = { x: 0, y: 0 };
  p.teleport([0, 1, 190]);
  run(180);
  assert.equal(p.get('animation').clip, 'Schwimmen');
  assert.ok(p.position[1] > -2, 'geht unter');
  assert.deepEqual(errors, []);
});

test('Auto: einsteigen, fahren, bremsen, aussteigen', () => {
  const s = new Scene();
  s.spawn({ name: 'Boden', position: [0, -0.5, 0], scale: [600, 1, 600], body: { friction: 0.9 } });
  const p = figur(s, [3, 1, 0], { name: 'Figurensteuerung' }), car = auto(s, [0, 1.2, 0]);
  const { engine, run, tap, errors } = setup(s);
  run(120);
  tap('KeyX');
  assert.equal(engine.fahrzeug, car);
  engine.input.virtual = { x: 0, y: 1 };
  run(180);
  assert.ok(car.position[2] < -20, 'fährt nicht vorwärts');
  assert.ok(quat.rotate(car.rotation, [0, 1, 0])[1] > 0.95, 'kippt um');
  engine.input.virtual = { x: 0, y: 0 };
  engine.input.press('Space');
  run(150);
  engine.input.down.clear();
  assert.ok(v3.len(engine.body(car).v) < 0.5, 'bremst nicht');
  tap('KeyX');
  run(60);
  assert.equal(engine.fahrzeug, null);
  assert.equal(p.get('animation').clip, 'Stehen');
  assert.deepEqual(errors, []);
});

test('Boot schwimmt und fährt', () => {
  const s = new Scene();
  s.spawn({ name: 'Meer', position: [0, 0, 0], water: {} });
  const p = figur(s, [2, 1, 0], { name: 'Figurensteuerung' }), b = boot(s, [0, 0.4, 0]);
  const { engine, run, tap } = setup(s);
  run(30);
  p.teleport([2, 0.5, 0]);
  tap('KeyX');
  assert.equal(engine.fahrzeug, b);
  engine.input.virtual = { x: 0, y: 1 };
  run(240);
  assert.ok(b.position[2] < -15);
  assert.ok(Math.abs(b.position[1]) < 1.2);
  assert.ok(quat.rotate(b.rotation, [0, 1, 0])[1] > 0.85);
});

test('Animiertes GLB bewegt sein Gelenk', () => {
  // Ecken, Zeiten, Wege, Gewichte; danach JOINTS_0 (alle 0)
  const floats = [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 2, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
  const bin = Buffer.concat([Buffer.from(new Float32Array(floats).buffer), Buffer.alloc(12)]);
  const view = (byteOffset, byteLength) => ({ buffer: 0, byteOffset, byteLength });
  const json = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0, 1] }], nodes: [{ mesh: 0, skin: 0 }, { name: 'Knochen' }], skins: [{ joints: [1] }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, WEIGHTS_0: 3, JOINTS_0: 4 } }] }],
    animations: [{ name: 'Hoch', channels: [{ sampler: 0, target: { node: 1, path: 'translation' } }], samplers: [{ input: 1, output: 2 }] }],
    accessors: [[0, 5126, 3, 'VEC3'], [1, 5126, 2, 'SCALAR'], [2, 5126, 2, 'VEC3'], [3, 5126, 3, 'VEC4'], [4, 5121, 3, 'VEC4']].map(([bufferView, componentType, count, type]) => ({ bufferView, componentType, count, type })),
    bufferViews: [view(0, 36), view(36, 8), view(44, 24), view(68, 48), view(116, 12)], buffers: [{ byteLength: bin.length }],
  };
  let text = JSON.stringify(json);
  text += ' '.repeat((4 - (text.length % 4)) % 4);
  const head = Buffer.alloc(20), mid = Buffer.alloc(8);
  [0x46546c67, 2, 28 + text.length + bin.length, text.length, 0x4e4f534a].forEach((v, i) => head.writeUInt32LE(v, i * 4));
  mid.writeUInt32LE(bin.length, 0);
  mid.writeUInt32LE(0x004e4942, 4);
  const parts = parseGLB(Uint8Array.from(Buffer.concat([head, Buffer.from(text), mid, bin])).buffer), sk = parts.skeleton;
  assert.equal(sk.clips[0].name, 'Hoch');
  const m = jointMatrices(sk, samplePose(sk, sk.clips[0], 0.5));
  assert.ok(Math.abs(m[parts[0].joints[0] * 16 + 13] - 1) < 1e-6);
});

test('Lenkrad: Pedale in Ruhe bewegen nichts, gedrückt geben sie Gas', () => {
  const input = new Input(), pad = (steer, gas, brake) => ({ axes: [steer, 1, gas, 0, 0, brake], buttons: [] });
  input.readWheel(pad(0, 1, 1));
  assert.deepEqual([input.wheel.gas, input.wheel.brake], [0, 0]);
  assert.deepEqual(input.axis(), [0, 0]);
  input.readWheel(pad(0.5, -1, 0));
  assert.deepEqual([input.wheel.steer, input.wheel.gas], [0.5, 1]);
});

test('Nebelring: landen, treffen, bauen, Kapsel öffnen', () => {
  const { engine, run, tap, errors } = setup(Scene.deserialize(JSON.parse(JSON.stringify(nebelring().serialize()))));
  const s = engine.scene, p = s.find('Spieler'), k = () => engine.script(p, 'Kaempfer');
  run(5);
  s.findAll('Rivale').forEach((e, i) => { if (i) s.destroy(e); });
  const g = s.find('Rivale Arvo');
  p.teleport([-70, 7, 78]);
  run(90);
  assert.equal(engine.script(p, 'Figurensteuerung').gleiten, false, 'nicht gelandet');
  g.teleport([-70, p.position[1], 70]);
  run(2);
  for (let i = 0; i < 40; i++) { k().schiessen(g.position); run(3); }
  assert.ok(!g.active || (engine.script(g, 'Kaempfer')?.leben ?? 0) < 100, 'kein Treffer');
  const energie = k().energie;
  tap('KeyQ');
  assert.equal(s.findAll('Lichtwand').length, 1);
  assert.equal(k().energie, energie - 10);
  const c = s.findAll('Kapsel ')[0];
  p.teleport(v3.add(c.position, [0.5, 0.4, 0.5]));
  run(2);
  tap('KeyX');
  assert.equal(k().waffen.length, 2);
  assert.ok(k().schild > 0);
  assert.deepEqual(errors, []);
});

test('Mehrspieler: zwei Verbindungen tauschen Daten, fremde Herkunft wird abgelehnt', async () => {
  const port = 5190 + Math.floor(Math.random() * 300);
  const server = spawn(process.execPath, [fileURLToPath(new URL('../server.mjs', import.meta.url))], { env: { ...process.env, PORT: String(port), GME_LAN: '' } });
  try {
    await once(server.stdout, 'data');
    const join = (origin) => new WebSocket(`ws://localhost:${port}/ws?raum=Test`, { headers: { origin } });
    const next = (w) => once(w, 'message').then(([e]) => JSON.parse(e.data));
    const a = join(`http://localhost:${port}`), first = await next(a), joined = next(a);
    const b = join(`http://localhost:${port}`), second = await next(b);
    assert.deepEqual(second.andere, [first.id]);
    assert.deepEqual(await joined, { typ: 'neu', id: second.id });
    const got = next(b);
    a.send(JSON.stringify({ art: 'figur', daten: { p: [1, 2, 3] } }));
    assert.deepEqual(await got, { typ: 'daten', id: first.id, art: 'figur', daten: { p: [1, 2, 3] } });
    const left = next(b);
    a.close();
    assert.deepEqual(await left, { typ: 'weg', id: first.id });
    b.close();
    await assert.rejects(new Promise((ok, fail) => { const x = join('http://boese.example'); x.onopen = ok; x.onerror = () => fail(new Error('abgelehnt')); }));
    for (const url of ['/web/', '/play.html']) assert.equal((await fetch(`http://localhost:${port}${url}`)).status, 200, url);
    assert.equal((await fetch(`http://localhost:${port}/app.html`)).status, 200);
  assert.equal((await fetch(`http://localhost:${port}/api/handy`, { method: 'POST' })).status, 403, 'Freigabe nur mit eigenem Header');
  assert.equal((await (await fetch(`http://localhost:${port}/api/netz`)).json()).lan, false);
  for (const url of ['/server.mjs', '/projekte/x.json', '/web/..%2fserver.mjs']) assert.equal((await fetch(`http://localhost:${port}${url}`)).status, 404, url);
  } finally { server.kill(); }
});
