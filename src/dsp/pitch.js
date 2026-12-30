/* Pitcher (autotune) and Pitcher 2, ported from Honeydew (GPL-3.0). */

class Tracker {
  constructor(sr, lowest) {
    this.dec = Math.max(1, Math.floor(sr / 12000)); this.rate = sr / this.dec;
    this.N = 2048; this.ring = new Float32Array(this.N * 2); this.i = 0; this.count = 0; this.dc = 0;
    this.scores = new Float32Array(Math.ceil(this.rate / lowest) + 2);
  }
  push(x) {
    if (++this.dc === this.dec) {
      this.dc = 0; this.ring[this.i] = x; this.ring[this.i + this.N] = x;
      this.i = (this.i + 1) % this.N; if (this.count < this.N) this.count++;
    }
  }
  /* returns Hz, 0 = unvoiced, -1 = no decision */
  search(highest, lowest, threshold) {
    const minL = Math.max(2, Math.floor(this.rate / highest));
    const maxL = Math.min(Math.ceil(this.rate / lowest), this.scores.length - 2);
    const win = maxL * 2;
    if (this.count < win + maxL) return -1;
    const r = this.ring, base = this.i + this.N - win - maxL, a = base + maxL, sc = this.scores;
    let ea = 0, eb = 0;
    for (let k = 0; k < win; k++) { ea += r[a + k] * r[a + k]; const v = r[a - minL + k]; eb += v * v; }
    let best = 0, bs = threshold;
    sc.fill(0);
    for (let lag = minL; lag <= maxL; lag++) {
      const s = a - lag;
      if (lag > minL) eb += r[s] * r[s] - r[s + win] * r[s + win];
      if (ea < 0.001 || eb < 0.001) continue;
      let dot = 0;
      for (let k = 0; k < win; k++) dot += r[a + k] * r[s + k];
      const score = dot / Math.sqrt(ea * eb);
      sc[lag] = score;
      const pref = score - 0.0005 * lag;
      if (pref > bs) { best = lag; bs = pref; }
    }
    let lag = best;
    if (lag === 0) return 0;
    while (Math.floor(lag / 2) > minL) {
      const h = Math.floor(lag / 2);
      let at = h - 1;
      if (sc[h] > sc[at]) at = h;
      if (sc[h + 1] > sc[at]) at = h + 1;
      if (sc[at] < 0.9 * sc[lag]) break;
      lag = at;
    }
    if (lag === minL || lag === maxL) return -1;
    const p = sc[lag - 1], c = sc[lag], n = sc[lag + 1], den = p - 2 * c + n;
    const off = Math.abs(den) > 1e-6 ? (0.5 * (p - n)) / den : 0;
    return this.rate / (lag + clamp(off, -0.5, 0.5));
  }
}

const back = (w, len, lag) => { let i = (w - lag) % len; return i < 0 ? i + len : i; };

class Grains {
  constructor(len) { this.L = new Float32Array(len); this.R = new Float32Array(len); this.W = new Float32Array(len); this.wl = 0; this.wr = 0; }
  emit(hist, w, now, latency, period, formant) {
    const radius = Math.min(period, latency - period - 1);
    if (radius < 8) return;
    const hl = hist[0].length, start = Math.ceil(period * Math.max(formant, 1));
    let lag = start, peak = -Infinity;
    for (let c = start; c <= start + period; c++) { const v = hist[2][back(w, hl, c)]; if (v > peak) { peak = v; lag = c; } }
    const len = this.W.length;
    let at = (((now + latency - period - radius) % len) + len) % len;
    for (let o = -radius; o <= radius; o++) {
      const s = Math.sin((Math.PI * (o + radius)) / (2 * radius)), weight = s * s;
      const src = lag - o * formant, whole = Math.floor(src), f = src - whole;
      const n = back(w, hl, whole), old = back(w, hl, whole + 1);
      this.L[at] += (hist[0][n] + (hist[0][old] - hist[0][n]) * f) * weight;
      this.R[at] += (hist[1][n] + (hist[1][old] - hist[1][n]) * f) * weight;
      this.W[at] += weight;
      at = at + 1 === len ? 0 : at + 1;
    }
  }
  take(now, fl, fr) {
    const w = this.W[now], fade = Math.max(0, 1 - w / 0.25), d = Math.max(w, 0.25);
    this.wl = this.L[now] / d + fade * fl; this.wr = this.R[now] / d + fade * fr;
    this.L[now] = 0; this.R[now] = 0; this.W[now] = 0;
  }
}

class Pitcher extends Fx {
  constructor(sr) {
    super(sr);
    this.latency = Math.max(4, Math.floor(sr / 55) & ~3);
    const len = this.latency * 3 + 4;
    this.h = [new Float32Array(len), new Float32Array(len), new Float32Array(len)];
    this.w = 0; this.tracker = new Tracker(sr, 55); this.frames = 0; this.freq = 0; this.target = 1; this.ratio = 1;
    this.ph = 0; this.grains = new Grains(len); this.cd = 0; this.stable = 0; this.voiced = false;
    this.notes = new Array(12).fill(true);
  }
  set(p, m) { this.p = p; const notes = m.notes || [1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 0].map(Boolean); if (notes.join() !== this.notes.join()) { this.notes = notes.slice(); this.stable = 0; } }
  targetFor(f) {
    if (!(f > 0)) return 0;
    const p = this.p, base = 440 * Math.pow(2, (2 * p[7] - 1) / 12);
    const midi = 69 + 12 * Math.log2(f / base), c = Math.round(midi);
    const pc = ((c % 12) + 12) % 12;
    let t = midi;
    if (!(p[22] > 0.5 || p[10 + pc] > 0.5)) {
      let bd = 99;
      for (let o = -12; o <= 12; o++) { const n = c + o; if (this.notes[((n % 12) + 12) % 12] && Math.abs(midi - n) < bd) { bd = Math.abs(midi - n); t = n; } }
    }
    const semi = Math.trunc(24 * p[2] - 12), cents = Math.trunc(100 * p[3] - 50) * 0.01;
    return base * Math.pow(2, (t + semi + cents - 69) / 12);
  }
  tick(l, r) {
    const p = this.p, ch = Math.trunc(p[6] * 2);
    const mono = ch === 0 ? l : ch === 1 ? 0.5 * (l + r) : r;
    this.tracker.push(mono);
    if (this.frames % 64 === 0) {
      const hz = this.tracker.search(1500, 55, 0.3);
      if (hz !== -1 || this.tracker.count >= this.tracker.N) {
        if (hz > 0) { this.freq = hz; this.voiced = true; } else this.voiced = false;
      }
      if (this.freq > 0) {
        const t = this.targetFor(this.freq);
        if (p[8] > 0 && this.stable > 0 && Math.abs(12 * Math.log2(t / this.stable)) < p[8] * 0.5) this.target = this.stable / this.freq;
        else { this.stable = t; this.target = t / this.freq; }
      } else this.target = 1;
    }
    const speed = (1 - p[1]) ** 3 * 3 + 0.001;
    this.ratio += Math.min(1, 8.82 / (this.sr * speed)) * (clamp(this.target, 0.5, 2) - this.ratio);
    const win = this.latency;
    this.ph = fract(this.ph + (1 - this.ratio) / win);
    const i = this.w, len = this.h[0].length;
    this.h[0][i] = l; this.h[1][i] = r; this.h[2][i] = mono;
    const formants = p[4] !== 0;
    if (formants && this.voiced) {
      if (--this.cd <= 0) {
        const period = Math.max(8, Math.round(this.sr / this.freq));
        this.grains.emit(this.h, i, i, win, period, Math.pow(2, 2 * p[5] - 1));
        this.cd += clamp(this.sr / (this.freq * this.ratio), 8, win);
      }
    } else this.cd = 0;
    const read = (b, d) => { let pos = i - d; if (pos < 0) pos += len; const a = pos | 0, n = a + 1 >= len ? 0 : a + 1; return b[a] + (b[n] - b[a]) * (pos - a); };
    const dl = read(this.h[0], win), dr = read(this.h[1], win);
    const other = fract(this.ph + 0.5), w1 = 1 - Math.abs(2 * this.ph - 1), w2 = 1 - Math.abs(2 * other - 1);
    const d1 = 0.5 * win + this.ph * win, d2 = 0.5 * win + other * win;
    let wl = w1 * read(this.h[0], d1) + w2 * read(this.h[0], d2), wr = w1 * read(this.h[1], d1) + w2 * read(this.h[1], d2);
    this.grains.take(i, wl, wr);
    if (formants) { wl = this.grains.wl; wr = this.grains.wr; }
    if (p[0] >= 0.5) { this.a = dl + p[9] * (wl - dl); this.b = dr + p[9] * (wr - dr); } else { this.a = dl; this.b = dr; }
    this.w = (this.w + 1) % len; this.frames = (this.frames + 1) % 64;
  }
}

class Pitcher2 extends Fx {
  constructor(sr) {
    super(sr);
    this.window = Math.max(256, Math.floor(sr / 65) * 2);
    this.latency = this.window;
    const hl = Math.max(8192, this.latency * 4 + 4096);
    this.h = [new Float32Array(hl), new Float32Array(hl), new Float32Array(hl)];
    this.grains = new Grains(this.latency * 4 + 4096);
    this.w = 0; this.frames = 0; this.tracker = new Tracker(sr, 65); this.freq = 0; this.stable = 0; this.desired = 1; this.ratio = 1; this.cd = 0; this.vib = 0;
  }
  set(p) { this.p = p; this.coef = Math.min((Math.pow(200, p[13]) - 0.9) / this.sr, 1); }
  tick(l, r) {
    const p = this.p, rc = Math.trunc(2 * p[18]);
    const ref = rc === 0 ? l : rc === 1 ? r : 0.5 * (l + r);
    const i = this.w;
    this.h[0][i] = l; this.h[1][i] = r; this.h[2][i] = ref;
    this.tracker.push(ref);
    if (this.frames % 256 === 0) {
      const hz = this.tracker.search(1000, 65, 0.15 + 0.3 / Math.pow(200, p[23]));
      if (hz > 0) this.freq = hz; else if (hz === 0) { this.freq = 0; this.stable = 0; }
      let target = 0;
      if (this.freq > 0) {
        const midi = 69 + 12 * Math.log2(this.freq / 440), c = Math.round(midi);
        let bd = 99, best = null;
        for (let o = -12; o <= 12; o++) { const n = c + o; if (p[1 + (((n % 12) + 12) % 12)] > 0.5 && Math.abs(midi - n) < bd) { bd = Math.abs(midi - n); best = n; } }
        target = best === null ? this.freq : 440 * Math.pow(2, (best - 69) / 12);
        if (this.stable === 0 || Math.abs(12 * Math.log2(target / this.stable)) > p[19] * 0.5) this.stable = target;
        target = this.stable;
      }
      this.desired = this.freq > 0 && target > 0 ? clamp(Math.pow(target / this.freq, 1 - 0.5 * p[20]), 0.5, 2) : 1;
    }
    this.ratio += this.coef * (this.desired - this.ratio);
    this.vib = fract(this.vib + 5 / this.sr);
    const now = this.frames % this.grains.W.length;
    if (this.freq > 0 && p[0] >= 0.5) {
      if (--this.cd <= 0) {
        const period = clamp(Math.round(this.sr / this.freq), 8, this.window >> 1);
        const formant = p[16] >= 0.5 ? Math.pow(2, 2 * p[17] - 1) : 1;
        this.grains.emit(this.h, i, now, this.latency, period, formant);
        const vibrato = Math.pow(2, (p[24] * 0.3 * Math.sin(TAU * this.vib)) / 12);
        this.cd += clamp(this.sr / (this.freq * this.ratio * vibrato), 8, this.sr / 65);
      }
    } else this.cd = 0;
    const di = back(i, this.h[0].length, this.latency), dl = this.h[0][di], dr = this.h[1][di];
    const mix = p[0] >= 0.5 ? p[22] : 0;
    this.grains.take(now, dl, dr);
    this.a = dl + mix * (this.grains.wl - dl); this.b = dr + mix * (this.grains.wr - dr);
    this.w = (i + 1) % this.h[0].length; this.frames++;
  }
}
