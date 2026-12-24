// compute/testbed/table-gpu.js — WebGPU compute shader implementations for Phase 3 table benchmarks.
// ES module, no external deps.

// ---------------------------------------------------------------------------
// WGSL shaders
// ---------------------------------------------------------------------------

const SORT_WGSL = /* wgsl */`
struct Params { k: u32, j: u32, n: u32, _pad: u32 }

@group(0) @binding(0) var<storage, read_write> keys: array<f32>;
@group(0) @binding(1) var<storage, read_write> vals: array<i32>;
@group(0) @binding(2) var<uniform> p: Params;

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  if (i >= p.n) { return; }
  let ixj = i ^ p.j;
  if (ixj <= i || ixj >= p.n) { return; }
  // Descending: (i & k)==0 → this half sorts descending (larger → smaller index)
  let want_desc = (i & p.k) == 0u;
  let swap = select(keys[i] > keys[ixj], keys[i] < keys[ixj], want_desc);
  if (swap) {
    let tk = keys[i]; keys[i] = keys[ixj]; keys[ixj] = tk;
    let tv = vals[i]; vals[i] = vals[ixj]; vals[ixj] = tv;
  }
}
`;

// Pass 1: each workgroup processes a contiguous chunk, accumulates into shared mem atomics,
// writes one partial result per (workgroup, category) pair.
// Amounts truncated to i32 for atomic accumulation (values ~0-4000, safe for i32 total).
const GROUP_PASS1_WGSL = /* wgsl */`
struct Params { n: u32, num_cats: u32, rows_per_wg: u32, num_wgs: u32 }

@group(0) @binding(0) var<storage, read> categories: array<i32>;
@group(0) @binding(1) var<storage, read> amounts: array<f32>;
@group(0) @binding(2) var<storage, read_write> partial_counts: array<u32>;
@group(0) @binding(3) var<storage, read_write> partial_sums: array<i32>;
@group(0) @binding(4) var<uniform> p: Params;

var<workgroup> wg_counts: array<atomic<u32>, 50>;
var<workgroup> wg_sums:   array<atomic<i32>, 50>;

@compute @workgroup_size(256)
fn main(
  @builtin(workgroup_id)       wid: vec3<u32>,
  @builtin(local_invocation_id) lid: vec3<u32>,
) {
  if (lid.x < p.num_cats) {
    atomicStore(&wg_counts[lid.x], 0u);
    atomicStore(&wg_sums[lid.x], 0);
  }
  workgroupBarrier();

  let start = wid.x * p.rows_per_wg;
  let end   = min(start + p.rows_per_wg, p.n);
  var row = start + lid.x;
  while (row < end) {
    let cat = u32(categories[row]);
    if (cat < p.num_cats) {
      atomicAdd(&wg_counts[cat], 1u);
      atomicAdd(&wg_sums[cat],   i32(amounts[row]));
    }
    row += 256u;
  }
  workgroupBarrier();

  if (lid.x < p.num_cats) {
    let base = wid.x * p.num_cats + lid.x;
    partial_counts[base] = atomicLoad(&wg_counts[lid.x]);
    partial_sums[base]   = atomicLoad(&wg_sums[lid.x]);
  }
}
`;

// Pass 2: single workgroup sums all partial results (num_cats ≤ 256 threads each handle one cat).
const GROUP_PASS2_WGSL = /* wgsl */`
struct Params { num_cats: u32, num_wgs: u32, _pad0: u32, _pad1: u32 }

@group(0) @binding(0) var<storage, read>       partial_counts: array<u32>;
@group(0) @binding(1) var<storage, read>       partial_sums:   array<i32>;
@group(0) @binding(2) var<storage, read_write> out_counts:     array<u32>;
@group(0) @binding(3) var<storage, read_write> out_sums:       array<i32>;
@group(0) @binding(4) var<uniform> p: Params;

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let cat = gid.x;
  if (cat >= p.num_cats) { return; }
  var tc = 0u;
  var ts = 0;
  for (var wg = 0u; wg < p.num_wgs; wg++) {
    tc += partial_counts[wg * p.num_cats + cat];
    ts += partial_sums[wg * p.num_cats + cat];
  }
  out_counts[cat] = tc;
  out_sums[cat]   = ts;
}
`;

// GPU evaluates predicate per row; CPU does prefix-sum + scatter (spec-approved shortcut).
const FILTER_WGSL = /* wgsl */`
struct Params { n: u32, _p0: u32, _p1: u32, _p2: u32 }

@group(0) @binding(0) var<storage, read> amounts:   array<f32>;
@group(0) @binding(1) var<storage, read> scores:    array<f32>;
@group(0) @binding(2) var<storage, read> flags:     array<i32>;
@group(0) @binding(3) var<storage, read> ratings:   array<i32>;
@group(0) @binding(4) var<storage, read_write> out: array<u32>;
@group(0) @binding(5) var<uniform> p: Params;

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  if (i >= p.n) { return; }
  let pass = amounts[i] > 500.0 && scores[i] > 50.0 && flags[i] == 1 && ratings[i] >= 3;
  out[i] = select(0u, 1u, pass);
}
`;

// Per-element colour mapping: blue(0) → green(50) → red(100).
// Output packed as RGBA u32 (little-endian: R in low byte).
const HEATMAP_WGSL = /* wgsl */`
struct Params { n: u32, min_score: f32, max_score: f32, _pad: u32 }

@group(0) @binding(0) var<storage, read>       scores:   array<f32>;
@group(0) @binding(1) var<storage, read_write> out_rgba: array<u32>;
@group(0) @binding(2) var<uniform> p: Params;

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  if (i >= p.n) { return; }
  let range = p.max_score - p.min_score;
  let t = clamp((scores[i] - p.min_score) / max(range, 0.0001), 0.0, 1.0);
  var r: u32; var g: u32; var b: u32;
  if (t <= 0.5) {
    let f = t * 2.0;
    r = 0u; g = u32(f * 255.0); b = u32((1.0 - f) * 255.0);
  } else {
    let f = (t - 0.5) * 2.0;
    r = u32(f * 255.0); g = u32((1.0 - f) * 255.0); b = 0u;
  }
  out_rgba[i] = r | (g << 8u) | (b << 16u) | (255u << 24u);
}
`;

// ---------------------------------------------------------------------------
// Module state
// ---------------------------------------------------------------------------

let _device = null;
const _pipelines = {};

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function _nextPow2(n) {
  let p = 1;
  while (p < n) p <<= 1;
  return p;
}

/** Create a mapped storage buffer initialised with data. */
function _storageUpload(device, typedArray, extraUsage = 0) {
  const buf = device.createBuffer({
    size: Math.max(typedArray.byteLength, 4),
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | extraUsage,
    mappedAtCreation: true,
  });
  new typedArray.constructor(buf.getMappedRange()).set(typedArray);
  buf.unmap();
  return buf;
}

/** Create an empty storage buffer (read_write). */
function _storageEmpty(device, byteSize, extraUsage = 0) {
  return device.createBuffer({
    size: Math.max(byteSize, 4),
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | extraUsage,
  });
}

/** Create a uniform buffer from a 16-byte ArrayBuffer. */
function _uniformBuf(device, arrayBuffer) {
  const buf = device.createBuffer({
    size: arrayBuffer.byteLength,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    mappedAtCreation: true,
  });
  new Uint8Array(buf.getMappedRange()).set(new Uint8Array(arrayBuffer));
  buf.unmap();
  return buf;
}

/** Build a 16-byte param block. Each field: { type: 'u32'|'f32', value }. */
function _params(fields) {
  const buf = new ArrayBuffer(16);
  const dv = new DataView(buf);
  fields.forEach(({ type, value }, i) => {
    if (type === 'f32') dv.setFloat32(i * 4, value, true);
    else                dv.setUint32(i * 4, value >>> 0, true);
  });
  return buf;
}

/** Read back byteLength bytes from buf into a new TypedArray instance. */
async function _readBack(device, buf, byteLength, TypedArray) {
  const staging = device.createBuffer({
    size: byteLength,
    usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
  });
  const enc = device.createCommandEncoder();
  enc.copyBufferToBuffer(buf, 0, staging, 0, byteLength);
  device.queue.submit([enc.finish()]);
  await staging.mapAsync(GPUMapMode.READ);
  const copy = new TypedArray(staging.getMappedRange().slice(0));
  staging.unmap();
  staging.destroy();
  return copy;
}

/** Compile a compute pipeline with auto bind-group layout. */
function _pipeline(device, wgsl, label) {
  const module = device.createShaderModule({ code: wgsl, label });
  return device.createComputePipeline({
    layout: 'auto',
    compute: { module, entryPoint: 'main' },
    label,
  });
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Request a WebGPU adapter + device and compile all pipelines.
 * Must be called once before any other function.
 */
export async function init() {
  if (!navigator.gpu) throw new Error('WebGPU not available (navigator.gpu is undefined)');
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error('No WebGPU adapter available');
  _device = await adapter.requestDevice();

  _pipelines.sort       = _pipeline(_device, SORT_WGSL,         'sort');
  _pipelines.groupPass1 = _pipeline(_device, GROUP_PASS1_WGSL,  'group-pass1');
  _pipelines.groupPass2 = _pipeline(_device, GROUP_PASS2_WGSL,  'group-pass2');
  _pipelines.filter     = _pipeline(_device, FILTER_WGSL,       'filter');
  _pipelines.heatmap    = _pipeline(_device, HEATMAP_WGSL,      'heatmap');
}

/**
 * Sort ids by their corresponding amounts, descending.
 * Uses bitonic sort on GPU. Amounts converted f64→f32 (acceptable precision loss).
 * @param {Float64Array|Float32Array} amounts
 * @param {Int32Array} ids
 * @returns {Promise<Int32Array>}
 */
export async function sortByAmount(amounts, ids) {
  const n = ids.length;
  const paddedN = _nextPow2(n);

  // Build f32 key/i32 val arrays. Key = amount[ids[i]], padded with -Inf.
  const keysF32 = new Float32Array(paddedN).fill(-Infinity);
  const valsI32 = new Int32Array(paddedN);
  for (let i = 0; i < n; i++) {
    keysF32[i] = amounts[ids[i]];
    valsI32[i] = ids[i];
  }

  const keysBuf = _storageUpload(_device, keysF32);
  const valsBuf = _storageUpload(_device, valsI32);

  // Batch all bitonic passes into a single command encoder.
  const enc = _device.createCommandEncoder();
  const paramBufs = [];

  for (let k = 2; k <= paddedN; k <<= 1) {
    for (let j = k >> 1; j >= 1; j >>= 1) {
      const pBuf = _uniformBuf(_device, _params([
        { type: 'u32', value: k },
        { type: 'u32', value: j },
        { type: 'u32', value: paddedN },
        { type: 'u32', value: 0 },
      ]));
      paramBufs.push(pBuf);

      const bg = _device.createBindGroup({
        layout: _pipelines.sort.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: keysBuf } },
          { binding: 1, resource: { buffer: valsBuf } },
          { binding: 2, resource: { buffer: pBuf } },
        ],
      });
      const pass = enc.beginComputePass();
      pass.setPipeline(_pipelines.sort);
      pass.setBindGroup(0, bg);
      pass.dispatchWorkgroups(Math.ceil(paddedN / 256));
      pass.end();
    }
  }

  _device.queue.submit([enc.finish()]);

  const result = await _readBack(_device, valsBuf, n * 4, Int32Array);

  keysBuf.destroy();
  valsBuf.destroy();
  for (const b of paramBufs) b.destroy();

  return result;
}

/**
 * Group rows by category, computing count / sum / average per group.
 * Two-pass GPU reduce. Sums are integer-truncated (amounts ~0–4000, safe for i32).
 * @param {Int32Array} categories
 * @param {Float64Array|Float32Array} amounts
 * @param {number} numCategories
 * @returns {Promise<{ counts: Int32Array, sums: Float64Array, averages: Float64Array }>}
 */
export async function groupByCategory(categories, amounts, numCategories = 50) {
  const n = categories.length;
  const WG_SIZE = 256;
  // ~200 workgroups — keep partial buffer small while still parallelising well
  const numWgs = Math.max(1, Math.ceil(n / (WG_SIZE * 4)));
  const rowsPerWg = Math.ceil(n / numWgs);

  // Convert f64 → f32 for GPU
  const amountsF32 = new Float32Array(n);
  for (let i = 0; i < n; i++) amountsF32[i] = amounts[i];

  const catBuf = _storageUpload(_device, categories);
  const amtBuf = _storageUpload(_device, amountsF32);

  const partialSize = numWgs * numCategories * 4;
  const partialCountsBuf = _storageEmpty(_device, partialSize);
  const partialSumsBuf   = _storageEmpty(_device, partialSize);

  const p1Buf = _uniformBuf(_device, _params([
    { type: 'u32', value: n },
    { type: 'u32', value: numCategories },
    { type: 'u32', value: rowsPerWg },
    { type: 'u32', value: numWgs },
  ]));

  const bg1 = _device.createBindGroup({
    layout: _pipelines.groupPass1.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: catBuf } },
      { binding: 1, resource: { buffer: amtBuf } },
      { binding: 2, resource: { buffer: partialCountsBuf } },
      { binding: 3, resource: { buffer: partialSumsBuf } },
      { binding: 4, resource: { buffer: p1Buf } },
    ],
  });

  const enc1 = _device.createCommandEncoder();
  const pass1 = enc1.beginComputePass();
  pass1.setPipeline(_pipelines.groupPass1);
  pass1.setBindGroup(0, bg1);
  pass1.dispatchWorkgroups(numWgs);
  pass1.end();
  _device.queue.submit([enc1.finish()]);

  // --- Pass 2 ---
  const outCountsBuf = _storageEmpty(_device, numCategories * 4);
  const outSumsBuf   = _storageEmpty(_device, numCategories * 4);

  const p2Buf = _uniformBuf(_device, _params([
    { type: 'u32', value: numCategories },
    { type: 'u32', value: numWgs },
    { type: 'u32', value: 0 },
    { type: 'u32', value: 0 },
  ]));

  const bg2 = _device.createBindGroup({
    layout: _pipelines.groupPass2.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: partialCountsBuf } },
      { binding: 1, resource: { buffer: partialSumsBuf } },
      { binding: 2, resource: { buffer: outCountsBuf } },
      { binding: 3, resource: { buffer: outSumsBuf } },
      { binding: 4, resource: { buffer: p2Buf } },
    ],
  });

  const enc2 = _device.createCommandEncoder();
  const pass2 = enc2.beginComputePass();
  pass2.setPipeline(_pipelines.groupPass2);
  pass2.setBindGroup(0, bg2);
  pass2.dispatchWorkgroups(1);
  pass2.end();
  _device.queue.submit([enc2.finish()]);

  const rawCounts = await _readBack(_device, outCountsBuf, numCategories * 4, Uint32Array);
  const rawSums   = await _readBack(_device, outSumsBuf,   numCategories * 4, Int32Array);

  catBuf.destroy(); amtBuf.destroy();
  partialCountsBuf.destroy(); partialSumsBuf.destroy();
  outCountsBuf.destroy(); outSumsBuf.destroy();
  p1Buf.destroy(); p2Buf.destroy();

  const counts   = new Int32Array(numCategories);
  const sums     = new Float64Array(numCategories);
  const averages = new Float64Array(numCategories);
  for (let i = 0; i < numCategories; i++) {
    counts[i]   = rawCounts[i];
    sums[i]     = rawSums[i];
    averages[i] = counts[i] > 0 ? sums[i] / counts[i] : 0;
  }
  return { counts, sums, averages };
}

/**
 * Filter rows where: amount > 500 AND score > 50 AND flag === 1 AND rating >= 3.
 * GPU evaluates predicate; CPU does the prefix-sum compaction.
 * @param {Float64Array|Float32Array} amounts
 * @param {Float64Array|Float32Array} scores
 * @param {Uint8Array|Int32Array} flags
 * @param {Int32Array} ratings
 * @returns {Promise<{ matchingIndices: Int32Array, count: number }>}
 */
export async function filterRows(amounts, scores, flags, ratings) {
  const n = amounts.length;

  // Convert f64 → f32 and ensure flags is i32
  const amountsF32 = new Float32Array(n);
  const scoresF32  = new Float32Array(n);
  const flagsI32   = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    amountsF32[i] = amounts[i];
    scoresF32[i]  = scores[i];
    flagsI32[i]   = flags[i];
  }

  const amtBuf = _storageUpload(_device, amountsF32);
  const scrBuf = _storageUpload(_device, scoresF32);
  const flgBuf = _storageUpload(_device, flagsI32);
  const ratBuf = _storageUpload(_device, ratings instanceof Int32Array ? ratings : new Int32Array(ratings));
  const outBuf = _storageEmpty(_device, n * 4);

  const pBuf = _uniformBuf(_device, _params([
    { type: 'u32', value: n },
    { type: 'u32', value: 0 },
    { type: 'u32', value: 0 },
    { type: 'u32', value: 0 },
  ]));

  const bg = _device.createBindGroup({
    layout: _pipelines.filter.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: amtBuf } },
      { binding: 1, resource: { buffer: scrBuf } },
      { binding: 2, resource: { buffer: flgBuf } },
      { binding: 3, resource: { buffer: ratBuf } },
      { binding: 4, resource: { buffer: outBuf } },
      { binding: 5, resource: { buffer: pBuf } },
    ],
  });

  const enc = _device.createCommandEncoder();
  const pass = enc.beginComputePass();
  pass.setPipeline(_pipelines.filter);
  pass.setBindGroup(0, bg);
  pass.dispatchWorkgroups(Math.ceil(n / 256));
  pass.end();
  _device.queue.submit([enc.finish()]);

  const gpuFlags = await _readBack(_device, outBuf, n * 4, Uint32Array);

  amtBuf.destroy(); scrBuf.destroy(); flgBuf.destroy();
  ratBuf.destroy(); outBuf.destroy(); pBuf.destroy();

  // CPU compaction (prefix-sum + scatter)
  let count = 0;
  for (let i = 0; i < n; i++) count += gpuFlags[i];

  const matchingIndices = new Int32Array(count);
  let j = 0;
  for (let i = 0; i < n; i++) {
    if (gpuFlags[i]) matchingIndices[j++] = i;
  }
  return { matchingIndices, count };
}

/**
 * Map scores to RGBA heatmap colours: blue(0) → green(50) → red(100).
 * @param {Float64Array|Float32Array} scores
 * @param {number} minScore
 * @param {number} maxScore
 * @returns {Promise<Uint8Array>}  RGBA packed, length = scores.length * 4
 */
export async function heatmapColors(scores, minScore = 0, maxScore = 100) {
  const n = scores.length;

  const scoresF32 = new Float32Array(n);
  for (let i = 0; i < n; i++) scoresF32[i] = scores[i];

  const scrBuf = _storageUpload(_device, scoresF32);
  const outBuf = _storageEmpty(_device, n * 4);

  const pBuf = _uniformBuf(_device, _params([
    { type: 'u32', value: n },
    { type: 'f32', value: minScore },
    { type: 'f32', value: maxScore },
    { type: 'u32', value: 0 },
  ]));

  const bg = _device.createBindGroup({
    layout: _pipelines.heatmap.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: scrBuf } },
      { binding: 1, resource: { buffer: outBuf } },
      { binding: 2, resource: { buffer: pBuf } },
    ],
  });

  const enc = _device.createCommandEncoder();
  const pass = enc.beginComputePass();
  pass.setPipeline(_pipelines.heatmap);
  pass.setBindGroup(0, bg);
  pass.dispatchWorkgroups(Math.ceil(n / 256));
  pass.end();
  _device.queue.submit([enc.finish()]);

  const packedRGBA = await _readBack(_device, outBuf, n * 4, Uint32Array);

  scrBuf.destroy(); outBuf.destroy(); pBuf.destroy();

  // Reinterpret packed u32 as Uint8Array (RGBA bytes in memory order)
  return new Uint8Array(packedRGBA.buffer);
}

/**
 * Run all 4 algorithms against typed data from generateTypedData().
 * @param {{ amounts, ids, categories, scores, flags, ratings }} typedData
 * @returns {Promise<{ sort, groupBy, filter, heatmap }>} each { result, ms }
 */
export async function runAll(typedData) {
  const { amounts, ids, categories, scores, flags, ratings } = typedData;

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

  return { sort, groupBy, filter, heatmap };
}

/**
 * No-op: allow GC to collect the device.
 * Calling device.destroy() would block future adapter requests.
 */
export function dispose() {}
