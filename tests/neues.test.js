// Tests für Himmelskapsel, Nova, Verbände, Windfeld und gemeinsames Bauen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine, Scene, v3 } from '../engine/index.js';
import { nebelring } from '../games/nebelring.js';
import { sternbruch } from '../games/sternbruch.js';

function setup(scene, network) {
  const errors = [], engine = new Engine({ log: { error: (m) => errors.push(m) }, network });
  engine.load(Scene.deserialize(JSON.parse(JSON.stringify(scene.serialize()))));
  engine.play();
  return { engine, errors, run: (n) => { for (let i = 0; i < n; i++) { engine.step(); engine.input.consume(); } } };
}

test('Nebelring: Verband, Nova, Windfeld, Himmelskapsel und Deckung der Rivalen', () => {
  const { engine, run, errors } = setup(nebelring()), s = engine.scene, p = s.find('Spieler');
  run(5);
  s.findAll('Rivale').forEach((e, i) => { if (i) s.destroy(e); });
  const g = s.find('Rivale Arvo'), k = engine.script(p, 'Kaempfer'), gk = engine.script(g, 'Kaempfer');
  p.teleport([-70, 7, 78]);
  run(90);
  k.leben = 40;
  k.heilen();
  run(130);
  assert.ok(k.leben >= 84 && k.verbaende === 0, `Leben ${k.leben}`);
  // Nova trifft auch durch die Explosion
  k.waffen = [{ art: 'Nova', stufe: 0, schuss: 2 }];
  k.nr = 0;
  g.teleport([-70, p.position[1], 68]);
  run(1);
  const vorher = gk.leben + gk.schild;
  k.schiessen(v3.add(g.position, [0, -0.4, 0]));
  assert.equal(s.findAll('Geschoss').length, 1);
  run(60);
  assert.equal(s.findAll('Geschoss').length, 0);
  assert.ok(!g.active || gk.leben + gk.schild < vorher, 'Nova ohne Wirkung');
  // Rivale zieht unter Beschuss eine Wand hoch
  if (g.active) {
    const r = engine.script(g, 'Rivale');
    r.params.koennen = 1.2; gk.energie = 50; gk.angreifer = p; gk.leben = 70; r.letztes = 100; r.deckung = -1;
    g.teleport(v3.add(p.position, [0, 0, -14]));
    const zahl = s.findAll('Lichtwand').length; // nach dem Treffer steht oft schon eine
    r.schuetzen(1 / 60);
    assert.equal(s.findAll('Lichtwand').length, zahl + 1);
  }
  const feld = s.findAll('Windfeldplatte')[0].position;
  p.teleport(v3.add(feld, [0, 1.2, 0]));
  run(75);
  assert.ok(p.position[1] > feld[1] + 8, 'nicht hochgeschleudert');
  assert.equal(engine.script(p, 'Figurensteuerung').gleiten, true);
  engine.script(s.find('Spielleiter'), 'Runde').himmelskapsel();
  const c = s.findAll('Kapsel Himmel')[0], y = c.position[1];
  run(540);
  assert.ok(y - c.position[1] > 65, 'Kapsel hängt in der Luft');
  assert.deepEqual(errors, []);
});

// Netz ohne Server: Nachrichten gehen direkt an die andere Seite.
class Netz {
  connected = true; players = new Set(); hoerer = new Set(); socket = { bufferedAmount: 0 }; gesendet = [];
  constructor(id) { this.id = id; }
  on(f) { this.hoerer.add(f); return () => this.hoerer.delete(f); }
  melde(m) { for (const f of [...this.hoerer]) f(m); }
  send(art, daten) { this.gesendet.push(art); this.andere?.melde({ typ: 'daten', id: this.id, art, daten: JSON.parse(JSON.stringify(daten)) }); }
  update() {}
}

test('Sternbruch: gemeinsam bauen, Neue bekommen den Stand, Unsinn wird verworfen', () => {
  const na = new Netz(1), nb = new Netz(2), a = setup(sternbruch(), na), s = a.engine.script(a.engine.scene.find('Spieler'), 'Bauspieler');
  a.run(60);
  assert.ok(s.bereit && s.gemeinsam);
  const [x, , z] = s.heim.map(Math.floor), w = a.engine.voxel;
  s.aendern(x, 90, z, w.block.Ziegel);
  // B kommt später dazu
  const b = setup(sternbruch(), nb);
  na.andere = nb; nb.andere = na; nb.players.add(1); na.players.add(2);
  na.melde({ typ: 'neu', id: 2 });
  a.run(5);
  b.run(60);
  assert.equal(b.engine.voxel.get(x, 90, z), w.block.Ziegel);
  s.aendern(x, 91, z, w.block.Glas);
  assert.equal(b.engine.voxel.get(x, 91, z), w.block.Glas);
  for (const daten of [[x, 500, z, 1], [x, 92, z, 9999], ['1', 2, 3, 4], null, [0.5, 1, 1, 1]]) na.send('block', daten);
  for (const daten of [{ k: '__proto__', l: [1, 1] }, { k: '0,0', l: ['x', 1] }, {}, null]) na.send('bloecke', daten);
  assert.equal(b.engine.voxel.get(x, 92, z), 0);
  assert.deepEqual([...a.errors, ...b.errors], []);
});
