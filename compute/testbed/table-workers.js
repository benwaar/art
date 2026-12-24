// compute/testbed/table-workers.js — Web Workers implementation for Phase 3 table benchmarks.
// Tiles work across navigator.hardwareConcurrency workers; results identical to table-algos.js.

const WORKER_URL = new URL('./table-worker.js', import.meta.url).href;

let _pool = null;

function getPool() {
  if (_pool) return _pool;
  const n = navigator.hardwareConcurrency || 4;
  _pool = Array.from({ length: n }, () => new Worker(WORKER_URL));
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

export async function sortByAmount(amounts, ids) {
  const pool = getPool();
  const ranges = tileRanges(ids.length, pool.length);

  const results = await Promise.all(ranges.map((range, wi) => {
    const { start, end } = range;
    const amtsSlice = amounts.slice(start, end);
    const idsSlice  = ids.slice(start, end);
    return dispatch(pool[wi], {
      type: 'sort', amounts: amtsSlice, ids: idsSlice,
    }, [amtsSlice.buffer, idsSlice.buffer]);
  }));

  const sortedChunks = results.map(r => r.sortedIds);
  return kWayMergeDesc(sortedChunks, amounts);
}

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

export async function groupByCategory(categories, amounts, numCategories = 50) {
  const pool   = getPool();
  const ranges = tileRanges(categories.length, pool.length);

  const results = await Promise.all(ranges.map((range, wi) => {
    const { start, end } = range;
    const catSlice = categories.slice(start, end);
    const amtSlice = amounts.slice(start, end);
    return dispatch(pool[wi], {
      type: 'groupBy', categories: catSlice, amounts: amtSlice, numCategories,
    }, [catSlice.buffer, amtSlice.buffer]);
  }));

  const counts = new Int32Array(numCategories);
  const sums   = new Float64Array(numCategories);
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

export async function filterRows(amounts, scores, flags, ratings) {
  const pool   = getPool();
  const n      = amounts.length;
  const ranges = tileRanges(n, pool.length);

  const results = await Promise.all(ranges.map((range, wi) => {
    const { start, end } = range;
    const amtSlice = amounts.slice(start, end);
    const scrSlice = scores.slice(start, end);
    const flgSlice = flags.slice(start, end);
    const rtnSlice = ratings.slice(start, end);
    return dispatch(pool[wi], {
      type: 'filter', amounts: amtSlice, scores: scrSlice,
      flags: flgSlice, ratings: rtnSlice, start,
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

export async function heatmapColors(scores, minScore = 0, maxScore = 100) {
  const pool   = getPool();
  const n      = scores.length;
  const ranges = tileRanges(n, pool.length);

  const results = await Promise.all(ranges.map((range, wi) => {
    const { start, end } = range;
    const scrSlice = scores.slice(start, end);
    return dispatch(pool[wi], {
      type: 'heatmap', scores: scrSlice, minScore, maxScore,
    }, [scrSlice.buffer]);
  }));

  const out = new Uint8Array(n * 4);
  let off = 0;
  for (let i = 0; i < ranges.length; i++) {
    const len = ranges[i].end - ranges[i].start;
    out.set(results[i].colors, off);
    off += len * 4;
  }
  return out;
}

export async function runAll(typedData) {
  const { amounts, ids, categories, scores, flags, ratings } = typedData;
  const r = {};
  let t0;

  t0 = performance.now();
  r.sort = { result: await sortByAmount(amounts, ids), ms: performance.now() - t0 };

  t0 = performance.now();
  r.groupBy = { result: await groupByCategory(categories, amounts), ms: performance.now() - t0 };

  t0 = performance.now();
  r.filter = { result: await filterRows(amounts, scores, flags, ratings), ms: performance.now() - t0 };

  t0 = performance.now();
  r.heatmap = { result: await heatmapColors(scores), ms: performance.now() - t0 };

  return r;
}
