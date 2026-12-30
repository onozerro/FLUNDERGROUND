export type Depth = 16 | 24 | 32;

export function encodeWav(buffer: AudioBuffer, depth: Depth, normalize: boolean): Blob {
  const L = buffer.getChannelData(0);
  const R = buffer.getChannelData(1);
  const n = buffer.length;
  let gain = 1;
  if (normalize) {
    let peak = 0;
    for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
    if (peak > 0) gain = 0.966 / peak; // -0.3 dBFS
  }
  const bytes = depth / 8;
  const size = n * 2 * bytes;
  const view = new DataView(new ArrayBuffer(44 + size));
  const text = (o: number, s: string) => [...s].forEach((c, i) => view.setUint8(o + i, c.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, 36 + size, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, depth === 32 ? 3 : 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, buffer.sampleRate, true);
  view.setUint32(28, buffer.sampleRate * 2 * bytes, true);
  view.setUint16(32, 2 * bytes, true);
  view.setUint16(34, depth, true);
  text(36, "data");
  view.setUint32(40, size, true);
  let o = 44;
  for (let i = 0; i < n; i++) {
    for (const ch of [L, R]) {
      let v = ch[i] * gain;
      if (depth === 32) view.setFloat32(o, v, true);
      else if (depth === 24) {
        const x = Math.round(Math.max(-1, Math.min(1, v)) * 8388607);
        view.setUint8(o, x & 255);
        view.setUint8(o + 1, (x >> 8) & 255);
        view.setUint8(o + 2, (x >> 16) & 255);
      } else {
        v = v * 32767 + Math.random() - Math.random(); // TPDF dither
        view.setInt16(o, Math.max(-32768, Math.min(32767, Math.round(v))), true);
      }
      o += bytes;
    }
  }
  return new Blob([view.buffer], { type: "audio/wav" });
}

export function download(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name.replace(/[\\/:*?"<>|]+/g, "_");
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
