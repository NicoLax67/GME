import test from 'node:test';
import assert from 'node:assert/strict';
import { BLOCK, BLOCKS, Engine, ITEMS, Scene, WorldGen, itemModel, itemPixels } from '../engine/index.js';
import { sternbruch } from '../games/sternbruch.js';

const starten = () => {
  const errors = [], engine = new Engine({ log: { error: (m) => errors.push(m) } });
  engine.load(Scene.deserialize(JSON.parse(JSON.stringify(sternbruch().serialize()))));
  engine.play();
  const run = (n) => { for (let i = 0; i < n; i++) { engine.step(); engine.input.consume(); } };
  const p = engine.scene.find('Spieler'), s = engine.script(p, 'Bauspieler');
  run(90);
  return { engine, errors, run, p, s };
};

test('Sternbruch: alle Rezepte sind mit abbaubaren Dingen erreichbar', () => {
  const { s } = starten();
  // Was die Welt hergibt: erzeugte Blöcke (Abbau) und Beute der Wesen
  const welt = ['Stamm', 'Krume', 'Schiefer', 'Sand', 'Goldlaub', 'Blaunadeln', 'Marmor', 'Kies', 'Sandstein', 'Schneeboden', 'Dornsäule', 'Sonnenauge', 'Sternglocke', 'Glimmpilz', 'Glutgestein', 'Pilzstiel', 'Schwarzglas', 'Asche'].map((n) => BLOCK[n]);
  assert.ok(welt.every(Boolean));
  const da = new Set([...welt, BLOCK.Wolle, 100, 101, 102, 103, 106, 107, 122]), offen = new Map();
  for (let stufe = 0; stufe < 6; stufe++) { s.stufe = stufe; for (const r of s.rezepte()) offen.set(r.nr + r.id, r); }
  assert.ok(offen.size >= 60, `nur ${offen.size} Rezepte`);
  for (let n = 0; n < 12; n++) for (const [k, r] of offen) if (Object.keys(r.kosten).every((id) => da.has(Number(id)))) { da.add(r.id); offen.delete(k); }
  assert.deepEqual([...offen.values()].map((r) => r.name), []);
  for (const r of s.rezepte()) assert.ok(s.name(r.id) || r.id > 200, String(r.id));
});

test('Sternbruch: Hotbar belegen, mehrfach herstellen, Mengen stimmen', () => {
  const { s } = starten(), b = s.b;
  s.inv = {}; s.reihe.fill(0);
  s.geben(b.Stamm, 10);
  s.aktion('herstellen', b.Bretter, 6);
  assert.deepEqual([s.inv[b.Stamm], s.inv[b.Bretter]], [4, 24]);
  s.aktion('herstellen', b.Bretter, 99);
  assert.deepEqual([s.inv[b.Stamm], s.inv[b.Bretter]], [undefined, 40]);
  s.aktion('legen', [b.Bretter, 8]);
  assert.equal(s.reihe[8], b.Bretter);
  assert.equal(s.reihe.filter((x) => x === b.Bretter).length, 1);
  s.geben(101, 100); s.geben(b.Wolle, 9);
  const ruestung = s.rezepte().find((r) => r.id === 116);
  s.aktion('herstellen', ruestung.nr, 5);
  assert.equal(s.inv[116], 1, 'Rüstung mehrfach hergestellt');
  s.leben = 100; s.schaden(20, [0, 0, 0]);
  assert.equal(s.leben, 85);
});

test('Glutgrund: gleiche Welt bei gleicher Startzahl, Arena, Weg und geschlossene Decke', () => {
  const g = new WorldGen(7), c = g.chunk(1024, 0), at = (d, x, y, z) => d[y * 256 + z * 16 + x];
  assert.deepEqual(c, new WorldGen(7).chunk(1024, 0));
  assert.notEqual(at(c, 0, 40, 0), 0);
  assert.equal(at(c, 0, 45, 0), 0);
  for (let i = 0; i < 256; i++) assert.equal(c[118 * 256 + i], BLOCK.Urgestein);
  assert.equal(at(g.chunk(1031, 0), 8, 40, 0), BLOCK.Tiefenlot);
  const arten = new Set();
  for (let x = 1036; x < 1042; x++) for (let z = 4; z < 9; z++) for (const id of g.chunk(x, z)) arten.add(BLOCKS[id].name);
  for (const n of ['Glutgestein', 'Glutkruste', 'Kernader', 'Asche', 'Pilzhut', 'Glutfarn']) assert.ok(arten.has(n), `${n} fehlt`);
});

test('Sternbruch: hinab, Glocke läuten, Grollwurm besiegen, zurück', () => {
  const { engine, errors, run, p, s } = starten(), w = engine.voxel;
  const oben = [...p.position];
  w.set(Math.floor(oben[0]), Math.floor(oben[1] - 1.05), Math.floor(oben[2]), s.b.Tiefenlot);
  run(130);
  assert.ok(s.unten && p.position[0] > 16400, `nicht unten: ${p.position}`);
  run(200);
  assert.ok(!s.lotzeit && s.unten && s.boden && p.position[1] > 41, 'steht nicht auf der Landestelle, oder sofort zurückgereist');
  assert.equal(engine.scene.environment.sunIntensity, 0);
  s.frei = false; s.schaden = () => {};
  p.teleport([16384 + 20.5, 42, 0.5]);
  run(60);
  s.laeuten({ x: 16384, y: 41, z: 0 });
  assert.ok(s.wurm);
  const wurm = engine.script(s.wurm.e, 'Grollwurm'), zustaende = new Set();
  for (let i = 0; i < 1500; i++) { run(1); zustaende.add(wurm.zustand); }
  assert.deepEqual([...zustaende].sort(), ['benommen', 'kreisen', 'stoss', 'zielen']);
  assert.ok(wurm.glieder.every((g) => g.position.every(Number.isFinite)));
  const a = wurm.glieder[1].position, d = wurm.glieder[2].position;
  assert.ok(Math.abs(Math.hypot(a[0] - d[0], a[1] - d[1], a[2] - d[2]) - 1.9) < 0.6, 'Glieder reißen ab');
  wurm.zustand = 'kreisen';
  wurm.treffer(100, [1, 0, 0], wurm.glieder[0]);
  assert.ok(wurm.leben > 860, 'Panzer wirkt nicht');
  wurm.zustand = 'benommen'; wurm.zeit = 0;
  for (let i = 0; i < 12; i++) wurm.treffer(100, [1, 0, 0], wurm.glieder[3]);
  run(3);
  assert.ok(s.sieg && !s.wurm && s.inv[122] === 6);
  assert.equal(engine.scene.findAll('Glied').length, 0);
  p.teleport([16384 + 120.5, 41.95, 0.5]);
  run(200);
  assert.ok(!s.unten && Math.hypot(p.position[0] - oben[0], p.position[2] - oben[2]) < 1, `nicht zurück: ${p.position}`);
  assert.ok(engine.scene.environment.sunIntensity > 0);
  assert.deepEqual(errors, []);
});

test('Sternbruch: Krug bewegt genau einen Wasserblock, Schleuder trifft', () => {
  const { engine, run, p, s } = starten(), w = engine.voxel, [x, , z] = p.position.map(Math.floor), y = 100;
  for (let a = -1; a < 7; a++) for (let c = -1; c < 2; c++) w.set(x + a, y, z + c, BLOCK.Schiefer, false);
  w.set(x + 2, y, z, BLOCK.Wasser, false);
  const o = [x + 0.5, y + 1.9, z + 0.5], d = [2 / Math.hypot(2, 1), -1 / Math.hypot(2, 1), 0];
  s.inv = { 114: 1 };
  s.krug(o, d, 114);
  assert.deepEqual([w.amount(x + 2, y, z), s.inv[115], s.inv[114]], [0, 1, undefined]);
  s.krug(o, d, 115);
  assert.deepEqual([s.inv[114], s.inv[115]], [1, undefined]);
  const feind = s.wesenBauen('Glutspringer', [x + 5.5, y + 2, z + 0.5]);
  run(2);
  const vorher = engine.script(feind, 'Wesen').leben;
  s.schiessen([x + 0.5, y + 2, z + 0.5], [30, 0, 0], true, 20);
  run(20);
  assert.ok(!feind.active || engine.script(feind, 'Wesen').leben < vorher);
});

test('Gegenstände: jeder hat ein eigenes Bild und ein geschlossenes Modell', () => {
  const { s } = starten(), bilder = new Set();
  for (const id of [...Array(24).keys()].map((i) => 100 + i).filter((id) => s.name(id)).concat(201, 202, 203, 204, 205)) {
    const px = itemPixels(id);
    assert.ok(px?.filter(Boolean).length > 60, `Bild ${id}`);
    bilder.add(JSON.stringify(px));
    const { part } = itemModel(id);
    assert.ok(part.indices.length > 600 && part.positions.every((v) => Math.abs(v) <= 0.5001));
  }
  assert.equal(bilder.size, ITEMS.length);
});
