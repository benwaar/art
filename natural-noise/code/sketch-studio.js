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

function renderArt() {
  let src = selectImage.value().startsWith('img1') ? img1 : img2;
  let numbBands = sliderBands.value();
  let steepness = sliderSteepness.value();
  let cycles = sliderCycles.value();
  let gamma = sliderGamma.value();
  let tfn = selectTransfer.value();

  let imgGrey = createImage(src.width, src.height);
  src.loadPixels();
  imgGrey.loadPixels();

  for (let x = 0; x < src.width; x++) {
    for (let y = 0; y < src.height; y++) {
      let pixel = src.get(x, y);
      let gray = 0.299 * pixel[0] + 0.587 * pixel[1] + 0.114 * pixel[2];
      let v = applyTransfer(gray / 255, tfn, steepness, cycles, gamma, numbBands);
      imgGrey.set(x, y, [v * 255, v * 255, v * 255, 255]);
    }
  }
  imgGrey.updatePixels();

  gArt.clear();
  for (let i = 0; i < imgGrey.width; i++) {
    for (let j = 0; j < imgGrey.height; j++) {
      let pixel = imgGrey.get(i, j);
      const band = int((pixel[0] / 255) * numbBands);
      const colour = band % colours.length;
      gArt.stroke(colours[colour]);
      gArt.point(i, j);
    }
  }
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
    // Delay so the browser can paint the badge before the heavy loop blocks
    setTimeout(() => {
      renderArt();
      isRendering = false;
      if (!needsRedraw) statusEl.style('display', 'none');
    }, 50);
  }
  image(gArt, 0, 0, width, height);
}
