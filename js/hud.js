// In-game HUD (vector, scales with the window). Layout follows the provided HUD mock-up.
import * as THREE from 'three';

const GUN_SVG = `<svg viewBox="0 0 220 120" class="hud-gun" aria-hidden="true">
  <path d="M22 26h118l6-10h18v10h40v20h-18l-4 8H120l-4 6h-10l-10 52H62l10-48-6-4H40l-6-10H22z" fill="#fff" stroke="#0b0b10" stroke-width="7" stroke-linejoin="round" paint-order="stroke"/>
  <path d="M100 58c0 8 6 12 14 12" fill="none" stroke="#0b0b10" stroke-width="6" stroke-linecap="round"/>
  <rect x="44" y="34" width="60" height="5" rx="2" fill="#c9cbe0"/></svg>`;
const GRENADE_SVG = `<svg viewBox="0 0 100 100" class="hud-nade" aria-hidden="true">
  <defs><radialGradient id="ng" cx=".38" cy=".38" r=".7"><stop offset="0" stop-color="#fff"/><stop offset=".55" stop-color="#e9ecff"/><stop offset="1" stop-color="#9aa3d6"/></radialGradient></defs>
  <circle cx="64" cy="22" r="11" fill="none" stroke="#0b0b10" stroke-width="10"/><circle cx="64" cy="22" r="11" fill="none" stroke="#ffd000" stroke-width="5"/>
  <path d="M36 18h24l4 14H32z" fill="#fff" stroke="#0b0b10" stroke-width="6" stroke-linejoin="round" paint-order="stroke"/>
  <path d="M58 20l22 8-4 10-20-6z" fill="#fff" stroke="#0b0b10" stroke-width="6" stroke-linejoin="round" paint-order="stroke"/>
  <circle cx="47" cy="62" r="30" fill="url(#ng)" stroke="#0b0b10" stroke-width="7"/>
  <path d="M22 62h50M47 33v58" stroke="#8d95c8" stroke-width="4" opacity=".7"/>
  <ellipse cx="37" cy="50" rx="8" ry="5" fill="#fff" transform="rotate(-35 37 50)"/></svg>`;

const SLOT_GUN_SVG = `<svg viewBox="0 0 120 80" class="hud-slotgun" aria-hidden="true">
  <defs><linearGradient id="sg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#d9e4ff"/></linearGradient></defs>
  <path d="M8 14h78l4-7h12v7h10v16h-14l-3 6H62l-4 4h-6l-8 34H22l8-32-5-3H14l-6-8z" fill="url(#sg)" stroke="#0b0b10" stroke-width="6" stroke-linejoin="round" paint-order="stroke"/>
  <path d="M56 38c0 6 4 9 10 9" fill="none" stroke="#0b0b10" stroke-width="5" stroke-linecap="round"/>
  <rect x="20" y="19" width="42" height="4" rx="2" fill="#16a8ff"/><circle cx="96" cy="22" r="3" fill="#ff1f8f"/></svg>`;

// weapon icon (from the provided artwork); one place to swap it
const GUN_ICON = (cls = '', src = 'images/gun-icon.webp') => `<img class="gi ${cls}" src="${src}" alt="" draggable="false">`;

export function createHUD({ renderer, scene, map, box, cutY = null }) {
  const root = document.getElementById('hud');
  // outlined frame: black edge, coloured band, dark fill (same build as the mock-up)
  const frame = (pts, w, h, band, fill = '#15151f') => `<svg class="frm" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true">
    <polygon points="${pts}" fill="#0b0b10" stroke="#0b0b10" stroke-width="16" stroke-linejoin="round"/>
    <polygon points="${pts}" fill="${fill}" stroke="${band}" stroke-width="8" stroke-linejoin="round"/></svg>`;
  root.innerHTML = `
    <div class="h-tl"><div class="mm"><canvas width="300" height="300"></canvas><svg class="mm-arrow" viewBox="0 0 60 60"><path d="M30 6 52 50 30 40 8 50z" fill="#16a3ff" stroke="#0b0b10" stroke-width="5" stroke-linejoin="round"/></svg>
      <div class="mm-n">N</div><div class="mm-n mm-s">E</div><div class="mm-n mm-s">S</div><div class="mm-n mm-s">W</div></div></div>
    <div class="h-tc"><div class="sc">
      <svg viewBox="0 0 640 112" width="640" height="112" aria-hidden="true">
        <polygon points="160,14 480,14 480,96 160,96" fill="#15151f" stroke="#0b0b10" stroke-width="7" stroke-linejoin="round"/>
        <polygon points="8,6 172,6 214,100 46,100" fill="#13a6f5" stroke="#0b0b10" stroke-width="7" stroke-linejoin="round"/>
        <polygon points="468,6 632,6 594,100 426,100" fill="#ff1f8f" stroke="#0b0b10" stroke-width="7" stroke-linejoin="round"/>
        <polygon points="16,12 166,12 172,24 22,24" fill="#fff" opacity=".18"/><polygon points="474,12 624,12 619,24 469,24" fill="#fff" opacity=".18"/></svg>
      <span class="sc-b" id="h-blue">0</span><span class="sc-t" id="h-time">2:00</span><span class="sc-p" id="h-pink">0</span></div>
      <div class="pips pb" id="h-pb"></div><div class="pips pp" id="h-pp"></div><div class="rnd" id="h-rnd">ROUND 1</div></div>
    <div class="h-tr"><div class="feed" id="h-feed"></div></div>
    <div class="h-r"><div class="slot sel">${frame('14,8 146,8 132,96 0,96', 154, 104, '#13a6f5')}<div class="slot-in">${GUN_ICON('hud-slotgun')}<i>1</i></div></div>
      <div class="slot s2">${frame('14,8 146,8 132,96 0,96', 154, 104, '#13a6f5')}<div class="slot-in">${GUN_ICON('hud-slotgun', 'images/bow-icon.webp')}<i>2</i></div></div>
      <div class="slot s3">${frame('14,8 146,8 132,96 0,96', 154, 104, '#13a6f5')}<div class="slot-in">${GUN_ICON('hud-slotgun', 'images/sniper-icon.webp')}<i>3</i></div></div></div>
    <div class="h-bl"><div class="hp">${frame('30,8 226,8 246,40 520,40 494,112 8,112', 528, 120, '#ff1f8f')}
      <span class="hp-n"><svg viewBox="0 0 40 40"><path d="M14 4h12v10h10v12H26v10H14V26H4V14h10z" fill="#fff" stroke="#0b0b10" stroke-width="4" stroke-linejoin="round" paint-order="stroke"/></svg><span id="h-hp">100</span></span>
      <span class="hp-bar">${'<i><b></b></i>'.repeat(5)}</span></div></div>
    <div class="h-br"><div class="am">${frame('30,38 238,38 258,8 520,8 494,124 8,124', 528, 132, '#ff1f8f')}
      <span class="am-n"><b id="h-mag">12</b><small>/</small><small id="h-res">48</small></span>${GUN_ICON('hud-gun')}<span class="am-name">PISTOL</span>
      <span class="am-rl"><b></b></span></div></div>
    <div class="xh" id="h-xh"><i class="u"></i><i class="d"></i><i class="l"></i><i class="r"></i><i class="c"></i></div>
    <div class="hm" id="h-hm"><i></i><i></i><i></i><i></i></div>
    <div class="elims" id="h-elims"></div>
    <div class="hint" id="h-hint">RELOAD <kbd>R</kbd></div>
    <div class="speed" id="h-speed"></div>
    <div class="scope" id="h-scope"><svg viewBox="-100 -100 200 200" aria-hidden="true">
      <circle r="99" fill="none" stroke="#05060c" stroke-width="4"/>
      <path d="M-99 0H-30M30 0H99M0 30V99" stroke="#05060c" stroke-width="3.2"/>
      <path d="M-30 0H30M0 -99V30" stroke="#05060c" stroke-width=".7"/>
      ${[-20, -10, 10, 20].map(v => `<circle cx="${v}" r="1.3" fill="#05060c"/><circle cy="${v}" r="1.3" fill="#05060c"/>`).join('')}
      <circle r="1.1" fill="#ff2a4f"/></svg></div>
    <div class="dmg" id="h-dmg"></div>
    <div class="tags" id="h-tags"></div>
    <div class="dir" id="h-dir"></div>
    <div class="banner" id="h-banner"><b></b><small></small></div>
    <div class="h-bc"><div class="spec" id="h-spec">
      <div class="sp-tab">SPECTATING</div>
      <div class="sp-row"><button class="sp-arr l" id="h-sprev" aria-label="Previous player"></button><div class="sp-name" id="h-sname"></div><button class="sp-arr r" id="h-snext" aria-label="Next player"></button></div>
      <div class="sp-keys"><kbd>Q</kbd> PREV <span>|</span> NEXT <kbd>E</kbd></div></div></div>`;
  const $ = id => document.getElementById(id);
  const scopeEl = $('h-scope');
  const fit = () => document.documentElement.style.setProperty('--hk', Math.min(innerWidth / 1672, innerHeight / 941).toFixed(4));
  addEventListener('resize', fit); fit();

  // ---------- minimap: top-down height render of the map, drawn rotating around the player ----------
  const size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
  const PX_PER_M = 8, W = Math.ceil(size.x * PX_PER_M), H = Math.ceil(size.z * PX_PER_M);
  const cam = new THREE.OrthographicCamera(-size.x / 2, size.x / 2, size.z / 2, -size.z / 2, 0.1, size.y + 50);
  cam.position.set(center.x, box.max.y + 20, center.z); cam.up.set(0, 0, -1); cam.lookAt(center.x, 0, center.z);
  if (cutY != null) { cam.near = box.max.y + 20 - cutY; cam.updateProjectionMatrix(); } // indoor map: slice off the roof
  const heightMat = new THREE.ShaderMaterial({
    uniforms: { y0: { value: box.min.y } },
    vertexShader: 'varying float wy; void main(){ vec4 w = modelMatrix * vec4(position,1.); wy = w.y; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform float y0; varying float wy; void main(){ float h = wy - y0;
      vec3 floorC = vec3(.93,.95,1.), mid = vec3(.62,.70,.95), high = vec3(.42,.50,.86);
      vec3 c = h < .6 ? floorC : (h < 3.5 ? mid : high); gl_FragColor = vec4(c, 1.); }`,
    side: THREE.DoubleSide,
  });
  const rt = new THREE.WebGLRenderTarget(W, H);
  const hidden = [];
  scene.traverse(o => { if ((o.isMesh || o.isSprite || o.isLight) && !isUnder(o, map)) { if (o.visible) { hidden.push(o); o.visible = false; } } });
  const bgPrev = scene.background; scene.background = new THREE.Color(0xc9d2f2);
  scene.overrideMaterial = heightMat;
  renderer.setRenderTarget(rt); renderer.render(scene, cam); renderer.setRenderTarget(null);
  scene.overrideMaterial = null; scene.background = bgPrev; hidden.forEach(o => { o.visible = true; });
  const px = new Uint8Array(W * H * 4); renderer.readRenderTargetPixels(rt, 0, 0, W, H, px); rt.dispose();
  const mapCanvas = document.createElement('canvas'); mapCanvas.width = W; mapCanvas.height = H;
  const img = new ImageData(W, H);
  for (let y = 0; y < H; y++) img.data.set(px.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4); // flip rows
  mapCanvas.getContext('2d').putImageData(img, 0, 0);
  const mm = root.querySelector('.mm canvas'), mctx = mm.getContext('2d'), mmN = [...root.querySelectorAll('.mm-n')], slotEls = [...root.querySelectorAll('.slot')], amIcon = root.querySelector('.am .hud-gun'), amName = root.querySelector('.am-name');
  function isUnder(o, p) { for (let q = o; q; q = q.parent) if (q === p) return true; return false; }

  // ---------- state ----------
  const els = { hp: $('h-hp'), mag: $('h-mag'), res: $('h-res'), time: $('h-time'), xh: $('h-xh'), hm: $('h-hm'), hint: $('h-hint'),
    speed: $('h-speed'), dmg: $('h-dmg'), elims: $('h-elims'), feed: $('h-feed'), tags: $('h-tags'), dir: $('h-dir'), banner: $('h-banner'),
    spec: $('h-spec'), sname: $('h-sname'), pb: $('h-pb'), pp: $('h-pp'), rnd: $('h-rnd') };
  // name tags + damage numbers live in screen space, placed over heads each frame
  const tagEls = new Map(), nums = new Map(), dirs = [];
  const proj = new THREE.Vector3();
  const toScreen = (v, camera) => { proj.copy(v).project(camera); return proj.z < 1 && Math.abs(proj.x) < 1.2 && Math.abs(proj.y) < 1.2 ? [(proj.x + 1) / 2 * innerWidth, (1 - proj.y) / 2 * innerHeight] : null; };
  let teamsKey = '';
  const segs = [...root.querySelectorAll('.hp-bar b')], amBox = root.querySelector('.am'), hpBox = root.querySelector('.hp'), rlBar = root.querySelector('.am-rl b');
  let xhHidden = true, spread = 0, kick = 0, timeLeft = 120, lastHp = 100, lastMag = -1;
  const punch = (el, cls) => { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };

  return {
    resetTimer(t = 120) { timeLeft = t; },
    get timeLeft() { return timeLeft; },
    onSpectate(prev, next) { $('h-sprev').onclick = prev; $('h-snext').onclick = next; },
    spectate(name) { // null hides the panel
      root.classList.toggle('spectating', !!name);
      if (name && els.sname.textContent !== name) { els.sname.textContent = name; punch(els.spec, 'swap'); }
    },
    setRound(n) { els.rnd.textContent = 'ROUND ' + n; },
    banner(title, sub, kind) { // ROUND WON / ROUND LOST / DRAW
      if (!title) { els.banner.className = 'banner'; return; }
      els.banner.querySelector('b').textContent = title; els.banner.querySelector('small').textContent = sub || '';
      els.banner.className = 'banner ' + kind; void els.banner.offsetWidth; els.banner.classList.add('on');
    },
    setTeams(blue, red) { // [{alive, me}] per side: lit pips for players still in the round
      const k = JSON.stringify([blue, red]); if (k === teamsKey) return; teamsKey = k;
      const draw = (el, arr) => { el.innerHTML = arr.map(p => `<i class="${p.alive ? '' : 'dead'} ${p.me ? 'me' : ''}"></i>`).join(''); };
      draw(els.pb, blue); draw(els.pp, red);
    },
    hurtFrom(getPos) { // red arc around the crosshair pointing at whoever shot you
      let d = dirs.find(d => d.src === getPos) || dirs.find(d => d.t <= 0);
      if (!d) { if (dirs.length >= 4) d = dirs.reduce((a, b) => a.t < b.t ? a : b); else {
        const el = document.createElement('div'); el.className = 'di';
        el.innerHTML = `<svg viewBox="-100 -100 200 200"><path class="o" d="M-36.6 -68.9A78 78 0 0 1 36.6 -68.9"/><path class="f" d="M-36.6 -68.9A78 78 0 0 1 36.6 -68.9"/><path class="a" d="M0 -99L-11 -84H11Z"/></svg>`;
        els.dir.appendChild(el); d = { el, t: 0, src: null }; dirs.push(d); } }
      d.src = getPos; d.t = 1.4; punch(d.el, 'on');
    },
    dmgAt(key, getPos, dmg, head, kill) { // damage number over the target's head; quick follow-up hits add up
      let n = nums.get(key);
      if (!n || n.t <= 0) {
        if (!n) { const el = document.createElement('div'); el.className = 'dn'; els.tags.appendChild(el); n = { el }; nums.set(key, n); }
        n.total = 0; n.rise = 0;
      }
      n.total += dmg; n.t = 1.1; n.getPos = getPos;
      n.el.textContent = n.total; n.el.classList.toggle('head', !!head); n.el.classList.toggle('kill', !!kill);
      punch(n.el, 'pop');
    },
    select(i = 0) { slotEls.forEach((el, k) => el.classList.toggle('sel', k === i)); punch(slotEls[i], 'pick'); },
    setWeapon(w) { amIcon.src = w.icon; amName.textContent = w.name; lastMag = -1; punch(amBox, 'swapin'); },
    shot() { kick = Math.min(kick + 1, 2.2); punch(els.xh, 'fire'); },
    damage(amount) { punch(els.dmg, 'on'); punch(hpBox, 'hit'); },
    hit(dmg, kill, head) { // hitmarker (pink on a kill, yellow on a headshot) + floating damage number
      els.hm.classList.toggle('kill', !!kill); els.hm.classList.toggle('head', !!head && !kill); punch(els.hm, 'on');
    },
    setScore(b, p) {
      const B = $('h-blue'), P = $('h-pink');
      if (B.textContent !== String(b)) { B.textContent = b; punch(B, 'pop'); }
      if (P.textContent !== String(p)) { P.textContent = p; punch(P, 'pop'); }
    },
    died(by) {
      const d = document.createElement('div'); d.className = 'elim died'; d.innerHTML = by ? 'Eliminated by <b></b>' : 'Eliminated'; if (by) d.querySelector('b').textContent = by;
      els.elims.prepend(d); setTimeout(() => d.remove(), 2600);
    },
    elim(name) {
      const d = document.createElement('div'); d.className = 'elim'; d.innerHTML = 'Eliminated <b></b>'; d.querySelector('b').textContent = name;
      els.elims.prepend(d); setTimeout(() => d.remove(), 2600);
    },
    feed(killer, kTeam, victim, vTeam) {
      const r = document.createElement('div'); r.className = 'fr';
      r.innerHTML = `${killer ? `<span class="t-${kTeam}"></span>` : ''}${GUN_ICON('fi')}<span class="t-${vTeam}"></span>`;
      const sp = r.querySelectorAll('span'); if (killer) sp[0].textContent = killer; sp[sp.length - 1].textContent = victim;
      els.feed.prepend(r); while (els.feed.children.length > 4) els.feed.lastChild.remove();
      setTimeout(() => r.classList.add('out'), 6000); setTimeout(() => r.remove(), 6500);
    },
    update(dt, s) {
      // timer
      if (s.clock !== false) timeLeft = Math.max(0, timeLeft - dt); // holds at 10:00 during the countdown
      const t = Math.ceil(timeLeft); els.time.textContent = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
      if (s.camera) {
        const cam = s.camera, k0 = Math.max(0.7, parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--hk')) || 1);
        // name tags
        const seen = new Set();
        for (const tg of s.tags || []) {
          seen.add(tg.key);
          let el = tagEls.get(tg.key);
          if (!el) { el = document.createElement('div'); el.innerHTML = '<span class="tn"></span><span class="tb"><i></i></span>'; els.tags.appendChild(el); tagEls.set(tg.key, el); }
          const sp = tg.show && toScreen(tg.pos, cam);
          if (!sp) { el.style.display = 'none'; continue; }
          el.className = 'tag ' + tg.team; el.style.display = '';
          if (el.firstChild.textContent !== tg.name) el.firstChild.textContent = tg.name;
          el.lastChild.firstChild.style.width = Math.max(0, tg.hp) + '%';
          const sc = k0 * Math.max(0.55, Math.min(1, 1.15 - cam.position.distanceTo(tg.pos) / 70));
          el.style.transform = `translate(${sp[0].toFixed(1)}px,${sp[1].toFixed(1)}px) translate(-50%,-100%) scale(${sc.toFixed(3)})`;
        }
        for (const [k, el] of tagEls) if (!seen.has(k)) el.style.display = 'none';
        // damage numbers ride just above the name tag and drift up as they fade
        for (const n of nums.values()) {
          if (n.t <= 0) { n.el.style.display = 'none'; continue; }
          n.t -= dt; n.rise += dt;
          const sp = toScreen(n.getPos(), cam);
          if (!sp) { n.el.style.display = 'none'; continue; }
          n.el.style.display = ''; n.el.style.opacity = Math.min(1, n.t / 0.35);
          n.el.style.transform = `translate(${sp[0].toFixed(1)}px,${(sp[1] - (46 + n.rise * 30) * k0).toFixed(1)}px) translate(-50%,-100%) scale(${k0.toFixed(3)})`;
        }
        // hit direction: 0 = straight ahead (top of the ring), clockwise to the right
        const yaw = cam.rotation.y, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
        for (const d of dirs) {
          if (d.t <= 0) { d.el.style.opacity = 0; continue; }
          d.t -= dt;
          const p = d.src(), dx = p.x - cam.position.x, dz = p.z - cam.position.z;
          const a = Math.atan2(dx * -fz + dz * fx, dx * fx + dz * fz);
          d.el.style.opacity = Math.min(1, d.t / 0.5);
          d.el.style.transform = `rotate(${a.toFixed(3)}rad) scale(${k0.toFixed(3)})`;
        }
      }
      // health
      const hp = Math.max(0, Math.round(s.health));
      if (hp !== lastHp) { els.hp.textContent = hp; lastHp = hp; }
      segs.forEach((b, i) => { b.style.width = Math.max(0, Math.min(1, (s.health - i * 20) / 20)) * 100 + '%'; });
      hpBox.classList.toggle('low', s.health <= 35);
      // ammo
      if (s.ammo !== lastMag) { if (lastMag !== -1 && s.ammo < lastMag) punch(els.mag, 'pop'); lastMag = s.ammo; els.mag.textContent = s.ammo; }
      els.res.textContent = s.reserve;
      amBox.classList.toggle('low', s.ammo <= (s.mag || 12) * 0.25);
      amBox.classList.toggle('reloading', s.reloading);
      rlBar.style.width = (s.reloadP * 100).toFixed(1) + '%';
      els.hint.classList.toggle('on', (s.mag || 12) > 1 && s.ammo <= 2 && !s.reloading && s.reserve > 0);
      // crosshair: spreads with movement, air and recoil; hidden when aiming
      kick = Math.max(0, kick - dt * 6);
      const target = Math.min(s.speed / 7, 1.4) * 3 + (s.air ? 5 : 0) + kick * 5;
      spread += (target - spread) * Math.min(1, dt * 14);
      els.xh.style.setProperty('--sp', spread.toFixed(2) + 'px');
      els.xh.style.opacity = s.hideXh ? 0 : 1;
      if (xhHidden && !s.hideXh) punch(els.xh, 'pop'); // pops in after the countdown
      xhHidden = s.hideXh;
      els.xh.classList.toggle('aim', !!s.aim);
      const sc = s.scope || 0; scopeEl.style.opacity = sc; scopeEl.style.setProperty('--z', (1.12 - sc * 0.12).toFixed(3));
      // sprint speed lines
      els.speed.style.opacity = Math.max(0, Math.min(1, (s.speed - 7.5) / 3)) * 0.55;
      // minimap
      const S = 300, R = 150, Z = R / (22 * PX_PER_M); // the minimap shows ~22 m around the player
      mctx.save();
      mctx.fillStyle = '#c9d2f2'; mctx.fillRect(0, 0, S, S);
      mctx.translate(R, R); mctx.rotate(s.yaw); mctx.scale(Z, Z);
      const mx = (s.x - box.min.x) * PX_PER_M, mz = (s.z - box.min.z) * PX_PER_M;
      mctx.drawImage(mapCanvas, -mx, -mz);
      mctx.strokeStyle = '#0b0b10'; mctx.lineWidth = 3 / Z;
      for (const d of s.dots || []) { const dx = (d.x - box.min.x) * PX_PER_M - mx, dz = (d.z - box.min.z) * PX_PER_M - mz; mctx.fillStyle = d.team === 'blue' ? '#16a8ff' : '#ff2a4f'; mctx.beginPath(); mctx.arc(dx, dz, 9 / Z, 0, 7); mctx.fill(); mctx.stroke(); }
      mctx.restore();
      mmN.forEach((el, i) => { const a = s.yaw + i * Math.PI / 2; el.style.transform = `rotate(${a}rad) translateY(calc(var(--mmR) * -1)) rotate(${-a}rad)`; });
    },
  };
}
