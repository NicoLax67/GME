import test from 'node:test';
import assert from 'node:assert/strict';
import { BLOCK, BLOCKS, Engine, Scene, VoxelCore, VoxelWorld, WorldGen, SEA } from '../engine/index.js';
import { sternbruch } from '../games/sternbruch.js';

const load = (seed = 4711, x = 8, z = 8) => { const w = new VoxelWorld({ seed }); for (let i = 0; i < 9; i++) w.stream([x, 0, z], 1); return w; };

test('Blockwelt: gleiche Startzahl ergibt gleiche Welt, Chunks passen zusammen', () => {
  assert.deepEqual(new WorldGen(5).chunk(3, -2), new WorldGen(5).chunk(3, -2));
  const g = new WorldGen(4711), c = g.chunk(-1, 2);
  for (const [x, z] of [[0, 0], [15, 7], [6, 15]]) {
    const h = g.height(-16 + x, 32 + z);
    let y = h;
    while (y > 0 && !c[y * 256 + z * 16 + x]) y--; // Höhlen dürfen die Oberfläche öffnen
    assert.ok(h - y < 30);
  }
});

test('Blockwelt: Licht dringt von oben ein und Lampen leuchten', () => {
  const w = load(), y = w.surface(8, 8);
  assert.deepEqual(w.lightAt([8, y + 3, 8]), [15, 0]);
  // geschlossene Kammer tief im Boden
  for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (let k = 0; k < 5; k++) w.set(8 + a, 8 + k, 8 + b, Math.abs(a) === 2 || Math.abs(b) === 2 || k % 4 === 0 ? BLOCK.Schiefer : 0, false);
  assert.deepEqual(w.lightAt([8, 10, 8]), [0, 0]);
  w.set(8, 9, 8, BLOCK.Lampe, false);
  assert.ok(w.lightAt([8, 10, 8])[1] >= 12);
});

test('Blockwelt: Strahl, Stoß an Blöcken und Stufe', () => {
  const w = load(), y = 100;
  for (let x = 2; x < 12; x++) for (let z = 4; z < 12; z++) w.set(x, y, z, BLOCK.Bretter, false);
  w.set(8, y + 1, 8, BLOCK.Mauerwerk, false);
  const hit = w.raycast([4.5, y + 1.5, 8.5], [1, 0, 0], 20);
  assert.deepEqual([hit.x, hit.y, hit.z, hit.normal], [8, y + 1, 8, [-1, 0, 0]]);
  const p = [4.5, y + 4, 8.5], v = [0, 0, 0], half = [0.3, 0.9, 0.3];
  let ground = false;
  for (let i = 0; i < 120; i++) { v[1] -= 25 / 60; v[0] = 4; ground = w.move(p, half, v, 1 / 60).ground; }
  assert.ok(ground);
  assert.ok(Math.abs(p[1] - (y + 1.9)) < 0.01 && Math.abs(p[0] - 7.7) < 0.01, String(p));
  for (let i = 0; i < 40; i++) { v[1] -= 25 / 60; v[0] = 4; w.move(p, half, v, 1 / 60, 1.05); }
  assert.ok(p[0] > 8, 'Stufe nicht erklommen');
});

test('Blockwelt: Wasser läuft in ein Loch, Pflanzen fallen mit dem Boden', () => {
  const w = load(), y = 100;
  for (let x = 3; x < 12; x++) for (let z = 3; z < 12; z++) for (let k = 0; k < 2; k++) w.set(x, y + k, z, k && x > 3 && x < 11 && z > 3 && z < 11 ? 0 : BLOCK.Schiefer, false);
  w.set(5, y + 1, 5, BLOCK.Wasser, false);
  w.set(6, y + 1, 5, BLOCK.Krume, false);
  w.set(6, y + 1, 5, 0);
  for (let t = 0; t < 12; t++) w.tick(t);
  let summe = 0, nass = 0;
  for (let x = 4; x < 11; x++) for (let z = 4; z < 11; z++) { const n = w.amount(x, y + 1, z); summe += n; nass += n > 0; }
  assert.equal(summe, 8);
  assert.ok(nass > 2);
  w.set(20, y, 5, BLOCK.Krume, false);
  w.set(20, y + 1, 5, BLOCK.Lampe, false);
  w.set(20, y, 5, 0, false);
  assert.equal(w.get(20, y + 1, 5), 0);
});

test('Blockwelt: Änderungen überstehen Speichern und Laden', () => {
  const w = load(), y = w.surface(5, 5);
  w.set(5, y + 1, 5, BLOCK.Ziegel, false);
  const core = new VoxelCore(4711, JSON.parse(JSON.stringify(w.save())));
  assert.equal(core.chunk(0, 0)[(y + 1) * 256 + 5 * 16 + 5], BLOCK.Ziegel);
});

test('Sternbruch: abbauen, herstellen, bauen, Schaden und Leuchtfeuer', () => {
  const errors = [], engine = new Engine({ log: { error: (m) => errors.push(m) } });
  engine.load(Scene.deserialize(JSON.parse(JSON.stringify(sternbruch().serialize()))));
  engine.play();
  const run = (n) => { for (let i = 0; i < n; i++) { engine.step(); engine.input.consume(); } };
  const p = engine.scene.find('Spieler'), s = engine.script(p, 'Bauspieler');
  run(90);
  assert.ok(s.bereit && s.boden, 'nicht gelandet');
  const w = engine.voxel, b = w.block;
  assert.ok(p.position[1] > SEA);
  // Boden unter den Füßen abbauen
  s.pitch = -89;
  engine.input.press('Mouse0');
  run(80);
  engine.input.down.clear();
  assert.ok(Object.values(s.inv).some((n) => n > 0), 'nichts abgebaut');
  s.geben(b.Stamm, 8);
  s.aktion('herstellen', b.Bretter);
  s.aktion('herstellen', b.Bretter);
  assert.equal(s.inv[b.Bretter], 8);
  s.aktion('herstellen', 201);
  assert.equal(s.stufe, 1);
  assert.equal(s.inv[b.Bretter], 2);
  engine.hud.fenster = null;
  // Block an eine Seite setzen
  const [x, y, z] = [Math.floor(p.position[0]) + 2, Math.floor(p.position[1]) + 2, Math.floor(p.position[2])];
  w.set(x, y, z, b.Schiefer, false);
  s.setzen({ x, y, z, id: b.Schiefer, normal: [0, 1, 0] }, b.Bretter, p.position);
  assert.equal(w.get(x, y + 1, z), b.Bretter);
  assert.equal(s.inv[b.Bretter], 1);
  s.leben = 100; // der Sturz in eine Höhle kann vorher schon geschadet haben
  s.schaden(30);
  assert.equal(s.leben, 70);
  const feind = s.wesenBauen('Schattling', v3add(p.position, [6, 1, 0]));
  run(2);
  for (let i = 0; i < 4; i++) engine.script(feind, 'Wesen')?.treffer(12, [1, 0, 0], s);
  run(2);
  assert.ok(!feind.active && s.inv[100] >= 2);
  s.geben(b.Leuchtfeuer);
  const top = w.surface(x + 1, z);
  s.setzen({ x: x + 1, y: top, z, id: b.Schiefer, normal: [0, 1, 0] }, b.Leuchtfeuer, p.position);
  assert.equal(s.feuer.length, 1);
  run(30);
  assert.deepEqual(errors, []);
});
const v3add = (a, b) => a.map((v, i) => v + b[i]);

test('Blöcke: jeder hat Name und Texturen', () => {
  for (const b of BLOCKS) assert.ok(b.name && b.layers.every((l) => l >= 0), b.name);
});
