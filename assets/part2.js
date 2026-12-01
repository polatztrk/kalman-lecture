/* part2.js: animations for Part II, sensorless drives.
   Models live in drives.js; bench data in data/bench-data.js.
   Same colour meanings as Part I: truth dashed ink, sensor magenta, model amber, estimate blue. */

// Bench capture: which scope channel is which, and how DAC volts map to speed.
// Firmware: DACVALS = Speed * 1250 + 2048 (12-bit DAC, 3.0 V reference), so
//   V = 1.5 + Speed * 1250 * 3.0 / 4096   ->   Speed [pu] = (V - 1.5) * 4096 / 3750.
// scale = null would show % of the test's top speed instead.
window.BENCH_CFG = { ekf: 'ch4', enc: 'ch3', zeroV: 1.5, scale: 4096 / 3750, unit: 'pu' };

(function () {
  'use strict';
  const C = K.C, TAU = K.TAU, D = window.Drives;
  const fmt = (v, d) => v.toFixed(d == null ? 2 : d);
  const sgn = (v, d) => (v < 0 ? '−' : '') + Math.abs(v).toFixed(d == null ? 1 : d);
  const DEG = 180 / Math.PI;

  // Run a fixed-step simulation at `slow` x real time (slow = simulated seconds per displayed second).
  function advance(acc, dt, slow, Ts, fn) {
    acc.v += dt * slow;
    let n = 0;
    while (acc.v >= Ts && n < 900) { fn(); acc.v -= Ts; n++; }
    if (n >= 900) acc.v = 0;
  }
  const pol = (cx, cy, r, a) => [cx + r * Math.cos(a), cy - r * Math.sin(a)];
  function arrow(g, x0, y0, x1, y1, color, width, dash) {
    const a = Math.atan2(y1 - y0, x1 - x0), h = 10 + width * 2;
    g.save(); g.strokeStyle = color; g.fillStyle = color; g.lineWidth = width; g.lineCap = 'round';
    if (dash) g.setLineDash(dash);
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1 - Math.cos(a) * h * 0.6, y1 - Math.sin(a) * h * 0.6); g.stroke();
    g.setLineDash([]);
    g.beginPath(); g.moveTo(x1, y1);
    g.lineTo(x1 - h * Math.cos(a - 0.4), y1 - h * Math.sin(a - 0.4));
    g.lineTo(x1 - h * Math.cos(a + 0.4), y1 - h * Math.sin(a + 0.4));
    g.closePath(); g.fill(); g.restore();
  }
  // Stator ring with slots.
  function stator(g, cx, cy, R, slots) {
    g.save();
    g.fillStyle = K.rgba(C.ink, 0.07); g.strokeStyle = C.ink; g.lineWidth = 2.5;
    g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.arc(cx, cy, R * 0.8, 0, TAU, true); g.fill('evenodd');
    g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.stroke();
    g.beginPath(); g.arc(cx, cy, R * 0.8, 0, TAU); g.stroke();
    g.lineWidth = 2; g.strokeStyle = K.rgba(C.ink, 0.5);
    for (let k = 0; k < slots; k++) {
      const a = (k / slots) * TAU, p0 = pol(cx, cy, R * 0.8, a), p1 = pol(cx, cy, R * 0.9, a);
      g.beginPath(); g.moveTo(p0[0], p0[1]); g.lineTo(p1[0], p1[1]); g.stroke();
    }
    g.restore();
  }
  // Two-pole magnet rotor: filled half is N, along angle th.
  function pmRotor(g, cx, cy, r, th) {
    g.save();
    g.fillStyle = C.plot; g.strokeStyle = C.ink; g.lineWidth = 2.5;
    g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.fill(); g.stroke();
    g.fillStyle = K.rgba(C.ink, 0.82);
    g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, r, -th - Math.PI / 2, -th + Math.PI / 2); g.closePath(); g.fill();
    const n = pol(cx, cy, r * 0.62, th), s = pol(cx, cy, r * 0.62, th + Math.PI);
    g.font = K.font(Math.round(r * 0.26), 700); g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = C.plot; g.fillText('N', n[0], n[1]);
    g.fillStyle = C.ink; g.fillText('S', s[0], s[1]);
    g.restore();
  }
  function wedge(g, cx, cy, r, a, half, color, alpha) {
    half = Math.min(Math.PI, half);
    g.save(); g.fillStyle = K.rgba(color, alpha);
    g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, r, -a - half, -a + half); g.closePath(); g.fill(); g.restore();
  }

  // ================================================================ II.2 position hidden in e; Part I's filter lags
  Deck.anim('pmsmE', (api) => {
    const S = api.surface('canvas'), cf = api.ctl('f'), oErr = api.q('.o-err');
    const P = D.PMSM_P, Ts = P.Ts, a = 1 - (Ts * P.rs) / P.Ls, b = Ts / P.Ls, qe = 4e-4, iq = 2;
    const ring = new K.Ring(420), acc = { v: 0 };
    let th, w, kf, rnd, st = 0, auto = false, autoAt = 0;
    function reset() { th = 0; w = TAU * cf.value; rnd = D.rng(5); kf = [0, 1].map(() => ({ x: [0, 0], P: [1, 0, 100] })); ring.clear(); }
    reset();
    function tick() {
      w += Math.max(-1500 * Ts, Math.min(1500 * Ts, TAU * cf.value - w));
      const s = Math.sin(th), c = Math.cos(th);
      const i = [-s * iq, c * iq], di = [-c * w * iq, -s * w * iq];
      const u = [P.rs * i[0] + P.Ls * di[0] - w * P.psi * s, P.rs * i[1] + P.Ls * di[1] + w * P.psi * c];
      th = D.wrap(th + w * Ts);
      const y = [-Math.sin(th) * iq + P.sigI * D.gauss(rnd), Math.cos(th) * iq + P.sigI * D.gauss(rnd)];
      for (let j = 0; j < 2; j++) {
        const F = kf[j], [x0, x1] = F.x, [p, q01, q] = F.P;
        const nx0 = a * x0 - b * x1 + b * u[j];
        const P00 = a * a * p - 2 * a * b * q01 + b * b * q + 4e-4, P01 = a * q01 - b * q, P11 = q + qe;
        const Sv = P00 + P.sigI * P.sigI, k0 = P00 / Sv, k1 = P01 / Sv, nu = y[j] - nx0;
        F.x = [nx0 + k0 * nu, x1 + k1 * nu];
        F.P = [P00 - k0 * P00, P01 - k0 * P01, P11 - k1 * P01];
      }
    }
    const eHat = () => [kf[0].x[1], kf[1].x[1]];
    const thHat = () => { const e = eHat(); return Math.atan2(-e[0], e[1]); };

    function draw() {
      S.clear();
      const g = S.g, err = D.wrap(thHat() - th) * DEG;
      // rotor
      const cx = 250, cy = 270, R = 215;
      stator(g, cx, cy, R, 12);
      pmRotor(g, cx, cy, R * 0.6, th);
      const tip = pol(cx, cy, R * 0.95, th);
      arrow(g, cx, cy, tip[0], tip[1], C.ink, 3.5);
      if (st >= 1) { const t2 = pol(cx, cy, R * 0.95, thHat()); arrow(g, cx, cy, t2[0], t2[1], C.est, 3.5); }
      K.text(g, 'rotor, drawn as two poles', cx, cy + R + 40, { size: 21, color: C.muted, align: 'center' });
      // alpha-beta plane
      const ex = 800, ey = 270, Rp = 210, Vmax = 30, sc = Rp / Vmax;
      const ax = new K.Axes(S, { x: ex - Rp, y: ey - Rp, w: 2 * Rp, h: 2 * Rp }, [-Vmax, Vmax], [-Vmax, Vmax]);
      ax.bg();
      g.save(); g.strokeStyle = C.faint; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(ex - Rp, ey); g.lineTo(ex + Rp, ey); g.moveTo(ex, ey - Rp); g.lineTo(ex, ey + Rp); g.stroke(); g.restore();
      K.text(g, 'eα (V)', ex + Rp - 6, ey - 10, { size: 20, color: C.muted, align: 'right' });
      K.text(g, 'eβ (V)', ex + 10, ey - Rp + 24, { size: 20, color: C.muted });
      const em = w * P.psi;
      g.save(); g.strokeStyle = C.ink; g.globalAlpha = 0.45; g.setLineDash([6, 6]); g.lineWidth = 2;
      g.beginPath(); g.arc(ex, ey, Math.abs(em) * sc, 0, TAU); g.stroke(); g.restore();
      const e = [-em * Math.sin(th), em * Math.cos(th)];
      arrow(g, ex, ey, ex + e[0] * sc, ey - e[1] * sc, C.ink, 3.5);
      K.text(g, 'e', ex + e[0] * sc * 1.1, ey - e[1] * sc * 1.1, { size: 26, align: 'center', base: 'middle', halo: true });
      if (st >= 1) { const h = eHat(); arrow(g, ex, ey, ex + h[0] * sc, ey - h[1] * sc, C.est, 3.5); }
      K.text(g, '|e| = ωψm = ' + fmt(Math.abs(em), 1) + ' V at ' + fmt(w / TAU, 1) + ' Hz', ex, ey + Rp + 40, { size: 21, color: C.muted, align: 'center' });
      // error strip
      if (st >= 1) {
        const n = ring.n, A = new K.Axes(S, { x: 70, y: 590, w: S.w - 90, h: 140 }, [0, n - 1], [-50, 10]);
        A.bg(); A.grid({ yt: [-45, -30, -15, 0], noX: true, ylabel: 'angle error of the random-walk filter (°)' });
        A.clip(() => K.scopeLine(A, ring, { color: C.est, width: 3 }));
        oErr.textContent = sgn(err, 1) + '°';
      } else oErr.textContent = '–';
    }
    return {
      steps: 2,
      step(n) { st = n; auto = n >= 2; autoAt = performance.now(); if (n < 2 && !cf.touched) cf.set(10); },
      reset() { reset(); },
      frame(dt) {
        if (auto) { if (cf.touched > autoAt) auto = false; else cf.set(Math.min(45, cf.value + dt * 3.5)); }
        advance(acc, dt, 0.04, Ts, tick);
        ring.push(D.wrap(thHat() - th) * DEG);
        draw();
      },
    };
  });

  // ================================================================ II.3 EKF linearisation: arc vs tangent ellipse
  Deck.anim('arc', (api) => {
    const S = api.surface('canvas'), cs = api.ctl('sth');
    const N = 600, rnd = K.rng(9), Z = [];
    for (let j = 0; j < N; j++) Z.push([K.randn(rnd), K.randn(rnd)]);
    const thH = (50 * Math.PI) / 180, sw = 0.07;
    let st = 0, auto = false, autoAt = 0;
    function draw() {
      const sth = (cs.value * Math.PI) / 180;
      S.clear();
      const g = S.g;
      // left: possible rotor angles
      const cx = 250, cy = 330, R = 200;
      stator(g, cx, cy, R * 1.12, 12);
      g.save(); g.strokeStyle = K.rgba(C.ink, 0.25); g.lineWidth = 2; g.beginPath(); g.arc(cx, cy, R * 0.62, 0, TAU); g.stroke(); g.restore();
      g.save(); g.fillStyle = C.model;
      for (const z of Z) {
        const t = thH + sth * z[0], r = R * 0.75 * (1 + 0.6 * sw * z[1]);
        const p = pol(cx, cy, r, t);
        g.globalAlpha = 0.45; g.beginPath(); g.arc(p[0], p[1], 3, 0, TAU); g.fill();
      }
      g.restore();
      const tip = pol(cx, cy, R * 0.86, thH);
      arrow(g, cx, cy, tip[0], tip[1], C.est, 3.5);
      K.text(g, 'possible rotor angles', cx, cy + R * 1.12 + 44, { size: 21, color: C.muted, align: 'center' });
      // right: the same worlds as back-EMF vectors
      const ex = 820, ey = 330, half = 250;
      const ax = new K.Axes(S, { x: ex - half, y: ey - half, w: 2 * half, h: 2 * half }, [-1.3, 1.3], [-1.3, 1.3]);
      ax.bg();
      g.save(); g.strokeStyle = C.faint; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(ax.X(-1.3), ax.Y(0)); g.lineTo(ax.X(1.3), ax.Y(0)); g.moveTo(ax.X(0), ax.Y(-1.3)); g.lineTo(ax.X(0), ax.Y(1.3)); g.stroke();
      g.strokeStyle = K.rgba(C.ink, 0.35); g.setLineDash([6, 6]); g.lineWidth = 2;
      g.beginPath(); g.arc(ax.X(0), ax.Y(0), ax.X(1) - ax.X(0), 0, TAU); g.stroke(); g.restore();
      K.text(g, 'back-EMF e in the αβ plane, |e| = ωψm', ax.box.x + 12, ax.box.y + 30, { size: 21, color: C.muted, halo: true });
      let mx = 0, my = 0;
      ax.clip(() => {
        g.save(); g.fillStyle = C.model;
        for (const z of Z) {
          const t = thH + sth * z[0], wr = 1 + sw * z[1];
          const x = -wr * Math.sin(t), y = wr * Math.cos(t);
          mx += x; my += y;
          g.globalAlpha = 0.45; g.beginPath(); g.arc(ax.X(x), ax.Y(y), 3, 0, TAU); g.fill();
        }
        g.restore();
        mx /= N; my /= N;
        if (st >= 1) {
          const s = Math.sin(thH), c = Math.cos(thH);
          // J = d e / d(w, th) at w = 1:  [[-s, -c], [c, -s]]
          const J = [[-s, -c], [c, -s]], P0 = [sw * sw, sth * sth];
          const pxx = J[0][0] ** 2 * P0[0] + J[0][1] ** 2 * P0[1];
          const pxy = J[0][0] * J[1][0] * P0[0] + J[0][1] * J[1][1] * P0[1];
          const pyy = J[1][0] ** 2 * P0[0] + J[1][1] ** 2 * P0[1];
          const m = [-s, c];
          ax.line([[m[0] - 2.6 * c, m[1] - 2.6 * s], [m[0] + 2.6 * c, m[1] + 2.6 * s]], { color: C.est, width: 2, dash: [10, 8], alpha: 0.8 });
          K.ellipse(ax, m[0], m[1], pxx, pxy, pyy, 2, { color: C.est, width: 3, fill: 0.12 });
          ax.dot(m[0], m[1], 8, C.est, true);
          // the mean of the dots
          g.save(); g.strokeStyle = C.ink; g.lineWidth = 3;
          const X = ax.X(mx), Y = ax.Y(my);
          g.beginPath(); g.moveTo(X - 9, Y - 9); g.lineTo(X + 9, Y + 9); g.moveTo(X - 9, Y + 9); g.lineTo(X + 9, Y - 9); g.stroke(); g.restore();
        }
      });
      if (st >= 1) {
        K.text(g, '× mean of the dots', ax.box.x + 12, ax.box.y + ax.box.h - 44, { size: 21, halo: true });
        K.text(g, '● EKF mean, on the tangent', ax.box.x + 12, ax.box.y + ax.box.h - 16, { size: 21, halo: true });
      }
    }
    return {
      steps: 2,
      step(n) {
        st = n; auto = n >= 2; autoAt = performance.now();
        if (n < 2 && !cs.touched) cs.set(10);
      },
      frame(dt) {
        if (auto) { if (cs.touched > autoAt) auto = false; else cs.set(K.approach(cs.value, 100, 1.6, dt)); }
        draw();
      },
    };
  });

  // ================================================================ II.4 the theta column of F is proportional to omega
  Deck.anim('jacob', (api) => {
    const S = api.surface('canvas'), cf = api.ctl('f'), oCol = api.q('.o-col');
    const P = D.PMSM_P;
    let th = 0, st = 0, auto = false, autoAt = 0;
    function draw() {
      S.clear();
      const g = S.g, w = TAU * cf.value, em = w * P.psi;
      const cx = S.w / 2, cy = 250, Rp = 200, sc = Rp / 25;
      const ax = new K.Axes(S, { x: cx - Rp, y: cy - Rp, w: 2 * Rp, h: 2 * Rp }, [-25, 25], [-25, 25]);
      ax.bg();
      g.save(); g.strokeStyle = C.faint; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(cx - Rp, cy); g.lineTo(cx + Rp, cy); g.moveTo(cx, cy - Rp); g.lineTo(cx, cy + Rp); g.stroke();
      g.strokeStyle = K.rgba(C.ink, 0.45); g.setLineDash([6, 6]); g.lineWidth = 2;
      g.beginPath(); g.arc(cx, cy, Math.max(0.5, em * sc), 0, TAU); g.stroke(); g.restore();
      if (em * sc > 6) arrow(g, cx, cy, cx - em * sc * Math.sin(th), cy - em * sc * Math.cos(th), C.ink, 3.5);
      else { g.save(); g.fillStyle = C.ink; g.beginPath(); g.arc(cx, cy, 6, 0, TAU); g.fill(); g.restore(); }
      K.text(g, 'e at ' + fmt(cf.value, 1) + ' Hz: |e| = ' + fmt(em, 1) + ' V', cx, cy + Rp + 40, { size: 22, align: 'center' });
      const k = P.Ts / P.Ls;
      oCol.textContent = fmt(k * w * P.psi * (Math.PI / 180) * 1000, 1) + ' mA';
    }
    return {
      steps: 2,
      step(n) { st = n; auto = n >= 2; autoAt = performance.now(); if (n < 2 && !cf.touched) cf.set(20); },
      frame(dt) {
        if (auto) { if (cf.touched > autoAt) auto = false; else cf.set(Math.max(0, cf.value - dt * 6)); }
        th += dt * TAU * cf.value * 0.04;
        draw();
      },
    };
  });

  // ================================================================ II.5 live position-sensorless PMSM
  Deck.anim('pmsmLive', (api) => {
    const S = api.surface('canvas');
    const cf = api.ctl('f'), cq = api.ctl('qw'), cr = api.ctl('rse');
    const oLoad = api.q('.o-load');
    const sim = new D.PmsmSim(7), acc = { v: 0 };
    const N = 420;
    const R = { w: new K.Ring(N), wh: new K.Ring(N), sw: new K.Ring(N), e: new K.Ring(N), se: new K.Ring(N) };
    const SLOW = [0.04, 0.05, 0.08, 0.05];
    let st = 0, ts = 0, stepAt = 0, iq = 2, rsTarget = 0;
    const clearRings = () => Object.values(R).forEach((r) => r.clear());
    function scenario() {
      const t = ts;
      if (st === 0) return { w: 63, iq: 2 };
      if (st === 1) return { w: t % 0.5 < 0.25 ? 63 : 126, iq: t % 1 < 0.5 ? 2 : 5 };
      if (st === 2) return { w: Math.max(0, 63 - 250 * t), iq: 4 };
      return { w: 19, iq: 4 };
    }
    function start(n, seq) {
      ts = 0; stepAt = performance.now();
      if (!seq) {
        clearRings();
        if (n === 0) sim.reset(7, { w0: 63, iq0: 2, wHat0: 0, thErr0: Math.PI / 2, pth0: 1.5, pw0: 400 });
        else sim.reset(7, { w0: n === 3 ? 19 : 63, iq0: n === 1 ? 2 : 4, pth0: 1e-4, pw0: 1 });
      }
      if (n === 0 && seq === false) clearRings();
      rsTarget = n === 3 ? 0.3 : 0;
    }
    function tick() {
      const sc = scenario();
      const user = cf.touched > stepAt;
      const wCmd = user ? TAU * cf.value : sc.w;
      iq = sc.iq;
      sim.step({ w: wCmd, iq, rsErr: cr.value / 100, qw: cq.value, qth: 1e-5 });
      ts += D.PMSM_P.Ts;
    }
    function draw() {
      S.clear();
      const g = S.g;
      const cx = 300, cy = 300, Rd = 245;
      stator(g, cx, cy, Rd, 12);
      pmRotor(g, cx, cy, Rd * 0.6, sim.th);
      wedge(g, cx, cy, Rd * 0.97, sim.x[3], 2 * sim.sigTh, C.est, 0.18);
      const t1 = pol(cx, cy, Rd * 0.95, sim.th), t2 = pol(cx, cy, Rd * 0.8, sim.x[3]);
      arrow(g, cx, cy, t1[0], t1[1], C.ink, 4);
      arrow(g, cx, cy, t2[0], t2[1], C.est, 4);
      const eDeg = D.wrap(sim.x[3] - sim.th) * DEG;
      K.text(g, 'angle error ' + sgn(eDeg, 1) + '°,  ±2σ = ' + fmt(Math.min(180, 2 * sim.sigTh * DEG), 1) + '°', cx, cy + Rd + 44, { size: 23, align: 'center' });
      K.text(g, 'speed ' + fmt(sim.w, 0) + ' rad/s,  load iq = ' + fmt(iq, 1) + ' A', cx, cy + Rd + 74, { size: 21, color: C.muted, align: 'center' });
      const x0 = 680, W = S.w - x0 - 14;
      const A1 = new K.Axes(S, { x: x0, y: 40, w: W, h: 230 }, [0, N - 1], [-40, 160]);
      const A2 = new K.Axes(S, { x: x0, y: 350, w: W, h: 230 }, [0, N - 1], [-60, 60]);
      A1.bg(); A1.grid({ yt: [0, 50, 100, 150], noX: true, ylabel: 'speed ω (electrical rad/s)' });
      A2.bg(); A2.grid({ yt: [-45, 0, 45], noX: true, ylabel: 'angle error θ̂ − θ (°)', xlabel: 'time, slowed down' });
      A1.clip(() => {
        K.scopeBand(A1, R.wh, R.sw, 2, { color: C.est, alpha: 0.2 });
        K.scopeLine(A1, R.wh, { color: C.est, width: 3 });
        K.scopeLine(A1, R.w, { color: C.truth, width: 2.2, dash: [9, 7] });
      });
      A2.clip(() => {
        K.scopeBand(A2, R.e, R.se, 2, { color: C.est, alpha: 0.2 });
        K.scopeLine(A2, R.e, { color: C.est, width: 3 });
      });
      if (oLoad) oLoad.textContent = fmt(iq, 1) + ' A';
    }
    start(0, false);
    return {
      steps: 3,
      step(n, o) {
        st = n;
        start(n, o.seq);
        if (!(cf.touched > stepAt - 1)) cf.set(scenario().w / TAU);
      },
      reset() { cf.touched = 0; cr.touched = 0; },
      frame(dt) {
        // glide the r_s error slider to the step's value unless the presenter has taken it
        if (!(cr.touched > stepAt) && Math.abs(cr.value - rsTarget * 100) > 0.05) cr.set(K.approach(cr.value, rsTarget * 100, 4, dt));
        advance(acc, dt, SLOW[st], D.PMSM_P.Ts, tick);
        if (!(cf.touched > stepAt)) cf.set(sim.w / TAU);
        const e = D.wrap(sim.x[3] - sim.th) * DEG;
        R.w.push(sim.w); R.wh.push(sim.x[2]); R.sw.push(sim.sigW); R.e.push(e); R.se.push(Math.min(90, sim.sigTh * DEG));
        draw();
      },
    };
  });

  // ================================================================ II.6 IM: slip, rotor currents and the hidden flux
  Deck.anim('imSlip', (api) => {
    const S = api.surface('canvas'), cl = api.ctl('load');
    const out = { fe: api.q('.o-fe'), fr: api.q('.o-fr'), fs: api.q('.o-fs') };
    const P = D.IM_P, tr = P.Lr / P.rr, fRot = 40;
    let thR = 0, thF = 0, st = 0, target = null, stepAt = 0;
    function draw() {
      const iq = 5 * (cl.value / 100), fs = ((P.Lm / tr) * iq) / P.psiRef / TAU;
      out.fe.textContent = fmt(fRot + fs, 1) + ' Hz';
      out.fr.textContent = fmt(fRot, 1) + ' Hz';
      out.fs.textContent = fmt(fs, 1) + ' Hz';
      S.clear();
      const g = S.g, cx = S.w / 2, cy = 380, R = 340, rr = R * 0.76;
      stator(g, cx, cy, R, 24);
      g.save(); g.fillStyle = C.plot; g.strokeStyle = C.ink; g.lineWidth = 2.5;
      g.beginPath(); g.arc(cx, cy, rr, 0, TAU); g.fill(); g.stroke(); g.restore();
      // rotor bars: induced current ~ slip, distributed around the flux axis (dot = out of the page, cross = into it)
      const nb = 28, mag = Math.min(1, fs / 8);
      for (let k = 0; k < nb; k++) {
        const a = thR + (k / nb) * TAU, p = pol(cx, cy, rr * 0.86, a);
        const ib = mag * Math.sin(a - thF);
        g.save();
        g.strokeStyle = K.rgba(C.ink, 0.35 + 0.65 * Math.abs(ib)); g.lineWidth = 2;
        g.beginPath(); g.arc(p[0], p[1], 13, 0, TAU); g.stroke();
        g.globalAlpha = Math.min(1, Math.abs(ib) * 1.4);
        if (ib > 0.05) { g.fillStyle = C.ink; g.beginPath(); g.arc(p[0], p[1], 4 + 4 * ib, 0, TAU); g.fill(); }
        else if (ib < -0.05) { g.strokeStyle = C.ink; g.lineWidth = 2.5; const d = 5 + 3 * -ib; g.beginPath(); g.moveTo(p[0] - d, p[1] - d); g.lineTo(p[0] + d, p[1] + d); g.moveTo(p[0] - d, p[1] + d); g.lineTo(p[0] + d, p[1] - d); g.stroke(); }
        g.restore();
      }
      // rotor marker
      const m = pol(cx, cy, rr * 0.97, thR), m1 = pol(cx, cy, rr * 0.8, thR - 0.08), m2 = pol(cx, cy, rr * 0.8, thR + 0.08);
      g.save(); g.fillStyle = C.ink; g.beginPath(); g.moveTo(m[0], m[1]); g.lineTo(m1[0], m1[1]); g.lineTo(m2[0], m2[1]); g.closePath(); g.fill(); g.restore();
      // rotor flux (hidden): dashed
      const f = pol(cx, cy, rr * 0.7, thF);
      arrow(g, cx, cy, f[0], f[1], C.ink, 4, [12, 8]);
      const lf = pol(cx, cy, rr * 0.42, thF), nx = -Math.sin(thF) * 30, ny = -Math.cos(thF) * 30;
      K.text(g, 'ψr', lf[0] + nx, lf[1] + ny, { size: 30, align: 'center', base: 'middle', halo: true });
      K.text(g, '▲ rotor', cx - R, cy + R + 30, { size: 21, color: C.muted });
      K.text(g, '⊙ ⊗ rotor-bar current', cx + R, cy + R + 30, { size: 21, color: C.muted, align: 'right' });
    }
    return {
      steps: 2,
      step(n) { st = n; stepAt = performance.now(); target = n === 0 ? 0 : 80; },
      frame(dt) {
        if (target !== null) {
          if (cl.touched > stepAt) target = null;
          else { cl.set(K.approach(cl.value, target, 3, dt)); if (Math.abs(cl.value - target) < 0.3) { cl.set(target); target = null; } }
        }
        const iq = 5 * (cl.value / 100), fs = ((P.Lm / tr) * iq) / P.psiRef / TAU;
        const disp = 0.32 / fRot; // displayed revolutions per second per electrical Hz
        thR += dt * TAU * fRot * disp;
        thF += dt * TAU * (fRot + fs) * disp;
        draw();
      },
    };
  });

  // ================================================================ II.7 live speed-sensorless IM (same layout as the PMSM demo)
  // Dial: rotor with bars, true rotor flux (ink) and the EKF's flux (blue) with a +/-2 sigma wedge.
  // ================================================================ II.6b IM: the speed's trace carries the stator frequency
  Deck.anim('imJac', (api) => {
    const S = api.surface('canvas'), cf = api.ctl('fe');
    const P = D.IM_P, tr = P.Lr / P.rr, kr = P.Lm / P.Lr, psi = P.psiRef;
    let th = -0.2, st = 0, auto = false, autoAt = 0, fam = 0;
    function draw() {
      S.clear();
      const g = S.g, fe = cf.value, we = TAU * fe, em = kr * we * psi;      // |e| in volts
      const cx = S.w / 2, cy = 250, Rp = 210, sc = Rp / 20;                  // 20 V at the edge
      const ax = new K.Axes(S, { x: cx - Rp, y: cy - Rp, w: 2 * Rp, h: 2 * Rp }, [-1, 1], [-1, 1]);
      ax.bg();
      g.save(); g.strokeStyle = C.faint; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(cx - Rp, cy); g.lineTo(cx + Rp, cy); g.moveTo(cx, cy - Rp); g.lineTo(cx, cy + Rp); g.stroke();
      g.strokeStyle = K.rgba(C.ink, 0.45); g.setLineDash([6, 6]); g.lineWidth = 2;
      g.beginPath(); g.arc(cx, cy, Math.max(0.5, em * sc), 0, TAU); g.stroke(); g.restore();
      const tip = (r, a) => [cx + r * Math.cos(a), cy - r * Math.sin(a)];
      // other answers that fit the same DC currents (step 2)
      if (fam > 0.01) {
        g.save(); g.globalAlpha = fam;
        for (const w of [30, 60, 100]) {
          const m = 1 / Math.sqrt(1 + (w * tr) ** 2), a = th + Math.atan(w * tr), L = 190 * m;
          const p = tip(L, a);
          arrow(g, cx, cy, p[0], p[1], C.muted, 3, [7, 5]);
          const q = tip(L + 10, a);
          K.text(g, w + ' rad/s', q[0] - 10, q[1] + 4, { size: 20, color: C.muted, align: 'right', halo: true });
        }
        g.restore();
      }
      // rotor flux (grey) and e (ink, perpendicular to the flux)
      const f = tip(190, th);
      arrow(g, cx, cy, f[0], f[1], C.ink, 4);
      const fl = tip(190, th - 0.16);
      K.text(g, fam > 0.5 ? 'real: 0 rad/s' : 'ψr', fl[0] + 10, fl[1] + 26, { size: 21, align: 'left', halo: true });
      if (em * sc > 6) {
        const e = tip(em * sc, th + Math.PI / 2);
        arrow(g, cx, cy, e[0], e[1], C.ink, 4.5);
        const el = tip(em * sc + 22, th + Math.PI / 2);
        K.text(g, 'e', el[0], el[1] + 8, { size: 26, weight: 700, align: 'center', halo: true });
      } else { g.save(); g.fillStyle = C.ink; g.beginPath(); g.arc(cx, cy, 6, 0, TAU); g.fill(); g.restore(); }
      K.text(g, 'field at ' + fmt(fe, 1) + ' Hz:  |e| = ' + fmt(em, 1) + ' V', cx, cy + Rp + 42, { size: 22, align: 'center' });
      if (fam > 0.5) K.text(g, 'e = 0 for all of them: same DC currents', cx, cy + Rp + 74, { size: 21, align: 'center', color: C.muted });
    }
    return {
      steps: 2,
      step(n) {
        st = n; autoAt = performance.now();
        auto = n === 1;
        if (n === 0 && !cf.touched) cf.set(5);
        if (n === 2 && !(cf.touched > autoAt)) cf.set(0);
      },
      frame(dt) {
        if (auto) { if (cf.touched > autoAt) auto = false; else if (performance.now() - autoAt > 1500) cf.set(Math.max(0, cf.value - dt * 1.4)); }
        fam = K.approach(fam, st >= 2 && cf.value < 0.05 ? 1 : 0, 5, dt);
        th += dt * TAU * cf.value * 0.06;
        draw();
      },
    };
  });

  Deck.anim('imLive', (api) => {
    const S = api.surface('canvas');
    const cw = api.ctl('w'), crr = api.ctl('rre'), cq = api.ctl('qw');
    const sim = new D.ImSim(11), acc = { v: 0 }, P = D.IM_P, tr = P.Lr / P.rr, ksl = P.Lm / (tr * P.psiRef);
    const N = 1500;
    const R = { w: new K.Ring(N), wh: new K.Ring(N), sw: new K.Ring(N), e: new K.Ring(N) };
    const SLOW = [0.05, 0.05, 0.15];
    let st = 0, ts = 0, stepAt = 0, rrTarget = 0, errS = 0, sigS = 0, weS = 0, wS = 0, whS = 0, weHS = 0;
    function rev(t) {
      const ph = t % 1.2;
      const w = ph < 0.45 ? 60 : ph < 0.6 ? 60 - 800 * (ph - 0.45) : ph < 1.05 ? -60 : -60 + 800 * (ph - 1.05);
      const load = (ph >= 0.3 && ph < 0.45) || (ph >= 0.9 && ph < 1.05) ? 4 : 1;
      return { w, iq: (w >= 0 ? 1 : -1) * load };
    }
    function scenario() {
      if (st <= 1) return rev(ts);
      return { w: 0, iq: 0 };                       // standstill, no load: zero stator frequency
    }
    function start(n, seq) {
      ts = 0; stepAt = performance.now();
      rrTarget = n === 1 ? 30 : 0;
      if (!seq || n === 2) {
        Object.values(R).forEach((r) => r.clear());
        if (n === 2) { sim.reset(11, { w0: 0, iq0: 0, wHat0: 40, pw0: 100 }); crr.set(0); }
        else sim.reset(11, { w0: 60, iq0: 1, pw0: 1 });
        errS = 0; sigS = sim.sigW; weS = sim.we; wS = sim.w; whS = sim.x[4]; weHS = sim.we;
      }
    }
    // Step 2 is forward-only: after the standstill runaway (estimate far above the truth),
    // a backward command makes this EKF lock the wrong way and diverge. Forward recovers in ~0.1 s.
    cw.on((v, u) => { if (u && st === 2 && v < 0) cw.set(0); });
    function tick() {
      const c = scenario();
      let w = c.w, iq = c.iq;
      if (cw.touched > stepAt) {
        // presenter has the speed: keep the step's load pattern, acting against the direction of turning
        w = st === 2 ? Math.max(0, cw.value) : cw.value;
        iq = (w >= 0 ? 1 : -1) * Math.abs(c.iq);
      }
      sim.step({ w, iq, rrErr: crr.value / 100, qw: cq.value });
      ts += P.Ts;
    }
    function fluxSigma() {
      const ph = Math.atan2(sim.x[3], sim.x[2]), n0 = -Math.sin(ph), n1 = Math.cos(ph);
      const v = n0 * n0 * sim.P[12] + 2 * n0 * n1 * sim.P[13] + n1 * n1 * sim.P[18];
      return Math.sqrt(Math.max(0, v)) / Math.max(0.02, sim.psiHat);
    }
    function draw() {
      S.clear();
      const g = S.g, cx = 300, cy = 268, Rd = 232, rr = Rd * 0.6;
      stator(g, cx, cy, Rd, 24);
      g.save(); g.fillStyle = C.plot; g.strokeStyle = C.ink; g.lineWidth = 2.5;
      g.beginPath(); g.arc(cx, cy, rr, 0, TAU); g.fill(); g.stroke(); g.restore();
      const thF = Math.atan2(sim.psi[1], sim.psi[0]), thE = Math.atan2(sim.x[3], sim.x[2]);
      // rotor bars with induced current (dot out of the page, cross into it), fixed on the rotor
      const nb = 24, slip = sim.we - sim.w, mag = Math.min(1, Math.abs(slip) / 45) * Math.sign(slip);
      for (let k = 0; k < nb; k++) {
        const a = sim.thR + (k / nb) * TAU, p = pol(cx, cy, rr * 0.82, a), ib = mag * Math.sin(a - thF);
        g.save(); g.strokeStyle = K.rgba(C.ink, 0.3 + 0.6 * Math.abs(ib)); g.lineWidth = 1.8;
        g.beginPath(); g.arc(p[0], p[1], 9, 0, TAU); g.stroke();
        g.globalAlpha = Math.min(1, Math.abs(ib) * 1.4);
        if (ib > 0.05) { g.fillStyle = C.ink; g.beginPath(); g.arc(p[0], p[1], 3 + 3 * ib, 0, TAU); g.fill(); }
        else if (ib < -0.05) { g.strokeStyle = C.ink; g.lineWidth = 2; const dd = 3.5 + 2.5 * -ib; g.beginPath(); g.moveTo(p[0] - dd, p[1] - dd); g.lineTo(p[0] + dd, p[1] + dd); g.moveTo(p[0] - dd, p[1] + dd); g.lineTo(p[0] + dd, p[1] - dd); g.stroke(); }
        g.restore();
      }
      // rotor marker
      const m = pol(cx, cy, rr * 0.99, sim.thR), m1 = pol(cx, cy, rr * 0.86, sim.thR - 0.07), m2 = pol(cx, cy, rr * 0.86, sim.thR + 0.07);
      g.save(); g.fillStyle = C.ink; g.beginPath(); g.moveTo(m[0], m[1]); g.lineTo(m1[0], m1[1]); g.lineTo(m2[0], m2[1]); g.closePath(); g.fill(); g.restore();
      // flux: wedge, true arrow, estimate arrow (length proportional to |psi|)
      const sf = fluxSigma();
      wedge(g, cx, cy, Rd * 0.97, thE, 2 * sf, C.est, 0.18);
      const L1 = Rd * 0.95 * Math.min(1.15, sim.psiTrue / P.psiRef), L2 = Rd * 0.8 * Math.min(1.15, sim.psiHat / P.psiRef);
      const t1 = pol(cx, cy, L1, thF), t2 = pol(cx, cy, Math.max(14, L2), thE);
      arrow(g, cx, cy, t1[0], t1[1], C.ink, 4);
      arrow(g, cx, cy, t2[0], t2[1], C.est, 4);
      const lab = pol(cx, cy, Math.max(L1, 90) + 24, thF);
      K.text(g, 'ψr', lab[0], lab[1], { size: 26, align: 'center', base: 'middle', halo: true });
      // rotor speed = field speed - slip, for the real machine and for the filter
      const lost = Math.abs(sim.x[4] - sim.w) > 100;
      const y0 = cy + Rd + 38, cols = [cx - 160, cx - 40, cx - 4, cx + 96, cx + 132, cx + 236];
      const n0 = (v) => { const r = Math.round(v); return (r === 0 ? '0' : String(r)).replace('-', '\u2212'); };
      const row = (y, name, a, b, c, o) => {
        K.text(g, name, cols[0], y, Object.assign({ size: 24, align: 'right' }, o));
        K.text(g, n0(a), cols[1], y, Object.assign({ size: 26, align: 'right' }, o));
        K.text(g, '=', cols[2], y, { size: 26, align: 'center' });
        K.text(g, n0(b), cols[3], y, Object.assign({ size: 26, align: 'right' }, o));
        K.text(g, '\u2212', cols[4], y, { size: 26, align: 'center' });
        K.text(g, n0(c), cols[5], y, Object.assign({ size: 26, align: 'right' }, o));
      };
      K.text(g, 'rotor', cols[1], y0, { size: 19, color: C.muted, align: 'right' });
      K.text(g, 'field', cols[3], y0, { size: 19, color: C.muted, align: 'right' });
      K.text(g, 'slip   (rad/s)', cols[5] - 44, y0, { size: 19, color: C.muted });
      row(y0 + 33, 'real', wS, weS, weS - wS, {});
      g.save(); g.strokeStyle = C.est; g.lineWidth = 4; g.lineCap = 'round';
      g.beginPath(); g.moveTo(cols[0] - 110, y0 + 58); g.lineTo(cols[0] - 84, y0 + 58); g.stroke(); g.restore();
      row(y0 + 66, 'filter', whS, weHS, weHS - whS, { weight: lost ? 700 : 400 });
      // scopes
      const x0 = 680, W = S.w - x0 - 14;
      const z = st === 2;
      const A1 = new K.Axes(S, { x: x0, y: 40, w: W, h: 230 }, [0, N - 1], z ? [-40, 260] : [-100, 100]);
      const A2 = new K.Axes(S, { x: x0, y: 350, w: W, h: 230 }, [0, N - 1], z ? [-40, 260] : [-25, 25]);
      A1.bg(); A1.grid({ yt: z ? [0, 100, 200] : [-100, -50, 0, 50, 100], noX: true, ylabel: 'rotor speed ω (electrical rad/s)' });
      A2.bg(); A2.grid({ yt: z ? [0, 100, 200] : [-20, 0, 20], noX: true, ylabel: 'speed error ω̂ − ω (rad/s)', xlabel: 'time, slowed down' });
      A1.clip(() => {
        K.scopeBand(A1, R.wh, R.sw, 2, { color: C.est, alpha: 0.2 });
        K.scopeLine(A1, R.wh, { color: C.est, width: 3 });
        K.scopeLine(A1, R.w, { color: C.truth, width: 2.2, dash: [9, 7] });
      });
      A2.clip(() => {
        K.scopeBand(A2, R.e, R.sw, 2, { color: C.est, alpha: 0.2 });
        K.scopeLine(A2, R.e, { color: C.est, width: 3 });
      });
      if (!z && Math.abs(sim.x[4]) > 105) K.text(g, 'estimate off the scale: ' + fmt(sim.x[4], 0) + ' rad/s', A1.box.x + A1.box.w - 12, sim.x[4] < 0 ? A1.box.y + A1.box.h - 18 : A1.box.y + 30, { size: 22, weight: 700, align: 'right', halo: true });
    }
    start(0, false);
    return {
      steps: 2,
      step(n, o) { st = n; start(n, o.seq); cw.set(sim.w); },
      reset() { cw.touched = 0; crr.touched = 0; },
      frame(dt) {
        if (!(crr.touched > stepAt) && Math.abs(crr.value - rrTarget) > 0.05) crr.set(K.approach(crr.value, rrTarget, 4, dt));
        advance(acc, dt, SLOW[st], P.Ts, tick);
        // the slider shows the real speed until the presenter takes it
        if (!(cw.touched > stepAt)) cw.set(sim.w);
        const e = sim.x[4] - sim.w;
        const z = st === 2;
        R.w.push(sim.w); R.wh.push(K.clamp(sim.x[4], z ? -45 : -106, z ? 265 : 106)); R.sw.push(Math.min(60, sim.sigW)); R.e.push(K.clamp(e, z ? -45 : -27, z ? 265 : 27));
        // smoothing for the printed numbers only
        errS = K.approach(errS, e, 4, dt); sigS = K.approach(sigS, sim.sigW, 4, dt);
        weS = K.approach(weS, sim.we, 8, dt); wS = K.approach(wS, sim.w, 8, dt);
        {
          const ph = Math.atan2(sim.x[3], sim.x[2]), iqh = -sim.x[0] * Math.sin(ph) + sim.x[1] * Math.cos(ph);
          const slipH = ((P.Lm * P.rr * (1 + crr.value / 100)) / P.Lr) * iqh / Math.max(0.01, sim.psiHat);
          whS = K.approach(whS, sim.x[4], 8, dt); weHS = K.approach(weHS, sim.x[4] + slipH, 8, dt);
        }
        draw();
      },
    };
  });

  // ================================================================ II.8 bench data: EKF vs encoder
  Deck.anim('bench', (api) => {
    const S = api.surface('canvas'), B = window.BENCH, CFG = window.BENCH_CFG;
    const btns = api.qa('.seg button');
    const out = { rms: api.q('.o-rms') };
    if (!B) { console.warn('[bench] no data'); return {}; }
    let run = 'loaded', st = 0, z = 0, zt = 0;
    btns.forEach((b) => b.addEventListener('click', () => {
      run = b.dataset.run;
      btns.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      b.blur();
    }));
    const FS = () => B[run].stats.fullScale;
    const conv = (v) => (CFG.scale ? (v - CFG.zeroV) * CFG.scale : ((v - CFG.zeroV) / FS()) * 100);
    const convD = (v) => (CFG.scale ? v * CFG.scale : (v / FS()) * 100);
    const unit = () => (CFG.scale ? CFG.unit : '% of top speed');
    function draw() {
      const d = B[run], ov = d.ov, zm = d.zoom, eK = CFG.ekf, eC = CFG.enc, sgnD = eK === 'ch4' ? 1 : -1;
      const top = CFG.scale ? FS() * CFG.scale * 1.15 : 115;
      const e = K.ease(z);
      const zx0 = zm.t0 + 10, zx1 = zm.t0 + 10 + zm.dt * (zm[eK].length - 1);
      const xr = [K.lerp(0, zx0, e), K.lerp(20, zx1, e)];
      const useZoom = xr[1] - xr[0] < 1.5;
      const S1 = new K.Axes(S, { x: 86, y: 40, w: S.w - 100, h: 380 }, xr, [-top, top]);
      const eMax = useZoom ? (CFG.scale ? 0.9 : 70) : CFG.scale ? 0.12 : 8;
      const S2 = new K.Axes(S, { x: 86, y: 500, w: S.w - 100, h: 200 }, xr, [-eMax, eMax]);
      const tick = (a, b) => { const span = b - a, stp = span > 10 ? 2 : span > 4 ? 1 : span > 1 ? 0.2 : 0.1; const out = []; for (let v = Math.ceil(a / stp) * stp; v <= b + 1e-9; v += stp) out.push(+v.toFixed(3)); return out; };
      const xt = tick(xr[0], xr[1]);
      const yt = CFG.scale ? [-1.5, -1, -0.5, 0, 0.5, 1, 1.5] : [-100, -50, 0, 50, 100];
      S.clear();
      const g = S.g;
      S1.bg(); S1.grid({ xt, yt, yfmt: (v) => (CFG.scale ? fmt(v, 1) : String(v)), xfmt: (v) => (xr[1] - xr[0] < 3 ? fmt(v, 1) : fmt(v, 0)), ylabel: 'speed (' + unit() + ')' });
      S1.clip(() => {
        if (!useZoom) {
          const t = (j) => ov.t0 + 10 + j * ov.dt;
          g.save(); g.fillStyle = K.rgba(C.est, 0.28); g.beginPath();
          ov[eK].mx.forEach((v, j) => g.lineTo(S1.X(t(j)), S1.Y(conv(v))));
          for (let j = ov[eK].mn.length - 1; j >= 0; j--) g.lineTo(S1.X(t(j)), S1.Y(conv(ov[eK].mn[j])));
          g.closePath(); g.fill(); g.restore();
          S1.line(ov[eK].av.map((v, j) => [t(j), conv(v)]), { color: C.est, width: 2.5 });
          S1.line(ov[eC].av.map((v, j) => [t(j), conv(v)]), { color: C.truth, width: 2.2, dash: [9, 7] });
        } else {
          const t = (j) => zm.t0 + 10 + j * zm.dt;
          S1.line(zm[eK].map((v, j) => [t(j), conv(v)]), { color: C.est, width: 2 });
          S1.line(zm[eC].map((v, j) => [t(j), conv(v)]), { color: C.truth, width: 2.4, dash: [9, 7] });
        }
      });
      if (st >= 1) {
        const eT = CFG.scale ? (useZoom ? [-0.5, 0, 0.5] : [-0.1, 0, 0.1]) : useZoom ? [-50, 0, 50] : [-5, 0, 5];
        S2.bg(); S2.grid({ xt, yt: eT, xfmt: (v) => (xr[1] - xr[0] < 3 ? fmt(v, 1) : fmt(v, 0)), yfmt: (v) => (CFG.scale ? fmt(v, 1) : String(v)), ylabel: 'EKF − encoder (' + unit() + ')' + (useZoom ? '' : ', clipped at ±' + eMax), xlabel: 'time (s)' });
        S2.clip(() => {
          if (!useZoom) {
            const t = (j) => ov.t0 + 10 + j * ov.dt;
            g.save(); g.fillStyle = K.rgba(C.est, 0.35); g.beginPath();
            ov.d.mx.forEach((v, j) => g.lineTo(S2.X(t(j)), S2.Y(convD(sgnD * (sgnD > 0 ? v : ov.d.mn[j])))));
            for (let j = ov.d.mn.length - 1; j >= 0; j--) g.lineTo(S2.X(t(j)), S2.Y(convD(sgnD * (sgnD > 0 ? ov.d.mn[j] : ov.d.mx[j]))));
            g.closePath(); g.fill(); g.restore();
          } else {
            const t = (j) => zm.t0 + 10 + j * zm.dt;
            S2.line(zm[eK].map((v, j) => [t(j), convD(v - zm[eC][j])]), { color: C.est, width: 2 });
          }
        });
      } else {
        S1.grid({ xt, noY: true, noYAxis: true, xfmt: (v) => (xr[1] - xr[0] < 3 ? fmt(v, 1) : fmt(v, 0)), xlabel: 'time (s)' });
      }
      const s = d.stats;
      out.rms.textContent = CFG.scale ? fmt(s.rms * CFG.scale, 3) + ' ' + CFG.unit : fmt((s.rms / s.fullScale) * 100, 2) + ' %';
    }
    return {
      steps: 1,
      step(n) { st = n; zt = 0; z = 0; },
      frame(dt) {
        if (z !== zt) { z = zt > z ? Math.min(zt, z + dt / 1.4) : Math.max(zt, z - dt / 1.4); }
        draw();
      },
    };
  });
})();
