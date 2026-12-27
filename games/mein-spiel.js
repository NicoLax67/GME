// Dein eigenes Spiel. Diese Datei darf deine KI komplett neu schreiben, siehe KI-ANLEITUNG.md.
// Starten: GME.exe, dann "Mein Spiel". Nach jeder Änderung die Seite mit F5 neu laden.
import { Scene } from '../engine/scene.js';

// Skript am Spieler: Sterne zählen, Zeit messen, Ziel erkennen
const REGELN = `
return {
  start() {
    this.sterne = 0;
    this.gesamt = this.scene.findAll('Stern').length;
    this.anfang = [...this.entity.position];
    this.fertig = false;
    this.engine.hud.meldung = 'Sammle alle Sterne und laufe zur Fahne!';
  },
  update(dt) {
    if (this.fertig) return;
    const hud = this.engine.hud, t = this.engine.time;
    if (t > 5) hud.meldung = '';
    hud.Sterne = this.sterne + ' von ' + this.gesamt;
    hud.Zeit = t.toFixed(1).replace('.', ',') + ' s';
    if (this.input.pressed('KeyR')) {
      this.entity.teleport(this.anfang);
      this.engine.body(this.entity).v = [0, 0, 0];
    }
  },
  onTrigger(other) {
    if (this.fertig) return;
    if (other.name.startsWith('Stern')) {
      this.sterne++;
      this.engine.particles.emit(other.position, { count: 40, speed: 5, color: [1, 0.8, 0.2], size: 0.1, lifetime: 0.8 });
      this.engine.audio?.play('pickup');
      this.scene.destroy(other);
    }
    if (other.name === 'Ziel') {
      if (this.sterne < this.gesamt) { this.engine.hud.hinweis = 'Es fehlen noch Sterne'; return; }
      this.fertig = true;
      this.engine.hud.Sterne = this.sterne + ' von ' + this.gesamt;
      this.engine.hud.hinweis = '';
      this.engine.hud.gewonnen = true;
      this.engine.hud.meldung = 'Geschafft! Esc, dann "Nochmal spielen"';
      this.engine.audio?.play('win');
    }
  },
};
`;

export function meinSpiel() {
  const s = new Scene('Mein Spiel');
  Object.assign(s.environment, { sunElevation: 38, sunAzimuth: 60, clouds: 0.5 });
  s.scripts.Regeln = REGELN;

  s.spawn({ name: 'Meer', position: [0, 0, 0], water: { waves: 0.3 } });
  s.spawn({ name: 'Kamera', position: [0, 5, 12], camera: { fov: 62 }, script: { name: 'Verfolgerkamera', params: { ziel: 'Spieler', abstand: 6, neigung: 18 } } });
  s.spawn({
    name: 'Spieler', position: [0, 2.2, 5], scale: 1.8, mesh: { shape: 'figure', color: [0.2, 0.5, 0.9] }, animation: {},
    body: { type: 'dynamic', shape: 'capsule', width: 0.36, mass: 2, friction: 0, restitution: 0, fixedRotation: true, buoyancy: 1.25 },
    script: [{ name: 'Figurensteuerung' }, { name: 'Regeln' }],
  });

  const insel = (name, position, scale) => s.spawn({ name, position, scale, mesh: { color: [0.45, 0.62, 0.32], roughness: 0.9 }, body: { friction: 0.8 } });
  insel('Startinsel', [0, 0, 0], [16, 2, 16]);
  insel('Zielinsel', [0, 0, -34], [14, 2, 14]);
  for (const [x, z] of [[-6, -5], [6, -4], [-5, -38], [5, -39]]) s.spawn({ name: 'Baum', position: [x, 3, z], scale: 4, mesh: { shape: 'tree' } });

  // Schwimmende Flöße: beweglich, der Auftrieb hält sie an der Oberfläche
  for (let i = 0; i < 4; i++) {
    s.spawn({ name: 'Floß', position: [i % 2 ? 1.5 : -1.5, 0.4, -11 - i * 4.4], scale: [4, 0.6, 3.4], mesh: { color: [0.6, 0.42, 0.26], pattern: 'wood' }, body: { type: 'dynamic', mass: 20, buoyancy: 1.9, linearDamping: 0.6, angularDamping: 1.5 } });
  }

  const stern = (i, position) => s.spawn({
    name: `Stern ${i}`, position, scale: [0.6, 0.9, 0.6],
    mesh: { shape: 'crystal', color: [1, 0.8, 0.2], emissive: [1, 0.7, 0.1], emissiveStrength: 2.5 },
    body: { type: 'kinematic', shape: 'sphere', trigger: true }, script: { name: 'Drehen', params: { y: 90 } },
  });
  [[-5, 2, 3], [5, 2, -1], [-1.5, 2, -11], [1.5, 2, -24], [4, 2, -34]].forEach((p, i) => stern(i + 1, p));

  s.spawn({ name: 'Fahnenmast', position: [0, 3, -37], scale: [0.12, 4, 0.12], mesh: { shape: 'cylinder', color: [0.85, 0.85, 0.85], metallic: 1, roughness: 0.3 } });
  s.spawn({ name: 'Fahne', position: [0.75, 4.5, -37], scale: [1.4, 0.8, 0.06], mesh: { color: [0.9, 0.2, 0.2] } });
  s.spawn({ name: 'Ziel', position: [0, 2.2, -37], scale: [2.4, 2.4, 2.4], body: { type: 'static', trigger: true } });
  return s;
}
