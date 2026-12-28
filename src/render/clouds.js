import * as THREE from 'three';
import { RNG } from '../core/rng.js';
import { G } from './materials.js';

// Painted anime cumulus: cloud sprites modelled as heaps of puffs (big domes, smaller ones
// budding on them, smaller ones again) placed on the sky dome. A sprite stores which way the
// cloud's surface faces, so the light and shade are painted at run time from where the sun is:
// bright heads and cool folds at noon, one glowing side at sunset.

// texture: R, G = surface direction (right, up), B = openness (0 in folds and at the base),
// A = coverage
function paintCloud(rng, w, h, kind) {
  const base = h * (kind === 'tower' ? 0.1 : 0.16); // (rows from the bottom)
  const puffs = [];
  const add = (x, y, r, px, py, level) => puffs.push({ x, y, r, px, py, level });
  const domes = [];
  if (kind === 'tower') {
    // a towering head: domes piled up, leaning a little, on a wide low skirt
    const lean = rng.range(-0.08, 0.08) * w;
    const cx = w * rng.range(0.44, 0.56);
    for (let l = 0; l < 6; l++) {
      const t = l / 5;
      // (broad shoulders and a round head rather than a cone)
      const half = w * (0.4 - 0.12 * t - 0.12 * t * t * t) * rng.range(0.72, 1.08);
      const n = Math.max(2, Math.round(5 - t * 3));
      for (let i = 0; i < n; i++) {
        const f = n === 1 ? 0 : (i / (n - 1) - 0.5) * 2;
        const r = h * (0.17 - t * 0.03) * rng.range(0.8, 1.25) * (1 - 0.2 * Math.abs(f));
        domes.push({ x: cx + lean * t + f * (half - r * 0.6), y: base + h * 0.05 + t * h * 0.5 - f * f * h * 0.07 + rng.range(-0.03, 0.03) * h, r });
      }
    }
  } else {
    const n = kind === 'small' ? 4 : 8;
    const peak = rng.range(0.3, 0.7);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const c = Math.max(0, 1 - Math.abs(t - peak) * 1.7);
      const r = h * (0.13 + 0.17 * c) * rng.range(0.85, 1.15);
      domes.push({ x: w * (0.12 + t * 0.76), y: base + r * 0.35 + c * h * 0.16, r });
    }
  }
  for (const d of domes) {
    add(d.x, d.y, d.r, 0, 0.25, 0);
    // buds round the upper side, and buds on those
    const n1 = kind === 'small' ? 6 : 8;
    for (let i = 0; i < n1; i++) {
      const a = rng.range(-0.35, Math.PI + 0.35), k = rng.range(0.6, 1.0);
      const r1 = d.r * rng.range(0.28, 0.5);
      const ux = Math.cos(a) * k, uy = Math.sin(a) * k;
      const x1 = d.x + ux * d.r * 0.86, y1 = d.y + uy * d.r * 0.86;
      add(x1, y1, r1, ux, uy, 1);
      for (let j = 0; j < 4; j++) {
        const b = a + rng.range(-1.5, 1.5), m = rng.range(0.5, 1.0);
        add(x1 + Math.cos(b) * r1 * m * 0.9, y1 + Math.sin(b) * r1 * m * 0.9, r1 * rng.range(0.28, 0.5), ux * 0.6 + Math.cos(b) * 0.4, uy * 0.6 + Math.sin(b) * 0.4, 2);
      }
    }
  }
  const N = w * h;
  const Z = new Float32Array(N).fill(-1), nx = new Float32Array(N), ny = new Float32Array(N).fill(0.7), cov = new Float32Array(N);
  for (const p of puffs) {
    // the budding puffs stand out in front of the dome they grow on
    const lift = p.level * p.r * 0.55 + (1 - Math.min(1, Math.hypot(p.px, p.py))) * p.r * (p.level ? 1.2 : 0);
    const x0 = Math.max(1, Math.floor(p.x - p.r - 1)), x1 = Math.min(w - 2, Math.ceil(p.x + p.r + 1));
    const y0 = Math.max(1, Math.floor(p.y - p.r - 1)), y1 = Math.min(h - 2, Math.ceil(p.y + p.r + 1));
    const ph = p.x * 0.37 + p.y * 0.71;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x - p.x, dy = y - p.y;
        const a = Math.atan2(dy, dx);
        // (an outline drawn by hand, not with a compass)
        const R = p.r * (0.96 + 0.035 * Math.sin(a * 3 + ph) + 0.025 * Math.sin(a * 7 + ph * 1.7));
        const d = Math.hypot(dx, dy);
        const i = y * w + x;
        const c = Math.min(1, Math.max(0, R - d + 0.5));
        if (c <= 0) continue;
        cov[i] = Math.max(cov[i], c);
        const q = Math.min(1, d / R);
        const z = Math.sqrt(1 - q * q) * p.r + lift;
        if (z <= Z[i]) continue;
        Z[i] = z;
        const own = p.level === 0 ? 0.8 : 0.5, par = p.level === 0 ? 0.35 : 0.75;
        nx[i] = (dx / R) * own + p.px * par;
        ny[i] = (dy / R) * own + p.py * par;
      }
    }
  }
  // the cloud as one mass: which way each part of the whole faces, so the light falls across
  // it in one sweep and the puffs only ripple the edge of the shade
  let mx = 0, my = 0, hw = 0, ht = 0;
  for (const d of domes) mx += d.x / domes.length;
  for (const d of domes) {
    hw = Math.max(hw, Math.abs(d.x - mx) + d.r);
    ht = Math.max(ht, d.y + d.r);
  }
  my = base + (ht - base) * 0.35;
  const data = new Uint8Array(N * 4);
  for (let y = 0; y < h; y++) {
    // a flat base, trailing off softly in streaks
    const yb = y - base;
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const streak = (Math.sin(x * 0.021 + y * 0.09) + Math.sin(x * 0.053 + 1.7) * 0.6) * h * 0.008;
      const cut = Math.min(1, Math.max(0, (yb + streak) / (h * 0.045) + 0.5));
      const gx = nx[i] * 0.52 + ((x - mx) / hw) * 0.55, gy = ny[i] * 0.52 + ((y - my) / (ht - my)) * 0.45;
      const l = Math.max(1, Math.hypot(gx, gy));
      const up = Math.min(1, Math.max(0, yb / (h * 0.3)));
      data[i * 4] = (gx / l) * 127 + 128;
      data[i * 4 + 1] = (gy / l) * 127 + 128;
      data[i * 4 + 2] = 255 * (0.25 + 0.75 * Math.sqrt(up));
      data[i * 4 + 3] = 255 * cov[i] * cut * cut * (3 - 2 * cut);
    }
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export function createClouds() {
  const rng = new RNG(4321);
  const textures = [];
  for (let i = 0; i < 3; i++) textures.push({ tex: paintCloud(rng, 768, 576, 'tower'), kind: 'tower' });
  for (let i = 0; i < 4; i++) textures.push({ tex: paintCloud(rng, 640, 240, 'wide'), kind: 'wide' });
  for (let i = 0; i < 3; i++) textures.push({ tex: paintCloud(rng, 256, 128, 'small'), kind: 'small' });

  const group = new THREE.Group();
  group.name = 'clouds';
  const sprites = [];
  const geo = new THREE.PlaneGeometry(1, 1);
  geo.translate(0, 0.5, 0);
  const R = 3200;
  const add = (texIdx, az, el, size, aspect) => {
    const t = textures[texIdx];
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.SrcAlphaFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
      uniforms: {
        map: { value: t.tex },
        uCloudLit: G.uCloudLit,
        uCloudShade: G.uCloudShade,
        uSunDir: G.uSunDir,
        uSunGlow: G.uSunGlow,
        uHorizon: G.uHorizon,
        uNight: G.uNight,
        uDir: { value: new THREE.Vector3() },
        uFade: { value: 1 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          // just in front of the far plane (the sky), behind everything else
          #ifdef USE_REVERSED_DEPTH_BUFFER
            gl_Position.z = gl_Position.w * 0.00001;
          #else
            gl_Position.z = gl_Position.w * 0.99999;
          #endif
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D map;
        uniform vec3 uCloudLit;
        uniform vec3 uCloudShade;
        uniform vec3 uSunDir;
        uniform vec3 uSunGlow;
        uniform vec3 uHorizon;
        uniform float uNight;
        uniform vec3 uDir;
        uniform float uFade;
        varying vec2 vUv;
        void main() {
          vec4 t = texture2D(map, vUv);
          if (t.a < 0.01) discard;
          // the sun as this sprite sees it (kept a little in front of and above the cloud, as a
          // painter would, so clouds out over the sea never go flat grey against the light)
          vec3 dir = normalize(uDir);
          vec3 right = normalize(vec3(-dir.z, 0.0, dir.x));
          vec3 s = normalize(vec3(dot(uSunDir, right), max(uSunDir.y, 0.12) + 0.15, max(-dot(uSunDir, dir), 0.18)));
          vec2 n2 = t.rg * 2.0 - 1.0;
          float nz = sqrt(max(1.0 - dot(n2, n2), 0.0));
          float l = dot(vec3(n2, nz), s) * mix(0.55, 1.0, t.b) - (1.0 - t.b) * 0.12;
          // three flat tones with a brushed edge: folds, body, sunlit heads
          float k1 = smoothstep(0.14, 0.28, l), k2 = smoothstep(0.50, 0.60, l);
          vec3 body = mix(uCloudShade, uCloudLit, 0.62);
          vec3 col = mix(mix(uCloudShade, uCloudShade * 1.08, l), body, k1);
          col = mix(col, uCloudLit * 0.98, k2);
          // the sun behind it: a silver lining on the thin edges, the rest only warmed
          float sd = max(dot(dir, uSunDir), 0.0);
          float edge = 1.0 - smoothstep(0.0, 0.5, nz);
          col += uSunGlow * pow(sd, 6.0) * (0.2 + 0.8 * edge);
          // low parts melt into the horizon haze
          col = mix(col, uHorizon, (1.0 - vUv.y) * 0.3 + 0.04);
          gl_FragColor = vec4(col, t.a * uFade);
        }
      `,
    });
    mat.uniforms.uDir.value.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    const m = new THREE.Mesh(geo, mat);
    m.frustumCulled = false;
    m.renderOrder = -10;
    m.userData = { az, el, size, aspect, speed: rng.range(0.0006, 0.0014) };
    group.add(m);
    sprites.push(m);
  };
  // towering clouds mostly over the sea (south, az ~ 0) and the western sky
  const towers = [[0.15, 0.012, 1250], [-0.55, 0.01, 1050], [0.75, 0.008, 900], [-1.2, 0.01, 800], [2.6, 0.02, 700], [-2.4, 0.015, 750]];
  towers.forEach(([az, el, s], i) => add(i % 3, az, el, s, 384 / 512));
  for (let i = 0; i < 14; i++) {
    const az = rng.range(-Math.PI, Math.PI);
    const el = rng.range(0.03, 0.22);
    const wide = rng.chance(0.6);
    add(wide ? 3 + (i % 4) : 7 + (i % 3), az, el, wide ? rng.range(600, 1000) : rng.range(300, 520), wide ? 192 / 512 : 0.5);
  }
  group.userData.update = (camera, t) => {
    // (under an overcast the rain cloud's deck, drawn in the sky, takes their place)
    const fade = 1 - 0.8 * G.uOvercast.value;
    for (const m of sprites) {
      m.material.uniforms.uFade.value = fade;
      const u = m.userData;
      const az = u.az + t * u.speed;
      const d = new THREE.Vector3(Math.sin(az) * Math.cos(u.el), Math.sin(u.el), Math.cos(az) * Math.cos(u.el));
      m.position.copy(camera.position).addScaledVector(d, R);
      m.position.y -= u.size * u.aspect * 0.12;
      m.scale.set(u.size, u.size * u.aspect, 1);
      m.lookAt(camera.position.x, m.position.y, camera.position.z);
      m.material.uniforms.uDir.value.copy(d);
    }
  };
  return group;
}
