// nn-renderer-wasm-simd-workers.js — WASM+SIMD instantiated in Web Workers, tiled.

const WORKER_SCRIPT = new URL('../../compute/worker-wasm-tile.js', import.meta.url);
const WASM_MODULE = new URL('../../compute/wasm/pkg-simd/compute_wasm.js', import.meta.url);

let pool = null;
let poolReady = null;

function createPool() {
  const count = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4;
  const workers = Array.from({ length: count }, () =>
    new Worker(WORKER_SCRIPT, { type: 'module' })
  );

  const readyPromises = workers.map(w => new Promise((resolve, reject) => {
    w.onmessage = (e) => {
      if (e.data.type === 'ready') resolve();
      else if (e.data.type === 'error') reject(new Error(e.data.message));
    };
    w.postMessage({ type: 'init', wasmUrl: WASM_MODULE.href, renderFn: 'render_simd' });
  }));

  pool = workers;
  poolReady = Promise.all(readyPromises);
  return poolReady;
}

export async function render(srcImageData, params) {
  if (!poolReady) await createPool();
  await poolReady;

  const { width, height, data: src } = srcImageData;
  const workerCount = pool.length;
  const rowsPerWorker = Math.ceil(height / workerCount);

  const tasks = pool.map((worker, i) => {
    const startRow = i * rowsPerWorker;
    const endRow = Math.min(startRow + rowsPerWorker, height);
    if (startRow >= height) return null;

    const pixelsCopy = new Uint8ClampedArray(src.buffer.slice(0));

    return new Promise((resolve, reject) => {
      worker.onmessage = (e) => {
        if (e.data.type === 'result') {
          resolve({ startRow: e.data.startRow, endRow: e.data.endRow, output: new Uint8ClampedArray(e.data.output) });
        }
      };
      worker.onerror = reject;
      worker.postMessage(
        { type: 'render', pixels: pixelsCopy, width, height, startRow, endRow, params },
        [pixelsCopy.buffer],
      );
    });
  }).filter(Boolean);

  const results = await Promise.all(tasks);

  const out = new ImageData(width, height);
  for (const { startRow, output } of results) {
    out.data.set(output, startRow * width * 4);
  }
  return out;
}
