// compute/gpu.js — reusable WebGPU helpers for image-processing compute shaders.
//
// Usage:
//   import { initGPU, createComputePipeline, createUniformBuffer, dispatch, copyToCanvas } from '../compute/gpu.js';
//   const { device, context, format } = await initGPU(canvas);
//   const pipeline = await createComputePipeline(device, wgslSource);
//   dispatch(device, pipeline, bindGroup, [ceil(w/8), ceil(h/8)]);
//   copyToCanvas(device, context, outputTexture);

// --- Device init ---

export async function initGPU(canvas) {
  if (!navigator.gpu) {
    throw new Error('WebGPU not supported — try Chrome, Edge, or Firefox.');
  }
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error('No WebGPU adapter found.');
  const device = await adapter.requestDevice();

  const context = canvas.getContext('webgpu');
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: 'premultiplied' });

  return { device, adapter, context, format };
}

// --- Compute pipeline ---

export async function createComputePipeline(device, wgslSource, entryPoint = 'main') {
  const module = device.createShaderModule({ code: wgslSource });
  const info = await module.getCompilationInfo();
  const errors = info.messages.filter(m => m.type === 'error');
  if (errors.length) {
    throw new Error('WGSL compile errors:\n' + errors.map(e => e.message).join('\n'));
  }
  return device.createComputePipeline({
    layout: 'auto',
    compute: { module, entryPoint },
  });
}

// --- Textures ---

export function createStorageTexture(device, width, height, format = 'rgba8unorm') {
  return device.createTexture({
    size: [width, height],
    format,
    usage:
      GPUTextureUsage.STORAGE_BINDING |
      GPUTextureUsage.TEXTURE_BINDING |
      GPUTextureUsage.COPY_SRC |
      GPUTextureUsage.COPY_DST,
  });
}

export function createTextureFromImage(device, img) {
  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0);
  const imageData = ctx.getImageData(0, 0, img.width, img.height);

  const texture = device.createTexture({
    size: [img.width, img.height],
    format: 'rgba8unorm',
    usage:
      GPUTextureUsage.TEXTURE_BINDING |
      GPUTextureUsage.COPY_DST |
      GPUTextureUsage.RENDER_ATTACHMENT,
  });

  device.queue.writeTexture(
    { texture },
    imageData.data,
    { bytesPerRow: img.width * 4, rowsPerImage: img.height },
    [img.width, img.height],
  );

  return texture;
}

// --- Buffers ---

export function createUniformBuffer(device, data) {
  const aligned = alignTo(data.byteLength, 16);
  const buffer = device.createBuffer({
    size: aligned,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    mappedAtCreation: true,
  });
  new Uint8Array(buffer.getMappedRange()).set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
  buffer.unmap();
  return buffer;
}

export function updateUniformBuffer(device, buffer, data) {
  device.queue.writeBuffer(buffer, 0, data);
}

function alignTo(size, alignment) {
  return Math.ceil(size / alignment) * alignment;
}

// --- Dispatch ---

export function dispatch(device, pipeline, bindGroup, workgroupCounts) {
  const encoder = device.createCommandEncoder();
  const pass = encoder.beginComputePass();
  pass.setPipeline(pipeline);
  pass.setBindGroup(0, bindGroup);
  pass.dispatchWorkgroups(...workgroupCounts);
  pass.end();
  device.queue.submit([encoder.finish()]);
}

// --- Copy result to canvas ---

export function copyToCanvas(device, context, sourceTexture, width, height) {
  const canvasTex = context.getCurrentTexture();
  const encoder = device.createCommandEncoder();

  if (canvasTex.format === sourceTexture.format) {
    encoder.copyTextureToTexture(
      { texture: sourceTexture },
      { texture: canvasTex },
      [width, height],
    );
  } else {
    // Format mismatch (e.g. rgba8unorm source, bgra8unorm canvas) — use a render pass to blit
    const module = device.createShaderModule({
      code: `
        @vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4<f32> {
          var pos = array<vec2<f32>, 3>(vec2(-1,-1), vec2(3,-1), vec2(-1,3));
          return vec4(pos[i], 0, 1);
        }
        @group(0) @binding(0) var t: texture_2d<f32>;
        @fragment fn fs(@builtin(position) pos: vec4<f32>) -> @location(0) vec4<f32> {
          return textureLoad(t, vec2<i32>(i32(pos.x), i32(pos.y)), 0);
        }
      `,
    });
    const pipeline = device.createRenderPipeline({
      layout: 'auto',
      vertex: { module, entryPoint: 'vs' },
      fragment: {
        module,
        entryPoint: 'fs',
        targets: [{ format: canvasTex.format }],
      },
    });
    const bg = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: sourceTexture.createView() }],
    });
    const pass = encoder.beginRenderPass({
      colorAttachments: [{
        view: canvasTex.createView(),
        loadOp: 'clear',
        storeOp: 'store',
      }],
    });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bg);
    pass.draw(3);
    pass.end();
  }

  device.queue.submit([encoder.finish()]);
}

// --- Read texture back to ImageData (for comparison) ---

export async function readTexture(device, texture, width, height) {
  const bytesPerRow = alignTo(width * 4, 256);
  const buffer = device.createBuffer({
    size: bytesPerRow * height,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  });

  const encoder = device.createCommandEncoder();
  encoder.copyTextureToBuffer(
    { texture },
    { buffer, bytesPerRow },
    [width, height],
  );
  device.queue.submit([encoder.finish()]);

  await buffer.mapAsync(GPUMapMode.READ);
  const data = new Uint8Array(buffer.getMappedRange());

  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let row = 0; row < height; row++) {
    const src = data.subarray(row * bytesPerRow, row * bytesPerRow + width * 4);
    pixels.set(src, row * width * 4);
  }
  buffer.unmap();
  buffer.destroy();

  return new ImageData(pixels, width, height);
}

// --- Image loading (shared with gl.js) ---

export function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load image: ' + url));
    img.src = url;
  });
}
