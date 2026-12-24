// Refract tone network in plain JS. Mirrors refract/tone_net.py (ToneNet.forward).
// rgb in [0,1] -> [R,G,B] in [0,1]. Works in the browser and in node.

export function silu(x) { return x / (1 + Math.exp(-x)); }
export function sigmoid(x) { return 1 / (1 + Math.exp(-x)); }

export function encode(r, g, b, bands) {
  const out = [r, g, b];
  const sines = [], cosines = [];
  for (const v of [r, g, b]) {
    for (let k = 0; k < bands; k++) {
      const a = v * Math.PI * 2 ** k;
      sines.push(Math.sin(a));
      cosines.push(Math.cos(a));
    }
  }
  for (let c = 0; c < 3; c++) {
    for (let k = 0; k < bands; k++) out.push(sines[c * bands + k]);
    for (let k = 0; k < bands; k++) out.push(cosines[c * bands + k]);
  }
  return out;
}

export function makeNet(spec) {
  const layers = spec.layers.map((l) => ({
    w: l.w.map((row) => Float64Array.from(row)),
    b: Float64Array.from(l.b),
  }));
  const cache = new Map();
  function forward(r, g, b) {
    const key = ((r * 255 + 0.5) | 0) * 65536 + ((g * 255 + 0.5) | 0) * 256 + ((b * 255 + 0.5) | 0);
    const hit = cache.get(key);
    if (hit) return hit;
    let x = encode(r, g, b, spec.fourier_bands);
    layers.forEach((layer, i) => {
      const last = i === layers.length - 1;
      const y = new Array(layer.b.length);
      for (let o = 0; o < y.length; o++) {
        const w = layer.w[o];
        let s = layer.b[o];
        for (let j = 0; j < x.length; j++) s += w[j] * x[j];
        y[o] = last ? sigmoid(s) : silu(s);
      }
      x = y;
    });
    cache.set(key, x);
    return x;
  }
  return { forward };
}

// Gaussian blur on a Float32Array (h, w, 3) in [0,1]. Matches refract/blur.py, edge replicate.
export function blurRgb(data, w, h, sigma) {
  if (sigma <= 0) return data;
  const radius = Math.max(1, Math.floor(3 * sigma));
  const k = new Float32Array(2 * radius + 1);
  let sum = 0;
  for (let t = -radius; t <= radius; t++) { k[t + radius] = Math.exp(-(t * t) / (2 * sigma * sigma)); sum += k[t + radius]; }
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  const tmp = new Float32Array(data.length);
  const out = new Float32Array(data.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) {
    let s = 0;
    for (let t = -radius; t <= radius; t++) {
      const xx = Math.min(w - 1, Math.max(0, x + t));
      s += k[t + radius] * data[(y * w + xx) * 3 + c];
    }
    tmp[(y * w + x) * 3 + c] = s;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) {
    let s = 0;
    for (let t = -radius; t <= radius; t++) {
      const yy = Math.min(h - 1, Math.max(0, y + t));
      s += k[t + radius] * tmp[(yy * w + x) * 3 + c];
    }
    out[(y * w + x) * 3 + c] = Math.min(1, Math.max(0, s));
  }
  return out;
}

export function packWeights(spec) {
  const floats = [];
  for (const layer of spec.layers) {
    for (const row of layer.w) for (const v of row) floats.push(v);
    for (const v of layer.b) floats.push(v);
  }
  return new Float32Array(floats);
}
