// Sound files (grapple, UI click, countdown music), played with Web Audio so they can be cut into parts and started on time.
(() => {
  let ctx = null;
  const bufs = {}, pending = {};
  const vol = () => { const s = window.blixSettings || { master: 80, sfx: 90 }; return s.master / 100 * s.sfx / 100; };
  function ac() {
    if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; } }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }
  async function load(name) {
    if (bufs[name]) return bufs[name];
    if (!pending[name]) pending[name] = (async () => {
      const bytes = new Uint8Array(await (await fetch(`audio/${name}.mp3`)).arrayBuffer());
      const c = ac() || new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, 1, 44100);
      return (bufs[name] = await c.decodeAudioData(bytes.buffer));
    })().catch(() => null);
    return pending[name];
  }
  ['click', 'grapple', 'countdown', 'kill', 'steps'].forEach(load); // fetch early

  // play part of a sound: { offset, duration, gain, loop: [start, end], fadeIn }
  function play(name, o = {}) {
    const c = ac(), buf = bufs[name];
    const handle = { src: null, g: null, stop(fade = 0.08) {
      if (!this.src) { this.dead = true; return; }
      const t = c.currentTime; this.g.gain.cancelScheduledValues(t); this.g.gain.setValueAtTime(this.g.gain.value, t);
      this.g.gain.linearRampToValueAtTime(0.0001, t + fade); try { this.src.stop(t + fade + 0.02); } catch {}
      this.src = null;
    } };
    if (!c) return handle;
    if (!buf) { load(name); return handle; } // not ready yet: skip this one
    const src = c.createBufferSource(), g = c.createGain();
    src.buffer = buf;
    if (o.loop) { src.loop = true; src.loopStart = o.loop[0]; src.loopEnd = o.loop[1]; }
    const level = (o.gain ?? 1) * vol();
    if (o.fadeIn) { g.gain.setValueAtTime(0.0001, c.currentTime); g.gain.linearRampToValueAtTime(level, c.currentTime + o.fadeIn); } else g.gain.value = level;
    src.connect(g).connect(c.destination);
    const off = Math.max(0, Math.min(o.offset || 0, buf.duration - 0.01));
    if (o.loop || o.duration == null) src.start(0, off); else src.start(0, off, o.duration);
    handle.src = src; handle.g = g;
    return handle;
  }
  window.blixSfx = { play, load, ac };

  // UI click on anything clickable outside the game view
  document.addEventListener('pointerdown', e => {
    if (e.button !== 0 || document.pointerLockElement) return;
    if (e.target.closest('button, .btn, [data-go], .arrow, .sl, .slot, .tg, .go-btn, .pzb, .sp-arr, #splash')) play('click', { gain: 0.8 });
  }, true);
})();
