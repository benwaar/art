// compute/testbed/table-wasm-simd.js — SIMD WASM wrapper for Phase 3 table benchmarks.
// Uses _simd variants where available; falls back to scalar for sort (no SIMD benefit).

import init, {
  table_sort_by_amount,
  table_group_by_simd,
  table_filter_simd,
  table_heatmap_simd,
  table_multi_agg,
  table_running_total,
  table_top_n_per_group,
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

/**
 * Unpack flat [count, sumAmt, sumPrice, maxScore, ...] × numGroups.
 * Computes avgPrices from sumPrice / count.
 */
function unpackMultiAgg(flat, numGroups) {
  const counts     = new Int32Array(numGroups);
  const sumAmounts = new Float64Array(numGroups);
  const avgPrices  = new Float64Array(numGroups);
  const maxScores  = new Float64Array(numGroups);
  for (let g = 0; g < numGroups; g++) {
    const base     = g * 4;
    counts[g]      = flat[base];
    sumAmounts[g]  = flat[base + 1];
    const sumPrice = flat[base + 2];
    maxScores[g]   = flat[base + 3];
    avgPrices[g]   = counts[g] > 0 ? sumPrice / counts[g] : 0;
  }
  return { counts, sumAmounts, avgPrices, maxScores };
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
 * Multi-dimensional group-by aggregation across categories × regions (scalar path — no SIMD benefit).
 * @param {Int32Array}   categories
 * @param {Int32Array}   regions
 * @param {Float64Array} amounts
 * @param {Float64Array} prices
 * @param {Float64Array} scores
 * @param {number}       numCats    default 50
 * @param {number}       numRegions default 8
 * @returns {Promise<{ counts: Int32Array, sumAmounts: Float64Array, avgPrices: Float64Array, maxScores: Float64Array }>}
 */
export async function multiAgg(categories, regions, amounts, prices, scores, numCats = 50, numRegions = 8) {
  await ensureInit();
  const flat = table_multi_agg(categories, regions, amounts, prices, scores, numCats, numRegions);
  return unpackMultiAgg(flat, numCats * numRegions);
}

/**
 * Cumulative sum of amounts sorted by date ascending (scalar path).
 * @param {Float64Array} amounts
 * @param {Int32Array}   dates
 * @returns {Promise<Float64Array>}
 */
export async function runningTotal(amounts, dates) {
  await ensureInit();
  return table_running_total(amounts, dates);
}

/**
 * Top-N row IDs per category by highest amount (scalar path).
 * @param {Int32Array}   categories
 * @param {Float64Array} amounts
 * @param {Int32Array}   ids
 * @param {number}       topN     default 10
 * @param {number}       numCats  default 50
 * @returns {Promise<Int32Array>}  numCats * topN entries, -1 for empty slots
 */
export async function topNPerGroup(categories, amounts, ids, topN = 10, numCats = 50) {
  await ensureInit();
  return table_top_n_per_group(categories, amounts, ids, topN, numCats);
}

/**
 * Run all 4 algorithms and return { result, ms } for each.
 * @param {{ amounts, ids, categories, scores, flags, ratings }} typedData
 * @returns {Promise<{ sort, groupBy, filter, heatmap }>}
 */
export async function runAll(typedData) {
  const { amounts, ids, categories, scores, flags, ratings, regions, prices, dates } = typedData;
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

  t0 = performance.now();
  const multiAggFlat = table_multi_agg(categories, regions, amounts, prices, scores, 50, 8);
  t1 = performance.now();
  const multiAggResult = { result: unpackMultiAgg(multiAggFlat, 400), ms: t1 - t0 };

  t0 = performance.now();
  const runningTotalResult = table_running_total(amounts, dates);
  t1 = performance.now();
  const runningTotalR = { result: runningTotalResult, ms: t1 - t0 };

  t0 = performance.now();
  const topNResult = table_top_n_per_group(categories, amounts, ids, 10, 50);
  t1 = performance.now();
  const topNPerGroupR = { result: topNResult, ms: t1 - t0 };

  return { sort, groupBy, filter, heatmap, multiAgg: multiAggResult, runningTotal: runningTotalR, topNPerGroup: topNPerGroupR };
}
