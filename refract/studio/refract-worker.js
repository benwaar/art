// refract-worker.js — classic worker that runs the neural net forward pass on a tile.
// Receives: blurred (Float32Array), width, height, startRow, endRow, weights (Float64Array), fourier_bands
// Returns: { startRow, output (ArrayBuffer of Uint8) }

function silu(x) { return x / (1 + Math.exp(-x)); }
function sigmoid(x) { return 1 / (1 + Math.exp(-x)); }

function encode(r, g, b, bands) {
  const out = [r, g, b];
  for (let c = 0; c < 3; c++) {
    const v = c === 0 ? r : c === 1 ? g : b;
    for (let k = 0; k < bands; k++) out.push(Math.sin(v * Math.PI * 2 ** k));
    for (let k = 0; k < bands; k++) out.push(Math.cos(v * Math.PI * 2 ** k));
  }
  return out;
}

function buildLayers(weights, inputSize, layerSizes) {
  const layers = [];
  let offset = 0;
  let inSize = inputSize;
  for (const outSize of layerSizes) {
    const w = [];
    for (let o = 0; o < outSize; o++) {
      w.push(weights.subarray(offset, offset + inSize));
      offset += inSize;
    }
    const b = weights.subarray(offset, offset + outSize);
    offset += outSize;
    layers.push({ w, b, outSize });
    inSize = outSize;
  }
  return layers;
}

self.onmessage = function(e) {
  const { blurred, width, height, startRow, endRow, weights, fourier_bands } = e.data;
  const inputSize = 3 + fourier_bands * 3 * 2; // 39 for bands=6
  const layers = buildLayers(weights, inputSize, [64, 64, 64, 3]);
  const cache = new Map();

  const rows = endRow - startRow;
  const output = new Uint8ClampedArray(rows * width * 4);

  for (let y = startRow; y < endRow; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const r = blurred[idx * 3];
      const g = blurred[idx * 3 + 1];
      const b = blurred[idx * 3 + 2];

      const key = ((r * 255 + 0.5) | 0) * 65536 + ((g * 255 + 0.5) | 0) * 256 + ((b * 255 + 0.5) | 0);
      let result = cache.get(key);
      if (!result) {
        let inp = encode(r, g, b, fourier_bands);
        for (let li = 0; li < layers.length; li++) {
          const layer = layers[li];
          const last = li === layers.length - 1;
          const y2 = new Array(layer.outSize);
          for (let o = 0; o < layer.outSize; o++) {
            const w = layer.w[o];
            let s = layer.b[o];
            for (let j = 0; j < inp.length; j++) s += w[j] * inp[j];
            y2[o] = last ? sigmoid(s) : silu(s);
          }
          inp = y2;
        }
        result = inp;
        cache.set(key, result);
      }

      const oi = (y - startRow) * width + x;
      output[oi * 4]     = result[0] * 255 + 0.5;
      output[oi * 4 + 1] = result[1] * 255 + 0.5;
      output[oi * 4 + 2] = result[2] * 255 + 0.5;
      output[oi * 4 + 3] = 255;
    }
  }

  self.postMessage({ startRow, output: output.buffer }, [output.buffer]);
};
