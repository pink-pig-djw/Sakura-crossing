import * as THREE from 'three';
import { RNG } from '../core/rng.js';
import { ChunkedBuilders, MeshBuilder, PAT } from '../core/builder.js';
import { createToonMaterial, createGlassMaterial, G } from '../render/materials.js';
import { FONTS, fitText } from '../render/atlas.js';
import { gableRoof, boxFaces, faceQuad } from './kit.js';
import { officeGlass } from './commercial.js';
import { buildHall, buildPlatformDoors, TOWN_STATION, CITY_STATION } from './subway.js';
import { buildTrees } from './trees.js';
import { FoliageSet, useFoliage, buildFoliageMeshes } from './greenery.js';
import { adPanel } from './citysigns.js';
import { SUBWAY as S } from './layout.js';
import { RIDE_DZ, RIDE_Y, farContext } from './cityplan.js';

// The ride between 桜ヶ浜中央 and 花見台: three cars of a 汐風線 train she can walk through and
// sit down in, standing still while the world goes by outside: the platform sliding away, the
// tunnel, then out onto a viaduct over the paddies and the river with its cherry trees, the
// suburbs, into the city's own tunnel and the other platform. Everything outside hangs in one
// group (the corridor) that is moved along by how far the train has gone.
//
// Local coordinates: the car's middle at (0, RIDE_DZ), its length along z, the floor at RIDE_Y.
// Going north (to the city) the train runs toward -z, the platform side is +x; back it is the
// other way round on both counts.

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const F = RIDE_Y;
const HW = 1.36, CEIL = 2.32, L = 18, STEP = 18.5;
const DOORS = [-6.45, -2.15, 2.15, 6.45], CARS = [-STEP, 0, STEP];
const UVS = [[0, 0], [1, 0], [1, 1], [0, 1]];

// how the ride goes (metres from one stop to the other)
export const RUN = { tunnel1: 150, open: 640, tunnel2: 210, total: 1000, vMax: 25, acc: 1.25, dec: 1.15 };

function interior(ctx, mats) {
  const b = new MeshBuilder(), glass = new MeshBuilder(), lit = new MeshBuilder(), ads = new MeshBuilder();
  const cream = 0xf2efe6, grey = 0xd2cec4, moss = 0x4f8d7c, mossD = 0x437a6b, steel = 0xc6cacf;
  const straps = [];
  const rng = new RNG(1203);
  for (const cz of CARS) {
    const z0 = cz - L / 2, z1 = cz + L / 2;
    // floor, ceiling with its coves, ends with the open gangway
    b.boxMM(-HW, F - 0.12, z0, HW, F, z1, { color: 0xb6ada0, top: 0xbdb4a6 });
    b.boxMM(-0.42, F - 0.004, z0, 0.42, F + 0.003, z1, { color: 0xa89f92 });
    b.boxMM(-HW - 0.1, F + CEIL, z0, HW + 0.1, F + CEIL + 0.14, z1, { color: cream });
    for (const s of [-1, 1]) {
      b.quad(...(s > 0 ? [V(HW, F + 2.02, z0), V(HW, F + 2.02, z1), V(HW - 0.34, F + CEIL, z1), V(HW - 0.34, F + CEIL, z0)] : [V(-HW, F + 2.02, z1), V(-HW, F + 2.02, z0), V(-HW + 0.34, F + CEIL, z0), V(-HW + 0.34, F + CEIL, z1)]), cream);
      b.boxMM(s > 0 ? HW : -HW - 0.09, F + 2.02, z0, s > 0 ? HW + 0.09 : -HW, F + CEIL + 0.1, z1, { color: cream });
      lit.boxMM(s * 0.62 - 0.11, F + CEIL - 0.035, z0 + 0.4, s * 0.62 + 0.11, F + CEIL - 0.005, z1 - 0.4, { color: 0xfffaf0 });
    }
    for (const z of [z0, z1]) {
      for (const s of [-1, 1]) b.boxMM(s < 0 ? -HW : 0.52, F, z - 0.12, s < 0 ? -0.52 : HW, F + CEIL, z + 0.12, { color: cream });
      b.boxMM(-0.52, F + 2.0, z - 0.12, 0.52, F + CEIL, z + 0.12, { color: cream });
      for (const s of [-1, 1]) {
        b.boxMM(s * 0.52 - 0.02, F, z - 0.14, s * 0.52 + 0.02, F + 2.0, z + 0.14, { color: 0x8d949b });
        ctx.colliders.addBox(s * 0.96, z, 0.44, 0.2, 0, F + 2.3, F - 1);
      }
    }
    for (const s of [-1, 1]) {
      const x = s * HW, out = s * (HW + 0.09);
      const wall = (za, zb, ya, yb, c = cream) => b.boxMM(Math.min(x, out), F + ya, za, Math.max(x, out), F + yb, zb, { color: c });
      // between the doors: a panel, a window, the rack over it, a long green seat
      const edges = [z0, ...DOORS.map((o) => cz + o), z1];
      for (let k = 0; k < edges.length - 1; k++) {
        const za = edges[k] + (k === 0 ? 0.12 : 0.66), zb = edges[k + 1] - (k === edges.length - 2 ? 0.12 : 0.66);
        wall(za, zb, 0, 0.86);
        wall(za, zb, 1.78, 2.04);
        wall(za, za + 0.14, 0.86, 1.78);
        wall(zb - 0.14, zb, 0.86, 1.78);
        const wa = za + 0.14, wb = zb - 0.14, gx = s * (HW + 0.045);
        if (wb - wa > 1.6) wall((wa + wb) / 2 - 0.035, (wa + wb) / 2 + 0.035, 0.86, 1.78, 0xb4b8bc);
        if (s > 0) glass.quad(V(gx, F + 0.86, wa), V(gx, F + 0.86, wb), V(gx, F + 1.78, wb), V(gx, F + 1.78, wa), 0xffffff, 0, { uvs: UVS });
        else glass.quad(V(gx, F + 0.86, wb), V(gx, F + 0.86, wa), V(gx, F + 1.78, wa), V(gx, F + 1.78, wb), 0xffffff, 0, { uvs: UVS });
        const sl = zb - za, long = sl > 2;
        const sx0 = s * (HW - 0.46), sx1 = s * HW;
        b.boxMM(Math.min(sx0, sx1), F + 0.1, za + 0.06, Math.max(sx0, sx1), F + 0.34, zb - 0.06, { color: 0x9a958a });
        b.boxMM(Math.min(sx0, sx1), F + 0.34, za + 0.06, Math.max(sx0, sx1), F + 0.45, zb - 0.06, { color: moss });
        b.boxMM(s > 0 ? HW - 0.1 : -HW, F + 0.45, za + 0.06, s > 0 ? HW : -HW + 0.1, F + 0.86, zb - 0.06, { color: mossD });
        const seats = Math.round((sl - 0.12) / 0.46);
        for (let i = 1; i < seats; i++) {
          const z = za + 0.06 + ((sl - 0.12) * i) / seats;
          b.boxMM(Math.min(sx0, sx1), F + 0.448, z - 0.008, Math.max(sx0, sx1), F + 0.456, z + 0.008, { color: 0x38685c });
          b.boxMM(s > 0 ? HW - 0.106 : -HW, F + 0.46, z - 0.008, s > 0 ? HW : -HW + 0.106, F + 0.84, z + 0.008, { color: 0x38685c });
        }
        ctx.colliders.addBox(s * (HW - 0.23), (za + zb) / 2, 0.23, sl / 2 - 0.05, 0, F + 0.5, F - 1);
        // screens and poles at either end of the seat
        for (const z of [za + 0.03, zb - 0.03]) {
          if ((z < z0 + 0.4) || (z > z1 - 0.4)) continue;
          b.boxMM(Math.min(sx0 - s * 0.04, sx1), F + 0.1, z - 0.02, Math.max(sx0 - s * 0.04, sx1), F + 1.25, z + 0.02, { color: grey });
          b.rod(V(s * (HW - 0.5), F, z), V(s * (HW - 0.5), F + CEIL, z), 0.018, 0.018, 8, steel);
        }
        if (long) b.rod(V(s * (HW - 0.48), F + 0.42, (za + zb) / 2), V(s * (HW - 0.48), F + CEIL, (za + zb) / 2), 0.016, 0.016, 8, steel);
        // luggage rack
        for (let i = 0; i < 4; i++) b.rod(V(s * (HW - 0.06 - i * 0.09), F + 1.86, za), V(s * (HW - 0.06 - i * 0.09), F + 1.86, zb), 0.009, 0.009, 5, steel);
        // straps on their rail
        const rx = s * (HW - 0.52);
        b.rod(V(rx, F + 1.98, za), V(rx, F + 1.98, zb), 0.014, 0.014, 6, steel);
        for (let z = za + 0.25; z < zb - 0.15; z += 0.34) straps.push([rx, z]);
        // a poster above the window
        if (long) {
          const uv = adPanel(ctx.atlas2, rng.pick(['sea', 'fair', 'soda', 'song', 'phone']), 512, 205);
          const w = 0.62, h = 0.25;
          for (const o of [-0.45, 0.45]) {
            const z = (za + zb) / 2 + o, px = s * (HW - 0.013), y = F + 1.785;
            const Q = s > 0 ? [V(px, y, z - w / 2), V(px, y, z + w / 2), V(px, y + h, z + w / 2), V(px, y + h, z - w / 2)] : [V(px, y, z + w / 2), V(px, y, z - w / 2), V(px, y + h, z - w / 2), V(px, y + h, z + w / 2)];
            ads.quad(...Q, 0xffffff, 0.25, { uvs: [[uv.u0, uv.v0], [uv.u1, uv.v0], [uv.u1, uv.v1], [uv.u0, uv.v1]] });
          }
        }
        // somewhere to sit: one place at each end, facing in
        if (long && cz === 0) {
          for (const z of [za + 0.36, zb - 0.36]) {
            ctx.interactables.push({ kind: 'bench', x: s * (HW - 0.75), z, r: 0.7, y: F, label: '座席に座る', sit: { x: s * (HW - 0.26), y: F + 0.45, z, yaw: (s * Math.PI) / 2 } });
          }
        }
      }
      // over the doors
      for (const o of DOORS) {
        const z = cz + o;
        wall(z - 0.66, z + 0.66, 1.94, 2.04);
        b.boxMM(Math.min(x, x - s * 0.1), F + 1.95, z - 0.62, Math.max(x, x - s * 0.1), F + 2.24, z + 0.62, { color: 0xe6e2d8 });
        b.boxMM(Math.min(x, out), F - 0.02, z - 0.66, Math.max(x, out), F + 0.004, z + 0.66, { color: 0xe8bb3a });
      }
      ctx.colliders.addSegment(s * (HW + 0.05), z0, s * (HW + 0.05), z1, 0.16, F + 2.4, F - 1);
    }
    // hanging advertisements down the middle
    for (const o of [-4.3, 0, 4.3]) {
      const uv = adPanel(ctx.atlas2, rng.pick(['fair', 'sea', 'ramen', 'song']), 512, 256), w = 0.76, h = 0.4, z = cz + o, y = F + CEIL - 0.45;
      const uvs = [[uv.u0, uv.v0], [uv.u1, uv.v0], [uv.u1, uv.v1], [uv.u0, uv.v1]];
      ads.quad(V(-w / 2, y, z + 0.012), V(w / 2, y, z + 0.012), V(w / 2, y + h, z + 0.012), V(-w / 2, y + h, z + 0.012), 0xffffff, 0.2, { uvs });
      ads.quad(V(w / 2, y, z - 0.012), V(-w / 2, y, z - 0.012), V(-w / 2, y + h, z - 0.012), V(w / 2, y + h, z - 0.012), 0xffffff, 0.2, { uvs });
      b.boxMM(-w / 2, F + CEIL - 0.06, z - 0.01, w / 2, F + CEIL, z + 0.01, { color: steel });
    }
  }
  ctx.colliders.addSegment(-HW, CARS[0] - L / 2, HW, CARS[0] - L / 2, 0.3, F + 2.4, F - 1);
  ctx.colliders.addSegment(-HW, CARS[2] + L / 2, HW, CARS[2] + L / 2, 0.3, F + 2.4, F - 1);
  // the cab doors at both ends, a dark window in each
  for (const s of [-1, 1]) {
    const z = s * (STEP + L / 2 - 0.14);
    b.boxMM(-0.52, F, z - 0.03, 0.52, F + 2.0, z + 0.03, { color: grey });
    b.boxMM(-0.3, F + 0.95, z - 0.036, 0.3, F + 1.75, z + 0.036, { color: 0x2a3440 });
  }
  const group = new THREE.Group();
  const add = (mb, mat, o = {}) => {
    const m = new THREE.Mesh(mb.toGeometry(), mat);
    m.castShadow = o.cast ?? false;
    m.receiveShadow = o.receive ?? true;
    if (o.order) m.renderOrder = o.order;
    group.add(m);
    return m;
  };
  add(b, mats.car, { cast: true });
  add(glass, mats.pane, { order: 3 });
  add(lit, ctx.materials.emissive.material);
  add(ads, mats.sign);
  // straps, swaying with the train
  const st = new MeshBuilder();
  st.box(0, -0.12, 0, 0.022, 0.24, 0.006, { color: 0xe8e2d4 });
  st.geom(new THREE.TorusGeometry(0.062, 0.011, 6, 14).rotateY(Math.PI / 2), new THREE.Matrix4().makeTranslation(0, -0.3, 0), 0xf6f2e8);
  const strap = new THREE.InstancedMesh(st.toGeometry(), mats.car, straps.length);
  strap.frustumCulled = false;
  strap.castShadow = true;
  group.add(strap);
  // door leaves: a frame round a pane, in pairs
  const lf = new MeshBuilder(), lg = new MeshBuilder();
  const dw = 0.65;
  lf.boxMM(-0.025, 0, -dw / 2, 0.025, 0.8, dw / 2, { color: 0xd8dadb });
  lf.boxMM(-0.025, 1.72, -dw / 2, 0.025, 1.95, dw / 2, { color: 0xd8dadb });
  for (const e of [-1, 1]) lf.boxMM(-0.025, 0.8, e > 0 ? dw / 2 - 0.08 : -dw / 2, 0.025, 1.72, e > 0 ? dw / 2 : -dw / 2 + 0.08, { color: 0xd8dadb });
  lg.quad(V(0, 0.8, -dw / 2 + 0.08), V(0, 0.8, dw / 2 - 0.08), V(0, 1.72, dw / 2 - 0.08), V(0, 1.72, -dw / 2 + 0.08), 0xffffff, 0, { uvs: UVS });
  const count = CARS.length * DOORS.length * 4;
  const leaves = new THREE.InstancedMesh(lf.toGeometry(), mats.car, count);
  const panes = new THREE.InstancedMesh(lg.toGeometry(), mats.pane, count);
  panes.renderOrder = 3;
  for (const m of [leaves, panes]) {
    m.frustumCulled = false;
    m.receiveShadow = true;
    group.add(m);
  }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), ax = V(0, 0, 1), one = V(1, 1, 1), p = V(0, 0, 0);
  return {
    group,
    // open: 0..1 on the platform side (sx: +1 / -1)
    doors(open, sx) {
      let i = 0;
      for (const cz of CARS) for (const o of DOORS) for (const s of [-1, 1]) for (const e of [-1, 1]) {
        m4.makeTranslation(s * (HW + 0.045), F, cz + o + e * (dw / 2 + (s === sx ? open * 0.62 : 0)));
        leaves.setMatrixAt(i, m4);
        panes.setMatrixAt(i++, m4);
      }
      leaves.instanceMatrix.needsUpdate = panes.instanceMatrix.needsUpdate = true;
    },
    sway(t, k) {
      straps.forEach(([x, z], i) => {
        q.setFromAxisAngle(ax, (Math.sin(t * 2.1 + z * 0.35) * 0.05 + Math.sin(t * 3.7 + i) * 0.025) * k);
        m4.compose(p.set(x, F + 1.98, z), q, one);
        strap.setMatrixAt(i, m4);
      });
      strap.instanceMatrix.needsUpdate = true;
    },
  };
}

// the little screens over the doors: the next stop and how far along the line
function doorScreens(group) {
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 120;
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mb = new MeshBuilder();
  for (const cz of CARS) for (const o of DOORS) for (const s of [-1, 1]) {
    const x = s * (HW - 0.105), z = cz + o, w = 1.06, y = F + 1.975, h = 0.25;
    if (s > 0) mb.quad(V(x, y, z - w / 2), V(x, y, z + w / 2), V(x, y + h, z + w / 2), V(x, y + h, z - w / 2), 0xffffff, 0, { uvs: UVS });
    else mb.quad(V(x, y, z + w / 2), V(x, y, z - w / 2), V(x, y + h, z - w / 2), V(x, y + h, z + w / 2), 0xffffff, 0, { uvs: UVS });
  }
  const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
  group.add(new THREE.Mesh(mb.toGeometry(), mat));
  let last = '';
  return (north, k, arrived) => {
    const step = Math.round(k * 40), key = `${north}|${step}|${arrived}`;
    if (key === last) return;
    last = key;
    const c = cv.getContext('2d'), w = cv.width, h = cv.height;
    c.fillStyle = '#0f1a2a';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#1fa89a';
    c.fillRect(0, 0, 8, h);
    c.textBaseline = 'middle';
    c.textAlign = 'left';
    c.fillStyle = '#9ad8d0';
    c.font = `700 22px ${FONTS.gothic}`;
    c.fillText(arrived ? 'ただいま' : '次は', 24, 30);
    c.fillStyle = '#ffffff';
    fitText(c, north ? '花見台' : '桜ヶ浜中央', 230, 50, FONTS.gothic, '700');
    c.fillText(north ? '花見台' : '桜ヶ浜中央', 24, 74);
    const xa = 300, xb = 480, y = 52;
    c.strokeStyle = '#1fa89a';
    c.lineWidth = 8;
    c.beginPath();
    c.moveTo(xa, y);
    c.lineTo(xb, y);
    c.stroke();
    for (const [x, t] of [[xa, '花見台'], [xb, '桜ヶ浜中央']]) {
      c.beginPath();
      c.arc(x, y, 9, 0, Math.PI * 2);
      c.fillStyle = '#fff';
      c.fill();
      c.textAlign = 'center';
      c.font = `700 15px ${FONTS.gothic}`;
      c.fillText(t, Math.min(x, w - 44), y + 32);
    }
    const kx = north ? xb + (xa - xb) * k : xa + (xb - xa) * k;
    c.fillStyle = '#ff8ab0';
    c.beginPath();
    c.arc(kx, y, 7, 0, Math.PI * 2);
    c.fill();
    tex.needsUpdate = true;
  };
}

// ---------------------------------------------------------------------------
// outside: between the portals, w metres from the town's end (z = -w)
// ---------------------------------------------------------------------------
function landscape(ctx) {
  const rng = new RNG(6161);
  const E = RUN.open;
  const B = (x, w) => ctx.builders.get('toon', x, -w);
  const flat = (x0, w0, x1, w1, y, c) => B((x0 + x1) / 2, (w0 + w1) / 2).quad(V(x0, y, -w0), V(x1, y, -w0), V(x1, y, -w1), V(x0, y, -w1), c);
  // fields and streets under it all
  flat(-900, -240, 900, E + 240, -0.05, 0x9cc070);
  // the viaduct: deck, parapets, poles, the other track
  for (let w = -10; w < E + 10; w += 30) {
    const b = B(2, w + 15), z0 = -(w + 30), z1 = -w;
    b.boxMM(-3.3, F - 2.6, z0, 7.6, F - 1.25, z1, { color: 0xbab6ac });
    for (const x of [-3.3, 7.4]) b.boxMM(x, F - 1.25, z0, x + 0.2, F - 0.25, z1, { color: 0xc8c4ba });
    for (const x of [-0.53, 0.53, 3.77, 4.83]) b.boxMM(x - 0.04, F - 1.25, z0, x + 0.04, F - 1.1, z1, { color: 0x8f9296 });
    b.boxMM(-1.6, 0, z0 + 13.6, 5.9, F - 2.6, z0 + 16.4, { color: 0xaeaaa0 });
    for (const x of [-3.0, 7.3]) b.boxMM(x - 0.12, F - 1.25, z0 + 14.9, x + 0.12, F + 5.4, z0 + 15.1, { color: 0x7a8088 });
    b.boxMM(-3.0, F + 5.0, z0 + 14.92, 7.3, F + 5.2, z0 + 15.08, { color: 0x7a8088 });
    for (const x of [0, 4.3]) b.rod(V(x, F + 4.3, z0), V(x, F + 4.3, z1), 0.015, 0.015, 3, 0x3a3a3a);
  }
  const house = (x, w, o = {}) => {
    const b = B(x, w), win = ctx.builders.get('window', x, -w);
    const ww = rng.range(7, 10), d = rng.range(6.5, 9), h = o.h ?? rng.range(5.2, 6.4), z = -w;
    b.box(x, h / 2, z, ww, h, d, { color: rng.pick([0xf0e8d8, 0xe4dccc, 0xd8d4cc, 0xe8d8c0, 0xc8d0d4, 0xf4efe6]) });
    const roof = rng.pick([0x4a5058, 0x6a4038, 0x3e4a5a, 0x5a4a40, 0x506058]);
    gableRoof(b, x, z, ww, d, h, { color: roof, wallColor: 0xe8e0d0, slope: 0.42, pattern: PAT.NONE });
    const f = boxFaces(x, 0, z, ww, d);
    for (const k of ['left', 'right', 'back']) for (const y of [1, 3.7]) for (const s of [0.28, 0.72]) faceQuad(win, f[k], f[k].len * s, y, 1.5, 1.15, 0.02, 0xffffff, rng.int(0, 90), UVS);
  };
  const block = (x, w, bw, d, H) => {
    const b = B(x, w), z = -w, kit = { w: ctx.builders.get('window', x, z), t: b, d: b };
    b.box(x, H / 2, z, bw, H, d, { color: rng.pick([0xd8d0c0, 0xc8ccd0, 0xe4e0d8, 0xb8b0a4, 0xc4b09a, 0xa8b0b8]) });
    const f = boxFaces(x, 0, z, bw, d), sd = rng.int(0, 180);
    for (const k of [x < 0 ? 'right' : 'left', 'back']) for (let y = 1.2; y < H - 2; y += 3.2) officeGlass(kit, f[k], 0.6, f[k].len - 0.6, y, 1.7, sd + (y | 0));
    if (H > 30) ctx.builders.get('emissive', x, z).box(x, H + 0.5, z, 0.6, 0.6, 0.6, { color: 0xff3a2a });
  };
  // the town's last houses, under its hills
  for (let i = 0; i < 46; i++) {
    const s = rng.pick([-1, 1]), x = s * rng.range(16, 110) + 2, w = rng.range(12, 128);
    house(x, w);
  }
  for (let i = 0; i < 26; i++) ctx.trees.push({ kind: rng.chance(0.45) ? 'sakura' : 'broadleaf', x: rng.pick([-1, 1]) * rng.range(13, 90), z: -rng.range(8, 150), y: 0, seed: rng.int(1, 1e9), scale: rng.range(0.8, 1.05) });
  // paddies with the sky in them, banks between, a farm road
  for (const s of [-1, 1]) for (let x = 14; x < 330; x += 34) for (let w = 142; w < 246; w += 26) {
    const wet = rng.chance(0.55);
    flat(Math.min(s * x, s * (x + 32)), w, Math.max(s * x, s * (x + 32)), w + 24, 0.02, wet ? 0xa8cfe0 : rng.pick([0x8fc05a, 0xa2cc66, 0x7fb354]));
  }
  for (let i = 0; i < 9; i++) house(rng.pick([-1, 1]) * rng.range(40, 260), rng.range(146, 240));
  // the river between its banks of cherry trees
  const r0 = 268, r1 = 326;
  flat(-900, r0, 900, r1, 0.03, 0x5aa0d0);
  flat(-900, r0 + 16, 900, r0 + 21, 0.05, 0x9fd0ea);
  flat(-900, r1 - 12, 900, r1 - 9, 0.05, 0x9fd0ea);
  for (const w of [r0 - 7, r1 + 7]) for (const s of [-1, 1]) {
    const b = B(s * 200, w);
    const x0 = s > 0 ? 9 : -900, x1 = s > 0 ? 900 : -5;
    b.quad(V(x0, 0, -w + 9), V(x1, 0, -w + 9), V(x1, 3.4, -w + 2.5), V(x0, 3.4, -w + 2.5), 0x9ccc64);
    b.quad(V(x0, 3.4, -w + 2.5), V(x1, 3.4, -w + 2.5), V(x1, 3.4, -w - 2.5), V(x0, 3.4, -w - 2.5), 0xd8ccae);
    b.quad(V(x0, 3.4, -w - 2.5), V(x1, 3.4, -w - 2.5), V(x1, 0, -w - 9), V(x0, 0, -w - 9), 0x8fc05a);
    for (let x = 17; x < 210; x += 11.5) ctx.trees.push({ kind: 'sakura', x: s * x + 2, z: -w + (w < 300 ? 3.4 : -3.4), y: 3.2, seed: rng.int(1, 1e9), scale: rng.range(0.85, 1.05) });
  }
  // the suburbs, thickening into the city
  for (let i = 0; i < 74; i++) house(rng.pick([-1, 1]) * rng.range(15, 170) + 2, rng.range(344, 500));
  for (let i = 0; i < 20; i++) ctx.trees.push({ kind: rng.chance(0.5) ? 'sakura' : 'broadleaf', x: rng.pick([-1, 1]) * rng.range(13, 70), z: -rng.range(344, 540), y: 0, seed: rng.int(1, 1e9), scale: rng.range(0.75, 1) });
  for (let i = 0; i < 74; i++) {
    const w = rng.range(430, E + 150), k = (w - 430) / 260;
    block(rng.pick([-1, 1]) * rng.range(20 + (1 - k) * 30, 230), w, rng.range(12, 22), rng.range(12, 20), rng.range(10, 18 + 44 * k));
  }
  const far = B(0, 5000), fe = ctx.builders.get('emissive', 0, -5000);
  for (let i = 0; i < 120; i++) {
    const s = rng.pick([-1, 1]), x = s * rng.range(240, 760), w = rng.range(380, 980), H = rng.range(20, 60) + (rng.chance(0.25) ? 60 : 0), bw = rng.range(16, 34);
    far.box(x, H / 2, -w, bw, H, bw, { color: rng.pick([0xb8c0c8, 0xc8c4bc, 0xa8b0ba]) });
    for (let j = 0; j < 5; j++) fe.box(x - s * (bw / 2 + 0.1), rng.range(5, H - 3), -w + rng.range(-bw / 2 + 2, bw / 2 - 2), 0.1, 1.2, rng.range(3, 8), { color: 0xffe8b8 });
  }
  // hills at the town's end (the tunnel comes out of them) and all along the horizon
  // (cut: where the line runs into them they are left open, behind the portal: their slope went
  // straight through the carriages in the tunnel)
  const hill = (x, w, r, h, c, cut = false) => {
    let g = new THREE.SphereGeometry(1, cut ? 150 : 20, cut ? 40 : 8, 0, Math.PI * 2, 0, Math.PI / 2);
    const m = new THREE.Matrix4().compose(V(x, -2, -w), new THREE.Quaternion(), V(r, h, r * 0.8));
    if (cut) {
      const P = g.attributes.position, keep = [], id = g.index.array, q = [V(0, 0, 0), V(0, 0, 0), V(0, 0, 0)];
      for (let i = 0; i < id.length; i += 3) {
        q.forEach((v, k) => v.fromBufferAttribute(P, id[i + k]).applyMatrix4(m));
        const lo = (a) => Math.min(q[0][a], q[1][a], q[2][a]), hi = (a) => Math.max(q[0][a], q[1][a], q[2][a]);
        if (!(hi('x') > -4 && lo('x') < 8.4 && lo('y') < F + 4.4)) keep.push(id[i], id[i + 1], id[i + 2]);
      }
      g.setIndex(keep);
    }
    B(x, w).geom(g, m, c);
  };
  for (const [x, w, r, h] of [[-120, -70, 130, 62], [110, -80, 150, 74], [0, -95, 90, 44], [-320, -60, 200, 90], [330, -40, 220, 84]]) hill(x, w, r, h, 0x6f9f58, Math.abs(x) < 200);
  for (let i = 0; i < 16; i++) hill((i % 2 ? 1 : -1) * rng.range(620, 860), -100 + i * 62, rng.range(140, 220), rng.range(60, 130), 0x7fa874);
  // the portals
  for (const [w, s] of [[0, 1], [E, -1]]) {
    const b = B(1, w), z = -w + s * 0.8;
    b.boxMM(-14, 0, z - 0.8, -2.9, F + 9, z + 0.8, { color: 0xb0aca2 });
    b.boxMM(7.2, 0, z - 0.8, 18, F + 9, z + 0.8, { color: 0xb0aca2 });
    b.boxMM(-2.9, F + 3.7, z - 0.8, 7.2, F + 9, z + 0.8, { color: 0xb0aca2 });
    b.boxMM(2.65, F - 1.3, z - 0.8, 2.95, F + 3.7, z + 0.8, { color: 0xb0aca2 });
    b.boxMM(-14.4, F + 9, z - 1.1, 18.4, F + 9.8, z + 1.1, { color: 0x9a968c });
  }
}

// ---------------------------------------------------------------------------
export function buildRide(ctx0, scene, cityAtlas) {
  const group = new THREE.Group();
  group.name = 'ride';
  group.position.z = RIDE_DZ;
  scene.add(group);
  const M = ctx0.materials;
  // the carriage has light of its own: warm lamps, and by day whatever sun comes in
  const car = createToonMaterial({ name: 'carriage' });
  const own = { uSkyAmb: new THREE.Color(), uGroundAmb: new THREE.Color(), uSunColor: new THREE.Color(), uSideFill: new THREE.Color() };
  for (const k in own) car.uniforms[k] = { value: own[k] };
  car.uniforms.uAmbLit = { value: 1 };
  car.uniforms.uHazeDensity = { value: 0 };
  const sign = createToonMaterial({ name: 'carriageSign', map: cityAtlas.texture(), emissiveFlag: true, alphaTest: 0.5, softGlow: true });
  for (const k in own) sign.uniforms[k] = { value: own[k] };
  sign.uniforms.uAmbLit = { value: 1 };
  sign.uniforms.uHazeDensity = { value: 0 };
  const carCtx = farContext(ctx0, group, RIDE_DZ, { atlas: cityAtlas });
  carCtx.colliders.addSurface(-HW, CARS[0] - L / 2, HW, CARS[2] + L / 2, () => F, 5);
  // (its panes: no sky to mirror underground)
  const pane = createGlassMaterial(), paneSky = { uHorizon: new THREE.Color(), uZenith: new THREE.Color() };
  for (const k in paneSky) pane.uniforms[k] = { value: paneSky[k] };
  pane.uniforms.uNight = { value: 0 };
  pane.uniforms.uHazeDensity = { value: 0 };
  const inside = interior(carCtx, { car, sign, pane });
  group.add(inside.group);
  const screen = doorScreens(inside.group);
  ctx0.indoorRects.push({ name: 'train', x0: -HW, x1: HW, z0: RIDE_DZ + CARS[0] - L / 2, z1: RIDE_DZ + CARS[2] + L / 2, y0: F - 0.5, y1: F + CEIL });

  const corridor = new THREE.Group();
  group.add(corridor);
  // both platforms (the stations' own halls), without anything to bump into
  const halls = {};
  for (const [id, st, atlas, mats] of [['town', TOWN_STATION, ctx0.atlas2, M], ['city', CITY_STATION, cityAtlas, null]]) {
    const g = new THREE.Group();
    corridor.add(g);
    const cb = new ChunkedBuilders(400);
    const c = farContext(ctx0, g, 0, { bare: true, builders: cb, atlas, station: st });
    buildHall(c);
    buildPlatformDoors(c, g);
    halls[id] = { g, build: (m) => cb.build(m ?? M, g), mats };
  }
  // the tunnels: a lined tube with a lamp every ten metres
  const tubes = new THREE.Group();
  const tb = new MeshBuilder(), te = new MeshBuilder();
  const seg = 10;
  tb.boxMM(-2.9, -1.35, -seg / 2, -2.6, 3.7, seg / 2, { color: 0x3a3d44 });
  tb.boxMM(2.6, -1.35, -seg / 2, 2.9, 3.7, seg / 2, { color: 0x3a3d44 });
  tb.boxMM(-2.9, 3.5, -seg / 2, 2.9, 3.7, seg / 2, { color: 0x32353c });
  tb.boxMM(-2.9, -1.5, -seg / 2, 2.9, -1.3, seg / 2, { color: 0x2a2c32 });
  for (const x of [-2.6, 2.6]) {
    tb.boxMM(x - 0.06, -1.35, -0.15, x + 0.06, 3.5, 0.15, { color: 0x4a4e56 });
    for (const y of [0.4, 0.7, 1.0]) tb.boxMM(x - 0.05, y, -seg / 2, x + 0.05, y + 0.06, seg / 2, { color: 0x24262b });
    te.box(x - Math.sign(x) * 0.08, 2.0, 0, 0.06, 0.14, 1.0, { color: 0xffe2a8 });
  }
  const nSeg = Math.ceil((RUN.tunnel1 + RUN.tunnel2) / seg) + 38;
  const tubeA = new THREE.InstancedMesh(tb.toGeometry(), M.interior.material, nSeg), tubeB = new THREE.InstancedMesh(te.toGeometry(), M.emissive.material, nSeg);
  for (const m of [tubeA, tubeB]) {
    m.frustumCulled = false;
    m.castShadow = m === tubeA;
    tubes.add(m);
  }
  corridor.add(tubes);
  // the open country
  const land = new THREE.Group();
  corridor.add(land);
  const lb = new ChunkedBuilders(130), fol = new FoliageSet(140);
  const lctx = farContext(ctx0, land, 0, { bare: true, builders: lb, foliage: fol, atlas: cityAtlas });
  useFoliage(fol);
  landscape(lctx);
  buildTrees(lctx, lctx.trees);
  buildFoliageMeshes(fol, land);
  useFoliage(null);
  lb.build(M, land);

  const m4 = new THREE.Matrix4(), tmp = new THREE.Color();
  const lamp = new THREE.Color(0xfff1dc);
  const ride = {
    group, north: true, s: 0, v: 0, open: 1, tunnel: 1,
    // (the station's own signs need its own sheet)
    finish(cityMats) {
      halls.town.build(M);
      halls.city.build(cityMats);
      group.updateMatrixWorld(true);
    },
    // set out: which way, where everything stands along the line
    start(north) {
      ride.north = north;
      ride.s = 0;
      ride.v = 0;
      ride.open = 1;
      const d = north ? -1 : 1; // the way the train runs along z
      const track = north ? 0 : 1;
      const at = (hall, u) => hall.g.position.set(-S.tracks[track], F - S.yP, d * u - S.stop);
      at(north ? halls.town : halls.city, 0);
      at(north ? halls.city : halls.town, RUN.total);
      land.position.z = north ? -RUN.tunnel1 : RUN.tunnel1 + RUN.open;
      // (right up to the ends of the platforms' halls, and a stretch on beyond them: the sky
      // showed through the gaps)
      const end = 33.5;
      // and the mouths of the other track's tunnel, across the platform
      const other = ride.side() * (S.tracks[1] - S.tracks[0]), T = RUN.total, l5 = 5 * seg;
      const lens = [[-end - l5, -end], [end, RUN.tunnel1], [RUN.tunnel1 + RUN.open, T - end], [T + end, T + end + l5]];
      for (const u of [0, T]) lens.push([u - end - l5, u - end, other], [u + end, u + end + l5, other]);
      let i = 0;
      for (const [a, b, x = 0] of lens) for (let k = 0, n = Math.ceil((b - a) / seg - 1e-6); k < n && i < nSeg; k++) {
        m4.makeTranslation(x, F, d * (a + ((b - a) * (k + 0.5)) / n));
        tubeA.setMatrixAt(i, m4);
        tubeB.setMatrixAt(i++, m4);
      }
      tubeA.count = tubeB.count = i;
      tubeA.instanceMatrix.needsUpdate = tubeB.instanceMatrix.needsUpdate = true;
      ride.place(0);
    },
    side: () => (ride.north ? 1 : -1), // the platform side (x)
    get k() {
      return ride.s / RUN.total;
    },
    // 1 deep in a tunnel or at a platform, 0 in the open
    dark() {
      const a = RUN.tunnel1, b = RUN.tunnel1 + RUN.open;
      return 1 - THREE.MathUtils.smoothstep(ride.s, a - 8, a + 14) * (1 - THREE.MathUtils.smoothstep(ride.s, b - 14, b + 8));
    },
    place(t) {
      const d = ride.north ? -1 : 1;
      corridor.position.z = -d * ride.s;
      ride.tunnel = ride.dark();
      const near = ride.s < 120, last = ride.s > RUN.total - 260;
      (ride.north ? halls.town : halls.city).g.visible = near;
      (ride.north ? halls.city : halls.town).g.visible = last;
      const op = ride.s > 40 && ride.s < RUN.total - 60;
      land.visible = op;
      // the light: the lamps alone underground and at night; by day the sun over them
      const day = (1 - ride.tunnel) * (1 - G.uNight.value);
      own.uSkyAmb.copy(lamp).multiplyScalar(0.8 - 0.3 * day).add(tmp.copy(G.uSkyAmb.value).multiplyScalar(0.55 * day));
      own.uGroundAmb.copy(lamp).multiplyScalar(0.56 - 0.16 * day).add(tmp.copy(G.uGroundAmb.value).multiplyScalar(0.4 * day));
      own.uSunColor.copy(G.uSunColor.value).multiplyScalar(0.95 * day);
      own.uSideFill.copy(G.uSideFill.value).multiplyScalar(0.8 * day);
      for (const k in paneSky) paneSky[k].copy(G[k].value).lerp(tmp.setRGB(0.1, 0.1, 0.11), ride.tunnel);
      pane.uniforms.uNight.value = Math.max(G.uNight.value, 0.85 * ride.tunnel);
      inside.doors(ride.open, ride.side());
      const run = Math.min(1, ride.v / 8);
      inside.sway(t, 0.25 + 0.9 * run);
      inside.group.position.set(Math.sin(t * 2.3) * 0.006 * run, Math.sin(t * 11.0) * 0.004 * run, 0);
      screen(ride.north, ride.k, ride.s >= RUN.total - 1);
    },
  };
  return ride;
}
