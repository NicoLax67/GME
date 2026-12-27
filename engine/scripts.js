// Mitgelieferte Verhaltensskripte. Eigene Skripte liegen als Quelltext in der Szene.
import { DEG, clamp, quat, v3 } from './math.js';

export const BUILTIN_SCRIPTS = {
  Drehen: () => ({
    defaults: { x: 0, y: 90, z: 0 },
    update(dt) {
      const { x, y, z } = this.params, e = this.entity;
      e.rotation = quat.norm(quat.mul(quat.fromEuler([x * dt, y * dt, z * dt]), e.rotation));
    },
  }),

  Pendeln: () => ({
    defaults: { x: 0, y: 1, z: 0, periode: 4, phase: 0 },
    start() { this.origin = [...this.entity.position]; },
    update() {
      const { x, y, z, periode, phase } = this.params;
      const s = Math.sin(((this.engine.time / periode) + phase) * Math.PI * 2);
      this.entity.position = v3.addScaled(this.origin, [x, y, z], s);
    },
  }),

  Verfolgerkamera: () => ({
    defaults: { ziel: 'Spieler', abstand: 9, neigung: 24, empfindlichkeit: 0.18, schulter: 0, tasten: true },
    start() {
      this.yaw = 0;
      this.pitch = this.params.neigung;
      this.zoom = this.params.abstand;
      this.focus = this.scene.find(this.params.ziel)?.worldPosition() ?? [0, 0, 0];
      this.apply(this.zoom);
      this.entity.savePrevious();
    },
    update(dt) {
      const m = this.input.mouse, target = this.scene.find(this.params.ziel);
      const turn = this.params.tasten ? this.input.held('KeyE') - this.input.held('KeyQ') : 0;
      this.yaw -= m.dx * this.params.empfindlichkeit + turn * 110 * dt;
      this.pitch = clamp(this.pitch + m.dy * this.params.empfindlichkeit, -5, 80);
      this.zoom = clamp(this.zoom + m.wheel, 4, 20);
      if (target) {
        const p = target.worldPosition();
        this.focus = v3.dist(p, this.focus) > 15 ? p : v3.lerp(this.focus, p, 1 - Math.exp(-(this.fest ? 40 : 14) * dt));
      }
      const car = this.engine.fahrzeug; // beim Fahren hinter das Fahrzeug schwenken, wenn die Maus ruht
      this.ruhe = m.dx || m.dy ? 1.5 : Math.max(0, (this.ruhe ?? 0) - dt);
      if (car && !this.ruhe && v3.len(this.engine.body(car)?.v ?? [0, 0, 0]) > 2) {
        const f = quat.rotate(car.rotation, [0, 0, -1]), diff = ((Math.atan2(-f[0], -f[2]) / DEG - this.yaw) % 360 + 540) % 360 - 180;
        if (this.engine.body(car) && v3.dot(this.engine.body(car).v, f) > 0) this.yaw += diff * (1 - Math.exp(-3 * dt));
      }
      const back = quat.rotate(this.orientation(), [0, 0, 1]);
      const solid = (b) => b.type === 'static' && (b.shape === 'terrain' || b.half[0] > 0.6 || b.half[2] > 0.6); // dünne Stämme ignorieren
      const far = this.zoom + (this.extra ?? 0), side = quat.rotate(this.orientation(), [this.params.schulter, 0.8, 0]), l = v3.len(side);
      const wall = this.engine.physics.raycast(this.focus, side, l + 0.25, solid); // Schulter nicht in die Wand schieben
      this.seite = wall ? Math.max(0, (wall.distance - 0.25) / l) : 1;
      const hit = this.engine.physics.raycast(v3.addScaled(this.focus, side, this.seite), back, far + 0.3, solid);
      this.apply(hit ? Math.max(0.6, hit.distance - 0.3) : far);
    },
    orientation() { return quat.fromEuler([-this.pitch, this.yaw, 0]); },
    apply(distance) {
      this.entity.rotation = this.orientation();
      const side = quat.rotate(this.entity.rotation, v3.scale([this.params.schulter, 0.8, 0], this.seite ?? 1)); // Blick über die Schulter
      const p = v3.addScaled(v3.add(this.focus, side), quat.rotate(this.entity.rotation, [0, 0, 1]), distance);
      const ground = this.engine.groundHeight(p[0], p[2]);
      if (ground !== null) p[1] = Math.max(p[1], ground + 0.4);
      this.entity.position = p;
    },
  }),

  Kugelsteuerung: () => ({
    defaults: { beschleunigung: 26, tempo: 11, sprung: 8.5, kamera: 'Kamera' },
    start() { this.coyote = 0; this.buffer = 0; },
    update(dt) {
      const body = this.engine.body(this.entity), p = this.params;
      if (!body || this.gesperrt) return;
      const [x, y] = this.input.axis();
      const cam = this.scene.find(p.kamera), f = cam ? quat.rotate(cam.rotation, [0, 0, -1]) : [0, 0, -1];
      const yaw = Math.atan2(-f[0], -f[2]);
      const dir = quat.rotate(quat.axisAngle([0, 1, 0], yaw), [x, 0, -y]);
      const hit = this.engine.physics.raycast(body.p, [0, -1, 0], body.radius + 0.15, (b) => b !== body);
      this.coyote = hit ? 0.1 : this.coyote - dt;
      this.buffer = this.input.pressed('Space', 'Pad0') ? 0.12 : this.buffer - dt;
      const flat = [body.v[0], 0, body.v[2]], len = v3.len(dir);
      if (len > 0.05) {
        const want = v3.scale(dir, p.tempo), delta = v3.sub(want, flat);
        const a = p.beschleunigung * (hit ? 1 : 0.45);
        const push = v3.scale(v3.norm(delta), Math.min(a, v3.len(delta) * 8));
        body.applyForce(v3.scale(push, body.mass));
      } else if (hit) {
        // Relativ zum Untergrund bremsen, damit man auf Plattformen liegen bleibt.
        const rel = v3.sub(flat, [hit.body.v[0], 0, hit.body.v[2]]);
        body.applyForce(v3.scale(rel, -3 * body.mass));
      }
      if (this.buffer > 0 && this.coyote > 0) {
        body.wake();
        body.v[1] = Math.max(body.v[1], 0) + p.sprung;
        this.buffer = this.coyote = 0;
        this.engine.audio?.play('jump');
      }
    },
  }),

  // Laufen, Rennen, Springen, Schwimmen. Braucht einen beweglichen Körper mit "Nicht drehen", am besten eine Kapsel.
  Figurensteuerung: () => ({
    defaults: { gehen: 3, rennen: 6.8, sprung: 7.2, kamera: 'Kamera', modelldrehung: 0 },
    start() { this.coyote = 0; this.buffer = 0; this.yaw = quat.toEuler(this.entity.rotation)[1]; this.weg = 0; this.geste = null; this.nass = false; },
    update(dt) {
      const body = this.engine.body(this.entity), p = this.params, input = this.input;
      if (!body || this.gesperrt) return;
      const [x, y] = input.axis(), amount = Math.min(1, Math.hypot(x, y));
      const cam = this.scene.find(p.kamera), f = cam ? quat.rotate(cam.rotation, [0, 0, -1]) : [0, 0, -1];
      const dir = quat.rotate(quat.axisAngle([0, 1, 0], Math.atan2(-f[0], -f[2])), [x, 0, -y]);
      const height = body.half[1], water = this.engine.waterHeight(body.p[0], body.p[2]);
      const swim = water !== null && water - (body.p[1] - height) > height * 1.25;
      const hit = this.engine.physics.raycast(body.p, [0, -1, 0], height + 0.3, (b) => b !== body);
      const ground = hit && hit.normal[1] > 0.55 && body.v[1] < p.sprung * 0.6 ? hit : null;
      const fast = input.held('ShiftLeft', 'ShiftRight', 'Pad1', 'Pad10');
      const speed = (swim ? (fast ? 3.4 : 2.2) : fast ? p.rennen : p.gehen) * amount;
      this.coyote = ground ? 0.12 : this.coyote - dt;
      this.buffer = input.pressed('Space', 'Pad0') ? 0.12 : this.buffer - dt;

      body.wake();
      const base = ground?.body.type === 'static' || !ground ? [0, 0, 0] : ground.body.v; // auf bewegten Flächen mitfahren
      const k = 1 - Math.exp(-(ground ? 14 : swim ? 4 : 3) * dt), len = amount > 0.05 ? v3.len(dir) : 0;
      let want = len ? v3.scale(dir, speed / len) : [0, 0, 0];
      if (ground && !swim) { // am Hang entlang statt in ihn hinein
        const n = ground.normal;
        want = v3.addScaled(want, n, -v3.dot(want, n));
        body.v[1] += (want[1] + base[1] - body.v[1]) * k;
        const still = !len && Math.hypot(body.v[0] - base[0], body.v[2] - base[2]) < 0.5;
        body.applyForce([0, body.mass * -this.engine.physics.gravity[1] * (len ? 0.6 : 0.97), 0]);
        // Im Stand verankern, sonst rutscht die reibungsfreie Kapsel am Hang.
        if (still && ground.body.type === 'static' && hit.distance < height + 0.12) {
          if (!this.anker || v3.dist(this.anker, body.p) > 0.6) this.anker = [...body.p];
          body.v = v3.scale(v3.sub([this.anker[0], body.p[1], this.anker[2]], body.p), 8);
        } else this.anker = null;
      }
      if (!ground || swim) this.anker = null;
      body.v[0] += (want[0] + base[0] - body.v[0]) * k;
      body.v[2] += (want[2] + base[2] - body.v[2]) * k;

      if (this.gleiten) { // Gleiter: langsam sinken, schnell voran, endet am Boden oder im Wasser
        const t = 1 - Math.exp(-2 * dt), v = len ? v3.scale(dir, 13 / len) : [0, 0, 0];
        body.v = [body.v[0] + (v[0] - body.v[0]) * t, Math.max(body.v[1], input.held('ShiftLeft') ? -18 : -8), body.v[2] + (v[2] - body.v[2]) * t];
        if (ground || swim) this.gleiten = false;
      }
      if (swim) {
        if (input.held('Space', 'Pad0')) body.applyForce([0, body.mass * 9, 0]);
        if (input.held('KeyC', 'ControlLeft')) body.applyForce([0, body.mass * -22, 0]);
      } else if (this.buffer > 0 && this.coyote > 0) {
        body.v[1] = p.sprung + Math.max(0, base[1]);
        this.buffer = this.coyote = 0;
        this.engine.audio?.play('jump', { volume: 0.5 });
      }
      if (swim !== this.nass) {
        this.nass = swim;
        this.engine.audio?.play('splash', { position: body.p, volume: 0.7 });
        this.engine.particles.emit([body.p[0], water ?? body.p[1], body.p[2]], { count: 40, speed: 4, gravity: -12, color: [0.8, 0.9, 1], brightness: 0.8, size: 0.09, spread: 0.6 });
      }

      const aim = this.zielen && !swim && !this.gleiten; // Figur schaut dorthin, wohin die Kamera zeigt
      if (len || aim) {
        const target = (aim ? Math.atan2(-f[0], -f[2]) : Math.atan2(-dir[0], -dir[2])) / DEG;
        let turn = (target - this.yaw) % 360;
        if (turn > 180) turn -= 360;
        if (turn < -180) turn += 360;
        this.yaw += turn * (1 - Math.exp(-(aim ? 25 : 12) * dt));
      }
      this.entity.rotation = quat.fromEuler([0, this.yaw + p.modelldrehung, 0]);

      if (input.pressed('KeyF')) this.geste = 'Winken';
      if (input.pressed('KeyG')) this.geste = 'Tanzen';
      if (len || swim || !(this.coyote > 0)) this.geste = null;
      const a = this.entity.get('animation');
      if (!a) return;
      const v = Math.hypot(body.v[0] - base[0], body.v[2] - base[2]);
      a.clip = swim ? 'Schwimmen' : this.coyote <= 0 ? 'Springen' : this.geste ?? (v < 0.4 ? 'Stehen' : v < (p.gehen + p.rennen) / 2 ? 'Gehen' : 'Rennen');
      if (this.gleiten) a.clip = 'Gleiten';
      else if (aim && ['Stehen', 'Gehen', 'Rennen'].includes(a.clip)) a.clip = { Stehen: 'Zielen', Gehen: 'Zielen gehen', Rennen: 'Zielen rennen' }[a.clip];
      a.speed = { 'Zielen gehen': v / 2.4, 'Zielen rennen': v / 6, Gehen: v / 2.2, Rennen: v / 6.2, Schwimmen: 0.5 + v / 3 }[a.clip] ?? 1;
      if (ground && !swim && (this.weg += v * dt) > (v > 5 ? 2 : 1.1)) { this.weg = 0; this.engine.audio?.play('step', { position: body.p }); }
    },
  }),

  // Auto oder Boot. X steigt ein und aus, WASD fährt, Leertaste bremst.
  // Räder heißen "Rad 1" bis "Rad 4" (vorn links, vorn rechts, hinten links, hinten rechts) und gehören zum Auto.
  Fahrzeug: () => ({
    defaults: { boot: false, motor: 15, tempo: 26, lenkung: 32, fahrer: 'Spieler', federweg: 0.34 },
    start() {
      this.wheels = this.entity.children.filter((c) => c.name.startsWith('Rad ')).sort((a, b) => a.name.localeCompare(b.name)).map((e) => ({ e, home: [...e.position], spin: 0 }));
      this.steer = 0;
      this.engine.fahrzeug = null; // neue Runde: niemand sitzt mehr drin
      this.driver = null;
      this.throttle = 0;
    },
    update(dt) {
      const body = this.engine.body(this.entity), input = this.input, player = this.scene.find(this.params.fahrer);
      if (!body) return;
      if (player && this.driver === null && !this.engine.fahrzeug && v3.dist(player.position, body.p) < 3.6) {
        this.engine.hud.hinweis = 'X: Einsteigen';
        this.nah = true;
        if (input.pressed('KeyX', 'Pad3')) this.enter(player);
      } else {
        if (this.nah) this.engine.hud.hinweis = '';
        this.nah = false;
        if (this.driver && input.pressed('KeyX', 'Pad3')) this.leave();
      }
      let x = 0, y = 0;
      let brake = this.driver && input.held('Space', 'Pad0');
      if (this.driver) {
        [x, y] = input.axis();
        const w = input.wheel;
        if (w) { // Lenkrad: das Bremspedal fährt im Stand rückwärts
          if (!x) x = clamp(w.steer * 2.5, -1, 1);
          if (w.gas) y = w.gas;
          else if (w.brake && -(body.R[6] * body.v[0] + body.R[7] * body.v[1] + body.R[8] * body.v[2]) > 1) brake = true;
          else if (w.brake) y = -w.brake;
        }
      }
      this.control(body, x, y, brake, dt);
      if (this.driver) this.seat();
    },
    // Auch für selbstfahrende Autos: x lenkt, y gibt Gas.
    control(body, x, y, brake, dt) {
      const p = this.params, R = body.R, right = [R[0], R[1], R[2]], up = [R[3], R[4], R[5]], ahead = [-R[6], -R[7], -R[8]];
      const speed = v3.dot(body.v, ahead);
      this.steer += (-x * p.lenkung * (1 - 0.6 * Math.min(1, Math.abs(speed) / p.tempo)) - this.steer) * (1 - Math.exp(-7 * dt));
      this.throttle += (y - this.throttle) * (1 - Math.exp(-5 * dt));
      const s = this.entity.get('sound');
      if (s) { s.volume = this.driver ? 0.35 + 0.3 * Math.abs(this.throttle) : 0; s.pitch = 0.8 + (Math.abs(speed) / p.tempo) * 1.9; }
      if (this.driver || Math.abs(y) > 0.01) body.wake();
      if (body.sleeping) return;
      const parked = !this.driver && Math.abs(y) < 0.01 && !p.boot;
      if (p.boot) {
        const water = this.engine.waterHeight(body.p[0], body.p[2]);
        if (water === null || water < body.p[1] - 0.8) return;
        const push = y * p.motor * (1 - Math.min(1, Math.abs(speed) / p.tempo));
        body.applyForce(v3.scale([ahead[0], 0, ahead[2]], push * body.mass));
        const side = v3.dot(body.v, right);
        body.applyForce(v3.scale(right, -side * 2.4 * body.mass)); // der Kiel verhindert seitliches Rutschen
        body.w[1] += (this.steer * DEG * 1.7 * clamp(speed / 5, -1, 1) - body.w[1]) * (1 - Math.exp(-3 * dt));
        if (Math.abs(speed) > 3) this.engine.particles.emit(v3.add(v3.addScaled(body.p, ahead, -2.6), [0, -0.1, 0]), { count: 2, speed: 2.5, spread: 0.5, gravity: -7, lifetime: 0.9, size: 0.2, color: [0.8, 0.92, 1], brightness: 0.35 });
        return;
      }
      const g = -this.engine.physics.gravity[1], rest = p.federweg, radius = 0.36;
      let grounded = 0;
      for (const [i, w] of this.wheels.entries()) {
        const front = i < 2, from = v3.add(body.p, quat.rotate(body.q, [w.home[0], w.home[1] + 0.35, w.home[2]]));
        const reach = 0.35 + rest + radius, hit = this.engine.physics.raycast(from, v3.scale(up, -1), reach, (b) => b !== body && !(b.user && b.user === this.driver));
        const travel = hit ? hit.distance - 0.35 - radius : rest;
        w.y = (w.y ?? 0) + (travel - (w.y ?? 0)) * Math.min(1, 25 * dt);
        if (hit) {
          grounded++;
          const r = v3.sub(hit.point, body.p), v = v3.add(body.v, v3.cross(body.w, r)); // Geschwindigkeit am Aufstandspunkt
          const press = clamp((rest - travel) / rest, 0, 1.4), spring = Math.max(0, press * g * 0.62 - v3.dot(v, up) * 1.9) * body.mass * dt;
          const angle = front ? this.steer * DEG : 0;
          const dir = v3.norm(v3.addScaled(v3.scale(ahead, Math.cos(angle)), right, -Math.sin(angle))), lateral = v3.cross(dir, hit.normal);
          const grip = spring * (brake && !front ? 0.75 : 1.5); // mehr Druck auf dem Reifen, mehr Halt
          const side = clamp(-v3.dot(v, lateral) * body.mass * 0.22, -grip, grip);
          let push = 0;
          if (brake || parked) push = -clamp(speed, -1, 1) * 9;
          else if (Math.abs(y) > 0.05) push = y * p.motor * (speed * y > 0 ? Math.max(0, 1 - Math.abs(speed) / p.tempo) : 1.4);
          else push = -speed * 0.35;
          const drive = clamp((push * body.mass * dt) / 4, -grip * 1.2, grip * 1.2);
          body.applyImpulse(v3.addScaled(v3.addScaled(v3.scale(up, spring), lateral, side), dir, drive), v3.addScaled(hit.point, up, 0.22));
          if (hit.body.im) hit.body.applyImpulse(v3.scale(up, -spring), hit.point);
          if (brake && Math.abs(speed) > 5 && !front) this.engine.particles.emit(hit.point, { count: 1, speed: 1.5, lifetime: 0.7, size: 0.4, color: [0.7, 0.66, 0.6], brightness: 0.12 });
        }
        w.spin -= (speed / radius) * dt;
        w.e.position = [w.home[0], w.home[1] - w.y, w.home[2]];
        w.e.rotation = quat.mul(quat.axisAngle([0, 1, 0], front ? this.steer * DEG : 0), quat.axisAngle([1, 0, 0], w.spin));
      }
      if (this.driver && up[1] < 0.3 && v3.len(body.v) < 2) { // umgekippt: wieder aufrichten
        this.entity.teleport(v3.add(body.p, [0, 1.2, 0]), quat.fromEuler([0, Math.atan2(-ahead[0], -ahead[2]) / DEG, 0]));
        body.v = [0, 0, 0];
        body.w = [0, 0, 0];
      }
      this.grounded = grounded;
      if (parked && grounded === 4 && v3.len(body.v) < 0.6) { // Handbremse
        body.v = [body.v[0] * 0.5, body.v[1], body.v[2] * 0.5];
        body.w = v3.scale(body.w, 0.7);
        if ((this.ruhe = (this.ruhe ?? 0) + dt) > 1) { body.sleeping = true; body.v = [0, 0, 0]; body.w = [0, 0, 0]; }
      } else this.ruhe = 0;
    },
    enter(player) {
      const b = this.engine.body(player), control = this.engine.script(player, 'Figurensteuerung');
      if (!b || !control || control.gesperrt) return;
      this.driver = player;
      this.engine.fahrzeug = this.entity;
      control.gesperrt = true;
      b.trigger = true;
      this.engine.hud.hinweis = '';
      const cam = this.scene.find('Kamera'), follow = cam && this.engine.script(cam, 'Verfolgerkamera');
      if (follow) Object.assign(follow, { extra: 4, fest: true });
    },
    seat() {
      const seat = this.params.boot ? [0, 0.95, 0.55] : [-0.38, 0.32, 0.3], b = this.engine.body(this.driver);
      this.driver.position = v3.add(this.entity.position, quat.rotate(this.entity.rotation, seat));
      this.driver.rotation = [...this.entity.rotation];
      if (b) b.v = [...(this.engine.body(this.entity)?.v ?? [0, 0, 0])];
      const a = this.driver.get('animation');
      if (a) Object.assign(a, { clip: 'Sitzen', speed: 1 });
    },
    leave() {
      const player = this.driver, b = this.engine.body(player), control = this.engine.script(player, 'Figurensteuerung');
      this.driver = null;
      this.engine.fahrzeug = null;
      const cam = this.scene.find('Kamera'), follow = cam && this.engine.script(cam, 'Verfolgerkamera');
      if (follow) Object.assign(follow, { extra: 0, fest: false });
      if (!b || !control) return;
      const p = v3.add(this.entity.position, quat.rotate(this.entity.rotation, [-1.9, 0.9, 0])), ground = this.engine.groundHeight(p[0], p[2]);
      if (ground !== null) p[1] = Math.max(p[1], ground + b.half[1] + 0.05);
      player.teleport(p);
      b.p = [...p];
      b.v = [0, 0, 0];
      b.trigger = false;
      control.gesperrt = false;
      control.yaw = quat.toEuler(this.entity.rotation)[1];
    },
  }),

  // Wechselndes Wetter: Regen (oder Schnee) zieht auf, mit Blitz und Donner. K schaltet von Hand um.
  Wetter: () => ({
    defaults: { sonnenminuten: 4, regenminuten: 1.5, schnee: false },
    start() { const env = this.scene.environment; this.ziel = 0; this.menge = 0; this.timer = this.params.sonnenminuten * 60; this.wolken = env.clouds; this.wind = env.wind; this.blitz = 0; },
    update(dt) {
      const env = this.scene.environment, p = this.params;
      if ((this.timer -= dt) < 0 || this.input.pressed('KeyK')) { this.ziel = this.ziel ? 0 : 1; this.timer = (this.ziel ? p.regenminuten : p.sonnenminuten) * 60; }
      this.menge += clamp(this.ziel - this.menge, -dt / 8, dt / 8);
      env[p.schnee ? 'snow' : 'rain'] = this.menge;
      env.clouds = this.wolken + (1 - this.wolken) * this.menge;
      env.wind = this.wind + 1.2 * this.menge;
      const s = this.entity.get('sound');
      if (s) s.volume = p.schnee ? 0 : this.menge;
      if (!p.schnee && this.menge > 0.8 && Math.random() < dt / 14) { this.blitz = 0.22; this.engine.audio?.play('thunder', { volume: 0.5 + Math.random() * 0.5 }); }
      if (this.blitz > 0) this.blitz -= dt;
      this.basis ??= env.ambient;
      env.ambient = this.basis * (this.blitz > 0 && Math.random() < 0.7 ? 3 : 1);
    },
  }),

  // Spaziert um den Startpunkt, bleibt ab und zu stehen und meidet Wasser.
  Umherlaufen: () => ({
    defaults: { umkreis: 12, tempo: 1.6 },
    start() { this.home = [...this.entity.position]; this.wait = Math.random() * 3; this.yaw = 0; this.goal = null; },
    update(dt) {
      const e = this.entity, body = this.engine.body(e), a = e.get('animation');
      if (!body) return;
      let v = [0, 0, 0];
      if (this.goal) {
        const d = v3.sub(this.goal, e.position);
        d[1] = 0;
        this.patience -= dt;
        if (v3.len(d) < 0.6 || this.patience < 0) { this.goal = null; this.wait = 2 + Math.random() * 5; } else {
          v = v3.scale(v3.norm(d), this.params.tempo);
          let turn = (Math.atan2(-d[0], -d[2]) / DEG - this.yaw) % 360;
          if (turn > 180) turn -= 360;
          if (turn < -180) turn += 360;
          this.yaw += turn * (1 - Math.exp(-6 * dt));
          e.rotation = quat.fromEuler([0, this.yaw, 0]);
        }
      } else if ((this.wait -= dt) < 0) {
        const w = Math.random() * Math.PI * 2, r = Math.random() * this.params.umkreis;
        const x = this.home[0] + Math.cos(w) * r, z = this.home[2] + Math.sin(w) * r;
        const ground = this.engine.groundHeight(x, z), water = this.engine.waterHeight(x, z);
        if (ground === null || water === null || ground > water + 0.8) { this.goal = [x, 0, z]; this.patience = 15; } else this.wait = 0.2;
      }
      body.wake();
      body.v = [v[0], body.v[1], v[2]];
      if (a) { a.clip = this.goal ? 'Gehen' : this.gruss ?? 'Stehen'; a.speed = this.goal ? this.params.tempo / 1.5 : 1; }
    },
  }),

  // Zeigt andere Spieler desselben Raums. Gehört an die eigene Figur.
  Mehrspieler: () => ({
    defaults: { proSekunde: 15 },
    start() {
      this.andere = new Map();
      this.timer = 0;
      const net = this.engine.network;
      if (!net?.connected) return;
      this.off = net.on((m) => {
        if (!this.engine.playing || this.engine.script(this.entity, 'Mehrspieler') !== this) { this.off(); return; }
        if (m.typ === 'weg') this.entfernen(m.id);
        if (m.typ === 'getrennt') { this.engine.hud.Spieler = 'getrennt'; this.off(); }
        if (m.typ === 'daten' && m.art === 'figur') this.empfangen(m.id, m.daten);
      });
    },
    empfangen(id, d) {
      const zahlen = [...(d?.p ?? []), d?.yaw, d?.speed];
      if (zahlen.length !== 5 || !zahlen.every(Number.isFinite) || typeof d.clip !== 'string') return; // nie fremden Daten vertrauen
      let o = this.andere.get(id);
      if (!o) {
        const farbe = [0, 2, 4].map((i) => 0.55 + 0.4 * Math.sin(id * 2.4 + i));
        o = { e: this.scene.spawn({
          name: `${String(d.name ?? 'Spieler').slice(0, 20)} (${id})`, position: d.p, scale: this.entity.scale,
          mesh: { ...this.entity.get('mesh'), color: farbe }, animation: { clip: d.clip },
        }), yaw: d.yaw };
        this.andere.set(id, o);
      }
      Object.assign(o, { p: d.p, ziel: d.yaw });
      Object.assign(o.e.get('animation'), { clip: d.clip, speed: d.speed });
    },
    entfernen(id) { this.scene.destroy(this.andere.get(id)?.e); this.andere.delete(id); },
    update(dt) {
      const net = this.engine.network;
      if (!net?.connected) return;
      this.engine.hud.Spieler = net.players.size + 1;
      for (const o of this.andere.values()) {
        const k = 1 - Math.exp(-10 * dt);
        if (v3.dist(o.e.position, o.p) > 8) o.e.teleport(o.p);
        o.e.position = v3.lerp(o.e.position, o.p, k);
        o.yaw += (((o.ziel - o.yaw) % 360 + 540) % 360 - 180) * k;
        o.e.rotation = quat.fromEuler([0, o.yaw, 0]);
      }
      if ((this.timer -= dt) > 0) return;
      this.timer = 1 / this.params.proSekunde;
      const a = this.entity.get('animation');
      net.send('figur', { name: net.name, p: this.entity.position, yaw: quat.toEuler(this.entity.rotation)[1], clip: a?.clip ?? '', speed: a?.speed ?? 1 });
    },
  }),

  // Lässt Sonne, Himmel und Sterne durch den Tag wandern.
  Tageszeit: () => ({
    defaults: { uhrzeit: 10, minutenProTag: 12 },
    start() { this.uhr = this.params.uhrzeit; this.basis = structuredClone(this.scene.environment); this.update(0); },
    update(dt) {
      this.uhr = (this.uhr + (dt * 24) / (Math.max(0.1, this.params.minutenProTag) * 60)) % 24;
      const env = this.scene.environment, b = this.basis, h = Math.sin(((this.uhr - 6) / 12) * Math.PI); // -1 Mitternacht, 1 Mittag
      const tag = clamp((h + 0.12) / 0.35, 0, 1), rot = clamp(1 - Math.abs(h - 0.06) / 0.3, 0, 1);
      const mix = (nacht, voll, abend, w) => v3.lerp(v3.lerp(nacht, voll, tag), abend, rot * w);
      env.zenith = mix([0.17, 0.24, 0.42], b.zenith, [0.3, 0.32, 0.56], 0.6);
      env.horizon = mix([0.28, 0.36, 0.52], b.horizon, [0.98, 0.58, 0.36], 0.85);
      env.ground = mix([0.24, 0.28, 0.36], b.ground, [0.4, 0.3, 0.32], 0.6);
      const nacht = h < -0.06; // nachts leuchtet stattdessen der Mond
      env.sunColor = nacht ? [0.6, 0.72, 1] : v3.lerp(b.sunColor, [1, 0.55, 0.26], rot * 0.9);
      env.sunIntensity = nacht ? 1.1 * clamp((-h - 0.06) * 6, 0, 1) : b.sunIntensity * clamp((h + 0.06) * 5, 0, 1);
      env.sunElevation = Math.max(4, Math.abs(h) * 62);
      env.sunAzimuth = (this.uhr / 24) * 360 + (nacht ? 180 : 0);
      const grau = clamp(Math.max(env.rain, env.snow * 0.5), 0, 1); // Regenwolken schlucken Sonne und Farbe
      if (grau) {
        const g = (c) => { const m = (c[0] + c[1] + c[2]) / 3 * 0.95; return v3.lerp(c, [m * 0.94, m, m * 1.06], grau * 0.85); };
        env.zenith = g(env.zenith);
        env.horizon = g(env.horizon);
        env.sunIntensity *= 1 - 0.7 * grau;
      }
      env.stars = 1.5 * (1 - tag) * (1 - grau);
      this.engine.hud.Uhrzeit = `${String(Math.floor(this.uhr)).padStart(2, '0')}:${String(Math.floor((this.uhr % 1) * 60)).padStart(2, '0')}`;
    },
  }),

  Sprungfeld: () => ({
    defaults: { x: 0, y: 18, z: 0 },
    onTrigger(other) {
      const body = this.engine.body(other), { x, y, z } = this.params;
      if (!body?.im) return;
      body.wake();
      body.v = [x || body.v[0], y, z || body.v[2]];
      this.engine.particles.emit(this.entity.position, { count: 60, speed: 9, spread: 0.35, color: [0.2, 1, 0.6], size: 0.12 });
      this.engine.audio?.play('boost');
    },
  }),

  Autolicht: () => ({
    defaults: { tempo: 2, staerke: 0.4 },
    start() { this.base = this.entity.get('light')?.intensity ?? 0; },
    update() {
      const l = this.entity.get('light');
      if (l) l.intensity = this.base * (1 + Math.sin(this.engine.time * this.params.tempo * 180 * DEG) * this.params.staerke);
    },
  }),
};
