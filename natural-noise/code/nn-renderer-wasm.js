// nn-renderer-wasm.js — natural noise renderer backed by Rust/WASM (scalar path).
// Loads the wasm-pack output from compute/wasm/pkg/ and delegates to the
// scalar `render` export.

import init, { render as wasmRender } from '../../compute/wasm/pkg/compute_wasm.js';

// Module-level init promise — awaited once, shared across all calls.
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
 * Render natural noise effect via WASM (scalar).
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

  const result = wasmRender(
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
