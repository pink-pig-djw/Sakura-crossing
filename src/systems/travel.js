import { SUBWAY } from '../world/layout.js';
import { SUBWAY_DOORS } from '../world/subway.js';
import { RUN } from '../world/ride.js';
import { placeOf, PLACE_DZ, CITY_DZ, RIDE_DZ, RIDE_Y } from '../world/cityplan.js';

// Between the town and 花見台: which of the far-apart places she is in (what is drawn, whose
// rain and lamps the shaders look at), getting on a 汐風線 train at the platform, the ride, and
// getting off at the other end.

const PLAT = [249.35, 254.65]; // where she steps off (track 1 / track 2 side)
// words from the loudspeaker (no recorded voice for these: shown as they are said)
const SAY = {
  nextCity: { who: '車内放送', ja: '次は、花見台、花見台です。お出口は、右側です。', zh: '下一站，花见台，花见台。请从右侧车门下车。' },
  nextTown: { who: '車内放送', ja: '次は、桜ヶ浜中央、桜ヶ浜中央です。お出口は、右側です。', zh: '下一站，樱滨中央，樱滨中央。请从右侧车门下车。' },
  river: { who: '', ja: '窓の外に、川沿いの桜並木が流れていく。', zh: '窗外，河岸的樱花树一排排掠过。' },
  atCity: { who: '車内放送', ja: '花見台、花見台です。ご乗車、ありがとうございました。', zh: '花见台站到了。感谢您的乘坐。' },
  atTown: { who: '車内放送', ja: '桜ヶ浜中央、桜ヶ浜中央です。ご乗車、ありがとうございました。', zh: '樱滨中央站到了。感谢您的乘坐。' },
};

export class Travel {
  // o: { world, scene, player, ui, audio, voice, pipe, rain: { town, city }, lamps: { town, city },
  //      townOnly: [objects], cityOnly: [objects], sky, avatar(), onFirst(), toast }
  constructor(o) {
    Object.assign(this, o);
    this.place = 'town';
    this.phase = null; // null | 'doors' | 'run' | 'stop' (null: not aboard)
    this.dark = 0; // the fade: 0 clear .. 1 black
    this.fading = null; // { to, secs, then }
    this.t = 0;
    this.said = new Set();
    const list = o.world.interactables, S = SUBWAY;
    // a place to get on at each door of each platform (off until a train stands there)
    this.gates = [];
    const gate = (dz, track, to, label) => {
      for (const z of SUBWAY_DOORS) {
        const it = { kind: 'train', x: track ? 255.0 : 249.0, z: z + dz, r: 1.1, y: S.yP, label, to, track, dz, off: true };
        this.gates.push(it);
        list.push(it);
      }
    };
    gate(0, 0, 'city', '花見台ゆきの電車に乗る');
    gate(0, 1, null, 'しおみ方面の電車');
    gate(CITY_DZ, 1, 'town', '桜ヶ浜中央ゆきの電車に乗る');
    gate(CITY_DZ, 0, null, '港町方面の電車');
    // aboard: off again at the doors, or a doze until the next stop
    this.exits = [];
    this.naps = [];
    for (const dz of [-6.45, -2.15, 2.15, 6.45]) {
      for (const s of [-1, 1]) {
        const it = { kind: 'alight', x: s * 0.95, z: RIDE_DZ + dz, r: 1.0, y: RIDE_Y, label: '電車を降りる', off: true, side: s };
        this.exits.push(it);
        list.push(it);
        const nap = { kind: 'nap', x: s * 0.95, z: RIDE_DZ + dz, r: 0.55, y: RIDE_Y, label: 'ひと眠りする（到着まで）', off: true };
        this.naps.push(nap);
        list.push(nap);
      }
    }
    this.sync(o.player.pos.z);
  }

  get riding() {
    return this.phase !== null;
  }
  get busy() {
    return !!this.fading;
  }

  // draw the place at z (the camera's, or hers), and nothing of the others
  sync(z) {
    const p = placeOf(z), was = this.place;
    if (p === was && this.set) return;
    this.place = p;
    // (what was hidden in the town for reasons of its own stays hidden when she is back)
    if (was === 'town' && p !== 'town') this.kept = this.townOnly.map((m) => [m, m.visible]);
    if (this.kept) for (const [m, vis] of this.kept) m.visible = p === 'town' && vis;
    if (p === 'town') this.kept = null;
    this.set = true;
    for (const m of this.cityOnly) m.visible = p === 'city';
    this.world.city.group.visible = p === 'city';
    this.world.ride.group.visible = p === 'ride';
    this.sky.position.z = PLACE_DZ[p];
    this.sky.updateMatrixWorld(true);
    const k = p === 'city' ? 'city' : 'town';
    this.rain[k].use();
    this.lamps[k].use();
  }

  covered(x, y, z) {
    if (placeOf(z) === 'ride') return true;
    return (placeOf(z) === 'city' ? this.rain.city : this.rain.town).covered(x, y, z, 0.3);
  }

  fade(to, secs, then) {
    this.fading = { from: this.dark, to, secs, t: 0, then };
  }

  station(to) {
    // the station a train for `to` leaves from / comes in at
    return to === 'city' ? this.world.subway : this.world.city.station;
  }

  // E at a train's door
  use(it) {
    if (this.busy) return;
    if (it.kind === 'train') {
      if (!it.to) {
        this.toast(it.dz ? '港町方面に用事はない。桜ヶ浜中央へは2番線から。' : 'しおみ方面に用事はない。花見台へは1番線から。');
        return;
      }
      this.board(it.to);
    } else if (it.kind === 'alight') this.alight();
    else if (it.kind === 'nap') this.nap();
  }

  board(to) {
    this.to = to;
    this.onBoard?.(to);
    this.player.enabled = false;
    this.fade(1, 0.45, () => {
      const r = this.world.ride;
      r.start(to === 'city');
      this.said.clear();
      this.phase = 'doors';
      this.t = 0;
      this.put(r.side() * 0.35, RIDE_Y, RIDE_DZ - 2.15, to === 'city' ? 0 : Math.PI);
      this.player.enabled = true;
      this.fade(0, 0.6);
    });
  }

  put(x, y, z, yaw) {
    this.player.putAt(x, y, z, yaw, -0.06);
    this.sync(z);
    const a = this.avatar();
    if (a) {
      a.heading = yaw + Math.PI;
      a.fresh = true;
    }
  }

  nap() {
    if (this.phase !== 'run') return;
    this.fade(1, 0.9, () => {
      const r = this.world.ride;
      r.s = Math.max(r.s, RUN.total - 95);
      r.v = Math.sqrt(2 * RUN.dec * (RUN.total - r.s)) * 0.98;
      this.said.add('info').add('river');
      this.fade(0, 1.1);
    });
  }

  alight() {
    if (this.phase !== 'stop') return;
    this.player.enabled = false;
    this.fade(1, 0.45, () => {
      const city = this.to === 'city', dz = city ? CITY_DZ : 0, track = city ? 0 : 1;
      this.phase = null;
      if (this.player.sitting) this.player.stand();
      (city ? this.world.city.station : this.world.subway).hold(track, 13);
      this.put(PLAT[track], SUBWAY.yP, SUBWAY.stop - 2.15 + dz, 0);
      this.player.enabled = true;
      this.onArrive?.(this.to);
      this.fade(0, 0.7);
    });
  }

  say(key, secs = 6) {
    if (this.said.has(key)) return false;
    this.said.add(key);
    if (this.voice.subtitles && SAY[key]) this.ui.subtitle(SAY[key], secs);
    return true;
  }

  // dt: 0 behind a menu
  update(dt, t) {
    const F = this.fading;
    if (F) {
      F.t += dt;
      const k = Math.min(1, F.t / F.secs);
      this.dark = F.from + (F.to - F.from) * k;
      if (k >= 1) {
        this.fading = null;
        F.then?.();
      }
      this.pipe.setFade(this.dark);
    }
    // the doors she may get on through
    const T = this.world.subway.trains, C = this.world.city.station.trains;
    for (const g of this.gates) {
      const tr = (g.dz ? C : T)[g.track ? 0 : 1]; // (trains[0] runs on track 2)
      g.off = this.riding || this.busy || !(tr.state === 'dwell' && tr.open > 0.6 && tr.timer > 7.2);
    }
    const r = this.world.ride;
    const at = this.phase === 'stop' && r.open > 0.6 && !this.busy;
    for (const e of this.exits) e.off = !at || e.side !== r.side();
    for (const n of this.naps) n.off = this.phase !== 'run' || r.s > RUN.total - 130 || this.busy;
    if (!this.riding) return;
    this.t += dt;
    const left = RUN.total - r.s;
    if (this.phase === 'doors') {
      if (this.t > 1.3 && !this.said.has('close')) {
        this.said.add('close');
        this.chime('doorsClose');
        this.voice.play('sw_close', { channel: 'pa', gain: 0.9, wet: 0.35, interrupt: true });
      }
      if (this.t > 3.4) r.open = Math.max(0, r.open - dt / 1.3);
      if (r.open <= 0 && this.t > 5.2) this.phase = 'run';
    } else if (this.phase === 'run') {
      const want = Math.min(RUN.vMax, Math.sqrt(2 * RUN.dec * Math.max(0, left)));
      r.v = r.v < want ? Math.min(want, r.v + RUN.acc * dt) : want;
      r.s = Math.min(RUN.total, r.s + Math.max(r.v, 0.12) * dt);
      if (r.s > 45 && !this.said.has('info')) {
        this.said.add('info');
        this.voice.play('sw_info', { channel: 'pa', gain: 0.8, wet: 0.3 });
      }
      if (r.s > RUN.tunnel1 + 200) this.say('river', 5);
      if (r.s > RUN.total - 330) this.say(this.to === 'city' ? 'nextCity' : 'nextTown', 7) && this.chime('approach');
      if (left < 0.04) {
        r.s = RUN.total;
        r.v = 0;
        this.phase = 'stop';
        this.t = 0;
      }
    } else if (this.phase === 'stop') {
      if (this.t > 0.9) {
        if (!this.said.has('open')) {
          this.said.add('open');
          this.chime('doorsOpen');
          if (this.to === 'city') this.say('atCity', 7);
          else this.voice.play('sw_arrive', { channel: 'pa', gain: 0.9, wet: 0.35 });
        }
        r.open = Math.min(1, r.open + dt / 1.4);
      }
      // (the end of the line for this train: everybody off)
      if (this.t > 20 && !this.busy) this.alight();
    }
    r.place(t);
  }

  chime(kind) {
    const p = this.player.pos;
    this.audio.stationChime?.(kind, p.x, p.y + 1.5, p.z);
  }

  // the carriage as the soundscape hears it
  get sound() {
    const r = this.world.ride, p = this.player.pos;
    return { v: r.v, x: p.x, y: p.y, z: p.z, tunnel: r.tunnel };
  }
}
