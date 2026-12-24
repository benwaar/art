// compute/worker-wasm-tile.js — Web Worker that loads a WASM module and renders tiles.
// Module worker (type: 'module'). Receives an init message with the WASM module URL,
// then render messages with pixel strips.

let wasmRender = null;
let wasmReady = null;

self.onmessage = async function (e) {
  const { type } = e.data;

  if (type === 'init') {
    const { wasmUrl, renderFn } = e.data;
    try {
      const mod = await import(wasmUrl);
      await mod.default();
      wasmRender = mod[renderFn];
      self.postMessage({ type: 'ready' });
    } catch (err) {
      self.postMessage({ type: 'error', message: err.message });
    }
    return;
  }

  if (type === 'render') {
    const { pixels, width, height, startRow, endRow, params } = e.data;
    const { bands = 10, steepness = 4, cycles = 2, gamma = 0.6, transferFn = 'gentle-s' } = params;

    const TFN = { linear: 0, 'gentle-s': 1, wave: 2, posterize: 3, contrast: 4, 'invert-s': 5, sigmoid: 6 };
    const tfnId = TFN[transferFn] ?? 1;

    const rowCount = endRow - startRow;
    const stripSize = rowCount * width * 4;
    const stripOffset = startRow * width * 4;
    const strip = new Uint8ClampedArray(pixels.buffer, stripOffset, stripSize);

    const result = wasmRender(strip, width, rowCount, bands, tfnId, steepness, cycles, gamma);
    const output = new Uint8ClampedArray(result);

    self.postMessage({ type: 'result', startRow, endRow, output: output.buffer }, [output.buffer]);
  }
};
