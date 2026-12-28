import * as THREE from 'three';
import { G } from '../render/materials.js';

// Keyframed lighting for the whole day. Colors marked (srgb) are authored as
// hex and converted; light multipliers are given directly in linear units.

const K = [
  // hour, zenith, horizon, sun(linear mult), skyAmb, groundAmb, haze, glow, cloudLit, cloudShade, waterDeep, waterShallow, night, exposure, bloom
  { h: 0.0, zen: '#081230', hor: '#1d2b52', sun: [0.10, 0.12, 0.2], amb: [0.12, 0.145, 0.27], gnd: [0.08, 0.08, 0.13], haze: '#1c2a50', glow: [0.02, 0.03, 0.06], cl: '#36457a', cs: '#151c3a', wd: '#071630', ws: '#16345a', night: 1, exp: 1.25, bloom: 0.9 },
  { h: 4.6, zen: '#121c45', hor: '#3d4778', sun: [0.08, 0.09, 0.16], amb: [0.2, 0.22, 0.38], gnd: [0.12, 0.12, 0.18], haze: '#3a4472', glow: [0.06, 0.04, 0.08], cl: '#5a5f92', cs: '#222a52', wd: '#0b1c3a', ws: '#1e3e66', night: 0.9, exp: 1.2, bloom: 0.85 },
  { h: 5.5, zen: '#4a78c4', hor: '#ffb48e', mid: '#ecdccb', midK: 1, opp: '#b9b4cf', side: [0.2, 0.1, 0.05], sun: [0.66, 0.38, 0.22], amb: [0.31, 0.36, 0.56], gnd: [0.27, 0.25, 0.3], haze: '#d2b2b0', glow: [0.7, 0.35, 0.18], cl: '#ffd0b4', cs: '#8a90b8', wd: '#173a66', ws: '#3c6f8c', night: 0.35, exp: 1.08, bloom: 0.9 },
  { h: 6.8, zen: '#3876d8', hor: '#c9e2f2', sun: [0.64, 0.54, 0.4], amb: [0.38, 0.42, 0.66], gnd: [0.36, 0.33, 0.35], haze: '#bcd7ec', glow: [0.45, 0.32, 0.18], cl: '#fff8ee', cs: '#a9b2d8', wd: '#0a3a8a', ws: '#1aa0b0', night: 0, exp: 1.0, bloom: 0.75 },
  { h: 10.0, zen: '#2a6ae0', hor: '#cbe7fa', sun: [0.64, 0.58, 0.44], amb: [0.37, 0.42, 0.66], gnd: [0.38, 0.36, 0.37], haze: '#c2e0f5', glow: [0.32, 0.27, 0.18], cl: '#ffffff', cs: '#acb8e0', wd: '#0a3f98', ws: '#18aab4', night: 0, exp: 1.0, bloom: 0.7 },
  { h: 14.0, zen: '#2c6cde', hor: '#d0e8f8', sun: [0.64, 0.57, 0.43], amb: [0.37, 0.42, 0.66], gnd: [0.39, 0.36, 0.36], haze: '#c8e2f4', glow: [0.34, 0.28, 0.18], cl: '#ffffff', cs: '#aeb8de', wd: '#0a3f98', ws: '#18aab4', night: 0, exp: 1.0, bloom: 0.7 },
  { h: 16.3, zen: '#3a72d2', hor: '#f2dcbc', mid: '#bcd2e6', midK: 0.7, opp: '#d2dcea', side: [0.09, 0.055, 0.02], sun: [0.74, 0.55, 0.34], amb: [0.35, 0.39, 0.62], gnd: [0.38, 0.33, 0.33], haze: '#e2d8cc', glow: [0.55, 0.36, 0.16], cl: '#fff1d8', cs: '#a4aed4', wd: '#14427e', ws: '#3a9aa0', night: 0, exp: 1.0, bloom: 0.66 },
  { h: 17.5, zen: '#3764b4', hor: '#ffa862', mid: '#ecc69a', midK: 1, opp: '#c4bcd2', side: [0.27, 0.13, 0.04], sun: [0.95, 0.52, 0.21], amb: [0.29, 0.35, 0.56], gnd: [0.31, 0.27, 0.31], haze: '#d6b6a6', glow: [0.85, 0.42, 0.16], cl: '#ffd29a', cs: '#8a90be', wd: '#1f4374', ws: '#4b8d9a', night: 0.1, exp: 1.02, bloom: 0.7 },
  { h: 18.25, zen: '#274a92', hor: '#ff8248', mid: '#e8bc9c', midK: 1, opp: '#8c8cb6', side: [0.3, 0.12, 0.04], sun: [0.8, 0.32, 0.13], amb: [0.25, 0.3, 0.5], gnd: [0.25, 0.22, 0.28], haze: '#a890a2', glow: [0.95, 0.38, 0.18], cl: '#ff9a68', cs: '#6470a4', wd: '#183a66', ws: '#3d7189', night: 0.45, exp: 1.06, bloom: 0.8 },
  { h: 19.0, zen: '#152a5e', hor: '#d88a6c', mid: '#6f7ea8', midK: 1, opp: '#4a5a8a', side: [0.1, 0.05, 0.03], sun: [0.12, 0.12, 0.2], amb: [0.2, 0.24, 0.43], gnd: [0.14, 0.14, 0.21], haze: '#56628e', glow: [0.3, 0.14, 0.1], cl: '#8a86ac', cs: '#36427a', wd: '#10264c', ws: '#284c70', night: 0.85, exp: 1.12, bloom: 1.0 },
  { h: 20.0, zen: '#0c1638', hor: '#26345e', sun: [0.1, 0.12, 0.2], amb: [0.13, 0.155, 0.29], gnd: [0.08, 0.08, 0.13], haze: '#223058', glow: [0.03, 0.03, 0.06], cl: '#3c4a7c', cs: '#161e40', wd: '#081834', ws: '#16345a', night: 1, exp: 1.22, bloom: 0.9 },
  { h: 24.0, zen: '#081230', hor: '#1d2b52', sun: [0.10, 0.12, 0.2], amb: [0.12, 0.145, 0.27], gnd: [0.08, 0.08, 0.13], haze: '#1c2a50', glow: [0.02, 0.03, 0.06], cl: '#36457a', cs: '#151c3a', wd: '#071630', ws: '#16345a', night: 1, exp: 1.25, bloom: 0.9 },
];

// The painted light and the compositing through the day: st = tint of the shaded side,
// al = how much of the sky fill reaches sunlit faces (less keeps them warm), ct = the cool
// shade in corners and recesses, dif = diffusion glow, top = deepening toward the top of the
// frame, sht / lt = split toning of shadows / light (sRGB offsets), leak = warm light leak
// from the sun's side of the frame, rays = light shafts through gaps toward the sun.
const GRADE = [
  { h: 0.0, st: [0.98, 0.98, 1.04], al: 1.0, ct: [0.72, 0.74, 0.86], dif: 0.36, top: [0.86, 0.87, 0.96], sht: [0.0, 0.006, 0.03], lt: [0.012, 0.006, -0.01], leak: 0, rays: 0 },
  { h: 4.8, st: [0.98, 0.98, 1.04], al: 1.0, ct: [0.72, 0.74, 0.86], dif: 0.36, top: [0.86, 0.87, 0.96], sht: [0.0, 0.006, 0.03], lt: [0.012, 0.006, -0.01], leak: 0, rays: 0 },
  { h: 5.8, st: [0.98, 0.98, 1.03], al: 0.86, ct: [0.64, 0.64, 0.78], dif: 0.3, top: [0.88, 0.9, 0.98], sht: [0.0, 0.004, 0.03], lt: [0.04, 0.02, -0.02], leak: 0.26, rays: 0.55 },
  { h: 7.6, st: [0.99, 0.99, 1.03], al: 0.85, ct: [0.64, 0.67, 0.8], dif: 0.24, top: [0.88, 0.92, 1.0], sht: [0.004, 0.002, 0.03], lt: [0.022, 0.012, -0.015], leak: 0.16, rays: 0.3 },
  { h: 15.6, st: [0.99, 0.99, 1.03], al: 0.85, ct: [0.64, 0.67, 0.8], dif: 0.24, top: [0.88, 0.92, 1.0], sht: [0.004, 0.002, 0.03], lt: [0.022, 0.012, -0.015], leak: 0.16, rays: 0.3 },
  { h: 17.3, st: [0.97, 0.98, 1.03], al: 0.72, ct: [0.64, 0.64, 0.77], dif: 0.28, top: [0.88, 0.9, 0.98], sht: [0.0, 0.003, 0.03], lt: [0.045, 0.02, -0.03], leak: 0.15, rays: 0.5 },
  { h: 18.3, st: [0.97, 0.98, 1.04], al: 0.76, ct: [0.62, 0.62, 0.77], dif: 0.32, top: [0.84, 0.86, 0.97], sht: [0.0, 0.004, 0.034], lt: [0.05, 0.018, -0.03], leak: 0.18, rays: 0.65 },
  { h: 19.3, st: [0.95, 0.98, 1.05], al: 0.95, ct: [0.68, 0.7, 0.84], dif: 0.36, top: [0.84, 0.86, 0.97], sht: [0.0, 0.006, 0.038], lt: [0.02, 0.01, -0.01], leak: 0, rays: 0 },
  { h: 20.2, st: [0.98, 0.98, 1.04], al: 1.0, ct: [0.72, 0.74, 0.86], dif: 0.36, top: [0.86, 0.87, 0.96], sht: [0.0, 0.006, 0.03], lt: [0.012, 0.006, -0.01], leak: 0, rays: 0 },
  { h: 24.0, st: [0.98, 0.98, 1.04], al: 1.0, ct: [0.72, 0.74, 0.86], dif: 0.36, top: [0.86, 0.87, 0.96], sht: [0.0, 0.006, 0.03], lt: [0.012, 0.006, -0.01], leak: 0, rays: 0 },
];

const SUNRISE = 5.25;
const SUNSET = 18.35;

function prep(k) {
  const c = (hex) => new THREE.Color(hex);
  const v = (a) => new THREE.Color(a[0], a[1], a[2]);
  return {
    h: k.h,
    zen: c(k.zen),
    hor: c(k.hor),
    // (by day and at night the plain gradient: the middle band a mix of the two)
    mid: k.mid ? c(k.mid) : c(k.hor).lerp(c(k.zen), 0.46),
    midK: k.midK ?? 0,
    opp: c(k.opp ?? k.hor),
    side: v(k.side ?? [0, 0, 0]),
    sun: v(k.sun),
    amb: v(k.amb),
    gnd: v(k.gnd),
    haze: c(k.haze),
    glow: v(k.glow),
    cl: c(k.cl),
    cs: c(k.cs),
    wd: c(k.wd),
    ws: c(k.ws),
    night: k.night,
    exp: k.exp,
    bloom: k.bloom,
  };
}

const KEYS = K.map(prep);

export const PRESETS = [
  { id: 'morning', label: '朝', hour: 7.2 },
  { id: 'day', label: '昼', hour: 11.5 },
  { id: 'evening', label: '夕', hour: 17.55 },
  { id: 'night', label: '夜', hour: 20.6 },
];

export class TimeOfDay {
  constructor(sunLight) {
    this.hour = 10.5;
    // the clock that only runs forward (hours since the midnight before the first day): a jump
    // to another time of day goes on to the next time that hour comes round
    this.abs = 24 + this.hour;
    this.speed = 1 / 60; // game hours per real second (1 hour per minute)
    this.flowing = true;
    this.sun = sunLight;
    this.exposure = 1;
    this.bloom = 0.7;
    this.lightIntensity = 1;
    this.leak = 0;
    this.rays = 0;
    this.sunDir = new THREE.Vector3();
    this.moonDir = new THREE.Vector3();
    this.isNight = false;
    this._tmp = new THREE.Color();
    this.apply();
  }

  setHour(h) {
    const next = ((h % 24) + 24) % 24;
    this.abs += (((next - this.hour) % 24) + 24) % 24;
    this.hour = next;
    this.apply();
  }

  update(dt) {
    if (this.flowing) {
      this.hour = (this.hour + dt * this.speed) % 24;
      this.abs += dt * this.speed;
    }
    this.apply();
  }

  // Sun path: rises in the east (+X), passes south (+Z) at ~56° and sets west-south-west over the sea.
  static sunDirection(hour, out) {
    const th = ((hour - SUNRISE) / (SUNSET - SUNRISE)) * Math.PI;
    out.set(Math.cos(th), Math.sin(th) * 0.85, 0.3 + Math.sin(th) * 0.28);
    return out.normalize();
  }

  static moonDirection(hour, out) {
    let hh = hour < 12 ? hour + 24 : hour;
    const th = ((hh - 17.5) / (30.5 - 17.5)) * Math.PI;
    out.set(Math.cos(th) * 0.9, Math.max(Math.sin(th), -0.3) * 0.75 + 0.05, 0.45);
    return out.normalize();
  }

  apply() {
    const h = this.hour;
    let i = 0;
    while (i < KEYS.length - 2 && KEYS[i + 1].h <= h) i++;
    const a = KEYS[i];
    const b = KEYS[i + 1];
    let t = (h - a.h) / (b.h - a.h);
    t = t * t * (3 - 2 * t);
    const L = (key, target) => target.copy(a[key]).lerp(b[key], t);
    L('zen', G.uZenith.value);
    L('hor', G.uHorizon.value);
    L('mid', G.uSkyMid.value);
    L('opp', G.uHorizonOpp.value);
    L('side', G.uSideFill.value);
    G.uMidK.value = a.midK + (b.midK - a.midK) * t;
    L('amb', G.uSkyAmb.value);
    L('gnd', G.uGroundAmb.value);
    L('haze', G.uHazeColor.value);
    L('glow', G.uSunGlow.value);
    L('cl', G.uCloudLit.value);
    L('cs', G.uCloudShade.value);
    L('wd', G.uWaterDeep.value);
    L('ws', G.uWaterShallow.value);
    const sunCol = L('sun', this._tmp);
    G.uNight.value = a.night + (b.night - a.night) * t;
    G.uStars.value = THREE.MathUtils.smoothstep(G.uNight.value, 0.5, 1.0);
    this.exposure = a.exp + (b.exp - a.exp) * t;
    this.bloom = a.bloom + (b.bloom - a.bloom) * t;

    this.applyGrade(h);

    TimeOfDay.sunDirection(h, this.sunDir);
    TimeOfDay.moonDirection(h, this.moonDir);
    G.uMoonDir.value.copy(this.moonDir);

    // Light source: sun while it is up, otherwise the moon.
    const sunUp = this.sunDir.y;
    const dayK = THREE.MathUtils.smoothstep(sunUp, -0.02, 0.06);
    this.isNight = dayK < 0.5;
    const lightDir = G.uSunDir.value;
    if (dayK > 0.001) {
      lightDir.copy(this.sunDir);
      lightDir.y = Math.max(lightDir.y, 0.04);
      lightDir.normalize();
    } else {
      lightDir.copy(this.moonDir);
      lightDir.y = Math.max(lightDir.y, 0.15);
      lightDir.normalize();
    }
    // fade direct light around the swap so shadows never pop
    const swapFade = dayK > 0.001 ? THREE.MathUtils.smoothstep(sunUp, -0.02, 0.08) : THREE.MathUtils.smoothstep(-sunUp, 0.02, 0.12);
    G.uSunColor.value.copy(sunCol).multiplyScalar(Math.max(swapFade, 0.0));
    G.uSunDisk.value = THREE.MathUtils.smoothstep(sunUp, -0.03, 0.0);
    // haze density: a touch thicker at dawn / dusk (enough to lay the town out in planes
    // of distance, the far ones paler and bluer)
    G.uHazeDensity.value = 0.00104 + 0.00052 * (1 - Math.abs(Math.sin(((h - 6) / 24) * Math.PI * 2)));

    if (this.sun) {
      this.sun.position.copy(lightDir).multiplyScalar(100);
      this.sun.updateMatrixWorld();
      this.sun.intensity = 1;
    }
    // laid over the light of the hour (the weather)
    this.after?.(this);
  }

  applyGrade(h) {
    let i = 0;
    while (i < GRADE.length - 2 && GRADE[i + 1].h <= h) i++;
    const a = GRADE[i];
    const b = GRADE[i + 1];
    let t = Math.min(1, Math.max(0, (h - a.h) / (b.h - a.h)));
    t = t * t * (3 - 2 * t);
    const mix = (x, y) => x + (y - x) * t;
    const col = (key, target) => target.setRGB(mix(a[key][0], b[key][0]), mix(a[key][1], b[key][1]), mix(a[key][2], b[key][2]));
    col('st', G.uShadowTint.value);
    col('ct', G.uCornerTint.value);
    col('top', G.uTopTint.value);
    col('sht', G.uShadowTone.value);
    col('lt', G.uLightTone.value);
    G.uAmbLit.value = mix(a.al, b.al);
    G.uDiffuse.value = mix(a.dif, b.dif);
    this.leak = mix(a.leak, b.leak);
    this.rays = mix(a.rays, b.rays);
  }

  get label() {
    const hh = Math.floor(this.hour);
    const mm = Math.floor((this.hour - hh) * 60);
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }

  get period() {
    const h = this.hour;
    if (h >= 4.5 && h < 9.5) return { id: 'morning', label: '朝' };
    if (h >= 9.5 && h < 16.0) return { id: 'day', label: '昼' };
    if (h >= 16.0 && h < 19.0) return { id: 'evening', label: '夕方' };
    return { id: 'night', label: '夜' };
  }
}
