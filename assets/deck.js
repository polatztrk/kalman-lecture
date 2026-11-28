/* deck.js: a small slide engine for a 1920 x 1080 stage.
   Slides are <section class="slide"> elements. Inside a slide:
     data-step="n"   element appears at step n (data-until="m" hides it again at step m)
     data-anim="x"   slide is driven by the animation registered with Deck.anim('x', factory)
     .ctl            slider, built from data-ctl, data-label, data-min, data-max, data-value,
                     data-unit, data-dec, data-log
     aside.notes     speaker notes, shown in the speaker window (press S)
*/
(function () {
  'use strict';
  const BASE_W = 1920, BASE_H = 1080;
  const Deck = (window.Deck = { registry: {}, slides: [], surfaces: [], cur: -1, step: 0, scale: 1 });
  Deck.anim = function (name, factory) { Deck.registry[name] = factory; };

  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const safe = (fn) => { try { fn(); } catch (e) { console.error('[deck]', e); } };

  const MATH_OPTS = {
    delimiters: [
      { left: '\\[', right: '\\]', display: true },
      { left: '\\(', right: '\\)', display: false },
    ],
    throwOnError: false,
    strict: 'ignore',
    trust: (c) => c.command === '\\htmlClass',
  };
  const renderMath = (el) => { if (window.renderMathInElement) window.renderMathInElement(el, MATH_OPTS); };

  let stage, speaker = null, talkStart = null, typed = '', typedTimer = 0;

  // ---------------------------------------------------------------- sliders
  function makeCtl(el) {
    const d = el.dataset;
    const min = parseFloat(d.min), max = parseFloat(d.max);
    const log = d.log !== undefined, dec = d.dec !== undefined ? +d.dec : 2, unit = d.unit || '';
    el.innerHTML = '<label><span class="ctl-name"></span><output></output></label><input type="range" min="0" max="1000" step="1">';
    const name = el.querySelector('.ctl-name');
    name.innerHTML = d.label || d.ctl;
    renderMath(name);
    const input = el.querySelector('input'), out = el.querySelector('output');
    input.setAttribute('aria-label', name.textContent);
    const toPos = (v) => (log ? (Math.log(v / min) / Math.log(max / min)) * 1000 : ((v - min) / (max - min)) * 1000);
    const toVal = (p) => (log ? min * Math.pow(max / min, p / 1000) : min + ((max - min) * p) / 1000);
    const ctl = {
      name: d.ctl, el, init: parseFloat(d.value), value: parseFloat(d.value), touched: 0, fns: [],
      set(v, user) {
        this.value = clamp(v, min, max);
        if (!user) input.value = String(toPos(this.value));
        out.textContent = this.value.toFixed(dec) + (unit ? ' ' + unit : '');
        if (user) this.touched = performance.now();
        for (const f of this.fns) f(this.value, !!user);
      },
      on(f) { this.fns.push(f); return this; },
      reset() { this.set(this.init); this.touched = 0; },
    };
    input.addEventListener('input', () => ctl.set(toVal(+input.value), true));
    // Give the arrow keys back to the slide navigation once the slider is released.
    const release = () => setTimeout(() => input.blur(), 0);
    input.addEventListener('change', release);
    input.addEventListener('pointerup', release);
    ctl.set(ctl.value);
    return ctl;
  }

  function makeApi(s) {
    return {
      el: s.el,
      q: (sel) => $(sel, s.el),
      qa: (sel) => $$(sel, s.el),
      ctl(name) {
        if (!s.ctls[name]) { console.warn('[deck] slider not found:', name); return { value: 0, set() {}, on() { return this; }, touched: 0 }; }
        return s.ctls[name];
      },
      surface(sel) {
        const cv = typeof sel === 'string' ? $(sel, s.el) : sel;
        const S = new K.Surface(cv);
        Deck.surfaces.push(S);
        return S;
      },
      isActive: () => Deck.slides[Deck.cur] === s,
    };
  }

  // ---------------------------------------------------------------- build
  function build(el, i, partRef) {
    if (el.dataset.part) partRef.part = el.dataset.part;
    const ctls = {};
    $$('.ctl', el).forEach((c) => { const o = makeCtl(c); ctls[o.name] = o; });
    const frags = $$('[data-step]', el);
    const h = $('h1, h2', el);
    const notes = $('.notes', el);
    const s = {
      el, i, ctls, frags, anim: null, broken: false, part: partRef.part,
      steps: frags.reduce((m, f) => Math.max(m, +f.dataset.step), 0),
      title: el.dataset.title || (h ? h.textContent.trim() : 'Slide ' + (i + 1)),
      notes: notes ? notes.innerHTML : '',
    };
    const name = el.dataset.anim;
    if (name) {
      const f = Deck.registry[name];
      if (!f) console.warn('[deck] no animation registered as', name);
      else {
        try {
          s.anim = f(makeApi(s)) || null;
          if (s.anim && s.anim.steps) s.steps = Math.max(s.steps, s.anim.steps);
        } catch (e) { console.error('[deck] could not start animation', name, e); }
      }
    }
    return s;
  }

  Deck.start = async function () {
    stage = $('#stage');
    try { const t = localStorage.getItem('kf-theme'); if (t) document.documentElement.dataset.theme = t; } catch (e) {}
    renderMath(stage);
    try { await document.fonts.ready; } catch (e) {}
    K.refreshColors();
    layout(false);
    const partRef = { part: '' };
    Deck.slides = $$('.slide', stage).map((el, i) => build(el, i, partRef));
    layout(true);
    window.addEventListener('resize', () => layout(true));
    document.addEventListener('keydown', onKey);
    bindPointer();
    window.addEventListener('hashchange', () => {
      const [i, st] = readHash();
      if (i !== Deck.cur || st !== Deck.step) go(i, st);
    });
    const [i, st] = readHash();
    go(i, st);
    requestAnimationFrame(loop);
    document.body.classList.add('ready');
  };

  // ---------------------------------------------------------------- navigation
  function go(i, st) {
    const n = Deck.slides.length;
    if (!n) return;
    i = clamp(i | 0, 0, n - 1);
    const s = Deck.slides[i];
    st = clamp(st | 0, 0, s.steps);
    const prevI = Deck.cur, prevSt = Deck.step, changed = i !== prevI;
    if (changed) {
      const p = Deck.slides[prevI];
      if (p) { p.el.classList.remove('active'); if (p.anim && p.anim.leave) safe(() => p.anim.leave()); }
      s.el.classList.add('active');
      if (s.anim && s.anim.enter) safe(() => s.anim.enter());
      Deck.cur = i;
      stage.dataset.cur = String(i);
    }
    Deck.step = st;
    s.el.dataset.s = String(st);
    for (const f of s.frags) {
      const a = +f.dataset.step, b = f.dataset.until !== undefined ? +f.dataset.until : Infinity;
      f.classList.toggle('on', st >= a && st < b);
    }
    const seq = !changed && st === prevSt + 1;
    if (s.anim && s.anim.step) safe(() => s.anim.step(st, { seq, fresh: changed }));
    updateHud(); writeHash(); updateSpeaker();
  }
  Deck.go = go;

  function next() {
    const s = Deck.slides[Deck.cur];
    if (Deck.step < s.steps) go(Deck.cur, Deck.step + 1);
    else if (Deck.cur < Deck.slides.length - 1) go(Deck.cur + 1, 0);
  }
  function prev() {
    if (Deck.step > 0) go(Deck.cur, Deck.step - 1);
    else if (Deck.cur > 0) go(Deck.cur - 1, Deck.slides[Deck.cur - 1].steps);
  }
  Deck.next = next; Deck.prev = prev;

  function replay() {
    const s = Deck.slides[Deck.cur];
    Object.values(s.ctls).forEach((c) => c.reset());
    if (s.anim && s.anim.reset) safe(() => s.anim.reset());
    s.broken = false;
    Deck.step = -1; // makes the step to 0 a fresh, non-sequential jump
    go(Deck.cur, 0);
  }

  function readHash() {
    const m = location.hash.match(/^#\/?(\d+)(?:[./](\d+))?/);
    return m ? [parseInt(m[1], 10) - 1, m[2] ? parseInt(m[2], 10) : 0] : [0, 0];
  }
  function writeHash() {
    const h = '#/' + (Deck.cur + 1) + (Deck.step ? '.' + Deck.step : '');
    if (location.hash !== h) { try { history.replaceState(null, '', h); } catch (e) { location.hash = h; } }
  }

  function updateHud() {
    const n = Deck.slides.length, s = Deck.slides[Deck.cur];
    $('.hud-num').textContent = Deck.cur + 1 + ' / ' + n;
    $('.hud-part').textContent = s.part;
    $('.progress > i').style.width = ((Deck.cur + (s.steps ? Deck.step / (s.steps + 1) : 0)) / Math.max(1, n - 1)) * 100 + '%';
  }

  function layout(resize) {
    const sc = Math.min(window.innerWidth / BASE_W, window.innerHeight / BASE_H);
    Deck.scale = sc;
    stage.style.transform = 'translate(-50%, -50%) scale(' + sc + ')';
    if (resize) {
      Deck.surfaces.forEach((S) => S.resize());
      Deck.slides.forEach((s) => { if (s.anim && s.anim.resize) safe(() => s.anim.resize()); });
    }
  }

  let last = 0;
  function loop(now) {
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
    last = now;
    const s = Deck.slides[Deck.cur];
    if (s && s.anim && s.anim.frame && !s.broken && !document.hidden) {
      try { s.anim.frame(dt, now / 1000); } catch (e) { console.error('[deck] animation stopped', e); s.broken = true; }
    }
    requestAnimationFrame(loop);
  }

  // ---------------------------------------------------------------- input
  function onKey(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key, t = e.target;
    if (t && t.tagName === 'INPUT' && (k.indexOf('Arrow') === 0 || k === 'Home' || k === 'End')) return;
    if (/^[0-9]$/.test(k)) {
      typed += k; clearTimeout(typedTimer);
      typedTimer = setTimeout(() => (typed = ''), 1500);
      return;
    }
    switch (k) {
      case 'Enter': if (typed) { go(parseInt(typed, 10) - 1, 0); typed = ''; } else next(); break;
      case 'ArrowRight': case 'ArrowDown': case 'PageDown': case ' ': case 'n': case 'N':
        if (e.shiftKey && k.indexOf('Arrow') === 0) go(Deck.cur + 1, 0); else next(); break;
      case 'ArrowLeft': case 'ArrowUp': case 'PageUp': case 'Backspace': case 'p': case 'P':
        if (e.shiftKey && k.indexOf('Arrow') === 0) go(Deck.cur - 1, 0); else prev(); break;
      case 'Home': go(0, 0); break;
      case 'End': go(Deck.slides.length - 1, 0); break;
      case 'f': case 'F': toggleFullscreen(); break;
      case 't': case 'T': toggleTheme(); break;
      case 's': case 'S': openSpeaker(); break;
      case 'b': case 'B': case '.': document.body.classList.toggle('blackout'); break;
      case 'r': case 'R': replay(); break;
      case 'h': case 'H': case '?': document.body.classList.toggle('show-help'); break;
      case 'Escape': document.body.classList.remove('show-help', 'blackout'); break;
      default: return;
    }
    e.preventDefault();
  }

  function bindPointer() {
    $$('[data-go]').forEach((b) => b.addEventListener('click', (e) => {
      e.preventDefault(); (b.dataset.go === 'next' ? next : prev)(); b.blur();
    }));
    let x0 = null, y0 = 0, t0 = 0;
    document.addEventListener('touchstart', (e) => {
      if (e.target.closest('input, .interactive, button')) { x0 = null; return; }
      const p = e.touches[0]; x0 = p.clientX; y0 = p.clientY; t0 = Date.now();
    }, { passive: true });
    document.addEventListener('touchend', (e) => {
      if (x0 === null) return;
      const p = e.changedTouches[0], dx = p.clientX - x0, dy = p.clientY - y0;
      if (Math.abs(dx) > 50 && Math.abs(dx) > 1.5 * Math.abs(dy) && Date.now() - t0 < 800) (dx < 0 ? next : prev)();
      x0 = null;
    }, { passive: true });
  }

  function toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen();
  }

  function toggleTheme() {
    const root = document.documentElement;
    root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem('kf-theme', root.dataset.theme); } catch (e) {}
    K.refreshColors();
  }
  Deck.toggleTheme = toggleTheme;

  // ---------------------------------------------------------------- speaker view
  const SPEAKER_HTML = '<!doctype html><html><head><meta charset="utf-8"><title>Speaker view</title><style>' +
    'body{margin:0;font:22px/1.45 "Atkinson Hyperlegible Next",system-ui,sans-serif;background:#13201d;color:#e3eee8;display:flex;flex-direction:column;height:100vh}' +
    'header{display:flex;align-items:baseline;gap:28px;padding:18px 28px;border-bottom:1px solid #2a3d38}' +
    '#timer{font-size:46px;font-weight:700;font-variant-numeric:tabular-nums;cursor:pointer}#clock{color:#93aba2;font-variant-numeric:tabular-nums}' +
    '#where{margin-left:auto;color:#93aba2}main{flex:1;overflow:auto;padding:22px 28px}h1{font-size:30px;margin:0 0 14px}' +
    '#notes{font-size:24px;max-width:60ch}#notes li{margin:.3em 0}footer{display:flex;gap:14px;align-items:center;padding:16px 28px;border-top:1px solid #2a3d38;color:#93aba2}' +
    'button{font:inherit;padding:8px 22px;border-radius:8px;border:1px solid #4d6a62;background:#1c2e2a;color:#e3eee8;cursor:pointer}#next-title{margin-left:auto}' +
    '</style></head><body><header><span id="timer" title="Click to restart the timer">0:00</span><span id="clock"></span><span id="where"></span></header>' +
    '<main><h1 id="title"></h1><div id="notes"></div></main>' +
    '<footer><button id="prev">Previous</button><button id="next">Next</button><span id="next-title"></span></footer></body></html>';

  function openSpeaker() {
    if (speaker && !speaker.closed) { speaker.focus(); return; }
    speaker = window.open('', 'kf-speaker', 'width=1000,height=760');
    if (!speaker) { console.warn('[deck] the browser blocked the speaker window'); return; }
    const d = speaker.document;
    d.open(); d.write(SPEAKER_HTML); d.close();
    d.addEventListener('keydown', onKey);
    d.getElementById('prev').onclick = prev;
    d.getElementById('next').onclick = next;
    d.getElementById('timer').onclick = () => { talkStart = Date.now(); tickSpeaker(); };
    if (!talkStart) talkStart = Date.now();
    updateSpeaker(); tickSpeaker();
  }
  function tickSpeaker() {
    if (!speaker || speaker.closed) return;
    const d = speaker.document, el = d.getElementById('timer');
    if (!el) return;
    const sec = Math.floor((Date.now() - talkStart) / 1000);
    el.textContent = Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
    d.getElementById('clock').textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  setInterval(tickSpeaker, 500);
  function updateSpeaker() {
    if (!speaker || speaker.closed) return;
    const d = speaker.document, s = Deck.slides[Deck.cur], nx = Deck.slides[Deck.cur + 1];
    if (!d.getElementById('where')) return;
    d.getElementById('where').textContent = 'Slide ' + (Deck.cur + 1) + ' of ' + Deck.slides.length + (s.steps ? ', step ' + Deck.step + ' of ' + s.steps : '');
    d.getElementById('title').textContent = s.title;
    d.getElementById('notes').innerHTML = s.notes || '<p><em>No notes for this slide.</em></p>';
    d.getElementById('next-title').textContent = Deck.step < s.steps ? 'Next: step ' + (Deck.step + 1) + ' on this slide' : nx ? 'Next slide: ' + nx.title : 'End of the deck';
  }
})();
