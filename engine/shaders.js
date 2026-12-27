import { WAVES_GLSL } from './water.js';

const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2DArrayShadow;
precision highp sampler2DArray;
`;

const INSTANCE = `
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec2 aUv;
layout(location=3) in mat4 aModel;
layout(location=7) in vec4 aColor;    // rgb, metallic
layout(location=8) in vec4 aEmissive; // rgb, roughness
layout(location=9) in vec4 aParams;   // Muster, hat Textur, Windstärke, erste Gelenkmatrix + 1
layout(location=10) in vec4 aJoints;
layout(location=11) in vec4 aWeights;
uniform highp sampler2D uJoints;
uniform float uTime, uWind;
vec3 scale2(mat4 m) { return vec3(dot(m[0].xyz,m[0].xyz), dot(m[1].xyz,m[1].xyz), dot(m[2].xyz,m[2].xyz)); }
mat4 joint(float j) {
  int i = int(aParams.w - 0.5 + j) * 4;
  ivec2 p = ivec2(i % 1024, i / 1024);
  return mat4(texelFetch(uJoints, p, 0), texelFetch(uJoints, p + ivec2(1, 0), 0), texelFetch(uJoints, p + ivec2(2, 0), 0), texelFetch(uJoints, p + ivec2(3, 0), 0));
}
mat4 modelMatrix() {
  if (aParams.w < 0.5) return aModel;
  return aModel * (joint(aJoints.x) * aWeights.x + joint(aJoints.y) * aWeights.y + joint(aJoints.z) * aWeights.z + joint(aJoints.w) * aWeights.w);
}
vec4 worldPosition(mat4 m) {
  vec4 w = m * vec4(aPos, 1.0);
  if (aParams.z > 0.0) { // Laub und Äste wiegen sich im Wind
    float k = aParams.z * uWind * length(aModel[1].xyz) * (aPos.y + 0.6), a = uTime * 1.4 + aModel[3].x * 0.31 + aModel[3].z * 0.23;
    w.x += k * (sin(a) + 0.5 * sin(a * 2.3 + 1.0) + 0.35 * sin(uTime * 5.1 + w.z * 3.1 + w.y * 2.0));
    w.z += k * (0.6 * cos(a * 0.8) + 0.35 * sin(uTime * 4.3 + w.x * 2.7));
  }
  return w;
}
vec3 worldNormal(mat4 m) { return normalize(mat3(m) * (aNormal / scale2(m))); }
`;

const SKY = `
uniform vec3 uZenith, uHorizon, uGround, uSunColor, uSunDir;
vec3 skyColor(vec3 d, float r) {
  float w = mix(0.03, 0.6, r);
  vec3 c = mix(uHorizon, uZenith, smoothstep(-0.1 * r, mix(0.55, 1.1, r), d.y));
  c = mix(uGround, c, smoothstep(-w, w, d.y));
  float s = max(dot(d, uSunDir), 0.0);
  return c + uSunColor * (pow(s, mix(900.0, 3.0, sqrt(r))) * mix(2.0, 0.04, sqrt(r)) + pow(s, 6.0) * 0.045);
}
float hash12(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
`;

const NOISE = `
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y);
}
`;

const FOG = `
uniform float uFadeEnd, uCloudShade;
vec3 applyFog(vec3 color, vec3 V, float depth, float y, float density) {
  float fog = 1.0 - exp(-depth * density * exp(-max(y, 0.0) * 0.03)), s = max(dot(-V, uSunDir), 0.0);
  vec3 haze = skyColor(normalize(vec3(-V.x, 0.06, -V.z)), 0.7) + uSunColor * pow(s, 9.0) * 0.22;
  color = mix(color, haze, fog);
  return mix(color, skyColor(normalize(vec3(-V.x, max(-V.y, 0.02), -V.z)), 0.25), smoothstep(uFadeEnd * 0.72, uFadeEnd, depth));
}
// Schatten der Wolken wandern über das Land
float cloudShade(vec2 p, float t) {
  float n = noise(p * 0.011 + t * 0.028) * 0.62 + noise(p * 0.029 + t * 0.04) * 0.38;
  return 1.0 - uCloudShade * smoothstep(0.5, 0.7, n);
}
`;

const SSR = `
// Spiegelungen im Bildraum: Treffer in der aktuellen Tiefe, Farbe aus dem letzten Bild.
vec4 traceReflection(vec3 world, vec3 worldR, float depth) {
  vec3 o = (uView * vec4(world, 1.0)).xyz;
  vec3 r = mat3(uView) * worldR;
  float t = 0.0, stepLen = 0.12 + depth * 0.012;
  float jitter = ign(gl_FragCoord.xy);
  float prev = 0.0;
  for (int i = 0; i < 44; i++) {
    prev = t;
    t += stepLen * (i == 0 ? 0.4 + jitter : 1.0);
    stepLen *= 1.09;
    vec3 p = o + r * t;
    if (p.z > -0.1) break;
    vec2 uv = p.xy / (-p.z * uProjInfo.xy) * 0.5 + 0.5;
    if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) break;
    float diff = -p.z - textureLod(uGBuffer, uv, 0.0).w;
    if (diff > 0.02 && diff < stepLen * 1.6 + 0.1) {
      float lo = prev, hi = t;
      for (int k = 0; k < 5; k++) {
        float mid = (lo + hi) * 0.5;
        vec3 q = o + r * mid;
        vec2 quv = q.xy / (-q.z * uProjInfo.xy) * 0.5 + 0.5;
        if (-q.z > textureLod(uGBuffer, quv, 0.0).w) hi = mid; else lo = mid;
      }
      vec4 clip = uPrevViewProj * uInvView * vec4(o + r * hi, 1.0);
      vec2 huv = clip.xy / clip.w * 0.5 + 0.5;
      vec2 e = smoothstep(vec2(0.0), vec2(0.12), huv) * smoothstep(vec2(0.0), vec2(0.12), 1.0 - huv);
      return vec4(min(textureLod(uHistory, huv, 0.0).rgb, vec3(20.0)), e.x * e.y * (1.0 - float(i) / 44.0) * (1.0 - smoothstep(0.0, 0.6, r.z))); // zur Kamera gerichtete Strahlen ausblenden
    }
  }
  return vec4(0.0);
}
`;

const SHADOW = `
uniform sampler2DArrayShadow uShadow;
uniform mat4 uCascades[3];
uniform vec3 uCascadeEnd;
uniform vec3 uCascadeTexel;
float shadowAt(vec3 p, vec3 n, float depth, bool soft) {
  float edge = soft ? ign(gl_FragCoord.xy + 17.0) * 0.16 + 0.84 : 1.0;
  int c = depth < uCascadeEnd.x * edge ? 0 : depth < uCascadeEnd.y * edge ? 1 : 2;
  if (depth > uCascadeEnd.z) return 1.0;
  vec3 q = (uCascades[c] * vec4(p + n * uCascadeTexel[c] * 2.0, 1.0)).xyz * 0.5 + 0.5;
  if (q.z > 1.0) return 1.0;
  if (!soft) return texture(uShadow, vec4(q.xy, float(c), q.z));
  float sum = 0.0;
  vec2 t = 1.0 / vec2(textureSize(uShadow, 0).xy);
  float phi = ign(gl_FragCoord.xy) * 6.2831853, wide = c == 0 ? 2.6 : c == 1 ? 1.7 : 1.3;
  for (int i = 0; i < 12; i++) {
    float a = float(i) * 2.399963 + phi, l = sqrt((float(i) + 0.5) / 12.0) * wide;
    sum += texture(uShadow, vec4(q.xy + vec2(cos(a), sin(a)) * l * t, float(c), q.z));
  }
  return mix(sum / 12.0, 1.0, smoothstep(uCascadeEnd.z * 0.85, uCascadeEnd.z, depth));
}
`;

const FULLSCREEN = `${HEAD}
out vec2 vUv;
void main() {
  vUv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(vUv * 2.0 - 1.0, 0.0, 1.0);
}`;

const pass = (body) => [FULLSCREEN, `${HEAD}in vec2 vUv;\n${body}`];

const RAIN = `
// Ringe von Regentropfen als Neigung der Oberfläche
vec2 rainRings(vec2 p, float t) {
  vec2 sum = vec2(0.0);
  for (int k = 0; k < 2; k++) {
    vec2 q = p * (k == 0 ? 2.2 : 3.4) + float(k) * 7.3, id = floor(q), f = fract(q) - 0.5;
    float h = hash12(id), phase = fract(t * 1.3 + h), d = length(f + (vec2(hash12(id + 3.1), hash12(id + 8.7)) - 0.5) * 0.4);
    float ring = sin((d - phase * 0.45) * 55.0) * smoothstep(0.09, 0.0, abs(d - phase * 0.45)) * (1.0 - phase);
    sum += f / max(d, 0.01) * ring;
  }
  return sum;
}
`;

// Gemeinsames Fragment für Meer und Flüsse; "RIVER" schaltet Wellen auf Strömung um.
const waterFragment = (define) => `${HEAD}${define}
${SKY}${NOISE}${RAIN}${SHADOW}${FOG}${WAVES_GLSL}
in vec3 vWorld; in float vDepth;
#ifdef BLOCKS
in vec3 vSide; in float vFall, vFill; in vec3 vBand; flat in ivec2 vOpen;
#endif
#ifdef RIVER
in vec3 vFlow; in vec2 vPath; uniform float uSpeed;
#endif
uniform float uRain, uUsePlanar, uPlanarY; uniform sampler2D uPlanar;
uniform mat4 uView, uInvView, uPrevViewProj; uniform vec3 uCamera, uWaterColor; uniform vec4 uProjInfo; uniform vec2 uViewport;
uniform float uTime, uWaves, uClarity, uFoam, uWind, uSunIntensity, uAmbient, uFogDensity;
uniform sampler2D uGBuffer, uHistory;
layout(location=0) out vec4 oColor;
${SSR}
float ripple(vec2 p) {
  return noise(p * 0.9 + vec2(uTime * 0.7, uTime * 0.3)) * 0.5 + noise(p * 2.3 - vec2(uTime * 0.5, -uTime * 0.9)) * 0.3 + noise(p * 5.7 + vec2(-uTime * 1.1, uTime * 0.8)) * 0.14;
}
// Oberfläche des Flusses in Metern quer/längs, in Fließrichtung gestreckt
float current(vec2 q) {
  return noise(q * vec2(1.1, 0.55)) * 0.5 + noise(q * vec2(2.7, 1.2) + 5.0) * 0.32 + noise(q * vec2(6.1, 2.6)) * 0.16;
}
void main() {
  vec3 view = vWorld - uCamera;
  float dist = length(view);
  vec3 V = -view / dist;
  float calm = 1.0 / (1.0 + dist * 0.012), e = 0.06;
#ifdef RIVER
  vec3 w = vec3(0.0);
  vec3 face = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  float steep = smoothstep(0.12, 0.6, 1.0 - abs(face.y));
  vec2 dir = normalize(vFlow.xz), q = vPath - vec2(0.0, uTime * uSpeed);
  float h0 = current(q), gx = (current(q + vec2(e, 0.0)) - h0) / e, gs = (current(q + vec2(0.0, e)) - h0) / e;
  vec2 slope = (vec2(-dir.y, dir.x) * gx + dir * gs) * 0.2 * calm;
  vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y) + (gl_FrontFacing ? face : -face) * steep * 2.0);
#else
  vec3 w = waves(vWorld.xz, uTime, uWaves);
  float h0 = ripple(vWorld.xz);
  vec2 slope = w.xz * calm + vec2(ripple(vWorld.xz + vec2(e, 0.0)) - h0, ripple(vWorld.xz + vec2(0.0, e)) - h0) / e * 0.09 * (0.4 + 0.6 * uWind) * calm;
  vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));
#endif
  if (uRain > 0.0) N = normalize(N + vec3(rainRings(vWorld.xz, uTime), 0.0).xzy * 0.22 * uRain / (1.0 + dist * 0.08));
#ifdef BLOCKS
  bool flat_ = abs(vSide.y) > 0.5;
  vec3 face = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  if (flat_) { if (vSide.y > 0.0) N = normalize(N + vec3(face.x, 0.0, face.z) * sign(face.y) * 0.8); } // schräger Spiegel beim Fließen
  else N = normalize(vSide + vec3(slope.x + ripple(vWorld.zy * 1.5) - 0.45, 0.25, slope.y + ripple(vWorld.xy * 1.5) - 0.45) * 0.5);
#endif
  vec2 screen = gl_FragCoord.xy / uViewport;
#ifdef BLOCKS
  if (vOpen.x == 1) { // Wasserfall: das Muster hängt am Zeitpunkt des Abflusses, es fällt also mit und streckt sich dabei
    float age = vBand.y, born = uTime - age, u = vBand.x, x = vBand.z;
    float n1 = noise(vec2(x * 2.7, born * 3.2)), n2 = noise(vec2(x * 7.5 + 9.0, born * 5.0)), n3 = noise(vec2(x * 21.0, born * 8.0 + 4.0));
    float veil = n1 * 0.42 + n2 * 0.34 + n3 * 0.24, thin = age * 0.24 + (1.0 - vFill) * 0.16;
    float edge = ((vOpen.y & 1) != 0 ? smoothstep(0.02, 0.34, u + (n2 - 0.5) * 0.3) : 1.0) * ((vOpen.y & 2) != 0 ? smoothstep(0.02, 0.34, 1.0 - u + (n3 - 0.5) * 0.3) : 1.0);
    float cover = smoothstep(0.14 + thin, 0.4 + thin, veil + 0.24) * edge;
    if (cover < 0.2 + 0.6 * ign(gl_FragCoord.xy)) discard;
    vec3 across = normalize(cross(vec3(0.0, 1.0, 0.0), vSide));
    vec3 M = normalize(vSide + across * (n2 - 0.5) * 1.5 + vec3(0.0, 0.3 + (n3 - 0.5) * 0.6, 0.0));
    float lit = shadowAt(vWorld, vec3(0.0), vDepth, true);
    vec3 up = skyColor(vec3(0.0, 1.0, 0.0), 1.0) * uAmbient, sunlight = uSunColor * uSunIntensity * lit;
    vec3 light = mix(up, vec3(dot(up, vec3(0.3, 0.5, 0.2))), 0.85) * 1.15 + sunlight * (0.12 + 0.2 * abs(dot(M, uSunDir)));
    vec3 glass = textureLod(uHistory, clamp(screen + vec2(n2 - 0.5, n3 - 0.5) * 0.035, 0.002, 0.998), 0.0).rgb * vec3(0.8, 0.93, 0.95);
    vec3 c = mix(glass, vec3(0.5, 0.74, 0.78) * light, 0.22 + 0.2 * n1);
    c += (skyColor(reflect(-V, M), 0.3) * uAmbient * 0.35 + sunlight * pow(max(dot(M, normalize(V + uSunDir)), 0.0), 60.0) * 1.2) * (0.25 + n3 * 0.5);
    float white = smoothstep(0.4, 0.66, veil + 0.12 * age) * (0.35 + 0.65 * smoothstep(0.0, 0.4, age));
    c = mix(c, vec3(0.93, 0.97, 0.98) * light, white * 0.88);
    oColor = vec4(applyFog(min(c, vec3(40.0)), V, vDepth, vWorld.y, uFogDensity), 1.0);
    return;
  }
#endif
  if (!gl_FrontFacing) { // von unten: heller Himmel durch die Oberfläche
    vec2 uv = clamp(screen + N.xz * 0.12, 0.002, 0.998);
    oColor = vec4(mix(textureLod(uHistory, uv, 0.0).rgb, uWaterColor * uSunIntensity * 0.1, pow(1.0 - abs(dot(N, V)), 2.0)), 1.0);
    return;
  }
  float toRay = dist / vDepth, straight = max(textureLod(uGBuffer, screen, 0.0).w - vDepth, 0.0) * toRay;
  vec2 uv = clamp(screen + N.xz * 0.11 * min(straight * 0.5, 1.0) / (1.0 + vDepth * 0.04), 0.002, 0.998);
  float behind = textureLod(uGBuffer, uv, 0.0).w;
  if (behind < vDepth) { uv = screen; behind = vDepth + straight / toRay; }
  float thick = (behind - vDepth) * toRay;
#ifdef BLOCKS
  if (vFall > 0.5) thick = min(thick, 0.35); // fallendes Wasser ist dünn, egal wie weit der Hintergrund entfernt ist
#endif
  vec3 through = exp(-thick * (vec3(0.35) - log(max(uWaterColor, vec3(0.01))) * 0.6) / uClarity);
  float shadow = shadowAt(vWorld, vec3(0.0), vDepth, true);
  vec3 body = uWaterColor * (uSunColor * uSunIntensity * max(uSunDir.y, 0.05) * (0.12 + 0.2 * shadow) + skyColor(vec3(0.0, 1.0, 0.0), 1.0) * uAmbient * 0.35);
  body += uWaterColor * uSunColor * uSunIntensity * 0.25 * clamp(w.y + 0.1, 0.0, 1.0) * pow(max(dot(-V, uSunDir), 0.0), 2.0); // Licht in Wellenkämmen
  vec3 color = textureLod(uHistory, uv, 0.0).rgb * through + body * (1.0 - through);

  vec3 R = reflect(-V, N);
  R.y = abs(R.y) + 0.01;
  R = normalize(R);
  vec3 mirror = skyColor(R, 0.05) * uAmbient;
  if (uUsePlanar > 0.5 && abs(vWorld.y - uPlanarY) < 1.5) { // gespiegelt gerendertes Bild, durch die Wellen verzerrt
    vec2 m = screen + N.xz * vec2(0.1, 0.16) / (1.0 + vDepth * 0.02);
    mirror = textureLod(uPlanar, clamp(m, 0.002, 0.998), 0.0).rgb;
  } else {
    vec4 hit = traceReflection(vWorld, R, vDepth);
    mirror = mix(mirror, hit.rgb, hit.a);
  }
  float fresnel = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
  color = mix(color, mirror, fresnel);
  float gloss = max(dot(N, normalize(V + uSunDir)), 0.0);
  color += uSunColor * uSunIntensity * shadow * (pow(gloss, 900.0) * 7.0 + pow(gloss, 120.0) * 0.25) * (0.2 + fresnel);

  float vertical = thick * abs(V.y), n = noise(vWorld.xz * 2.1 + uTime * 0.25) * 0.6 + noise(vWorld.xz * 6.3 - uTime * 0.4) * 0.4;
  float line = 0.5 + 0.5 * sin(vertical * 7.0 - uTime * 1.6 + n * 3.0);
  float foam = (1.0 - smoothstep(0.0, 0.22, vertical)) * 0.9 + (1.0 - smoothstep(0.1, 1.1, vertical)) * line * smoothstep(0.4, 0.7, n);
  foam += smoothstep(0.55, 1.0, w.y / max(uWaves, 0.01)) * smoothstep(0.55, 0.8, n) * smoothstep(0.25, 0.8, uWaves) * calm;
#ifdef RIVER
  float strands = noise(q * vec2(3.0, 0.5)) * 0.55 + noise(q * vec2(8.0, 1.3) + 3.0) * 0.45; // Schaumfäden
  // Wasserfall: Fäden in Fallrichtung, in drei Größen und Geschwindigkeiten, damit kein festes Muster entsteht
  float across = vPath.x + noise(vec2(vPath.x * 0.7, vWorld.y * 0.6 + uTime)) * 0.5, up = vWorld.y;
  float broad = noise(vec2(across * 1.7, up * 0.45 + uTime * 1.9)), mid = noise(vec2(across * 5.0 + 7.0, up * 0.9 + uTime * 3.6)), fine = noise(vec2(across * 15.0, up * 2.2 + uTime * 6.5));
  float veil = broad * 0.4 + mid * 0.35 + fine * 0.25;
  foam = foam * mix(0.6, 0.12, steep) + steep * (0.12 + 0.72 * smoothstep(0.32, 0.72, veil)) + (1.0 - steep) * vFlow.y * smoothstep(0.62 - vFlow.y * 0.4, 0.85 - vFlow.y * 0.25, strands);
  foam += smoothstep(0.66, 0.8, strands) * 0.35;
#endif
#ifdef BLOCKS
  foam *= smoothstep(0.1, 0.8, vFill); // dünne Pfützen bleiben klar
  float across = dot(vWorld.xz, vec2(1.0)), up = vWorld.y;
  float veil = noise(vec2(across * 2.3, up * 0.5 + uTime * 2.4)) * 0.4 + noise(vec2(across * 6.0 + 7.0, up * 0.9 + uTime * 4.2)) * 0.35 + noise(vec2(across * 16.0, up * 2.0 + uTime * 7.0)) * 0.25;
  foam = mix(foam, 0.1 + 0.85 * smoothstep(0.34, 0.7, veil), vFall);
#endif
  color = mix(color, vec3(0.85, 0.9, 0.92) * (uSunColor * uSunIntensity * shadow * max(uSunDir.y, 0.0) / 3.14159 + skyColor(vec3(0.0, 1.0, 0.0), 1.0) * uAmbient * 0.7), clamp(foam * uFoam, 0.0, 0.9));
  oColor = vec4(applyFog(min(color, vec3(40.0)), V, vDepth, vWorld.y, uFogDensity), 1.0);
}`;

const MAIN = (define) => `${HEAD}${define}
${SKY}${NOISE}${RAIN}${SHADOW}${FOG}
in vec3 vWorld, vN, vLocal, vLocalN;
in vec2 vUv;
in float vDepth;
flat in vec4 vColor, vEmissive, vParams;
layout(location=0) out vec4 oColor;
uniform mat4 uView, uInvView, uPrevViewProj;
uniform vec3 uCamera;
uniform vec4 uProjInfo; // tan(fov/2)*aspect, tan(fov/2)
uniform vec2 uViewport;
uniform float uSunIntensity, uAmbient, uFogDensity;
uniform sampler2D uAo, uGBuffer, uHistory, uAlbedo;
uniform bool uUseAo, uUseSsr;
uniform int uLightCount;
uniform vec4 uLightPos[32];   // xyz, Reichweite
uniform vec4 uLightColor[32];
uniform vec4 uWater;     // Wasserspiegel (sehr tief = kein Wasser), Klarheit
uniform vec2 uLevels;    // Strandhöhe, Schneegrenze
uniform vec3 uGrassColor;
uniform float uTime, uOpacity, uRain, uSnow;
uniform vec4 uClip;      // Ebene: alles dahinter fehlt im Spiegelbild
uniform sampler2D uPlanar;
const float PI = 3.14159265;
#ifdef VOXEL
in vec3 vLight; flat in float vLayer, vWet; uniform sampler2DArray uBlocks, uBlockInfo;
#endif

vec3 brdf(vec3 N, vec3 V, vec3 L, vec3 albedo, vec3 F0, float metallic, float rough) {
  float nl = dot(N, L);
  if (nl <= 0.0) return vec3(0.0);
  vec3 H = normalize(V + L);
  float nv = max(dot(N, V), 1e-3), nh = max(dot(N, H), 0.0), vh = max(dot(V, H), 0.0);
  float a = rough * rough, a2 = a * a;
  float d = nh * nh * (a2 - 1.0) + 1.0;
  float D = a2 / (PI * d * d);
  float G = 0.5 / (nl * sqrt(nv * nv * (1.0 - a2) + a2) + nv * sqrt(nl * nl * (1.0 - a2) + a2));
  vec3 F = F0 + (1.0 - F0) * pow(1.0 - vh, 5.0);
  return ((1.0 - F) * (1.0 - metallic) * albedo / PI + D * G * F) * nl;
}

vec3 envBrdf(vec3 F0, float rough, float nv) {
  vec4 r = rough * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04);
  float a004 = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y;
  vec2 ab = vec2(-1.04, 1.04) * a004 + r.zw;
  return F0 * ab.x + ab.y;
}

${SSR}

// Unebenheit aus einer Höhe, ohne vorberechnete Tangenten
vec3 bump(vec3 N, float h) {
  vec3 dx = dFdx(vWorld), dy = dFdy(vWorld), a = cross(dy, N), b = cross(N, dx);
  float det = dot(dx, a);
  return normalize(abs(det) * N - sign(det) * (dFdx(h) * a + dFdy(h) * b));
}
vec2 patternUv() {
  vec3 a = abs(vLocalN);
  return a.y > a.x && a.y > a.z ? vLocal.xz : a.x > a.z ? vLocal.zy : vLocal.xy;
}

void main() {
  if (dot(uClip.xyz, vWorld) + uClip.w < 0.0) discard;
  bool leaf = vParams.z > 0.0;
  if (leaf) {
  // Laub direkt vor der Kamera löst sich auf, damit es nicht die Sicht versperrt
  if (vDepth < 3.2 && fract(52.98 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711, 0.00584)))) > smoothstep(1.0, 3.2, vDepth)) discard;
  }
  vec3 N = normalize(gl_FrontFacing || leaf ? vN : -vN);
  vec3 V = normalize(uCamera - vWorld);
  float above = vWorld.y - uWater.x;
  vec3 albedo = pow(vColor.rgb, vec3(2.2));
  if (vParams.y > 0.5) {
    vec4 tex = texture(uAlbedo, vUv);
    if (tex.a < 0.4) discard;
    albedo *= tex.rgb;
  }
  float metallic = vColor.a, rough = clamp(vEmissive.a, 0.045, 1.0);
  vec3 emissive = vEmissive.rgb;
  float open = 1.0, corner = 1.0; // Himmelslicht und Verdeckung in Ecken
#ifdef VOXEL
  vec4 tex = texture(uBlocks, vec3(vUv, vLayer)), more = texture(uBlockInfo, vec3(vUv, vLayer));
  if (tex.a < 0.4) discard;
  float broad = noise(vWorld.xz * 0.13 + vWorld.y * 0.21) * 0.6 + noise(vWorld.xz * 0.51 - vWorld.y * 0.4) * 0.4; // gegen sichtbare Wiederholung
  albedo = tex.rgb * mix(vec3(0.8, 0.83, 0.88), vec3(1.18, 1.14, 1.04), broad);
  rough = clamp(more.b, 0.05, 1.0);
  if (!leaf) {
    // geschliffene Kanten: jeder Quader ist am Rand leicht abgeschrägt
    vec2 rim = smoothstep(vec2(0.43), vec2(0.5), abs(vUv - 0.5)) * sign(vUv - 0.5) * 0.7 / (1.0 + vDepth * 0.06);
    vec3 T = abs(N.y) > 0.5 ? vec3(1.0, 0.0, 0.0) : normalize(cross(vec3(0.0, 1.0, 0.0), N));
    N = normalize(N + (T * (more.r - 0.5) + cross(N, T) * (more.g - 0.5)) * 2.2 / (1.0 + vDepth * 0.05) + T * rim.x + cross(N, T) * rim.y);
  }
  open = vLight.y * vLight.y; corner = vLight.x;
  float lamp = vLight.z * vLight.z;
  emissive = tex.rgb * (vec3(1.0, 0.66, 0.36) * lamp * (1.7 + 1.5 * lamp) * corner + more.a * 2.6);
#endif
  if (vParams.x > 5.5 && vParams.x < 6.5) { // Nebelwand: wabernd, läuft nach oben aus
    vec2 q = vec2(vWorld.x + vWorld.z, vWorld.y * 1.6);
    float n = noise(q * 0.05 + vec2(uTime * 0.12, -uTime * 0.25)) * 0.6 + noise(q * 0.17 - vec2(uTime * 0.2, uTime * 0.35)) * 0.4;
    float k = clamp(uOpacity * (0.5 + 1.6 * n), 0.0, 1.0) * smoothstep(0.02, 0.75, vUv.y) * smoothstep(0.0, 3.0, vDepth);
    vec3 back = textureLod(uHistory, gl_FragCoord.xy / uViewport, 0.0).rgb;
    oColor = vec4(mix(back, albedo * uAmbient + emissive * (0.4 + n), k), 1.0);
    return;
  }
  bool isMirror = vParams.x > 4.5 && vParams.x < 5.5;
  if (isMirror) {
    albedo = vec3(0.02); rough = 0.045;
  } else if (vParams.x > 3.5 && vParams.x < 4.5) { // Gelände: Sand, Wiese, Fels, Schnee nach Höhe und Steigung
    vec2 p = vWorld.xz;
    float big = noise(p * 0.07) * 0.6 + noise(p * 0.21) * 0.4, mid = noise(p * 1.3), fine = noise(p * 9.0) * 0.6 + noise(p * 23.0) * 0.4;
    float near = 1.0 / (1.0 + vDepth * 0.04);
    vec3 grass = uGrassColor * (0.55 + 0.5 * big + 0.35 * fine) * mix(vec3(1.0), vec3(1.35, 1.1, 0.7), big * 0.6);
    vec3 sand = vec3(0.56, 0.42, 0.25) * (0.8 + 0.18 * fine + 0.14 * mid);
    float strata = noise(vec2(vWorld.y * 1.9 + mid * 1.5, big * 5.0));
    vec3 rock = mix(vec3(0.15, 0.135, 0.12), vec3(0.3, 0.28, 0.25), strata) * (0.7 + 0.6 * fine);
    float steep = N.y + (mid - 0.5) * 0.1;
    albedo = mix(sand, grass, smoothstep(uLevels.x - 0.4, uLevels.x + 0.8, above + (mid - 0.5) * 1.3));
    albedo = mix(albedo, rock, 1.0 - smoothstep(0.7, 0.82, steep));
    float snow = smoothstep(uLevels.y, uLevels.y + 3.0, above + big * 6.0) * smoothstep(0.6, 0.75, steep);
    albedo = mix(albedo, vec3(0.8, 0.85, 0.92), snow);
    rough = mix(0.95, 0.6, snow);
    float e = 0.05; // kleine Unebenheiten in der Nähe
    vec2 ruts = vec2(noise((p + vec2(e, 0.0)) * 6.0), noise((p + vec2(0.0, e)) * 6.0)) - noise(p * 6.0);
    N = normalize(N - vec3(ruts.x, 0.0, ruts.y) * 1.6 * near);
    N = bump(N, (fine * 0.035 + strata * 0.12 * (1.0 - smoothstep(0.7, 0.82, steep))) * near);
    float bank = smoothstep(0.25, 0.75, vUv.x + (mid - 0.5) * 0.5); // Kiesbett der Flüsse
    vec3 pebble = mix(vec3(0.2, 0.19, 0.17), vec3(0.42, 0.38, 0.32), hash12(floor(p * 3.0 + mid))) * (0.6 + 0.7 * fine);
    albedo = mix(albedo, pebble, bank);
    float wet = max(1.0 - smoothstep(0.1, 0.5, above + (mid - 0.5) * 0.3), smoothstep(0.55, 0.95, vUv.x));
    albedo *= mix(1.0, 0.55, wet);
    rough = mix(rough, 0.35, wet);
  } else if (vParams.x > 0.5) {
    vec2 p = patternUv();
    vec2 w = max(fwidth(p), vec2(1e-4));
    if (vParams.x < 1.5) {        // Gitter, Linien leuchten
      vec2 g = abs(fract(p * 0.5 - 0.5) - 0.5) * 2.0;
      vec2 l = 1.0 - smoothstep(vec2(0.03), vec2(0.03) + w * 1.5, g);
      float line = max(l.x, l.y) * clamp(0.25 / max(w.x, w.y), 0.0, 1.0);
      emissive *= line;
      albedo *= 1.0 - 0.5 * line;
    } else if (vParams.x < 2.5) { // Schachbrett
      vec2 s = clamp((abs(fract(p * 0.5) - 0.5) - 0.25) / w * 2.0, -0.5, 0.5);
      albedo *= 0.65 + 0.7 * (0.5 - 2.0 * s.x * s.y);
    } else if (vParams.x > 8.5) { // Dachschindeln: Reihen mit Wölbung und Schattenkante
      vec2 q = p * vec2(2.4, 3.2);
      q.x += 0.5 * mod(floor(q.y), 2.0);
      vec2 f = fract(q), id = floor(q);
      float arch = f.y - 0.55 * pow(abs(f.x - 0.5) * 2.0, 2.0), k = smoothstep(0.0, 0.16, arch + 0.18) * smoothstep(0.0, 0.07, min(f.x, 1.0 - f.x));
      albedo *= mix(0.42, 0.72 + 0.5 * hash12(id) + 0.2 * noise(p * 7.0), k);
      N = bump(N, k * 0.035 / (1.0 + vDepth * 0.05));
    } else if (vParams.x > 7.5) { // Holzbretter
      float row = floor(p.y * 4.0), f = fract(p.y * 4.0), cut = abs(fract(p.x * 0.42 + hash12(vec2(row, 3.0))) - 0.5);
      float grain = noise(vec2(p.x * 1.6 + row * 9.0, p.y * 46.0)) * 0.6 + noise(vec2(p.x * 5.0, p.y * 110.0)) * 0.4, k = smoothstep(0.0, 0.07, min(f, 1.0 - f)) * smoothstep(0.0, 0.006, cut);
      albedo *= mix(0.35, (0.72 + 0.3 * hash12(vec2(row, floor(p.x * 0.42 + hash12(vec2(row, 3.0)))))) * (0.75 + 0.5 * grain), k);
      N = bump(N, (k * 0.012 + grain * 0.005) / (1.0 + vDepth * 0.06));
    } else if (vParams.x > 6.5) { // Putz: rau, unten und an Kanten verwittert
      float g = noise(p * 26.0) * 0.5 + noise(p * 61.0) * 0.3 + noise(p * 5.0) * 0.4, stain = noise(p * vec2(1.7, 0.6) + vWorld.xz * 0.3);
      albedo *= (0.86 + 0.16 * g) * mix(0.78, 1.06, smoothstep(0.2, 0.62, stain));
      N = bump(N, g * 0.009 / (1.0 + vDepth * 0.08));
    } else {                      // Ziegel
      vec2 q = p * vec2(1.0, 2.0);
      q.x += 0.5 * mod(floor(q.y), 2.0);
      vec2 g = min(fract(q), 1.0 - fract(q)) * vec2(1.0, 0.5);
      float m = smoothstep(0.02, 0.02 + max(w.x, w.y) * 1.5, min(g.x, g.y));
      albedo *= mix(0.35, 0.8 + 0.4 * hash12(floor(q)), m);
      rough = mix(1.0, rough, m);
      N = bump(N, (m * 0.014 + noise(p * 31.0) * 0.004) / (1.0 + vDepth * 0.05));
    }
  }
  if (uSnow > 0.0) {
    float cover = smoothstep(0.35, 0.75, N.y + (noise(vWorld.xz * 1.9) - 0.5) * 0.4) * smoothstep(0.0, 0.4, above) * uSnow;
    albedo = mix(albedo, vec3(0.78, 0.83, 0.9), cover);
    rough = mix(rough, 0.65, cover); metallic *= 1.0 - cover;
  }
  if (uRain > 0.0 && uOpacity == 1.0) { // Nässe dunkelt ab und glänzt, auf flachen Stellen stehen Pfützen
    float up = smoothstep(0.3, 0.9, N.y) * smoothstep(-0.2, 0.2, above) * uRain;
    float pool = leaf ? 0.0 : smoothstep(0.5, 0.6, noise(vWorld.xz * 0.45) * 0.65 + noise(vWorld.xz * 1.3) * 0.35) * smoothstep(0.93, 0.985, vN.y) * up;
    albedo *= 1.0 - 0.35 * up - 0.3 * pool;
    rough = mix(rough, leaf ? rough * 0.6 : 0.3 + rough * 0.25, up);
    rough = mix(rough, 0.05, pool);
    N = normalize(mix(N, normalize(vec3(rainRings(vWorld.xz, uTime) * 0.16, 1.0).xzy), pool));
  }
  vec3 tint = albedo;
  albedo *= uOpacity; // Glas: wenig eigene Farbe, der Hintergrund scheint durch
  vec3 F0 = mix(vec3(0.04), albedo, metallic);
  vec2 screen = gl_FragCoord.xy / uViewport;
  float ao = (uUseAo ? texture(uAo, screen).r : 1.0) * corner;
  if (leaf) ao = mix(ao, 1.0, 0.45);

  vec3 color = emissive;
  float shadow = leaf || dot(N, uSunDir) > 0.0 ? shadowAt(vWorld, N, vDepth, true) : 0.0;
  vec3 sun = uSunColor * uSunIntensity * shadow * cloudShade(vWorld.xz, uTime) * smoothstep(0.0, 0.12, open);
  bool wet = above < 0.0;
#ifdef VOXEL
  wet = wet && vWet > 0.5; // nur Flächen, vor denen wirklich Wasser steht
#endif
  if (wet) { // Lichtnetze am Grund
    vec2 p = vWorld.xz * 0.9;
    float c = 1.0 - abs(noise(p + uTime * 0.5) - noise(p * 1.13 + 7.0 - uTime * 0.42)) * 2.2;
    sun *= exp(above / uWater.y) * (0.55 + 2.2 * pow(max(c, 0.0), 7.0) * smoothstep(0.0, -0.6, above));
  }
  color += brdf(N, V, uSunDir, albedo, F0, metallic, rough) * sun;
  if (leaf) color += albedo * vec3(1.1, 1.2, 0.5) / PI * sun * (0.42 + 0.75 * pow(max(dot(-V, uSunDir), 0.0), 3.0)) * max(0.0, 1.0 - dot(N, uSunDir)) * 0.6;
  for (int i = 0; i < uLightCount; i++) {
    vec3 d = uLightPos[i].xyz - vWorld;
    float d2 = dot(d, d), range = uLightPos[i].w;
    float k = clamp(1.0 - pow(d2 / (range * range), 2.0), 0.0, 1.0);
    if (k <= 0.0) continue;
    color += brdf(N, V, d * inversesqrt(d2), albedo, F0, metallic, rough) * uLightColor[i].rgb * (k * k / (d2 + 0.25));
  }

  float nv = max(dot(N, V), 1e-3);
  vec3 R = reflect(-V, N);
  vec3 spec = skyColor(R, rough) * uAmbient * open;
  spec *= mix(1.0, clamp(R.y + 1.0, 0.0, 1.0), rough) * mix(1.0, ao, 0.7);
  if (uUseSsr && rough < 0.5) {
    vec4 hit = traceReflection(vWorld, R, vDepth);
    spec = mix(spec, hit.rgb, hit.a * (1.0 - smoothstep(0.25, 0.5, rough)));
  }
  vec3 fill = skyColor(leaf ? normalize(N + vec3(0.0, 0.8, 0.0)) : N, 1.0);
  fill = mix(vec3(dot(fill, vec3(0.2126, 0.7152, 0.0722))), fill, 0.55); // Streulicht ist weniger blau als der Himmel
  fill = fill * open + vec3(0.012, 0.014, 0.02) * (1.0 - open);
  fill += uSunColor * uSunIntensity * max(uSunDir.y, 0.0) * vec3(0.05, 0.052, 0.04) * open * (0.6 - 0.4 * N.y); // vom Boden zurückgeworfenes Licht
  color += fill * uAmbient * albedo * (1.0 - metallic) * ao;
  color += isMirror ? textureLod(uPlanar, screen, 0.0).rgb * vec3(0.92, 0.95, 0.94) : spec * envBrdf(F0, rough, nv);

  if (uOpacity < 1.0) { // Lichtbrechung: das Bild dahinter leicht versetzt
    float curved = smoothstep(0.0, 0.004, length(fwidth(vN))); // ebene Scheiben verschieben das Bild nicht
    vec2 uv = clamp(screen - (mat3(uView) * N).xy * 0.09 * curved / (1.0 + vDepth * 0.25), 0.002, 0.998);
    if (textureLod(uGBuffer, uv, 0.0).w < vDepth) uv = screen;
    vec3 F = 0.04 + 0.96 * vec3(pow(1.0 - nv, 5.0));
    color += textureLod(uHistory, uv, 0.0).rgb * mix(vec3(1.0), tint, 0.35 + 0.5 * uOpacity) * (1.0 - uOpacity) * (1.0 - F);
  }
  color = applyFog(color, V, vDepth, vWorld.y, uFogDensity * max(open, 0.08));
  oColor = vec4(min(color, vec3(60.0)), 1.0);
}`;

// Blöcke: eine Ecke braucht nur 12 Byte, siehe voxel.js
const BLOCK_VERTEX = `
layout(location=0) in uvec4 aBlock; // Ort in 1/16 Block, Seite | Ecke << 3 | Wind << 5
layout(location=1) in uvec4 aLook;  // Schicht, Verdeckung, Himmelslicht, Blocklicht
uniform vec3 uChunk; uniform float uTime, uWind, uWaves;
const vec3 SIDE[7] = vec3[7](vec3(1,0,0), vec3(-1,0,0), vec3(0,1,0), vec3(0,-1,0), vec3(0,0,1), vec3(0,0,-1), vec3(0,1,0));
const vec2 CORNER[4] = vec2[4](vec2(0,0), vec2(1,0), vec2(1,1), vec2(0,1));
vec2 blockUv() { return CORNER[(aBlock.w >> 3) & 3u]; }
vec3 blockNormal() { return SIDE[aBlock.w & 7u]; }
vec3 blockPosition() {
  vec3 p = vec3(aBlock.xyz) / 16.0 + uChunk;
  if ((aBlock.w & 32u) != 0u && blockUv().y > 0.5) p.xz += vec2(0.1, 0.07) * uWind * (sin(uTime * 1.7 + p.x * 0.6 + p.z * 0.4) + 0.4 * sin(uTime * 4.1 + p.z * 1.7));
  return p;
}
`;

export const PROGRAMS = {
  blockShadow: [`${HEAD}${BLOCK_VERTEX}
uniform mat4 uViewProj; out vec2 vUv; flat out float vLayer;
void main() { vUv = blockUv(); vLayer = float(aLook.x); gl_Position = uViewProj * vec4(blockPosition(), 1.0); }`,
  `${HEAD}in vec2 vUv; flat in float vLayer; uniform sampler2DArray uBlocks;
void main() { if (texture(uBlocks, vec3(vUv, vLayer)).a < 0.4) discard; }`],

  blockPrepass: [`${HEAD}${BLOCK_VERTEX}
uniform mat4 uViewProj, uView; out vec2 vUv; out float vDepth; flat out float vLayer; flat out vec3 vN;
void main() {
  vec4 w = vec4(blockPosition(), 1.0);
  vUv = blockUv(); vLayer = float(aLook.x); vN = mat3(uView) * blockNormal(); vDepth = -(uView * w).z;
  gl_Position = uViewProj * w;
}`, `${HEAD}in vec2 vUv; in float vDepth; flat in float vLayer; flat in vec3 vN; uniform sampler2DArray uBlocks;
layout(location=0) out vec4 oColor;
void main() { if (texture(uBlocks, vec3(vUv, vLayer)).a < 0.4) discard; oColor = vec4(vN, vDepth); }`],

  block: [`${HEAD}${BLOCK_VERTEX}
uniform mat4 uViewProj, uView;
out vec3 vWorld, vN, vLocal, vLocalN, vLight; out vec2 vUv; out float vDepth;
flat out vec4 vColor, vEmissive, vParams; flat out float vLayer, vWet;
void main() {
  vec3 p = blockPosition();
  bool plant = (aBlock.w & 7u) == 6u;
  vWorld = p; vN = vLocalN = blockNormal(); vLocal = p; vUv = blockUv(); vLayer = float(aLook.x);
  vLight = vec3(aLook.yzw) / 255.0; vWet = float((aBlock.w >> 6u) & 1u);
  vDepth = -(uView * vec4(p, 1.0)).z;
  vColor = vec4(1.0, 1.0, 1.0, 0.0); vEmissive = vec4(0.0, 0.0, 0.0, 0.9); vParams = vec4(0.0, 0.0, plant ? 1.0 : 0.0, 0.0);
  gl_Position = uViewProj * vec4(p, 1.0);
}`, MAIN('#define VOXEL\n')],

  blockWater: [`${HEAD}${BLOCK_VERTEX}${WAVES_GLSL}
uniform mat4 uViewProj, uView; out vec3 vWorld, vSide; out float vDepth, vFall, vFill; out vec3 vBand; flat out ivec2 vOpen;
void main() {
  vec3 p = blockPosition();
  vSide = blockNormal(); vFall = float(aLook.y) / 255.0; vFill = float(aLook.z) / 255.0;
  bool stream = aLook.w >= 128u;
  vBand = vec3(blockUv().x, float(aLook.w - 128u) / 32.0, abs(vSide.x) > 0.5 ? p.z : p.x); vOpen = ivec2(stream ? 1 : 0, int(aLook.x)); // Lage im Band, Fallzeit, Strecke quer
  if (stream) p += abs(vSide) * sin((uTime - vBand.y) * 11.0 + vBand.z * 3.0) * 0.07 * min(vBand.y * 2.0, 1.0); // der Vorhang flattert
  if (!stream && (aBlock.y & 15u) == 14u) p.y += waves(p.xz, uTime, uWaves).y;
  vWorld = p; vDepth = -(uView * vec4(p, 1.0)).z;
  gl_Position = uViewProj * vec4(p, 1.0);
}`, waterFragment('#define BLOCKS\n')],

  shadow: [`${HEAD}${INSTANCE}
uniform mat4 uViewProj;
void main() { gl_Position = uViewProj * worldPosition(modelMatrix()); }`,
  `${HEAD}void main() {}`],

  // Ansichtsnormale + lineare Tiefe
  prepass: [`${HEAD}${INSTANCE}
uniform mat4 uViewProj, uView;
out vec3 vN; out float vDepth; flat out float vLeaf;
void main() {
  mat4 m = modelMatrix();
  vec4 w = worldPosition(m);
  vLeaf = aParams.z;
  vN = mat3(uView) * worldNormal(m);
  vDepth = -(uView * w).z;
  gl_Position = uViewProj * w;
}`, `${HEAD}
in vec3 vN; in float vDepth; flat in float vLeaf;
layout(location=0) out vec4 oColor;
void main() {
  if (vLeaf > 0.0) {
  // Laub direkt vor der Kamera löst sich auf, damit es nicht die Sicht versperrt
  if (vDepth < 3.2 && fract(52.98 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711, 0.00584)))) > smoothstep(1.0, 3.2, vDepth)) discard;
  }
  oColor = vec4(normalize(gl_FrontFacing || vLeaf > 0.0 ? vN : -vN), vDepth);
}`],

  main: [`${HEAD}${INSTANCE}
uniform mat4 uViewProj, uView;
out vec3 vWorld, vN, vLocal, vLocalN;
out vec2 vUv;
out float vDepth;
flat out vec4 vColor, vEmissive, vParams;
void main() {
  mat4 m = modelMatrix();
  vec4 w = worldPosition(m);
  vWorld = w.xyz;
  vN = worldNormal(m);
  vLocal = aPos * sqrt(scale2(aModel));
  vLocalN = aNormal;
  vUv = aUv;
  vDepth = -(uView * w).z;
  vColor = aColor; vEmissive = aEmissive; vParams = aParams;
  gl_Position = uViewProj * w;
}`, MAIN('')],

  sky: [`${HEAD}
uniform mat4 uInvView; uniform vec4 uProjInfo;
out vec3 vDir;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2) * 2.0 - 1.0;
  vDir = mat3(uInvView) * vec3(p * uProjInfo.xy, -1.0);
  gl_Position = vec4(p, 1.0, 1.0);
}`, `${HEAD}${SKY}${NOISE}
in vec3 vDir;
uniform float uTime, uStars, uClouds, uSunIntensity, uPlanet;
layout(location=0) out vec4 oColor;
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + 17.0; a *= 0.5; } return s; }
void main() {
  vec3 d = normalize(vDir);
  vec3 c = skyColor(d, 0.0);
  if (uPlanet > 0.0) c = mix(c, skyColor(normalize(vec3(d.x, max(d.y, 0.02), d.z)), 0.25), smoothstep(0.12, 0.0, d.y)); // Rand der geladenen Welt geht in den Himmel über
  float sun = dot(d, uSunDir);
  if (uStars > 0.0 && d.y > 0.0) {
    vec3 q = d * 190.0, id = floor(q);
    float h = hash12(id.xy + id.z * 57.0);
    float s = smoothstep(0.45, 0.0, length(fract(q) - 0.5)) * step(0.992, h);
    c += s * uStars * smoothstep(0.0, 0.35, d.y) * (0.6 + 0.4 * sin(uTime * 2.0 + h * 900.0));
  }
  c += uSunColor * smoothstep(0.99955, 0.99975, sun) * 6.0 * uSunIntensity;
  if (uPlanet > 0.0) { // Ringplanet
    const vec3 P = vec3(-0.5547, 0.3914, -0.7342);
    vec3 X = normalize(cross(vec3(0.25, 1.0, 0.1), P)), Y = cross(P, X);
    vec2 q = vec2(dot(d, X), dot(d, Y)) / 0.17;
    float front = step(0.0, dot(d, P)), r = length(q), day = clamp(uSunIntensity * 0.12, 0.05, 0.6), e = length(q * vec2(1.0, 3.6));
    float ring = smoothstep(1.32, 1.4, e) * smoothstep(2.25, 2.15, e) * (0.45 + 0.55 * noise(vec2(e * 17.0, 3.0))) * front;
    if (r < 1.0) {
      vec3 n = X * q.x + Y * q.y - P * sqrt(1.0 - r * r);
      float band = noise(vec2(q.y * 7.0 + noise(q * 3.0) * 0.8, 4.0)), lit = 0.12 + 0.88 * smoothstep(-0.2, 0.7, dot(n, uSunDir) + 0.35);
      vec3 body = mix(vec3(0.95, 0.55, 0.42), vec3(0.55, 0.36, 0.72), band) * lit * (0.35 + day * 1.5);
      c = mix(c, body + c * 0.35, front * smoothstep(1.0, 0.985, r) * 0.88);
    }
    if (r > 1.0 || q.y < 0.0) c = mix(c, vec3(1.0, 0.82, 0.68) * (0.4 + day * 1.4), ring * 0.62);
  }
  if (uClouds > 0.0 && d.y > 0.01) {
    vec2 p = d.xz / (d.y + 0.12) * 1.3 + uTime * 0.006;
    p += 0.45 * (vec2(noise(p * 1.7 + 3.0), noise(p * 1.7 + 11.0)) - 0.5);
    float th = 0.64 - uClouds * 0.3, n = fbm(p), m = smoothstep(th, th + 0.2, n) * smoothstep(0.015, 0.2, d.y), deep = 0.0;
    vec2 toSun = uSunDir.xz / (uSunDir.y + 0.35) * 0.1;
    for (int i = 1; i < 4; i++) deep += smoothstep(th, th + 0.3, fbm(p + toSun * float(i)));
    float light = exp(-deep * 0.85) * (0.55 + 0.45 * smoothstep(th + 0.45, th, n));
    vec3 shade = mix(uZenith, uHorizon, 0.62) * 0.82, lit = uSunColor * (0.42 + 0.19 * uSunIntensity);
    vec3 cloudColor = mix(shade, lit, light) + uSunColor * pow(max(sun, 0.0), 10.0) * (1.0 - smoothstep(th, th + 0.24, n)) * 0.9; // heller Saum
    c = mix(c, cloudColor, m * 0.92);
    float veil = smoothstep(0.42, 0.8, fbm(d.xz / (d.y + 0.3) * vec2(0.9, 3.2) + 40.0 + uTime * 0.002)) * smoothstep(0.05, 0.4, d.y) * uClouds; // Schleierwolken
    c = mix(c, mix(uHorizon, uSunColor, 0.4) * 1.05, veil * 0.35 * (1.0 - m));
  }
  oColor = vec4(min(c, vec3(40.0)), 1.0);
}`],

  ssao: pass(`${SKY}
uniform sampler2D uGBuffer; uniform vec4 uProjInfo;
layout(location=0) out vec4 oColor;
vec3 viewPos(vec2 uv, float z) { return vec3((uv * 2.0 - 1.0) * uProjInfo.xy * z, -z); }
void main() {
  vec4 g = textureLod(uGBuffer, vUv, 0.0);
  if (g.w > 1400.0) { oColor = vec4(1.0); return; }
  vec3 p = viewPos(vUv, g.w);
  float radius = 0.9, phi = ign(gl_FragCoord.xy) * 6.2831853, sum = 0.0;
  vec2 r = min(radius / (uProjInfo.xy * g.w * 2.0), vec2(0.2));
  for (int i = 0; i < 14; i++) {
    float a = float(i) * 2.399963 + phi, l = sqrt((float(i) + 0.5) / 14.0);
    vec2 uv = vUv + vec2(cos(a), sin(a)) * l * r;
    vec3 v = viewPos(uv, textureLod(uGBuffer, uv, 0.0).w) - p;
    float d2 = dot(v, v);
    sum += max(dot(v, g.xyz) - 0.02 - 0.002 * g.w, 0.0) / (d2 + 0.02) * max(1.0 - d2 / (radius * radius), 0.0);
  }
  oColor = vec4(vec3(pow(clamp(1.0 - sum * 2.2 / 14.0, 0.0, 1.0), 1.6)), 1.0);
}`),

  ssaoBlur: pass(`
uniform sampler2D uSource, uGBuffer;
layout(location=0) out vec4 oColor;
void main() {
  vec2 t = 1.0 / vec2(textureSize(uSource, 0));
  float z = textureLod(uGBuffer, vUv, 0.0).w, sum = 0.0, w = 0.0;
  for (int x = -2; x < 2; x++) for (int y = -2; y < 2; y++) {
    vec2 uv = vUv + (vec2(x, y) + 0.5) * t;
    float k = exp(-abs(textureLod(uGBuffer, uv, 0.0).w - z) * 8.0 / (1.0 + z * 0.1)) + 1e-4;
    sum += textureLod(uSource, uv, 0.0).r * k; w += k;
  }
  oColor = vec4(vec3(sum / w), 1.0);
}`),

  // Lichtstrahlen: Raymarching durch die Schattenkaskaden
  volumetric: pass(`${SKY}${SHADOW}
uniform sampler2D uGBuffer; uniform vec4 uProjInfo; uniform mat4 uInvView; uniform vec3 uCamera;
uniform float uSunIntensity, uVolumetric;
layout(location=0) out vec4 oColor;
void main() {
  float z = min(textureLod(uGBuffer, vUv, 0.0).w, 70.0);
  vec3 v = mat3(uInvView) * vec3((vUv * 2.0 - 1.0) * uProjInfo.xy, -1.0);
  float cosT = dot(normalize(v), uSunDir), g = 0.7;
  float phase = (1.0 - g * g) / (12.566 * pow(1.0 + g * g - 2.0 * g * cosT, 1.5)) + 0.02;
  float sum = 0.0, stepLen = z / 20.0, j = ign(gl_FragCoord.xy);
  for (int i = 0; i < 20; i++) {
    float d = (float(i) + j) * stepLen;
    sum += shadowAt(uCamera + v * d, vec3(0.0), d, false) * exp(-d * 0.02);
  }
  oColor = vec4(uSunColor * uSunIntensity * phase * sum * stepLen * length(v) * uVolumetric * 0.02, 1.0);
}`),

  bloomDown: pass(`
uniform sampler2D uSource; uniform bool uFirst;
layout(location=0) out vec4 oColor;
vec3 s(vec2 o) {
  vec3 c = textureLod(uSource, vUv + o / vec2(textureSize(uSource, 0)), 0.0).rgb;
  return uFirst ? c / (1.0 + max(c.r, max(c.g, c.b)) * 0.05) : c; // einzelne sehr helle Pixel dämpfen
}
void main() {
  vec3 c = s(vec2(0)) * 0.125;
  c += (s(vec2(-1, -1)) + s(vec2(1, -1)) + s(vec2(-1, 1)) + s(vec2(1, 1))) * 0.125;
  c += (s(vec2(-2, 0)) + s(vec2(2, 0)) + s(vec2(0, -2)) + s(vec2(0, 2))) * 0.0625;
  c += (s(vec2(-2, -2)) + s(vec2(2, -2)) + s(vec2(-2, 2)) + s(vec2(2, 2))) * 0.03125;
  oColor = vec4(c, 1.0);
}`),

  bloomUp: pass(`
uniform sampler2D uSource;
layout(location=0) out vec4 oColor;
void main() {
  vec2 t = 1.0 / vec2(textureSize(uSource, 0));
  vec3 c = vec3(0.0);
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++)
    c += textureLod(uSource, vUv + vec2(x, y) * t, 0.0).rgb * float((2 - abs(x)) * (2 - abs(y)));
  oColor = vec4(c / 16.0, 1.0);
}`),

  // Halme entstehen ohne Eckpunktdaten: 7 Punkte je Halm, Instanzdaten aus grassCell()
  grass: [`${HEAD}${SKY}${NOISE}
layout(location=0) in vec4 aBlade; // Fußpunkt, Zufall
layout(location=1) in vec4 aInfo;  // Bodennormale xz, Höhe, Farbton (über 2: Blüte)
uniform mat4 uViewProj, uView;
uniform vec3 uCamera, uOffset, uGrassColor, uGrassTip;
uniform float uTime, uWind, uGrassDistance;
uniform vec4 uPush[8]; // Figuren drücken Gras zur Seite: Ort, Radius
out vec3 vWorld, vN, vColor; out float vDepth, vT;
void main() {
  vec3 base = aBlade.xyz + uOffset;
  float r = aBlade.w, dist = distance(base, uCamera), fade = 1.0 - smoothstep(0.6, 1.0, dist / uGrassDistance);
  float t = float(gl_VertexID / 2) / 3.0, side = gl_VertexID == 6 ? 0.0 : float(gl_VertexID % 2) * 2.0 - 1.0;
  bool flower = aInfo.w > 1.5;
  float H = aInfo.z * fade * (flower ? 1.25 : 1.0), a = r * 43.98;
  vec2 dir = vec2(cos(a), sin(a)), wind = vec2(0.8, 0.6);
  float gust = noise(base.xz * 0.07 - wind * uTime * 0.9), flutter = sin(uTime * 4.0 + r * 40.0 + base.x) * 0.07;
  vec2 bend = dir * (0.12 + 0.4 * fract(r * 17.0)) + wind * uWind * (gust * gust * 1.5 + flutter);
  for (int i = 0; i < 8; i++) {
    vec2 d = base.xz - uPush[i].xz;
    float k = clamp(1.0 - length(d) / max(uPush[i].w, 0.001), 0.0, 1.0) * step(abs(base.y - uPush[i].y), 1.5);
    bend += normalize(d + 1e-4) * k * 2.2;
    H *= 1.0 - 0.45 * k;
  }
  float curve = min(length(bend), 1.6);
  vec3 p = base + vec3(bend.x, 0.0, bend.y) * t * t * H * 0.8;
  p.y += H * t * (1.0 - 0.28 * curve * t);
  float width = (0.019 + 0.014 * fract(r * 7.0)) * (1.0 + dist * 0.1) * (1.0 - t * 0.75);
  if (flower && gl_VertexID > 3) width = 0.024 * (1.0 + dist * 0.03);
  p += vec3(-dir.y, 0.0, dir.x) * side * width * step(0.01, fade);
  float hue = fract(aInfo.w);
  vColor = mix(uGrassColor * 0.62, uGrassTip, t * t * 0.6 + t * 0.3) * (0.75 + 0.5 * hue) * mix(vec3(1.0), vec3(1.25, 1.05, 0.7), noise(base.xz * 0.21) * 0.5);
  if (flower && t > 0.6) vColor = hue < 0.33 ? vec3(0.85, 0.8, 0.7) : hue < 0.66 ? vec3(0.85, 0.55, 0.05) : vec3(0.5, 0.12, 0.6);
  vec3 ground = vec3(aInfo.x, sqrt(max(0.0, 1.0 - dot(aInfo.xy, aInfo.xy))), aInfo.y);
  vN = normalize(ground + vec3(dir.x, 0.0, dir.y) * 0.45);
  vWorld = p; vT = t;
  vDepth = -(uView * vec4(p, 1.0)).z;
  gl_Position = uViewProj * vec4(p, 1.0);
}`, `${HEAD}${SKY}${NOISE}${SHADOW}${FOG}
in vec3 vWorld, vN, vColor; in float vDepth, vT;
uniform vec3 uCamera; uniform float uSunIntensity, uAmbient, uFogDensity, uTime;
uniform int uLightCount; uniform vec4 uLightPos[32]; uniform vec4 uLightColor[32];
layout(location=0) out vec4 oColor;
void main() {
  vec3 N = normalize(vN), V = normalize(uCamera - vWorld);
  float shadow = shadowAt(vWorld, vec3(0.0, 1.0, 0.0), vDepth, false) * cloudShade(vWorld.xz, uTime), ao = 0.4 + 0.6 * vT;
  float through = pow(max(dot(-V, uSunDir), 0.0), 4.0) * vT;
  vec3 light = uSunColor * uSunIntensity * shadow * (max(dot(N, uSunDir), 0.0) * 0.8 + 0.12 + through * 1.4) / 3.14159;
  light += skyColor(N, 1.0) * uAmbient;
  for (int i = 0; i < uLightCount; i++) {
    vec3 d = uLightPos[i].xyz - vWorld;
    float d2 = dot(d, d), k = clamp(1.0 - pow(d2 / (uLightPos[i].w * uLightPos[i].w), 2.0), 0.0, 1.0);
    light += uLightColor[i].rgb * k * k / (d2 + 0.25) * 0.2;
  }
  oColor = vec4(applyFog(vColor * light * ao, V, vDepth, vWorld.y, uFogDensity), 1.0);
}`],

  // Wasser: Wellen, Brechung mit Tiefenfarbe, Spiegelung, Schaum an Ufern
  water: [`${HEAD}${WAVES_GLSL}
layout(location=0) in vec3 aPos;
uniform mat4 uViewProj, uView;
uniform vec3 uSnap; uniform vec4 uWaterRect; // Mitte, halbe Größe, Höhe
uniform float uTime, uWaves;
out vec3 vWorld; out float vDepth;
void main() {
  vec2 p = aPos.xz * 60.0 + pow(abs(aPos.xz), vec2(5.0)) * sign(aPos.xz) * 1340.0 + uSnap.xz;
  p = clamp(p, uWaterRect.xy - uWaterRect.z, uWaterRect.xy + uWaterRect.z);
  vWorld = vec3(p.x, uWaterRect.w + waves(p, uTime, uWaves).y, p.y);
  vDepth = -(uView * vec4(vWorld, 1.0)).z;
  gl_Position = uViewProj * vec4(vWorld, 1.0);
}`, waterFragment('')],

  river: [`${HEAD}
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal; // Fließrichtung x, Schaum, Fließrichtung z
layout(location=2) in vec2 aUv;
uniform mat4 uViewProj, uView; uniform vec3 uOffset;
out vec3 vWorld, vFlow; out vec2 vPath; out float vDepth;
void main() {
  vWorld = aPos + uOffset; vFlow = aNormal; vPath = aUv;
  vDepth = -(uView * vec4(vWorld, 1.0)).z;
  gl_Position = uViewProj * vec4(vWorld, 1.0);
}`, waterFragment('#define RIVER')],

  // Regen und Schnee: Teilchen in einem Kasten, der mit der Kamera mitwandert
  weather: [`${HEAD}
uniform mat4 uViewProj, uView; uniform vec3 uCamera; uniform float uTime, uWind; uniform bool uIsSnow;
out vec2 vP; out float vFade;
float h(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
void main() {
  float id = float(gl_InstanceID);
  vec3 size = vec3(28.0, 18.0, 28.0), seed = vec3(h(id), h(id + 0.37), h(id + 0.71)) * size;
  vec3 v = uIsSnow ? vec3(0.8 * uWind, -1.5 - h(id + 0.2), 0.5 * uWind) : vec3(2.2 * uWind, -19.0 - 4.0 * h(id + 0.2), 1.4 * uWind);
  vec3 p = seed + v * uTime;
  if (uIsSnow) p.xz += vec2(sin(uTime * 1.3 + id), cos(uTime + id * 1.7)) * 0.5;
  p = mod(p - uCamera, size) - size * 0.5 + uCamera;
  vP = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  vec3 right = vec3(uView[0].x, uView[1].x, uView[2].x), up = uIsSnow ? vec3(uView[0].y, uView[1].y, uView[2].y) : normalize(v);
  p += uIsSnow ? (right * vP.x + up * vP.y) * 0.035 : right * vP.x * 0.006 + up * vP.y * 0.32;
  float d = distance(p, uCamera);
  vFade = smoothstep(0.6, 2.0, d) * (1.0 - smoothstep(10.0, 14.0, d));
  gl_Position = uViewProj * vec4(p, 1.0);
}`, `${HEAD}${SKY}
in vec2 vP; in float vFade; uniform bool uIsSnow; uniform float uAmbient;
layout(location=0) out vec4 oColor;
void main() {
  float a = uIsSnow ? smoothstep(1.0, 0.2, length(vP)) * 0.85 : (1.0 - vP.x * vP.x) * (1.0 - vP.y * vP.y) * 0.32;
  oColor = vec4(skyColor(vec3(0.0, 1.0, 0.0), 1.0) * uAmbient * (uIsSnow ? 1.6 : 1.3) + 0.02, a * vFade);
}`],

    composite: pass(`${SKY}
uniform sampler2D uGBuffer; uniform vec4 uUnder; // Farbe unter Wasser, Dichte (0 = über Wasser)
uniform sampler2D uSource, uBloom, uVolume;
uniform float uExposure, uBloomStrength, uTime; uniform bool uUseVolume;
layout(location=0) out vec4 oColor;
vec3 aces(vec3 x) {
  x = mat3(0.59719, 0.076, 0.0284, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * x;
  x = (x * (x + 0.0245786) - 0.000090537) / (x * (0.983729 * x + 0.4329510) + 0.238081);
  return clamp(mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * x, 0.0, 1.0);
}
void main() {
  vec2 uv = vUv;
  if (uUnder.w > 0.0) uv = clamp(uv + vec2(sin(uv.y * 14.0 + uTime * 1.7), cos(uv.x * 12.0 + uTime * 1.4)) * 0.003, 0.0, 1.0);
  vec3 c = textureLod(uSource, uv, 0.0).rgb;
  vec2 px = 1.0 / vec2(textureSize(uSource, 0));
  vec3 n0 = textureLod(uSource, uv + vec2(px.x, 0.0), 0.0).rgb, n1 = textureLod(uSource, uv - vec2(px.x, 0.0), 0.0).rgb, n2 = textureLod(uSource, uv + vec2(0.0, px.y), 0.0).rgb, n3 = textureLod(uSource, uv - vec2(0.0, px.y), 0.0).rgb;
  vec3 lo = min(c, min(min(n0, n1), min(n2, n3))), hi = max(c, max(max(n0, n1), max(n2, n3)));
  c = clamp(c + (c - (n0 + n1 + n2 + n3) * 0.25) * 0.55, lo, hi);
  if (uUnder.w > 0.0) c = mix(uUnder.rgb, c * vec3(0.7, 0.95, 1.0), exp(-textureLod(uGBuffer, uv, 0.0).w * uUnder.w));
  if (uUseVolume) {
    vec2 t = 1.0 / vec2(textureSize(uVolume, 0));
    vec3 v = vec3(0.0);
    for (int x = -2; x < 2; x++) for (int y = -2; y < 2; y++) v += textureLod(uVolume, vUv + (vec2(x, y) + 0.5) * t, 0.0).rgb;
    c += v / 16.0;
  }
  c = mix(c, textureLod(uBloom, vUv, 0.0).rgb, uBloomStrength);
  vec2 q = vUv - 0.5;
  c = aces(c * uExposure * 1.3 * (1.0 - dot(q, q) * 0.45));
  c = pow(c, vec3(1.0 / 2.2));
  float grey = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = clamp(mix(vec3(grey), c, 1.14 - 0.1 * grey), 0.0, 1.0);
  c = mix(c, c * c * (3.0 - 2.0 * c), 0.22);
  c = c + (hash12(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) / 128.0;
  oColor = vec4(c, 1.0);
}`),

  particles: [`${HEAD}
layout(location=0) in vec4 aPosSize;
layout(location=1) in vec4 aColor;
uniform mat4 uViewProj, uView;
out vec2 vP; out vec4 vColor; out float vDepth;
void main() {
  vP = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  vec3 right = vec3(uView[0].x, uView[1].x, uView[2].x), up = vec3(uView[0].y, uView[1].y, uView[2].y);
  vec3 w = aPosSize.xyz + (right * vP.x + up * vP.y) * aPosSize.w;
  vColor = aColor;
  vDepth = -(uView * vec4(w, 1.0)).z;
  gl_Position = uViewProj * vec4(w, 1.0);
}`, `${HEAD}
in vec2 vP; in vec4 vColor; in float vDepth;
uniform sampler2D uGBuffer; uniform vec2 uViewport;
layout(location=0) out vec4 oColor;
void main() {
  float r = max(1.0 - dot(vP, vP), 0.0);
  float soft = clamp((texture(uGBuffer, gl_FragCoord.xy / uViewport).w - vDepth) * 3.0, 0.0, 1.0);
  oColor = vec4(vColor.rgb * vColor.a * r * r * soft, 0.0);
}`],
};
