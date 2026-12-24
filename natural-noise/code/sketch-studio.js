// Natural Noise — interactive studio with sliders.
// Tweak parameters in real-time, see the output update live.
// Designed to work alongside drift for the creative iteration workflow.

let img;
let gArt;
let needsRedraw = true;
let isRendering = false;
let statusEl;

// Sliders
let sliderBands, sliderSteepness, sliderCycles, sliderGamma;
let selectTransfer, selectImage;
let btnSave;

// Images
let img1, img2;

function preload() {
  img1 = loadImage("img1.png");
  img2 = loadImage("img2.png");
}

function setup() {
  let canvas = createCanvas(800, 800);
  canvas.parent('stage');

  gArt = createGraphics(800, 800);

  // Status badge shown over the canvas while rendering (styled by ui.css)
  statusEl = select('#status');

  // --- Controls panel (layout and look come from ui.css) ---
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
  sliderSteepness = addSlider('Steepness', 1, 20, 4, 0.5);   // sigmoid / gentle-s / invert-s
  sliderCycles = addSlider('Wave cycles', 0.5, 8, 2, 0.5);   // wave mode
  sliderGamma = addSlider('Gamma', 0.1, 3.0, 0.6, 0.1);      // contrast mode

  btnSave = addControl(createButton('Save PNG'));
  btnSave.mousePressed(() => {
    saveCanvas('natural-noise-output', 'png');
  });

  createElement('small', 'Colours: earthy palette (8)').parent(panel);
  const links = createElement('small').parent(panel);
  createA('../../', 'All projects').parent(links);
  createElement('br').parent(links);
  createA('https://github.com/benwaar/art/tree/main/natural-noise', 'View source on GitHub', '_blank').parent(links);
}

const colours = [
  "#684343ff",
  "#35231aff",
  "#9c8458ff",
  "#036c44",
  "#222745",
  "#014fcd",
  "#733e3d",
  "#f3651b"
];

const colourRgb = colours.map(hex => {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
});

function renderArt() {
  const t0 = performance.now();
  let src = selectImage.value().startsWith('img1') ? img1 : img2;
  let numbBands = sliderBands.value();
  let steepness = sliderSteepness.value();
  let cycles = sliderCycles.value();
  let gamma = sliderGamma.value();
  let tfn = selectTransfer.value();

  // pixels[] path: ~10-20x faster than get()/set()/point()
  src.loadPixels();
  gArt.background(0);
  gArt.loadPixels();
  const sp = src.pixels;
  const dp = gArt.pixels;
  const w = src.width, h = src.height;
  // src (loaded image) pixels are at logical resolution;
  // gArt (p5 graphics) pixels are at display density.
  // Iterate over src dimensions, write to gArt at density-scaled coords.
  const d = gArt.pixelDensity();

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const si = (y * w + x) * 4;
      const gray = 0.299 * sp[si] + 0.587 * sp[si + 1] + 0.114 * sp[si + 2];
      const v = Math.max(0, Math.min(1, applyTransfer(gray / 255, tfn, steepness, cycles, gamma, numbBands)));
      const band = Math.min(numbBands - 1, Math.max(0, Math.floor(v * numbBands)));
      const ci = band % colourRgb.length;
      const c = colourRgb[ci];
      // Fill all density sub-pixels for this logical pixel
      for (let dy = 0; dy < d; dy++) {
        for (let dx = 0; dx < d; dx++) {
          const di = ((y * d + dy) * w * d + (x * d + dx)) * 4;
          dp[di] = c[0];
          dp[di + 1] = c[1];
          dp[di + 2] = c[2];
          dp[di + 3] = 255;
        }
      }
    }
  }
  gArt.updatePixels();
  const ms = performance.now() - t0;
  if (statusEl) statusEl.html(`${ms.toFixed(1)} ms`);
}

function applyTransfer(x, tfn, steepness, cycles, gamma, bands) {
  switch (tfn) {
    case 'linear':
      return x;

    case 'gentle-s':
      return 1 / (1 + Math.exp(-steepness * (x - 0.5)));

    case 'sigmoid':
      return 1 / (1 + Math.exp(-steepness * (x - 0.5)));

    case 'wave':
      return (Math.sin(x * Math.PI * cycles) + 1) / 2;

    case 'posterize':
      return Math.floor(x * bands) / bands;

    case 'contrast':
      return Math.pow(x, gamma);

    case 'invert-s':
      let inv = 1 - x;
      return 1 / (1 + Math.exp(-steepness * (inv - 0.5)));

    default:
      return x;
  }
}

function draw() {
  if (needsRedraw && !isRendering) {
    needsRedraw = false;
    isRendering = true;
    statusEl.style('display', 'block');
    statusEl.html('Rendering…');
    setTimeout(() => {
      renderArt();
      isRendering = false;
      // Keep badge visible with timing (renderArt updates it)
    }, 50);
  }
  image(gArt, 0, 0, width, height);
}
