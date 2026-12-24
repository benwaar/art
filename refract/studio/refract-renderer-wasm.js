// Refract WASM (scalar) renderer — blur + forward pass in Rust.
import init, { refract_render } from '../../compute/wasm/pkg/compute_wasm.js';

let ready = false;

async function ensure() {
  if (!ready) { await init(); ready = true; }
}

export async function render(srcImageData, { spec, sigma }) {
  await ensure();
  const { width, height, data } = srcImageData;

  const weights = [];
  for (const layer of spec.layers) {
    for (const row of layer.w) for (const v of row) weights.push(v);
    for (const v of layer.b) weights.push(v);
  }

  const result = refract_render(
    data, width, height,
    new Float32Array(weights),
    sigma, spec.fourier_bands,
  );

  return new ImageData(new Uint8ClampedArray(result), width, height);
}
