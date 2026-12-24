// Module worker for refract WASM tiled forward pass (no blur — receives pre-blurred pixels).
// init: { type, wasmUrl, renderFn }  render: { type, pixels, width, height, weights, fourier_bands }

let fn_forward = null;

self.onmessage = async function(e) {
  const msg = e.data;
  if (msg.type === 'init') {
    const mod = await import(msg.wasmUrl);
    await mod.default();
    fn_forward = mod[msg.renderFn];
    self.postMessage({ type: 'ready' });
    return;
  }
  if (msg.type === 'render') {
    const { pixels, width, height, weights, fourier_bands } = msg;
    const result = fn_forward(
      new Uint8Array(pixels), width, height,
      new Float32Array(weights), fourier_bands,
    );
    self.postMessage({ type: 'result', output: result.buffer }, [result.buffer]);
  }
};
