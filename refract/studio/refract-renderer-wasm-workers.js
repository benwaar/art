// Refract WASM+Workers renderer — blur in JS on main, forward pass tiled across WASM workers.
import { blurRgb } from './net.js';

const WORKER_URL = new URL('../../compute/worker-wasm-refract.js', import.meta.url);
const WASM_URL = new URL('../../compute/wasm/pkg/compute_wasm.js', import.meta.url).href;

let pool = null;
let poolReady = false;

async function ensurePool() {
  if (poolReady) return;
  const count = navigator.hardwareConcurrency || 4;
  pool = Array.from({ length: count }, () => new Worker(WORKER_URL, { type: 'module' }));
  await Promise.all(pool.map(w => new Promise((res) => {
    w.onmessage = (e) => { if (e.data.type === 'ready') res(); };
    w.postMessage({ type: 'init', wasmUrl: WASM_URL, renderFn: 'refract_forward' });
  })));
  poolReady = true;
}

export async function render(srcImageData, { spec, sigma }) {
  await ensurePool();
  const { width: w, height: h, data } = srcImageData;

  // Blur on main thread
  const src = new Float32Array(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    src[i * 3] = data[i * 4] / 255;
    src[i * 3 + 1] = data[i * 4 + 1] / 255;
    src[i * 3 + 2] = data[i * 4 + 2] / 255;
  }
  const blurred = blurRgb(src, w, h, sigma);

  // Convert blurred to RGBA u8 for WASM
  const blurredRgba = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    blurredRgba[i * 4]     = Math.round(blurred[i * 3] * 255);
    blurredRgba[i * 4 + 1] = Math.round(blurred[i * 3 + 1] * 255);
    blurredRgba[i * 4 + 2] = Math.round(blurred[i * 3 + 2] * 255);
    blurredRgba[i * 4 + 3] = 255;
  }

  const weights = [];
  for (const layer of spec.layers) {
    for (const row of layer.w) for (const v of row) weights.push(v);
    for (const v of layer.b) weights.push(v);
  }
  const weightsArr = new Float32Array(weights);

  // Tile rows across workers
  const rowsPerWorker = Math.ceil(h / pool.length);
  const tasks = pool.map((worker, i) => {
    const startRow = i * rowsPerWorker;
    const endRow = Math.min(startRow + rowsPerWorker, h);
    if (startRow >= h) return null;

    const stripH = endRow - startRow;
    const strip = blurredRgba.slice(startRow * w * 4, endRow * w * 4);

    return new Promise((resolve) => {
      worker.onmessage = (e) => {
        if (e.data.type === 'result') resolve({ startRow, output: new Uint8ClampedArray(e.data.output) });
      };
      worker.postMessage(
        { type: 'render', pixels: strip.buffer, width: w, height: stripH, weights: weightsArr.buffer, fourier_bands: spec.fourier_bands },
        [strip.buffer],
      );
    });
  }).filter(Boolean);

  const results = await Promise.all(tasks);
  const out = new ImageData(w, h);
  for (const { startRow, output } of results) {
    out.data.set(output, startRow * w * 4);
  }
  return out;
}
