/* FL Studio Mobile effects. Parameter laws follow Honeydew (GPL-3.0). */

class Eq extends Fx {
  constructor(sr, kind) { super(sr); this.kind = kind; this.L = []; this.R = []; for (let i = 0; i < 8; i++) { this.L.push(new Biquad()); this.R.push(new Biquad()); } this.count = kind === 'param' ? 4 : 8; }
  set(p) {
    const G = [80, 160, 375, 750, 1500, 3000, 6000, 12000];
    for (let i = 0; i < this.count; i++) {
      let type, f, bw, gl, gr, sr = this.sr;
      if (this.kind === 'param') {
        const k = 1 + 4 * i, g = -12 + 24 * p[k];
        f = Math.pow(2, 5 + 9.25 * p[k + 1]); bw = 0.25 + 7 * p[k + 2];
        const t = Math.trunc(p[k + 3] * 2); type = t === 0 ? 'low' : t === 2 ? 'high' : 'peak';
        const ch = Math.trunc((p[17 + i] || 0) * 4);
        [gl, gr] = ch === 1 ? [g, 0] : ch === 2 ? [0, g] : ch === 3 ? [g, -g] : ch === 4 ? [-g, g] : [g, g];
        sr *= 2;
      } else if (this.kind === 'graphic') {
        gl = gr = -12 + 24 * p[i + 1]; f = G[i]; bw = 1; type = i === 0 ? 'low' : i === 7 ? 'high' : 'peak';
      } else {
        gl = gr = -12 + 24 * p[i + 1];
        const key = Math.trunc(p[9] * 11 + 0.001);
        f = 110 * Math.pow(2, key / 12 - 0.75 + i); bw = 0.1 + 10 * p[10] ** 3; type = i === 0 ? 'low' : i === 7 ? 'high' : 'peak';
      }
      this.L[i].eq(type, f, bw, gl, sr); this.R[i].eq(type, f, bw, gr, sr);
    }
  }
  tick(l, r) { for (let i = 0; i < this.count; i++) { l = this.L[i].run(l); r = this.R[i].run(r); } this.a = l; this.b = r; }
}

class Filter extends Fx {
  constructor(sr) { super(sr); this.s = []; for (let i = 0; i < 16; i++) this.s.push(new Biquad()); this.d = new Float32Array(8); this.n = 2; this.g = 1; }
  set(p) {
    const f = Math.pow(2, 4 + 10.3 * p[1]), q = 0.8 + 2 * p[2] ** 2;
    const t = Math.trunc(p[3] * 2), type = t === 0 ? 'lp' : t === 2 ? 'hp' : 'bp';
    const s = Math.trunc(p[4] * 2), passes = s === 0 ? 1 : s === 2 ? 4 : 2;
    this.n = passes; this.g = type === 'lp' ? 0.8 ** passes : 1;
    for (const b of this.s) b.filter(type, f, q, this.sr);
  }
  tick(l, r) {
    for (let k = 0; k < this.n; k++) {
      const i = k * 4, nl = this.s[i].run(l), nr = this.s[i + 1].run(r);
      l = this.s[i + 2].run(this.d[k * 2]); r = this.s[i + 3].run(this.d[k * 2 + 1]);
      this.d[k * 2] = nl; this.d[k * 2 + 1] = nr;
    }
    this.a = l * this.g; this.b = r * this.g;
  }
}

class Compressor extends Fx {
  constructor(sr) { super(sr); this.held = 0; this.env = 0; this.rem = 0; this.gr = 0; }
  set(p) {
    const sr = this.sr, at = 0.05 * p[3] ** 2;
    this.att = at < 1 / sr ? 1 : 1 - Math.pow(0.1, 1 / (sr * at));
    this.hold = Math.trunc(sr * 0.05 * p[6] ** 2);
    this.rel = Math.pow(0.1, 1 / (sr * (0.01 + 0.49 * p[4] ** 2)));
    this.th = db(-40 + 40 * p[1]);
    const ratio = 1 + 19 * p[2] ** 2;
    this.inv = ratio >= 20 ? 0 : this.th >= 1 ? 1 / ratio : (db((-40 + 40 * p[1]) * (1 - 1 / ratio)) - this.th) / Math.max(1 - this.th, 1e-9);
    this.det = db(-20 + 40 * p[8]);
    const auto = p[7] >= 0.5 ? 1 / (this.th + this.inv * (1 - this.th)) : 1;
    this.make = db(p[7] >= 0.5 ? -20 + 40 * p[5] : 40 * p[5]) * auto;
  }
  tick(l, r) {
    const d = Math.max(Math.abs(l), Math.abs(r)) * this.det;
    if (d > this.held) { this.held = d; this.rem = this.hold; }
    else if (this.rem > 0) this.rem--;
    else this.held = flush(this.held * this.rel);
    this.env = flush(this.env + this.att * (this.held - this.env));
    const red = this.env < this.th ? 1 : (this.th + this.inv * (this.env - this.th)) / Math.max(this.env, 1e-9);
    const g = red * this.make;
    this.a = l * g; this.b = r * g;
  }
}

class Distortion extends Fx {
  constructor(sr) { super(sr); this.rem = 0; this.hl = 0; this.hr = 0; this.fl = 0; this.fr = 0; }
  set(p) {
    const L = Math.min(2 * p[4], 1), R = Math.min(2 - 2 * p[4], 1), d = p[1];
    this.mode = Math.trunc(3 * p[5]);
    const f = [(x) => Math.pow(10, 5 * d * x) - 1, (x) => Math.pow(10, 4 * d * x) - 0.99, (x) => 20 * d * d * x, (x) => Math.pow(10, 3 * d * d * x)][this.mode] || ((x) => 1 + x);
    this.dl = f(L); this.dr = f(R);
    this.bias = (2 * p[6] - 1) ** 5;
    this.out = Math.pow(10, 1.2 * p[3] - 1.2);
    this.interval = 1 + Math.trunc(256 * p[2] ** 4);
    this.step = 220.5 / this.sr;
  }
  shape(x, d) {
    const s = x + this.bias;
    if (this.mode === 0) return ((d + 1) * s) / (1 + d * Math.abs(s));
    if (this.mode === 1) return d > 1e-6 ? Math.tanh(d * s) / Math.tanh(d) : s;
    if (this.mode === 2) return s >= 0 ? 1 + (s - 1) * Math.pow(10, -d * s) : -1 + (s + 1) * Math.pow(10, d * s);
    return clamp(d * s, -1, 1);
  }
  tick(l, r) {
    if (this.rem === 0) { this.hl = this.shape(l, this.dl); this.hr = this.shape(r, this.dr); this.rem = this.interval; }
    this.rem--;
    let a = this.hl * this.out, b = this.hr * this.out;
    if (this.bias !== 0) { this.fl = flush(this.fl + (a - this.fl) * this.step); this.fr = flush(this.fr + (b - this.fr) * this.step); a -= this.fl; b -= this.fr; }
    this.a = a; this.b = b;
  }
}

class LegacyLimiter extends Fx {
  constructor(sr) { super(sr); this.ph = 1; this.base = 1; }
  set(p) { this.th = Math.pow(10, 1.2 * p[1] - 1.2); this.out = db(36 * p[3] - 24); this.step = (1 + 100 * (0.2 * (1 - p[2])) ** 2) / this.sr; }
  tick(l, r) {
    const peak = Math.max(Math.abs(l), Math.abs(r)), s = Math.sin(this.ph * 1.5708);
    let red = 1 + (s * s - 1) * (1 - this.base);
    if (red * peak > this.th) { red = this.th / peak; this.ph = 0; this.base = red; }
    this.ph = Math.min(this.ph + this.step, 1);
    const g = (this.out * red) / this.th;
    this.a = l * g; this.b = r * g;
  }
}

class Limiter extends Fx {
  constructor(sr) { super(sr); const n = Math.trunc(sr * 0.002); this.dl = new Float32Array(n); this.dr = new Float32Array(n); this.w = 0; this.ph = 0; this.held = 1; this.latency = n; }
  set(p) { this.ig = db(48 * p[1] - 24); this.og = db(48 * p[2] - 24); this.rel = 0.1 + 1.9 * p[3] ** 4; this.th = db(24 * p[4] - 24); }
  tick(l, r) {
    const il = l * this.ig, ir = r * this.ig, peak = Math.max(Math.abs(il), Math.abs(ir));
    let s = 0;
    if (this.ph > 0) { s = Math.sin(this.ph * Math.PI / 2); this.ph -= 1 / (this.sr * this.rel); if (this.ph <= 0) { this.ph = 0; s = 0; } }
    const g = this.held + (1 - this.held) * (1 - s);
    if (g * peak > this.th) { this.ph = 1; this.held = this.th / peak; }
    const w = this.w;
    this.a = this.dl[w] * g * this.og; this.b = this.dr[w] * g * this.og;
    this.dl[w] = il; this.dr[w] = ir; this.w = (w + 1) % this.dl.length;
  }
}

class Gate extends Fx {
  constructor(sr) { super(sr); this.h = [new Float32Array(256), new Float32Array(256)]; this.w = 0; this.sl = 0; this.sr2 = 0; this.lv = -60; this.ph = 0; this.g = 0; this.open = false; this.rem = 0; this.latency = 255; }
  set(p) {
    const sr = this.sr;
    this.th = -60 + 66 * p[1]; this.asym = 66 * p[2] ** 2;
    this.as = p[3] === 0 ? 1 : 1 / (sr * p[3]); this.ac = 2 * p[4] - 1;
    this.rs = p[5] === 0 ? 1 : 1 / (sr * p[5]); this.rc = 2 * p[6] - 1;
    const mix = 2 * p[7] - 1; this.floor = Math.pow(10, -3 * Math.abs(mix)); this.inv = mix < 0;
    this.hold = Math.trunc(sr * p[8]);
  }
  curve(x, c) {
    if (c === 0 || x === 0 || x === 1) return x;
    const k = Math.LN10 * 3;
    const y = c > 0 ? Math.exp(x * k - k) : Math.max(1 + Math.log(x) / k, 0);
    return x + Math.abs(c) * (y - x);
  }
  tick(l, r) {
    this.h[0][this.w] = l; this.h[1][this.w] = r; this.sl += l * l; this.sr2 += r * r;
    this.w = (this.w + 1) & 255;
    if (this.w === 0) {
      const f = (s) => (s <= 0 ? -60 : 10 * Math.log10(s / 256));
      this.lv = Math.max(f(this.sl), f(this.sr2)); this.sl = 0; this.sr2 = 0;
    }
    if (this.lv > this.th) { this.open = true; this.rem = this.hold; }
    else if (this.lv < this.th - this.asym) { if (this.rem > 0) this.rem--; else this.open = false; }
    this.ph = this.open ? Math.min(this.ph + this.as, 1) : Math.max(this.ph - this.rs, 0);
    let e = this.curve(this.ph, this.open ? this.ac : this.rc); if (this.inv) e = 1 - e;
    this.g += 0.1 * (this.floor + (1 - this.floor) * e - this.g);
    this.a = this.h[0][this.w] * this.g; this.b = this.h[1][this.w] * this.g;
  }
}

class Leveller extends Fx {
  constructor(sr) { super(sr); this.g = null; this.l = 1; this.r = 1; }
  set(p) { this.tg = db(-60 + 72 * Math.pow(p[1], 0.6)); this.tl = Math.min(2 * (1 - p[2]), 1); this.tr = Math.min(2 * p[2], 1); if (this.g === null) { this.g = this.tg; this.l = this.tl; this.r = this.tr; } }
  tick(l, r) { this.g += 0.01 * (this.tg - this.g); this.l += 0.01 * (this.tl - this.l); this.r += 0.01 * (this.tr - this.r); this.a = l * this.g * this.l; this.b = r * this.g * this.r; }
}

/* Autoduck (beat-synced pump) */
class Autoduck extends Fx {
  constructor(sr, modern) { super(sr); this.modern = modern; this.ph = 0; this.g = 1; this.step = 0; }
  set(p) { this.p = p; }
  prepare(c) { if (c.beat >= 0) this.ph = fract(c.beat); this.step = c.bpm / (this.sr * 60); }
  tick(l, r) {
    const p = this.p;
    let x = this.ph;
    if (this.modern) x = fract(x - (p[5] - 0.5));
    const len = this.modern ? 0.05 + 0.95 * p[4] : 1;
    const hold = this.modern ? p[6] * 0.5 : 0;
    const att = 0.01 + 0.99 * p[2];
    let t = clamp((x - hold) / Math.max(0.01, att * len), 0, 1);
    const shape = this.modern ? Math.trunc(p[7] * 5) : 0, c = this.modern ? p[3] : p[3];
    if (shape <= 1) t = Math.pow(t, 1 + (1 - c) * (shape ? 4 : 2));
    else if (shape <= 3) t = 1 - Math.pow(1 - t, 1 + (1 - c) * (shape === 3 ? 4 : 2));
    else t = t * t * (3 - 2 * t);
    const depth = this.modern ? Math.sqrt(p[1]) : p[1] ** 2;
    this.g += 0.02 * (1 - (1 - t) * depth - this.g);
    this.ph = fract(this.ph + this.step);
    this.a = l * this.g; this.b = r * this.g;
  }
}

class Tremolo extends Fx {
  constructor(sr) { super(sr); this.ph = 0; this.o = [0, 0]; this.g = [0, 0]; this.inc = 0; }
  set(p) {
    this.max = p[3]; this.min = p[4]; this.po = p[5]; this.so = p[6]; this.sync = p[7] > 0.5;
    this.shape = 2 * p[8] - 1; this.smooth = 0.001 + 0.998 * p[9]; this.skew = 0.001 + 0.998 * p[10]; this.width = 0.999 - 1.998 * p[11];
    this.beats = [0.125, 0.25, 0.375, 0.5, 0.75, 1, 2, 4, 8, 16][Math.min(Math.trunc(p[2] * 9), 9)];
    this.freq = 0.1 + 19.9 * p[1];
    this.k = Math.exp(-2094.39508 / this.sr);
  }
  prepare(c) {
    if (this.sync) { this.inc = c.bpm / (this.beats * 60 * this.sr); if (c.beat >= 0) this.ph = fract(c.beat / this.beats); }
    else this.inc = this.freq / this.sr;
  }
  wave(off) {
    const x = fract(this.ph + off), tri = Math.min(x / this.skew, (1 - x) / (1 - this.skew));
    const u = clamp((2 * tri - 1 - this.width) / (1 - Math.abs(this.width)), -1, 1);
    const ang = Math.sign(u) * (Math.PI / 2) * Math.pow(Math.abs(u), Math.pow(2, this.shape * 4));
    const lin = ang * (2 / Math.PI);
    return lin + (Math.sin(ang) - lin) * this.smooth;
  }
  tick(l, r) {
    const span = (this.max - this.min) * 0.495;
    for (let i = 0; i < 2; i++) {
      const t = clamp(this.min + span * (this.o[i] + 1), Math.min(this.min, this.max), Math.max(this.min, this.max));
      this.g[i] = flush(t + (this.g[i] - t) * this.k);
    }
    this.a = l * this.g[0]; this.b = r * this.g[1];
    this.o[0] = this.wave(this.po); this.o[1] = this.wave(this.po + this.so);
    this.ph = fract(this.ph + this.inc);
  }
}

class Chorus extends Fx {
  constructor(sr) { super(sr); this.n = Math.max(1, Math.trunc(sr * 0.01)); this.buf = new Float32Array(this.n); this.w = 0; this.p0 = 0.62; this.p1 = 0.1; }
  set(p) { const rate = 0.2 + 4 * p[1] ** 2; this.s0 = rate / this.sr; this.s1 = (rate + 0.1) / this.sr; this.depth = 0.04 + 0.36 * p[2]; this.st = p[3]; this.mix = p[4] ** 2; }
  read(o) { const w = Math.trunc(o), f = o - w, a = (this.w + w) % this.n, b = (a + 1) % this.n; return this.buf[a] + f * (this.buf[b] - this.buf[a]); }
  tick(l, r) {
    this.buf[this.w] = l + r;
    const ml = Math.sin(this.p0 * TAU) * this.depth + 0.5, mr = Math.sin(this.p1 * TAU) * this.depth + 0.5;
    const tl = this.read(ml * ml * this.depth * this.n), tr = this.read(mr);
    this.p0 = fract(this.p0 + this.s0); this.p1 = fract(this.p1 + this.s1);
    this.w = (this.w + 1) % this.n;
    const c = 1 - this.st;
    this.a = l + (tl + tr * c) * this.mix; this.b = r + (tr + tl * c) * this.mix;
  }
}

const PERIODS = [0.25, 0.375, 0.5, 0.75, 1, 2, 4, 8, 16, 32, 64, 128, 256];
const lfoWave = (shape, x) => (shape === 1 ? 2 * x - 1 : shape === 2 ? (x <= 0.5 ? -1 : 1) : Math.sin(x * TAU));

class Phaser extends Fx {
  constructor(sr) { super(sr); this.st = [new Float32Array(6), new Float32Array(6)]; this.fbo = [0, 0]; this.ph = 0; this.inc = 0; }
  set(p) {
    this.beats = PERIODS[Math.min(Math.trunc(p[1] * 12), 12)]; this.depth = 0.25 * p[2] ** 3; this.fb = 0.95 * p[3];
    this.center = p[4] ** 2; this.mix = p[5] ** 2; this.sync = p[6] !== 0; this.rate = 0.1 + 9.9 * p[7] ** 3;
    this.shape = Math.min(Math.round(p[8] * 2), 2); this.so = p[9] * 0.5; this.lo = 50 / this.sr; this.hi = Math.min(16000 / this.sr, 0.499);
  }
  prepare(c) { if (this.sync) { if (c.beat >= 0) this.ph = fract(c.beat / this.beats); this.inc = c.bpm / (60 * this.beats * this.sr); } else this.inc = this.rate / this.sr; }
  chan(i, x, ph) {
    const f = clamp(this.lo + (this.center + this.depth * lfoWave(this.shape, ph)) * (this.hi - this.lo), this.lo, this.hi);
    const k = (1 - f) / (1 + f), s = this.st[i];
    let y = x + 1e-30 + this.fb * this.fbo[i];
    for (let n = 0; n < 6; n++) { const o = s[n] - k * y; s[n] = flush(y + k * o); y = o; }
    this.fbo[i] = y;
    return x + this.mix * y;
  }
  tick(l, r) { this.a = this.chan(0, l, this.ph); this.b = this.chan(1, r, fract(this.ph + this.so)); this.ph = fract(this.ph + this.inc); }
}

/* smoothed feedback delay line used by tape delay and flanger */
class VDelay {
  constructor(max) { this.d = new Delay(max); this.cur = 0; this.target = 2; this.init = false; }
  to(t) { this.target = clamp(t, 2, this.d.n - 2); if (!this.init) { this.cur = this.target; this.init = true; } }
  run(x, fb) { this.cur += 0.001 * (this.target - this.cur); const y = this.d.read(this.cur); this.d.push(x + fb * y); return y; }
}

class TapeDelay extends Fx {
  constructor(sr) { super(sr); this.L = new VDelay(sr); this.R = new VDelay(sr); }
  set(p) {
    const base = p[1] ** 2, as = p[3];
    const n = as < 0.5 ? [base * (as + 0.5), base] : as > 0.5 ? [base, base * (1.5 - as)] : [base, base];
    this.L.to(2 + (this.sr - 2) * n[0]); this.R.to(2 + (this.sr - 2) * n[1]);
    this.fb = Math.min(p[2], 0.98); this.wet = p[4] * p[2];
  }
  tick(l, r) { this.a = l + this.wet * this.L.run(l, this.fb); this.b = r + this.wet * this.R.run(r, this.fb); }
}

class Flanger extends Fx {
  constructor(sr) { super(sr); this.cap = Math.max(4, Math.trunc(sr * 0.005)); this.L = new VDelay(this.cap); this.R = new VDelay(this.cap); this.ph = 0; this.inc = 0; }
  set(p) {
    this.beats = PERIODS[Math.min(Math.trunc(p[1] * 12), 12)]; this.sync = p[2] !== 0; this.rate = 0.1 + 9.9 * p[3] ** 3;
    this.shape = Math.min(Math.round(p[4] * 2), 2); this.base = 0.5 * p[6] ** 2; this.depth = 0.5 * this.base * p[5];
    this.fb = Math.min(p[7], 0.98) * (p[8] !== 0 ? -1 : 1); this.so = 0.5 * p[9]; this.mix = p[10] ** 2 * (p[11] !== 0 ? -1 : 1);
  }
  prepare(c) { if (this.sync) { if (c.beat >= 0) this.ph = fract(c.beat / this.beats); this.inc = c.bpm / (60 * this.beats * this.sr); } else this.inc = this.rate / this.sr; }
  tick(l, r) {
    this.L.to(2 + (this.cap - 2) * clamp(this.base + this.depth * lfoWave(this.shape, this.ph), 0, 1));
    this.R.to(2 + (this.cap - 2) * clamp(this.base + this.depth * lfoWave(this.shape, fract(this.ph + this.so)), 0, 1));
    this.ph = fract(this.ph + this.inc);
    this.a = l + this.mix * this.L.run(l, this.fb); this.b = r + this.mix * this.R.run(r, this.fb);
  }
}

class Stereoizer extends Fx {
  constructor(sr) { super(sr); this.sh = new Delay(sr * 0.05); this.hl = new Delay(sr * 0.025); this.hr = new Delay(sr * 0.025); this.fs = 0; this.pan = null; }
  set(p) {
    this.str = p[1] ** 2;
    const min = Math.trunc(this.sr * 0.0005);
    this.sd = min + p[2] ** 3 * (this.sr * 0.05 - min - 1);
    const focus = 1 - 2 * p[3]; this.hp = focus < 0; const base = this.hp ? 0.99 : 0.8;
    this.fc = this.hp ? (-base * focus) ** 3 : (1 - base * focus) ** 3;
    const side = (2 * p[4] - 1) ** 3 * (this.sr * 0.025 - 1);
    this.ld = Math.max(-side, 0); this.rd = Math.max(side, 0);
    this.pt = [clamp(2 - 2 * p[5], 0, 1), clamp(2 * p[5], 0, 1)];
    if (!this.pan) this.pan = this.pt.slice();
  }
  tick(l, r) {
    let wl = l, wr = r;
    if (this.str > 0.001) {
      const tap = this.sh.read(this.sd);
      this.fs = flush(this.fs + this.fc * (tap - this.fs));
      const c = this.hp ? tap - this.fs : this.fs;
      wl += this.str * c; wr -= this.str * c;
    }
    this.sh.push(l + r);
    const ol = this.ld > 0.9 ? this.hl.read(this.ld) : wl, or = this.rd > 0.9 ? this.hr.read(this.rd) : wr;
    this.hl.push(wl); this.hr.push(wr);
    this.pan[0] += 0.01 * (this.pt[0] - this.pan[0]); this.pan[1] += 0.01 * (this.pt[1] - this.pan[1]);
    this.a = ol * this.pan[0]; this.b = or * this.pan[1];
  }
}

class Spacer extends Fx {
  constructor(sr) { super(sr); this.d = [new Delay(sr * 0.3), new Delay(sr * 0.3), new Delay(sr * 0.1), new Delay(sr * 0.1)]; this.c = null; }
  set(p) { this.t = [p[1], p[2], p[3], p[5]]; this.ilr = Math.round(p[4] * 3); this.ims = Math.round(p[6] * 3); this.mode = Math.round(p[7] * 2); if (!this.c) this.c = this.t.slice(); }
  wr(d, x, t) { d.push(x); return d.read(t + 1); }
  tick(l, r) {
    const c = this.c; for (let i = 0; i < 4; i++) c[i] += 0.001 * (this.t[i] - c[i]);
    const s = (2 * c[0] - 1) ** 3, m0 = this.sr * 0.3;
    let a = this.wr(this.d[0], l, clamp(m0 * s, 0, m0)), b = this.wr(this.d[1], r, clamp(-m0 * s, 0, m0));
    if (this.ilr & 1) a = -a; if (this.ilr & 2) b = -b;
    const sep = c[2];
    if (sep < 0.5) { const h = 0.5 - sep; a = a - h * b; b = b - h * a; }
    else { const m = 0.5 * (a + b), sd = (a - b) * (1 - sep); a = m + sd; b = m - sd; }
    const pan = c[1]; a *= Math.min(2 - 2 * pan, 1); b *= Math.min(2 * pan, 1);
    if (this.mode !== 2) { const m = 0.5 * (a + b), sd = 0.5 * (a - b); a = m; b = sd; }
    if (this.ims & 1) a = -a; if (this.ims & 2) b = -b;
    const ms = (2 * c[3] - 1) ** 5, m1 = this.sr * 0.1;
    const mid = this.wr(this.d[2], a, clamp(m1 * ms, 0, m1)), side = this.wr(this.d[3], b, clamp(-m1 * ms, 0, m1));
    if (this.mode === 1) { this.a = mid; this.b = side; } else { this.a = mid + side; this.b = mid - side; }
  }
}

class Spreader extends Fx {
  constructor(sr) { super(sr); this.d = new Delay(sr * 0.03); this.lp = [new Biquad(), new Biquad()]; }
  set(p) { this.width = 2 * p[1]; this.cut = p[2]; this.mono = p[3]; this.sep = 2 * p[4] - 1; const f = 20 + 1000 * Math.max(p[2], p[3]) ** 2; this.lp.forEach((b) => b.filter('lp', f, 0.707, this.sr)); this.low = Math.max(p[2], p[3]) > 0.001; }
  tick(l, r) {
    let ll = 0, lr = 0;
    if (this.low) { ll = this.lp[0].run(l); lr = this.lp[1].run(r); l -= ll; r -= lr; }
    const mid = 0.5 * (l + r); let side = 0.5 * (l - r);
    this.d.push(mid);
    side = side * (1 + this.sep) + this.d.read(this.sr * 0.012) * this.width * 0.5;
    const lm = this.mono > 0.001 ? 0.5 * (ll + lr) : 0;
    this.a = mid + side + (this.mono > 0.001 ? lm : ll); this.b = mid - side + (this.mono > 0.001 ? lm : lr);
  }
}

class Comb extends Fx {
  constructor(sr) { super(sr); this.L = new VDelay(sr); this.R = new VDelay(sr); this.lp = [0, 0]; }
  set(p) {
    let f = 1 + 2499 * p[2] ** 4;
    if (p[7] > 0 || p[1] >= 0.5) f = 440 * Math.pow(2, (12 + 12 * Math.round(p[10] * 8) + Math.round(p[11] * 11) - 69) / 12);
    f = clamp(f * Math.pow(2, Math.round(p[5] * 4) - 2), 20, this.sr / 4);
    this.L.to(this.sr / f); this.R.to((this.sr / f) * (1 + (p[9] - 0.5) * 0.1));
    this.fb = p[3] * 0.97; this.mix = p[4]; const pol = Math.trunc(p[8] * 3); this.sl = pol & 1 ? -1 : 1; this.sr2 = pol & 2 ? -1 : 1; this.damp = 1 - p[6] * 0.7;
  }
  tick(l, r) {
    const a = this.L.d.read(this.L.cur), b = this.R.d.read(this.R.cur);
    this.L.cur += 0.001 * (this.L.target - this.L.cur); this.R.cur += 0.001 * (this.R.target - this.R.cur);
    this.lp[0] += this.damp * (a - this.lp[0]); this.lp[1] += this.damp * (b - this.lp[1]);
    this.L.d.push(l + this.fb * this.sl * this.lp[0]); this.R.d.push(r + this.fb * this.sr2 * this.lp[1]);
    this.a = l + (a - l) * this.mix; this.b = r + (b - r) * this.mix;
  }
}

class Waveshaper extends Fx {
  constructor(sr) { super(sr); this.f = []; for (let i = 0; i < 12; i++) this.f.push(new Biquad()); }
  set(p) {
    this.shape = Math.round(p[1] * 6); this.auto = p[2] >= 0.5; this.x = p[3]; this.y = p[4];
    this.drive = 1 + 40 * p[5] * p[5]; this.post = db(-18 + 36 * p[6]); this.spread = p[7]; this.mix = p[8];
    const hz = (v) => 20 * Math.pow(1000, v);
    for (let c = 0; c < 2; c++) {
      const f = this.f.slice(c * 6, c * 6 + 6);
      f[0].filter('hp', Math.max(10, hz(p[10])), 0.707, this.sr);
      f[1].filter('lp', Math.min(this.sr * 0.45, hz(p[9])), 0.707, this.sr);
      f[2].eq('low', 200, 1, -18 + 36 * p[11], this.sr);
      f[3].eq('peak', 500 * Math.pow(4, p[12]), 1, -18 + 36 * p[13], this.sr);
      f[4].eq('high', 4000, 1, -18 + 36 * p[14], this.sr);
    }
  }
  curve(v) {
    const k = 0.5 + this.x * 2;
    switch (this.shape) {
      case 1: return Math.tanh(v * k + this.y * 0.3) - Math.tanh(this.y * 0.3);
      case 2: return clamp(v * k * 3, -1, 1);
      case 3: return Math.sin(v * k * Math.PI * 0.5);
      case 4: return clamp(v * k + 0.3 * this.y * Math.sin(v * 30), -1, 1);
      case 5: return Math.tanh(Math.abs(v) * k * 2) * (1 - this.y) + Math.tanh(v * k) * this.y;
      case 6: return Math.sin(v * k * 4) * (0.3 + 0.7 * this.y) + Math.tanh(v) * 0.5;
      default: return Math.tanh(v * k);
    }
  }
  chan(c, x) {
    const f = this.f, o = c * 6;
    let v = this.curve(f[o].run(x) * this.drive);
    if (this.auto) v /= Math.sqrt(this.drive);
    for (let i = 1; i < 5; i++) v = f[o + i].run(v);
    return x + (v * this.post - x) * this.mix;
  }
  tick(l, r) { this.a = this.chan(0, l); this.b = this.chan(1, r); }
}

class TapeStop extends Fx {
  constructor(sr) { super(sr); this.L = new Delay(sr * 4); this.R = new Delay(sr * 4); this.rate = 1; this.lag = 1; this.playing = true; }
  set(p) { this.stopT = 0.05 + 4 * p[1] ** 2; this.startT = 0.05 + 4 * p[2] ** 2; this.playing = p[5] >= 0.5; }
  tick(l, r) {
    this.L.push(l); this.R.push(r);
    this.rate = this.playing ? Math.min(1, this.rate + 1 / (this.sr * this.startT)) : Math.max(0, this.rate - 1 / (this.sr * this.stopT));
    if (this.playing && this.rate >= 1) { this.lag += (1 - this.lag) * 0.001; if (this.lag < 1.5) { this.a = l; this.b = r; return; } }
    else this.lag = Math.min(this.lag + 1 - this.rate, this.L.n - 3);
    const g = Math.min(1, this.rate * 8);
    this.a = this.L.read(this.lag) * g; this.b = this.R.read(this.lag) * g;
  }
}

class WowFlutter extends Fx {
  constructor(sr) { super(sr); this.L = new Delay(sr * 0.15); this.R = new Delay(sr * 0.15); this.p1 = 0; this.p2 = 0; this.rnd = 0; this.rt = 0; this.cnt = 0; this.wd = 0; this.fd = 0; }
  set(p) { this.wr = 0.1 + 4.9 * p[1]; this.wdt = Math.expm1(5 * p[3]) * 0.006783655 * 0.1; this.fr = 5 + 15 * p[4]; this.fdt = p[6]; this.rr = 0.1 + 9.9 * (p[8] || 0); this.ra = p[10] || 0; }
  tick(l, r) {
    if (--this.cnt <= 0) { this.cnt = (this.sr / this.rr) | 0; this.rt = Math.random() * 2 - 1; }
    this.rnd += (this.rt - this.rnd) * 0.0003;
    this.wd += (this.wdt - this.wd) * 0.0001; this.fd += (this.fdt - this.fd) * 0.001;
    this.p1 = fract(this.p1 + (this.wr * (1 + this.rnd * this.ra)) / this.sr); this.p2 = fract(this.p2 + this.fr / this.sr);
    const d = 2 + this.wd * this.sr * 0.5 * (1 + Math.sin(this.p1 * TAU)) + this.fd * 0.0015 * this.sr * (1 + Math.sin(this.p2 * TAU));
    this.L.push(l); this.R.push(r);
    this.a = this.L.read(d); this.b = this.R.read(d);
  }
}

/* Trance Delay: tempo-synced stereo / ping-pong / mirror delay */
class TranceDelay extends Fx {
  constructor(sr) { super(sr); this.L = new Delay(sr * 2); this.R = new Delay(sr * 2); this.d = sr / 2; this.f = [0, 0]; }
  set(p) { this.beats = [0.25, 0.375, 0.5, 0.75, 1][Math.min(Math.trunc(p[1] * 4), 4)]; this.fb = Math.min(p[2], 0.97); this.mix = p[3]; this.filt = p[4]; this.mode = Math.trunc(p[5] * 2 + 0.5); }
  prepare(c) { this.d = clamp((this.beats * 60 * this.sr) / c.bpm, 2, this.sr * 2 - 4); }
  tick(l, r) {
    let a = this.L.read(this.d), b = this.R.read(this.d);
    const k = this.filt <= 0.5 ? 0.05 + 1.9 * this.filt : 1;
    this.f[0] += k * (a - this.f[0]); this.f[1] += k * (b - this.f[1]);
    let fa = this.f[0], fb = this.f[1];
    if (this.filt > 0.5) { const h = (this.filt - 0.5) * 1.8; fa = a - (this.f[0] * h); fb = b - (this.f[1] * h); }
    if (this.mode === 1) { this.L.push((l + r) * 0.5 + this.fb * fb); this.R.push(this.fb * fa); }
    else if (this.mode === 2) { this.L.push(l + this.fb * fb); this.R.push(r + this.fb * fa); }
    else { this.L.push(l + this.fb * fa); this.R.push(r + this.fb * fb); }
    this.a = l + a * this.mix * this.fb; this.b = r + b * this.mix * this.fb;
  }
}

/* Reverb (12), Reverb v2 (32), Reverb 2 (35) */
class Reverb extends Fx {
  constructor(sr, id) {
    super(sr); this.id = id;
    const m = (n, s) => Array.from({ length: n }, () => new Delay(s * sr));
    this.pre = m(2, 1.1); this.dif = m(4, 0.02); this.early = m(2, 0.1); this.late = m(4, 0.2);
    this.lo = [0, 0]; this.hi = [0, 0]; this.damp = [0, 0, 0, 0]; this.bass = [0, 0, 0, 0]; this.ph = 0; this.pf = 0; this.bpm = 120;
  }
  set(p) {
    this.p = p; const sr = this.sr, id = this.id;
    const pole = (f) => (f <= 0 ? 0 : f >= sr * 0.49 ? 1 : 1 - Math.exp((-TAU * f) / sr));
    let low, high, damp, room, decay, diff, rate, depth, pan;
    if (id === 35) {
      low = p[2] <= 0 ? 0 : 19 + 2981 * p[2]; high = p[1] >= 1 ? 20000 : 510 + 21580 * p[1]; damp = p[6] >= 1 ? 20000 : 510 + 21580 * p[6];
      room = p[3]; decay = 0.1 + 19.9 * p[4]; diff = p[5]; rate = p[16]; depth = p[13]; pan = p[18];
    } else {
      let lo, hc;
      if (id === 12) { room = p[5]; diff = p[6]; lo = p[8]; hc = p[9]; rate = p[19]; depth = p[20]; pan = 0.5; }
      else { room = p[7]; diff = p[8]; lo = p[10]; hc = p[11]; rate = p[12]; depth = p[13]; pan = p[4]; }
      low = lo * 3000; high = 500 + hc * 19500; damp = 500 + (1 - p[2]) * 19500; decay = 0.15 + 9.85 * p[1] * p[1];
    }
    this.lc = pole(low); this.hc = pole(high); this.dc = pole(damp);
    this.xo = pole(id === 35 ? 25 + 1975 * p[17] : id === 12 ? 25 + 1975 * p[18] : 500);
    this.scale = 0.4 + 1.4 * room; this.diff = 0.15 + 0.55 * diff; this.mr = 0.05 + 2 * rate; this.md = 12 * depth; this.pan = pan;
    if (id === 35) { this.dry = 1.25 * p[7]; this.el = 1.25 * p[8]; this.wet = 1.25 * p[9]; }
    else if (id === 12) { this.dry = 1 - p[3] + p[12]; this.el = p[3] * p[11]; this.wet = p[3]; }
    else { this.dry = (1 - p[3]) * p[15]; this.el = p[3] * p[5] * p[14]; this.wet = p[3] * p[14]; }
    const bm = id === 35 ? 0.2 + 2.8 * p[14] : id === 12 ? 1 + 2 * p[17] : 1;
    this.len = [0.0297, 0.0371, 0.0411, 0.0437];
    this.gain = this.len.map((n) => Math.pow(10, (-3 * n * this.scale) / decay));
    this.bgain = this.gain.map((g) => Math.pow(g, 1 / bm));
    this.predelay();
  }
  predelay() {
    const p = this.p;
    const d = this.id === 35 ? (p[12] > 0.5 ? (p[11] * 60) / this.bpm : p[11]) : this.id === 12 ? p[4] * 0.25 : p[6] * 0.25;
    this.pf = Math.min(d * this.sr, this.pre[0].n - 3);
  }
  prepare(c) { if (c.bpm !== this.bpm) { this.bpm = c.bpm; this.predelay(); } }
  tick(l, r) {
    const p = this.p, sr = this.sr;
    const inR = this.id === 35 && p[10] > 0.5 ? -r : r;
    let f0 = l, f1 = inR;
    if (this.pf >= 1) { f0 = this.pre[0].read(this.pf); f1 = this.pre[1].read(this.pf); }
    this.pre[0].push(l); this.pre[1].push(inR);
    this.lo[0] = flush(this.lo[0] + this.lc * (f0 - this.lo[0])); this.hi[0] = flush(this.hi[0] + this.hc * (f0 - this.lo[0] - this.hi[0])); f0 = this.hi[0];
    this.lo[1] = flush(this.lo[1] + this.lc * (f1 - this.lo[1])); this.hi[1] = flush(this.hi[1] + this.hc * (f1 - this.lo[1] - this.hi[1])); f1 = this.hi[1];
    if (this.id === 12) { f0 *= p[10]; f1 *= p[10]; }
    const g = this.diff;
    const ap = (d, x, n) => { const y = d.read(n) - g * x; d.push(x + g * y); return y; };
    f0 = ap(this.dif[1], ap(this.dif[0], f0, 0.0047 * sr), 0.0079 * sr);
    f1 = ap(this.dif[3], ap(this.dif[2], f1, 0.0059 * sr), 0.0113 * sr);
    const e0 = this.early[0], e1 = this.early[1];
    const el = 0.7 * e0.read(0.0083 * sr) + 0.3 * e1.read(0.0221 * sr), er = 0.7 * e1.read(0.0117 * sr) + 0.3 * e0.read(0.0193 * sr);
    e0.push(f0); e1.push(f1);
    const t = this.t || (this.t = [0, 0, 0, 0]), fb = this.fbk || (this.fbk = [0, 0, 0, 0]);
    let sum = 0;
    for (let i = 0; i < 4; i++) {
      const mv = this.md ? this.md * Math.sin(TAU * (this.ph + i * 0.25)) : 0;
      t[i] = this.late[i].read(this.len[i] * this.scale * sr + mv);
      this.damp[i] = flush(this.damp[i] + this.dc * (t[i] - this.damp[i]));
      this.bass[i] = flush(this.bass[i] + this.xo * (this.damp[i] - this.bass[i]));
      fb[i] = this.gain[i] * (this.damp[i] - this.bass[i]) + this.bgain[i] * this.bass[i];
      sum += fb[i];
    }
    sum *= 0.5;
    for (let i = 0; i < 4; i++) this.late[i].push(0.25 * (i % 2 === 0 ? f0 : f1) + fb[i] - sum);
    this.ph = fract(this.ph + this.mr / sr);
    let wl = this.el * el + this.wet * (t[0] - t[1] + t[2] - t[3]), wr = this.el * er + this.wet * (t[0] + t[1] - t[2] - t[3]);
    if (this.id === 35) {
      const s = p[15];
      if (s <= 0.5) { const m = 0.5 * (wl + wr), sd = (1 - s) * (wl - wr); wl = m + sd; wr = m - sd; }
      else { const sd = 0.5 - s; wl -= sd * wr; wr = wl * sd - wr; }
    } else {
      const w = this.id === 12 ? p[7] : p[9], m = 0.5 * (wl + wr), sd = w * 0.5 * (wl - wr); wl = m + sd; wr = m - sd;
    }
    this.a = this.dry * l + wl * Math.min(2 - 2 * this.pan, 1); this.b = this.dry * r + wr * Math.min(2 * this.pan, 1);
  }
}

/* 3-band compressor */
class Multiband extends Fx {
  constructor(sr) { super(sr); this.f = []; for (let i = 0; i < 8; i++) this.f.push(new Biquad()); this.env = [0, 0, 0]; }
  set(p) {
    const lf = 20 * Math.pow(1000, p[2]), hf = 20 * Math.pow(1000, p[3]), f = this.f;
    for (let c = 0; c < 2; c++) { f[c * 4].filter('lp', lf, 0.707, this.sr); f[c * 4 + 1].filter('hp', lf, 0.707, this.sr); f[c * 4 + 2].filter('lp', Math.max(hf, lf * 1.1), 0.707, this.sr); f[c * 4 + 3].filter('hp', Math.max(hf, lf * 1.1), 0.707, this.sr); }
    this.gain = db(-24 + 48 * p[1]); this.dry = p[5] ** 2;
    this.bands = [6, 13, 20].map((o, i) => ({
      in: db(-24 + 48 * p[o]), th: -48 + 48 * p[o + 1], ratio: 1 + 30 * p[o + 2],
      at: Math.exp(-1 / (this.sr * Math.max(0.0001, 0.05 * p[o + 3] ** 2))), rl: Math.exp(-1 / (this.sr * (0.01 + 0.99 * p[o + 4]))),
      out: db(-24 + 48 * p[o + 5]), state: Math.trunc(p[o + 6] * 2), width: 2 * p[27 + i],
    }));
  }
  tick(l, r) {
    const f = this.f;
    const lo0 = f[0].run(l), rest0 = f[1].run(l), lo1 = f[4].run(r), rest1 = f[5].run(r);
    const bl = [lo0, f[2].run(rest0), f[3].run(rest0)], br = [lo1, f[6].run(rest1), f[7].run(rest1)];
    let ol = 0, or = 0;
    for (let i = 0; i < 3; i++) {
      const b = this.bands[i];
      if (b.state === 2) continue;
      let x = bl[i], y = br[i];
      if (b.state === 0) {
        x *= b.in; y *= b.in;
        const d = Math.max(Math.abs(x), Math.abs(y)), k = d > this.env[i] ? b.at : b.rl;
        this.env[i] = flush(d + (this.env[i] - d) * k);
        const lv = this.env[i] > 1e-6 ? 20 * Math.log10(this.env[i]) : -120;
        const g = lv > b.th ? db((b.th - lv) * (1 - 1 / b.ratio)) : 1;
        x *= g * b.out; y *= g * b.out;
        const m = 0.5 * (x + y), s = 0.5 * (x - y) * b.width; x = m + s; y = m - s;
      }
      ol += x; or += y;
    }
    this.a = ol * this.gain + l * this.dry; this.b = or * this.gain + r * this.dry;
  }
}

/* MultiFX: one of 8 small effects with X/Y */
class MultiFx extends Fx {
  constructor(sr) { super(sr); this.kind = -1; this.ph = 0; this.lf = [new Biquad(), new Biquad()]; this.cnt = 0; }
  set(p) {
    const k = Math.trunc(p[1] * 7);
    if (k !== this.kind) { this.kind = k; this.sub = k === 0 ? new TapeDelay(this.sr) : k === 1 ? new Reverb(this.sr, 32) : k === 4 ? new Flanger(this.sr) : k === 5 ? new Phaser(this.sr) : null; }
    this.x = p[2]; this.y = p[3]; this.rate = [0.5, 1, 1.5, 2, 3, 4, 8, 16, 32, 64][Math.trunc(p[4] * 9)] / 4; this.amt = p[5]; this.shape = Math.trunc(p[6] * 2);
    this.apply(this.x);
  }
  apply(x) {
    const y = this.y, k = this.kind;
    if (k === 0) this.sub.set([1, x, y * 0.9, 0.5, 0.7]);
    else if (k === 1) this.sub.set([1, x, 0.5, y, 0.5, 0.25, 0, 0.8, 1, 1, 0, 1, 0.5, 0, 1, 1]);
    else if (k === 4) this.sub.set([1, 0.4, 0, x, 0, 1, 0.5, y, 0, 0.5, 1, 0]);
    else if (k === 5) this.sub.set([1, 0.3, 0.8, y, x, 1, 0, 0.3, 0, 0.5]);
    else if (k === 2 || k === 3 || k === 7) {
      const f = k === 7 ? 250 * Math.pow(10, x) : 40 * Math.pow(400, x);
      this.lf.forEach((b) => b.filter(k === 2 ? 'lp' : k === 3 ? 'hp' : 'bp', f, 0.8 + y * 6, this.sr));
    }
  }
  prepare(c) {
    if (this.amt > 0) {
      const ph = fract(Math.max(c.beat, 0) / this.rate);
      this.apply(clamp(this.x + lfoWave(this.shape, ph) * this.amt * 0.5, 0, 1));
    }
    if (this.sub) this.sub.prepare(c);
  }
  tick(l, r) {
    if (this.sub) { this.sub.tick(l, r); this.a = this.sub.a; this.b = this.sub.b; return; }
    if (this.kind === 6) { const pan = this.x; this.a = l * Math.min(1, 2 - 2 * pan); this.b = r * Math.min(1, 2 * pan); return; }
    this.a = this.lf[0].run(l); this.b = this.lf[1].run(r);
    if (this.kind === 7) { this.a *= 3; this.b *= 3; }
  }
}
