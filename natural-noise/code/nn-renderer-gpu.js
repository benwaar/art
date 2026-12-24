// natural-noise/code/nn-renderer-gpu.js — WebGPU compute shader renderer.
//
// Usage:
//   import { init, render, dispose } from './nn-renderer-gpu.js';
//   await init(canvas);
//   await render(canvas, imageData, { transferFn: 'gentle-s', bands: 6, steepness: 8, cycles: 2, gamma: 1.0 });
//   dispose();

import {
  initGPU,
  createComputePipeline,
  createStorageTexture,
  createUniformBuffer,
  dispatch,
  copyToCanvas,
} from '../../compute/gpu.js';

const TFN_MAP = {
  linear: 0,
  'gentle-s': 1,
  wave: 2,
  posterize: 3,
  contrast: 4,
  'invert-s': 5,
  sigmoid: 6,
};

// Module-level GPU state — one device per page.
let _state = null;

// --- init ---

export async function init(canvas) {
  if (!navigator.gpu) {
    throw new Error('WebGPU not supported — use Chrome, Edge, or Firefox nightly.');
  }

  const { device, context, format } = await initGPU(canvas);

  const shaderUrl = new URL('./natural-noise.wgsl', import.meta.url);
  const wgslSource = await fetch(shaderUrl).then(r => {
    if (!r.ok) throw new Error(`Failed to load shader: ${r.status} ${r.url}`);
    return r.text();
  });

  const pipeline = await createComputePipeline(device, wgslSource);

  _state = { device, context, format, pipeline };
}

// --- render ---

export async function render(canvas, srcImageData, params = {}) {
  if (!_state) throw new Error('Call init(canvas) before render().');

  const { device, context, format, pipeline } = _state;
  const { width, height } = srcImageData;

  canvas.width = width;
  canvas.height = height;
  context.configure({ device, format, alphaMode: 'premultiplied' });

  // Upload source image as input texture.
  const inputTex = device.createTexture({
    size: [width, height],
    format: 'rgba8unorm',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  device.queue.writeTexture(
    { texture: inputTex },
    srcImageData.data,
    { bytesPerRow: width * 4, rowsPerImage: height },
    [width, height],
  );

  const outputTex = createStorageTexture(device, width, height);

  // Pack uniform buffer: u32 bands, u32 transfer_fn, f32 steepness, f32 cycles, f32 gamma
  // 20 bytes of data, padded to 32 (aligned to 16).
  const paramsData = new ArrayBuffer(32);
  const dv = new DataView(paramsData);
  dv.setUint32(0,  params.bands      ?? 6,                             true);
  dv.setUint32(4,  TFN_MAP[params.transferFn] ?? TFN_MAP['gentle-s'],  true);
  dv.setFloat32(8, params.steepness  ?? 8.0,                           true);
  dv.setFloat32(12, params.cycles    ?? 2.0,                           true);
  dv.setFloat32(16, params.gamma     ?? 1.0,                           true);
  const uniformBuf = createUniformBuffer(device, new Uint8Array(paramsData));

  const bindGroup = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: inputTex.createView() },
      { binding: 1, resource: outputTex.createView() },
      { binding: 2, resource: { buffer: uniformBuf } },
    ],
  });

  dispatch(device, pipeline, bindGroup, [
    Math.ceil(width  / 8),
    Math.ceil(height / 8),
  ]);

  copyToCanvas(device, context, outputTex, width, height);

  await device.queue.onSubmittedWorkDone();

  inputTex.destroy();
  outputTex.destroy();
  uniformBuf.destroy();
}

// --- dispose ---

export function dispose() {
  _state = null;
}
