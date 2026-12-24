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
 * Multi-column aggregation: group by (category × region) = 400 groups.
 * For each group: count, sum(amount), avg(price), max(score).
 * @param {Int32Array} categories — 0..49
 * @param {Int32Array} regions — 0..7
 * @param {Float64Array} amounts
 * @param {Float64Array} prices
 * @param {Float64Array} scores
 * @param {number} numCats
 * @param {number} numRegions
 */
export function multiAgg(categories, regions, amounts, prices, scores, numCats = 50, numRegions = 8) {
  const numGroups = numCats * numRegions;
  const counts = new Int32Array(numGroups);
  const sumAmounts = new Float64Array(numGroups);
  const sumPrices = new Float64Array(numGroups);
  const maxScores = new Float64Array(numGroups).fill(-Infinity);

  for (let i = 0, n = categories.length; i < n; i++) {
    const g = categories[i] * numRegions + regions[i];
    counts[g]++;
    sumAmounts[g] += amounts[i];
    sumPrices[g] += prices[i];
    if (scores[i] > maxScores[g]) maxScores[g] = scores[i];
  }

  const avgPrices = new Float64Array(numGroups);
  for (let g = 0; g < numGroups; g++) {
    avgPrices[g] = counts[g] > 0 ? sumPrices[g] / counts[g] : 0;
  }
  return { counts, sumAmounts, avgPrices, maxScores };
}

/**
 * Running total: sort rows by date, then cumulative sum of amounts.
 * Sequential dependency — cannot be trivially parallelised.
 * @param {Float64Array} amounts
 * @param {Int32Array} dates — days since epoch
 * @returns {Float64Array} cumulative sums in date order
 */
export function runningTotal(amounts, dates) {
  const n = amounts.length;
  const indices = new Int32Array(n);
  for (let i = 0; i < n; i++) indices[i] = i;

  quicksortAsc(indices, dates, 0, n - 1);

  const cumSum = new Float64Array(n);
  let running = 0;
  for (let i = 0; i < n; i++) {
    running += amounts[indices[i]];
    cumSum[i] = running;
  }
  return cumSum;
}

function quicksortAsc(indices, values, lo0, hi0) {
  const stack = [lo0, hi0];
  while (stack.length > 0) {
    const hi = stack.pop();
    const lo = stack.pop();
    if (lo >= hi) continue;
    const pivot = values[indices[hi]];
    let i = lo;
    for (let j = lo; j < hi; j++) {
      if (values[indices[j]] <= pivot) {
        const tmp = indices[i]; indices[i] = indices[j]; indices[j] = tmp;
        i++;
      }
    }
    const tmp = indices[i]; indices[i] = indices[hi]; indices[hi] = tmp;
    stack.push(lo, i - 1);
    stack.push(i + 1, hi);
  }
}

/**
 * Top-N per group: for each category, find the 10 rows with highest amounts.
 * @param {Int32Array} categories — 0..49
 * @param {Float64Array} amounts
 * @param {Int32Array} ids
 * @param {number} topN
 * @param {number} numCats
 * @returns {Int32Array} flat array of top-N ids per group (numCats * topN entries, -1 for empty slots)
 */
export function topNPerGroup(categories, amounts, ids, topN = 10, numCats = 50) {
  const result = new Int32Array(numCats * topN).fill(-1);
  const mins = new Float64Array(numCats).fill(-Infinity);
  const counts = new Int32Array(numCats);

  for (let i = 0, n = ids.length; i < n; i++) {
    const cat = categories[i];
    const amt = amounts[i];
    const base = cat * topN;
    if (counts[cat] < topN) {
      result[base + counts[cat]] = ids[i];
      counts[cat]++;
      if (counts[cat] === topN) {
        let m = Infinity;
        for (let j = 0; j < topN; j++) if (amounts[result[base + j]] < m) m = amounts[result[base + j]];
        mins[cat] = m;
      }
    } else if (amt > mins[cat]) {
      let minIdx = 0, minVal = Infinity;
      for (let j = 0; j < topN; j++) {
        if (amounts[result[base + j]] < minVal) { minVal = amounts[result[base + j]]; minIdx = j; }
      }
      result[base + minIdx] = ids[i];
      let m = Infinity;
      for (let j = 0; j < topN; j++) if (amounts[result[base + j]] < m) m = amounts[result[base + j]];
      mins[cat] = m;
    }
  }
  return result;
}

/**
 * Run all 7 algorithms in sequence against typed data from generateTypedData().
 */
export function runAll(typedData) {
  const { amounts, ids, categories, regions, prices, scores, flags, ratings, dates } = typedData;
  const r = {};
  let t0;

  t0 = performance.now();
  r.sort = { result: sortByAmount(amounts, ids), ms: performance.now() - t0 };

  t0 = performance.now();
  r.groupBy = { result: groupByCategory(categories, amounts), ms: performance.now() - t0 };

  t0 = performance.now();
  r.multiAgg = { result: multiAgg(categories, regions, amounts, prices, scores), ms: performance.now() - t0 };

  t0 = performance.now();
  r.filter = { result: filterRows(amounts, scores, flags, ratings), ms: performance.now() - t0 };

  t0 = performance.now();
  r.runningTotal = { result: runningTotal(amounts, dates), ms: performance.now() - t0 };

  t0 = performance.now();
  r.topN = { result: topNPerGroup(categories, amounts, ids), ms: performance.now() - t0 };

  t0 = performance.now();
  r.heatmap = { result: heatmapColors(scores), ms: performance.now() - t0 };

  return r;
}
