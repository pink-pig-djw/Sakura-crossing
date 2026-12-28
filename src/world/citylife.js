import * as THREE from 'three';
import { RNG } from '../core/rng.js';
import { MeshBuilder, PAT } from '../core/builder.js';
import { G } from '../render/materials.js';
import { car } from './kit.js';
import { miniKit } from './life.js';
import { SignalBuilder, vehicleHead, pedHead } from './commercial.js';
import { ADS } from './citysigns.js';
import { CITY_DZ, CITY_Y, WALK_Y, AVE, CROSS, RAIL_EL, YOKO, cityLights } from './cityplan.js';

// What moves in 花見台: the big screen on the corner, the lights of the scramble, the cars that
// wait for them, the trains overhead, and the ways people walk.

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const Y = CITY_Y, W = WALK_Y;

// ---------------------------------------------------------------------------
// 花見台ビジョン: one picture bent round the corner of the building, five films in turn
// ---------------------------------------------------------------------------
export function createVision(group) {
  const w = 1024, h = 410, ids = ['sea', 'soda', 'song', 'fair', 'phone'];
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h * ids.length;
  const c = cv.getContext('2d');
  ids.forEach((id, i) => {
    c.save();
    c.beginPath();
    c.rect(0, i * h, w, h);
    c.clip();
    c.translate(0, i * h);
    ADS[id](c, w, h);
    c.restore();
  });
  const map = new THREE.CanvasTexture(cv);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const mat = new THREE.ShaderMaterial({
    name: 'vision',
    uniforms: { map: { value: map }, uT: { value: 0 }, uNight: G.uNight },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform sampler2D map;
      uniform float uT;
      uniform float uNight;
      varying vec2 vUv;
      const float N = ${ids.length.toFixed(1)};
      vec3 film(float k, vec2 uv) {
        // (each film drifts in slowly while it is on)
        uv = (uv - 0.5) * 0.965 + 0.5;
        return texture2D(map, vec2(uv.x, 1.0 - (mod(k, N) + 1.0 - uv.y) / N)).rgb;
      }
      void main() {
        float s = uT / 7.0, k = floor(s), f = fract(s) * 7.0;
        vec2 z = (vUv - 0.5) * (1.0 - 0.012 * f) + 0.5;
        // a diagonal wipe in blocks to the next
        vec2 cell = floor(vUv * vec2(40.0, 16.0));
        float r = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
        float cut = smoothstep(6.3, 6.95, f) * 1.6 - (cell.x / 40.0) * 0.9 - r * 0.35;
        vec3 col = mix(film(k, z), film(k + 1.0, (vUv - 0.5) + 0.5), step(0.35, cut));
        col += vec3(0.5, 0.8, 1.0) * step(0.28, cut) * (1.0 - step(0.35, cut));
        // the lamps it is made of, close to
        vec2 px = vUv * vec2(400.0, 160.0);
        float fw = max(fwidth(px.x), fwidth(px.y));
        vec2 q = abs(fract(px) - 0.5);
        float dot_ = 1.0 - smoothstep(0.32, 0.48, max(q.x, q.y));
        col *= mix(1.0, 0.55 + 0.6 * dot_, clamp(1.0 - fw * 1.6, 0.0, 1.0));
        // (at night the pale films are turned down: they lit up to a white blank)
        float l = dot(col, vec3(0.3, 0.6, 0.1));
        gl_FragColor = vec4(col * mix(1.05, mix(1.35, 0.62, smoothstep(0.15, 0.85, l)), uNight), 0.0);
      }
    `,
  });
  const x0 = 269.5, z1 = -10.5, L = 10, y0 = W + 8.6, y1 = y0 + 8, o = 0.42;
  const g = new THREE.BufferGeometry();
  const pos = [], uv = [], idx = [];
  const quad = (a, b, u0, u1) => {
    const i = pos.length / 3;
    pos.push(a[0], y0, a[1], b[0], y0, b[1], b[0], y1, b[1], a[0], y1, a[1]);
    uv.push(u0, 0, u1, 0, u1, 1, u0, 1);
    idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  };
  quad([x0 - o, z1 - L], [x0 - o, z1 + o], 0, 0.5);
  quad([x0 - o, z1 + o], [x0 + L, z1 + o], 0.5, 1);
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  const screen = new THREE.Mesh(g, mat);
  screen.name = 'vision';
  group.add(screen);
  return {
    // which film is on now (index into ADS' order), for anyone looking
    now: () => ids[Math.floor(mat.uniforms.uT.value / 7) % ids.length],
    update(t) {
      mat.uniforms.uT.value = t % (7 * ids.length * 100);
    },
  };
}
export const VISION_FRAME = { x0: 269.5, z1: -10.5, L: 10, y0: W + 8.6, y1: W + 16.6 };

// ---------------------------------------------------------------------------
// traffic lights at the scramble
// ---------------------------------------------------------------------------
export function createCitySignals(ctx, group) {
  // the frame round the big screen goes in with the street's own things
  {
    const F = VISION_FRAME, b = ctx.builders.get('toon', F.x0, F.z1), c = 0x23262c;
    b.boxMM(F.x0 - 0.36, F.y0 - 0.35, F.z1 - F.L - 0.3, F.x0 + 0.2, F.y1 + 0.35, F.z1 + 0.36, { color: c });
    b.boxMM(F.x0 - 0.36, F.y0 - 0.35, F.z1 - 0.2, F.x0 + F.L + 0.3, F.y1 + 0.35, F.z1 + 0.36, { color: c });
    for (const [x, z, col] of [[F.x0 - 7, F.z1 + 3, 0xb0c8ff], [F.x0 + 4, F.z1 + 8, 0xffb8e0]]) ctx.lamps.push({ x, y: W + 9, z, r: 9, color: col, floor: W });
  }
  const sb = new SignalBuilder();
  const xw = AVE.x - 9.0, xe = AVE.x + 9.0, zn = CROSS.z - 9.0, zs = CROSS.z + 9.0;
  const corners = [
    [xw, zn - 5, [1, 0], [0, 1], 0], // over the northbound lanes, seen coming from the south
    [xe, zs + 5, [-1, 0], [0, -1], 0],
    [xe + 5, zn, [0, 1], [-1, 0], 1],
    [xw - 5, zs, [0, -1], [1, 0], 1],
  ];
  for (const [x, z, arm, f, axis] of corners) {
    const b = ctx.builders.get('toon', x, z);
    b.cyl(x, W, z, 0.14, 0.11, 6.6, 8, 0x7e8890);
    const ex = x + arm[0] * 5.4, ez = z + arm[1] * 5.4;
    b.rod(V(x, W + 6.2, z), V(ex, W + 6.2, ez), 0.08, 0.06, 6, 0x7e8890);
    vehicleHead(b, sb, V(ex, W + 5.8, ez), f[0], f[1], axis);
    ctx.colliders.addCircle(x, z, 0.18);
  }
  for (const [x, sx] of [[xw, 1], [xe, -1]]) for (const [z, sz] of [[zn, 1], [zs, -1]]) {
    const b = ctx.builders.get('toon', x, z);
    b.cyl(x, W, z, 0.09, 0.08, 3.4, 8, 0x7e8890);
    pedHead(b, sb, V(x + sx * 0.28, W + 2.7, z), sx, 0, 2);
    pedHead(b, sb, V(x, W + 2.75, z + sz * 0.28), 0, sz, 2);
    ctx.colliders.addCircle(x, z, 0.12);
  }
  const mesh = sb.mesh();
  const u = { uAve: { value: new THREE.Vector3() }, uCross: { value: new THREE.Vector3() }, uPed: { value: new THREE.Vector2() }, uNight: G.uNight };
  mesh.material = new THREE.ShaderMaterial({
    name: 'citySignals',
    vertexColors: true,
    uniforms: u,
    vertexShader: 'attribute vec2 aSig; varying vec2 vSig; varying vec3 vCol; void main() { vSig = aSig; vCol = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform vec3 uAve;
      uniform vec3 uCross;
      uniform vec2 uPed;
      uniform float uNight;
      varying vec2 vSig;
      varying vec3 vCol;
      void main() {
        vec3 s = vSig.y < 0.5 ? uAve : uCross;
        float on = vSig.x < 0.5 ? s.x : vSig.x < 1.5 ? s.y : vSig.x < 2.5 ? s.z : vSig.x < 3.5 ? uPed.x : uPed.y;
        gl_FragColor = vec4(vCol * mix(0.1, 1.8 + uNight * 1.2, on), 0.0);
      }
    `,
  });
  group.add(mesh);
  const set = (v, s) => v.set(s === 'green' ? 1 : 0, s === 'yellow' ? 1 : 0, s === 'red' ? 1 : 0);
  return {
    update(t) {
      const L = cityLights(t);
      set(u.uAve.value, L.ave);
      set(u.uCross.value, L.cross);
      u.uPed.value.set(L.ped === 'walk' || (L.ped === 'blink' && t % 0.8 < 0.4) ? 1 : 0, L.ped === 'stop' ? 1 : 0);
    },
  };
}

// ---------------------------------------------------------------------------
// cars, taxis and a bus or two, keeping left and minding the lights
// ---------------------------------------------------------------------------
function busMesh(k, rng) {
  // local +x forward
  const L = 10.4, w = 2.45, b = k.t, c = 0xf4f2ea, band = rng.pick([0x2f8ad0, 0xe8609a]);
  b.boxMM(-L / 2, 0.38, -w / 2, L / 2, 3.05, w / 2, { color: c });
  b.boxMM(-L / 2 - 0.01, 0.6, -w / 2 - 0.01, L / 2 + 0.01, 1.05, w / 2 + 0.01, { color: band });
  for (const x of [-3.1, 3.3]) for (const s of [-1, 1]) {
    b.geom(new THREE.CylinderGeometry(0.48, 0.48, 0.3, 14).rotateX(Math.PI / 2), new THREE.Matrix4().makeTranslation(x, 0.48, s * (w / 2 - 0.12)), 0x24262a);
  }
  const uvs = [[0, 0], [1, 0], [1, 1], [0, 1]];
  for (let i = 0; i < 6; i++) {
    const a = -L / 2 + 0.5 + i * 1.6, e = a + 1.42;
    k.w.quad(V(a, 1.25, w / 2 + 0.015), V(e, 1.25, w / 2 + 0.015), V(e, 2.5, w / 2 + 0.015), V(a, 2.5, w / 2 + 0.015), 0xffffff, 240, { uvs });
    k.w.quad(V(e, 1.25, -w / 2 - 0.015), V(a, 1.25, -w / 2 - 0.015), V(a, 2.5, -w / 2 - 0.015), V(e, 2.5, -w / 2 - 0.015), 0xffffff, 240, { uvs });
  }
  k.w.quad(V(L / 2 + 0.015, 1.1, w / 2 - 0.12), V(L / 2 + 0.015, 1.1, -w / 2 + 0.12), V(L / 2 + 0.015, 2.55, -w / 2 + 0.12), V(L / 2 + 0.015, 2.55, w / 2 - 0.12), 0xffffff, 237, { uvs });
  k.e.boxMM(L / 2, 2.66, -0.8, L / 2 + 0.03, 2.94, 0.8, { color: 0xffb04a });
  for (const s of [-1, 1]) {
    k.e.boxMM(L / 2, 0.68, s * 0.95 - 0.16, L / 2 + 0.03, 0.86, s * 0.95 + 0.16, { color: 0xfff6e0 });
    k.d.boxMM(-L / 2 - 0.03, 0.7, s * 1.0 - 0.12, -L / 2, 1.0, s * 1.0 + 0.12, { color: 0xc8302c });
  }
  return { L, W: w };
}

export function createCityTraffic(ctx, group, M) {
  const rng = new RNG(5077);
  const lanes = [
    { axis: 'z', dir: 1, at: AVE.x + 2.1, n: 4 }, { axis: 'z', dir: 1, at: AVE.x + 5.7, n: 3 },
    { axis: 'z', dir: -1, at: AVE.x - 2.1, n: 4 }, { axis: 'z', dir: -1, at: AVE.x - 5.7, n: 3 },
    { axis: 'x', dir: 1, at: CROSS.z - 2.1, n: 3 }, { axis: 'x', dir: 1, at: CROSS.z - 5.7, n: 2 },
    { axis: 'x', dir: -1, at: CROSS.z + 2.1, n: 3 }, { axis: 'x', dir: -1, at: CROSS.z + 5.7, n: 2 },
  ];
  const cars = [];
  let k = 0;
  for (const lane of lanes) {
    const c0 = lane.axis === 'z' ? 0 : AVE.x, R = 260;
    lane.c = lane.axis === 'z' ? CROSS.z : AVE.x;
    lane.stop = 15.6; // the front bumper this far from the middle of the crossing
    lane.lo = c0 - R;
    lane.hi = c0 + R;
    for (let i = 0; i < lane.n; i++, k++) {
      const kit = miniKit();
      const kind = k % 9 === 4 ? 'bus' : k % 3 === 1 ? 'taxi' : null;
      const spec = kind === 'bus' ? busMesh(kit, rng) : car(kit, 0, 0, 0, 0, rng, kind === 'taxi' ? 'sedan' : null, kind === 'taxi' ? { color: k % 2 ? 0xf2c21f : 0x2f4a7a } : {});
      if (kind === 'taxi') {
        kit.e.box(-0.1, 1.5, 0, 0.16, 0.14, 0.44, { color: 0xffe08a });
      }
      const root = new THREE.Group();
      root.name = 'traffic';
      const add = (b, m, cast) => {
        if (b.empty) return;
        const mesh = new THREE.Mesh(b.toGeometry(), m);
        mesh.castShadow = cast;
        mesh.receiveShadow = true;
        root.add(mesh);
      };
      add(kit.t, M.toon.material, true);
      add(kit.d, M.toon.material, false);
      add(kit.w, M.window.material, false);
      add(kit.e, M.emissive.material, false);
      const h = lane.axis === 'x' ? (lane.dir > 0 ? 0 : Math.PI) : lane.dir > 0 ? -Math.PI / 2 : Math.PI / 2;
      root.rotation.y = h;
      group.add(root);
      const solid = ctx.colliders.addDynamicBox(spec.L / 2, spec.W / 2, h, Y + 1.7, Y - 0.5);
      cars.push({ lane, root, solid, L: spec.L, u: lane.lo + ((i + rng.range(0.2, 0.7)) / lane.n) * (lane.hi - lane.lo), v: 8, vMax: kind === 'bus' ? 8.5 : rng.range(9, 11.5) });
    }
  }
  const place = (c) => {
    const L = c.lane;
    if (L.axis === 'z') c.root.position.set(L.at, Y + 0.015, c.u);
    else c.root.position.set(c.u, Y + 0.015, L.at);
    c.solid.cx = c.root.position.x;
    c.solid.cz = c.root.position.z + CITY_DZ;
  };
  cars.forEach(place);
  return {
    cars,
    // player: world position (null while she is elsewhere: the cars stand still)
    update(dt, t, player) {
      for (const c of cars) c.solid.off = !player;
      if (!player) return;
      const S = cityLights(t);
      for (const c of cars) {
        const L = c.lane, light = L.axis === 'z' ? S.ave : S.cross;
        let want = c.vMax;
        // the stop line: red, or yellow with room to stop
        const front = (L.c - c.u) * L.dir - c.L / 2 - L.stop;
        if (light !== 'green' && front > -0.6 && (light === 'red' || front > (c.v * c.v) / 7)) want = Math.min(want, Math.sqrt(Math.max(0, 2 * 2.6 * (front - 0.3))));
        for (const o of cars) {
          if (o === c || o.lane !== L) continue;
          let gap = (o.u - c.u) * L.dir;
          if (gap < 0) continue;
          gap -= (o.L + c.L) / 2;
          if (gap < 26) want = Math.min(want, Math.max(0, (gap - 1.8) * 0.75));
        }
        // someone in the road
        const across = L.axis === 'z' ? player.x - L.at : player.z - CITY_DZ - L.at;
        const ahead = ((L.axis === 'z' ? player.z - CITY_DZ : player.x) - c.u) * L.dir - c.L / 2;
        if (Math.abs(across) < 1.9 && ahead > -0.5 && ahead < 24 && player.y < Y + 2 && player.y > Y - 1) want = Math.min(want, Math.max(0, (ahead - 2.4) * 0.8));
        c.v += THREE.MathUtils.clamp(want - c.v, -6.5 * dt, 2.4 * dt);
        if (c.v < 0) c.v = 0;
        c.u += c.v * L.dir * dt;
        if ((c.u - (L.dir > 0 ? L.hi : L.lo)) * L.dir > 0) {
          const start = L.dir > 0 ? L.lo : L.hi;
          if (!cars.some((o) => o !== c && o.lane === L && Math.abs(o.u - start) < 16)) c.u = start;
          else c.v = 0;
        }
        place(c);
      }
    },
  };
}

// ---------------------------------------------------------------------------
// the line overhead
// ---------------------------------------------------------------------------
export function createElevatedTrain(ctx, group, M) {
  const R = RAIL_EL, mid = (R.z0 + R.z1) / 2;
  const root = new THREE.Group();
  root.name = 'elevatedTrain';
  const b = new MeshBuilder(), w = new MeshBuilder(), e = new MeshBuilder();
  const N = 7, L = 18.6, step = 19.2, len = N * step;
  const uvs = [[0, 0], [1, 0], [1, 1], [0, 1]];
  for (let i = 0; i < N; i++) {
    const x = -i * step - L / 2;
    b.box(x, 1.95, 0, L, 2.5, 2.8, { color: 0xdfe3e6, pattern: PAT.SEAM });
    b.box(x, 3.28, 0, L - 0.3, 0.22, 2.4, { color: 0xb8bcc2 });
    b.box(x, 0.5, 0, L - 1.6, 0.5, 2.3, { color: 0x3a3d42 });
    for (const s of [-1, 1]) {
      const z = s * 1.406;
      b.box(x, 1.18, z, L, 0.22, 0.012, { color: 0xf0709a });
      b.box(x, 3.0, z, L, 0.1, 0.012, { color: 0xf0709a });
      for (let k = 0; k < 8; k++) {
        const xa = x - L / 2 + 0.7 + k * 2.2, xb = xa + 1.8, zz = z + s * 0.01;
        if (s > 0) w.quad(V(xa, 1.55, zz), V(xb, 1.55, zz), V(xb, 2.6, zz), V(xa, 2.6, zz), 0xffffff, 244, { uvs });
        else w.quad(V(xb, 1.55, zz), V(xa, 1.55, zz), V(xa, 2.6, zz), V(xb, 2.6, zz), 0xffffff, 244, { uvs });
      }
    }
  }
  for (const [x, s] of [[0.012, 1], [-len + step - L - 0.012, -1]]) {
    const a = s > 0 ? 1.2 : -1.2;
    w.quad(V(x, 1.7, a), V(x, 1.7, -a), V(x, 2.95, -a), V(x, 2.95, a), 0xffffff, 250, { uvs });
    for (const z of [-0.95, 0.95]) e.box(x, 1.1, z, 0.03, 0.18, 0.3, { color: 0xfff4dc });
  }
  for (const [m, mat, cast] of [[b, M.toon.material, true], [w, M.window.material, false], [e, M.emissive.material, false]]) {
    const mesh = new THREE.Mesh(m.toGeometry(), mat);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    root.add(mesh);
  }
  root.visible = false;
  group.add(root);
  // (shaped like the town's train for the soundscape: head, dir, length, state, v, events)
  const tr = {
    root, state: 'wait', timer: 9, dir: 1, head: 0, v: 0, length: len, events: [], y: R.y, z: mid + CITY_DZ,
    update(dt) {
      if (tr.state === 'wait') {
        tr.timer -= dt;
        if (tr.timer <= 0) {
          tr.dir = -tr.dir;
          tr.state = 'run';
          tr.v = 15;
          tr.head = tr.dir > 0 ? -170 : 670;
          root.visible = true;
          root.rotation.y = tr.dir > 0 ? 0 : Math.PI;
        }
        return;
      }
      tr.head += tr.dir * tr.v * dt;
      root.position.set(tr.head, R.y, mid + (tr.dir > 0 ? -2.4 : 2.4));
      if (tr.dir > 0 ? tr.head > 670 + len : tr.head < -170 - len) {
        tr.state = 'wait';
        tr.v = 0;
        tr.timer = 16 + Math.random() * 18;
        root.visible = false;
      }
    },
  };
  return tr;
}

// ---------------------------------------------------------------------------
// the ways people walk (world coordinates): [points, kind, waits for the lights]
// ---------------------------------------------------------------------------
export function cityWalkEdges() {
  const out = [];
  const add = (kind, ...pts) => out.push({ kind, pts: pts.map(([x, z]) => [x, z + CITY_DZ]) });
  const NW = [239.6, -8.6], NE = [264.4, -8.6], SW = [239.6, 16.8], SE = [264.4, 16.8];
  // everyone at once, over the zebras and the diagonals
  add('sig', NW, [241.5, -7.4], [262.5, -7.4], NE);
  add('sig', SW, [241.5, 15.4], [262.5, 15.4], SE);
  add('sig', NW, [240.8, -6.4], [240.8, 14.4], SW);
  add('sig', NE, [263.2, -6.4], [263.2, 14.4], SE);
  add('sig', NW, [244.4, -7], [246.4, -2.2], [257.6, 10.2], [259.6, 15], SE);
  add('sig', NE, [259.6, -7], [257.6, -2.2], [246.4, 10.2], [244.4, 15], SW);
  // the avenue, both sides (round the subway's stairs on the kerb side)
  add('lane', NW, [239, -15], [241.4, -20], [241.4, -41], [239, -45], [238.6, -66]);
  add('lane', [238.6, -66], [238.6, -95]);
  add('lane', NE, [265, -15], [262.6, -20], [262.6, -41], [265, -45], [265.4, -66]);
  add('lane', [265.4, -66], [265.4, -95]);
  add('lane', SW, [241.6, 19], [241.6, 25], [237.6, 28], [237.6, 57]);
  add('lane', [237.6, 57], [237.6, 85]);
  add('lane', SE, [266.4, 20], [266.4, 49.5]);
  add('lane', [266.4, 49.5], [266.4, 85]);
  // along the cross street
  add('lane', NW, [205, -7.4]);
  add('lane', [205, -7.4], [171, -7.4]);
  add('lane', NE, [300, -7.4], [333, -7.4]);
  add('lane', SW, [228, 15.8], [171, 15.8]);
  add('lane', SE, [300, 15.8], [333, 15.8]);
  // the lane of bars, the square, the shopping street, the lane behind the store
  add('lane', [205, -7.4], [205, YOKO.z1], [205, YOKO.z0], [205, -66]);
  add('lane', [205, -66], [238.6, -66]);
  add('lane', [205, -66], [186.6, -66], [186.6, -76.6], [205, -76.6], [205, -66.6]);
  add('lane', [266.4, 49.5], [275, 47.9], [333, 47.9]);
  add('lane', [333, 47.9], [333, 51.1], [275, 51.1], [266.4, 50.2], [266.4, 49.5]);
  add('lane', [237.6, 57], [172, 57]);
  return out;
}
