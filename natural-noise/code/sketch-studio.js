// Natural Noise — interactive studio with sliders and renderer dropdown.
// Eight compute paths: CPU, Workers, WASM, WASM+Workers, WASM+SIMD, WASM+SIMD+Workers, WebGL2, WebGPU.

let gArt;
let needsRedraw = true;
let isRendering = false;
let statusEl;

// Sliders
let sliderBands, sliderSteepness, sliderCycles, sliderGamma;
let selectTransfer, selectImage, selectRenderer;
let btnSave;

// Images
let img1, img2;

// Alt canvas for non-p5 renderers
let altCanvas;
let altCanvasContext = null; // '2d' | 'webgl2' | 'webgpu'

// Renderer modules (lazy-loaded)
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

function preload() {
  img1 = loadImage("img1.png");
  img2 = loadImage("img2.png");
}

function setup() {
  let canvas = createCanvas(800, 800);
  canvas.parent('stage');
  gArt = createGraphics(800, 800);
  statusEl = select('#status');
  altCanvas = document.getElementById('alt-canvas');

  const panel = select('#panel');
  const addLabel = (text) => createElement('label', text).parent(panel);
  const addControl = (el) => { el.parent(panel); return el; };

  createElement('h1', 'Natural Noise').parent(panel);

  addLabel('Image');
  selectImage = addControl(createSelect());
  selectImage.option('img1 — foliage');
  selectImage.option('img2 — dried grass');
  selectImage.changed(() => { needsRedraw = true; });

  addLabel('Transfer function');
  selectTransfer = addControl(createSelect());
  ['gentle-s', 'linear', 'wave', 'posterize', 'contrast', 'invert-s', 'sigmoid']
    .forEach((name) => selectTransfer.option(name));
  selectTransfer.changed(() => { needsRedraw = true; });

  const addSlider = (text, min, max, value, step) => {
    addLabel(text);
    const slider = addControl(createSlider(min, max, value, step));
    slider.input(() => { needsRedraw = true; });
    return slider;
  };
  sliderBands = addSlider('Bands', 2, 24, 10, 1);
  sliderSteepness = addSlider('Steepness', 1, 20, 4, 0.5);
  sliderCycles = addSlider('Wave cycles', 0.5, 8, 2, 0.5);
  sliderGamma = addSlider('Gamma', 0.1, 3.0, 0.6, 0.1);

  addLabel('Renderer');
  selectRenderer = addControl(createSelect());
  selectRenderer.option('WebGL2 (fragment)');
  selectRenderer.option('WebGPU (compute)');
  selectRenderer.option('CPU (JS)');
  selectRenderer.option('Web Workers');
  selectRenderer.option('WASM (Rust)');
  selectRenderer.option('WASM + Workers');
  selectRenderer.option('WASM + SIMD');
  selectRenderer.option('WASM + SIMD + Workers');
  selectRenderer.changed(() => {
    switchRenderer(selectRenderer.value());
    needsRedraw = true;
  });
  switchRenderer('WebGL2 (fragment)');

  btnSave = addControl(createButton('Save PNG'));
  btnSave.mousePressed(() => {
    if (currentRenderer === 'cpu') {
      saveCanvas('natural-noise-output', 'png');
    } else {
      const a = document.createElement('a');
      a.download = 'natural-noise-output.png';
      a.href = altCanvas.toDataURL('image/png');
      a.click();
    }
  });

  createElement('small', 'Colours: earthy palette (8)').parent(panel);
  const links = createElement('small').parent(panel);
  createA('../../', 'All projects').parent(links);
  createElement('br').parent(links);
  createA('https://github.com/benwaar/art/tree/main/natural-noise', 'View source on GitHub', '_blank').parent(links);
}

// --- Renderer name mapping ---
const RENDERER_MAP = {
  'CPU (JS)': 'cpu',
  'Web Workers': 'workers',
  'WASM (Rust)': 'wasm',
  'WASM + Workers': 'wasm-workers',
  'WASM + SIMD': 'wasm-simd',
  'WASM + SIMD + Workers': 'wasm-simd-workers',
  'WebGL2 (fragment)': 'gl',
  'WebGPU (compute)': 'gpu',
};

async function switchRenderer(label) {
  const id = RENDERER_MAP[label] || 'cpu';
  currentRenderer = id;

  const p5Canvas = document.querySelector('#stage canvas:not(#alt-canvas)');
  if (id === 'cpu') {
    if (p5Canvas) p5Canvas.style.display = '';
    altCanvas.style.display = 'none';
  } else {
    if (p5Canvas) p5Canvas.style.display = 'none';
    ensureAltCanvasContext(id);
    altCanvas.style.display = 'block';
    await ensureRenderer(id);
  }
}

async function ensureRenderer(id) {
  if (renderers[id]) return;
  try {
    if (id === 'workers') {
      renderers[id] = await import('./nn-renderer-workers.js');
    } else if (id === 'wasm') {
      renderers[id] = await import('./nn-renderer-wasm.js');
    } else if (id === 'wasm-workers') {
      renderers[id] = await import('./nn-renderer-wasm-workers.js');
    } else if (id === 'wasm-simd') {
      renderers[id] = await import('./nn-renderer-wasm-simd.js');
    } else if (id === 'wasm-simd-workers') {
      renderers[id] = await import('./nn-renderer-wasm-simd-workers.js');
    } else if (id === 'gl') {
      const mod = await import('./nn-renderer-gl.js');
      await mod.init(altCanvas);
      renderers[id] = mod;
    } else if (id === 'gpu') {
      const mod = await import('./nn-renderer-gpu.js');
      await mod.init(altCanvas);
      renderers[id] = mod;
    }
  } catch (e) {
    console.error(`Failed to init renderer "${id}":`, e);
    statusEl.html(`Error: ${e.message}`);
    statusEl.style('display', 'block');
  }
}

// --- Palette ---
const colours = [
  "#684343ff", "#35231aff", "#9c8458ff", "#036c44",
  "#222745", "#014fcd", "#733e3d", "#f3651b"
];
const colourRgb = colours.map(hex => {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
});

// --- Get current params ---
function getParams() {
  return {
    transferFn: selectTransfer.value(),
    bands: Number(sliderBands.value()),
    steepness: Number(sliderSteepness.value()),
    cycles: Number(sliderCycles.value()),
    gamma: Number(sliderGamma.value()),
  };
}

// --- Get source image as ImageData ---
function getSourceImageData() {
  const src = selectImage.value().startsWith('img1') ? img1 : img2;
  src.loadPixels();
  const w = src.width, h = src.height;
  const imgData = new ImageData(w, h);
  imgData.data.set(src.pixels.slice(0, w * h * 4));
  return imgData;
}

// --- Get source as a canvas (for GL renderer) ---
let sourceCanvasCache = null;
let sourceCanvasCacheKey = '';
function getSourceCanvas() {
  const key = selectImage.value();
  if (sourceCanvasCache && sourceCanvasCacheKey === key) return sourceCanvasCache;
  const src = selectImage.value().startsWith('img1') ? img1 : img2;
  const c = document.createElement('canvas');
  c.width = src.width; c.height = src.height;
  const ctx = c.getContext('2d');
  src.loadPixels();
  const imgData = new ImageData(new Uint8ClampedArray(src.pixels.slice(0, src.width * src.height * 4)), src.width, src.height);
  ctx.putImageData(imgData, 0, 0);
  sourceCanvasCache = c;
  sourceCanvasCacheKey = key;
  return c;
}

// --- CPU render (p5 pixels[]) ---
function renderCPU() {
  const t0 = performance.now();
  const src = selectImage.value().startsWith('img1') ? img1 : img2;
  const params = getParams();

  src.loadPixels();
  gArt.background(0);
  gArt.loadPixels();
  const sp = src.pixels;
  const dp = gArt.pixels;
  const w = src.width, h = src.height;
  const d = gArt.pixelDensity();

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const si = (y * w + x) * 4;
      const gray = 0.299 * sp[si] + 0.587 * sp[si + 1] + 0.114 * sp[si + 2];
      const v = Math.max(0, Math.min(1, applyTransfer(gray / 255, params.transferFn, params.steepness, params.cycles, params.gamma, params.bands)));
      const band = Math.min(params.bands - 1, Math.max(0, Math.floor(v * params.bands)));
      const ci = band % colourRgb.length;
      const c = colourRgb[ci];
      for (let dy = 0; dy < d; dy++) {
        for (let dx = 0; dx < d; dx++) {
          const di = ((y * d + dy) * w * d + (x * d + dx)) * 4;
          dp[di] = c[0]; dp[di + 1] = c[1]; dp[di + 2] = c[2]; dp[di + 3] = 255;
        }
      }
    }
  }
  gArt.updatePixels();
  return performance.now() - t0;
}

// --- Alt renderer dispatch ---
async function renderAlt() {
  const params = getParams();
  const r = renderers[currentRenderer];
  if (!r) return;

  const t0 = performance.now();
  const imageDataRenderers = ['workers', 'wasm', 'wasm-workers', 'wasm-simd', 'wasm-simd-workers'];
  if (imageDataRenderers.includes(currentRenderer)) {
    const imgData = getSourceImageData();
    const result = await r.render(imgData, params);
    altCanvas.width = result.width; altCanvas.height = result.height;
    altCanvas.getContext('2d').putImageData(result, 0, 0);
  } else if (currentRenderer === 'gl') {
    r.render(altCanvas, getSourceCanvas(), params);
  } else if (currentRenderer === 'gpu') {
    await r.render(altCanvas, getSourceImageData(), params);
  }
  return performance.now() - t0;
}

function applyTransfer(x, tfn, steepness, cycles, gamma, bands) {
  switch (tfn) {
    case 'linear': return x;
    case 'gentle-s': return 1 / (1 + Math.exp(-steepness * (x - 0.5)));
    case 'sigmoid': return 1 / (1 + Math.exp(-steepness * (x - 0.5)));
    case 'wave': return (Math.sin(x * Math.PI * cycles) + 1) / 2;
    case 'posterize': return Math.floor(x * bands) / bands;
    case 'contrast': return Math.pow(x, gamma);
    case 'invert-s': {
      const inv = 1 - x;
      return 1 / (1 + Math.exp(-steepness * (inv - 0.5)));
    }
    default: return x;
  }
}

function draw() {
  if (needsRedraw && !isRendering) {
    needsRedraw = false;
    isRendering = true;
    statusEl.style('display', 'block');
    statusEl.html('Rendering…');
    setTimeout(async () => {
      let ms;
      if (currentRenderer === 'cpu') {
        ms = renderCPU();
      } else {
        ms = await renderAlt();
      }
      isRendering = false;
      if (ms != null) statusEl.html(`${ms.toFixed(1)} ms`);
    }, 50);
  }
  if (currentRenderer === 'cpu') {
    image(gArt, 0, 0, width, height);
  }
}
