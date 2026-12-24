// natural-noise/code/nn-renderer-workers.js — Web Workers renderer for the natural-noise effect.
// Splits the image into horizontal strips, one per worker, composites results.

const WORKER_SCRIPT_URL = new URL('../../compute/worker-tile.js', import.meta.url);

let pool = null;

function createPool() {
  const count = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4;
  return Array.from({ length: count }, () => new Worker(WORKER_SCRIPT_URL));
}

/**
 * Render srcImageData with the natural-noise effect using Web Workers.
 * @param {ImageData} srcImageData
 * @param {object} params - { bands, steepness, cycles, gamma, transferFn }
 * @returns {Promise<ImageData>}
 */
export async function render(srcImageData, params) {
  if (!pool) pool = createPool();

  const { width, height, data: src } = srcImageData;
  const workerCount = pool.length;

  // Distribute rows as evenly as possible across workers.
  const rowsPerWorker = Math.ceil(height / workerCount);

  // Copy source pixels into a shared ArrayBuffer once; each worker receives the full buffer
  // but only reads its assigned rows. We transfer the buffer to the first worker and
  // use postMessage copies for the rest — but since we need the same data in all workers,
  // we make one copy per worker (Transferables only work for exclusive ownership).
  // For large images the copy cost is worth it vs. the parallel compute gain.

  const tasks = pool.map((worker, i) => {
    const startRow = i * rowsPerWorker;
    const endRow = Math.min(startRow + rowsPerWorker, height);
    if (startRow >= height) return null;

    // Each worker gets its own copy of the full source buffer.
    const pixelsCopy = new Uint8ClampedArray(src.buffer.slice(0));

    return new Promise((resolve, reject) => {
      worker.onmessage = (e) => {
        const { startRow, endRow, output } = e.data;
        resolve({ startRow, endRow, output: new Uint8ClampedArray(output) });
      };
      worker.onerror = (err) => reject(err);

      worker.postMessage(
        { pixels: pixelsCopy, width, height, startRow, endRow, params },
        [pixelsCopy.buffer],
      );
    });
  }).filter(Boolean);

  const results = await Promise.all(tasks);

  // Composite strips into a single output ImageData.
  const out = new ImageData(width, height);
  const dst = out.data;

  for (const { startRow, endRow, output } of results) {
    const dstStart = startRow * width * 4;
    dst.set(output, dstStart);
  }

  return out;
}
