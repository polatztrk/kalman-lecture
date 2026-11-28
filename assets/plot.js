/* plot.js: a small canvas toolkit shared by every animated slide.
   Colours come from CSS custom properties, so the light/dark theme switch
   recolours every plot without touching the animation code. */
(function (global) {
  'use strict';
  const K = (global.K = {});

  // ---------- colours ----------
  K.C = {};
  const NAMES = ['paper', 'plot', 'ink', 'muted', 'faint', 'gridline', 'est', 'model', 'meas', 'truth'];
  K.refreshColors = function () {
    const cs = getComputedStyle(document.documentElement);
    for (const n of NAMES) K.C[n] = cs.getPropertyValue('--' + n).trim();
  };
  K.rgba = function (c, a) {
    if (!c) return 'rgba(0,0,0,' + a + ')';
    if (c[0] !== '#') return c;
    let h = c.slice(1);
    if (h.length === 3) h = h.split('').map((x) => x + x).join('');
    const n = parseInt(h, 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  };

  // ---------- type ----------
  // Greek letters are not in the text face, so they fall through to KaTeX's math italic.
  K.FAMILY = '"Atkinson Hyperlegible Next", KaTeX_Math, KaTeX_Main, system-ui, sans-serif';
  K.font = (px, w) => (w || 400) + ' ' + px + 'px ' + K.FAMILY;

  // ---------- maths ----------
  K.TAU = Math.PI * 2;
  K.clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  K.lerp = (a, b, t) => a + (b - a) * t;
  K.ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  K.approach = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
  K.npdf = (x, m, s) => Math.exp(-0.5 * ((x - m) / s) * ((x - m) / s)) / (s * Math.sqrt(K.TAU));

  // Seeded generator (mulberry32) so every run of a demo looks the same.
  K.rng = function (seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };
  K.randn = function (r) {
    let u = 0;
    while (u === 0) u = r();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(K.TAU * r());
  };

  // ---------- canvas surface ----------
  // CSS size is the logical size in stage pixels (the stage is 1920 x 1080);
  // the backing store follows the stage scale and devicePixelRatio.
  class Surface {
    constructor(cv) {
      this.cv = cv;
      this.g = cv.getContext('2d');
      this.resize();
    }
    resize() {
      const w = this.cv.clientWidth || 300;
      const h = this.cv.clientHeight || 150;
      const scale = (global.Deck && global.Deck.scale) || 1;
      const k = Math.max(0.5, Math.min(3, (global.devicePixelRatio || 1) * scale));
      this.w = w; this.h = h; this.k = k;
      const W = Math.max(1, Math.round(w * k)), H = Math.max(1, Math.round(h * k));
      if (this.cv.width !== W) this.cv.width = W;
      if (this.cv.height !== H) this.cv.height = H;
    }
    clear() {
      this.g.setTransform(this.k, 0, 0, this.k, 0, 0);
      this.g.clearRect(0, 0, this.w, this.h);
    }
    // Pointer position in logical canvas pixels.
    local(ev) {
      const r = this.cv.getBoundingClientRect();
      return [((ev.clientX - r.left) / r.width) * this.w, ((ev.clientY - r.top) / r.height) * this.h];
    }
  }
  K.Surface = Surface;

  // ---------- axes ----------
  class Axes {
    constructor(S, box, xr, yr) {
      this.S = S; this.g = S.g; this.box = box;
      this.xr = xr.slice(); this.yr = yr.slice();
    }
    X(v) { const b = this.box; return b.x + ((v - this.xr[0]) / (this.xr[1] - this.xr[0])) * b.w; }
    Y(v) { const b = this.box; return b.y + b.h - ((v - this.yr[0]) / (this.yr[1] - this.yr[0])) * b.h; }
    iX(px) { const b = this.box; return this.xr[0] + ((px - b.x) / b.w) * (this.xr[1] - this.xr[0]); }
    iY(py) { const b = this.box; return this.yr[0] + ((b.y + b.h - py) / b.h) * (this.yr[1] - this.yr[0]); }
    bg() {
      const g = this.g, b = this.box;
      g.fillStyle = K.C.plot;
      g.fillRect(b.x, b.y, b.w, b.h);
    }
    // o: { xt, yt, xfmt, yfmt, xlabel, ylabel, noX, noY }
    grid(o) {
      o = o || {};
      const g = this.g, b = this.box, C = K.C;
      const xt = o.xt || [], yt = o.yt || [];
      g.save();
      g.lineWidth = 1; g.strokeStyle = C.gridline;
      g.beginPath();
      for (const v of yt) { const y = Math.round(this.Y(v)) + 0.5; g.moveTo(b.x, y); g.lineTo(b.x + b.w, y); }
      for (const v of xt) { const x = Math.round(this.X(v)) + 0.5; g.moveTo(x, b.y); g.lineTo(x, b.y + b.h); }
      g.stroke();
      g.strokeStyle = C.faint; g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(b.x, b.y + b.h); g.lineTo(b.x + b.w, b.y + b.h);
      if (!o.noYAxis) { g.moveTo(b.x, b.y); g.lineTo(b.x, b.y + b.h); }
      g.stroke();
      g.fillStyle = C.muted; g.font = K.font(o.size || 21);
      if (!o.noY) {
        g.textAlign = 'right'; g.textBaseline = 'middle';
        for (const v of yt) g.fillText(o.yfmt ? o.yfmt(v) : String(v), b.x - 10, this.Y(v));
      }
      if (!o.noX) {
        g.textAlign = 'center'; g.textBaseline = 'top';
        for (const v of xt) g.fillText(o.xfmt ? o.xfmt(v) : String(v), this.X(v), b.y + b.h + 9);
      }
      if (o.xlabel) { g.textAlign = 'right'; g.textBaseline = 'top'; g.fillText(o.xlabel, b.x + b.w, b.y + b.h + (o.noX ? 9 : 38)); }
      if (o.ylabel) { g.textAlign = 'left'; g.textBaseline = 'bottom'; g.fillText(o.ylabel, b.x, b.y - 10); }
      g.restore();
    }
    clip(fn) {
      const g = this.g, b = this.box;
      g.save(); g.beginPath(); g.rect(b.x, b.y, b.w, b.h); g.clip();
      fn(); g.restore();
    }
    // pts: array of [x, y] in data units
    line(pts, o) {
      const g = this.g;
      if (pts.length < 2) return;
      g.save();
      g.strokeStyle = o.color; g.lineWidth = o.width || 2.5;
      g.globalAlpha = o.alpha == null ? 1 : o.alpha;
      g.lineJoin = 'round'; g.lineCap = 'round';
      if (o.dash) g.setLineDash(o.dash);
      g.beginPath();
      let pen = false;
      for (const p of pts) {
        if (!isFinite(p[1])) { pen = false; continue; }
        const x = this.X(p[0]), y = this.Y(p[1]);
        if (pen) g.lineTo(x, y); else { g.moveTo(x, y); pen = true; }
      }
      g.stroke(); g.restore();
    }
    dot(x, y, r, color, ring) {
      const g = this.g, px = this.X(x), py = this.Y(y);
      g.save();
      if (ring) { g.fillStyle = K.C.plot; g.beginPath(); g.arc(px, py, r + 2.5, 0, K.TAU); g.fill(); }
      g.fillStyle = color; g.beginPath(); g.arc(px, py, r, 0, K.TAU); g.fill();
      g.restore();
    }
  }
  K.Axes = Axes;

  // Text in the theme's text ink (series colours never carry text).
  K.text = function (g, str, x, y, o) {
    o = o || {};
    g.save();
    g.font = K.font(o.size || 22, o.weight || 400);
    g.fillStyle = o.color || K.C.ink;
    g.textAlign = o.align || 'left';
    g.textBaseline = o.base || 'alphabetic';
    if (o.halo) { g.lineWidth = 6; g.strokeStyle = K.C.plot; g.lineJoin = 'round'; g.strokeText(str, x, y); }
    g.fillText(str, x, y);
    g.restore();
  };

  // Horizontal-axis Gaussian: value on x, density upward from baseline.
  K.gaussX = function (ax, m, s, scale, color, o) {
    o = o || {};
    const g = ax.g, n = 120, lo = ax.xr[0], hi = ax.xr[1];
    const base = ax.Y(0);
    g.save();
    g.beginPath(); g.moveTo(ax.X(lo), base);
    for (let j = 0; j <= n; j++) {
      const v = lo + ((hi - lo) * j) / n;
      g.lineTo(ax.X(v), ax.Y(scale * K.npdf(v, m, s)));
    }
    g.lineTo(ax.X(hi), base); g.closePath();
    g.fillStyle = K.rgba(color, o.fill == null ? 0.16 : o.fill);
    g.globalAlpha = o.alpha == null ? 1 : o.alpha;
    g.fill();
    g.beginPath();
    for (let j = 0; j <= n; j++) {
      const v = lo + ((hi - lo) * j) / n, x = ax.X(v), y = ax.Y(scale * K.npdf(v, m, s));
      if (j) g.lineTo(x, y); else g.moveTo(x, y);
    }
    g.strokeStyle = color; g.lineWidth = o.width || 3; g.lineJoin = 'round';
    if (o.dash) g.setLineDash(o.dash);
    g.stroke(); g.restore();
  };

  // Gaussian lying on its side: value on the vertical axis, bulge of `amp` px
  // to the right (dir = 1) or left (dir = -1) of the pixel column x0.
  K.gaussY = function (ax, x0, m, s, amp, color, o) {
    o = o || {};
    const g = ax.g, n = 72, dir = o.dir || 1, span = o.span || 3.4;
    const pts = [];
    for (let j = 0; j <= n; j++) {
      const v = m + ((j / n) * 2 - 1) * span * s;
      const z = (v - m) / s;
      pts.push([x0 + dir * amp * Math.exp(-0.5 * z * z), ax.Y(v)]);
    }
    g.save();
    g.globalAlpha = o.alpha == null ? 1 : o.alpha;
    g.beginPath(); g.moveTo(x0, pts[0][1]);
    for (const p of pts) g.lineTo(p[0], p[1]);
    g.lineTo(x0, pts[n][1]); g.closePath();
    g.fillStyle = K.rgba(color, o.fill == null ? 0.18 : o.fill); g.fill();
    g.beginPath();
    pts.forEach((p, j) => (j ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
    g.strokeStyle = color; g.lineWidth = o.width || 2.5; g.lineJoin = 'round';
    if (o.dash) g.setLineDash(o.dash);
    g.stroke(); g.restore();
  };

  // Covariance ellipse(s) of a 2x2 [[pxx, pxy], [pxy, pyy]] centred on (mx, my).
  K.ellipse = function (ax, mx, my, pxx, pxy, pyy, k, o) {
    o = o || {};
    const g = ax.g;
    // Cholesky of P
    const l11 = Math.sqrt(Math.max(pxx, 1e-12));
    const l21 = pxy / l11;
    const l22 = Math.sqrt(Math.max(pyy - l21 * l21, 1e-12));
    g.save();
    g.beginPath();
    for (let j = 0; j <= 96; j++) {
      const t = (j / 96) * K.TAU, c = Math.cos(t), s = Math.sin(t);
      const x = mx + k * l11 * c, y = my + k * (l21 * c + l22 * s);
      if (j) g.lineTo(ax.X(x), ax.Y(y)); else g.moveTo(ax.X(x), ax.Y(y));
    }
    g.closePath();
    if (o.fill) { g.fillStyle = K.rgba(o.color, o.fill); g.fill(); }
    if (o.dash) g.setLineDash(o.dash);
    g.globalAlpha = o.alpha == null ? 1 : o.alpha;
    g.strokeStyle = o.color; g.lineWidth = o.width || 2.5;
    g.stroke(); g.restore();
  };

  // ---------- ring buffers for scrolling scopes ----------
  class Ring {
    constructor(n) { this.n = n; this.d = new Float64Array(n); this.len = 0; this.h = 0; }
    push(v) { this.d[this.h] = v; this.h = (this.h + 1) % this.n; if (this.len < this.n) this.len++; }
    at(i) { return this.d[(this.h - this.len + i + 2 * this.n) % this.n]; }
    clear() { this.len = 0; this.h = 0; }
  }
  class Scope {
    constructor(n, names) {
      this.n = n; this.ch = {}; this.k = 0;
      for (const nm of names) this.ch[nm] = new Ring(n);
    }
    push(o) { for (const nm in this.ch) this.ch[nm].push(o[nm]); this.k++; }
  }
  K.Ring = Ring; K.Scope = Scope;

  // Newest sample at the right edge; ax.xr should be [0, n - 1].
  K.scopeLine = function (ax, ring, o) {
    const g = ax.g, off = ring.n - ring.len;
    if (ring.len < 2) return;
    g.save();
    g.strokeStyle = o.color; g.lineWidth = o.width || 2.5;
    g.globalAlpha = o.alpha == null ? 1 : o.alpha;
    g.lineJoin = 'round'; g.lineCap = 'round';
    if (o.dash) g.setLineDash(o.dash);
    g.beginPath();
    for (let i = 0; i < ring.len; i++) {
      const x = ax.X(off + i), y = ax.Y(ring.at(i));
      if (i) g.lineTo(x, y); else g.moveTo(x, y);
    }
    g.stroke(); g.restore();
  };
  K.scopeDots = function (ax, ring, o) {
    const g = ax.g, off = ring.n - ring.len, r = o.r || 4;
    g.save();
    g.fillStyle = o.color; g.globalAlpha = o.alpha == null ? 1 : o.alpha;
    g.beginPath();
    for (let i = 0; i < ring.len; i++) {
      const x = ax.X(off + i), y = ax.Y(ring.at(i));
      g.moveTo(x + r, y); g.arc(x, y, r, 0, K.TAU);
    }
    g.fill(); g.restore();
  };
  K.scopeBand = function (ax, mid, sd, k, o) {
    const g = ax.g, off = mid.n - mid.len;
    if (mid.len < 2) return;
    g.save();
    g.fillStyle = K.rgba(o.color, o.alpha == null ? 0.18 : o.alpha);
    g.beginPath();
    for (let i = 0; i < mid.len; i++) g.lineTo(ax.X(off + i), ax.Y(mid.at(i) + k * sd.at(i)));
    for (let i = mid.len - 1; i >= 0; i--) g.lineTo(ax.X(off + i), ax.Y(mid.at(i) - k * sd.at(i)));
    g.closePath(); g.fill(); g.restore();
  };
})(window);
