// compute/testbed/table-algos.js — CPU baseline for Phase 3 table benchmarks.
// Pure compute, no DOM. Operates on typed arrays from mock-data.js generateTypedData().

/**
 * Sort ids by corresponding amounts, descending.
 * @param {Float32Array} amounts
 * @param {Int32Array} ids
 * @returns {Int32Array} new sorted ids array
 */
export function sortByAmount(amounts, ids) {
  const n = ids.length;
  const sorted = new Int32Array(ids);

  // Indices into sorted array, quicksort by amounts value descending
  const indices = new Int32Array(n);
  for (let i = 0; i < n; i++) indices[i] = i;

  // Build parallel float view for the copied ids to look up amounts
  // We sort the indices by amounts[sorted[i]], then reorder sorted
  const amountsCopy = new Float64Array(n);
  for (let i = 0; i < n; i++) amountsCopy[i] = amounts[sorted[i]];

  // Quicksort on indices by amountsCopy descending
  quicksortDesc(indices, amountsCopy, 0, n - 1);

  const result = new Int32Array(n);
  for (let i = 0; i < n; i++) result[i] = sorted[indices[i]];
  return result;
}

function quicksortDesc(indices, values, lo, hi) {
  const stack = [lo, hi];
  while (stack.length > 0) {
    hi = stack.pop();
    lo = stack.pop();
    if (lo >= hi) continue;
    const p = partitionDesc(indices, values, lo, hi);
    stack.push(lo, p - 1);
    stack.push(p + 1, hi);
  }
}

function partitionDesc(indices, values, lo, hi) {
  const pivot = values[indices[hi]];
  let i = lo;
  for (let j = lo; j < hi; j++) {
    if (values[indices[j]] >= pivot) {
      const tmp = indices[i]; indices[i] = indices[j]; indices[j] = tmp;
      i++;
    }
  }
  const tmp = indices[i]; indices[i] = indices[hi]; indices[hi] = tmp;
  return i;
}

/**
 * Group rows by category index, compute count/sum/average per group.
 * @param {Int32Array} categories — values in [0, numCategories)
 * @param {Float32Array} amounts
 * @param {number} numCategories
 * @returns {{ counts: Int32Array, sums: Float64Array, averages: Float64Array }}
 */
export function groupByCategory(categories, amounts, numCategories = 50) {
  const counts = new Int32Array(numCategories);
  const sums = new Float64Array(numCategories);

  for (let i = 0, n = categories.length; i < n; i++) {
    const cat = categories[i];
    counts[cat]++;
    sums[cat] += amounts[i];
  }

  const averages = new Float64Array(numCategories);
  for (let c = 0; c < numCategories; c++) {
    averages[c] = counts[c] > 0 ? sums[c] / counts[c] : 0;
  }

  return { counts, sums, averages };
}

/**
 * Filter rows matching: amount > 500 AND score > 50 AND flag === 1 AND rating >= 3
 * @param {Float32Array} amounts
 * @param {Float32Array} scores
 * @param {Int32Array} flags
 * @param {Int32Array} ratings
 * @returns {{ matchingIndices: Int32Array, count: number }}
 */
export function filterRows(amounts, scores, flags, ratings) {
  const n = amounts.length;
  // Accumulate matches into a temporary full-size buffer, then slice
  const tmp = new Int32Array(n);
  let count = 0;

  for (let i = 0; i < n; i++) {
    if (amounts[i] > 500 && scores[i] > 50 && flags[i] === 1 && ratings[i] >= 3) {
      tmp[count++] = i;
    }
  }

  const matchingIndices = new Int32Array(tmp.buffer, 0, count).slice();
  return { matchingIndices, count };
}

/**
 * Map scores to RGBA heatmap colours: blue (0) → green (50) → red (100).
 * @param {Float32Array} scores — values in [minScore, maxScore]
 * @param {number} minScore
 * @param {number} maxScore
 * @returns {Uint8Array} RGBA packed, length = scores.length * 4
 */
export function heatmapColors(scores, minScore = 0, maxScore = 100) {
  const n = scores.length;
  const out = new Uint8Array(n * 4);
  const range = maxScore - minScore || 1;

  for (let i = 0; i < n; i++) {
    const t = Math.max(0, Math.min(1, (scores[i] - minScore) / range)); // 0..1
    const off = i * 4;

    if (t <= 0.5) {
      // blue → green  (t: 0 → 0.5)
      const f = t * 2; // 0..1
      out[off]     = 0;
      out[off + 1] = Math.round(f * 255);
      out[off + 2] = Math.round((1 - f) * 255);
    } else {
      // green → red  (t: 0.5 → 1)
      const f = (t - 0.5) * 2; // 0..1
      out[off]     = Math.round(f * 255);
      out[off + 1] = Math.round((1 - f) * 255);
      out[off + 2] = 0;
    }
    out[off + 3] = 255;
  }

  return out;
}

/**
 * Run all 4 algorithms in sequence against typed data from generateTypedData().
 * @param {{ amounts, ids, categories, scores, flags, ratings }} typedData
 * @returns {{ sort, groupBy, filter, heatmap }} — each { result, ms }
 */
export function runAll(typedData) {
  const { amounts, ids, categories, scores, flags, ratings } = typedData;

  let t0, t1;

  t0 = performance.now();
  const sortResult = sortByAmount(amounts, ids);
  t1 = performance.now();
  const sort = { result: sortResult, ms: t1 - t0 };

  t0 = performance.now();
  const groupByResult = groupByCategory(categories, amounts);
  t1 = performance.now();
  const groupBy = { result: groupByResult, ms: t1 - t0 };

  t0 = performance.now();
  const filterResult = filterRows(amounts, scores, flags, ratings);
  t1 = performance.now();
  const filter = { result: filterResult, ms: t1 - t0 };

  t0 = performance.now();
  const heatmapResult = heatmapColors(scores);
  t1 = performance.now();
  const heatmap = { result: heatmapResult, ms: t1 - t0 };

  return { sort, groupBy, filter, heatmap };
}
