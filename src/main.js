import './style.css';
import * as THREE from 'three';
import { SunLight } from 'three/addons/lights/SunLight.js';
import { steadyShadows } from './render/shadowfix.js';
import { G, createToonMaterial } from './render/materials.js';
import { AUDIT } from './core/builder.js';
import { createSky } from './render/sky.js';
import { createClouds } from './render/clouds.js';
import { Pipeline } from './render/pipeline.js';
import { SeaReflection } from './render/reflection.js';
import { TimeOfDay, PRESETS } from './systems/timeofday.js';
import { Weather } from './systems/weather.js';
import { RainMap } from './render/rainmap.js';
import { createRain } from './render/rain.js';
import { buildLampGrid } from './render/lamps.js';
import { Player } from './systems/player.js';
import { AudioEngine } from './systems/audio.js';
import { buildWorld } from './world/world.js';
import { updateCrossings } from './world/railway.js';
import { createPetals, createCats, createBirds, createShells, createSmallAnimations, createTraffic } from './world/life.js';
import { terrainH, areaAt, AREAS, shoreZ, STATION, groundH, RIVER, WEIRS, SUBWAY, BOUNDS } from './world/layout.js';
import { walkState } from './world/commercial.js';
import { ambienceAt, PADS, BORE } from './world/routeplan.js';
import { LapTimer, lapTime } from './systems/laptimer.js';
import { UI } from './ui/ui.js';
import { fullscreenSupported, isFullscreen, isIPhone, setFullscreen, onFullscreenChange } from './ui/fullscreen.js';
import { tr, tf, setLang, getLang } from './ui/i18n.js';
import { VoiceSystem } from './systems/voice.js';
import { TownVoices } from './systems/townVoices.js';
import { createResidents } from './world/residents.js';
import { createPedestrians } from './world/pedestrians.js';
import { createAvatar, OUTFITS } from './systems/avatar.js';
import { Bicycle } from './systems/bicycle.js';
import { Boat } from './systems/boat.js';
import { Character } from './systems/character.js';
import { VOICE_CREDITS } from './systems/voiceLines.js';
import { GamepadInput, moveFocus, activateFocused, focusEl } from './systems/gamepad.js';
import { Body, hoursMinutes } from './systems/body.js';
import { dateOf, dayIndex, weekdayName } from './systems/calendar.js';
import { HomeLife } from './systems/home.js';
import { Travel } from './systems/travel.js';
import { placeOf, placeDZ, cityLights, CITY_DZ } from './world/cityplan.js';
import { HOME } from './world/home.js';

const params = new URLSearchParams(location.search);
const debug = params.has('cam') || params.has('still');

// ---------------------------------------------------------------------------
// renderer / scene
// ---------------------------------------------------------------------------
steadyShadows();
const canvas = document.getElementById('scene');
// reversed depth (where the browser has EXT_clip_control): a float depth buffer then keeps the
// same relative precision out to the horizon, so walls, windows and signs a few millimetres
// apart stop fighting (flickering) on buildings far away
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, reversedDepthBuffer: true });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.info.autoReset = false;

const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
const QUALITY = {
  low: { ratio: 0.8, maxRatio: 1, msaa: 0, shadow: 1024, petals: 1800, lite: true },
  medium: { ratio: 1, maxRatio: 1.25, msaa: 4, shadow: 2048, petals: 3800 },
  high: { ratio: 1, maxRatio: 1.75, msaa: 4, shadow: 2048, petals: 5200 },
};
let quality = isTouch ? 'low' : 'medium';
try {
  const saved = localStorage.getItem('sakura-quality');
  if (saved && QUALITY[saved]) quality = saved;
} catch {
  /* storage unavailable */
}
if (QUALITY[params.get('q')]) quality = params.get('q');

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.15, 5000);
camera.rotation.order = 'YXZ';

const sun = new SunLight(0xffffff, 1);
sun.castShadow = true;
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 220;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.04;
sun.shadow.radius = 1.5;
scene.add(sun);
// (the sea's mirror draws layer 1 only, lit by the sun too)
sun.layers.enable(1);
// The shadow cascades are fitted to a view of a fixed width (as wide as the camera ever gets):
// the camera's own widens with speed on the bicycle and the boat, and cascades refitted to it
// every frame change their texel size every frame, so every shadow shimmered (the pier's
// railings, the boat, all of them at once).
{
  const view = new THREE.PerspectiveCamera(72, 1, 0.15, 5000);
  const fit = sun.shadow.updateMatrices.bind(sun.shadow);
  sun.shadow.updateMatrices = (light, cam) => {
    if (!cam?.isPerspectiveCamera) return fit(light, cam);
    view.matrixWorld.copy(cam.matrixWorld);
    view.matrixWorldInverse.copy(cam.matrixWorldInverse);
    if (view.aspect !== cam.aspect || view.near !== cam.near || view.far !== cam.far || view._reversedDepth !== cam.reversedDepth || view.coordinateSystem !== cam.coordinateSystem) {
      view.aspect = cam.aspect;
      view.near = cam.near;
      view.far = cam.far;
      view._reversedDepth = cam.reversedDepth;
      view.coordinateSystem = cam.coordinateSystem;
      view.updateProjectionMatrix();
    }
    return fit(light, view);
  };
}

const tod = new TimeOfDay(sun);
// the weather lays its overcast over the light of each hour (?rain: raining from the start)
const weather = new Weather();
tod.after = (t) => weather.apply(t);
if (params.has('rain')) {
  weather.set(true, 'manual', params.get('rain') || 'rain');
  weather.cloud = 1;
  weather.rain = weather.amount;
  weather.wet = 1;
}
tod.setHour(params.has('t') ? parseFloat(params.get('t')) : 10.4);
// how long she has been up (sleep, tiredness: systems/body.js)
const body = new Body(tod);
window.__body = body;
const sky = createSky();
scene.add(sky);
const clouds = createClouds();
scene.add(clouds);

const pipe = new Pipeline(renderer, { msaa: QUALITY[quality].msaa });
const seaRefl = new SeaReflection();
let petals = null;
let rainfall = null;

function applyQuality(q) {
  quality = q;
  const Q = QUALITY[q];
  const ratio = Math.min(devicePixelRatio * Q.ratio, Q.maxRatio);
  renderer.setPixelRatio(ratio);
  renderer.setSize(innerWidth, innerHeight, false);
  pipe.msaa = Q.msaa;
  pipe.lite = !!Q.lite;
  pipe.width = 0;
  pipe.setSize(innerWidth, innerHeight, ratio);
  // the sea's mirror at half the resolution (a third on the light setting)
  seaRefl.scale = Q.lite ? 0.42 : 0.55;
  seaRefl.setSize(innerWidth * ratio, innerHeight * ratio);
  if (sun.shadow.mapSize.x !== Q.shadow) {
    sun.shadow.mapSize.set(Q.shadow, Q.shadow);
    if (sun.shadow.map) {
      sun.shadow.map.dispose();
      sun.shadow.map = null;
    }
  }
  if (petals) petals.geometry.instanceCount = Math.min(Q.petals, petals.userData.max);
  rainfall?.userData.setDensity(Q.lite ? 0.5 : 1);
  try {
    localStorage.setItem('sakura-quality', q);
  } catch {
    /* storage unavailable */
  }
}
applyQuality(quality);

// ---------------------------------------------------------------------------
// UI + build world
// ---------------------------------------------------------------------------
const ui = new UI();
const audio = new AudioEngine();
const voice = new VoiceSystem(audio, ui);
document.getElementById('voice-credits').textContent = VOICE_CREDITS.join(' / ');
const pad = new GamepadInput();
const usingPad = () => pad.connected && performance.now() - pad.lastUsed < 6000;
const state = {
  mode: 'loading', // loading | title | play | menu | map | omikuji | wardrobe | diary
  visited: new Set(),
  cats: new Set(),
  shells: 0,
  drinks: 0,
  luck: null,
  trains: 0,
  lastArea: null,
  today: newDay(),
};
// what she has done today (since she last got up), for her diary
function newDay() {
  return { places: [], cats: new Set(), shells: 0, drinks: 0, drink: null, trains: 0, luck: null, sailed: false, rode: false, lap: null, rained: false, nights: body.nights };
}
function seeToday(name) {
  if (!state.today.places.includes(name)) state.today.places.push(name);
}

// fullscreen: the F key, the buttons on the title screen and the HUD, or the menu checkbox
// (wired before the town is built, so it works while the title screen is loading too)
let fsSwitch = { at: -1e9, locked: false };
function toggleFullscreen(on = !isFullscreen()) {
  if (!fullscreenSupported) return;
  fsSwitch = { at: performance.now(), locked: state.mode === 'play' && player.pointerLocked };
  setFullscreen(on).then((ok) => {
    if (ok) return;
    ui.setFullscreen(isFullscreen());
    ui.toast('全画面にできませんでした');
  });
  if (fsSwitch.locked) {
    setTimeout(() => {
      if (state.mode === 'play' && !player.pointerLocked) ui.toast('画面をクリックすると、マウスで見回せます');
    }, 1500);
  }
}
// The switch can cost the pointer lock while walking: take it back rather than pausing.
// Returns true while such a switch is under way.
function relockAfterSwitch() {
  if (!fsSwitch.locked || performance.now() - fsSwitch.at > 1500) return false;
  if (state.mode === 'play' && !player.pointerLocked) lockPointer();
  return true;
}
ui.initFullscreen(fullscreenSupported, isIPhone);
ui.setFullscreen(isFullscreen());
ui.on('fullscreen', toggleFullscreen);
onFullscreenChange((on) => {
  ui.setFullscreen(on);
  relockAfterSwitch();
});
addEventListener('keydown', (e) => {
  if (e.code === 'KeyF' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) toggleFullscreen();
});

if (params.has('audit')) {
  AUDIT.on = true;
  window.__audit = AUDIT;
  window.__terrain = terrainH;
}
ui.setProgress(0.02, '町をつくっています');
const t0 = performance.now();
// (?nofit: leaves as planted, without keeping them out of walls; for comparisons)
const world = await buildWorld(scene, { progress: (p, l) => ui.setProgress(p, l), fitFoliage: !params.has('nofit') });
const buildMs = Math.round(performance.now() - t0);
const player = new Player(camera, world.colliders, canvas);
player.indoors = world.indoorRects || [];
Character.indoorAt = isIndoors;
// counter seats: sitting keeps her knees out of the counter (see avatar.js)
for (const it of world.interactables) if (it.sit && /カウンター/.test(it.label || '')) it.sit.counter = true;
// the rain map (what the rain falls on: roofs, canopies, the ground), drawn once the town
// stands and before anything that moves is in it; then the rain itself
const cityRain = new RainMap(world.city.rainRect, 1024, 1024).build(renderer, scene);
const rainMap = new RainMap().build(renderer, scene);
rainfall = createRain();
rainfall.userData.setDensity(QUALITY[quality].lite ? 0.5 : 1);
scene.add(rainfall);
// the lamps' light at night, in the shaders (the rain map says which places are under a roof)
const cityLamps = buildLampGrid(world.city.lamps, (x, z, y) => world.colliders.groundAt(x, z, y), cityRain);
const townLamps = buildLampGrid(world.lamps, (x, z, y) => world.colliders.groundAt(x, z, y), rainMap);
// her bicycle (B to get on and off), in the colour picked last time
const bike = new Bicycle(world, scene, { audio });
// さくら一周ライン: timed from the START / GOAL arch (across the promenade and the coast road)
// round by the harbour, the windmill hill, the torii, the tunnel and the cape
const padAt = (id) => PADS.find((p) => p.id === id).at;
const lap = new LapTimer({ x: world.cycleGate?.x ?? 214, z0: 60, z1: 74 }, [
  { x: 520, z: 82, r: 14 },
  { x: padAt('kaze')[0], z: padAt('kaze')[1], r: 16 },
  { x: 36, z: -180, r: 12 },
  { x: BORE.x, z: (BORE.z0 + BORE.z1) / 2, r: 10 },
  { x: padAt('misaki')[0], z: padAt('misaki')[1], r: 16 },
]);
try {
  bike.setColor(+(localStorage.getItem('sakura-bike-color') || 0) | 0);
  bike.gear = Math.max(0, Math.min(2, +(localStorage.getItem('sakura-bike-gear') ?? 1) | 0));
} catch {
  /* storage unavailable */
}
window.__bike = bike;
// her boat さくら丸, tied up at the landing under さくら桟橋 (E there to go out on the water)
const boat = new Boat(world, scene, {
  audio,
  mats: {
    toon: world.materials.toon.material,
    glow: world.materials.emissive.material,
    name: (map) => createToonMaterial({ name: 'boatName', map, alphaTest: 0.5 }),
  },
});
window.__boat = boat;
petals = createPetals(world.petalEmitters, QUALITY.high.petals);
petals.userData.max = QUALITY.high.petals;
petals.geometry.instanceCount = QUALITY[quality].petals;
scene.add(petals);
const cityPetals = createPetals(world.city.emitters, 1400);
scene.add(cityPetals);
const catSys = createCats(world, world.materials, 7);
const birds = createBirds(world.materials);
scene.add(birds);
const shells = createShells(world, world.materials);
const anims = createSmallAnimations(world, world.materials);
const traffic = createTraffic(world, world.materials, 8);
if (matchMedia('(prefers-reduced-motion: reduce)').matches) player.bobAmount = 0;
const placesMax = new Set(AREAS.map((a) => a.name)).size;
const town = new TownVoices(voice, world);
// residents load in the background (a 3 MB model): the walk can start before they arrive
let residents = null;
const residentsReady = createResidents(world, scene, { voice })
  .then((r) => {
    residents = r;
    window.__residents = r;
  })
  .catch((e) => console.warn('resident not loaded:', e));
// the protagonist (third person), in the outfit picked last time
let avatar = null;
let outfit = 0;
try {
  outfit = Math.max(0, Math.min(OUTFITS.length - 1, +(localStorage.getItem('sakura-outfit') || 0) | 0));
} catch {
  /* storage unavailable */
}
ui.setOutfit(outfit);
let home = null;
const avatarReady = createAvatar(world, scene, player, outfit)
  .then((a) => {
    avatar = a;
    a.bike = bike;
    a.boat = boat;
    bike.setRider(a.ch);
    window.__avatar = a;
    // her house: the door, the bed, the wardrobe, the desk ... (systems/home.js)
    home = new HomeLife(world, scene, {
      player, avatar: a, body, tod, weather, audio, ui: homeUI(),
      toast: (text, secs) => ui.toast(tr(text), secs),
      onOutfit: (i) => wearOutfit(i),
      diaryPage: () => diaryPage(),
    });
    window.__home = home;
  })
  .catch((e) => console.warn('protagonist not loaded:', e));
// passers-by come once she and Mei are there
let passersby = null;
const aroundThem = [];
Promise.allSettled([residentsReady, avatarReady])
  .then(() => createPedestrians(world, scene, () => player.pos))
  .then((p) => {
    passersby = p;
    window.__passersby = p;
  })
  .catch((e) => console.warn('passers-by not loaded:', e));
ui.lots = world.lots;
ui.minimap.build(world.landmarks, world.lots, world.berths);

// the trains to 花見台 and back, and which of the places is drawn (systems/travel.js)
const travel = new Travel({
  world, scene, player, ui, audio, voice, pipe, sky,
  rain: { town: rainMap, city: cityRain },
  lamps: { town: townLamps, city: cityLamps },
  // (the lights, the sky, the rain and those who load later look after themselves)
  townOnly: scene.children.filter((o) => (o.isMesh || o.isGroup) && ![sky, clouds, rainfall, cityPetals, world.city.group, world.ride.group].includes(o)),
  cityOnly: [cityPetals],
  avatar: () => avatar,
  toast: (text) => ui.toast(tr(text), 3.4),
  onBoard: (to) => {
    if (player.sitting) player.stand();
    state.today.trains++;
    if (to === 'city') passersby?.loadCity();
  },
  onArrive: (to) => {
    if (to !== 'city' || state.cityTold) return;
    state.cityTold = true;
    ui.toast(tr('花見台に着いた。階段を上がって、街へ出てみよう。'), 4);
  },
});
window.__travel = travel;

// start position: on Sakura-zaka, looking down toward the crossing and the sea
const START = { x: 30.6, z: -26, yaw: Math.PI, pitch: -0.03 };
player.place(START.x, START.z, START.yaw, START.pitch);

// keep the walk going across live updates of the published page
const hot = window.claude?.hot;
hot?.snapshot?.(() => ({ x: player.pos.x, z: player.pos.z, yaw: player.yaw, pitch: player.pitch, hour: tod.hour }));
const restore = hot?.data;
if (restore && typeof restore.x === 'number') {
  player.place(restore.x, restore.z, restore.yaw, restore.pitch);
  if (typeof restore.hour === 'number') tod.setHour(restore.hour);
}

// the days go on from one visit to the next: the date and the time (the clock that only runs
// forward), when she got up, her nights in bed and what she has done today (her diary) are
// kept in the browser. Not with ?t= (a link that sets the hour: shots, tests), and nothing is
// kept until she is out walking. (The title screen's clock runs on from the day kept.)
const DAYS_KEY = 'sakura-days';
const keepDays = !params.has('t');
const kept = keepDays ? loadDays() : null;
if (kept) {
  tod.abs = kept.abs;
  tod.hour = kept.abs % 24;
  tod.apply();
  body.woke = kept.woke;
  body.nights = kept.nights;
}
function loadDays() {
  try {
    const s = JSON.parse(localStorage.getItem(DAYS_KEY) || 'null');
    if (s?.v === 1 && Number.isFinite(s.abs) && s.abs >= 24 && Number.isFinite(s.woke) && s.woke <= s.abs && Number.isInteger(s.nights) && s.nights >= 0) return s;
  } catch {
    /* storage unavailable, or not ours */
  }
  return null;
}
function saveDays() {
  if (!keepDays || state.mode === 'loading' || state.mode === 'title') return;
  const T = state.today;
  try {
    localStorage.setItem(DAYS_KEY, JSON.stringify({ v: 1, abs: tod.abs, woke: body.woke, nights: body.nights, today: { ...T, cats: [...T.cats] } }));
  } catch {
    /* storage unavailable or full */
  }
}
// her diary's day as it was kept (only if it is still the same day for her)
function keptToday(t) {
  const T = newDay();
  if (!t || t.nights !== body.nights) return T;
  for (const k of Object.keys(T)) {
    if (k === 'places' || k === 'cats') continue;
    if (t[k] !== undefined && (typeof t[k] === typeof T[k] || (T[k] === null && typeof t[k] === 'string'))) T[k] = t[k];
  }
  if (Array.isArray(t.places)) T.places = t.places.filter((p) => typeof p === 'string');
  if (Array.isArray(t.cats)) T.cats = new Set(t.cats.filter((c) => typeof c === 'string'));
  return T;
}
let keepT = 0;
addEventListener('pagehide', saveDays);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') saveDays();
});
// today's date (systems/calendar.js), and the calendar on her wall turned to it
let shownDate = null;
function theDate() {
  if (shownDate?.n !== dayIndex(tod.abs)) {
    shownDate = dateOf(tod.abs);
    HOME.calendar?.show(shownDate);
  }
  return shownDate;
}
theDate();

ui.ready();
state.mode = 'title';

// ---------------------------------------------------------------------------
// interactions
// ---------------------------------------------------------------------------
const DRINKS = ['ラムネ', '麦茶', 'ほうじ茶', 'さくらソーダ', 'いちごミルク', 'コーンポタージュ', 'おしるこ', '緑茶', 'カフェオレ', 'みかんジュース'];
const FORTUNES = [
  ['大吉', '願いごと　思うままに叶う。\n待ち人　春風とともに来る。'],
  ['中吉', '旅立ち　海の見える道が吉。\n失せ物　桜の木の下にあり。'],
  ['小吉', '学問　こつこつと実を結ぶ。\n恋愛　焦らず待つがよし。'],
  ['吉', '健康　よく歩き、よく眠れ。\n商い　ゆっくりと上向く。'],
  ['末吉', '今は種をまく時。\n花は遅れて咲くもの。'],
];
const SHOP_LINES = {
  wagashi: '店先に桜もちが並んでいる。甘い香りがする。',
  cafe: 'コーヒーのいい匂い。窓際の席が空いている。',
  yorozuya: '「いらっしゃい」と奥からおばあさんの声がした。',
  bakery: '焼きたてのメロンパンが並んでいる。',
  florist: 'チューリップとフリージアのバケツが並ぶ。',
  fish: '今朝とれたシラスが店頭に並んでいる。',
  books: '店先のワゴンに古い文庫本が並んでいる。',
  grocer: '春キャベツと新玉ねぎが安い。',
  ramen: '湯気の向こうからスープの香りがする。',
  dagashi: '色とりどりの駄菓子。くじ引きもある。',
  barber: 'サインポールがくるくる回っている。',
  cleaning: '「本日仕上がり」の札がかかっている。',
  liquor: '地酒の一升瓶がずらりと並ぶ。',
  pharmacy: 'カエルの人形が店先でこちらを見ている。',
  watch: '古い柱時計がゆっくり時を刻んでいる。',
  tofu: '水槽の中で豆腐が静かに冷えている。',
  stationery: 'ノートと色鉛筆。少しだけ文化祭の匂い。',
  closed: '「貸店舗」の貼り紙。シャッターに花びらが一枚。',
};
// up at the counter inside a shop
const SHOP_IN = {
  wagashi: '桜もちを二つ包んでもらった。葉っぱのいい香り。',
  cafe: '「ブレンドをひとつ」——サイフォンがこぽこぽ鳴りはじめた。',
  yorozuya: '「あら、いらっしゃい。ラムネ冷えてるよ」',
  bakery: 'メロンパンとクロワッサンをトレーにのせた。まだ温かい。',
  florist: 'フリージアとかすみ草で小さな花束を作ってもらった。',
  fish: '「今日はシラスがいいよ。釜揚げもあるよ」',
  books: '新刊の文庫を一冊買った。カバーをかけてもらう。',
  grocer: '春キャベツをひと玉買った。ずっしり重い。',
  ramen: '醤油ラーメンの食券を買った。「はい、醤油一丁！」',
  dagashi: 'きなこ棒とラムネ菓子。合わせて60円。',
  barber: '「今日は混んでるから、また夕方においで」',
  cleaning: 'ビニールに包まれたブラウスを受け取った。アイロンがぴしっとしている。',
  liquor: '桜ラベルの地酒が並んでいる。……大人になったら飲んでみたい。',
  pharmacy: '「花粉症ですか？　この目薬がよく効きますよ」',
  watch: '小さな腕時計を見せてもらった。秒針の音がかすかに聞こえる。',
  tofu: '絹ごし豆腐を一丁。水槽から手ですくってくれた。',
  stationery: '桜色のペンで試し書きした。「はるのうみ」',
  fashion: '春色のカーディガンを鏡の前で合わせてみた。',
  zakka: '桜の絵のマグカップ。ちょっと欲しくなった。',
  sports: 'ランニングシューズを手にとった。軽い！',
  shoes: 'スニーカーを試し履きした。ぴったり。',
  eyewear: '丸いフレームをかけてみた。鏡の中の自分が少し大人っぽい。',
  toys: '小さな電車がくるくる走っている。ずっと見ていられる。',
  electronics: '大きなテレビに海の映像。この町の海のほうがきれいかも。',
  accessory: '桜モチーフのピアス。光にかざすときらきらする。',
  kitchen: 'ホーロー鍋のふたを持ち上げてみた。思ったより重い。',
  music: 'ヘッドホンで新譜を試聴した。春っぽい曲。',
  pet: '子犬がしっぽを振って、ガラスに鼻をくっつけた。',
  bags: '帆布のトートバッグ。図書館に行くのにちょうどいい大きさ。',
  cosmetics: '春の新色リップを手の甲で試した。ほんのり桜色。',
  games: 'UFOキャッチャーに100円……アームがするっと滑った。',
  craft: '春色の毛糸を三玉選んだ。何を編もうかな。',
  gyudon: '「並、お待たせしました！」——早い。',
  crepe: 'いちごカスタードのクレープ。生地がふわふわ。',
  zakka100: '便利グッズをいくつか。全部で330円。',
  cake: 'いちごのショートケーキをひとつ。保冷剤を入れてくれた。',
  washoku: '「しらす丼、お待ちどおさま」',
  yakiniku: 'カルビがじゅうっと焼ける音。いい匂い。',
  realestate: '「海の見える1LDK」の貼り紙。家賃は……見なかったことにした。',
  laundry: '洗濯機が回りはじめた。あと38分。',
  tea: '新茶を一杯いただいた。甘くて青い香り。',
  izakaya: '「今日は桜鯛が入ってるよ」——まだ仕込み中らしい。',
  phone: '「画面割れなら30分で直りますよ」',
  bigbooks: '本棚の間をゆっくり歩いた。紙とインクの匂い。',
  drug: 'はちみつレモンののど飴を見つけた。',
};
// shops where going up to the counter means buying something
const SHOP_BUY = new Set(['wagashi', 'bakery', 'florist', 'books', 'grocer', 'dagashi', 'cleaning', 'tofu', 'crepe', 'zakka100', 'cake', 'craft', 'drug', 'gyudon']);
const KONBINI_LINES = {
  drink: ['冷たいお茶を一本買った。', 'いちごミルクを買った。春の味がする。', '炭酸水を一本。シュワっと冷たい。'],
  onigiri: ['鮭とツナマヨで迷って……鮭にした。', '梅おにぎりと緑茶。いい組み合わせ。'],
  sweets: ['桜もちプリンを見つけた。春限定らしい。', 'シュークリームを一つ。ふわふわ。'],
  magazine: ['街の情報誌に「桜川 夜桜ライトアップ」の特集が載っている。', '旅行雑誌の表紙は、海の見える町の特集だった。'],
  register: ['「温めますか？」「お願いします」——からあげを一つ。', '「レシートはご利用ですか？」「大丈夫です」'],
  coffee: ['ホットコーヒー。紙カップから湯気がのぼる。'],
  atm: ['ATMの画面に「お取引を選んでください」。今日はやめておこう。'],
  shelf: ['棚をゆっくり眺める。新商品のポップがかわいい。', 'カップ麺の新作が並んでいる。'],
};
const BOOKS = ['『海辺の町の小さな本屋』', '『桜の下で待ち合わせ』', '『鉄道のある風景』', '『ねこと歩く散歩道』', '『はじめての天体観測』', '『港町レシピ帖』', '『川をのぼる魚たち』', '『夜行列車の窓から』'];
const GACHA = ['ミニチュアの踏切', 'ねこのフィギュア', 'さくらのキーホルダー', '駅名標のストラップ', 'ちいさな灯台', '電車のマグネット'];
const pick = (a) => a[Math.floor(Math.random() * a.length)];

let focus = null;
function findInteractable() {
  let best = null, bd = 1e9;
  const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
  const py = player.pos.y;
  const below = py < groundH(player.pos.x, player.pos.z) - 2.5; // underground / in the river bed
  for (const it of world.interactables) {
    if (it.off || it.r <= 0 || (it.kind === 'shell' && it.shell.taken)) continue;
    // things on other floors (subway concourse, platform, street above) are out of reach
    const iy = it.y ?? (it.sit ? it.sit.y - 0.45 : null);
    if (iy !== null ? Math.abs(iy - py) > 2.2 : below) continue;
    const dx = it.x - player.pos.x, dz = it.z - player.pos.z;
    const d = Math.hypot(dx, dz);
    if (d > it.r + 0.6) continue;
    const facing = d < 0.8 ? 1 : (dx * fx + dz * fz) / d;
    if (facing < 0.25) continue;
    const score = d - facing;
    if (score < bd) {
      bd = score;
      best = it;
    }
  }
  return best;
}

function updateCounts() {
  ui.setCounts({ shells: state.shells, shellsMax: shells.length, cats: state.cats.size, catsMax: catSys.cats.length });
}

function interact() {
  if (state.mode !== 'play' || bike.on || travel.busy) return;
  if (home?.busy) {
    home.interact();
    return;
  }
  if (boat.on) {
    leaveBoat();
    return;
  }
  if (player.sitting) {
    player.stand();
    return;
  }
  const it = focus;
  if (!it) return;
  switch (it.kind) {
    case 'vending': {
      const d = pick(DRINKS);
      state.drinks++;
      state.today.drinks++;
      state.today.drink = d;
      audio.sfx('vending');
      setTimeout(() => pad.rumble(0.35, 0.3, 140), 900);
      // the roulette on the machine sometimes hits: one more drink
      const lucky = Math.random() < 0.12;
      ui.toast(tf('bought', { d }));
      if (lucky) {
        state.drinks++;
        state.today.drinks++;
        setTimeout(() => ui.toast(tf('lucky', { d: pick(DRINKS) })), 2600);
      }
      town.onInteract(it, { lucky });
      break;
    }
    case 'cat': {
      const c = it.cat;
      c.petted = 3;
      audio.sfx('meow');
      setTimeout(() => audio.sfx('purr'), 500);
      const first = !state.cats.has(c.name);
      state.cats.add(c.name);
      state.today.cats.add(c.name);
      ui.toast(first ? tf('catFirst', { c: c.name, n: state.cats.size, m: catSys.cats.length }) : tf('catAgain', { c: c.name }));
      break;
    }
    case 'shell':
      it.shell.taken = true;
      it.shell.mesh.visible = false;
      state.shells++;
      state.today.shells++;
      audio.sfx('pickup');
      ui.toast(tf('shell', { n: state.shells, m: shells.length }));
      break;
    case 'bench':
      player.sit(it.sit);
      audio.sfx('sit');
      ui.toast('ひと休み。移動するか E で立ち上がる。', 2.6);
      break;
    case 'shrine': {
      if (fortuneT) break; // (the bell already rung: the fortune is on its way)
      audio.sfx('suzu');
      setTimeout(() => audio.sfx('clap'), 700);
      const f = FORTUNES[Math.floor(Math.random() * FORTUNES.length)];
      state.luck = f[0];
      state.today.luck = f[0];
      // in third person she faces the hall, puts her hands together and prays before the fortune comes
      const pray = player.view === 'third' && avatar ? avatar.perform('pray', Math.atan2(it.hall.x - player.pos.x, it.hall.z - player.pos.z)) : 0;
      // the slip comes after the prayer; if a menu or the map was opened meanwhile, once back
      fortuneT = setTimeout(() => {
        fortuneT = null;
        if (state.mode === 'play') openOmikuji(f);
        else state.fortune = f;
      }, pray ? pray * 1000 - 300 : 1300);
      break;
    }
    case 'map':
      town.onInteract(it);
      openMap();
      break;
    case 'sign':
      ui.toast(it.text, it.secs);
      break;
    case 'hospital':
    case 'post':
    case 'koban':
      ui.toast(it.text);
      audio.sfx(it.kind === 'post' ? 'register' : 'ui');
      break;
    case 'sento':
      ui.toast(it.text);
      audio.sfx(it.what === 'milk' ? 'register' : it.what === 'shoes' ? 'page' : 'ui');
      break;
    case 'school':
      if (it.what === 'ball' && world.gym) {
        const made = world.gym.shoot(player.pos);
        audio.sfx('ui');
        setTimeout(() => ui.toast(made ? 'ナイスシュート！' : 'おしい、リングに当たった。'), 900);
        break;
      }
      ui.toast(it.text);
      audio.sfx(it.what === 'piano' ? 'chime' : it.what === 'shoes' ? 'page' : 'ui');
      break;
    case 'shop':
      if (it.inside) {
        ui.toast(SHOP_IN[it.shopKind] || '店内をゆっくり見てまわった。');
        audio.sfx(SHOP_BUY.has(it.shopKind) ? 'register' : it.shopKind === 'ramen' ? 'beep' : it.shopKind === 'games' ? 'gacha' : 'ui');
        break;
      }
      ui.toast(it.shopKind === 'city' ? tf('cityShop', { s: it.shop }) : SHOP_LINES[it.shopKind] || 'のんびりした店先。');
      break;
    case 'konbini': {
      const lines = KONBINI_LINES[it.what] || KONBINI_LINES.shelf;
      const line = Math.floor(Math.random() * lines.length);
      ui.toast(lines[line]);
      town.onInteract(it, { line });
      audio.sfx(it.what === 'register' || it.what === 'drink' || it.what === 'onigiri' || it.what === 'sweets' ? 'register' : it.what === 'magazine' ? 'page' : 'ui');
      if (it.what === 'drink') {
        state.drinks++;
        state.today.drinks++;
      }
      break;
    }
    case 'cafe':
      ui.toast('桜ラテを注文した。ほんのり桜の香りがする。');
      audio.sfx('register');
      town.onInteract(it);
      break;
    case 'book':
      ui.toast(tf('book', { b: pick(BOOKS) }));
      audio.sfx('page');
      break;
    case 'library':
      ui.toast('「返却は2週間後です」——本を一冊借りた。');
      audio.sfx('beep');
      town.onInteract(it);
      break;
    case 'mallshop':
      ui.toast(tf('mallShop', { s: it.shop, sub: it.sub }));
      break;
    case 'crepe':
      ui.toast('いちごクリームのクレープを買った。');
      audio.sfx('register');
      town.onInteract(it);
      break;
    case 'gacha':
      audio.sfx('gacha');
      setTimeout(() => ui.toast(tf('gacha', { g: pick(GACHA) })), 800);
      break;
    case 'train':
    case 'alight':
    case 'nap':
      travel.use(it);
      break;
    case 'lift': {
      if (travel.busy) break;
      player.enabled = false;
      audio.sfx('chime');
      travel.fade(1, 0.4, () => {
        travel.put(it.to.x, it.to.y, it.to.z + placeDZ(player.pos.z), it.to.yaw);
        player.enabled = true;
        travel.fade(0, 0.6);
      });
      break;
    }
    case 'city':
      cityThing(it);
      break;
    case 'ticket':
      audio.sfx('ticket');
      ui.toast(placeOf(player.pos.z) === 'city' ? '花見台 → 桜ヶ浜中央、170円のきっぷを買った。' : '桜ヶ浜中央 → 花見台、170円のきっぷを買った。1番線から乗れる。');
      town.onInteract(it);
      break;
    case 'resident':
      it.resident.talk();
      break;
    case 'gate':
      audio.sfx('beep');
      ui.toast('ICカードをタッチ。ピッ。');
      break;
    case 'bike':
      toggleBike();
      break;
    case 'boat':
      boardBoat();
      break;
    case 'home':
      if (player.view !== 'third') toggleView('third');
      home?.use(it);
      break;
    default:
      break;
  }
  updateCounts();
}

// things to do in 花見台
const PRIZES = ['ねこのぬいぐるみ', 'ひよこのクッション', 'くまのキーホルダー', 'いるかのぬいぐるみ', 'さくら色のうさぎ', '電車のプラレプリカ', 'おばけのマスコット'];
const EATS = {
  ramen: ['龍月の醤油らーめん。湯気の向こうで、チャーシューがとろける。', '味玉をのせてもらった。スープまで飲みほした。'],
  oden: ['大根と玉子、それからはんぺん。だしがしみて、ほっとする味。', '「餅巾着、おまけだよ」——一つ多くもらった。'],
  kushi: ['揚げたての串カツ。ソースの二度漬けは禁止。', 'れんこんとうずら。さくっと軽い音がした。'],
};
const SCOPE = ['ずっと南に、海が光っている。桜ヶ浜はあのあたり。', 'スクランブル交差点の人の波が、豆つぶみたいに見える。', '花見台タワーの展望台で、誰かが手を振っている……気がする。'];
let cranes = 0;
function cityThing(it) {
  switch (it.what) {
    case 'crane': {
      audio.sfx('gacha');
      cranes++;
      // (it gives in on the fourth go at the latest)
      const win = Math.random() < 0.3 || cranes >= 4;
      setTimeout(() => {
        if (win) {
          cranes = 0;
          state.prizes = (state.prizes ?? 0) + 1;
          audio.sfx('lapDone');
          ui.toast(tf('crane', { g: pick(PRIZES) }), 3.4);
        } else ui.toast(pick(['ああっ、おしい。アームからすべり落ちた。', '持ち上がった……と思ったのに。', 'あと少し。穴のふちで止まった。']));
      }, 1500);
      break;
    }
    case 'arcade':
      audio.sfx('lapStart');
      setTimeout(() => {
        audio.sfx('lapCp');
        ui.toast(tf('rhythm', { n: 60 + Math.floor(Math.random() * 41) }), 3);
      }, 1200);
      break;
    case 'purikura':
      audio.sfx('chime');
      setTimeout(() => ui.sparkle(), 700);
      setTimeout(() => ui.toast('はい、チーズ！　きらきらのプリクラができた。', 3), 900);
      break;
    case 'ramen':
    case 'oden':
    case 'kushi':
      player.sit(it.sit);
      audio.sfx('sit');
      setTimeout(() => {
        audio.sfx('register');
        ui.toast(pick(EATS[it.what]), 4);
      }, 900);
      break;
    case 'bar':
      ui.toast(pick(['のれんの向こうから、笑い声と焼ける匂い。まだ少し早いかな。', '「いらっしゃい」——大人の店だ。いつか来よう。', '黒板に「本日のおすすめ 春キャベツ」。']), 3);
      break;
    case 'scope':
      audio.sfx('page');
      ui.toast(pick(SCOPE), 4);
      break;
    case 'hana':
      ui.toast('ハナ像。昔、駅で毎日だれかを待っていた猫だという。待ち合わせはいつもここ。', 4.2);
      break;
    case 'bridge':
      ui.toast('信号が変わると、四方から人が流れだす。', 3);
      break;
    case 'koban':
      ui.toast(pick(['「海へ帰るなら、地下鉄の2番線ですよ」', '「百貨店の屋上は、夕方がきれいです」', '「横丁は北西の路地。入口に赤い門があります」']), 3.4);
      break;
    default:
      break;
  }
}

// ---------------------------------------------------------------------------
// the bicycle
// ---------------------------------------------------------------------------
let bikeTips = 0;
function toggleBike() {
  if (state.mode !== 'play' || boat.on || home?.busy) return;
  if (bike.on) {
    bike.dismount();
    return;
  }
  if (travel.place !== 'town' || travel.busy) {
    ui.toast(travel.place === 'ride' ? '車内では自転車に乗れない。' : '自転車は桜ヶ浜に置いてきた。', 2.4);
    return;
  }
  if (player.sitting) player.stand();
  // facing the way she faces (third person) or you look (first person)
  const h = player.view === 'third' && avatar ? avatar.heading : player.yaw + Math.PI;
  const r = bike.mount(player, h);
  if (r !== 'ok') {
    ui.toast(r === 'here' ? 'ここでは自転車に乗れない。' : '自転車に乗れない。', 2.4);
    return;
  }
  state.today.rode = true;
  if (bikeTips < 2) {
    bikeTips++;
    const tip = usingPad()
      ? '左スティックでこぐ・ブレーキ・ハンドル、RT で立ちこぎ、LB / RB でギア、X でベル、B で降りる'
      : isTouch
        ? 'スティックでこぐ・ハンドル、ベルとギアのボタン、もう一度「自転車」で降りる'
        : 'W でこぐ・S でブレーキ・A / D でハンドル、Shift で立ちこぎ、Q / E でギア、Space でベル、B で降りる';
    setTimeout(() => ui.toast(tip, 5.5), 600);
  }
}
function shiftGear(d, abs = null) {
  if (!bike.riding) return;
  const ok = abs !== null ? bike.setGear(abs) : bike.shift(d);
  if (!ok) return;
  try {
    localStorage.setItem('sakura-bike-gear', String(bike.gear));
  } catch {
    /* storage unavailable */
  }
}
// bumping into a doorway or a flight of steps: a hint, now and then
let blockedToast = 0;
bike.onBlocked = (why) => {
  if (performance.now() - blockedToast < 6000) return;
  blockedToast = performance.now();
  if (why === 'door') ui.toast('自転車のままでは入れない。（B で降りる）', 2.6);
  else if (why === 'step') ui.toast('段差が高くて自転車では進めない。', 2.4);
  pad.rumble(0.25, 0.2, 120);
};
// ---------------------------------------------------------------------------
// the boat
// ---------------------------------------------------------------------------
let boatTips = 0;
function boardBoat() {
  if (player.sitting) player.stand();
  const r = boat.board(player);
  if (r === 'far') ui.toast('ボートに近づいて。', 2);
  if (r !== 'ok') return;
  state.today.sailed = true;
  if (boatTips < 2) {
    boatTips++;
    const tip = usingPad()
      ? '左スティックで前進・後進・かじ、RT で全速、桟橋の近くで A を押すと着ける'
      : isTouch
        ? 'スティックで前進・後進・かじ、「全速」で速く、桟橋の近くで「着ける」'
        : 'W で前進・S で後進・A / D でかじ、Shift で全速、桟橋の近くで E を押すと着ける';
    setTimeout(() => ui.toast(tip, 6), 1200);
  }
}
function leaveBoat() {
  const r = boat.leave();
  if (r === 'fast') ui.toast('速すぎる。速度を落としてから着けよう。', 2.4);
  else if (r === 'nowhere') ui.toast('ここには着けられない。桟橋や船着き場に寄せよう。', 2.6);
}
let boatToast = 0;
boat.onBlocked = (why) => {
  pad.rumble(why === 'edge' ? 0.12 : 0.3, why === 'edge' ? 0.12 : 0.25, 140);
  if (performance.now() - boatToast < 6000) return;
  boatToast = performance.now();
  if (why === 'edge') ui.toast('ここから先は外洋。これ以上は沖に出られない。', 3);
  else if (why === 'shore') ui.toast('浅瀬だ。これ以上は進めない。', 2.4);
};
boat.onLeave = (b) => {
  // stepping out where she tied up
  if (b?.name) ui.toast(tf('boatMoored', { p: b.name }), 2.4);
};

// people slowed for (passers-by and Mei), and those who hear the bell
const bikeAgents = [];
bike.agents = () => {
  bikeAgents.length = 0;
  for (const p of passersby?.list ?? []) bikeAgents.push(p);
  for (const r of residents?.list ?? []) bikeAgents.push(r);
  return bikeAgents;
};
bike.onRing = (x, z, h) => passersby?.bell?.(x, z, h);

// ---------------------------------------------------------------------------
// modes
// ---------------------------------------------------------------------------
const volumes = { amb: 0.7, music: 0.45, voice: 0.8 };
let minimapOn = true;
try {
  minimapOn = localStorage.getItem('sakura-minimap') !== '0';
} catch {
  /* storage unavailable */
}
ui.setMinimap(minimapOn);
// view: third person (default) or first person
let viewMode = 'third';
try {
  if (localStorage.getItem('sakura-view') === 'first') viewMode = 'first';
} catch {
  /* storage unavailable */
}
player.setView(viewMode);
ui.setView(viewMode);
function toggleView(v = player.view === 'third' ? 'first' : 'third') {
  // (busy at home she is seen doing it)
  if (home?.busy && v === 'first') return;
  player.setView(v);
  ui.setView(v);
  try {
    localStorage.setItem('sakura-view', v);
  } catch {
    /* storage unavailable */
  }
}
function toggleMinimap(v = !minimapOn) {
  minimapOn = v;
  ui.setMinimap(v);
  try {
    localStorage.setItem('sakura-minimap', v ? '1' : '0');
  } catch {
    /* storage unavailable */
  }
}

function menuState() {
  return {
    date: theDate(),
    hour: tod.hour,
    flowing: tod.flowing,
    quality,
    visited: state.visited.size,
    placesMax,
    cats: state.cats.size,
    catsMax: catSys.cats.length,
    shells: state.shells,
    shellsMax: shells.length,
    drinks: state.drinks,
    luck: state.luck,
    trains: state.trains,
    lapBest: lap.best ? lapTime(lap.best) : null,
    awake: body.awake,
    nights: body.nights,
    raining: weather.raining,
    weatherAuto: weather.auto,
  };
}

function lockPointer() {
  if (!isTouch && !usingPad()) player.requestLock();
}
function releasePointer() {
  if (document.pointerLockElement) document.exitPointerLock();
}

function startPlay() {
  if (state.mode !== 'title') return;
  if (kept) {
    state.today = keptToday(kept.today);
  } else {
    body.reset();
    state.today = newDay();
  }
  audio.start();
  audio.setVolumes(volumes.amb, volumes.music);
  voice.setVolume(volumes.voice);
  ui.enterGame();
  state.mode = 'play';
  player.enabled = true;
  player.applyCamera();
  lockPointer();
  const a = areaAt(player.pos.x, player.pos.z);
  if (a) {
    state.lastArea = a.name;
    state.visited.add(a.name);
    seeToday(a.name);
    ui.showArea(a);
  }
  const hint = usingPad()
    ? '左スティックで歩く・右スティックで見回す。A でしらべる'
    : isTouch
      ? '左下のスティックで歩く・右側をなぞって見回す'
      : 'マウスで見回し、WASDで歩く。E でしらべる';
  setTimeout(() => ui.toast(hint), 1400);
  updateCounts();
  town.onStart();
}

let menuAt = -1e9;
function openMenu() {
  if (state.mode !== 'play' || ui.sleeping) return;
  state.mode = 'menu';
  menuAt = performance.now();
  player.enabled = false;
  releasePointer();
  ui.openMenu(menuState());
  if (usingPad()) focusEl(document.getElementById('resume'));
}
function backToPlay() {
  ui.closeMenu();
  ui.closeMap();
  ui.closeOmikuji();
  // (the wardrobe and the diary tell her routine they were shut)
  ui.closeWardrobe();
  ui.closeDiary();
  state.mode = 'play';
  player.enabled = true;
  lockPointer();
}
// where she is for the maps: out on the water (or over on the island) the sea chart; the boat
// where it is tied up
function mapView() {
  const x = player.pos.x, z = player.pos.z;
  const place = placeOf(z);
  if (place !== 'town') return { x, z, yaw: player.yaw, place, k: world.ride.k, north: world.ride.north };
  const away = x < BOUNDS.x0 || x > BOUNDS.x1 || z < BOUNDS.z0 || z > BOUNDS.z1;
  return { x, z, yaw: player.yaw, sea: boat.on || away, boat: boat.on ? null : { x: boat.x, z: boat.z } };
}
function openMap() {
  if ((state.mode !== 'play' && state.mode !== 'menu') || ui.sleeping || home?.busy) return;
  state.mode = 'map';
  player.enabled = false;
  releasePointer();
  ui.closeMenu();
  ui.openMap(mapView(), world.landmarks);
}
let fortuneT = null;
function openOmikuji(f) {
  ui.closeMenu();
  ui.closeMap();
  state.mode = 'omikuji';
  player.enabled = false;
  releasePointer();
  ui.openOmikuji(f[0], f[1]);
  if (usingPad()) focusEl(document.getElementById('close-omikuji'));
}

// her house's screens (systems/home.js): the wardrobe and the diary open over what she is
// doing, like the map; the night going by while she sleeps
function homeUI() {
  const open = (mode) => {
    state.mode = mode;
    player.enabled = false;
    releasePointer();
  };
  const back = () => {
    if (state.mode !== 'wardrobe' && state.mode !== 'diary') return;
    state.mode = 'play';
    player.enabled = true;
    lockPointer();
  };
  return {
    sleep: (s, hooks) => ui.sleep(s, hooks),
    sparkle: () => ui.sparkle(),
    chooseOutfit: (current, cb) => {
      open('wardrobe');
      const first = ui.openWardrobe(OUTFITS, current, (i) => {
        back();
        cb(i);
      });
      if (usingPad()) focusEl(first);
    },
    openDiary: (page, cb) => {
      open('diary');
      ui.openDiary(page, () => {
        back();
        cb?.();
      });
      if (usingPad()) focusEl(document.getElementById('close-diary'));
    },
    closeDiary: () => ui.closeDiary(),
  };
}

// her diary: the date (systems/calendar.js) and her day so far
function diaryPage() {
  const T = state.today, zh = getLang() === 'zh';
  // (past midnight it is still the same day for her until four)
  const { m, d, w } = dateOf(tod.abs, 4);
  const h = tod.hour;
  const lines = [tf(weather.raining ? 'diaryRain' : h >= 4 && h < 10 ? 'diaryMorning' : h >= 10 && h < 16.5 ? 'diaryDay' : h >= 16.5 && h < 19 ? 'diaryEvening' : 'diaryNight')];
  const said = [];
  const places = T.places.map((p) => tr(p));
  if (!places.length) said.push(tf('diaryHome'));
  else said.push(tf(places.length > 3 ? 'diaryPlacesMore' : 'diaryPlaces', { p: places.slice(0, 3).join('、') }));
  const cat = tr([...T.cats][0] ?? '');
  if (T.cats.size) said.push(T.cats.size > 1 ? tf('diaryCats', { n: T.cats.size, c: cat }) : tf('diaryCat', { c: cat }));
  if (T.shells) said.push(tf('diaryShells', { n: T.shells }));
  if (T.drinks > 2) said.push(tf('diaryDrinks', { n: T.drinks }));
  else if (T.drink) said.push(tf('diaryDrink', { d: tr(T.drink) }));
  if (T.luck) said.push(tf('diaryLuck', { l: tr(T.luck) }));
  if (T.sailed) said.push(tf('diarySail'));
  if (T.lap) said.push(tf('diaryLap', { t: T.lap }));
  else if (T.rode) said.push(tf('diaryBike'));
  if (T.trains) said.push(tf('diaryTrains', { n: T.trains }));
  if (T.rained && !weather.raining) said.push(tf('diaryRained'));
  lines.push(...said.slice(0, 6));
  if (body.tired) lines.push(tf('diaryTired'));
  else if (body.awake > 14) lines.push(tf('diarySleepy'));
  lines.push(tf('diaryEnd'));
  return { date: zh ? `${m}月${d}日　星期${weekdayName(w, 'zh')}` : `${m}月${d}日（${weekdayName(w)}）`, lines };
}

// the map's 「家に帰る」: at her gate, looking at the house (on foot: not from the boat or
// the bicycle)
function goHome() {
  if (state.mode !== 'map') return;
  if (boat.on || bike.on) {
    ui.toast(boat.on ? 'ボートを桟橋に着けてから帰ろう。' : '自転車を降りてから帰ろう。', 2.6);
    return;
  }
  if (travel.riding || travel.busy) {
    ui.toast('電車を降りてから帰ろう。', 2.6);
    return;
  }
  backToPlay();
  if (player.sitting) player.stand();
  lap.running = false;
  player.place(HOME.arrive.x, HOME.arrive.z, HOME.arrive.yaw, -0.06);
  if (avatar) {
    avatar.heading = HOME.arrive.yaw + Math.PI;
    avatar.fresh = true; // (hair and skirt at rest where she stands)
  }
  ui.toast('家の前に帰ってきた。', 2.4);
}

function cycleTime(dir) {
  if (ui.sleeping) return;
  let i = 0, best = 99;
  PRESETS.forEach((p, k) => {
    const d = Math.abs(p.hour - tod.hour);
    if (d < best) {
      best = d;
      i = k;
    }
  });
  const next = PRESETS[(i + dir + PRESETS.length) % PRESETS.length];
  tod.setHour(next.hour);
  ui.toast(tf('timeTo', { t: next.label }), 1.6);
}

// controller
function modalRoot() {
  for (const id of ['omikuji', 'wardrobe', 'diary', 'map', 'menu']) {
    const el = document.getElementById(id);
    if (!el.hidden) return el;
  }
  return document.body;
}
pad.on('connect', () => {
  document.getElementById('app').classList.add('has-pad');
  ui.toast('コントローラーを接続しました', 2.4);
});
pad.on('disconnect', () => document.getElementById('app').classList.remove('has-pad'));
pad.on('active', () => ui.setInputMode('pad'));
pad.on('start', startPlay);
pad.on('interact', interact);
pad.on('back', () => {
  if (home?.busy) home.interact();
  else if (boat.on) leaveBoat();
  else if (bike.on) bike.dismount();
  else if (player.sitting) player.stand();
});
pad.on('jump', () => (bike.on ? bike.ring() : player.jump()));
pad.on('bike', toggleBike);
pad.on('map', openMap);
pad.on('minimap', () => toggleMinimap());
pad.on('view', () => toggleView());
pad.on('menu', openMenu);
pad.on('time', (d) => (bike.riding ? shiftGear(d) : cycleTime(d)));
pad.on('rain', () => !ui.sleeping && weather.toggle());
pad.on('confirm', () => activateFocused(modalRoot()));
pad.on('close', backToPlay);
pad.on('nav', (dx, dy) => moveFocus(modalRoot(), dx, dy));

ui.on('start', startPlay);
ui.on('resume', backToPlay);
ui.on('menu', () => (state.mode === 'menu' ? backToPlay() : openMenu()));
ui.on('map', openMap);
ui.on('closeMap', backToPlay);
ui.on('goHome', goHome);
ui.on('closeOmikuji', backToPlay);
ui.on('time', (h) => {
  tod.setHour(h);
  ui.syncMenu(menuState());
});
ui.on('flow', (v) => (tod.flowing = v));
// the menu's 「4月10日からはじめる」: back to the first morning (she is up since seven)
ui.on('newDays', () => {
  if (ui.sleeping) return;
  tod.setHour(10.4);
  body.reset();
  state.today = newDay();
  const a = areaAt(player.pos.x, player.pos.z);
  if (a) seeToday(a.name);
  saveDays();
  ui.syncMenu(menuState());
});
ui.on('weather', (w) => {
  weather.set(w === 'rain', 'manual');
  ui.syncMenu(menuState());
});
ui.on('weatherAuto', (v) => weather.setAuto(v));
// the rain starting and stopping (by itself or called for), the rainbow after
weather.onChange = (raining, why) => {
  if (why === 'skip') return;
  if (raining) state.today.rained = true;
  if (state.mode === 'play') ui.toast(tr(raining ? (weather.kind === 'drizzle' ? '小雨が降りだした' : weather.kind === 'heavy' ? '雨が強くなってきた' : '雨が降りだした') : '雨があがった'), 2.6);
  if (state.mode === 'menu') ui.syncMenu(menuState());
};
let rainbowSeen = false;
weather.onThunder = (k) => audio.thunder(k);
ui.on('volume', (k, v) => {
  volumes[k] = v;
  if (k === 'voice') voice.setVolume(v);
  else audio.setVolumes(volumes.amb, volumes.music);
});
ui.on('subtitles', (v) => {
  voice.subtitles = v;
  if (!v) ui.hideSubtitle();
});
ui.on('minimap', (v) => toggleMinimap(v));
ui.on('view', (third) => toggleView(third ? 'third' : 'first'));
ui.on('outfit', (i) => wearOutfit(i));
function wearOutfit(i) {
  const was = outfit;
  outfit = i;
  ui.setOutfit(i);
  return avatar
    ?.setOutfit(i)
    .then(() => {
      bike.setRider(avatar.ch);
      try {
        localStorage.setItem('sakura-outfit', String(i));
      } catch {
        /* storage unavailable */
      }
    })
    .catch((e) => {
      // (not loaded: still in what she had on; picking it again tries again)
      console.warn('outfit not loaded:', e);
      if (outfit === i) {
        outfit = was;
        ui.setOutfit(was);
      }
      ui.toast(tr('服を読み込めなかった。もう一度選ぶと読み込み直します'), 3);
    });
}
ui.on('sens', (v) => (player.sensitivity = v));
ui.on('outlines', (v) => (pipe.outlines = v));
ui.on('quality', (q) => {
  applyQuality(q);
  ui.syncMenu(menuState());
});
ui.on('stick', (x, y) => player.setTouchMove(x, y));
ui.on('look', (dx, dy) => {
  if (state.mode === 'play') player.addLook(dx, dy);
});
ui.on('interact', interact);
ui.on('jump', () => (bike.on ? bike.ring() : player.jump()));
ui.on('bike', toggleBike);
ui.on('gear', () => shiftGear(0, (bike.gear + 1) % 3));
ui.on('bikeColor', (i) => {
  bike.setColor(i);
  ui.setBikeColor(i);
  try {
    localStorage.setItem('sakura-bike-color', String(i));
  } catch {
    /* storage unavailable */
  }
});
ui.setBikeColor(bike.colorIndex);
ui.on('runToggle', (v) => (player.run = v));

canvas.addEventListener('click', () => {
  if (state.mode === 'play' && !player.pointerLocked) lockPointer();
});

addEventListener('keydown', (e) => {
  ui.setInputMode('kb');
  // a key held down repeats: each of these is one press (walking is read from the keys held)
  if (e.repeat) {
    if (state.mode === 'play' && e.code === 'Space') e.preventDefault();
    return;
  }
  if (state.mode === 'title' && (e.code === 'Enter' || e.code === 'Space')) {
    e.preventDefault();
    startPlay();
    return;
  }
  // asleep: nothing until she wakes
  if (ui.sleeping) {
    if (e.code === 'Space') e.preventDefault();
    return;
  }
  if (e.code === 'Escape') {
    // (held down it repeats; and the press that just released the lock and opened the menu
    // is not a second one)
    if (e.repeat) return;
    if (state.mode === 'map' || state.mode === 'omikuji' || state.mode === 'menu' || state.mode === 'wardrobe' || state.mode === 'diary') {
      if (performance.now() - menuAt > 400) backToPlay();
    }
    // in fullscreen Chrome hands Esc to the page with the pointer still locked (Keyboard Lock)
    else if (state.mode === 'play' && (!player.pointerLocked || isFullscreen())) openMenu();
    return;
  }
  if (state.mode === 'map' && e.code === 'KeyM') {
    backToPlay();
    return;
  }
  if (state.mode === 'menu' && e.code === 'KeyM') {
    openMap();
    return;
  }
  if (state.mode !== 'play') return;
  if (e.code === 'KeyB' && !boat.on) toggleBike();
  if (bike.on) {
    // on the bicycle: Q / E (or 1 2 3) change gear, Space rings the bell
    if (e.code === 'KeyQ') shiftGear(-1);
    if (e.code === 'KeyE') shiftGear(1);
    if (e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3') shiftGear(0, +e.code.slice(5) - 1);
    if (e.code === 'Space' && !e.repeat) bike.ring();
  } else if (e.code === 'KeyE' || e.code === 'Enter') interact();
  if (e.code === 'KeyM') openMap();
  if (e.code === 'KeyN') toggleMinimap();
  if (e.code === 'KeyV') toggleView();
  if (e.code === 'KeyT') cycleTime(1);
  if (e.code === 'KeyR' && !e.repeat) weather.toggle();
  if (e.code === 'KeyH') document.getElementById('hud').classList.toggle('photo');
});

// Esc (or the browser) released pointer lock while walking: show the menu
let hadLock = false;
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement) hadLock = true;
  else if (hadLock && state.mode === 'play' && !relockAfterSwitch()) openMenu();
});

function onResize() {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  applyQuality(quality);
  world.wireMaterial?.resolution.set(innerWidth, innerHeight);
}
addEventListener('resize', onResize);
world.wireMaterial?.resolution.set(innerWidth, innerHeight);

player.onStep = (surface, running) => audio.step(surface, running);
player.onLand = (v) => {
  audio.step('hard', true);
  if (v > 7) pad.rumble(0.2, 0.25, 110);
};

// ---------------------------------------------------------------------------
// title attract camera: a slow glide down Sakura-zaka toward the sea
// ---------------------------------------------------------------------------
function attract(t) {
  const u = (t * 0.011) % 1;
  const z = -72 + u * 96;
  const x = 30.4 + Math.sin(t * 0.05) * 1.0;
  const g = world.colliders.groundAt(x, z);
  camera.position.set(x, g + 1.9 + Math.sin(t * 0.1) * 0.25, z);
  camera.rotation.set(-0.015 + Math.sin(t * 0.07) * 0.02, Math.PI + Math.sin(t * 0.04) * 0.1, 0, 'YXZ');
}

// ---------------------------------------------------------------------------
// main loop
// ---------------------------------------------------------------------------
let lastNow = performance.now();
let areaCheck = 0;
let gust = 0, gustT = 4;
let frames = 0;
let lastTrainState = 'wait';
let rumbleT = 0;
const walkers = []; // feet positions of everyone the train must not run into
let prevHour = tod.hour;
const WHITE = new THREE.Color(1, 1, 1);
let umbrellas = false;
const covered = (x, y, z) => travel.covered(x, y, z);
const fwd = new THREE.Vector3();
// the scramble's crossing sounds
const CITY_WALKS = [[252, -7, 1], [252, 15, 1], [241, 4, 0], [263, 4, 0]].map(([x, z, axis]) => ({ x, z: z + CITY_DZ, axis }));
const headPos = new THREE.Vector3(), focusAt = new THREE.Vector3();
// where the protagonist looks: what she is about to use (a person's face, a thing at chest height)
function focusPoint(it) {
  if (!it || state.mode !== 'play') return null;
  if (it.kind === 'resident') return it.resident.ch.node('head').getWorldPosition(focusAt);
  const y = it.y ?? (it.sit ? it.sit.y - 0.45 : world.colliders.groundAt(it.x, it.z, player.pos.y + 0.3));
  return focusAt.set(it.x, y + 1.0, it.z);
}
window.__info = { buildMs };

function frame() {
  const now = performance.now();
  const dt = Math.min((now - lastNow) / 1000, 0.1);
  lastNow = now;
  simulate(dt);
  travel.sync(camera.position.z);

  // render
  pipe.setIndoor(cameraIndoors(), dt);
  pipe.updateFlare(camera, G.uSunDir.value, (1 - G.uNight.value) * G.uSunDisk.value, tod.leak * G.uSunDisk.value, tod.rays * G.uSunDisk.value);
  renderer.info.reset();
  seaRefl.render(renderer, scene, camera, G.uTide.value, nearSea());
  pipe.render(scene, camera, { exposure: tod.exposure, bloom: tod.bloom });
  frames++;
  if (frames === 3) {
    window.__info.calls = renderer.info.render.calls;
    window.__info.tris = renderer.info.render.triangles;
    window.__ready = true;
    if (params.has('still')) return;
  }
  requestAnimationFrame(frame);
}

// the sea's mirror is drawn when the camera is out over the beach or the sea (and not high
// above it: from up there the town would be wanted in it too)
function nearSea() {
  const c = camera.position;
  return c.z > 58 && c.y < 160 && !cameraIndoors() && travel.place === 'town';
}

// one step of the town, the walk and the sounds (everything but drawing the frame)
function simulate(dt) {
  const t = (G.uTime.value += dt);

  const h0 = tod.hour;
  if (state.mode === 'title') {
    tod.update(dt * 0.25);
    if (!debug) attract(t);
  } else if (state.mode !== 'loading') {
    if (state.mode === 'play') tod.update(dt);
    player.update(state.mode === 'play' ? dt : 0);
  }
  // the weather goes by the town's clock (a jump to another time of day does not count);
  // behind the menu the clock stops, but rain called for there still comes (or goes)
  if (state.mode !== 'loading') {
    let dh = tod.hour - h0;
    if (dh < -23) dh += 24;
    weather.update(dt, dh > 0 && dh < 0.5 ? dh : 0, tod);
    if (state.mode !== 'play' && state.mode !== 'title') tod.update(0);
  }

  // controller
  pad.poll(dt, state.mode);
  const padOn = state.mode === 'play';
  player.padMove.set(padOn ? pad.move.x : 0, padOn ? pad.move.y : 0);
  player.padLook.set(padOn ? pad.look.x : 0, padOn ? pad.look.y : 0);
  player.padRun = padOn && pad.run;
  player.padBrake = padOn ? pad.brake : 0;
  // the bicycle (its wheels, cranks and bars set before she is posed on it)
  bike.update(state.mode === 'play' ? dt : 0, player);
  boat.update(state.mode === 'play' ? dt : 0, player);
  // a touch wider view the faster she rides (or sails)
  const fov = 62 + Math.max(0, Math.abs(bike.riding ? bike.v : 0) - 2) * 0.9 + Math.max(0, Math.abs(boat.sailing ? boat.v : 0) - 1.5) * 0.7;
  if (Math.abs(camera.fov - fov) > 0.01) {
    camera.fov += (fov - camera.fov) * Math.min(1, dt * 2);
    camera.updateProjectionMatrix();
  }

  // town life
  const train = world.train;
  // the train looks out for everyone on the track, also while a menu is open over the walk
  const walking = state.mode !== 'title' && state.mode !== 'loading';
  walkers.length = 0;
  if (walking) walkers.push(player.pos);
  residents?.positions(walkers);
  train.update(dt, walkers);
  if (lastTrainState === 'depart' && train.state === 'wait') {
    state.trains++;
    state.today.trains++;
  }
  lastTrainState = train.state;
  updateCrossings(world.crossings, train, dt, t, walking ? player.pos : null, walkers);
  if (padOn && train.v > 2 && Math.abs(player.pos.z - 56) < 12) {
    const [a, b] = train.span();
    const dx = Math.max(a - player.pos.x, 0, player.pos.x - b);
    rumbleT -= dt;
    if (dx < 10 && rumbleT <= 0) {
      pad.rumble(0.22, 0.08, 160);
      rumbleT = 0.3;
    }
  }
  const inCity = travel.place === 'city';
  world.onPlatform = travel.place === 'town' && player.pos.y < 0 && walking; // (a train is never far off then)
  for (const u of world.updaters) u(t, dt);
  if (inCity) world.city.update(t, dt, player.pos, walking);
  travel.update(state.mode === 'play' ? dt : 0, t);
  world.grass?.update(camera);
  world.cullInteriors?.(camera.position);
  // (she is still there behind a menu or the map: doors stay open for her, cars wait)
  const here = walking ? player.pos : null;
  world.autoDoors?.update(dt, here, audio);
  catSys.update(t, dt, player.pos);
  traffic.update(dt, here);
  // the protagonist: shown in third person unless the camera is pulled in against her
  // (she stays on screen behind menus, the map and the fortune slip)
  const tpOn = !!avatar && state.mode !== 'title' && state.mode !== 'loading' && player.view === 'third';
  const tpShown = tpOn && player.boomNow > 0.42;
  // umbrellas go up once the rain is really falling (and down once it has all but stopped)
  umbrellas = umbrellas ? weather.rain > 0.05 : weather.rain > 0.08;
  if (avatar) {
    avatar.rain = umbrellas;
    avatar.rainNow = weather.rain;
    avatar.shelter ||= covered;
  }
  residents?.setRain?.(umbrellas, covered);
  passersby?.setRain?.(umbrellas, covered);
  // tired after 20 hours up: slower, heavy-eyed, yawning (systems/body.js)
  const tiredK = state.mode === 'title' ? 0 : body.tiredness;
  player.tired = tiredK;
  if (avatar) avatar.tired = tiredK;
  if (body.tired && !state.toldTired && state.mode === 'play') {
    state.toldTired = true;
    ui.toast(tr('なんだか眠くなってきた……家に帰って休もう。'), 4);
  } else if (!body.tired) state.toldTired = false;
  ui.setTired(state.mode === 'title' ? null : { tired: body.tired, awake: body.awake });
  // (the wardrobe and the diary are open on what she is doing: it goes on behind them)
  if (home) home.update(state.mode === 'play' || state.mode === 'wardrobe' || state.mode === 'diary' || home.sleeping ? dt : 0);
  // a new day once she has slept
  if (state.today.nights !== body.nights) state.today = newDay();
  // (the days kept every few seconds, and as the page is left)
  keepT -= dt;
  if (keepT <= 0) {
    keepT = 5;
    saveDays();
  }
  G.uRoomLight.value.copy(home?.roomLight ?? WHITE);
  avatar?.update(dt, { active: tpOn, visible: tpShown, look: focusPoint(focus), still: state.mode !== 'play' });
  const head = tpShown ? avatar.head(headPos) : camera.position;
  residents?.update(dt, state.mode === 'play' ? { pos: player.pos, head, sitting: player.sitting } : null, tod.hour, here);
  // the passers-by keep clear of you and of Mei (you take up room behind a menu or the map too)
  aroundThem.length = 0;
  if (walking) {
    const moving = state.mode === 'play';
    aroundThem.push(bike.on ? { x: player.pos.x, z: player.pos.z, vx: moving ? player.vel.x : 0, vz: moving ? player.vel.z : 0, bike: true } : player.pos);
  }
  bike.obstacles(aroundThem);
  for (const r of residents?.list ?? []) if (!r.home) aroundThem.push(r);
  passersby?.update(dt, state.mode === 'play' ? { pos: player.pos, head } : null, camera, tod.hour, aroundThem);
  birds.userData.update(t);
  anims.update(t, tod.hour);
  if (cityPetals.visible) cityPetals.material.uniforms.uGust.value = petals.material.uniforms.uGust.value;
  clouds.userData.update(camera, t);
  rainfall.userData.update(dt, avatar?.canopy?.() ?? null);
  // (the sea's level rises and falls a little, slowly: the whole surface going up and down by a
  // hand's breadth every few seconds read as the sea jumping)
  G.uTide.value = 0.03 * Math.sin(t * 0.21) + 0.012 * Math.sin(t * 0.57);
  gustT -= dt;
  if (gustT <= 0) {
    gust = Math.random() < 0.35 ? 1 : 0;
    gustT = gust ? 3 + Math.random() * 3 : 6 + Math.random() * 10;
  }
  const gu = petals.material.uniforms.uGust;
  gu.value += (gust - gu.value) * Math.min(1, dt * 0.8);

  if (state.mode === 'play' && state.fortune) {
    openOmikuji(state.fortune);
    state.fortune = null;
  }
  if (state.mode === 'play') {
    focus = bike.on || boat.on || home?.busy ? null : findInteractable();
    const dock = boat.dockTarget();
    ui.setPrompt(home?.busy ? home.prompt() : player.sitting ? '立ち上がる' : boat.on ? (dock ? tf('boatDock', { p: dock.name }) : null) : focus ? focus.label : null);
    ui.setBike(bike.on ? { gear: bike.gear, kmh: Math.abs(bike.v) * 3.6, standing: bike.stand > 0.5 } : null);
    ui.setBoat(boat.on ? { kmh: Math.abs(boat.v) * 3.6, throttle: boat.throttle, full: !!boat.boosting } : null);
    const lev = lap.update(dt, player.pos.x, player.pos.z, bike.on);
    if (lev?.kind === 'start') {
      ui.toast(tf('lapStart'));
      audio.sfx('lapStart');
    } else if (lev?.kind === 'cp') {
      ui.toast(tf('lapCp', { n: lev.n, of: lev.of }), 2);
      audio.sfx('lapCp');
    } else if (lev?.kind === 'lap') {
      ui.toast(tf(lev.isBest ? 'lapBest' : 'lapDone', { t: lapTime(lev.time), b: lapTime(lev.best) }), 6);
      audio.sfx('lapDone');
      state.today.lap = lapTime(lev.time);
    }
    ui.setLap(lap.running ? { t: lapTime(lap.t), n: lap.next, of: lap.cps.length } : null);
    areaCheck -= dt;
    if (areaCheck <= 0) {
      areaCheck = 0.4;
      const a = areaAt(player.pos.x, player.pos.z, player.pos.y);
      const name = a ? a.name : null;
      if (name && name !== state.lastArea) {
        ui.showArea(a);
        state.visited.add(name);
        seeToday(name);
        if (a.under && !state.subwayTold && travel.place === 'town') {
          state.subwayTold = true;
          ui.toast('1番線の電車で、となり駅の花見台へ行ける。にぎやかな街だ。', 4.5);
        }
      }
      state.lastArea = name;
    }
    ui.setCrosshair(player.pointerLocked && player.view === 'first');
    ui.minimap.update(dt, { ...mapView(), bike: travel.place === 'town' && !bike.on && bike.parked ? bike.parked : null });
  } else {
    ui.setPrompt(null);
    ui.setBike(null);
    ui.setBoat(null);
    ui.setLap(null);
  }
  ui.setClock(tod.label, tod.period.label, tod.hour, theDate());
  ui.setRain(weather.raining || weather.rain > 0.05);
  if (weather.rainbow > 0.4 && !rainbowSeen && state.mode === 'play') {
    rainbowSeen = true;
    ui.toast(tr('雨上がりの空に虹がかかった'), 3.2);
  }
  if (weather.rainbow === 0) rainbowSeen = false;
  const lastHour = prevHour;
  prevHour = tod.hour;
  ui.update(dt);

  // audio
  if (audio.started) {
    player.forward(fwd);
    if (state.mode === 'title') fwd.set(0, 0, 1);
    let chime = null, cd = 30;
    for (const s of world.soundSpots) {
      const d = Math.hypot(s.x - camera.position.x, s.z - camera.position.z);
      if (d < cd) {
        cd = d;
        chime = s;
      }
    }
    const cx = camera.position.x, cz = camera.position.z, feet = player.pos.y;
    const place = travel.place, far = place !== 'town', inTrain = place === 'ride';
    const under = state.mode === 'play' && inSubway(cx, feet, cz);
    const inside = state.mode === 'play' && (world.indoorRects || []).some((r) => cx > r.x0 && cx < r.x1 && cz > r.z0 && cz < r.z1 && feet > r.y0 && feet < r.y1);
    const rz = Math.min(Math.max(cz, RIVER.zHead), 100), rx = Math.min(Math.max(cx, RIVER.x - RIVER.inner), RIVER.x + RIVER.inner);
    const river = { x: rx, y: 2, z: rz, d: Math.hypot(cx - rx, cz - rz), weir: WEIRS.some((w) => Math.abs(rz - w.z - 1) < 5) };
    for (const c of world.crosswalkSounds || []) c.walk = walkState(G.uTime.value, c.axis) === 'walk';
    for (const c of CITY_WALKS) c.walk = cityLights(G.uTime.value).ped !== 'stop';
    // aboard, the train heard is the one she is in
    const S = inTrain ? travel.sound : null;
    const heard = far ? { state: inTrain || world.city.life.train.state === 'run' ? 'run' : 'wait', head: inTrain ? S.x : world.city.life.train.head, dir: inTrain ? 1 : world.city.life.train.dir, length: inTrain ? 0 : world.city.life.train.length, v: inTrain ? S.v * 0.45 : world.city.life.train.v * 0.8, events: [] } : train;
    const sub = inTrain ? { trains: [{ state: 'run', x: S.x, y: S.y, z: S.z, v: S.v * (0.3 + 0.35 * S.tunnel) }], events: [] } : far ? world.city.station : world.subway;
    const room = state.mode === 'play' ? (world.indoorRects || []).find((r) => r.name && cx > r.x0 && cx < r.x1 && cz > r.z0 && cz < r.z1 && feet > r.y0 && feet < r.y1)?.name ?? null : null;
    // voices read this frame's train / subway events before the soundscape consumes them
    town.update(dt, {
      play: state.mode === 'play',
      x: cx,
      y: camera.position.y,
      z: cz,
      under,
      room,
      hour: tod.hour,
      dHour: tod.hour - lastHour,
      train: far ? null : train,
      subway: inTrain ? null : sub,
      crosswalks: far ? [] : world.crosswalkSounds,
      far,
    });
    audio.update(dt, {
      x: cx,
      y: camera.position.y,
      z: cz,
      fx: fwd.x,
      fz: fwd.z,
      shoreZ: far ? cz + 900 : shoreZ(cx),
      far,
      city: place === 'city',
      stationZ: -14 + placeDZ(cz),
      trainAt: inTrain ? { y: S.y, z: S.z } : far ? world.city.life.train : null,
      night: G.uNight.value,
      hour: tod.hour,
      inTown: cz < 60 && !far,
      indoor: under || inside ? 1 : 0,
      under,
      river,
      subway: sub,
      crosswalks: far ? (inTrain ? [] : CITY_WALKS) : world.crosswalkSounds,
      crossings: far ? [] : world.crossings,
      train: heard,
      chime,
      station: { x: (STATION.platX0 + STATION.platX1) / 2, z: STATION.platZ0 },
      route: far ? null : routeAmbience(cx, cz),
      rain: {
        amount: weather.rain,
        wet: weather.wet,
        umbrella: avatar?.canopy() && player.view === 'third' ? 1 : 0,
        shelter: weather.rain > 0.01 && covered(cx, camera.position.y + 0.4, cz),
      },
    });
  }
}
// the cycling loop's places as heard from (x, z) (the turbine's hub high on its tower)
function routeAmbience(x, z) {
  const r = ambienceAt(x, z);
  if (r.mill) r.mill.y = groundH(r.mill.x, r.mill.z) + 31;
  return r;
}

// (tests: run the town n steps of dt seconds without drawing)
window.__tick = (dt = 1 / 30, n = 1) => {
  for (let i = 0; i < n; i++) simulate(dt);
};

// the camera in a room or underground: the compositing's sky gradients and sun effects step back
function cameraIndoors() {
  const { x, y, z } = camera.position;
  return isIndoors(x, y, z);
}
// under a roof or underground (characters there are lit by the room)
function inSubway(x, y, z) {
  const lz = z - placeDZ(z);
  return y < groundH(x, z) - 2.5 && x > SUBWAY.x0 - 6 && x < SUBWAY.x1 + 6 && lz > SUBWAY.z0 - 100 && lz < SUBWAY.z1 + 70;
}
function isIndoors(x, y, z) {
  if (inSubway(x, y, z)) return true;
  // (out in the open by day the sun comes into the carriage, and falls on her)
  if (placeOf(z) === 'ride') return world.ride.tunnel > 0.5 || G.uNight.value > 0.5;
  return (world.indoorRects || []).some((r) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1 && y > r.y0 && y < r.y1);
}

// ---------------------------------------------------------------------------
// debug hooks for automated screenshots (?cam=x,y,z,yawDeg,pitchDeg&still)
// ---------------------------------------------------------------------------
function setCam(str) {
  const [x, y, z, yaw, pitch, fy] = str.split(',').map(Number);
  const g = world.colliders.groundAt(x, z, Number.isFinite(fy) ? fy : null);
  camera.position.set(x, y + g, z);
  camera.rotation.set(THREE.MathUtils.degToRad(pitch || 0), THREE.MathUtils.degToRad(yaw || 0), 0, 'YXZ');
}
if (params.get('cam')) setCam(params.get('cam'));
window.__setView = (cam, hour) => {
  document.getElementById('title').hidden = true;
  if (cam) setCam(cam); // null: keep the camera where the game put it
  if (hour !== undefined && !Number.isNaN(hour)) tod.setHour(hour);
  tod.update(0);
  window.__tuneHook?.(); // (comparison shots: overrides applied after the time of day)
  clouds.userData.update(camera, G.uTime.value);
  travel.sync(camera.position.z);
  if (travel.place === 'city') world.city.update(G.uTime.value, 0, null, false);
  world.grass?.update(camera);
  world.cullInteriors?.(camera.position);
  pipe.setIndoor(cameraIndoors(), 0);
  pipe.updateFlare(camera, G.uSunDir.value, (1 - G.uNight.value) * G.uSunDisk.value, tod.leak * G.uSunDisk.value, tod.rays * G.uSunDisk.value);
  renderer.info.reset();
  camera.updateMatrixWorld();
  seaRefl.render(renderer, scene, camera, G.uTide.value, nearSea());
  pipe.render(scene, camera, { exposure: tod.exposure, bloom: tod.bloom });
  pipe.render(scene, camera, { exposure: tod.exposure, bloom: tod.bloom });
  return true;
};
window.__game = { world, player, tod, weather, rainMap, rainfall, state, ui, startPlay, updateCrossings, voice, town, audio, pipe, sun, G, scene, THREE, interact, i18n: { tr, tf, setLang } };
// debug: subway trains standing at the platform with doors open (?subway)
if (params.has('subway') && world.subway) {
  for (const tr of world.subway.trains) {
    tr.state = 'dwell';
    tr.z = -14;
    tr.timer = 15;
    tr.open = 1;
    tr.place();
  }
  world.subway.update(0);
}
// debug: place the train (?train=x[,dir]) for screenshots
if (params.get('train')) {
  const [tx, td] = params.get('train').split(',').map(Number);
  const tr = world.train;
  tr.dir = td || -1;
  tr.state = 'depart';
  tr.v = 0.001;
  tr.head = tx;
  tr.place();
}
frame();
