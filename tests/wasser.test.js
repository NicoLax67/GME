// Wassertests: Wellen, Auftrieb, Strömung, fließendes Blockwasser, Schwimmen und Luft.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BLOCK, Engine, Scene, VoxelWorld, terrainOf } from '../engine/index.js';
import { insel } from '../games/insel.js';
import { sternbruch } from '../games/sternbruch.js';

function setup(scene) {
  const errors = [], engine = new Engine({ log: { error: (m) => errors.push(m) } });
  engine.load(scene);
  engine.play();
  return { engine, errors, run: (n) => { for (let i = 0; i < n; i++) { engine.step(); engine.input.consume(); } } };
}
const meer = () => { const s = new Scene(); s.spawn({ name: 'Meer', position: [0, 0, 0], water: {} }); return s; };
const kiste = (s, name, position, body = {}) => s.spawn({ name, position, mesh: {}, body: { type: 'dynamic', ...body } });

test('Meer: Wellen bewegen sich und bleiben in ihrer Höhe', () => {
  const { engine, run } = setup(meer()), grenze = engine.scene.find('Meer').get('water').waves * 1.5 + 0.01, hoehen = [];
  for (let i = 0; i < 60; i++) { run(5); hoehen.push(engine.waterHeight(3, 7)); }
  assert.ok(Math.max(...hoehen) - Math.min(...hoehen) > 0.05, 'Wasser steht still');
  assert.ok(hoehen.every((y) => Math.abs(y) <= grenze), `Welle zu hoch: ${Math.max(...hoehen.map(Math.abs))}`);
});

test('Auftrieb: leichte Kiste schwimmt, schwere sinkt, Sturz ins Meer beruhigt sich', () => {
  const s = meer(), leicht = kiste(s, 'Leicht', [0, 20, 0]), schwer = kiste(s, 'Schwer', [6, 2, 0], { buoyancy: 0 });
  const { engine, run, errors } = setup(s);
  run(900);
  assert.ok(Math.abs(leicht.position[1] - engine.waterHeight(leicht.position[0], leicht.position[2])) < 0.8, `Höhe ${leicht.position[1]}`);
  assert.ok(Math.abs(engine.body(leicht).v[1]) < 1.5, 'schaukelt sich auf');
  assert.ok(schwer.position[1] < -5, 'sinkt nicht');
  assert.deepEqual(errors, []);
});

test('Fluss: Strömung zeigt bergab und nimmt eine Kiste mit', () => {
  const s = insel(), land = s.find('Gelände'), t = terrainOf(land.get('terrain')), r = t.rivers[0], o = land.position, lauf = r.samples;
  assert.ok(lauf.length > 100);
  for (let i = 1; i < lauf.length; i++) {
    const p = lauf[i], w = t.riverAt(p.x, p.z);
    assert.ok(p.y <= lauf[i - 1].y + 1e-6, `fließt bei Punkt ${i} bergauf`);
    assert.ok(w && w.flow[0] * p.dx + w.flow[2] * p.dz > 0, `Punkt ${i}: trocken oder gegen den Lauf`);
  }
  const { x, z } = lauf[10], at = t.riverAt(x, z);
  const k = kiste(s, 'Treibgut', [x + o[0], at.y + o[1] + 0.5, z + o[2]], { size: [0.5, 0.5, 0.5] });
  const { run, errors } = setup(s);
  run(120);
  assert.ok((k.position[0] - x - o[0]) * at.flow[0] + (k.position[2] - z - o[2]) * at.flow[2] > 0.5, 'treibt nicht ab');
  assert.deepEqual(errors, []);
});

// Becken aus Stein hoch über dem Gelände
function becken() {
  const w = new VoxelWorld({ seed: 4711 });
  for (let i = 0; i < 9; i++) w.stream([8, 0, 8], 1);
  w.rebuild = () => {}; // ohne Bild und Licht, das spart viel Zeit
  for (let x = -4; x < 20; x++) for (let z = 2; z < 14; z++) for (let y = 100; y < 106; y++) w.set(x, y, z, y === 100 || x === -4 || x === 19 || z === 2 || z === 13 ? BLOCK.Schiefer : 0, false);
  return w;
}
let uhr = 0;
const laufen = (w, n = 400) => { for (let t = 0; t < n; t++) w.tick(uhr += 0.11); };
const menge = (w, x0 = -4, x1 = 20, y0 = 101, y1 = 106) => { let n = 0; for (let x = x0; x < x1; x++) for (let z = 2; z < 14; z++) for (let y = y0; y < y1; y++) n += w.amount(x, y, z); return n; };
const stein = (w, x, y, z) => w.set(x, y, z, BLOCK.Schiefer, false);

test('Blockwasser: fällt, breitet sich aus und bleibt gleich viel', () => {
  const w = becken();
  stein(w, 2, 104, 8);
  w.set(2, 105, 8, BLOCK.Wasser);
  laufen(w, 5);
  const luft = w.flow.drops.reduce((n, d) => n + d.amount, 0);
  assert.ok(luft > 0, 'nichts fällt');
  assert.equal(menge(w) + luft, 8, 'Menge im Fallen verändert');
  const stand = new VoxelWorld({ seed: 4711, edits: JSON.parse(JSON.stringify(w.save())) }); // mitten im Fall gespeichert
  for (let i = 0; i < 9; i++) stand.stream([8, 0, 8], 1);
  assert.equal(menge(stand), 8, 'Speichern verliert fallendes Wasser');
  laufen(w);
  assert.equal(menge(w), 8, 'Menge verändert');
  assert.equal(menge(w, -4, 20, 102), 0, 'hängt in der Luft');
  assert.ok(w.flow.splashes.some((s) => s.fall >= 3), 'kein Aufprall');
  assert.equal(w.flow.drops.length, 0);
  assert.equal(w.flow.active.size, 0, 'kommt nie zur Ruhe');
});

test('Blockwasser: läuft durch einen Durchbruch, der Spiegel sinkt und wird überall gleich', () => {
  const w = becken();
  for (let z = 3; z < 13; z++) for (let y = 101; y < 105; y++) w.set(8, y, z, BLOCK.Glas, false);
  for (let x = 9; x < 19; x++) for (let z = 3; z < 13; z++) w.set(x, 101, z, BLOCK.Wasser, false);
  w.set(5, 101, 8, BLOCK['Grasbüschel'], false);
  laufen(w, 5);
  assert.equal(menge(w, -4, 8), 0, 'Wand undicht');
  w.set(8, 101, 8, 0);
  laufen(w, 1500);
  assert.equal(menge(w), 800, 'Menge verändert');
  assert.notEqual(w.get(5, 101, 8), BLOCK['Grasbüschel'], 'Pflanze hält Wasser auf');
  const hoehen = [];
  for (let x = -3; x < 19; x++) for (let z = 3; z < 13; z++) if (x !== 8) hoehen.push(w.amount(x, 101, z));
  assert.ok(Math.max(...hoehen) < 8, 'der See ist nicht gesunken');
  assert.ok(Math.max(...hoehen) - Math.min(...hoehen) <= 2, `schief: ${Math.min(...hoehen)} bis ${Math.max(...hoehen)}`);
});

test('Blockwasser: verbundene Röhren gleichen sich aus, ein gesetzter Block verdrängt', () => {
  const w = becken();
  for (let x = 1; x < 8; x++) for (let z = 7; z < 10; z++) for (let y = 101; y < 106; y++) stein(w, x, y, z);
  for (const x of [2, 6]) for (let y = 101; y < 106; y++) w.set(x, y, 8, 0, false);
  for (let x = 3; x < 6; x++) w.set(x, 101, 8, 0, false);
  for (let y = 102; y < 106; y++) w.set(2, y, 8, BLOCK.Wasser, false);
  const vorher = menge(w);
  w.set(2, 101, 8, BLOCK.Wasser);
  laufen(w);
  const saeule = (x) => { let n = 0; for (let y = 101; y < 106; y++) n += w.amount(x, y, 8); return n; };
  assert.equal(menge(w), vorher + 8);
  assert.ok(Math.abs(saeule(2) - saeule(6)) <= 2, `links ${saeule(2)}, rechts ${saeule(6)}`);
  w.set(4, 101, 8, BLOCK.Schiefer);
  laufen(w);
  assert.equal(menge(w), vorher + 8, 'verdrängtes Wasser ist weg');
});

test('Blockwasser: Menge übersteht Speichern, versickert in Sand und bleibt auf Stein', () => {
  const w = becken();
  for (let x = 2; x < 6; x++) for (let z = 5; z < 9; z++) for (let y = 101; y < 103; y++) if (x === 2 || x === 5 || z === 5 || z === 8) stein(w, x, y, z);
  w.set(3, 101, 6, BLOCK.Wasser);
  laufen(w, 600);
  assert.equal(menge(w), 8, 'Steinbecken undicht');
  const neu = new VoxelWorld({ seed: 4711, edits: JSON.parse(JSON.stringify(w.save())) });
  for (let i = 0; i < 9; i++) neu.stream([8, 0, 8], 1);
  neu.rebuild = () => {};
  assert.equal(menge(neu), 8);
  for (let x = 3; x < 5; x++) for (let z = 6; z < 8; z++) neu.set(x, 100, z, BLOCK.Sand);
  laufen(neu, 600);
  assert.equal(menge(neu), 0, 'versickert nicht');
});

test('Sternbruch: schwimmen, auftauchen, Luft und weicher Fall ins Wasser', () => {
  const { engine, run, errors } = setup(Scene.deserialize(JSON.parse(JSON.stringify(sternbruch().serialize()))));
  const p = engine.scene.find('Spieler'), s = engine.script(p, 'Bauspieler');
  run(60);
  const w = engine.voxel;
  w.rebuild = () => {};
  const [x, z] = [Math.floor(p.position[0]), Math.floor(p.position[2])];
  for (let a = -4; a <= 4; a++) for (let b = -4; b <= 4; b++) for (let y = 90; y < 126; y++) w.set(x + a, y, z + b, y === 90 || (y < 99 && (Math.abs(a) === 4 || Math.abs(b) === 4)) ? BLOCK.Schiefer : y < 98 ? BLOCK.Wasser : 0, false);
  s.leben = 100;
  p.teleport([x + 0.5, 122, z + 0.5]);
  run(150);
  assert.equal(s.leben, 100, 'Fallschaden trotz Wasser');
  assert.ok(s.nass && p.position[1] < 97, 'nicht eingetaucht');
  // unter Wasser wird die Luft knapp und schadet dann
  p.teleport([x + 0.5, 92.2, z + 0.5]);
  run(300);
  assert.ok(s.luft < 80, `Luft ${s.luft}`);
  s.luft = 0;
  run(150);
  assert.ok(s.leben < 100, 'Ertrinken ohne Folgen');
  // Leertaste bringt an die Oberfläche, dort gibt es wieder Luft
  s.leben = 100;
  engine.input.press('Space');
  run(240);
  assert.ok(p.position[1] > 97, `taucht nicht auf: ${p.position[1]}`);
  assert.ok(s.luft > 50, `keine Luft oben: ${s.luft}`);
  assert.deepEqual(errors, []);
});
