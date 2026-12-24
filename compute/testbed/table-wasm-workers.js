// compute/testbed/table-wasm-workers.js — scalar WASM + Web Workers for Phase 3.
// Tiles work across navigator.hardwareConcurrency module workers that each load
// the scalar WASM package. Results are merged on the main thread.

const WORKER_URL = new URL('./table-wasm-worker.js', import.meta.url).href;
const WASM_PKG   = 'pkg'; // scalar

// ─── worker pool ─────────────────────────────────────────────────────────────

let _pool = null;

function getPool() {
  if (_pool) return _pool;
  const n = navigator.hardwareConcurrency || 4;
  _pool = Array.from({ length: n }, () => new Worker(WORKER_URL, { type: 'module' }));
  return _pool;
}

function dispatch(worker, msg, transferables = []) {
  return new Promise((resolve, reject) => {
    worker.onmessage = (e) => resolve(e.data);
    worker.onerror   = (e) => reject(e);
    worker.postMessage(msg, transferables);
  });
}

function tileRanges(n, chunks) {
  const size = Math.ceil(n / chunks);
  const ranges = [];
  for (let i = 0; i < chunks; i++) {
    const start = i * size;
    const end   = Math.min(start + size, n);
    if (start < end) ranges.push({ start, end });
  }
  return ranges;
}

// ─── helpers ─────────────────────────────────────────────────────────────────

function kWayMergeDesc(chunks, amounts) {
  const totalLen = chunks.reduce((s, c) => s + c.length, 0);
  const result   = new Int32Array(totalLen);
  const ptrs     = new Int32Array(chunks.length);
  let   out      = 0;

  while (out < totalLen) {
    let bestChunk = -1;
    let bestAmt   = -Infinity;
    for (let ci = 0; ci < chunks.length; ci++) {
      if (ptrs[ci] < chunks[ci].length) {
        const id  = chunks[ci][ptrs[ci]];
        const amt = amounts[id];
        if (amt > bestAmt) { bestAmt = amt; bestChunk = ci; }
      }
    }
    result[out++] = chunks[bestChunk][ptrs[bestChunk]++];
  }

  return result;
}

// ─── public API ──────────────────────────────────────────────────────────────

/**
 * @param {Float64Array} amounts
 * @param {Int32Array}   ids
 * @returns {Promise<Int32Array>}
 */
export async function sortByAmount(amounts, ids) {
  const pool   = getPool();
  const ranges = tileRanges(ids.length, pool.length);

  const results = await Promise.all(ranges.map((range, wi) => {
    const { start, end } = range;
    const len = end - start;
    const amtsSlice = amounts.slice(start, end);
    const idsSlice  = ids.slice(start, end);
    return dispatch(pool[wi], {
      type: 'sort',
      wasmPkg: WASM_PKG,
      amounts: amtsSlice,
      ids: idsSlice,
    }, [amtsSlice.buffer, idsSlice.buffer]);
  }));

  return kWayMergeDesc(results.map(r => r.sortedIds), amounts);
}

/**
 * @param {Int32Array}   categories
 * @param {Float64Array} amounts
 * @param {number}       numCategories
 * @returns {Promise<{ counts: Int32Array, sums: Float64Array, averages: Float64Array }>}
 */
export async function groupByCategory(categories, amounts, numCategories = 50) {
  const pool   = getPool();
  const ranges = tileRanges(categories.length, pool.length);

  const results = await Promise.all(ranges.map((range, wi) => {
    const { start, end } = range;
    const catSlice = categories.slice(start, end);
    const amtSlice = amounts.slice(start, end);
    return dispatch(pool[wi], {
      type: 'groupBy',
      wasmPkg: WASM_PKG,
      categories: catSlice,
      amounts: amtSlice,
      numCategories,
    }, [catSlice.buffer, amtSlice.buffer]);
  }));

  const counts   = new Int32Array(numCategories);
  const sums     = new Float64Array(numCategories);

  for (const r of results) {
    for (let c = 0; c < numCategories; c++) {
      counts[c] += r.counts[c];
      sums[c]   += r.sums[c];
    }
  }

  const averages = new Float64Array(numCategories);
  for (let c = 0; c < numCategories; c++) {
    averages[c] = counts[c] > 0 ? sums[c] / counts[c] : 0;
  }

  return { counts, sums, averages };
}

/**
 * @param {Float64Array} amounts
 * @param {Float64Array} scores
 * @param {Uint8Array}   flags
 * @param {Int32Array}   ratings
 * @returns {Promise<{ matchingIndices: Int32Array, count: number }>}
 */
export async function filterRows(amounts, scores, flags, ratings) {
  const pool   = getPool();
  const ranges = tileRanges(amounts.length, pool.length);

  const results = await Promise.all(ranges.map((range, wi) => {
    const { start, end } = range;
    const amtSlice = amounts.slice(start, end);
    const scrSlice = scores.slice(start, end);
    const flgSlice = flags.slice(start, end);
    const rtnSlice = ratings.slice(start, end);
    return dispatch(pool[wi], {
      type: 'filter',
      wasmPkg: WASM_PKG,
      amounts:    amtSlice,
      scores:     scrSlice,
      flags:      flgSlice,
      ratings:    rtnSlice,
      chunkStart: start,
    }, [amtSlice.buffer, scrSlice.buffer, flgSlice.buffer, rtnSlice.buffer]);
  }));

  const totalMatches = results.reduce((s, r) => s + r.matchingIndices.length, 0);
  const matchingIndices = new Int32Array(totalMatches);
  let off = 0;
  for (const r of results) {
    matchingIndices.set(r.matchingIndices, off);
    off += r.matchingIndices.length;
  }

  return { matchingIndices, count: totalMatches };
}

/**
 * @param {Float64Array} scores
 * @param {number}       minScore
 * @param {number}       maxScore
 * @returns {Promise<Uint8Array>}
 */
export async function heatmapColors(scores, minScore = 0, maxScore = 100) {
  const pool   = getPool();
  const ranges = tileRanges(scores.length, pool.length);

  const results = await Promise.all(ranges.map((range, wi) => {
    const { start, end } = range;
    const scrSlice = scores.slice(start, end);
    return dispatch(pool[wi], {
      type: 'heatmap',
      wasmPkg: WASM_PKG,
      scores:   scrSlice,
      minScore,
      maxScore,
    }, [scrSlice.buffer]);
  }));

  const out = new Uint8Array(scores.length * 4);
  let off = 0;
  for (let i = 0; i < ranges.length; i++) {
    const len = ranges[i].end - ranges[i].start;
    out.set(results[i].colors, off);
    off += len * 4;
  }

  return out;
}

/**
 * Multi-dimensional group-by aggregation tiled across workers.
 * Tiles rows; workers compute partial group sums, main thread merges.
 * @returns {Promise<{ counts: Int32Array, sumAmounts: Float64Array, avgPrices: Float64Array, maxScores: Float64Array }>}
 */
export async function multiAgg(categories, regions, amounts, prices, scores, numCats = 50, numRegions = 8) {
  const pool      = getPool();
  const numGroups = numCats * numRegions;
  const ranges    = tileRanges(categories.length, pool.length);

  const results = await Promise.all(ranges.map((range, wi) => {
    const { start, end } = range;
    const catSlice = categories.slice(start, end);
    const regSlice = regions.slice(start, end);
    const amtSlice = amounts.slice(start, end);
    const priSlice = prices.slice(start, end);
    const scrSlice = scores.slice(start, end);
    return dispatch(pool[wi], {
      type: 'multiAgg',
      wasmPkg: WASM_PKG,
      categories: catSlice,
      regions:    regSlice,
      amounts:    amtSlice,
      prices:     priSlice,
      scores:     scrSlice,
      numCats,
      numRegions,
    }, [catSlice.buffer, regSlice.buffer, amtSlice.buffer, priSlice.buffer, scrSlice.buffer]);
  }));

  const counts     = new Int32Array(numGroups);
  const sumAmounts = new Float64Array(numGroups);
  const sumPrices  = new Float64Array(numGroups);
  const maxScores  = new Float64Array(numGroups).fill(-Infinity);

  for (const r of results) {
    for (let g = 0; g < numGroups; g++) {
      counts[g]     += r.counts[g];
      sumAmounts[g] += r.sumAmounts[g];
      sumPrices[g]  += r.sumPrices[g];
      if (r.maxScores[g] > maxScores[g]) maxScores[g] = r.maxScores[g];
    }
  }

  const avgPrices = new Float64Array(numGroups);
  for (let g = 0; g < numGroups; g++) {
    avgPrices[g]  = counts[g] > 0 ? sumPrices[g] / counts[g] : 0;
    if (!isFinite(maxScores[g])) maxScores[g] = 0;
  }

  return { counts, sumAmounts, avgPrices, maxScores };
}

/**
 * Running total — sequential dependency; cannot be tiled. Runs on a single worker.
 * @returns {Promise<Float64Array>}
 */
export async function runningTotal(amounts, dates) {
  const pool = getPool();
  const amtCopy = amounts.slice();
  const datCopy = dates.slice();
  const r = await dispatch(pool[0], {
    type:    'runningTotal',
    wasmPkg: WASM_PKG,
    amounts: amtCopy,
    dates:   datCopy,
  }, [amtCopy.buffer, datCopy.buffer]);
  return r.cumSums;
}

/**
 * Top-N row IDs per category tiled across workers.
 * Each worker finds its local top-N; main thread merges with another pass.
 * @returns {Promise<Int32Array>}  numCats * topN, -1 for empty slots
 */
export async function topNPerGroup(categories, amounts, ids, topN = 10, numCats = 50) {
  const pool   = getPool();
  const ranges = tileRanges(categories.length, pool.length);

  const results = await Promise.all(ranges.map((range, wi) => {
    const { start, end } = range;
    const catSlice = categories.slice(start, end);
    const amtSlice = amounts.slice(start, end);
    const idsSlice = ids.slice(start, end);
    return dispatch(pool[wi], {
      type:       'topNPerGroup',
      wasmPkg:    WASM_PKG,
      categories: catSlice,
      amounts:    amtSlice,
      ids:        idsSlice,
      topN,
      numCats,
    }, [catSlice.buffer, amtSlice.buffer, idsSlice.buffer]);
  }));

  // Merge: for each category, combine all chunk top-N candidates and take global top-N
  const out = new Int32Array(numCats * topN).fill(-1);
  for (let c = 0; c < numCats; c++) {
    // Collect all candidates for this category from all chunks
    const candidates = [];
    for (const r of results) {
      for (let j = 0; j < topN; j++) {
        const id = r.topN[c * topN + j];
        if (id !== -1) candidates.push({ id, amt: amounts[id] });
      }
    }
    candidates.sort((a, b) => b.amt - a.amt);
    for (let j = 0; j < Math.min(candidates.length, topN); j++) {
      out[c * topN + j] = candidates[j].id;
    }
  }
  return out;
}

/**
 * Run all 4 algorithms and return { result, ms } for each.
 * @param {{ amounts, ids, categories, scores, flags, ratings }} typedData
 * @returns {Promise<{ sort, groupBy, filter, heatmap }>}
 */
export async function runAll(typedData) {
  const { amounts, ids, categories, scores, flags, ratings, regions, prices, dates } = typedData;

  let t0, t1;

  t0 = performance.now();
  const sortResult = await sortByAmount(amounts, ids);
  t1 = performance.now();
  const sort = { result: sortResult, ms: t1 - t0 };

  t0 = performance.now();
  const groupByResult = await groupByCategory(categories, amounts);
  t1 = performance.now();
  const groupBy = { result: groupByResult, ms: t1 - t0 };

  t0 = performance.now();
  const filterResult = await filterRows(amounts, scores, flags, ratings);
  t1 = performance.now();
  const filter = { result: filterResult, ms: t1 - t0 };

  t0 = performance.now();
  const heatmapResult = await heatmapColors(scores);
  t1 = performance.now();
  const heatmap = { result: heatmapResult, ms: t1 - t0 };

  t0 = performance.now();
  const multiAggResult = await multiAgg(categories, regions, amounts, prices, scores);
  t1 = performance.now();
  const multiAggR = { result: multiAggResult, ms: t1 - t0 };

  t0 = performance.now();
  const runningTotalResult = await runningTotal(amounts, dates);
  t1 = performance.now();
  const runningTotalR = { result: runningTotalResult, ms: t1 - t0 };

  t0 = performance.now();
  const topNResult = await topNPerGroup(categories, amounts, ids);
  t1 = performance.now();
  const topNPerGroupR = { result: topNResult, ms: t1 - t0 };

  return { sort, groupBy, filter, heatmap, multiAgg: multiAggR, runningTotal: runningTotalR, topNPerGroup: topNPerGroupR };
}
