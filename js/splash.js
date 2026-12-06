// splash: plays once on start, click to skip
(() => { const sp = document.getElementById('splash'); let done = false;
  if (window.blixAutoGo) { sp.remove(); return; } // switching maps: straight to loading
  const out = () => { if (done) return; done = true; sp.classList.add('gone'); setTimeout(() => sp.remove(), 600); };
  // one letter at a time
  sp.querySelectorAll('h1 small, h1').forEach(el => { const n = el.tagName === 'SMALL' ? el : el.lastChild;
    const txt = n.textContent, frag = document.createDocumentFragment();
    [...txt].forEach(ch => { const sEl = document.createElement('span'); sEl.textContent = ch === ' ' ? '\u00a0' : ch; sEl.setAttribute('aria-hidden', 'true'); frag.appendChild(sEl); });
    if (el.tagName === 'SMALL') { el.textContent = ''; el.appendChild(frag); } else n.replaceWith(frag); });
  sp.querySelectorAll('h1 span').forEach((el, i) => el.style.setProperty('--i', i));
  const start = () => { sp.classList.add('go'); setTimeout(out, 3000); };
  (document.fonts ? Promise.race([document.fonts.load("1em 'Archivo Black'"), new Promise(r => setTimeout(r, 1500))]) : Promise.resolve()).then(start, start);
  sp.addEventListener('click', out); setTimeout(out, 9000); })();
// game over screen scales to the window like the menus
(() => { const fit = () => document.documentElement.style.setProperty('--gk', Math.min(innerWidth / 1400, innerHeight / 940));
  addEventListener('resize', fit); fit(); })();
