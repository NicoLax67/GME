// WebGL2-Renderer: Schattenkaskaden -> Prepass -> SSAO/Lichtstrahlen
// -> PBR-Hauptpass (HDR, MSAA) -> Gras -> Wasser -> Glas -> Bloom -> Tonemapping. Gleiche Meshes werden automatisch instanziert.
import { DEG, clamp, mat4, quat, v3 } from './math.js';
import { SHAPES, boundsOf } from './geometry.js';
import { PROGRAMS } from './shaders.js';
import { MAX_PARTICLES } from './particles.js';
import { NATURE } from './nature.js';
import { makeFigure } from './figure.js';
import { VEHICLES } from './vehicles.js';
import { jointMatrices, samplePose } from './animation.js';
import { GRASS_CELL, grassCell, terrainOf } from './terrain.js';
import { waterHeight } from './water.js';
import { COMPONENTS } from './scene.js';
import { BLOCKS, LAYER_NAMES, blockTextures } from './blocks.js';
import { itemModel } from './items.js';
import { VERTEX_BYTES, WATER_LEVEL, voxelOf } from './voxel.js';

const FLOATS = 28; // pro Instanz: mat4 + 3 * vec4
const CASCADES = [14, 45, 150];
const PATTERNS = { none: 0, grid: 1, checker: 2, brick: 3, terrain: 4, mirror: 5, mist: 6, plaster: 7, wood: 8, shingle: 9 };
export const PATTERN_NAMES = ['none', 'grid', 'checker', 'brick', 'plaster', 'wood', 'shingle', 'mirror', 'mist'];
// Grafikstufen: Auflösung, Schatten, Kantenglättung, Grasmenge, gespiegelte Bilder (Anteil der Auflösung, 0 = aus)
export const QUALITY = {
  niedrig: { scale: 0.7, shadowSize: 1024, msaa: 0, grass: 0.35, planar: 0, view: 5 },
  mittel: { scale: 1, shadowSize: 1024, msaa: 2, grass: 0.6, planar: 0.4, view: 7 },
  hoch: { scale: 1, shadowSize: 2048, msaa: 4, grass: 1, planar: 0.6, view: 10 },
  ultra: { scale: 1.25, shadowSize: 4096, msaa: 4, grass: 1.6, planar: 1, view: 14 },
};
export const MODEL_SHAPES = ['figure', ...Object.keys(NATURE), ...Object.keys(VEHICLES)];
const GROUND = { ...COMPONENTS.mesh, color: [1, 1, 1], roughness: 0.95, pattern: 'terrain' };
const GRASS_VERTS = 7;
const FAR = 1500, NEAR = 0.1;
const linear = (c) => c.map((v) => Math.max(0, v) ** 2.2); // Farbwähler liefert sRGB

const WHITE = [1, 1, 1];

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('Dein Browser unterstützt kein WebGL2.');
    if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('Die Grafikkarte unterstützt keine HDR-Texturen.');
    this.gl = gl;
    this.anisotropy = gl.getExtension('EXT_texture_filter_anisotropic');
    this.quality = { ...QUALITY.hoch };
    this.stats = { draws: 0, instances: 0, triangles: 0, culled: 0 };
    this.meshes = new Map();
    this.models = new Map();
    this.builtin = new Map(); // Figur und Natur
    this.terrains = new Map(); // Objekt-ID -> {terrain, chunks}
    this.grass = new Map();
    this.blockMeshes = new Map(); // Chunk -> Puffer auf der Grafikkarte
    this.programs = {};
    for (const [name, [vs, fs]] of Object.entries(PROGRAMS)) this.programs[name] = this.compile(name, vs, fs);
    for (const [name, make] of Object.entries(SHAPES)) this.meshes.set(name, this.createMesh(make()));
    this.instanceBuffer = gl.createBuffer();
    this.instanceData = new Float32Array(FLOATS * 1024);
    this.emptyVao = gl.createVertexArray();
    this.createParticleBuffers();
    this.buildModel(this.builtin, 'figure', makeFigure());
    for (const [name, make] of Object.entries({ ...NATURE, ...VEHICLES })) this.buildModel(this.builtin, name, make());
    this.waterMesh = this.createWaterGrid();
    this.jointRows = 0;
    this.uploadJoints(null);
    this.white = this.createTexture(gl.RGBA8, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
    this.createShadowMap();
    this.width = 0;
    this.prevViewProj = null;
  }

  // ---------- Ressourcen ----------

  compile(name, vs, fs) {
    const gl = this.gl, program = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`Shader ${name}: ${gl.getShaderInfoLog(s)}`);
      gl.attachShader(program, s);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`Shader ${name}: ${gl.getProgramInfoLog(program)}`);
    const uniforms = {};
    let unit = 0;
    gl.useProgram(program);
    for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
      const info = gl.getActiveUniform(program, i);
      const loc = gl.getUniformLocation(program, info.name);
      const key = info.name.replace('[0]', '');
      const set = {
        [gl.FLOAT]: (v) => gl.uniform1f(loc, v),
        [gl.FLOAT_VEC2]: (v) => gl.uniform2fv(loc, v),
        [gl.FLOAT_VEC3]: (v) => gl.uniform3fv(loc, v),
        [gl.FLOAT_VEC4]: (v) => gl.uniform4fv(loc, v),
        [gl.FLOAT_MAT4]: (v) => gl.uniformMatrix4fv(loc, false, v),
        [gl.INT]: (v) => gl.uniform1i(loc, v),
        [gl.BOOL]: (v) => gl.uniform1i(loc, v ? 1 : 0),
      }[info.type];
      if (set) { uniforms[key] = set; continue; }
      const u = unit++, target = info.type === gl.SAMPLER_2D ? gl.TEXTURE_2D : gl.TEXTURE_2D_ARRAY;
      gl.uniform1i(loc, u);
      uniforms[key] = (tex) => { gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(target, tex); };
    }
    return { program, uniforms };
  }

  setQuality(name) {
    this.quality = { ...(QUALITY[name] ?? QUALITY.hoch) };
    this.createShadowMap();
    this.width = 0; // Bildpuffer beim nächsten Bild neu anlegen
  }

  use(name, ...values) {
    const p = this.programs[name];
    this.gl.useProgram(p.program);
    for (const set of values) for (const k in set) p.uniforms[k]?.(set[k]);
    return p;
  }

  createMesh({ positions, normals, uvs, indices, joints, weights }) {
    const gl = this.gl, count = positions.length / 3;
    const data = new Float32Array(count * 8);
    for (let i = 0; i < count; i++) {
      data.set([positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2],
        normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2],
        uvs?.[i * 2] ?? 0, uvs?.[i * 2 + 1] ?? 0], i * 8);
    }
    const vao = gl.createVertexArray(), buffers = [gl.createBuffer(), gl.createBuffer()];
    gl.bindVertexArray(vao);
    if (joints) {
      [[10, joints], [11, weights]].forEach(([loc, values]) => {
        const b = gl.createBuffer();
        buffers.push(b);
        gl.bindBuffer(gl.ARRAY_BUFFER, b);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(values), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, 0, 0);
      });
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, buffers[0]);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    [[0, 3, 0], [1, 3, 12], [2, 2, 24]].forEach(([loc, size, off]) => {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 32, off);
    });
    for (let loc = 3; loc < 10; loc++) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribDivisor(loc, 1);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffers[1]);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(indices), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, buffers, count: indices.length, ...boundsOf(positions) };
  }

  deleteMesh(m) {
    this.gl.deleteVertexArray(m.vao);
    m.buffers.forEach((b) => this.gl.deleteBuffer(b));
  }

  createWaterGrid(n = 180) {
    const positions = [], normals = [], indices = [], w = n + 1;
    for (let j = 0; j <= n; j++) {
      for (let i = 0; i <= n; i++) {
        positions.push((i / n) * 2 - 1, 0, (j / n) * 2 - 1);
        normals.push(0, 1, 0);
        const a = j * w + i;
        if (i < n && j < n) indices.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
      }
    }
    return this.createMesh({ positions, normals, indices });
  }

  // Gelenkmatrizen als Fließkommatextur, vier Pixel je Matrix.
  uploadJoints(animation) {
    const gl = this.gl, rows = Math.max(4, Math.ceil(((animation?.count ?? 0) * 4) / 1024));
    if (rows > this.jointRows) {
      if (this.jointTexture) gl.deleteTexture(this.jointTexture);
      this.jointRows = rows;
      this.jointTexture = this.createTexture(gl.RGBA32F, 1024, rows, gl.RGBA, gl.FLOAT, null, gl.NEAREST);
    }
    if (!animation?.count) return;
    const used = Math.ceil((animation.count * 4) / 1024), size = used * 4096;
    if (animation.data.length < size) {
      const bigger = new Float32Array(size);
      bigger.set(animation.data);
      animation.data = bigger;
    }
    gl.bindTexture(gl.TEXTURE_2D, this.jointTexture);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 1024, used, gl.RGBA, gl.FLOAT, animation.data, 0);
  }

  // Primitive aus gltf.js hochladen; danach über mesh.shape = "model:<name>" nutzbar.
  async addModel(name, primitives) {
    for (const p of primitives) if (p.image) p.bitmap = await createImageBitmap(new Blob([p.image.bytes], { type: p.image.mime }));
    this.buildModel(this.models, name, primitives);
  }

  buildModel(target, name, primitives) {
    const gl = this.gl, parts = [], skeleton = primitives.skeleton ?? null;
    const rest = skeleton && jointMatrices(skeleton, samplePose(skeleton, null, 0));
    for (const p of primitives) {
      let texture = null;
      if (p.bitmap) {
        const bmp = p.bitmap;
        texture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        if (this.anisotropy) gl.texParameterf(gl.TEXTURE_2D, this.anisotropy.TEXTURE_MAX_ANISOTROPY_EXT, 8);
      }
      const mesh = this.createMesh(p);
      if (rest) Object.assign(mesh, this.posedBounds(p, rest));
      parts.push({ mesh, texture, material: p });
    }
    const bounds = {
      min: [0, 1, 2].map((k) => Math.min(...parts.map((p) => p.mesh.min[k]))),
      max: [0, 1, 2].map((k) => Math.max(...parts.map((p) => p.mesh.max[k]))),
    };
    target.set(name, { parts, skeleton, ...bounds });
  }

  // Größe in Ruhehaltung; der Radius bekommt Reserve für ausgestreckte Bewegungen.
  posedBounds(p, matrices) {
    const points = [];
    for (let i = 0; i < p.positions.length / 3; i++) {
      const src = [p.positions[i * 3], p.positions[i * 3 + 1], p.positions[i * 3 + 2]];
      let sum = [0, 0, 0];
      for (let k = 0; k < 4; k++) {
        const w = p.weights[i * 4 + k], o = p.joints[i * 4 + k] * 16;
        if (w) sum = v3.addScaled(sum, mat4.point(matrices.subarray(o, o + 16), src), w);
      }
      points.push(...sum);
    }
    const b = boundsOf(points);
    return { ...b, radius: b.radius * 1.6 + 0.2 };
  }

  // "block:<Nummer>" ist ein einzelner Block als Modell, z. B. in der Hand.
  blockModel(shape) {
    if (this.builtin.has(shape)) return this.builtin.get(shape);
    const b = BLOCKS[Number(shape.slice(6))], S = 64, parts = [];
    if (!b?.kind || b.kind === 4) return null;
    const make = (layer, faces) => {
      const t = blockTextures(S, [LAYER_NAMES[layer]]), p = { positions: [], normals: [], uvs: [], indices: [], color: [1, 1, 1], metallic: 0, roughness: 0.8, emissive: [0, 0, 0] };
      p.bitmap = new ImageData(new Uint8ClampedArray(t.color.buffer), S, S);
      for (const [n, corners] of faces) {
        const o = p.positions.length / 3;
        corners.forEach((c, i) => { p.positions.push(...c); p.normals.push(...n); p.uvs.push(i === 1 || i === 2 ? 1 : 0, i > 1 ? 1 : 0); });
        p.indices.push(o, o + 1, o + 2, o, o + 2, o + 3);
      }
      parts.push(p);
    };
    const h = 0.5, side = ([x, z]) => { const r = [z, -x]; return [[x, 0, z], [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [x * h + r[0] * u * h, v * h, z * h + r[1] * u * h])]; };
    if (b.kind === 3) make(b.layers[0], [[0, 1], [0, -1], [1, 0], [-1, 0]].map(side).map(([n, c]) => [n, c.map(([x, y, z]) => (n[0] ? [0, y, z] : [x, y, 0]))]));
    else {
      make(b.layers[1], [[1, 0], [-1, 0], [0, 1], [0, -1]].map(side));
      make(b.layers[0], [[[0, 1, 0], [[-h, h, h], [h, h, h], [h, h, -h], [-h, h, -h]]]]);
      make(b.layers[2], [[[0, -1, 0], [[-h, -h, -h], [h, -h, -h], [h, -h, h], [-h, -h, h]]]]);
    }
    this.buildModel(this.builtin, shape, parts);
    return this.builtin.get(shape);
  }

  // "item:<Nummer>" ist ein Pixelbild mit Dicke, siehe items.js.
  itemShape(shape) {
    if (!this.builtin.has(shape)) {
      const m = itemModel(Number(shape.slice(5)));
      if (!m) return null;
      m.part.bitmap = new ImageData(m.data, m.size, m.size);
      this.buildModel(this.builtin, shape, [m.part]);
    }
    return this.builtin.get(shape);
  }

  model(shape) { return shape.startsWith('item:') ? this.itemShape(shape) : shape.startsWith('block:') ? this.blockModel(shape) : shape.startsWith('model:') ? this.models.get(shape.slice(6)) : this.builtin.get(shape); }
  bounds(shape) { return this.meshes.get(shape) ?? this.model(shape); }

  createTexture(internal, w, h, format, type, data = null, filter = this.gl.LINEAR) {
    const gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return t;
  }

  createShadowMap() {
    const gl = this.gl, size = this.quality.shadowSize;
    if (this.shadow) {
      gl.deleteTexture(this.shadow.texture);
      this.shadow.fbos.forEach((f) => gl.deleteFramebuffer(f));
    }
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.DEPTH_COMPONENT24, size, size, 3);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]]) {
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, v);
    }
    const fbos = CASCADES.map((_, i) => {
      const f = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, texture, 0, i);
      gl.drawBuffers([gl.NONE]);
      return f;
    });
    this.shadow = { texture, fbos, size };
  }

  target(w, h, { filter, depth = false } = {}) {
    const gl = this.gl;
    const texture = this.createTexture(gl.RGBA16F, w, h, gl.RGBA, gl.HALF_FLOAT, null, filter);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    const buffers = [];
    if (depth) buffers.push(this.renderbuffer(gl.DEPTH_ATTACHMENT, gl.DEPTH_COMPONENT24, w, h, 0));
    return { fbo, texture, w, h, buffers };
  }

  renderbuffer(attachment, format, w, h, samples) {
    const gl = this.gl, rb = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, attachment, gl.RENDERBUFFER, rb);
    return rb;
  }

  resize() {
    const gl = this.gl, dpr = Math.min(window.devicePixelRatio || 1, 2) * this.quality.scale;
    const w = Math.max(2, Math.round(this.canvas.clientWidth * dpr));
    const h = Math.max(2, Math.round(this.canvas.clientHeight * dpr));
    if (w === this.width && h === this.height && this.msaa === this.quality.msaa) return;
    for (const t of this.targets ?? []) {
      gl.deleteFramebuffer(t.fbo);
      if (t.texture) gl.deleteTexture(t.texture);
      t.buffers.forEach((b) => gl.deleteRenderbuffer(b));
    }
    Object.assign(this, { width: w, height: h, msaa: this.quality.msaa, prevViewProj: null });
    this.canvas.width = w;
    this.canvas.height = h;
    const hw = Math.max(1, w >> 1), hh = Math.max(1, h >> 1);
    this.gbuffer = this.target(w, h, { filter: gl.NEAREST, depth: true });
    this.ao = this.target(hw, hh);
    this.aoBlur = this.target(hw, hh);
    this.volume = this.target(hw, hh);
    this.color = this.target(w, h);
    const samples = Math.min(this.msaa, Math.max(0, ...gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES)));
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    this.hdr = { fbo, w, h, texture: null, buffers: [
      this.renderbuffer(gl.COLOR_ATTACHMENT0, gl.RGBA16F, w, h, samples),
      this.renderbuffer(gl.DEPTH_ATTACHMENT, gl.DEPTH_COMPONENT24, w, h, samples),
    ] };
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('HDR-Framebuffer unvollständig');
    this.bloom = [];
    for (let i = 0, bw = hw, bh = hh; i < 6 && bw > 4 && bh > 4; i++, bw >>= 1, bh >>= 1) this.bloom.push(this.target(bw, bh));
    if (!this.bloom.length) this.bloom.push(this.target(hw, hh));
    const pk = this.quality.planar || 0.1;
    this.planar = this.target(Math.max(2, Math.round(w * pk)), Math.max(2, Math.round(h * pk)), { depth: true });
    this.mirror = this.target(Math.max(2, Math.round(w * pk)), Math.max(2, Math.round(h * pk)), { depth: true });
    this.targets = [this.planar, this.mirror, this.gbuffer, this.ao, this.aoBlur, this.volume, this.color, this.hdr, ...this.bloom];
  }

  createParticleBuffers() {
    const gl = this.gl;
    this.particleVao = gl.createVertexArray();
    this.particleBuffer = gl.createBuffer();
    gl.bindVertexArray(this.particleVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.particleBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, MAX_PARTICLES * 32, gl.DYNAMIC_DRAW);
    for (const loc of [0, 1]) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, 32, loc * 16);
      gl.vertexAttribDivisor(loc, 1);
    }
    gl.bindVertexArray(null);
  }

  // ---------- Blockwelt ----------

  createBlockTextures() {
    const gl = this.gl, t = blockTextures(128);
    [this.blockColor, this.blockInfo] = [[gl.SRGB8_ALPHA8, t.color], [gl.RGBA8, t.info]].map(([format, data]) => {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 8, format, t.size, t.size, t.layers);
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, 0, t.size, t.size, t.layers, gl.RGBA, gl.UNSIGNED_BYTE, data);
      gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, v);
      if (this.anisotropy) gl.texParameterf(gl.TEXTURE_2D_ARRAY, this.anisotropy.TEXTURE_MAX_ANISOTROPY_EXT, 8);
      return tex;
    });
    this.quadIndex = gl.createBuffer();
    this.quadCount = 0;
  }

  // Gemeinsamer Index für alle Vierecke; wächst bei Bedarf.
  growQuads(n) {
    if (n <= this.quadCount) return;
    const gl = this.gl, data = new Uint32Array((this.quadCount = Math.max(16384, n * 2)) * 6);
    for (let i = 0; i < this.quadCount; i++) data.set([0, 1, 2, 0, 2, 3].map((k) => k + i * 4), i * 6);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.quadIndex);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data, gl.STATIC_DRAW);
  }

  blockMesh(bytes) {
    if (!bytes.length) return null;
    const gl = this.gl, vao = gl.createVertexArray(), buffer = gl.createBuffer(), quads = bytes.length / (4 * VERTEX_BYTES);
    this.growQuads(quads);
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.quadIndex);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, bytes, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribIPointer(0, 4, gl.UNSIGNED_SHORT, VERTEX_BYTES, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribIPointer(1, 4, gl.UNSIGNED_BYTE, VERTEX_BYTES, 8);
    gl.bindVertexArray(null);
    return { vao, buffer, quads };
  }

  dropBlocks(key) {
    const m = this.blockMeshes.get(key);
    for (const part of [m?.solid, m?.water]) if (part) { this.gl.deleteVertexArray(part.vao); this.gl.deleteBuffer(part.buffer); }
    this.blockMeshes.delete(key);
  }

  // Lädt neue Netze hoch, einige je Bild.
  updateBlocks(c, view) {
    if (!this.blockColor) this.createBlockTextures();
    const world = voxelOf(c);
    if (this.blockWorld !== world) { for (const key of [...this.blockMeshes.keys()]) this.dropBlocks(key); this.blockWorld = world; world.fresh = [...world.chunks.keys()]; }
    world.stream(view.position, this.quality.view);
    for (const key of world.fresh.splice(0, 12)) {
      const old = this.blockMeshes.get(key), data = world.chunks.get(key);
      if (data && !data.solid) continue; // zweimal gemeldet, liegt schon auf der Grafikkarte
      this.dropBlocks(key);
      if (!data) continue;
      this.blockMeshes.set(key, { x: data.cx * 16, z: data.cz * 16, low: data.low, high: data.high, solid: this.blockMesh(data.solid), water: this.blockMesh(data.water), born: old?.born ?? this.frameId });
      data.solid = data.water = null; // liegt jetzt auf der Grafikkarte
    }
    this.updateStreams(world);
    return world;
  }

  // Fallendes Wasser: Bänder von beiden Seiten im Format der Blocknetze, jedes Bild neu.
  updateStreams(world) {
    for (const key of [...this.blockMeshes.keys()]) if (key[0] === '~') this.dropBlocks(key);
    const groups = new Map();
    for (const s of world.flow.streams().slice(0, 600)) {
      const cx = Math.floor(s.points[0][0] / 16), cz = Math.floor(s.points[0][2] / 16), key = `~${cx},${cz}`;
      if (!groups.has(key)) groups.set(key, { cx, cz, list: [] });
      groups.get(key).list.push(s);
    }
    for (const [key, { cx, cz, list }] of groups) {
      const count = list.reduce((n, s) => n + s.points.length - 1, 0), bytes = new Uint8Array(count * 2 * 4 * VERTEX_BYTES), u16 = new Uint16Array(bytes.buffer), ox = cx * 16 - 1, oz = cz * 16 - 1;
      if (!count) continue;
      let n = 0, low = 1e9, high = 0;
      for (const { axis, strength, open, points } of list) {
        high = Math.max(high, points[0][1]); low = Math.min(low, points.at(-1)[1]);
        for (let i = 1; i < points.length; i++) {
          const a = points[i - 1], b = points[i];
          for (const [face, order] of [[axis ? 1 : 4, [[b, 0], [b, 1], [a, 1], [a, 0]]], [axis ? 0 : 5, [[b, 1], [b, 0], [a, 0], [a, 1]]]]) {
            for (const [p, right] of order) {
              const o = n * VERTEX_BYTES, s = right ? p[4] : -p[3];
              u16[o / 2] = Math.max(0, Math.round((p[0] + (axis ? 0 : s) - ox) * 16));
              u16[o / 2 + 1] = Math.max(0, Math.round(p[1] * 16));
              u16[o / 2 + 2] = Math.max(0, Math.round((p[2] + (axis ? s : 0) - oz) * 16));
              u16[o / 2 + 3] = face | (right << 3); // Ecke 0 oder 1: links oder rechts im Band
              bytes[o + 8] = open; bytes[o + 9] = 255; bytes[o + 10] = strength * 255; bytes[o + 11] = 128 + Math.min(127, Math.round(p[5] * 32));
              n++;
            }
          }
        }
      }
      this.blockMeshes.set(key, { x: ox, z: oz, low, high, solid: null, water: this.blockMesh(bytes), born: 0 });
    }
  }

  drawBlocks(name, part, planes, ...values) {
    const gl = this.gl, p = this.use(name, ...values, { uBlocks: this.blockColor, uBlockInfo: this.blockInfo });
    gl.enable(gl.CULL_FACE);
    for (const m of this.blockMeshes.values()) {
      const mesh = m[part];
      if (!mesh) continue;
      const a = [m.x, m.low, m.z], b = [m.x + 16, m.high + 0.2, m.z + 16];
      if (planes.some((q) => q[0] * (q[0] > 0 ? b : a)[0] + q[1] * (q[1] > 0 ? b : a)[1] + q[2] * (q[2] > 0 ? b : a)[2] + q[3] < 0)) continue;
      p.uniforms.uChunk([m.x, 0, m.z]);
      gl.bindVertexArray(mesh.vao);
      gl.drawElements(gl.TRIANGLES, mesh.quads * 6, gl.UNSIGNED_INT, 0);
      this.stats.draws++;
      this.stats.triangles += mesh.quads * 2;
    }
  }

  // ---------- Bild ----------

  view(camera) {
    const aspect = this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight);
    const t = Math.tan((camera.fov * DEG) / 2);
    const invView = mat4.compose(mat4.create(), camera.position, camera.rotation, [1, 1, 1]);
    const view = mat4.invert(invView), proj = mat4.perspective(camera.fov * DEG, aspect, NEAR, FAR);
    return { ...camera, invView, view, proj, viewProj: mat4.mul(proj, view), projInfo: [t * aspect, t, 0, 0] };
  }

  // Netz des Geländes; wird nur nach Änderungen neu hochgeladen.
  terrainChunks(e) {
    const terrain = terrainOf(e.components.terrain);
    let t = this.terrains.get(e.id);
    if (t?.terrain !== terrain) {
      t?.chunks.forEach((m) => this.deleteMesh(m));
      const chunks = terrain.chunks().map((g) => {
        const m = this.createMesh(g), center = v3.lerp(m.min, m.max, 0.5);
        return { ...m, center, radius: v3.dist(m.min, m.max) / 2 };
      });
      t?.rivers.forEach((r) => this.deleteMesh(r.mesh));
      const rivers = terrain.rivers.filter((r) => r.samples.length > 1).map((r) => ({ river: r, mesh: this.createMesh(r.mesh()) }));
      this.terrains.set(e.id, t = { terrain, chunks, rivers });
      this.clearGrass();
    }
    t.frame = this.frameId;
    return t.chunks;
  }

  clearGrass() {
    for (const c of this.grass.values()) if (c) { this.gl.deleteVertexArray(c.vao); this.gl.deleteBuffer(c.buffer); }
    this.grass.clear();
  }

  collect(scene, animation) {
    const batches = new Map(), lights = [], glass = [], waters = [], world = this.blocksOn && this.blockWorld;
    let ground = null;
    const add = (mesh, texture, doubleSided, e, c, mat) => {
      const w = e.world, clear = c.opacity < 1;
      let b = clear ? null : batches.get(mesh);
      if (!b) {
        b = { mesh, texture, doubleSided, items: [] };
        if (clear) glass.push(b); else batches.set(mesh, b);
      }
      const s = Math.sqrt(Math.max(w[0] ** 2 + w[1] ** 2 + w[2] ** 2, w[4] ** 2 + w[5] ** 2 + w[6] ** 2, w[8] ** 2 + w[9] ** 2 + w[10] ** 2));
      const p = mesh.center ? mat4.point(w, mesh.center) : [w[12], w[13], w[14]];
      let dim = 1;
      if (world) { const [sky, lamp] = world.lightAt(p); dim = Math.max(0.06, (sky / 15) ** 2, (lamp / 15) ** 2 * 0.9); } // in Höhlen dunkler
      b.items.push({ w, p, r: mesh.radius * s, c, mat, dim, joint: mesh.buffers.length > 2 ? (animation?.offsets.get(e) ?? -1) + 1 : 0 });
    };
    for (const e of scene.entities) {
      if (!e.active) continue;
      const c = e.components.mesh, t = e.components.terrain;
      if (c) {
        const mesh = this.meshes.get(c.shape);
        if (mesh) add(mesh, null, false, e, c, null);
        else for (const p of this.model(c.shape)?.parts ?? []) add(p.mesh, p.texture, true, e, c, p.material);
      }
      if (t) {
        const at = { world: mat4.compose(mat4.create(), e.position, [0, 0, 0, 1], [1, 1, 1]) };
        for (const m of this.terrainChunks(e)) add(m, null, false, at, GROUND, null);
        ground ??= { e, c: t, terrain: this.terrains.get(e.id).terrain };
      }
      if (e.components.voxel) continue;
      if (e.components.water) waters.push({ e, c: e.components.water });
      const l = e.components.light;
      if (l) lights.push({ p: [e.world[12], e.world[13], e.world[14]], l });
    }
    for (const [id, t] of this.terrains) {
      if (t.frame === this.frameId) continue;
      t.chunks.forEach((m) => this.deleteMesh(m));
      t.rivers.forEach((r) => this.deleteMesh(r.mesh));
      this.terrains.delete(id);
      this.clearGrass();
    }
    return { batches: [...batches.values()], lights, glass, waters, ground };
  }

  // Sichtbare Instanzen in einen Puffer schreiben und je Mesh einmal zeichnen.
  drawBatches(batches, planes, shadowPass, program, mirrored = false) {
    const gl = this.gl, runs = [];
    let n = 0;
    for (const b of batches) {
      const start = n;
      for (const { w, p: at, r, c, mat, joint, dim } of b.items) {
        if ((shadowPass && !c.castShadow) || (c.hidden && !shadowPass && !mirrored) || (mirrored && c === this.activeMirror)) continue;
        let visible = true;
        for (const p of planes) {
          if (p[0] * at[0] + p[1] * at[1] + p[2] * at[2] + p[3] < -r) { visible = false; break; }
        }
        if (!visible) { if (!shadowPass) this.stats.culled++; continue; }
        if ((n + 1) * FLOATS > this.instanceData.length) {
          const bigger = new Float32Array(this.instanceData.length * 2);
          bigger.set(this.instanceData);
          this.instanceData = bigger;
        }
        const d = this.instanceData, o = n * FLOATS;
        d.set(w, o);
        d[o + 26] = mat?.sway ?? 0;
        d[o + 27] = joint;
        if (!shadowPass) {
          const k = c.emissiveStrength, glow = k > 0 ? linear(c.emissive) : c.emissive;
          const tint = mat?.fixed ? WHITE : c.color; // Haut und Haare der Figur bleiben, nur Kleidung färbt sich
          d[o + 16] = tint[0] * (mat?.color[0] ?? 1) * dim ** 0.45;
          d[o + 17] = tint[1] * (mat?.color[1] ?? 1) * dim ** 0.45;
          d[o + 18] = tint[2] * (mat?.color[2] ?? 1) * dim ** 0.45;
          d[o + 19] = c.pattern === 'mirror' ? 1 : mat ? mat.metallic : c.metallic;
          d[o + 20] = glow[0] * k + (mat?.emissive[0] ?? 0);
          d[o + 21] = glow[1] * k + (mat?.emissive[1] ?? 0);
          d[o + 22] = glow[2] * k + (mat?.emissive[2] ?? 0);
          d[o + 23] = c.pattern === 'mirror' ? 0.05 : mat ? mat.roughness : c.roughness;
          d[o + 24] = c.pattern === 'mirror' ? (c === this.activeMirror ? 5 : 0) : PATTERNS[c.pattern] ?? 0;
          d[o + 25] = b.texture ? 1 : 0;
        }
        n++;
      }
      if (n > start) runs.push([b, start, n - start]);
    }
    if (!n) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.instanceData.subarray(0, n * FLOATS), gl.STREAM_DRAW);
    for (const [b, start, count] of runs) {
      gl.bindVertexArray(b.mesh.vao);
      for (let i = 0; i < 7; i++) gl.vertexAttribPointer(3 + i, 4, gl.FLOAT, false, FLOATS * 4, (start * FLOATS + i * 4) * 4);
      if (b.doubleSided) gl.disable(gl.CULL_FACE); else gl.enable(gl.CULL_FACE);
      program.uniforms.uAlbedo?.(b.texture ?? this.white);
      gl.drawElementsInstanced(gl.TRIANGLES, b.mesh.count, gl.UNSIGNED_INT, 0, count);
      this.stats.draws++;
      this.stats.triangles += (b.mesh.count / 3) * count;
      if (!shadowPass) this.stats.instances = Math.max(this.stats.instances, n);
    }
  }

  cascades(view, sunDir) {
    const [tx, ty] = view.projInfo, size = this.shadow.size;
    const rot = quat.look(v3.scale(sunDir, -1));
    const right = quat.rotate(rot, [1, 0, 0]), up = quat.rotate(rot, [0, 1, 0]);
    const forward = quat.rotate(view.rotation, [0, 0, -1]);
    let near = NEAR;
    return CASCADES.map((far) => {
      // Umkugel des Frustum-Abschnitts: Größe bleibt beim Drehen konstant.
      const k = tx * tx + ty * ty;
      const mid = Math.min(far, ((near + far) / 2) * (1 + k));
      const radius = Math.ceil(Math.hypot(far - mid, far * Math.sqrt(k)) * 8) / 8;
      const texel = (radius * 2) / size;
      let c = v3.addScaled(view.position, forward, mid);
      const snap = (axis) => { const d = v3.dot(c, axis); c = v3.addScaled(c, axis, Math.round(d / texel) * texel - d); };
      snap(right);
      snap(up);
      const eye = v3.addScaled(c, sunDir, radius + 120);
      const lightView = mat4.invert(mat4.compose(mat4.create(), eye, rot, [1, 1, 1]));
      near = far;
      return { matrix: mat4.mul(mat4.ortho(-radius, radius, -radius, radius, 0, radius * 2 + 120), lightView), texel };
    });
  }

  drawGrass(ground, view, planes, scene, common) {
    const gl = this.gl, g = ground?.e.components.grass;
    if (!g) return;
    const { e, terrain } = ground, key = `${JSON.stringify(g)}|${common.uWater[0]}`;
    if (key !== this.grassKey) { this.clearGrass(); this.grassKey = key; }
    const S = GRASS_CELL, max = clamp(g.distance, 5, 200), cam = v3.sub(view.position, e.position);
    const push = new Float32Array(32);
    let k = 0;
    for (const o of scene.entities) {
      if (k === 8) break;
      if (o.active && (o.components.animation || o.components.body?.type === 'dynamic')) {
        const foot = o.world[13] - Math.hypot(o.world[4], o.world[5], o.world[6]) / 2;
        if (Math.hypot(o.world[12] - view.position[0], o.world[14] - view.position[2]) < 25) push.set([o.world[12], foot, o.world[14], 0.75], k++ * 4);
      }
    }
    this.use('grass', common, {
      uOffset: e.position, uGrassTip: linear(g.tip), uGrassDistance: max, uPush: push,
    });
    gl.disable(gl.CULL_FACE);
    let budget = 12; // neue Kacheln pro Bild, verhindert Ruckler beim Laufen
    const cx = Math.floor(cam[0] / S), cz = Math.floor(cam[2] / S), range = Math.ceil(max / S), cells = [];
    for (let j = -range; j <= range; j++) {
      for (let i = -range; i <= range; i++) {
        const x = (cx + i + 0.5) * S, z = (cz + j + 0.5) * S, d = Math.hypot(x - cam[0], z - cam[2]);
        if (d < max + S && terrain.inside(clamp(x, -terrain.half, terrain.half), z)) cells.push([d, cx + i, cz + j, x, z]);
      }
    }
    cells.sort((a, b) => a[0] - b[0]);
    for (const [d, i, j, x, z] of cells) {
      const c = v3.add(e.position, [x, terrain.height(x, z), z]);
      if (planes.some((p) => p[0] * c[0] + p[1] * c[1] + p[2] * c[2] + p[3] < -S * 1.3)) continue;
      const id = `${i},${j}`;
      let cell = this.grass.get(id);
      if (cell === undefined) {
        if (budget-- <= 0) continue;
        const data = grassCell(terrain, { ...g, density: g.density * Math.max(1, this.quality.grass) }, i, j, common.uWater[0] - e.position[1]);
        cell = null;
        if (data.length) {
          cell = { vao: gl.createVertexArray(), buffer: gl.createBuffer(), count: data.length / 8 };
          gl.bindVertexArray(cell.vao);
          gl.bindBuffer(gl.ARRAY_BUFFER, cell.buffer);
          gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
          for (const loc of [0, 1]) {
            gl.enableVertexAttribArray(loc);
            gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, 32, loc * 16);
            gl.vertexAttribDivisor(loc, 1);
          }
        }
        this.grass.set(id, cell);
      }
      if (!cell) continue;
      const count = Math.ceil(cell.count * Math.min(1, this.quality.grass) * clamp(1.15 - 1.5 * (d / max), 0.12, 1)); // in der Ferne weniger, dafür breitere Halme
      gl.bindVertexArray(cell.vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, GRASS_VERTS, count);
      this.stats.draws++;
      this.stats.triangles += count * 5;
      this.stats.blades += count;
    }
    if (this.grass.size > cells.length * 3 + 200) this.clearGrass();
  }

  // Zeichnet die Szene an einer Ebene gespiegelt in eine Textur: exakte Spiegelbilder,
  // auch von Dingen, die im normalen Bild nicht zu sehen sind.
  renderPlanar(target, plane, view, batches, common, lamps, env) {
    const gl = this.gl, [a, b, c, d] = plane;
    const flip = Float32Array.from([1 - 2 * a * a, -2 * a * b, -2 * a * c, 0, -2 * a * b, 1 - 2 * b * b, -2 * b * c, 0,
      -2 * a * c, -2 * b * c, 1 - 2 * c * c, 0, -2 * a * d, -2 * b * d, -2 * c * d, 1]);
    const viewProj = mat4.mul(view.viewProj, flip);
    const mirrored = { ...common, uViewProj: viewProj, uView: mat4.mul(view.view, flip), uInvView: mat4.mul(flip, view.invView), uCamera: mat4.point(flip, view.position) };
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.viewport(0, 0, target.w, target.h);
    gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 1]);
    gl.clearBufferfv(gl.DEPTH, 0, [1]);
    gl.frontFace(gl.CW); // Spiegeln dreht den Umlaufsinn um
    this.drawBatches(batches, mat4.frustum(viewProj), false, this.use('main', mirrored, lamps, {
      uUseAo: false, uUseSsr: false, uOpacity: 1, uClip: plane, uViewport: [target.w, target.h], uPlanar: this.white,
    }), true);
    if (this.blocksOn) this.drawBlocks('block', 'solid', mat4.frustum(viewProj), mirrored, lamps, { uUseAo: false, uUseSsr: false, uOpacity: 1, uClip: plane, uViewport: [target.w, target.h], uPlanar: this.white, uAlbedo: this.white });
    gl.frontFace(gl.CCW);
    gl.disable(gl.CULL_FACE);
    this.use('sky', mirrored, { uStars: env.stars, uClouds: env.clouds });
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // Nächster sichtbarer Spiegel und seine zur Kamera zeigende Ebene.
  findMirror(scene, view, planes) {
    let best = null, bd = 60;
    for (const e of scene.entities) {
      const c = e.components.mesh;
      if (!e.active || c?.pattern !== 'mirror') continue;
      const w = e.world, p = [w[12], w[13], w[14]], d = v3.dist(p, view.position);
      const axes = [0, 1, 2].map((i) => [w[i * 4], w[i * 4 + 1], w[i * 4 + 2]]), thin = axes.reduce((m, x) => (v3.len(x) < v3.len(m) ? x : m));
      if (d > bd || planes.some((q) => q[0] * p[0] + q[1] * p[1] + q[2] * p[2] + q[3] < -Math.max(...axes.map(v3.len)))) continue;
      let n = v3.norm(thin);
      if (v3.dot(n, v3.sub(view.position, p)) < 0) n = v3.scale(n, -1);
      const face = v3.addScaled(p, n, v3.len(thin) / 2 + 0.002);
      if (v3.dot(n, v3.sub(view.position, face)) <= 0) continue;
      bd = d;
      best = { c, plane: [...n, -v3.dot(n, face)] };
    }
    return best;
  }

  drawRivers(ground, sea, view, common) {
    const gl = this.gl, e = ground?.e, look = sea?.c ?? COMPONENTS.water;
    for (const { river, mesh } of (e && this.terrains.get(e.id)?.rivers) ?? []) {
      this.use('river', common, {
        uOffset: e.position, uSpeed: river.speed, uWaves: 0, uWaterColor: linear(look.color), uClarity: Math.max(0.2, look.clarity) * 0.55, uFoam: 1,
        uUsePlanar: 0, uPlanar: this.white, uHistory: this.color.texture, uPrevViewProj: view.viewProj,
      });
      gl.bindVertexArray(mesh.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceBuffer);
      for (let loc = 3; loc < 10; loc++) gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, 0, 0);
      gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_INT, 0);
      this.stats.draws++;
      this.stats.triangles += mesh.count / 3;
    }
  }

  drawWeather(env, common) {
    const gl = this.gl;
    for (const [amount, snow, max] of [[env.rain, false, 9000], [env.snow, true, 7000]]) {
      if (!(amount > 0)) continue;
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      this.use('weather', common, { uIsSnow: snow });
      gl.bindVertexArray(this.emptyVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, Math.round(max * Math.min(1, amount)));
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      this.stats.draws++;
    }
  }

  drawWater(waters, view, common, planarSea) {
    const gl = this.gl;
    gl.disable(gl.CULL_FACE);
    for (const { e, c } of waters) {
      this.use('water', common, {
        uSnap: view.position.map((v) => Math.round(v / 2) * 2), uWaterRect: [e.position[0], e.position[2], c.size / 2, e.position[1]],
        uWaves: c.waves, uWaterColor: linear(c.color), uClarity: Math.max(0.2, c.clarity), uFoam: c.foam,
        uHistory: this.color.texture, uPrevViewProj: view.viewProj,
        uUsePlanar: e === planarSea ? 1 : 0, uPlanar: this.planar.texture, uPlanarY: e.position[1],
      });
      gl.bindVertexArray(this.waterMesh.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceBuffer);
      for (let loc = 3; loc < 10; loc++) gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, 0, 0); // ungenutzt, braucht aber einen Puffer
      gl.drawElements(gl.TRIANGLES, this.waterMesh.count, gl.UNSIGNED_INT, 0);
      this.stats.draws++;
      this.stats.triangles += this.waterMesh.count / 3;
    }
  }

  // Bisheriges Bild als Textur bereitstellen (für Brechung, Spiegelung und Nachbearbeitung).
  resolve() {
    const gl = this.gl;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.hdr.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.color.fbo);
    gl.blitFramebuffer(0, 0, this.width, this.height, 0, 0, this.width, this.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.hdr.fbo);
  }

  fullscreen(target) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target?.fbo ?? null);
    gl.viewport(0, 0, target?.w ?? this.width, target?.h ?? this.height);
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  render(scene, camera, particles, time, animation = null) {
    this.resize();
    this.frameId = (this.frameId ?? 0) + 1;
    const gl = this.gl, env = scene.environment, view = this.view(camera);
    Object.assign(this.stats, { draws: 0, instances: 0, triangles: 0, culled: 0, blades: 0 });
    this.uploadJoints(animation);
    const blockEntity = scene.entities.find((e) => e.active && e.components.voxel), blocks = blockEntity?.components.voxel;
    this.blocksOn = !!blocks;
    if (blocks) this.updateBlocks(blocks, view);
    else if (this.blockMeshes.size) { for (const key of [...this.blockMeshes.keys()]) this.dropBlocks(key); this.blockWorld = null; }
    const { batches, lights, glass, waters, ground } = this.collect(scene, animation);
    const sea = blocks ? { e: { position: [0, WATER_LEVEL, 0] }, c: { color: blocks.water, clarity: blocks.clarity, waves: 0.1, foam: 0.7, size: 1e5 } } : waters.reduce((m, w) => (!m || w.c.size > m.c.size ? w : m), null);
    const shared = { uTime: time, uWind: env.wind, uJoints: this.jointTexture };
    const el = env.sunElevation * DEG, az = env.sunAzimuth * DEG;
    const sunDir = [Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)];

    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.BLEND);

    // Schatten
    const cascades = this.cascades(view, sunDir);
    gl.viewport(0, 0, this.shadow.size, this.shadow.size);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.5, 2);
    cascades.forEach(({ matrix }, i) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadow.fbos[i]);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      this.drawBatches(batches, mat4.frustum(matrix), true, this.use('shadow', shared, { uViewProj: matrix }));
      if (blocks) this.drawBlocks('blockShadow', 'solid', mat4.frustum(matrix), shared, { uViewProj: matrix });
    });
    gl.disable(gl.POLYGON_OFFSET_FILL);

    const planes = mat4.frustum(view.viewProj);
    const common = {
      uViewProj: view.viewProj, uView: view.view, uInvView: view.invView, uProjInfo: view.projInfo,
      ...shared, uCamera: view.position, uViewport: [this.width, this.height],
      uAmbient: env.ambient, uFogDensity: env.fogDensity,
      uWater: [sea ? sea.e.position[1] : (ground?.e.position[1] ?? 0) - (ground ? 0 : 1e5), sea ? Math.max(0.2, sea.c.clarity) : 1, 0, 0],
      uRain: clamp(env.rain, 0, 1), uSnow: clamp(env.snow, 0, 1), uClip: [0, 0, 0, 1],
      uGrassColor: linear(ground?.e.components.grass?.color ?? [0.3, 0.42, 0.18]),
      uZenith: linear(env.zenith), uHorizon: linear(env.horizon), uGround: linear(env.ground),
      uSunColor: linear(env.sunColor), uSunDir: sunDir, uSunIntensity: env.sunIntensity,
      uShadow: this.shadow.texture, uCascadeEnd: CASCADES, uCascadeTexel: cascades.map((c) => c.texel),
      uCascades: Float32Array.from(cascades.flatMap((c) => [...c.matrix])),
      uPlanet: blocks ? 1 : 0, uGBuffer: this.gbuffer.texture, uFadeEnd: blocks ? (this.quality.view - 0.5) * 16 : 1e6,
      uCloudShade: 0.62 * clamp(env.clouds * 1.6 - 0.15, 0, 1) * clamp(env.sunIntensity - 0.8, 0, 1),
    };

    // Prepass. GBuffer-Textur ist hier Ziel, wird also nicht gebunden.
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.gbuffer.fbo);
    gl.viewport(0, 0, this.width, this.height);
    gl.clearBufferfv(gl.COLOR, 0, [0, 0, 1, 5000]);
    gl.clearBufferfv(gl.DEPTH, 0, [1]);
    this.drawBatches(batches, planes, false, this.use('prepass', shared, { uViewProj: view.viewProj, uView: view.view }));
    if (blocks) this.drawBlocks('blockPrepass', 'solid', planes, shared, { uViewProj: view.viewProj, uView: view.view });

    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    if (env.ssao) {
      this.use('ssao', common);
      this.fullscreen(this.ao);
      this.use('ssaoBlur', common, { uSource: this.ao.texture });
      this.fullscreen(this.aoBlur);
    }
    const volumetric = env.volumetric > 0;
    if (volumetric) {
      this.use('volumetric', common, { uVolumetric: env.volumetric });
      this.fullscreen(this.volume);
    }

    // Hauptpass
    const near = lights.sort((a, b) => v3.dist(a.p, view.position) - a.l.range - v3.dist(b.p, view.position) + b.l.range).slice(0, 32);
    const pos = new Float32Array(128), col = new Float32Array(128);
    near.forEach(({ p, l }, i) => {
      pos.set([...p, l.range], i * 4);
      col.set(v3.scale(linear(l.color), l.intensity), i * 4);
    });
    const lamps = { uLightCount: near.length, uLightPos: pos, uLightColor: col };
    gl.enable(gl.DEPTH_TEST);
    const found = this.quality.planar ? this.findMirror(scene, view, planes) : null;
    this.activeMirror = found?.c ?? null;
    if (found) this.renderPlanar(this.mirror, found.plane, view, batches, common, lamps, env);
    const wet = blocks && [...this.blockMeshes.values()].some((m) => m.water && !planes.some((q) => q[0] * (m.x + 8) + q[1] * WATER_LEVEL + q[2] * (m.z + 8) + q[3] < -12));
    const reach = sea && (!blocks || wet) && view.position[1] > sea.e.position[1] + sea.c.waves && this.quality.planar;
    const seaPlane = reach ? [0, 1, 0, -sea.e.position[1] + 0.05] : null;
    if (seaPlane) this.renderPlanar(this.planar, seaPlane, view, batches, common, lamps, env);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.hdr.fbo);
    gl.viewport(0, 0, this.width, this.height);
    gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 1]);
    gl.clearBufferfv(gl.DEPTH, 0, [1]);
    const mainValues = {
      uUseAo: env.ssao, uAo: this.aoBlur.texture, uOpacity: 1, uPlanar: this.mirror.texture,
      uLevels: [ground?.c.sand ?? 0, ground?.c.snow ?? 1e5],
      uUseSsr: env.ssr && !!this.prevViewProj, uHistory: this.color.texture,
      uPrevViewProj: this.prevViewProj ?? view.viewProj, ...lamps,
    };
    this.drawBatches(batches, planes, false, this.use('main', common, mainValues));
    if (blocks) this.drawBlocks('block', 'solid', planes, common, mainValues, { uAlbedo: this.white });
    this.drawGrass(ground, view, planes, scene, { ...common, ...lamps });
    gl.disable(gl.CULL_FACE);
    this.use('sky', common, { uStars: env.stars, uClouds: env.clouds });
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    const rivers = ground && this.terrains.get(ground.e.id)?.rivers.length;
    if (waters.length || rivers || wet) {
      this.resolve();
      if (rivers) this.drawRivers(ground, sea, view, common);
      this.drawWater(waters, view, common, seaPlane && sea.e);
      if (wet) {
        const under = blocks && this.blockWorld.inWater(view.position);
        if (under) gl.cullFace(gl.FRONT); // von unten nur die Rückseite zeigen
        this.drawBlocks('blockWater', 'water', planes, common, {
          uWaves: 0.1, uWaterColor: linear(blocks.water), uClarity: blocks.clarity, uFoam: 0.7, uHistory: this.color.texture, uPrevViewProj: view.viewProj,
          uUsePlanar: seaPlane ? 1 : 0, uPlanar: this.planar.texture, uPlanarY: WATER_LEVEL,
        });
        gl.cullFace(gl.BACK);
      }
    }

    // Glas von hinten nach vorn; die vordersten Stücke sehen auch das Glas dahinter.
    glass.sort((a, b) => v3.dist(b.items[0].p, view.position) - v3.dist(a.items[0].p, view.position));
    glass.forEach((b, i) => {
      if (i === 0 || glass.length - i <= 6) this.resolve();
      this.drawBatches([b], planes, false, this.use('main', common, lamps, {
        uPlanar: this.white, uUseAo: false, uUseSsr: env.ssr, uHistory: this.color.texture, uPrevViewProj: view.viewProj, uOpacity: clamp(b.items[0].c.opacity, 0, 1),
      }));
    });
    gl.disable(gl.CULL_FACE);

    if (particles?.count) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.particleBuffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, particles.data.subarray(0, particles.count * 8));
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.depthMask(false);
      this.use('particles', common);
      gl.bindVertexArray(this.particleVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, particles.count);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      this.stats.draws++;
    }

    this.drawWeather(env, common);
    this.resolve();

    // Bloom
    gl.disable(gl.DEPTH_TEST);
    this.bloom.forEach((t, i) => {
      this.use('bloomDown', { uSource: i ? this.bloom[i - 1].texture : this.color.texture, uFirst: i === 0 });
      this.fullscreen(t);
    });
    gl.enable(gl.BLEND);
    gl.blendColor(0, 0, 0, 0.6);
    gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
    for (let i = this.bloom.length - 1; i > 0; i--) {
      this.use('bloomUp', { uSource: this.bloom[i].texture });
      this.fullscreen(this.bloom[i - 1]);
    }
    gl.disable(gl.BLEND);

    const surface = waterHeight(scene, view.position[0], view.position[2], time);
    const under = blocks ? this.blockWorld.inWater(view.position) : surface !== null && view.position[1] < surface;
    const glow = 0.1 * env.sunIntensity * Math.max(0.05, sunDir[1]) + 0.06;
    this.use('composite', common, {
      uUnder: under ? [...v3.scale(linear(sea.c.color), glow * 4), 0.55 / Math.max(0.5, sea.c.clarity)] : [0, 0, 0, 0],
      uSource: this.color.texture, uBloom: this.bloom[0].texture, uVolume: this.volume.texture,
      uUseVolume: volumetric, uExposure: env.exposure, uBloomStrength: clamp(env.bloom, 0, 1),
    });
    this.fullscreen(null);
    this.prevViewProj = view.viewProj;
    return view;
  }
}
