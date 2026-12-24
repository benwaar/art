// compute/testbed/baseline-cpu.js — natural-noise render as a standalone function.
// No p5 dependency — pure ImageData pixels. Extracted from sketch-studio.js.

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

export function renderCPU(srcImageData, params) {
  const { bands = 10, steepness = 4, cycles = 2, gamma = 0.6, transferFn = 'gentle-s' } = params;
  const { width, height, data: src } = srcImageData;
  const out = new ImageData(width, height);
  const dst = out.data;

  for (let i = 0; i < width * height; i++) {
    const off = i * 4;
    const gray = 0.299 * src[off] + 0.587 * src[off + 1] + 0.114 * src[off + 2];
    const v = applyTransfer(gray / 255, transferFn, steepness, cycles, gamma, bands);
    const band = Math.min(bands - 1, Math.floor(v * bands));
    const c = PALETTE[band % PALETTE.length];
    dst[off] = c[0];
    dst[off + 1] = c[1];
    dst[off + 2] = c[2];
    dst[off + 3] = 255;
  }
  return out;
}

export { PALETTE, applyTransfer };
