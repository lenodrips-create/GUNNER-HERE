import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Octree } from 'three/addons/math/Octree.js';
import { Capsule } from 'three/addons/math/Capsule.js';
import { createHUD } from './hud.js';
import { createBots } from './bots.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// ---- Tunables (world units = meters) ----
// maps: picked on the map select screen (window.blixMap)
const MAPS = {
  city: { file: 'models/map.glb', scale: 7.5, paint: true },  // ships at ~1/7.5 scale: cars ~4.5 m, crates ~1 m
  dock: { file: 'models/dock.glb', scale: 1 },                // shipping port (meters); the sea all around is off limits
};
const EYE_HEIGHT = 1.65;      // camera height above feet
const PLAYER_RADIUS = 0.35;
const WALK_SPEED = 25;        // acceleration on ground
const SPRINT_MULT = 1.6;
const JUMP_SPEED = 7;
const GRAVITY = 25;
const SKY_SIZE = 900;         // sky dome radius-ish

// ---- Renderer / scene / camera ----
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping; // keeps colours saturated
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x8fb4d6);

const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.05, 3000);
camera.rotation.order = 'YXZ';
scene.add(camera); // so the gun (child of camera) renders

// ---- Lighting ----
scene.add(new THREE.HemisphereLight(0xffffff, 0xe6e0ff, 1.9)); // bright fill so only shadows stay dark
const sun = new THREE.DirectionalLight(0xfff2dd, 2.2);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0005;
scene.add(sun, sun.target);

// ---- Player physics ----
const worldOctree = new Octree();
const player = new Capsule(new THREE.Vector3(0, PLAYER_RADIUS, 0), new THREE.Vector3(0, EYE_HEIGHT, 0), PLAYER_RADIUS);
const velocity = new THREE.Vector3();
const direction = new THREE.Vector3();
let onFloor = false, wasOnFloor = false;
let health = 100, lastHurt = -99, HUD = null;
const nowS = () => performance.now() / 1000;
let scoreBlue = 0, scorePink = 0, alive = true;
function hurt(n, by) {
  if (!alive) return;
  health -= n; lastHurt = nowS(); HUD && HUD.damage(n);
  if (health > 0) return;
  if (phase === 'live') die(by);
  else { health = 100; resetPlayer(); }
}
let spawn = new THREE.Vector3();
const keys = {};
let ready = false;

function collide() {
  const result = worldOctree.capsuleIntersect(player);
  lastHit = result;
  onFloor = false;
  if (result) {
    onFloor = result.normal.y > 0.5;
    if (!onFloor) velocity.addScaledVector(result.normal, -result.normal.dot(velocity));
    else velocity.y = Math.max(0, velocity.y);
    if (result.depth >= 1e-10) player.translate(result.normal.multiplyScalar(result.depth));
  }
}

function forwardVec() {
  camera.getWorldDirection(direction);
  direction.y = 0;
  return direction.normalize();
}
function sideVec() {
  camera.getWorldDirection(direction);
  direction.y = 0;
  direction.normalize();
  return direction.cross(camera.up);
}

// stairs: a step up to 0.55 m just ahead of where we're walking -> lift onto it (stair snap)
const STEP_UP = 0.55, stepV = new THREE.Vector3(), stepN = new THREE.Vector3();
let lastHit = null, padFlight = 0, padCool = 0, lastPad = -99, padAir = false;
function stepSnap(dir) {
  const feet = player.start.y - PLAYER_RADIUS, ax = player.start.x + dir.x * (PLAYER_RADIUS + 0.25), az = player.start.z + dir.z * (PLAYER_RADIUS + 0.25);
  const h = octHit(new THREE.Vector3(ax, feet + STEP_UP + 0.05, az), DOWNV); if (!h) return false;
  const rise = h.point.y - feet; if (rise < 0.03 || rise > STEP_UP + 0.01 || h.triangle.getNormal(stepN).y < 0.7) return false;
  player.translate(stepV.set(0, rise + 0.02, 0));
  if (worldOctree.capsuleIntersect(player)) { player.translate(stepV.set(0, -rise - 0.02, 0)); return false; }
  return true;
}
const overWater = () => { const f = player.start.y - PLAYER_RADIUS, h = octHit(new THREE.Vector3(player.start.x, f + 0.6, player.start.z), DOWNV); return !h || h.point.y < Math.max(waterY + 0.4, dockG - 1.2); }; // off the road
function updatePlayer(dt) {
  padFlight = Math.max(0, padFlight - dt); padCool = Math.max(0, padCool - dt);
  if (bots && bots.pads.length && onFloor && !padCool && alive) for (const pd of bots.pads) { // launch pads
    if (Math.hypot(pd.p.x - player.start.x, pd.p.z - player.start.z) < 1.0 && Math.abs(player.start.y - PLAYER_RADIUS - pd.p.y) < 0.6) {
      velocity.copy(pd.v); padFlight = pd.T + 0.1; padCool = pd.T + 1.2; lastPad = nowS(); padAir = true; onFloor = false; player.translate(stepV.set(0, 0.06, 0));
      window.blixSfx && window.blixSfx.play('grapple', { offset: 0, duration: 0.45, gain: 0.8 }); break; }
  }
  if (padFlight > 0 && !grapple.pulling) { velocity.y -= GRAVITY * dt; } // pad flight: pure arc, lands where it was aimed
  else if (grapple.pulling) {
    const d = grapple.anchor.clone().sub(player.end), dist = d.length();
    velocity.lerp(d.multiplyScalar(Math.min(GRAPPLE_PULL, dist * 5 + 6) / Math.max(dist, 1e-3)), 1 - Math.exp(-7 * dt));
  } else {
    let damping = Math.exp(-4 * dt) - 1;
    if (!onFloor) { velocity.y -= GRAVITY * dt; damping *= 0.1; }
    velocity.addScaledVector(velocity, damping);
  }
  const move = velocity.clone().multiplyScalar(dt), s0 = player.start.clone(), e0 = player.end.clone(), v0 = velocity.clone();
  player.translate(move);
  const vy = velocity.y;
  wasOnFloor = onFloor;
  collide();
  if (lavaAt && wasOnFloor && lastHit && lastHit.normal.y < 0.5 && !grapple.pulling && Math.hypot(move.x, move.z) > 1e-4) { // stairs
    const s1 = player.start.clone(), e1 = player.end.clone();
    player.start.copy(s0); player.end.copy(e0);
    if (stepSnap(move.clone().setY(0).normalize())) { velocity.x = v0.x; velocity.z = v0.z; velocity.y = 0; player.translate(move.setY(0)); collide(); onFloor = true; }
    else { player.start.copy(s1); player.end.copy(e1); }
  }
  if (DOCK && overWater()) { // backup for the barrier (e.g. a grapple over it): you can't go off the road (only the sideways part of the move is undone, so falling still works)
    player.translate(stepV.set(s0.x - player.start.x, 0, s0.z - player.start.z)); velocity.x = 0; velocity.z = 0;
  }
  if (onFloor && !wasOnFloor && padAir) { velocity.x *= 0.1; velocity.z *= 0.1; padFlight = 0; padAir = false; } // stick the landing
  if (lavaAt && onFloor && lavaAt(player.start.clone().setY(player.start.y - PLAYER_RADIUS))) { // lava: instant death
    if (alive) { hurt(1000); return; }
  }
  if (!wasOnFloor && onFloor && vy < -13 && nowS() - lastGrapple > 2.5 && nowS() - lastPad > 3) hurt((-vy - 13) * 9); // hard landings hurt (not right after a grapple)
  camera.position.copy(player.end);
  if (camera.position.y < spawn.y - 60) { if (phase === 'live') die(null); else { health = 100; resetPlayer(); } } // fell out of map
}

// a teeny bit of aim assist: while you're aiming with the mouse, the view drifts gently onto an enemy already right next to the crosshair
let lastLookT = -9;
const aaV = new THREE.Vector3();
function aimAssist(dt) {
  if (!alive || phase !== 'live' || cd.on || !locked() || nowS() - lastLookT > 0.35) return;
  let best = null, bestA = 0.055 * (camera.fov / 75), by = 0, bx = 0;
  for (const b of bots.red) {
    if (!b.alive) continue;
    b.head.getWorldPosition(aaV); aaV.y -= 0.15; aaV.sub(camera.position);
    const d = aaV.length(); if (d > 70) continue;
    const ty = Math.atan2(-aaV.x, -aaV.z), tx = Math.asin(aaV.y / d);
    let dy = ty - camera.rotation.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    const dx = tx - camera.rotation.x, a = Math.hypot(dy * Math.cos(camera.rotation.x), dx);
    if (a < bestA && bots.canSee(camera.position, aaV.add(camera.position))) { best = b; bestA = a; by = dy; bx = dx; }
  }
  if (!best) return;
  const f = Math.min(1, dt * 2.2);
  camera.rotation.y += by * f; camera.rotation.x += bx * f * 0.6;
}

const STEP_AT = [0.04, 0.56, 1.07, 1.57, 2.1, 2.58, 3.08]; // where each footstep starts in the steps sound
let stepDist = 0, stepIdx = 0, airT = 0;
function controls(dt) {
  if (padFlight > 0) return; // mid launch: no steering
  const speed = dt * (onFloor ? WALK_SPEED : 8) * (keys.ShiftLeft || keys.ShiftRight ? SPRINT_MULT : 1);
  if (keys.KeyW) velocity.add(forwardVec().multiplyScalar(speed));
  if (keys.KeyS) velocity.add(forwardVec().multiplyScalar(-speed));
  if (keys.KeyA) velocity.add(sideVec().multiplyScalar(-speed));
  if (keys.KeyD) velocity.add(sideVec().multiplyScalar(speed));
  if (onFloor && keys.Space) velocity.y = JUMP_SPEED;
}

function resetPlayer() {
  player.start.set(spawn.x, spawn.y + PLAYER_RADIUS, spawn.z);
  player.end.set(spawn.x, spawn.y + EYE_HEIGHT, spawn.z);
  velocity.set(0, 0, 0);
  camera.position.copy(player.end);
}

// ---- Input ----
const overlay = document.getElementById('overlay');
document.addEventListener('keydown', e => { keys[e.code] = true; });
document.addEventListener('keyup', e => { keys[e.code] = false; });
// a key let go while the game didn't have focus never sends keyup: forget held keys whenever focus or mouse lock changes
const releaseKeys = () => { for (const k in keys) keys[k] = false; };
addEventListener('blur', releaseKeys);
document.addEventListener('visibilitychange', releaseKeys);
document.addEventListener('pointerlockchange', releaseKeys);
let dragMode = false; // fallback when the viewer blocks pointer lock: drag to look
const locked = () => document.pointerLockElement === document.body;
const active = () => locked() || dragMode;
async function resume() {
  if (!ready) return;
  overlay.classList.add('hidden');
  try { await document.body.requestPointerLock(); }
  catch { dragMode = true; }
}
document.getElementById('pz-resume').addEventListener('click', e => { e.stopPropagation(); resume(); });
let dragging = false;
document.addEventListener('mousedown', () => { dragging = true; });
document.addEventListener('mouseup', () => { dragging = false; });
document.addEventListener('keydown', e => { if (e.code === 'Escape' && dragMode && !window.blixOver) { dragMode = false; overlay.classList.remove('hidden'); } });
document.addEventListener('pointerlockchange', () => {
  if (window.blixMenuOpen || window.blixOver) return;
  overlay.classList.toggle('hidden', document.pointerLockElement === document.body);
});
document.addEventListener('mousemove', e => {
  if (!locked() && !(dragMode && dragging)) return;
  if (!alive || !window.blixReady) return; // spectating: the camera follows a teammate; still loading: nothing to aim yet
  const S = window.blixSettings, k = 0.0022 * S.sens / 1.5 * (W.scope && aimBlend > 0.5 ? camera.fov / 75 : 1); // scoped: finer aim
  if (e.movementX || e.movementY) lastLookT = nowS();
  camera.rotation.y -= e.movementX * k;
  camera.rotation.x -= e.movementY * k * (S.invert ? -1 : 1);
  camera.rotation.x = THREE.MathUtils.clamp(camera.rotation.x, -Math.PI / 2 + 0.01, Math.PI / 2 - 0.01);
});
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ---- Assets ----
const loader = new GLTFLoader();
const load = async url => {
  const buf = await (await fetch(url)).arrayBuffer();
  return new Promise((res, rej) => loader.parse(buf, './', res, rej));
};

// ---- Countdown overlay: the provided 5-4-3-2-1-GO video, keyed so only the letters show ----
const cd = (() => {
  const video = document.createElement('video');
  video.muted = true; video.playsInline = true; video.preload = 'auto';
  const tex = new THREE.VideoTexture(video);
  tex.colorSpace = THREE.NoColorSpace; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = true;
  const mat = new THREE.ShaderMaterial({
    uniforms: { map: { value: tex } }, transparent: true, depthTest: false, depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4((modelMatrix * vec4(position, 1.)).xy, 0., 1.); }',
    // black background -> transparent; the dark outline is kept (it is navy, not black)
    fragmentShader: `uniform sampler2D map; varying vec2 vUv; void main(){
      vec3 c = texture2D(map, vUv).rgb; float a = smoothstep(.02, .13, max(c.r, max(c.g, c.b)));
      if (a < .01) discard; gl_FragColor = vec4(min(c / a, 1.), a); }`,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat); quad.frustumCulled = false;
  const sc = new THREE.Scene(); sc.add(quad);
  const cam = new THREE.Camera();
  const CW = 1640, CH = 1040; // cropped from the 3840x2160 video, centred
  let el = 0, on = false, held = false, goFired = false, onGo = null, music = null;
  const MUSIC_AT = 0.2; // the track's drop lands on GO (5 s in)
  const sfx = () => window.blixSfx;
  const musicFrom = t => { music && music.stop(0.05); music = sfx() ? sfx().play('countdown', { offset: MUSIC_AT + t, gain: 0.9 }) : null; };
  return {
    get frozen() { return on && el < 5; },
    get on() { return on; },
    async load(url) {
      video.src = URL.createObjectURL(await (await fetch(url)).blob());
    },
    start(cb) { el = 0; on = true; held = false; goFired = false; onGo = cb; try { video.currentTime = 0; } catch {} video.play().catch(() => {}); musicFrom(0); },
    stop() { on = false; video.pause(); if (music) { music.stop(goFired ? 1.2 : 0.1); music = null; } },
    hold(h) { // pause screen open: freeze the countdown with the game
      if (!on || h === held) return; held = h;
      if (h) { video.pause(); if (music) { music.stop(0.05); music = null; } } else { video.play().catch(() => {}); musicFrom(el); }
    },
    update(dt) {
      if (!on || held) return;
      el = !video.paused && video.readyState >= 2 ? Math.max(el, video.currentTime) : el + dt; // video clock, or a plain timer if it can't play
      if (el >= 5 && !goFired) { goFired = true; onGo && onGo(); }
      if (el >= 6) this.stop();
    },
    render() {
      if (!on || video.readyState < 2) return;
      const vw = window.innerWidth, vh = window.innerHeight, s = Math.min(vw / 3840, vh / 2160) * 0.26; // smaller than the source so it stays crisp
      quad.scale.set(CW * s / vw, CH * s / vh, 1);
      renderer.autoClear = false; renderer.render(sc, cam); renderer.autoClear = true;
    },
  };
})();

const [, mapGltf, gunGltf, skyGltf, xbowGltf, enemyGltf, gun2Gltf, sniperGltf] = await Promise.all([
  cd.load('video/countdown.mp4').then(() => null),
  window.blixMapChosen.then(id => load(MAPS[id].file)),
  load('models/gun.glb'),
  load('models/sky.glb'),
  load('models/crossbow.glb'),
  load('models/enemy.glb'),
  load('models/gun.glb'), // second copy: the enemies' arms + pistol
  load('models/sniper.glb'),
]);

// Map
const MAPID = window.blixMap, MAPDEF = MAPS[MAPID], INDOOR = MAPID === 'lava', DOCK = MAPID === 'dock';
window.blixMapLoaded = MAPID;
const map = mapGltf.scene;
map.scale.setScalar(MAPDEF.scale);
map.updateMatrixWorld(true);
// ---- BLIX palette paint job: every surface of the level gets a palette colour (no pure white) ----
const PAL = { yellow: '#FFD000', cyan: '#00C8F5', green: '#65DB00', purple: '#9500F5', magenta: '#FF0080', sky: '#13B8FF', pink: '#FF2DAA' };
const mixW = (hex, k) => { // lighten in sRGB toward white by k (0..1)
  const n = parseInt(hex.slice(1), 16), f = c => Math.round(c + (255 - c) * k);
  return '#' + [n >> 16, (n >> 8) & 255, n & 255].map(c => f(c).toString(16).padStart(2, '0')).join('');
};
const hashStr = s => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; };
const PROPS = [PAL.yellow, PAL.cyan, PAL.green, PAL.purple, PAL.magenta, PAL.sky, PAL.pink].map(c => mixW(c, 0.06));
const TRIMS = [PAL.sky, PAL.cyan, PAL.purple, PAL.magenta, PAL.yellow, PAL.pink];
const WALLS = [mixW(PAL.sky, 0.55), mixW(PAL.pink, 0.6), mixW(PAL.purple, 0.68), mixW(PAL.green, 0.58), mixW(PAL.yellow, 0.5), mixW(PAL.cyan, 0.55)];
const FLOORS = [mixW(PAL.purple, 0.78), mixW(PAL.sky, 0.72)];
const paintCache = new Map();
const paint = (src, hex) => {
  const k = src.uuid + hex;
  if (!paintCache.has(k)) {
    const m = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.75, metalness: 0, side: THREE.DoubleSide }); // some walls are single-sided: no seeing or shooting through their backs
    m.emissive.set(hex).multiplyScalar(0.2); // a touch of glow so shaded sides stay bright
    paintCache.set(k, m);
  }
  return paintCache.get(k);
};
const meshBox = new THREE.Box3(), meshSize = new THREE.Vector3();
// lava map: keep its own textures + baked light; the lava gets the lava texture and flows slowly
const lavaMeshes = [];
const lavaTex = INDOOR ? new THREE.TextureLoader().load('images/lava.jpg') : null;
if (lavaTex) { lavaTex.wrapS = lavaTex.wrapT = THREE.MirroredRepeatWrapping; lavaTex.colorSpace = THREE.SRGBColorSpace; lavaTex.repeat.set(0.5, 0.5); }
if (INDOOR) map.traverse(o => {
  if (!o.isMesh) return;
  const m = o.material;
  if (/lava/i.test(m.name)) { o.material = new THREE.MeshBasicMaterial({ map: lavaTex, side: THREE.DoubleSide, fog: false }); lavaMeshes.push(o); return; }
  const nm = new THREE.MeshBasicMaterial({ map: m.map, vertexColors: !!o.geometry.attributes.color, side: THREE.DoubleSide, alphaTest: m.alphaTest || 0, transparent: m.transparent });
  nm.color.setScalar(1.8); // baked light is dark: brighten
  o.material = nm;
});
if (MAPDEF.paint) map.traverse(o => {
  if (!o.isMesh) return;
  o.castShadow = true;
  o.receiveShadow = true;
  const obj = o.name.replace(/_\d+$/, ''), part = +(o.name.match(/_(\d+)$/) || [0, 0])[1];
  const h = hashStr(obj);
  meshBox.setFromObject(o).getSize(meshSize);
  const span = Math.max(meshSize.x, meshSize.z);
  const isFloor = /floor|plane/i.test(o.name) || (meshSize.y < 1.5 && meshSize.x > 8 && meshSize.z > 8);
  const isBig = span > 14 || meshSize.y > 7;
  const isTrim = o.material.name === 'material_4';
  let hex;
  if (isFloor) hex = FLOORS[h % FLOORS.length];
  else if (isTrim) hex = TRIMS[(h + part) % TRIMS.length];
  else if (isBig) hex = WALLS[(h + part) % WALLS.length];
  else hex = PROPS[(h + part * 3) % PROPS.length];
  o.material = paint(o.material, hex);
});
// dock: keep the port's textures; the sea gets the water texture, gently moving. The sea is not part of the level (no collision): you can't go in it
let waterY = -1e9, waterTex = null;
if (DOCK) {
  let water = null;
  map.traverse(o => { if (!o.isMesh) return; if (o.name === 'Water') { water = o; return; } o.castShadow = o.receiveShadow = true; o.material.side = THREE.DoubleSide; });
  if (water) { water.geometry.computeBoundingBox(); waterY = new THREE.Box3().setFromObject(water).max.y; water.removeFromParent(); }
  const lb = new THREE.Box3().setFromObject(map), lc = lb.getCenter(new THREE.Vector3());
  waterTex = new THREE.TextureLoader().load('images/water.jpg'); waterTex.wrapS = waterTex.wrapT = THREE.MirroredRepeatWrapping; waterTex.colorSpace = THREE.SRGBColorSpace;
  const W = 1800; waterTex.repeat.set(W / 14, W / 14);
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(W, W), new THREE.MeshBasicMaterial({ map: waterTex }));
  sea.rotation.x = -Math.PI / 2; sea.position.set(lc.x, waterY, lc.z); sea.name = 'Water'; scene.add(sea); sea.updateMatrixWorld(true); lavaMeshes.push(sea);
}
if (INDOOR) { // seal the indoor map: solid walls just outside its edges, so gaps in the model show wall (not sky) and can't be walked through
  const bb = new THREE.Box3().setFromObject(map), c = bb.getCenter(new THREE.Vector3()), sz = bb.getSize(new THREE.Vector3()), m = 0.4, H = sz.y;
  const mat = new THREE.MeshBasicMaterial({ color: 0x3a1e0e, side: THREE.DoubleSide });
  for (const [w, h, d, x, y, z] of [[sz.x + 2 * m, H, 0.2, c.x, c.y, bb.min.z - m], [sz.x + 2 * m, H, 0.2, c.x, c.y, bb.max.z + m], [0.2, H, sz.z + 2 * m, bb.min.x - m, c.y, c.z], [0.2, H, sz.z + 2 * m, bb.max.x + m, c.y, c.z],
    [sz.x + 2 * m, 0.2, sz.z + 2 * m, c.x, bb.max.y + m, c.z]]) { // 4 sides + a lid
    const wall = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    wall.position.set(x, y, z); wall.scale.divideScalar(MAPDEF.scale); wall.position.divideScalar(MAPDEF.scale); // map children live in map (scaled) space
    map.add(wall);
  }
  map.updateMatrixWorld(true);
}
scene.add(map);
worldOctree.fromGraphNode(map);

const box = new THREE.Box3().setFromObject(map);
const size = box.getSize(new THREE.Vector3());
const center = box.getCenter(new THREE.Vector3());
// two-sided ray against the level
const octHit = (o, d) => { const r = new THREE.Ray(o, d), tris = worldOctree.getRayTriangles(r, []); let best = null; const v = new THREE.Vector3();
  for (const t of tris) { const q = r.intersectTriangle(t.a, t.b, t.c, false, v); if (q) { const dd = q.distanceTo(o); if (!best || dd < best.distance) best = { distance: dd, triangle: t, point: q.clone() }; } } return best; };
const lavaRay = new THREE.Raycaster(); lavaRay.far = 0.8;
const DOWNV = new THREE.Vector3(0, -1, 0), UPV = new THREE.Vector3(0, 1, 0), lavaO = new THREE.Vector3();
// is this spot (feet height) standing in lava?
const lavaAt = lavaMeshes.length ? p => { lavaRay.set(lavaO.set(p.x, p.y + 0.5, p.z), DOWNV); const l = lavaRay.intersectObjects(lavaMeshes, false)[0]; if (!l) return false;
  const f = octHit(lavaO.clone(), DOWNV); return !f || f.distance >= l.distance - 0.05; } : null; // only when no solid floor is on top of it
// is there lava straight below this spot (nothing solid in between)? used to keep bots off ledges over lava
const lavaRay2 = new THREE.Raycaster(); lavaRay2.far = 80;
const lavaBelow = lavaMeshes.length ? p => { lavaRay2.set(lavaO.set(p.x, p.y + 0.5, p.z), DOWNV); const l = lavaRay2.intersectObjects(lavaMeshes, false)[0]; if (!l) return false;
  const f = octHit(lavaO.clone(), DOWNV); return !f || f.distance >= l.distance - 0.05; } : null;
// indoor map: only spots under the roof count (no spawning on top of the building)
// dock: a solid barrier along the road wherever the quay drops away (to the rocks, the drydock or the sea): nobody walks off the road
let dockG = -1e9;
if (DOCK) {
  const C = 1.5, NX = Math.ceil(size.x / C), NZ = Math.ceil(size.z / C), nrm = new THREE.Vector3(), o = new THREE.Vector3(), surf = [], hist = new Map();
  for (let i = 0; i < NX; i++) for (let j = 0; j < NZ; j++) {
    const x = box.min.x + (i + 0.5) * C, z = box.min.z + (j + 0.5) * C, ys = []; let y = box.max.y + 1;
    for (let k = 0; k < 6; k++) { const h = octHit(o.set(x, y, z), DOWNV); if (!h) break;
      if (h.triangle.getNormal(nrm).y > 0.6 && h.point.y > waterY + 0.3) { ys.push(h.point.y); const r = Math.round(h.point.y * 2) / 2; hist.set(r, (hist.get(r) || 0) + 1); }
      y = h.point.y - 0.3; }
    surf.push(ys);
  }
  dockG = [...hist].sort((a, b) => b[1] - a[1])[0][0]; // the road level (most common floor height)
  const S = (i, j) => i < 0 || j < 0 || i >= NX || j >= NZ ? [] : surf[i * NZ + j];
  const road = (i, j) => S(i, j).find(y => Math.abs(y - dockG) < 1.2);
  const drop = (i, j) => S(i, j).every(y => y < dockG - 1.2);
  const parts = [];
  for (let i = 0; i < NX; i++) for (let j = 0; j < NZ; j++) { const y0 = road(i, j); if (y0 === undefined) continue;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (drop(i + di, j + dj)) {
      const g = new THREE.BoxGeometry(di ? 0.25 : C + 0.25, 1.4, di ? C + 0.25 : 0.25);
      g.translate(box.min.x + (i + 0.5 + di * 0.5) * C - di * 0.12, y0 + 0.7, box.min.z + (j + 0.5 + dj * 0.5) * C - dj * 0.12); parts.push(g); } }
  if (parts.length) {
    const bar = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshStandardMaterial({ color: 0xffc21a, roughness: 0.8, emissive: 0x332200 }));
    bar.castShadow = bar.receiveShadow = true; bar.name = 'Border'; map.add(bar); bar.updateMatrixWorld(true);
    const barOct = new Octree().fromGraphNode(bar), oc = worldOctree.capsuleIntersect.bind(worldOctree), og = worldOctree.getRayTriangles.bind(worldOctree);
    worldOctree.capsuleIntersect = c => { const a = oc(c), b = barOct.capsuleIntersect(c); return !a ? b : !b ? a : b.depth > a.depth ? b : a; };
    worldOctree.getRayTriangles = (r, t) => { og(r, t); return barOct.getRayTriangles(r, t); };
  }
}
const okSpot = DOCK ? p => !lavaBelow(p) : MAPDEF.paint ? null : p => { if (lavaAt(p)) return false; const h = octHit(new THREE.Vector3(p.x, p.y + 0.5, p.z), UPV); return !!h && h.distance < box.max.y - p.y - 1.2; }; // a real ceiling, not the lid
console.log('map bounds', box.min.toArray(), box.max.toArray(), 'size', size.toArray());

// Spawn: sample a grid of downward rays, take the open floor spot closest to center
const ray = new THREE.Raycaster();
let best = null;
if (MAPDEF.paint) for (let i = -6; i <= 6; i++) for (let j = -6; j <= 6; j++) {
  const x = center.x + i * size.x / 16, z = center.z + j * size.z / 16;
  ray.set(new THREE.Vector3(x, box.max.y + 5, z), new THREE.Vector3(0, -1, 0));
  const hit = ray.intersectObject(map, true)[0];
  if (!hit || hit.point.y > box.min.y + 0.5) continue; // skip roofs/crates
  const d = i * i + j * j;
  if (!best || d < best.d) best = { d, p: hit.point };
}
spawn.copy(best ? best.p : center).add(new THREE.Vector3(0, 0.05, 0));
// open ground spots across the map (enemy spawns, wander targets, safe respawns)
const floorPts = [];
if (!DOCK) for (let i = 0; i <= 28; i++) for (let j = 0; j <= 28; j++) {
  const x = box.min.x + (i + 0.5) * size.x / 29.5, z = box.min.z + (j + 0.5) * size.z / 29.5;
  ray.set(new THREE.Vector3(x, box.max.y + 5, z), new THREE.Vector3(0, -1, 0));
  const hit = ray.intersectObject(map, true)[0];
  if (!hit || hit.point.y > box.min.y + 0.5) continue;
  const probe = new Capsule(new THREE.Vector3(x, hit.point.y + 0.5, z), new THREE.Vector3(x, hit.point.y + 1.6, z), 0.45);
  if (worldOctree.capsuleIntersect(probe)) continue; // too close to a wall
  const fp = hit.point.clone(); fp.gi = i; fp.gj = j; floorPts.push(fp);
}
if (INDOOR) { // every walkable layer, not lava, under the roof, room to stand
  const nrm = new THREE.Vector3();
  for (let i = 0; i <= 28; i++) for (let j = 0; j <= 28; j++) {
    const x = box.min.x + (i + 0.5) * size.x / 29.5, z = box.min.z + (j + 0.5) * size.z / 29.5;
    let y = box.max.y + 1;
    for (let k = 0; k < 6; k++) {
      const h = octHit(new THREE.Vector3(x, y, z), DOWNV); if (!h) break;
      h.triangle.getNormal(nrm);
      if (nrm.y > 0.8 && okSpot(h.point)) {
        const probe = new Capsule(new THREE.Vector3(x, h.point.y + 0.5, z), new THREE.Vector3(x, h.point.y + 1.6, z), 0.45);
        if (!worldOctree.capsuleIntersect(probe)) { const fp = h.point.clone(); fp.gi = i; fp.gj = j; floorPts.push(fp); }
      }
      y = h.point.y - 0.3;
    }
  }
  if (floorPts.length) spawn.copy(floorPts.reduce((a, p) => !a || p.distanceToSquared(center) < a.distanceToSquared(center) ? p : a, null)).add(new THREE.Vector3(0, 0.05, 0));
}
if (!floorPts.length) floorPts.push(spawn.clone());
// team spawns: each side starts toward the back of its own half (blue at one end, red at the other), off the wall
const LONG = size.x >= size.z ? 'x' : 'z', SIDE = LONG === 'x' ? 'z' : 'x';
let farSpawns = null;
function indoorSpawns() { // us: top floor, enemies: bottom floor, as far apart as those floors allow
  const ys = floorPts.map(p => p.y), lo = Math.min(...ys), hi = Math.max(...ys);
  let top = floorPts.filter(p => p.y > hi - 1), bot = floorPts.filter(p => p.y < lo + 1);
  let blueA = top[0], redA = bot[0], best = -1;
  for (const a of top) for (const b of bot) { const d = (a.x - b.x) ** 2 + (a.z - b.z) ** 2; if (d > best) { best = d; blueA = a; redA = b; } }
  const group = (anchor, pool) => { const out = [anchor];
    for (const p of [...pool].sort((u, v) => u.distanceTo(anchor) - v.distanceTo(anchor))) { if (out.length >= 3) break; if (out.every(q => q.distanceTo(p) > 3.5)) out.push(p); }
    while (out.length < 3) out.push(anchor); return out; };
  return { blue: group(blueA, top), red: group(redA, bot) };
}
function dockSpawns() { // dock: the two teams start at opposite ends of the port, on the ground, as far apart as possible
  const ys = floorPts.map(p => p.y).sort((a, b) => a - b), gy = ys[ys.length >> 1];
  const pool = floorPts.filter(p => Math.abs(p.y - gy) < 0.6);
  let A = pool[0], B = pool[0], best = -1;
  const ext = (k, sgn) => pool.reduce((a, p) => !a || sgn * p[k] > sgn * a[k] ? p : a, null);
  for (const [a, b] of [[ext('x', -1), ext('x', 1)], [ext('z', -1), ext('z', 1)]]) { const d = (a.x - b.x) ** 2 + (a.z - b.z) ** 2; if (d > best) { best = d; A = a; B = b; } }
  const inward = (p, q) => { const c = new THREE.Vector3().lerpVectors(p, q, 0.04); return pool.reduce((a, r) => !a || r.distanceToSquared(c) < a.distanceToSquared(c) ? r : a, null); }; // a little off the edge
  const group = anchor => { const out = [anchor];
    for (const p of [...pool].sort((u, v) => u.distanceTo(anchor) - v.distanceTo(anchor))) { if (out.length >= 3) break; if (out.every(q => q.distanceTo(p) > 5)) out.push(p); }
    while (out.length < 3) out.push(anchor); return out; };
  return { blue: group(inward(A, B)), red: group(inward(B, A)) };
}
function teamSpawns(team) {
  if (INDOOR) { if (!farSpawns) farSpawns = indoorSpawns(); return farSpawns[team]; }
  if (DOCK) { if (!farSpawns) farSpawns = dockSpawns(); return farSpawns[team]; }
  const along = p => (p[LONG] - box.min[LONG]) / size[LONG], mid = box.min[SIDE] + size[SIDE] / 2;
  const back = p => team === 'blue' ? along(p) : 1 - along(p);
  const pool = floorPts.filter(p => back(p) > 0.03 && back(p) < 0.38);
  const src = pool.length >= 3 ? pool : floorPts;
  // anchor: about an eighth of the way in from the back wall, toward the middle of that wall
  const anchor = src.reduce((a, p) => { const sc = Math.abs(back(p) - 0.12) * size[LONG] + Math.abs(p[SIDE] - mid) * 0.35; return !a || sc < a.sc ? { p, sc } : a; }, null).p;
  const out = [anchor];
  for (const p of [...src].sort((u, v) => u.distanceTo(anchor) - v.distanceTo(anchor))) {
    if (out.length >= 3) break;
    if (out.every(q => q.distanceTo(p) > 6.5)) out.push(p); // teammates spread out
  }
  while (out.length < 3) out.push(anchor);
  return out;
}
resetPlayer();

// Sun shadow covers the whole map
const half = Math.max(size.x, size.z) / 2;
sun.position.copy(center).add(new THREE.Vector3(half * 0.6, half * 1.2, half * 0.4));
sun.target.position.copy(center);
Object.assign(sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 1, far: half * 4 });
sun.shadow.camera.updateProjectionMatrix();

// Sky: unlit dome that follows the camera
const sky = skyGltf.scene;
const skyBox = new THREE.Box3().setFromObject(sky);
const skyCenter = skyBox.getCenter(new THREE.Vector3());
const skyRadius = skyBox.getSize(new THREE.Vector3()).x / 2;
sky.traverse(o => {
  if (o.isMesh) {
    o.material = new THREE.MeshBasicMaterial({ map: o.material.map, side: THREE.DoubleSide, depthWrite: false, fog: false });
    o.renderOrder = -1;
    o.frustumCulled = false;
  }
});
const skyRoot = new THREE.Group();
sky.position.copy(skyCenter).negate();
skyRoot.add(sky);
skyRoot.scale.setScalar(SKY_SIZE / skyRadius);
scene.add(skyRoot);

// ---- Weapons: each viewmodel hangs off one holder (gunRoot) that bobs, aims and swaps ----
const gunRoot = new THREE.Group();
camera.add(gunRoot);
function brighten(model) {
  model.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = false; o.receiveShadow = false;
    prepViewMat(o.material);
  });
}
function prepViewMat(m) {
  {
    m.depthTest = true;
    m.metalness = 0; m.roughness = 0.6;  // metal with nothing to reflect renders near-black
    if ('clearcoat' in m) m.clearcoat = 0;
    m.color.setRGB(1, 1, 1); // show the texture at full strength like the map
    m.emissive.setRGB(1, 1, 1); m.emissiveMap = m.map; m.emissiveIntensity = 0.3; // self-light so it never sits in shade
    // lift darks and boost saturation so the viewmodel sits at the same brightness as the palette-painted map
    m.onBeforeCompile = sh => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        { vec3 c = diffuseColor.rgb; float l = dot(c, vec3(.3,.55,.15));
          c = mix(vec3(l), c, 1.35);            // more saturated
          c = mix(c, vec3(1.), .28 * (1. - l)); // darks lifted most
          diffuseColor.rgb = clamp(c, 0., 1.); }`);
    };
    m.needsUpdate = true;
  }
}
function makeWeapon(gltf, o) {
  const model = gltf.scene;
  (o.hide || []).forEach(n => { const h = model.getObjectByName(n); if (h) h.visible = false; });
  model.updateMatrixWorld(true);
  const b = new THREE.Box3(); // size from the visible parts only
  (o.boxFrom || model).traverse(m => { if (m.isMesh) { for (let p = m; p; p = p.parent) if (!p.visible) return; b.expandByObject(m); } });
  model.position.copy(b.getCenter(new THREE.Vector3())).negate();
  if (o.cant) model.rotation.x = o.cant; // tilted a little in the hands
  const inner = new THREE.Group(); inner.rotation.y = o.yaw || 0; inner.add(model);
  const root = new THREE.Group(); root.add(inner);
  root.scale.setScalar(o.len / Math.max(...b.getSize(new THREE.Vector3()).toArray()));
  root.visible = false;
  brighten(model);
  gunRoot.add(root);
  const mixer = new THREE.AnimationMixer(model);
  const clips = Object.fromEntries(gltf.animations.map(c => [c.name, c]));
  return { ...o, model, root, mixer, clips, ammo: o.mag, reserve: o.reserveMax, idle: o.idle ? mixer.clipAction(clips[o.idle]) : null };
}
const weapons = [
  // pistol: barrel already points along -Z, sights measured from the model
  makeWeapon(gunGltf, { name: 'PISTOL', icon: 'images/gun-icon.webp', len: 0.7, mag: 12, reserveMax: 48, idle: 'idle',
    fire: 'shoot', reload: 'reload', reloadEmpty: 'reload2', reloadSpeed: 1, hip: new THREE.Vector3(), flash: true, sound: 'shot', kick: 0.012 }),
  // grappling crossbow: modelled along -X, so turn it to face forward; one hook loaded, 5 in total, reloads after every grapple
  makeWeapon(xbowGltf, { name: 'GRAPPLE', icon: 'images/bow-icon.webp', len: 0.85, yaw: -Math.PI / 2, mag: 1, reserveMax: 4,
    hide: ['Object_11'], fire: 'shot', reload: 'reload', reloadEmpty: 'reload', reloadSpeed: 2.6, hip: new THREE.Vector3(0.05, -0.02, -0.12), flash: false, sound: 'bow', kick: 0.02,
    adsTarget: new THREE.Vector3(0, -0.035, -0.34) }),
];
// ---- Sniper: no animations or arms in the model, so the moves are keyframed here and the pistol's arms are borrowed ----
// rifle space: barrel along +X, up +Y, +Z = right side
const sniperRig = new THREE.Group(); sniperRig.name = 'SniperRig'; sniperRig.add(sniperGltf.scene);
const sniperScene = new THREE.Group(); sniperScene.add(sniperRig);
function rigClip(name, dur, keys) { // keys: [time, [x,y,z] offset, [rx,ry,rz] rotation]
  const e = new THREE.Euler(), q = new THREE.Quaternion(), P = [], Q = [];
  for (const k of keys) { P.push(...k[1]); q.setFromEuler(e.set(...k[2])); Q.push(q.x, q.y, q.z, q.w); }
  const t = keys.map(k => k[0]);
  return new THREE.AnimationClip(name, dur, [new THREE.VectorKeyframeTrack('SniperRig.position', t, P), new THREE.QuaternionKeyframeTrack('SniperRig.quaternion', t, Q)]);
}
const Z3 = [0, 0, 0];
const sniperClips = [
  rigClip('fire', 0.95, [[0, Z3, Z3], [0.04, [-0.11, 0.03, 0], [0, 0, 0.14]], [0.2, [-0.03, 0.01, 0], [0, 0, 0.03]],          // kick
    [0.42, [-0.02, -0.03, 0.02], [-0.24, 0, -0.04]], [0.6, [-0.07, -0.03, 0.02], [-0.24, 0, -0.04]], [0.8, [-0.01, 0, 0], Z3], [0.95, Z3, Z3]]), // work the bolt
  rigClip('reload', 2.2, [[0, Z3, Z3], [0.35, [0, -0.1, 0.02], [0.45, 0, 0.25]], [1.0, [0.02, -0.13, 0.02], [0.5, 0, 0.22]],
    [1.7, [0, -0.1, 0.02], [0.45, 0, 0.25]], [2.2, Z3, Z3]]),
  rigClip('idle', 3, [[0, Z3, Z3], [1.5, [0, 0.004, 0], [0, 0, 0.005]], [3, Z3, Z3]]),
];
weapons.push(makeWeapon({ scene: sniperScene, animations: sniperClips }, { name: 'SNIPER', icon: 'images/sniper-icon.webp', len: 0.95, yaw: Math.PI / 2 + 0.09, cant: -0.16,
  boxFrom: sniperGltf.scene, mag: 5, reserveMax: 20, idle: 'idle', fire: 'fire', reload: 'reload', reloadEmpty: 'reload', reloadSpeed: 1,
  hip: new THREE.Vector3(0.12, -0.03, -0.3), flash: true, sound: 'snipe', kick: 0.05, dmg: [80, 160], scope: true,
  scopeAt: new THREE.Vector3(-0.2, 0.135, 0), adsTarget: new THREE.Vector3(0, -0.02, -0.3) }));
const sniper = weapons[2];
pistol_arms: {
  // pistol arms, baked from its rest pose, re-aimed so the right hand wraps the grip and the left holds the fore-end
  const pm = weapons[0].model; pm.updateMatrixWorld(true);
  const toModel = new THREE.Matrix4().copy(pm.matrixWorld).invert();
  const f = weapons[0].root.scale.x / sniper.root.scale.x; // pistol-view size -> rifle units
  const zAxis = new THREE.Vector3(0, 0, 1);
  const chain = new THREE.Matrix4(); // gunRoot -> rifle space
  sniper.root.updateMatrix(); sniper.root.children[0].updateMatrix(); sniper.model.updateMatrix();
  chain.multiplyMatrices(sniper.root.matrix, sniper.root.children[0].matrix).multiply(sniper.model.matrix).invert();
  for (const [name, shoulderView, hand] of [
    ['Object_12', new THREE.Vector3(0.26, -0.3, 0.12), new THREE.Vector3(-0.14, -0.075, 0.01)],  // right: through the grip
    ['Object_6', new THREE.Vector3(-0.32, -0.42, 0.0), new THREE.Vector3(0.43, -0.105, -0.005)], // left: under the barrel
  ]) {
    const src = pm.getObjectByName(name); if (!src) continue;
    const g = src.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(toModel, src.matrixWorld));
    g.computeBoundingBox(); const bb = g.boundingBox, c = bb.getCenter(new THREE.Vector3());
    g.translate(-c.x, -c.y, -bb.max.z).rotateY(Math.PI).scale(f * 1.15, f * 1.15, f);
    g.computeBoundingBox(); const len = g.boundingBox.max.z;
    const arm = new THREE.Mesh(g, src.material);
    const sh = shoulderView.clone().applyMatrix4(chain), d = hand.clone().sub(sh);
    arm.position.copy(sh); arm.quaternion.setFromUnitVectors(zAxis, d.clone().normalize()); arm.scale.set(1, 1, d.length() / len);
    sniperRig.add(arm);
  }
}
const pistol = weapons[0], xbow = weapons[1];
xbow.bolt = xbow.model.getObjectByName('Object_15');            // the loaded bolt
let W = pistol;
W.root.visible = true;
const gun = pistol.model;
let ammo = W.ammo, reserve = W.reserve, busy = false, aiming = false;
let reloading = false, reloadT0 = 0, reloadDur = 1;
const updateHud = () => {};

pistol.idle.play();
function playOnce(name, onDone, speed = 1) {
  const w = W, a = w.mixer.clipAction(w.clips[name]);
  a.reset().setLoop(THREE.LoopOnce, 1);
  a.clampWhenFinished = false; a.timeScale = speed;
  a.setEffectiveWeight(1).play();
  w.idle && w.idle.stop();
  const done = e => {
    if (e.action !== a) return;
    w.mixer.removeEventListener('finished', done);
    a.stop(); w.idle && w.idle.reset().play();
    onDone && onDone();
  };
  w.mixer.addEventListener('finished', done);
  w.cancel = () => { w.mixer.removeEventListener('finished', done); a.stop(); w.idle && w.idle.reset().play(); };
  return a;
}

// equip on start
busy = true; playOnce('show', () => { busy = false; });

// muzzle flash
const flash = new THREE.PointLight(0xffaa44, 0, 6);
flash.position.set(0, 0.02, -0.55);
camera.add(flash);
const flashSprite = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 0.12),
  new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
flashSprite.position.copy(flash.position);
camera.add(flashSprite);
let flashT = 0;

// bullet holes
const holeGeo = new THREE.CircleGeometry(0.05, 8);
const holeMat = new THREE.MeshBasicMaterial({ color: 0x111111, polygonOffset: true, polygonOffsetFactor: -4 });
const holes = [];
const shotRay = new THREE.Raycaster();

// tiny synthesized gunshot / click sounds (no audio files needed)
let audio;
function sound(kind, level = 1) {
  try {
    audio ||= new AudioContext();
    if (kind === 'hit' || kind === 'kill') { // hit tick / elimination ding
      const t = audio.currentTime, vol = window.blixSettings.master / 100 * window.blixSettings.sfx / 100;
      (kind === 'kill' ? [880, 1320] : [1500]).forEach((f, i) => {
        const o = audio.createOscillator(), g = audio.createGain(); o.type = 'square'; o.frequency.value = f;
        const t0 = t + i * 0.08; g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.12 * vol, t0 + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t0 + (kind === 'kill' ? 0.18 : 0.06));
        o.connect(g).connect(audio.destination); o.start(t0); o.stop(t0 + 0.2);
      });
      return;
    }
    if (kind === 'bow' || kind === 'swap') { // synthesized twang / holster swish
      const t = audio.currentTime, vol = window.blixSettings.master / 100 * window.blixSettings.sfx / 100;
      const o = audio.createOscillator(), g = audio.createGain();
      o.type = kind === 'bow' ? 'triangle' : 'sine';
      o.frequency.setValueAtTime(kind === 'bow' ? 260 : 900, t); o.frequency.exponentialRampToValueAtTime(kind === 'bow' ? 70 : 300, t + (kind === 'bow' ? 0.28 : 0.09));
      g.gain.setValueAtTime((kind === 'bow' ? 0.45 : 0.12) * vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + (kind === 'bow' ? 0.3 : 0.1));
      o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 0.32);
      if (kind === 'swap') return;
    }
    const t = audio.currentTime, len = kind === 'snipe' ? 0.45 : kind === 'shot' || kind === 'eshot' ? 0.18 : 0.05;
    const buf = audio.createBuffer(1, audio.sampleRate * len, audio.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, kind === 'click' ? 8 : 3);
    const src = audio.createBufferSource(); src.buffer = buf;
    const vol = window.blixSettings.master / 100 * window.blixSettings.sfx / 100 * level;
    const g = audio.createGain(); g.gain.setValueAtTime((kind === 'snipe' ? 0.75 : kind === 'shot' ? 0.5 : kind === 'eshot' ? 0.32 : 0.2) * vol, t);
    const f = audio.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = kind === 'snipe' ? 1400 : kind === 'shot' ? 2500 : kind === 'eshot' ? 1700 : 4000;
    src.connect(f).connect(g).connect(audio.destination); src.start();
  } catch {}
}

// ---- Grappling hook: hook flies out on a rope, catches, and reels the player in ----
let lastGrapple = -99;
const GRAPPLE_RANGE = 75, GRAPPLE_PULL = 27, HOOK_SPEED = 150;
const grapple = (() => {
  const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 1, 6).translate(0, 0.5, 0).rotateX(Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: '#FF2DAA' }));
  const hook = new THREE.Group();
  hook.add(new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.4, 6).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#13B8FF' })));
  for (const r of [-0.7, 0.7, Math.PI - 0.7, Math.PI + 0.7]) { // hook prongs
    const prong = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.02, 0.14), new THREE.MeshBasicMaterial({ color: '#FFD000' }));
    prong.position.set(Math.sin(r) * 0.05, Math.cos(r) * 0.05, 0.16); prong.rotation.set(Math.cos(r) * 0.9, -Math.sin(r) * 0.9, 0); hook.add(prong);
  }
  rope.visible = hook.visible = false; rope.frustumCulled = hook.frustumCulled = false;
  scene.add(rope, hook);
  const from = new THREE.Vector3(), tip = new THREE.Vector3(), anchor = new THREE.Vector3(), dir = new THREE.Vector3(), MUZZLE = new THREE.Vector3(0.06, -0.08, -0.85);
  let state = 'idle', t = 0, caught = false, onEnd = null, reel = null;
  const gsfx = (o) => window.blixSfx ? window.blixSfx.play('grapple', o) : null;
  const muzzle = v => { camera.updateMatrixWorld(); return v.copy(MUZZLE).applyMatrix4(camera.matrixWorld); }; // current-frame camera, so the rope never lags
  function end() {
    if (state === 'idle') return;
    if (reel) { reel.stop(0.1); reel = null; }
    if (state === 'pull') gsfx({ offset: 2.2, duration: 0.6 }); // latches in at the end of the pull
    state = 'idle'; rope.visible = hook.visible = false; lastGrapple = nowS();
    const cb = onEnd; onEnd = null; cb && cb();
  }
  return {
    anchor,
    get pulling() { return state === 'pull'; },
    get active() { return state !== 'idle'; },
    fire(point, hit, cb) {
      end();
      anchor.copy(point); caught = hit; onEnd = cb; t = 0; state = 'fly';
      muzzle(tip); rope.visible = hook.visible = true;
    },
    cancel() { onEnd = null; end(); },
    update(dt) {
      if (state === 'idle') return;
      t += dt;
      muzzle(from);
      if (state === 'fly') {
        dir.subVectors(anchor, tip); const left = dir.length();
        if (left <= HOOK_SPEED * dt) { tip.copy(anchor); state = caught ? 'pull' : 'back'; t = 0; if (caught) { HUD.shot(); reel = gsfx({ offset: 0.65, loop: [0.95, 2.15] }); } else reel = gsfx({ offset: 0.95, loop: [0.95, 2.15], gain: 0.45 }); }
        else tip.addScaledVector(dir.divideScalar(left), HOOK_SPEED * dt);
      } else if (state === 'back') { // missed: reel the empty hook back in
        dir.subVectors(from, tip); const left = dir.length();
        if (left <= HOOK_SPEED * 1.3 * dt) return end();
        tip.addScaledVector(dir.divideScalar(left), HOOK_SPEED * 1.3 * dt);
      } else if (state === 'pull') {
        const dist = player.end.distanceTo(anchor);
        if (dist < 1.7 || t > 3.5 || (t > 0.35 && velocity.length() < 1.2)) return end(); // arrived / stuck
        if (keys.Space && t > 0.15) { velocity.y += 6; return end(); }                    // jump to let go early
      }
      // rope from the crossbow to the hook, hook pointing along the rope
      const len = from.distanceTo(tip);
      rope.position.copy(from); rope.lookAt(tip); rope.scale.set(1, 1, Math.max(len, 0.001));
      hook.position.copy(tip); hook.lookAt(dir.subVectors(tip, from).add(tip));
    },
  };
})();

const gsfx0 = o => window.blixSfx && window.blixSfx.play('grapple', o);
function shoot() {
  if (busy || swap || cd.frozen || !alive || phase === 'end') return;
  if (ammo === 0) { sound('click'); return reload(); }
  const w = W;
  ammo--; updateHud();
  if (w === xbow) { // grapple: the shot plays out; it reloads once the grapple is over
    busy = true;
    if (w.bolt) w.bolt.visible = false;
    playOnce(w.fire, () => { busy = false; if (W === w && !grapple.active) reload(); });
  } else playOnce(w.fire);
  if (w === xbow) gsfx0({ offset: 0, duration: 0.45 }); else sound(w.sound); // grapple launch from the sound file
  if (w.flash) flashT = 0.06;
  camera.rotation.x += w.kick; // a little recoil kick
  HUD.shot();
  shotRay.setFromCamera(new THREE.Vector2(0, 0), camera);
  if (w.scope && aimBlend < 0.85) { // unscoped sniper shots wander
    shotRay.ray.direction.add(new THREE.Vector3((Math.random() - 0.5) * 0.12, (Math.random() - 0.5) * 0.12, (Math.random() - 0.5) * 0.12)).normalize();
  }
  const hit = shotRay.intersectObject(map, true)[0];
  if (w === xbow) {
    const ok = hit && hit.distance <= GRAPPLE_RANGE;
    const point = ok ? hit.point : shotRay.ray.at(hit ? Math.min(hit.distance, GRAPPLE_RANGE) : GRAPPLE_RANGE, new THREE.Vector3());
    grapple.fire(point, !!ok, () => { if (W === xbow && !busy) reload(); });
    if (ok && hit.face) fx.sparks(hit.point, hit.face.normal.clone().transformDirection(hit.object.matrixWorld));
    return;
  }
  const eh = bots.raycast(shotRay.ray, 'red');
  if (eh && (!hit || eh.distance < hit.distance)) { // hit an enemy
    const dmg = (w.dmg || [25, 50])[eh.head ? 1 : 0], b = eh.bot, killed = bots.damage(b, dmg, me);
    HUD.hit(dmg, killed, eh.head); if (!killed) sound('hit'); // kills play the kill sound file instead
    HUD.dmgAt(b, () => bots.headPos(b), dmg, eh.head, killed);
    fx.tracer(eh.point); fx.sparks(eh.point, shotRay.ray.direction.clone().negate(), true);
    return;
  }
  if (hit) fx.tracer(hit.point);
  if (hit && hit.face) {
    const n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
    fx.sparks(hit.point, n);
    const h = new THREE.Mesh(holeGeo, holeMat);
    h.position.copy(hit.point).addScaledVector(n, 0.01);
    h.lookAt(hit.point.clone().add(n));
    scene.add(h); holes.push(h);
    if (holes.length > 60) scene.remove(holes.shift());
  }
}
function reload() {
  if (!alive || cd.frozen || busy || swap || ammo === W.mag || reserve === 0) return;
  busy = true;
  const w = W, clip = ammo === 0 ? w.reloadEmpty : w.reload;
  reloading = true; reloadT0 = nowS(); reloadDur = w.clips[clip].duration / w.reloadSpeed;
  playOnce(clip, () => {
    const take = Math.min(w.mag - ammo, reserve);
    ammo += take; reserve -= take; busy = false; reloading = false; updateHud();
    if (w.bolt) w.bolt.visible = true;
  }, w.reloadSpeed);
  if (w.bolt) setTimeout(() => { if (W === w && reloading) w.bolt.visible = true; }, reloadDur * 550); // bolt goes in mid-reload
}

// ---- Weapon switching: current one drops off the bottom of the screen, the next rises in ----
let swap = null, lastWeapon = 1;
const SWAP_DOWN = 0.17, SWAP_UP = 0.32, SWAP_DROP = 0.36;
function switchTo(i) {
  const next = weapons[i];
  if (!next || next === W || swap || !ready || !alive) return;
  if (W.cancel) { W.cancel(); W.cancel = null; }
  busy = true; reloading = false;
  if (W.bolt && ammo > 0) W.bolt.visible = true;
  lastWeapon = weapons.indexOf(W);
  swap = { t: 0, to: i, down: true };
  HUD.select(i);
  sound('swap');
}
function swapAmount(dt) { // 0 = in hand, 1 = fully lowered
  if (!swap) return 0;
  swap.t += dt;
  if (swap.down) {
    const k = Math.min(1, swap.t / SWAP_DOWN);
    if (k < 1) return k * k; // accelerate away
    W.ammo = ammo; W.reserve = reserve; W.root.visible = false;
    W = weapons[swap.to]; W.root.visible = true;
    ammo = W.ammo; reserve = W.reserve;
    if (W.bolt) W.bolt.visible = ammo > 0;
    W.mixer.stopAllAction(); W.idle && W.idle.reset().play();
    placeGun(); HUD.setWeapon(W);
    swap.down = false; swap.t = 0;
    return 1;
  }
  const k = Math.min(1, swap.t / SWAP_UP);
  if (k >= 1) { swap = null; busy = false; if (ammo === 0) reload(); return 0; }
  const c1 = 1.2, c3 = c1 + 1, e = 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2); // ease-out with a small overshoot
  return 1 - e;
}
updateHud();

// tracers + impact sparks
const fx = (() => {
  const tracerMat = new THREE.LineBasicMaterial({ color: 0xfff1a8, transparent: true, opacity: 0 });
  const tracerGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
  const tracer = new THREE.Line(tracerGeo, tracerMat); tracer.frustumCulled = false; scene.add(tracer);
  const sparkGeo = new THREE.BoxGeometry(0.05, 0.05, 0.05);
  const sparkMats = [0xffe14d, 0xffffff, 0xff8a3d].map(c => new THREE.MeshBasicMaterial({ color: c }));
  const hitMats = [0xff2daa, 0xffd000].map(c => new THREE.MeshBasicMaterial({ color: c }));
  const sparks = [];
  const muzzle = new THREE.Vector3();
  return {
    tracer(to, color = 0xfff1a8) {
      tracerMat.color.set(color);
      flashSprite.getWorldPosition(muzzle);
      tracerGeo.attributes.position.setXYZ(0, muzzle.x, muzzle.y, muzzle.z);
      tracerGeo.attributes.position.setXYZ(1, to.x, to.y, to.z);
      tracerGeo.attributes.position.needsUpdate = true; tracerMat.opacity = 0.9;
    },
    sparks(at, n, pink) {
      for (let i = 0; i < 8; i++) {
        const m = new THREE.Mesh(sparkGeo, pink ? hitMats[i % 2] : sparkMats[i % 3]);
        m.position.copy(at).addScaledVector(n, 0.03);
        m.userData.v = n.clone().multiplyScalar(2 + Math.random() * 3).add(new THREE.Vector3((Math.random() - .5) * 4, Math.random() * 3, (Math.random() - .5) * 4));
        m.userData.life = 0.35 + Math.random() * 0.2;
        scene.add(m); sparks.push(m);
      }
    },
    update(dt) {
      tracerMat.opacity = Math.max(0, tracerMat.opacity - dt * 14);
      for (let i = sparks.length - 1; i >= 0; i--) {
        const m = sparks[i]; m.userData.life -= dt;
        if (m.userData.life <= 0) { scene.remove(m); sparks.splice(i, 1); continue; }
        m.userData.v.y -= 12 * dt; m.position.addScaledVector(m.userData.v, dt); m.scale.setScalar(m.userData.life * 2.5);
      }
    },
  };
})();

document.addEventListener('mousedown', e => {
  if (!locked()) return;
  if (e.button === 0) shoot();
  if (e.button === 2) aiming = true;
});
document.addEventListener('mouseup', e => { if (e.button === 2) aiming = false; });
document.addEventListener('contextmenu', e => e.preventDefault());
document.addEventListener('wheel', e => { if (active() && Math.abs(e.deltaY) > 2) switchTo((weapons.indexOf(W) + (e.deltaY > 0 ? 1 : weapons.length - 1)) % weapons.length); }, { passive: true });
document.addEventListener('keydown', e => {
  if (!active()) return;
  if (e.code === 'KeyR') reload();
  if (e.code === 'Digit1' || e.code === 'Numpad1') switchTo(0);
  if (e.code === 'Digit2' || e.code === 'Numpad2') switchTo(1);
  if (e.code === 'Digit3' || e.code === 'Numpad3') switchTo(2);
  if (!alive) { if (e.code === 'KeyQ' || e.code === 'ArrowLeft') specStep(-1); if (e.code === 'KeyE' || e.code === 'ArrowRight') specStep(1); return; }
  if (e.code === 'KeyQ') switchTo(lastWeapon);
  if (e.code === 'KeyF') shoot();
});

HUD = createHUD({ renderer, scene, map, box, cutY: INDOOR ? box.min.y + size.y * 0.62 : null });
// you, as the bots see you
const me = { team: 'blue', isBot: false, name: 'You',
  get alive() { return alive; }, get eye() { return player.end.clone(); }, get pos() { return player.start; }, get speed() { return Math.hypot(velocity.x, velocity.z); } };
const bots = createBots({
  scene, box, octree: worldOctree, enemyGltf, armsGltf: gun2Gltf, floorPts, prepViewMat, GRAVITY, sound, player: me, okSpot, lavaAt, lavaBelow, indoor: INDOOR, dock: DOCK, teamSize: window.blixMode === '1v1' ? 1 : 3,
  onHitPlayer: (dmg, by) => { if (!alive || phase !== 'live') return; HUD.hurtFrom(() => by.pos); hurt(dmg, by); },
  onKill: (by, victim) => {
    HUD.feed(by ? by.name : '', by ? by.team : '', victim.name, victim.team);
    if (by === me) HUD.elim(victim.name);
    if (by && by.team === 'blue' && window.blixSfx) window.blixSfx.play('kill'); // our team got a kill
    checkRound();
  },
});
// launch pads: glowing discs with a pulsing ring
const padRings = [];
for (const pd of bots.pads) {
  const g = new THREE.Group(); g.position.copy(pd.p).add(new THREE.Vector3(0, 0.04, 0));
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.05, 0.08, 32), new THREE.MeshBasicMaterial({ color: 0x00e5ff }));
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.07, 8, 32), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true }));
  ring.rotation.x = Math.PI / 2; ring.position.y = 0.1;
  g.add(disc, ring); scene.add(g); padRings.push(ring);
}
if (!MAPDEF.paint && bots.navPts.length > 20) { // indoor map / dock: spawns only where the bots can walk to (no beams, no outside ledges, not over water)
  floorPts.splice(0, floorPts.length, ...bots.navPts.filter(p => okSpot(p)));
  farSpawns = null;
  spawn.copy(floorPts.reduce((a, p) => !a || p.distanceToSquared(center) < a.distanceToSquared(center) ? p : a, null)).add(new THREE.Vector3(0, 0.05, 0));
}

// ---- 3v3 rounds: last team standing takes the round; no respawns mid-round ----
const ROUND_TIME = 120, ROUNDS = 5;
let phase = 'pre', roundNo = 1, phaseT = 0, deathT = 0, specIdx = 0, specTarget = null;
const teamAlive = t => (t === 'blue' && alive ? 1 : 0) + bots[t].filter(b => b.alive).length;
function die(by) {
  alive = false; health = 0; deathT = 0; specTarget = null;
  aiming = false; grapple.cancel(); if (W.cancel) W.cancel(); reloading = false; busy = false; swap = null;
  HUD.died(by ? by.name : null);
  HUD.feed(by ? by.name : '', by ? by.team : '', me.name, 'blue');
  checkRound();
}
function checkRound() {
  if (phase !== 'live') return;
  const b = teamAlive('blue'), r = teamAlive('red');
  if (!b || !r) endRound(!r && b ? 'blue' : !b && r ? 'red' : null);
}
function endRound(winner) {
  phase = 'end'; phaseT = 0; clockOn = false;
  if (winner === 'blue') scoreBlue++; else if (winner === 'red') scorePink++;
  HUD.setScore(scoreBlue, scorePink);
  HUD.banner(winner === 'blue' ? 'ROUND WON' : winner === 'red' ? 'ROUND LOST' : 'DRAW', `${scoreBlue} - ${scorePink}`, winner === 'blue' ? 'win' : winner === 'red' ? 'lose' : 'draw');
}
function startRound() {
  phase = 'pre'; HUD.banner(null); HUD.setRound(`${roundNo}/${ROUNDS}`); HUD.spectate(null);
  const blueAt = teamSpawns('blue'), redAt = teamSpawns('red'), mid = center.clone();
  // you + 2 teammates at the blue end, 3 enemies at the red end
  const p0 = blueAt[0];
  player.start.set(p0.x, p0.y + 0.05 + PLAYER_RADIUS, p0.z); player.end.set(p0.x, p0.y + 0.05 + EYE_HEIGHT, p0.z);
  velocity.set(0, 0, 0); camera.position.copy(player.end);
  camera.rotation.set(0, Math.atan2(-(mid.x - p0.x), -(mid.z - p0.z)), 0);
  bots.blue.forEach((b, i) => bots.place(b, blueAt[i + 1], mid));
  bots.red.forEach((b, i) => bots.place(b, redAt[i], mid));
  alive = true; health = 100; specTarget = null; gunRoot.visible = true;
  weapons.forEach(w => { w.ammo = w.mag; w.reserve = w.reserveMax; if (w.cancel) w.cancel(); });
  if (xbow.bolt) xbow.bolt.visible = true;
  grapple.cancel(); swap = null; ammo = W.ammo; reserve = W.reserve; busy = false; reloading = false; aiming = false;
  HUD.resetTimer(ROUND_TIME);
  clockOn = false;
  cd.start(() => { clockOn = true; phase = 'live'; });
}
function startMatch() { scoreBlue = scorePink = 0; roundNo = 1; HUD.setScore(0, 0); hideOver(); startRound(); }
// after the last round: YOU WON / GAME OVER
const goEl = document.getElementById('gameover');
function matchOver() {
  phase = 'over'; clockOn = false; HUD.banner(null); HUD.spectate(null);
  const kind = scoreBlue > scorePink ? 'win' : scoreBlue < scorePink ? 'lose' : 'draw';
  document.getElementById('go-title').textContent = kind === 'win' ? 'YOU WON!' : kind === 'lose' ? 'GAME OVER' : 'DRAW';
  document.getElementById('go-sub').textContent = kind === 'lose' ? 'TRY AGAIN?' : 'PLAY AGAIN?';
  goEl.className = 'on ' + kind; window.blixOver = true; aiming = false;
  if (document.pointerLockElement) document.exitPointerLock();
  dragMode = false;
}
function hideOver() { goEl.className = ''; window.blixOver = false; }
document.getElementById('go-restart').addEventListener('click', e => { e.stopPropagation(); holes.splice(0).forEach(h => scene.remove(h)); startMatch(); resume(); });
document.getElementById('go-quit').addEventListener('click', e => {
  e.stopPropagation(); hideOver(); inGame = false; window.blixInGame = false; dragMode = false; cd.stop(); window.blixShowMenu();
});
// spectating: cycle through teammates still alive
const specList = () => bots.blue.filter(b => b.alive);
function specStep(d) {
  const l = specList(); if (!l.length) return;
  specIdx = ((l.indexOf(specTarget) + d) % l.length + l.length) % l.length; specTarget = l[specIdx];
}
HUD.onSpectate(() => specStep(-1), () => specStep(1));
const specCam = new THREE.Vector3(), specLook = new THREE.Vector3(), specRay = new THREE.Ray();
function spectateCam(dt) { // third person: behind and over the shoulder of the teammate, pulled in if a wall is in the way
  if (!specTarget || !specTarget.alive) { const l = specList(); specTarget = l[0] || null; if (!specTarget) return; }
  HUD.spectate(specTarget.name);
  const head = specTarget.eye, yaw = specTarget.yaw, fx = Math.sin(yaw), fz = Math.cos(yaw);
  const want = new THREE.Vector3(-fx * 4.2 - fz * 0.8, 1.35, -fz * 4.2 + fx * 0.8);
  const len = want.length(); specRay.set(head, want.clone().divideScalar(len));
  const h = worldOctree.rayIntersect(specRay);
  const reach = h && h.distance < len + 0.3 ? Math.max(0.6, h.distance - 0.3) : len;
  const target = head.clone().addScaledVector(specRay.direction, reach);
  const k = 1 - Math.exp(-10 * dt);
  if (specCam.distanceToSquared(target) > 100) specCam.copy(target); else specCam.lerp(target, k); // snap when switching
  specLook.lerp(head.clone().add(new THREE.Vector3(fx * 8 - fz * 0.8, -0.9, fz * 8 + fx * 0.8)), specLook.lengthSq() ? k : 1);
  camera.position.copy(specCam); camera.lookAt(specLook);
}
ready = true;
window.blixReady = true; // the loading screen waits for this
// after loading: start straight away, no "click to play" screen
let inGame = false, clockOn = false;
window.blixEnter = async () => {
  inGame = true; window.blixInGame = true;
  overlay.classList.add('hidden');
  startMatch();
  if (locked()) { dragMode = false; return; } // already grabbed by the PLAY click
  try { await document.body.requestPointerLock(); }
  catch { dragMode = true; } // browser wants a click first: play with drag-look until then
};
document.addEventListener('pointerlockerror', () => { if (inGame && !locked()) dragMode = true; });
// first click in game grabs the mouse quietly
document.addEventListener('click', () => {
  if (inGame && !window.blixMenuOpen && !window.blixOver && !locked() && overlay.classList.contains('hidden')) {
    Promise.resolve(document.body.requestPointerLock()).then(() => { dragMode = false; }).catch(() => {});
  }
});
document.getElementById('pz-restart').addEventListener('click', e => {
  e.stopPropagation();
  holes.splice(0).forEach(h => scene.remove(h));
  startMatch();
  resume();
});
document.getElementById('pz-settings').addEventListener('click', e => {
  e.stopPropagation();
  overlay.classList.add('hidden');
  window.blixIngameSettings(() => overlay.classList.remove('hidden')); // back returns to this pause screen
});
document.getElementById('pz-quit').addEventListener('click', e => {
  e.stopPropagation();
  overlay.classList.add('hidden');
  inGame = false; window.blixInGame = false; dragMode = false; cd.stop(); hideOver();
  window.blixShowMenu();
});

// ---- Loop ----
const clock = new THREE.Clock();
const STEPS = 5;
let bob = 0, bobAmt = 0;
const gunBase = gunRoot.position.clone();
// keep the gun on screen for any window shape: centre-right when square, further right on widescreen
function placeGun() {
  const t = THREE.MathUtils.clamp((camera.aspect - 1) / 0.78, 0, 1);
  gunBase.set(-0.07 + 0.1 * t, -0.16, -0.3).add(W.hip);
}
placeGun();
window.addEventListener('resize', placeGun);
// aim-down-sights: the gun slides to the centre so the camera looks along its sights
// Sight alignment is measured from the model itself every frame:
// rear sight = the two rear posts (Object_37/39), front sight = Object_23.
const rearSight = ['Object_37', 'Object_39'].map(n => gun.getObjectByName(n));
const frontSight = [gun.getObjectByName('Object_23')];
const SIGHT_TARGET = new THREE.Vector3(0, -0.004, -0.24); // rear sight sits on the view axis, 24 cm from the eye
const _inv = new THREE.Matrix4(), _m = new THREE.Matrix4(), _v = new THREE.Vector3(), _bb = new THREE.Box3();
function sightTop(meshes) { // top-centre of the sight posts, in gunRoot-local units
  _bb.makeEmpty();
  for (const m of meshes) {
    _m.multiplyMatrices(_inv, m.matrixWorld);
    const pos = m.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) _bb.expandByPoint(_v.fromBufferAttribute(pos, i).applyMatrix4(_m));
  }
  return new THREE.Vector3((_bb.min.x + _bb.max.x) / 2, _bb.max.y, (_bb.min.z + _bb.max.z) / 2);
}
const adsQuat = new THREE.Quaternion(), adsPos = new THREE.Vector3(), hipQuat = new THREE.Quaternion();
const FORWARD = new THREE.Vector3(0, 0, -1);
function computeADS() {
  gunRoot.updateMatrixWorld(true);
  _inv.copy(gunRoot.matrixWorld).invert();
  if (W === pistol) {
    const rear = sightTop(rearSight), front = sightTop(frontSight);
    adsQuat.setFromUnitVectors(front.clone().sub(rear).normalize(), FORWARD); // sight line -> straight ahead
    adsPos.copy(SIGHT_TARGET).sub(rear.applyQuaternion(adsQuat));
  } else if (W.scope) { // sniper: scope on the view axis (the scope overlay takes over once it's up)
    adsQuat.identity();
    sniperRig.updateMatrixWorld(true);
    adsPos.copy(W.adsTarget).sub(W.scopeAt.clone().applyMatrix4(sniperRig.matrixWorld).applyMatrix4(_inv));
  } else { // crossbow: the loaded bolt lines up just under the crosshair
    adsQuat.identity();
    adsPos.copy(W.adsTarget).sub(sightTop([W.bolt]));
  }
}
const gunPos = new THREE.Vector3(), _swapQ = new THREE.Quaternion(), _swapE = new THREE.Euler();
let aimBlend = 0;
function animate() {
  if (window.blixMenuOpen) { clock.getDelta(); return; }
  const dt = Math.min(0.05, clock.getDelta()) / STEPS;
  for (let i = 0; i < STEPS; i++) {
    if (!alive) break;
    if (active() && !cd.frozen) controls(dt);
    updatePlayer(dt);
  }
  // weapon bob + sway
  const hSpeed = Math.hypot(velocity.x, velocity.z);
  // smooth bob: steady step rhythm, amount eased so ground contact flicker at speed can't jitter the gun
  const frameDt = dt * STEPS;
  bobAmt += ((onFloor ? Math.min(hSpeed / 6, 1) : 0) - bobAmt) * Math.min(1, frameDt * 6);
  // footsteps: one step from the sound file every stride on the ground
  airT = onFloor ? 0 : airT + frameDt; // ground contact flickers while running: only count real time in the air
  if (alive && airT < 0.25 && hSpeed > 1.5 && !cd.frozen) {
    stepDist += hSpeed * frameDt;
    if (stepDist > 2.4 && window.blixSfx) { stepDist = 0; stepIdx = (stepIdx + 1 + Math.floor(Math.random() * 5)) % STEP_AT.length;
      window.blixSfx.play('steps', { offset: STEP_AT[stepIdx], duration: 0.4, gain: 0.55 }); }
  } else if (airT >= 0.25) stepDist = 1.6; // after a jump or fall the next step comes quickly
  bob += frameDt * (7 + Math.min(hSpeed, 10) * 0.4) * bobAmt;
  const amt = bobAmt;
  aimBlend += ((aiming && !busy ? 1 : 0) - aimBlend) * Math.min(1, dt * STEPS * 14);
  const sway = 1 - aimBlend * 0.85;
  if (aimBlend > 0.001) computeADS();
  gunPos.lerpVectors(gunBase, adsPos, aimBlend);
  gunRoot.quaternion.slerpQuaternions(hipQuat, adsQuat, aimBlend);
  gunRoot.position.set(gunPos.x + Math.cos(bob) * 0.012 * amt * sway, gunPos.y + Math.abs(Math.sin(bob)) * 0.015 * amt * sway, gunPos.z);
  const scopeAmt = W.scope && alive ? THREE.MathUtils.clamp((aimBlend - 0.55) / 0.3, 0, 1) : 0;
  if (W.scope) W.root.visible = scopeAmt < 0.6; // looking through the scope: the rifle is out of view
  const sw = swapAmount(dt * STEPS); // weapon swap: drop down + tip forward, then rise back in
  if (sw) { gunRoot.position.y -= sw * SWAP_DROP; gunRoot.position.z += sw * 0.05; gunRoot.quaternion.multiply(_swapQ.setFromEuler(_swapE.set(-sw * 0.7, sw * 0.15, sw * 0.3))); }

  const realDt = dt * STEPS;
  W.mixer.update(realDt);
  flashT = Math.max(0, flashT - realDt);
  flash.intensity = flashT > 0 ? 8 : 0;
  flashSprite.material.opacity = flashT > 0 ? 1 : 0;
  flashSprite.rotation.z = Math.random() * Math.PI;
  const sprinting = (keys.ShiftLeft || keys.ShiftRight) && hSpeed > 6 && !aiming;
  camera.fov += ((aiming && alive && !busy ? (W.scope ? 22 : 60) : sprinting && alive ? 83 : 75) - camera.fov) * Math.min(1, realDt * (aiming ? 12 : 6));
  if (alive && nowS() - lastHurt > 4 && health < 100) health = Math.min(100, health + 18 * realDt);
  fx.update(realDt);
  grapple.update(realDt);
  const playing = overlay.classList.contains('hidden');
  if (playing) bots.update(realDt, inGame && phase === 'live');
  for (const r of padRings) { const k = (nowS() * 1.2 + r.id * 0.37) % 1; r.position.y = 0.1 + k * 1.6; r.scale.setScalar(1 - k * 0.4); r.material.opacity = 1 - k; }
  if (lavaTex) { lavaTex.offset.x += realDt * 0.012; lavaTex.offset.y += realDt * 0.007; } // lava flows
  if (waterTex) { waterTex.offset.x += realDt * 0.02; waterTex.offset.y += realDt * 0.011; } // water ripples along
  if (playing && inGame) {
    phaseT += realDt;
    if (phase === 'live' && HUD.timeLeft <= 0) { const b = teamAlive('blue'), r = teamAlive('red'); endRound(b > r ? 'blue' : r > b ? 'red' : null); } // time up: more players left wins
    if (phase === 'end' && phaseT > 4) { if (roundNo >= ROUNDS) matchOver(); else { roundNo++; startRound(); } }
    if (!alive) { deathT += realDt; gunRoot.visible = false; if (deathT > 1.2) spectateCam(realDt); }
  }
  // name tags: teammates always (through walls), enemies when in sight
  const tags = [];
  for (const b of bots.list) {
    if (!b.alive || b === specTarget) continue;
    const pos = bots.headPos(b);
    tags.push({ key: b.name, pos, name: b.name, team: b.team, hp: b.hp, show: b.team === 'blue' || bots.canSee(camera.position, pos) });
  }
  aimAssist(realDt);
  HUD.setTeams([{ alive, me: true }, ...bots.blue.map(b => ({ alive: b.alive }))], bots.red.map(b => ({ alive: b.alive })));
  cd.hold(!overlay.classList.contains('hidden'));
  cd.update(realDt);
  HUD.update(realDt, { health, ammo, reserve, mag: W.mag, reloading, reloadP: reloading ? Math.min(1, (nowS() - reloadT0) / reloadDur) : 0,
    clock: clockOn && playing, dots: bots.dots(), camera, tags, speed: hSpeed, air: !onFloor, hideXh: cd.on || !alive || scopeAmt > 0.2 || !window.blixSettings.crosshair, scope: scopeAmt, aim: aimBlend > 0.5,
    x: camera.position.x, z: camera.position.z, yaw: camera.rotation.y });
  document.getElementById('hud').classList.toggle('lowhp', health <= 35);
  camera.updateProjectionMatrix();

  skyRoot.position.copy(camera.position);
  renderer.render(scene, camera);
  cd.render();
}
renderer.setAnimationLoop(animate);
window.__game = { get padFlight() { return padFlight; }, get onFloor() { return onFloor; }, get lastPad() { return lastPad; }, tp(x, y, z) { padCool = 0; padFlight = 0; player.start.set(x, y + PLAYER_RADIUS + 0.02, z); player.end.set(x, y + EYE_HEIGHT, z); velocity.set(0, 0, 0); camera.position.copy(player.end); }, get feet() { return player.start.y - PLAYER_RADIUS; }, matchOver, setScore(b, p) { scoreBlue = b; scorePink = p; }, octree: worldOctree, bots, me, get phase() { return phase; }, set phase(v) { phase = v; }, get alive() { return alive; }, specStep, teamSpawns, floorPts, get specTarget() { return specTarget; }, endRound, cd, hurt, get health() { return health; }, get hud() { return HUD; }, camera, map, gunRoot, spawn, box, shoot, reload, weapons, switchTo, grapple, get pos() { return player.end.clone(); }, get W() { return W; }, gunBase, gun, THREE, get busy() { return busy; }, set busy(v) { busy = v; }, set aiming(v) { aiming = v; } };
