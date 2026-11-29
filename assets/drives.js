/* drives.js: simulation models for Part II (no drawing here, so it can be tested in node).
   Both drives are "estimator-only" tests: the true machine is driven by ideal current control
   in its true frame, and the EKF runs alongside on the voltages and the noisy measured currents.

   PMSM (surface magnets), stationary frame, electrical angle and speed:
     Ls di/dt = u - rs i - e,   e = w psi [-sin th, cos th]
     x = [i_a, i_b, w, th],  y = [i_a, i_b]
   IM, stationary frame, rotor-flux model:
     di/dt  = A1 i + A2 psi - A3 w J psi + A4 u
     dpsi/dt = C1 i - C2 psi + w J psi,           J = [[0,-1],[1,0]]
     x = [i_a, i_b, psi_a, psi_b, w],  y = [i_a, i_b]
   Both EKFs use forward Euler at Ts = 100 us. */
(function (root) {
  'use strict';

  // ---------- tiny dense-matrix helpers (row-major Float64Array) ----------
  const M = {
    eye(n) { const a = new Float64Array(n * n); for (let i = 0; i < n; i++) a[i * n + i] = 1; return a; },
    mul(A, B, n) { // n x n times n x n
      const C = new Float64Array(n * n);
      for (let i = 0; i < n; i++) for (let k = 0; k < n; k++) { const a = A[i * n + k]; if (!a) continue; for (let j = 0; j < n; j++) C[i * n + j] += a * B[k * n + j]; }
      return C;
    },
    mulT(A, B, n) { // A * B^T
      const C = new Float64Array(n * n);
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { let s = 0; for (let k = 0; k < n; k++) s += A[i * n + k] * B[j * n + k]; C[i * n + j] = s; }
      return C;
    },
    sym(P, n) { for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const v = 0.5 * (P[i * n + j] + P[j * n + i]); P[i * n + j] = v; P[j * n + i] = v; } },
  };

  // Measurement update for y = [x0, x1] + v, v ~ N(0, r I). Joseph-free form, symmetrised.
  function update2(x, P, n, y0, y1, r) {
    const s00 = P[0] + r, s01 = P[1], s10 = P[n], s11 = P[n + 1] + r;
    const det = s00 * s11 - s01 * s10, i00 = s11 / det, i01 = -s01 / det, i10 = -s10 / det, i11 = s00 / det;
    const nu0 = y0 - x[0], nu1 = y1 - x[1];
    const Kg = new Float64Array(n * 2);
    for (let i = 0; i < n; i++) {
      const p0 = P[i * n], p1 = P[i * n + 1];
      Kg[i * 2] = p0 * i00 + p1 * i10;
      Kg[i * 2 + 1] = p0 * i01 + p1 * i11;
      x[i] += Kg[i * 2] * nu0 + Kg[i * 2 + 1] * nu1;
    }
    const Pn = new Float64Array(n * n);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) Pn[i * n + j] = P[i * n + j] - Kg[i * 2] * P[j] - Kg[i * 2 + 1] * P[n + j];
    M.sym(Pn, n);
    return Pn;
  }

  function gauss(r) { let u = 0; while (u === 0) u = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r()); }
  function rng(seed) { let a = seed >>> 0; return function () { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const wrap = (a) => { a = (a + Math.PI) % (2 * Math.PI); if (a < 0) a += 2 * Math.PI; return a - Math.PI; };

  // ===================================================================== PMSM
  const PMSM_P = { rs: 0.6, Ls: 0.0025, psi: 0.08, Ts: 1e-4, sigI: 0.05, acc: 1500, tauI: 0.004 };

  class PmsmSim {
    constructor(seed) { this.p = Object.assign({}, PMSM_P); this.reset(seed || 7); }
    reset(seed, o) {
      o = o || {};
      this.rnd = rng(seed || 7);
      this.th = 0; this.w = o.w0 || 0; this.iq = o.iq0 || 0;
      this.x = new Float64Array([0, 0, o.wHat0 != null ? o.wHat0 : this.w, wrap((o.thErr0 || 0))]);
      const p = this.p;
      this.x[0] = -Math.sin(0) * this.iq; this.x[1] = Math.cos(0) * this.iq;
      this.P = new Float64Array(16);
      this.P[0] = 0.01; this.P[5] = 0.01; this.P[10] = o.pw0 || 400; this.P[15] = o.pth0 || 1.5;
      this.t = 0;
    }
    // one Ts step. cmd: { w, iq, rsErr (fraction), qw (per-step var), qth }
    step(cmd) {
      const p = this.p, Ts = p.Ts;
      // ---- true machine at k: voltage that ideal current control applies
      const dw = Math.max(-p.acc * Ts, Math.min(p.acc * Ts, cmd.w - this.w));
      const diq = (cmd.iq - this.iq) / p.tauI;
      const s = Math.sin(this.th), c = Math.cos(this.th);
      const ia = -s * this.iq, ib = c * this.iq;
      const dia = -s * diq - c * this.w * this.iq, dib = c * diq - s * this.w * this.iq;
      const ua = p.rs * ia + p.Ls * dia - this.w * p.psi * s;
      const ub = p.rs * ib + p.Ls * dib + this.w * p.psi * c;
      // ---- advance the true machine to k+1
      this.th = wrap(this.th + this.w * Ts);
      this.w += dw;
      this.iq += diq * Ts;
      const s1 = Math.sin(this.th), c1 = Math.cos(this.th);
      const ya = -s1 * this.iq + p.sigI * gauss(this.rnd), yb = c1 * this.iq + p.sigI * gauss(this.rnd);
      // ---- EKF predict with u_k
      const x = this.x, rs = p.rs * (1 + (cmd.rsErr || 0)), k = Ts / p.Ls;
      const sh = Math.sin(x[3]), ch = Math.cos(x[3]);
      const F = M.eye(4);
      F[0] = 1 - k * rs; F[2] = k * p.psi * sh; F[3] = k * x[2] * p.psi * ch;
      F[5] = 1 - k * rs; F[6] = -k * p.psi * ch; F[7] = k * x[2] * p.psi * sh;
      F[14] = Ts;
      const xn = new Float64Array([
        x[0] + k * (ua - rs * x[0] + x[2] * p.psi * sh),
        x[1] + k * (ub - rs * x[1] - x[2] * p.psi * ch),
        x[2],
        wrap(x[3] + Ts * x[2]),
      ]);
      let P = M.mulT(M.mul(F, this.P, 4), F, 4);
      const qi = 4e-4;
      P[0] += qi; P[5] += qi; P[10] += cmd.qw; P[15] += cmd.qth || 1e-7;
      // ---- EKF update with y_{k+1}
      this.P = update2(xn, P, 4, ya, yb, p.sigI * p.sigI);
      xn[3] = wrap(xn[3]);
      this.x = xn;
      this.t += Ts;
    }
    get thErr() { return wrap(this.x[3] - this.th); }
    get sigTh() { return Math.sqrt(Math.max(0, this.P[15])); }
    get sigW() { return Math.sqrt(Math.max(0, this.P[10])); }
  }

  // ===================================================================== IM
  // Parameters of the lecturer's machine (stator and rotor resistances, inductances), flux reference 0.3 Wb.
  const IM_P = { rs: 2.3, rr: 3.1, Lm: 0.098, Ls: 0.102, Lr: 0.1, psiRef: 0.3, Ts: 1e-4, sigI: 0.03, acc: 2500, tauI: 0.003 };
  function imCoeffs(rs, rr, Lm, Ls, Lr) {
    const tr = Lr / rr, sigma = 1 - (Lm * Lm) / (Ls * Lr);
    return {
      A1: -(rs / (sigma * Ls) + (1 - sigma) / (sigma * tr)), A2: Lm / (sigma * Ls * Lr * tr), A3: Lm / (sigma * Ls * Lr), A4: 1 / (sigma * Ls),
      C1: Lm / tr, C2: 1 / tr, tr, sigma,
    };
  }

  class ImSim {
    constructor(seed) { this.p = Object.assign({}, IM_P); this.reset(seed || 11); }
    reset(seed, o) {
      o = o || {};
      const p = this.p;
      this.rnd = rng(seed || 11);
      this.cT = imCoeffs(p.rs, p.rr, p.Lm, p.Ls, p.Lr);
      this.w = o.w0 || 0; this.iq = o.iq0 || 0; this.id = p.psiRef / p.Lm; this.thF = 0;
      this.psi = [p.psiRef, 0];
      this.x = new Float64Array([this.id, this.iq, p.psiRef * 0.9, 0, o.wHat0 != null ? o.wHat0 : this.w]);
      this.P = new Float64Array(25);
      this.P[0] = 0.01; this.P[6] = 0.01; this.P[12] = 0.01; this.P[18] = 0.01; this.P[24] = o.pw0 || 100;
      this.we = this.w; this.ya = this.id; this.yb = this.iq; this.thR = 0;
      this.t = 0;
    }
    get wSlip() { const p = this.p; return (p.Lm / this.cT.tr) * this.iq / Math.max(0.05, Math.hypot(this.psi[0], this.psi[1])); }
    step(cmd) {
      const p = this.p, Ts = p.Ts, c = this.cT;
      // ---- true machine at k (indirect field orientation with the true parameters)
      const dw = Math.max(-p.acc * Ts, Math.min(p.acc * Ts, cmd.w - this.w));
      const diq = (cmd.iq - this.iq) / p.tauI;
      const wsl = (p.Lm / c.tr) * this.iq / p.psiRef, we = this.w + wsl;
      const s = Math.sin(this.thF), co = Math.cos(this.thF);
      const ia = co * this.id - s * this.iq, ib = s * this.id + co * this.iq;
      const dia = -s * diq - we * (s * this.id + co * this.iq), dib = co * diq + we * (co * this.id - s * this.iq);
      const pa = this.psi[0], pb = this.psi[1];
      const dpa = c.C1 * ia - c.C2 * pa - this.w * pb, dpb = c.C1 * ib - c.C2 * pb + this.w * pa;
      const sigLs = c.sigma * p.Ls, kr = p.Lm / p.Lr;
      const ua = p.rs * ia + sigLs * dia + kr * dpa, ub = p.rs * ib + sigLs * dib + kr * dpb;
      // ---- advance
      this.psi = [pa + Ts * dpa, pb + Ts * dpb];
      this.thF += we * Ts; if (this.thF > Math.PI) this.thF -= 2 * Math.PI; if (this.thF < -Math.PI) this.thF += 2 * Math.PI;
      this.w += dw; this.iq += diq * Ts;
      const s1 = Math.sin(this.thF), c1 = Math.cos(this.thF);
      const ya = c1 * this.id - s1 * this.iq + p.sigI * gauss(this.rnd), yb = s1 * this.id + c1 * this.iq + p.sigI * gauss(this.rnd);
      this.we = we; this.ya = ya; this.yb = yb;
      this.thR += this.w * Ts; if (this.thR > Math.PI) this.thR -= 2 * Math.PI; if (this.thR < -Math.PI) this.thR += 2 * Math.PI;
      // ---- EKF predict (model uses rr * (1 + rrErr))
      const e = imCoeffs(p.rs, p.rr * (1 + (cmd.rrErr || 0)), p.Lm, p.Ls, p.Lr);
      const x = this.x, w = x[4];
      const xn = new Float64Array([
        x[0] + Ts * (e.A1 * x[0] + e.A2 * x[2] + e.A3 * w * x[3] + e.A4 * ua),
        x[1] + Ts * (e.A1 * x[1] - e.A3 * w * x[2] + e.A2 * x[3] + e.A4 * ub),
        x[2] + Ts * (e.C1 * x[0] - e.C2 * x[2] - w * x[3]),
        x[3] + Ts * (e.C1 * x[1] - e.C2 * x[3] + w * x[2]),
        w,
      ]);
      const F = M.eye(5);
      F[0] = 1 + Ts * e.A1; F[2] = Ts * e.A2; F[3] = Ts * e.A3 * w; F[4] = Ts * e.A3 * x[3];
      F[6] = 1 + Ts * e.A1; F[7] = -Ts * e.A3 * w; F[8] = Ts * e.A2; F[9] = -Ts * e.A3 * x[2];
      F[10] = Ts * e.C1; F[12] = 1 - Ts * e.C2; F[13] = -Ts * w; F[14] = -Ts * x[3];
      F[16] = Ts * e.C1; F[17] = Ts * w; F[18] = 1 - Ts * e.C2; F[19] = Ts * x[2];
      let P = M.mulT(M.mul(F, this.P, 5), F, 5);
      const qi = 1e-4, qp = 1e-8;
      P[0] += qi; P[6] += qi; P[12] += qp; P[18] += qp; P[24] += cmd.qw;
      this.P = update2(xn, P, 5, ya, yb, p.sigI * p.sigI);
      this.x = xn;
      this.t += Ts;
    }
    get sigW() { return Math.sqrt(Math.max(0, this.P[24])); }
    get psiHat() { return Math.hypot(this.x[2], this.x[3]); }
    get psiTrue() { return Math.hypot(this.psi[0], this.psi[1]); }
  }

  // ===================================================================== DAB (period-averaged output side)
  // C dv2/dt = ib(phi) - io,  ib = n V1 phi (pi - |phi|) / (2 pi^2 fs L)   (single phase shift)
  // Filter: x = [v2, io], y = v2 (sampled once per switching period), io as a random walk.
  const DAB_P = { V1: 400, V2ref: 200, n: 2, fs: 1e5, L: 40e-6, C: 200e-6, sigV: 0.3, Kp: 0.3, Ki: 150, tauB: 2e-5 };
  DAB_P.Ts = 1 / DAB_P.fs;
  const dabK = (V1) => (DAB_P.n * V1) / (2 * Math.PI * Math.PI * DAB_P.fs * DAB_P.L);
  const dabIb = (phi, V1) => dabK(V1) * phi * (Math.PI - Math.abs(phi));
  function dabPhi(ib, V1) {
    const k = dabK(V1), lim = (k * Math.PI * Math.PI) / 4 * 0.999, a = Math.min(Math.abs(ib), lim);
    const phi = (Math.PI - Math.sqrt(Math.PI * Math.PI - (4 * a) / k)) / 2;
    return ib < 0 ? -phi : phi;
  }

  class DabSim {
    constructor(seed) { this.p = DAB_P; this.reset(seed || 3); }
    reset(seed, o) {
      o = o || {};
      const p = this.p, io0 = o.io0 != null ? o.io0 : 4;
      this.rnd = rng(seed || 3);
      this.v2 = p.V2ref; this.ib = io0; this.integ = o.ff ? 0 : io0; this.io = io0;
      this.x = [p.V2ref, o.ff ? io0 : 0];
      this.P = [1, 0, 1];
      this.phi = dabPhi(io0, p.V1); this.ibReq = io0;
      this.t = 0;
    }
    // cmd: { io (true load), V1 (true input voltage), ff (bool), qio (per-step var), cErr }
    step(cmd) {
      const p = this.p, Ts = p.Ts, R = p.sigV * p.sigV;
      // ---- sample v2 and update the filter
      const y = this.v2 + p.sigV * gauss(this.rnd);
      let [v, io] = this.x, [p00, p01, p11] = this.P;
      const S = p00 + R, k0 = p00 / S, k1 = p01 / S, nu = y - v;
      v += k0 * nu; io += k1 * nu;
      [p00, p01, p11] = [p00 - k0 * p00, p01 - k0 * p01, p11 - k1 * p01];
      this.k = [k0, k1];
      // ---- voltage PI (+ feed-forward of the estimated load current)
      const e = p.V2ref - v;
      this.integ += p.Ki * Ts * e;
      this.integ = Math.max(-30, Math.min(30, this.integ));
      this.ibReq = Math.max(-24, Math.min(24, (cmd.ff ? io : 0) + p.Kp * e + this.integ));
      this.phi = dabPhi(this.ibReq, p.V1);              // controller assumes the nominal input voltage
      const ibCmd = dabIb(this.phi, cmd.V1);             // what the bridge really delivers
      // ---- plant over one period
      this.ib += (ibCmd - this.ib) * (Ts / p.tauB) / (1 + Ts / p.tauB);
      this.v2 += (Ts / p.C) * (this.ib - cmd.io);
      this.io = cmd.io;
      // ---- filter predict with the model's bridge current
      const Ch = p.C * (1 + (cmd.cErr || 0)), ibM = dabIb(this.phi, p.V1), b = Ts / Ch;
      v = v + b * (ibM - io);
      const n00 = p00 - 2 * b * p01 + b * b * p11 + 1e-4, n01 = p01 - b * p11, n11 = p11 + cmd.qio;
      this.x = [v, io]; this.P = [n00, n01, n11];
      this.t += Ts;
    }
    get sigIo() { return Math.sqrt(Math.max(0, this.P[2])); }
  }

  root.Drives = { PmsmSim, ImSim, DabSim, PMSM_P, IM_P, DAB_P, dabIb, dabPhi, dabK, imCoeffs, wrap, rng, gauss };
  if (typeof module !== 'undefined') module.exports = root.Drives;
})(typeof window !== 'undefined' ? window : globalThis);
