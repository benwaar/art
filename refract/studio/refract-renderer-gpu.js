import {
  initGPU, createComputePipeline, createStorageTexture,
  createUniformBuffer, dispatch, copyToCanvas,
} from '../../compute/gpu.js';
import { blurRgb } from './net.js';

let _state = null;

export async function init(canvas, spec, packedWeights) {
  const { device, context, format } = await initGPU(canvas);

  const shaderUrl = new URL('./refract.wgsl', import.meta.url);
  const wgslSource = await fetch(shaderUrl).then(r => {
    if (!r.ok) throw new Error(`Failed to load shader: ${r.status} ${r.url}`);
    return r.text();
  });

  const pipeline = await createComputePipeline(device, wgslSource);

  const weightBuf = device.createBuffer({
    size: packedWeights.byteLength,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    mappedAtCreation: true,
  });
  new Float32Array(weightBuf.getMappedRange()).set(packedWeights);
  weightBuf.unmap();

  _state = { device, context, format, pipeline, weightBuf };
}

export async function render(canvas, photo, sigma) {
  if (!_state) throw new Error('Call init() before render().');
  const { device, context, format, pipeline, weightBuf } = _state;

  const w = canvas.width;
  const h = canvas.height;

  context.configure({ device, format, alphaMode: 'premultiplied' });

  // Blur on CPU
  const tmpCanvas = document.createElement('canvas');
  tmpCanvas.width = w; tmpCanvas.height = h;
  const tmpCtx = tmpCanvas.getContext('2d');
  tmpCtx.drawImage(photo, 0, 0, w, h);
  const imgData = tmpCtx.getImageData(0, 0, w, h);
  const { data } = imgData;

  const src = new Float32Array(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    src[i * 3]     = data[i * 4]     / 255;
    src[i * 3 + 1] = data[i * 4 + 1] / 255;
    src[i * 3 + 2] = data[i * 4 + 2] / 255;
  }
  const blurredF = blurRgb(src, w, h, sigma);

  const blurred = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    blurred[i * 4]     = Math.round(blurredF[i * 3]     * 255);
    blurred[i * 4 + 1] = Math.round(blurredF[i * 3 + 1] * 255);
    blurred[i * 4 + 2] = Math.round(blurredF[i * 3 + 2] * 255);
    blurred[i * 4 + 3] = 255;
  }

  const inputTex = device.createTexture({
    size: [w, h],
    format: 'rgba8unorm',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  device.queue.writeTexture(
    { texture: inputTex },
    blurred,
    { bytesPerRow: w * 4, rowsPerImage: h },
    [w, h],
  );

  const outputTex = createStorageTexture(device, w, h);

  const bindGroup = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: inputTex.createView() },
      { binding: 1, resource: outputTex.createView() },
      { binding: 2, resource: { buffer: weightBuf } },
    ],
  });

  dispatch(device, pipeline, bindGroup, [
    Math.ceil(w / 8),
    Math.ceil(h / 8),
  ]);

  copyToCanvas(device, context, outputTex, w, h);

  await device.queue.onSubmittedWorkDone();

  inputTex.destroy();
  outputTex.destroy();
}

export function dispose() {
  _state = null;
}
