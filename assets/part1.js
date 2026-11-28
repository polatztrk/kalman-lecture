/* part1.js: animations for Part I, the Kalman filter on an RL circuit.
   Plant used everywhere:  L di/dt = u - r i (- e),  r = 2 ohm, L = 20 mH, Ts = 1 ms.
   Colour semantics (fixed for the whole deck):
     truth = ink, dashed     sensor y = magenta dots     model / prediction = amber
     estimate = blue (with a +/- 2 sigma band where shown) */
(function () {
  'use strict';
  const C = K.C, TAU = K.TAU;
  const r0 = 2.0, L0 = 0.02, Ts = 0.001;
  const zoh = (r, L, T) => { const a = Math.exp((-r * T) / L); return { a, b: (1 - a) / r }; };
  const PL = zoh(r0, L0, Ts); // a = 0.905, b = 0.0476 A/V
  const fmt = (v, d) => v.toFixed(d == null ? 2 : d);

  // ================================================================ title
  Deck.anim('title', (api) => {
    const S = api.surface('canvas');
    const n = 420, sc = new K.Scope(n, ['y', 'x']);
    const rnd = K.rng(3), q = 0.004, R = 0.12;
    let k = 0, x = 0, P = 1, acc = 0;
    const truth = (k) => 1.1 * Math.sin(k * 0.017) + 0.45 * Math.sin(k * 0.047 + 1.3) + 0.2 * Math.sin(k * 0.11 + 0.4);
    function tick() {
      const y = truth(k) + Math.sqrt(R) * K.randn(rnd);
      P += q;
      const g = P / (P + R);
      x += g * (y - x); P *= 1 - g;
      sc.push({ y, x }); k++;
    }
    for (let j = 0; j < n; j++) tick();
    function draw() {
      S.clear();
      const ax = new K.Axes(S, { x: 0, y: 10, w: S.w, h: S.h - 20 }, [0, n - 1], [-2.6, 2.6]);
      K.scopeDots(ax, sc.ch.y, { color: C.meas, r: 4, alpha: 0.5 });
      K.scopeLine(ax, sc.ch.x, { color: C.est, width: 4.5 });
    }
    return { frame(dt) { acc += dt * 40; while (acc >= 1) { tick(); acc -= 1; } draw(); } };
  });

  // ================================================================ circuit
  function circuitSVG(withE) {
    const id = withE ? 'ahE' : 'ah';
    const wires = withE
      ? 'M80,170 V60 H180 M300,60 H380 M540,60 H700 V174 M700,246 V360 H80 V250'
      : 'M80,170 V60 H180 M300,60 H380 M540,60 H700 V360 H80 V250';
    return (
      '<svg viewBox="0 0 800 500" class="schem" role="img" aria-label="' +
      (withE ? 'RL circuit with an unknown voltage source e and a current sensor' : 'RL circuit with a current sensor') + '">' +
      '<defs><marker id="' + id + '" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 z" class="ahead"/></marker>' +
      '<marker id="' + id + 'm" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 z" class="ahead-m"/></marker></defs>' +
      '<path class="wire" d="' + wires + '"/>' +
      '<g class="dots"></g>' +
      '<circle class="comp" cx="80" cy="210" r="40"/>' +
      '<text class="pm" x="80" y="203">+</text><text class="pm" x="80" y="236">−</text>' +
      '<text class="var" x="30" y="222" text-anchor="end">u</text>' +
      '<path class="comp-line" d="M180,60 l10,-18 l20,36 l20,-36 l20,36 l20,-36 l20,36 l10,-18"/>' +
      '<text class="var" x="232" y="20">r</text>' +
      '<path class="comp-line" d="M380,60 a20,20 0 0 1 40,0 a20,20 0 0 1 40,0 a20,20 0 0 1 40,0 a20,20 0 0 1 40,0"/>' +
      '<text class="var" x="450" y="22">L</text>' +
      '<path class="arrow" d="M596,26 H664" marker-end="url(#' + id + ')"/>' +
      '<text class="var" x="572" y="36">i</text>' +
      (withE
        ? '<g class="esrc"><circle class="comp unknown" cx="700" cy="210" r="36"/><text class="q" x="700" y="224">?</text>' +
          '<text class="pm" x="728" y="170">+</text><text class="pm" x="728" y="266">−</text>' +
          '<text class="var" x="752" y="222">e</text></g>'
        : '') +
      '<ellipse class="sensor" cx="390" cy="360" rx="13" ry="30"/>' +
      '<path class="sig" d="M390,390 V428"/>' +
      '<rect class="adc" x="345" y="428" width="90" height="46" rx="8"/>' +
      '<text class="lbl" x="390" y="459">ADC</text>' +
      '<path class="sig" d="M435,451 H508" marker-end="url(#' + id + 'm)"/>' +
      '<text class="var" x="520" y="462">y<tspan class="sub" dy="8">k</tspan></text>' +
      '</svg>'
    );
  }

  Deck.anim('circuit', (api) => {
    const host = api.q('.circuit'), withE = host.dataset.e === '1';
    host.innerHTML = circuitSVG(withE);
    const grp = host.querySelector('.dots');
    const PER = 1840, ND = 46, gap = PER / ND, NS = 'http://www.w3.org/2000/svg';
    const dots = [];
    for (let j = 0; j < ND; j++) {
      const c = document.createElementNS(NS, 'circle');
      c.setAttribute('r', '5'); c.setAttribute('class', 'cdot');
      grp.appendChild(c); dots.push(c);
    }
    // Stretches of the loop that pass under a component: carriers are hidden there.
    const hide = [[246, 374], [446, 614], [0, 46], [1794, 1840]];
    if (withE) hide.push([878, 962]);
    const pt = (s) => {
      if (s < 150) return [80, 210 - s];
      s -= 150; if (s < 620) return [80 + s, 60];
      s -= 620; if (s < 300) return [700, 60 + s];
      s -= 300; if (s < 620) return [700 - s, 360];
      s -= 620; return [80, 360 - s];
    };
    const cv = api.q('canvas');
    const S = cv ? api.surface(cv) : null;
    const tau = (L0 / r0) * 1000; // ms
    const I1 = 5 * (1 - Math.exp(-50 / tau));
    const iOf = (t) => (t < 5 ? 0 : t < 55 ? 5 * (1 - Math.exp(-(t - 5) / tau)) : I1 * Math.exp(-(t - 55) / tau));
    let t = 0, pos = 0, st = 0;

    function draw() {
      S.clear();
      const L = 64, W = S.w - L - 34;
      const au = new K.Axes(S, { x: L, y: 34, w: W, h: 74 }, [0, 100], [0, 12]);
      const ai = new K.Axes(S, { x: L, y: 164, w: W, h: S.h - 164 - 64 }, [0, 100], [0, 6]);
      const xt = [0, 20, 40, 60, 80, 100];
      au.bg(); au.grid({ yt: [0, 10], xt, noX: true, ylabel: 'applied voltage u (V)' });
      ai.bg(); ai.grid({ yt: [0, 1, 2, 3, 4, 5, 6], xt, xlabel: 'time (ms)', ylabel: 'current i (A)' });
      au.line([[0, 0], [5, 0], [5, 10], [55, 10], [55, 0], [100, 0]], { color: C.ink, width: 2.5 });
      const pts = [];
      for (let x = 0; x <= 100; x += 0.5) pts.push([x, iOf(x)]);
      ai.line(pts, { color: C.ink, width: 2, alpha: 0.22 });
      ai.line(pts.filter((p) => p[0] <= t), { color: C.ink, width: 3 });
      if (st >= 1) for (let k = 0; k <= 100; k++) ai.dot(k, iOf(k), 3.2, C.ink);
      const g = S.g, cx = ai.X(t);
      g.save(); g.strokeStyle = C.muted; g.lineWidth = 1.5; g.setLineDash([4, 5]);
      g.beginPath(); g.moveTo(cx, au.box.y); g.lineTo(cx, ai.box.y + ai.box.h); g.stroke(); g.restore();
      ai.dot(t, iOf(t), 7, C.ink, true);
      if (st >= 1) K.text(g, 'one sample every Ts = 1 ms', ai.X(60), ai.Y(5.6), { size: 21, color: C.muted, halo: true });
    }

    return {
      step(n) { st = n; },
      frame(dt) {
        let i;
        if (withE) i = 4;
        else { t = (t + dt * 20) % 100; i = iOf(t); }
        pos = (pos + dt * i * 70) % PER;
        for (let j = 0; j < ND; j++) {
          const p = (pos + j * gap) % PER;
          let hidden = false;
          for (const h of hide) if (p >= h[0] && p <= h[1]) { hidden = true; break; }
          if (hidden) { dots[j].setAttribute('opacity', '0'); continue; }
          const q = pt(p);
          dots[j].setAttribute('cx', q[0].toFixed(1)); dots[j].setAttribute('cy', q[1].toFixed(1));
          dots[j].setAttribute('opacity', '1');
        }
        if (S) draw();
      },
    };
  });

  // ================================================================ sensor noise
  Deck.anim('sensor', (api) => {
    const S = api.surface('canvas.scope'), H = api.surface('canvas.hist');
    const sig = api.ctl('sigv');
    const N = 260, sc = new K.Scope(N, ['i', 'y']);
    const rnd = K.rng(11);
    const NB = 31, LO = -1.55, HI = 1.55, BW = (HI - LO) / NB;
    const bins = new Float64Array(NB);
    let cnt = 0, s2 = 0, hmax = 20, k = 0, i = 0, acc = 0, st = 0;
    const u = (k) => (Math.floor(k / 130) % 2 === 0 ? 10 : 4);
    function tick() {
      i = PL.a * i + PL.b * u(k); k++;
      const v = sig.value * K.randn(rnd);
      sc.push({ i, y: i + v });
      const bi = Math.floor((v - LO) / BW);
      if (bi >= 0 && bi < NB) bins[bi]++;
      cnt++; s2 += v * v;
    }
    for (let j = 0; j < 420; j++) tick();
    sig.on(() => { bins.fill(0); cnt = 0; s2 = 0; });

    function drawScope() {
      S.clear();
      const ax = new K.Axes(S, { x: 60, y: 34, w: S.w - 74, h: S.h - 84 }, [0, N - 1], [-0.5, 7]);
      ax.bg();
      ax.grid({ yt: [0, 1, 2, 3, 4, 5, 6, 7], noX: true, ylabel: 'current (A)', xlabel: 'samples every 1 ms, shown about 17× slower' });
      ax.clip(() => {
        K.scopeDots(ax, sc.ch.y, { color: C.meas, r: 4.5, alpha: 0.85 });
        if (st >= 1) K.scopeLine(ax, sc.ch.i, { color: C.truth, width: 2.5, dash: [10, 8] });
      });
    }
    function drawHist(dt) {
      H.clear();
      const peak = Math.max(1, ...bins);
      hmax = K.approach(hmax, peak * 1.2, 4, dt);
      const ax = new K.Axes(H, { x: 26, y: 70, w: H.w - 40, h: H.h - 130 }, [LO, HI], [0, hmax]);
      ax.bg();
      ax.grid({ xt: [-1.5, -1, -0.5, 0, 0.5, 1, 1.5], noY: true, noYAxis: true, xfmt: (v) => (v === 0 ? '0' : fmt(v, 1)), xlabel: 'error y − i (A)' });
      const g = H.g;
      g.save(); g.fillStyle = K.rgba(C.meas, 0.55);
      for (let b = 0; b < NB; b++) {
        if (!bins[b]) continue;
        const x0 = ax.X(LO + b * BW) + 1, x1 = ax.X(LO + (b + 1) * BW) - 1;
        g.fillRect(x0, ax.Y(bins[b]), x1 - x0, ax.Y(0) - ax.Y(bins[b]));
      }
      g.restore();
      const sh = cnt > 1 ? Math.sqrt(s2 / cnt) : sig.value;
      const pts = [];
      for (let v = LO; v <= HI; v += 0.02) pts.push([v, cnt * BW * K.npdf(v, 0, sh)]);
      if (cnt > 20) ax.line(pts, { color: C.ink, width: 2.5 });
      K.text(g, 'measured σ = ' + fmt(sh) + ' A', 26, 26, { size: 22 });
      K.text(g, 'R = σ² = ' + fmt(sh * sh, 3) + ' A²', 26, 54, { size: 22 });
    }
    return {
      steps: 2,
      step(n) { st = n; },
      frame(dt) {
        acc += dt * 60;
        while (acc >= 1) { tick(); acc -= 1; }
        drawScope();
        if (st >= 2) drawHist(dt);
      },
    };
  });

  // ================================================================ model uncertainty
  Deck.anim('model', (api) => {
    const S = api.surface('canvas');
    const rnd = K.rng(5), NT = 70, T = 60, NP = 121;
    const ts = Array.from({ length: NP }, (_, j) => (j * T) / (NP - 1));
    const traj = [];
    for (let j = 0; j < NT; j++) {
      const r = r0 * (1 + 0.07 * K.randn(rnd)), L = L0 * (1 + 0.1 * K.randn(rnd)), du = 0.3 * K.randn(rnd);
      traj.push(ts.map((t) => ((10 + du) / r) * (1 - Math.exp(((-t / 1000) * r) / L))));
    }
    const nom = ts.map((t) => (10 / r0) * (1 - Math.exp(((-t / 1000) * r0) / L0)));
    const mean = ts.map((_, q) => traj.reduce((s, tr) => s + tr[q], 0) / NT);
    const sd = ts.map((_, q) => Math.sqrt(traj.reduce((s, tr) => s + (tr[q] - mean[q]) ** 2, 0) / (NT - 1)));
    let st = 0, reveal = 0, ct = 0;
    const at = (arr, t) => { const f = (t / T) * (NP - 1), j = Math.min(NP - 2, Math.floor(f)); return K.lerp(arr[j], arr[j + 1], f - j); };

    function draw() {
      S.clear();
      const g = S.g, L = 64, W = S.w - L - 14;
      const top = new K.Axes(S, { x: L, y: 34, w: W, h: 380 }, [0, T], [0, 6.5]);
      const xt = [0, 10, 20, 30, 40, 50, 60];
      top.bg(); top.grid({ xt, yt: [0, 1, 2, 3, 4, 5, 6], ylabel: 'current i (A)', xlabel: 'time after the step (ms)' });
      top.clip(() => {
        if (st >= 1) {
          const nShow = Math.round(reveal * (NP - 1));
          for (const tr of traj) top.line(tr.slice(0, nShow + 1).map((v, j) => [ts[j], v]), { color: C.model, width: 1.6, alpha: 0.3 });
        }
        const nomPts = nom.map((v, j) => [ts[j], v]);
        if (st >= 1) top.line(nomPts, { color: C.plot, width: 9 });
        top.line(nomPts, { color: C.model, width: 3.5 });
      });
      if (st >= 2) {
        const tc = 4 + 52 * (0.5 - 0.5 * Math.cos((TAU * ct) / 9));
        const m = at(mean, tc), s = Math.max(0.02, at(sd, tc)), x0 = top.X(tc);
        g.save(); g.strokeStyle = C.muted; g.lineWidth = 1.5; g.setLineDash([4, 5]);
        g.beginPath(); g.moveTo(x0, top.box.y); g.lineTo(x0, top.box.y + top.box.h); g.stroke(); g.restore();
        top.clip(() => K.gaussY(top, x0, m, s, 110, C.model, { fill: 0.22 }));
        for (const tr of traj) top.dot(tc, at(tr, tc), 2.6, C.model);
        K.text(g, 'σ = ' + fmt(s) + ' A', x0 + 14, top.Y(m + 3.6 * s) - 8, { size: 22, halo: true });
        const bot = new K.Axes(S, { x: L, y: 520, w: W, h: S.h - 520 - 64 }, [0, T], [0, 0.5]);
        bot.bg(); bot.grid({ xt, yt: [0, 0.25, 0.5], ylabel: 'spread across all plausible models, σ (A)', xlabel: 'time (ms)' });
        bot.line(sd.map((v, j) => [ts[j], v]), { color: C.model, width: 3 });
        bot.dot(tc, s, 7, C.model, true);
      }
    }
    return {
      steps: 2,
      step(n, o) {
        if (n === 0) reveal = 0;
        if (n === 1) reveal = o.seq ? 0 : 1;
        if (n >= 2) reveal = 1;
        if (n === 2 && o.seq) ct = 0;
        st = n;
      },
      frame(dt) {
        if (st >= 1 && reveal < 1) reveal = Math.min(1, reveal + dt / 1.6);
        if (st >= 2) ct += dt;
        draw();
      },
    };
  });

  // ================================================================ two Gaussians
  Deck.anim('fuse', (api) => {
    const S = api.surface('canvas');
    const cm = api.ctl('sm'), cs = api.ctl('sr'), cy = api.ctl('y');
    const xm = 4.6;
    const out = { m: api.q('.o-m'), y: api.q('.o-y'), x: api.q('.o-x') };
    let st = 0, grow = 0, auto = false, autoT0 = 0, at = 0, ymax = 2;

    function draw(dt) {
      const P = cm.value ** 2, R = cs.value ** 2, Kg = P / (P + R);
      const xf = xm + Kg * (cy.value - xm), sf = Math.sqrt((P * R) / (P + R));
      const e = K.ease(grow);
      const md = K.lerp(xm, xf, e), sdd = K.lerp(cm.value, sf, e);
      out.m.textContent = fmt(xm) + ' ± ' + fmt(cm.value) + ' A';
      out.y.textContent = fmt(cy.value) + ' ± ' + fmt(cs.value) + ' A';
      out.x.textContent = fmt(xf) + ' ± ' + fmt(sf) + ' A';
      const pk = (s) => 1 / (s * Math.sqrt(TAU));
      let top = pk(cm.value);
      if (st >= 1) top = Math.max(top, pk(cs.value));
      if (st >= 2) top = Math.max(top, pk(sdd));
      ymax = K.approach(ymax, top * 1.12, 5, dt);

      S.clear();
      const g = S.g;
      const ax = new K.Axes(S, { x: 30, y: 24, w: S.w - 60, h: S.h - 170 }, [3, 7], [0, ymax]);
      ax.bg();
      ax.grid({ xt: [3, 3.5, 4, 4.5, 5, 5.5, 6, 6.5, 7], xfmt: (v) => fmt(v, 1), noY: true, noYAxis: true, xlabel: 'current (A)' });
      ax.clip(() => {
        K.gaussX(ax, xm, cm.value, 1, C.model, { fill: st >= 2 ? 0.08 : 0.16, alpha: st >= 2 ? 0.8 : 1 });
        if (st >= 1) K.gaussX(ax, cy.value, cs.value, 1, C.meas, { fill: st >= 2 ? 0.08 : 0.16, alpha: st >= 2 ? 0.8 : 1 });
        if (st >= 2) K.gaussX(ax, md, sdd, 1, C.est, { fill: 0.2, width: 4 });
      });
      const tick = (m, s, color) => {
        g.save(); g.strokeStyle = color; g.lineWidth = 2; g.setLineDash([3, 4]);
        g.beginPath(); g.moveTo(ax.X(m), ax.Y(0)); g.lineTo(ax.X(m), Math.max(ax.box.y, ax.Y(K.npdf(m, m, s)))); g.stroke(); g.restore();
      };
      tick(xm, cm.value, C.model);
      if (st >= 1) tick(cy.value, cs.value, C.meas);
      if (st >= 2) tick(md, sdd, C.est);

      if (st >= 2) {
        const y0 = S.h - 46, x0 = ax.box.x + 220, x1 = ax.box.x + ax.box.w - 220;
        g.save(); g.globalAlpha = e;
        g.lineCap = 'round'; g.strokeStyle = C.faint; g.lineWidth = 8;
        g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y0); g.stroke();
        const xk = K.lerp(x0, x1, Kg);
        g.strokeStyle = C.est; g.beginPath(); g.moveTo(x0, y0); g.lineTo(xk, y0); g.stroke();
        g.fillStyle = C.plot; g.beginPath(); g.arc(xk, y0, 17, 0, TAU); g.fill();
        g.fillStyle = C.est; g.beginPath(); g.arc(xk, y0, 13, 0, TAU); g.fill();
        g.restore();
        g.save(); g.globalAlpha = e;
        K.text(g, 'believe the model', x0 - 24, y0 + 8, { size: 24, align: 'right' });
        K.text(g, 'believe the sensor', x1 + 24, y0 + 8, { size: 24 });
        K.text(g, 'K = ' + fmt(Kg), xk, y0 - 30, { size: 26, weight: 700, align: 'center' });
        g.restore();
      }
    }
    return {
      steps: 3,
      step(n, o) {
        if (n === 2 && o.seq) grow = 0; else grow = n >= 2 ? 1 : 0;
        auto = n >= 3;
        if (auto) { at = 0; autoT0 = performance.now(); }
        st = n;
      },
      frame(dt) {
        if (st >= 2 && grow < 1) grow = Math.min(1, grow + dt / 0.9);
        if (auto) {
          if (cm.touched > autoT0 || cs.touched > autoT0 || cy.touched > autoT0) auto = false;
          else {
            at += dt;
            const T = 7, ph = at % (2 * T);
            if (ph < T) {
              cm.set(K.approach(cm.value, 0.35, 4, dt));
              cs.set(0.2 * Math.exp(1.2 * Math.sin((TAU * ph) / T)));
            } else {
              cs.set(K.approach(cs.value, 0.2, 4, dt));
              cm.set(0.35 * Math.exp(0.85 * Math.sin((TAU * (ph - T)) / T)));
            }
          }
        }
        draw(dt);
      },
    };
  });

  // ================================================================ predict / update recursion
  Deck.anim('recursion', (api) => {
    const S = api.surface('canvas');
    const cq = api.ctl('sq'), cr = api.ctl('sv');
    const a = PL.a, b = PL.b, u = 10, W = 9.5;
    const DUR = { predict: 0.9, measure: 0.55, update: 0.85, hold: 0.5 };
    let hist, k, phase, ph, view, rnd, st = 0;
    function reset() {
      rnd = K.rng(21);
      hist = [{ xt: 5.3, y: NaN, xm: NaN, sm: NaN, xp: 3.7, sp: 0.8 }];
      k = 0; phase = 'hold'; ph = 0.5; view = 0;
    }
    reset();
    function advance() {
      const p = hist[k], Q = cq.value ** 2, R = cr.value ** 2;
      const xt = a * p.xt + b * u + cq.value * K.randn(rnd);
      const y = xt + cr.value * K.randn(rnd);
      const xm = a * p.xp + b * u, Pm = a * a * p.sp * p.sp + Q;
      const g = Pm / (Pm + R);
      hist.push({ xt, y, xm, sm: Math.sqrt(Pm), xp: xm + g * (y - xm), sp: Math.sqrt((1 - g) * Pm) });
      k++;
    }
    function steady() {
      const Q = cq.value ** 2, R = cr.value ** 2;
      let P = 0.5, Pm = P;
      for (let j = 0; j < 300; j++) { Pm = a * a * P + Q; P = (Pm * R) / (Pm + R); }
      return [Math.sqrt(Pm), Math.sqrt(P)];
    }

    function draw() {
      S.clear();
      const g = S.g, L = 76, BW = S.w - L - 16;
      const colW = BW / W, xr = [view - 0.55, view - 0.55 + W];
      const U = new K.Axes(S, { x: L, y: 40, w: BW, h: 330 }, xr, [3, 7]);
      U.bg(); U.grid({ yt: [3, 4, 5, 6, 7], noX: true, ylabel: 'current (A)' });
      const amp = (s) => Math.min(colW * 0.62, colW * 0.3 * (0.3 / s));
      const e = K.ease(ph);
      const j0 = Math.max(0, Math.floor(view) - 1), j1 = Math.min(k, Math.ceil(view + W));
      const measured = (j) => j >= 1 && (j < k || phase !== 'predict');
      const settled = (j) => j < k || phase === 'hold';

      U.clip(() => {
        if (st >= 1) U.line(hist.slice(j0, j1 + 1).map((h, q) => [j0 + q, h.xt]), { color: C.truth, width: 2.2, dash: [9, 7] });
        // estimate path through settled posteriors
        const path = [];
        for (let j = j0; j <= j1; j++) if (settled(j)) path.push([j, hist[j].xp]);
        if (phase === 'update' && k >= 1) path.push([k, K.lerp(hist[k].xm, hist[k].xp, e)]);
        U.line(path, { color: C.est, width: 3 });
        for (let j = j0; j <= j1; j++) {
          const h = hist[j];
          if (settled(j)) K.gaussY(U, U.X(j), h.xp, h.sp, amp(h.sp), C.est, { alpha: j < k ? 0.35 : 1, fill: 0.16 });
          if (measured(j) && phase !== 'update') U.dot(j, h.y, 6, C.meas, true);
        }
        if (k >= 1) {
          const p = hist[k - 1], h = hist[k];
          if (phase === 'predict') {
            const col = K.lerp(k - 1, k, e), m = K.lerp(p.xp, h.xm, e), s = K.lerp(p.sp, h.sm, e);
            K.gaussY(U, U.X(col), m, s, amp(s), C.model, { alpha: e, fill: 0.18 });
            K.gaussY(U, U.X(col), m, s, amp(s), C.est, { alpha: 1 - e, fill: 0.1 });
          } else if (phase === 'measure') {
            K.gaussY(U, U.X(k), h.xm, h.sm, amp(h.sm), C.model, { fill: 0.18 });
            K.gaussY(U, U.X(k), h.y, cr.value, amp(cr.value) * e, C.meas, { dir: -1, alpha: e, fill: 0.16 });
          } else if (phase === 'update') {
            K.gaussY(U, U.X(k), h.xm, h.sm, amp(h.sm), C.model, { alpha: 1 - e, fill: 0.12 });
            K.gaussY(U, U.X(k), h.y, cr.value, amp(cr.value), C.meas, { dir: -1, alpha: 1 - e, fill: 0.12 });
            const m = K.lerp(h.xm, h.xp, e), s = K.lerp(h.sm, h.sp, e);
            K.gaussY(U, U.X(k), m, s, amp(s), C.est, { fill: 0.2 });
            U.dot(k, h.y, 6, C.meas, true);
            for (let j = j0; j < k; j++) if (measured(j)) U.dot(j, hist[j].y, 6, C.meas, true);
          }
        }
      });
      const label = { predict: 'predict: belief moves with the model and widens', measure: 'a measurement arrives', update: 'update: belief narrows toward the measurement', hold: '' }[phase];
      if (label && k >= 1) K.text(g, label, Math.min(U.box.x + U.box.w - 8, Math.max(U.box.x + 8, U.X(k) - 120)), U.box.y + 34, { size: 23, weight: 600, halo: true });

      if (st >= 1) {
        const D = new K.Axes(S, { x: L, y: 440, w: BW, h: S.h - 440 - 54 }, xr, [0, 0.9]);
        D.bg(); D.grid({ yt: [0, 0.3, 0.6, 0.9], noX: true, ylabel: 'uncertainty σ (A)' });
        const [smI, spI] = steady();
        D.clip(() => {
          D.line([[xr[0], smI], [xr[1], smI]], { color: C.model, width: 1.6, dash: [6, 6], alpha: 0.8 });
          D.line([[xr[0], spI], [xr[1], spI]], { color: C.est, width: 1.6, dash: [6, 6], alpha: 0.8 });
          for (let j = Math.max(1, j0); j <= j1; j++) {
            const p = hist[j - 1], h = hist[j];
            if (j < k || phase !== 'predict') D.line([[j - 1, p.sp], [j, h.sm]], { color: C.model, width: 3 });
            else D.line([[j - 1, p.sp], [K.lerp(j - 1, j, e), K.lerp(p.sp, h.sm, e)]], { color: C.model, width: 3 });
            if (j < k || phase === 'hold') D.line([[j, h.sm], [j, h.sp]], { color: C.est, width: 3 });
            else if (phase === 'update') D.line([[j, h.sm], [j, K.lerp(h.sm, h.sp, e)]], { color: C.est, width: 3 });
          }
        });
        K.text(g, 'steady state: the same zig-zag whatever the data', D.box.x + D.box.w - 10, D.Y(Math.max(smI, spI)) - 12, { size: 21, color: C.muted, align: 'right', halo: true });
        g.save(); g.fillStyle = C.muted; g.font = K.font(20); g.textAlign = 'center'; g.textBaseline = 'top';
        for (let j = Math.ceil(xr[0]); j <= xr[1]; j++) g.fillText('k = ' + j, D.X(j), D.box.y + D.box.h + 8);
        g.restore();
      }
    }
    return {
      steps: 1,
      step(n) { st = n; },
      reset,
      frame(dt) {
        ph += dt / DUR[phase];
        if (ph >= 1) {
          ph = 0;
          phase = { hold: 'predict', predict: 'measure', measure: 'update', update: 'hold' }[phase];
          if (phase === 'predict') advance();
        }
        view = K.approach(view, Math.max(0, k - (W - 2.2)), 3, dt);
        draw();
      },
    };
  });

  // ================================================================ scalar KF, live
  Deck.anim('live1', (api) => {
    const S = api.surface('canvas');
    const cv = api.ctl('sv'), cq = api.ctl('sq');
    const N = 320, sc = new K.Scope(N, ['i', 'y', 'm', 'x', 's']);
    const T = zoh(2.0, 0.02, Ts), M = zoh(2.2, 0.019, Ts); // real plant vs. the filter's model
    const rnd = K.rng(8);
    const err = { y: new K.Ring(N), m: new K.Ring(N), x: new K.Ring(N) };
    const meters = {};
    ['y', 'm', 'x'].forEach((key) => { meters[key] = { bar: api.q('.meter[data-k="' + key + '"] i'), val: api.q('.meter[data-k="' + key + '"] .m-val') }; });
    let k = 0, i = 0, m = 0, x = 0, P = 1, acc = 0, st = 0;
    const u = (k) => (Math.floor(k / 80) % 2 === 0 ? 10 : 4);
    function tick() {
      const uk = u(k);
      const y = i + cv.value * K.randn(rnd);
      const R = cv.value ** 2, g = P / (P + R);
      x += g * (y - x); P *= 1 - g;
      sc.push({ i, y, m, x, s: Math.sqrt(P) });
      err.y.push((y - i) ** 2); err.m.push((m - i) ** 2); err.x.push((x - i) ** 2);
      const Q = cq.value ** 2;
      x = M.a * x + M.b * uk; P = M.a * M.a * P + Q;
      m = M.a * m + M.b * uk;
      i = T.a * i + T.b * uk + 0.01 * K.randn(rnd);
      k++;
    }
    for (let j = 0; j < N; j++) tick();
    const rms = (ring) => { let s = 0; for (let j = 0; j < ring.len; j++) s += ring.at(j); return Math.sqrt(s / Math.max(1, ring.len)); };

    function draw() {
      S.clear();
      const ax = new K.Axes(S, { x: 60, y: 34, w: S.w - 74, h: S.h - 84 }, [0, N - 1], [0, 7]);
      ax.bg(); ax.grid({ yt: [0, 1, 2, 3, 4, 5, 6, 7], noX: true, ylabel: 'current (A)', xlabel: 'one sample per ms, slowed down' });
      ax.clip(() => {
        K.scopeDots(ax, sc.ch.y, { color: C.meas, r: 4, alpha: 0.7 });
        if (st >= 1) K.scopeLine(ax, sc.ch.m, { color: C.model, width: 3.5 });
        if (st >= 2) {
          K.scopeBand(ax, sc.ch.x, sc.ch.s, 2, { color: C.est, alpha: 0.2 });
          K.scopeLine(ax, sc.ch.x, { color: C.est, width: 3.5 });
        }
        K.scopeLine(ax, sc.ch.i, { color: C.truth, width: 2.2, dash: [9, 7] });
      });
      for (const key of ['y', 'm', 'x']) {
        const v = rms(err[key]);
        meters[key].bar.style.width = Math.min(100, (v / 0.6) * 100) + '%';
        meters[key].val.textContent = fmt(v) + ' A';
      }
    }
    return {
      steps: 2,
      step(n) { st = n; },
      frame(dt) { acc += dt * 60; while (acc >= 1) { tick(); acc -= 1; } draw(); },
    };
  });

  // ================================================================ possible worlds (particles): predict tilts, the sensor filters
  // Same numbers on this slide and the next: prior i ~ N(3.0, 0.15^2) A, e ~ N(1, 3^2) V,
  // a = 0.8, b = 0.1 (coarse Ts so the tilt is visible), sensor sigma 0.1 A, real circuit (i, e) = (3 A, 4 V).
  Deck.anim('worlds', (api) => {
    const S = api.surface('canvas.main'), Mn = api.surface('canvas.mini');
    const a = 0.8, b = 0.1, u = 10, Qi = 0.002, Qe = 0.04, sR = 0.1, Rm = sR * sR;
    const T = { i: 3.0, e: 4.0 }, N = 700;
    const out = { b: api.q('.o-sb'), a: api.q('.o-sa'), y: api.q('.o-yk') };
    const pi = new Float64Array(N), pe = new Float64Array(N), oi = new Float64Array(N), oe = new Float64Array(N), w = new Float64Array(N);
    const DUR = { predict: 1.5, measure: 0.9, resample: 1.0, hold: 0.9 };
    let rnd, kf, kfPrior, yk, phase, pt, st = 0, auto = false, overlay = false, seHist, sdB, sdA, cameFromKept;

    const kfPredict = (s) => {
      const [i, e] = s.m, [p, c, q] = s.P;
      return { m: [a * i + b * (u - e), e], P: [a * a * p - 2 * a * b * c + b * b * q + Qi, a * c - b * q, q + Qe] };
    };
    const kfUpdate = (s, y) => {
      const [p, c, q] = s.P, Sv = p + Rm, nu = y - s.m[0];
      return { m: [s.m[0] + (p / Sv) * nu, s.m[1] + (c / Sv) * nu], P: [p - (p * p) / Sv, c - (p * c) / Sv, q - (c * c) / Sv] };
    };
    function stats(weighted) {
      let sw = 0, m = 0, v = 0;
      for (let j = 0; j < N; j++) { const ww = weighted ? w[j] : 1; sw += ww; m += ww * pe[j]; }
      m /= sw;
      for (let j = 0; j < N; j++) { const ww = weighted ? w[j] : 1; v += ww * (pe[j] - m) ** 2; }
      return { m, s: Math.sqrt(v / sw) };
    }
    function reset() {
      rnd = K.rng(12);
      for (let j = 0; j < N; j++) { pi[j] = 3.0 + 0.15 * K.randn(rnd); pe[j] = 1.0 + 3.0 * K.randn(rnd); w[j] = 1; }
      kf = { m: [3.0, 1.0], P: [0.0225, 0, 9] }; kfPrior = null; yk = null;
      phase = 'prior'; pt = 1; seHist = [3.0]; sdB = stats(false); sdA = null; cameFromKept = false;
    }
    function doPredict() {
      for (let j = 0; j < N; j++) {
        oi[j] = pi[j]; oe[j] = pe[j];
        pi[j] = a * pi[j] + b * (u - pe[j]) + Math.sqrt(Qi) * K.randn(rnd);
        pe[j] = pe[j] + Math.sqrt(Qe) * K.randn(rnd);
        w[j] = 1;
      }
      kfPrior = kfPredict(kf); sdB = stats(false); sdA = null;
    }
    function doMeasure() {
      yk = T.i + sR * K.randn(rnd);
      let mx = 0;
      for (let j = 0; j < N; j++) { w[j] = Math.exp(-0.5 * ((yk - pi[j]) / sR) ** 2); mx = Math.max(mx, w[j]); }
      for (let j = 0; j < N; j++) w[j] /= mx;
      sdA = stats(true);
      kf = kfUpdate(kfPrior, yk);
      seHist.push(Math.sqrt(kf.P[2]));
    }
    function doResample() { // systematic resampling: keep worlds in proportion to how well they agree
      let sum = 0;
      for (let j = 0; j < N; j++) sum += w[j];
      const ni = new Float64Array(N), ne = new Float64Array(N);
      let k = 0, c = w[0] / sum;
      const u0 = rnd() / N;
      for (let m = 0; m < N; m++) {
        const t = u0 + m / N;
        while (c < t && k < N - 1) { k++; c += w[k] / sum; }
        ni[m] = pi[k]; ne[m] = pe[k];
      }
      pi.set(ni); pe.set(ne); w.fill(1);
    }
    function finish() { // complete an animation that is still running
      if (phase === 'predict') phase = 'predicted';
      else if (phase === 'measure') phase = 'measured';
      else if (phase === 'resample') { doResample(); phase = 'kept'; }
      else if (phase === 'hold') phase = 'kept';
    }
    reset();

    function drawMini() {
      Mn.clear();
      const n = 13, hist = seHist.slice(-n), off = Math.max(0, seHist.length - n);
      const ax = new K.Axes(Mn, { x: 56, y: 40, w: Mn.w - 70, h: Mn.h - 104 }, [off - 0.4, off + n - 0.6], [0, 3.2]);
      ax.bg();
      const xt = [];
      for (let j = off; j < off + n; j += 2) xt.push(j);
      ax.grid({ yt: [0, 1, 2, 3], xt, ylabel: 'uncertainty in e after each sample (V)', xlabel: 'sample' });
      ax.line(hist.map((v, j) => [off + j, v]), { color: C.est, width: 2.5 });
      hist.forEach((v, j) => ax.dot(off + j, v, 5, C.est));
    }
    function star(g, x, y, r) {
      g.beginPath();
      for (let j = 0; j < 10; j++) {
        const rr = j % 2 ? r * 0.45 : r, t = -Math.PI / 2 + (j * Math.PI) / 5;
        g.lineTo(x + rr * Math.cos(t), y + rr * Math.sin(t));
      }
      g.closePath();
    }
    function draw() {
      S.clear();
      const g = S.g;
      const ax = new K.Axes(S, { x: 170, y: 40, w: S.w - 186, h: S.h - 104 }, [2.0, 4.6], [-8, 11]);
      ax.bg();
      ax.grid({ xt: [2, 2.5, 3, 3.5, 4, 4.5], yt: [-8, -4, 0, 4, 8], xfmt: (v) => fmt(v, 1), xlabel: 'current i (A), measured' });
      K.text(g, 'voltage e (V), never measured', ax.box.x + 14, ax.box.y + 32, { size: 22, color: C.muted, halo: true });
      const e = K.ease(pt);
      const moving = phase === 'predict';
      const weighted = phase === 'measure' || phase === 'measured' || phase === 'resample';
      const wf = phase === 'measure' ? e : weighted ? 1 : 0;
      const kept = phase === 'kept' || phase === 'hold';

      ax.clip(() => {
        if (yk !== null && weighted) {
          g.save(); g.globalAlpha = wf;
          g.fillStyle = K.rgba(C.meas, 0.13);
          g.fillRect(ax.X(yk - 2 * sR), ax.box.y, ax.X(yk + 2 * sR) - ax.X(yk - 2 * sR), ax.box.h);
          g.strokeStyle = C.meas; g.lineWidth = 3;
          g.beginPath(); g.moveTo(ax.X(yk), ax.box.y); g.lineTo(ax.X(yk), ax.box.y + ax.box.h); g.stroke();
          g.restore();
        }
        g.save();
        for (let j = 0; j < N; j++) {
          const x = moving ? K.lerp(oi[j], pi[j], e) : pi[j], y = moving ? K.lerp(oe[j], pe[j], e) : pe[j];
          const X = ax.X(x), Y = ax.Y(y);
          if (kept) {
            g.globalAlpha = 0.55; g.fillStyle = C.est;
            g.beginPath(); g.arc(X, Y, 3.2, 0, TAU); g.fill();
          } else if (weighted) {
            const fade = phase === 'resample' ? 1 - e : 1;
            g.globalAlpha = (0.42 * (1 - wf) + 0.1 * wf) * fade; g.fillStyle = C.model;
            g.beginPath(); g.arc(X, Y, 3, 0, TAU); g.fill();
            const wa = wf * w[j] * (phase === 'resample' ? (w[j] > 0.25 ? 1 : 1 - e) : 1);
            if (wa > 0.02) { g.globalAlpha = Math.min(1, wa); g.fillStyle = C.est; g.beginPath(); g.arc(X, Y, 3.6, 0, TAU); g.fill(); }
          } else if (moving && cameFromKept) {
            g.globalAlpha = 0.55 * (1 - e); g.fillStyle = C.est; g.beginPath(); g.arc(X, Y, 3.2, 0, TAU); g.fill();
            g.globalAlpha = 0.42 * e; g.fillStyle = C.model; g.beginPath(); g.arc(X, Y, 3, 0, TAU); g.fill();
          } else {
            g.globalAlpha = 0.42; g.fillStyle = C.model;
            g.beginPath(); g.arc(X, Y, 3, 0, TAU); g.fill();
          }
        }
        g.restore();
        if (overlay) {
          const ell = (s, color, alpha) => {
            if (!s || alpha <= 0.01) return;
            g.save(); g.globalAlpha = alpha;
            K.ellipse(ax, s.m[0], s.m[1], s.P[0], s.P[1], s.P[2], 2, { color, width: 3.2 });
            ax.dot(s.m[0], s.m[1], 7, color, true);
            g.restore();
          };
          if (phase === 'prior') ell(kf, C.model, 1);
          else if (moving) ell(kfPrior, C.model, e);
          else if (phase === 'resample') { ell(kfPrior, C.model, 1 - e); ell(kf, C.est, e); }
          else if (kept) ell(kf, C.est, 1);
          else ell(kfPrior, C.model, 1);
        }
        g.save(); g.fillStyle = C.ink; g.strokeStyle = C.plot; g.lineWidth = 3;
        star(g, ax.X(T.i), ax.Y(T.e), 13); g.stroke(); g.fill(); g.restore();
        K.text(g, 'real circuit', ax.X(T.i) + 18, ax.Y(T.e) - 12, { size: 21, halo: true });
        if (yk !== null && weighted) K.text(g, 'sensor: ' + fmt(yk) + ' A', ax.X(yk) + 12, ax.box.y + ax.box.h - 18, { size: 21, halo: true });
      });

      // spread of e before / after, as Gaussians lying on the left edge
      const x0 = ax.box.x - 76;
      const showAfter = sdA && (phase === 'resample' || kept);
      g.save(); g.beginPath(); g.rect(0, ax.box.y, ax.box.x - 60, ax.box.h); g.clip();
      K.gaussY(ax, x0, sdB.m, sdB.s, 58, C.model, { dir: -1, fill: 0.14, width: 2.5 });
      if (showAfter) K.gaussY(ax, x0, sdA.m, sdA.s, Math.min(88, (58 * sdB.s) / sdA.s), C.est, { dir: -1, fill: 0.22, width: 3, alpha: phase === 'resample' ? e : 1 });
      g.restore();
      const keyLine = (yy, color, label) => {
        g.save(); g.strokeStyle = color; g.lineWidth = 4; g.lineCap = 'round';
        g.beginPath(); g.moveTo(14, yy - 7); g.lineTo(40, yy - 7); g.stroke(); g.restore();
        K.text(g, label, 50, yy, { size: 20, color: C.muted });
      };
      keyLine(ax.box.y + ax.box.h + 32, C.model, 'e before');
      if (showAfter) keyLine(ax.box.y + ax.box.h + 58, C.est, 'e after');

      out.b.textContent = fmt(sdB.s) + ' V';
      out.a.textContent = sdA ? fmt(sdA.s) + ' V' : '–';
      if (out.y) out.y.textContent = yk !== null ? fmt(yk) + ' A' : '–';
      if (st >= 5) drawMini();
    }

    return {
      steps: 5,
      reset,
      step(n, o) {
        st = n; overlay = n >= 4; auto = n >= 5;
        if (o.seq) {
          finish();
          if (n === 1) { doPredict(); phase = 'predict'; pt = 0; cameFromKept = false; }
          else if (n === 2) { doMeasure(); phase = 'measure'; pt = 0; }
          else if (n === 3) { phase = 'resample'; pt = 0; }
          else if (n === 5) { phase = 'hold'; pt = 0; }
          return;
        }
        reset();
        if (n >= 1) { doPredict(); phase = 'predicted'; }
        if (n >= 2) { doMeasure(); phase = 'measured'; }
        if (n >= 3) { doResample(); phase = 'kept'; }
        if (n >= 5) { phase = 'hold'; pt = 0; }
      },
      frame(dt) {
        if (phase === 'predict' || phase === 'measure' || phase === 'resample' || phase === 'hold') {
          pt = Math.min(1, pt + dt / DUR[phase]);
          if (pt >= 1) {
            if (phase === 'predict') { phase = 'predicted'; if (auto) { doMeasure(); phase = 'measure'; pt = 0; } }
            else if (phase === 'measure') { phase = 'measured'; if (auto) { phase = 'resample'; pt = 0; } }
            else if (phase === 'resample') { doResample(); phase = 'kept'; if (auto) { phase = 'hold'; pt = 0; } }
            else if (phase === 'hold') { doPredict(); cameFromKept = true; phase = 'predict'; pt = 0; }
          }
        }
        draw();
      },
    };
  });

  // ================================================================ the best guess: old guess + slope x surprise
  // The cloud is the predicted (reading, e) pair from the previous slide, as one Gaussian.
  Deck.anim('joint', (api) => {
    const S = api.surface('canvas');
    const crho = api.ctl('rho');
    const mx = 1.0, sx = 3.0, my = 3.3, sy = 0.34, NPt = 900, half = 0.025;
    const rnd = K.rng(17), Z = [];
    for (let j = 0; j < NPt; j++) Z.push([K.randn(rnd), K.randn(rnd)]);
    const o = (c) => api.q('.o-' + c);
    const out = { nw: o('new'), old: o('old'), slope: o('slope'), surp: o('surp'), sx: o('sx'), sxy: o('sxy') };
    const sgn = (v, d) => (v < 0 ? '−' : '') + Math.abs(v).toFixed(d == null ? 2 : d);
    let y0 = 3.0, auto = false, at = 0, st = 0, dragging = false;
    const lay = () => new K.Axes(S, { x: 160, y: 40, w: S.w - 176, h: S.h - 104 }, [my - 3.3 * sy, my + 3.3 * sy], [mx - 3.3 * sx, mx + 3.3 * sx]);
    const setY = (ev) => { const ax = lay(); y0 = K.clamp(ax.iX(S.local(ev)[0]), my - 3 * sy, my + 3 * sy); };
    S.cv.addEventListener('pointerdown', (ev) => { if (st < 1) return; dragging = true; auto = false; S.cv.setPointerCapture(ev.pointerId); setY(ev); });
    S.cv.addEventListener('pointermove', (ev) => { if (dragging) setY(ev); });
    S.cv.addEventListener('pointerup', () => { dragging = false; });
    S.cv.addEventListener('pointercancel', () => { dragging = false; });

    function draw() {
      const rho = crho.value, c = Math.sqrt(1 - rho * rho), slope = rho * (sx / sy);
      const mc = mx + slope * (y0 - my), sc = sx * c;
      out.nw.textContent = sgn(mc) + ' V';
      out.old.textContent = sgn(mx) + ' V';
      out.slope.textContent = sgn(slope) + ' V/A';
      out.surp.textContent = '(' + fmt(y0) + ' − ' + fmt(my) + ') A';
      out.sx.textContent = fmt(sx) + ' V';
      out.sxy.textContent = fmt(sc) + ' V';
      S.clear();
      const g = S.g, ax = lay();
      ax.bg();
      ax.grid({ xt: [2.5, 3, 3.5, 4], yt: [-8, -4, 0, 4, 8], xfmt: (v) => fmt(v, 1), xlabel: 'current reading y (A)' });
      K.text(g, 'voltage e (V)', ax.box.x + 14, ax.box.y + 32, { size: 22, color: C.muted, halo: true });
      ax.clip(() => {
        if (st >= 1) {
          g.save(); g.fillStyle = K.rgba(C.meas, 0.1);
          g.fillRect(ax.X(y0 - half), ax.box.y, ax.X(y0 + half) - ax.X(y0 - half), ax.box.h); g.restore();
        }
        g.save();
        for (const z of Z) {
          const y = my + sy * z[0], x = mx + sx * (rho * z[0] + c * z[1]);
          const hit = st >= 1 && Math.abs(y - y0) < half;
          g.globalAlpha = hit ? 1 : st >= 1 ? 0.22 : 0.42;
          g.fillStyle = hit ? C.est : C.model;
          g.beginPath(); g.arc(ax.X(y), ax.Y(x), hit ? 4.5 : 3, 0, TAU); g.fill();
        }
        g.restore();
        K.ellipse(ax, my, mx, sy * sy, rho * sx * sy, sx * sx, 2, { color: C.model, width: 2.2 });
        if (st >= 2) {
          ax.line([[ax.xr[0], mx + slope * (ax.xr[0] - my)], [ax.xr[1], mx + slope * (ax.xr[1] - my)]], { color: C.est, width: 2.5, dash: [12, 8] });
          const lx = my - 2.9 * sy;
          K.text(g, 'best guess of e for every reading', ax.X(lx) + 10, ax.Y(mx + slope * (lx - my)) + (slope < 0 ? 34 : -16), { size: 21, halo: true });
        }
        ax.dot(my, mx, 8, C.model, true);
        if (st === 0) K.text(g, 'centre: what we expected before the reading', ax.X(my) + 16, ax.Y(mx) + 6, { size: 21, halo: true });
        if (st >= 1) {
          const xl = ax.X(y0);
          g.save(); g.strokeStyle = C.meas; g.lineWidth = 3;
          g.beginPath(); g.moveTo(xl, ax.box.y); g.lineTo(xl, ax.box.y + ax.box.h); g.stroke(); g.restore();
          K.gaussY(ax, xl, mc, sc, 110, C.est, { fill: 0.22, width: 3 });
          // the jump from the old guess to the new one
          g.save(); g.strokeStyle = C.est; g.lineWidth = 2; g.setLineDash([4, 4]);
          g.beginPath(); g.moveTo(ax.X(my), ax.Y(mx)); g.lineTo(xl, ax.Y(mx)); g.lineTo(xl, ax.Y(mc)); g.stroke(); g.restore();
          ax.dot(y0, mc, 9, C.est, true);
        }
      });
      const x0 = ax.box.x - 76;
      g.save(); g.beginPath(); g.rect(0, ax.box.y, ax.box.x - 60, ax.box.h); g.clip();
      K.gaussY(ax, x0, mx, sx, 58, C.model, { dir: -1, fill: 0.14, width: 2.5 });
      if (st >= 1) K.gaussY(ax, x0, mc, sc, Math.min(88, (58 * sx) / sc), C.est, { dir: -1, fill: 0.22, width: 3 });
      g.restore();
      const keyLine = (yy, color, label) => {
        g.save(); g.strokeStyle = color; g.lineWidth = 4; g.lineCap = 'round';
        g.beginPath(); g.moveTo(14, yy - 7); g.lineTo(40, yy - 7); g.stroke(); g.restore();
        K.text(g, label, 50, yy, { size: 20, color: C.muted });
      };
      keyLine(ax.box.y + ax.box.h + 32, C.model, 'e before');
      if (st >= 1) keyLine(ax.box.y + ax.box.h + 58, C.est, 'e after');
    }
    return {
      steps: 3,
      step(n, o2) { st = n; auto = n >= 3; if (auto && o2.seq) at = (Math.asin(K.clamp((y0 - my) / (1.7 * sy), -1, 1)) * 7) / TAU; },
      reset() { y0 = 3.0; },
      frame(dt) {
        if (auto && !dragging) { at += dt; y0 = my + 1.7 * sy * Math.sin((TAU * at) / 7); }
        draw();
      },
    };
  });

  // ================================================================ two-state KF: estimating e from i
  Deck.anim('live2', (api) => {
    const S = api.surface('canvas');
    const cq = api.ctl('qe');
    const N = 420, sc = new K.Scope(N, ['i', 'y', 'xi', 'e', 'xe', 'se']);
    const a = PL.a, b = PL.b, sv = 0.2, R = sv * sv, qi = 4e-4;
    const levels = [0, 2.5, 2.5, 0, -2, 0.5, 3];
    const eTrue = (k) => levels[Math.floor(k / 260) % levels.length] + 0.6 * Math.sin((TAU * k) / 520);
    const u = (k) => (Math.floor(k / 90) % 2 === 0 ? 11 : 6);
    const rnd = K.rng(29), errs = new K.Ring(N), oRms = api.q('.o-rms');
    let k = 0, i = 0, x = [0, 0], P = [1, 0, 25], acc = 0, st = 0, target = null, stepAt = 0;
    function tick() {
      const e = eTrue(k), uk = u(k), y = i + sv * K.randn(rnd);
      const [p, c, q] = P, Sv = p + R, nu = y - x[0];
      x = [x[0] + (p / Sv) * nu, x[1] + (c / Sv) * nu];
      P = [p - (p * p) / Sv, c - (p * c) / Sv, q - (c * c) / Sv];
      sc.push({ i, y, xi: x[0], e, xe: x[1], se: Math.sqrt(Math.max(P[2], 0)) });
      errs.push((x[1] - e) ** 2);
      const qe = cq.value ** 2, [p2, c2, q2] = P;
      x = [a * x[0] + b * (uk - x[1]), x[1]];
      P = [a * a * p2 - 2 * a * b * c2 + b * b * q2 + qi, a * c2 - b * q2, q2 + qe];
      i = a * i + b * (uk - e);
      k++;
    }
    for (let j = 0; j < N; j++) tick();

    function draw() {
      S.clear();
      const L = 62, W = S.w - L - 14, hh = (S.h - 150) / 2;
      const A1 = new K.Axes(S, { x: L, y: 36, w: W, h: hh }, [0, N - 1], [0, 8]);
      const A2 = new K.Axes(S, { x: L, y: 36 + hh + 76, w: W, h: hh }, [0, N - 1], [-4, 5]);
      A1.bg(); A1.grid({ yt: [0, 2, 4, 6, 8], noX: true, ylabel: 'current i (A): measured' });
      A2.bg(); A2.grid({ yt: [-4, -2, 0, 2, 4], noX: true, ylabel: 'voltage e (V): never measured', xlabel: 'one sample per ms, slowed down' });
      A1.clip(() => {
        K.scopeDots(A1, sc.ch.y, { color: C.meas, r: 3.2, alpha: 0.6 });
        if (st >= 1) K.scopeLine(A1, sc.ch.xi, { color: C.est, width: 3 });
        K.scopeLine(A1, sc.ch.i, { color: C.truth, width: 2, dash: [9, 7] });
      });
      A2.clip(() => {
        if (st >= 1) {
          K.scopeBand(A2, sc.ch.xe, sc.ch.se, 2, { color: C.est, alpha: 0.2 });
          K.scopeLine(A2, sc.ch.xe, { color: C.est, width: 3.5 });
        }
        K.scopeLine(A2, sc.ch.e, { color: C.truth, width: 2.5, dash: [9, 7] });
      });
      if (st >= 1) { let s = 0; for (let j = 0; j < errs.len; j++) s += errs.at(j); oRms.textContent = fmt(Math.sqrt(s / errs.len)) + ' V'; }
      else oRms.textContent = '–';
    }
    return {
      steps: 3,
      step(n) {
        st = n; stepAt = performance.now();
        target = n <= 1 ? 0.05 : n === 2 ? 0.01 : 0.3;
      },
      frame(dt) {
        if (target !== null) {
          if (cq.touched > stepAt) target = null; // the presenter grabbed the slider
          else {
            const lv = K.approach(Math.log(cq.value), Math.log(target), 5, dt);
            cq.set(Math.exp(lv));
            if (Math.abs(lv - Math.log(target)) < 0.005) { cq.set(target); target = null; }
          }
        }
        acc += dt * 60;
        while (acc >= 1) { tick(); acc -= 1; }
        draw();
      },
    };
  });
})();
