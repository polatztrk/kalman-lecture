/* part3.js: animations for Part III, a dual-active-bridge converter.
   Model and controller live in drives.js (DabSim). Same colour meanings as before. */
(function () {
  'use strict';
  const C = K.C, TAU = K.TAU, D = window.Drives;
  const fmt = (v, d) => v.toFixed(d == null ? 2 : d);
  function advance(acc, dt, slow, Ts, fn) {
    acc.v += dt * slow;
    let n = 0;
    while (acc.v >= Ts && n < 900) { fn(); acc.v -= Ts; n++; }
    if (n >= 900) acc.v = 0;
  }

  // ================================================================ III.1 phase shift sets the power
  Deck.anim('dabWave', (api) => {
    const S = api.surface('canvas'), cp = api.ctl('phi');
    const out = { p: api.q('.o-p'), ib: api.q('.o-ib') };
    const P = D.DAB_P, T = 1 / P.fs, V2N = P.n * P.V2ref;
    let t = 0, st = 0, imax = 14;
    function wave(phi) {
      const sh = (phi / TAU) * T;
      const v1 = (tt) => ((((tt % T) + T) % T) < T / 2 ? P.V1 : -P.V1);
      const v2 = (tt) => { const u = (((tt - sh) % T) + T) % T; return u < T / 2 ? V2N : -V2N; };
      const m = 600, h = T / 2 / m;
      let dI = 0;
      for (let j = 0; j < m; j++) { const tt = (j + 0.5) * h; dI += ((v1(tt) - v2(tt)) / P.L) * h; }
      const n = 1200, dt = (2 * T) / n, pts = [];
      let i = -dI / 2, sum = 0;
      for (let j = 0; j <= n; j++) {
        const tt = j * dt, s2 = v2(tt + 1e-12) > 0 ? 1 : -1;
        pts.push([tt * 1e6, v1(tt + 1e-12), v2(tt + 1e-12), i, P.n * i * s2]);
        if (j < n) sum += P.n * i * s2;
        i += ((v1(tt + dt / 2) - v2(tt + dt / 2)) / P.L) * dt;
      }
      return { pts, sh, avg: sum / n };
    }
    function box(g, x, y, w, h, label) {
      g.save(); g.fillStyle = C.plot; g.strokeStyle = C.ink; g.lineWidth = 2.5;
      g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, 8); else g.rect(x, y, w, h); g.fill(); g.stroke(); g.restore();
      K.text(g, label, x + w / 2, y + h / 2 + 8, { size: 22, align: 'center' });
    }
    function diagram(g) {
      const y = 18, h = 60, yc = y + h / 2;
      g.save(); g.strokeStyle = C.ink; g.lineWidth = 2.5;
      g.beginPath(); g.moveTo(60, yc); g.lineTo(1060, yc); g.stroke();
      g.fillStyle = C.paper; g.fillRect(388, yc - 6, 128, 12);
      g.lineWidth = 3; g.beginPath(); g.moveTo(388, yc);
      for (let k = 0; k < 4; k++) g.arc(404 + k * 32, yc, 16, Math.PI, 0);
      g.lineTo(516, yc); g.stroke(); g.restore();
      box(g, 20, y, 120, h, '400 V');
      box(g, 200, y, 150, h, 'bridge 1');
      K.text(g, 'L', 452, y - 2, { size: 24, align: 'center' });
      box(g, 550, y, 100, h, 'n : 1');
      box(g, 690, y, 150, h, 'bridge 2');
      box(g, 880, y, 64, h, 'C');
      box(g, 980, y, 120, h, 'load');
      K.text(g, 'v1', 275, y + h + 28, { size: 21, color: C.muted, align: 'center' });
      K.text(g, 'v2', 912, y + h + 28, { size: 21, color: C.muted, align: 'center' });
      K.text(g, 'not measured', 1040, y + h + 28, { size: 21, color: C.muted, align: 'center' });
    }
    function draw() {
      const phi = (cp.value * Math.PI) / 180;
      const ib = D.dabIb(phi, P.V1);
      out.p.textContent = fmt((ib * P.V2ref) / 1000, 2) + ' kW';
      out.ib.textContent = fmt(ib, 1) + ' A';
      S.clear();
      const g = S.g;
      diagram(g);
      const { pts, sh } = wave(phi);
      const L0 = 96, W = S.w - L0 - 24, xr = [0, 20], xt = [0, 5, 10, 15, 20];
      const A1 = new K.Axes(S, { x: L0, y: 172, w: W, h: 96 }, xr, [-560, 560]);
      const A2 = new K.Axes(S, { x: L0, y: 318, w: W, h: 96 }, xr, [-560, 560]);
      const peak = Math.max(...pts.map((p) => Math.abs(p[3])));
      imax = K.approach(imax, Math.max(12, peak * 1.2), 6, 1 / 60);
      const A3 = new K.Axes(S, { x: L0, y: 466, w: W, h: 240 }, xr, [-imax, imax]);
      A1.bg(); A1.grid({ xt, yt: [-400, 400], noX: true, ylabel: 'bridge 1 voltage (V)' });
      A2.bg(); A2.grid({ xt, yt: [-400, 400], noX: true, ylabel: 'bridge 2 voltage, seen through the transformer (V)' });
      const tk = imax > 32 ? 20 : 10, yt = [];
      for (let v = -Math.floor(imax / tk) * tk; v <= imax; v += tk) yt.push(v);
      A3.bg(); A3.grid({ xt, yt, xlabel: 'time (µs), two switching periods' });
      K.text(g, 'current in L (A)', L0, A3.box.y - 10, { size: 21, color: C.muted });
      A1.clip(() => A1.line(pts.map((p) => [p[0], p[1]]), { color: C.ink, width: 3 }));
      A2.clip(() => A2.line(pts.map((p) => [p[0], p[2]]), { color: C.ink, width: 3 }));
      // the two rising edges and the delay between them
      const xa = A1.X(T * 1e6), xb = A1.X((T + sh) * 1e6);
      g.save(); g.strokeStyle = C.muted; g.lineWidth = 1.5; g.setLineDash([5, 5]);
      g.beginPath();
      for (const A of [A1, A2, A3]) { g.moveTo(xa, A.box.y); g.lineTo(xa, A.box.y + A.box.h); }
      for (const A of [A2, A3]) { g.moveTo(xb, A.box.y); g.lineTo(xb, A.box.y + A.box.h); }
      g.stroke(); g.restore();
      const yb = A2.box.y - 16;
      if (xb - xa > 6) {
        g.save(); g.strokeStyle = C.ink; g.lineWidth = 2.5;
        g.beginPath(); g.moveTo(xa, yb); g.lineTo(xb, yb); g.moveTo(xa, yb - 7); g.lineTo(xa, yb + 7); g.moveTo(xb, yb - 7); g.lineTo(xb, yb + 7); g.stroke(); g.restore();
      }
      K.text(g, 'φ = ' + fmt(cp.value, 0) + '°', xb + 12, yb + 8, { size: 24, halo: true });
      A3.clip(() => {
        A3.line(pts.map((p) => [p[0], p[3]]), { color: C.ink, width: 3.5 });
        const tc = (t % 1) * 20, j = Math.min(pts.length - 1, Math.round((tc / 20) * (pts.length - 1)));
        A3.dot(tc, pts[j][3], 7, C.ink, true);
      });
    }
    return { steps: 1, step(n) { st = n; }, frame(dt) { t += dt / 5; draw(); } };
  });

  // ================================================================ III.3 load step with and without the estimate
  Deck.anim('dabLive', (api) => {
    const S = api.surface('canvas'), cv = api.ctl('v1');
    const P = D.DAB_P, A = new D.DabSim(3), B = new D.DabSim(3), acc = { v: 0 };
    const N = 900, QIO = 0.03;
    const R = { va: new K.Ring(N), vb: new K.Ring(N), io: new K.Ring(N), ih: new K.Ring(N), si: new K.Ring(N) };
    let st = 0, t = 0, stepAt = 0, v1Target = 400;
    const load = (tt) => (tt % 0.008 < 0.004 ? 4 : 12);
    function start(n, seq) {
      stepAt = performance.now();
      v1Target = n === 2 ? 360 : 400;
      if (!seq) {
        A.reset(3, { io0: 4, ff: false }); B.reset(3, { io0: 4, ff: true });
        Object.values(R).forEach((r) => r.clear()); t = 0;
      }
    }
    function tick() {
      const io = load(t), V1 = cv.value;
      A.step({ io, V1, ff: false, qio: QIO });
      B.step({ io, V1, ff: true, qio: QIO });
      t += P.Ts;
    }
    const worst = (r) => { let m = 0; for (let j = 0; j < r.len; j++) m = Math.max(m, Math.abs(r.at(j) - P.V2ref)); return m; };
    function vStrip(Ax, ring, label, show) {
      Ax.bg(); Ax.grid({ yt: [180, 200, 220], noX: true, ylabel: label });
      Ax.clip(() => {
        Ax.line([[0, P.V2ref], [N - 1, P.V2ref]], { color: C.faint, width: 1.5 });
        if (show) K.scopeLine(Ax, ring, { color: C.ink, width: 3 });
      });
      const x = Ax.box.x + Ax.box.w - 14, y = Ax.box.y + 32;
      if (show) K.text(S.g, 'largest dip on screen: ' + fmt(worst(ring), 1) + ' V', x, y, { size: 24, align: 'right', halo: true });
      else K.text(S.g, 'next step', x, y, { size: 22, align: 'right', color: C.muted });
    }
    function draw() {
      S.clear();
      const L0 = 80, W = S.w - L0 - 16;
      const A1 = new K.Axes(S, { x: L0, y: 34, w: W, h: 150 }, [0, N - 1], [174, 226]);
      const A2 = new K.Axes(S, { x: L0, y: 228, w: W, h: 150 }, [0, N - 1], [174, 226]);
      const A3 = new K.Axes(S, { x: L0, y: 422, w: W, h: 150 }, [0, N - 1], [0, 16]);
      vStrip(A1, R.va, 'output voltage, controller alone (V)', true);
      vStrip(A2, R.vb, 'output voltage, controller + Kalman estimate of the load (V)', st >= 1);
      A3.bg(); A3.grid({ yt: [0, 4, 8, 12, 16], noX: true, ylabel: 'load current (A)', xlabel: 'time, slowed down' });
      A3.clip(() => {
        if (st >= 1) {
          K.scopeBand(A3, R.ih, R.si, 2, { color: C.est, alpha: 0.2 });
          K.scopeLine(A3, R.ih, { color: C.est, width: 3 });
        }
        K.scopeLine(A3, R.io, { color: C.truth, width: 2.4, dash: [9, 7] });
      });
    }
    start(0, false);
    return {
      steps: 2,
      step(n, o) { st = n; start(n, o.seq); },
      frame(dt) {
        if (!(cv.touched > stepAt) && Math.abs(cv.value - v1Target) > 0.05) cv.set(K.approach(cv.value, v1Target, 3, dt));
        advance(acc, dt, 0.0012, P.Ts, tick);
        R.va.push(A.v2); R.vb.push(B.v2); R.io.push(load(t)); R.ih.push(B.x[1]); R.si.push(B.sigIo);
        draw();
      },
    };
  });
})();
