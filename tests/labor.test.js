// Wasser-Labor, "Mein Spiel" und die Beispiele aus KI-ANLEITUNG.md.
import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { BUILTIN_SCRIPTS, Engine, Scene, quat, v3 } from '../engine/index.js';
import { wasserlabor } from '../games/wasserlabor.js';
import { meinSpiel } from '../games/mein-spiel.js';

function setup(scene) {
  const errors = [], engine = new Engine({ log: { error: (m) => errors.push(m) } });
  engine.load(scene);
  engine.play();
  return { engine, errors, run: (n) => { for (let i = 0; i < n; i++) { engine.step(); engine.input.consume(); } } };
}

for (const [nr, name] of ['Dammbruch', 'Wasserfall', 'Treppe', 'Röhren'].entries()) {
  test(`Wasser-Labor, ${name}: dicht bis zur Öffnung, danach geht nichts verloren`, () => {
    const { engine, errors, run } = setup(wasserlabor());
    run(40);
    const l = engine.script(engine.scene.find('Kamera'), 'Wasserlabor');
    assert.ok(l?.fertig, errors.join());
    l.aufbauen(nr);
    const vorher = l.menge();
    assert.ok(vorher > 50, `nur ${vorher}`);
    for (const [x, y, z] of l.tor) l.w.flow.wake(x, 96 + y, z); // Wasser an der Schleuse prüfen lassen
    run(24);
    assert.equal(l.menge(), vorher);
    assert.equal(l.w.flow.drops.length, 0, 'undicht');
    l.schleuse();
    let gefallen = 0;
    for (let i = 0; i < 12; i++) { run(10); gefallen += l.w.flow.drops.length; assert.equal(l.menge(), vorher); }
    assert.ok(l.tor.some(([x, y, z]) => l.w.amount(x, 96 + y, z)) || gefallen, 'nichts fließt');
    assert.deepEqual(errors, []);
  });
}

test('Mein Spiel: Flöße schwimmen, Ziel gewinnt erst mit allen Sternen', () => {
  const { engine, errors, run } = setup(meinSpiel()), s = engine.scene, ich = s.find('Spieler');
  run(240);
  for (const f of s.findAll('Floß')) assert.ok(f.position[1] > -0.5 && f.position[1] < 1.2, `Floß bei ${f.position[1]}`);
  const ziel = [...s.find('Ziel').position];
  ich.teleport(ziel); run(3);
  assert.ok(!engine.hud.gewonnen);
  for (const st of s.findAll('Stern')) { ich.teleport(st.position); run(3); }
  ich.teleport([0, 2.2, 5]); run(3);
  assert.equal(engine.hud.Sterne, '5 von 5');
  ich.teleport(ziel); run(3);
  assert.ok(engine.hud.gewonnen);
  assert.deepEqual(errors, []);
});

test('KI-Anleitung: jedes Beispiel läuft', async () => {
  const text = fs.readFileSync(new URL('../KI-ANLEITUNG.md', import.meta.url), 'utf8').replace(/\r/g, '');
  const code = [...text.matchAll(/```js\n([\s\S]*?)```/g)].map((m) => m[1]);
  assert.ok(code.length >= 6, `${code.length} Beispiele`);
  for (const c of code) {
    if (c.includes('export function')) { // ganze Spieldatei
      const f = new Function('Scene', 'quat', 'v3', `${c.replace(/^import .*$/gm, '').replace('export function meinSpiel', 'return function meinSpiel')}`);
      const { errors, run } = setup(f(Scene, quat, v3)());
      run(120);
      assert.deepEqual(errors, []);
    } else if (/^return \{/.test(c)) { // Skript
      const s = new Scene();
      s.scripts.Probe = c;
      s.spawn({ name: 'Welt', voxel: { seed: 1 } });
      s.spawn({ name: 'Boden', position: [0, -0.5, 0], scale: [20, 1, 20], body: {} });
      s.spawn({ name: 'Spieler', position: [0, 1, 0], body: { type: 'dynamic' }, mesh: {} });
      s.spawn({ name: 'Probe', position: [2, 1, 0], mesh: {}, body: { type: 'kinematic' }, script: { name: 'Probe' } });
      const { engine, errors, run } = setup(s);
      run(90);
      engine.input.press('KeyE'); engine.input.press('Mouse0'); run(3);
      assert.deepEqual(errors, [], c.slice(0, 80));
    } else { // Bausteine mit s
      const s = new Scene();
      new Function('s', 'quat', 'v3', c)(s, quat, v3);
      const { errors, run } = setup(s);
      run(30);
      assert.deepEqual(errors, [], c.slice(0, 80));
    }
  }
  for (const n of Object.keys(BUILTIN_SCRIPTS)) assert.ok(text.includes(n), `Skript ${n} fehlt in der Anleitung`);
});
