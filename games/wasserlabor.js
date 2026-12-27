// Wasser-Labor: vier Versuche mit dem begrenzten Blockwasser, dazu freies Bauen.
import { Scene } from '../engine/scene.js';

const source = (fn) => { const s = fn.toString(); return s.slice(s.indexOf('{') + 1, s.lastIndexOf('}')).replace(/^\n/, '').replace(/^ {2}/gm, ''); };
/* global v3, quat */

function Wasserlabor() {
  // Hängt an der Kamera: fliegen, Blöcke setzen, Versuche aufbauen und die Schleuse öffnen.
  const X = 32, Y = 24, Z = 24, BODEN = 96; // Größe des Beckens in Blöcken und Höhe des Bodens
  const VERSUCHE = ['Dammbruch', 'Wasserfall', 'Treppe', 'Verbundene Röhren', 'Freies Bauen'];
  return {
    start() {
      this.w = this.engine.voxel;
      Object.assign(this, { nr: 0, wahl: 0, yaw: 0, pitch: -34, fertig: false, pause: 0, messen: 0, platsch: 0, tor: [] });
      const b = this.w.block;
      this.leiste = [[115, b.Wasser], [b.Schiefer, b.Schiefer], [b.Glas, b.Glas], [b.Bretter, b.Bretter], [b.Leuchtstein, b.Leuchtstein]]; // [Bild, Block]
      this.engine.handytasten = [['Neu füllen', 'KeyT'], ['Versuch', 'KeyR'], ['Schleuse', 'KeyE'], ['Hoch', 'Space'], ['Setzen', 'Mouse2'], ['Abbau', 'Mouse0'], ['Runter', 'KeyC'], ['Schnell', 'ShiftLeft', true]];
      this.entity.teleport([X / 2, BODEN + 21, Z + 11], quat.fromEuler([this.pitch, this.yaw, 0]));
    },

    // Bauplan eines Versuchs: Schlüssel "x,y,z" -> Block. y = 0 ist der Boden.
    plan(nr) {
      const b = this.w.block, p = new Map(), tor = [];
      const kasten = (x0, y0, z0, x1, y1, z1, id) => { for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) p.set(`${x},${y},${z}`, id); };
      const schleuse = (...k) => { kasten(...k, b.Kupferblock); for (let x = k[0]; x <= k[3]; x++) for (let y = k[1]; y <= k[4]; y++) for (let z = k[2]; z <= k[5]; z++) tor.push([x, y, z]); };
      kasten(0, 0, 0, X - 1, 0, Z - 1, b.Marmorziegel);
      for (const x of [0, X - 1]) kasten(x, 1, 0, x, 6, Z - 1, b.Marmorziegel);
      kasten(0, 1, 0, X - 1, 6, 0, b.Marmorziegel);
      kasten(1, 1, Z - 1, X - 2, 6, Z - 1, b.Glas); // vorn durchsichtig
      if (nr === 0) { // hohes Wasser hinter einer Wand, davor Pfeiler
        kasten(1, 1, 1, 8, 5, Z - 2, b.Wasser);
        schleuse(9, 1, 1, 9, 6, Z - 2);
        for (const x of [15, 21]) for (const z of [5, 11, 17]) kasten(x, 1, z, x + 1, 4, z + 1, b['Glatter Schiefer']);
      }
      if (nr === 1) { // Becken in der Höhe mit drei Öffnungen
        kasten(1, 14, 3, 9, 18, 20, b['Glatter Schiefer']);
        kasten(2, 15, 4, 8, 18, 19, b.Wasser);
        for (const z of [5, 10, 15]) schleuse(9, 15, z, 9, 17, z + 2);
      }
      if (nr === 2) { // Stufen, von oben nach unten überströmt
        for (let i = 0; i < 6; i++) {
          kasten(1 + i * 4, 1, 7, 4 + i * 4, 12 - i * 2, 16, b.Mauerwerk);
          for (const z of [6, 17]) kasten(1 + i * 4, 1, z, 4 + i * 4, 14 - i * 2, z, b.Glas);
        }
        kasten(1, 13, 6, 4, 18, 17, b.Glas);
        kasten(2, 13, 7, 3, 17, 16, b.Wasser);
        schleuse(4, 13, 7, 4, 17, 16);
      }
      if (nr === 3) { // drei Säulen, unten verbunden: Das Wasser steigt überall gleich hoch
        kasten(5, 1, 8, 26, 14, 15, b.Glas);
        for (const x of [6, 13, 20]) kasten(x, 2, 9, x + 5, 14, 14, 0);
        kasten(19, 2, 9, 19, 3, 14, 0);
        kasten(6, 2, 9, 11, 14, 14, b.Wasser);
        schleuse(12, 2, 9, 12, 3, 14);
      }
      return { p, tor };
    },

    aufbauen(nr) {
      const w = this.w, f = w.flow, { p, tor } = this.plan(nr);
      f.drops.length = f.splashes.length = 0;
      f.active.clear();
      f.landed.clear();
      w.edit((setze) => {
        for (let x = 0; x < X; x++) for (let z = 0; z < Z; z++) for (let y = Y; y >= 0; y--) {
          const soll = p.get(`${x},${y},${z}`) ?? 0, h = BODEN + y, nass = soll === w.block.Wasser;
          if (w.get(x, h, z) !== soll || (nass && w.amount(x, h, z) < 8)) setze(x, h, z, soll);
        }
      });
      Object.assign(this, { nr, tor, offen: false });
      this.sagen(tor.length ? `${VERSUCHE[nr]}: Öffne die Schleuse (E)` : `${VERSUCHE[nr]}: Setze Wasser und Blöcke (rechte Maustaste)`);
    },
    schleuse() {
      if (this.offen || !this.tor.length) { this.sagen('Neu füllen mit T, nächster Versuch mit R'); return; }
      this.offen = true;
      this.w.edit((setze) => { for (const [x, y, z] of this.tor) setze(x, BODEN + y, z, 0, true); });
      this.engine.audio?.play('splash', { volume: 0.8, pitch: 0.6 });
      this.engine.hud.meldung = '';
    },
    sagen(t) { this.engine.hud.meldung = t; this.ende = this.engine.time + 5; },

    // Alles Wasser im Becken in ganzen Blöcken, auch das, was gerade fällt
    menge() {
      let n = 0;
      for (let x = 0; x < X; x++) for (let z = 0; z < Z; z++) for (let y = 0; y <= Y; y++) n += this.w.amount(x, BODEN + y, z);
      for (const d of this.w.flow.drops) n += d.amount;
      return n / 8;
    },

    update(dt) {
      const e = this.entity, w = this.w, input = this.input, hud = this.engine.hud, t = this.engine.time;
      if (!this.engine.renderer) w.stream([16, 0, 12], 2); // ohne Bild (Tests) lädt niemand sonst
      if (!this.fertig) {
        hud.meldung = 'Das Labor wird aufgebaut …';
        if (![0, 16, 31].every((x) => w.loaded(x, 0) && w.loaded(x, 23))) return;
        this.fertig = true;
        this.aufbauen(0);
      }
      if (hud.meldung && t > this.ende) hud.meldung = '';

      // Umsehen und fliegen
      this.yaw -= input.mouse.dx * 0.13;
      this.pitch = Math.max(-89, Math.min(89, this.pitch - input.mouse.dy * 0.13));
      e.rotation = quat.fromEuler([this.pitch, this.yaw, 0]);
      const [x, y] = input.axis(), hoch = input.held('Space', 'Pad0') - input.held('KeyC', 'ControlLeft', 'Pad1');
      const weg = quat.rotate(quat.fromEuler([0, this.yaw, 0]), [x, hoch, -y]);
      const p = v3.addScaled(e.position, weg, (input.held('ShiftLeft', 'Pad10') ? 24 : 10) * dt);
      const von = [-30, BODEN - 6, -30], bis = [X + 30, BODEN + 27, Z + 30];
      e.position = p.map((c, i) => Math.max(von[i], Math.min(bis[i], c)));

      for (let i = 0; i < this.leiste.length; i++) if (input.pressed(`Digit${i + 1}`)) this.wahl = i;
      if (input.mouse.wheel) this.wahl = (this.wahl + input.mouse.wheel + this.leiste.length * 9) % this.leiste.length;
      if (input.pressed('KeyE', 'Pad3')) this.schleuse();
      if (input.pressed('KeyT', 'Pad2')) this.aufbauen(this.nr);
      if (input.pressed('KeyR', 'Pad5')) this.aufbauen((this.nr + 1) % VERSUCHE.length);
      this.pause -= dt;
      if (this.pause <= 0 && input.held('Mouse0', 'Mouse2')) { this.werken(input.held('Mouse2')); this.pause = 0.14; }

      w.tick(t); // ohne diesen Aufruf steht das Wasser still
      this.spritzer();
      if ((this.messen -= dt) <= 0) { this.messen = 0.5; hud['Wasser im Becken'] = `${this.menge().toFixed(1).replace('.', ',')} Blöcke`; }
      hud.Versuch = `${this.nr + 1} von ${VERSUCHE.length}: ${VERSUCHE[this.nr]}`;
      hud.schnell = this.leiste.map(([bild], i) => [bild, '', i === this.wahl]);
      hud.fadenkreuz = ' ';
    },

    werken(setzen) {
      const w = this.w, b = w.block, ziel = w.raycast(this.entity.position, quat.rotate(this.entity.rotation, [0, 0, -1]), 60);
      if (!ziel || ziel.x < 0 || ziel.x >= X || ziel.z < 0 || ziel.z >= Z || ziel.y < BODEN) return;
      if (!setzen) { if (ziel.y > BODEN) w.set(ziel.x, ziel.y, ziel.z, 0); return; }
      const [x, y0, z] = v3.add([ziel.x, ziel.y, ziel.z], ziel.normal), id = this.leiste[this.wahl][1];
      let y = y0;
      if (id === b.Wasser) while (w.amount(x, y, z) === 8 && y < BODEN + Y) y++; // auf volles Wasser obendrauf
      if (x < 0 || x >= X || z < 0 || z >= Z || y > BODEN + Y || w.solid(x, y, z)) return;
      w.set(x, y, z, id);
    },

    spritzer() {
      for (const s of this.w.flow.splashes.splice(0)) {
        const ort = [s.x + 0.5, s.y + 0.06, s.z + 0.5], wucht = Math.min(3.5, Math.sqrt(s.fall)) * (0.7 + s.amount / 16);
        this.engine.particles.emit(ort, { count: Math.round(8 + 10 * wucht), speed: 1.6 + 1.7 * wucht, spread: 0.65, gravity: -13, lifetime: 0.55 + 0.12 * wucht, size: 0.07, color: [0.78, 0.9, 1], brightness: 0.9 });
        if (this.engine.time > this.platsch) { this.platsch = this.engine.time + 0.16; this.engine.audio?.play('splash', { position: ort, volume: 0.35, pitch: 0.85 + Math.random() * 0.5 }); }
      }
    },
  };
}

export function wasserlabor() {
  const s = new Scene('Wasser-Labor');
  Object.assign(s.environment, { zenith: [0.24, 0.42, 0.78], horizon: [0.86, 0.87, 0.9], sunIntensity: 4.6, sunElevation: 48, sunAzimuth: 35, clouds: 0.4, fogDensity: 0.002, bloom: 0.06 });
  s.scripts.Wasserlabor = source(Wasserlabor);
  s.spawn({ name: 'Welt', voxel: { seed: 4711 } });
  s.spawn({ name: 'Kamera', position: [16, 117, 35], euler: [-34, 0, 0], camera: { fov: 65 }, script: { name: 'Wasserlabor' } });
  return s;
}
