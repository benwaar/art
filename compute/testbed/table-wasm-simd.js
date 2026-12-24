// compute/testbed/table-wasm-simd.js — SIMD WASM wrapper for Phase 3 table benchmarks.
// Uses _simd variants where available; falls back to scalar for sort (no SIMD benefit).

import init, {
  table_sort_by_amount,
  table_group_by_simd,
  table_filter_simd,
  table_heatmap_simd,
} from '../wasm/pkg-simd/compute_wasm.js';

let _ready = null;

async function ensureInit() {
  if (!_ready) _ready = init();
  await _ready;
}

// ─── helpers ─────────────────────────────────────────────────────────────────

/** Unpack flat [count0, sum0, count1, sum1, ...] into { counts, sums, averages }. */
function unpackGroupBy(flat, numCategories) {
  const counts   = new Int32Array(numCategories);
  const sums     = new Float64Array(numCategories);
  const averages = new Float64Array(numCategories);
  for (let c = 0; c < numCategories; c++) {
    counts[c]   = flat[c * 2];
    sums[c]     = flat[c * 2 + 1];
    averages[c] = counts[c] > 0 ? sums[c] / counts[c] : 0;
  }
  return { counts, sums, averages };
}

// ─── public API ──────────────────────────────────────────────────────────────

/**
 * Sort uses scalar path — comparison-based sort has no useful SIMD path.
 * @param {Float64Array} amounts
 * @param {Int32Array}   ids
 * @returns {Promise<Int32Array>}
 */
export async function sortByAmount(amounts, ids) {
  await ensureInit();
  return table_sort_by_amount(amounts, ids);
}

/**
 * @param {Int32Array}   categories
 * @param {Float64Array} amounts
 * @param {number}       numCategories
 * @returns {Promise<{ counts: Int32Array, sums: Float64Array, averages: Float64Array }>}
 */
export async function groupByCategory(categories, amounts, numCategories = 50) {
  await ensureInit();
  const flat = table_group_by_simd(categories, amounts, numCategories);
  return unpackGroupBy(flat, numCategories);
}

/**
 * @param {Float64Array} amounts
 * @param {Float64Array} scores
 * @param {Uint8Array}   flags
 * @param {Int32Array}   ratings
 * @returns {Promise<{ matchingIndices: Int32Array, count: number }>}
 */
export async function filterRows(amounts, scores, flags, ratings) {
  await ensureInit();
  const matchingIndices = table_filter_simd(amounts, scores, flags, ratings);
  return { matchingIndices, count: matchingIndices.length };
}

/**
 * @param {Float64Array} scores
 * @param {number}       minScore
 * @param {number}       maxScore
 * @returns {Promise<Uint8Array>}
 */
export async function heatmapColors(scores, minScore = 0, maxScore = 100) {
  await ensureInit();
  return table_heatmap_simd(scores, minScore, maxScore);
}

/**
 * Run all 4 algorithms and return { result, ms } for each.
 * @param {{ amounts, ids, categories, scores, flags, ratings }} typedData
 * @returns {Promise<{ sort, groupBy, filter, heatmap }>}
 */
export async function runAll(typedData) {
  const { amounts, ids, categories, scores, flags, ratings } = typedData;
  await ensureInit();

  let t0, t1;

  t0 = performance.now();
  const sortResult = table_sort_by_amount(amounts, ids);
  t1 = performance.now();
  const sort = { result: sortResult, ms: t1 - t0 };

  t0 = performance.now();
  const flat = table_group_by_simd(categories, amounts, 50);
  t1 = performance.now();
  const groupBy = { result: unpackGroupBy(flat, 50), ms: t1 - t0 };

  t0 = performance.now();
  const matchingIndices = table_filter_simd(amounts, scores, flags, ratings);
  t1 = performance.now();
  const filter = { result: { matchingIndices, count: matchingIndices.length }, ms: t1 - t0 };

  t0 = performance.now();
  const heatmapResult = table_heatmap_simd(scores, 0, 100);
  t1 = performance.now();
  const heatmap = { result: heatmapResult, ms: t1 - t0 };

  return { sort, groupBy, filter, heatmap };
}
