// Refract Workers renderer — blur on main thread, forward pass tiled across workers.
import { blurRgb } from './net.js';

const WORKER_URL = new URL('./refract-worker.js', import.meta.url);
let pool = null;

function createPool() {
  const count = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4;
  return Array.from({ length: count }, () => new Worker(WORKER_URL));
}

export async function render(srcImageData, { spec, sigma }) {
  if (!pool) pool = createPool();

  const { width: w, height: h, data } = srcImageData;

  // Convert to float RGB and blur on main thread
  const src = new Float32Array(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    src[i * 3]     = data[i * 4] / 255;
    src[i * 3 + 1] = data[i * 4 + 1] / 255;
    src[i * 3 + 2] = data[i * 4 + 2] / 255;
  }
  const blurred = blurRgb(src, w, h, sigma);

  // Flatten weights for transfer
  const weights = [];
  for (const layer of spec.layers) {
    for (const row of layer.w) for (const v of row) weights.push(v);
    for (const v of layer.b) weights.push(v);
  }
  const weightsArr = new Float64Array(weights);

  const rowsPerWorker = Math.ceil(h / pool.length);

  const tasks = pool.map((worker, i) => {
    const startRow = i * rowsPerWorker;
    const endRow = Math.min(startRow + rowsPerWorker, h);
    if (startRow >= h) return null;

    const blurredCopy = new Float32Array(blurred.buffer.slice(0));

    return new Promise((resolve, reject) => {
      worker.onmessage = (e) => resolve(e.data);
      worker.onerror = reject;
      worker.postMessage(
        { blurred: blurredCopy, width: w, height: h, startRow, endRow, weights: weightsArr, fourier_bands: spec.fourier_bands },
        [blurredCopy.buffer],
      );
    });
  }).filter(Boolean);

  const results = await Promise.all(tasks);

  const out = new ImageData(w, h);
  for (const { startRow, output } of results) {
    out.data.set(new Uint8ClampedArray(output), startRow * w * 4);
  }
  return out;
}
