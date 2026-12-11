// BLIX menus, redrawn as vector art (HTML/CSS/SVG) so they stay sharp at any resolution.
// Layout follows the original artwork; coordinates are design pixels inside each stage.
{
  const DEFAULTS = { master: 80, music: 60, sfx: 90, sens: 1.5, invert: false, crosshair: true };
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem('blix-settings') || '{}'); } catch {}
  window.blixSettings = { ...DEFAULTS, ...saved };
  let draft = { ...window.blixSettings };

  // ---------- icons ----------
  const ICON = {
    play: '<path d="M14 8 L52 30 L14 52 Z" fill="#fff" stroke="#fff" stroke-width="6" stroke-linejoin="round"/>',
    loadout: '<g fill="none" stroke="#fff" stroke-width="6"><circle cx="30" cy="30" r="17"/><path d="M30 4v14M30 42v14M4 30h14M42 30h14"/></g><circle cx="30" cy="30" r="5" fill="#fff"/>',
    achievements: '<path fill="#fff" d="M16 8h28v6h10v6c0 9-6 15-14 16-2 4-5 7-8 8v6h9v7H19v-7h9v-6c-3-1-6-4-8-8C12 35 6 29 6 20v-6h10zm0 12h-4c0 5 2 8 5 9-1-3-1-6-1-9zm28 0c0 3 0 6-1 9 3-1 5-4 5-9z"/>',
    settings: '<path fill="#fff" fill-rule="evenodd" d="M26 4h8l2 8 6 3 7-4 6 6-4 7 3 6 8 2v8l-8 2-3 6 4 7-6 6-7-4-6 3-2 8h-8l-2-8-6-3-7 4-6-6 4-7-3-6-8-2v-8l8-2 3-6-4-7 6-6 7 4 6-3zM30 21a9 9 0 1 0 .01 0z"/>',
    quit: '<rect x="20" y="6" width="34" height="48" rx="4" fill="#fff"/><path d="M4 30h30M24 19l11 11-11 11" fill="none" stroke="#e8106f" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/><path d="M4 30h14" stroke="#fff" stroke-width="7" stroke-linecap="round"/>',
    back: '<path d="M44 30H18M30 16 16 30l14 14" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>',
    reset: '<path d="M48 30a18 18 0 1 1-6-13.4" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round"/><path d="M50 6v16H34z" fill="#fff"/>',
    check: '<path d="M10 32l13 13 27-29" fill="none" stroke="#fff" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>',
    left: '<path d="M40 14 20 30l20 16z" fill="#fff"/>',
    right: '<path d="M20 14 40 30 20 46z" fill="#fff"/>',
    down: '<path d="M14 22h32L30 40z" fill="#fff"/>',
    city: '<g fill="#fff"><path fill-rule="evenodd" d="M20 12h20v44H20zM24 17h4v5h-4zm8 0h4v5h-4zm-8 9h4v5h-4zm8 0h4v5h-4zm-8 9h4v5h-4zm8 0h4v5h-4zM27 46h6v10h-6z"/><path d="M28 4h4v8h-4z"/><path fill-rule="evenodd" d="M4 26h14v30H4zm4 6h6v4H8zm0 9h6v4H8z"/><path fill-rule="evenodd" d="M42 22h14v34H42zm4 6h6v4h-6zm0 9h6v4h-6zm0 9h6v4h-6z"/><path d="M2 54h56v4H2z"/></g>',
    anchor: '<g fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"><circle cx="30" cy="10" r="5.5"/><path d="M30 16v38M19 24h22M10 36c2 11 10 18 20 18s18-7 20-18"/></g><path d="M3 38l8-9 7 10zM57 38l-8-9-7 10z" fill="#fff"/>',
    larrow: '<path d="M6 30 28 8v13h26v18H28v13z" fill="#fff" stroke="#fff" stroke-width="3" stroke-linejoin="round"/>',
    plus: '<path d="M30 14v32M14 30h32" stroke="#a9b8ff" stroke-width="7" stroke-linecap="round"/>',
  };
  const svg = (name, size, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 60 60" width="${size}" height="${size}" aria-hidden="true">${ICON[name]}</svg>`;

  // ---------- logo (jagged burst + chunky outlined letters) ----------
  // jagged rectangle: spikes stick out along every side, like the artwork's burst
  function burst(x0, y0, x1, y1, step, seed, amp) {
    let s = seed; const rnd = () => (s = (s * 9301 + 49297) % 233280) / 233280;
    const pts = [], side = (ax, ay, bx, by, nx, ny) => {
      const len = Math.hypot(bx - ax, by - ay), n = Math.max(2, Math.round(len / step));
      for (let i = 0; i < n; i++) {
        const t = i / n, out = i % 2 ? amp * (0.45 + rnd() * 0.9) : -amp * 0.12 * rnd();
        pts.push(`${(ax + (bx - ax) * t + nx * out).toFixed(1)},${(ay + (by - ay) * t + ny * out).toFixed(1)}`);
      }
    };
    side(x0, y0, x1, y0, 0, -1); side(x1, y0, x1, y1, 1, 0); side(x1, y1, x0, y1, 0, 1); side(x0, y1, x0, y0, -1, 0);
    return pts.join(' ');
  }
  const LOGO = `<svg class="logo-svg" viewBox="0 0 900 380" aria-label="BLIX">
    <polygon points="${burst(70, 70, 820, 335, 46, 7, 34)}" fill="#18c6ff" transform="rotate(-3 450 190) translate(-30 14)"/>
    <polygon points="${burst(95, 48, 840, 318, 42, 3, 30)}" fill="#ff1f9e" transform="rotate(-5 450 190)"/>
    <g transform="rotate(-5 450 190)" font-family="'Lilita One', 'Russo One', sans-serif" font-size="270" text-anchor="middle">
      <text x="452" y="300" fill="#0b0b14" stroke="#0b0b14" stroke-width="34" stroke-linejoin="round" transform="translate(10 16)">BLIX</text>
      <text x="452" y="300" fill="none" stroke="#0b0b14" stroke-width="34" stroke-linejoin="round">BLIX</text>
      <text x="452" y="300"><tspan fill="#fff">BLI</tspan><tspan fill="#ffd000">X</tspan></text>
      <text x="452" y="300" fill="url(#lgShade)" opacity=".18"><tspan>BLIX</tspan></text>
    </g>
    <defs><linearGradient id="lgShade" x1="0" y1="0" x2="0" y2="1"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#1a2a6c"/></linearGradient></defs>
  </svg>`;

  const TITLE = `<svg class="logo-svg" viewBox="0 0 1000 330" aria-label="Select map">
    <polygon points="${burst(60, 62, 935, 262, 38, 11, 24)}" fill="#18c6ff" transform="rotate(-2 500 165) translate(-30 16)"/>
    <polygon points="${burst(82, 46, 958, 250, 36, 5, 22)}" fill="#ff1f9e" transform="rotate(-3 500 165)"/>
    <g transform="rotate(-4 500 165)" font-family="'Lilita One', 'Russo One', sans-serif" font-size="140" text-anchor="middle">
      <text x="515" y="212" fill="#0b0b14" stroke="#0b0b14" stroke-width="24" stroke-linejoin="round" transform="translate(6 11)">SELECT MAP</text>
      <text x="515" y="212" fill="none" stroke="#0b0b14" stroke-width="24" stroke-linejoin="round">SELECT MAP</text>
      <text x="515" y="212"><tspan fill="#fff">SELECT </tspan><tspan fill="#ffd000">MAP</tspan></text>
    </g>
  </svg>`;

  // ---------- backgrounds ----------
  const conf = (list) => list.map(([x, y, t, c, s, d], i) =>
    `<i class="cf ${t}" style="left:${x}%;top:${y}%;--c:${c};--s:${s}px;animation-duration:${d}s;animation-delay:${-i * 1.3}s"></i>`).join('');
  const BLUE_BG = (variant) => `
    <div class="bg blue">
      <svg class="facets" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <polygon points="0,0 700,0 380,520" fill="#fff" opacity=".035"/>
        <polygon points="760,120 1600,0 1600,700" fill="#000" opacity=".06"/>
        <polygon points="420,900 900,380 1300,900" fill="#fff" opacity=".035"/>
        <polygon points="1000,300 1600,520 1180,900" fill="#2a8cff" opacity=".10"/>
        <polygon points="0,520 300,380 520,900 0,900" fill="#000" opacity=".05"/>
      </svg>
      <div class="dots tl"></div><div class="dots br"></div>
      <svg class="shard tr" viewBox="0 0 400 320" aria-hidden="true"><polygon points="400,0 400,110 250,230 290,120 120,170 260,0" fill="#ffd000"/></svg>
      <svg class="shard br" viewBox="0 0 600 420" aria-hidden="true"><polygon points="600,40 600,420 80,420 350,240 230,210" fill="#ff1f8f"/><polygon points="600,180 600,420 300,420" fill="#e0127c" opacity=".7"/></svg>
      <svg class="shard bl" viewBox="0 0 360 420" aria-hidden="true"><polygon points="0,120 230,60 90,250 280,230 0,420" fill="#18c3f7"/><polygon points="0,300 150,330 0,420" fill="#0aa4e0"/></svg>
      ${variant === 'main' ? conf([[3, 31, 'tri', '#ffd000', 26, 8], [21, 2, 'tri', '#18c3f7', 24, 9], [6, 45, 'sq', '#ffffff', 16, 7], [2, 56, 'sq', '#ff2fa0', 24, 10],
        [80, 6, 'sq', '#ffffff', 18, 8], [93, 24, 'sq', '#18c3f7', 28, 11], [90, 42, 'sq', '#ff2fa0', 20, 9], [95, 49, 'plus', '#ffffff', 26, 12], [93, 63, 'tri', '#ffd000', 22, 8],
        [53, 47, 'tri', '#18c3f7', 30, 10], [82, 74, 'tri', '#ffd000', 22, 9], [70, 89, 'tri', '#ffd000', 34, 11], [52, 92, 'sq', '#ff2fa0', 22, 8], [8, 95, 'sq', '#18c3f7', 18, 9]])
      : conf([[2, 30, 'tri', '#ffd000', 30, 8], [3, 52, 'sq', '#ff2fa0', 24, 10], [2, 78, 'tri', '#ffd000', 30, 9], [27, 86, 'tri', '#18c3f7', 40, 11],
        [33, 4, 'tri', '#ffd000', 30, 9], [89, 10, 'tri', '#18c3f7', 26, 8], [96, 15, 'sq', '#ff2fa0', 26, 10], [96, 35, 'tri', '#ffd000', 30, 9], [96, 52, 'tri', '#18c3f7', 26, 11], [96, 65, 'sq', '#ff2fa0', 24, 8]])}
    </div>`;
  const LOAD_BG = `
    <div class="bg cloud">
      <div class="clouds"><b style="left:-8%;top:-10%;--w:46vmax"></b><b style="left:70%;top:-14%;--w:44vmax"></b><b style="left:-12%;top:55%;--w:48vmax"></b>
        <b style="left:72%;top:52%;--w:50vmax"></b><b style="left:30%;top:80%;--w:34vmax"></b><b style="left:40%;top:-30%;--w:30vmax"></b></div>
      <div class="dots tl pink"></div><div class="dots br pink"></div>
      ${conf([[15, 15, 'tri', '#ffd000', 46, 9], [86, 9, 'tri', '#18c3f7', 46, 10], [90, 26, 'tri', '#ff1f8f', 44, 8], [6, 57, 'tri', '#18c3f7', 46, 11],
        [10, 77, 'tri', '#ff1f8f', 46, 9], [88, 64, 'tri', '#ffd000', 48, 10]])}
    </div>`;

  // ---------- pieces ----------
  const BTN_COLORS = { loading: 'yellow', loadout: 'cyan', achievements: 'green', settings: 'purple', quit: 'pink' };
  const LABEL = { loading: 'PLAY', loadout: 'LOADOUT', achievements: 'ACHIEVEMENTS', settings: 'SETTINGS', quit: 'QUIT' };
  const ICN = { loading: 'play', loadout: 'loadout', achievements: 'achievements', settings: 'settings', quit: 'quit' };
  const pos = (x, y, w, h) => `left:${x}px;top:${y}px;width:${w}px;height:${h}px`;
  const menuBtn = (go, x, y, w, h, i, size) => `
    <button class="btn mbtn ${BTN_COLORS[go]} ${size}" data-go="${go}" style="${pos(x, y, w, h)};--i:${i}" aria-label="${LABEL[go].toLowerCase()}">
      <span class="face"><span class="slab"><span class="icon">${svg(ICN[go], size === 'big' ? 66 : 52)}</span><span class="lbl">${LABEL[go]}</span></span><span class="shine"></span></span>
    </button>`;

  // main menu (design space 1536 x 1024, content kept on the left like the artwork)
  const MAIN = `
    <div class="stage" style="width:1536px;height:1024px">
      <div class="logo" style="${pos(40, 50, 880, 372)}">${LOGO}</div>
      ${['loading', 'loadout', 'achievements', 'settings', 'quit'].map((g, i) => menuBtn(g, 197, [418, 527, 633, 739, 846][i], 511, 101, i, 'big')).join('')}
      ${['3v3', '1v1'].map((m, i) => `<button class="btn modebtn navy" data-mode="${m}" style="${pos(732 + i * 168, 418, 152, 101)};--i:${i}" aria-label="${m} mode" aria-pressed="false">
        <span class="face"><span class="slab"><span class="mlbl">${m.toUpperCase()}</span></span><span class="shine"></span></span></button>`).join('')}
    </div>`;

  // sub screens (design space 1672 x 941)
  const header = (text, color) => `<div class="header ${color}" style="${pos(600, 14, 880, 132)}"><span class="hslab"><span class="htxt">${text}</span></span></div>`;
  const panel = (color, inner) => `<div class="panel ${color}" style="${pos(512, 160, 1070, 712)}"><div class="pin">${inner}</div></div>`;
  const ACH = `
    ${header('ACHIEVEMENTS', 'green')}
    ${panel('green', `
      <div class="trophy"><svg viewBox="0 0 300 220" width="300" height="220" aria-hidden="true">
        <g fill="#3c4f9e"><path d="M100 18h100v14h40v18c0 30-20 52-48 54-8 16-20 26-32 30v22h30v24h-80v-24h30v-22c-12-4-24-14-32-30-28-2-48-24-48-54V32h40zm0 34H78c0 16 8 28 24 32-2-10-2-21-2-32zm100 0c0 11 0 22-2 32 16-4 24-16 24-32z"/></g>
        <g stroke="#3c4f9e" stroke-width="12" stroke-linecap="round"><path d="M18 62l30 18M8 112h34M26 162l26-24M282 62l-30 18M292 112h-34M274 162l-26-24"/></g></svg></div>
      <div class="ach-t">NO ACHIEVEMENTS YET!</div>
      <div class="ach-s">Complete challenges to unlock achievements.</div>`)}`;
  const LOADOUT = `
    ${header('LOADOUT', 'cyan')}
    ${panel('cyan', [0, 1, 2, 3].map(i => `<div class="slot" style="${pos(40 + i * 106, 55, 84, 84)}">${svg('plus', 44)}</div>`).join(''))}`;
  const row = (y, label) => `<div class="lab" style="left:76px;top:${y - 160 - 22}px">${label}</div>`;
  const SET = `
    ${header('SETTINGS', 'purple')}
    ${panel('purple', `
      <div class="sec" style="left:61px;top:2px">VIDEO</div>
      ${row(225, 'RESOLUTION')}${row(277, 'FULLSCREEN')}${row(328, 'VSYNC')}
      <div class="dd" style="${pos(496, 43, 489, 44)}">1920 x 1080 ${svg('down', 34)}</div>
      <div class="vs" style="${pos(586, 142, 268, 44)}">ON</div>
      <i class="sep" style="top:198px"></i>
      <div class="sec" style="left:61px;top:206px">AUDIO</div>
      ${row(428, 'MASTER VOLUME')}${row(473, 'MUSIC VOLUME')}${row(519, 'SFX VOLUME')}
      <i class="sep" style="top:391px"></i>
      <div class="sec" style="left:61px;top:399px">CONTROLS</div>
      ${row(625, 'MOUSE SENSITIVITY')}${row(670, 'INVERT Y-AXIS')}${row(717, 'CROSSHAIR')}`)}`;
  const SUB = `
    <div class="stage" style="width:1672px;height:941px">
      <div class="page" id="p-achievements">${ACH}</div>
      <div class="page" id="p-settings">${SET}</div>
      <div class="page" id="p-loadout">${LOADOUT}</div>
      <div class="logo" style="${pos(55, 8, 470, 240)}">${LOGO}</div>
      ${['loading', 'loadout', 'achievements', 'settings', 'quit'].map((g, i) => menuBtn(g, 100, [263, 361, 457, 555, 655][i], 365, 90, i, 'small')).join('')}
      <div class="marker"></div>
      <button class="btn back topback" data-go="ingame-back" style="${pos(40, 22, 258, 84)};--i:0" aria-label="back to game">
        <span class="face"><span class="bslab"><span class="bicon">${svg('back', 46)}</span><span class="blbl">BACK</span></span></span>
      </button>
      <button class="btn back" data-go="main" style="${pos(66, 813, 258, 84)};--i:5" aria-label="back">
        <span class="face"><span class="bslab"><span class="bicon">${svg('back', 46)}</span><span class="blbl">BACK</span></span></span>
      </button>
    </div>`;
  // map select (design space 1672 x 941, laid out like the artwork)
  const mapBtn = (attr, color, kind, icon, label, x, y, w, h, i) => `
    <button class="btn mbtn mapbtn ${kind} ${color}" ${attr} style="${pos(x, y, w, h)};--i:${i}" aria-label="${label.toLowerCase()}">
      <span class="face"><span class="slab"><span class="icon">${svg(icon, kind === 'map' ? 92 : 74)}</span><span class="lbl">${label}</span></span><span class="shine"></span></span>
    </button>`;
  const MAPS = `
    <div class="stage" style="width:1672px;height:941px">
      <div class="logo" style="${pos(388, 6, 900, 297)}">${TITLE}</div>
      ${mapBtn('data-map="city"', 'cyan', 'map', 'city', 'CITY', 520, 390, 628, 126, 0)}
      ${mapBtn('data-map="dock"', 'green', 'map', 'anchor', 'DOCK', 520, 533, 628, 126, 1)}
      ${mapBtn('data-go="main"', 'purple', 'mback', 'larrow', 'BACK', 580, 686, 510, 114, 2)}
    </div>`;
  const LOAD = `
    <div class="stage" style="width:1672px;height:941px">
      <div class="logo" style="${pos(436, 190, 800, 338)}">${LOGO}</div>
      <div class="ltext" style="${pos(560, 585, 560, 76)}">LOADING<span class="d">.</span><span class="d">.</span><span class="d">.</span></div>
      <div class="bar" style="${pos(362, 666, 950, 86)}"><div class="bin"><b></b></div></div>
    </div>`;

  const menu = document.getElementById('menu');
  menu.innerHTML = `
    <section class="scr" id="s-main">${BLUE_BG('main')}${MAIN}</section>
    <section class="scr" id="s-sub">${BLUE_BG('sub')}${SUB}</section>
    <section class="scr" id="s-maps">${BLUE_BG('main')}${MAPS}</section>
    <section class="scr" id="s-loading">${LOAD_BG}${LOAD}</section>`;
  const $ = (q, r = menu) => r.querySelector(q);
  const SCR = {
    main: { scr: $('#s-main'), w: 1536, h: 1024, safe: [30, 40, 930, 965], align: 0.22 },
    sub: { scr: $('#s-sub'), w: 1672, h: 941, safe: [40, 0, 1610, 912], align: 0.5 },
    maps: { scr: $('#s-maps'), w: 1672, h: 941, safe: [360, 20, 1312, 812], align: 0.5 },
    loading: { scr: $('#s-loading'), w: 1672, h: 941, safe: [340, 170, 1330, 770], align: 0.5 },
  };
  for (const s of Object.values(SCR)) s.st = $('.stage', s.scr);

  // ---------- settings controls ----------
  const P = $('#p-settings .pin');
  const PX = 512, PY = 160; // panel origin: controls below use artwork coordinates
  const at = (x, y, w, h) => pos(x - PX, y - PY, w, h);
  const ui = {};
  const sliders = [['master', 428, 0, 100, v => Math.round(v) + '%'], ['music', 473, 0, 100, v => Math.round(v) + '%'],
    ['sfx', 519, 0, 100, v => Math.round(v) + '%'], ['sens', 625, 0.1, 2.5, v => v.toFixed(2)]];
  const TX0 = 938, K0 = 954, K1 = 1374;
  for (const [key, cy, min, max, fmt] of sliders) {
    P.insertAdjacentHTML('beforeend', `<div class="sl" data-k="${key}" style="${at(926, cy - 24, 476, 48)}"><b class="tr"></b><b class="fi"></b><b class="kn"></b></div>
      <div class="val" style="${at(1420, cy - 24, 110, 48)}"></div>`);
    const wrap = P.querySelector(`.sl[data-k=${key}]`), val = wrap.nextElementSibling;
    const draw = () => {
      const kx = K0 + (draft[key] - min) / (max - min) * (K1 - K0);
      wrap.children[1].style.width = kx - TX0 + 'px';
      wrap.children[2].style.left = kx - 926 - 18 + 'px';
      val.textContent = fmt(draft[key]);
    };
    const setFrom = e => {
      const r = SCR.sub.st.getBoundingClientRect(), k = r.width / SCR.sub.w;
      const off = SCR.sub.scr.classList.contains('ingame') ? -211 : 0;
      const t = Math.min(1, Math.max(0, ((e.clientX - r.left) / k - off - K0) / (K1 - K0)));
      draft[key] = key === 'sens' ? Math.round((min + t * (max - min)) * 20) / 20 : Math.round(min + t * (max - min));
      draw();
    };
    wrap.addEventListener('pointerdown', e => { wrap.setPointerCapture(e.pointerId); wrap.classList.add('drag'); setFrom(e); });
    wrap.addEventListener('pointermove', e => { if (wrap.hasPointerCapture(e.pointerId)) setFrom(e); });
    wrap.addEventListener('pointerup', () => wrap.classList.remove('drag'));
    ui[key] = draw;
  }
  for (const [key, cy] of [['fullscreen', 277], ['invert', 670], ['crosshair', 717]]) {
    P.insertAdjacentHTML('beforeend', `
      <button class="btn arrow" data-t="${key}" style="${at(1028, cy - 23, 64, 46)}" aria-label="${key}"><span class="face">${svg('left', 34)}</span></button>
      <div class="tg" data-t="${key}" style="${at(1120, cy - 22, 280, 44)}"></div>
      <button class="btn arrow" data-t="${key}" style="${at(1418, cy - 23, 64, 46)}" aria-label="${key}"><span class="face">${svg('right', 34)}</span></button>`);
    const t = P.querySelector(`.tg[data-t=${key}]`);
    const draw = () => {
      const on = key === 'fullscreen' ? !!document.fullscreenElement : draft[key];
      t.textContent = on ? 'ON' : 'OFF'; t.classList.toggle('off', !on);
      t.classList.remove('flip'); void t.offsetWidth; t.classList.add('flip');
    };
    P.querySelectorAll(`.arrow[data-t=${key}]`).forEach(a => a.addEventListener('click', () => {
      if (key === 'fullscreen') {
        const p = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
        Promise.resolve(p).catch(() => {}).finally(() => setTimeout(draw, 120));
        return;
      }
      draft[key] = !draft[key]; draw();
    }));
    ui[key] = draw;
  }
  // the static VSYNC row also gets arrows, drawn as in the artwork
  P.insertAdjacentHTML('beforeend', `<span class="arrow ghost" style="${at(1028, 305, 64, 46)}"><span class="face">${svg('left', 34)}</span></span>
    <span class="arrow ghost" style="${at(1418, 305, 64, 46)}"><span class="face">${svg('right', 34)}</span></span>`);
  document.addEventListener('fullscreenchange', () => ui.fullscreen());
  const redraw = () => Object.values(ui).forEach(f => f());
  const apply = () => { window.blixSettings = { ...draft }; };
  const actions = [['reset', 553, 396, 'cyan', svg('reset', 46) + 'RESET TO DEFAULTS', () => { draft = { ...DEFAULTS }; redraw(); }],
    ['apply', 968, 265, 'yellow', 'APPLY', apply],
    ['save', 1250, 296, 'green', svg('check', 50) + 'SAVE', () => { apply(); try { localStorage.setItem('blix-settings', JSON.stringify(draft)); } catch {} }]];
  for (const [id, x, w, color, html, fn] of actions) {
    P.insertAdjacentHTML('beforeend', `<button class="btn act ${color}" data-a="${id}" style="${at(x, 768, w, 84)}" aria-label="${id}">
      <span class="face"><span class="slab"><span class="albl">${html}</span></span><span class="shine"></span></span></button>`);
    const b = P.querySelector(`[data-a=${id}]`);
    b.addEventListener('click', () => { fn(); b.classList.remove('ok'); void b.offsetWidth; b.classList.add('ok'); });
  }
  redraw();

  // ---------- fit: content always fully visible, as large as possible; backgrounds fill the window ----------
  function fit() {
    const vw = innerWidth, vh = innerHeight;
    for (const s of Object.values(SCR)) {
      const [x0, y0, x1, y1] = s.safe;
      const k = Math.min(vw / (x1 - x0), vh / (y1 - y0), Math.max(vw / s.w, vh / s.h));
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      let left = vw / 2 - k * cx;
      if (s.align !== 0.5) left = Math.max(-k * x0 + 12, Math.min(left, vw * s.align - k * x0)); // keep main menu toward the left
      const top = vh / 2 - k * cy;
      s.st.style.transform = `translate(${left}px, ${top}px) scale(${k})`;
    }
  }
  addEventListener('resize', fit); fit();
  const pzFit = () => document.documentElement.style.setProperty('--pzk', Math.min(innerWidth / 980, innerHeight / 860, 1.3).toFixed(3));
  addEventListener('resize', pzFit); pzFit();
  // shrink any button label that would overflow its button
  function fitLabels() {
    menu.querySelectorAll('.mbtn .lbl, .act .albl').forEach(l => {
      l.style.fontSize = '';
      let fs = parseFloat(getComputedStyle(l).fontSize);
      while (l.scrollWidth > l.clientWidth + 1 && fs > 18) l.style.fontSize = (fs -= 1) + 'px';
    });
  }
  if (document.fonts) document.fonts.ready.then(() => { fit(); fitLabels(); });

  // ---------- loading: ~10 s with fast/slow bursts ----------
  const fill = $('#s-loading .bar b');
  let loadRun = 0;
  function runLoading() {
    const run = ++loadRun, t0 = performance.now(), DUR = 10000, segs = [];
    for (let i = 0; i < 8; i++) segs.push(i % 2 ? { d: 0.6 + Math.random() * 0.6, g: 0.04 + Math.random() * 0.04 } : { d: 0.15 + Math.random() * 0.15, g: 0.14 + Math.random() * 0.08 });
    const sd = segs.reduce((a, s) => a + s.d, 0), sg = segs.reduce((a, s) => a + s.g, 0);
    segs.forEach(s => { s.d /= sd; s.g /= sg; });
    const prog = u => { let a = 0, p = 0; for (const s of segs) { if (u <= a + s.d) return p + s.g * (u - a) / s.d; a += s.d; p += s.g; } return 1; };
    fill.style.width = '0%';
    (function tick(now) {
      if (run !== loadRun) return;
      const u = Math.min(1, (now - t0) / DUR);
      const p = u >= 1 && !window.blixReady ? 0.99 : prog(u);
      fill.style.width = (p * 100).toFixed(2) + '%';
      if (u >= 1 && window.blixReady) { close(); window.blixEnter && window.blixEnter(); return; }
      requestAnimationFrame(tick);
    })(t0);
  }

  // ---------- navigation + transitions ----------
  const pages = { achievements: $('#p-achievements'), settings: $('#p-settings'), loadout: $('#p-loadout') };
  const marker = $('.marker'), NAVY = { loading: 263, loadout: 361, achievements: 457, settings: 555, quit: 655 };
  let cur = null;
  const restart = (e, cls) => { e.classList.remove(cls); void e.offsetWidth; e.classList.add(cls); };
  function showScreen(s) {
    if (cur && cur !== s) {
      const old = cur.scr; old.classList.remove('on'); old.classList.add('leaving');
      setTimeout(() => old.classList.remove('leaving'), 320);
    }
    if (cur !== s) { s.scr.classList.add('on'); restart(s.scr, 'enter'); }
    cur = s;
  }
  function showPage(id, instant) {
    for (const [k, pg] of Object.entries(pages)) {
      if (k === id) { pg.classList.remove('out'); pg.classList.add('on'); restart(pg, 'enter'); }
      else if (pg.classList.contains('on')) { pg.classList.remove('on'); if (!instant) restart(pg, 'out'); }
    }
    marker.classList.toggle('instant', !!instant);
    marker.style.top = NAVY[id] + 45 + 'px';
    SCR.sub.st.querySelectorAll('.mbtn').forEach(b => b.classList.toggle('active', b.dataset.go === id));
    if (id === 'settings') { draft = { ...window.blixSettings }; redraw(); }
  }
  const quit = document.getElementById('quit');
  let ingameBack = null;
  window.blixIngameSettings = cb => { ingameBack = cb; SCR.sub.scr.classList.add('ingame'); go('settings', true); };
  addEventListener('keydown', e => { if (e.code === 'Escape' && ingameBack && window.blixMenuOpen) go('ingame-back'); });
  function go(target, ingame) {
    if (target === 'ingame-back') {
      const cb = ingameBack; ingameBack = null; close(); SCR.sub.scr.classList.remove('ingame'); cb && cb(); return;
    }
    if (!ingame) { ingameBack = null; SCR.sub.scr.classList.remove('ingame'); }
    menu.classList.add('open'); window.blixMenuOpen = true;
    if (target === 'quit') { quit.classList.add('on'); return; }
    if (pages[target]) { showPage(target, cur !== SCR.sub); showScreen(SCR.sub); return; }
    if (target === 'main') showScreen(SCR.main);
    if (target === 'maps') showScreen(SCR.maps);
    if (target === 'loading') { showScreen(SCR.loading); runLoading(); }
  }
  function close() {
    menu.classList.remove('open'); window.blixMenuOpen = false;
    if (cur) cur.scr.classList.remove('on'); cur = null;
  }
  menu.addEventListener('click', e => {
    const m = e.target.closest('[data-mode]'); if (m) { window.blixModePick = m.dataset.mode; showMode(); return; } // 3v3 / 1v1, next to PLAY
    const mb = e.target.closest('[data-map]');
    if (mb) { // map picked: load it
      try { const r = document.body.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch {} // aim works straight away in game
      if (window.blixPickMap(mb.dataset.map)) go('loading');
      return;
    }
    const t = e.target.closest('[data-go]'); if (!t) return;
    if (t.dataset.go === 'loading' && (!window.blixInGame || window.blixModePick !== window.blixMode)) { go('maps'); return; } // pick a map first (also when switching mode mid-game)
    go(t.dataset.go);
  });
  const modeBtns = [...menu.querySelectorAll('[data-mode]')];
  function showMode() { modeBtns.forEach(b => { const on = b.dataset.mode === window.blixModePick; b.classList.toggle('yellow', on); b.classList.toggle('navy', !on); b.setAttribute('aria-pressed', on); }); }
  showMode();
  quit.addEventListener('click', () => quit.classList.remove('on'));
  window.blixShowMenu = () => go('main');
  if (window.blixAutoGo) { window.blixPickMap(window.blixAutoGo); go('loading'); } // came here from switching maps
  else go('main');
}
