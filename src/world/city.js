import * as THREE from 'three';
import { RNG } from '../core/rng.js';
import { ChunkedBuilders, PAT, AUDIT } from '../core/builder.js';
import { Atlas, FONTS, drawBoard } from '../render/atlas.js';
import { createToonMaterial, createInteriorMaterial } from '../render/materials.js';
import { Kit, boxFaces, faceBox, faceQuad, fp, signOnFace, acUnit, koshiDoor, windowUnit, parkedCar } from './kit.js';
import { officeGlass, bladeSign, storefront, GROUND_SHOPS } from './commercial.js';
import { benchAt } from './coast.js';
import { buildVending } from './props.js';
import { buildSubway, CITY_STATION } from './subway.js';
import { buildTrees } from './trees.js';
import { FoliageSet, useFoliage, buildFoliageMeshes, shrub, AZALEA, GARDEN_FLOWERS } from './greenery.js';
import { SUBWAY } from './layout.js';
import { vSign, hSign, adPanel } from './citysigns.js';
import { createVision, createCitySignals, createCityTraffic, createElevatedTrain, cityWalkEdges } from './citylife.js';
import { CITY_DZ, CITY_Y, WALK_Y, AVE, CROSS, DEPT, DEPT_ROOF, BRIDGE2, YOKO, CENTERGAI, SQUARE, RAIL_EL, GAME, CITY_WALK, farContext } from './cityplan.js';

// 花見台: the city up the line. A scramble crossing where the avenue meets the street to the
// station, towers hung with signs, a big screen on the corner, a lane of tiny bars, a
// pedestrian shopping street, the elevated railway over the avenue, a footbridge, a department
// store with a garden on its roof, a games arcade. Local coordinates (cityplan.js); the
// subway station under the avenue is the same hall as 桜ヶ浜中央 with its own signs.

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const Y = CITY_Y, W = WALK_Y;
const UV = [[0, 0], [1, 0], [1, 1], [0, 1]];
const FACE = { N: 'front', S: 'back', W: 'left', E: 'right' };

const WALLS = {
  tile: { colors: [0xd8c7aa, 0xcfc2ae, 0xe2d6c2, 0xb9a792], pat: PAT.TILE },
  panel: { colors: [0xc9ccd0, 0xb4bbc2, 0xdedfe0, 0xa3acb5], pat: PAT.SEAM },
  brick: { colors: [0xa86a52, 0x8f5a48, 0xb87a5e], pat: PAT.BRICK },
  glass: { colors: [0x5e6b78, 0x4e5c6c, 0x6c7884], pat: PAT.METAL },
  white: { colors: [0xf0eee8, 0xe4e2dc, 0xf3efe6], pat: PAT.NONE },
  zakkyo: { colors: [0xb9b2a8, 0xa9a49c, 0xc6beb0, 0x9c948c], pat: PAT.TILE },
};

// rectangles left of [x0, z0, x1, z1] once the holes are cut out
function cut(rect, holes) {
  let out = [rect];
  for (const h of holes) {
    const next = [];
    for (const [x0, z0, x1, z1] of out) {
      if (h.x1 <= x0 || h.x0 >= x1 || h.z1 <= z0 || h.z0 >= z1) {
        next.push([x0, z0, x1, z1]);
        continue;
      }
      const a = Math.max(x0, h.x0), b = Math.min(x1, h.x1), c = Math.max(z0, h.z0), d = Math.min(z1, h.z1);
      if (c > z0) next.push([x0, z0, x1, c]);
      if (d < z1) next.push([x0, d, x1, z1]);
      if (a > x0) next.push([x0, c, a, d]);
      if (b < x1) next.push([b, c, x1, d]);
    }
    out = next;
  }
  return out;
}

const flat = (b, x0, z0, x1, z1, y, color, pat = 0) => b.quad(V(x0, y, z1), V(x1, y, z1), V(x1, y, z0), V(x0, y, z0), color, pat);

// ---------------------------------------------------------------------------
// the ground: asphalt, pavements, markings
// ---------------------------------------------------------------------------
const BLOCKS = [[100, -98, 244, -4], [260, -98, 404, -4], [100, 12, 244, 100], [260, 12, 404, 100]];

function streets(ctx) {
  const holes = SUBWAY.exits;
  for (const [x0, z0, x1, z1] of cut([-60, -330, 564, 330], [...BLOCKS.map(([a, b, c, d]) => ({ x0: a, z0: b, x1: c, z1: d })), ...holes])) {
    flat(ctx.builders.get('toon', (x0 + x1) / 2, (z0 + z1) / 2), x0, z0, x1, z1, Y, 0x66686e, PAT.ASPHALT);
  }
  for (const r of BLOCKS) {
    for (const [x0, z0, x1, z1] of cut(r, holes)) {
      // (in pieces, so that each lies in its own chunk)
      for (let x = x0; x < x1; x += 48) for (let z = z0; z < z1; z += 48) flat(ctx.builders.get('toon', x + 1, z + 1), x, z, Math.min(x1, x + 48), Math.min(z1, z + 48), W, 0xc8c2b8, PAT.PAVING);
    }
    const [x0, z0, x1, z1] = r;
    const e = ctx.builders.get('detail', (x0 + x1) / 2, (z0 + z1) / 2);
    for (const [a, b, c, d] of [[x0, z0, x1, z0], [x0, z1, x1, z1], [x0, z0, x0, z1], [x1, z0, x1, z1]]) e.wall(a, b, c, d, Y - 0.1, W + 0.012, 0.18, { color: 0xb0aca4, pattern: PAT.CONCRETE });
    ctx.colliders.addPaved(x0, z0, x1, z1, () => W);
  }
  // carriageways: the road shader's markings, over the asphalt
  const col = new THREE.Color();
  const road = (x0, z0, x1, z1, style, alongX, width, lift = 0.008, v0 = 0) => {
    const b = ctx.builders.get('road', (x0 + x1) / 2, (z0 + z1) / 2);
    col.setRGB(width / 20, 0, 0);
    const i = b.count;
    for (const [x, z] of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]) b.vtx(x, Y + lift, z, 0, 1, 0, col, alongX ? z - z0 : x - x0, (alongX ? x - x0 : z - z0) + v0, style);
    b.idx.push(i, i + 3, i + 2, i, i + 2, i + 1);
  };
  const ax0 = AVE.x - 8, ax1 = AVE.x + 8, cz0 = CROSS.z - 8, cz1 = CROSS.z + 8;
  for (const [a, b] of [[-300, -98], [-98, -46], [-46, cz0 - 6.2], [cz1 + 6.2, 60], [60, 300]]) road(ax0, a, ax1, b, 11, false, 16);
  for (const [a, b] of [[-40, 150], [150, 200], [200, ax0 - 6.2], [ax1 + 6.2, 304], [304, 354], [354, 540]]) road(a, cz0, b, cz1, 11, true, 16);
  road(ax0, cz0 - 6.2, ax1, cz1 + 6.2, 4, false, 16);
  road(ax0 - 6.2, cz0, ax0, cz1, 4, true, 16);
  road(ax1, cz0, ax1 + 6.2, cz1, 4, true, 16);
  // the crossings: a zebra from P to Q, w wide (the stripes across the way walked)
  const zebra = (px, pz, qx, qz, w) => {
    const b = ctx.builders.get('road', (px + qx) / 2, (pz + qz) / 2);
    const L = Math.hypot(qx - px, qz - pz), ux = (qx - px) / L, uz = (qz - pz) / L;
    col.setRGB(L / 20, 0, 0);
    const i = b.count;
    for (const [s, t] of [[0, 0], [L, 0], [L, w], [0, w]]) b.vtx(px + ux * s - uz * (t - w / 2), Y + 0.014, pz + uz * s + ux * (t - w / 2), 0, 1, 0, col, s, (t / w) * 3.6, 5);
    b.idx.push(i, i + 3, i + 2, i, i + 2, i + 1);
  };
  zebra(ax0 + 0.4, cz0 - 3, ax1 - 0.4, cz0 - 3, 4.4);
  zebra(ax0 + 0.4, cz1 + 3, ax1 - 0.4, cz1 + 3, 4.4);
  zebra(ax0 - 3, cz0 + 0.4, ax0 - 3, cz1 - 0.4, 4.4);
  zebra(ax1 + 3, cz0 + 0.4, ax1 + 3, cz1 - 0.4, 4.4);
  // the two diagonals, broken where they meet
  const X0 = ax0 + 1.6, X1 = ax1 - 1.6, Z0 = cz0 + 1.6, Z1 = cz1 - 1.6, k = 0.36;
  for (const [px, pz, qx, qz] of [[X0, Z0, X1, Z1], [X0, Z1, X1, Z0]]) {
    zebra(px, pz, px + (qx - px) * k, pz + (qz - pz) * k, 4.0);
    zebra(px + (qx - px) * (1 - k), pz + (qz - pz) * (1 - k), qx, qz, 4.0);
  }
  zebra(AVE.x - 2.2, CROSS.z, AVE.x + 2.2, CROSS.z, 4.0);
  // stop lines
  const line = (x0, z0, x1, z1) => flat(ctx.builders.get('detail', (x0 + x1) / 2, (z0 + z1) / 2), x0, z0, x1, z1, Y + 0.02, 0xeeeeea);
  line(ax0 + 0.4, cz0 - 7.2, AVE.x - 0.3, cz0 - 6.8);
  line(AVE.x + 0.3, cz1 + 6.8, ax1 - 0.4, cz1 + 7.2);
  line(ax1 + 6.8, CROSS.z + 0.3, ax1 + 7.2, cz1 - 0.4);
  line(ax0 - 7.2, cz0 + 0.4, ax0 - 6.8, CROSS.z - 0.3);
  // tactile paving at the corners and down the pavements
  const t = ctx.builders.get('detail', AVE.x, CROSS.z);
  for (const [cx, sx] of [[ax0, -1], [ax1, 1]]) for (const [cz, sz] of [[cz0, -1], [cz1, 1]]) {
    flat(t, Math.min(cx + sx * 0.4, cx + sx * 6), cz + sz * 0.4 - 0.3, Math.max(cx + sx * 0.4, cx + sx * 6), cz + sz * 0.4 + 0.3, W + 0.012, 0xe8bb3a, PAT.TILE);
    flat(t, cx + sx * 0.4 - 0.3, Math.min(cz + sz * 0.7, cz + sz * 6), cx + sx * 0.4 + 0.3, Math.max(cz + sz * 0.7, cz + sz * 6), W + 0.012, 0xe8bb3a, PAT.TILE);
  }
}

const TENANTS = [
  ['焼肉', '#c0281f', '#fff6dc'], ['寿司', '#ffffff', '#c0281f'], ['酒場', '#20304a', '#ffd890'], ['整体院', '#ffffff', '#2e8a4a'], ['ネイル', '#ffd6e8', '#b8325a'], ['質屋', '#1f3a8a', '#ffffff'],
  ['眼科', '#ffffff', '#1f6fd0'], ['内科', '#e8f6ee', '#2e8a4a'], ['薬局', '#2e9a5a', '#ffffff'], ['将棋', '#f6efe0', '#3a2a1f'], ['珈琲', '#3a2a1f', '#ffe9c0'], ['洋食', '#ffb02a', '#7a1410'],
  ['中華料理', '#d8282a', '#ffe14a'], ['餃子', '#ffe14a', '#c0281f'], ['カレー', '#f0a020', '#ffffff'], ['音楽教室', '#5a3a8a', '#ffffff'], ['旅行', '#1fa0d0', '#ffffff'], ['写真館', '#2a2a30', '#ffffff'],
  ['クラブ活動用品', '#1f6fd0', '#ffe14a'], ['漫画', '#ff5a8a', '#ffffff'], ['ゲーム', '#4a1f8a', '#7af0ff'], ['うどん', '#f6efe0', '#1f3a5a'], ['ラーメン', '#c0392b', '#ffffff'], ['スイーツ', '#ff9ac0', '#ffffff'],
];
const BOARDS = [
  ['オフィス家具 ハナミ', 'SHOWROOM', '#ffffff', '#20304a'], ['ダンス教室 ステップ', '体験無料', '#ff6a9a', '#ffffff'], ['個室ダイニング 灯', 'DINING', '#2a1a12', '#ffc878'], ['ヘアサロン ミント', 'HAIR', '#aee0d0', '#1f4a3a'],
  ['中古カメラ 三日月', '高価買取', '#ffe14a', '#1f1f28'], ['英会話 HELLO', 'ENGLISH', '#1f6fd0', '#ffffff'], ['手芸と生地 糸ぐるま', 'CRAFT', '#fff0d0', '#a84a2a'], ['フィットネス 24', '入会受付中', '#1f1f28', '#4affb0'],
];

// ---------------------------------------------------------------------------
// a tower: shops at its foot, offices or a stack of tenants above, signs all over it
// ---------------------------------------------------------------------------
function tower(ctx, o) {
  const { x0, x1, z0, z1 } = o;
  const rng = new RNG(o.seed);
  const g = o.g ?? 4.4, fh = o.fh ?? 3.4, floors = o.floors;
  const H = g + (floors - 1) * fh;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0;
  const kit = new Kit(ctx, cx, cz);
  const t = kit.t;
  const S = WALLS[o.style] ?? WALLS.tile;
  const wall = o.color ?? rng.pick(S.colors);
  if (o.hollow) {
    t.box(cx, W + g + (H - g) / 2, cz, w, H - g, d, { color: wall, pattern: S.pat });
    ctx.colliders.addBox(cx, cz, w / 2, d / 2, 0, W + H, W + g - 0.3);
  } else {
    t.box(cx, W + H / 2, cz, w, H, d, { color: wall, pattern: S.pat, ao: 0.05 });
    ctx.colliders.addBox(cx, cz, w / 2, d / 2, 0, W + H);
  }
  const F = boxFaces(cx, W, cz, w, d);
  const seed = rng.int(0, 200);
  for (const k of 'NSWE') {
    const face = F[FACE[k]], len = face.len, front = (o.fronts ?? '').includes(k);
    if ((o.blind ?? '').includes(k)) continue;
    const z = o.style === 'zakkyo' && front;
    for (let f = 1; f < floors; f++) {
      const y = g + (f - 1) * fh;
      if (z) {
        officeGlass(kit, face, 0.4, len - 0.4, y + 1.05, fh - 1.35, seed + f * 3);
        faceBox(kit.d, face, len / 2, y - 0.02, len, 0.1, 0.16, 0.14, 0x8f8a82);
      } else officeGlass(kit, face, 0.45, len - 0.45, y + (o.style === 'glass' ? 0.35 : 0.8), fh - (o.style === 'glass' ? 0.5 : 1.3), seed + f);
    }
    if (o.style === 'glass') {
      const n = Math.max(2, Math.round(len / 2.4));
      for (let i = 0; i <= n; i++) faceBox(kit.d, face, 0.45 + (i * (len - 0.9)) / n, g, 0.09, H - g, 0.3, 0.3, 0xaab3bb);
    } else if (!z) {
      const n = Math.max(2, Math.round(len / 3.2));
      for (let i = 0; i <= n; i++) faceBox(t, face, 0.45 + (i * (len - 0.9)) / n, g, i === 0 || i === n ? 0.9 : 0.7, H - g, 0.12, 0.1, wall, S.pat);
      if (o.style !== 'brick') for (let f = 1; f < floors; f++) faceBox(kit.d, face, len / 2, g + (f - 1) * fh + 0.68, len + 0.06, 0.12, 0.2, 0.18, 0xe6e2da);
    }
    // the shops along its foot
    const shops = o.shops?.[k], eaves = [];
    // (boards hang in front of the glass front's mullions, not behind them)
    const off = o.style === 'glass' ? 0.36 : 0.2;
    if (shops) {
      const n = shops.length, each = (len - 0.4) / n;
      shops.forEach((shop, i) => {
        const s0 = 0.2 + i * each + 0.15, s1 = 0.2 + (i + 1) * each - 0.15;
        eaves.push([s0 - 0.25, s1 + 0.25, storefront(ctx, kit, face, 0, g, shop, rng, { lobby: false, s0, s1 })]);
        const p = fp(face, (s0 + s1) / 2, 0, 1.3);
        ctx.interactables.push({ kind: 'shop', x: p.x, z: p.z, r: 1.7, y: W, label: `${shop.name}をのぞく`, shop: shop.name, shopKind: 'city', text: shop.sub });
        // the light the window throws on the pavement
        const q = fp(face, (s0 + s1) / 2, 0, 1.6);
        ctx.lamps.push({ x: q.x, y: W + 3, z: q.z, r: Math.min(5.5, 2.6 + each * 0.35), color: shop.glow ?? 0xffe2b8, floor: W });
      });
    }
    // signs laid on the wall, floor by floor
    for (const s of o.bands?.[k] ?? []) {
      const uv = s.uv ?? hSign(ctx.atlas2, s.t, s.sub, s.bg, s.fg, { font: s.font });
      const bw = Math.min(len - 0.5, s.w ?? len - 0.7), bh = s.h ?? 0.92;
      signOnFace(kit, face, s.s ?? len / 2, g + ((s.f ?? 1) - 1) * fh + (s.dy ?? 0.06), bw, bh, off, uv, s.glow ?? 1.0, 0x2e3036);
    }
    for (const s of o.blades?.[k] ?? []) {
      const uv = vSign(ctx.atlas2, s.t, s.bg, s.fg, s);
      const sw = s.size ?? 1.1, sh = Math.min(H - (s.y ?? g) - 0.4, sw / uv.aspect);
      bladeSign(kit, face, s.at < 0 ? len + s.at : s.at, s.y ?? g + 0.4, sw, sh, 0.16, uv, 1.25, 0x2e3036);
    }
    for (const s of o.ads?.[k] ?? []) {
      const sw = Math.min(len - 0.6, s.w), sh = s.h ?? sw * 0.5;
      signOnFace(kit, face, s.at ?? len / 2, s.y, sw, sh, off + 0.04, adPanel(ctx.atlas2, s.id, 512, Math.round((512 * sh) / sw)), 1.0, 0x2e3036);
    }
    // the small tenants: blade signs up the wall at all heights, lettering in the windows,
    // a lit box over the pavement by each door
    if (front && !o.quiet) {
      // (nothing hung in front of a screen)
      const c0 = o.clear?.[k], inClear = (s, y, h) => c0 && s > c0[0] - 0.8 && s < c0[1] + 0.8 && y < c0[3] && y + h > c0[2];
      const taken = (o.blades?.[k] ?? []).map((s) => [s.at < 0 ? len + s.at : s.at, s.y ?? g + 0.4]);
      const lanes = Math.max(2, Math.round(len / 4.6));
      for (let i = 0; i < lanes; i++) {
        const s = 0.6 + ((len - 1.2) * (i + 0.5)) / lanes + rng.range(-0.5, 0.5);
        let y = g + rng.range(0.2, 1.2);
        while (y < Math.min(H - 5, 19)) {
          const [tx, bg, fg] = rng.pick(TENANTS), sw = rng.range(0.78, 1.15);
          const uv = vSign(ctx.atlas2, tx, bg, fg, { w: 72 }), sh = sw / uv.aspect;
          if (!inClear(s, y, sh) && !taken.some(([ts, ty]) => Math.abs(ts - s) < 1.6 && ty < y + sh + 0.4 && ty + 9 > y)) bladeSign(kit, face, s, y, sw, sh, 0.16, uv, 1.2, 0x2e3036);
          y += sh + rng.range(0.6, 4.5);
          if (rng.chance(0.35)) break;
        }
      }
      if (!z) for (let f = 1; f < Math.min(floors, 5); f++) if (rng.chance(0.55)) {
        const [tx, sub2, bg, fg] = rng.pick(BOARDS), bw = Math.min(len * 0.62, rng.range(5, 9)), bs = rng.range(bw / 2 + 0.5, len - bw / 2 - 0.5), by = g + (f - 1) * fh + 0.02;
        if (!inClear(bs, by, 1.5) || Math.abs(bs - (c0[0] + c0[1]) / 2) > (c0[1] - c0[0] + bw) / 2) signOnFace(kit, face, bs, by, bw, bw / 6.2, off + 0.02, hSign(ctx.atlas2, tx, sub2, bg, fg, { w: 400, h: 65 }), 1.05, 0x2e3036);
      }
      for (let i = 0; i < Math.round(len / 7); i++) {
        const s = 1.2 + ((len - 2.4) * (i + rng.range(0.2, 0.8))) / Math.round(len / 7), [tx, bg, fg] = rng.pick(TENANTS);
        // (out past the edge of the canopy or awning, on an arm over it: hung where it was, the
        // canopy cut the corner off it)
        let reach = 0.5;
        for (const [a, b, r] of eaves) if (s > a - 0.1 && s < b + 0.1) reach = Math.max(reach, r);
        const so = reach + 0.44;
        faceBox(kit.d, face, s, 3.41, 0.05, 0.05, so + 0.3, so + 0.3, 0x2e3036);
        bladeSign(kit, face, s, 2.65, 0.72, 0.72, so, ctx.atlas2.draw('cube:' + tx, 72, 72, (c, w2, h2) => drawBoard(c, w2, h2, { text: tx.slice(0, 2), bg, fg, weather: false })), 1.0, 0x2e3036);
      }
    }
    // neon up the corners and along the parapet
    if (o.neon && front) {
      const e = kit.e;
      for (const s of [0.12, len - 0.12]) faceBox(e, face, s, g + 0.2, 0.09, H - g, 0.06, 0.2, o.neon);
      faceBox(e, face, len / 2, H + 0.3, len, 0.09, 0.06, 0.2, o.neon);
    }
  }
  // parapet, the roof and what stands on it
  const top = W + H;
  for (const [x, z, sx, sz] of [[cx, z0 + 0.1, w + 0.06, 0.22], [cx, z1 - 0.1, w + 0.06, 0.22], [x0 + 0.1, cz, 0.22, d], [x1 - 0.1, cz, 0.22, d]]) t.box(x, top + 0.45, z, sx, 0.9, sz, { color: wall, pattern: S.pat });
  t.box(cx, top + 0.02, cz, w - 0.3, 0.04, d - 0.3, { color: 0x8f9296, pattern: PAT.CONCRETE });
  if (!o.bareRoof) {
    const px = cx + rng.range(-w / 5, w / 5), pz = cz + rng.range(-d / 5, d / 5);
    t.box(px, top + 1.4, pz, 3.2, 2.8, 3.4, { color: 0xd8d4cc, pattern: PAT.CONCRETE });
    if (rng.chance(0.75)) {
      const tx = px + (px > cx ? -3 : 3);
      for (const [a, b] of [[-0.8, -0.8], [0.8, -0.8], [0.8, 0.8], [-0.8, 0.8]]) t.box(tx + a, top + 0.6, pz + b, 0.09, 1.2, 0.09, { color: 0x6a6e72 });
      t.cyl(tx, top + 1.2, pz, 1.1, 1.1, 1.9, 12, 0xb8c4c8, PAT.SEAM);
    }
    for (let i = 0; i < rng.int(2, 5); i++) acUnit(t, cx + rng.range(-w / 2 + 1, w / 2 - 1), top, cz + rng.range(-d / 2 + 1, d / 2 - 1), rng.pick([0, Math.PI / 2]));
    if (rng.chance(0.5)) t.rod(V(px, top + 2.8, pz), V(px, top + 7.5, pz), 0.06, 0.02, 5, 0xb9bdc2);
  }
  if (H > 32) for (const [a, b] of [[x0 + 0.4, z0 + 0.4], [x1 - 0.4, z1 - 0.4]]) kit.e.box(a, top + 1.1, b, 0.3, 0.3, 0.3, { color: 0xff3a2a });
  // an advertisement on the roof, on its frame
  for (const s of o.roofs ?? []) {
    const n = { N: [0, -1], S: [0, 1], W: [-1, 0], E: [1, 0] }[s.face];
    const bw = Math.min((n[0] ? d : w) - 1, s.w), bh = s.h ?? bw * 0.42;
    const px = cx + n[0] * (w / 2 - 0.7), pz = cz + n[1] * (d / 2 - 0.7);
    const r = V(n[1], 0, -n[0]);
    const face = { o: V(px - (r.x * bw) / 2, top, pz - (r.z * bw) / 2), r, n: V(n[0], 0, n[1]), len: bw };
    for (const e of [0.12, 0.5, 0.88]) {
      const q = fp(face, bw * e, 0, -0.5);
      t.box(q.x, top + (1.2 + bh) / 2, q.z, 0.16, bh + 1.2, 0.16, { color: 0x5a5e62 });
    }
    signOnFace(kit, face, bw / 2, 1.1, bw, bh, 0, adPanel(ctx.atlas2, s.id, 512, Math.round((512 * bh) / bw)), 1.1, 0x3a3d42);
    for (const e of [0.2, 0.5, 0.8]) kit.e.box(...fp(face, bw * e, 1.0, 0.7).toArray(), 0.5, 0.1, 0.2, { color: 0xffffff });
  }
  return { H, top, F, kit, wall };
}

// ---------------------------------------------------------------------------
// the shops and their signs
// ---------------------------------------------------------------------------
const G = Object.fromEntries(GROUND_SHOPS.map((s) => [s.kind, s]));
const SHOP = {
  drug: { name: 'ドラッグ スマイル', sub: 'くすり・コスメ', bg: '#ffe14a', fg: '#d8282a', font: 'bold', glow: 0xfff2c0 },
  kaden: { name: '家電のミライ', sub: 'カメラ・パソコン・ゲーム', bg: '#e0202a', fg: '#fff6c0', font: 'bold', glow: 0xffe0d0 },
  music: { name: 'レコード 音の森', sub: 'CD・LP・試聴できます', bg: '#1f1f28', fg: '#ff9ac0', font: 'maru', glow: 0xffb0d0 },
  books: { name: '花見台書房', sub: '本・雑誌・文庫', bg: '#20405a', fg: '#ffffff', font: 'mincho' },
  sneaker: { name: 'スニーカー RUNRUN', sub: 'SHOES', bg: '#ffffff', fg: '#e8432e', font: 'latin' },
  crepe: { name: 'クレープ ポム', sub: 'CREPE', bg: '#ffd0e0', fg: '#b8325a', font: 'maru', awning: ['#ff8ab0', '#ffffff'], glow: 0xffc0d8 },
  hamburger: { name: 'バーガー ヒヨコ', sub: 'HAMBURGER', bg: '#ffb02a', fg: '#8a1f1a', font: 'bold', glow: 0xffd890 },
  donut: { name: 'ドーナツ まるまる', sub: 'DOUGHNUT', bg: '#7ad0c8', fg: '#ffffff', font: 'maru', awning: ['#7ad0c8', '#ffffff'] },
  game2: { name: 'カードとホビー 星屑', sub: 'TCG・プラモ', bg: '#3a2a7a', fg: '#ffe14a', font: 'bold', glow: 0xc8b0ff },
  gyudon: { name: '牛丼 まるはち', sub: '24時間営業', bg: '#f08a24', fg: '#ffffff', font: 'bold', glow: 0xffc890 },
  cosme: { name: 'コスメ LUMIE', sub: 'COSMETICS', bg: '#ffffff', fg: '#c84a7a', font: 'latin', glow: 0xffe0f0 },
  glasses: { name: 'メガネ 一番星', sub: '最短30分', bg: '#ffffff', fg: '#1f5fa8', font: 'gothic' },
  hundred: { name: '100円 ぽっきり', sub: 'なんでも100円', bg: '#2e9a4a', fg: '#fff6c0', font: 'bold' },
  used: { name: '古着 RETRO', sub: 'USED CLOTHING', bg: '#8a3a2a', fg: '#ffe9c0', font: 'brush' },
  tapioca: { name: 'タピオカ もちもち', sub: 'BUBBLE TEA', bg: '#c8a078', fg: '#ffffff', font: 'maru', awning: ['#c8a078', '#fff6e8'] },
  soba: { name: '立ち食いそば 駅前庵', sub: 'かけ 320円', bg: '#1f3a5a', fg: '#ffffff', font: 'brush' },
};
const B = (t, bg, fg, at, o = {}) => ({ t, bg, fg, at, ...o });

function blocks(ctx) {
  const T = (o) => tower(ctx, o);
  // --- north-west: the arcade on the corner, then the avenue -----------------------------
  T({ x0: 213, x1: 234.5, z0: -31, z1: -10.5, floors: 9, g: 4.8, style: 'glass', seed: 11, hollow: true, fronts: 'SE', blind: 'WN', neon: 0xff4ab0,
    bands: { S: [{ uv: adPanel(ctx.atlas2, 'game', 512, 128), h: 3.2, w: 13, f: 1, dy: 0.2 }], E: [{ uv: adPanel(ctx.atlas2, 'game', 512, 128), h: 3.2, w: 13, f: 1, dy: 0.2 }] },
    blades: { S: [B('カラオケメロディ', '#1a1450', '#7af0ff', 0.7, { size: 1.5, y: 9.2, edge: '#ff5ab0', font: 'bold' })], E: [B('カラオケメロディ', '#1a1450', '#7af0ff', -0.7, { size: 1.5, y: 9.2, edge: '#ff5ab0', font: 'bold' })] },
    roofs: [{ face: 'S', id: 'soda', w: 17, h: 7 }, { face: 'E', id: 'sea', w: 15, h: 6.6 }] });
  T({ x0: 213, x1: 234.5, z0: -46, z1: -31.3, floors: 7, style: 'zakkyo', seed: 12, color: 0xe6d3ae, fronts: 'E', blind: 'WNS', shops: { E: [SHOP.gyudon, SHOP.glasses] },
    bands: { E: [{ t: '居酒屋 とりどり', sub: '2F  焼き鳥と地酒', bg: '#7a1f1a', fg: '#ffe9b0', f: 1, font: 'brush' }, { t: 'まんが喫茶 ねこまち', sub: '3F  24h', bg: '#ffe14a', fg: '#2a2a2a', f: 2 }, { t: '英会話 HELLO', bg: '#1f6fd0', fg: '#ffffff', f: 3 }, { t: '美容室 SORA', bg: '#f6e0e8', fg: '#8a2a4a', f: 4 }, { t: '占い 星の館', bg: '#3a1f6a', fg: '#ffd24a', f: 5, font: 'mincho' }] },
    blades: { E: [B('居酒屋とりどり', '#7a1f1a', '#ffe9b0', 0.7, { font: 'brush' }), B('まんが喫茶', '#ffe14a', '#2a2a2a', -0.7)] } });
  T({ x0: 213, x1: 234.5, z0: -62, z1: -46.3, floors: 10, style: 'panel', seed: 13, fronts: 'EN', blind: 'WS', shops: { E: [SHOP.music, SHOP.donut], N: [SHOP.soba, G.eyewear] },
    blades: { E: [B('予備校合格ゼミ', '#ffffff', '#d8282a', 0.7, { size: 1.3 })], N: [B('ホテル花見台', '#20304a', '#ffe9b0', -0.8, { size: 1.4, y: 8 })] },
    ads: { N: [{ id: 'fair', w: 14, h: 6, y: 16 }] } });
  T({ x0: 168, x1: 196.3, z0: -36, z1: -10.5, floors: 8, style: 'tile', seed: 14, fronts: 'S', blind: 'EN', shops: { S: [SHOP.books, SHOP.hamburger, SHOP.cosme] },
    blades: { S: [B('花見台書房', '#20405a', '#ffffff', 0.7, { size: 1.2 }), B('バーガー', '#ffb02a', '#8a1f1a', 14, { size: 1.1, font: 'bold' })] }, ads: { S: [{ id: 'phone', w: 12, h: 6.4, y: 15, at: 20 }] } });
  T({ x0: 168, x1: 196.3, z0: -62, z1: -36.3, floors: 6, style: 'white', seed: 15, fronts: 'N', blind: 'ES', shops: { N: [G.cafe, G.phone, G.florist] }, blades: { N: [B('歯科', '#ffffff', '#1f6fd0', -0.7), B('学習塾', '#ffe14a', '#c0392b', 0.7)] } });
  // --- north-east: the big screen on the corner, the electronics store ---------------------
  T({ x0: 269.5, x1: 292, z0: -33, z1: -10.5, floors: 10, g: 4.8, style: 'glass', color: 0x46505e, seed: 21, fronts: 'WS', blind: 'NE', clear: { W: [12.2, 22.5, 8, 17], S: [0, 10.4, 8, 17] }, neon: 0x4ae0ff, shops: { W: [SHOP.drug, SHOP.sneaker], S: [SHOP.drug, SHOP.crepe] },
    roofs: [{ face: 'W', id: 'song', w: 18, h: 7.4 }, { face: 'S', id: 'song', w: 18, h: 7.4 }] });
  T({ x0: 269.5, x1: 292, z0: -49, z1: -33.3, floors: 7, style: 'zakkyo', seed: 22, color: 0xdcb79c, fronts: 'W', blind: 'NES', shops: { W: [SHOP.hamburger, G.tea] },
    bands: { W: [{ t: 'カフェ 雲の上', sub: '2F  パンケーキ', bg: '#e8f4fb', fg: '#3a6a9a', f: 1, font: 'maru' }, { t: 'ダンススタジオ BEAT', bg: '#2a2a2a', fg: '#ff9ac0', f: 2 }, { t: 'ネイル・まつげ', bg: '#fbe8f0', fg: '#a8325a', f: 3 }, { t: 'ボードゲーム さいころ', bg: '#2e7a5a', fg: '#ffffff', f: 4 }, { t: '貸し会議室', bg: '#ffffff', fg: '#333333', f: 5 }] },
    blades: { W: [B('パンケーキ', '#e8f4fb', '#3a6a9a', -0.7, { font: 'maru' }), B('ボードゲーム', '#2e7a5a', '#ffffff', 0.7)] } });
  T({ x0: 269.5, x1: 292, z0: -66, z1: -49.3, floors: 11, style: 'white', color: 0xf4f2ee, seed: 23, fronts: 'W', blind: 'NES', neon: 0xffd24a, shops: { W: [SHOP.kaden, SHOP.kaden] },
    blades: { W: [B('家電のミライ', '#e0202a', '#fff6c0', 1.0, { size: 2.1, y: 6, font: 'bold' })] }, ads: { W: [{ id: 'phone', w: 11, h: 6.2, y: 20 }] }, roofs: [{ face: 'W', id: 'phone', w: 14, h: 6 }] });
  T({ x0: 269.5, x1: 292, z0: -97, z1: -66.3, floors: 8, style: 'brick', seed: 24, fronts: 'W', blind: 'NES', shops: { W: [G.bakery, SHOP.glasses, G.washoku] }, blades: { W: [B('ビジネスホテル', '#1f2a4a', '#ffffff', -0.9, { size: 1.3 }), B('和食', '#3a2a1f', '#f6e7c0', 0.8, { font: 'brush' })] } });
  T({ x0: 292.3, x1: 312, z0: -31, z1: -10.5, floors: 6, style: 'zakkyo', seed: 25, color: 0xe4cdb6, fronts: 'S', blind: 'WNE', shops: { S: [SHOP.game2, SHOP.tapioca] },
    bands: { S: [{ t: 'ビリヤード 8BALL', bg: '#0f4a3a', fg: '#ffffff', f: 1 }, { t: '楽器・スタジオ', sub: 'ギター入荷', bg: '#2a1a12', fg: '#ffb04a', f: 2 }, { t: 'ヨガ・ピラティス', bg: '#e8f6ee', fg: '#2e7a5a', f: 3 }] }, blades: { S: [B('カードホビー', '#3a2a7a', '#ffe14a', 0.7, { font: 'bold' })] } });
  T({ x0: 312.3, x1: 354, z0: -34, z1: -10.5, floors: 9, style: 'glass', seed: 26, fronts: 'S', blind: 'WN', shops: { S: [SHOP.cosme, SHOP.books, G.fashion, SHOP.gyudon] }, blades: { S: [B('花見台タワービル', '#ffffff', '#20304a', 0.8, { size: 1.2 })] } });
  // --- south-west: the department store, the lane behind it ----------------------------------
  department(ctx);
  T({ x0: 168, x1: 195.7, z0: 18.5, z1: 54, floors: 8, style: 'panel', seed: 32, fronts: 'NS', blind: 'E', shops: { N: [SHOP.hundred, SHOP.used, G.shoes], S: [G.laundry, G.realestate, G.izakaya] }, blades: { N: [B('カラオケ', '#2a2a6a', '#ffe14a', 0.7, { size: 1.3, font: 'bold' }), B('古着RETRO', '#8a3a2a', '#ffe9c0', 16)] }, ads: { N: [{ id: 'ramen', w: 13, h: 6.5, y: 14 }] } });
  T({ x0: 213, x1: 234.5, z0: 60, z1: 98, floors: 9, style: 'tile', seed: 33, fronts: 'EN', blind: 'W', shops: { E: [SHOP.donut, G.books, SHOP.cosme, G.yakiniku], N: [G.izakaya, SHOP.music] }, blades: { E: [B('焼肉ほむら', '#1f1f1f', '#ff8a3a', 0.8, { font: 'bold', size: 1.2 })], N: [B('居酒屋', '#c0392b', '#ffffff', 0.7, { font: 'brush' })] } });
  T({ x0: 168, x1: 212.7, z0: 60, z1: 80, floors: 6, style: 'white', seed: 34, fronts: 'N', blind: 'E', shops: { N: [G.ramen, G.gyudon, G.cafe, SHOP.glasses, G.drug] }, blades: { N: [B('バー月光', '#1f1f28', '#e8c060', 0.8, { font: 'mincho' }), B('らーめん', '#c0392b', '#fff6dc', -0.8, { font: 'bold' }), B('スナック', '#6a1f5a', '#ffd0f0', 21)] } });
  // --- south-east: センター街 ------------------------------------------------------------------
  T({ x0: 269.5, x1: 290, z0: 18.5, z1: 32, floors: 9, style: 'zakkyo', seed: 41, color: 0xf2e6cc, fronts: 'WN', blind: 'ES', neon: 0xffe14a, shops: { W: [SHOP.hamburger], N: [SHOP.crepe, SHOP.sneaker] },
    bands: { N: [{ t: 'カラオケ ハルカ', sub: '2F〜6F  朝まで歌える', bg: '#2a1a6a', fg: '#ffe14a', f: 1, font: 'bold' }, { t: 'ボウリング・ダーツ', bg: '#1f6fd0', fg: '#ffffff', f: 2 }, { t: 'スイーツ食べ放題', bg: '#ff9ac0', fg: '#ffffff', f: 3, font: 'maru' }, { t: 'プラネタリウム喫茶', bg: '#0f1a4a', fg: '#c8e0ff', f: 5, font: 'mincho' }], W: [{ t: 'カラオケ ハルカ', bg: '#2a1a6a', fg: '#ffe14a', f: 1, font: 'bold' }, { t: 'ボウリング・ダーツ', bg: '#1f6fd0', fg: '#ffffff', f: 2 }, { t: 'スイーツ食べ放題', bg: '#ff9ac0', fg: '#ffffff', f: 3, font: 'maru' }] },
    blades: { N: [B('カラオケハルカ', '#2a1a6a', '#ffe14a', -0.8, { size: 1.5, font: 'bold', y: 17 })], W: [B('カラオケハルカ', '#2a1a6a', '#ffe14a', 0.8, { size: 1.5, font: 'bold', y: 17 })] }, roofs: [{ face: 'N', id: 'fair', w: 15, h: 6 }] });
  T({ x0: 269.5, x1: 290, z0: 32.3, z1: 46, floors: 7, style: 'brick', seed: 42, fronts: 'WS', blind: 'NE', shops: { W: [SHOP.music, SHOP.tapioca], S: [SHOP.game2, SHOP.crepe, SHOP.used] }, blades: { W: [B('レコード音の森', '#1f1f28', '#ff9ac0', -0.8, { font: 'maru' })], S: [B('カードホビー', '#3a2a7a', '#ffe14a', 0.7, { font: 'bold' }), B('古着', '#8a3a2a', '#ffe9c0', -0.7)] } });
  T({ x0: 290.3, x1: 312, z0: 18.5, z1: 32, floors: 6, style: 'panel', seed: 43, color: 0xc4dce0, fronts: 'N', blind: 'WSE', shops: { N: [G.zakka100, SHOP.cosme, G.phone] }, blades: { N: [B('美容外科', '#ffffff', '#c84a7a', 0.7)] } });
  T({ x0: 312.3, x1: 354, z0: 18.5, z1: 32, floors: 8, style: 'tile', seed: 44, fronts: 'N', blind: 'WS', shops: { N: [G.washoku, SHOP.kaden, G.eyewear, G.fashion] }, ads: { N: [{ id: 'sea', w: 14, h: 7, y: 14 }] } });
  T({ x0: 290.3, x1: 305, z0: 32.3, z1: 46, floors: 4, style: 'white', seed: 45, fronts: 'S', blind: 'NEW', shops: { S: [G.cake, SHOP.donut] }, blades: { S: [B('ケーキ', '#fbf4ee', '#8a5a6a', 0.7)] } });
  T({ x0: 305.3, x1: 321, z0: 32.3, z1: 46, floors: 6, style: 'zakkyo', seed: 46, color: 0xf0d8dc, fronts: 'S', blind: 'NEW', shops: { S: [SHOP.books, SHOP.sneaker] }, bands: { S: [{ t: 'アニメ・ホビー館', bg: '#ff5a8a', fg: '#ffffff', f: 1, font: 'bold' }, { t: '占い 星の館', bg: '#3a1f6a', fg: '#ffd24a', f: 2, font: 'mincho' }, { t: '猫カフェ ねこまる', bg: '#fff0d0', fg: '#8a5a2a', f: 3, font: 'maru' }] }, blades: { S: [B('猫カフェ', '#fff0d0', '#8a5a2a', -0.7, { font: 'maru' })] } });
  T({ x0: 321.3, x1: 354, z0: 32.3, z1: 46, floors: 5, style: 'tile', seed: 47, fronts: 'S', blind: 'NW', shops: { S: [G.shoes, G.bakery, SHOP.hundred] } });
  T({ x0: 269.5, x1: 288, z0: 53, z1: 71, floors: 8, style: 'zakkyo', seed: 48, color: 0xdccbe0, fronts: 'WN', blind: 'SE', shops: { W: [SHOP.gyudon, SHOP.hundred], N: [SHOP.hamburger, SHOP.cosme] },
    bands: { N: [{ t: '焼き鳥 大将', sub: '2F', bg: '#7a1f1a', fg: '#ffe9b0', f: 1, font: 'brush' }, { t: 'ゲーム音楽バー 8bit', bg: '#101828', fg: '#4affb0', f: 2, font: 'bold' }, { t: 'まんが喫茶 ねこまち', bg: '#ffe14a', fg: '#2a2a2a', f: 3 }] }, blades: { N: [B('焼き鳥', '#7a1f1a', '#ffe9b0', 0.7, { font: 'brush' })], W: [B('牛丼', '#f08a24', '#ffffff', 0.7, { font: 'bold' }), B('100円', '#2e9a4a', '#fff6c0', -0.7, { font: 'bold' })] } });
  T({ x0: 288.3, x1: 304, z0: 53, z1: 70, floors: 5, style: 'brick', seed: 49, fronts: 'N', blind: 'WES', shops: { N: [G.cafe, SHOP.used] }, blades: { N: [B('喫茶ルナ', '#3a2a1f', '#ffd890', 0.7, { font: 'mincho' })] } });
  T({ x0: 304.3, x1: 322, z0: 53, z1: 70, floors: 7, style: 'panel', seed: 50, color: 0xf4efe4, fronts: 'N', blind: 'WES', shops: { N: [SHOP.drug, G.florist] }, ads: { N: [{ id: 'soda', w: 12, h: 6, y: 12 }] } });
  T({ x0: 322.3, x1: 354, z0: 53, z1: 70, floors: 5, style: 'white', seed: 51, fronts: 'N', blind: 'WS', shops: { N: [G.ramen, G.tea, SHOP.glasses] } });
  T({ x0: 269.5, x1: 290, z0: 71.3, z1: 98, floors: 11, style: 'glass', seed: 52, fronts: 'W', blind: 'N', shops: { W: [G.realestate, SHOP.books, SHOP.donut] }, blades: { W: [B('花見台信用金庫', '#2e8a4a', '#ffffff', 0.9, { size: 1.3 })] } });
}

// ---------------------------------------------------------------------------
// 花見台百貨店: the hall with its lift on the corner, the garden on the roof
// ---------------------------------------------------------------------------
function wallGap(ctx, b, x0, z0, x1, z1, y0, y1, th, gaps, color, pat = 0) {
  // a wall along x or z with openings: gaps [a, b, top]
  const alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0);
  const a0 = alongX ? x0 : z0, a1 = alongX ? x1 : z1;
  const piece = (a, c, yb, yt, solid) => {
    if (c - a < 0.02) return;
    if (alongX) b.wall(a, z0, c, z0, yb, yt, th, { color, pattern: pat });
    else b.wall(x0, a, x0, c, yb, yt, th, { color, pattern: pat });
    if (solid && ctx) ctx.colliders.addSegment(alongX ? a : x0, alongX ? z0 : a, alongX ? c : x0, alongX ? z0 : c, th, yt);
  };
  let u = a0;
  for (const [a, c, top] of gaps) {
    piece(u, a, y0, y1, true);
    piece(a, c, y0 + top, y1, false);
    u = c;
  }
  piece(u, a1, y0, y1, true);
}

// lamps and screens indoors: bright by day as well (the street's own only light up at night)
const lit = (hex, k = 1.75) => new THREE.Color(hex).multiplyScalar(k);

function inside(ctx, x0, z0, x1, z1, h, floor, walls, ceil, pat = PAT.TILE) {
  // the inner faces of a room (lit by its own lamps)
  const b = ctx.builders.get('interior', (x0 + x1) / 2, (z0 + z1) / 2);
  flat(b, x0, z0, x1, z1, W + 0.006, floor, pat);
  b.quad(V(x0, W + h, z0), V(x1, W + h, z0), V(x1, W + h, z1), V(x0, W + h, z1), ceil);
  if (walls !== null) for (const [k, col] of Object.entries(walls)) {
    if (k === 'N') b.quad(V(x0, W, z0), V(x1, W, z0), V(x1, W + h, z0), V(x0, W + h, z0), col);
    if (k === 'S') b.quad(V(x1, W, z1), V(x0, W, z1), V(x0, W + h, z1), V(x1, W + h, z1), col);
    if (k === 'W') b.quad(V(x0, W, z1), V(x0, W, z0), V(x0, W + h, z0), V(x0, W + h, z1), col);
    if (k === 'E') b.quad(V(x1, W, z0), V(x1, W, z1), V(x1, W + h, z1), V(x1, W + h, z0), col);
  }
  ctx.indoor.push({ x0, x1, z0, z1, y0: W - 0.3, y1: W + h });
  return b;
}
const isign = (ctx, x, y, z, w, h, n, uv, glow = 0.8) => {
  const r = V(n[1], 0, -n[0]);
  const p = (s, yy) => V(x + (r.x * s * w) / 2 + n[0] * 0.012, yy, z + (r.z * s * w) / 2 + n[1] * 0.012);
  ctx.builders.get('interiorSign', x, z).quad(p(-1, y - h / 2), p(1, y - h / 2), p(1, y + h / 2), p(-1, y + h / 2), 0xffffff, glow, { uvs: [[uv.u0, uv.v0], [uv.u1, uv.v0], [uv.u1, uv.v1], [uv.u0, uv.v1]] });
};

function department(ctx) {
  const D = DEPT, cream = 0xf2ece0;
  const R = { x0: 217, x1: 234.1, z0: 18.9, z1: 32 }; // the hall
  const cx = (D.x0 + D.x1) / 2, cz = (D.z0 + D.z1) / 2;
  const kit = new Kit(ctx, cx, cz), t = kit.t;
  const H = DEPT_ROOF - W;
  // above the hall, and the solid rest of the ground floor
  t.box(cx, W + D.g + (H - D.g) / 2, cz, D.x1 - D.x0, H - D.g, D.z1 - D.z0, { color: cream, pattern: PAT.TILE });
  ctx.colliders.addBox(cx, cz, (D.x1 - D.x0) / 2, (D.z1 - D.z0) / 2, 0, DEPT_ROOF - 0.5, W + D.g - 0.3);
  for (const [x0, z0, x1, z1] of [[D.x0, D.z0, R.x0, D.z1], [R.x0, R.z1, D.x1, D.z1]]) {
    t.boxMM(x0, W, z0, x1, W + D.g, z1, { color: cream, pattern: PAT.TILE });
    ctx.colliders.addBox((x0 + x1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (z1 - z0) / 2, 0, DEPT_ROOF - 0.5);
  }
  wallGap(ctx, t, R.x0, D.z0 + 0.2, D.x1, D.z0 + 0.2, W, W + D.g, 0.4, [[222, 230.5, 3.1]], cream, PAT.TILE);
  wallGap(ctx, t, D.x1 - 0.2, D.z0, D.x1 - 0.2, R.z1, W, W + D.g, 0.4, [[21.5, 28.5, 3.1]], cream, PAT.TILE);
  const F = boxFaces(cx, W, cz, D.x1 - D.x0, D.z1 - D.z0);
  // tall fins and ribbon windows; the show windows along the street
  for (const k of ['N', 'E', 'S']) {
    const face = F[FACE[k]], len = face.len;
    for (let f = 1; f < D.floors; f++) officeGlass(kit, face, 1.2, len - 1.2, D.g + (f - 1) * D.fh + 1.1, D.fh - 1.7, 31 + f);
    const n = Math.round(len / 1.6);
    for (let i = 0; i <= n; i++) faceBox(kit.d, face, 0.6 + (i * (len - 1.2)) / n, D.g + 0.3, 0.16, H - D.g - 0.6, 0.55, 0.55, 0xfffaf0);
    for (const y of [D.g + 0.02, H - 0.5]) faceBox(t, face, len / 2, y, len + 0.3, 0.5, 0.75, 0.75, 0xe2d8c4);
    faceBox(kit.e, face, len / 2, D.g - 0.04, len, 0.05, 0.1, 0.66, 0xffe6b0);
  }
  const nf = F.front, ef = F.right;
  const show = (face, s0, s1) => {
    faceQuad(kit.w, face, (s0 + s1) / 2, 0.6, s1 - s0, 2.7, 0.03, 0xffffff, 160 + Math.round(s0), UV);
    faceBox(kit.d, face, (s0 + s1) / 2, 0.45, s1 - s0 + 0.2, 0.14, 0.2, 0.16, 0xb89a5a);
    faceBox(kit.d, face, (s0 + s1) / 2, 3.3, s1 - s0 + 0.2, 0.14, 0.2, 0.16, 0xb89a5a);
    const q = fp(face, (s0 + s1) / 2, 0, 1.5);
    ctx.lamps.push({ x: q.x, y: W + 3, z: q.z, r: 5, color: 0xffe8c0, floor: W });
  };
  for (const [a, b] of [[18.6, 24], [25, 31], [32, 37.6]]) show(nf, a, b); // (s runs from the avenue corner westward)
  for (const [a, b] of [[1, 7], [8, 14], [15, 21]]) show(ef, a, b); // (from the south end northward)
  // its name, over the corner and up the front
  const nm = hSign(ctx.atlas2, '花見台百貨店', 'HANAMIDAI DEPARTMENT STORE', '#8a1f3a', '#ffe9c0', { font: 'mincho', w: 512, h: 110 });
  signOnFace(kit, nf, 8.5, 3.25, 8, 1.7, 0.7, nm, 1.0, 0x5a1426);
  signOnFace(kit, ef, 27.6, 3.25, 7.6, 1.6, 0.7, nm, 1.0, 0x5a1426);
  bladeSign(kit, nf, 1.5, 9, 1.9, 13, 0.7, vSign(ctx.atlas2, '花見台百貨店', '#8a1f3a', '#ffe9c0', { font: 'mincho', w: 100 }), 1.2, 0x5a1426);
  signOnFace(kit, ef, 12, 12, 14, 9, 0.8, adPanel(ctx.atlas2, 'fair', 512, 330), 1.0, 0x5a1426);

  // the hall: marble floor, counters, the lift at the back
  const b = inside(ctx, R.x0, D.z0 + 0.4, R.x1, R.z1, D.g - 0.5, 0xc4b498, { S: 0xd8c8ac, W: 0xd8c8ac }, 0xe2d8c6);
  // marble laid in a border, wood and brass along the walls
  flat(b, 219, 20.6, 232.4, 30.6, W + 0.012, 0xd8ccb4, PAT.TILE);
  flat(b, 224.6, 24, 226.8, 27.2, W + 0.018, 0x9a4a56, PAT.NONE);
  b.boxMM(R.x0, W, D.z0 + 0.4, R.x0 + 0.05, W + 1.0, R.z1, { color: 0x7a4a36, pattern: PAT.BOARDS });
  b.boxMM(R.x0, W, R.z1 - 0.05, 230, W + 1.0, R.z1, { color: 0x7a4a36, pattern: PAT.BOARDS });
  b.boxMM(R.x0, W + 1.0, R.z1 - 0.08, 230, W + 1.05, R.z1, { color: 0xc8a860 });
  b.boxMM(R.x0, W + 1.0, D.z0 + 0.4, R.x0 + 0.08, W + 1.05, R.z1, { color: 0xc8a860 });
  for (const x of [219.2, 228.6]) {
    b.boxMM(x - 0.35, W, 26.2, x + 0.35, W + D.g - 0.5, 26.9, { color: 0xe6dac2, pattern: PAT.TILE });
    for (const y of [0.1, D.g - 0.8]) b.boxMM(x - 0.4, W + y, 26.15, x + 0.4, W + y + 0.12, 26.95, { color: 0xc8a860 });
    ctx.colliders.addBox(x, 26.55, 0.36, 0.36, 0, W + 4);
  }
  for (const x of [220, 225, 230]) for (const z of [21.5, 25.5, 29.5]) {
    b.box(x, W + D.g - 0.53, z, 1.4, 0.05, 1.4, { color: lit(0xfff4dc, 1.4) });
  }
  // (the inner faces of the two walls with the ways in)
  wallGap(null, b, R.x0, D.z0 + 0.43, R.x1, D.z0 + 0.43, W, W + D.g - 0.5, 0.05, [[222, 230.5, 3.1]], 0xd8c8ac);
  wallGap(null, b, D.x1 - 0.43, D.z0 + 0.4, D.x1 - 0.43, R.z1, W, W + D.g - 0.5, 0.05, [[21.5, 28.5, 3.1]], 0xd8c8ac);
  ctx.lamps.push({ x: 226, y: W + 4, z: 25, r: 8, color: 0xfff0d8, floor: W, clip: { x0: R.x0, x1: R.x1, z0: D.z0, z1: R.z1 } });
  const names = [['化粧品', '#fff0f6', '#b8487a'], ['香水', '#f4eefc', '#6a4a9a'], ['和菓子', '#f6efe0', '#7a4a2a']];
  [[221, 23.4], [221, 28], [227.5, 29]].forEach(([x, z], i) => {
    b.boxMM(x - 1.6, W, z - 0.6, x + 1.6, W + 0.95, z + 0.6, { color: 0xffffff });
    b.boxMM(x - 1.65, W + 0.95, z - 0.65, x + 1.65, W + 1.0, z + 0.65, { color: 0xc8a86a });
    const rng = new RNG(700 + i);
    for (let k = 0; k < 16; k++) b.box(x - 1.4 + (k % 8) * 0.4, W + 1.0 + 0.09, z + (k < 8 ? -0.3 : 0.25), 0.12, rng.range(0.14, 0.24), 0.12, { color: rng.pick([0xff9ac0, 0xffd890, 0xb0d8f0, 0xe8c8f0, 0xffffff, 0xc84a6a]) });
    ctx.colliders.addBox(x, z, 1.65, 0.65, 0, W + 1.0);
    const uv = hSign(ctx.atlas2, names[i][0], '', names[i][1], names[i][2], { w: 200, h: 60 });
    for (const f of [-1, 1]) isign(ctx, x, W + 2.75, z, 1.6, 0.48, [0, f], uv);
    b.rod(V(x, W + 3, z), V(x, W + 4.4, z), 0.02, 0.02, 4, 0xb9a070);
  });
  for (const x of [231, 232.9]) {
    b.boxMM(x - 0.75, W, R.z1 - 0.12, x + 0.75, W + 2.35, R.z1 - 0.02, { color: 0xb89a5a });
    for (const e of [-1, 1]) b.boxMM(x + e * 0.31 - 0.3, W + 0.05, R.z1 - 0.16, x + e * 0.31 + 0.3, W + 2.2, R.z1 - 0.1, { color: 0xd8c8a0, pattern: PAT.SEAM });
    ctx.builders.get('emissive', x, R.z1).box(x, W + 2.5, R.z1 - 0.1, 0.4, 0.14, 0.04, { color: 0xffb04a });
  }
  isign(ctx, 231.95, W + 2.95, R.z1 - 0.03, 3.4, 0.5, [0, -1], hSign(ctx.atlas2, 'エレベーター  屋上庭園 ↑', '', '#5a1426', '#ffe9c0', { w: 420, h: 62 }));
  ctx.interactables.push({ kind: 'lift', x: 231.95, z: R.z1 - 1.1, r: 1.5, y: W, label: 'エレベーターで屋上庭園へ', to: { x: 226, y: DEPT_ROOF, z: 47.6, yaw: 0 } });
  roofGarden(ctx, kit);
}

function roofGarden(ctx, kit) {
  const D = DEPT, y = DEPT_ROOF, t = kit.t;
  flat(t, D.x0, D.z0, D.x1, D.z1, y, 0xcbbfa8, PAT.PLANKS);
  ctx.colliders.addSurface(D.x0, D.z0, D.x1, D.z1, () => y, 5, { min: y - 1.5, max: Infinity });
  // parapet, glass over it, a rail
  for (const [x0, z0, x1, z1] of [[D.x0, D.z0, D.x1, D.z0], [D.x1, D.z0, D.x1, D.z1], [D.x1, D.z1, D.x0, D.z1], [D.x0, D.z1, D.x0, D.z0]]) {
    const dx = Math.sign((D.x0 + D.x1) / 2 - (x0 + x1) / 2) * 0.3 * (x0 === x1), dz = Math.sign((D.z0 + D.z1) / 2 - (z0 + z1) / 2) * 0.3 * (z0 === z1);
    t.wall(x0 + dx, z0 + dz, x1 + dx, z1 + dz, y - 0.4, y + 0.55, 0.3, { color: 0xf2ece0, pattern: PAT.TILE });
    ctx.builders.get('glass', (x0 + x1) / 2, (z0 + z1) / 2).quad(V(x0 + dx, y + 0.55, z0 + dz), V(x1 + dx, y + 0.55, z1 + dz), V(x1 + dx, y + 1.25, z1 + dz), V(x0 + dx, y + 1.25, z0 + dz), 0xffffff, 0, { uvs: UV });
    kit.d.rod(V(x0 + dx, y + 1.28, z0 + dz), V(x1 + dx, y + 1.28, z1 + dz), 0.04, 0.04, 6, 0xb9bdc2);
    ctx.colliders.addSegment(x0 + dx, z0 + dz, x1 + dx, z1 + dz, 0.4, y + 1.35, y - 1);
  }
  // lift house
  t.boxMM(221, y, 48.6, 231, y + 3.2, 53, { color: 0xe8e0d2, pattern: PAT.TILE });
  t.boxMM(220.6, y + 3.2, 47.6, 231.4, y + 3.4, 53.4, { color: 0x8a1f3a });
  ctx.colliders.addBox(226, 50.8, 5, 2.2, 0, y + 3.4, y - 1);
  for (const x of [224.6, 227.4]) for (const e of [-1, 1]) t.boxMM(x + e * 0.31 - 0.3, y, 48.52, x + e * 0.31 + 0.3, y + 2.2, 48.62, { color: 0xd8c8a0, pattern: PAT.SEAM });
  const nf = { o: V(231, y, 48.6), r: V(-1, 0, 0), n: V(0, 0, -1), len: 10 };
  signOnFace(kit, nf, 5, 2.45, 4.4, 0.6, 0.04, hSign(ctx.atlas2, '屋上庭園  ひだまりの丘', '', '#2e7a5a', '#ffffff', { w: 420, h: 58 }), 0.9);
  ctx.lamps.push({ x: 226, y: y + 3, z: 47.4, r: 6, color: 0xffe6b8, floor: y });
  ctx.interactables.push({ kind: 'lift', x: 226, z: 47.4, r: 1.5, y, label: 'エレベーターで1階へ', to: { x: 231.95, y: W, z: 30.4, yaw: 0 } });
  // beds of flowers with a clipped hedge, benches between them, a pergola of lights
  const rng = new RNG(818);
  const bed = (x0, z0, x1, z1) => {
    t.boxMM(x0, y, z0, x1, y + 0.42, z1, { color: 0xa8876a, pattern: PAT.PLANKS, top: 0x5e4836 });
    ctx.colliders.addBox((x0 + x1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (z1 - z0) / 2, 0, y + 0.9, y - 1);
    for (let x = x0 + 0.5; x < x1; x += 0.85) for (let z = z0 + 0.5; z < z1; z += 0.85) shrub(x, y + 0.68, z, 0.5, 0.3, rng, { cards: 3, size: 0.42, flowers: rng.chance(0.7) ? (rng.chance(0.5) ? GARDEN_FLOWERS : [AZALEA[rng.int(0, AZALEA.length - 1)]]) : null, flowerCards: 4 });
  };
  bed(199, 21.5, 204.5, 24);
  bed(208, 21.5, 213.5, 24);
  bed(217, 21.5, 222.5, 24);
  bed(226, 21.5, 231.5, 24);
  bed(198, 30, 200, 44);
  bed(204.5, 34, 212, 38);
  for (const [x, z, r] of [[206.2, 25, Math.PI], [215.2, 25, Math.PI], [224.2, 25, Math.PI], [201.6, 37, Math.PI / 2], [208, 32.6, 0]]) benchAt(ctx, t, x, y, z, r, 0x9a7454, '屋上のベンチに座る');
  ctx.trees.push({ kind: 'sakuraSmall', x: 208.2, z: 36, y: y + 0.4, seed: 5, scale: 1.05, compact: true }, { kind: 'sakuraSmall', x: 199, z: 33, y: y + 0.4, seed: 9, scale: 0.9, compact: true }, { kind: 'sakuraSmall', x: 199, z: 41, y: y + 0.4, seed: 14, scale: 0.95, compact: true });
  // strings of bulbs from post to post
  const posts = [[203, 27.5], [216, 27.5], [229, 27.5], [203, 43], [216, 43], [229, 43]];
  for (const [x, z] of posts) {
    kit.d.cyl(x, y, z, 0.06, 0.05, 3.4, 6, 0x5a4a3a);
    ctx.colliders.addCircle(x, z, 0.1, y + 3, y - 1);
  }
  const string = (a, c) => {
    const n = Math.round(Math.hypot(c[0] - a[0], c[1] - a[1]) / 0.8);
    let prev = null;
    for (let i = 0; i <= n; i++) {
      const k = i / n, p = V(a[0] + (c[0] - a[0]) * k, y + 3.35 - Math.sin(k * Math.PI) * 0.6, a[1] + (c[1] - a[1]) * k);
      if (prev) kit.d.rod(prev, p, 0.008, 0.008, 3, 0x2a2a2a);
      if (i && i < n) ctx.builders.get('emissive', p.x, p.z).box(p.x, p.y - 0.07, p.z, 0.08, 0.1, 0.08, { color: [0xffe0a0, 0xffc8d8, 0xffe0a0][i % 3] });
      prev = p;
    }
  };
  for (const [i, j] of [[0, 1], [1, 2], [3, 4], [4, 5], [0, 4], [1, 5], [1, 3], [2, 4]]) string(posts[i], posts[j]);
  for (const [x, z] of [[209, 35], [222, 35]]) ctx.lamps.push({ x, y: y + 3, z, r: 9, color: 0xffd8a0, floor: y });
  // coin telescopes along the front, and a map of what can be seen
  for (const x of [206.2, 215.2, 224.2]) {
    kit.d.cyl(x, y, 19.6, 0.12, 0.08, 1.1, 8, 0x3a6a8a);
    kit.d.push(new THREE.Matrix4().makeTranslation(x, y + 1.28, 19.6));
    kit.d.boxMM(-0.1, -0.1, -0.36, 0.1, 0.1, 0.24, { color: 0x4a8ab0 });
    kit.d.pop();
    ctx.colliders.addCircle(x, 19.6, 0.18, y + 1.3, y - 1);
    ctx.interactables.push({ kind: 'city', what: 'scope', x, z: 20.6, r: 1.2, y, label: '双眼鏡をのぞく' });
  }
  // a little ride for children, long at rest
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2, px = 222 + Math.cos(a) * 2.1, pz = 38 + Math.sin(a) * 2.1;
    t.box(px, y + 0.95, pz, 0.9, 0.42, 0.5, { color: [0xf4f0e6, 0xffb8c8, 0xb8d8f0][i % 3], ry: -a + Math.PI / 2 });
    t.box(px - Math.sin(a) * -0.42, y + 1.32, pz + Math.cos(a) * -0.42, 0.24, 0.5, 0.24, { color: [0xf4f0e6, 0xffb8c8, 0xb8d8f0][i % 3], ry: -a });
    kit.d.rod(V(px, y + 0.3, pz), V(px, y + 2.7, pz), 0.03, 0.03, 6, 0xd8b04a);
  }
  t.cyl(222, y, 38, 3.1, 3.1, 0.24, 20, 0xd8506a, 0, { top: 0xe8d8b8 });
  t.cyl(222, y + 0.24, 38, 0.5, 0.42, 2.4, 12, 0xffe9c0);
  t.cyl(222, y + 2.64, 38, 3.2, 0.2, 1.2, 12, 0xd8506a, PAT.NONE);
  t.cyl(222, y + 3.84, 38, 0.1, 0.02, 0.7, 6, 0xd8b04a);
  ctx.colliders.addCircle(222, 38, 3.15, y + 3, y - 1);
  ctx.interactables.push({ kind: 'sign', x: 222, z: 34.2, r: 1.8, y, label: 'メリーゴーラウンドを見る', text: '屋上の小さなメリーゴーラウンド。土日だけ動くらしい。' });
  ctx.roofVending = { x: 232.4, z: 40, ry: -Math.PI / 2, y };
}

// ---------------------------------------------------------------------------
// ゲームパーク ピコピコ: crane games, cabinets and purikura on the corner, open to the street
// ---------------------------------------------------------------------------
function arcade(ctx) {
  const Q = GAME, h = Q.h;
  const kit = new Kit(ctx, 224, -20), t = kit.t;
  const wall = 0x4e5c6c;
  t.boxMM(213, W, -31, 214, W + 4.8, -10.5, { color: wall });
  t.boxMM(213, W, -31, 234.5, W + 4.8, -30.4, { color: wall });
  ctx.colliders.addBox(213.5, -20.75, 0.5, 10.25, 0, W + 4.8);
  ctx.colliders.addBox(223.75, -30.7, 10.75, 0.3, 0, W + 4.8);
  wallGap(ctx, t, 213, -10.7, 234.5, -10.7, W, W + 4.8, 0.4, [[216, 224.2, 3.3], [225.2, 233.2, 3.3]], wall);
  wallGap(ctx, t, 234.35, -31, 234.35, -10.5, W, W + 4.8, 0.3, [[-28.4, -20.6, 3.3], [-19.6, -12.2, 3.3]], wall);
  const b = inside(ctx, Q.x0, Q.z0, Q.x1, Q.z1, h, 0x5a5480, { N: 0x6a4a9a, W: 0x3a4a9a }, 0x2a2440);
  const e = b;
  // light tubes on the ceiling and over the ways in
  for (let i = 0; i < 6; i++) e.box(216 + i * 3.2, W + h - 0.06, -20.6, 0.14, 0.06, 17, { color: lit([0xff6ac0, 0x6ae0ff, 0xffe06a][i % 3], 2.2) });
  for (const [x0, x1] of [[216, 224.2], [225.2, 233.2]]) e.boxMM(x0, W + 3.25, -10.62, x1, W + 3.33, -10.42, { color: lit(0xff6ac0, 2.2) });
  for (const [z0, z1] of [[-28.4, -20.6], [-19.6, -12.2]]) e.boxMM(234.4, W + 3.25, z0, 234.6, W + 3.33, z1, { color: lit(0x6ae0ff, 2.2) });
  for (const [x, z, c] of [[220, -9, 0xff80d0], [229, -9, 0xff80d0], [236.4, -24.5, 0x80d8ff], [236.4, -16, 0xb090ff]]) ctx.lamps.push({ x, y: W + 3.2, z, r: 5.5, color: c, floor: W });
  const rng = new RNG(444);
  const crane = (x, z, ry, col) => {
    b.pushTRS(x, W, z, ry);
    b.box(0, 0.42, 0, 1.1, 0.84, 1.0, { color: col });
    b.box(0, 0.86, 0, 1.14, 0.05, 1.04, { color: 0xf6f6fa });
    b.box(-0.22, 0.98, 0.56, 0.5, 0.06, 0.18, { color: 0x2a2a34 });
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) b.box(sx * 0.53, 1.42, sz * 0.48, 0.05, 1.1, 0.05, { color: 0xe8e8f0 });
    b.box(0, 2.1, 0, 1.14, 0.3, 1.04, { color: col });
    b.box(0, 1.42, -0.47, 1.0, 1.1, 0.02, { color: 0xfff0f8 });
    for (let i = 0; i < 13; i++) {
      const s = rng.range(0.1, 0.17), c = rng.pick([0xffb0c8, 0xfff0a0, 0xb0e0ff, 0xd0b0ff, 0xb8f0c0, 0xffffff, 0xf0b070]);
      const px = rng.range(-0.4, 0.4), pz = rng.range(-0.34, 0.3), py = 0.9 + s + (i > 8 ? 0.2 : 0);
      b.geom(new THREE.IcosahedronGeometry(s, 1), new THREE.Matrix4().makeTranslation(px, py, pz), c);
      for (const q of [-1, 1]) b.geom(new THREE.IcosahedronGeometry(s * 0.36, 0), new THREE.Matrix4().makeTranslation(px + q * s * 0.6, py + s * 0.85, pz), c);
    }
    b.rod(V(-0.1, 1.95, 0), V(-0.1, 1.6, 0), 0.02, 0.02, 5, 0xc8ccd2);
    for (const q of [-1, 1]) b.rod(V(-0.1, 1.6, 0), V(-0.1 + q * 0.13, 1.42, 0), 0.015, 0.012, 4, 0xe8ecf0);
    b.pop();
    const p = (lx, lz) => [x + lx * Math.cos(ry) + lz * Math.sin(ry), z - lx * Math.sin(ry) + lz * Math.cos(ry)];
    e.pushTRS(x, W, z, ry);
    e.box(0, 2.1, 0.53, 1.0, 0.2, 0.02, { color: lit(0xffffff, 1.12) });
    e.box(0, 1.98, 0, 0.9, 0.02, 0.8, { color: lit(0xffffff, 1.12) });
    e.pop();
    const gl = ctx.builders.get('glass', x, z);
    gl.pushTRS(x, W, z, ry);
    gl.quad(V(-0.52, 0.9, 0.5), V(0.52, 0.9, 0.5), V(0.52, 1.95, 0.5), V(-0.52, 1.95, 0.5), 0xffffff, 0, { uvs: UV });
    gl.pop();
    ctx.colliders.addBox(x, z, 0.58, 0.54, ry, W + 2.2);
    const [ix, iz] = p(0, 1.05);
    ctx.interactables.push({ kind: 'city', what: 'crane', x: ix, z: iz, r: 0.95, y: W, label: 'クレーンゲームで遊ぶ（100円）' });
  };
  const cols = [0xff6aa8, 0x5ab8f0, 0xffc84a, 0x9a7af0, 0x5ad0a0, 0xff8a5a];
  [[217.4, -14.6, 0], [218.8, -14.6, 0], [217.4, -15.9, Math.PI], [218.8, -15.9, Math.PI], [222.2, -14.6, 0], [223.6, -14.6, 0], [222.2, -15.9, Math.PI], [223.6, -15.9, Math.PI], [230.6, -15.2, Math.PI / 2], [230.6, -16.6, Math.PI / 2], [229.3, -15.2, -Math.PI / 2], [229.3, -16.6, -Math.PI / 2]].forEach(([x, z, r], i) => crane(x, z, r, cols[i % 6]));
  // video cabinets in a row along the back
  const cab = (x, z, ry, col, i) => {
    b.pushTRS(x, W, z, ry);
    b.box(0, 0.45, 0, 0.7, 0.9, 0.7, { color: 0x24242c });
    b.box(0, 0.92, 0.12, 0.72, 0.08, 0.62, { color: col });
    b.box(0, 1.4, -0.22, 0.72, 0.95, 0.3, { color: 0x24242c });
    b.box(0, 1.98, -0.12, 0.74, 0.26, 0.5, { color: col });
    b.box(0, 0.24, 0.95, 0.36, 0.48, 0.36, { color: 0xc84a4a });
    b.pop();
    e.pushTRS(x, W, z, ry);
    e.box(0, 1.44, -0.06, 0.6, 0.62, 0.02, { color: lit([0x5ad0ff, 0xff8ad0, 0xa0ff9a, 0xffd06a][i % 4], 1.6) });
    e.box(0, 1.98, 0.14, 0.62, 0.16, 0.02, { color: lit(0xffffff, 1.3) });
    e.pop();
    ctx.colliders.addBox(x, z, 0.38, 0.45, ry, W + 2.1);
    ctx.interactables.push({ kind: 'city', what: 'arcade', x: x + Math.sin(ry) * 1.3, z: z + Math.cos(ry) * 1.3, r: 0.9, y: W, label: 'リズムゲームで遊ぶ' });
  };
  for (let i = 0; i < 6; i++) cab(216 + i * 1.5, -29.6, 0, cols[i], i);
  // purikura booths
  for (const [x, c] of [[227, 0xffa8d0], [230.6, 0xffe0ee]]) {
    b.boxMM(x - 1.4, W, -30.2, x + 1.4, W + 2.3, -28.4, { color: c });
    b.boxMM(x - 1.0, W, -28.42, x + 0.4, W + 2.0, -28.36, { color: 0xffffff });
    isign(ctx, x, W + 2.62, -28.4, 2.8, 0.6, [0, 1], hSign(ctx.atlas2, 'プリクラ きらきら', '', '#ff7ab8', '#ffffff', { font: 'maru', w: 320, h: 68 }), 1);
    ctx.colliders.addBox(x, -29.3, 1.45, 0.9, 0, W + 2.3);
    ctx.interactables.push({ kind: 'city', what: 'purikura', x, z: -27.4, r: 1.2, y: W, label: 'プリクラを撮る' });
  }
}

// ---------------------------------------------------------------------------
// 花見横丁: a lane of bars three and a half metres wide
// ---------------------------------------------------------------------------
const BARS = [
  { t: '焼き鳥 とり吉', c: '#c0392b', f: '#fff6dc' }, { t: 'おでん 花', c: '#1f3a5a', f: '#ffffff', open: 'oden' }, { t: 'バー 月光', c: '#1f1f28', f: '#e8c060' },
  { t: 'らーめん 龍月', c: '#c0281f', f: '#ffe9b0', open: 'ramen' }, { t: '立ち飲み 五右衛門', c: '#3a2a1f', f: '#ffd890' }, { t: '小料理 さくら', c: '#f6e0e8', f: '#8a2a4a' }, { t: '餃子 ぱりぱり', c: '#f0b02a', f: '#7a1410' },
  { t: 'スナック 夕顔', c: '#6a1f5a', f: '#ffd0f0' }, { t: '串カツ 二度漬け', c: '#c0392b', f: '#fff6dc', open: 'kushi' }, { t: '酒場 とまり木', c: '#2f4a3a', f: '#f6efe0' }, { t: '喫茶 ルナ', c: '#3a2a1f', f: '#ffd890' },
  { t: 'もつ焼き 大将', c: '#7a1f1a', f: '#ffe9b0' }, { t: 'たこ焼き まる', c: '#d8282a', f: '#ffffff' }, { t: '手打ちそば 庵', c: '#20304a', f: '#ffffff' },
];
function yokocho(ctx) {
  const rng = new RNG(909);
  const n = 7, L = (YOKO.z1 - YOKO.z0) / n;
  const noren = (text, bg, fg) => ctx.atlas2.draw('noren:' + text, 220, 90, (c, w, h) => {
    c.fillStyle = bg;
    c.fillRect(0, 0, w, h);
    c.fillStyle = fg;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const ch = [...text];
    c.font = `700 ${Math.min(52, (w * 0.84) / ch.length)}px ${FONTS.brush}`;
    ch.forEach((x, i) => c.fillText(x, (w * (i + 0.5)) / ch.length, h * 0.52));
    c.fillStyle = 'rgba(0,0,0,0.28)';
    for (let i = 1; i < 4; i++) c.fillRect((w * i) / 4 - 1, h * 0.22, 2, h * 0.78);
  });
  for (const side of [-1, 1]) {
    // side -1: west of the lane, facing east; 1: east of it, facing west
    const x0 = side < 0 ? 196.6 : YOKO.x1 + 0.2, x1 = side < 0 ? YOKO.x0 - 0.2 : 212.7;
    for (let i = 0; i < n; i++) {
      const z0 = YOKO.z0 + i * L + 0.08, z1 = YOKO.z0 + (i + 1) * L - 0.08, cz = (z0 + z1) / 2, cx = (x0 + x1) / 2;
      const bar = BARS[(side < 0 ? 0 : 7) + i];
      const kit = new Kit(ctx, cx, cz), t = kit.t;
      const H = rng.range(5.6, 6.8), wood = rng.pick([0x5a4030, 0x6a4b35, 0x4a3a30, 0x7a5a42]), wall = rng.pick([0xe8dcc4, 0xd8ccb4, 0xc8b8a0, 0x8a7a6a]);
      const depth = bar.open ? 3.1 : 0; // (an open front: the counter stands in the room)
      const face = side < 0 ? boxFaces(cx, W, cz, x1 - x0, z1 - z0).right : boxFaces(cx, W, cz, x1 - x0, z1 - z0).left;
      const fx = side < 0 ? 1 : -1; // toward the lane
      const front = side < 0 ? x1 : x0, back = front - fx * (depth || 0.001);
      if (depth) {
        t.boxMM(Math.min(back, side < 0 ? x0 : x1), W, z0, Math.max(back, side < 0 ? x0 : x1), W + 2.75, z1, { color: wood, pattern: PAT.BOARDS });
        ctx.colliders.addBox((back + (side < 0 ? x0 : x1)) / 2, cz, Math.abs(back - (side < 0 ? x0 : x1)) / 2, (z1 - z0) / 2, 0, W + H);
        for (const z of [z0 + 0.1, z1 - 0.1]) {
          t.boxMM(Math.min(back, front), W, z - 0.1, Math.max(back, front), W + 2.75, z + 0.1, { color: wood, pattern: PAT.BOARDS });
          ctx.colliders.addBox((back + front) / 2, z, depth / 2, 0.1, 0, W + H);
        }
        t.boxMM(x0, W + 2.75, z0, x1, W + H, z1, { color: wall, pattern: PAT.NONE });
        counter(ctx, bar, front, back, fx, z0 + 0.2, z1 - 0.2);
      } else {
        t.boxMM(x0, W, z0, x1, W + H, z1, { color: wall, pattern: PAT.NONE });
        ctx.colliders.addBox(cx, cz, (x1 - x0) / 2, (z1 - z0) / 2, 0, W + H);
        faceBox(t, face, face.len / 2, 0, face.len, 2.7, 0.08, 0.06, wood, PAT.BOARDS);
        const ds = rng.pick([1.5, face.len - 1.5]);
        koshiDoor(kit, face, ds, 0.04, 1.7, 2.05, wood);
        const ws = ds < face.len / 2 ? 4.6 : face.len - 4.6;
        faceQuad(kit.w, face, ws, 0.9, 2.4, 1.2, 0.08, 0xffffff, 230, UV);
        for (let k = 0; k <= 12; k++) faceBox(kit.d, face, ws - 1.2 + k * 0.2, 0.88, 0.04, 1.24, 0.04, 0.13, wood);
        // the short curtain over the door, and what is on tonight
        const uv = noren(bar.t.split(' ')[1], bar.c, bar.f);
        const p = (s, y) => fp(face, s, y, 0.22);
        const uvs = [[uv.u0, uv.v0], [uv.u1, uv.v0], [uv.u1, uv.v1], [uv.u0, uv.v1]];
        kit.s2.quad(p(ds - 0.95, 1.35), p(ds + 0.95, 1.35), p(ds + 0.95, 2.12), p(ds - 0.95, 2.12), 0xffffff, 0.35, { uvs, double: true });
        const q = fp(face, ds, 0, 0.9);
        ctx.interactables.push({ kind: 'city', what: 'bar', x: q.x, z: q.z, r: 1.1, y: W, label: `${bar.t}をのぞく`, shop: bar.t });
      }
      // the eave, the board over it, upstairs
      const ea = fp(face, face.len / 2, 2.72, 0.4);
      t.box(ea.x, ea.y, ea.z, 0.8, 0.09, z1 - z0 + 0.1, { color: rng.pick([0x50555e, 0x7a4a3a, 0x4a5a50]), pattern: PAT.CORRUGATED });
      signOnFace(kit, face, face.len / 2, 2.86, face.len * 0.8, 0.72, 0.12, hSign(ctx.atlas2, bar.t, '', bar.c, bar.f, { font: 'brush', w: 360, h: 54 }), 1.1, 0x3a2a20);
      windowUnit(kit, face, face.len * 0.3, 4.1, 1.5, 1.1, { rng, grille: rng.chance(0.5) });
      windowUnit(kit, face, face.len * 0.72, 4.1, 1.5, 1.1, { rng });
      const ac = fp(face, face.len * 0.5, 3.75, 0.25);
      acUnit(t, ac.x, ac.y, ac.z, side < 0 ? Math.PI / 2 : -Math.PI / 2);
      if (rng.chance(0.75)) bladeSign(kit, face, rng.pick([0.5, face.len - 0.5]), 3.7, 0.62, 1.9, 0.12, vSign(ctx.atlas2, bar.t.split(' ')[0], bar.c, bar.f, { font: 'brush', w: 72 }), 1.25);
      t.box(cx, W + H + 0.06, cz, x1 - x0 + 0.3, 0.14, z1 - z0 + 0.1, { color: 0x6a6e74, pattern: PAT.CORRUGATED });
      // red paper lanterns
      for (const s of [0.45, face.len - 0.45]) {
        const p = fp(face, s, 0, 0.52);
        ctx.builders.get('emissive', p.x, p.z).cyl(p.x, W + 1.95, p.z, 0.17, 0.17, 0.46, 10, bar.open || rng.chance(0.7) ? 0xff5a38 : 0xffe6b0);
        kit.d.cyl(p.x, W + 2.4, p.z, 0.11, 0.11, 0.05, 8, 0x1f1f1f);
        kit.d.cyl(p.x, W + 1.9, p.z, 0.11, 0.11, 0.05, 8, 0x1f1f1f);
      }
      const lp = fp(face, face.len / 2, 0, 0.9);
      ctx.lamps.push({ x: lp.x, y: W + 2.3, z: lp.z, r: 3.6, color: rng.pick([0xffa050, 0xff8a48, 0xffc070]), floor: W, k: 0.8 });
      // crates, a sign on the ground, pots
      if (!bar.open && rng.chance(0.7)) {
        const s = rng.pick([3.1, face.len - 3.1]), p = fp(face, s, 0, 0.32);
        for (let k = 0; k < 2; k++) kit.d.box(p.x, W + 0.16 + k * 0.31, p.z, 0.36, 0.3, 0.46, { color: rng.pick([0xe8c02a, 0xc83a2a, 0x2a6ab0]), pattern: PAT.LATTICE });
        ctx.colliders.addBox(p.x, p.z, 0.2, 0.25, 0, W + 0.7);
      }
    }
  }
  // lanterns strung over the lane, wires above them, the gate at either end
  const d = ctx.builders.get('detail', 205, -36);
  for (let z = YOKO.z0 + 3; z < YOKO.z1 - 1; z += 3.4) {
    let prev = null;
    for (let i = 0; i <= 6; i++) {
      const k = i / 6, p = V(YOKO.x0 + 0.1 + k * 3.4, W + 4.6 - Math.sin(k * Math.PI) * 0.35, z);
      if (prev) d.rod(prev, p, 0.01, 0.01, 3, 0x1f1f1f);
      if (i && i < 6) ctx.builders.get('emissive', p.x, z).cyl(p.x, p.y - 0.4, z, 0.13, 0.13, 0.34, 8, i % 2 ? 0xff6a48 : 0xfff0d0);
      prev = p;
    }
  }
  for (const [z, f] of [[YOKO.z1 + 0.05, 1], [YOKO.z0 - 0.05, -1]]) {
    const kit = new Kit(ctx, 205, z);
    for (const x of [YOKO.x0 + 0.02, YOKO.x1 - 0.02]) {
      kit.t.boxMM(x - 0.12, W, z - 0.12, x + 0.12, W + 4.9, z + 0.12, { color: 0xa82a22 });
      ctx.colliders.addBox(x, z, 0.12, 0.12, 0, W + 4.9);
    }
    kit.t.boxMM(YOKO.x0 - 0.4, W + 4.7, z - 0.16, YOKO.x1 + 0.4, W + 4.95, z + 0.16, { color: 0xa82a22 });
    const uv = hSign(ctx.atlas2, '花見横丁', '', '#7a1410', '#ffe9b0', { font: 'brush', w: 420, h: 110 });
    for (const s of [-1, 1]) signOnFace(kit, { o: V(205 - s * f * 1.7 * 1, W, z + s * f * 0.1), r: V(s * f, 0, 0), n: V(0, 0, s * f), len: 3.4 }, 1.7, 3.55, 3.3, 1.0, 0.0, uv, 1.3);
    ctx.lamps.push({ x: 205, y: W + 3.6, z: z + f * 1.2, r: 5, color: 0xffa060, floor: W });
  }
}

// a counter open to the lane: stools, a lit kitchen behind, steam and bottles
function counter(ctx, bar, front, back, fx, z0, z1) {
  const b = ctx.builders.get('interior', back, (z0 + z1) / 2), e = b;
  const cz = (z0 + z1) / 2, L = z1 - z0;
  const x0 = Math.min(front, back), x1 = Math.max(front, back);
  flat(b, x0, z0, x1, z1, W + 0.008, 0x6a5a4c, PAT.CONCRETE);
  b.quad(V(x0, W + 2.74, z0), V(x1, W + 2.74, z0), V(x1, W + 2.74, z1), V(x0, W + 2.74, z1), 0x8a6a4a, PAT.PLANKS);
  const bx = back + fx * 0.02;
  if (fx > 0) b.quad(V(bx, W, z1), V(bx, W, z0), V(bx, W + 2.74, z0), V(bx, W + 2.74, z1), 0xd8b890, PAT.PLANKS);
  else b.quad(V(bx, W, z0), V(bx, W, z1), V(bx, W + 2.74, z1), V(bx, W + 2.74, z0), 0xd8b890, PAT.PLANKS);
  const kx = back + fx * 1.35; // the counter
  b.boxMM(kx - 0.3, W, z0 + 0.1, kx + 0.3, W + 0.92, z1 - 0.1, { color: 0x7a4a30, pattern: PAT.BOARDS });
  b.boxMM(kx - 0.36, W + 0.92, z0 + 0.1, kx + 0.36, W + 0.98, z1 - 0.1, { color: 0xc89a68, pattern: PAT.PLANKS });
  ctx.colliders.addBox(kx, cz, 0.36, L / 2 - 0.1, 0, W + 0.98);
  ctx.colliders.addBox(back + fx * 0.5, cz, 0.5, L / 2, 0, W + 2.7);
  const rng = new RNG(bar.t.length * 77 + 3);
  for (let k = 0; k < 2; k++) {
    b.boxMM(back + fx * 0.02, W + 1.45 + k * 0.5, z0 + 0.3, back + fx * 0.3, W + 1.49 + k * 0.5, z1 - 0.3, { color: 0x6a4a30 });
    for (let z = z0 + 0.45; z < z1 - 0.4; z += 0.17) b.cyl(back + fx * 0.16, W + 1.49 + k * 0.5, z, 0.045, 0.035, rng.range(0.2, 0.32), 6, rng.pick([0x2f6a4a, 0x7a4a2a, 0xe8e0d0, 0xb8402a, 0x3a5a8a]));
  }
  // pots on the range, bowls along the counter
  for (const z of [cz - 1.3, cz]) {
    b.cyl(back + fx * 0.62, W + 0.8, z, 0.3, 0.3, 0.5, 12, 0xb8bcc2, PAT.METAL);
    b.cyl(back + fx * 0.62, W, z, 0.36, 0.36, 0.8, 8, 0x4a4e52);
  }
  for (let i = 0; i < 4; i++) {
    const z = z0 + (L * (i + 0.5)) / 4;
    b.cyl(kx, W + 0.98, z, 0.08, 0.14, 0.1, 10, [0xf6f0e4, 0xc83a2a][i % 2], 0, { top: 0xd8903a });
    b.box(kx - fx * 0.2, W + 0.99, z + 0.24, 0.03, 0.02, 0.3, { color: 0xc89a68 });
    const sx = kx + fx * 0.8;
    b.cyl(sx, W, z, 0.04, 0.04, 0.5, 6, 0x9aa0a6);
    b.cyl(sx, W + 0.5, z, 0.2, 0.2, 0.08, 10, 0xb8382a);
    ctx.interactables.push({ kind: 'city', what: bar.open, x: sx + fx * 0.35, z, r: 0.85, y: W, label: { ramen: 'らーめんを食べる', oden: 'おでんを食べる', kushi: '串カツを食べる' }[bar.open], shop: bar.t, sit: { x: sx, y: W + 0.62, z, yaw: fx > 0 ? Math.PI / 2 : -Math.PI / 2, counter: true } });
  }
  for (const z of [cz - 1.6, cz, cz + 1.6]) e.cyl(back + fx * 1.5, W + 2.2, z, 0.12, 0.05, 0.16, 8, lit(0xffd890, 2));
  // the curtain along the front, up out of the way
  const kit = new Kit(ctx, front, cz);
  const uv = hSign(ctx.atlas2, bar.t.split(' ')[1] + '　' + { ramen: '中華そば', oden: '味しみ', kushi: '揚げたて' }[bar.open], '', bar.c, bar.f, { font: 'brush', w: 380, h: 60 });
  const uvs = [[uv.u0, uv.v0], [uv.u1, uv.v0], [uv.u1, uv.v1], [uv.u0, uv.v1]];
  const P = (z, y) => V(front - fx * 0.05, W + y, z);
  const [za, zb] = fx > 0 ? [z1, z0] : [z0, z1];
  kit.s2.quad(P(za, 2.1), P(zb, 2.1), P(zb, 2.72), P(za, 2.72), 0xffffff, 0.5, { uvs });
  kit.s2.quad(P(zb, 2.1), P(za, 2.1), P(za, 2.72), P(zb, 2.72), 0xffffff, 0.4, { uvs });
}

// ---------------------------------------------------------------------------
// センター街: coloured paving, the arch, flags
// ---------------------------------------------------------------------------
function centerGai(ctx) {
  const C = CENTERGAI, kit = new Kit(ctx, 272, 49.5), t = kit.t;
  const col = new THREE.Color(7 / 20, 0, 0);
  for (let x = 266; x < 354; x += 44) {
    const b = ctx.builders.get('road', x + 1, 49.5), i = b.count, x1 = Math.min(354, x + 44);
    for (const [px, pz] of [[x, C.z0], [x1, C.z0], [x1, C.z1], [x, C.z1]]) b.vtx(px, W + 0.01, pz, 0, 1, 0, col, pz - C.z0, px - 266, 6);
    b.idx.push(i, i + 3, i + 2, i, i + 2, i + 1);
  }
  for (const z of [C.z0 + 0.35, C.z1 - 0.35]) {
    t.cyl(270.4, W, z, 0.22, 0.2, 6.2, 12, 0xf6f6fa);
    ctx.colliders.addCircle(270.4, z, 0.24);
    kit.e.cyl(270.4, W + 0.6, z, 0.235, 0.235, 0.14, 12, 0xff5ab0);
  }
  const uv = hSign(ctx.atlas2, '花見台センター街', 'HANAMIDAI CENTER-GAI', ['#ff4a9a', '#ff9a4a', '#ffd24a'], '#ffffff', { font: 'bold', w: 512, h: 100 });
  t.boxMM(270.2, W + 5.0, C.z0 + 0.3, 270.6, W + 6.5, C.z1 - 0.3, { color: 0xf6f6fa });
  signOnFace(kit, { o: V(270.18, W, C.z0 + 0.35), r: V(0, 0, 1), n: V(-1, 0, 0), len: 6.3 }, 3.15, 5.1, 6.2, 1.25, 0.02, uv, 1.35);
  signOnFace(kit, { o: V(270.62, W, C.z1 - 0.35), r: V(0, 0, -1), n: V(1, 0, 0), len: 6.3 }, 3.15, 5.1, 6.2, 1.25, 0.02, uv, 1.35);
  for (const y of [4.95, 6.5]) kit.e.boxMM(270.12, W + y, C.z0 + 0.3, 270.68, W + y + 0.08, C.z1 - 0.3, { color: 0x6af0ff });
  ctx.lamps.push({ x: 268.4, y: W + 5, z: 49.5, r: 7, color: 0xffa0c8, floor: W });
  const flag = (t2, bg, fg) => vSign(ctx.atlas2, t2, bg, fg, { w: 64, font: 'maru' });
  for (let x = 279, i = 0; x < 335; x += 9, i++) {
    for (const z of [C.z0 + 0.55, C.z1 - 0.55]) {
      const k2 = new Kit(ctx, x, z);
      k2.t.cyl(x, W, z, 0.09, 0.07, 5, 8, 0x4a5a6a);
      k2.e.cyl(x, W + 5, z, 0.2, 0.26, 0.4, 10, 0xfff0d0);
      ctx.colliders.addCircle(x, z, 0.12);
      ctx.lamps.push({ x, y: W + 5, z, r: 5.5, color: i % 2 ? 0xffd8a0 : 0xffc0e0, floor: W });
      const f = flag('春まつり', i % 2 ? '#ff8ab8' : '#5ab8e8', '#ffffff');
      const fc = { o: V(x + 0.1, W, z), r: V(1, 0, 0), n: V(0, 0, 1), len: 0.6 }, bc = { o: V(x + 0.7, W, z), r: V(-1, 0, 0), n: V(0, 0, -1), len: 0.6 };
      signOnFace(k2, fc, 0.3, 2.9, 0.56, 1.7, 0.01, f, 0.6);
      signOnFace(k2, bc, 0.3, 2.9, 0.56, 1.7, 0.01, f, 0.6);
    }
    // garlands from side to side
    const d = ctx.builders.get('detail', x, 49.5);
    let prev = null;
    for (let k = 0; k <= 8; k++) {
      const p = V(x, W + 5.2 - Math.sin((k / 8) * Math.PI) * 0.5, C.z0 + 0.55 + (k / 8) * 5.9);
      if (prev) d.rod(prev, p, 0.012, 0.012, 3, 0x3a3a3a);
      if (k && k < 8) ctx.builders.get('emissive', x, p.z).box(p.x, p.y - 0.12, p.z, 0.2, 0.2, 0.2, { color: [0xff9ac8, 0xffe08a, 0x9ae0ff][k % 3] });
      prev = p;
    }
  }
  // the crepe van and a table or two in the middle of the street
  for (const [x, z] of [[296, 49.5], [314, 49.5]]) {
    t.cyl(x, W, z, 0.9, 0.9, 0.5, 14, 0xb4aca0, PAT.STONE, { top: 0x5e4836 });
    ctx.colliders.addCircle(x, z, 0.95, W + 1.2);
    ctx.trees.push({ kind: 'sakuraSmall', x, z, y: W + 0.4, seed: Math.round(x), scale: 1.05, compact: true });
  }
}

// ---------------------------------------------------------------------------
// the station and its square, the elevated line
// ---------------------------------------------------------------------------
function stationSquare(ctx) {
  const S = SQUARE, x0 = 168, x1 = 234.5, z0 = -98, z1 = -80, H = 19;
  const kit = new Kit(ctx, 200, -89), t = kit.t;
  t.boxMM(x0, W, z0, x1, W + H, z1, { color: 0xe6e2da, pattern: PAT.TILE });
  ctx.colliders.addBox((x0 + x1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (z1 - z0) / 2, 0, W + H);
  const F = boxFaces((x0 + x1) / 2, W, (z0 + z1) / 2, x1 - x0, z1 - z0);
  const face = F.back, len = face.len; // (s from x0 eastward)
  // the entrance: five tall glazed bays under a canopy, the hall lit behind them
  faceQuad(kit.w, face, 38, 0.1, 26, 5.6, 0.03, 0xffffff, 165, UV);
  for (let i = 0; i <= 10; i++) faceBox(kit.d, face, 25 + i * 2.6, 0, 0.18, 5.8, 0.24, 0.2, 0x8d969e);
  const cp = fp(face, 38, 5.9, 2.4);
  t.box(cp.x, cp.y, cp.z, 30, 0.35, 5.2, { color: 0xf6f6f4 });
  kit.e.box(cp.x, cp.y - 0.2, cp.z, 28, 0.05, 0.3, { color: 0xfff4dc });
  for (const s of [24, 52]) {
    const p = fp(face, s, 0, 4.6);
    t.cyl(p.x, W, p.z, 0.22, 0.22, 5.8, 12, 0xd8dce0);
    ctx.colliders.addCircle(p.x, p.z, 0.25);
  }
  for (const s of [28, 34, 40, 46]) {
    const p = fp(face, s, 0, 2.5);
    ctx.lamps.push({ x: p.x, y: W + 5.6, z: p.z, r: 6, color: 0xfff0d8, floor: W });
  }
  signOnFace(kit, face, 38, 6.1, 13, 2.1, 5.0, hSign(ctx.atlas2, '花見台駅', 'HANAMIDAI STATION', '#20405a', '#ffffff', { w: 512, h: 84 }), 1.1, 0x16283a);
  for (let f = 0; f < 3; f++) officeGlass(kit, face, 0.8, len - 0.8, 9.4 + f * 3.1, 2.0, 60 + f);
  for (let i = 0; i <= 26; i++) faceBox(kit.d, face, 0.8 + (i * (len - 1.6)) / 26, 9, 0.3, H - 9, 0.4, 0.36, 0xf2eee6);
  const ef = F.right;
  for (let f = 0; f < 4; f++) officeGlass(kit, ef, 0.8, ef.len - 0.8, 6 + f * 3.1, 2.0, 70 + f);
  signOnFace(kit, ef, ef.len / 2, 2.2, 10, 2.2, 0.12, hSign(ctx.atlas2, 'エキナカ 花見台', 'STATION SHOPS', '#3a7a5a', '#ffffff', { w: 420, h: 90 }), 1.0, 0x1f3a2a);
  // the clock over the door
  const c = fp(face, 38, 13.4, 0.5);
  const disc = new THREE.CylinderGeometry(2.3, 2.3, 0.3, 32).rotateX(Math.PI / 2);
  t.geom(disc, new THREE.Matrix4().makeTranslation(c.x, c.y, c.z), 0x20304a);
  kit.e.geom(new THREE.CylinderGeometry(2.05, 2.05, 0.06, 32).rotateX(Math.PI / 2), new THREE.Matrix4().makeTranslation(c.x, c.y, c.z + 0.16), 0xfff6e0);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    kit.d.push(new THREE.Matrix4().makeTranslation(c.x, c.y, c.z + 0.2).multiply(new THREE.Matrix4().makeRotationZ(-a)));
    kit.d.box(0, 1.75, 0, i % 3 ? 0.07 : 0.14, i % 3 ? 0.24 : 0.4, 0.03, { color: 0x20304a });
    kit.d.pop();
  }
  ctx.clocks.push({ x: c.x, y: c.y, z: c.z + CITY_DZ, off: 0.24, scale: 6.8 });
  // ハナ像: the stone cat everyone meets by
  const hx = 214, hz = -70.5, st = 0xb8b4aa;
  t.cyl(hx, W, hz, 1.5, 1.4, 0.35, 20, 0xa8a49a, PAT.STONE);
  t.boxMM(hx - 0.7, W + 0.35, hz - 0.7, hx + 0.7, W + 1.35, hz + 0.7, { color: 0x9a968c, pattern: PAT.STONE });
  const ball = (x, y, z, r, sy = 1, k = st) => t.geom(new THREE.SphereGeometry(r, 14, 10), new THREE.Matrix4().compose(V(hx + x, W + 1.35 + y, hz + z), new THREE.Quaternion(), V(1, sy, 1)), k);
  ball(0, 0.42, -0.06, 0.44, 1.05);
  ball(0, 1.08, 0.1, 0.34, 0.92);
  for (const e of [-1, 1]) {
    t.geom(new THREE.ConeGeometry(0.13, 0.24, 4), new THREE.Matrix4().makeTranslation(hx + e * 0.2, W + 1.35 + 1.42, hz + 0.08), st);
    ball(e * 0.2, 0.12, 0.34, 0.13, 0.8);
  }
  t.rod(V(hx + 0.32, W + 2.0, hz + 0.2), V(hx + 0.42, W + 2.75, hz + 0.3), 0.1, 0.09, 8, st);
  kit.d.box(hx, W + 0.85, hz + 0.72, 0.9, 0.34, 0.02, { color: 0x6a5a3a });
  signOnFace(kit, { o: V(hx - 0.42, W, hz + 0.735), r: V(1, 0, 0), n: V(0, 0, 1), len: 0.84 }, 0.42, 0.72, 0.8, 0.26, 0.003, hSign(ctx.atlas2, 'ハナ像', '', '#6a5a3a', '#ffe9b0', { font: 'mincho', w: 180, h: 58 }), 0);
  ctx.colliders.addCircle(hx, hz, 1.5, W + 2.5);
  ctx.interactables.push({ kind: 'city', what: 'hana', x: hx, z: hz + 2.1, r: 1.5, y: W, label: 'ハナ像を見る' });
  // planted rings with benches, lamps, cherry trees
  const rng = new RNG(616);
  for (const [x, z] of [[176, -71], [190, -71], [226, -71]]) {
    t.cyl(x, W, z, 2.1, 2.0, 0.45, 20, 0xb4aca0, PAT.STONE, { top: 0x5e4836 });
    ctx.colliders.addCircle(x, z, 2.1, W + 1);
    ctx.trees.push({ kind: 'sakura', x, z, y: W + 0.4, seed: Math.round(x * 7), scale: 0.78 });
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      shrub(x + Math.cos(a) * 1.4, W + 0.66, z + Math.sin(a) * 1.4, 0.42, 0.28, rng, { cards: 3, size: 0.36, flowers: [AZALEA[i % AZALEA.length]], flowerCards: 3 });
    }
  }
  for (const [x, z, r] of [[183, -74.6, 0], [183, -67.4, Math.PI], [201, -74.6, 0], [220.2, -74.6, 0]]) benchAt(ctx, t, x, W, z, r, 0x9a7454, '駅前広場のベンチに座る');
  for (const [x, z] of [[172, -65], [196, -65.4], [220, -65.4], [196, -77.4]]) lampPost(ctx, x, z);
  // taxis waiting along the avenue side
  for (const [z, k] of [[-86, 1], [-92, 0]]) parkedCar(kit, 241.6 + 4.2, z, -Math.PI / 2, new RNG(z * -3 + k), () => Y, 'sedan', { color: 0xf2c21f });
}

function lampPost(ctx, x, z, color = 0xffe6c0) {
  const kit = new Kit(ctx, x, z);
  kit.t.cyl(x, W, z, 0.12, 0.08, 4.6, 8, 0x3f4a56);
  kit.e.cyl(x, W + 4.6, z, 0.24, 0.3, 0.42, 10, 0xfff2d8);
  kit.d.cyl(x, W + 5.02, z, 0.34, 0.1, 0.14, 10, 0x3f4a56);
  ctx.colliders.addCircle(x, z, 0.14);
  ctx.lamps.push({ x, y: W + 4.7, z, r: 6.5, color, floor: W });
}

function streetLamp(ctx, x, z, ax, az) {
  const kit = new Kit(ctx, x, z), b = kit.t;
  b.cyl(x, W, z, 0.11, 0.08, 7.8, 8, 0x7a828a);
  b.rod(V(x, W + 7.7, z), V(x + ax * 1.6, W + 7.95, z + az * 1.6), 0.05, 0.05, 6, 0x7a828a);
  b.box(x + ax * 1.8, W + 7.92, z + az * 1.8, ax ? 0.8 : 0.34, 0.12, az ? 0.8 : 0.34, { color: 0x5a6066 });
  kit.e.box(x + ax * 1.8, W + 7.84, z + az * 1.8, ax ? 0.7 : 0.26, 0.03, az ? 0.7 : 0.26, { color: 0xf4f8ff });
  ctx.lamps.push({ x: x + ax * 1.8, y: W + 7.8, z: z + az * 1.8, r: 8, color: 0xe8eeff, floor: Y });
  ctx.colliders.addCircle(x, z, 0.14);
}

function elevated(ctx) {
  const R = RAIL_EL, y = R.y, x0 = -40, x1 = 540, mid = (R.z0 + R.z1) / 2;
  for (let x = x0; x < x1; x += 20) {
    const b = ctx.builders.get('toon', x + 10, mid), d = ctx.builders.get('detail', x + 10, mid);
    const over = x + 20 > 240 && x < 264; // (a steel girder over the avenue)
    b.boxMM(x, y - 1.1, R.z0, x + 20, y, R.z1, { color: over ? 0x5a8a9a : 0xb8b4aa, pattern: over ? PAT.SEAM : PAT.CONCRETE });
    for (const z of [R.z0 + 0.15, R.z1 - 0.15]) b.boxMM(x, y, z - 0.12, x + 20, y + 1.15, z + 0.12, { color: over ? 0x5a8a9a : 0xc4c0b6, pattern: over ? PAT.SEAM : PAT.CONCRETE });
    for (const tz of [mid - 2.4, mid + 2.4]) for (const e of [-0.53, 0.53]) d.boxMM(x, y, tz + e - 0.05, x + 20, y + 0.16, tz + e + 0.05, { color: 0x9a9da0 });
    if (!over) for (const z of [R.z0 + 1.6, R.z1 - 1.6]) b.cyl(x + 10, Y, z, 0.8, 0.8, y - 1.1 - Y, 12, 0xb0aca2, PAT.CONCRETE);
    for (const z of [R.z0 + 0.4, R.z1 - 0.4]) d.boxMM(x + 9.9, y, z - 0.1, x + 10.1, y + 6.6, z + 0.1, { color: 0x6a7078 });
    d.boxMM(x + 9.92, y + 6.2, R.z0 + 0.4, x + 10.08, y + 6.4, R.z1 - 0.4, { color: 0x6a7078 });
    for (const tz of [mid - 2.4, mid + 2.4]) d.rod(V(x - 10, y + 5.6, tz), V(x + 10, y + 5.6, tz), 0.015, 0.015, 3, 0x2a2a2a);
  }
  // what the drivers read as they come under it
  const kit = new Kit(ctx, 252, R.z1);
  signOnFace(kit, { o: V(240, y - 1.1, R.z1 + 0.02), r: V(1, 0, 0), n: V(0, 0, 1), len: 24 }, 12, 0.12, 17, 1.9, 0.04, hSign(ctx.atlas2, 'ようこそ 花見台へ', '桜の季節、街もひらく。', '#ff8ab0', '#ffffff', { font: 'maru', w: 512, h: 58 }), 1.0, 0x3a5a68);
  for (const x of [244.6, 259.4]) {
    kit.t.boxMM(x - 0.45, Y, R.z1 - 1.4, x + 0.45, y - 1.1, R.z1 - 0.5, { color: 0xb0aca2, pattern: PAT.CONCRETE });
    kit.d.boxMM(x - 0.47, Y, R.z1 - 1.42, x + 0.47, Y + 1.2, R.z1 - 0.48, { color: 0xe8c02a, pattern: PAT.STRIPES });
  }
  for (const z of [R.z0 + 3, mid, R.z1 - 3]) ctx.lamps.push({ x: 252, y: y - 1.3, z, r: 8, color: 0xffd8a0, floor: Y });
  for (const x of [246, 252, 258]) kit.e.box(x, y - 1.14, mid, 0.3, 0.06, 8, { color: 0xffe8c0 });
}

// ---------------------------------------------------------------------------
// the footbridge
// ---------------------------------------------------------------------------
function footbridge(ctx) {
  const Q = BRIDGE2, kit = new Kit(ctx, 252, 67), t = kit.t, d = kit.d, green = 0x5a9a8a;
  t.boxMM(Q.x0, Q.y - 0.5, Q.z0, Q.x1, Q.y - 0.02, Q.z1, { color: green, pattern: PAT.SEAM, top: 0xb8a89a });
  flat(t, Q.x0, Q.z0, Q.x1, Q.z1, Q.y, 0xb8a89a, PAT.TILE);
  const lvl = { min: Q.y - 1.6, max: Infinity };
  ctx.colliders.addSurface(Q.x0, Q.z0, Q.x1, Q.z1, () => Q.y, 5, lvl);
  const n = 32, rise = (Q.y - W) / n, run = Q.run / n, zb = Q.z0 - Q.run;
  const rail = (ax, ay, az, bx, by, bz) => {
    const L = Math.hypot(bx - ax, bz - az), m = Math.max(1, Math.round(L / 1.5));
    for (const h of [0.55, 1.12]) d.rod(V(ax, ay + h, az), V(bx, by + h, bz), h > 1 ? 0.045 : 0.025, h > 1 ? 0.045 : 0.025, 6, 0xe8ece8);
    for (let i = 0; i <= m; i++) {
      const k = i / m;
      d.boxMM(ax + (bx - ax) * k - 0.03, ay + (by - ay) * k, az + (bz - az) * k - 0.03, ax + (bx - ax) * k + 0.03, ay + (by - ay) * k + 1.1, az + (bz - az) * k + 0.03, { color: 0xe8ece8 });
    }
    if (Math.abs(by - ay) < 0.01) ctx.colliders.addSegment(ax, az, bx, bz, 0.16, ay + 1.15, ay - 0.6);
    else {
      // (alongside the stairs in short pieces that rise with them)
      for (let i = 0; i < 8; i++) {
        const k0 = i / 8, k1 = (i + 1) / 8, y0 = ay + (by - ay) * k0, y1 = ay + (by - ay) * k1;
        ctx.colliders.addSegment(ax + (bx - ax) * k0, az + (bz - az) * k0, ax + (bx - ax) * k1, az + (bz - az) * k1, 0.16, Math.max(y0, y1) + 1.0, Math.min(y0, y1) - 0.5);
      }
    }
  };
  for (const [a, b] of [[Q.x0, Q.x0 + 2.6], [Q.x1 - 2.6, Q.x1]]) {
    for (let i = 0; i < n; i++) {
      const top = W + (i + 1) * rise, z = zb + i * run;
      t.boxMM(a, top - 0.34, z, b, top, z + run + 0.02, { color: 0xb8b2a6, pattern: PAT.CONCRETE });
      d.boxMM(a, top - 0.004, z, b, top + 0.01, z + 0.05, { color: 0xf0c23a });
    }
    ctx.colliders.addSurface(a, zb, b, Q.z0, (x, z) => Math.min(Q.y, W + (Math.floor((z - zb) / run) + 1) * rise), 4, { min: W - 1.5, max: Infinity });
    // nobody walks through the underside: slices that stay below the treads
    for (let i = 3; i < 8; i++) {
      const k0 = i / 8, y0 = W + (Q.y - W) * k0;
      ctx.colliders.addBox((a + b) / 2, zb + Q.run * (k0 + 1 / 16), (b - a) / 2 - 0.05, Q.run / 16, 0, y0 - 0.55, W - 1);
    }
    for (const x of [a + 0.06, b - 0.06]) rail(x, W + rise, zb, x, Q.y, Q.z0);
    for (const x of [a, b]) t.slab(V(x - 0.06, W - 0.1, zb), V(x - 0.06, Q.y - 0.2, Q.z0), V(x + 0.06, Q.y - 0.2, Q.z0), V(x + 0.06, W - 0.1, zb), 0.3, green);
  }
  rail(Q.x0 + 2.6, Q.y, Q.z0 + 0.06, Q.x1 - 2.6, Q.y, Q.z0 + 0.06);
  rail(Q.x0, Q.y, Q.z1 - 0.06, Q.x1, Q.y, Q.z1 - 0.06);
  rail(Q.x0 + 0.06, Q.y, Q.z0, Q.x0 + 0.06, Q.y, Q.z1);
  rail(Q.x1 - 0.06, Q.y, Q.z0, Q.x1 - 0.06, Q.y, Q.z1);
  for (const x of [Q.x0 + 1.3, Q.x1 - 1.3]) {
    t.cyl(x, W, 67.5, 0.4, 0.4, Q.y - 0.5 - W, 12, green);
    ctx.colliders.addCircle(x, 67.5, 0.42, Q.y - 0.6);
  }
  const uv = hSign(ctx.atlas2, '花見台二丁目', 'Hanamidai 2', '#1f5fa8', '#ffffff', { w: 420, h: 84 });
  signOnFace(kit, { o: V(258, Q.y, Q.z0 - 0.02), r: V(-1, 0, 0), n: V(0, 0, -1), len: 6 }, 3, -1.08, 5, 0.95, 0.06, uv, 0.7, 0x1f3a5a);
  signOnFace(kit, { o: V(246, Q.y, Q.z1 + 0.02), r: V(1, 0, 0), n: V(0, 0, 1), len: 6 }, 3, -1.08, 5, 0.95, 0.06, uv, 0.7, 0x1f3a5a);
  ctx.interactables.push({ kind: 'city', what: 'bridge', x: 252, z: 66.9, r: 1.6, y: Q.y, label: '歩道橋から街をながめる' });
}

// ---------------------------------------------------------------------------
// the expressway to the south, the rest of the city round about, the skyline
// ---------------------------------------------------------------------------
function beyond(ctx) {
  const rng = new RNG(2718);
  // expressway
  for (let x = -40; x < 540; x += 24) {
    const b = ctx.builders.get('toon', x + 12, 108);
    b.boxMM(x, Y + 10, 102, x + 24, Y + 11.4, 116, { color: 0xb4b2ac, pattern: PAT.CONCRETE });
    for (const z of [102.2, 115.8]) b.boxMM(x, Y + 11.4, z - 0.1, x + 24, Y + 13.4, z + 0.1, { color: 0xa8b4bc, pattern: PAT.SEAM });
    if (Math.abs(x + 12 - 252) > 14) {
      b.boxMM(x + 11, Y, 107, x + 13, Y + 8.6, 111, { color: 0xb0aca4, pattern: PAT.CONCRETE });
      b.boxMM(x + 10.6, Y + 8.6, 103, x + 13.4, Y + 10, 115, { color: 0xb0aca4, pattern: PAT.CONCRETE });
    }
    ctx.builders.get('emissive', x, 108).box(x + 6, Y + 13.5, 102.2, 3, 0.1, 0.1, { color: 0xffc878 });
  }
  const kit = new Kit(ctx, 252, 102);
  signOnFace(kit, { o: V(262, Y + 9, 101.8), r: V(-1, 0, 0), n: V(0, 0, -1), len: 20 }, 10, 1.6, 9, 2.1, 0.1, hSign(ctx.atlas2, '首都高速 花見台入口', 'Expressway  Hanamidai Entrance', '#1f7a4a', '#ffffff', { w: 420, h: 96 }), 0.7, 0x14502f);
  // city blocks out of reach
  const plain = (x, z, w, d, H, near) => {
    const k = new Kit(ctx, x, z), st = rng.pick(['tile', 'panel', 'white', 'glass', 'brick']);
    k.t.box(x, Y + H / 2, z, w, H, d, { color: rng.pick(WALLS[st].colors), pattern: WALLS[st].pat });
    const F = boxFaces(x, Y, z, w, d), sd = rng.int(0, 200);
    for (const key of ['front', 'back', 'left', 'right']) {
      const f = F[key];
      // (only the sides turned to where she walks)
      const p = fp(f, f.len / 2, 0, 0);
      if ((p.x - 252) * f.n.x + (p.z - 0) * f.n.z > 0) continue;
      for (let y = 4.6; y < H - 2; y += 3.4) officeGlass(k, f, 0.6, f.len - 0.6, y, st === 'glass' ? 2.9 : 1.9, sd + (y | 0));
      if (near) faceQuad(k.w, f, f.len / 2, 0.3, f.len - 1, 3, 0.012, 0xffffff, 150 + rng.int(0, 49), UV);
    }
    if (rng.chance(0.5)) k.t.box(x, Y + H + 1.4, z, w * 0.3, 2.8, d * 0.3, { color: 0xc8c4bc });
    if (H > 40) k.e.box(x + w * 0.3, Y + H + 0.4, z, 0.5, 0.5, 0.5, { color: 0xff3a2a });
    if (near && rng.chance(0.5)) {
      const id = rng.pick(['soda', 'song', 'sea', 'ramen', 'phone']), f = z < 0 ? F.back : F.front;
      signOnFace(k, f, f.len / 2, H - 7, Math.min(f.len - 2, 11), 5.4, 0.3, adPanel(ctx.atlas2, id, 512, 256), 1.0, 0x2e3036);
    }
  };
  for (const s of [-1, 1]) {
    for (let x = AVE.x + s * 22; Math.abs(x - 252) < 300; x += s * rng.range(21, 28)) {
      plain(x, -126 - rng.range(0, 4), rng.range(17, 21), rng.range(18, 24), rng.range(22, 46), true);
      plain(x, 134 + rng.range(0, 4), rng.range(17, 21), rng.range(18, 24), rng.range(20, 44), true);
      if (rng.chance(0.85)) plain(x, -165 - rng.range(0, 14), rng.range(16, 24), rng.range(18, 26), rng.range(30, 74), false);
      if (rng.chance(0.85)) plain(x, 172 + rng.range(0, 14), rng.range(16, 24), rng.range(18, 26), rng.range(26, 70), false);
    }
    // along the cross street, past where she can go
    for (let i = 0; i < 6; i++) {
      const x = 252 + s * (114 + i * 24);
      plain(x, -23, 21, 24, rng.range(18, 40), true);
      plain(x, 31, 21, 24, rng.range(18, 40), true);
      plain(x, -60 - rng.range(0, 8), 20, 26, rng.range(24, 56), false);
      plain(x, 68 + rng.range(0, 8), 20, 26, rng.range(24, 52), false);
    }
  }
  // fill behind the blocks she walks round
  for (const [x, z, w, d, H] of [[323, -55, 40, 38, 40], [320, -84, 38, 18, 26], [190, 90, 42, 16, 34], [325, 86, 60, 28, 38]]) {
    plain(x, z, w, d, H, false);
    ctx.colliders.addBox(x, z, w / 2, d / 2, 0, Y + H);
  }
  // far off: silhouettes in the haze
  const far = ctx.builders.get('toon', 252, 700);
  const fe = ctx.builders.get('emissive', 252, 700);
  for (let i = 0; i < 190; i++) {
    const a = rng.range(0, Math.PI * 2), r = rng.range(330, 1150);
    const x = 252 + Math.cos(a) * r, z = Math.sin(a) * r;
    const H = rng.range(18, 60) + (rng.chance(0.14) ? rng.range(40, 120) : 0), w = rng.range(18, 42), d = rng.range(18, 42);
    far.box(x, Y + H / 2, z, w, H, d, { color: rng.pick([0xb8c0c8, 0xc8c4bc, 0xa8b0ba, 0xd4d0c8]) });
    for (let k = 0; k < 7; k++) {
      const s = rng.pick([-1, 1]), y = Y + rng.range(6, H - 2), side = rng.chance(0.5);
      fe.box(side ? x + s * (w / 2 + 0.1 + k * 0.03) : x + rng.range(-w / 2 + 2, w / 2 - 2), y, side ? z + rng.range(-d / 2 + 2, d / 2 - 2) : z + s * (d / 2 + 0.1 + k * 0.03), side ? 0.1 : rng.range(3, 9), 1.1, side ? rng.range(3, 9) : 0.1, { color: rng.pick([0xffe8b8, 0xfff4e0, 0xd8e8ff]) });
    }
  }
  // 花見台タワー, lit at night
  const tx = 420, tz = 250, red = 0xe0563a;
  for (let i = 0; i < 9; i++) {
    const y0 = Y + i * 14, y1 = y0 + 14, r0 = 17 * Math.pow(1 - i / 10, 1.5) + 1.2, r1 = 17 * Math.pow(1 - (i + 1) / 10, 1.5) + 1.2, c = i % 2 ? 0xf4f0ea : red;
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      far.rod(V(tx + sx * r0, y0, tz + sz * r0), V(tx + sx * r1, y1, tz + sz * r1), 0.8, 0.7, 5, c);
      const [ex, ez] = [-sz, sx];
      far.rod(V(tx + sx * r0, y0, tz + sz * r0), V(tx + ex * r1, y1, tz + ez * r1), 0.35, 0.3, 4, c);
      fe.box(tx + sx * r0, y0 + 1, tz + sz * r0, 1.2, 1.2, 1.2, { color: 0xffb060 });
    }
  }
  far.box(tx, Y + 74, tz, 15, 6, 15, { color: 0xf4f0ea });
  fe.box(tx, Y + 74, tz, 15.4, 2.4, 15.4, { color: 0xffe0a0 });
  far.cyl(tx, Y + 126, tz, 1.2, 0.3, 34, 6, red);
}

// ---------------------------------------------------------------------------
// street furniture
// ---------------------------------------------------------------------------
function furniture(ctx) {
  const rng = new RNG(357);
  const nearExit = (z) => z > -41 && z < -21;
  for (const [x, s] of [[AVE.x - 8.7, 1], [AVE.x + 8.7, -1]]) {
    for (const z of [-90, -72, -50, -14.5, 26, 42, 58, 78]) streetLamp(ctx, x, z, s, 0);
    // cherry trees down the avenue, in planted pits
    for (const z of [-81, -62, -46, 34, 47, 76, 86]) {
      if (nearExit(z) || (z > 52 && z < 70)) continue;
      if (Math.abs(z - 49.5) < 4 && s < 0) continue;
      const px = x - s * 0.5;
      const b = ctx.builders.get('toon', px, z);
      b.boxMM(px - 0.65, W - 0.02, z - 1.4, px + 0.65, W + 0.16, z + 1.4, { color: 0xb4aca0, pattern: PAT.STONE, top: 0x5e4836 });
      ctx.trees.push({ kind: 'sakura', x: px, z, y: W, seed: rng.int(1, 1e9), scale: rng.range(0.52, 0.6) });
      for (const dz of [-0.85, 0.85]) shrub(px, W + 0.4, z + dz, 0.42, 0.3, rng, { cards: 4, size: 0.34, flowers: [AZALEA[rng.int(0, AZALEA.length - 1)]], flowerCards: 3 });
      ctx.colliders.addBox(px, z, 0.6, 1.35, 0, W + 0.9);
    }
  }
  for (const z of [-4.7, 12.7]) for (const x of [174, 192, 214, 290, 308, 328]) streetLamp(ctx, x, z, 0, z < 4 ? 1 : -1);
  // guard rails at the kerb between the crossings
  const guard = (x0, z0, x1, z1) => {
    const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(L / 2));
    const d = ctx.builders.get('detail', (x0 + x1) / 2, (z0 + z1) / 2);
    for (let i = 0; i <= n; i++) d.box(x0 + ((x1 - x0) * i) / n, W + 0.42, z0 + ((z1 - z0) * i) / n, 0.08, 0.84, 0.08, { color: 0xf2f2ee });
    for (const h of [0.45, 0.82]) d.rod(V(x0, W + h, z0), V(x1, W + h, z1), 0.035, 0.035, 5, 0xf2f2ee);
    ctx.colliders.addSegment(x0, z0, x1, z1, 0.15, W + 0.9);
  };
  for (const x of [AVE.x - 8.3, AVE.x + 8.3]) for (const [a, b] of [[-96, -76], [-58, -42], [-40, -22], [-20, -11.6], [20.4, 40], [70, 90]]) guard(x, a, x, b);
  for (const z of [-4.3, 12.3]) for (const [a, b] of [[170, 198], [210, 236.4], [267.6, 300], [304, 334]]) guard(a, z, b, z);
  // the scramble's clock-topped sign post, police box, letter box, bins
  const kit = new Kit(ctx, 238, -9), t = kit.t;
  t.boxMM(236.2, W, 20.2, 239.4, W + 2.9, 23.4, { color: 0xe8e4da, pattern: PAT.TILE });
  t.boxMM(236, W + 2.9, 20, 239.6, W + 3.15, 23.6, { color: 0x20304a });
  kit.e.box(237.8, W + 3.45, 20.1, 0.34, 0.34, 0.34, { color: 0xff3a2a });
  const pb = boxFaces(237.8, W, 21.8, 3.2, 3.2);
  for (const f of [pb.front, pb.right]) {
    faceQuad(kit.w, f, 1.6, 0.2, 2.4, 2.1, 0.02, 0xffffff, 170, UV);
    signOnFace(kit, f, 1.6, 2.4, 1.9, 0.42, 0.04, hSign(ctx.atlas2, '交番', 'KOBAN', '#ffffff', '#20304a', { w: 220, h: 50 }), 1.0);
  }
  ctx.colliders.addBox(237.8, 21.8, 1.6, 1.6, 0, W + 3);
  ctx.interactables.push({ kind: 'city', what: 'koban', x: 240.3, z: 21.8, r: 1.2, y: W, label: 'おまわりさんに道を聞く' }, { kind: 'city', what: 'koban', x: 237.8, z: 19.2, r: 1.2, y: W, label: 'おまわりさんに道を聞く' });
  t.cyl(266.4, W, 14.4, 0.26, 0.26, 1.3, 12, 0xd8302a);
  ctx.colliders.addCircle(266.4, 14.4, 0.28);
  // the map board by each exit
  for (const [x, f] of [[242.6, 1], [261.4, -1]]) {
    const k2 = new Kit(ctx, x, -21);
    for (const dz of [-0.7, 0.7]) k2.t.box(x, W + 1, -20.4 + dz, 0.08, 2, 0.08, { color: 0x4a5058 });
    const uv = ctx.atlas2.draw('citymap', 200, 150, (c, w, h) => {
      c.fillStyle = '#f4efe2';
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#ffffff';
      c.fillRect(w * 0.44, 0, w * 0.12, h);
      c.fillRect(0, h * 0.5, w, h * 0.1);
      c.fillStyle = '#ecc8b8';
      for (const [a, b2, ww, hh] of [[0.05, 0.22, 0.36, 0.24], [0.6, 0.12, 0.34, 0.34], [0.05, 0.64, 0.36, 0.3], [0.6, 0.64, 0.34, 0.12], [0.6, 0.82, 0.34, 0.14]]) c.fillRect(a * w, b2 * h, ww * w, hh * h);
      c.fillStyle = '#5a5f6a';
      c.fillRect(0, h * 0.05, w, h * 0.04);
      c.fillStyle = '#273049';
      c.font = `700 ${h * 0.075}px ${FONTS.gothic}`;
      c.textAlign = 'center';
      c.fillText('花見台駅', w * 0.24, h * 0.15);
      c.fillText('百貨店', w * 0.24, h * 0.8);
      c.fillText('センター街', w * 0.77, h * 0.82);
      c.fillText('横丁', w * 0.24, h * 0.36);
    });
    signOnFace(k2, { o: V(x + f * 0.05, W, -20.4 + f * 0.8), r: V(0, 0, -f), n: V(f, 0, 0), len: 1.6 }, 0.8, 0.8, 1.5, 1.1, 0, uv, 0.8);
    signOnFace(k2, { o: V(x - f * 0.05, W, -20.4 - f * 0.8), r: V(0, 0, f), n: V(-f, 0, 0), len: 1.6 }, 0.8, 0.8, 1.5, 1.1, 0, uv, 0.8, 0x3a4048);
    ctx.colliders.addBox(x, -20.4, 0.08, 0.8, 0, W + 2);
    ctx.interactables.push({ kind: 'map', x: x + f * 0.9, z: -20.4, r: 1.2, y: W, label: '街の地図を見る' });
  }
  ctx.vending.push({ x: 202.4, z: -62.0, ry: Math.PI, seed: 31 }, { x: 236.4, z: 56.8, ry: 0, seed: 32 }, { x: 335.2, z: 47, ry: 0, seed: 33, n: 1 });
}

// ---------------------------------------------------------------------------
export function buildCity(ctx0, scene) {
  const group = new THREE.Group();
  group.name = 'city';
  group.position.z = CITY_DZ;
  scene.add(group);
  const atlas = new Atlas(2048, 1, 6144);
  const tex = atlas.texture();
  const builders = new ChunkedBuilders(56);
  const M = ctx0.materials;
  const materials = {
    ...M,
    sign2: { material: createToonMaterial({ name: 'citySign', map: tex, emissiveFlag: true, alphaTest: 0.5, alphaToCoverage: true, softGlow: true }), castShadow: false },
    interiorSign: { material: createInteriorMaterial({ name: 'cityInteriorSign', map: tex, alphaTest: 0.5, emissiveFlag: true }), castShadow: false, receiveShadow: false },
  };
  const lamps = [], foliage = new FoliageSet(64);
  const ctx = farContext(ctx0, group, CITY_DZ, { builders, atlas, materials, lamps, foliage, station: CITY_STATION, streetY: W });
  ctx.indoor = [];
  ctx.clocks = ctx0.clocks;
  useFoliage(foliage);
  streets(ctx);
  blocks(ctx);
  arcade(ctx);
  yokocho(ctx);
  centerGai(ctx);
  stationSquare(ctx);
  elevated(ctx);
  footbridge(ctx);
  furniture(ctx);
  beyond(ctx);
  const station = buildSubway(ctx, group);
  // street-level walls over the station do not stop anyone below
  ctx0.colliders.liftOver(SUBWAY.x0 - 4, SUBWAY.z0 - 2 + CITY_DZ, SUBWAY.x1 + 4, SUBWAY.z1 + 2 + CITY_DZ, 3.0);
  for (const v of ctx.vending) buildVending(ctx, v.x, v.z, v.ry, v.seed, v.n ?? 2);
  {
    // (the one up on the roof stands on the roof)
    const v = ctx.roofVending, up = { ...ctx, colliders: Object.create(ctx.colliders, { groundAt: { value: () => v.y } }) };
    const list = [];
    up.interactables = { push: (it) => list.push(it) };
    buildVending(up, v.x, v.z, v.ry, 77, 1);
    for (const it of list) ctx.interactables.push({ ...it, y: v.y });
    ctx.colliders.addBox(v.x, v.z, 0.45, 0.8, 0, v.y + 1.9, v.y - 1);
  }
  if (AUDIT.on) AUDIT.city = { trees: ctx.trees, vending: ctx.vending, colliders: ctx.colliders };
  const trees = buildTrees(ctx, ctx.trees);
  buildFoliageMeshes(foliage, group);
  useFoliage(null);
  const life = {
    vision: createVision(group),
    signals: createCitySignals(ctx, group),
    traffic: createCityTraffic(ctx, group, M),
    train: createElevatedTrain(ctx, group, M),
  };
  tex.needsUpdate = true;
  const built = builders.build(materials, group);
  for (const r of ctx.indoor) ctx0.indoorRects.push({ ...r, name: 'city', open: true, z0: r.z0 + CITY_DZ, z1: r.z1 + CITY_DZ });
  group.updateMatrixWorld(true);
  return {
    group, station, lamps, life, atlas, materials, meshes: built.length,
    atlasTop: atlas.top,
    emitters: trees.emitters.map((e) => ({ ...e, z: e.z + CITY_DZ })),
    walkEdges: cityWalkEdges(),
    rainRect: { x0: CITY_WALK.x0 - 40, x1: CITY_WALK.x1 + 40, z0: -140 + CITY_DZ, z1: 130 + CITY_DZ },
    update(t, dt, player, here) {
      station.update(dt, here && player && player.y < 0);
      life.vision.update(t);
      life.signals.update(t);
      life.traffic.update(dt, t, here ? player : null);
      life.train.update(dt);
    },
  };
}
