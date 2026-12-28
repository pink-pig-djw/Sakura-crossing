import * as THREE from 'three';
import { NOISE, LINES, PATTERNS, LIGHTING } from './glsl.js';

// Global uniforms shared by reference across every material; the time-of-day
// system writes into these once per frame.
export const G = {
  uTime: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0.2, 0.8, 0.5).normalize() },
  uSunColor: { value: new THREE.Color(0.66, 0.6, 0.42) },
  uSkyAmb: { value: new THREE.Color(0.46, 0.52, 0.78) },
  uGroundAmb: { value: new THREE.Color(0.42, 0.4, 0.42) },
  uHazeColor: { value: new THREE.Color(0.7, 0.82, 0.93) },
  uSunGlow: { value: new THREE.Color(0.3, 0.25, 0.15) },
  uHazeDensity: { value: 0.0016 },
  uNight: { value: 0 },
  uZenith: { value: new THREE.Color(0.1, 0.25, 0.75) },
  uHorizon: { value: new THREE.Color(0.65, 0.8, 0.95) },
  // at the two ends of the day: the sky's middle band (and how much of it shows), the horizon
  // away from the sun, and the glow of the sunset side on whatever faces it (see LIGHTING)
  uSkyMid: { value: new THREE.Color(0.8, 0.8, 0.8) },
  uMidK: { value: 0 },
  uHorizonOpp: { value: new THREE.Color(0.65, 0.8, 0.95) },
  uSideFill: { value: new THREE.Color(0, 0, 0) },
  uCloudLit: { value: new THREE.Color(1, 1, 1) },
  uCloudShade: { value: new THREE.Color(0.6, 0.65, 0.85) },
  uStars: { value: 0 },
  uMoonDir: { value: new THREE.Vector3(-0.3, 0.5, 0.4).normalize() },
  uSunDisk: { value: 1 },
  uWaterDeep: { value: new THREE.Color(0.02, 0.18, 0.4) },
  uWaterShallow: { value: new THREE.Color(0.1, 0.55, 0.6) },
  uTide: { value: 0 },
  uWind: { value: new THREE.Vector2(0.8, 0.3) },
  // painted light & shade (see LIGHTING): shadow hue and richness, light dominance
  uShadowTint: { value: new THREE.Color(1, 1, 1) },
  uShadowSat: { value: 1.2 },
  uAmbLit: { value: 0.85 },
  // compositing (see pipeline.js), keyed by the time of day
  uCornerTint: { value: new THREE.Color(0.62, 0.66, 0.8) },
  uDiffuse: { value: 0.3 },
  uTopTint: { value: new THREE.Color(0.88, 0.92, 1.0) },
  uShadowTone: { value: new THREE.Color(0.012, 0.0, 0.04) },
  uLightTone: { value: new THREE.Color(0.02, 0.012, -0.015) },
  // the weather (systems/weather.js): rain falling now, how wet the ground is, overcast,
  // the rainbow after; and the rain map (render/rainmap.js): the highest surface over every
  // spot of the town, so the rain, the splashes and the wet stop under roofs
  uRain: { value: 0 },
  uWet: { value: 0 },
  uOvercast: { value: 0 },
  uRainbow: { value: 0 },
  uRainMap: { value: emptyRainMap() },
  uRainRect: { value: new THREE.Vector4(0, 0, 1, 1) }, // x0, z1, 1 / width, -1 / depth
  uRainRange: { value: new THREE.Vector2(-60, 400) }, // heights: y0 + v * span
  // her boat on the sea (systems/boat.js): x, z, the sine and cosine of its heading; the sea is
  // not drawn inside its hull (coast.js), whose half-breadths at the waterline these are, from
  // the transom to the stem
  uBoat: { value: new THREE.Vector4(1e5, 1e5, 0, 1) },
  uBoatHull: { value: new Array(17).fill(0) },
  // the sea's mirror (render/reflection.js): its texture, the matrix from the world into it,
  // whether it was drawn this frame; uReflPass is 1 while it is being drawn
  uReflMap: { value: null },
  uReflMat: { value: new THREE.Matrix4() },
  uReflOn: { value: 0 },
  uReflTexel: { value: new THREE.Vector2(1 / 16, 1 / 16) }, // (one texel of it)
  uReflPass: { value: 0 },
  // 凪ノ島's sea floor (world/island.js): heights over its box (x0, z0, 1 / width, 1 / depth)
  uIsleMap: { value: emptyRainMap() },
  // the light of the room the protagonist is in at home (lamps on, out, asleep): characters lit
  // by a room take its colour (systems/home.js); white elsewhere
  uRoomLight: { value: new THREE.Color(1, 1, 1) },
  // the town's lamps (render/lamps.js): their data, the grid of cells listing those that reach
  // into each, the grid's place (x0, z0, 1 / cell size, cells across) and rows, how many lamps
  uLampData: { value: emptyLampTexture() },
  uLampCells: { value: emptyLampTexture() },
  uLampGrid: { value: new THREE.Vector4(0, 0, 1, 0) },
  uLampRows: { value: 0 },
  uLampCount: { value: 0 },
  uIsleRect: { value: new THREE.Vector4(1e6, 1e6, 1e-6, 1e-6) },
};

function emptyLampTexture() {
  const t = new THREE.DataTexture(new Float32Array(4), 1, 1, THREE.RGBAFormat, THREE.FloatType);
  t.needsUpdate = true;
  return t;
}

function emptyRainMap() {
  const t = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  t.needsUpdate = true;
  return t;
}

const VERT_COMMON = /* glsl */ `
#include <common>
#include <shadowmap_pars_vertex>
attribute float pattern;
varying vec3 vColor;
varying vec2 vUv;
varying float vPattern;
varying vec3 vWorldPos;
varying vec3 vNormalW;
`;

// Drawn a little nearer than it is, along the line of sight, so that one surface wins over
// another in the same plane. (Not polygonOffset: that grows with the slope of a face, and one
// seen nearly edge-on, a shelf board or a road far off, was pulled metres forward, through the
// wall or over the wheels of the cars in front of it.)
const NEARER = (share) => /* glsl */ `
  {
    float eye = max(length(mvPosition.xyz), 0.3);
    gl_Position = projectionMatrix * vec4(mvPosition.xyz * (1.0 - (${share})), 1.0);
  }
`;

const VERT_MAIN = /* glsl */ `
  #include <beginnormal_vertex>
  #include <defaultnormal_vertex>
  #include <begin_vertex>
  #include <project_vertex>
  #include <worldpos_vertex>
  #include <shadowmap_vertex>
  vec4 wpos = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    wpos = instanceMatrix * wpos;
  #endif
  wpos = modelMatrix * wpos;
  vWorldPos = wpos.xyz;
  vNormalW = normalize((vec4(transformedNormal, 0.0) * viewMatrix).xyz);
  #ifdef USE_COLOR
    vColor = color;
  #else
    vColor = vec3(1.0);
  #endif
  #ifdef USE_INSTANCING_COLOR
    vColor *= instanceColor;
  #endif
  vUv = uv;
  vPattern = pattern;
`;

const FRAG_HEAD = /* glsl */ `
#include <common>
#include <packing>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
${NOISE}
${LINES}
${LIGHTING}
uniform float uOutline;
uniform float uSoft;
uniform float uWrap;
// 1 while the sea's reflection is drawn (render/reflection.js): everything there is solid
uniform float uReflPass;
varying vec3 vColor;
varying vec2 vUv;
varying float vPattern;
varying vec3 vWorldPos;
varying vec3 vNormalW;
`;

function lightsUniforms() {
  return THREE.UniformsUtils.clone(THREE.UniformsLib.lights);
}

function makeUniforms(extra = {}) {
  const u = lightsUniforms();
  Object.assign(u, G);
  u.uOutline = { value: 1 };
  u.uSoft = { value: 0.03 };
  u.uWrap = { value: 0.0 };
  Object.assign(u, extra);
  return u;
}

// ---------------------------------------------------------------------------
// Main toon material (vertex colored, procedural patterns)
// ---------------------------------------------------------------------------
export function createToonMaterial(opts = {}) {
  const defines = {};
  if (opts.map) defines.USE_TEXMAP = '';
  if (opts.alphaTest) defines.ALPHA_TEST = opts.alphaTest.toFixed(3);
  // cut-outs (signs, wire mesh) blend into the multisampled coverage instead of popping on
  // and off pixel by pixel, which made fine mesh shimmer in the distance
  if (opts.alphaTest && opts.alphaToCoverage) defines.ALPHA_COVERAGE = '';
  if (opts.emissiveFlag || opts.emissiveAll) defines.EMISSIVE_FLAG = '';
  if (opts.emissiveAll) defines.EMISSIVE_ALL = '';
  if (opts.noPattern) defines.NO_PATTERN = '';
  // (a street full of signs: white boxes stay white paper with a lamp behind, only the
  // colours burn, so that they can be read)
  if (opts.softGlow) defines.SOFT_GLOW = '';
  const uniforms = makeUniforms({
    map: { value: opts.map || null },
  });
  uniforms.uOutline.value = opts.outline ?? 1;
  uniforms.uSoft.value = opts.soft ?? 0.03;
  uniforms.uWrap.value = opts.wrap ?? 0.0;

  const mat = new THREE.ShaderMaterial({
    name: opts.name || 'toon',
    alphaToCoverage: !!(opts.alphaTest && opts.alphaToCoverage),
    lights: true,
    vertexColors: true,
    defines,
    uniforms,
    side: opts.side ?? THREE.FrontSide,
    vertexShader: /* glsl */ `
      ${VERT_COMMON}
      void main() {
        ${VERT_MAIN}
      }
    `,
    fragmentShader: /* glsl */ `
      ${FRAG_HEAD}
      ${PATTERNS}
      #ifdef USE_TEXMAP
        uniform sampler2D map;
      #endif
      void main() {
        vec3 albedo = vColor;
        float emis = 0.0;
        #ifdef EMISSIVE_FLAG
          #ifdef EMISSIVE_ALL
            emis = 1.0;
          #else
            emis = vPattern;
          #endif
        #endif
        float cov = 1.0;
        #ifdef USE_TEXMAP
          vec4 tx = texture2D(map, vUv);
          #ifdef ALPHA_TEST
            #ifdef ALPHA_COVERAGE
              cov = clamp((tx.a - ALPHA_TEST) / max(fwidth(tx.a), 1e-4) + 0.5, 0.0, 1.0);
              if (cov <= 0.0) discard;
            #else
              if (tx.a < ALPHA_TEST) discard;
            #endif
          #endif
          albedo *= tx.rgb;
        #else
          #ifndef NO_PATTERN
            albedo = applyPattern(albedo, vPattern, vUv, vWorldPos, vNormalW);
          #endif
        #endif
        vec3 N = normalize(vNormalW);
        if (!gl_FrontFacing) N = -N;
        float wet = wetness(vWorldPos, N);
        float pd = puddle(vWorldPos, N, wet);
        vec3 lit = wet > 0.0 ? wetAlbedo(albedo, wet, pd) : albedo;
        float sh = getShadowMask();
        vec3 col = toonShade(lit, N, sh, uSoft, uWrap);
        #ifdef EMISSIVE_FLAG
          // emis: 0 = none, 0..1 = glows at night (signs), >1 = always glowing (vending machines)
          float glow = emis > 1.5 ? (0.55 + 0.9 * uNight) : emis * uNight * 1.2;
          #ifdef SOFT_GLOW
            float hot = mix(1.45, 0.86, smoothstep(0.25, 0.9, luma(albedo)));
            col = mix(col, albedo * mix(1.0, hot, uNight), clamp(glow, 0.0, 1.0));
          #else
          col = mix(col, albedo * (1.0 + 0.6 * uNight), clamp(glow, 0.0, 1.0));
          col += albedo * max(glow - 1.0, 0.0) * 0.8;
          #endif
        #endif
        col = wetSheen(col, N, vWorldPos, wet, pd);
        #ifdef EMISSIVE_FLAG
          // (a lit board is not lit again by the lamp beside it: its lettering went white)
          col += lampLight(lit, vWorldPos, N, wet, pd) * (1.0 - 0.9 * clamp(glow, 0.0, 1.0));
        #else
          col += lampLight(lit, vWorldPos, N, wet, pd);
        #endif
        col = applyHaze(col, vWorldPos);
        gl_FragColor = vec4(col, max(uOutline, uReflPass) * cov);
      }
    `,
  });
  return mat;
}

// ---------------------------------------------------------------------------
// Windows: sky reflections, curtains, highlight streaks, lit interiors at night
// uv = 0..1 inside the pane, pattern = seed (0..255)
// ---------------------------------------------------------------------------
export function createWindowMaterial() {
  const uniforms = makeUniforms();
  uniforms.uOutline.value = 0.8;
  return new THREE.ShaderMaterial({
    name: 'window',
    lights: true,
    vertexColors: true,
    uniforms,
    vertexShader: /* glsl */ `
      ${VERT_COMMON}
      void main() {
        ${VERT_MAIN}
      }
    `,
    fragmentShader: /* glsl */ `
      ${FRAG_HEAD}
      uniform vec3 uCloudLit;
      void main() {
        float seed = vPattern / 255.0;
        vec2 uv = vUv;
        vec3 N = normalize(vNormalW);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float sh = getShadowMask();
        if (abs(vPattern - 234.0) < 0.5) {
          // a round convex street mirror: the sky, the houses along the street and the road, bent
          vec2 q = uv * 2.0 - 1.0;
          float r2 = dot(q, q);
          if (r2 > 1.0) discard;
          vec3 T = normalize(cross(vec3(0.0, 1.0, 0.0), N) + 1e-5);
          vec3 n2 = normalize(N + (T * q.x + cross(N, T) * q.y) * 0.8);
          vec3 R = reflect(-V, n2);
          float day = 1.0 - uNight * 0.7;
          vec3 light = (uSkyAmb + uSunColor * 0.55) * 1.1;
          vec3 m = mix(uHorizon, uZenith, pow(clamp(R.y, 0.0, 1.0), 0.45));
          float az = atan(R.x, R.z) * 5.5;
          float h1 = hash12(vec2(floor(az), 3.0)), h2 = hash12(vec2(floor(az), 9.0));
          float top = 0.1 + 0.24 * h1;
          vec3 house = mix(vec3(0.86, 0.8, 0.7), h2 > 0.62 ? vec3(0.5, 0.66, 0.44) : vec3(0.72, 0.76, 0.8), step(0.4, h2));
          if (h2 > 0.85) house = vec3(0.98, 0.72, 0.82);
          m = mix(m, house * light, step(R.y, top));
          m = mix(m, house * light * 0.6, step(R.y, top) * step(top - 0.045, R.y));
          m = mix(m, vec3(0.5, 0.51, 0.55) * light, step(R.y, -0.03));
          m = mix(m, vec3(0.85) * light, step(R.y, -0.03) * step(abs(R.y + 0.2), 0.018));
          m *= (0.96 - 0.3 * r2 * r2) * day;
          m += vec3(0.4) * smoothstep(0.03, 0.0, abs(length(q - vec2(-0.12, -0.1)) - 0.78) - 0.025) * step(q.x - q.y, -0.75) * day;
          m = applyHaze(m, vWorldPos);
          gl_FragColor = vec4(m, max(uOutline, uReflPass));
          return;
        }
        // reflected sky gradient (darker toward the bottom like a painted window)
        vec3 refl = mix(uHorizon * 0.55 + vec3(0.03, 0.04, 0.06), uZenith * 0.75 + uHorizon * 0.25, smoothstep(0.0, 1.0, uv.y));
        refl = mix(refl * 0.55, refl, 0.35 + 0.65 * sh);
        // a low sun caught in the pane
        vec3 Rw = reflect(-V, N);
        float glint = pow(max(dot(Rw, uSunDir), 0.0), 14.0) * (1.0 - uNight) * smoothstep(0.42, 0.12, uSunDir.y);
        refl += (uSunGlow * 1.7 + uSunColor * 0.7) * glint;
        // interior color: dark blue-grey
        vec3 inside = vec3(0.08, 0.1, 0.14);
        float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.0);
        vec3 glass = mix(inside, refl, 0.55 + 0.4 * fres);
        // curtains by seed
        float kind = fract(seed * 7.13);
        vec3 curtainCol = mix(vec3(0.92, 0.88, 0.8), vec3(0.75, 0.82, 0.9), fract(seed * 3.7));
        if (fract(seed * 11.0) > 0.7) curtainCol = vec3(0.95, 0.8, 0.78);
        float curtain = 0.0;
        if (kind < 0.35) {
          // two drawn curtains at the sides
          float w = 0.18 + 0.2 * fract(seed * 5.3);
          curtain = 1.0 - smoothstep(w - 0.01, w + 0.01, min(uv.x, 1.0 - uv.x));
        } else if (kind < 0.55) {
          // lace curtain: soft and translucent
          curtain = 0.55;
        } else if (kind < 0.68) {
          // blinds
          curtain = 0.75 * (0.6 + 0.4 * step(0.5, fract(uv.y * 14.0)));
          curtainCol = vec3(0.86, 0.86, 0.82);
        } else if (kind < 0.76) {
          // frosted glass (bathroom)
          curtain = 0.85;
          curtainCol = vec3(0.78, 0.82, 0.86);
        }
        if (vPattern > 99.5 && vPattern < 149.5) {
          // office ribbon glazing: one pane per floor and face; pane size (m) comes in the vertex color
          float Wm = max(vColor.r * 64.0, 0.5), Hm = max(vColor.g * 8.0, 0.5);
          float nb = max(1.0, floor(Wm / 1.3 + 0.5));
          float bx = uv.x * nb;
          float bay = floor(bx);
          float fx = fract(bx);
          float my = uv.y * Hm;
          float aw = fwidth(bx) + 1e-4;
          float mw = 0.035 / (Wm / nb);
          float mull = 1.0 - smoothstep(mw, mw + aw, min(fx, 1.0 - fx));
          float tr = 1.0 - smoothstep(0.03, 0.03 + fwidth(my) + 1e-4, abs(my - (Hm - 0.5)));
          float rnd = hash12(vec2(bay, floor(vWorldPos.y / 3.0)) + seed * 17.0);
          vec3 inside2 = vec3(0.12, 0.15, 0.19);
          // ceiling light rows seen through the glass
          float ceil = smoothstep(Hm - 0.35, Hm - 0.25, my) * (1.0 - smoothstep(Hm - 0.12, Hm - 0.05, my));
          inside2 += vec3(0.5, 0.55, 0.6) * ceil * step(0.5, fract(fx * 2.0 + rnd));
          // blinds pulled down to random heights
          float blind = step(my, Hm) * step(Hm * (1.0 - rnd * 0.8) - 0.2, my);
          vec3 blindCol = vec3(0.82, 0.8, 0.74) * (0.85 + 0.15 * step(0.5, fract(my * 12.0)));
          vec3 refl2 = mix(uHorizon * 0.6 + vec3(0.04, 0.05, 0.07), uZenith * 0.7 + uHorizon * 0.3, clamp((vWorldPos.y - 3.0) / 30.0, 0.0, 1.0));
          refl2 = mix(refl2 * 0.6, refl2, 0.3 + 0.7 * sh) + (uSunGlow * 1.7 + uSunColor * 0.7) * glint;
          vec3 c3 = mix(inside2, blindCol * mix(uSkyAmb, uSkyAmb + uSunColor, 0.5 * sh + 0.2), blind * 0.85);
          c3 = mix(c3, refl2, 0.35 + 0.45 * fres);
          // night: about half of the bays lit
          float litO = step(0.45, fract(rnd * 7.31)) * uNight;
          c3 = mix(c3, mix(vec3(0.95, 0.97, 1.0), vec3(1.0, 0.9, 0.72), step(0.7, rnd)) * (1.2 - blind * 0.4), litO * 0.85);
          float st2 = smoothstep(0.06, 0.0, abs(fract((vWorldPos.x + vWorldPos.z) * 0.08 + vWorldPos.y * 0.05 + seed) - 0.3) - 0.03);
          c3 += st2 * uHorizon * 0.18 * (1.0 - uNight);
          c3 = mix(c3, vec3(0.32, 0.34, 0.37) * (0.6 + 0.4 * sh), max(mull, tr));
          c3 = applyHaze(c3, vWorldPos);
          gl_FragColor = vec4(c3, max(uOutline, uReflPass));
          return;
        }
        if (vPattern > 149.5 && vPattern < 199.5) {
          // shop front: lit interior with shelves of goods behind the glass
          // a room about 4.2 m wide, 3 m high and 3.4 m deep behind the pane: the ray goes on
          // through the glass to its back wall, a side, the floor or the ceiling
          const vec3 BOX = vec3(4.2, 3.0, 3.4);
          vec3 rt = normalize(cross(vec3(0.0, 1.0, 0.0), N) + 1e-5);
          vec3 dd = vec3(dot(-V, rt), -V.y, max(dot(V, N), 0.03));
          vec3 p0 = vec3(uv.x * BOX.x, uv.y * BOX.y, 0.0);
          vec3 tt = vec3((dd.x > 0.0 ? BOX.x - p0.x : -p0.x) / (abs(dd.x) < 1e-3 ? 1e-3 : dd.x), (dd.y > 0.0 ? BOX.y - p0.y : -p0.y) / (abs(dd.y) < 1e-3 ? 1e-3 : dd.y), BOX.z / dd.z);
          float th = min(tt.x, min(tt.y, tt.z));
          vec3 hp = p0 + dd * th;
          float style = floor(fract(seed * 23.7) * 4.0);
          vec3 wallC = style < 1.0 ? vec3(0.62, 0.52, 0.42) : style < 2.0 ? vec3(0.78, 0.76, 0.72) : style < 3.0 ? vec3(0.42, 0.5, 0.56) : vec3(0.7, 0.48, 0.44);
          vec3 interior;
          if (th == tt.y) interior = dd.y > 0.0 ? mix(vec3(0.8, 0.78, 0.72), vec3(1.5, 1.45, 1.3), step(abs(fract(hp.z / 1.7) - 0.5), 0.1) * step(abs(fract(hp.x / 1.4) - 0.5), 0.36)) : mix(vec3(0.55, 0.47, 0.38), vec3(0.62, 0.54, 0.45), step(0.5, fract(hp.x)));
          else {
            // shelves of goods along the walls, a lit band over them
            vec2 q = th == tt.z ? hp.xy : vec2(hp.z + 7.0, hp.y);
            vec2 cell = floor(vec2(q.x / 0.27, q.y / 0.52));
            float item = hash12(cell + seed * 37.0), tall = 0.3 + 0.5 * hash12(cell + 4.4);
            vec2 f = fract(vec2(q.x / 0.27, q.y / 0.52));
            float on = step(0.12, f.x) * step(f.y, tall) * step(0.08, f.y) * step(0.3, q.y) * step(q.y, 2.36) * step(0.16, item);
            vec3 goods = mix(vec3(0.95, 0.82, 0.55), vec3(0.5, 0.7, 0.92), step(0.45, item));
            goods = mix(goods, vec3(0.93, 0.5, 0.48), step(0.66, item));
            goods = mix(goods, vec3(0.96, 0.95, 0.9), step(0.84, item));
            interior = mix(wallC * (1.0 - 0.3 * step(f.y, 0.08)), goods * 0.92, on);
            interior *= th == tt.z ? 1.0 : 0.8;
            interior *= 0.8 + 0.3 * smoothstep(0.0, 2.6, q.y);
          }
          // a table of things near the glass
          float tz = 0.75 / dd.z;
          vec3 hz = p0 + dd * tz;
          if (tz < th && hz.x > 0.5 && hz.x < BOX.x - 0.5) {
            float ci = floor(hz.x / 0.42), hh = 0.72 + 0.62 * hash12(vec2(ci, seed * 91.0));
            float gap = step(0.14, fract(hz.x / 0.42));
            if (hz.y < 0.66) interior = wallC * 0.62;
            else if (hz.y < hh && gap > 0.5) {
              float it2 = hash12(vec2(ci + 9.0, seed * 53.0));
              interior = mix(mix(vec3(0.98, 0.72, 0.76), vec3(0.98, 0.9, 0.62), step(0.4, it2)), vec3(0.62, 0.84, 0.86), step(0.72, it2));
            }
          }
          interior *= 0.82 + 0.42 * uNight;
          vec3 c2 = mix(interior, refl, 0.18 + 0.4 * fres);
          float st = smoothstep(0.06, 0.0, abs(fract((uv.x + uv.y * 0.5) * 1.4 + seed) - 0.3) - 0.03);
          c2 += st * uHorizon * 0.25;
          c2 = applyHaze(c2, vWorldPos);
          gl_FragColor = vec4(c2, max(uOutline, uReflPass));
          return;
        }
        if (vPattern > 235.5) {
          // vehicle glass: clear, with seat backs and a bright far window
          curtain = 0.0;
          float seats = step(uv.y, 0.42) * (0.6 + 0.4 * step(0.5, fract(uv.x * 5.0)));
          glass = mix(glass, vec3(0.32, 0.42, 0.52), 0.25);
          glass = mix(glass, vec3(0.28, 0.45, 0.62), seats * 0.7);
          glass = mix(glass, uHorizon * 0.8, smoothstep(0.55, 0.95, uv.y) * 0.35);
        }
        float shade = 0.6 + 0.4 * sh;
        vec3 col = mix(glass, curtainCol * mix(uSkyAmb * 1.2, uSkyAmb + uSunColor, 0.5 * shade), curtain * (1.0 - fres * 0.5));
        // diagonal highlight streaks
        float sx = uv.x + uv.y * 0.55 + seed * 3.0;
        float streak = smoothstep(0.08, 0.0, abs(fract(sx * 0.9) - 0.35) - 0.04) * 0.6;
        streak += smoothstep(0.03, 0.0, abs(fract(sx * 0.9) - 0.5) - 0.01) * 0.4;
        col += streak * uHorizon * 0.35 * (1.0 - curtain * 0.7) * (0.4 + 0.6 * sh) * (1.0 - uNight * 0.8);
        // night: some windows glow warm (never vehicle glass)
        float lit = step(fract(seed * 13.7), 0.55) * uNight * step(vPattern, 235.5);
        vec3 warm = mix(vec3(1.0, 0.72, 0.4), vec3(1.0, 0.86, 0.66), fract(seed * 2.9));
        vec3 litCol = warm * (curtain > 0.0 ? mix(1.3, 0.9, curtain) : 1.1);
        // silhouettes of furniture / curtain folds
        litCol *= 0.8 + 0.2 * sin(uv.x * 18.0 + seed * 20.0);
        col = mix(col, litCol * 1.6, lit);
        col = applyHaze(col, vWorldPos);
        #ifdef BLEND
          gl_FragColor = vec4(col, tx.a);
        #else
          gl_FragColor = vec4(col, max(uOutline, uReflPass));
        #endif
      }
    `,
  });
}

// ---------------------------------------------------------------------------
// Ground (terrain) material: reads a painted ground map (rgb color + alpha type)
// ---------------------------------------------------------------------------
export function createGroundMaterial(groundMap, mapRect) {
  const uniforms = makeUniforms({
    groundMap: { value: groundMap },
    uMapRect: { value: mapRect }, // x0, z0, width, depth
    uMapSize: { value: new THREE.Vector2(groundMap.image.width, groundMap.image.height) },
  });
  uniforms.uOutline.value = 0.55;
  return new THREE.ShaderMaterial({
    name: 'ground',
    lights: true,
    vertexColors: true,
    uniforms,
    vertexShader: /* glsl */ `
      ${VERT_COMMON}
      attribute vec4 patw;
      varying vec4 vPatW;
      void main() {
        ${VERT_MAIN}
        vPatW = patw;
      }
    `,
    fragmentShader: /* glsl */ `
      ${FRAG_HEAD}
      ${PATTERNS}
      varying vec4 vPatW;
      uniform sampler2D groundMap;
      uniform vec4 uMapRect;
      uniform vec2 uMapSize;
      uniform float uTide;
      void main() {
        vec2 muv = (vWorldPos.xz - uMapRect.xy) / uMapRect.zw;
        vec3 albedo = vColor;
        // the ground's kind (grass, rock, sand, gravel) comes as weights, one per kind: a
        // pattern number can't be blended (between grass, 9, and rock, 24, every pattern in
        // between would show), so each point takes one kind, picked by a ragged threshold
        float tot = vPatW.x + vPatW.y + vPatW.z + vPatW.w;
        float r = (vnoise(vWorldPos.xz * 1.3) * 0.6 + vnoise(vWorldPos.xz * 4.7 + 7.0) * 0.4) * tot;
        float pat = r < vPatW.x ? 9.0 : r < vPatW.x + vPatW.y ? 24.0 : r < vPatW.x + vPatW.y + vPatW.z ? 8.0 : 14.0;
        if (muv.x > 0.0 && muv.x < 1.0 && muv.y > 0.0 && muv.y < 1.0) {
          float typ = texelFetch(groundMap, ivec2(muv * uMapSize), 0).a * 255.0;
          if (typ > 0.5) {
            albedo = texture2D(groundMap, muv).rgb;
            pat = floor(typ + 0.5) - 1.0;
          }
        }
        albedo = applyPattern(albedo, pat, vWorldPos.xz, vWorldPos, vNormalW);
        // wet sand near the waterline
        float wet = 1.0 - smoothstep(uTide + 0.05, uTide + 0.45, vWorldPos.y);
        wet *= step(vWorldPos.y, 2.0);
        albedo *= mix(1.0, 0.72, wet);
        vec3 N = normalize(vNormalW);
        float rw = wetness(vWorldPos, N);
        float pd = puddle(vWorldPos, N, rw);
        if (rw > 0.0) albedo = wetAlbedo(albedo, rw, pd);
        float sh = getShadowMask();
        vec3 col = toonShade(albedo, N, sh, uSoft, uWrap);
        col = wetSheen(col, N, vWorldPos, rw, pd);
        col += lampLight(albedo, vWorldPos, N, rw, pd);
        col = applyHaze(col, vWorldPos);
        #ifdef BLEND
          gl_FragColor = vec4(col, tx.a);
        #else
          gl_FragColor = vec4(col, max(uOutline, uReflPass));
        #endif
      }
    `,
  });
}

// ---------------------------------------------------------------------------
// Roads: procedural markings from uv (u across in meters, v along in meters)
// pattern encodes the road style.
// ---------------------------------------------------------------------------
export function createRoadMaterial() {
  const uniforms = makeUniforms();
  uniforms.uOutline.value = 0.5;
  return new THREE.ShaderMaterial({
    name: 'road',
    lights: true,
    vertexColors: true,
    uniforms,
    vertexShader: /* glsl */ `
      ${VERT_COMMON}
      void main() {
        ${VERT_MAIN}
        ${NEARER('min(0.004 + 0.0006 * eye, 0.014)')}
      }
    `,
    fragmentShader: /* glsl */ `
      ${FRAG_HEAD}
      ${PATTERNS}
      // band helper: 1 inside [a,b] across u, anti-aliased
      float band(float u, float a, float b) {
        float fw = max(fwidth(u), 1e-4);
        return smoothstep(a - fw, a + fw, u) * (1.0 - smoothstep(b - fw, b + fw, u));
      }
      void main() {
        int style = int(vPattern + 0.5);
        float u = vUv.x;      // meters from the left edge
        float v = vUv.y;      // meters along
        float W = vColor.r;   // road width encoded in color.r * 20
        W *= 20.0;
        vec3 asphalt = vec3(0.36, 0.37, 0.4);
        vec3 albedo = applyPattern(asphalt, 6.0, vUv, vWorldPos, vNormalW);
        vec3 white = vec3(0.93, 0.93, 0.9);
        vec3 yellow = vec3(0.98, 0.72, 0.12);
        vec3 green = vec3(0.32, 0.62, 0.42);
        float wear = 0.75 + 0.25 * vnoise(vWorldPos.xz * 1.7);
        if (style == 1) {
          // narrow residential lane: white edge lines + concrete gutters
          float gut = 1.0 - band(u, 0.32, W - 0.32);
          albedo = mix(albedo, vec3(0.62, 0.62, 0.6) * (0.92 + 0.1 * vnoise(vWorldPos.xz * 3.0)), gut);
          albedo *= 1.0 - 0.25 * gut * aaLines(v, 0.6, 0.02);
          float e = band(u, 0.45, 0.6) + band(u, W - 0.6, W - 0.45);
          albedo = mix(albedo, white, e * wear);
        } else if (style == 2) {
          // two lane road with dashed white center + green pedestrian strips
          float gut = 1.0 - band(u, 0.3, W - 0.3);
          albedo = mix(albedo, vec3(0.62, 0.62, 0.6), gut);
          float gs = band(u, 0.3, 1.25) + band(u, W - 1.25, W - 0.3);
          albedo = mix(albedo, green * (0.9 + 0.1 * vnoise(vWorldPos.xz * 2.0)), gs * 0.92);
          float e = band(u, 1.25, 1.4) + band(u, W - 1.4, W - 1.25);
          albedo = mix(albedo, white, e * wear);
          float dash = step(fract(v / 9.0), 0.55);
          float c = band(u, W * 0.5 - 0.07, W * 0.5 + 0.07) * dash;
          albedo = mix(albedo, white, c * wear);
        } else if (style == 3) {
          // coastal main road: yellow center line, white edges
          float e = band(u, 0.25, 0.4) + band(u, W - 0.4, W - 0.25);
          albedo = mix(albedo, white, e * wear);
          float c = band(u, W * 0.5 - 0.2, W * 0.5 - 0.06) + band(u, W * 0.5 + 0.06, W * 0.5 + 0.2);
          albedo = mix(albedo, yellow, c * wear);
        } else if (style == 4) {
          // plain intersection asphalt
        } else if (style == 5) {
          // zebra crosswalk (stripes across u)
          float s = step(0.5, fract(u / 0.9 + 0.25));
          float inb = band(v, 0.0, 3.6);
          albedo = mix(albedo, white, s * inb * wear);
        } else if (style == 6) {
          // shotengai colored paving
          vec3 a = vec3(0.6, 0.53, 0.46);
          vec3 b = vec3(0.44, 0.37, 0.36);
          float row = floor(v / 0.3);
          float ux = u + mod(row, 2.0) * 0.3;
          float cell = hash12(vec2(floor(ux / 0.6), row));
          vec3 pv = mix(a, b, step(0.7, cell));
          float stripe = band(u, W * 0.5 - 0.9, W * 0.5 + 0.9);
          pv = mix(pv, vec3(0.66, 0.6, 0.52), stripe * 0.6);
          float l = max(aaLines(v, 0.3, 0.012), aaLines(ux, 0.6, 0.012));
          pv *= 1.0 - 0.16 * l;
          pv *= 0.95 + 0.08 * vnoise(vWorldPos.xz * 0.8);
          albedo = pv;
          // tactile strip
          float ts = band(u, 0.6, 0.9);
          albedo = mix(albedo, yellow * 0.95, ts);
        } else if (style == 7) {
          // sidewalk pavers
          albedo = applyPattern(vec3(0.74, 0.72, 0.7), 22.0, vUv, vWorldPos, vNormalW);
        } else if (style == 8) {
          // rail level crossing: dark rubber panels with white edge
          albedo = vec3(0.24, 0.24, 0.26) * (0.9 + 0.1 * vnoise(vWorldPos.xz * 4.0));
          float l = aaLines(u, 1.0, 0.03);
          albedo *= 1.0 - 0.35 * l;
        } else if (style == 9) {
          // promenade: warm stone tiles
          albedo = applyPattern(vec3(0.6, 0.55, 0.49), 16.0, vUv * 2.0, vWorldPos, vNormalW);
        } else if (style == 10) {
          // riverside path: warm permeable paving with granite edge bands
          vec3 earth = vec3(0.72, 0.64, 0.52) * (0.93 + 0.1 * vnoise(vWorldPos.xz * 0.9));
          float speck = step(0.82, hash12(floor(vWorldPos.xz * 22.0)));
          earth *= 1.0 - 0.12 * speck;
          vec3 granite = applyPattern(vec3(0.66, 0.65, 0.62), 22.0, vUv * 1.5, vWorldPos, vNormalW);
          float edge = 1.0 - band(u, 0.55, W - 0.55);
          albedo = mix(earth, granite, edge);
          // tree pit grates every few meters are drawn as geometry; faint wheel ruts here
          albedo *= 1.0 - 0.05 * band(u, W * 0.5 - 0.9, W * 0.5 - 0.6) - 0.05 * band(u, W * 0.5 + 0.6, W * 0.5 + 0.9);
        } else if (style == 11) {
          // four-lane avenue: white edges, dashed lane lines, yellow center
          float e = band(u, 0.3, 0.45) + band(u, W - 0.45, W - 0.3);
          albedo = mix(albedo, white, e * wear);
          float dash = step(fract(v / 10.0), 0.5);
          float l = band(u, W * 0.25 - 0.07, W * 0.25 + 0.07) + band(u, W * 0.75 - 0.07, W * 0.75 + 0.07);
          albedo = mix(albedo, white, l * dash * wear);
          float c = band(u, W * 0.5 - 0.2, W * 0.5 - 0.07) + band(u, W * 0.5 + 0.07, W * 0.5 + 0.2);
          albedo = mix(albedo, yellow, c * wear);
        } else if (style == 12) {
          // urban two-lane street: white edges + dashed center
          float e = band(u, 0.25, 0.4) + band(u, W - 0.4, W - 0.25);
          albedo = mix(albedo, white, e * wear);
          float dash = step(fract(v / 8.0), 0.5);
          albedo = mix(albedo, white, band(u, W * 0.5 - 0.07, W * 0.5 + 0.07) * dash * wear);
        } else if (style == 13) {
          // city sidewalk: two-tone interlocking blocks with a tactile strip
          float row = floor(v / 0.2);
          float ux = u + mod(row, 2.0) * 0.1;
          float cell = hash12(vec2(floor(ux / 0.2), row));
          vec3 pv = mix(vec3(0.7, 0.68, 0.64), vec3(0.62, 0.5, 0.44), step(0.72, cell));
          pv *= 1.0 - 0.14 * max(aaLines(v, 0.2, 0.012), aaLines(ux, 0.2, 0.012));
          pv *= 0.95 + 0.08 * vnoise(vWorldPos.xz * 0.7);
          albedo = pv;
          float ts = band(u, W * 0.5 - 0.15, W * 0.5 + 0.15);
          albedo = mix(albedo, yellow * 0.92, ts * 0.9);
        } else if (style >= 14) {
          // さくら一周ライン (u across from the left edge, v along the way the loop runs)
          vec3 blue = vec3(0.16, 0.45, 0.82);
          float leaf = vnoise(vWorldPos.xz * 0.55) * vnoise(vWorldPos.xz * 2.3 + 4.1);
          if (style == 14 || style == 18) {
            // mountain road / plateau skyline: asphalt, white edge lines, the blue guide line
            // inside the left one with an arrow every 25 m (the plateau also a yellow centre)
            albedo = applyPattern(vec3(0.33, 0.34, 0.37), 6.0, vUv, vWorldPos, vNormalW);
            float e = band(u, 0.18, 0.32) + band(u, W - 0.32, W - 0.18);
            albedo = mix(albedo, white, e * wear);
            if (style == 18) {
              float c = band(u, W * 0.5 - 0.17, W * 0.5 - 0.05) + band(u, W * 0.5 + 0.05, W * 0.5 + 0.17);
              albedo = mix(albedo, yellow, c * wear);
            }
            albedo = mix(albedo, blue, band(u, 0.42, 0.56) * (0.85 + 0.15 * wear));
            float a = mod(v, 25.0);
            float ax = (u - 0.95) / 0.5;
            float arrow = band(a, 0.0, 1.6) * step(abs(ax - 0.5) * 2.0, 1.0 - a / 1.6);
            albedo = mix(albedo, blue, arrow * 0.9);
            // moss and fallen leaves gather at the edges in the woods
            float edge = 1.0 - band(u, 0.7, W - 0.7);
            albedo = mix(albedo, vec3(0.36, 0.42, 0.26), edge * smoothstep(0.32, 0.6, leaf) * 0.55 * float(style == 14));
          } else if (style == 15) {
            // steep concrete farm road with rings pressed in for grip (the mikan slopes)
            vec3 conc = vec3(0.68, 0.67, 0.63) * (0.92 + 0.1 * vnoise(vWorldPos.xz * 1.3));
            vec2 rc = vec2(u, v) / 0.42;
            vec2 cell = floor(rc) + 0.5;
            float d = length((rc - cell) * 0.42);
            float ring = band(d, 0.11, 0.135);
            conc *= 1.0 - 0.32 * ring * band(u, 0.25, W - 0.25);
            albedo = conc * (1.0 - 0.1 * aaLines(v, 6.0, 0.02));
          } else if (style == 20) {
            // gravel farm track between the paddies: two wheel ruts and grass down the middle
            vec3 grav = vec3(0.6, 0.55, 0.47) * (0.85 + 0.25 * hash12(floor(vWorldPos.xz * 9.0)));
            float mid = band(u, W * 0.5 - 0.42, W * 0.5 + 0.42) * smoothstep(0.25, 0.55, vnoise(vec2(u * 3.0, v * 1.4)));
            float rut = band(u, W * 0.5 - 1.2, W * 0.5 - 0.6) + band(u, W * 0.5 + 0.6, W * 0.5 + 1.2);
            grav *= 1.0 - 0.12 * rut;
            float verge = 1.0 - band(u, 0.25, W - 0.25);
            albedo = mix(grav, vec3(0.42, 0.56, 0.28) * (0.85 + 0.2 * vnoise(vWorldPos.xz * 3.0)), max(mid, verge * 0.85));
          } else if (style == 16) {
            // stone slabs (石畳) under the torii, moss in the joints
            float row = floor(v / 0.55);
            float ux = u + hash12(vec2(row, 7.7)) * 0.6;
            float cellH = hash12(vec2(floor(ux / 0.75), row));
            vec3 stone = mix(vec3(0.62, 0.6, 0.55), vec3(0.5, 0.49, 0.46), cellH) * (0.92 + 0.1 * vnoise(vWorldPos.xz * 2.0));
            float j = max(aaLines(v, 0.55, 0.035), aaLines(ux, 0.75, 0.035));
            albedo = mix(stone, vec3(0.3, 0.4, 0.22), j * 0.85);
            float edge = 1.0 - band(u, 0.2, W - 0.2);
            albedo = mix(albedo, vec3(0.34, 0.42, 0.25), edge * 0.6);
          } else if (style == 17) {
            // harbour concrete: big cast slabs, rust and fish-box stains
            vec3 conc = vec3(0.7, 0.69, 0.66) * (0.9 + 0.12 * vnoise(vWorldPos.xz * 0.6));
            conc *= 1.0 - 0.2 * max(aaLines(vWorldPos.x, 5.0, 0.03), aaLines(vWorldPos.z, 5.0, 0.03));
            conc = mix(conc, vec3(0.55, 0.5, 0.44), smoothstep(0.62, 0.75, vnoise(vWorldPos.xz * 0.35)) * 0.4);
            albedo = mix(conc, blue, band(u, 0.45, 0.59) * 0.9);
          } else if (style == 19) {
            // the hand-dug tunnel's floor: old concrete, damp
            vec3 conc = vec3(0.46, 0.45, 0.42) * (0.85 + 0.2 * vnoise(vWorldPos.xz * 1.1));
            albedo = mix(conc, conc * 0.7, smoothstep(0.55, 0.75, vnoise(vWorldPos.xz * 0.4 + 3.0)));
          } else if (style == 21) {
            // the blue line painted along the promenade, an arrow and a bicycle mark now and then
            albedo = blue;
          }
        }
        vec3 N = normalize(vNormalW);
        // wet: puddles gather along the gutters and in the ruts more than mid-lane
        float rw = wetness(vWorldPos, N);
        float pd = puddle(vWorldPos, N, rw);
        if (rw > 0.0) {
          float edge = (1.0 - band(u, 0.9, W - 0.9)) * float(style <= 3 || style == 11 || style == 12 || style == 14 || style == 18 || style == 20);
          pd = max(pd, edge * smoothstep(0.45, 0.62, vnoise(vWorldPos.xz * 0.35 + 2.0)) * smoothstep(0.4, 0.9, rw));
          albedo = wetAlbedo(albedo, rw, pd);
        }
        float sh = getShadowMask();
        vec3 col = toonShade(albedo, N, sh, uSoft, uWrap);
        col = wetSheen(col, N, vWorldPos, rw, pd);
        col += lampLight(albedo, vWorldPos, N, rw, pd);
        col = applyHaze(col, vWorldPos);
        #ifdef BLEND
          gl_FragColor = vec4(col, tx.a);
        #else
          gl_FragColor = vec4(col, max(uOutline, uReflPass));
        #endif
      }
    `,
  });
}

// ---------------------------------------------------------------------------
// River water: clear, shallow and flowing toward the sea, with drifting sakura
// petals (花筏), foam on the weirs and shadows from banks, bridges and trees.
// color.r = foam, color.g = flow speed scale, color.b = 0 at the walls .. 1 mid-channel
// ---------------------------------------------------------------------------
export function createRiverWaterMaterial() {
  const uniforms = makeUniforms();
  return new THREE.ShaderMaterial({
    name: 'river',
    lights: true,
    vertexColors: true,
    transparent: true,
    depthWrite: true,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.SrcAlphaFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.ZeroFactor,
    uniforms,
    vertexShader: /* glsl */ `
      ${VERT_COMMON}
      void main() {
        ${VERT_MAIN}
      }
    `,
    fragmentShader: /* glsl */ `
      ${FRAG_HEAD}
      void main() {
        vec2 p = vWorldPos.xz;
        float t = uTime;
        float speed = 0.45 + 0.9 * vColor.g;
        float along = p.y - t * speed;
        vec3 V = normalize(cameraPosition - vWorldPos);
        // flowing ripples (stretched across the current)
        vec2 q = vec2(p.x * 0.8, along * 0.45);
        float nx = vnoise(q * 1.3) - 0.5 + (vnoise(q * 3.3 + 7.1) - 0.5) * 0.5;
        float nz = vnoise(q * 1.6 + 3.3) - 0.5 + (vnoise(q * 3.9 + 1.7) - 0.5) * 0.5;
        vec3 N = normalize(vec3(nx * 0.22, 1.0, nz * 0.22));
        float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);
        vec3 R = reflect(-V, N);
        vec3 sky = mix(uHorizon, uZenith, pow(clamp(R.y, 0.0, 1.0), 0.5));
        float sh = getShadowMask();
        float mid = vColor.b;
        // clear green water: the pebbly bed shows through the shallows
        vec3 shallow = vec3(0.3, 0.44, 0.38);
        vec3 deep = vec3(0.1, 0.24, 0.27);
        vec3 body = mix(shallow, deep, smoothstep(0.0, 1.0, mid));
        body *= mix(uSkyAmb * 1.05, uSkyAmb + uSunColor, 0.3 + 0.7 * sh);
        vec3 col = mix(body, sky * (0.55 + 0.45 * sh), 0.08 + 0.42 * fres);
        // painted ripple strokes drifting downstream
        vec3 lift = vec3(0.2, 0.22, 0.22) * (0.4 + 0.6 * sh) * (1.0 - uNight * 0.6);
        col += lift * 0.5;
        // thin light strokes on noise iso-lines, broken into short dashes
        // (whole iso-lines over the wide mouth would read as a contour map)
        float rip = vnoise(vec2(p.x * 0.32, along * 0.85));
        float stroke = smoothstep(0.45, 0.49, abs(fract(rip * 5.0) - 0.5));
        stroke *= smoothstep(0.45, 0.7, vnoise(vec2(p.x * 1.3, along * 2.2) + 4.7));
        col += lift * stroke * 0.6;
        // 花筏: petals drifting with the current, gathering into rafts near the banks
        vec2 pc = vec2(p.x * 3.4, along * 3.4);
        vec2 cell = floor(pc);
        float h = hash12(cell);
        float raft = smoothstep(0.52, 0.8, vnoise(vec2(p.x * 0.2, along * 0.1)) + (1.0 - mid) * 0.2);
        float dens = mix(0.965, 0.55, raft);
        vec2 off = vec2(hash12(cell + 3.1), hash12(cell + 7.7)) - 0.5;
        float ang = hash12(cell + 11.3) * 6.2832;
        vec2 lp = fract(pc) - 0.5 - off * 0.45;
        lp = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * lp;
        float petal = step(dens, h) * smoothstep(0.17, 0.12, length(lp * vec2(1.0, 1.55)));
        vec3 petalCol = mix(vec3(1.0, 0.72, 0.82), vec3(1.0, 0.88, 0.92), hash12(cell + 5.5));
        petalCol *= mix(uSkyAmb * 1.15, uSkyAmb + uSunColor, 0.35 + 0.65 * sh);
        col = mix(col, petalCol, petal * 0.95);
        // white water on the weirs: streaks running with the flow
        float streaks = vnoise(vec2(p.x * 2.4, p.y * 0.35 - t * 1.6)) * 0.65 + vnoise(vec2(p.x * 6.0, p.y * 1.1 - t * 3.0)) * 0.35;
        float foam = clamp(vColor.r * smoothstep(0.42, 0.82, streaks), 0.0, 0.88);
        col = mix(col, col * 1.25 + vec3(0.06), vColor.r * 0.5); // aerated water on the slope
        foam = max(foam, smoothstep(0.08, 0.0, mid) * smoothstep(0.6, 0.85, vnoise(p * 2.2 - vec2(0.0, t))) * 0.45);
        col = mix(col, vec3(0.94, 0.97, 1.0) * mix(uSkyAmb * 1.25, uSkyAmb + uSunColor, 0.4 + 0.6 * sh), foam);
        // sun glitter
        float sd = max(dot(R, uSunDir), 0.0);
        col += (uSunColor * 1.5 + uSunGlow) * pow(sd, 140.0) * 1.6 * sh * (1.0 - uNight);
        col = applyHaze(col, vWorldPos);
        float alpha = mix(0.5, 0.82, mid) + 0.15 * fres;
        alpha = max(alpha, max(foam, petal * 0.95));
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

// ---------------------------------------------------------------------------
// A waterfall: a sheet of water falling over a lip. uv.x across (0..1), uv.y metres down
// from the lip; vColor.r = how far down the sheet reaches (for the foam at its foot)
// ---------------------------------------------------------------------------
export function createFallsMaterial() {
  const uniforms = makeUniforms();
  return new THREE.ShaderMaterial({
    name: 'falls',
    lights: true,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms,
    vertexShader: /* glsl */ `
      ${VERT_COMMON}
      void main() {
        ${VERT_MAIN}
      }
    `,
    fragmentShader: /* glsl */ `
      ${FRAG_HEAD}
      void main() {
        float u = vUv.x, d = vUv.y, H = vColor.r;
        float t = uTime;
        // streaks of white water racing down, stretched as they fall
        float s1 = vnoise(vec2(u * 26.0, d * 0.55 - t * 3.4));
        float s2 = vnoise(vec2(u * 61.0 + 3.0, d * 1.3 - t * 5.2));
        float streak = smoothstep(0.42, 0.78, s1 * 0.65 + s2 * 0.45);
        float sh = getShadowMask();
        vec3 lit = mix(uSkyAmb * 1.1, uSkyAmb + uSunColor, 0.35 + 0.65 * sh);
        vec3 body = vec3(0.55, 0.68, 0.7) * lit;
        vec3 white = vec3(0.93, 0.97, 1.0) * mix(uSkyAmb * 1.25, uSkyAmb + uSunColor, 0.45 + 0.55 * sh);
        vec3 col = mix(body, white, streak * 0.85 + smoothstep(H - 1.6, H, d) * 0.7);
        col = applyHaze(col, vWorldPos);
        // thin and broken at the edges, solid in the middle, frothing at the foot
        float edge = smoothstep(0.0, 0.14, u) * smoothstep(1.0, 0.86, u);
        float alpha = (0.55 + 0.4 * streak) * edge;
        alpha *= 0.75 + 0.25 * vnoise(vec2(u * 8.0, d * 0.3 - t * 2.0));
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.95));
      }
    `,
  });
}

// ---------------------------------------------------------------------------
// Flooded rice paddies (水鏡): still water holding the sky, faint wind ripples, the
// seedlings of a planted field in rows. vColor.g = 1 where planted.
// ---------------------------------------------------------------------------
export function createPaddyMaterial() {
  const uniforms = makeUniforms();
  uniforms.uOutline.value = 0.35;
  return new THREE.ShaderMaterial({
    name: 'paddy',
    lights: true,
    vertexColors: true,
    uniforms,
    vertexShader: /* glsl */ `
      ${VERT_COMMON}
      void main() {
        ${VERT_MAIN}
        ${NEARER('min(0.003 + 0.0005 * eye, 0.01)')}
      }
    `,
    fragmentShader: /* glsl */ `
      ${FRAG_HEAD}
      void main() {
        vec2 p = vWorldPos.xz;
        float t = uTime;
        vec3 V = normalize(cameraPosition - vWorldPos);
        // cat's-paws of wind now and then, otherwise a mirror
        float gust = smoothstep(0.55, 0.85, vnoise(p * 0.05 + vec2(t * 0.05, -t * 0.03)));
        float nx = vnoise(p * 2.1 + vec2(t * 0.6, 0.0)) - 0.5;
        float nz = vnoise(p * 2.3 + vec2(0.0, t * 0.5) + 7.0) - 0.5;
        vec3 N = normalize(vec3(nx * (0.015 + 0.08 * gust), 1.0, nz * (0.015 + 0.08 * gust)));
        float fres = 0.25 + 0.75 * pow(1.0 - max(dot(N, V), 0.0), 3.0);
        vec3 R = reflect(-V, N);
        vec3 sky = mix(uHorizon, uZenith, pow(clamp(R.y, 0.0, 1.0), 0.6));
        float sh = getShadowMask();
        // muddy water over the soil, darker where it is deeper in the middle
        vec3 body = vec3(0.26, 0.24, 0.18) * mix(uSkyAmb * 1.05, uSkyAmb + uSunColor, 0.3 + 0.7 * sh);
        vec3 col = mix(body, sky * (0.75 + 0.25 * sh), clamp(fres, 0.0, 0.92));
        // seedlings in rows (planted fields)
        vec2 g = p / vec2(0.3, 0.22);
        vec2 f = abs(fract(g) - 0.5);
        float dot1 = smoothstep(0.2, 0.08, max(f.x * 1.3, f.y));
        float fade = 1.0 - smoothstep(18.0, 40.0, distance(cameraPosition, vWorldPos));
        col = mix(col, vec3(0.35, 0.52, 0.22) * mix(uSkyAmb * 1.1, uSkyAmb + uSunColor, 0.4 + 0.6 * sh), dot1 * vColor.g * fade * 0.85);
        // the sun's glitter
        float sd = max(dot(R, uSunDir), 0.0);
        col += (uSunColor * 1.5 + uSunGlow) * pow(sd, 220.0) * 2.0 * sh * (1.0 - uNight);
        col = applyHaze(col, vWorldPos);
        gl_FragColor = vec4(col, max(uOutline, uReflPass));
      }
    `,
  });
}

// ---------------------------------------------------------------------------
// Interiors: lit by ceiling lights instead of the sun (shops, stations, the
// subway). Same vertex colors / patterns as the toon material.
// ---------------------------------------------------------------------------
export function createInteriorMaterial(opts = {}) {
  const defines = {};
  if (opts.map) defines.USE_TEXMAP = '';
  if (opts.alphaTest) defines.ALPHA_TEST = opts.alphaTest.toFixed(3);
  if (opts.emissiveFlag) defines.EMISSIVE_FLAG = '';
  const uniforms = makeUniforms({ map: { value: opts.map || null }, uLight: { value: new THREE.Color(opts.light ?? 0xfff8ee) } });
  uniforms.uOutline.value = opts.outline ?? 0.85;
  return new THREE.ShaderMaterial({
    name: opts.name || 'interior',
    lights: true,
    vertexColors: true,
    defines,
    uniforms,
    // A room's ceiling often lies in the plane of the underside of the building above it
    // (a tower on a podium, an upper floor): drawn a hair nearer, the room's surfaces win from
    // inside instead of flickering with the outer shell (from outside they face away, unseen)
    side: opts.side ?? THREE.FrontSide,
    vertexShader: /* glsl */ `
      ${VERT_COMMON}
      void main() {
        ${VERT_MAIN}
        ${NEARER('0.012 / eye')}
      }
    `,
    fragmentShader: /* glsl */ `
      ${FRAG_HEAD}
      ${PATTERNS}
      uniform vec3 uLight;
      #ifdef USE_TEXMAP
        uniform sampler2D map;
      #endif
      void main() {
        vec3 albedo = vColor;
        float emis = 0.0;
        #ifdef USE_TEXMAP
          vec4 tx = texture2D(map, vUv);
          #ifdef ALPHA_TEST
            if (tx.a < ALPHA_TEST) discard;
          #endif
          albedo *= tx.rgb;
          #ifdef EMISSIVE_FLAG
            emis = vPattern;
          #endif
        #else
          albedo = applyPattern(albedo, vPattern, vUv, vWorldPos, vNormalW);
        #endif
        vec3 N = normalize(vNormalW);
        if (!gl_FrontFacing) N = -N;
        // soft top light with a painted two-tone step on faces turned away from it
        vec3 Ld = normalize(vec3(0.35, 0.85, 0.4));
        float ndl = dot(N, Ld);
        float lit = mix(0.72, 0.96, smoothstep(-0.12, 0.12, ndl));
        float up = N.y * 0.5 + 0.5;
        // (short of white, and the walls either side of a corner a shade apart: a white room ran
        // together into one blank glare)
        lit *= 1.0 - 0.075 * abs(N.x);
        vec3 col = albedo * uLight * lit * (0.77 + 0.23 * up);
        // ceilings slightly cooler / darker, like light bouncing from the floor
        col *= mix(vec3(1.0), vec3(0.86, 0.88, 0.95), smoothstep(-0.6, -0.95, N.y));
        col = mix(col, albedo * 1.25, clamp(emis, 0.0, 1.0));
        col = applyHaze(col, vWorldPos);
        #ifdef BLEND
          gl_FragColor = vec4(col, tx.a);
        #else
          gl_FragColor = vec4(col, max(uOutline, uReflPass));
        #endif
      }
    `,
  });
}

// ---------------------------------------------------------------------------
// Clear glass (shop fronts, doors): sky reflection over a see-through pane.
// Keeps the outline mask of whatever is behind it.
// ---------------------------------------------------------------------------
export function createGlassMaterial() {
  const uniforms = makeUniforms();
  return new THREE.ShaderMaterial({
    name: 'glass',
    lights: true,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.SrcAlphaFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
    uniforms,
    vertexShader: /* glsl */ `
      ${VERT_COMMON}
      void main() {
        ${VERT_MAIN}
      }
    `,
    fragmentShader: /* glsl */ `
      ${FRAG_HEAD}
      void main() {
        vec3 N = normalize(vNormalW);
        vec3 V = normalize(cameraPosition - vWorldPos);
        if (dot(N, V) < 0.0) N = -N;
        float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.0);
        vec3 refl = mix(uHorizon, uZenith, 0.35 + 0.4 * clamp(vUv.y, 0.0, 1.0));
        // diagonal highlight streaks across the pane
        float sx = vWorldPos.x * 0.37 + vWorldPos.z * 0.37 + vWorldPos.y * 0.55;
        float streak = smoothstep(0.07, 0.0, abs(fract(sx * 0.5) - 0.3) - 0.05) * 0.5 + smoothstep(0.025, 0.0, abs(fract(sx * 0.5) - 0.45) - 0.008) * 0.35;
        vec3 col = mix(vec3(0.82, 0.9, 0.92), refl, 0.6) + streak * 0.35 * (1.0 - uNight * 0.85);
        float a = 0.1 + 0.42 * fres + streak * 0.22;
        a *= 1.0 - 0.55 * uNight;
        col = applyHaze(col, vWorldPos);
        gl_FragColor = vec4(col, a);
      }
    `,
  });
}

// ---------------------------------------------------------------------------
// Foliage: camera-facing cards around canopy blobs. Attributes:
//   position = card center (world), normal = card normal hint (from canopy center),
//   uv = corner (-1..1), color, pattern = size, `rot` packed in uv2? (we use pattern fraction)
// ---------------------------------------------------------------------------
const FOLIAGE_VERT = /* glsl */ `
  attribute vec3 center;    // canopy (tree) center
  attribute vec4 card;      // x,y = corner offset (-1..1), z = size, w = rotation
  #ifndef DEPTH_ONLY
    varying vec3 vColor;
    varying vec2 vUv;
    varying vec3 vWorldPos;
    varying vec3 vNormalW;
    varying float vSeed;
  #endif
  uniform float uTime;
  uniform vec2 uWind;
  vec3 foliageCenter;
  vec3 foliagePosition(out vec3 nrm) {
    vec3 wp = (modelMatrix * vec4(position, 1.0)).xyz;
    vec3 cw = (modelMatrix * vec4(center, 1.0)).xyz;
    // gentle sway
    float sway = sin(uTime * 1.3 + wp.x * 0.3 + wp.z * 0.2) * 0.06 + sin(uTime * 2.7 + wp.y) * 0.03;
    wp.xz += uWind * sway * clamp((wp.y - cw.y + 3.0) * 0.25, 0.0, 1.0);
    float c = cos(card.w), s = sin(card.w);
    vec2 off = vec2(card.x * c - card.y * s, card.x * s + card.y * c) * card.z;
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vec3 p = wp + right * off.x + up * off.y;
    foliageCenter = wp;
    // blend clump-level roundness with the canopy-level direction: reads as painted clumps
    nrm = normalize(mix(normalize(p - cw), normal, 0.55));
    return p;
  }
`;

export function createFoliageMaterial(tex, opts = {}) {
  const uniforms = makeUniforms({
    map: { value: tex },
    uAmbTint: { value: new THREE.Color(opts.ambTint ?? 0xffffff) },
    uShadeSat: { value: opts.shadeSat ?? 1.0 },
    uLift: { value: opts.lift ?? 1.0 },
    uTrans: { value: opts.trans ?? 0.0 },
    uDetail: { value: new THREE.Vector2(...(opts.detail ?? [0.86, 1.05])) }, // how dark / light the painted flowers or leaves go
    uRelief: { value: opts.relief ?? 0.28 }, // how far they bend the edge of the light
  });
  uniforms.uOutline.value = opts.outline ?? 0.3;
  uniforms.uSoft.value = opts.soft ?? 0.35;
  uniforms.uWrap.value = opts.wrap ?? 0.1;
  const mat = new THREE.ShaderMaterial({
    name: 'foliage',
    lights: true,
    vertexColors: true,
    uniforms,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      #include <common>
      #include <shadowmap_pars_vertex>
      ${FOLIAGE_VERT}
      uniform vec3 uSunDir;
      uniform float uLift;
      void main() {
        vec3 nrm;
        vec3 p = foliagePosition(nrm);
        vec3 objectNormal = nrm;
        vec3 transformedNormal = (viewMatrix * vec4(nrm, 0.0)).xyz;
        vec4 mvPosition = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        // shadow looked up near the card's centre, lifted toward the light by part of the
        // card's size: a whole clump falls in or out of the shade of a roof or another crown
        // (shadow edges follow the clumps instead of cutting straight lines through the
        // canopy), and the outer clumps are not darkened by their own neighbours
        vec4 worldPosition = vec4(mix(p, foliageCenter, 0.8) + uSunDir * card.z * uLift, 1.0);
        #include <shadowmap_vertex>
        vWorldPos = p;
        vNormalW = nrm;
        vColor = color;
        vUv = card.xy * 0.5 + 0.5;
        vSeed = fract(card.w * 3.17);
      }
    `,
    fragmentShader: /* glsl */ `
      ${FRAG_HEAD.replace('varying float vPattern;', '')}
      uniform sampler2D map;
      uniform vec3 uAmbTint;
      uniform float uShadeSat;
      uniform float uTrans;
      uniform vec2 uDetail;
      uniform float uRelief;
      varying float vSeed;
      void main() {
        vec4 t = texture2D(map, vUv);
        if (t.a < 0.5) discard;
        vec3 N = normalize(vNormalW);
        float sh = getShadowMask();
        sh = mix(1.0, sh, 0.8);
        // the texture paints the flowers / leaves; the light falls on the clump as a whole,
        // so the crown reads as clean masses of light and shade rather than a patchwork
        float tv = t.r;
        vec3 albedo = vColor * mix(uDetail.x, uDetail.y, tv);
        float ndl = dot(N, uSunDir) + (tv - 0.8) * uRelief;
        float lam = smoothstep(-uSoft + uWrap, uSoft + uWrap, ndl);
        float L = lam * sh;
        vec3 amb = ambientAt(N) * uAmbTint;
        vec3 lit = albedo * (amb * uAmbLit + uSunColor * 1.04);
        lit += albedo * uSunColor * 0.12 * smoothstep(0.5, 0.7, ndl);
        vec3 shade = max(mix(vec3(luma(albedo)), albedo, uShadeSat), 0.0) * amb * uShadowTint;
        vec3 col = mix(shade, lit, L);
        float band = L * (1.0 - L) * 4.0;
        col += albedo * band * uSunColor * vec3(0.12, 0.04, 0.05);
        // back-lit translucency
        vec3 V = normalize(cameraPosition - vWorldPos);
        float back = pow(max(dot(-V, uSunDir), 0.0), 4.0);
        col += albedo * uSunColor * back * 0.45 * sh;
        // thin petals: daylight filtering through keeps the underside of a crown glowing pink
        col += albedo * uSunColor * uTrans * (1.0 - L) * smoothstep(-0.1, 0.5, uSunDir.y);
        col += lampLight(albedo, vWorldPos, N, 0.0, 0.0);
        col = applyHaze(col, vWorldPos);
        gl_FragColor = vec4(col, max(uOutline, uReflPass));
      }
    `,
  });
  const depth = new THREE.ShaderMaterial({
    name: 'foliageDepth',
    defines: { DEPTH_ONLY: '' },
    uniforms: { map: { value: tex }, uTime: G.uTime, uWind: G.uWind },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      ${FOLIAGE_VERT}
      varying vec2 vUv2;
      void main() {
        vec3 nrm;
        vec3 p = foliagePosition(nrm);
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        vUv2 = card.xy * 0.5 + 0.5;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D map;
      varying vec2 vUv2;
      void main() {
        if (texture2D(map, vUv2).a < 0.5) discard;
        gl_FragColor = vec4(1.0);
      }
    `,
  });
  return { material: mat, depth };
}

// Palm fronds: a painted cut-out over bent strips (coast.js palm); the depth material cuts the
// same shape out of their shadow
export function createFrondMaterial(tex) {
  const material = createToonMaterial({ name: 'frond', map: tex, alphaTest: 0.45, side: THREE.DoubleSide, outline: 0.25, soft: 0.16, wrap: 0.05 });
  const customDepthMaterial = new THREE.ShaderMaterial({
    name: 'frondDepth',
    uniforms: { map: { value: tex } },
    side: THREE.DoubleSide,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform sampler2D map; varying vec2 vUv; void main() { if (texture2D(map, vUv).a < 0.45) discard; gl_FragColor = vec4(1.0); }',
  });
  return { material, customDepthMaterial };
}

// Instanced grass tufts (see world/grass.js): crossed blade cards rooted on the
// ground, swaying at the tips, shrinking into the ground with distance.
export function createGrassMaterial(tex, opts = {}) {
  const uniforms = makeUniforms({ map: { value: tex }, uFar: { value: opts.far ?? 42 }, uValue: { value: new THREE.Vector2(...(opts.value ?? [0.7, 1.12])) }, uPlume: { value: new THREE.Color(opts.plume ?? 0xffffff) } });
  uniforms.uOutline.value = opts.outline ?? 0.0;
  uniforms.uSoft.value = opts.soft ?? 0.25;
  uniforms.uWrap.value = opts.wrap ?? 0.1;
  return new THREE.ShaderMaterial({
    name: 'grass',
    defines: opts.plume ? { PLUME: '' } : {},
    lights: true,
    uniforms,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      #include <common>
      #include <shadowmap_pars_vertex>
      attribute vec4 inst;   // world x, y, z, rotation
      attribute vec4 tint;   // color, scale
      uniform float uTime;
      uniform vec2 uWind;
      uniform float uFar;
      varying vec3 vColor;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vNormalW;
      varying float vFade;
      void main() {
        float c = cos(inst.w), s = sin(inst.w);
        vec3 lp = position * tint.w;
        vec3 wp = inst.xyz + vec3(lp.x * c - lp.z * s, lp.y, lp.x * s + lp.z * c);
        float h = uv.y;
        float ph = uTime * 1.7 + inst.x * 0.37 + inst.z * 0.29;
        float sway = sin(ph) * 0.65 + sin(ph * 2.3 + inst.x) * 0.25;
        wp.xz += (uWind * 0.06 + vec2(0.012, 0.008)) * sway * h * h * tint.w;
        float d = distance(cameraPosition.xz, wp.xz);
        vFade = 1.0 - smoothstep(uFar * 0.6, uFar, d);
        wp.y -= (1.0 - vFade) * h * 0.4 * tint.w;
        vec3 qn = vec3(normal.x * c - normal.z * s, normal.y, normal.x * s + normal.z * c);
        vec3 nrm = normalize(mix(vec3(0.0, 1.0, 0.0), qn, 0.3));
        vec3 transformedNormal = (viewMatrix * vec4(nrm, 0.0)).xyz;
        vec4 worldPosition = vec4(wp, 1.0);
        vec4 mvPosition = viewMatrix * worldPosition;
        gl_Position = projectionMatrix * mvPosition;
        #include <shadowmap_vertex>
        vWorldPos = wp;
        vNormalW = nrm;
        vColor = tint.rgb;
        vUv = uv;
      }
    `,
    fragmentShader: /* glsl */ `
      ${FRAG_HEAD.replace('varying float vPattern;', '')}
      uniform sampler2D map;
      uniform vec2 uValue;
      uniform vec3 uPlume;
      varying float vFade;
      void main() {
        vec4 t = texture2D(map, vUv);
        if (t.a < 0.5) discard;
        if (hash12(floor(gl_FragCoord.xy)) > vFade + 0.02) discard;
        vec3 N = normalize(vNormalW);
        float sh = mix(1.0, getShadowMask(), 0.85);
        // the painted value: as light as the lawn at the root, brighter and yellower at the tips
        vec3 albedo = vColor * mix(uValue.x, uValue.y, t.r) * mix(vec3(1.0), vec3(1.07, 1.03, 0.86), vUv.y);
        #ifdef PLUME
          albedo = mix(albedo, uPlume * mix(0.62, 1.05, t.r), t.g);
        #endif
        vec3 col = toonShade(albedo, N, sh, uSoft, uWrap);
        // against the light the blades glow through (and the plumes most of all)
        vec3 V = normalize(cameraPosition - vWorldPos);
        float back = pow(max(dot(-V, uSunDir), 0.0), 3.0) * sh * vUv.y;
        #ifdef PLUME
          back *= 1.0 + 1.6 * t.g;
        #endif
        col += albedo * uSunColor * back * 0.4 * (1.0 - uNight);
        col += lampLight(albedo, vWorldPos, N, 0.0, 0.0);
        col = applyHaze(col, vWorldPos);
        #ifdef BLEND
          gl_FragColor = vec4(col, tx.a);
        #else
          gl_FragColor = vec4(col, max(uOutline, uReflPass));
        #endif
      }
    `,
  });
}

// ---------------------------------------------------------------------------
// The protagonist's bicycle: the town's toon shading, with the surface kind in the
// `pattern` attribute: 0 matte, 1 glossy paint (a crisp painted highlight), 2 chrome (the sky
// above and the street below in bands, a sharp glint of sun), 3 rubber, 4 lamp lens (glows
// when the lamp is on), 5 reflector, 6 leather (a soft sheen).
// ---------------------------------------------------------------------------
export function createBikeMaterial(opts = {}) {
  const uniforms = makeUniforms({ uLamp: { value: 0 } });
  uniforms.uOutline.value = opts.outline ?? 1;
  uniforms.uSoft.value = 0.05;
  return new THREE.ShaderMaterial({
    name: opts.name || 'bike',
    lights: true,
    vertexColors: true,
    uniforms,
    side: opts.side ?? THREE.FrontSide,
    vertexShader: /* glsl */ `
      ${VERT_COMMON}
      void main() {
        ${VERT_MAIN}
      }
    `,
    fragmentShader: /* glsl */ `
      ${FRAG_HEAD}
      uniform float uLamp;
      void main() {
        vec3 albedo = vColor;
        float kind = vPattern;
        vec3 N = normalize(vNormalW);
        if (!gl_FrontFacing) N = -N;
        vec3 V = normalize(cameraPosition - vWorldPos);
        float sh = getShadowMask();
        vec3 col = toonShade(albedo, N, sh, uSoft, uWrap);
        vec3 R = reflect(-V, N);
        float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.0);
        float day = 1.0 - uNight;
        if (kind > 0.5 && kind < 1.5) {
          // glossy paint
          col += uSunColor * smoothstep(0.86, 0.92, dot(R, uSunDir)) * 0.75 * sh;
          col += mix(uHorizon, uZenith, 0.5) * fres * 0.2 * (0.35 + 0.65 * day);
        } else if (kind > 1.5 && kind < 2.5) {
          // chrome
          float up = R.y;
          vec3 sky = mix(uHorizon, uZenith, smoothstep(0.05, 0.75, up));
          vec3 env = mix(uGroundAmb * 0.7 + vec3(0.025), sky, smoothstep(-0.14, 0.05, up));
          env = mix(env, uHorizon * 1.2 + vec3(0.04), (1.0 - smoothstep(0.0, 0.06, abs(up - 0.02))) * 0.6);
          col = mix(col * 0.45, env * mix(0.6, 1.0, sh), 0.74);
          col += uSunColor * smoothstep(0.955, 0.99, dot(R, uSunDir)) * 2.4 * sh;
        } else if (kind > 2.5 && kind < 3.5) {
          // rubber
          col += uSkyAmb * fres * 0.07;
        } else if (kind > 3.5 && kind < 4.5) {
          // lamp lens
          col = mix(col + uHorizon * 0.25 * fres, albedo * 3.2, uLamp);
        } else if (kind > 4.5 && kind < 5.5) {
          // reflector
          col = mix(col, albedo * (0.75 + 1.2 * uNight), 0.55);
        } else if (kind > 5.5) {
          // leather
          col += uSunColor * smoothstep(0.72, 0.92, dot(R, uSunDir)) * 0.14 * sh;
        }
        col = applyHaze(col, vWorldPos);
        gl_FragColor = vec4(col, max(uOutline, uReflPass));
      }
    `,
  });
}

// Simple unlit material (for emissive bulbs, distant silhouettes ...)
export function createUnlitMaterial(opts = {}) {
  return new THREE.ShaderMaterial({
    name: 'unlit',
    vertexColors: true,
    transparent: !!opts.transparent,
    depthWrite: opts.depthWrite ?? true,
    blending: opts.blending ?? THREE.NormalBlending,
    // (seen in the sea's mirror like anything solid: render/reflection.js)
    uniforms: { uNight: G.uNight, uOutline: { value: opts.outline ?? 0 }, uNightOnly: { value: opts.nightOnly ? 1 : 0 }, uBoost: { value: opts.boost ?? 1 }, uReflPass: G.uReflPass, uReflSolid: { value: opts.transparent ? 0 : 1 } },
    vertexShader: /* glsl */ `
      varying vec3 vColor;
      void main() {
        vColor = color;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uNight;
      uniform float uOutline;
      uniform float uNightOnly;
      uniform float uBoost;
      uniform float uReflPass;
      uniform float uReflSolid;
      varying vec3 vColor;
      void main() {
        float k = mix(1.0, uNight, uNightOnly);
        gl_FragColor = vec4(vColor * uBoost * k, max(uOutline, uReflPass * uReflSolid));
      }
    `,
  });
}

// ---------------------------------------------------------------------------
// Characters (skinned VRM meshes): the town's toon shading with the model's own colour
// texture, a per-material shade colour (warm for skin, cool for cloth, as in the model),
// a soft terminator on the face, a thin rim light, haze and outline weight like the rest
// of the scene. Supports skinning and morph targets (expressions, blinking).
// ---------------------------------------------------------------------------
export function createCharacterMaterial(opts = {}) {
  const uniforms = makeUniforms({
    map: { value: opts.map || null },
    uBase: { value: new THREE.Color(opts.color ?? 0xffffff) },
    uShade: { value: new THREE.Color(opts.shade ?? 0xb9b4d8) },
    uShadeMix: { value: opts.shadeMix ?? 0.6 },
    uRim: { value: opts.rim ?? 0.22 },
    uUnlit: { value: opts.unlit ?? 0 },
    uSelfShadow: { value: opts.selfShadow ?? 1 },
    uTint: { value: opts.tint || new THREE.Color(1, 1, 1) },
    uRecolor: { value: opts.recolor || new THREE.Color(1, 1, 1) },
    uRecolorRef: { value: opts.recolorRef ?? 0.5 },
    uShadeFloor: { value: opts.shadeFloor ?? 0.5 },
    uHeadCenter: { value: new THREE.Vector3() },
    uIndoor: { value: 0 }, // set per character: 1 under a roof (lit by the room, not the sky)
  });
  uniforms.uOutline.value = opts.outline ?? 1;
  uniforms.uSoft.value = opts.soft ?? 0.04;
  uniforms.uWrap.value = opts.wrap ?? 0.0;
  const defines = {};
  if (opts.map) defines.USE_TEXMAP = '';
  // transparent parts (lashes, brows, irises): blended over what is behind, keeping its
  // outline weight in the alpha channel
  const blend = opts.transparent
    ? {
        transparent: true,
        depthWrite: false,
        blending: THREE.CustomBlending,
        blendEquation: THREE.AddEquation,
        blendSrc: THREE.SrcAlphaFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
        blendSrcAlpha: THREE.ZeroFactor,
        blendDstAlpha: THREE.OneFactor,
      }
    : {};
  if (opts.transparent) defines.BLEND = '';
  if (opts.tint) defines.TINT = '';
  if (opts.recolor) defines.RECOLOR = '';
  if (opts.hairRing) defines.HAIR_RING = opts.hairRing.toFixed(3);
  if (opts.faceSphere) defines.FACE_SPHERE = opts.faceSphere.toFixed(3);
  const cut = opts.alphaTest || (opts.transparent ? 0.02 : 0);
  if (cut) defines.ALPHA_TEST = cut.toFixed(3);
  return new THREE.ShaderMaterial({
    name: opts.name || 'character',
    lights: true,
    defines,
    uniforms,
    ...blend,
    side: opts.side ?? THREE.FrontSide,
    vertexShader: /* glsl */ `
      #include <common>
      #include <morphtarget_pars_vertex>
      #include <skinning_pars_vertex>
      #include <shadowmap_pars_vertex>
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vNormalW;
      void main() {
        #include <beginnormal_vertex>
        #include <morphinstance_vertex>
        #include <morphnormal_vertex>
        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        #include <defaultnormal_vertex>
        #include <begin_vertex>
        #include <morphtarget_vertex>
        #include <skinning_vertex>
        #include <project_vertex>
        #include <worldpos_vertex>
        #include <shadowmap_vertex>
        vec4 wpos = modelMatrix * vec4(transformed, 1.0);
        vWorldPos = wpos.xyz;
        vNormalW = normalize((vec4(transformedNormal, 0.0) * viewMatrix).xyz);
        vUv = uv;
      }
    `,
    fragmentShader: /* glsl */ `
      ${FRAG_HEAD.replace('varying vec3 vColor;', '').replace('varying float vPattern;', '')}
      uniform vec3 uBase;
      uniform vec3 uShade;
      uniform float uShadeMix;
      uniform float uRim;
      uniform float uUnlit;
      uniform float uSelfShadow;
      uniform vec3 uTint;
      uniform vec3 uRecolor;
      uniform float uRecolorRef;
      uniform float uShadeFloor;
      uniform vec3 uHeadCenter;
      uniform float uIndoor;
      uniform vec3 uRoomLight;
      #ifdef USE_TEXMAP
        uniform sampler2D map;
      #endif
      void main() {
        vec3 albedo = uBase;
        vec4 tx = vec4(1.0);
        #ifdef USE_TEXMAP
          tx = texture2D(map, vUv);
          #ifdef ALPHA_TEST
            if (tx.a < ALPHA_TEST) discard;
          #endif
          albedo *= tx.rgb;
        #endif
        #ifdef TINT
          // greyscale paint: tint all but the near-white parts
          float lum = dot(albedo, vec3(0.299, 0.587, 0.114));
          albedo = mix(albedo * uTint, albedo, smoothstep(0.72, 0.92, lum));
        #endif
        #ifdef RECOLOR
          // repainted (a passer-by's hair or clothes): the painted light and dark of the
          // texture kept, around the new colour (uRecolorRef: the texture's mean brightness)
          float rl = dot(albedo, vec3(0.299, 0.587, 0.114));
          albedo = clamp(uRecolor * (rl / uRecolorRef), 0.0, 1.0);
        #endif
        vec3 N = normalize(vNormalW);
        if (!gl_FrontFacing) N = -N;
        #ifdef FACE_SPHERE
          // the face is lit as the round head it stands for: the jaw and cheek polygons do not
          // cut the light and shade into odd shapes
          N = normalize(mix(N, normalize(vWorldPos - uHeadCenter), FACE_SPHERE));
        #endif
        vec3 V = normalize(cameraPosition - vWorldPos);
        float sh = mix(1.0, getShadowMask(), uSelfShadow);
        float ndl = dot(N, uSunDir);
        float L = smoothstep(-uSoft + uWrap, uSoft + uWrap, ndl) * sh;
        vec3 amb = ambientAt(N);
        // shadow side: the scene's sky ambient tinted toward the model's shade colour
        float ambLum = dot(amb, vec3(0.299, 0.587, 0.114));
        vec3 shadeCol = mix(amb, uShade * ambLum * 1.25, uShadeMix) * 0.85;
        // model textures are painted at full brightness: keep the lit side below white
        vec3 litCol = (amb + uSunColor) * 0.8;
        // at night the moon and the sky are dim and blue: on figures (as in anime, lit by the
        // street lamps) the light keeps most of its brightness and loses the blue cast, so
        // skin and clothes keep their colours
        float nl = dot(litCol, vec3(0.299, 0.587, 0.114));
        litCol = mix(litCol, max(vec3(nl), vec3(0.6)) * vec3(1.02, 0.98, 0.93), uNight * 0.75);
        float ns = dot(shadeCol, vec3(0.299, 0.587, 0.114));
        shadeCol = mix(shadeCol, vec3(ns) * vec3(1.0, 0.97, 0.95), uNight * 0.6);
        // under a roof: the room's ceiling lights, a soft top light, no sun or sky
        vec3 Ld = normalize(vec3(0.35, 0.85, 0.4));
        float Lin = smoothstep(-0.25, 0.25, dot(N, Ld));
        L = mix(L, Lin, uIndoor);
        litCol = mix(litCol, vec3(0.86, 0.84, 0.8) * uRoomLight, uIndoor);
        shadeCol = mix(shadeCol, vec3(0.86, 0.84, 0.8) * uRoomLight * mix(vec3(1.0), uShade, 0.45) * max(uShadeFloor, 0.72), uIndoor);
        // the shadow side never sinks below a share of the lit side, tinted by the shade
        // colour: skin stays light and warm in the shade of trees and buildings
        shadeCol = max(shadeCol, litCol * mix(vec3(1.0), uShade, 0.45) * uShadeFloor);
        vec3 col = albedo * mix(shadeCol, litCol, L);
        float band = L * (1.0 - L) * 4.0;
        col += albedo * band * uSunColor * vec3(0.16, 0.06, 0.02);
        // thin rim of sky light on the silhouette, stronger on the lit side
        float rim = smoothstep(0.62, 0.95, 1.0 - max(dot(N, V), 0.0));
        col += albedo * rim * uRim * (uSkyAmb * 0.6 + uSunColor * L);
        // back light: with the sun behind the figure, its outline catches the light
        // (the bright rim of hair and shoulders against a low sun)
        float backLit = smoothstep(0.05, 0.7, dot(-V, uSunDir)) * smoothstep(-0.25, 0.25, dot(N, uSunDir) + 0.2);
        col += albedo * rim * uSunColor * backLit * 1.1 * sh * (1.0 - uNight);
        #ifdef HAIR_RING
          // the ring of light round the crown (天使の輪): a band at a height of the head, dipping
          // toward the sides, its edges broken into strands; it turns with the camera like the
          // painted one does, and dims (not out) in the shade
          vec3 hq = vWorldPos - uHeadCenter;
          float hr = length(hq);
          hq /= max(hr, 1e-4);
          vec2 hv = normalize(V.xz + 1e-5), hs = vec2(-hv.y, hv.x);
          float side = atan(dot(hq.xz, hs), dot(hq.xz, hv));
          float he = hq.y + 0.10 * side * side;
          float st = vnoise(vec2(side * 9.0, 2.0)) * 0.55 + vnoise(vec2(side * 26.0, 7.0)) * 0.45;
          float ring = smoothstep(0.0, 0.035, he - (0.60 - 0.10 * st)) * smoothstep(0.0, 0.03, (0.67 + 0.10 * st) - he);
          ring *= (1.0 - smoothstep(0.9, 1.35, abs(side))) * smoothstep(0.24, 0.19, hr);
          col += (albedo * 0.75 + 0.10) * litCol * ring * HAIR_RING * mix(0.4, 1.0, L);
        #endif
        // eyes / highlights read clearly in any light
        col = mix(col, albedo * (0.75 + 0.35 * (1.0 - uNight)), uUnlit);
        col = applyHaze(col, vWorldPos);
        #ifdef BLEND
          gl_FragColor = vec4(col, tx.a);
        #else
          gl_FragColor = vec4(col, max(uOutline, uReflPass));
        #endif
      }
    `,
  });
}
