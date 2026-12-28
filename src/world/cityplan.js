// 花見台 (Hanamidai): the city one stop up the subway line from 桜ヶ浜中央, and the carriage
// that takes her there. Both stand in the same scene as the town but kilometres north of it,
// past the camera's far plane, so neither can be seen from the other. Each is laid out in the
// town's own coordinates (the avenue at x = 252, the subway station under it as in 中央駅) and
// built into a group moved to its place by dz alone.
//
//   town   z > -4000
//   city   local z + CITY_DZ
//   ride   local z + RIDE_DZ (the carriage; the world runs past its windows)

export const CITY_DZ = -8000;
export const RIDE_DZ = -16000;
export const PLACE_DZ = { town: 0, city: CITY_DZ, ride: RIDE_DZ };
export const FAR_Z = -4000; // north of this the town's own terrain does not apply

export const CITY_Y = 5; // the streets
export const WALK_Y = 5.14; // the pavements
export const RIDE_Y = 12; // the carriage floor (the viaduct stands this high over the fields)

export const placeOf = (z) => (z > FAR_Z ? 'town' : z > -12000 ? 'city' : 'ride');
export const placeDZ = (z) => PLACE_DZ[placeOf(z)];

// the ground out there
export const farGround = (z) => (z > -12000 ? CITY_Y : RIDE_Y - 40);

// streets (local coordinates): 中央大通り runs north-south, 駅前通り crosses it at the scramble
export const AVE = { x: 252, half: 8, walk: 9.5 }; // carriageway 244..260, pavements to 234.5 / 269.5
export const CROSS = { z: 4, half: 8, walk: 6.5 }; // carriageway -4..12, pavements to -10.5 / 18.5
// where she may walk
export const CITY_WALK = { x0: 168.4, x1: 335.6, z0: -97.4, z1: 87.6 };
// 百貨店 with its roof garden; the footbridge over the avenue
export const DEPT = { x0: 196, x1: 234.5, z0: 18.5, z1: 54, floors: 7, g: 5, fh: 3.8 };
export const DEPT_ROOF = WALK_Y + DEPT.g + (DEPT.floors - 1) * DEPT.fh;
export const BRIDGE2 = { x0: 240.4, x1: 263.6, z0: 66, z1: 69, y: WALK_Y + 5.2, run: 12.5 };
// the lane of little bars, the shopping street, the square in front of the station
export const YOKO = { x0: 203.2, x1: 206.8, z0: -62, z1: -10.5 };
export const CENTERGAI = { x0: 269.5, x1: 336, z0: 46, z1: 53 };
export const SQUARE = { x0: 168, x1: 234.5, z0: -80, z1: -62 };
export const RAIL_EL = { z0: -110, z1: -98, y: CITY_Y + 8.4 };
export const GAME = { x0: 214, x1: 234.2, z0: -30.4, z1: -10.9, h: 4.2 };

export function cityWalk(x, z) {
  const lz = z - CITY_DZ, W = CITY_WALK;
  return x > W.x0 && x < W.x1 && lz > W.z0 && lz < W.z1;
}

// names for the banner, the diary and the map (merged into the town's AREAS, layout.js)
const A = (name, sub, x0, x1, z0, z1, o = {}) => ({ name, sub, x0, x1, z0: z0 + CITY_DZ, z1: z1 + CITY_DZ, ...o });
export const CITY_AREAS = [
  A('地下鉄 花見台駅', 'Hanamidai Station', 232, 272, -50, 24, { under: true }),
  A('花見台百貨店 屋上庭園', 'Rooftop Garden', DEPT.x0, DEPT.x1, DEPT.z0, DEPT.z1, { yMin: DEPT_ROOF - 2 }),
  A('花見横丁', 'Hanami Yokocho', 196, 213, YOKO.z0, YOKO.z1),
  A('花見台駅前広場', 'Hanamidai Station Square', 168, 236, SQUARE.z0 - 18, SQUARE.z1),
  A('花見台センター街', 'Center-gai', 266, 338, 44, 55),
  A('花見台スクランブル交差点', 'Hanamidai Scramble', 232, 272, -12, 20),
  A('花見台 中央大通り', 'Hanamidai Main Street', 166, 338, -98, 90),
  { name: '汐風線の車内', sub: 'On the Shiokaze Line', x0: -40, x1: 40, z0: RIDE_DZ - 60, z1: RIDE_DZ + 60 },
];

// The city's traffic lights: the avenue, then the cross street, then everyone on foot at once.
export const CITY_CYCLE = 64;
export function cityLights(t) {
  const u = ((t % CITY_CYCLE) + CITY_CYCLE) % CITY_CYCLE;
  const ave = u < 16 ? 'green' : u < 19 ? 'yellow' : 'red';
  const cross = u >= 21 && u < 33 ? 'green' : u >= 33 && u < 36 ? 'yellow' : 'red';
  const ped = u >= 38 && u < 60 ? (u > 54 ? 'blink' : 'walk') : 'stop';
  return { ave, cross, ped, go: u >= 38 && u < 48 }; // (go: time enough to set off)
}

// ---------------------------------------------------------------------------
// The town's builders, pointed at a far place: geometry goes into a group of its own (local
// coordinates), everything the game keeps in world coordinates (walls, floors, things to use,
// lamps) is moved on the way in.
// ---------------------------------------------------------------------------
export function farContext(ctx, group, dz, o = {}) {
  const C = ctx.colliders;
  const shift = (it) => {
    it.z += dz;
    if (it.sit) it.sit.z += dz;
    return it;
  };
  const none = () => ({});
  return {
    ...ctx,
    far: true,
    scene: { add: (...m) => group.add(...m) },
    builders: o.builders,
    materials: o.materials ?? ctx.materials,
    atlas: o.atlas ?? ctx.atlas,
    atlas2: o.atlas ?? ctx.atlas2,
    station: o.station,
    streetY: o.streetY ?? null,
    trees: [],
    vending: [],
    landmarks: [],
    updaters: [],
    foliage: o.foliage,
    ground: { rect: none, paint: none, petals: none, disc: none },
    lamps: {
      push(l) {
        l.z += dz;
        // (shop after shop, light upon light: each a good deal dimmer than a lone street lamp)
        l.k ??= l.floor < WALK_Y - 1 ? 1 : 0.42;
        if (l.pool) l.pool = { ...l.pool, z: l.pool.z + dz };
        if (l.clip) l.clip = { ...l.clip, z0: l.clip.z0 + dz, z1: l.clip.z1 + dz };
        o.lamps?.push(l);
      },
    },
    soundSpots: { push: (s) => o.bare || ctx.soundSpots.push(shift(s)) },
    interactables: { push: (...its) => o.bare || its.forEach((it) => ctx.interactables.push(shift(it))) },
    colliders: o.bare
      ? { items: [], addBox: none, addCircle: none, addSegment: none, addSurface: none, addPaved: none, addDynamicBox: none, groundAt: () => RIDE_Y, solidAt: () => false }
      : {
          get items() {
            return C.items;
          },
          addBox: (cx, cz, ...r) => C.addBox(cx, cz + dz, ...r),
          addCircle: (x, z, ...r) => C.addCircle(x, z + dz, ...r),
          addSegment: (x0, z0, x1, z1, ...r) => C.addSegment(x0, z0 + dz, x1, z1 + dz, ...r),
          addSurface: (x0, z0, x1, z1, h, ...r) => C.addSurface(x0, z0 + dz, x1, z1 + dz, (x, z) => h(x, z - dz), ...r),
          addPaved: (x0, z0, x1, z1, h) => C.addPaved(x0, z0 + dz, x1, z1 + dz, (x, z) => h(x, z - dz)),
          addDynamicBox: (...r) => C.addDynamicBox(...r),
          groundAt: (x, z, f) => C.groundAt(x, z + dz, f),
          solidAt: (x, z, y) => C.solidAt(x, z + dz, y),
        },
  };
}
