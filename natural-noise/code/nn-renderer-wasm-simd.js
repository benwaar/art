// nn-renderer-wasm-simd.js — natural noise renderer backed by Rust/WASM (SIMD path).
// Loads the wasm-pack output from compute/wasm/pkg/ and delegates to the
// `render_simd` export. When compiled without the `simd` feature that export
// transparently falls back to scalar, so this module is safe to use
// unconditionally — the Rust side handles the guard.
//
// To build with SIMD:
//   RUSTFLAGS='-C target-feature=+simd128' \
//     wasm-pack build --target web --release -- --features simd

import init, { render_simd as wasmRenderSimd } from '../../compute/wasm/pkg-simd/compute_wasm.js';

// Module-level init promise — shared with the scalar module if both are loaded
// (browsers cache the WASM instantiation).
let _ready = null;

function ensureReady() {
  if (!_ready) _ready = init();
  return _ready;
}

// Transfer-function name → numeric ID must match the Rust enum order in lib.rs.
const TRANSFER_FN_ID = {
  linear: 0,
  'gentle-s': 1,
  wave: 2,
  posterize: 3,
  contrast: 4,
  'invert-s': 5,
  sigmoid: 6,
};

/**
 * Render natural noise effect via WASM (SIMD path; scalar fallback if SIMD
 * feature was not compiled in).
 *
 * @param {ImageData} srcImageData  - source pixels
 * @param {{ bands?: number, transferFn?: string, steepness?: number,
 *           cycles?: number, gamma?: number }} params
 * @returns {Promise<ImageData>}
 */
export async function render(srcImageData, params = {}) {
  await ensureReady();

  const {
    bands = 10,
    transferFn = 'gentle-s',
    steepness = 4,
    cycles = 2,
    gamma = 0.6,
  } = params;

  const { width, height, data } = srcImageData;
  const tfnId = TRANSFER_FN_ID[transferFn] ?? TRANSFER_FN_ID['gentle-s'];

  const result = wasmRenderSimd(
    data,
    width,
    height,
    bands,
    tfnId,
    steepness,
    cycles,
    gamma,
  );

  return new ImageData(new Uint8ClampedArray(result), width, height);
}
