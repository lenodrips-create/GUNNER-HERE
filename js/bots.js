// 3v3 bots: the provided blocky character wearing the pistol arms + pistol.
// Blue = your team (2 bots + you), Red = enemies (3 bots). Pathfinding on a grid of open floor, hunting, focus fire.
import * as THREE from 'three';
import { Capsule } from 'three/addons/math/Capsule.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const RED_NAMES = ['Zappy', 'Glitch', 'Mango', 'Turbo', 'Bloop', 'Fizz'];
const BLUE_NAMES = ['Kiwi', 'Pixel', 'Noodle', 'Sprocket', 'Waffles', 'Jello'];
const HEIGHT = 1.95, RADIUS = 0.4, HP = 100;
const SHIRT = '#2cf51c', PANTS = '#8f8a8a'; // pistol sleeve green / pistol grey
export const TEAM_COLOR = { blue: 0x16a8ff, red: 0xff2a4f };

export function createBots({ scene, box, octree, enemyGltf, armsGltf, floorPts, sound, prepViewMat, GRAVITY, player, onKill, onHitPlayer, okSpot = null, lavaAt = null, lavaBelow = null, indoor = false, dock = false, teamSize = 3 }) {
  // ---------- arms + pistol, baked from the gun model ----------
  const src = armsGltf.scene; src.updateMatrixWorld(true);
  let armL = null, armR = null, gunMat = null; const gunGeos = [];
  src.traverse(m => {
    if (!m.isMesh) return;
    if (m.name === 'Object_9') return; // spare magazine parked by the left hand
    const g = m.geometry.clone().applyMatrix4(m.matrixWorld);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    gunMat = m.material;
    if (m.name === 'Object_6') armL = g; else if (m.name === 'Object_12') armR = g; else gunGeos.push(g.index ? g.toNonIndexed() : g);
  });
  prepViewMat(gunMat);
  const S = 0.85, THICK = 2.0;
  function prepArm(g) {
    g.computeBoundingBox(); const b = g.boundingBox, c = b.getCenter(new THREE.Vector3());
    g.translate(-c.x, -c.y, -b.max.z).rotateY(Math.PI).scale(S * THICK, S * THICK, S);
    g.computeBoundingBox(); return g.boundingBox.max.z;
  }
  const lenL = prepArm(armL), lenR = prepArm(armR);
  const gunGeo = mergeGeometries(gunGeos);
  gunGeo.translate(0, -0.49, 0.15).rotateY(Math.PI).scale(S, S, S);
  gunGeo.computeBoundingBox();
  const muzzleAt = new THREE.Vector3(0, gunGeo.boundingBox.max.y - 0.2 * S, gunGeo.boundingBox.max.z);
  const SH_R = new THREE.Vector3(-1.18, 0.42, 0.1), SH_L = new THREE.Vector3(1.18, 0.42, 0.1);
  const GRIP = new THREE.Vector3(-0.3, 0.22, 1.6), SUPPORT = new THREE.Vector3(-0.22, 0.16, 1.66);

  // ---------- body ----------
  const tpl = enemyGltf.scene;
  const shirt = new THREE.MeshStandardMaterial({ color: SHIRT, roughness: 0.7, emissive: SHIRT, emissiveIntensity: 0.18 });
  const pants = new THREE.MeshStandardMaterial({ color: PANTS, roughness: 0.75, emissive: PANTS, emissiveIntensity: 0.2 });
  tpl.traverse(m => {
    if (!m.isMesh) return;
    const n = m.material.name;
    if (n === 'material_0') m.material = shirt;
    else if (n === 'material_4' || n === 'material_5') m.material = pants;
    else if (n === 'material_1') { m.material.metalness = 0; m.material.roughness = 0.7; m.material.emissive = new THREE.Color(1, 1, 1); m.material.emissiveMap = m.material.map; m.material.emissiveIntensity = 0.15; }
  });
  for (const n of ['BetterBLOX_Left_Arm_12', 'BetterBLOX_Right_Arm_14']) tpl.getObjectByName(n).visible = false;
  const clips = enemyGltf.animations; // 0 idle, 1 walk, 3 fall
  tpl.updateMatrixWorld(true);
  const tb = new THREE.Box3(); tpl.traverse(m => { if (m.isMesh) { for (let p = m; p; p = p.parent) if (!p.visible) return; tb.expandByObject(m); } });
  const SCALE = HEIGHT / (tb.max.y - tb.min.y), FEET = tb.min.y;

  // outline: a slightly bigger back-face shell in the team colour
  const outlineMats = { blue: new THREE.MeshBasicMaterial({ color: TEAM_COLOR.blue, side: THREE.BackSide }), red: new THREE.MeshBasicMaterial({ color: TEAM_COLOR.red, side: THREE.BackSide }) };
  const shellCache = new Map();
  function shellGeo(geo, grow) {
    const k = geo.uuid + grow; if (shellCache.has(k)) return shellCache.get(k);
    const g = geo.clone(); g.computeBoundingBox(); const b = g.boundingBox, c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3());
    g.translate(-c.x, -c.y, -c.z).scale((s.x + grow) / Math.max(s.x, 1e-3), (s.y + grow) / Math.max(s.y, 1e-3), (s.z + grow) / Math.max(s.z, 1e-3)).translate(c.x, c.y, c.z);
    shellCache.set(k, g); return g;
  }
  function addOutline(mesh, team, grow) { const o = new THREE.Mesh(shellGeo(mesh.geometry, grow), outlineMats[team]); o.raycast = () => {}; mesh.add(o); }

  // ray tests against both faces: some of the map's walls are single-sided, and the stock test lets rays pass through their backs
  const _rv = new THREE.Vector3();
  octree.rayIntersect = function (ray) {
    const tris = this.getRayTriangles(ray, []); let best = false;
    for (const t of tris) { const r = ray.intersectTriangle(t.a, t.b, t.c, false, _rv); if (r) { const d = r.distanceTo(ray.origin); if (!best || d < best.distance) best = { distance: d, triangle: t, position: r.clone() }; } }
    return best;
  };
  // ---------- navigation: every walkable surface (ground, ramps, stairs, raised decks) ----------
  const size = box.getSize(new THREE.Vector3());
  const LONG = size.x >= size.z ? 'x' : 'z', SIDE = LONG === 'x' ? 'z' : 'x';
  const CELL = indoor ? 1.0 : 1.5, NX = Math.floor(size.x / CELL), NZ = Math.floor(size.z / CELL);
  const rr = new THREE.Ray(), dirV = new THREE.Vector3(), DOWN = new THREE.Vector3(0, -1, 0), nrm = new THREE.Vector3(), o3 = new THREE.Vector3();
  const probe = new Capsule(new THREE.Vector3(), new THREE.Vector3(), 0.42); // a bit wider than a bot
  const nodes = [], cols = new Map();
  for (let i = 0; i < NX; i++) for (let j = 0; j < NZ; j++) {
    const x = box.min.x + (i + 0.5) * CELL, z = box.min.z + (j + 0.5) * CELL, col = [];
    let y = box.max.y + 1;
    for (let k = 0; k < 6 && y > box.min.y - 1; k++) { // every layer in this column, top to bottom
      rr.set(o3.set(x, y, z), DOWN); const h = octree.rayIntersect(rr); if (!h) break;
      const p = h.position; h.triangle.getNormal(nrm);
      if ((lavaAt ? nrm.y : Math.abs(nrm.y)) > 0.7) { // flat enough to walk on (~45°); indoor map: must face up (not the top of a ceiling)
        probe.start.set(x, p.y + (indoor ? 1.1 : 0.7), z); probe.end.set(x, p.y + 1.75, z); // indoor map: clear of the next stair step
        if (!octree.capsuleIntersect(probe) && (!okSpot || okSpot(p))) { const nd = { i: nodes.length, p: p.clone(), n: [] }; nd.p.nd = nd; nodes.push(nd); col.push(nd); }
      }
      y = p.y - 0.3;
    }
    cols.set(i * 10000 + j, col);
  }
  function clear(a, b, h) {
    dirV.subVectors(b, a); const d = dirV.length(); dirV.divideScalar(d);
    for (const off of indoor ? [-0.3, 0, 0.3] : [-0.46, 0.46]) { // gaps must fit a bot with room to spare
      const side = new THREE.Vector3(-dirV.z, 0, dirV.x).normalize().multiplyScalar(off);
      rr.set(new THREE.Vector3(a.x, a.y + h, a.z).add(side), dirV);
      const hit = octree.rayIntersect(rr); if (hit && hit.distance < d) return false;
    }
    return true;
  }
  const groundUnder = (a, b) => { // no gap between two neighbouring spots
    rr.set(o3.set((a.x + b.x) / 2, Math.max(a.y, b.y) + 0.8, (a.z + b.z) / 2), DOWN);
    const h = octree.rayIntersect(rr); return h && h.distance < 0.8 + Math.abs(a.y - b.y) / 2 + 0.6 && !(lavaAt && lavaAt(h.position));
  };
  const stairsOk = (a, b) => {
    let prev = a.y; const top = Math.max(a.y, b.y) + 0.9;
    for (let t = 0.2; t <= 1.001; t += 0.2) {
      rr.set(o3.set(a.x + (b.x - a.x) * t, top, a.z + (b.z - a.z) * t), DOWN); const h = octree.rayIntersect(rr);
      if (!h || lavaAt(h.position) || h.triangle.getNormal(nrm).y < 0.5) return false;
      const y = h.position.y; if (Math.abs(y - prev) > 0.6) return false; prev = y;
    }
    return Math.abs(prev - b.y) < 0.3;
  };
  for (let i = 0; i < NX; i++) for (let j = 0; j < NZ; j++) for (const nd of cols.get(i * 10000 + j)) {
    for (const [di, dj] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
      const col = cols.get((i + di) * 10000 + j + dj); if (!col) continue;
      for (const o of col) {
        const dy = Math.abs(o.p.y - nd.p.y), hd = Math.hypot(o.p.x - nd.p.x, o.p.z - nd.p.z);
        if (dy > hd * 0.85 + 0.35) continue; // too steep: wall or ledge
        let g1, c1, c2;
        if (indoor && dy > 0.25) { // stairs: every rise along the way is a climbable step, head room above the top
          const top = Math.max(nd.p.y, o.p.y), A = new THREE.Vector3(nd.p.x, top, nd.p.z), B = new THREE.Vector3(o.p.x, top, o.p.z);
          g1 = stairsOk(nd.p, o.p); c1 = g1 && clear(A, B, 0.7); c2 = c1 && clear(A, B, 1.5);
        } else { g1 = groundUnder(nd.p, o.p); c1 = clear(nd.p, o.p, 0.7); c2 = clear(nd.p, o.p, 1.5); }
        if (g1 && c1 && c2) { nd.n.push(o); o.n.push(nd); }
      }
    }
  }
  // indoor map: floors that don't connect by walking get launch pads (both ways), placed where a clear jump arc joins them
  const pads = [];
  if (indoor) {
    const compOf = new Map(), comps = [];
    for (const st of nodes) { if (compOf.has(st)) continue; const c = [st]; compOf.set(st, comps.length);
      for (let k = 0; k < c.length; k++) for (const nb of c[k].n) if (!compOf.has(nb)) { compOf.set(nb, comps.length); c.push(nb); } comps.push(c); }
    const big = new Set(comps.map((c, i) => i).filter(i => comps[i].length >= 12));
    const segBlocked = (a, b) => { dirV.subVectors(b, a); const d = dirV.length(); if (d < 1e-4) return false; dirV.divideScalar(d); rr.set(a, dirV); const h = octree.rayIntersect(rr); return h && h.distance < d; };
    const arc = (A, B) => { // launch velocity that lands on B, or null if the flight path hits something
      const apex = Math.max(A.y, B.y) + 3.2, vy = Math.sqrt(2 * GRAVITY * (apex - A.y)), T = vy / GRAVITY + Math.sqrt(2 * (apex - B.y) / GRAVITY);
      const vx = (B.x - A.x) / T, vz = (B.z - A.z) / T, side = new THREE.Vector3(-vz, 0, vx).normalize().multiplyScalar(0.5);
      const at = (t, h, s) => new THREE.Vector3(A.x + vx * t + s.x, A.y + vy * t - GRAVITY * t * t / 2 + h, A.z + vz * t + s.z), Z = new THREE.Vector3();
      const sn = side.clone().negate();
      for (let i = 0; i < 30; i++) { const t0 = T * i / 30, t1 = T * (i + 1) / 30;
        for (const [h, s] of [[0.15, Z], [0.6, Z], [1.2, Z], [1.9, Z], [0.3, side], [0.3, sn], [1.4, side], [1.4, sn]]) if (segBlocked(at(t0, h, s), at(t1, h, s))) return null; }
      const v = new THREE.Vector3(vx, vy, vz);
      // fly it for real (player-sized and bot-sized bodies): must land on B, settle there, and not clip anything on the way
      const fly = (rad, hgt) => {
        const stepD = new THREE.Vector3(), cap = new Capsule(new THREE.Vector3(A.x, A.y + rad + 0.08, A.z), new THREE.Vector3(A.x, A.y + hgt - rad, A.z), rad), vel = v.clone(), dt = 1 / 120;
        let landed = -1;
        for (let t = 0; t < T + 1.5; t += dt) {
          vel.y -= GRAVITY * dt; cap.translate(stepD.copy(vel).multiplyScalar(dt));
          const r = octree.capsuleIntersect(cap);
          if (r) {
            if (r.normal.y > 0.5 && vel.y <= 0 && t > T * 0.5) { cap.translate(r.normal.multiplyScalar(r.depth)); if (landed < 0) { landed = t; vel.x *= 0.1; vel.z *= 0.1; } vel.y = 0; }
            else if (landed < 0) return false; // bumped something mid-flight
            else { cap.translate(r.normal.multiplyScalar(r.depth)); vel.addScaledVector(r.normal, -r.normal.dot(vel)); }
          }
          if (landed >= 0 && t > landed + 0.5) break;
        }
        const f = cap.start; return landed >= 0 && Math.hypot(f.x - B.x, f.z - B.z) < 1.0 && Math.abs(f.y - rad - B.y) < 0.4 && !lavaAt(o3.set(f.x, f.y - rad, f.z));
      };
      if (!fly(0.33, 1.7) || !fly(RADIUS, HEIGHT)) return null;
      return { v, T };
    };
    const near = (c, p, minD) => comps[c].filter(n => Math.hypot(n.p.x - p.x, n.p.z - p.z) >= minD && Math.hypot(n.p.x - p.x, n.p.z - p.z) < minD + 1.6 && Math.abs(n.p.y - p.y) < 0.4);
    const cand = [];
    const bigNodes = nodes.filter(n => big.has(compOf.get(n)));
    for (const a of bigNodes) for (const b of bigNodes) {
      const ca = compOf.get(a), cb = compOf.get(b); if (ca >= cb) continue;
      const hd = Math.hypot(a.p.x - b.p.x, a.p.z - b.p.z), dy = Math.abs(a.p.y - b.p.y);
      if (hd < 2.5 || hd > 10 || dy > 14) continue;
      cand.push([hd + dy * 0.35, a, b]);
    }
    cand.sort((u, v) => u[0] - v[0]);
    const root = new Map(); const find = c => { while (root.has(c) && root.get(c) !== c) c = root.get(c); return c; };
    for (const c of big) root.set(c, c);
    let tests = 0;
    for (const [, a, b] of cand) {
      if (tests > 4000) break;
      const ra = find(compOf.get(a)), rb = find(compOf.get(b)); if (ra === rb) continue;
      if (pads.some(pd => pd.p.distanceTo(a.p) < 4.5 || pd.p.distanceTo(b.p) < 4.5 || pd.to.distanceTo(a.p) < 2.5 || pd.to.distanceTo(b.p) < 2.5)) continue;
      const bl = near(compOf.get(b), b.p, 2.2), al = near(compOf.get(a), a.p, 2.2); if (!bl.length || !al.length) continue;
      tests++;
      const ab = arc(a.p, bl[0].p), ba = ab && arc(b.p, al[0].p); if (!ab || !ba) continue;
      pads.push({ p: a.p.clone(), to: bl[0].p.clone(), v: ab.v, T: ab.T }, { p: b.p.clone(), to: al[0].p.clone(), v: ba.v, T: ba.T });
      a.n.push(bl[0]); b.n.push(al[0]); a.pad = b.pad = true;
      root.set(ra, rb);
    }
  }
  // keep the biggest connected area (rooftops nobody can walk to are left out)
  let main = [];
  { const seen = new Set();
    for (const st of nodes) { if (seen.has(st)) continue; const comp = [st]; seen.add(st);
      for (let k = 0; k < comp.length; k++) for (const nb of comp[k].n) if (!seen.has(nb)) { seen.add(nb); comp.push(nb); }
      if (comp.length > main.length) main = comp; } }
  const GROUND = dock && main.length ? [...main.map(n => n.p.y)].sort((a, b) => a - b)[main.length >> 1] + 0.6 : box.min.y + 0.6; // dock: the quay level
  const nearestNode = (v, mustSee = false) => { // closest walkable spot; for a start point, one the bot can actually walk straight to
    const top = [];
    for (const nd of main) {
      const d = (nd.p.x - v.x) ** 2 + (nd.p.z - v.z) ** 2 + ((nd.p.y - v.y) * 2) ** 2;
      if (top.length < 6 || d < top[top.length - 1][0]) { top.push([d, nd]); top.sort((a, b) => a[0] - b[0]); if (top.length > 6) top.pop(); }
    }
    if (mustSee) for (const [, nd] of top) if (nd.p.distanceToSquared(v) < 0.25 || clear(v, nd.p, 0.7)) return nd;
    return top.length ? top[0][1] : null;
  };
  const noise = (seed, i) => (Math.imul(seed ^ (i * 2654435761), 1597334677) >>> 0) / 4294967296;
  function findPath(from, to, seed = 0, avoid = null) { // A* on a binary heap; seeded noise so each bot prefers its own route
    const a = nearestNode(from, true), b = nearestNode(to); if (!a || !b) return [];
    const g = new Map([[a, 0]]), came = new Map(), closed = new Set(), heap = [[a.p.distanceTo(b.p), a]];
    const push = it => { heap.push(it); let k = heap.length - 1; while (k) { const q = (k - 1) >> 1; if (heap[q][0] <= heap[k][0]) break; [heap[q], heap[k]] = [heap[k], heap[q]]; k = q; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k;
      if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
    while (heap.length) {
      const cur = pop()[1];
      if (closed.has(cur)) continue;
      if (cur === b) { const path = [cur.p]; let c = cur; while (came.has(c)) { c = came.get(c); path.unshift(c.p); } return path; }
      closed.add(cur);
      for (const nb of cur.n) {
        if (closed.has(nb) || (avoid && avoid.has(nb))) continue;
        const ng = g.get(cur) + cur.p.distanceTo(nb.p) * (1 + 0.9 * noise(seed, nb.i));
        if (!g.has(nb) || ng < g.get(nb)) { g.set(nb, ng); came.set(nb, cur); push([ng + nb.p.distanceTo(b.p), nb]); }
      }
    }
    return [b.p];
  }
  // each round every bot gets its own lane across the map (left / middle / right), some take the high ground
  const along = p => (p[LONG] - box.min[LONG]) / size[LONG], across = p => (p[SIDE] - box.min[SIDE]) / size[SIDE];
  const high = main.filter(nd => nd.p.y > GROUND + 1);
  function pickVia(b) {
    const inLane = nd => Math.abs(across(nd.p) - (0.5 + b.lane * 0.32)) < 0.17 && along(nd.p) > 0.28 && along(nd.p) < 0.72;
    let cand = b.goHigh ? high.filter(inLane) : [];
    if (!cand.length) cand = main.filter(inLane);
    if (!cand.length) cand = main;
    return cand[(Math.random() * cand.length) | 0].p;
  }

  // ---------- fx ----------
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), zAxis = new THREE.Vector3(0, 0, 1);
  const qInv = new THREE.Quaternion(), qT = new THREE.Quaternion(), ray = new THREE.Ray();
  const tracers = [];
  function tracer(a, b, color) {
    let t = tracers.find(t => t.life <= 0);
    if (!t) {
      const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
      t = { line: new THREE.Line(geo, new THREE.LineBasicMaterial({ transparent: true })), life: 0 };
      t.line.frustumCulled = false; scene.add(t.line); tracers.push(t);
    }
    const p = t.line.geometry.attributes.position; p.setXYZ(0, a.x, a.y, a.z); p.setXYZ(1, b.x, b.y, b.z); p.needsUpdate = true;
    t.line.material.color.set(color); t.life = 0.09; t.line.visible = true;
  }

  // ---------- build ----------
  function build(team, name) {
    const model = tpl.clone(true);
    const root = new THREE.Group(); root.add(model); root.scale.setScalar(SCALE);
    model.position.y = -FEET;
    const flashMats = [];
    model.traverse(m => {
      if (!m.isMesh) return;
      m.castShadow = true;
      if (m.material === shirt || m.material === pants) { m.material = m.material.clone(); flashMats.push(m.material); }
    });
    const bodyMeshes = []; model.traverse(m => { if (m.isMesh) { for (let p = m; p && p !== model; p = p.parent) if (!p.visible) return; bodyMeshes.push(m); } });
    bodyMeshes.forEach(m => addOutline(m, team, 0.14));
    const torso = model.getObjectByName('BetterBLOX_Torso_8'), head = model.getObjectByName('BetterBLOX_Head_10');
    const rig = new THREE.Group(); root.add(rig);
    const mk = (geo, mat) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; rig.add(m); return m; };
    const aR = mk(armR, gunMat), aL = mk(armL, gunMat), gun = mk(gunGeo, gunMat);
    [aR, aL].forEach(a => addOutline(a, team, 0.12));
    const place = (arm, sh, to, len) => { tmp.subVectors(to, sh); arm.position.copy(sh); arm.quaternion.setFromUnitVectors(zAxis, tmp.clone().normalize()); arm.scale.set(1, 1, tmp.length() / len); };
    gun.position.copy(GRIP); place(aR, SH_R, GRIP, lenR); place(aL, SH_L, SUPPORT, lenL);
    const muzzle = new THREE.Object3D(); muzzle.position.copy(GRIP).add(muzzleAt); rig.add(muzzle);
    const flash = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.7), new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
    flash.raycast = () => {}; muzzle.add(flash);
    root.updateMatrixWorld(true);
    const rootQInv = root.getWorldQuaternion(new THREE.Quaternion()).invert();
    const torsoQ0 = rootQInv.clone().multiply(torso.getWorldQuaternion(new THREE.Quaternion())).invert();
    scene.add(root);
    const mixer = new THREE.AnimationMixer(model);
    const acts = { idle: mixer.clipAction(clips[0]), walk: mixer.clipAction(clips[1]), fall: mixer.clipAction(clips[3]) };
    acts.idle.play();
    const hitMeshes = [...bodyMeshes, aR, aL, gun];
    return {
      team, name, isBot: true, root, model, rig, torso, head, mixer, acts, cur: 'idle', muzzle, flash, flashMats, torsoQ0, hitMeshes,
      cap: new Capsule(new THREE.Vector3(), new THREE.Vector3(), RADIUS), vel: new THREE.Vector3(), onFloor: false, groundT: 0, moving: false,
      steerT: 0, steerA: 0, steerSide: Math.random() < 0.5 ? -1 : 1, stuckN: 0, detour: null, detourT: 0, fightPathT: 0, noProgT: 0, avoid: new Set(),
      seed: (Math.random() * 1e9) | 0, lane: 0, lastSeenWho: null,
      hp: HP, alive: true, deadT: 0, path: [], pathT: 0, goal: null, stuckT: 0, lastPos: new THREE.Vector3(),
      seeT: Math.random() * 0.2, target: null, targetSeen: false, lastSeen: null, lastSeenT: -99, reactT: 0,
      fireT: 1, strafe: 1, strafeT: 0, hitT: 0, flashT: 0, yaw: 0, aimErr: 0,
      get eye() { return new THREE.Vector3(this.cap.start.x, this.cap.start.y - RADIUS + 1.6, this.cap.start.z); },
      get pos() { return this.cap.start; },
    };
  }
  const blue = BLUE_NAMES.sort(() => Math.random() - 0.5).slice(0, teamSize - 1).map(n => build('blue', n)); // your teammates (none in 1v1)
  const red = RED_NAMES.sort(() => Math.random() - 0.5).slice(0, teamSize).map(n => build('red', n));
  const list = [...blue, ...red];
  // flanking lanes: teammates approach from different sides
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
  function newLanes(team) { // fresh routes every round
    const lanes = shuffle(team === blue ? [-1, 1] : [-1, 0, 1]), hi = (Math.random() * team.length) | 0;
    team.forEach((b, i) => { b.lane = lanes[i]; b.goHigh = i === hi || Math.random() < 0.3; });
  }

  function place(b, p, faceTo) {
    if (b === blue[0]) newLanes(blue); if (b === red[0]) newLanes(red);
    b.cap.start.set(p.x, p.y + RADIUS + 0.05, p.z); b.cap.end.set(p.x, p.y + HEIGHT - RADIUS, p.z);
    b.vel.set(0, 0, 0); b.hp = HP; b.alive = true; b.deadT = 0; b.path = []; b.goal = null; b.target = null; b.lastSeen = null; b.lastSeenT = -99; b.lastSeenWho = null; b.groundT = 0;
    b.root.visible = true; b.root.rotation.set(0, 0, 0); b.root.scale.setScalar(SCALE);
    b.yaw = Math.atan2(faceTo.x - p.x, faceTo.z - p.z);
    b.flashMats.forEach(m => m.emissiveIntensity = 0.18);
    b.lastPos.copy(b.cap.start); b.fireT = 0.6 + Math.random() * 0.6;
    b.via = pickVia(b); b.hunt = null; b.roamT = 0; b.detour = null; b.stuckN = 0; b.stuckT = 0; b.noProgT = 0; b.avoid.clear();
  }

  const ahead = new THREE.Vector3(), sv = new THREE.Vector3();
  const unsafe = p => { rr.set(o3.set(p.x, p.y + 0.5, p.z), DOWN); const h = octree.rayIntersect(rr); return !h || h.distance > 1.25 || lavaAt(h.position); }; // no drops over ~0.75 m (stairs are fine)
  const sn = new THREE.Vector3();
  function stepUp(b, dir) { // stair snap: a step up to 0.55 m just ahead -> lift onto it
    const feet = b.cap.start.y - RADIUS, ax = b.cap.start.x + dir.x * (RADIUS + 0.25), az = b.cap.start.z + dir.z * (RADIUS + 0.25);
    rr.set(o3.set(ax, feet + 0.6, az), DOWN); const h = octree.rayIntersect(rr); if (!h) return false;
    const rise = h.position.y - feet; if (rise < 0.03 || rise > 0.56 || h.triangle.getNormal(sn).y < 0.7) return false;
    b.cap.translate(sv.set(0, rise + 0.02, 0)); if (octree.capsuleIntersect(b.cap)) { b.cap.translate(sv.set(0, -rise - 0.02, 0)); return false; }
    return true;
  }
  function physics(b, dt) {
    const N = 3, h = dt / N;
    b.padT = Math.max(0, (b.padT || 0) - dt); b.padCool = Math.max(0, (b.padCool || 0) - dt);
    if (pads.length && b.onFloor && !b.padCool) for (const pd of pads) {
      if (Math.hypot(pd.p.x - b.cap.start.x, pd.p.z - b.cap.start.z) < 1.0 && Math.abs(b.cap.start.y - RADIUS - pd.p.y) < 0.6) {
        b.vel.copy(pd.v); b.padT = pd.T + 0.15; b.padCool = pd.T + 1.2; b.onFloor = false; b.groundT = 1; b.cap.translate(sv.set(0, 0.06, 0)); break; }
    }
    for (let k = 0; k < N; k++) {
      if (lavaAt && !b.padT) { // never walk (or drift mid-air) off a ledge: no big drops, no lava
        const sp = Math.hypot(b.vel.x, b.vel.z);
        if (sp > 0.05) { ahead.set(b.cap.start.x + b.vel.x / sp * 0.8, b.cap.start.y - RADIUS + 0.1, b.cap.start.z + b.vel.z / sp * 0.8);
          if (unsafe(ahead)) { b.vel.x = 0; b.vel.z = 0; } }
      }
      b.vel.y -= GRAVITY * h;
      if (!b.padT && (!b.moving || !b.onFloor)) { const damp = Math.exp(-(b.onFloor ? 8 : 0.4) * h); b.vel.x *= damp; b.vel.z *= damp; }
      const wasOn = b.onFloor, s0 = b.cap.start.clone(), e0 = b.cap.end.clone();
      b.cap.translate(tmp.copy(b.vel).multiplyScalar(h));
      const r = octree.capsuleIntersect(b.cap);
      b.onFloor = false;
      if (r && lavaAt && wasOn && r.normal.y < 0.5 && Math.hypot(b.vel.x, b.vel.z) > 0.3) { // stairs
        const vx = b.vel.x, vz = b.vel.z; b.cap.start.copy(s0); b.cap.end.copy(e0);
        if (stepUp(b, tmp.set(vx, 0, vz).normalize())) { b.onFloor = true; b.vel.y = 0; continue; }
        b.cap.translate(tmp.set(vx, b.vel.y, vz).multiplyScalar(h));
      }
      if (r) {
        b.onFloor = r.normal.y > 0.5;
        if (b.onFloor && b.padT && b.vel.y <= 0) { b.padT = 0; b.vel.x *= 0.1; b.vel.z *= 0.1; } // stick the landing
        if (!b.onFloor) b.vel.addScaledVector(r.normal, -r.normal.dot(b.vel)); else b.vel.y = Math.max(0, b.vel.y);
        if (r.depth >= 1e-10) b.cap.translate(r.normal.multiplyScalar(r.depth));
      }
    }
    b.groundT = b.onFloor ? 0 : b.groundT + dt;
    if (b.cap.start.y < box.min.y - 30 || (lavaAt && lavaAt(o3.set(b.cap.start.x, b.cap.start.y - 0.42, b.cap.start.z)))) kill(b, null); // fell out / lava
  }
  const grounded = b => b.groundT < 0.15;
  function anim(b, name) { if (b.cur === name) return; b.acts[b.cur].fadeOut(0.15); b.acts[name].reset().fadeIn(0.15).play(); b.cur = name; }
  const angleTo = (a, c) => { let d = c - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };

  // everyone who can fight: the bots plus you (blue)
  const fighters = () => [player, ...list];
  const foes = b => fighters().filter(f => f.team !== b.team && f.alive);
  function canSee(fromEye, toEye) {
    const d = tmp2.subVectors(toEye, fromEye), dist = d.length();
    ray.set(fromEye, d.divideScalar(dist));
    const h = octree.rayIntersect(ray);
    return !h || h.distance > dist - 0.4;
  }

  function kill(b, by) {
    if (!b.alive) return;
    b.alive = false; b.deadT = 0; b.hp = 0;
    onKill(by, b);
  }
  function damageBot(b, dmg, by) {
    if (!b.alive) return false;
    b.hp -= dmg; b.hitT = 0.12;
    if (by && b.alive) { b.target = by; b.lastSeen = by.eye.clone(); b.lastSeenT = performance.now() / 1000; b.reactT = Math.min(b.reactT, 0.15); } // turn on whoever shot them
    if (b.hp <= 0) { kill(b, by); return true; }
    return false;
  }

  function fire(b, t) {
    b.muzzle.getWorldPosition(tmp2);
    const te = t.eye, dist = tmp2.distanceTo(te);
    const tSpeed = t.isBot ? Math.hypot(t.vel.x, t.vel.z) : player.speed;
    const still = Math.hypot(b.vel.x, b.vel.z) < 1 ? 0.08 : 0;
    const red = b.team === 'red'; // the enemy team aims a bit worse than your teammates
    const chance = THREE.MathUtils.clamp((red ? 0.68 : 0.86) - dist / (red ? 95 : 120) - tSpeed * (red ? 0.026 : 0.018) + still, red ? 0.2 : 0.35, red ? 0.75 : 0.92);
    const hit = Math.random() < chance, head = hit && Math.random() < (red ? 0.12 : 0.22);
    const to = te.clone().add(new THREE.Vector3(0, head ? 0.05 : -0.45, 0));
    if (!hit) to.add(new THREE.Vector3((Math.random() - .5) * 2, (Math.random() - .3) * 1.3, (Math.random() - .5) * 2));
    tracer(tmp2, to, b.team === 'blue' ? 0x66ccff : 0xff4f6e);
    b.flashT = 0.06;
    sound('eshot', Math.max(0.12, 1 - player.eye.distanceTo(tmp2) / 50));
    if (!hit) return;
    const dmg = Math.round((12 + Math.random() * 4) * (head ? 1.8 : 1));
    if (t.isBot) damageBot(t, dmg, b);
    else onHitPlayer(dmg, b, tmp2.clone());
  }

  const ROT = [0, 0.45, -0.45, 0.9, -0.9, 1.4, -1.4, 2.0, -2.0, 2.6, -2.6];
  const fo = new THREE.Vector3(), fd = new THREE.Vector3(), fn = new THREE.Vector3();
  function feel(b, x, z, slope, len) { // is the way ahead open? (knee-ish both shoulders, and head height)
    const fx = b.cap.start.x, fy = b.cap.start.y - RADIUS, fz = b.cap.start.z;
    fd.set(x, slope, z).normalize();
    for (const [h, off] of [[0.7, -0.38], [0.7, 0.38], [1.5, 0]]) {
      rr.set(fo.set(fx - z * off, fy + h, fz + x * off), fd);
      const hit = octree.rayIntersect(rr);
      if (hit && hit.distance < len) { hit.triangle.getNormal(fn); if (Math.abs(fn.y) < 0.6) return false; } // walls count, ramps/floors don't
    }
    return true;
  }
  function steer(b, move, slope, dt) { // turn the wanted direction just enough to get round obstacles
    const len = Math.hypot(move.x, move.z); if (len < 1e-4) return true;
    const x = move.x / len, z = move.z / len;
    b.steerT -= dt;
    if (b.steerT <= 0) {
      b.steerT = 0.1;
      b.steerA = null;
      for (const r of ROT) {
        const a = r * b.steerSide, c = Math.cos(a), s = Math.sin(a);
        if (feel(b, x * c + z * s, -x * s + z * c, r ? 0 : slope, 1.8)) { b.steerA = a; if (r) b.steerSide = Math.sign(a) || 1; break; }
      }
    }
    if (b.steerA === null) return false; // boxed in
    const c = Math.cos(b.steerA), s = Math.sin(b.steerA);
    move.set((x * c + z * s) * len, 0, (-x * s + z * c) * len);
    return b.steerA === 0;
  }
  function think(b, dt, now) {
    // perception: pick the closest foe in sight (sticky on the current target)
    b.seeT -= dt;
    if (b.seeT <= 0) {
      b.seeT = 0.15 + Math.random() * 0.1;
      const eye = b.eye; let best = null, bd = 1e9;
      for (const f of foes(b)) {
        const d = f.eye.distanceTo(eye); if (d > 90) continue;
        if (!canSee(eye, f.eye)) continue;
        const score = d - (f === b.target ? 6 : 0) - (f === player ? 2 : 0);
        if (score < bd) { bd = score; best = f; }
      }
      if (best) {
        if (best !== b.target || !b.targetSeen) b.reactT = 0.14 + Math.random() * 0.13; // reaction time on a new sighting
        b.target = best; b.targetSeen = true; b.lastSeen = best.eye.clone(); b.lastSeenT = now; b.lastSeenWho = best;
      } else b.targetSeen = false;
      if (b.target && !b.target.alive) { b.target = null; b.targetSeen = false; }
      if (b.lastSeenWho && !b.lastSeenWho.alive) { b.lastSeen = null; b.lastSeenWho = null; } // they're gone: go find someone else
    }
    const feet = tmp.set(b.cap.start.x, b.cap.start.y - RADIUS, b.cap.start.z).clone();
    const move = new THREE.Vector3(); let faceYaw = b.yaw, speed = 7.2;
    if (b.target && b.targetSeen) {
      // fight: face, strafe, hold a good range, fire after reacting
      const te = b.target.eye, flat = new THREE.Vector3(te.x - feet.x, 0, te.z - feet.z); const dist = flat.length(); flat.normalize();
      faceYaw = Math.atan2(flat.x, flat.z);
      b.strafeT -= dt;
      if (b.strafeT <= 0) { b.strafeT = 0.35 + Math.random() * 0.8; b.strafe = Math.random() < 0.5 ? -1 : 1; if (!lavaBelow && grounded(b) && Math.random() < 0.22) b.vel.y = 7; } // no hopping around lava
      move.copy(flat).cross(up).multiplyScalar(b.strafe * 0.85);
      if (!feel(b, move.x, move.z, 0, 1.4)) { b.strafe *= -1; move.negate(); } // wall on that side: strafe the other way
      if (dist > 15) { // push in, following the walkable route
        b.fightPathT -= dt;
        if (b.fightPathT <= 0 || !b.path.length) { b.fightPathT = 0.8; b.path = findPath(feet, b.target.pos, b.seed, b.avoid); }
        while (b.path.length && Math.hypot(b.path[0].x - feet.x, b.path[0].z - feet.z) < 1.1 && Math.abs(b.path[0].y - feet.y) < 1.4) b.path.shift();
        const wp = b.path[0]; if (wp) move.add(tmp2.set(wp.x - feet.x, 0, wp.z - feet.z).normalize()); else move.add(flat);
      } else if (dist < 6) move.addScaledVector(flat, -0.7); // keep a little room
      speed = 6.2;
      b.reactT -= dt; b.fireT -= dt;
      if (b.reactT <= 0 && b.fireT <= 0 && Math.abs(angleTo(b.yaw, faceYaw)) < 0.35) { b.fireT = 0.3 + Math.random() * 0.18; fire(b, b.target); }
      if (dist <= 15) b.path = [];
    } else {
      // hunt: last place a foe was seen, otherwise the nearest living foe
      let goal = null;
      if (b.via && Math.hypot(b.via.x - feet.x, b.via.z - feet.z) < 2.5 && Math.abs(b.via.y - feet.y) < 1.5) b.via = null; // reached its route point
      if (b.lastSeen && now - b.lastSeenT < 7) { goal = b.lastSeen; b.via = null; }
      else if (b.via) goal = b.via; // first push through its own lane
      else { // then hunt, spreading out over the enemies instead of all chasing the same one
        b.roamT -= dt;
        let bd = 1e9; b.hunt = null;
        for (const f of foes(b)) {
          const chasers = list.filter(o => o !== b && o.alive && o.team === b.team && o.hunt === f).length;
          const d = f.pos.distanceTo(b.pos) + chasers * 25; if (d < bd) { bd = d; b.hunt = f; }
        }
        goal = b.hunt && b.hunt.pos;
        if (b.roamT <= 0) { b.roamT = 9 + Math.random() * 6; if (Math.random() < 0.35) { b.lane = [-1, 0, 1][(Math.random() * 3) | 0]; b.via = pickVia(b); } } // now and then swing round another way
      }
      if (goal) {
        b.pathT -= dt;
        if (b.pathT <= 0 || !b.path.length) {
          b.pathT = 1.2 + Math.random() * 0.6;
          // far away: head for a point off to this bot's side of the target so the team spreads out and flanks
          let aim = goal; const dx = goal.x - feet.x, dz = goal.z - feet.z, d = Math.hypot(dx, dz);
          if (d > 14 && b.lane && goal !== b.via) aim = new THREE.Vector3(goal.x - dz / d * b.lane * Math.min(14, d * 0.45), goal.y, goal.z + dx / d * b.lane * Math.min(14, d * 0.45));
          b.path = findPath(feet, aim, b.seed, b.avoid);
        }
        while (b.path.length && Math.hypot(b.path[0].x - feet.x, b.path[0].z - feet.z) < 1.1 && Math.abs(b.path[0].y - feet.y) < 1.4) b.path.shift();
        const wp = b.path[0] || goal;
        move.set(wp.x - feet.x, 0, wp.z - feet.z);
        if (move.lengthSq() < 1 && b.lastSeen === goal) b.lastSeen = null; // got there, nobody home
        b.slope = (wp.y - feet.y) / Math.max(0.5, Math.hypot(move.x, move.z));
        move.normalize();
      }
    }
    for (const o of list) { // don't bunch up
      if (o === b || !o.alive || o.team !== b.team) continue;
      const sx = b.cap.start.x - o.cap.start.x, sz = b.cap.start.z - o.cap.start.z, sd = Math.hypot(sx, sz);
      if (sd < 3 && sd > 1e-3) move.add(tmp2.set(sx / sd, 0, sz / sd).multiplyScalar((3 - sd) * 0.6));
    }
    if (b.detour) { // working round something it got stuck on
      b.detourT -= dt;
      move.set(b.detour.x - feet.x, 0, b.detour.z - feet.z);
      if (b.detourT <= 0 || move.lengthSq() < 1) { b.detour = null; b.pathT = 0; b.fightPathT = 0; } else move.normalize();
    }
    if (move.lengthSq() > 1e-4) {
      const open = steer(b, move, b.target && b.targetSeen ? 0 : (b.slope || 0), dt);
      if (!(b.target && b.targetSeen)) faceYaw = Math.atan2(move.x, move.z); // look where it's going
      if (!open && b.steerA === null) move.set(0, 0, 0);
    }
    b.slope = 0;
    b.yaw += angleTo(b.yaw, faceYaw) * Math.min(1, dt * 14);
    b.moving = move.lengthSq() > 1e-4;
    if (b.moving && grounded(b)) {
      move.normalize().multiplyScalar(speed);
      const k = Math.min(1, dt * 12);
      b.vel.x += (move.x - b.vel.x) * k; b.vel.z += (move.z - b.vel.z) * k;
    }
    // stuck = trying to move but not getting anywhere: hop, then back off and go round
    if (b.moving && grounded(b) && Math.hypot(b.vel.x, b.vel.z) < 1.5) b.stuckT += dt; else b.stuckT = Math.max(0, b.stuckT - dt);
    if (b.lastPos.distanceTo(b.cap.start) > 2) { b.lastPos.copy(b.cap.start); b.stuckN = 0; b.noProgT = 0; }
    else if (b.moving && !(b.target && b.targetSeen)) b.noProgT += dt; // busy but going nowhere (sliding back and forth on a wall)
    if (b.noProgT > 2.2) { // that bit of the route doesn't work: block it for this bot and go round
      b.noProgT = 0; b.stuckT = 1;
      for (const wp of b.path.slice(0, 2)) if (wp.nd) b.avoid.add(wp.nd);
      if (b.avoid.size > 40) b.avoid.clear();
    }
    if (b.stuckT > 0.45 && grounded(b)) {
      b.stuckT = 0; b.stuckN++; b.pathT = 0; b.fightPathT = 0; b.steerSide *= -1; b.steerT = 0;
      if (b.stuckN === 1 && !lavaBelow) b.vel.y = 7.5; // try hopping over it (not near lava)
      else { // pick a nearby open spot it can see and go there first
        const cands = main.filter(nd => { const d = nd.p.distanceTo(feet); return d > 3 && d < 9; });
        for (let k = 0; k < 12 && cands.length; k++) {
          const nd = cands[(Math.random() * cands.length) | 0];
          if (clear(feet, nd.p, 0.7) && clear(feet, nd.p, 1.5)) { b.detour = nd.p; b.detourT = 1.6; break; }
        }
        if (b.stuckN > 3) { b.via = null; b.stuckN = 0; } // give up on that route
      }
    }
  }

  return {
    pads,
    navPts: main.map(n => n.p), // every walkable spot in the main connected area
    list, blue, red,
    place,
    raycast(r, team = 'red') { // your shot: nearest bot of that team along the ray
      const rc = new THREE.Raycaster(r.origin, r.direction, 0, 250);
      let best = null;
      for (const b of list) {
        if (!b.alive || b.team !== team) continue;
        const h = rc.intersectObjects(b.hitMeshes, false)[0];
        if (h && (!best || h.distance < best.distance)) best = { bot: b, distance: h.distance, point: h.point, head: h.object.parent && h.object.parent.parent === b.head };
      }
      return best;
    },
    damage: damageBot,
    canSee,
    headPos(b) { return b.head.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0.55, 0)); },
    dots() { return list.filter(b => b.alive && (b.team === 'blue' || b.targetSeen)).map(b => ({ x: b.cap.start.x, z: b.cap.start.z, team: b.team })); }, // enemies show while they're in a fight
    update(dt, active) {
      const now = performance.now() / 1000;
      for (const t of tracers) { t.life -= dt; t.line.material.opacity = Math.max(0, t.life / 0.09); if (t.life <= 0) t.line.visible = false; }
      for (const b of list) {
        if (!b.alive) { // tip over, flash, vanish: out until the next round
          b.deadT += dt;
          b.root.rotation.x = -Math.min(1, b.deadT / 0.35) * Math.PI / 2;
          b.root.scale.setScalar(SCALE * Math.max(0.001, 1 - Math.max(0, b.deadT - 0.9) / 0.4));
          b.flashMats.forEach(m => m.emissiveIntensity = 1.2);
          if (b.deadT > 1.3) b.root.visible = false;
          continue;
        }
        if (active) think(b, dt, now); else { b.moving = false; }
        physics(b, dt);
        const hs = Math.hypot(b.vel.x, b.vel.z);
        anim(b, b.groundT > 0.25 ? 'fall' : hs > 0.8 ? 'walk' : 'idle');
        b.acts.walk.timeScale = THREE.MathUtils.clamp(hs / 5.2, 0.9, 1.45); // the walk cycle, a touch quicker
        b.root.position.set(b.cap.start.x, b.cap.start.y - RADIUS, b.cap.start.z);
        b.root.rotation.y = b.yaw;
        b.mixer.update(dt);
        b.root.updateMatrixWorld(true);
        qInv.copy(b.root.getWorldQuaternion(qT)).invert();
        b.rig.quaternion.copy(qInv.multiply(b.torso.getWorldQuaternion(qT))).multiply(b.torsoQ0);
        b.rig.position.copy(b.root.worldToLocal(b.torso.getWorldPosition(tmp)));
        b.hitT = Math.max(0, b.hitT - dt);
        b.flashMats.forEach(m => m.emissiveIntensity = b.hitT > 0 ? 1.4 : 0.18);
        b.flashT = Math.max(0, b.flashT - dt);
        b.flash.material.opacity = b.flashT > 0 ? 1 : 0; b.flash.rotation.z = Math.random() * 3;
      }
    },
  };
}
