// Lädt GLB-Modelle (glTF 2.0): Geometrie, Knotenhierarchie, PBR-Farben, Farbtextur, Skelette, Animationen.
// Nicht unterstützt: Morph-Targets, Draco/Meshopt-Kompression.
import { mat4, quat, v3 } from './math.js';
import { prepareSkeleton } from './animation.js';

const TYPES = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const READ = { 5120: 'getInt8', 5121: 'getUint8', 5122: 'getInt16', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' };
const NORMALIZE = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };
const SIZES = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

export function parseGLB(buffer) {
  const dv = new DataView(buffer);
  if (buffer.byteLength < 20 || dv.getUint32(0, true) !== 0x46546c67 || dv.getUint32(4, true) !== 2) {
    throw new Error('Keine gültige GLB-Datei (glTF 2.0)');
  }
  let json = null, bin = null;
  for (let o = 12; o + 8 <= buffer.byteLength;) {
    const len = dv.getUint32(o, true), type = dv.getUint32(o + 4, true);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, o + 8, len)));
    if (type === 0x004e4942) bin = { offset: o + 8, length: len };
    o += 8 + len;
  }
  if (!json || !bin) throw new Error('Die GLB-Datei enthält keine eingebetteten Daten');
  const blocked = (json.extensionsRequired ?? []).filter((x) => !['KHR_materials_unlit', 'KHR_texture_transform', 'KHR_materials_emissive_strength'].includes(x));
  if (blocked.length) throw new Error(`Nicht unterstützte glTF-Erweiterung: ${blocked.join(', ')}`);

  const accessor = (index) => {
    const a = json.accessors[index], n = SIZES[a.type], size = TYPES[a.componentType].BYTES_PER_ELEMENT;
    const out = new Float64Array(a.count * n);
    if (a.sparse) throw new Error('Sparse-Accessoren werden nicht unterstützt');
    if (a.bufferView === undefined) return out;
    const view = json.bufferViews[a.bufferView], stride = view.byteStride ?? n * size;
    const start = bin.offset + (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const read = READ[a.componentType], k = a.normalized ? 1 / NORMALIZE[a.componentType] : 1;
    for (let i = 0; i < a.count; i++) for (let j = 0; j < n; j++) out[i * n + j] = dv[read](start + i * stride + j * size, true) * k;
    return out;
  };

  // Bewegte Modelle bekommen ein Skelett; starre Teile hängen dann mit vollem Gewicht an ihrem Knoten.
  const animated = !!json.animations?.length || json.nodes.some((n) => n.skin !== undefined && n.mesh !== undefined);
  const palette = [], skinStart = [];
  if (animated) {
    for (const skin of json.skins ?? []) {
      const inv = skin.inverseBindMatrices !== undefined ? accessor(skin.inverseBindMatrices) : null;
      skinStart.push(palette.length);
      skin.joints.forEach((node, i) => palette.push({ node, inverseBind: inv && Float32Array.from(inv.subarray(i * 16, i * 16 + 16)) }));
    }
  }

  const out = [];
  const visit = (index, parent) => {
    const node = json.nodes[index];
    const local = node.matrix ? Float32Array.from(node.matrix)
      : mat4.compose(mat4.create(), node.translation ?? [0, 0, 0], node.rotation ?? [0, 0, 0, 1], node.scale ?? [1, 1, 1]);
    const world = mat4.mul(parent, local);
    if (node.mesh !== undefined) for (const p of json.meshes[node.mesh].primitives) if ((p.mode ?? 4) === 4) {
      if (!animated) { out.push(primitive(p, world)); continue; }
      const part = primitive(p, mat4.create()), count = part.positions.length / 3;
      if (node.skin !== undefined && p.attributes.JOINTS_0 !== undefined && p.attributes.WEIGHTS_0 !== undefined) {
        part.joints = Array.from(accessor(p.attributes.JOINTS_0), (j) => j + skinStart[node.skin]);
        part.weights = [...accessor(p.attributes.WEIGHTS_0)];
        for (let i = 0; i < part.weights.length; i += 4) {
          const s = part.weights[i] + part.weights[i + 1] + part.weights[i + 2] + part.weights[i + 3];
          if (s > 0) for (let k = 0; k < 4; k++) part.weights[i + k] /= s; else part.weights[i] = 1;
        }
      } else {
        let slot = palette.findIndex((x) => x.node === index && !x.inverseBind);
        if (slot < 0) slot = palette.push({ node: index, inverseBind: null }) - 1;
        part.joints = Array.from({ length: count * 4 }, (_, i) => (i % 4 ? 0 : slot));
        part.weights = Array.from({ length: count * 4 }, (_, i) => (i % 4 ? 0 : 1));
      }
      out.push(part);
    }
    for (const c of node.children ?? []) visit(c, world);
  };

  const primitive = (p, world) => {
    const src = accessor(p.attributes.POSITION), positions = [], normals = new Array(src.length).fill(0);
    for (let i = 0; i < src.length; i += 3) positions.push(...mat4.point(world, [src[i], src[i + 1], src[i + 2]]));
    const indices = p.indices !== undefined ? [...accessor(p.indices)] : Array.from({ length: src.length / 3 }, (_, i) => i);
    const at = (i) => positions.slice(i * 3, i * 3 + 3);
    if (p.attributes.NORMAL !== undefined) {
      const n = accessor(p.attributes.NORMAL), inv = mat4.invert(world);
      for (let i = 0; i < n.length; i += 3) { // transponierte Inverse
        const v = v3.norm([0, 1, 2].map((r) => inv[r * 4] * n[i] + inv[r * 4 + 1] * n[i + 1] + inv[r * 4 + 2] * n[i + 2]));
        for (let k = 0; k < 3; k++) normals[i + k] = v[k];
      }
    } else {
      for (let i = 0; i < indices.length; i += 3) {
        const [a, b, c] = indices.slice(i, i + 3);
        const n = v3.cross(v3.sub(at(b), at(a)), v3.sub(at(c), at(a)));
        for (const v of [a, b, c]) for (let k = 0; k < 3; k++) normals[v * 3 + k] += n[k];
      }
      for (let i = 0; i < normals.length; i += 3) {
        const n = v3.norm(normals.slice(i, i + 3));
        for (let k = 0; k < 3; k++) normals[i + k] = n[k];
      }
    }
    const m = json.materials?.[p.material] ?? {}, pbr = m.pbrMetallicRoughness ?? {};
    let image = null;
    const tex = pbr.baseColorTexture && json.textures[pbr.baseColorTexture.index];
    const img = tex && json.images?.[tex.source];
    if (img?.bufferView !== undefined) {
      const bv = json.bufferViews[img.bufferView];
      image = { bytes: new Uint8Array(buffer, bin.offset + (bv.byteOffset ?? 0), bv.byteLength), mime: img.mimeType };
    }
    const strength = m.extensions?.KHR_materials_emissive_strength?.emissiveStrength ?? 1;
    return {
      positions, normals, indices,
      uvs: p.attributes.TEXCOORD_0 !== undefined ? [...accessor(p.attributes.TEXCOORD_0)] : null,
      // glTF-Farben sind linear, die Engine erwartet sRGB-Eingaben.
      color: (pbr.baseColorFactor ?? [1, 1, 1]).slice(0, 3).map((c) => c ** (1 / 2.2)),
      metallic: pbr.metallicRoughnessTexture ? 0 : pbr.metallicFactor ?? 1,
      roughness: pbr.metallicRoughnessTexture ? 0.7 : pbr.roughnessFactor ?? 1,
      // Emissionstexturen werden nicht gelesen; ohne sie würde das ganze Modell leuchten.
      emissive: m.emissiveTexture ? [0, 0, 0] : (m.emissiveFactor ?? [0, 0, 0]).map((v) => v * strength),
      image,
    };
  };

  const scene = json.scenes?.[json.scene ?? 0];
  for (const n of scene?.nodes ?? json.nodes.map((_, i) => i)) visit(n, mat4.create());
  if (!out.length) throw new Error('Das Modell enthält keine Dreiecke');
  if (animated) {
    const nodes = json.nodes.map((n) => ({
      parent: -1, t: n.translation ?? [0, 0, 0], r: n.rotation ?? [0, 0, 0, 1], s: n.scale ?? [1, 1, 1],
      matrix: n.matrix ? Float32Array.from(n.matrix) : null,
    }));
    json.nodes.forEach((n, i) => { for (const c of n.children ?? []) nodes[c].parent = i; });
    const paths = { translation: 't', rotation: 'r', scale: 's' };
    const clips = (json.animations ?? []).map((a, i) => {
      let duration = 0;
      const channels = a.channels.filter((c) => paths[c.target.path] && c.target.node !== undefined).map((c) => {
        const s = a.samplers[c.sampler], times = [...accessor(s.input)], raw = accessor(s.output), path = paths[c.target.path], size = path === 'r' ? 4 : 3;
        const cubic = s.interpolation === 'CUBICSPLINE'; // Tangenten überspringen, dazwischen linear
        const values = times.map((_, k) => { const o = (cubic ? k * 3 + 1 : k) * size, v = [...raw.subarray(o, o + size)]; return size === 4 ? quat.norm(v) : v; });
        duration = Math.max(duration, times.at(-1) ?? 0);
        return { node: c.target.node, path, times, values, step: s.interpolation === 'STEP' };
      });
      return { name: a.name || `Animation ${i + 1}`, duration, channels };
    });
    out.skeleton = prepareSkeleton({ nodes, palette, clips });
  }
  return out;
}
