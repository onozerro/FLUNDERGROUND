/* DSP primitives. Ported from Honeydew (GPL-3.0, github.com/daijro/honeydew). Runs inside the AudioWorklet. */
const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const flush = (v) => (v > 1e-18 || v < -1e-18 ? (v === v && v !== Infinity && v !== -Infinity ? v : 0) : 0);
const db = (x) => Math.pow(10, x / 20);
const fract = (x) => x - Math.floor(x);

class Biquad {
  constructor() { this.b0 = 1; this.b1 = 0; this.b2 = 0; this.a1 = 0; this.a2 = 0; this.x1 = 0; this.x2 = 0; this.y1 = 0; this.y2 = 0; }
  run(x) {
    const y = flush(this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2);
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y;
    return y;
  }
  set(b0, b1, b2, a0, a1, a2) { this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0; }
  /* type: 'peak' | 'low' | 'high' (shelves) */
  eq(type, f, bw, gain, sr) {
    if (gain === 0) { this.set(1, 0, 0, 1, 0, 0); return; }
    const A = Math.pow(10, gain * 0.05);
    const w = clamp((f * TAU) / sr, 1e-4, 3);
    const s = Math.sin(w), c = Math.cos(w);
    const al = s * Math.sinh((0.3465736 * bw * w) / s);
    if (type === 'peak') { this.set(1 + al * A, -2 * c, 1 - al * A, 1 + al / A, -2 * c, 1 - al / A); return; }
    const sh = 2 * Math.sqrt(A) * al, p = A + 1, m = A - 1;
    if (type === 'low') this.set(A * (p - m * c + sh), 2 * A * (m - p * c), A * (p - m * c - sh), p + m * c + sh, -2 * (m + p * c), p + m * c - sh);
    else this.set(A * (p + m * c + sh), -2 * A * (m + p * c), A * (p + m * c - sh), p - m * c + sh, 2 * (m - p * c), p - m * c - sh);
  }
  /* type: 'lp' | 'hp' | 'bp' */
  filter(type, f, q, sr) {
    const w = Math.min((f * TAU) / sr, 3), s = Math.sin(w), c = Math.cos(w);
    if (type === 'bp') {
      const al = s / (2 * q), d = 1 + al;
      this.set((0.5 * s) / d, 0, (-0.5 * s) / d, 1, (-2 * c) / d, (1 - al) / d);
      return;
    }
    const high = type === 'hp';
    const b0 = (1 + (high ? c : -c)) / (s / q + 2);
    this.set(b0, high ? -2 * b0 : 2 * b0, b0, 1, (-2 * q * c) / (s + q), (q - s) / (s + q));
  }
}

/* circular delay line with fractional read */
class Delay {
  constructor(size) { this.n = Math.max(4, Math.ceil(size) + 4); this.buf = new Float32Array(this.n); this.w = 0; }
  push(x) { this.buf[this.w] = flush(x); this.w = this.w + 1 === this.n ? 0 : this.w + 1; }
  read(d) {
    d = clamp(d, 1, this.n - 2);
    let p = this.w - d; if (p < 0) p += this.n;
    const i = p | 0, f = p - i, j = i + 1 === this.n ? 0 : i + 1;
    const a = this.buf[i % this.n];
    return a + (this.buf[j] - a) * f;
  }
}

/* Base class: set(params) on change, prepare(ctx) per block, tick(l, r) writes this.a / this.b */
class Fx {
  constructor(sr) { this.sr = sr; this.a = 0; this.b = 0; this.latency = 0; }
  set() {}
  prepare() {}
  tick(l, r) { this.a = l; this.b = r; }
}
