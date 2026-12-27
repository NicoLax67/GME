// "Nebelring": eigenes Battle Royale. 20 Kämpfer, Beutekapseln, Lichtwände zum Bauen, ein Ring, der sich schließt.
import { Scene } from '../engine/scene.js';
import { random, terrainOf } from '../engine/terrain.js';
import { auto } from './bausteine.js';

// Skripte stehen als normale Funktionen hier und werden als Quelltext in der Szene gespeichert.
const source = (fn) => { const s = fn.toString(); return s.slice(s.indexOf('{') + 1, s.lastIndexOf('}')).replace(/^\n/, '').replace(/^ {2}/gm, ''); };
/* global v3, quat */

function Runde() {
  // Spielleiter: Ring, Rangliste, Anzeige.
  return {
    defaults: { groesse: 205 },
    start() {
      this.phasen = [[205, 25, 1], [130, 35, 25], [80, 30, 25], [48, 25, 20], [26, 20, 18], [11, 15, 15], [0.5, 10, 25]]; // Radius, Wartezeit, Schließzeit
      this.phase = 0;
      this.ring = { x: 0, z: 0, r: this.params.groesse };
      this.von = { ...this.ring };
      this.ziel = this.neuesZiel();
      this.timer = this.phasen[0][1];
      this.schliesst = false;
      this.wand = this.scene.find('Nebelwand');
      this.lebend = [this.scene.find('Spieler'), ...this.scene.findAll('Rivale')];
      this.anzahl = this.lebend.length;
      this.spuren = [];
      this.meldungen = [];
      this.kills = 0;
      this.text('Steuere den Gleiter mit WASD und lande bei einer leuchtenden Kapsel', 9);
    },
    text(t, dauer) { this.engine.hud.meldung = t; this.ende = this.engine.time + dauer; },
    neuesZiel() {
      const r = this.phasen[Math.min(this.phase + 1, this.phasen.length - 1)][0], spiel = Math.max(0, this.ring.r - r) * 0.7;
      for (let i = 0; i < 60; i++) { // Zielkreis soll auf Land liegen
        const w = Math.random() * Math.PI * 2, d = Math.random() * spiel, x = this.ring.x + Math.cos(w) * d, z = this.ring.z + Math.sin(w) * d;
        if (this.engine.groundHeight(x, z) > 2) return { x, z, r };
      }
      return { x: this.ring.x, z: this.ring.z, r };
    },
    draussen(p) { return Math.hypot(p[0] - this.ring.x, p[2] - this.ring.z) > this.ring.r; },
    besiegt(opfer, taeter) {
      const i = this.lebend.indexOf(opfer);
      if (i < 0) return;
      const platz = this.lebend.length, spieler = opfer.name === 'Spieler';
      this.lebend.splice(i, 1);
      this.meldungen.push([`${taeter ? taeter.name : 'Der Nebel'} besiegt ${opfer.name}`, this.engine.time + 6]);
      this.spuren.push({ bis: this.engine.time + 8, e: this.scene.spawn({
        name: 'Besiegt', position: opfer.position, rotation: opfer.rotation, scale: opfer.scale, mesh: opfer.get('mesh'), animation: { clip: 'Umfallen', loop: false },
      }) });
      this.engine.particles.emit(opfer.position, { count: 70, speed: 5, color: [0.4, 0.9, 1], size: 0.12, lifetime: 1.2 });
      if (taeter?.name === 'Spieler') { this.kills++; this.engine.audio?.play('checkpoint'); }
      if (spieler) {
        this.engine.hud.gewonnen = true;
        this.text(`Platz ${platz} von ${this.anzahl}, ${this.kills} besiegt. ${this.bestwert(platz)}. Esc öffnet das Menü für eine neue Runde.`, 1e9);
        const kamera = this.engine.script(this.scene.find('Kamera'), 'Verfolgerkamera'), zeigt = taeter ?? this.lebend[0]; // zuschauen
        if (kamera && zeigt) kamera.params.ziel = zeigt.name;
        this.engine.audio?.play('fail');
      } else if (this.lebend.length === 1 && this.lebend[0].name === 'Spieler') {
        this.engine.hud.gewonnen = true;
        this.text(`Du bist der Letzte im Ring! ${this.kills} besiegt. ${this.bestwert(1)}.`, 1e9);
        this.engine.audio?.play('win');
        for (let k = 0; k < 6; k++) this.engine.particles.emit(v3.add(this.lebend[0].position, [Math.sin(k) * 6, 6 + k, Math.cos(k) * 6]), { count: 200, speed: 9, gravity: -4, lifetime: 2.5, color: [Math.random(), Math.random(), 1], size: 0.2 });
      }
    },
    himmelskapsel() {
      const w = Math.random() * Math.PI * 2, d = Math.random() * this.ziel.r * 0.5, x = this.ziel.x + Math.cos(w) * d, z = this.ziel.z + Math.sin(w) * d, boden = Math.max(this.engine.groundHeight(x, z) ?? 0, this.engine.waterHeight(x, z) ?? 0);
      const e = this.scene.spawn({
        name: `Kapsel Himmel ${this.phase}`, position: [x, boden + 75, z], scale: [1.5, 1.8, 1.5], mesh: { shape: 'capsule', color: [0.95, 0.3, 0.7], metallic: 0.6, roughness: 0.2, pattern: 'grid', emissive: [1, 0.25, 0.7], emissiveStrength: 6 },
        light: { color: [1, 0.3, 0.7], intensity: 14, range: 14 }, particles: { rate: 25, lifetime: 1.6, speed: 2, size: 0.14, color: [1, 0.35, 0.8], brightness: 4 }, script: { name: 'Kapsel', params: { stufe: 3, boden: boden + 1.1 } },
      });
      this.scene.spawn({ name: 'Lichtsäule', parent: e, position: [0, 30, 0], scale: [0.35, 60, 0.35], mesh: { shape: 'cylinder', color: [1, 0.4, 0.8], emissive: [1, 0.3, 0.75], emissiveStrength: 4, opacity: 0.3, castShadow: false } });
      for (const o of this.lebend) (this.engine.script(o, 'Rivale') ?? this.engine.script(o, 'Schuetze'))?.kapseln?.push(e);
    },
    bestwert(platz) { // bleibt im Browser gespeichert
      let b = { runden: 0, siege: 0, platz: 99, besiegt: 0 };
      try { b = { ...b, ...JSON.parse(globalThis.localStorage?.getItem('gme-nebelring') ?? '{}') }; } catch { /* beschädigt: neu beginnen */ }
      b = { runden: b.runden + 1, siege: b.siege + (platz === 1), platz: Math.min(b.platz, platz), besiegt: Math.max(b.besiegt, this.kills) };
      try { globalThis.localStorage?.setItem('gme-nebelring', JSON.stringify(b)); } catch { /* ohne Speicher */ }
      return `Bisher: ${b.siege} ${b.siege === 1 ? 'Sieg' : 'Siege'} in ${b.runden} ${b.runden === 1 ? 'Runde' : 'Runden'}, bester Platz ${b.platz}`;
    },
    spur(von, bis, farbe) { // kurzer Leuchtstrich eines Schusses
      const d = v3.sub(bis, von), l = v3.len(d);
      if (l < 1) return;
      this.spuren.push({ bis: this.engine.time + 0.06, e: this.scene.spawn({
        name: 'Leuchtspur', position: v3.lerp(von, bis, 0.5), rotation: quat.look(d), scale: [0.03, 0.03, l], mesh: { color: farbe, emissive: farbe, emissiveStrength: 5, castShadow: false },
      }) });
    },
    update(dt) {
      const hud = this.engine.hud, spieler = this.scene.find('Spieler');
      this.timer -= dt;
      if (this.schliesst) {
        const k = Math.min(1, 1 - this.timer / this.phasen[this.phase][2]);
        for (const a of ['x', 'z', 'r']) this.ring[a] = this.von[a] + (this.ziel[a] - this.von[a]) * k;
        if (k >= 1 && this.phase < this.phasen.length - 1) {
          this.phase++;
          this.schliesst = false;
          this.timer = this.phasen[this.phase][1];
          this.ziel = this.neuesZiel();
        }
      } else if (this.timer <= 0) {
        this.schliesst = true;
        this.von = { ...this.ring };
        this.timer = this.phasen[this.phase][2];
        if (this.phase < this.phasen.length - 1) { this.text('Der Nebelring schließt sich! Eine Himmelskapsel fällt im neuen Ring.', 4); this.himmelskapsel(); }
      }
      if (this.wand) {
        this.wand.position = [this.ring.x, 30, this.ring.z];
        this.wand.scale = [this.ring.r * 2, 160, this.ring.r * 2];
      }
      this.takt = (this.takt ?? 0) + dt;
      if (this.takt > 1) {
        this.takt = 0;
        for (const e of [...this.lebend]) if (this.draussen(e.position)) this.engine.script(e, 'Kaempfer')?.schaden(2 + this.phase * 2, null, true);
      }
      this.spuren = this.spuren.filter((s) => this.engine.time < s.bis || (this.scene.destroy(s.e), false));
      this.meldungen = this.meldungen.filter((m) => this.engine.time < m[1]).slice(-4);
      if (this.engine.time > this.ende) hud.meldung = '';
      hud['Übrig'] = this.lebend.length;
      hud.Besiegt = this.kills;
      hud.Ring = `${this.schliesst ? 'schließt' : 'ruht'} ${Math.max(0, Math.ceil(this.timer))} s`;
      hud.ticker = this.meldungen.map((m) => m[0]);
      const p = spieler?.position ?? [0, 0, 0], kamera = this.scene.find('Kamera');
      hud.nebel = !!spieler && this.draussen(p);
      hud.karte = {
        ich: [p[0], p[2], kamera ? quat.toEuler(kamera.rotation)[1] : 0].map((v) => Math.round(v * 2) / 2),
        ring: [this.ring.x, this.ring.z, this.ring.r].map(Math.round), ziel: [this.ziel.x, this.ziel.z, this.ziel.r].map(Math.round),
      };
    },
  };
}

function Kaempfer() {
  // Leben, Schild, Waffen und Schüsse. Benutzen Spieler und Rivalen gleichermaßen.
  const WAFFEN = {
    Funke: { schaden: 21, pause: 0.26, magazin: 14, streuung: 0.9, weite: 90, laden: 1.1 },
    Hagel: { schaden: 14, pause: 0.095, magazin: 32, streuung: 2, weite: 110, laden: 1.7, dauer: true },
    Donner: { schaden: 10, pause: 0.85, magazin: 6, streuung: 5, weite: 38, laden: 2, kugeln: 9 },
    Falke: { schaden: 82, pause: 1.35, magazin: 4, streuung: 0.12, weite: 320, laden: 2.3 },
    Nova: { schaden: 74, pause: 1.1, magazin: 2, streuung: 0.4, weite: 140, laden: 2.8, geschoss: 38 },
  };
  const STUFEN = [['einfach', [0.8, 0.85, 0.9]], ['gut', [0.15, 0.85, 0.75]], ['stark', [1, 0.55, 0.12]], ['meisterhaft', [0.95, 0.2, 0.55]]];
  return {
    start() {
      this.leben = 100;
      this.schild = 0;
      this.energie = 60;
      this.verbaende = 1;
      this.heilt = 0;
      this.waffen = [];
      this.nr = 0;
      this.pause = 0;
      this.laden = 0;
      this.runde = this.engine.script(this.scene.find('Spielleiter'), 'Runde');
      this.modell = this.scene.spawn({ name: 'Waffe', parent: this.entity, position: [0.1, 0.27, -0.34], scale: 0.56, mesh: { shape: 'blaster', color: [0.8, 0.85, 0.9] } });
      this.nehmen('Funke', 0);
    },
    get waffe() { return this.waffen[this.nr]; },
    werte(w) { return WAFFEN[w.art]; },
    nehmen(art, stufe) {
      const alt = this.waffen.findIndex((w) => w.art === art);
      if (alt >= 0) {
        if (this.waffen[alt].stufe >= stufe) return false;
        this.waffen[alt] = { art, stufe, schuss: WAFFEN[art].magazin };
        this.nr = alt;
      } else {
        this.waffen.push({ art, stufe, schuss: WAFFEN[art].magazin });
        this.nr = this.waffen.length - 1;
      }
      this.zeigen();
      return true;
    },
    wechseln(nr) { if (this.waffen[nr] && nr !== this.nr) { this.nr = nr; this.laden = 0; this.pause = 0.25; this.zeigen(); } },
    zeigen() { this.modell.get('mesh').color = STUFEN[this.waffe.stufe][1]; this.modell.scale = [0.56, 0.56, { Funke: 0.42, Hagel: 0.62, Donner: 0.56, Falke: 0.85, Nova: 0.74 }[this.waffe.art]]; },
    beute(mindestens = 0) {
      const r = Math.random(), stufe = Math.max(mindestens, r < 0.4 ? 0 : r < 0.72 ? 1 : r < 0.92 ? 2 : 3), art = ['Hagel', 'Donner', 'Falke', 'Nova', 'Hagel', 'Donner', 'Falke'][Math.floor(Math.random() * 7)], verband = mindestens || Math.random() < 0.5 ? 1 : 0;
      this.verbaende = Math.min(5, this.verbaende + verband);
      this.nehmen(art, stufe);
      this.schild = Math.min(100, this.schild + 50);
      this.energie = Math.min(300, this.energie + 60);
      return `${art} (${STUFEN[stufe][0]}), +50 Schild, +60 Energie${verband ? ', +1 Verband' : ''}`;
    },
    heilen() { // dauert zwei Sekunden, ein Treffer bricht ab
      if (this.heilt > 0 || this.verbaende < 1 || this.leben >= 100) return;
      this.heilt = 2;
      this.engine.audio?.play('reload', { position: this.entity.position, pitch: 0.7 });
    },
    nachladen() {
      if (this.laden > 0 || this.waffe.schuss >= this.werte(this.waffe).magazin) return;
      this.laden = this.werte(this.waffe).laden;
      this.engine.audio?.play('reload', { position: this.entity.position });
    },
    // Schießt von der Waffe zum anvisierten Punkt. zusatz: Streuung in Grad obendrauf, faktor: Schadensanteil.
    schiessen(ziel, zusatz = 0, faktor = 1) {
      if (this.pause > 0 || this.laden > 0 || this.heilt > 0) return false;
      const w = this.waffe, t = this.werte(w), e = this.entity;
      if (w.schuss <= 0) { this.nachladen(); return false; }
      w.schuss--;
      this.pause = t.pause;
      const von = v3.add(e.position, quat.rotate(e.rotation, [0.18, 0.5, -0.9])), farbe = STUFEN[w.stufe][1], grund = v3.norm(v3.sub(ziel, v3.add(e.position, [0, 0.5, 0])));
      let getroffen = 0;
      if (t.geschoss) {
        const s = ((t.streuung + zusatz * 0.5) * Math.PI) / 180, d = v3.norm(v3.add(grund, [(Math.random() - 0.5) * s, (Math.random() - 0.5) * s, (Math.random() - 0.5) * s]));
        const g = this.scene.spawn({ name: 'Geschoss', position: v3.add(e.position, [0, 0.5, 0]), scale: 0.26, mesh: { shape: 'sphere', color: farbe, emissive: farbe, emissiveStrength: 9, castShadow: false }, light: { color: farbe, intensity: 12, range: 9 }, particles: { rate: 90, lifetime: 0.6, speed: 0.6, size: 0.16, color: farbe, brightness: 4 }, script: { name: 'Geschoss' } });
        Object.assign(g, { v: v3.scale(d, t.geschoss), von: e, wucht: t.schaden * [1, 1.1, 1.22, 1.35][w.stufe] * faktor });
        this.engine.audio?.play('boost', { position: e.name === 'Spieler' ? null : von, volume: 0.7 });
        if (w.schuss <= 0) this.nachladen();
        return 0;
      }
      for (let i = 0; i < (t.kugeln ?? 1); i++) {
        const s = ((t.streuung + zusatz) * Math.PI) / 180, zufall = () => (Math.random() + Math.random() - 1) * s;
        const d = v3.norm(v3.add(grund, [zufall(), zufall(), zufall()]));
        const start = v3.add(e.position, [0, 0.5, 0]), hit = this.engine.physics.raycast(start, d, t.weite, (b) => b.user !== e);
        const ende = hit?.point ?? v3.addScaled(start, d, t.weite);
        if (i < 3) this.runde.spur(von, ende, farbe);
        if (!hit) continue;
        const gegner = this.engine.script(hit.entity, 'Kaempfer'), platte = this.engine.script(hit.entity, 'Lichtwand');
        if (gegner) {
          const kopf = hit.point[1] > hit.body.p[1] + hit.body.half[1] * 0.62;
          const fern = t.kugeln ? Math.max(0.35, 1 - hit.distance / t.weite) : 1;
          const menge = t.schaden * [1, 1.1, 1.22, 1.35][w.stufe] * (kopf ? 1.7 : 1) * fern * faktor;
          gegner.schaden(menge, e);
          getroffen += menge;
          this.engine.particles.emit(hit.point, { count: 6, speed: 3, color: [1, 0.85, 0.4], size: 0.07, lifetime: 0.35 });
        } else {
          platte?.schaden(t.schaden);
          this.engine.particles.emit(hit.point, { count: 5, speed: 3, direction: hit.normal, spread: 0.5, color: farbe, size: 0.05, lifetime: 0.3 });
          if (hit.body.im) hit.body.applyImpulse(v3.scale(d, 1.2), hit.point);
        }
      }
      this.engine.particles.emit(von, { count: 4, speed: 2, color: farbe, size: 0.12, lifetime: 0.12 });
      this.engine.audio?.play('shot', { position: e.name === 'Spieler' ? null : von, pitch: { Funke: 1.2, Hagel: 1.5, Donner: 0.6, Falke: 0.8 }[w.art], volume: e.name === 'Spieler' ? 0.5 : 0.8 });
      if (w.schuss <= 0) this.nachladen();
      return getroffen;
    },
    schaden(menge, taeter, nebel = false) {
      if (this.leben <= 0) return;
      if (taeter) this.heilt = 0;
      const schild = nebel ? 0 : Math.min(this.schild, menge);
      this.schild -= schild;
      this.leben -= menge - schild;
      this.angreifer = taeter ?? this.angreifer;
      this.zuletzt = this.engine.time;
      if (this.entity.name === 'Spieler') { this.engine.audio?.play('hurt', { volume: 0.7 }); this.engine.hud.wunde = Math.round(this.engine.time * 10); }
      if (this.leben > 0) return;
      this.runde.besiegt(this.entity, taeter);
      if (this.entity.name === 'Spieler') {
        this.entity.active = false;
        this.modell.active = false;
        const b = this.engine.body(this.entity);
        if (b) b.trigger = true;
      } else this.scene.destroy(this.entity);
    },
    update(dt) {
      this.pause -= dt;
      if (this.heilt > 0 && (this.heilt -= dt) <= 0) { this.verbaende--; this.leben = Math.min(100, this.leben + 45); this.engine.audio?.play('checkpoint', { position: this.entity.position, volume: 0.6 }); this.engine.particles.emit(this.entity.position, { count: 30, speed: 2.5, gravity: 2, color: [0.4, 1, 0.55], size: 0.1 }); }
      if (this.laden > 0 && (this.laden -= dt) <= 0) this.waffe.schuss = this.werte(this.waffe).magazin;
      if (this.leben < 60 && this.engine.time - (this.zuletzt ?? 0) > 9) this.leben = Math.min(60, this.leben + 4 * dt); // langsam erholen
      const steuerung = this.engine.script(this.entity, 'Figurensteuerung');
      this.modell.get('mesh').castShadow = true;
      if (steuerung) this.modell.scale = steuerung.gleiten || steuerung.gesperrt || steuerung.nass ? [0.001, 0.001, 0.001] : this.modell.scale[0] < 0.1 ? (this.zeigen(), this.modell.scale) : this.modell.scale;
    },
  };
}

function Schuetze() {
  // Eingaben des Spielers: Zielen, Schießen, Waffen wechseln, Lichtwände bauen, Kapseln öffnen.
  return {
    start() {
      this.k = this.engine.script(this.entity, 'Kaempfer');
      this.lauf = this.engine.script(this.entity, 'Figurensteuerung');
      this.lauf.gleiten = true;
      this.lauf.zielen = true;
      this.schirm = this.scene.spawn({ name: 'Gleiter', parent: this.entity, position: [0, 0.95, 0], scale: 0.56, mesh: { shape: 'glider', color: [0.2, 0.8, 0.95] } });
      this.kapseln = this.scene.findAll('Kapsel ');
      this.raster = 4;
    },
    zielpunkt() {
      const cam = this.scene.find('Kamera'), d = quat.rotate(cam.rotation, [0, 0, -1]), vorn = v3.dist(cam.position, this.entity.position);
      const hit = this.engine.physics.raycast(v3.addScaled(cam.position, d, vorn), d, 320, (b) => b.user !== this.entity);
      return hit?.point ?? v3.addScaled(cam.position, d, 320);
    },
    bauen(art) {
      const k = this.k, g = this.raster, cam = this.scene.find('Kamera'), f = quat.rotate(cam.rotation, [0, 0, -1]);
      if (k.energie < 10) { k.runde.text('Zu wenig Energie, öffne Kapseln', 2); return; }
      const quer = Math.abs(f[0]) > Math.abs(f[2]), s = Math.sign(quer ? f[0] : f[2]), fuss = this.entity.position[1] - 0.9;
      const zelle = [Math.floor(this.entity.position[0] / g), Math.floor(this.entity.position[2] / g)], mitte = [(zelle[0] + 0.5) * g, (zelle[1] + 0.5) * g];
      const stufe = 3 * Math.max(0, Math.round((f[1] > 0.45 ? 1 : 0)));
      let y = Math.round((fuss + stufe) * 2) / 2, def;
      if (art === 'wand') def = { position: quer ? [mitte[0] + (s * g) / 2, y + 1.5, mitte[1]] : [mitte[0], y + 1.5, mitte[1] + (s * g) / 2], scale: quer ? [0.16, 3, g] : [g, 3, 0.16] };
      if (art === 'boden') def = { position: [mitte[0], y - 0.08 + (f[1] > 0.3 ? 3 : 0), mitte[1]], scale: [g, 0.16, g] };
      if (art === 'rampe') {
        const vor = [mitte[0] + (quer ? s * g : 0) * 0.75, mitte[1] + (quer ? 0 : s * g) * 0.75], neigung = (Math.atan2(3, g) * 180) / Math.PI;
        def = { position: [vor[0], y + 1.42, vor[1]], scale: [g, 0.16, Math.hypot(3, g)], euler: [neigung, quer ? (s > 0 ? -90 : 90) : s > 0 ? 180 : 0, 0] };
      }
      const doppelt = this.scene.findAll('Lichtwand').some((w) => v3.dist(w.position, def.position) < 0.4);
      if (doppelt) return;
      k.energie -= 10;
      this.scene.spawn({
        name: 'Lichtwand', ...def, mesh: { color: [0.35, 0.85, 1], opacity: 0.22, roughness: 0.1, pattern: 'grid', emissive: [0.25, 0.8, 1], emissiveStrength: 1.6 },
        body: { type: 'static', friction: 0.8 }, script: { name: 'Lichtwand' },
      });
      this.engine.audio?.play('build', { volume: 0.8 });
    },
    update(dt) {
      const input = this.input, k = this.k, hud = this.engine.hud, frei = !this.lauf.gesperrt;
      if (this.lauf.gleiten && !this.schirm) this.schirm = this.scene.spawn({ name: 'Gleiter', parent: this.entity, position: [0, 0.95, 0], scale: 0.56, mesh: { shape: 'glider', color: [0.2, 0.8, 0.95] } });
      if (!this.lauf.gleiten && this.schirm) { this.scene.destroy(this.schirm); this.schirm = null; if (!this.unten) { this.unten = true; k.runde.text('Gelandet! Such dir Ausrüstung.', 3); } }
      const kamera = this.engine.script(this.scene.find('Kamera'), 'Verfolgerkamera'), zoom = input.held('Mouse2', 'Pad6') && frei && !this.schirm;
      const linse = this.scene.find('Kamera').get('camera');
      linse.fov += ((zoom ? (k.waffe.art === 'Falke' ? 18 : 42) : 66) - linse.fov) * (1 - Math.exp(-14 * dt));
      kamera.params.empfindlichkeit = 0.15 * (linse.fov / 66);
      if (frei && !this.schirm) {
        const feuer = k.werte(k.waffe).dauer ? input.held('Mouse0', 'Pad7') : input.pressed('Mouse0', 'Pad7');
        if (feuer) {
          const treffer = k.schiessen(this.zielpunkt(), zoom ? -k.werte(k.waffe).streuung * 0.6 : 0);
          if (treffer) this.treffer = [Math.round(treffer), this.engine.time + 0.35];
          if (treffer !== false) kamera.pitch -= { Funke: 0.6, Hagel: 0.25, Donner: 1.6, Falke: 2, Nova: 1.8 }[k.waffe.art]; // Rückstoß
        }
        ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5'].forEach((t, i) => { if (input.pressed(t)) k.wechseln(i); });
        if (input.pressed('Pad5')) k.wechseln((k.nr + 1) % k.waffen.length);
        if (input.pressed('KeyR', 'Pad2')) k.nachladen();
        if (input.pressed('KeyH', 'Pad14')) k.heilen();
        if (input.pressed('KeyQ', 'Pad12')) this.bauen('wand');
        if (input.pressed('KeyE', 'Pad15')) this.bauen('rampe');
        if (input.pressed('KeyC', 'Pad13')) this.bauen('boden');
        const nah = this.kapseln.find((x) => x.active && v3.dist(x.position, this.entity.position) < 2.6);
        if (nah) {
          hud.hinweis = 'X: Kapsel öffnen';
          this.nah = true;
          if (input.pressed('KeyX', 'Pad3')) { k.runde.text(this.engine.script(nah, 'Kapsel').oeffnen(k), 4); }
        } else if (this.nah) { hud.hinweis = ''; this.nah = false; }
      }
      hud.fadenkreuz = frei && !this.schirm ? (this.treffer && this.engine.time < this.treffer[1] ? `${this.treffer[0]}` : ' ') : '';
      hud.balken = [['Schild', Math.ceil(k.schild), '#3cc8ff'], ['Leben', Math.max(0, Math.ceil(k.leben)), '#5fe08a']];
      hud.leiste = k.waffen.map((w, i) => [`${i + 1}  ${w.art}`, k.heilt > 0 && i === k.nr ? 'heilt' : k.laden > 0 && i === k.nr ? 'lädt' : `${w.schuss}/${k.werte(w).magazin}`, i === k.nr]);
      hud.Energie = k.energie;
      hud.Verbände = k.verbaende;
    },
  };
}

function Rivale() {
  // Computergegner: sammelt Ausrüstung, bleibt im Ring, kämpft bei Sichtkontakt.
  return {
    defaults: { koennen: 0.5 },
    start() {
      this.k = this.engine.script(this.entity, 'Kaempfer');
      this.kapseln = this.scene.findAll('Kapsel ');
      this.denk = Math.random() * 0.4;
      this.yaw = Math.random() * 360;
      this.ziel = null;
      this.gegner = null;
      this.seite = 1;
      this.fest = 0;
      this.salve = 0;
      this.deckung = 4;
      this.letztes = 100;
    },
    schuetzen(dt) { // unter Beschuss eine Lichtwand hochziehen, dahinter verbinden
      const k = this.k, e = this.entity, a = k.angreifer;
      this.deckung -= dt;
      const verloren = this.letztes - k.leben - k.schild * 0.01;
      this.letztes = k.leben;
      if (verloren > 6 && a?.active && this.deckung < 0 && k.energie >= 10 && Math.random() < 0.4 + this.params.koennen * 0.5) {
        const d = v3.sub(a.position, e.position), l = Math.hypot(d[0], d[2]) || 1;
        if (l > 7) {
          this.deckung = 7;
          k.energie -= 10;
          this.scene.spawn({ name: 'Lichtwand', position: [e.position[0] + (d[0] / l) * 1.7, e.position[1] + 0.6, e.position[2] + (d[2] / l) * 1.7], rotation: quat.look([d[0], 0, d[2]]), scale: [4, 3, 0.16], mesh: { color: [1, 0.6, 0.35], opacity: 0.22, roughness: 0.1, pattern: 'grid', emissive: [1, 0.5, 0.25], emissiveStrength: 1.6 }, body: { type: 'static', friction: 0.8 }, script: { name: 'Lichtwand' } });
          this.engine.audio?.play('build', { position: e.position });
          if (k.leben < 55) k.heilen();
        }
      }
      if (k.leben < 60 && !this.gegner) k.heilen();
    },
    sieht(o) {
      const auge = v3.add(this.entity.position, [0, 0.6, 0]), d = v3.sub(v3.add(o.position, [0, 0.4, 0]), auge), l = v3.len(d);
      return this.engine.physics.raycast(auge, d, l + 1, (b) => b.user !== this.entity)?.entity === o;
    },
    denken() {
      const e = this.entity, runde = this.k.runde, p = e.position;
      let best = null, weite = this.engine.time < 25 ? 0 : 34 + runde.phase * 6; // erst ausrüsten, dann kämpfen
      for (const o of runde.lebend) {
        if (o === e || !o.active) continue;
        const d = v3.dist(o.position, p) * (o === this.k.angreifer ? 0.6 : 1);
        if (d < weite && this.sieht(o)) { best = o; weite = d; }
      }
      if (best !== this.gegner) this.reaktion = 0.35 + Math.random() * 0.5; // nicht übermenschlich schnell
      this.gegner = best;
      const w = runde.ziel, sicher = Math.hypot(p[0] - w.x, p[2] - w.z) < w.r * 0.85;
      if (this.ziel && Math.hypot(this.ziel[0] - p[0], this.ziel[2] - p[2]) > 2 && this.geduld > 0) return;
      const kapsel = this.k.waffen.length < 3 && this.kapseln.filter((x) => x.active && !runde.draussen(x.position)).sort((a, b) => v3.dist(a.position, p) - v3.dist(b.position, p))[0];
      if (kapsel && v3.dist(kapsel.position, p) < 2.6) { this.engine.script(kapsel, 'Kapsel').oeffnen(this.k); this.ziel = null; return; }
      this.geduld = 14;
      if (kapsel && v3.dist(kapsel.position, p) < 70 && runde.phase < 3) { this.ziel = [...kapsel.position]; return; }
      for (let i = 0; i < 12; i++) {
        const a = Math.random() * Math.PI * 2, r = Math.random() * w.r * 0.7;
        const x = sicher ? p[0] + Math.cos(a) * 25 : w.x + Math.cos(a) * r, z = sicher ? p[2] + Math.sin(a) * 25 : w.z + Math.sin(a) * r;
        if (this.engine.groundHeight(x, z) > 0.8) { this.ziel = [x, 0, z]; return; }
      }
    },
    update(dt) {
      const e = this.entity, body = this.engine.body(e), k = this.k, a = e.get('animation');
      if (!body) return;
      this.geduld -= dt;
      this.schuetzen(dt);
      if ((this.denk -= dt) < 0) { this.denk = 0.3 + Math.random() * 0.15; this.denken(); }
      const g = this.gegner?.active ? this.gegner : null, tempo = g ? 4 : 5.6;
      let dir = [0, 0, 0], blick = this.yaw;
      if (g) {
        const d = v3.sub(g.position, e.position), l = Math.hypot(d[0], d[2]) || 1, wunsch = { Donner: 9, Falke: 45, Nova: 26 }[k.waffe.art] ?? 22;
        if (Math.random() < dt * 0.8) this.seite *= -1;
        const vor = Math.max(-1, Math.min(1, (l - wunsch) / 8));
        dir = [(d[0] / l) * vor - (d[2] / l) * this.seite * 0.8, 0, (d[2] / l) * vor + (d[0] / l) * this.seite * 0.8];
        blick = (Math.atan2(-d[0], -d[2]) * 180) / Math.PI;
        if ((this.reaktion -= dt) < 0) {
          // Salven mit Pausen; ungenauer bei Entfernung und Bewegung des Ziels
          this.salve -= dt;
          if (this.salve < -0.7 - Math.random()) this.salve = 0.7;
          const v = this.engine.body(g)?.v ?? [0, 0, 0], fehler = 2.4 + (1 - this.params.koennen) * 4.5 + Math.hypot(v[0], v[2]) * 0.22;
          if (this.salve > 0) k.schiessen(v3.add(g.position, [0, 0.25, 0]), fehler, g.name === 'Spieler' ? 0.5 : 0.6);
        }
      } else if (this.ziel) {
        const d = v3.sub(this.ziel, e.position), l = Math.hypot(d[0], d[2]);
        if (l > 1.2) { dir = [d[0] / l, 0, d[2] / l]; blick = (Math.atan2(-d[0], -d[2]) * 180) / Math.PI; }
      }
      if (this.umweg > 0) { this.umweg -= dt; dir = [-dir[2] * this.seite + dir[0] * 0.3, 0, dir[0] * this.seite + dir[2] * 0.3]; }
      const l = Math.hypot(dir[0], dir[2]), ist = Math.hypot(body.v[0], body.v[2]), t = 1 - Math.exp(-9 * dt);
      const wasser = this.engine.waterHeight(body.p[0], body.p[2]), nass = wasser !== null && wasser > body.p[1] - 0.2;
      body.wake();
      // Hängt an einem Hindernis: springen, danach seitlich ausweichen
      this.fest = l > 0.3 && ist < 1 ? this.fest + dt : 0;
      if (this.fest > 0.35) { body.v[1] = 7.5; this.fest = -0.6; this.umweg = 0.9; if (Math.random() < 0.5) this.seite *= -1; }
      const s = l > 1 ? tempo / l : tempo;
      body.v[0] += (dir[0] * s - body.v[0]) * t;
      body.v[2] += (dir[2] * s - body.v[2]) * t;
      let dreh = (blick - this.yaw) % 360;
      if (dreh > 180) dreh -= 360;
      if (dreh < -180) dreh += 360;
      this.yaw += dreh * (1 - Math.exp(-(g ? 9 : 6) * dt));
      e.rotation = quat.fromEuler([0, this.yaw, 0]);
      a.clip = nass ? 'Schwimmen' : ist < 0.5 ? 'Zielen' : ist < 4.4 ? 'Zielen gehen' : 'Zielen rennen';
      a.speed = nass || ist < 0.5 ? 1 : ist / (ist < 4.4 ? 2.4 : 5.8);
    },
  };
}

function Kapsel() {
  return {
    defaults: { stufe: 0, boden: null },
    start() { this.y = this.params.boden ?? this.entity.position[1]; this.faellt = this.params.boden !== null; },
    update(dt) {
      if (this.faellt) {
        this.entity.position[1] -= 9 * dt;
        if (this.entity.position[1] > this.y) return;
        this.faellt = false;
        this.engine.audio?.play('boom', { position: this.entity.position, volume: 0.6 });
        this.engine.particles.emit(this.entity.position, { count: 90, speed: 8, color: [1, 0.4, 0.8], size: 0.16, gravity: -6 });
      }
      this.entity.rotation = quat.mul(quat.axisAngle([0, 1, 0], dt * 1.2), this.entity.rotation);
      this.entity.position[1] = this.y + Math.sin(this.engine.time * 2 + this.y) * 0.1;
    },
    oeffnen(kaempfer) {
      this.scene.destroy(this.entity);
      this.engine.particles.emit(this.entity.position, { count: 45, speed: 5, color: [1, 0.75, 0.25], size: 0.12, gravity: -5 });
      this.engine.audio?.play('pickup', { position: this.entity.position });
      return kaempfer.beute(this.params.stufe);
    },
  };
}

function Geschoss() {
  // Fliegt geradeaus und explodiert beim ersten Hindernis.
  return {
    start() { this.zeit = 4; },
    update(dt) {
      const e = this.entity, l = v3.len(e.v) * dt, hit = this.engine.physics.raycast(e.position, e.v, l + 0.2, (b) => b.user !== e.von);
      e.v[1] -= 4 * dt;
      if (!hit && (this.zeit -= dt) > 0) { e.position = v3.addScaled(e.position, e.v, dt); return; }
      const p = hit?.point ?? e.position, runde = this.engine.script(this.scene.find('Spielleiter'), 'Runde');
      this.scene.destroy(e);
      this.engine.audio?.play('boom', { position: p });
      for (const [farbe, count, speed] of [[[1, 0.75, 0.3], 90, 11], [[1, 0.35, 0.15], 60, 6], [[0.5, 0.45, 0.45], 40, 3]]) this.engine.particles.emit(p, { count, speed, color: farbe, size: 0.28, lifetime: 0.9, gravity: -5, brightness: 3 });
      const nah = (o) => Math.max(0, 1 - v3.dist(o.position, p) / 5.5);
      for (const o of [...runde.lebend]) if (o.active && nah(o)) {
        const menge = e.wucht * nah(o) * (o === e.von ? 0.5 : 1);
        this.engine.script(o, 'Kaempfer')?.schaden(menge, o === e.von ? null : e.von);
        const schuetze = o !== e.von && this.engine.script(e.von, 'Schuetze');
        if (schuetze) schuetze.treffer = [Math.round(menge), this.engine.time + 0.5];
        const b = this.engine.body(o);
        if (b) { b.wake(); b.v = v3.add(b.v, v3.add(v3.scale(v3.norm(v3.sub(o.position, p)), 7 * nah(o)), [0, 4 * nah(o), 0])); }
      }
      for (const o of this.scene.findAll('Lichtwand')) if (nah(o)) this.engine.script(o, 'Lichtwand')?.schaden(180 * nah(o));
      for (const o of this.scene.findAll('Kiste')) if (nah(o)) { const b = this.engine.body(o); b?.wake(); b?.applyImpulse(v3.scale(v3.norm(v3.add(v3.sub(o.position, p), [0, 1, 0])), 14 * nah(o)), p); }
    },
  };
}

function Windfeld() {
  // Schleudert Figuren in die Luft, danach öffnet sich der Gleiter.
  return {
    onTrigger(other) {
      const body = this.engine.body(other), lauf = this.engine.script(other, 'Figurensteuerung');
      if (!body?.im || !this.engine.script(other, 'Kaempfer')) return;
      body.wake();
      body.v = [body.v[0], 27, body.v[2]];
      if (lauf) this.warte = [lauf, this.engine.time + 0.9];
      this.engine.particles.emit(this.entity.position, { count: 90, speed: 13, spread: 0.3, color: [0.35, 1, 0.85], size: 0.13 });
      this.engine.audio?.play('boost', { position: this.entity.position });
    },
    update() { if (this.warte && this.engine.time > this.warte[1]) { this.warte[0].gleiten = true; this.warte = null; } },
  };
}

function Lichtwand() {
  return {
    start() { this.halt = 140; },
    schaden(menge) {
      this.halt -= menge;
      this.entity.get('mesh').opacity = 0.05 + 0.17 * Math.max(0, this.halt / 140);
      if (this.halt > 0) return;
      this.engine.particles.emit(this.entity.position, { count: 80, speed: 6, color: [0.3, 0.85, 1], size: 0.12, gravity: -6 });
      this.engine.audio?.play('hit', { position: this.entity.position });
      this.scene.destroy(this.entity);
    },
  };
}

// Haus aus Kästen mit Tür, Fenstern und Satteldach. turn: Vierteldrehungen.
function haus(s, x, y, z, turn, color, rand) {
  const w = 9, d = 7.5, h = 3.2, t = 0.25;
  const roof = [[0.5, 0.2, 0.16], [0.22, 0.27, 0.35], [0.36, 0.28, 0.2]][Math.floor(rand() * 3)];
  const teil = (px, py, pz, sx, sy, sz, mesh, extra = {}, fest = true) => {
    const swap = turn % 2, [a, b] = [[px, pz], [pz, -px], [-px, -pz], [-pz, px]][turn];
    s.spawn({ name: 'Hausteil', position: [x + a, y + py, z + b], scale: swap && !extra.euler ? [sz, sy, sx] : [sx, sy, sz], mesh, ...(fest ? { body: { friction: 0.7 } } : {}), ...(extra.euler ? { euler: [extra.euler[0], turn * 90, extra.euler[2]] } : {}) });
  };
  const wall = { color, roughness: 0.92, pattern: 'plaster' }, floor = { color: [0.58, 0.54, 0.5], roughness: 0.8, pattern: 'brick' }, holz = { color: [0.42, 0.28, 0.18], roughness: 0.7, pattern: 'wood' }, dekor = (...a) => teil(...a, {}, false);
  dekor(0, 0.11, 0, w - 0.3, 0.02, d - 0.3, { color: [0.68, 0.5, 0.34], roughness: 0.55, pattern: 'wood' });
  teil(0, -0.35, 0, w + 0.6, 0.9, d + 0.6, floor);
  const seite = (len, fest, tief, laengs) => { // Wand mit Fensteröffnung in der Mitte
    const f = (a, py, l, hh) => (laengs ? teil(a, py, fest, l, hh, t, wall) : teil(fest, py, a, t, hh, l, wall));
    f(0, 0.1 + tief / 2, len, tief);
    f(0, h - 0.3, len, 0.6);
    const rest = (len - 2) / 2;
    for (const k of [-1, 1]) f(k * (1 + rest / 2), 0.1 + tief + (h - 0.7 - tief) / 2, rest, h - 0.7 - tief);
  };
  seite(w, -d / 2, 1, true);
  seite(d, -w / 2, 1, false);
  seite(d, w / 2, 1, false);
  for (const k of [-1, 1]) teil(k * (w / 4 + 0.45), h / 2 + 0.05, d / 2, w / 2 - 0.9, h - 0.1, t, wall); // Vorderseite mit Tür
  teil(0, h - 0.35, d / 2, 1.8, 0.7, t, wall);
  const pitch = 32, slope = (d / 2 + 0.6) / Math.cos((pitch * Math.PI) / 180), up = Math.sin((pitch * Math.PI) / 180) * slope;
  for (const k of [-1, 1]) teil(0, h + up / 2 - 0.12, (k * (d / 2 + 0.6)) / 2, w + 1, 0.2, slope, { color: roof.map((v) => v * 1.25), roughness: 0.8, pattern: 'shingle' }, { euler: [k * pitch, 0, 0] });
  const r = 0.12, vorn = d / 2 + 0.06; // Rahmen um Fenster und Tür, Balken an den Ecken
  for (const k of [-1, 1]) {
    dekor(k * 0.95, 1.4, vorn, r, 2.6, t + 0.1, holz);
    dekor(k * 1.02, 1.85, -vorn, r, 1.7, t + 0.1, holz);
    for (const y1 of [1.08, 2.62]) dekor(k * w / 2, y1, 0, t + 0.14, r, 2.2, holz);
    for (const a of [-1.02, 1.02]) dekor(k * w / 2, 1.85, a, t + 0.14, 1.6, r, holz);
    for (const b of [-1, 1]) dekor(k * w / 2, h / 2, b * d / 2, 0.36, h, 0.36, holz);
    dekor(k * 1.55, 1.85, -vorn - 0.08, 0.85, 1.55, 0.07, { ...holz, color: roof.map((v) => v * 1.5) }); // Läden
  }
  dekor(0, 2.72, vorn, 2.1, r * 1.4, t + 0.12, holz);
  for (const y1 of [1.05, 2.65]) dekor(0, y1, -vorn, 2.2, r, t + 0.12, holz);
  dekor(0, 1.85, -vorn, 0.07, 1.6, 0.07, holz);
  teil(w * 0.27, h + 1.5, -d * 0.2, 0.8, 2.6, 0.8, { color: [0.58, 0.36, 0.3], roughness: 0.9, pattern: 'brick' });
  teil(-2.6, 0.5, -2.2, 1.7, 0.8, 2.4, { color: [0.75, 0.3, 0.28], roughness: 1 }); // Bett, Tisch, Regal
  dekor(-2.6, 0.95, -3, 1.4, 0.18, 0.6, { color: [0.94, 0.92, 0.86], roughness: 1 });
  teil(2.4, 0.85, 0.6, 1.8, 0.12, 1.1, holz);
  for (const a of [-1, 1]) dekor(2.4 + a * 0.75, 0.46, 0.6, 0.12, 0.72, 0.9, holz);
  teil(3.9, 1.2, -2.4, 0.5, 2.2, 1.6, holz);
  for (const k of [-1, 1]) for (let i = 0; i < 3; i++) teil(k * w / 2, h + 0.35 + i * 0.72, 0, t, 0.72, d * (0.82 - i * 0.29), wall);
}

export function nebelring() {
  const s = new Scene('Nebelring'), rand = random(77);
  Object.assign(s.environment, {
    zenith: [0.2, 0.42, 0.82], horizon: [0.78, 0.86, 0.95], ground: [0.5, 0.52, 0.5], sunColor: [1, 0.9, 0.72], sunIntensity: 5.4,
    sunElevation: 38, sunAzimuth: 60, clouds: 0.46, fogDensity: 0.0017, volumetric: 0.05, bloom: 0.08, exposure: 1.06, ambient: 1.45,
  });
  Object.assign(s.scripts, Object.fromEntries([Runde, Kaempfer, Schuetze, Rivale, Kapsel, Geschoss, Windfeld, Lichtwand].map((f) => [f.name, source(f)])));

  // Orte auf eingeebneten Flächen: [x, z, Höhe, Zahl der Häuser]
  const orte = [[-70, 62, 5, 5], [78, 40, 7, 4], [10, -84, 6, 5], [-92, -42, 8, 3], [8, 12, 11, 4]];
  const land = s.spawn({
    name: 'Gelände', grass: { density: 38, flowers: 0.5, color: [0.27, 0.42, 0.13], tip: [0.68, 0.76, 0.3], distance: 70 },
    terrain: {
      seed: 5, size: 440, height: 24, hills: 95, resolution: 320, strokes: orte.map(([x, z, h]) => [x, z, 46, h, 1]),
      rivers: [{ points: [[58, -30], [44, -44], [58, -62], [80, -76], [104, -96], [130, -128], [150, -160]], width: 8, depth: 1.3, speed: 2, step: 3 }],
    },
  });
  const terrain = terrainOf(land.get('terrain')), H = (x, z) => terrain.height(x, z), used = [], clear = land.get('terrain').clear;
  const free = (x, z, r) => used.every(([a, b, q]) => Math.hypot(a - x, b - z) > q + r) && !terrain.rivers[0].nearest(x, z, 8 + r);
  s.spawn({ name: 'Meer', position: [0, 0, 0], water: { color: [0.06, 0.3, 0.42] } });
  s.spawn({ name: 'Spielleiter', position: [0, 60, 0], script: { name: 'Runde' } });
  s.spawn({ name: 'Nebelwand', position: [0, 30, 0], scale: [410, 160, 410], mesh: { shape: 'mantle', pattern: 'mist', color: [0.7, 0.45, 1], opacity: 0.42, emissive: [0.65, 0.35, 1], emissiveStrength: 0.7, castShadow: false } });

  let n = 0;
  const kapsel = (x, y, z) => s.spawn({
    name: `Kapsel ${++n}`, position: [x, y + 0.85, z], scale: [0.9, 1.1, 0.9], euler: [0, 0, 18], mesh: { shape: 'capsule', color: [1, 0.72, 0.25], metallic: 0.6, roughness: 0.2, pattern: 'grid', emissive: [1, 0.65, 0.2], emissiveStrength: 5 },
    script: { name: 'Kapsel' }, ...(n % 2 ? { light: { color: [1, 0.7, 0.3], intensity: 5, range: 6 } } : {}),
  });
  const farben = [[0.86, 0.8, 0.7], [0.72, 0.78, 0.8], [0.82, 0.68, 0.56], [0.66, 0.72, 0.6]];
  for (const [ox, oz, , count] of orte) {
    for (let i = 0; i < count; i++) {
      const w = (i / count) * Math.PI * 2 + rand(), r = 15 + rand() * 4, x = Math.round(ox + Math.cos(w) * r), z = Math.round(oz + Math.sin(w) * r), y = H(x, z);
      haus(s, x, y + 0.15, z, Math.floor(rand() * 4), farben[Math.floor(rand() * 4)], rand);
      used.push([x, z, 8]);
      clear.push([x, z, 6.4]);
      kapsel(x + 1.5, y + 0.25, z - 1);
    }
    used.push([ox, oz, 7]);
    kapsel(ox, H(ox, oz), oz + 3);
    auto(s, [ox + 3, H(ox + 3, oz) + 1, oz - 2], { color: [0.3 + rand() * 0.6, 0.25 + rand() * 0.5, 0.2 + rand() * 0.6], yaw: rand() * 360 });
    for (let i = 0; i < 5; i++) {
      const x = ox + (rand() - 0.5) * 20, z = oz + (rand() - 0.5) * 20, k = 1 + rand() * 0.5;
      if (free(x, z, 1)) { used.push([x, z, 1]); s.spawn({ name: 'Kiste', position: [x, H(x, z) + k / 2, z], scale: k, euler: [0, rand() * 90, 0], mesh: { color: [0.72, 0.53, 0.35], roughness: 0.75, pattern: 'wood' }, body: { type: 'dynamic', mass: 1.5 } }); }
    }
  }
  const spot = (r, min = 1.5) => {
    for (let i = 0; i < 900; i++) {
      const x = (rand() - 0.5) * 380, z = (rand() - 0.5) * 380;
      if (H(x, z) > min && terrain.normal(x, z)[1] > 0.88 && free(x, z, r)) return [x, z];
    }
    return [0, 0];
  };
  for (let i = 0; i < 18; i++) { const [x, z] = spot(3); used.push([x, z, 2]); kapsel(x, H(x, z), z); }

  // Sendeturm auf dem höchsten freien Platz, oben liegt gute Beute; Windfelder bringen Kämpfer zurück in die Luft
  const windfeld = (x, y, z) => {
    s.spawn({ name: 'Windfeld', position: [x, y + 0.9, z], scale: [2.6, 1.6, 2.6], body: { trigger: true }, script: { name: 'Windfeld' } });
    s.spawn({ name: 'Windfeldplatte', position: [x, y + 0.08, z], scale: [3, 0.18, 3], mesh: { shape: 'cylinder', color: [0.12, 0.2, 0.24], metallic: 0.7, roughness: 0.3, pattern: 'grid', emissive: [0.3, 1, 0.8], emissiveStrength: 4 }, particles: { rate: 14, lifetime: 1.6, speed: 4, spread: 0.12, size: 0.07, color: [0.35, 1, 0.8] } });
  };
  for (const [ox, oz] of orte) { for (let i = 0; i < 12; i++) { const w = i * 2.4, x = ox + Math.cos(w) * (25 + i), z = oz + Math.sin(w) * (25 + i); if (H(x, z) > 2 && free(x, z, 2)) { used.push([x, z, 2.5]); clear.push([x, z, 2]); windfeld(x, H(x, z), z); break; } } }
  let hoch = [0, 0, -1];
  for (let i = 0; i < 500; i++) { const [x, z] = [(rand() - 0.5) * 300, (rand() - 0.5) * 300]; if (H(x, z) > hoch[2] && terrain.normal(x, z)[1] > 0.93 && free(x, z, 7)) hoch = [x, z, H(x, z)]; }
  const [tx, tz, ty] = hoch, stahl = { color: [0.78, 0.3, 0.22], metallic: 0.5, roughness: 0.45 };
  used.push([tx, tz, 7]);
  s.spawn({ name: 'Turmsockel', position: [tx, ty - 0.2, tz], scale: [8, 1.4, 8], mesh: { color: [0.6, 0.6, 0.62], roughness: 0.9, pattern: 'plaster' }, body: { friction: 0.8 } });
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) s.spawn({ name: 'Turmbein', position: [tx + a * 2.6, ty + 10, tz + b * 2.6], scale: [0.35, 20, 0.35], mesh: stahl, body: {} });
  for (let k = 0; k < 7; k++) {
    const y = ty + 2.8 + k * 2.8;
    for (const [px, pz, sx, sz] of [[0, -2.6, 5.2, 0.16], [0, 2.6, 5.2, 0.16], [-2.6, 0, 0.16, 5.2], [2.6, 0, 0.16, 5.2]]) s.spawn({ name: 'Turmstrebe', position: [tx + px, y, tz + pz], scale: [sx, 0.16, sz], mesh: k % 2 ? stahl : { ...stahl, color: [0.92, 0.9, 0.86] } });
  }
  s.spawn({ name: 'Turmplattform', position: [tx, ty + 20.1, tz], scale: [8, 0.3, 8], mesh: { color: [0.5, 0.5, 0.52], metallic: 0.6, roughness: 0.5, pattern: 'checker' }, body: { friction: 0.8 } });
  s.spawn({ name: 'Antenne', position: [tx, ty + 26, tz], scale: [0.22, 12, 0.22], mesh: { shape: 'cylinder', ...stahl } });
  s.spawn({ name: 'Turmlicht', position: [tx, ty + 32.2, tz], scale: 0.7, mesh: { shape: 'sphere', color: [1, 0.2, 0.15], emissive: [1, 0.15, 0.1], emissiveStrength: 9 }, light: { color: [1, 0.2, 0.15], intensity: 20, range: 30 }, script: { name: 'Autolicht', params: { tempo: 0.5, staerke: 0.8 } } });
  kapsel(tx + 2, ty + 20.25, tz + 2);
  kapsel(tx - 2, ty + 20.25, tz - 2);
  windfeld(tx + 7.5, H(tx + 7.5, tz), tz);

  const figur = (name, position, color, script) => s.spawn({
    name, position, scale: 1.8, mesh: { shape: 'figure', color }, animation: { clip: name === 'Spieler' ? 'Gleiten' : 'Zielen' },
    body: { type: 'dynamic', shape: 'capsule', width: 0.36, mass: 2, friction: 0, restitution: 0, fixedRotation: true, buoyancy: 1.25 }, script,
  });
  s.spawn({ name: 'Kamera', position: [0, 100, 160], camera: { fov: 66 }, script: { name: 'Verfolgerkamera', params: { ziel: 'Spieler', abstand: 4.6, neigung: 16, schulter: 0.75, tasten: false } } });
  figur('Spieler', [0, 95, 150], [0.95, 0.5, 0.1], [{ name: 'Figurensteuerung', params: { gehen: 5, rennen: 7.6, sprung: 7.6 } }, { name: 'Kaempfer' }, { name: 'Schuetze' }]);
  const namen = ['Arvo', 'Bente', 'Cato', 'Dilan', 'Enno', 'Fenja', 'Gero', 'Hanka', 'Imre', 'Jorin', 'Kaja', 'Levke', 'Malu', 'Nilo', 'Orla', 'Pepe', 'Quin', 'Runa', 'Silvan'];
  namen.forEach((name, i) => {
    const [x, z] = spot(2, 2);
    used.push([x, z, 6]);
    figur(`Rivale ${name}`, [x, H(x, z) + 1, z], [0.5 + 0.45 * Math.sin(i * 1.9), 0.5 + 0.45 * Math.sin(i * 2.7 + 2), 0.5 + 0.45 * Math.sin(i * 3.1 + 4)], [{ name: 'Kaempfer' }, { name: 'Rivale', params: { koennen: Math.round((0.25 + rand() * 0.6) * 100) / 100 } }]);
  });

  const grow = (name, shape, count, min, max, size, width, space, sink = 0.01, wide = 1) => {
    for (let i = 0, tries = 0; i < count && tries < count * 30; tries++) {
      const x = (rand() - 0.5) * 400, z = (rand() - 0.5) * 400, y = H(x, z), k = size * (0.7 + rand() * 0.6);
      if (y < min || y > max || terrain.normal(x, z)[1] < 0.8 || !free(x, z, space)) continue;
      used.push([x, z, space]);
      const c = 0.8 + rand() * 0.35;
      s.spawn({ name, position: [x, y + k * (0.5 - sink), z], scale: [k * wide, k, k * wide], euler: [0, rand() * 360, 0], mesh: { shape, color: [c, c * 0.96, c * 0.92] }, ...(width ? { body: { width } } : {}) });
      i++;
    }
  };
  grow('Baum', 'tree', 150, 3, 16, 9, 0.06, 2.4);
  grow('Kiefer', 'pine', 110, 7, 40, 11, 0.05, 2);
  grow('Palme', 'palm', 35, 1, 3, 8.5, 0.07, 2);
  grow('Busch', 'bush', 90, 2, 18, 1.8, 0, 0.8, 0.12);
  grow('Fels', 'rock', 90, 0.5, 40, 2.8, 0.75, 1.6, 0.22, 1.25);
  return s;
}
