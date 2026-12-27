// Eingebaute synthetische Sounds, eigene Audiodateien (MP3, OGG, WAV), Dauerklänge und ruhige Musik.
const SOUNDS = {
  jump: { wave: 'sine', from: 220, to: 520, time: 0.18, gain: 0.25 },
  pickup: { wave: 'triangle', from: 880, to: 1760, time: 0.25, gain: 0.3 },
  boost: { wave: 'sawtooth', from: 110, to: 880, time: 0.5, gain: 0.15 },
  checkpoint: { wave: 'triangle', from: 440, to: 880, time: 0.6, gain: 0.3 },
  fail: { wave: 'sawtooth', from: 300, to: 60, time: 0.5, gain: 0.15 },
  win: { wave: 'triangle', from: 523, to: 1568, time: 1.2, gain: 0.35 },
  step: { noise: true, from: 700, to: 200, time: 0.09, gain: 0.16 },
  splash: { noise: true, from: 2600, to: 300, time: 0.5, gain: 0.4 },
  shot: { noise: true, from: 3200, to: 180, time: 0.2, gain: 0.5 },
  boom: { noise: true, from: 700, to: 40, time: 1.1, gain: 0.9 },
  thunder: { noise: true, from: 260, to: 40, time: 3.2, gain: 1.4 },
  build: { wave: 'square', from: 180, to: 420, time: 0.12, gain: 0.12 },
  reload: { wave: 'square', from: 700, to: 340, time: 0.08, gain: 0.08 },
  hurt: { wave: 'sawtooth', from: 190, to: 90, time: 0.16, gain: 0.25 },
  hit: { noise: true, from: 900, to: 120, time: 0.14, gain: 0.5 },
};
// Endlose Klänge: gefiltertes Rauschen, das langsam an- und abschwillt.
const LOOPS = {
  meer: { type: 'lowpass', frequency: 520, sweep: 260, rate: 0.13, gain: 0.5 },
  wind: { type: 'bandpass', frequency: 380, sweep: 200, rate: 0.07, gain: 0.35 },
  wasserfall: { type: 'lowpass', frequency: 1500, sweep: 250, rate: 0.4, gain: 0.6 },
  regen: { type: 'highpass', frequency: 2400, sweep: 300, rate: 0.2, gain: 0.16 },
  motor: { tone: 'sawtooth', type: 'lowpass', frequency: 420, sweep: 60, rate: 9, pitch: 46, gain: 0.35 },
  feuer: { type: 'bandpass', frequency: 900, sweep: 500, rate: 3.1, gain: 0.3 },
};
export const SOUND_NAMES = Object.keys(SOUNDS);
export const LOOP_NAMES = Object.keys(LOOPS);

export class AudioEngine {
  constructor() { this.ctx = null; this.volume = 0.6; this.last = {}; this.files = new Map(); this.loops = new Map(); }

  // Browser erlauben Ton erst nach einer Nutzeraktion.
  unlock() {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      const comp = this.ctx.createDynamicsCompressor();
      this.master.connect(comp).connect(this.ctx.destination);
      const n = this.ctx.sampleRate, buf = this.ctx.createBuffer(1, n, n), d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      this.noise = buf;
    }
    this.ctx.resume();
    for (const f of this.files.values()) this.decode(f);
  }

  // Audiodatei bereitstellen; danach über ihren Namen nutzbar, z. B. play('tuer.mp3').
  addFile(name, data) {
    const f = { name, data, buffer: null };
    this.files.set(name, f);
    if (this.ctx) this.decode(f);
  }

  decode(f) {
    if (!f.data) return;
    const data = f.data;
    f.data = null;
    this.ctx.decodeAudioData(data).then((b) => { f.buffer = b; }, () => console.error(`Sound "${f.name}" lässt sich nicht lesen`));
  }

  panner(position, refDistance = 6) {
    return new PannerNode(this.ctx, { panningModel: 'HRTF', refDistance, positionX: position[0], positionY: position[1], positionZ: position[2] });
  }

  // Startet und bewegt die Dauerklänge aller Objekte mit Sound-Komponente.
  updateLoops(scene) {
    if (this.ctx?.state !== 'running') return;
    const seen = new Set();
    for (const e of scene.entities) {
      const c = e.components.sound;
      if (!c || !e.active || !c.autoplay) continue;
      seen.add(e);
      const p = [e.world[12], e.world[13], e.world[14]];
      let l = this.loops.get(e);
      if (!l || l.file !== c.file) {
        l?.stop();
        l = this.startLoop(c, p);
        if (!l) continue;
        this.loops.set(e, l);
      }
      ['X', 'Y', 'Z'].forEach((a, i) => { l.panner[`position${a}`].value = p[i]; });
      l.gain.gain.value = l.level * c.volume;
      if (l.src.frequency) l.src.frequency.value = l.pitch * c.pitch; else l.src.playbackRate.value = c.pitch;
    }
    for (const [e, l] of this.loops) if (!seen.has(e)) { l.stop(); this.loops.delete(e); }
  }

  startLoop(c, position) {
    const ctx = this.ctx, s = LOOPS[c.file], buffer = s ? this.noise : this.files.get(c.file)?.buffer;
    if (!buffer && !s?.tone) return null; // noch nicht geladen
    const src = s?.tone ? ctx.createOscillator() : ctx.createBufferSource(), gain = ctx.createGain(), panner = new PannerNode(ctx, {
      panningModel: 'HRTF', distanceModel: 'linear', refDistance: 2, maxDistance: Math.max(3, c.range),
      positionX: position[0], positionY: position[1], positionZ: position[2],
    });
    if (s?.tone) src.type = s.tone; else { src.buffer = buffer; src.loop = s ? true : c.loop; }
    gain.gain.value = 0;
    let lfo = null;
    if (s) {
      const f = ctx.createBiquadFilter(), depth = ctx.createGain();
      f.type = s.type;
      f.frequency.value = s.frequency;
      lfo = ctx.createOscillator();
      lfo.frequency.value = s.rate;
      depth.gain.value = s.sweep;
      lfo.connect(depth).connect(f.frequency);
      lfo.start();
      src.connect(f).connect(gain);
    } else src.connect(gain);
    gain.connect(panner).connect(this.master);
    src.start();
    return { file: c.file, src, pitch: s?.pitch ?? 1, gain, panner, level: s?.gain ?? 1, stop() { src.stop(); lfo?.stop(); panner.disconnect(); } };
  }

  stopLoops() { for (const l of this.loops.values()) l.stop(); this.loops.clear(); }

  setVolume(v) { this.volume = v; if (this.master) this.master.gain.value = v; }

  setListener(p, f, u) {
    const l = this.ctx?.listener;
    if (!l) return;
    if (!l.positionX) { l.setPosition(...p); l.setOrientation(...f, ...u); return; }
    ['X', 'Y', 'Z'].forEach((a, i) => {
      l[`position${a}`].value = p[i];
      l[`forward${a}`].value = f[i];
      l[`up${a}`].value = u[i];
    });
  }

  play(name, { position = null, volume = 1, pitch = 1 } = {}) {
    const s = SOUNDS[name], ctx = this.ctx, file = this.files.get(name);
    if (!s && !file) throw new Error(`Unbekannter Sound: ${name}`);
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    if (t - (this.last[name] ?? -1) < 0.03) return;
    this.last[name] = t;
    if (file) {
      if (!file.buffer) return;
      const src = ctx.createBufferSource(), g = ctx.createGain();
      src.buffer = file.buffer;
      src.playbackRate.value = pitch;
      g.gain.value = volume;
      src.connect(g);
      if (position) g.connect(this.panner(position)).connect(this.master); else g.connect(this.master);
      src.start(t);
      return;
    }
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(s.gain * volume, t);
    gain.gain.exponentialRampToValueAtTime(1e-4, t + s.time);
    let src, param;
    if (s.noise) {
      src = ctx.createBufferSource();
      src.buffer = this.noise;
      const f = ctx.createBiquadFilter();
      param = f.frequency;
      src.connect(f).connect(gain);
    } else {
      src = ctx.createOscillator();
      src.type = s.wave;
      param = src.frequency;
      src.connect(gain);
    }
    param.setValueAtTime(s.from * pitch, t);
    param.exponentialRampToValueAtTime(s.to * pitch, t + s.time * 0.8);
    if (position) {
      gain.connect(this.panner(position)).connect(this.master);
    } else gain.connect(this.master);
    src.start(t);
    src.stop(t + s.time);
  }

  startMusic() {
    if (!this.ctx || this.music) return;
    const chords = [[0, 7, 12, 15], [-4, 3, 8, 12], [-7, 0, 5, 9], [-5, 2, 7, 11]];
    let step = 0, next = this.ctx.currentTime + 0.1;
    this.music = setInterval(() => {
      while (next < this.ctx.currentTime + 0.4) {
        const chord = chords[Math.floor(step / 16) % 4];
        this.note(chord[[0, 2, 1, 3][step % 4]] + (step % 8 > 3 ? 12 : 0), next, 0.35, 0.05, 'triangle');
        if (step % 16 === 0) for (const n of chord) this.note(n - 12, next, 3.4, 0.035, 'sawtooth');
        step++;
        next += 0.22;
      }
    }, 100);
  }

  note(semi, t, time, volume, wave) {
    const o = this.ctx.createOscillator(), g = this.ctx.createGain(), f = this.ctx.createBiquadFilter();
    o.type = wave;
    o.frequency.value = 220 * 2 ** (semi / 12);
    f.frequency.value = 1100;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(volume, t + Math.min(0.4, time * 0.2));
    g.gain.exponentialRampToValueAtTime(1e-4, t + time);
    o.connect(f).connect(g).connect(this.master);
    o.start(t);
    o.stop(t + time);
  }

  stopMusic() { clearInterval(this.music); this.music = null; }
}
