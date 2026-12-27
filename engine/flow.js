// Wasser der Blockwelt mit echter Menge: jeder Block fasst 8 Teile, sie wandern nur und entstehen nie neu.
import { BLOCK as B, BLOCKS } from './blocks.js';

export const FULL = 8;
// Wert in den gespeicherten Änderungen: 5 = voller Wasserblock, 5 + 256 * (Menge + 1) = teilweise gefüllt.
// Als Byte gelesen bleibt beides Wasser. 5 + 256 stammt aus älteren Spielständen und zählt als voll.
export const waterValue = (amount) => (amount >= FULL ? B.Wasser : B.Wasser + 256 * (amount + 1));
export const waterAmount = (value) => (value >> 8 < 2 ? FULL : (value >> 8) - 1);

const SIDES = [[1, 0], [0, 1], [-1, 0], [0, -1]], SOFT = new Set([B.Moosboden, B.Krume, B.Sand, B.Kies, B.Schneeboden]);
export const GRAVITY = 18, START = 0.6; // fallendes Wasser: Beschleunigung und Anfangstempo
const STEP = 0.1, REACH = 400, BODY = 4000;
const key = (x, y, z) => ((x + 1048576) * 2097152 + z + 1048576) * 128 + y;
const cell = (k) => { const y = k % 128, r = (k - y) / 128, z = r % 2097152; return [(r - z) / 2097152 - 1048576, y, z - 1048576]; };

export class Flow {
  static searches = 24; // so oft sucht Wasser je Takt nach einer tieferen Stelle (Druckausgleich)
  static cells = 900; // so viele Wasserblöcke bewegen sich höchstens je Takt (zehnmal pro Sekunde)

  constructor(world) {
    Object.assign(this, { world, active: new Set(), drops: [], landed: new Map(), seeping: new Set(), splashes: [], next: 0, nextSeep: 0, turn: 0, time: 0 });
  }

  // Leer oder nur eine Pflanze, die das Wasser wegspült
  free(x, y, z) { const id = this.world.get(x, y, z); return !id || (BLOCKS[id].kind === 3 && id !== B.Lampe); }
  amount(x, y, z) { return this.world.amount(x, y, z); }
  room(x, y, z) { return y < 1 ? 0 : this.world.get(x, y, z) === B.Wasser ? FULL - this.amount(x, y, z) : this.free(x, y, z) ? FULL : 0; }

  wake(x, y, z) {
    for (const [a, b, c] of [[0, 0, 0], [0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]]) {
      if (this.world.get(x + a, y + b, z + c) === B.Wasser) this.active.add(key(x + a, y + b, z + c));
    }
  }

  move(from, to, n) {
    const [x, y, z] = from, [a, b, c] = to;
    this.world.pour(x, y, z, this.amount(x, y, z) - n);
    this.world.pour(a, b, c, this.amount(a, b, c) + n);
    this.wake(x, y, z);
    this.wake(a, b, c);
  }

  // Wasser löst sich und fällt frei. Unterwegs gehört es zu keinem Block, seine Menge steht in drops.
  drop(from, [x, y, z], n) {
    this.world.pour(...from, this.amount(...from) - n);
    this.wake(...from);
    this.pull(...from);
    this.drops.push({ x, y, z, amount: n, start: this.time, level: y, side: [from[0] - x, from[2] - z] });
  }

  // Was abfließt, rückt aus der Umgebung nach: nimmt vom nächsten Oberflächenblock, der deutlich voller ist.
  pull(x, y, z) {
    const mine = this.amount(x, y, z), seen = new Set([key(x, y, z)]), open = [[x, z]];
    for (let i = 0; i < open.length && i < 900; i++) {
      const [p, r] = open[i];
      for (const [a, b] of SIDES) {
        const k = key(p + a, y, r + b), n = seen.has(k) ? 0 : this.amount(p + a, y, r + b);
        seen.add(k);
        if (!n) continue;
        if (n >= mine + 2 && !this.amount(p + a, y + 1, r + b)) { this.move([p + a, y, r + b], [x, y, z], Math.floor((n - mine) / 2)); return; }
        open.push([p + a, r + b]);
      }
    }
  }

  // Zurückgelegter Weg nach t Sekunden
  static fallen(t) { return START * t + (GRAVITY / 2) * t * t; }

  fall(time) {
    this.drops = this.drops.filter((d) => {
      if (!this.world.loaded(d.x, d.z)) { d.start = time; return true; }
      const to = d.y - Flow.fallen(time - d.start);
      while (d.level > to && this.free(d.x, d.level - 1, d.z) && d.level > 1) d.level--;
      if (d.level <= to) return true;
      if (this.world.get(d.x, d.level - 1, d.z) === B.Wasser && this.room(d.x, d.level - 1, d.z)) d.level--;
      let n = d.amount;
      for (let y = d.level; n > 0 && this.room(d.x, y, d.z); y++) { const m = Math.min(n, this.room(d.x, y, d.z)); this.world.pour(d.x, y, d.z, this.amount(d.x, y, d.z) + m); this.wake(d.x, y, d.z); n -= m; }
      if (n > 0) this.displace(d.x, d.level, d.z, n); // inzwischen zugebaut
      this.landed.set(`${d.x},${d.z}`, { time, y: d.level + this.amount(d.x, d.level, d.z) * 0.109 });
      if (this.splashes.length < 60) this.splashes.push({ x: d.x, y: d.level + this.amount(d.x, d.level, d.z) * 0.109, z: d.z, amount: d.amount, fall: d.y - d.level });
      return false;
    });
  }

  // Fallendes Wasser als Bänder: {axis: Richtung der Breite, strength, open: freie Ränder, points: [x, y, z, links, rechts, Alter]}.
  // Die Punkte liegen auf der Fallkurve, nicht auf den einzelnen Tropfen; dadurch steht der Vorhang ruhig.
  streams() {
    const columns = new Map(), out = [], gap = 0.36;
    for (const d of this.drops) {
      const at = `${d.x},${d.z},${d.y},${d.side}`;
      if (!columns.has(at)) columns.set(at, []);
      columns.get(at).push(d);
    }
    for (const [k, l] of this.landed) if (this.time - l.time > gap) this.landed.delete(k);
    for (const list of columns.values()) {
      list.sort((a, b) => b.start - a.start);
      const { x, y, z, side: [sx, sz] } = list[0], top = y + 0.72, axis = sx ? 2 : 0, last = this.landed.get(`${x},${z}`);
      const beside = (s) => (sx || sz) && columns.has(axis ? `${x},${z + s},${y},${[sx, sz]}` : `${x + s},${z},${y},${[sx, sz]}`);
      const left = beside(-1), right = beside(1), runs = [[list[0]]];
      for (const d of list.slice(1)) { const run = runs.at(-1); if (run.at(-1).start - d.start > gap) runs.push([d]); else run.push(d); }
      runs.forEach((run, i) => {
        const young = this.time - run[0].start, from = young < gap ? 0 : young - 0.06;
        let to = this.time - run.at(-1).start + 0.06;
        if (i === runs.length - 1 && last && last.y < top) to = Math.max(from, (Math.sqrt(START * START + 2 * GRAVITY * (top - last.y)) - START) / GRAVITY);
        const strength = Math.min(1, Math.max(0.3, run.reduce((n, d) => n + d.amount, 0) / (to - from + 0.1) / 24)), points = [], cross = [];
        for (let t = from; ; t = Math.min(to, (Math.floor(t * 16 + 1e-6) + 1) / 16)) {
          const off = Math.max(0, 0.62 - t * 1.5), w = Math.max(0.14, (0.2 + 0.28 * strength) * (1 - 0.25 * t)), p = [x + 0.5 + sx * off, top - Flow.fallen(t), z + 0.5 + sz * off];
          points.push([...p, left ? 0.5 : w, right ? 0.5 : w, t]);
          cross.push([...p, sx || sz ? 0.1 + t * 0.06 : w, sx || sz ? 0.1 + t * 0.06 : w, t]);
          if (t >= to) break;
        }
        out.push({ axis, strength, open: (left ? 0 : 1) | (right ? 0 : 2), points }, { axis: 2 - axis, strength, open: 3, points: cross });
      });
    }
    return out;
  }

  // Ein Block verdrängt Wasser: zur Seite, sonst an die Oberfläche darüber.
  displace(x, y, z, n) {
    const fill = (a, b, c) => { const m = Math.min(n, this.room(a, b, c)); if (m > 0) { this.world.pour(a, b, c, this.amount(a, b, c) + m); this.wake(a, b, c); n -= m; } };
    for (const [a, c] of SIDES) fill(x + a, y, z + c);
    const seen = new Set([key(x, y, z)]), open = [[x, y, z]];
    for (let i = 0; i < open.length && i < REACH && n > 0; i++) {
      const [p, q, r] = open[i];
      for (const [a, b, c] of [[0, 1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]]) {
        const to = [p + a, q + b, r + c], k = key(...to);
        if (seen.has(k)) continue;
        seen.add(k);
        fill(...to);
        if (this.world.get(...to) === B.Wasser) open.push(to);
      }
    }
  }

  step(x, y, z) {
    let v = this.amount(x, y, z);
    if (!v) return true;
    const own = key(x, y, z), down = this.room(x, y - 1, z);
    if (this.quick && down) return false; // im Zwischentakt nur seitlich
    if (down === FULL) { this.drop([x, y, z], [x, y, z], Math.ceil(v / 2)); return true; }
    if (down) { this.move([x, y, z], [x, y - 1, z], Math.min(v, down)); return true; }
    let moved = false;
    const pressed = this.amount(x, y + 1, z) > 0; // unter einer Wassersäule drückt es mit voller Menge zur Seite
    this.turn++;
    for (let i = 0; i < 4 && v; i++) { // zur Seite, wo es niedriger steht; über Kanten auch der letzte Rest
      const [a, b] = SIDES[(i + this.turn) & 3], room = this.room(x + a, y, z + b);
      if (!room) continue;
      const edge = room === FULL && this.room(x + a, y - 1, z + b) === FULL;
      const n = pressed && !this.amount(x + a, y + 1, z + b) ? Math.min(room, v) : edge ? Math.ceil(v / 2) : this.room(x + a, y - 1, z + b) ? Math.min(room, Math.ceil(v / 2)) : Math.floor((v - (FULL - room)) / 2);
      if (n < 1) continue;
      if (this.quick && edge) return false;
      if (edge) this.drop([x, y, z], [x + a, y, z + b], n); else this.move([x, y, z], [x + a, y, z + b], n);
      v -= n;
      moved = true;
    }
    if (moved || !v) return true;
    if (this.quick) return false;
    if (this.amount(x, y + 1, z)) return true; // nur die Oberfläche gleicht sich aus
    if (this.calm.some((c) => c.y === y && c.v >= v && c.seen.has(own))) { if (this.world.edited(x, y, z)) this.seeping.add(own); return true; } // gerade erst vergeblich gesucht
    if (this.searches >= Flow.searches) return false;
    this.searches++;
    const to = this.lower(x, y, z, v);
    if (to) this.move([x, y, z], to.at, to.n);
    else if (this.far && this.world.edited(x, y, z)) { // großer Wasserkörper: einmal je Takt gemeinsam ausgleichen
      if (this.balanced) return false;
      this.balanced = true;
      this.balance(x, y, z);
    }
    else if (this.world.edited(x, y, z)) this.seeping.add(own);
    return true;
  }

  // Druckausgleich: sucht durch verbundenes Wasser die nächste Stelle, die tiefer liegt oder weniger voll ist.
  lower(x, y, z, v) {
    const seen = new Set([key(x, y, z)]), open = [[x, y, z]];
    this.far = false;
    for (let i = 0; i < open.length; i++) {
      if (i >= REACH) { this.far = true; break; }
      const [p, q, r] = open[i], full = q < y ? this.amount(p, q, r) === FULL : true;
      for (const [a, b, c] of [[0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0]]) {
        const at = [p + a, q + b, r + c], k = key(...at);
        if (at[1] > y || seen.has(k)) continue;
        seen.add(k);
        const room = this.room(...at);
        if (room && full) {
          const n = at[1] < y ? Math.min(v, room) : Math.floor((v - (FULL - room)) / 2);
          if (n > 0) return { at, n };
        }
        if (this.world.get(...at) === B.Wasser) open.push(at);
      }
    }
    if (!this.far) this.calm.push({ y, v, seen });
    return null;
  }

  // Verbundene Säulen: Wasser von den höchsten Oberflächen steigt an den tiefsten Stellen wieder auf.
  balance(x, y, z) {
    const seen = new Set([key(x, y, z)]), open = [[x, y, z]], high = [], low = [];
    for (let i = 0; i < open.length && i < BODY; i++) {
      const at = open[i], [p, q, r] = at, v = this.amount(p, q, r);
      if (q === y && !this.amount(p, q + 1, r)) high.push(at);
      if (q < y && v < FULL) continue; // hier drückt nichts weiter
      for (const [a, b, c] of [[0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0]]) {
        const to = [p + a, q + b, r + c], k = key(...to);
        if (to[1] > y || seen.has(k)) continue;
        seen.add(k);
        if (to[1] < y && this.room(...to)) low.push(to);
        if (this.world.get(...to) === B.Wasser) open.push(to);
      }
    }
    low.sort((a, b) => a[1] - b[1]);
    for (let i = 0; i < low.length && i < high.length && i < 16; i++) {
      const n = Math.min(this.amount(...high[i]), this.room(...low[i]), 5);
      if (n > 0) this.move(high[i], low[i], n);
    }
  }

  // Vom See getrenntes Wasser versickert langsam in weichem Boden. Fels, Holz und Glas halten es.
  seep() {
    for (let n = 0; n < 3 && this.seeping.size; n++) {
      const first = this.seeping.values().next().value, seen = new Set([first]), open = [first];
      let lake = false;
      for (let i = 0; i < open.length && !lake; i++) {
        const [x, y, z] = cell(open[i]);
        if (this.world.get(x, y, z) !== B.Wasser) continue;
        if (!this.world.edited(x, y, z) || open.length > 2500) lake = true;
        for (const [a, b, c] of [[0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]]) {
          if (!this.world.loaded(x + a, z + c)) lake = true;
          const k = key(x + a, y + b, z + c);
          if (!seen.has(k) && this.world.get(x + a, y + b, z + c) === B.Wasser) { seen.add(k); open.push(k); }
        }
      }
      let lost = false;
      if (!lake) {
        for (const k of open) {
          const [x, y, z] = cell(k), v = this.amount(x, y, z);
          if (!v || this.amount(x, y + 1, z)) continue;
          let floor = y - 1;
          while (this.world.get(x, floor, z) === B.Wasser) floor--;
          if (!SOFT.has(this.world.get(x, floor, z))) continue;
          this.world.pour(x, y, z, v - 1);
          this.wake(x, y, z);
          lost = true;
        }
      }
      for (const k of open) this.seeping.delete(k);
      if (lost) this.again.push(...open.filter((k) => this.world.get(...cell(k)) === B.Wasser));
    }
  }

  tick(time) {
    this.time = time;
    if (this.drops.length) this.fall(time);
    if (time < this.next) return;
    this.next = time + STEP / 2;
    this.quick = !this.quick; // jeder zweite Takt bewegt Wasser nur seitlich, dadurch breitet es sich zügig aus
    if (this.active.size) {
      const now = [];
      for (const k of this.active) { now.push(k); if (now.length >= Flow.cells) break; }
      for (const k of now) this.active.delete(k);
      this.searches = 0;
      this.balanced = false;
      this.calm = [];
      for (const k of now.sort((a, b) => (a % 128) - (b % 128))) if (!this.step(...cell(k))) this.active.add(k); // unten zuerst, damit ein Strahl zusammenhält
    }
    if (this.seeping.size && time >= this.nextSeep) {
      this.nextSeep = time + 1.2;
      this.again = [];
      this.seep();
      for (const k of this.again) this.seeping.add(k);
    }
    this.world.redraw();
  }
}
