// compute/worker-tile.js — Web Worker for natural-noise per-tile rendering.
// Receives a horizontal strip of the source image, processes it, posts back output pixels.
// Render logic is inlined — workers can't reliably import ES modules without bundling.

const PALETTE = [
  [0x68, 0x43, 0x43],
  [0x35, 0x23, 0x1a],
  [0x9c, 0x84, 0x58],
  [0x03, 0x6c, 0x44],
  [0x22, 0x27, 0x45],
  [0x01, 0x4f, 0xcd],
  [0x73, 0x3e, 0x3d],
  [0xf3, 0x65, 0x1b],
];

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

self.onmessage = function (e) {
  const { pixels, width, height, startRow, endRow, params } = e.data;
  const { bands = 10, steepness = 4, cycles = 2, gamma = 0.6, transferFn = 'gentle-s' } = params;

  const rowCount = endRow - startRow;
  const output = new Uint8ClampedArray(rowCount * width * 4);

  for (let row = startRow; row < endRow; row++) {
    for (let col = 0; col < width; col++) {
      const srcOff = (row * width + col) * 4;
      const dstOff = ((row - startRow) * width + col) * 4;

      const gray = 0.299 * pixels[srcOff] + 0.587 * pixels[srcOff + 1] + 0.114 * pixels[srcOff + 2];
      const v = applyTransfer(gray / 255, transferFn, steepness, cycles, gamma, bands);
      const band = Math.min(bands - 1, Math.floor(v * bands));
      const c = PALETTE[band % PALETTE.length];

      output[dstOff]     = c[0];
      output[dstOff + 1] = c[1];
      output[dstOff + 2] = c[2];
      output[dstOff + 3] = 255;
    }
  }

  self.postMessage({ startRow, endRow, output: output.buffer }, [output.buffer]);
};
