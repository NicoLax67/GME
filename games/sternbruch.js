// "Sternbruch": eigenes Blockspiel. Abbauen, bauen, herstellen, überleben und das Leuchtfeuer entzünden.
import { Scene } from '../engine/scene.js';
import { BLOCK } from '../engine/blocks.js';

const source = (fn) => { const s = fn.toString(); return s.slice(s.indexOf('{') + 1, s.lastIndexOf('}')).replace(/^\n/, '').replace(/^ {2}/gm, ''); };
/* global v3, quat */

function Bauspieler() {
  // Spieler der Blockwelt: Laufen, Abbauen, Bauen, Herstellen, Hunger, Speichern.
  const DING = { 100: 'Glut', 101: 'Kupfer', 102: 'Sternsplitter', 103: 'Beeren', 104: 'Glutbeeren', 105: 'Gleitschirm', 106: 'Kernsplitter', 107: 'Schattenfaden', 109: 'Pilzsuppe', 110: 'Beerenkuchen', 111: 'Heiltrank', 112: 'Schleuder', 113: 'Glutkugel', 114: 'Leerer Krug', 115: 'Wasserkrug', 116: 'Kupferrüstung', 117: 'Sternrüstung', 118: 'Kernrüstung', 119: 'Kupferklinge', 120: 'Sternklinge', 121: 'Kernklinge', 122: 'Grollschuppe', 123: 'Grollschwingen' };
  const ESSBAR = { 103: [12, 0], 104: [40, 0], 109: [55, 10], 110: [80, 20], 111: [5, 70] }; // Hunger, Leben
  const TIEF_AB = 12288, TIEF = 16384, ARENA = [TIEF + 0.5, 41, 0.5], PLAETZE = 9;
  const STAND = ['inv', 'reihe', 'nr', 'stufe', 'leben', 'hunger', 'ziel', 'feuer', 'yaw', 'pitch', 'frei', 'heim', 'sieg', 'rueck', 'besucht'];
  const BRECHER = ['Bloße Hände', 'Holzbrecher', 'Schieferbrecher', 'Kupferbrecher', 'Sternbrecher', 'Kernbrecher'];
  const HALB = [0.3, 0.9, 0.3], PLATZ = 'gme-sternbruch';
  return {
    defaults: { frei: false },
    start() {
      const e = this.entity, net = this.engine.network;
      this.gemeinsam = !!net?.connected; // im Mehrspieler gilt für alle dieselbe Ausgangswelt
      let stand = null;
      try { stand = this.gemeinsam ? null : JSON.parse(globalThis.localStorage?.getItem(PLATZ) ?? 'null'); } catch { /* beschädigter Stand: neu beginnen */ }
      if (stand) this.engine.newVoxel({ seed: stand.seed, edits: stand.edits });
      this.welt = this.engine.voxel;
      this.b = this.welt.block;
      Object.assign(this, { inv: {}, reihe: Array(PLAETZE).fill(0), nr: 0, stufe: 0, leben: 100, hunger: 100, luft: 100, frei: this.params.frei, ziel: 0, feuer: [], v: [0, 0, 0], yaw: 0, pitch: 0, weit: 0, schwung: 0, abbau: 0, fallen: 0, wesen: [], takt: 0, sicher: 0, bereit: false, ansicht: 0, fliegt: false, sieg: false, rueck: null, besucht: false, geschosse: [], wurm: null });
      this.heim = this.startpunkt();
      e.teleport(stand?.ort ?? this.heim);
      if (stand) for (const k of STAND) if (stand[k] !== undefined) this[k] = stand[k];
      while (this.reihe.length < PLAETZE) this.reihe.push(0); // ältere Stände hatten acht Plätze
      const uhr = this.engine.script(this.scene.find('Welt'), 'Tageszeit');
      if (uhr && stand?.uhr !== undefined) uhr.uhr = stand.uhr;
      this.uhr = uhr;
      this.cam = this.scene.find('Kamera');
      const teil = (name, position, scale, mesh, parent) => this.scene.spawn({ name, parent, position, scale, mesh: { castShadow: false, ...mesh } });
      this.hand = this.scene.spawn({ name: 'Hand', parent: this.cam });
      this.ding = teil('Ding', [0, 0, 0], 0.6, { shape: 'item:201', roughness: 0.45 }, this.hand); // Werkzeug oder Gegenstand
      this.stein = teil('Stein', [0.04, 0.06, 0], 0.2, { roughness: 0.8 }, this.hand);
      this.schein = this.scene.spawn({ name: 'Lampenschein', position: e.position, light: { color: [1, 0.68, 0.36], intensity: 0.001, range: 13 } });
      this.rahmen = this.scene.spawn({ name: 'Auswahl', position: [0, -50, 0] });
      for (const a of [0, 1, 2]) for (const p of [-1, 1]) for (const q of [-1, 1]) {
        const pos = [0, 0, 0], s = [0.014, 0.014, 0.014];
        pos[(a + 1) % 3] = p * 0.503; pos[(a + 2) % 3] = q * 0.503; s[a] = 1.02;
        teil('Kante', pos, s, { color: [0.02, 0.02, 0.03], roughness: 1, emissive: [1, 0.7, 0.3], emissiveStrength: 0 }, this.rahmen);
      }
      for (const f of this.feuer) this.strahl(f);
      this.engine.aktion = (art, wert, mal) => this.aktion(art, wert, mal);
      if (this.gemeinsam) {
        this.post = [];
        const off = net.on((m) => {
          if (!this.engine.playing || this.engine.script(e, 'Bauspieler') !== this) { off(); return; }
          if (m.typ === 'neu' && Math.min(net.id, ...[...net.players].filter((p) => p !== m.id)) === net.id) { // der Dienstälteste schickt die Änderungen
            for (const [k, l] of Object.entries(this.welt.save())) for (let i = 0; i < l.length; i += 1600) this.post.push({ k, l: l.slice(i, i + 1600) });
          }
          if (m.typ !== 'daten') return;
          const ganz = (l) => Array.isArray(l) && l.every(Number.isInteger), gut = (x, y, z, id) => Math.abs(x) < 1e6 && Math.abs(z) < 1e6 && y > 0 && y < 128 && id >= 0 && (id < this.welt.blocks.length || ((id & 255) === 5 && id >> 8 < 9)); // Wasser trägt seine Menge mit
          if (m.art === 'block' && ganz(m.daten) && m.daten.length === 4 && gut(...m.daten)) this.welt.set(...m.daten, true, true);
          if (m.art === 'bloecke' && /^-?\d{1,6},-?\d{1,6}$/.test(m.daten?.k) && ganz(m.daten.l)) {
            const [cx, cz] = m.daten.k.split(',').map(Number), l = m.daten.l;
            for (let i = 0; i + 1 < l.length; i += 2) { const p = [cx * 16 + (l[i] & 15), l[i] >> 8, cz * 16 + ((l[i] >> 4) & 15), l[i + 1]]; if (gut(...p)) this.welt.set(...p, false, true); }
          }
        });
      }
    },
    startpunkt() { // schöne Stelle an Land suchen
      const g = this.welt.gen;
      for (let r = 0; r < 60; r++) {
        for (let k = 0; k < 8; k++) {
          const w = (k / 8) * Math.PI * 2 + r, x = Math.round(Math.cos(w) * r * 12), z = Math.round(Math.sin(w) * r * 12), h = g.height(x, z);
          if (h > 37 && h < 52 && ['wiese', 'bluete', 'wald'].includes(g.biome(x, z)) && Math.abs(g.height(x + 2, z) - h) < 2) return [x + 0.5, h + 6, z + 0.5];
        }
      }
      return [0.5, 90, 0.5];
    },
    name(id) { return DING[id] ?? this.welt.blocks[id]?.name ?? ''; },
    text(t, dauer = 4) { this.engine.hud.meldung = t; this.ende = this.engine.time + dauer; },
    ton(name, o = {}) { this.engine.audio?.play(name, o); },

    // ---------- Besitz und Herstellen ----------
    geben(id, menge = 1) {
      if (!id) return;
      this.inv[id] = (this.inv[id] ?? 0) + menge;
      if (!this.reihe.includes(id)) { const i = this.reihe.findIndex((x) => !x || !(this.inv[x] > 0)); if (i >= 0) this.reihe[i] = id; }
    },
    nehmen(id, menge = 1) { this.inv[id] -= menge; if (this.inv[id] <= 0) delete this.inv[id]; },
    rezepte() {
      const b = this.b, liste = {
        Baustoffe: [
          [b.Bretter, 4, { [b.Stamm]: 1 }], [b.Bretter, 3, { [b.Pilzstiel]: 1 }], [b['Dunkle Bretter'], 4, { [b.Bretter]: 4, 100: 1 }], [b.Mauerwerk, 4, { [b.Schiefer]: 4 }], [b['Glatter Schiefer'], 2, { [b.Schiefer]: 2 }], [b.Ziegel, 4, { [b.Krume]: 4, 100: 1 }],
          [b.Marmorziegel, 4, { [b.Marmor]: 4 }], [b.Sandstein, 1, { [b.Sand]: 4 }], [b.Sandziegel, 4, { [b.Sandstein]: 4 }], [b['Rußziegel'], 4, { [b.Glutgestein]: 4 }], [b.Mosaik, 4, { [b.Marmor]: 2, [b.Schiefer]: 1, 101: 1 }], [b.Kies, 2, { [b.Schiefer]: 1 }], [b.Sand, 2, { [b.Kies]: 1 }],
          [b.Stroh, 2, { [b['Dornsäule']]: 1 }], [b.Schwarzglas, 1, { [b.Glas]: 2, 100: 2 }], [b.Eis, 2, { [b.Schneeboden]: 2 }], [b.Moosboden, 1, { [b.Krume]: 1, [b.Goldlaub]: 2 }], [b.Kupferblock, 1, { 101: 6 }], [b.Kernblock, 1, { 106: 6 }],
        ],
        Farben: [
          [b.Glas, 4, { [b.Sand]: 4, 100: 1 }], [b['Rotes Glas'], 4, { [b.Glas]: 4, 103: 1 }], [b['Gelbes Glas'], 4, { [b.Glas]: 4, [b.Sonnenauge]: 1 }], [b['Blaues Glas'], 4, { [b.Glas]: 4, [b.Sternglocke]: 1 }], [b['Grünes Glas'], 4, { [b.Glas]: 4, [b.Blaunadeln]: 1 }],
          [b['Rote Wolle'], 2, { [b.Wolle]: 2, 103: 1 }], [b['Gelbe Wolle'], 2, { [b.Wolle]: 2, [b.Sonnenauge]: 1 }], [b['Violette Wolle'], 2, { [b.Wolle]: 2, [b.Sternglocke]: 1 }], [b['Grüne Wolle'], 2, { [b.Wolle]: 2, [b.Blaunadeln]: 1 }], [b['Türkise Wolle'], 2, { [b.Wolle]: 2, [b.Glimmpilz]: 1 }], [b['Dunkle Wolle'], 2, { [b.Wolle]: 2, 100: 1 }],
        ],
        Licht: [
          [b.Lampe, 4, { 100: 1, [b.Bretter]: 1 }], [b.Laterne, 1, { [b.Lampe]: 2, [b['Dunkle Bretter']]: 2 }], [b.Leuchtstein, 1, { [b.Lampe]: 4, [b.Marmor]: 1 }], [b.Glutblock, 1, { 100: 6 }], [b.Sternblock, 1, { 102: 6 }],
        ],
        Essen: [
          [104, 2, { 103: 4, 100: 1 }], [109, 1, { [b.Glimmpilz]: 2, 103: 1, 100: 1 }], [110, 1, { 103: 6, [b.Sonnenauge]: 2, 100: 1 }], [111, 1, { [b.Glimmpilz]: 1, [b.Sternglocke]: 2, 107: 1 }],
        ],
        Ausrüstung: [
          [112, 1, { [b.Bretter]: 3, 107: 2 }], [113, 8, { 100: 1, [b.Kies]: 2 }], [114, 1, { [b.Krume]: 4, 100: 1 }], [105, 1, { [b.Wolle]: 6, [b.Bretter]: 4 }],
          [119, 1, { 101: 6, [b.Bretter]: 2 }], [120, 1, { 102: 5, 101: 3 }], [121, 1, { 106: 5, 102: 3 }], [116, 1, { 101: 14, [b.Wolle]: 3 }], [117, 1, { 102: 8, 101: 8 }], [118, 1, { 106: 8, [b.Schwarzglas]: 6 }], [123, 1, { 122: 4, 107: 6, 106: 4 }],
        ],
        Besonderes: [
          [b.Nachtlager, 1, { [b.Wolle]: 3, [b.Bretter]: 3 }], [b.Windstein, 1, { 102: 2, [b.Marmor]: 4 }], [b.Leuchtfeuer, 1, { 102: 5, 101: 10, [b.Marmor]: 8 }], [b.Tiefenlot, 1, { 102: 3, 100: 8, [b.Marmor]: 6 }],
          [b.Grollglocke, 1, { 106: 6, 101: 8, [b['Rußziegel']]: 4 }], [b.Grollkrone, 1, { 122: 2, 102: 4 }],
        ],
      };
      const r = Object.entries(liste).flatMap(([gruppe, zeilen]) => zeilen.map(([id, menge, kosten], i) => ({ id, nr: `${gruppe}${i}`, menge, kosten, gruppe, name: menge > 1 ? `${menge} × ${this.name(id)}` : this.name(id) })));
      const naechster = [null, { [b.Bretter]: 6 }, { [b.Schiefer]: 12, [b.Bretter]: 4 }, { 101: 8, 100: 4 }, { 102: 4, 101: 6 }, { 106: 6, 102: 4 }][this.stufe + 1];
      if (naechster) r.unshift({ id: 200 + this.stufe + 1, nr: 'Brecher', menge: 1, kosten: naechster, gruppe: 'Ausrüstung', name: BRECHER[this.stufe + 1] });
      return r.filter((x) => ![105, 112, 116, 117, 118, 119, 120, 121, 123].includes(x.id) || !this.inv[x.id]); // Ausrüstung braucht man nur einmal
    },
    wieOft(r) { return r.id > 200 || (r.id >= 105 && r.menge === 1 && ![109, 110, 111, 114].includes(r.id)) ? Number(this.genug(r)) : Math.min(...Object.entries(r.kosten).map(([id, n]) => Math.floor((this.inv[id] ?? 0) / n))); },
    genug(r) { return Object.entries(r.kosten).every(([id, n]) => (this.inv[id] ?? 0) >= n); },
    schutz() { return this.inv[118] ? 0.6 : this.inv[117] ? 0.42 : this.inv[116] ? 0.25 : 0; },
    klinge() { return this.inv[121] ? 52 : this.inv[120] ? 30 : this.inv[119] ? 15 : 0; },
    aktion(art, wert, mal = 1) {
      if (art === 'herstellen') {
        const alle = this.rezepte(), r = alle.find((x) => x.nr === wert) ?? alle.find((x) => x.id === wert && this.genug(x)), oft = r ? Math.min(mal, this.wieOft(r)) : 0;
        if (!oft) return;
        for (const [id, n] of Object.entries(r.kosten)) this.nehmen(id, n * oft);
        if (r.id > 200) this.stufe = r.id - 200; else this.geben(r.id, r.menge * oft);
        this.ton('checkpoint', { volume: 0.5, pitch: 1.3 });
      }
      if (art === 'ablegen') { const alt = this.reihe.indexOf(wert); if (alt >= 0) this.reihe[alt] = this.reihe[this.nr]; this.reihe[this.nr] = wert; }
      if (art === 'legen') { const [id, platz] = wert, alt = this.reihe.indexOf(id); if (platz < 0) { if (alt >= 0) this.reihe[alt] = 0; } else if (platz < PLAETZE) { if (alt >= 0) this.reihe[alt] = this.reihe[platz]; this.reihe[platz] = id; } }
      if (art === 'platz') this.nr = wert;
      if (art === 'frei') { this.frei = !this.frei; this.fliegt = false; }
      if (art === 'neu') { this.verworfen = true; try { globalThis.localStorage?.setItem(PLATZ, JSON.stringify({ seed: 1 + Math.floor(Math.random() * 1e6), edits: {} })); } catch { /* ohne Speicher */ } this.engine.hud.gewonnen = true; this.engine.hud.neustart = true; }
      this.fenster(true);
    },
    gruppe(id) { const x = this.welt.blocks[id]; return x ? (x.kind === 3 ? 'Pflanzen' : 'Blöcke') : ESSBAR[id] ? 'Essen' : id === 105 || (id > 111 && id !== 122) ? 'Ausrüstung' : 'Werkstoffe'; },
    fenster(offen) {
      if (!offen) { this.engine.hud.fenster = null; return; }
      const b = this.welt.blocks, eigen = Object.entries(this.inv).map(([id, n]) => [Number(id), n]);
      const alle = this.frei ? [...b.filter((x) => x.kind && x.id !== this.b.Wasser && x.id !== this.b.Urgestein).map((x) => [x.id, '∞']), [112, '∞'], [115, '∞']] : eigen;
      const teile = [this.klinge() && this.name(this.inv[121] ? 121 : this.inv[120] ? 120 : 119), this.schutz() && `${this.name(this.inv[118] ? 118 : this.inv[117] ? 117 : 116)} (−${Math.round(this.schutz() * 100)} % Schaden)`].filter(Boolean);
      this.engine.hud.fenster = {
        dinge: alle.map(([id, n]) => [id, n, this.name(id), this.gruppe(id)]), frei: this.frei, brecher: [BRECHER[this.stufe], ...teile].join(' · '), gemeinsam: this.gemeinsam, reihe: this.reihe.map((id) => [id, this.name(id), this.frei ? '' : this.inv[id] ?? 0]), nr: this.nr,
        rezepte: this.frei ? [] : this.rezepte().map((r) => ({ id: r.id, nr: r.nr, gruppe: r.gruppe, name: r.name, oft: this.wieOft(r), kosten: Object.entries(r.kosten).map(([id, n]) => [Number(id), `${Math.min(this.inv[id] ?? 0, n)}/${n} ${this.name(id)}`, (this.inv[id] ?? 0) >= n]), geht: this.genug(r) })),
      };
    },
    speichern() {
      if (this.gemeinsam || !this.bereit || this.verworfen) return;
      const stand = { seed: this.welt.seed, edits: this.welt.save(), ort: this.entity.position, uhr: this.uhr?.uhr ?? 10 };
      for (const k of STAND) stand[k] = this[k];
      try { globalThis.localStorage?.setItem(PLATZ, JSON.stringify(stand)); } catch { if (!this.voll) { this.voll = true; this.text('Der Browser-Speicher ist voll, der Spielstand wird nicht mehr gesichert', 8); } }
    },

    // ---------- Aufgaben ----------
    aufgabe() {
      const b = this.b, hat = (id) => this.inv[id] ?? 0;
      const liste = [
        ['Baue Stämme ab (linke Maustaste halten)', () => `${Math.min(4, hat(b.Stamm))}/4`, () => hat(b.Stamm) >= 4 || this.stufe],
        ['Drücke E und stelle Bretter und einen Holzbrecher her', () => '', () => this.stufe >= 1],
        ['Baue Schiefer ab und verbessere den Brecher', () => `${Math.min(12, hat(b.Schiefer))}/12`, () => this.stufe >= 2],
        ['Finde Glut im Fels und stelle Lampen her', () => '', () => hat(b.Lampe) > 0 || this.stufe > 2],
        ['Suche Kupfer in Höhlen oder Ruinen', () => `${Math.min(8, hat(101))}/8`, () => this.stufe >= 3],
        ['Finde Sternsplitter: tief unten oder auf den Himmelsinseln', () => `${Math.min(5, hat(102))}/5`, () => hat(102) >= 5 || hat(b.Leuchtfeuer) || this.feuer.length],
        ['Stelle ein Leuchtfeuer her und setze es unter freien Himmel', () => '', () => this.feuer.length > 0],
        ['Stelle ein Tiefenlot her, setze es und bleib darauf stehen', () => '', () => this.besucht],
        ['Suche im Glutgrund grüne Kernadern (Sternbrecher nötig)', () => `${Math.min(6, hat(106))}/6`, () => hat(106) >= 6 || hat(b.Grollglocke) || this.sieg],
        ['Stelle eine Grollglocke her, setze sie in der Arena und läute sie (Rechtsklick)', () => '', () => this.wurm || this.sieg],
        ['Besiege den Grollwurm: weiche dem Stoß aus und schlag zu, solange er benommen ist', () => '', () => this.sieg],
      ];
      while (this.ziel < liste.length && liste[this.ziel][2]()) { this.ziel++; if (this.ziel < liste.length) this.ton('checkpoint', { volume: 0.6 }); }
      return this.frei ? '' : this.ziel < liste.length ? `${liste[this.ziel][0]} ${liste[this.ziel][1]()}`.trim() : '';
    },
    strahl(p) {
      this.scene.spawn({ name: 'Lichtstrahl', position: [p[0] + 0.5, p[1] + 61, p[2] + 0.5], scale: [0.5, 120, 0.5], mesh: { shape: 'cylinder', color: [0.5, 0.8, 1], emissive: [0.4, 0.75, 1], emissiveStrength: 2.4, opacity: 0.3, castShadow: false }, script: { name: 'Autolicht', params: { tempo: 0.4 } } });
      this.scene.spawn({ name: 'Leuchtfeuerlicht', position: [p[0] + 0.5, p[1] + 2, p[2] + 0.5], light: { color: [0.5, 0.8, 1], intensity: 30, range: 26 }, particles: { rate: 40, lifetime: 3, speed: 4, spread: 0.3, size: 0.12, color: [0.4, 0.8, 1], brightness: 4 } });
    },

    // ---------- Leben ----------
    schaden(menge, von = null) {
      if (this.frei || this.leben <= 0 || !this.bereit) return;
      this.leben -= menge * (von ? 1 - this.schutz() : 1);
      this.verletzt = this.engine.time;
      this.engine.hud.wunde = Math.round(this.engine.time * 10);
      this.ton('hurt', { volume: 0.7 });
      if (von) { const d = v3.norm(v3.sub(this.entity.position, von)); this.v = [d[0] * 7, 5, d[2] * 7]; }
      if (this.leben > 0) return;
      this.leben = 100; this.hunger = 100; this.luft = 100; this.v = [0, 0, 0];
      this.entity.teleport(this.heim);
      this.text('Du bist am Startpunkt aufgewacht. Deine Sachen hast du noch.', 6);
      this.ton('fail');
    },
    update(dt) {
      const e = this.entity, p = [...e.position], w = this.welt, input = this.input, hud = this.engine.hud;
      if (!this.engine.renderer) w.stream(p, 1); // ohne Bild (Tests) lädt niemand sonst
      if (!this.bereit) {
        hud.meldung = 'Die Welt entsteht …';
        this.kamera(p, 0);
        if (!w.loaded(p[0], p[2]) || (this.engine.renderer && w.chunks.size < 30)) return;
        if (p[1] === this.heim[1]) { 
          for (let i = 0; i < 80; i++) { // freie Stelle neben den Bäumen
            const x = Math.floor(p[0]) + Math.round(Math.cos(i * 2.4) * i * 0.18), z = Math.floor(p[2]) + Math.round(Math.sin(i * 2.4) * i * 0.18), y = w.surface(x, z);
            if (w.blocks[w.get(x, y, z)].kind === 1 && y < 60) { p[0] = x + 0.5; p[2] = z + 0.5; break; }
          }
          p[1] = w.surface(Math.floor(p[0]), Math.floor(p[2])) + 1.95;
          this.heim = [...p];
        }
        e.teleport(p);
        this.bereit = true;
        this.text(this.gemeinsam ? 'Ihr baut gemeinsam in einer Welt' : 'Willkommen im Sternbruch', 4);
      }
      this.stimmung(p[0] > TIEF_AB);
      if (!w.loaded(p[0], p[2])) { this.kamera(p, 0); hud.meldung = 'Die Gegend entsteht …'; this.ende = this.engine.time + 0.2; return; }
      if (this.ende && this.engine.time > this.ende) { hud.meldung = ''; this.ende = 0; }
      if (input.pressed('KeyE', 'Tab')) this.fenster(!hud.fenster);
      const offen = !!hud.fenster, uhr = this.uhr?.uhr ?? 12, nacht = uhr > 19.3 || uhr < 5.2;
      if (!offen) {
        const k = 0.13 * (this.cam.get('camera').fov / 72);
        this.yaw -= input.mouse.dx * k;
        this.pitch = Math.max(-89, Math.min(89, this.pitch - input.mouse.dy * k));
        if (input.mouse.wheel) this.nr = (this.nr + input.mouse.wheel + PLAETZE * 9) % PLAETZE;
        for (let i = 0; i < PLAETZE; i++) if (input.pressed(`Digit${i + 1}`)) this.nr = i;
        if (input.pressed('Pad5')) this.nr = (this.nr + 1) % PLAETZE;
        if (input.pressed('Pad4')) this.nr = (this.nr + PLAETZE - 1) % PLAETZE;
        if (input.pressed('KeyV')) this.ansicht = (this.ansicht + 1) % 2;
      }
      this.laufen(p, dt, offen);
      this.lot(p, dt);
      this.schuesse(dt, p);
      if (offen) this.abbau = 0; else this.werken(p, dt);
      this.kamera(p, dt);

      // Hunger, Heilung, Luft
      if (!this.frei) {
        this.hunger = Math.max(0, this.hunger - dt * (this.rennt ? 0.32 : 0.13));
        if (this.hunger > 40 && this.leben < 100 && this.engine.time - (this.verletzt ?? 0) > 5) this.leben = Math.min(100, this.leben + 3 * dt);
        const tauch = w.inWater([p[0], p[1] + 0.72, p[2]]);
        this.luft = tauch ? this.luft - dt * 6 : Math.min(100, this.luft + dt * 40);
        this.not = (this.not ?? 0) + dt;
        if (this.not > 1.2) { this.not = 0; if (this.luft < 0) this.schaden(10); if (this.hunger <= 0 && this.leben > 12) this.schaden(4); }
        this.luft = Math.max(-1, this.luft);
      }
      if ((this.takt += dt) > 1.2) { this.takt = 0; this.leben_verteilen(p, nacht); }
      if ((this.sicher += dt) > 12) { this.sicher = 0; this.speichern(); }
      if (this.post?.length && this.engine.network.socket?.bufferedAmount < 30000) this.engine.network.send('bloecke', this.post.shift());
      w.tick(this.engine.time);
      this.spritzen(p);

      const id = this.reihe[this.nr];
      hud.balken = this.frei ? null : [['Leben', Math.ceil(this.leben), '#ff6b5e'], ['Hunger', Math.ceil(this.hunger), '#ffb648'], ...(this.luft < 99 ? [['Luft', Math.max(0, Math.ceil(this.luft)), '#5cc8ff']] : []), ...(this.wurm ? [['Wurm', Math.max(0, Math.ceil(this.wurm.anteil * 100)), '#46e0b0']] : [])];
      hud.schnell = this.reihe.map((x, i) => [this.frei || this.inv[x] ? x : 0, this.frei ? '' : this.inv[x] ?? 0, i === this.nr]);
      hud.inhand = offen || !id || !(this.frei || this.inv[id]) ? '' : this.name(id);
      hud.aufgabe = this.aufgabe();
      hud.fadenkreuz = offen ? '' : ' ';
      hud.fortschritt = Math.round(this.abbau * 20) / 20;
      hud.Brecher = this.frei ? 'freies Bauen' : BRECHER[this.stufe];
      delete hud.Tiefe; delete hud.Arena;
      if (this.unten) hud.Arena = `${Math.round(Math.hypot(p[0] - ARENA[0], p[2]))} m`; else hud.Tiefe = `${Math.round(p[1] - 0.9 - w.sea)} m`;
    },

    // ---------- Glutgrund ----------
    stimmung(unten) { // Himmel und Nebel; die Tageszeit setzt ihre Farben vorher in jedem Schritt neu
      const env = this.scene.environment;
      if (unten !== this.unten) {
        this.oben ??= Object.fromEntries(['fogDensity', 'clouds', 'volumetric', 'stars', 'rain', 'snow', 'ambient'].map((k) => [k, env[k]]));
        Object.assign(env, unten ? { ambient: this.oben.ambient * 3.2, fogDensity: 0.011, clouds: 0, volumetric: 0, rain: 0, snow: 0 } : this.oben);
        this.unten = unten;
      }
      if (unten) Object.assign(env, { zenith: [0.62, 0.42, 0.46], horizon: [0.5, 0.26, 0.21], ground: [0.66, 0.38, 0.28], sunIntensity: 0, stars: 0 });
    },
    lot(p, dt) { // Tiefenlot: wer darauf stehen bleibt, sinkt in den Glutgrund oder kehrt zurück
      const w = this.welt, x = Math.floor(p[0]), y = Math.floor(p[1] - 1.05), z = Math.floor(p[2]), steht = this.boden && w.get(x, y, z) === this.b.Tiefenlot;
      if (this.lotort && v3.dist(p, this.lotort) > 1.5) this.lotort = null; // nach der Ankunft erst heruntertreten
      if (!steht) this.lotzeit = 0; else if (!this.lotort) {
        this.lotzeit += dt;
        this.engine.particles.emit([p[0], p[1] - 0.8, p[2]], { count: 2, speed: 3 + this.lotzeit * 3, spread: 0.3, lifetime: 0.9, size: 0.09, color: [0.3, 1, 0.75], brightness: 3 });
        if (this.lotzeit > 1.6) this.reise(p);
      }
      if (this.boden && !this.frei && w.get(x, y, z) === this.b.Glutkruste && (this.heiss = (this.heiss ?? 0) - dt) < 0) { this.heiss = 0.7; this.schaden(6); this.engine.particles.emit([p[0], p[1] - 0.8, p[2]], { count: 14, speed: 2, gravity: 2, lifetime: 0.8, size: 0.08, color: [1, 0.5, 0.15], brightness: 3 }); }
    },
    reise(p) {
      const hinab = !this.unten;
      if (hinab) { this.rueck = [p[0], p[1] + 0.05, p[2]]; this.besucht = true; }
      const ziel = hinab ? [TIEF + 120.5, 41.95, 0.5] : this.rueck ?? this.heim;
      this.wurm?.gehen();
      this.entity.teleport(ziel);
      p.splice(0, 3, ...ziel);
      this.v = [0, 0, 0]; this.lotort = [...ziel]; this.lotzeit = 0; this.fliegt = false;
      if (hinab) this.yaw = 90;
      this.stimmung(hinab);
      this.ton('boost', { pitch: hinab ? 0.5 : 1.2 });
      this.text(hinab ? 'Der Glutgrund. Der Weg nach Westen führt zur Arena. Glühender Boden verbrennt dich.' : 'Zurück an der Oberfläche', 6);
    },
    laeuten(hit) {
      if (this.wurm) return;
      if (!this.unten || Math.hypot(hit.x - TIEF, hit.z) > 34) { this.text('Die Glocke klingt matt. Sie gehört in die Arena im Glutgrund.', 4); this.ton('checkpoint', { pitch: 0.4 }); return; }
      this.ton('win', { pitch: 0.4 }); this.ton('thunder');
      this.text('Der Boden bebt. Der Grollwurm erwacht!', 5);
      const e = this.scene.spawn({ name: 'Grollwurm', position: [TIEF + 0.5, 30, 0.5], script: { name: 'Grollwurm' } });
      this.wurm = { anteil: 1, e, gehen: () => { this.engine.script(e, 'Grollwurm')?.ende(false); this.wurm = null; } };
    },
    gesiegt(ort) {
      this.wurm = null; this.sieg = true;
      this.geben(122, 6);
      this.ton('win'); this.ton('boom');
      this.text('Der Grollwurm ist besiegt! +6 Grollschuppen: daraus werden Grollschwingen, mit denen du fliegst.', 10);
      for (let k = 0; k < 8; k++) this.engine.particles.emit([ort[0], ort[1] + k * 2, ort[2]], { count: 130, speed: 10, gravity: -4, lifetime: 2.6, color: [0.3 + Math.random() * 0.7, 1, 0.75], size: 0.2, brightness: 3 });
    },
    schiessen(ort, v, eigen, schaden) {
      if (this.geschosse.length > 40) return;
      const e = this.scene.spawn({ name: 'Glutkugel', position: ort, scale: eigen ? 0.22 : 0.6, mesh: { shape: 'sphere', color: [1, 0.4, 0.1], emissive: eigen ? [1, 0.6, 0.2] : [0.3, 1, 0.7], emissiveStrength: 6, castShadow: false } });
      this.geschosse.push({ e, p: [...ort], v: [...v], eigen, schaden, zeit: 4 });
    },
    schuesse(dt, p) {
      this.geschosse = this.geschosse.filter((g) => {
        g.zeit -= dt; g.v[1] -= 11 * dt;
        const weg = v3.len(g.v) * dt, wand = this.welt.raycast(g.p, v3.norm(g.v), weg, false);
        g.p = v3.addScaled(g.p, g.v, dt);
        g.e.position = g.p;
        this.engine.particles.emit(g.p, { count: 1, speed: 0.6, lifetime: 0.5, size: 0.09, color: g.eigen ? [1, 0.5, 0.15] : [0.3, 1, 0.7], brightness: 3 });
        const opfer = g.eigen ? this.wesen.find((x) => x.active && v3.dist(x.position, g.p) < (x.radius ?? 0.7) + 0.35) : null, mich = !g.eigen && v3.dist(p, g.p) < 1.3;
        if (opfer) this.treffen(opfer, g.schaden, v3.norm(g.v));
        if (mich) this.schaden(g.schaden, g.p);
        if (!opfer && !mich && !wand && g.zeit > 0) return true;
        this.engine.particles.emit(g.p, { count: 26, speed: 4, gravity: -5, lifetime: 0.6, size: 0.1, color: g.eigen ? [1, 0.5, 0.15] : [0.3, 1, 0.7], brightness: 3 });
        this.ton('boom', { position: g.p, volume: 0.35, pitch: 1.8 });
        this.scene.destroy(g.e);
        return false;
      });
    },
    treffen(x, menge, d) { if (x.treffer) x.treffer(menge, d); else this.engine.script(x, 'Wesen')?.treffer(menge, d, this); },
    krug(o, d, hand) { // Wasser schöpfen und ausgießen, die Menge bleibt erhalten
      const w = this.welt;
      if (hand === 114) {
        for (let t = 0.2; t < 5; t += 0.1) {
          const q = v3.addScaled(o, d, t).map(Math.floor);
          if (w.solid(...q)) break;
          const n = w.amount(...q);
          if (!n) continue;
          if (n < 8) { this.text('Hier steht zu wenig Wasser für einen vollen Krug', 2.5); break; }
          this.aendern(...q, 0); this.nehmen(114); this.geben(115); this.ton('splash', { volume: 0.4, pitch: 1.4 });
          break;
        }
        return;
      }
      const hit = w.raycast(o, d, 5.2, false);
      if (!hit) return;
      const q = [hit.x + hit.normal[0], hit.y + hit.normal[1], hit.z + hit.normal[2]], id = w.get(...q);
      if (id && w.blocks[id].kind !== 3) { this.text('Dort ist kein Platz für Wasser', 2.5); return; }
      if (this.unten) { this.engine.particles.emit(q.map((c) => c + 0.5), { count: 40, speed: 2, gravity: 2, lifetime: 1.4, size: 0.3, color: [0.8, 0.85, 0.9], brightness: 0.4 }); this.text('Das Wasser verdampft sofort', 2.5); } else this.aendern(...q, this.b.Wasser);
      if (!this.frei) { this.nehmen(115); this.geben(114); }
      this.ton('splash', { volume: 0.5 });
    },

    spritzen(p) { // fallendes Wasser: Tropfen unterwegs, beim Aufprall Spritzer, Gischt und Ton
      const teile = this.engine.particles;
      let laut = 0, ort = null;
      for (const s of this.welt.flow.splashes.splice(0)) {
        const mitte = [s.x + 0.5, s.y + 0.06, s.z + 0.5], fern = v3.dist(mitte, p), menge = s.amount / 8;
        if (fern > 48) continue;
        const wucht = Math.min(3.5, Math.sqrt(s.fall)) * (0.7 + 0.5 * menge);
        teile.emit(mitte, { count: Math.round(10 + 14 * wucht), speed: 1.6 + 1.7 * wucht, spread: 0.65, gravity: -13, lifetime: 0.55 + 0.12 * wucht, size: 0.07, color: [0.78, 0.9, 1], brightness: 0.9 });
        if (s.fall > 1) teile.emit(mitte, { count: Math.round(1 + 2 * wucht), speed: 0.9 + 0.4 * wucht, spread: 0.9, gravity: -0.6, lifetime: 1.3, size: 0.4, color: [0.7, 0.82, 0.92], brightness: 0.16 });
        const l = wucht / (1 + fern * 0.12);
        if (l > laut) { laut = l; ort = mitte; }
      }
      for (const d of this.welt.flow.drops) { // Tropfen am Rand der Strahlen, die Strahlen selbst zeichnet die Engine
        const t = this.engine.time - d.start, y = d.y + 0.6 - (0.6 * t + 9 * t * t);
        if (Math.random() < 0.3 && Math.hypot(d.x - p[0], d.z - p[2]) < 48) teile.emit([d.x + 0.5, y, d.z + 0.5], { count: 1, speed: 1.3, spread: 1, gravity: -15, lifetime: 0.6, size: 0.06, color: [0.75, 0.88, 1], brightness: 0.8 });
      }
      if (ort && this.engine.time > (this.platsch ?? 0)) { this.platsch = this.engine.time + 0.16; this.ton('splash', { position: ort, volume: Math.min(0.6, 0.16 * laut + 0.08), pitch: 0.85 + Math.random() * 0.5 }); }
    },
    laufen(p, dt, offen) {
      const w = this.welt, input = this.input, half = HALB, v = this.v, b = this.b;
      const [x, y] = offen ? [0, 0] : input.axis(), dreh = quat.axisAngle([0, 1, 0], (this.yaw * Math.PI) / 180), dir = quat.rotate(dreh, [x, 0, -y]);
      const nass = w.inWater([p[0], p[1] - 0.3, p[2]]), tief = w.inWater([p[0], p[1] + 0.4, p[2]]), hoch = !offen && input.held('Space', 'Pad0'), tipp = !offen && input.pressed('Space', 'Pad0');
      this.rennt = !offen && input.held('ShiftLeft', 'Pad10') && y > 0 && (this.hunger > 8 || this.frei);
      if ((this.frei || this.inv[123]) && tipp) { if (this.engine.time - (this.letzterTipp ?? -9) < 0.3) { this.fliegt = !this.fliegt; v[1] = 0; } this.letzterTipp = this.engine.time; }
      const tempo = this.fliegt ? (this.rennt ? 22 : 11) : nass ? 3 : this.rennt ? 6.9 : 4.5, k = 1 - Math.exp(-(this.boden || this.fliegt ? 13 : nass ? 5 : 3.2) * dt);
      v[0] += (dir[0] * tempo - v[0]) * k;
      v[2] += (dir[2] * tempo - v[2]) * k;
      // Luftsäule über einem Windstein
      let wind = false;
      for (let t = 1, q = [Math.floor(p[0]), Math.floor(p[1] - 0.9), Math.floor(p[2])]; t < 80; t++) {
        const id = w.get(q[0], q[1] - t + 1, q[2]);
        if (id === b.Windstein) { wind = true; break; }
        if (id && w.blocks[id].kind !== 3) break;
      }
      if (this.fliegt) v[1] += ((hoch - input.held('ControlLeft', 'KeyC')) * 10 - v[1]) * k;
      else if (wind && !input.held('ControlLeft', 'KeyC')) {
        v[1] += (10 - v[1]) * (1 - Math.exp(-3 * dt));
        if (Math.random() < dt * 30) this.engine.particles.emit(v3.add(p, [(Math.random() - 0.5) * 1.6, -1, (Math.random() - 0.5) * 1.6]), { count: 1, speed: 9, spread: 0.05, lifetime: 1.2, size: 0.06, color: [0.4, 1, 0.8] });
      } else if (nass) v[1] += ((hoch ? 3.6 : -1.4) - v[1]) * (1 - Math.exp(-4 * dt));
      else {
        v[1] -= 25 * dt;
        this.gleitet = hoch && !this.boden && v[1] < -1 && !!this.inv[105];
        if (this.gleitet) { v[1] = Math.max(v[1], -2.2); const f = quat.rotate(dreh, [0, 0, -1]); v[0] += (f[0] * 9 - v[0]) * dt * 1.4; v[2] += (f[2] * 9 - v[2]) * dt * 1.4; }
      }
      if (!nass) this.gleitet &&= !this.boden; else this.gleitet = false;
      if (hoch && this.boden && !this.fliegt && !nass) { v[1] = 8.5; this.boden = false; this.ton('jump', { volume: 0.25 }); }
      const vorher = v[1], hit = w.move(p, half, v, dt);
      if (nass && hit.wall && hoch) v[1] = 6.5; // aus dem Wasser an Land steigen
      if (hit.ground && !this.boden && !nass) {
        if (vorher < -15.5) this.schaden((-vorher - 14.5) * 5.5);
        if (vorher < -5) this.ton('step', { volume: Math.min(2, -vorher / 7), pitch: 0.7 });
      }
      if (nass && !this.nass && vorher < -4) { this.ton('splash', { volume: 0.7 }); this.engine.particles.emit([p[0], p[1] - 0.2, p[2]], { count: 40, speed: 4, gravity: -12, color: [0.8, 0.9, 1], brightness: 0.8, size: 0.09, spread: 0.6 }); }
      this.nass = nass;
      this.boden = hit.ground;
      if (hit.ground) this.fliegt = false;
      if (this.unten) p[0] = Math.max(TIEF_AB + 200, p[0]); else if (p[0] > TIEF_AB - 300) { p[0] = TIEF_AB - 300; this.text('Hier endet die Welt', 2); }
      if (p[1] < 0.5) { p[1] = w.surface(Math.floor(p[0]), Math.floor(p[2])) + 2; v[1] = 0; }
      const schnell = Math.hypot(v[0], v[2]);
      if (this.boden && (this.weit += schnell * dt) > (schnell > 5.5 ? 2.3 : 1.7)) { this.weit = 0; this.ton('step', { pitch: w.blocks[w.at3([p[0], p[1] - 1.1, p[2]])]?.klang ?? 1, volume: 0.8 }); }
      this.entity.position = p;
      // Figur für Schatten, Spiegelbild, Außenansicht und Mitspieler
      this.entity.rotation = quat.fromEuler([0, this.yaw, 0]);
      const a = this.entity.get('animation');
      a.clip = tief ? 'Schwimmen' : this.gleitet ? 'Gleiten' : !this.boden ? 'Springen' : schnell < 0.4 ? 'Stehen' : schnell < 5.4 ? 'Gehen' : 'Rennen';
      a.speed = { Gehen: schnell / 2.2, Rennen: schnell / 6.2 }[a.clip] ?? 1;
      this.entity.get('mesh').hidden = !this.ansicht;
    },

    // ---------- Abbauen und Bauen ----------
    blick() { return quat.rotate(quat.fromEuler([this.pitch, this.yaw, 0]), [0, 0, -1]); },
    auge(p) { return [p[0], p[1] + 0.72, p[2]]; },
    werken(p, dt) {
      const w = this.welt, input = this.input, o = this.auge(p), d = this.blick(), hit = w.raycast(o, d, this.frei ? 7 : 5.2), hand = this.reihe[this.nr];
      this.pause = Math.max(0, (this.pause ?? 0) - dt);
      this.schwung = Math.max(0, this.schwung - dt * 3.6);
      const los = input.held('Mouse0', 'Pad7');
      const gegner = this.wesen.filter((x) => x.active).map((x) => { const m = v3.sub(v3.add(x.position, [0, 0.4, 0]), o), t = v3.dot(m, d); return [t - (x.radius ?? 0), v3.len(v3.addScaled(m, d, -t)), x]; }).filter(([t, r, x]) => t > -2 && t < 4.2 && r < (x.radius ?? 0.75) && (!hit || t < hit.distance + 0.4)).sort((a, b) => a[0] - b[0])[0]?.[2];
      if (los && this.schwung <= 0) this.schwung = 1;
      if (gegner && input.pressed('Mouse0', 'Pad7') && !this.pause) {
        this.pause = 0.32;
        this.treffen(gegner, 9 + this.stufe * 7 + this.klinge(), d);
        return;
      }
      const kaputt = hit && w.blocks[hit.id];
      if (hit) this.rahmen.teleport([hit.x + 0.5, hit.y + 0.5, hit.z + 0.5]); else this.rahmen.teleport([0, -50, 0]);
      const key = hit && `${hit.x},${hit.y},${hit.z}`;
      if (key !== this.stelle || !los || gegner) { this.stelle = key; this.abbau = 0; }
      if (hit && los && !gegner && !this.pause) {
        if (this.frei) { this.abbau = 1; this.pause = 0.2; } else if (this.stufe < kaputt.stufe || kaputt.zeit === Infinity) {
          if (!this.warnung || this.engine.time > this.warnung) { this.warnung = this.engine.time + 3; this.text(kaputt.zeit === Infinity ? 'Urgestein lässt sich nicht abbauen' : `Dafür brauchst du: ${BRECHER[kaputt.stufe]}`, 2.5); }
        } else this.abbau += dt / (kaputt.zeit / (1 + this.stufe * 1.15));
        if ((this.klopf = (this.klopf ?? 0) - dt) < 0) {
          this.klopf = 0.24;
          this.ton('hit', { volume: 0.35, pitch: kaputt.klang });
          this.engine.particles.emit(v3.addScaled(v3.addScaled(o, d, hit.distance), hit.normal, 0.05), { count: 3, speed: 2, gravity: -12, lifetime: 0.5, size: 0.05, color: w.color(hit.id), brightness: 0.7 });
        }
        if (this.abbau >= 1) this.abbauen(hit);
      }
      this.rahmen.children.forEach((c) => { c.get('mesh').emissiveStrength = this.abbau * 4; });
      if (input.pressed('Mouse1') && hit && this.frei) this.reihe[this.nr] = hit.id;
      if (input.pressed('Mouse2', 'Pad6') && hit?.id === this.b.Grollglocke) { this.pause = 0.6; this.laeuten(hit); return; }
      if (input.pressed('Mouse2', 'Pad6') && hit?.id === this.b.Nachtlager) {
        const uhr = this.uhr?.uhr ?? 12, nacht = uhr > 19 || uhr < 5.5;
        this.pause = 0.6; this.heim = [hit.x + 0.5, hit.y + 2, hit.z + 0.5];
        if (nacht && !this.gemeinsam && this.uhr) { this.uhr.uhr = 6.3; this.leben = Math.min(100, this.leben + 40); }
        this.text(nacht && !this.gemeinsam ? 'Ausgeschlafen. Hier wachst du ab jetzt auf.' : 'Hier wachst du ab jetzt auf. Nachts kannst du hier schlafen.', 4);
        this.ton('checkpoint');
        return;
      }
      if (input.held('Mouse2', 'Pad6') && !this.pause && hand) {
        if (hand === 112) {
          if (!this.frei && !this.inv[112]) return;
          if (!this.frei && !this.inv[113]) { this.pause = 1; this.text('Dir fehlen Glutkugeln', 2); return; }
          if (!this.frei) this.nehmen(113);
          this.pause = 0.45; this.schwung = 1;
          this.schiessen(v3.addScaled(o, d, 0.6), v3.addScaled([0, 1.5, 0], d, 30), true, 26 + this.stufe * 4);
          this.ton('shot', { volume: 0.4, pitch: 1.5 });
          return;
        }
        if ((hand === 114 || hand === 115) && (this.frei || this.inv[hand])) { this.pause = 0.4; this.krug(o, d, hand); return; }
        if (ESSBAR[hand] && !this.frei) {
          if ((this.hunger > 97 && !(ESSBAR[hand][1] && this.leben < 97)) || !this.inv[hand]) return;
          this.nehmen(hand);
          this.hunger = Math.min(100, this.hunger + ESSBAR[hand][0]);
          this.leben = Math.min(100, this.leben + ESSBAR[hand][1]);
          this.pause = 0.5; this.schwung = 1;
          this.ton('pickup', { volume: 0.6, pitch: 0.6 });
        } else if (hit && hand < 100) this.setzen(hit, hand, p);
      }
    },
    abbauen({ x, y, z, id }) {
      const w = this.welt, b = w.blocks[id];
      this.aendern(x, y, z, 0);
      this.abbau = 0;
      if (!this.frei) {
        this.geben(b.gibt, b.menge);
        if ([this.b.Goldlaub, this.b.Nachtlaub, this.b.Rubinlaub].includes(id) && Math.random() < 0.12) this.geben(103);
        if (b.gibt >= 100) this.ton('pickup', { volume: 0.6 });
      }
      this.ton('hit', { pitch: b.klang * 0.8, volume: 0.9 });
      this.engine.particles.emit([x + 0.5, y + 0.5, z + 0.5], { count: 22, speed: 3, gravity: -13, lifetime: 0.7, size: 0.08, color: w.color(id), brightness: 0.7 });
      this.feuer = this.feuer.filter((f) => f[0] !== x || f[1] !== y || f[2] !== z);
      if (id === this.b.Leuchtfeuer) for (const s of [...this.scene.findAll('Lichtstrahl'), ...this.scene.findAll('Leuchtfeuerlicht')]) if (Math.hypot(s.position[0] - x - 0.5, s.position[2] - z - 0.5) < 0.6) this.scene.destroy(s);
    },
    setzen(hit, id, p) {
      const w = this.welt, b = w.blocks[id], ersetzt = w.blocks[hit.id].kind === 3, [x, y, z] = ersetzt ? [hit.x, hit.y, hit.z] : [hit.x + hit.normal[0], hit.y + hit.normal[1], hit.z + hit.normal[2]];
      if (!b || (!this.frei && !(this.inv[id] > 0)) || w.solid(x, y, z)) return;
      const imWeg = b.kind !== 3 && Math.abs(p[0] - x - 0.5) < 0.8 && Math.abs(p[2] - z - 0.5) < 0.8 && Math.abs(p[1] - y - 0.5) < 1.4;
      if (imWeg || (b.kind === 3 && !w.solid(x, y - 1, z))) return;
      if (!this.aendern(x, y, z, id)) return;
      if (!this.frei) this.nehmen(id);
      this.pause = 0.2; this.schwung = 0.7;
      this.ton('build', { pitch: b.klang, volume: 0.9 });
      if (id === this.b.Leuchtfeuer) {
        if (w.surface(x, z) > y) { this.text('Das Leuchtfeuer braucht freien Himmel über sich', 4); return; }
        this.feuer.push([x, y, z]);
        this.strahl([x, y, z]);
        this.ton('win');
        this.text('Das Leuchtfeuer brennt! In seiner Nähe wagen sich keine Schattlinge heran.', 9);
        for (let k = 0; k < 6; k++) this.engine.particles.emit([x + 0.5, y + 4 + k * 3, z + 0.5], { count: 120, speed: 9, gravity: -4, lifetime: 2.5, color: [0.4 + Math.random() * 0.6, 0.7, 1], size: 0.2 });
      }
    },
    aendern(x, y, z, id) {
      const ok = this.welt.set(x, y, z, id);
      if (ok && this.gemeinsam) this.engine.network.send('block', [x, y, z, id]);
      return ok;
    },

    // ---------- Kamera und Hand ----------
    kamera(p, dt) {
      const o = this.auge(p), rot = quat.fromEuler([this.pitch, this.yaw, 0]), schnell = Math.hypot(this.v[0], this.v[2]), linse = this.cam.get('camera');
      const gang = this.boden ? Math.min(1, schnell / 5) : 0;
      this.schritt = (this.schritt ?? 0) + schnell * dt * 1.9;
      if (this.ansicht) {
        const d = quat.rotate(rot, [0.12, 0.08, 1]), hit = this.welt.raycast(o, v3.norm(d), 4.6, false);
        o[0] += d[0] * ((hit?.distance ?? 4.6) - 0.3); o[1] += d[1] * ((hit?.distance ?? 4.6) - 0.3); o[2] += d[2] * ((hit?.distance ?? 4.6) - 0.3);
      } else o[1] += Math.abs(Math.sin(this.schritt)) * 0.05 * gang;
      this.cam.position = o;
      this.cam.rotation = rot;
      linse.fov += ((this.rennt && schnell > 5 ? 80 : 72) - linse.fov) * (1 - Math.exp(-8 * dt));
      const id = this.reihe[this.nr], block = this.welt.blocks[id], zeigt = block && (this.frei || this.inv[id]), s = Math.sin(this.schwung * Math.PI), an = !this.ansicht && this.bereit;
      const ding = !zeigt && id >= 100 && (this.frei || this.inv[id]) ? id : !zeigt && this.stufe ? 200 + this.stufe : 0, werkzeug = ding > 200 || (ding >= 119 && ding <= 121), trinkt = ding && !werkzeug && ding !== 112 ? s : 0;
      this.hand.position = [0.4 + Math.cos(this.schritt) * 0.015 * gang - s * 0.12, -0.36 - Math.abs(Math.sin(this.schritt)) * 0.02 * gang + s * 0.08, -0.72 - s * 0.14];
      this.hand.rotation = quat.fromEuler([-12 - s * (trinkt ? -18 : 62), 14, zeigt ? 0 : -8]);
      this.stein.active = an && !!zeigt;
      this.ding.active = an && ding > 0;
      if (ding) {
        const m = this.ding.get('mesh'), glanz = [102, 106, 113, 117, 118, 120, 121, 204, 205].includes(ding);
        m.shape = `item:${ding}`; m.color = [1, 1, 1]; m.emissive = ding === 113 ? [1, 0.4, 0.1] : [0.4, 0.8, 0.9]; m.emissiveStrength = glanz ? 0.06 : 0;
        this.ding.scale = werkzeug ? [0.66, 0.66, 0.66] : [0.4, 0.4, 0.4];
        this.ding.position = werkzeug ? [0.02, 0.12, 0.02] : [0, 0.08 + trinkt * 0.1, 0];
        this.ding.rotation = quat.fromEuler(werkzeug ? [4, 24, 8] : [6, 24, 0]);
      }
      if (zeigt) { const m = this.stein.get('mesh'); m.shape = `block:${id}`; m.color = [1, 1, 1]; m.emissive = this.welt.color(id); m.emissiveStrength = block.licht > 7 ? 0.6 : 0; this.stein.scale = block.kind === 3 ? [0.32, 0.32, 0.32] : [0.2, 0.2, 0.2]; }
      this.schein.position = v3.add(p, [0, 0.8, 0]);
      this.schein.get('light').intensity += ((zeigt && block.licht > 7 ? 9 : 0.001) - this.schein.get('light').intensity) * (1 - Math.exp(-6 * dt));
    },

    // ---------- Wesen ----------
    leben_verteilen(p, nacht) {
      const w = this.welt;
      this.wesen = this.wesen.filter((x) => {
        if (!x.active) return false;
        if (x.radius) return true; // gehört zum Grollwurm
        if (v3.dist(x.position, p) < 70) return true;
        this.scene.destroy(x);
        return false;
      });
      const zahl = (boese) => this.wesen.filter((x) => x.boese === boese).length, stelle = (min, max) => { const a = Math.random() * 7, r = min + Math.random() * (max - min); return [Math.floor(p[0] + Math.cos(a) * r), Math.floor(p[2] + Math.sin(a) * r)]; };
      if (this.unten) {
        if (this.frei || this.wurm || zahl(true) >= 6) return;
        for (let i = 0; i < 16; i++) {
          const [x, z] = stelle(14, 32);
          if (!w.loaded(x, z) || Math.hypot(x - TIEF - 120, z) < 12) continue; // die Landestelle bleibt sicher
          for (let y = Math.floor(p[1]) + 8; y > Math.max(3, p[1] - 14); y--) {
            if (!w.solid(x, y - 1, z) || w.solid(x, y, z) || w.solid(x, y + 1, z) || w.get(x, y - 1, z) === this.b.Glutkruste) continue;
            this.wesenBauen(Math.random() < 0.65 ? 'Glutspringer' : 'Rußwächter', [x + 0.5, y + 1, z + 0.5]);
            return;
          }
        }
        return;
      }
      if (zahl(false) < 7) {
        const [x, z] = stelle(16, 44), y = w.loaded(x, z) && w.surface(x, z);
        if (y > w.sea && [this.b.Moosboden, this.b.Schneeboden].includes(w.get(x, y, z))) this.wesenBauen(Math.random() < 0.6 ? 'Flauschling' : 'Hopser', [x + 0.5, y + 1.6, z + 0.5]);
      }
      if (this.frei || zahl(true) >= (nacht ? 6 : 4)) return;
      for (let i = 0; i < 12; i++) {
        const [x, z] = stelle(13, 30);
        if (!w.loaded(x, z)) continue;
        const oben = w.surface(x, z), y = nacht && i < 4 ? oben + 1 : Math.floor(p[1] - 8 + Math.random() * 14);
        if (y < 3 || !w.solid(x, y - 1, z) || w.get(x, y, z) || w.get(x, y + 1, z)) continue;
        const [himmel, lampe] = w.lightAt([x, y, z]);
        if (lampe > 5 || (!nacht && himmel > 2) || this.feuer.some((f) => Math.hypot(f[0] - x, f[2] - z) < 48)) continue;
        this.wesenBauen(y > oben - 3 || Math.random() < 0.5 ? 'Schattling' : 'Kristallkrabbler', [x + 0.5, y + 0.7, z + 0.5]);
        return;
      }
    },
    wesenBauen(art, position) {
      const e = this.scene.spawn({ name: art, position, script: { name: 'Wesen', params: { art } } });
      e.boese = art !== 'Flauschling' && art !== 'Hopser';
      this.wesen.push(e);
      return e;
    },
  };
}

function Wesen() {
  // Tiere und Gegner: Körper aus Grundformen, einfaches Verhalten, bewegen sich an Blöcken entlang.
  const ARTEN = {
    Flauschling: { half: [0.42, 0.5, 0.42], leben: 24, tempo: 1.5, beine: 0.16 },
    Hopser: { half: [0.28, 0.32, 0.28], leben: 12, tempo: 3.2, huepft: true },
    Schattling: { half: [0.35, 0.7, 0.35], leben: 34, tempo: 3.7, boese: 14 },
    Glutspringer: { half: [0.36, 0.36, 0.36], leben: 40, tempo: 4.2, boese: 16, huepft: true },
    Rußwächter: { half: [0.55, 1.05, 0.55], leben: 130, tempo: 2.1, boese: 30, beine: 0.3 },
    Kristallkrabbler: { half: [0.45, 0.35, 0.45], leben: 46, tempo: 2.6, boese: 18, beine: 0.2 },
  };
  return {
    defaults: { art: 'Flauschling' },
    start() {
      const art = this.params.art, T = this.T = ARTEN[art], e = this.entity, teil = (shape, position, scale, mesh, name = 'Teil') => this.scene.spawn({ name, parent: e, position, scale, mesh: { shape, roughness: 0.9, ...mesh } });
      Object.assign(this, { leben: T.leben, v: [0, 0, 0], yaw: Math.random() * 360, warten: Math.random() * 3, geht: 0, phase: 0, schlag: 0, flucht: 0 });
      this.beine = [];
      const augen = (x, y, z, r, farbe, glanz = 0) => { for (const s of [-1, 1]) teil('sphere', [s * x, y, z], r, { color: farbe, roughness: 0.15, emissive: farbe, emissiveStrength: glanz }); };
      if (art === 'Flauschling') {
        const fell = { color: [0.95, 0.9, 0.82] }, haut = { color: [0.5, 0.36, 0.3] };
        teil('sphere', [0, 0.08, 0.08], [0.86, 0.74, 1.02], fell);
        for (let i = 0; i < 9; i++) { const a = i * 2.4; teil('sphere', [Math.cos(a) * 0.27, 0.22 + 0.12 * Math.sin(i * 1.7), 0.1 + Math.sin(a) * 0.36], 0.36 + 0.06 * Math.sin(i * 3), fell); }
        teil('sphere', [0, 0.27, -0.52], [0.38, 0.36, 0.42], haut);
        teil('sphere', [0, 0.45, -0.46], [0.4, 0.22, 0.34], fell);
        for (const s of [-1, 1]) { teil('cone', [s * 0.19, 0.55, -0.42], [0.09, 0.26, 0.09], { color: [0.95, 0.6, 0.3], metallic: 0.8, roughness: 0.3 }); for (const z of [-0.24, 0.34]) this.beine.push(teil('capsule', [s * 0.22, -0.34, z], [0.13, 0.36, 0.13], haut)); }
        augen(0.12, 0.31, -0.7, 0.07, [0.03, 0.02, 0.03]);
      } else if (art === 'Hopser') {
        const fell = { color: [0.3, 0.62, 0.62] };
        teil('sphere', [0, -0.02, 0.04], [0.5, 0.48, 0.6], fell);
        teil('sphere', [0, 0.18, -0.24], 0.36, fell);
        teil('sphere', [0, -0.08, -0.06], [0.4, 0.36, 0.5], { color: [0.86, 0.9, 0.8] });
        teil('sphere', [0, 0.02, 0.36], 0.2, { color: [1, 0.78, 0.4] });
        for (const s of [-1, 1]) { this.beine.push(teil('capsule', [s * 0.15, -0.24, 0.1], [0.12, 0.2, 0.3], fell)); teil('sphere', [s * 0.13, 0.5, -0.18], [0.1, 0.46, 0.06], { color: [0.95, 0.6, 0.55] }); }
        augen(0.12, 0.23, -0.39, 0.075, [0.03, 0.02, 0.03]);
      } else if (art === 'Schattling') {
        const nacht = { color: [0.05, 0.04, 0.09], roughness: 0.5 };
        teil('sphere', [0, 0.34, 0], [0.62, 0.66, 0.6], nacht);
        teil('cone', [0, -0.18, 0], [0.7, 0.95, 0.7], nacht).rotation = quat.fromEuler([180, 0, 0]);
        for (let i = 0; i < 5; i++) this.beine.push(teil('capsule', [Math.cos(i * 1.257) * 0.27, 0.72, Math.sin(i * 1.257) * 0.2], [0.07, 0.42, 0.07], nacht));
        augen(0.14, 0.38, -0.27, 0.12, [0.95, 0.25, 0.75], 5);
      } else if (art === 'Glutspringer') { // glühende Kugel in einer aufgeplatzten Schale
        teil('sphere', [0, 0.02, 0], 0.56, { color: [1, 0.4, 0.1], emissive: [1, 0.42, 0.1], emissiveStrength: 3.5 });
        for (let i = 0; i < 7; i++) { const a = i * 2.4, y = 0.9 - (i / 6) * 1.6, r = Math.sqrt(Math.max(0, 1 - y * y)); teil('sphere', [Math.cos(a) * r * 0.24, y * 0.24, Math.sin(a) * r * 0.24], [0.36, 0.3, 0.36], { color: [0.16, 0.1, 0.12] }); }
        for (const s of [-1, 1]) this.beine.push(teil('capsule', [s * 0.18, -0.3, 0.08], [0.12, 0.2, 0.26], { color: [0.16, 0.1, 0.12] }));
        augen(0.12, 0.1, -0.33, 0.09, [1, 0.95, 0.6], 6);
      } else if (art === 'Rußwächter') { // wandelnder Schlot
        const russ = { color: [0.22, 0.16, 0.2], pattern: 'plaster' };
        teil('cylinder', [0, 0.1, 0], [0.95, 1.2, 0.85], russ);
        teil('cylinder', [0, 0.82, 0], [0.7, 0.36, 0.66], { color: [0.3, 0.2, 0.24] });
        teil('sphere', [0, 1, 0], [0.5, 0.2, 0.46], { color: [1, 0.4, 0.1], emissive: [1, 0.4, 0.1], emissiveStrength: 5 });
        teil('sphere', [0, 0.15, -0.36], [0.42, 0.5, 0.2], { color: [1, 0.35, 0.1], emissive: [1, 0.35, 0.1], emissiveStrength: 2.5 });
        for (const s of [-1, 1]) { this.beine.push(teil('capsule', [s * 0.27, -0.75, 0], [0.3, 0.55, 0.34], russ)); this.beine.push(teil('capsule', [s * 0.62, 0, -0.1], [0.26, 0.95, 0.3], russ)); }
        augen(0.17, 0.72, -0.3, 0.1, [1, 0.8, 0.4], 6);
      } else {
        const stein = { color: [0.3, 0.32, 0.38], pattern: 'plaster' };
        teil('sphere', [0, 0, 0], [0.95, 0.5, 1.05], stein);
        for (let i = 0; i < 6; i++) { const c = teil('cone', [Math.cos(i * 2.2) * 0.22, 0.28, Math.sin(i * 2.2) * 0.26], [0.16, 0.4 + 0.12 * Math.sin(i * 5), 0.16], { color: [0.4, 0.75, 1], emissive: [0.3, 0.7, 1], emissiveStrength: 1.6, roughness: 0.1 }); c.rotation = quat.fromEuler([Math.sin(i * 2.2) * 22, 0, -Math.cos(i * 2.2) * 22]); }
        for (const s of [-1, 1]) for (const z of [-0.3, 0, 0.3]) this.beine.push(teil('capsule', [s * 0.46, -0.16, z], [0.09, 0.34, 0.09], stein));
        augen(0.16, 0.06, -0.48, 0.1, [1, 0.6, 0.2], 4);
      }
      this.spieler = this.scene.find('Spieler');
      this.bau = this.engine.script(this.spieler, 'Bauspieler');
    },
    treffer(menge, d, von) {
      this.leben -= menge;
      this.v = [d[0] * 6, 4.5, d[2] * 6];
      this.flucht = 5;
      this.wucht = 0.25;
      this.engine.audio?.play('hit', { position: this.entity.position, pitch: 1.3 });
      this.engine.particles.emit(this.entity.position, { count: 12, speed: 3, gravity: -8, size: 0.07, color: this.T.boese ? [0.8, 0.3, 1] : [1, 0.95, 0.85], brightness: 1.2 });
      if (this.params.art === 'Flauschling' && von) { von.geben(von.b.Wolle, 1); von.text('+1 Wolle', 1.5); }
      if (this.leben > 0) return;
      if (this.params.art === 'Schattling') { von?.geben(100, 2); von?.geben(107, 1); von?.text('+1 Schattenfaden', 2); }
      if (this.params.art === 'Glutspringer') von?.geben(100, 3);
      if (this.params.art === 'Rußwächter') { von?.geben(106, 1); von?.text('+1 Kernsplitter', 2.5); }
      if (this.params.art === 'Kristallkrabbler') { von?.geben(102, 1); von?.text('+1 Sternsplitter', 2.5); }
      this.vergehen();
    },
    vergehen() {
      this.engine.particles.emit(this.entity.position, { count: 50, speed: 3, gravity: 2, lifetime: 1.2, size: 0.12, color: this.T.boese ? [0.6, 0.25, 0.9] : [1, 0.95, 0.85], brightness: 1.5 });
      this.scene.destroy(this.entity);
    },
    update(dt) {
      const e = this.entity, w = this.engine.voxel, T = this.T, v = this.v, p = [...e.position], bau = this.bau;
      if (!w?.loaded(p[0], p[2]) || !bau?.bereit) return;
      const d = v3.sub(this.spieler.position, p), fern = Math.hypot(d[0], d[2]), uhr = bau.uhr?.uhr ?? 12, [himmel, lampe] = w.lightAt(p);
      let ziel = null, tempo = T.tempo;
      this.schlag -= dt; this.flucht -= dt; this.wucht = (this.wucht ?? 0) - dt;
      if (T.boese) {
        if (himmel > 11 && uhr > 5.6 && uhr < 19) { if ((this.brennt = (this.brennt ?? 0) + dt) > 2.5) { this.vergehen(); return; } }
        const schutz = bau.feuer.some((f) => Math.hypot(f[0] - p[0], f[2] - p[2]) < 40);
        if (schutz) { this.vergehen(); return; }
        if (!bau.frei && fern < 22 && Math.abs(d[1]) < 9) {
          ziel = [d[0], d[2]];
          if (fern < 1.35 && Math.abs(d[1]) < 1.6) { tempo = 0; if (this.schlag < 0) { this.schlag = 1.1; bau.schaden(T.boese, p); } }
          if (lampe > 9 && this.params.art === 'Schattling' && fern > 3) ziel = [-d[0], -d[2]]; // scheut Licht
        }
      } else if (this.flucht > 0) { ziel = [-d[0], -d[2]]; tempo *= 2.2; } else if (fern < 9 && bau.reihe[bau.nr] === 103 && bau.inv[103]) ziel = fern > 1.8 ? [d[0], d[2]] : null; // folgt Beeren
      if (!ziel) {
        if ((this.warten -= dt) < 0) { this.warten = 2 + Math.random() * 5; this.lauf = Math.random() < 0.55 ? Math.random() * 360 : null; }
        if (this.lauf !== null && this.lauf !== undefined) { const a = (this.lauf * Math.PI) / 180; ziel = [-Math.sin(a), -Math.cos(a)]; tempo *= T.boese ? 0.5 : 0.7; }
      }
      const l = ziel ? Math.hypot(ziel[0], ziel[1]) || 1 : 1, nass = w.inWater(p);
      if (this.wucht <= 0) {
        const k = 1 - Math.exp(-8 * dt), geht = ziel && (!T.huepft || !this.boden || (this.warteSprung = (this.warteSprung ?? 0) - dt) < 0);
        v[0] += ((geht ? (ziel[0] / l) * tempo : 0) - v[0]) * k;
        v[2] += ((geht ? (ziel[1] / l) * tempo : 0) - v[2]) * k;
        if (T.huepft && geht && this.boden) { v[1] = 5.2; this.warteSprung = 0.25; }
      }
      v[1] = nass ? v[1] + (2.2 - v[1]) * dt * 5 : v[1] - 22 * dt;
      const vorn = ziel && this.boden ? w.get(Math.floor(p[0] + (ziel[0] / l) * 0.8), Math.floor(p[1] - T.half[1] - 1.5), Math.floor(p[2] + (ziel[1] / l) * 0.8)) : 1;
      if (!T.boese && (!vorn || vorn === w.block.Wasser) && this.flucht < 0) { v[0] = v[2] = 0; this.lauf = Math.random() * 360; } // nicht über Klippen
      const hit = w.move(p, T.half, v, dt);
      this.boden = hit.ground;
      if (hit.wall && hit.ground) { v[1] = 7.6; if (Math.random() < 0.2) this.lauf = Math.random() * 360; }
      e.position = p;
      if (ziel) { let q = ((Math.atan2(-ziel[0], -ziel[1]) * 180) / Math.PI - this.yaw) % 360; if (q > 180) q -= 360; if (q < -180) q += 360; this.yaw += q * (1 - Math.exp(-7 * dt)); }
      e.rotation = quat.fromEuler([0, this.yaw, 0]);
      const schnell = Math.hypot(v[0], v[2]);
      this.phase += schnell * dt * 5;
      if (this.params.art === 'Schattling') this.beine.forEach((c, i) => { c.rotation = quat.fromEuler([Math.sin(this.engine.time * 3 + i) * 25, 0, Math.cos(this.engine.time * 2.4 + i * 2) * 25]); });
      else this.beine.forEach((c, i) => { c.rotation = quat.fromEuler([Math.sin(this.phase + (i % 2 ? Math.PI : 0) + (i > 1 ? Math.PI : 0)) * 32 * Math.min(1, schnell), 0, 0]); });
    },
  };
}

function Grollwurm() {
  // Endgegner: gepanzerter Riesenwurm. Zieht Bahnen durch Boden und Luft, stößt zu und liegt danach kurz benommen da.
  const MITTE = [16384.5, 43, 0.5], VOLL = 900, ABSTAND = 1.9;
  return {
    start() {
      this.bau = this.engine.script(this.scene.find('Spieler'), 'Bauspieler');
      Object.assign(this, { leben: VOLL, zeit: 0, zustand: 'kreisen', winkel: Math.random() * 6, richtung: [0, 1, 0], tempo: 13, spucke: 3, biss: 0, spur: [] });
      const teil = (parent, shape, position, scale, mesh) => this.scene.spawn({ name: 'Teil', parent, position, scale, mesh: { shape, roughness: 0.8, ...mesh } });
      const panzer = { color: [0.42, 0.36, 0.5], pattern: 'plaster' }, bauch = { color: [0.72, 0.42, 0.4] }, glut = { color: [0.25, 1, 0.72], emissive: [0.2, 1, 0.7], emissiveStrength: 3 };
      this.kerne = [];
      this.scene.spawn({ name: 'Wurmlicht', parent: this.entity, position: [0, 2.6, -2], light: { color: [0.45, 1, 0.8], intensity: 26, range: 22 } });
      this.glieder = [];
      for (let i = 0; i < 15; i++) {
        const g = i ? this.scene.spawn({ name: 'Glied', position: this.entity.position }) : this.entity, d = i ? 1 - Math.max(0, i - 7) * 0.095 : 1.25;
        teil(g, 'sphere', [0, -0.15 * d, 0], [2.1 * d, 1.9 * d, 2.3 * d], bauch);
        teil(g, 'sphere', [0, 0.28 * d, 0.1], [2.5 * d, 1.5 * d, 1.9 * d], panzer);
        for (const s of [-1, 1]) teil(g, 'cone', [s * 1.25 * d, 0.15 * d, 0.2], [0.5 * d, 1.3 * d, 0.6 * d], panzer).rotation = quat.fromEuler([25, 0, -s * 75]);
        this.kerne.push(teil(g, 'sphere', [0, 0.95 * d, 0], [0.62 * d, 0.42 * d, 0.8 * d], glut));
        if (!i) {
          this.kiefer = [0, 1, 2].map((k) => { const a = k * 2.094 + 0.52, c = teil(g, 'cone', [Math.cos(a) * 0.85, Math.sin(a) * 0.85, -1.5], [0.7, 2, 0.7], { color: [0.85, 0.78, 0.7], roughness: 0.4 }); c.winkel = a; return c; });
          teil(g, 'sphere', [0, 0, -1.2], [1.3, 1.3, 0.7], glut);
          for (const s of [-1, 1]) for (const y of [0.45, 0.8]) teil(g, 'sphere', [s * (1.15 - y * 0.3), y, -0.75], 0.26, { color: [1, 0.7, 0.3], emissive: [1, 0.6, 0.2], emissiveStrength: 6 });
        }
        g.radius = 1.35 * d;
        g.boese = false; // zählt nicht zu den gewöhnlichen Gegnern
        g.treffer = (menge, r) => this.treffer(menge, r, g);
        this.glieder.push(g);
        this.bau.wesen.push(g);
      }
    },
    treffer(menge, r, g) {
      if (this.leben <= 0) return;
      const voll = this.zustand === 'benommen';
      this.leben -= voll ? menge * 1.5 : menge * 0.35; // der Panzer hält, solange er sich bewegt
      this.engine.audio?.play('hit', { position: g.position, pitch: voll ? 1.4 : 0.6 });
      this.engine.particles.emit(v3.add(g.position, [0, 0.8, 0]), { count: voll ? 30 : 8, speed: 5, gravity: -8, size: 0.1, color: voll ? [0.3, 1, 0.75] : [0.6, 0.6, 0.65], brightness: voll ? 3 : 0.8 });
      if (this.bau.wurm) this.bau.wurm.anteil = this.leben / VOLL;
      if (this.leben > 0) return;
      const ort = [...this.entity.position];
      for (const x of this.glieder) this.engine.particles.emit(x.position, { count: 40, speed: 7, gravity: -5, lifetime: 1.6, size: 0.18, color: [0.3, 1, 0.75], brightness: 3 });
      this.ende();
      this.bau.gesiegt(ort);
    },
    ende() { for (const g of [...this.glieder].reverse()) this.scene.destroy(g); this.glieder = []; },
    wechsel(zustand) { this.zustand = zustand; this.zeit = 0; },
    update(dt) {
      const bau = this.bau, p = [...this.entity.position], s = this.scene.find('Spieler').position, wild = this.leben < VOLL / 2;
      if (!this.glieder.length) return;
      if (!bau.unten || Math.hypot(s[0] - MITTE[0], s[2] - MITTE[2]) > 75) { bau.text('Der Grollwurm zieht sich zurück. Läute die Glocke, um ihn erneut zu rufen.', 5); bau.wurm = null; this.ende(); return; }
      this.zeit += dt;
      let ziel, wende = 2.2, tempo = wild ? 17 : 13;
      if (this.zustand === 'kreisen') { // auf und ab, halb durch den Boden
        this.winkel += dt * (wild ? 0.85 : 0.65);
        ziel = [MITTE[0] + Math.cos(this.winkel) * 23, 45 + Math.sin(this.zeit * 1.7) * 9, MITTE[2] + Math.sin(this.winkel) * 23];
        if ((this.spucke -= dt) < 0 && p[1] > 43) {
          this.spucke = wild ? 1 : 1.8;
          const t = v3.dist(p, s) / 21, r = v3.sub(s, p);
          bau.schiessen(v3.addScaled(p, this.richtung, 2.4), [r[0] / t, r[1] / t + 5.5 * t, r[2] / t], false, 16);
          this.engine.audio?.play('shot', { position: p, pitch: 0.5 });
        }
        if (this.zeit > (wild ? 5 : 7.5)) { this.wechsel('zielen'); this.engine.audio?.play('thunder', { position: p, volume: 0.6, pitch: 1.5 }); }
      } else if (this.zustand === 'zielen') { // steigt auf: Zeit zum Ausweichen
        ziel = [MITTE[0] + (p[0] - MITTE[0]) * 0.8, 60, MITTE[2] + (p[2] - MITTE[2]) * 0.8]; wende = 5;
        if (this.zeit > 1.3) { this.stoss = [s[0], 41.6, s[2]]; this.wechsel('stoss'); }
      } else if (this.zustand === 'stoss') {
        ziel = this.stoss; wende = 9; tempo = wild ? 36 : 29;
        if (v3.dist(p, ziel) < 1.8 || this.zeit > 2.2) {
          this.wechsel('benommen');
          this.engine.audio?.play('boom', { position: p });
          this.engine.particles.emit(p, { count: 160, speed: 9, gravity: -12, lifetime: 1.3, size: 0.2, color: [0.4, 0.3, 0.34], brightness: 0.7 });
          if (v3.dist(p, s) < 4.5) bau.schaden(24, p);
        }
      } else { // benommen
        ziel = v3.add(p, this.richtung); tempo = 0;
        if (this.zeit > (wild ? 3 : 4)) this.wechsel('kreisen');
      }
      const will = v3.norm(v3.sub(ziel, p)), k = 1 - Math.exp(-wende * dt);
      this.richtung = v3.norm(v3.addScaled(v3.lerp(this.richtung, will, k), [0.001, 0, 0], 1));
      this.tempo += (tempo - this.tempo) * (1 - Math.exp(-(tempo ? 3 : 14) * dt));
      const neu = v3.addScaled(p, this.richtung, this.tempo * dt);
      if ((p[1] - 41) * (neu[1] - 41) < 0) { this.engine.particles.emit([neu[0], 41.2, neu[2]], { count: 90, speed: 7, gravity: -13, lifetime: 1.1, size: 0.16, color: [0.35, 0.26, 0.3], brightness: 0.8 }); this.engine.audio?.play('boom', { position: neu, volume: 0.5, pitch: 0.8 }); }
      this.entity.position = neu;
      if (!this.spur.length || v3.dist(this.spur[0], neu) > 0.2) { this.spur.unshift([...neu]); if (this.spur.length > 260) this.spur.pop(); }
      // Glieder folgen der Spur des Kopfs in festem Abstand
      let strecke = 0, n = 1, alt = neu;
      for (const q of this.spur) {
        const l = v3.dist(alt, q);
        while (n < this.glieder.length && l > 0 && strecke + l >= n * ABSTAND) this.glieder[n].position = v3.lerp(alt, q, (n++ * ABSTAND - strecke) / l);
        strecke += l; alt = q;
      }
      for (; n < this.glieder.length; n++) this.glieder[n].position = v3.add(alt, [0, -0.5 * n, 0]);
      const offen = this.zustand === 'stoss' ? 1 : this.zustand === 'benommen' ? 0.7 : 0.25 + 0.15 * Math.sin(this.zeit * 5);
      this.kiefer.forEach((c) => { c.rotation = quat.fromEuler([-90 + Math.sin(c.winkel) * offen * 45, 0, 0]); c.position = [Math.cos(c.winkel) * (0.6 + offen * 0.5), Math.sin(c.winkel) * (0.6 + offen * 0.5), -1.6]; });
      this.glieder.forEach((g, i) => {
        const d = i ? v3.norm(v3.sub(this.glieder[i - 1].position, g.position)) : this.richtung;
        g.rotation = quat.fromEuler([(Math.asin(Math.max(-1, Math.min(1, d[1]))) * 180) / Math.PI, (Math.atan2(-d[0], -d[2]) * 180) / Math.PI, 0]);
        this.kerne[i].get('mesh').emissiveStrength = this.zustand === 'benommen' ? 5 + 4 * Math.sin(this.engine.time * 9) : 1.6;
      });
      this.biss -= dt;
      if (this.biss < 0 && this.zustand !== 'benommen') { const nah = this.glieder.find((g) => v3.dist(g.position, s) < g.radius + 0.6); if (nah) { this.biss = 1.1; bau.schaden(nah === this.entity ? 30 : 16, nah.position); } }
    },
  };
}

export function sternbruch() {
  const s = new Scene('Sternbruch');
  Object.assign(s.environment, {
    zenith: [0.24, 0.38, 0.76], horizon: [0.93, 0.83, 0.82], ground: [0.42, 0.46, 0.5], sunColor: [1, 0.93, 0.8], sunIntensity: 4.6,
    clouds: 0.5, fogDensity: 0.0022, volumetric: 0.07, bloom: 0.07, exposure: 1, wind: 0.9,
  });
  Object.assign(s.scripts, { Bauspieler: source(Bauspieler), Wesen: source(Wesen), Grollwurm: source(Grollwurm) });
  s.spawn({ name: 'Welt', voxel: { seed: 4711 }, script: { name: 'Tageszeit', params: { uhrzeit: 9, minutenProTag: 16 } } });
  s.spawn({ name: 'Kamera', position: [0, 80, 0], camera: { fov: 72 } });
  s.spawn({
    name: 'Spieler', position: [0.5, 80, 0.5], scale: 1.8, mesh: { shape: 'figure', color: [0.25, 0.55, 0.8] }, animation: { clip: 'Stehen' },
    script: [{ name: 'Bauspieler' }, { name: 'Mehrspieler' }],
  });
  return s;
}
export { BLOCK };
