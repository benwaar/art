// Refract studio — 8 compute paths: CPU, Workers, WASM variants, WebGL2, WebGPU.
import { makeNet, blurRgb, packWeights } from './net.js';

const SAMPLES = ['abertawe', 'monet', 'earthrise', 'wave', 'bluemarble', 'forest', 'city'];
const MAX_W = 800;

const $ = (id) => document.getElementById(id);
const canvas = $('out');
let ctx = canvas.getContext('2d');
let photo = null;
let token = 0;
const nets = {};

// --- Alt canvas for GL/GPU ---
let altCanvas = $('alt-canvas');
let altCanvasContext = null;
const renderers = {};
let currentRenderer = 'gl';

const RENDERER_CONTEXT = {
  workers: '2d', wasm: '2d', 'wasm-workers': '2d',
  'wasm-simd': '2d', 'wasm-simd-workers': '2d',
  gl: 'webgl2', gpu: 'webgpu',
};

function ensureAltCanvasContext(id) {
  const needed = RENDERER_CONTEXT[id] || '2d';
  if (altCanvasContext === needed) return;
  const old = altCanvas;
  const fresh = document.createElement('canvas');
  fresh.id = 'alt-canvas';
  fresh.width = old.width; fresh.height = old.height;
  fresh.style.cssText = old.style.cssText;
  old.replaceWith(fresh);
  altCanvas = fresh;
  altCanvasContext = needed;
  if (renderers.gl) { renderers.gl.dispose?.(); delete renderers.gl; }
  if (renderers.gpu) { renderers.gpu.dispose?.(); delete renderers.gpu; }
}

function switchRenderer(id) {
  currentRenderer = id;
  if (id === 'cpu') {
    canvas.style.display = 'block';
    altCanvas.style.display = 'none';
  } else {
    canvas.style.display = 'none';
    ensureAltCanvasContext(id);
    altCanvas.style.display = 'block';
  }
}

async function ensureRenderer(id) {
  if (renderers[id]) return renderers[id];
  const mod = await ({
    workers:            () => import('./refract-renderer-workers.js'),
    wasm:               () => import('./refract-renderer-wasm.js'),
    'wasm-workers':     () => import('./refract-renderer-wasm-workers.js'),
    'wasm-simd':        () => import('./refract-renderer-wasm-simd.js'),
    'wasm-simd-workers':() => import('./refract-renderer-wasm-simd-workers.js'),
    gl:                 () => import('./refract-renderer-gl.js'),
    gpu:                () => import('./refract-renderer-gpu.js'),
  }[id]?.() ?? null);
  if (mod) renderers[id] = mod;
  return mod;
}

// --- Style / weights loading ---

async function getStyle(name) {
  if (!nets[name]) {
    const spec = await (await fetch(`weights/${name}.json`)).json();
    nets[name] = { spec, net: makeNet(spec), packed: packWeights(spec) };
  }
  return nets[name];
}

function loadPhoto(url) {
  return new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = reject;
    im.src = url;
  });
}

function setStatus(text) {
  $('status').textContent = text;
  $('status').style.display = text ? 'block' : 'none';
}

const tick = () => new Promise((r) => setTimeout(r, 0));

// --- Shared helpers for ImageData renderers ---

function getSourceData(w, h) {
  const tmpCanvas = document.createElement('canvas');
  tmpCanvas.width = w; tmpCanvas.height = h;
  const tmpCtx = tmpCanvas.getContext('2d');
  tmpCtx.drawImage(photo, 0, 0, w, h);
  return tmpCtx.getImageData(0, 0, w, h);
}

function toFloat32Rgb(imageData) {
  const { width: w, height: h, data } = imageData;
  const src = new Float32Array(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    src[i * 3] = data[i * 4] / 255;
    src[i * 3 + 1] = data[i * 4 + 1] / 255;
    src[i * 3 + 2] = data[i * 4 + 2] / 255;
  }
  return src;
}

function blurredToImageData(blurred, w, h) {
  const out = new ImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    out.data[i * 4]     = Math.round(blurred[i * 3] * 255);
    out.data[i * 4 + 1] = Math.round(blurred[i * 3 + 1] * 255);
    out.data[i * 4 + 2] = Math.round(blurred[i * 3 + 2] * 255);
    out.data[i * 4 + 3] = 255;
  }
  return out;
}

// --- CPU renderer (original logic, inline) ---

async function renderCPU(w, h, spec, net, sigma) {
  const mine = token;
  const px = getSourceData(w, h);
  const src = toFloat32Rgb(px);
  const blurred = blurRgb(src, w, h, sigma);

  const chunk = 20000;
  for (let i = 0; i < w * h; i += chunk) {
    for (let j = i; j < Math.min(i + chunk, w * h); j++) {
      const o = net.forward(blurred[j * 3], blurred[j * 3 + 1], blurred[j * 3 + 2]);
      px.data[j * 4]     = o[0] * 255 + 0.5;
      px.data[j * 4 + 1] = o[1] * 255 + 0.5;
      px.data[j * 4 + 2] = o[2] * 255 + 0.5;
      px.data[j * 4 + 3] = 255;
    }
    if (mine !== token) return null;
    setStatus(`Rendering… ${Math.round((100 * i) / (w * h))}%`);
    await tick();
  }
  return px;
}

// --- Main apply ---

async function apply() {
  if (!photo) return;
  const mine = ++token;
  setStatus('Rendering…');
  await tick();
  const t0 = performance.now();

  const scale = Math.min(1, MAX_W / photo.width);
  const w = Math.round(photo.width * scale);
  const h = Math.round(photo.height * scale);

  const { spec, net, packed } = await getStyle($('style').value);
  const sigma = spec.blur * (w / spec.train_width);

  const id = currentRenderer;

  if (id === 'cpu') {
    canvas.width = w; canvas.height = h;
    const result = await renderCPU(w, h, spec, net, sigma);
    if (!result || mine !== token) return;
    ctx.putImageData(result, 0, 0);
  } else if (id === 'gl' || id === 'gpu') {
    const mod = await ensureRenderer(id);
    if (!mod) { setStatus('Renderer not available'); return; }
    const targetCanvas = altCanvas;
    targetCanvas.width = w; targetCanvas.height = h;
    try {
      await mod.init(targetCanvas, spec, packed);
      await mod.render(targetCanvas, photo, sigma);
    } catch (e) {
      console.error(`${id} renderer error:`, e);
      setStatus(`Error: ${e.message}`);
      return;
    }
  } else {
    // ImageData-based renderers: workers, wasm, wasm-workers, wasm-simd, wasm-simd-workers
    const mod = await ensureRenderer(id);
    if (!mod) { setStatus('Renderer not available'); return; }
    const srcData = getSourceData(w, h);
    const targetCanvas = altCanvas;
    targetCanvas.width = w; targetCanvas.height = h;
    try {
      const result = await mod.render(srcData, { spec, sigma, packed });
      if (mine !== token) return;
      const altCtx = targetCanvas.getContext('2d');
      altCtx.putImageData(result, 0, 0);
    } catch (e) {
      console.error(`${id} renderer error:`, e);
      setStatus(`Error: ${e.message}`);
      return;
    }
  }

  const ms = performance.now() - t0;
  setStatus(`${ms.toFixed(1)} ms`);
}

// --- UI wiring ---

SAMPLES.forEach((s) => $('sample').add(new Option(s, s)));

$('renderer').addEventListener('change', () => {
  switchRenderer($('renderer').value);
  apply();
});
$('sample').addEventListener('change', pickSample);
$('style').addEventListener('change', () => {
  // Clear cached renderers that hold style-specific state
  for (const id of ['gl', 'gpu']) {
    if (renderers[id]) { renderers[id].dispose?.(); delete renderers[id]; }
  }
  apply();
});
$('apply').addEventListener('click', apply);
$('upload').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  photo = await loadPhoto(URL.createObjectURL(file));
  apply();
});
$('save').addEventListener('click', () => {
  const src = currentRenderer === 'cpu' ? canvas : altCanvas;
  const a = document.createElement('a');
  a.download = `refract-${$('style').value}.png`;
  a.href = src.toDataURL('image/png');
  a.click();
});

async function pickSample() {
  photo = await loadPhoto(`samples/${$('sample').value}.jpg`);
  apply();
}

// Default to GL and start
switchRenderer('gl');
pickSample();
