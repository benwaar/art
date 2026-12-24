// compute/testbed/table-worker.js — classic worker script (no imports needed).
// Receives typed-array slices, processes them, posts results back with transferables.

self.onmessage = function (e) {
  const { type } = e.data;

  if (type === 'sort') {
    const { amounts, ids } = e.data;
    const len = amounts.length;
    const indices = new Int32Array(len);
    for (let i = 0; i < len; i++) indices[i] = i;
    quicksortDesc(indices, amounts, 0, len - 1);
    const sortedIds = new Int32Array(len);
    for (let i = 0; i < len; i++) sortedIds[i] = ids[indices[i]];
    self.postMessage({ type: 'sort', sortedIds }, [sortedIds.buffer]);
    return;
  }

  if (type === 'groupBy') {
    const { categories, amounts, numCategories } = e.data;
    const len = categories.length;
    const counts = new Int32Array(numCategories);
    const sums = new Float64Array(numCategories);
    for (let i = 0; i < len; i++) {
      const cat = categories[i];
      counts[cat]++;
      sums[cat] += amounts[i];
    }
    self.postMessage({ type: 'groupBy', counts, sums }, [counts.buffer, sums.buffer]);
    return;
  }

  if (type === 'filter') {
    const { amounts, scores, flags, ratings, start } = e.data;
    const len = amounts.length;
    const tmp = new Int32Array(len);
    let count = 0;
    for (let i = 0; i < len; i++) {
      if (amounts[i] > 500 && scores[i] > 50 && flags[i] === 1 && ratings[i] >= 3) {
        tmp[count++] = start + i;
      }
    }
    const matchingIndices = tmp.slice(0, count);
    self.postMessage({ type: 'filter', matchingIndices }, [matchingIndices.buffer]);
    return;
  }

  if (type === 'multiAgg') {
    const { categories, regions, amounts, prices, scores, numCats, numRegions } = e.data;
    const numGroups = numCats * numRegions;
    const len = categories.length;
    const counts     = new Int32Array(numGroups);
    const sumAmounts = new Float64Array(numGroups);
    const sumPrices  = new Float64Array(numGroups);
    const maxScores  = new Float64Array(numGroups);
    for (let g = 0; g < numGroups; g++) maxScores[g] = -Infinity;
    for (let i = 0; i < len; i++) {
      const g = categories[i] * numRegions + regions[i];
      counts[g]++;
      sumAmounts[g] += amounts[i];
      sumPrices[g]  += prices[i];
      if (scores[i] > maxScores[g]) maxScores[g] = scores[i];
    }
    self.postMessage({ type: 'multiAgg', counts, sumAmounts, sumPrices, maxScores },
      [counts.buffer, sumAmounts.buffer, sumPrices.buffer, maxScores.buffer]);
    return;
  }

  if (type === 'runningTotal') {
    const { amounts, dates } = e.data;
    const len = amounts.length;
    const indices = new Int32Array(len);
    for (let i = 0; i < len; i++) indices[i] = i;
    // sort indices by date ascending (typed sort via temp array)
    const indicesArr = Array.from(indices);
    indicesArr.sort((a, b) => dates[a] - dates[b]);
    const sortedAmounts = new Float64Array(len);
    const sortedDates   = new Int32Array(len);
    for (let i = 0; i < len; i++) {
      sortedAmounts[i] = amounts[indicesArr[i]];
      sortedDates[i]   = dates[indicesArr[i]];
    }
    self.postMessage({ type: 'runningTotal', sortedAmounts, sortedDates },
      [sortedAmounts.buffer, sortedDates.buffer]);
    return;
  }

  if (type === 'topNPerGroup') {
    const { categories, amounts, ids, topN, numCats } = e.data;
    const len = categories.length;
    const topIds     = new Int32Array(numCats * topN).fill(-1);
    const topAmounts = new Float64Array(numCats * topN).fill(-Infinity);
    for (let i = 0; i < len; i++) {
      const cat  = categories[i];
      const base = cat * topN;
      const amt  = amounts[i];
      // find the minimum slot in this category's top-N
      let minIdx = 0;
      let minAmt = topAmounts[base];
      for (let k = 1; k < topN; k++) {
        if (topAmounts[base + k] < minAmt) { minAmt = topAmounts[base + k]; minIdx = k; }
      }
      if (amt > minAmt) {
        topAmounts[base + minIdx] = amt;
        topIds[base + minIdx]     = ids[i];
      }
    }
    self.postMessage({ type: 'topNPerGroup', topIds, topAmounts },
      [topIds.buffer, topAmounts.buffer]);
    return;
  }

  if (type === 'heatmap') {
    const { scores, minScore, maxScore } = e.data;
    const len = scores.length;
    const range = (maxScore - minScore) || 1;
    const colors = new Uint8Array(len * 4);
    for (let i = 0; i < len; i++) {
      const t = Math.max(0, Math.min(1, (scores[i] - minScore) / range));
      const off = i * 4;
      if (t <= 0.5) {
        const f = t * 2;
        colors[off]     = 0;
        colors[off + 1] = Math.round(f * 255);
        colors[off + 2] = Math.round((1 - f) * 255);
      } else {
        const f = (t - 0.5) * 2;
        colors[off]     = Math.round(f * 255);
        colors[off + 1] = Math.round((1 - f) * 255);
        colors[off + 2] = 0;
      }
      colors[off + 3] = 255;
    }
    self.postMessage({ type: 'heatmap', colors }, [colors.buffer]);
    return;
  }
};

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
