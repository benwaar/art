// compute/testbed/table-wasm-worker.js — module worker for WASM-backed table ops.
// Loaded as a module worker by table-wasm-workers.js.
// Receives { type, wasmPkg, ...data } — wasmPkg selects 'pkg' (scalar) or 'pkg-simd'.

// Dynamically import the WASM package based on what the host requests.
// The host passes wasmPkg once in the first message; we cache the module.
let _wasmFns = null;
let _wasmPkg = null;

async function ensureWasm(wasmPkg) {
  if (_wasmFns && _wasmPkg === wasmPkg) return _wasmFns;
  _wasmPkg = wasmPkg;

  const pkgPath = wasmPkg === 'pkg-simd'
    ? new URL('../wasm/pkg-simd/compute_wasm.js', import.meta.url)
    : new URL('../wasm/pkg/compute_wasm.js', import.meta.url);

  const mod = await import(pkgPath.href);
  await mod.default(); // init()

  _wasmFns = mod;
  return mod;
}

// ─── helpers ─────────────────────────────────────────────────────────────────

function unpackGroupBy(flat, numCategories) {
  const counts   = new Int32Array(numCategories);
  const sums     = new Float64Array(numCategories);
  for (let c = 0; c < numCategories; c++) {
    counts[c] = flat[c * 2];
    sums[c]   = flat[c * 2 + 1];
  }
  return { counts, sums };
}

// ─── message handler ─────────────────────────────────────────────────────────

self.onmessage = async function (e) {
  const { type, wasmPkg } = e.data;
  const fns = await ensureWasm(wasmPkg || 'pkg');

  if (type === 'sort') {
    const { amounts, ids } = e.data;
    const sortedIds = fns.table_sort_by_amount(amounts, ids);
    self.postMessage({ type: 'sort', sortedIds }, [sortedIds.buffer]);
    return;
  }

  if (type === 'groupBy') {
    const { categories, amounts, numCategories } = e.data;
    const useSIMD = wasmPkg === 'pkg-simd' && typeof fns.table_group_by_simd === 'function';
    const flat = useSIMD
      ? fns.table_group_by_simd(categories, amounts, numCategories)
      : fns.table_group_by(categories, amounts, numCategories);
    const { counts, sums } = unpackGroupBy(flat, numCategories);
    self.postMessage({ type: 'groupBy', counts, sums }, [counts.buffer, sums.buffer]);
    return;
  }

  if (type === 'filter') {
    const { amounts, scores, flags, ratings, chunkStart } = e.data;
    const useSIMD = wasmPkg === 'pkg-simd' && typeof fns.table_filter_simd === 'function';
    const localIndices = useSIMD
      ? fns.table_filter_simd(amounts, scores, flags, ratings)
      : fns.table_filter(amounts, scores, flags, ratings);

    // Adjust to global row indices
    const matchingIndices = new Int32Array(localIndices.length);
    for (let i = 0; i < localIndices.length; i++) {
      matchingIndices[i] = chunkStart + localIndices[i];
    }
    self.postMessage({ type: 'filter', matchingIndices }, [matchingIndices.buffer]);
    return;
  }

  if (type === 'heatmap') {
    const { scores, minScore, maxScore } = e.data;
    const useSIMD = wasmPkg === 'pkg-simd' && typeof fns.table_heatmap_simd === 'function';
    const colors = useSIMD
      ? fns.table_heatmap_simd(scores, minScore, maxScore)
      : fns.table_heatmap(scores, minScore, maxScore);
    self.postMessage({ type: 'heatmap', colors }, [colors.buffer]);
    return;
  }

  if (type === 'multiAgg') {
    const { categories, regions, amounts, prices, scores, numCats, numRegions } = e.data;
    const flat = fns.table_multi_agg(categories, regions, amounts, prices, scores, numCats, numRegions);
    // Unpack into partial sums for main-thread merge
    const numGroups  = numCats * numRegions;
    const counts     = new Int32Array(numGroups);
    const sumAmounts = new Float64Array(numGroups);
    const sumPrices  = new Float64Array(numGroups);
    const maxScores  = new Float64Array(numGroups);
    for (let g = 0; g < numGroups; g++) {
      const base    = g * 4;
      counts[g]     = flat[base];
      sumAmounts[g] = flat[base + 1];
      sumPrices[g]  = flat[base + 2];
      maxScores[g]  = flat[base + 3];
    }
    self.postMessage(
      { type: 'multiAgg', counts, sumAmounts, sumPrices, maxScores },
      [counts.buffer, sumAmounts.buffer, sumPrices.buffer, maxScores.buffer],
    );
    return;
  }

  if (type === 'runningTotal') {
    const { amounts, dates } = e.data;
    const cumSums = fns.table_running_total(amounts, dates);
    self.postMessage({ type: 'runningTotal', cumSums }, [cumSums.buffer]);
    return;
  }

  if (type === 'topNPerGroup') {
    const { categories, amounts, ids, topN, numCats } = e.data;
    const topNResult = fns.table_top_n_per_group(categories, amounts, ids, topN, numCats);
    self.postMessage({ type: 'topNPerGroup', topN: topNResult }, [topNResult.buffer]);
    return;
  }
};
