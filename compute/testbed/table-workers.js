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

export async function multiAgg(categories, regions, amounts, prices, scores, numCats = 50, numRegions = 8) {
  const pool      = getPool();
  const n         = categories.length;
  const ranges    = tileRanges(n, pool.length);
  const numGroups = numCats * numRegions;

  const results = await Promise.all(ranges.map((range, wi) => {
    const { start, end } = range;
    const catSlice = categories.slice(start, end);
    const regSlice = regions.slice(start, end);
    const amtSlice = amounts.slice(start, end);
    const priSlice = prices.slice(start, end);
    const scrSlice = scores.slice(start, end);
    return dispatch(pool[wi], {
      type: 'multiAgg', categories: catSlice, regions: regSlice,
      amounts: amtSlice, prices: priSlice, scores: scrSlice,
      numCats, numRegions,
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
    avgPrices[g] = counts[g] > 0 ? sumPrices[g] / counts[g] : 0;
  }
  return { counts, sumAmounts, avgPrices, maxScores };
}

export async function runningTotal(amounts, dates) {
  const pool   = getPool();
  const n      = amounts.length;
  const ranges = tileRanges(n, pool.length);

  const results = await Promise.all(ranges.map((range, wi) => {
    const { start, end } = range;
    const amtSlice = amounts.slice(start, end);
    const datSlice = dates.slice(start, end);
    return dispatch(pool[wi], {
      type: 'runningTotal', amounts: amtSlice, dates: datSlice,
    }, [amtSlice.buffer, datSlice.buffer]);
  }));

  // k-way merge of worker-sorted chunks (ascending by date)
  const chunks = results.map(r => ({ amounts: r.sortedAmounts, dates: r.sortedDates }));
  const ptrs   = new Int32Array(chunks.length);
  const merged = new Float64Array(n);
  for (let out = 0; out < n; out++) {
    let bestChunk = -1;
    let bestDate  = Infinity;
    for (let ci = 0; ci < chunks.length; ci++) {
      if (ptrs[ci] < chunks[ci].dates.length) {
        const d = chunks[ci].dates[ptrs[ci]];
        if (d < bestDate) { bestDate = d; bestChunk = ci; }
      }
    }
    merged[out] = chunks[bestChunk].amounts[ptrs[bestChunk]++];
  }

  // Sequential cumulative sum — must stay on main thread
  const result = new Float64Array(n);
  let running = 0;
  for (let i = 0; i < n; i++) {
    running   += merged[i];
    result[i]  = running;
  }
  return result;
}

export async function topNPerGroup(categories, amounts, ids, topN = 10, numCats = 50) {
  const pool   = getPool();
  const n      = categories.length;
  const ranges = tileRanges(n, pool.length);

  const results = await Promise.all(ranges.map((range, wi) => {
    const { start, end } = range;
    const catSlice = categories.slice(start, end);
    const amtSlice = amounts.slice(start, end);
    const idSlice  = ids.slice(start, end);
    return dispatch(pool[wi], {
      type: 'topNPerGroup', categories: catSlice, amounts: amtSlice, ids: idSlice,
      topN, numCats,
    }, [catSlice.buffer, amtSlice.buffer, idSlice.buffer]);
  }));

  // Merge: for each category collect all worker candidates, sort desc, keep top-N
  const finalIds = new Int32Array(numCats * topN).fill(-1);
  for (let cat = 0; cat < numCats; cat++) {
    const base       = cat * topN;
    const candidates = [];
    for (const r of results) {
      for (let k = 0; k < topN; k++) {
        const slot = base + k;
        if (r.topIds[slot] !== -1) candidates.push({ id: r.topIds[slot], amt: r.topAmounts[slot] });
      }
    }
    candidates.sort((a, b) => b.amt - a.amt);
    const take = Math.min(topN, candidates.length);
    for (let k = 0; k < take; k++) finalIds[base + k] = candidates[k].id;
  }
  return finalIds;
}

export async function runAll(typedData) {
  const { amounts, ids, categories, scores, flags, ratings,
          regions, prices, dates } = typedData;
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

  t0 = performance.now();
  r.multiAgg = { result: await multiAgg(categories, regions, amounts, prices, scores), ms: performance.now() - t0 };

  t0 = performance.now();
  r.runningTotal = { result: await runningTotal(amounts, dates), ms: performance.now() - t0 };

  t0 = performance.now();
  r.topNPerGroup = { result: await topNPerGroup(categories, amounts, ids), ms: performance.now() - t0 };

  return r;
}
