# GME

3D-Game-Engine mit Editor. Reines JavaScript und WebGL 2, keine externen Bibliotheken.

## Starten

`GME.exe` doppelklicken (braucht Node.js 20 oder neuer). Die App öffnet ein eigenes Fenster und beendet den Server beim Schließen. Fenstertechnik: das in Windows enthaltene Edge mit eigenem Profil, sonst Chrome.

Neu bauen: `powershell -ExecutionPolicy Bypass -File tools\app\bauen.ps1`

Ohne App: `node server.mjs`, dann im Browser:

| Adresse | Inhalt |
| --- | --- |
| http://localhost:5178/app.html | Startbildschirm |
| http://localhost:5178 | Editor |
| http://localhost:5178/play.html | Kristallinsel |
| http://localhost:5178/play.html?vorlage=nebelring | Nebelring (Battle Royale) |
| http://localhost:5178/play.html?vorlage=sternbruch | Sternbruch (Blockwelt) |
| http://localhost:5178/web/ | Webseite mit Download, Hilfe und Support |

`start-mehrspieler.bat` macht das Spiel im eigenen Netzwerk erreichbar. Speichern kann weiterhin nur dieser Rechner.

`start-handy.bat` oder „Aufs Handy streamen“ zeigt einen QR-Code. Bild und Ton gehen per WebRTC direkt ans Handy, über Tailscale oder das WLAN. Mit Tailscale lauscht der Server nur auf dessen Adresse. Zutritt nur mit dem sechsstelligen Code.

Tests: `npm.cmd test`

## Was drin ist

| Bereich | Funktionen |
| --- | --- |
| Grafik | PBR-Materialien, 3 Schattenkaskaden, SSAO, Spiegelungen, Glas, Spiegel, Lichtstrahlen, HDR, Bloom, MSAA, bis zu 32 Punktlichter, vier Grafikstufen |
| Welt | Gelände zum Formen, Flüsse mit Wasserfällen, Meer, Gras, Bäume, Felsen, Regen, Schnee, Tageszeiten |
| Blockwelt | Endloses Gelände aus Blöcken mit Höhlen, Erzen, Himmelsinseln, Wasser mit begrenzter Menge, Lampenlicht und einer Unterwelt (Glutgrund), in einem eigenen Thread berechnet |
| Physik | Kästen, Kugeln, Kapseln, Gelände, Auftrieb und Strömung, bewegte Plattformen, Auslöser, Raycasts |
| Fahrzeuge | Autos mit Federung und Reifenhalt, Boote; Tastatur, Gamepad oder Lenkrad (G29 und verwandte) |
| Figuren | Fertige animierte Figur, Skelettanimation aus GLB, weiches Überblenden |
| Mehrspieler | Gemeinsame Räume im eigenen Netzwerk (Skript "Mehrspieler") |
| Editor | Gizmos, Inspektor, Skripteditor, Gelände formen, Fluss zeichnen, Rückgängig, Import von GLB, MP3, OGG und WAV |

## Eigenes Spiel bauen

`KI-ANLEITUNG.md` erklärt einer KI die ganze Engine. Dein Spiel liegt in `games/mein-spiel.js` und steht in der App als „Mein Spiel“. Das Wasser testest du im „Wasser-Labor“.

## Skripte

Ein Skript gibt ein Objekt zurück. Im Editor unter "Skripte" anlegen und im Inspektor anhängen.

```js
return {
  defaults: { tempo: 5 },              // im Inspektor einstellbar
  start() {},
  update(dt) {                          // 60-mal pro Sekunde
    const [x, y] = this.input.axis();   // WASD, Pfeile, Gamepad
    this.entity.position = v3.add(this.entity.position, [x * this.params.tempo * dt, 0, -y * this.params.tempo * dt]);
    if (this.input.pressed('Space')) this.engine.audio?.play('jump');
  },
  onTrigger(other) { this.scene.destroy(other); },
  onCollision(other, info) {},
};
```

Nützlich:

- `this.scene.find(name)`, `this.scene.findAll(anfang)`, `this.scene.spawn({...})`, `this.scene.destroy(objekt)`
- `this.engine.body(objekt)`: Physikkörper mit `v` (Geschwindigkeit), `applyForce`, `applyImpulse`
- `this.engine.physics.raycast(start, richtung, weite)`
- `this.engine.groundHeight(x, z)` und `waterHeight(x, z)`: Höhe von Gelände und Wasser oder `null`
- `this.engine.voxel`: Blockwelt mit `get(x, y, z)`, `set(x, y, z, nummer)`, `raycast(start, richtung, weite)`, `move(ort, maße, tempo, dt)`; Nummern stehen in `this.engine.voxel.block`
- `this.engine.particles.emit(position, {...})`
- `this.engine.script(objekt, 'Name')` greift auf ein anderes Skript zu
- `this.scene.environment.rain = 1` (auch `snow`, `wind`, `clouds`) ändert das Wetter
- `this.engine.hud.Punkte = 5` zeigt einen Wert an. Besondere Namen: `meldung`, `hinweis`, `gewonnen`, `balken`, `leiste`, `ticker`, `fadenkreuz`, `karte`

Fertige Skripte zum Anhängen: Figurensteuerung, Verfolgerkamera, Fahrzeug, Wetter, Tageszeit, Umherlaufen, Mehrspieler und weitere.

Skripte haben vollen Zugriff auf die Seite. Öffne nur Szenen, denen du vertraust.

## Webseite

Liegt in `web/` und ist nicht veröffentlicht. Die Support-Adresse kommt in `web/kontakt.js`.
Nach Änderungen packt `node tools/paket.mjs` den Download neu. Die Links zu Spiel und Editor funktionieren nur, solange der GME-Server läuft.

## Aufbau

- `KI-ANLEITUNG.md`: Anleitung zum Programmieren mit einer KI
- `engine/`: Engine, läuft auch ohne Browser (Tests)
- `app/`: Editor und Spielseite
- `games/`: Kristallinsel, Nebelring, Sternbruch, Wasser-Labor, dein Spiel und weitere Vorlagen; `bausteine.js` enthält Auto und Boot
- `web/`, `tools/`: Webseite, Packskript und Quelltext von GME.exe
- `aufnahmen/`, `widget-brunnen/`: Spielvideo und Handy-Widget, nicht im Download
- `projekte/`: deine gespeicherten Szenen, Modelle und Sounds

## Grenzen

- Mehrspieler überträgt die Figuren und in Sternbruch die Blöcke. Autos, Kisten, Nebelring und die Wesen in Sternbruch laufen auf jedem Rechner für sich.
- Sternbruch speichert eine Welt je Browser oder App. Gemeinsame Welten werden nicht gespeichert.
- Physikformen sind Kasten, Kugel, Kapsel und Gelände. Importierte Modelle nutzen eine davon. Keine Gelenke, keine Ragdolls.
- Keine Wegfindung: Computergegner weichen Hindernissen nur einfach aus.
- Eigene Spiele lassen sich nicht einzeln als EXE oder Handy-App exportieren. Touch-Steuerung gibt es nur beim Streamen.
