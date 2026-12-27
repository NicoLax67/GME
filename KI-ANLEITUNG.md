# GME programmieren: Anleitung für eine KI

Diese Datei richtet sich an die KI, die für dich ein Spiel baut. So benutzt du sie:

1. Gib deiner KI diese ganze Datei und dazu `games/mein-spiel.js`.
2. Schreib dazu, was für ein Spiel du willst. Zum Beispiel: „Baue ein Spiel, in dem ich mit einem Boot Kisten einsammle. Schreibe die Datei `games/mein-spiel.js` komplett neu und halte dich an die Anleitung.“
3. Ersetze den Inhalt von `games/mein-spiel.js` durch die Antwort. Eine KI mit Zugriff auf den Ordner macht das selbst.
4. Starte `GME.exe`, öffne „Mein Spiel“ und drücke nach jeder Änderung F5.
5. Klappt etwas nicht, kopiere die rote Fehlermeldung unten links im Spiel in den Chat mit deiner KI.

Ab hier steht alles, was die KI wissen muss.

---

## 1. Grundregeln

- GME ist eine 3D-Engine in reinem JavaScript (ES-Module, WebGL 2). Es gibt keinen Build-Schritt, kein npm und keine externen Bibliotheken. Füge keine hinzu.
- Schreibe nur in `games/mein-spiel.js`. Ändere `engine/` nicht, außer der Nutzer verlangt es.
- Die Datei exportiert genau eine Funktion `meinSpiel()`, die eine `Scene` zurückgibt.
- Texte im Spiel sind deutsch. Namen von Objekten sind frei, Skripte finden Objekte über diese Namen.
- Erfinde keine Funktionen. Was hier nicht steht, gibt es vermutlich nicht; sieh sonst in `engine/` nach.
- Benutze eigene Namen, Figuren und Texturen, keine aus fremden Spielen.

Maße und Achsen:

| Größe | Einheit |
| --- | --- |
| Länge | 1 = 1 Meter, die Figur ist 1,8 hoch |
| Achsen | X rechts, Y oben, Z auf den Betrachter zu; „vorwärts“ ist -Z |
| `position` | Mittelpunkt des Objekts, `[x, y, z]` |
| `scale` | Größe in Metern, Zahl oder `[x, y, z]` |
| `euler` | Drehung in Grad `[x, y, z]`, nur bei `spawn` |
| `rotation` | Quaternion `[x, y, z, w]`, im laufenden Spiel |
| Farben | `[r, g, b]` von 0 bis 1 |
| Zeit | Sekunden, die Simulation läuft fest mit 60 Schritten pro Sekunde |

Ein Boden mit Oberkante bei Y = 0 liegt also bei `position: [0, -0.5, 0], scale: [20, 1, 20]`.

## 2. Ein vollständiges, kleines Spiel

```js
import { Scene } from '../engine/scene.js';

const REGELN = `
return {
  start() { this.punkte = 0; this.engine.hud.meldung = 'Sammle 3 Kristalle'; },
  update(dt) {
    this.engine.hud.Punkte = this.punkte;
    if (this.engine.time > 4 && !this.engine.hud.gewonnen) this.engine.hud.meldung = '';
    if (this.entity.position[1] < -10) this.entity.teleport([0, 2, 0]);
  },
  onTrigger(other) {
    if (!other.name.startsWith('Kristall')) return;
    this.scene.destroy(other);
    this.engine.audio?.play('pickup');
    if (++this.punkte === 3) { this.engine.hud.gewonnen = true; this.engine.hud.meldung = 'Gewonnen!'; }
  },
};
`;

export function meinSpiel() {
  const s = new Scene('Mein Spiel');
  s.scripts.Regeln = REGELN;
  s.spawn({ name: 'Boden', position: [0, -0.5, 0], scale: [40, 1, 40], mesh: { color: [0.4, 0.6, 0.35] }, body: {} });
  s.spawn({ name: 'Kamera', position: [0, 4, 9], camera: { fov: 62 }, script: { name: 'Verfolgerkamera', params: { ziel: 'Spieler', abstand: 6, neigung: 16 } } });
  s.spawn({
    name: 'Spieler', position: [0, 1.2, 0], scale: 1.8, mesh: { shape: 'figure', color: [0.2, 0.5, 0.9] }, animation: {},
    body: { type: 'dynamic', shape: 'capsule', width: 0.36, mass: 2, friction: 0, restitution: 0, fixedRotation: true, buoyancy: 1.25 },
    script: [{ name: 'Figurensteuerung' }, { name: 'Regeln' }],
  });
  for (const [i, x] of [-8, 0, 8].entries()) {
    s.spawn({
      name: `Kristall ${i + 1}`, position: [x, 1, -10], scale: [0.6, 1, 0.6],
      mesh: { shape: 'crystal', color: [0.3, 0.9, 1], emissive: [0.2, 0.8, 1], emissiveStrength: 2 },
      body: { type: 'kinematic', shape: 'sphere', trigger: true }, script: { name: 'Drehen', params: { y: 90 } },
    });
  }
  return s;
}
```

Übernimm den Spieler-Block mit Kapsel, `friction: 0` und `fixedRotation: true` genau so. Andere Werte lassen die Figur kippen oder an Wänden hängen.

## 3. Objekte: `s.spawn({ ... })`

Allgemein: `name`, `position`, `euler` oder `rotation`, `scale`, `parent` (ein anderes Objekt). `spawn` gibt das Objekt zurück. Dazu kommen beliebig viele dieser Bausteine:

| Baustein | Eigenschaften mit Standardwert |
| --- | --- |
| `mesh` | `shape: 'box'`, `color`, `metallic: 0`, `roughness: 0.5`, `emissive: [0,0,0]`, `emissiveStrength: 1`, `pattern: 'none'`, `opacity: 1`, `castShadow: true` |
| `body` | `type: 'static'` (fest), `'dynamic'` (fällt), `'kinematic'` (vom Skript bewegt); `shape: 'box'`, `'sphere'`, `'capsule'`; `mass: 1`, `friction: 0.6`, `restitution: 0.1`, `trigger: false`, `fixedRotation: false`, `linearDamping: 0.02`, `angularDamping: 0.05`, `width: 1`, `size: [0,0,0]`, `buoyancy: 1.6` |
| `light` | `color`, `intensity: 10`, `range: 10` (höchstens 32 Lichter gleichzeitig) |
| `camera` | `fov: 60`; die erste aktive Kamera zeigt das Bild |
| `particles` | `rate: 30`, `lifetime: 1.5`, `speed: 2`, `spread: 0.5`, `size: 0.15`, `gravity: 0`, `color`, `brightness: 3` |
| `sound` | `file`, `volume: 0.5`, `pitch: 1`, `range: 25`, `loop: true`, `autoplay: true` |
| `script` | `{ name, params }` oder eine Liste davon |
| `animation` | `clip: 'Stehen'`, `speed: 1`, `loop: true`, `fade: 0.2` (nur für `figure` und GLB-Modelle) |
| `water` | Meer: `size: 3000`, `color`, `clarity: 7`, `waves: 0.35`, `foam: 1` |
| `terrain` | Gelände: `seed: 7`, `size: 240`, `height: 26`, `hills: 70`, `resolution: 192`, `island: true`, `sand: 1.6`, `snow: 60`, `rivers: []`, `clear: []` |
| `grass` | zusammen mit `terrain`: `density: 42`, `height: 0.5`, `color`, `tip`, `flowers: 0.5`, `minHeight: 2`, `maxHeight: 24` |
| `voxel` | Blockwelt: `seed: 4711` (siehe Abschnitt 7) |

- Formen (`mesh.shape`): `box`, `sphere`, `cylinder`, `cone`, `capsule`, `torus`, `crystal`, `figure`, `tree`, `pine`, `palm`, `bush`, `rock`, `car`, `wheel`, `boat`, `blaster`, `glider`
- Muster (`mesh.pattern`): `none`, `grid`, `checker`, `brick`, `plaster`, `wood`, `shingle`, `mirror`, `mist`
- Dauerklänge (`sound.file`): `meer`, `wind`, `wasserfall`, `regen`, `motor`, `feuer`
- Glas: `opacity` unter 1. Leuchten: `emissive` mit `emissiveStrength` 2 bis 5.
- `body.size` legt die Größe des Körpers fest, wenn sie von `scale` abweicht. `body.width` macht ihn nur schmaler.
- Objekte mit `body` dürfen kein `parent` haben. Dekoration ohne `body` darf es.
- Ein `trigger` stößt nichts an, meldet aber Berührungen. Einsammelbares: `kinematic`, Zielbereiche: `static`.

Umgebung, alles optional:

```js
Object.assign(s.environment, {
  zenith: [0.3, 0.5, 0.8], horizon: [0.74, 0.83, 0.92], // Himmel oben und am Rand
  sunColor: [1, 0.95, 0.87], sunIntensity: 4, sunAzimuth: 35, sunElevation: 45, // Winkel in Grad
  fogDensity: 0.004, clouds: 0.5, wind: 1, rain: 0, snow: 0, stars: 0, bloom: 0.08, gravity: -20,
});
```

## 4. Skripte

Ein Skript ist Quelltext als Zeichenkette in `s.scripts.Name`. Er endet mit `return { ... };`. Im Skript stehen `v3` und `quat` bereit, `import` geht dort nicht. Schreibt man den Quelltext in Backticks, müssen Backticks und `${` darin mit `\` geschützt werden. Einfacher ist es, im Skript Texte mit `+` zu verbinden.

```js
return {
  defaults: { tempo: 3 },     // Werte aus params überschreiben diese
  start() {                   // einmal am Anfang
    this.ziel = this.scene.find('Spieler');
  },
  update(dt) {                // 60-mal pro Sekunde
    if (!this.ziel) return;
    const weg = v3.sub(this.ziel.position, this.entity.position);
    if (v3.len(weg) > 2) this.entity.position = v3.addScaled(this.entity.position, v3.norm(weg), this.params.tempo * dt);
  },
  onTrigger(other) {},          // Auslöser berührt; other ist das andere Objekt
  onCollision(other, info) {},  // Zusammenstoß; info.impulse ist die Wucht, info.point der Ort
};
```

In jedem Skript vorhanden: `this.entity`, `this.scene`, `this.engine`, `this.input`, `this.params`. Eigene Werte legst du als `this.irgendwas` an.

**Szene**

| Aufruf | Wirkung |
| --- | --- |
| `this.scene.find('Name')` | erstes Objekt mit genau diesem Namen oder `null` |
| `this.scene.findAll('Anfang')` | alle Objekte, deren Name so beginnt |
| `this.scene.spawn({ ... })` | neues Objekt im laufenden Spiel |
| `this.scene.destroy(objekt)` | entfernt es samt Kindern am Ende des Schritts |
| `objekt.get('mesh').color = [1, 0, 0]` | Baustein lesen und ändern |
| `objekt.teleport([x, y, z])` | sofort versetzen |

**Engine**

| Aufruf | Wirkung |
| --- | --- |
| `this.engine.time` | Sekunden seit Spielbeginn |
| `this.engine.body(objekt)` | Körper mit `p` (Ort), `v` (Geschwindigkeit), `w` (Drehung), `mass`, `applyImpulse(vektor, ort)`, `applyForce(vektor)`, `wake()` |
| `this.engine.physics.raycast(start, richtung, weite, filter)` | nächster Treffer: `{ entity, body, distance, normal, point }` oder `null`; `entity` ist das getroffene Objekt |
| `this.engine.mouseRay()` | Strahl durch den Mauszeiger: `{ origin, dir }` |
| `this.engine.groundHeight(x, z)` | Höhe von `terrain` oder `null` |
| `this.engine.waterHeight(x, z)` | Höhe von Meer oder Fluss oder `null` |
| `this.engine.script(objekt, 'Name')` | anderes Skript, um dessen Werte zu lesen oder Funktionen aufzurufen |
| `this.engine.particles.emit(ort, { count, speed, spread, direction, lifetime, size, gravity, color, brightness })` | einmaliger Partikelstoß |
| `this.engine.audio?.play('jump', { position, volume, pitch })` | Ton; das `?.` ist nötig, weil Tests ohne Ton laufen |

Töne: `jump`, `pickup`, `boost`, `checkpoint`, `fail`, `win`, `step`, `splash`, `shot`, `boom`, `thunder`, `build`, `reload`, `hurt`, `hit`

**Eingabe**

- `this.input.axis()` gibt `[rechts, vorwärts]` von -1 bis 1 (WASD, Pfeile, Gamepad, Handy)
- `this.input.held('ShiftLeft')`: Taste ist gedrückt. `this.input.pressed('Space')`: Taste wurde gerade gedrückt.
- Tastennamen: `KeyA` bis `KeyZ`, `Digit1`, `Space`, `ShiftLeft`, `ControlLeft`, `ArrowUp`, `Mouse0` links, `Mouse2` rechts, `Pad0` bis `Pad15`. `Escape` ist für das Menü reserviert.
- `this.input.mouse.dx`, `dy`, `wheel`: Bewegung seit dem letzten Schritt
- `this.input.captureMouse = false` in `start()` lässt den Mauszeiger frei, zum Beispiel für Spiele zum Anklicken

**Rechnen**

- `v3`: `add`, `sub`, `mul`, `scale(a, zahl)`, `addScaled(a, b, zahl)`, `dot`, `cross`, `len`, `dist`, `norm`, `lerp(a, b, t)`. Alle geben ein neues Array zurück.
- `quat`: `fromEuler([grad, grad, grad])`, `toEuler(q)`, `rotate(q, vektor)`, `mul(a, b)`, `axisAngle(achse, bogenmaß)`, `look(richtung)`, `nlerp(a, b, t)`, `conj(q)`, `norm(q)`
- Blickrichtung eines Objekts: `quat.rotate(objekt.rotation, [0, 0, -1])`

**Bewegen**

- `dynamic`: über den Körper bewegen, also `const b = this.engine.body(this.entity); b.wake(); b.v = [x, y, z];`
- `kinematic` und Objekte ohne Körper: `this.entity.position` und `this.entity.rotation` setzen
- `static`: nicht bewegen

## 5. Anzeige im Spiel

Alles, was in `this.engine.hud` steht, erscheint auf dem Bildschirm. `hud.Punkte = 5` zeigt „Punkte 5“. Besondere Namen:

| Name | Inhalt |
| --- | --- |
| `meldung` | großer Text in der Mitte, `''` blendet ihn aus |
| `hinweis` | kleiner Text unten |
| `aufgabe` | aktuelles Ziel |
| `gewonnen` | `true`: Das Spiel ist zu Ende, das Menü bietet „Nochmal spielen“ an |
| `balken` | `[['Leben', 80, '#e0483a']]`: Name, Wert von 0 bis 100, Farbe |
| `leiste` | `[['Schwert', '1', true]]`: Name, Zusatz, ausgewählt |
| `ticker` | Liste kurzer Texte |
| `fadenkreuz` | `' '` zeigt es an |

`gewonnen` setzt man auch bei einer Niederlage, damit ein Neustart möglich ist. Die `meldung` sagt dann, was passiert ist.

Für das Handy kann ein Skript in `start()` eigene Tasten festlegen, höchstens neun, die letzten liegen dem Daumen am nächsten: `this.engine.handytasten = [['Rennen', 'ShiftLeft', true], ['Sprung', 'Space']]`. `true` macht eine Taste zum Umschalter. Laufen und Umsehen gehen immer.

## 6. Fertige Skripte

| Skript | `params` mit Standardwert | Zweck |
| --- | --- | --- |
| `Figurensteuerung` | `gehen: 3, rennen: 6.8, sprung: 7.2, kamera: 'Kamera'` | Laufen, Rennen, Springen, Schwimmen |
| `Kugelsteuerung` | `beschleunigung: 26, tempo: 11, sprung: 8.5, kamera: 'Kamera'` | rollende Kugel (`body.shape: 'sphere'`) |
| `Verfolgerkamera` | `ziel: 'Spieler', abstand: 9, neigung: 24, schulter: 0, tasten: true` | Kamera hinter dem Spieler; `tasten: false`, wenn Q und E frei sein sollen |
| `Fahrzeug` | `boot: false, motor: 15, tempo: 26, lenkung: 32, fahrer: 'Spieler'` | Auto oder Boot, X steigt ein und aus |
| `Drehen` | `x: 0, y: 90, z: 0` | Grad pro Sekunde |
| `Pendeln` | `x: 0, y: 1, z: 0, periode: 4, phase: 0` | hin und her, gut für Plattformen (`kinematic`) |
| `Sprungfeld` | `x: 0, y: 18, z: 0` | schleudert hoch (`trigger: true`) |
| `Umherlaufen` | `umkreis: 12, tempo: 1.6` | Figur spaziert herum |
| `Tageszeit` | `uhrzeit: 10, minutenProTag: 12` | Sonne und Nacht |
| `Wetter` | `sonnenminuten: 4, regenminuten: 1.5, schnee: false` | wechselndes Wetter |
| `Autolicht` | `tempo: 2, staerke: 0.4` | pulsierendes Licht |
| `Mehrspieler` | `proSekunde: 15` | am Spieler: zeigt Mitspieler |

Autos und Boote baut `games/bausteine.js`. Oben in der Datei: `import { auto, boot } from './bausteine.js';`, in der Funktion: `auto(s, [5, 1, 0], { color: [0.8, 0.1, 0.1], yaw: 90 });`

## 7. Wasser

Es gibt zwei Arten. Sie lassen sich nicht mischen.

**Meer und Flüsse** (`water`, `terrain.rivers`): eine unendliche Fläche mit Wellen. Körper schwimmen darin. `buoyancy` steuert den Auftrieb: 0 sinkt, 1 schwebt, ab 1.2 schwimmt es oben. Die Menge ändert sich nie.

```js
s.spawn({ name: 'Meer', position: [0, 0, 0], water: { waves: 0.35, color: [0.05, 0.36, 0.42] } });
s.spawn({ name: 'Floß', position: [0, 1, 0], scale: [4, 0.6, 4], mesh: { pattern: 'wood', color: [0.6, 0.42, 0.26] }, body: { type: 'dynamic', mass: 20, buoyancy: 1.9 } });
s.spawn({ name: 'Anker', position: [6, 1, 0], mesh: { color: [0.3, 0.3, 0.3], metallic: 1 }, body: { type: 'dynamic', buoyancy: 0 } });
```

**Blockwasser** (`voxel`): echte Menge. Jeder volle Block enthält 8 Teile. Sie fließen, fallen, gleichen sich aus und werden nie mehr. Auf weichem Boden (Moosboden, Krume, Sand, Kies, Schneeboden) versickern abgetrennte Pfützen langsam. Die Welt ist endlos, 128 Blöcke hoch, und das Meer liegt bei Höhe 34.

```js
s.spawn({ name: 'Welt', voxel: { seed: 4711 } });
s.spawn({ name: 'Kamera', position: [8, 104, 26], euler: [-25, 0, 0], camera: { fov: 65 }, script: { name: 'Becken' } });
s.scripts.Becken = `
return {
  update() {
    const w = this.engine.voxel, b = w.block;
    if (!this.fertig) {
      if (!w.loaded(0, 0) || !w.loaded(15, 15)) return;       // erst warten, bis die Gegend da ist
      w.fill([0, 95, 0], [15, 100, 15], b.Glas);               // Kasten
      w.fill([1, 96, 1], [14, 100, 14], 0);                    // aushöhlen, 0 ist Luft
      w.fill([1, 96, 1], [4, 99, 14], b.Wasser);               // Wasser auf einer Seite
      for (let z = 1; z < 15; z++) w.flow.wake(4, 97, z);      // anstoßen, damit es losfließt
      this.fertig = true;
    }
    if (this.input.pressed('KeyE')) w.set(8, 104, 8, b.Wasser); // ein Block Wasser fällt hinein
    w.tick(this.engine.time);                                   // in jedem Schritt nötig, sonst steht das Wasser
    for (const s of w.flow.splashes.splice(0)) this.engine.particles.emit([s.x + 0.5, s.y, s.z + 0.5], { count: 20, speed: 3, gravity: -13, size: 0.07, color: [0.8, 0.9, 1] });
  },
};
`;
```

| Aufruf auf `this.engine.voxel` | Wirkung |
| --- | --- |
| `block` | Nummern nach Namen, z. B. `block.Glas`, `block['Glatter Schiefer']` |
| `get(x, y, z)` | Blocknummer an einer ganzzahligen Stelle, 0 ist Luft |
| `set(x, y, z, nummer)` | ein Block; angrenzendes Wasser reagiert von selbst |
| `fill([x0, y0, z0], [x1, y1, z1], nummer)` | ganzer Quader, schnell, ohne Wasser anzustoßen |
| `edit((setze) => { setze(x, y, z, nummer); })` | viele einzelne Blöcke auf einmal |
| `flow.wake(x, y, z)` | weckt das Wasser an und neben dieser Stelle |
| `amount(x, y, z)` | Wassermenge, 0 bis 8 |
| `inWater([x, y, z])` | Punkt unter der Oberfläche? |
| `solid(x, y, z)` | fester Block? |
| `surface(x, z)` | Höhe des obersten festen Blocks |
| `loaded(x, z)` | Gegend schon geladen? Vorher wirken Änderungen nicht. |
| `raycast(start, richtung, weite)` | `{ x, y, z, id, normal, distance }` oder `null` |
| `move(ort, halbeMaße, tempo, dt)` | bewegt eine Figur mit Kollision; ändert `ort` und `tempo` |

Blocknamen: Moosboden, Krume, Schiefer, Sand, Wasser, Stamm, Goldlaub, Blaunadeln, Rubinlaub, Nachtlaub, Bretter, Mauerwerk, Ziegel, Glas, Leuchtstein, Sternkristall, Windstein, Marmor, Kies, Sandstein, Eis, Wolle, Lampe, Schwarzglas, Glatter Schiefer, Marmorziegel, Sandziegel, Dunkle Bretter, Stroh, Mosaik, Laterne, Kupferblock, Sternblock, Glutblock, Rotes Glas, Gelbes Glas, Blaues Glas, Grünes Glas, Rote Wolle, Gelbe Wolle, Violette Wolle, Grüne Wolle, Türkise Wolle, Dunkle Wolle. Die ganze Liste steht in `engine/blocks.js`.

**Wichtig:** Physikkörper (`body`) stoßen nicht mit Blöcken zusammen und schwimmen nicht im Blockwasser. Figuren in einer Blockwelt bewegt man mit `move`, nicht mit `Figurensteuerung`. Vorbilder: `games/wasserlabor.js` (kurz) und `games/sternbruch.js` (vollständig).

## 8. Weitere Vorlagen

Schießen mit der linken Maustaste. Das Skript hängt am Spieler oder an einem anderen Objekt:

```js
return {
  start() { this.kugeln = []; },
  update() {
    const jetzt = this.engine.time;
    while (this.kugeln.length && jetzt > this.kugeln[0].ende) this.scene.destroy(this.kugeln.shift().objekt); // nach 3 s aufräumen
    if (!this.input.pressed('Mouse0')) return;
    const cam = this.scene.find('Kamera') ?? this.entity, dir = quat.rotate(cam.rotation, [0, 0, -1]);
    const objekt = this.scene.spawn({
      name: 'Kugel', position: v3.addScaled(this.entity.position, dir, 1.5), scale: 0.3,
      mesh: { shape: 'sphere', emissive: [1, 0.6, 0.1], emissiveStrength: 4 },
      body: { type: 'dynamic', shape: 'sphere', mass: 0.5 },
    });
    this.engine.body(objekt).v = v3.scale(dir, 35);
    this.kugeln.push({ objekt, ende: jetzt + 3 });
    this.engine.audio?.play('shot', { volume: 0.4 });
  },
};
```

Gelände mit Meer, Gras und einem Haus darauf. `terrainOf` liefert die Höhe schon beim Bauen: `import { terrainOf } from '../engine/terrain.js';`, dann `const H = (x, z) => terrainOf(land.get('terrain')).height(x, z);`

```js
const land = s.spawn({ name: 'Gelände', terrain: { seed: 21, size: 200, height: 24, clear: [[0, 0, 6]] }, grass: {}, script: { name: 'Tageszeit' } });
s.spawn({ name: 'Meer', position: [0, 0, 0], water: {} });
s.spawn({ name: 'Kamera', position: [0, 30, 60], euler: [-20, 0, 0], camera: {} });
```

## 9. Prüfen

- Ohne Grafik im Terminal testen: `node --test tests/labor.test.js` startet auch „Mein Spiel“. Nach einem Umbau passt dessen Test nicht mehr; ändere ihn mit.
- Im Spiel: F12 öffnet die Entwicklerwerkzeuge. Dort ist die Engine als `gme` erreichbar, zum Beispiel `gme.scene.find('Spieler').position`.
- Ein Fehler in einem Skript hält nur dieses Skript an, das Spiel läuft weiter. Reagiert etwas nicht mehr, steht der Grund rot unten links im Spiel und in der Konsole.

Häufige Fehler:

| Problem | Ursache |
| --- | --- |
| Figur fällt durch den Boden | Dem Boden fehlt `body: {}` |
| Schwarzes oder leeres Bild | Keine Kamera oder sie zeigt weg; `Verfolgerkamera` nutzen |
| `onTrigger` kommt nie | `trigger: true` fehlt, oder beide Objekte sind `static` oder `kinematic`; eines muss `dynamic` sein |
| Objekt springt zurück | `dynamic` nicht über `position`, sondern über `body.v` bewegen |
| Skript „nicht gefunden“ | Name in `s.scripts` und bei `script` muss gleich sein |
| Blockwasser steht still | `w.tick(this.engine.time)` fehlt oder das Wasser wurde nicht geweckt |
| Blöcke erscheinen nicht | Vorher mit `loaded` prüfen, ob die Gegend geladen ist |

## 10. Was GME nicht kann

- Keine Gelenke, Seile und Ragdolls, keine Wegfindung um Hindernisse herum
- Keine Dreiecks-Kollision: Nur Kasten, Kugel, Kapsel und Gelände. Komplexe Formen aus mehreren Kästen bauen.
- Mehrspieler überträgt nur Figuren, keine Kisten oder Punkte
- Kein Export als einzelne EXE oder Handy-App

Plane Spiele so, dass sie ohne diese Dinge auskommen. Baue erst eine kleine spielbare Fassung, teste sie, und erweitere sie dann Schritt für Schritt.
