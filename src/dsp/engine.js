/* Studio engine: one code path for live playback, monitoring, recording and offline WAV export. */
const FACTORY = {
  3: (s) => new Eq(s, 'param'), 4: (s) => new MultiFx(s), 5: (s) => new LegacyLimiter(s), 6: (s) => new Distortion(s),
  7: (s) => new Eq(s, 'graphic'), 8: (s) => new Compressor(s), 9: (s) => new Filter(s), 10: (s) => new Autoduck(s, false),
  11: (s) => new Chorus(s), 12: (s) => new Reverb(s, 12), 13: (s) => new Flanger(s), 14: (s) => new Phaser(s),
  15: (s) => new Stereoizer(s), 16: (s) => new TranceDelay(s), 18: (s) => new TapeDelay(s), 20: (s) => new Leveller(s),
  25: (s) => new Pitcher(s), 27: (s) => new Gate(s), 28: (s) => new Limiter(s), 29: (s) => new Autoduck(s, true),
  30: (s) => new Eq(s, 'tuned'), 32: (s) => new Reverb(s, 32), 34: (s) => new Spacer(s), 35: (s) => new Reverb(s, 35),
  36: (s) => new Multiband(s), 40: (s) => new Comb(s), 41: (s) => new Waveshaper(s), 42: (s) => new TapeStop(s),
  43: (s) => new WowFlutter(s), 44: (s) => new Spreader(s), 45: (s) => new Pitcher2(s), 46: (s) => new Tremolo(s),
};

class Unit {
  constructor(m, sr) {
    this.type = m.type;
    this.fx = FACTORY[m.type] ? FACTORY[m.type](sr) : null;
    this.g = null;
    this.key = '';
  }
  update(m) {
    this.on = m.params[0] >= 0.5;
    this.tg = db(-20 + 40 * m.common[0]); this.tm = m.common[1]; this.tp = m.common[2];
    if (this.g === null) { this.g = this.tg; this.m = this.tm; this.p = this.tp; }
    const key = m.params.join() + (m.notes ? m.notes.join() : '');
    if (this.fx && key !== this.key) { this.key = key; this.fx.set(m.params, m); }
  }
  get active() { return this.fx && this.on && this.tm !== 0; }
  process(L, R, ctx) {
    if (!this.active) return;
    const fx = this.fx;
    fx.prepare(ctx);
    for (let i = 0; i < L.length; i++) {
      const l = L[i], r = R[i];
      fx.tick(l, r);
      this.g += (this.tg - this.g) * 0.01; this.m += (this.tm - this.m) * 0.002; this.p += (this.tp - this.p) * 0.002;
      let wl = fx.a * this.g, wr = fx.b * this.g;
      if (!(wl > -64 && wl < 64)) wl = 0;
      if (!(wr > -64 && wr < 64)) wr = 0;
      if (this.m > 0.999 && Math.abs(this.p - 0.5) < 0.001) { L[i] = wl; R[i] = wr; }
      else {
        L[i] = l + (wl - l) * this.m * Math.min(2 - 2 * this.p, 1);
        R[i] = r + (wr - r) * this.m * Math.min(2 * this.p, 1);
      }
    }
  }
}

class Chain {
  constructor() { this.units = new Map(); this.list = []; }
  update(rack, sr) {
    const next = new Map();
    this.list = rack.map((m) => {
      let u = this.units.get(m.uid);
      if (!u || u.type !== m.type) u = new Unit(m, sr);
      u.update(m); next.set(m.uid, u);
      return u;
    });
    this.units = next;
  }
  get latency() { return this.list.reduce((n, u) => n + (u.active ? u.fx.latency : 0), 0); }
  process(L, R, ctx) { for (const u of this.list) u.process(L, R, ctx); }
}

const volGain = (v) => (v <= 0 ? 0 : db(66 * Math.pow(v, 0.6) - 60));

class StudioProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.samples = new Map(); this.tracks = []; this.chains = new Map(); this.master = new Chain();
    this.clips = []; this.bpm = 120; this.loop = null; this.metro = false; this.masterVol = 0.8531;
    this.pos = 0; this.playing = false; this.rec = null; this.count = 0;
    this.mic = { on: false, gain: 1, channel: 'auto' };
    this.mL = new Float32Array(128); this.mR = new Float32Array(128); this.micBuf = new Float32Array(128);
    this.click = 0; this.clickPh = 0; this.clickF = 1000; this.since = 0; this.inPeak = 0; this.peaks = {};
    this.offline = false;
    const o = options.processorOptions;
    if (o && o.project) {
      this.offline = true;
      for (const s of o.samples) this.samples.set(s.id, s);
      this.setProject(o.project);
      this.pos = -o.pad; this.playing = true;
    }
    this.port.onmessage = (e) => this.message(e.data);
  }
  message(d) {
    if (d.type === 'project') this.setProject(d.project);
    else if (d.type === 'sample') this.samples.set(d.id, d);
    else if (d.type === 'play') { this.pos = Math.round(d.pos * sampleRate); this.playing = true; this.count = 0; }
    else if (d.type === 'stop') { this.playing = false; this.count = 0; this.finishRecording(); this.report(); }
    else if (d.type === 'seek') { this.pos = Math.round(d.pos * sampleRate); this.report(); }
    else if (d.type === 'mic') this.mic = d.mic;
    else if (d.type === 'record') {
      this.pos = Math.round(d.pos * sampleRate);
      this.rec = { started: false, buf: new Float32Array(4096), n: 0 };
      this.count = d.countIn ? Math.round((4 * 60 / this.bpm) * sampleRate) : 0;
      this.countTotal = this.count;
      this.playing = true;
    }
  }
  setProject(p) {
    const sr = sampleRate;
    this.bpm = p.bpm; this.metro = p.metronome; this.masterVol = p.master.volume;
    this.loop = p.loop.on && p.loop.end - p.loop.start > 0.05 ? { s: Math.round(p.loop.start * sr), e: Math.round(p.loop.end * sr) } : null;
    this.master.update(p.master.rack, sr);
    const solo = p.tracks.some((t) => t.solo);
    const chains = new Map();
    this.tracks = p.tracks.map((t) => {
      const chain = this.chains.get(t.id) || new Chain();
      chain.update(t.rack, sr); chains.set(t.id, chain);
      const audible = !t.mute && (!solo || t.solo);
      const g = audible ? volGain(t.volume) : 0;
      const old = this.tracks.find((x) => x.id === t.id);
      const gl = g * Math.min(1, 2 - 2 * t.pan), gr = g * Math.min(1, 2 * t.pan);
      return {
        id: t.id, chain, monitor: t.monitor, gl, gr, cl: old ? old.cl : gl, cr: old ? old.cr : gr,
        L: old ? old.L : new Float32Array(128), R: old ? old.R : new Float32Array(128), idle: old ? old.idle : 0,
      };
    });
    this.chains = chains;
    this.clips = p.clips.map((c) => ({
      track: c.trackId, sample: c.sampleId, start: Math.round(c.start * sr), off: Math.round(c.offset * sr),
      len: Math.round(c.length * sr), gain: c.gain, fi: Math.max(96, Math.round(c.fadeIn * sr)), fo: Math.max(96, Math.round(c.fadeOut * sr)),
    }));
  }
  renderClips(t, n, lat) {
    const lp = this.rec ? null : this.loop;
    for (const c of this.clips) {
      if (c.track !== t.id) continue;
      const s = this.samples.get(c.sample);
      if (!s) continue;
      for (let i = 0; i < n; i++) {
        let tp = this.pos + i;
        if (lp && this.pos < lp.e && tp + lat >= lp.e) tp -= lp.e - lp.s;
        const k = tp + lat - c.start;
        if (k < 0 || k >= c.len) continue;
        const j = c.off + k;
        if (j < 0 || j >= s.l.length) continue;
        let g = c.gain;
        if (k < c.fi) g *= k / c.fi;
        if (c.len - k < c.fo) g *= (c.len - k) / c.fo;
        t.L[i] += s.l[j] * g; t.R[i] += s.r[j] * g;
      }
    }
  }
  finishRecording() {
    const r = this.rec;
    if (!r) return;
    if (r.n) this.port.postMessage({ type: 'rec', data: r.buf.slice(0, r.n) });
    this.port.postMessage({ type: 'recEnd' });
    this.rec = null;
  }
  report() {
    const beatsIn = this.count > 0 ? this.count : 0;
    this.port.postMessage({
      type: 'tick', pos: this.pos / sampleRate, playing: this.playing, recording: !!this.rec,
      count: beatsIn / sampleRate, input: this.inPeak, peaks: this.peaks,
    });
    this.inPeak = 0; this.peaks = {};
  }
  metronomeAt(position) {
    const beat = (60 / this.bpm) * sampleRate;
    const i = Math.floor(position / beat);
    if (position - i * beat < 1 && position >= 0) { this.click = 1; this.clickPh = 0; this.clickF = i % 4 === 0 ? 1760 : 1175; }
  }
  process(inputs, outputs) {
    const out = outputs[0], n = out[0].length;
    const input = inputs[0];
    const mic = this.micBuf;
    mic.fill(0);
    if (this.mic.on && input && input.length) {
      const a = input[0], b = input[1];
      let mode = this.mic.channel;
      if (!b) mode = '1';
      else if (mode === 'auto') {
        let ea = 0, eb = 0;
        for (let i = 0; i < n; i++) { ea += a[i] * a[i]; eb += b[i] * b[i]; }
        mode = eb < ea * 0.05 ? '1' : ea < eb * 0.05 ? '2' : 'mix';
      }
      for (let i = 0; i < n; i++) {
        mic[i] = (mode === '1' ? a[i] : mode === '2' ? b[i] : 0.5 * (a[i] + b[i])) * this.mic.gain;
        const v = Math.abs(mic[i]); if (v > this.inPeak) this.inPeak = v;
      }
    }
    const counting = this.count > 0;
    const running = this.playing && !counting;
    const ctx = { bpm: this.bpm, beat: running ? (this.pos / sampleRate) * (this.bpm / 60) : -1 };
    const mL = this.mL, mR = this.mR;
    mL.fill(0); mR.fill(0);

    for (const t of this.tracks) {
      const L = t.L, R = t.R;
      L.fill(0); R.fill(0);
      const lat = t.chain.latency;
      if (running) this.renderClips(t, n, lat);
      const monitoring = t.monitor && this.mic.on;
      if (monitoring) for (let i = 0; i < n; i++) { L[i] += mic[i]; R[i] += mic[i]; }
      let fed = false;
      for (let i = 0; i < n; i++) if (L[i] !== 0 || R[i] !== 0) { fed = true; break; }
      t.idle = fed ? 0 : t.idle + n;
      if (t.idle > sampleRate * 12) continue;
      t.chain.process(L, R, ctx);
      let peak = 0;
      for (let i = 0; i < n; i++) {
        t.cl += (t.gl - t.cl) * 0.005; t.cr += (t.gr - t.cr) * 0.005;
        const l = L[i] * t.cl, r = R[i] * t.cr;
        mL[i] += l; mR[i] += r;
        const v = Math.max(Math.abs(l), Math.abs(r)); if (v > peak) peak = v;
      }
      if (peak > (this.peaks[t.id] || 0)) this.peaks[t.id] = peak;
    }

    this.master.process(mL, mR, ctx);
    const mg = volGain(this.masterVol);
    let peak = 0;
    const oL = out[0], oR = out[1] || out[0];
    for (let i = 0; i < n; i++) {
      let l = mL[i] * mg, r = mR[i] * mg;
      const v = Math.max(Math.abs(l), Math.abs(r)); if (v > peak) peak = v;
      if (!this.offline) {
        if (counting) this.metronomeAt(this.countTotal - this.count + i);
        else if (running && this.metro) this.metronomeAt(this.pos + i);
        if (this.click > 0.001) {
          const c = Math.sin(this.clickPh) * this.click * 0.3;
          this.clickPh += (TAU * this.clickF) / sampleRate; this.click *= 0.996;
          l += c; r += c;
        }
      }
      oL[i] = l; oR[i] = r;
    }
    if (peak > (this.peaks.master || 0)) this.peaks.master = peak;

    if (counting) this.count = Math.max(0, this.count - n);
    else if (this.playing) {
      if (this.rec) {
        const r = this.rec;
        if (!r.started) { r.started = true; this.port.postMessage({ type: 'recStart', pos: this.pos / sampleRate }); }
        r.buf.set(mic.subarray(0, n), r.n); r.n += n;
        if (r.n + 128 > r.buf.length) { this.port.postMessage({ type: 'rec', data: r.buf.slice(0, r.n) }); r.n = 0; }
      }
      this.pos += n;
      const lp = this.loop;
      if (lp && !this.rec && this.pos >= lp.e && this.pos - n < lp.e) this.pos = lp.s + (this.pos - lp.e);
    }
    if (!this.offline && (this.since += n) >= sampleRate / 30) { this.since = 0; this.report(); }
    return true;
  }
}
registerProcessor('studio', StudioProcessor);
