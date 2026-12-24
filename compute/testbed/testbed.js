// compute/testbed/testbed.js — wires all 8 renderers for both effects.
import { renderCPU } from './baseline-cpu.js';
import { timeSync, renderBadge } from '../timing.js';

const $ = (id) => document.getElementById(id);

const ENGINES = [
  { id: 'cpu',              label: 'CPU (JS)' },
  { id: 'workers',          label: 'Web Workers' },
  { id: 'wasm',             label: 'WASM (Rust)' },
  { id: 'wasm-workers',     label: 'WASM + Workers' },
  { id: 'wasm-simd',        label: 'WASM + SIMD' },
  { id: 'wasm-simd-workers',label: 'WASM + SIMD + Workers' },
  { id: 'gl',               label: 'WebGL2 (fragment shader)' },
  { id: 'gpu',              label: 'WebGPU (compute shader)' },
];

function buildGrid(containerId, prefix) {
  const grid = $(containerId);
  for (const e of ENGINES) {
    const slot = document.createElement('div');
    slot.className = 'canvas-slot';
    slot.id = `${prefix}-slot-${e.id}`;
    slot.innerHTML = `<h3>${e.label}</h3><div class="placeholder" id="${prefix}-ph-${e.id}">Click Render all</div><canvas id="${prefix}-c-${e.id}"></canvas>`;
    grid.appendChild(slot);
  }
}

buildGrid('grid-noise', 'nn');
buildGrid('grid-refract', 'rf');

function revealCanvas(prefix, id) {
  const ph = $(`${prefix}-ph-${id}`);
  const c = $(`${prefix}-c-${id}`);
  if (ph) ph.style.display = 'none';
  if (c) c.style.display = 'block';
}

// ==== Tab switching ====

const tabs = document.querySelectorAll('.effect-tabs button');
tabs.forEach(btn => btn.addEventListener('click', () => {
  tabs.forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  document.querySelectorAll('.effect-section').forEach(s => s.classList.remove('active'));
  $(`section-${btn.dataset.effect}`).classList.add('active');
}));

// ==== Natural Noise ====

let nnSourceImageData = null;
let nnSourceCanvas = null;
const nnRenderers = {};

function getNoiseParams() {
  return {
    transferFn: $('tfn').value,
    bands: Number($('bands').value),
    steepness: Number($('steepness').value),
    cycles: Number($('cycles').value),
    gamma: Number($('gamma').value),
  };
}

async function loadNoiseImage() {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = '../../natural-noise/code/img1.png'; });
  nnSourceCanvas = document.createElement('canvas');
  nnSourceCanvas.width = img.width; nnSourceCanvas.height = img.height;
  const ctx = nnSourceCanvas.getContext('2d');
  ctx.drawImage(img, 0, 0);
  nnSourceImageData = ctx.getImageData(0, 0, img.width, img.height);
}

async function initNoiseRenderers() {
  const loaders = {
    workers: () => import('../../natural-noise/code/nn-renderer-workers.js'),
    wasm:    () => import('../../natural-noise/code/nn-renderer-wasm.js'),
    'wasm-workers': () => import('../../natural-noise/code/nn-renderer-wasm-workers.js'),
    'wasm-simd':    () => import('../../natural-noise/code/nn-renderer-wasm-simd.js'),
    'wasm-simd-workers': () => import('../../natural-noise/code/nn-renderer-wasm-simd-workers.js'),
  };
  for (const [id, loader] of Object.entries(loaders)) {
    try { nnRenderers[id] = await loader(); } catch (e) { $(`nn-slot-${id}`).innerHTML += `<div class="unsupported">${e.message}</div>`; }
  }
}

const TFN_MAP = { linear: 0, 'gentle-s': 1, wave: 2, posterize: 3, contrast: 4, 'invert-s': 5, sigmoid: 6 };

async function initNoiseGL() {
  try {
    const { initGL: init, compileProgram, createQuad, drawQuad, textureFromImage, setUniforms, bindTexture, PASSTHROUGH_VERT } = await import('../gl.js');
    const canvas = $('nn-c-gl');
    const gl = init(canvas);
    const fragSrc = await fetch('../../natural-noise/code/natural-noise.frag').then(r => r.text());
    const program = compileProgram(gl, PASSTHROUGH_VERT, fragSrc);
    const quad = createQuad(gl, program);
    gl.useProgram(program);
    const palette = [0x68/255,0x43/255,0x43/255, 0x35/255,0x23/255,0x1a/255, 0x9c/255,0x84/255,0x58/255, 0x03/255,0x6c/255,0x44/255, 0x22/255,0x27/255,0x45/255, 0x01/255,0x4f/255,0xcd/255, 0x73/255,0x3e/255,0x3d/255, 0xf3/255,0x65/255,0x1b/255];
    for (let i = 0; i < 8; i++) {
      const loc = gl.getUniformLocation(program, `uPalette[${i}]`);
      if (loc) gl.uniform3f(loc, palette[i*3], palette[i*3+1], palette[i*3+2]);
    }
    nnRenderers.gl = { gl, program, quad, drawQuad, setUniforms, bindTexture, textureFromImage };
  } catch (e) { $('nn-slot-gl').innerHTML += `<div class="unsupported">${e.message}</div>`; }
}

async function initNoiseGPU() {
  try {
    if (!navigator.gpu) throw new Error('WebGPU not supported');
    const { initGPU: init, createComputePipeline, createStorageTexture, createUniformBuffer, dispatch: gpuDispatch, copyToCanvas } = await import('../gpu.js');
    const canvas = $('nn-c-gpu');
    const { device, context, format } = await init(canvas);
    const wgslSrc = await fetch('../../natural-noise/code/natural-noise.wgsl').then(r => r.text());
    const pipeline = await createComputePipeline(device, wgslSrc);
    nnRenderers.gpu = { device, context, format, pipeline, createStorageTexture, createUniformBuffer, gpuDispatch, copyToCanvas };
  } catch (e) { $('nn-slot-gpu').innerHTML += `<div class="unsupported">${e.message}</div>`; }
}

function runNoiseCPU() {
  if (!nnSourceImageData) return;
  const { ms, result } = timeSync(() => renderCPU(nnSourceImageData, getNoiseParams()));
  const c = $('nn-c-cpu'); c.width = result.width; c.height = result.height;
  c.getContext('2d').putImageData(result, 0, 0);
  revealCanvas('nn', 'cpu');
  renderBadge($('nn-slot-cpu'), ms, 'CPU');
}

async function runNoiseImageData(id, label) {
  const r = nnRenderers[id]; if (!r || !nnSourceImageData) return;
  const t0 = performance.now();
  const result = await r.render(nnSourceImageData, getNoiseParams());
  const ms = performance.now() - t0;
  const c = $(`nn-c-${id}`); c.width = result.width; c.height = result.height;
  c.getContext('2d').putImageData(result, 0, 0);
  revealCanvas('nn', id);
  renderBadge($(`nn-slot-${id}`), ms, label);
}

function runNoiseGL() {
  const r = nnRenderers.gl; if (!r || !nnSourceImageData) return;
  const { gl, program, quad, drawQuad, setUniforms, bindTexture, textureFromImage } = r;
  const c = $('nn-c-gl'); c.width = nnSourceImageData.width; c.height = nnSourceImageData.height;
  gl.viewport(0, 0, c.width, c.height);
  const tex = textureFromImage(gl, nnSourceCanvas, { filter: 'nearest' });
  const t0 = performance.now();
  const p = getNoiseParams();
  setUniforms(gl, program, { uBands: { int: p.bands }, uTransferFn: { int: TFN_MAP[p.transferFn] ?? 0 }, uSteepness: p.steepness, uCycles: p.cycles, uGamma: p.gamma });
  bindTexture(gl, tex, 0);
  gl.useProgram(program); gl.uniform1i(gl.getUniformLocation(program, 'uTexture'), 0);
  drawQuad(gl, program, quad); gl.finish();
  const ms = performance.now() - t0;
  gl.deleteTexture(tex);
  revealCanvas('nn', 'gl');
  renderBadge($('nn-slot-gl'), ms, 'GL');
}

async function runNoiseGPU() {
  const r = nnRenderers.gpu; if (!r || !nnSourceImageData) return;
  const { device, context, format, pipeline, createStorageTexture, createUniformBuffer, gpuDispatch, copyToCanvas } = r;
  const w = nnSourceImageData.width, h = nnSourceImageData.height;
  const c = $('nn-c-gpu'); c.width = w; c.height = h;
  context.configure({ device, format, alphaMode: 'premultiplied' });
  const inputTex = device.createTexture({ size: [w, h], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  device.queue.writeTexture({ texture: inputTex }, nnSourceImageData.data, { bytesPerRow: w * 4 }, [w, h]);
  const outputTex = createStorageTexture(device, w, h);
  const p = getNoiseParams();
  const buf = new ArrayBuffer(32); const dv = new DataView(buf);
  dv.setUint32(0, p.bands, true); dv.setUint32(4, TFN_MAP[p.transferFn] ?? 0, true);
  dv.setFloat32(8, p.steepness, true); dv.setFloat32(12, p.cycles, true); dv.setFloat32(16, p.gamma, true);
  const uniformBuf = createUniformBuffer(device, new Uint8Array(buf));
  const bg = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [
    { binding: 0, resource: inputTex.createView() }, { binding: 1, resource: outputTex.createView() }, { binding: 2, resource: { buffer: uniformBuf } },
  ]});
  const t0 = performance.now();
  gpuDispatch(device, pipeline, bg, [Math.ceil(w/8), Math.ceil(h/8)]);
  copyToCanvas(device, context, outputTex, w, h);
  await device.queue.onSubmittedWorkDone();
  const ms = performance.now() - t0;
  inputTex.destroy(); outputTex.destroy(); uniformBuf.destroy();
  revealCanvas('nn', 'gpu');
  renderBadge($('nn-slot-gpu'), ms, 'GPU');
}

const settle = () => new Promise(r => setTimeout(r, 200));

let noiseRenderersReady = false;
async function renderAllNoise() {
  if (!noiseRenderersReady) { await initNoiseRenderers(); noiseRenderersReady = true; }

  const engines = [
    { fn: () => { runNoiseCPU(); }, id: 'cpu', label: 'CPU' },
    { fn: () => runNoiseGL(), id: 'gl', label: 'GL' },
    { fn: () => runNoiseImageData('workers', 'Workers'), id: 'workers', label: 'Workers' },
    { fn: () => runNoiseImageData('wasm', 'WASM'), id: 'wasm', label: 'WASM' },
    { fn: () => runNoiseImageData('wasm-workers', 'WASM+W'), id: 'wasm-workers', label: 'WASM+W' },
    { fn: () => runNoiseImageData('wasm-simd', 'SIMD'), id: 'wasm-simd', label: 'SIMD' },
    { fn: () => runNoiseImageData('wasm-simd-workers', 'SIMD+W'), id: 'wasm-simd-workers', label: 'SIMD+W' },
    { fn: () => runNoiseGPU(), id: 'gpu', label: 'GPU' },
  ];

  const timings = Object.fromEntries(engines.map(e => [e.id, []]));

  for (let run = 0; run < WARMUP_RUNS + TIMED_RUNS; run++) {
    const isWarmup = run < WARMUP_RUNS;
    for (const e of engines) {
      const t0 = performance.now();
      await e.fn();
      const ms = performance.now() - t0;
      if (!isWarmup) timings[e.id].push(ms);
      await settle();
    }
  }

  for (const e of engines) {
    const runs = timings[e.id];
    if (runs.length > 0) {
      const avg = runs.reduce((s, t) => s + t, 0) / runs.length;
      renderBadge($(`nn-slot-${e.id}`), avg, e.label);
    }
  }
}

// ==== Refract ====

const rfRenderers = {};
let rfPhoto = null;
let rfSpec = null;
let rfPacked = null;

async function loadRefractPhoto() {
  const name = $('r-photo').value;
  const img = new Image();
  img.crossOrigin = 'anonymous';
  await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = `../../refract/studio/samples/${name}.jpg`; });
  rfPhoto = img;
}

async function loadRefractStyle() {
  const name = $('r-style').value;
  const spec = await (await fetch(`../../refract/studio/weights/${name}.json`)).json();
  const { makeNet, packWeights } = await import('../../refract/studio/net.js');
  rfSpec = spec;
  rfSpec._net = makeNet(spec);
  rfPacked = packWeights(spec);
}

function getRefractSigma(w) {
  return rfSpec.blur * (w / rfSpec.train_width);
}

function getRefractSourceData(w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d'); ctx.drawImage(rfPhoto, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}

async function initRefractRenderers() {
  const loaders = {
    workers: () => import('../../refract/studio/refract-renderer-workers.js'),
    wasm:    () => import('../../refract/studio/refract-renderer-wasm.js'),
    'wasm-workers': () => import('../../refract/studio/refract-renderer-wasm-workers.js'),
    'wasm-simd':    () => import('../../refract/studio/refract-renderer-wasm-simd.js'),
    'wasm-simd-workers': () => import('../../refract/studio/refract-renderer-wasm-simd-workers.js'),
    gl:  () => import('../../refract/studio/refract-renderer-gl.js'),
    gpu: () => import('../../refract/studio/refract-renderer-gpu.js'),
  };
  for (const [id, loader] of Object.entries(loaders)) {
    try { rfRenderers[id] = await loader(); } catch (e) { $(`rf-slot-${id}`).innerHTML += `<div class="unsupported">${e.message}</div>`; }
  }
}

async function runRefractCPU() {
  if (!rfPhoto || !rfSpec) return;
  const { blurRgb, encode, silu, sigmoid } = await import('../../refract/studio/net.js');
  const scale = Math.min(1, 800 / rfPhoto.width);
  const w = Math.round(rfPhoto.width * scale), h = Math.round(rfPhoto.height * scale);
  const sigma = getRefractSigma(w);
  const srcData = getRefractSourceData(w, h);
  const t0 = performance.now();
  const src = new Float32Array(w * h * 3);
  for (let i = 0; i < w * h; i++) { src[i*3] = srcData.data[i*4]/255; src[i*3+1] = srcData.data[i*4+1]/255; src[i*3+2] = srcData.data[i*4+2]/255; }
  const blurred = blurRgb(src, w, h, sigma);
  const layers = rfSpec.layers.map(l => ({ w: l.w.map(r => Float64Array.from(r)), b: Float64Array.from(l.b) }));
  for (let i = 0; i < w * h; i++) {
    let x = encode(blurred[i*3], blurred[i*3+1], blurred[i*3+2], rfSpec.fourier_bands);
    for (let li = 0; li < layers.length; li++) {
      const layer = layers[li]; const last = li === layers.length - 1;
      const y = new Array(layer.b.length);
      for (let o = 0; o < y.length; o++) {
        const wt = layer.w[o]; let s = layer.b[o];
        for (let j = 0; j < x.length; j++) s += wt[j] * x[j];
        y[o] = last ? sigmoid(s) : silu(s);
      }
      x = y;
    }
    srcData.data[i*4] = x[0]*255+0.5; srcData.data[i*4+1] = x[1]*255+0.5; srcData.data[i*4+2] = x[2]*255+0.5; srcData.data[i*4+3] = 255;
  }
  const ms = performance.now() - t0;
  const c = $('rf-c-cpu'); c.width = w; c.height = h;
  c.getContext('2d').putImageData(srcData, 0, 0);
  revealCanvas('rf', 'cpu');
  renderBadge($('rf-slot-cpu'), ms, 'CPU');
}

async function runRefractImageData(id, label) {
  const r = rfRenderers[id]; if (!r || !rfPhoto || !rfSpec) return;
  const scale = Math.min(1, 800 / rfPhoto.width);
  const w = Math.round(rfPhoto.width * scale), h = Math.round(rfPhoto.height * scale);
  const srcData = getRefractSourceData(w, h);
  const sigma = getRefractSigma(w);
  const t0 = performance.now();
  const result = await r.render(srcData, { spec: rfSpec, sigma, packed: rfPacked });
  const ms = performance.now() - t0;
  const c = $(`rf-c-${id}`); c.width = w; c.height = h;
  c.getContext('2d').putImageData(result, 0, 0);
  revealCanvas('rf', id);
  renderBadge($(`rf-slot-${id}`), ms, label);
}

async function runRefractGL() {
  const r = rfRenderers.gl; if (!r || !rfPhoto || !rfSpec) return;
  const scale = Math.min(1, 800 / rfPhoto.width);
  const w = Math.round(rfPhoto.width * scale), h = Math.round(rfPhoto.height * scale);
  const c = $('rf-c-gl'); c.width = w; c.height = h;
  const sigma = getRefractSigma(w);
  const t0 = performance.now();
  await r.init(c, rfSpec, rfPacked);
  await r.render(c, rfPhoto, sigma);
  const ms = performance.now() - t0;
  revealCanvas('rf', 'gl');
  renderBadge($('rf-slot-gl'), ms, 'GL');
}

async function runRefractGPU() {
  const r = rfRenderers.gpu; if (!r || !rfPhoto || !rfSpec) return;
  const scale = Math.min(1, 800 / rfPhoto.width);
  const w = Math.round(rfPhoto.width * scale), h = Math.round(rfPhoto.height * scale);
  const c = $('rf-c-gpu'); c.width = w; c.height = h;
  const sigma = getRefractSigma(w);
  const t0 = performance.now();
  await r.init(c, rfSpec, rfPacked);
  await r.render(c, rfPhoto, sigma);
  const ms = performance.now() - t0;
  revealCanvas('rf', 'gpu');
  renderBadge($('rf-slot-gpu'), ms, 'GPU');
}

let refractRenderersReady = false;
async function renderAllRefract() {
  if (!refractRenderersReady) { await initRefractRenderers(); refractRenderersReady = true; }

  const engines = [
    { fn: () => runRefractCPU(), id: 'cpu', label: 'CPU' },
    { fn: () => runRefractGL(), id: 'gl', label: 'GL' },
    { fn: () => runRefractImageData('workers', 'Workers'), id: 'workers', label: 'Workers' },
    { fn: () => runRefractImageData('wasm', 'WASM'), id: 'wasm', label: 'WASM' },
    { fn: () => runRefractImageData('wasm-workers', 'WASM+W'), id: 'wasm-workers', label: 'WASM+W' },
    { fn: () => runRefractImageData('wasm-simd', 'SIMD'), id: 'wasm-simd', label: 'SIMD' },
    { fn: () => runRefractImageData('wasm-simd-workers', 'SIMD+W'), id: 'wasm-simd-workers', label: 'SIMD+W' },
    { fn: () => runRefractGPU(), id: 'gpu', label: 'GPU' },
  ];

  const timings = Object.fromEntries(engines.map(e => [e.id, []]));

  for (let run = 0; run < WARMUP_RUNS + TIMED_RUNS; run++) {
    const isWarmup = run < WARMUP_RUNS;
    for (const e of engines) {
      const t0 = performance.now();
      await e.fn();
      const ms = performance.now() - t0;
      if (!isWarmup) timings[e.id].push(ms);
      await settle();
    }
  }

  for (const e of engines) {
    const runs = timings[e.id];
    if (runs.length > 0) {
      const avg = runs.reduce((s, t) => s + t, 0) / runs.length;
      renderBadge($(`rf-slot-${e.id}`), avg, e.label);
    }
  }
}

// ==== Table benchmarks ====

import { generateTypedData } from './mock-data.js';
import * as cpuAlgos from './table-algos.js';

const TABLE_ENGINES = [
  { id: 'cpu',              label: 'CPU (JS)', na: 'N/A — synchronous CPU blocks the main thread; use Workers' },
  { id: 'workers',          label: 'Web Workers' },
  { id: 'wasm',             label: 'WASM (Rust)' },
  { id: 'wasm-workers',     label: 'WASM + Workers' },
  { id: 'wasm-simd',        label: 'WASM + SIMD' },
  { id: 'wasm-simd-workers',label: 'WASM + SIMD + Workers' },
  { id: 'gl',               label: 'WebGL2 (fragment)', na: 'N/A — fragment shaders aren\'t designed for tabular data' },
  { id: 'gpu',              label: 'WebGPU (compute)' },
];

const ALGOS = ['overall', 'sort', 'groupBy', 'multiAgg', 'filter', 'runningTotal', 'topN', 'heatmap'];
let currentAlgo = 'overall';
let tableData = null;
const tableEngines = {};

function buildTableGrid() {
  const grid = $('grid-table');
  for (const e of TABLE_ENGINES) {
    const slot = document.createElement('div');
    slot.className = 'bench-slot';
    slot.id = `tb-slot-${e.id}`;
    if (e.na) {
      slot.innerHTML = `<h3>${e.label}</h3><div class="result-box na">${e.na}</div>`;
    } else {
      slot.innerHTML = `<h3>${e.label}</h3><div class="result-box" id="tb-res-${e.id}">Click Benchmark all</div>`;
    }
    grid.appendChild(slot);
  }
}

buildTableGrid();

function showTableResult(engineId, algoResults) {
  const box = $(`tb-res-${engineId}`);
  if (!box) return;
  box.className = 'result-box done';
  if (currentAlgo === 'overall') {
    const entries = Object.entries(algoResults);
    const ok = entries.filter(([, v]) => v.ms >= 0);
    const errs = entries.length - ok.length;
    const total = ok.reduce((s, [, v]) => s + v.ms, 0);
    const header = errs
      ? `<span class="time">${total.toFixed(1)} ms</span><span class="detail err">${errs} failed</span>`
      : `<span class="time">${total.toFixed(1)} ms</span>`;
    box.innerHTML = header
      + entries.map(([k, v]) => v.ms >= 0
        ? `<span class="detail">${k}: ${v.ms.toFixed(1)} ms</span>`
        : `<span class="detail err">${k}: ERR</span>`).join('');
  } else {
    const r = algoResults[currentAlgo];
    if (r) {
      box.innerHTML = r.ms >= 0
        ? `<span class="time">${r.ms.toFixed(1)} ms</span><span class="detail">${currentAlgo}</span>`
        : `<span class="time err">ERR</span><span class="detail">${r.error || currentAlgo}</span>`;
    }
  }
}

function resetTableResults() {
  for (const e of TABLE_ENGINES) {
    if (e.na) continue;
    const box = $(`tb-res-${e.id}`);
    if (box) { box.className = 'result-box'; box.textContent = 'Click Benchmark all'; }
  }
}

const tick = () => new Promise(r => setTimeout(r, 0));

async function runTableCPU() {
  if (!tableData) return;
  const results = {};
  const all = currentAlgo === 'overall';
  if (all || currentAlgo === 'sort') {
    await tick();
    const t0 = performance.now();
    cpuAlgos.sortByAmount(tableData.amounts, tableData.ids);
    results.sort = { ms: performance.now() - t0 };
  }
  if (all || currentAlgo === 'groupBy') {
    await tick();
    const t0 = performance.now();
    cpuAlgos.groupByCategory(tableData.categories, tableData.amounts);
    results.groupBy = { ms: performance.now() - t0 };
  }
  if (all || currentAlgo === 'multiAgg') {
    await tick();
    const t0 = performance.now();
    cpuAlgos.multiAgg(tableData.categories, tableData.regions, tableData.amounts, tableData.prices, tableData.scores);
    results.multiAgg = { ms: performance.now() - t0 };
  }
  if (all || currentAlgo === 'filter') {
    await tick();
    const t0 = performance.now();
    cpuAlgos.filterRows(tableData.amounts, tableData.scores, tableData.flags, tableData.ratings);
    results.filter = { ms: performance.now() - t0 };
  }
  if (all || currentAlgo === 'runningTotal') {
    await tick();
    const t0 = performance.now();
    cpuAlgos.runningTotal(tableData.amounts, tableData.dates);
    results.runningTotal = { ms: performance.now() - t0 };
  }
  if (all || currentAlgo === 'topN') {
    await tick();
    const t0 = performance.now();
    cpuAlgos.topNPerGroup(tableData.categories, tableData.amounts, tableData.ids);
    results.topN = { ms: performance.now() - t0 };
  }
  if (all || currentAlgo === 'heatmap') {
    await tick();
    const t0 = performance.now();
    cpuAlgos.heatmapColors(tableData.scores);
    results.heatmap = { ms: performance.now() - t0 };
  }
  showTableResult('cpu', results);
}

const WARMUP_RUNS = 1;
const TIMED_RUNS  = 2;

async function runTableEngine(engineId, engine) {
  if (!tableData || !engine) return;
  const algos = currentAlgo === 'overall' ? ['sort', 'groupBy', 'multiAgg', 'filter', 'runningTotal', 'topN', 'heatmap'] : [currentAlgo];
  const totalRuns = WARMUP_RUNS + TIMED_RUNS;
  const timings = {};
  for (const algo of algos) timings[algo] = [];

  for (let run = 0; run < totalRuns; run++) {
    const isWarmup = run < WARMUP_RUNS;
    const box = $(`tb-res-${engineId}`);
    if (box) box.textContent = isWarmup ? 'Warming up…' : `Run ${run - WARMUP_RUNS + 1}/${TIMED_RUNS}…`;

    for (const algo of algos) {
      const t0 = performance.now();
      try {
        switch (algo) {
          case 'sort': await engine.sortByAmount(tableData.amounts, tableData.ids); break;
          case 'groupBy': await engine.groupByCategory(tableData.categories, tableData.amounts); break;
          case 'multiAgg': await engine.multiAgg(tableData.categories, tableData.regions, tableData.amounts, tableData.prices, tableData.scores); break;
          case 'filter': await engine.filterRows(tableData.amounts, tableData.scores, tableData.flags, tableData.ratings); break;
          case 'runningTotal': await engine.runningTotal(tableData.amounts, tableData.dates); break;
          case 'topN': await engine.topNPerGroup(tableData.categories, tableData.amounts, tableData.ids); break;
          case 'heatmap': await engine.heatmapColors(tableData.scores); break;
        }
        if (!isWarmup) timings[algo].push(performance.now() - t0);
      } catch (e) {
        if (!isWarmup) timings[algo].push(-1);
      }
    }
    await tick();
  }

  const results = {};
  for (const algo of algos) {
    const runs = timings[algo];
    const ok = runs.filter(t => t >= 0);
    results[algo] = ok.length > 0
      ? { ms: ok.reduce((s, t) => s + t, 0) / ok.length }
      : { ms: -1, error: 'all runs failed' };
  }
  showTableResult(engineId, results);
}

async function initTableEngines() {
  const loaders = {
    workers: () => import('./table-workers.js'),
    wasm:    () => import('./table-wasm.js'),
    'wasm-workers': () => import('./table-wasm-workers.js'),
    'wasm-simd':    () => import('./table-wasm-simd.js'),
    'wasm-simd-workers': () => import('./table-wasm-simd-workers.js'),
    gpu: () => import('./table-gpu.js'),
  };
  for (const [id, loader] of Object.entries(loaders)) {
    try {
      const mod = await loader();
      if (mod.init) await mod.init();
      tableEngines[id] = mod;
    } catch (e) {
      const box = $(`tb-res-${id}`);
      if (box) { box.className = 'result-box na'; box.textContent = e.message; }
    }
  }
}

let tableRowCount = 0;

async function ensureTableData() {
  const rowCount = Number($('t-rows').value);
  if (tableData && tableRowCount === rowCount) return;
  for (const e of TABLE_ENGINES) {
    if (e.na) continue;
    const box = $(`tb-res-${e.id}`);
    if (box) { box.className = 'result-box'; box.textContent = `Generating ${(rowCount/1000)|0}k rows…`; }
  }
  await new Promise(r => setTimeout(r, 50));
  tableData = generateTypedData(rowCount);
  tableRowCount = rowCount;
  await settle();
}

let tableEnginesReady = false;

async function benchmarkAllTable() {
  resetTableResults();
  if (!tableEnginesReady) {
    for (const e of TABLE_ENGINES) {
      if (e.na) continue;
      const box = $(`tb-res-${e.id}`);
      if (box) { box.className = 'result-box'; box.textContent = 'Loading engines…'; }
    }
    await new Promise(r => setTimeout(r, 50));
    await initTableEngines();
    tableEnginesReady = true;
  }
  await ensureTableData();

  for (const e of TABLE_ENGINES) {
    if (e.na || e.id === 'cpu') continue;
    await runTableEngine(e.id, tableEngines[e.id]); await settle();
  }
}

// ==== Main ====

async function main() {
  // Load data for both effects
  await loadNoiseImage();
  await Promise.all([loadRefractPhoto(), loadRefractStyle()]);

  // Init GL and GPU eagerly (small); defer WASM/Workers to first render
  await Promise.all([initNoiseGL(), initNoiseGPU()]);

  // Event wiring — render only on button click
  $('run-noise').addEventListener('click', renderAllNoise);

  $('run-refract').addEventListener('click', renderAllRefract);
  $('r-photo').addEventListener('change', async () => { await loadRefractPhoto(); });
  $('r-style').addEventListener('change', async () => {
    await loadRefractStyle();
    for (const id of ['gl', 'gpu']) { rfRenderers[id]?.dispose?.(); delete rfRenderers[id]; }
    const loaders = { gl: () => import('../../refract/studio/refract-renderer-gl.js'), gpu: () => import('../../refract/studio/refract-renderer-gpu.js') };
    for (const [id, loader] of Object.entries(loaders)) { try { rfRenderers[id] = await loader(); } catch(e) {} }
  });

  $('run-table').addEventListener('click', benchmarkAllTable);
  $('t-rows').addEventListener('change', () => { tableRowCount = 0; resetTableResults(); });
  document.querySelectorAll('.algo-selector button').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.algo-selector button').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentAlgo = btn.dataset.algo;
      resetTableResults();
    });
  });
}

main().catch(e => console.error('Testbed failed:', e));
