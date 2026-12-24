// compute/testbed/testbed.js — wires all 8 renderers on the same image.
import { renderCPU } from './baseline-cpu.js';
import { timeSync, renderBadge } from '../timing.js';

const $ = (id) => document.getElementById(id);

const cpuCanvas = $('c-cpu');
const workersCanvas = $('c-workers');
const wasmCanvas = $('c-wasm');
const wasmWorkersCanvas = $('c-wasm-workers');
const wasmSimdCanvas = $('c-wasm-simd');
const wasmSimdWorkersCanvas = $('c-wasm-simd-workers');
const glCanvas = $('c-gl');
const gpuCanvas = $('c-gpu');

let sourceImageData = null;
let sourceCanvas = null;

function getParams() {
  return {
    transferFn: $('tfn').value,
    bands: Number($('bands').value),
    steepness: Number($('steepness').value),
    cycles: Number($('cycles').value),
    gamma: Number($('gamma').value),
  };
}

// --- CPU renderer ---

function runCPU() {
  if (!sourceImageData) return;
  const { ms, result } = timeSync(() => renderCPU(sourceImageData, getParams()));
  cpuCanvas.width = result.width;
  cpuCanvas.height = result.height;
  cpuCanvas.getContext('2d').putImageData(result, 0, 0);
  renderBadge($('slot-cpu'), ms, 'CPU');
}

// --- ImageData-based renderers (Workers, WASM variants) ---

let workersRenderer = null;
let wasmRenderer = null;
let wasmWorkersRenderer = null;
let wasmSimdRenderer = null;
let wasmSimdWorkersRenderer = null;

async function initImageDataRenderers() {
  try { workersRenderer = await import('../../natural-noise/code/nn-renderer-workers.js'); } catch (e) { $('slot-workers').innerHTML += `<div class="unsupported">${e.message}</div>`; }
  try { wasmRenderer = await import('../../natural-noise/code/nn-renderer-wasm.js'); } catch (e) { $('slot-wasm').innerHTML += `<div class="unsupported">${e.message}</div>`; }
  try { wasmWorkersRenderer = await import('../../natural-noise/code/nn-renderer-wasm-workers.js'); } catch (e) { $('slot-wasm-workers').innerHTML += `<div class="unsupported">${e.message}</div>`; }
  try { wasmSimdRenderer = await import('../../natural-noise/code/nn-renderer-wasm-simd.js'); } catch (e) { $('slot-wasm-simd').innerHTML += `<div class="unsupported">${e.message}</div>`; }
  try { wasmSimdWorkersRenderer = await import('../../natural-noise/code/nn-renderer-wasm-simd-workers.js'); } catch (e) { $('slot-wasm-simd-workers').innerHTML += `<div class="unsupported">${e.message}</div>`; }
}

async function runImageDataRenderer(renderer, canvas, slotId, label) {
  if (!renderer || !sourceImageData) return;
  const t0 = performance.now();
  const result = await renderer.render(sourceImageData, getParams());
  const ms = performance.now() - t0;
  canvas.width = result.width; canvas.height = result.height;
  canvas.getContext('2d').putImageData(result, 0, 0);
  renderBadge($(slotId), ms, label);
}

// --- WebGL2 renderer (placeholder until phase 1a) ---

let glRenderer = null;

async function initGL() {
  try {
    const { initGL: init, compileProgram, createQuad, textureFromImage, drawQuad, setUniforms, bindTexture, PASSTHROUGH_VERT } = await import('../gl.js');
    const gl = init(glCanvas);

    const fragSrc = `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 fragColor;

uniform sampler2D uTexture;
uniform int uBands;
uniform int uTransferFn;
uniform float uSteepness;
uniform float uCycles;
uniform float uGamma;
uniform vec3 uPalette[8];

float applyTransfer(float x) {
  if (uTransferFn == 0) return x; // linear
  if (uTransferFn == 1) return 1.0 / (1.0 + exp(-uSteepness * (x - 0.5))); // gentle-s
  if (uTransferFn == 2) return (sin(x * 3.14159265 * uCycles) + 1.0) / 2.0; // wave
  if (uTransferFn == 3) return floor(x * float(uBands)) / float(uBands); // posterize
  if (uTransferFn == 4) return pow(x, uGamma); // contrast
  if (uTransferFn == 5) { // invert-s
    float inv = 1.0 - x;
    return 1.0 / (1.0 + exp(-uSteepness * (inv - 0.5)));
  }
  if (uTransferFn == 6) return 1.0 / (1.0 + exp(-uSteepness * (x - 0.5))); // sigmoid
  return x;
}

void main() {
  vec4 texel = texture(uTexture, vUV);
  float gray = 0.299 * texel.r + 0.587 * texel.g + 0.114 * texel.b;
  float v = applyTransfer(gray);
  int band = int(min(float(uBands - 1), floor(v * float(uBands))));
  int idx = band - (band / 8) * 8; // band % 8
  fragColor = vec4(uPalette[idx], 1.0);
}
`;

    const program = compileProgram(gl, PASSTHROUGH_VERT, fragSrc);
    const quad = createQuad(gl, program);

    // Set palette uniform
    gl.useProgram(program);
    const palette = [
      0x68/255, 0x43/255, 0x43/255,
      0x35/255, 0x23/255, 0x1a/255,
      0x9c/255, 0x84/255, 0x58/255,
      0x03/255, 0x6c/255, 0x44/255,
      0x22/255, 0x27/255, 0x45/255,
      0x01/255, 0x4f/255, 0xcd/255,
      0x73/255, 0x3e/255, 0x3d/255,
      0xf3/255, 0x65/255, 0x1b/255,
    ];
    for (let i = 0; i < 8; i++) {
      const loc = gl.getUniformLocation(program, `uPalette[${i}]`);
      if (loc) gl.uniform3f(loc, palette[i*3], palette[i*3+1], palette[i*3+2]);
    }

    glRenderer = { gl, program, quad, textureFromImage, drawQuad, setUniforms, bindTexture };
  } catch (e) {
    $('slot-gl').innerHTML = `<h3>WebGL2 (fragment shader)</h3><div class="unsupported">${e.message}</div>`;
  }
}

const TFN_MAP = { 'linear': 0, 'gentle-s': 1, 'wave': 2, 'posterize': 3, 'contrast': 4, 'invert-s': 5, 'sigmoid': 6 };

function runGL() {
  if (!glRenderer || !sourceImageData) return;
  const { gl, program, quad, drawQuad, setUniforms, bindTexture } = glRenderer;
  const params = getParams();

  glCanvas.width = sourceImageData.width;
  glCanvas.height = sourceImageData.height;
  gl.viewport(0, 0, glCanvas.width, glCanvas.height);

  // Upload original source image as texture
  const tex = glRenderer.textureFromImage(gl, sourceCanvas, { filter: 'nearest' });

  const t0 = performance.now();
  setUniforms(gl, program, {
    uBands: { int: params.bands },
    uTransferFn: { int: TFN_MAP[params.transferFn] ?? 0 },
    uSteepness: params.steepness,
    uCycles: params.cycles,
    uGamma: params.gamma,
  });
  bindTexture(gl, tex, 0);
  gl.useProgram(program);
  gl.uniform1i(gl.getUniformLocation(program, 'uTexture'), 0);
  drawQuad(gl, program, quad);
  gl.finish();
  const ms = performance.now() - t0;

  gl.deleteTexture(tex);
  renderBadge($('slot-gl'), ms, 'GL');
}

// --- WebGPU renderer (placeholder until phase 1b) ---

let gpuRenderer = null;

async function initGPU() {
  try {
    if (!navigator.gpu) throw new Error('WebGPU not supported');
    const { initGPU: init, createComputePipeline, createTextureFromImage: createTex,
            createStorageTexture, createUniformBuffer, updateUniformBuffer,
            dispatch: gpuDispatch, copyToCanvas } = await import('../gpu.js');

    const { device, context, format } = await init(gpuCanvas);

    const wgslSource = `
struct Params {
  bands: u32,
  transfer_fn: u32,
  steepness: f32,
  cycles: f32,
  gamma: f32,
}

@group(0) @binding(0) var inputTex: texture_2d<f32>;
@group(0) @binding(1) var outputTex: texture_storage_2d<rgba8unorm, write>;
@group(0) @binding(2) var<uniform> params: Params;

const palette = array<vec3<f32>, 8>(
  vec3<f32>(0.408, 0.263, 0.263),
  vec3<f32>(0.208, 0.137, 0.102),
  vec3<f32>(0.612, 0.518, 0.345),
  vec3<f32>(0.012, 0.424, 0.267),
  vec3<f32>(0.133, 0.153, 0.271),
  vec3<f32>(0.004, 0.310, 0.804),
  vec3<f32>(0.451, 0.243, 0.239),
  vec3<f32>(0.953, 0.396, 0.106),
);

fn apply_transfer(x: f32) -> f32 {
  let tf = params.transfer_fn;
  if (tf == 0u) { return x; } // linear
  if (tf == 1u) { return 1.0 / (1.0 + exp(-params.steepness * (x - 0.5))); } // gentle-s
  if (tf == 2u) { return (sin(x * 3.14159265 * params.cycles) + 1.0) / 2.0; } // wave
  if (tf == 3u) { return floor(x * f32(params.bands)) / f32(params.bands); } // posterize
  if (tf == 4u) { return pow(x, params.gamma); } // contrast
  if (tf == 5u) { // invert-s
    let inv = 1.0 - x;
    return 1.0 / (1.0 + exp(-params.steepness * (inv - 0.5)));
  }
  if (tf == 6u) { return 1.0 / (1.0 + exp(-params.steepness * (x - 0.5))); } // sigmoid
  return x;
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let dims = textureDimensions(inputTex);
  if (gid.x >= dims.x || gid.y >= dims.y) { return; }

  let texel = textureLoad(inputTex, vec2<i32>(i32(gid.x), i32(gid.y)), 0);
  let gray = 0.299 * texel.r + 0.587 * texel.g + 0.114 * texel.b;
  let v = apply_transfer(gray);
  let band = u32(min(f32(params.bands - 1u), floor(v * f32(params.bands))));
  let idx = band % 8u;
  let color = palette[idx];
  textureStore(outputTex, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(color, 1.0));
}
`;

    const pipeline = await createComputePipeline(device, wgslSource);

    gpuRenderer = { device, context, format, pipeline, createTex, createStorageTexture,
                    createUniformBuffer, updateUniformBuffer, gpuDispatch, copyToCanvas };
  } catch (e) {
    $('slot-gpu').innerHTML = `<h3>WebGPU (compute shader)</h3><div class="unsupported">${e.message}</div>`;
  }
}

async function runGPU() {
  if (!gpuRenderer || !sourceImageData) return;
  const { device, context, pipeline, createStorageTexture, createUniformBuffer,
          gpuDispatch, copyToCanvas } = gpuRenderer;
  const params = getParams();
  const w = sourceImageData.width, h = sourceImageData.height;

  gpuCanvas.width = w;
  gpuCanvas.height = h;
  context.configure({ device, format: gpuRenderer.format, alphaMode: 'premultiplied' });

  // Upload source image
  const inputTex = device.createTexture({
    size: [w, h],
    format: 'rgba8unorm',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  device.queue.writeTexture(
    { texture: inputTex },
    sourceImageData.data,
    { bytesPerRow: w * 4, rowsPerImage: h },
    [w, h],
  );

  const outputTex = createStorageTexture(device, w, h);

  const paramsData = new ArrayBuffer(32);
  const paramsView = new DataView(paramsData);
  paramsView.setUint32(0, params.bands, true);
  paramsView.setUint32(4, TFN_MAP[params.transferFn] ?? 0, true);
  paramsView.setFloat32(8, params.steepness, true);
  paramsView.setFloat32(12, params.cycles, true);
  paramsView.setFloat32(16, params.gamma, true);
  const uniformBuf = createUniformBuffer(device, new Uint8Array(paramsData));

  const bindGroup = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: inputTex.createView() },
      { binding: 1, resource: outputTex.createView() },
      { binding: 2, resource: { buffer: uniformBuf } },
    ],
  });

  const t0 = performance.now();
  gpuDispatch(device, pipeline, bindGroup, [Math.ceil(w / 8), Math.ceil(h / 8)]);
  copyToCanvas(device, context, outputTex, w, h);
  await device.queue.onSubmittedWorkDone();
  const ms = performance.now() - t0;

  inputTex.destroy();
  outputTex.destroy();
  uniformBuf.destroy();
  renderBadge($('slot-gpu'), ms, 'GPU');
}

// --- Main ---

async function loadTestImage() {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  await new Promise((resolve, reject) => {
    img.onload = resolve;
    img.onerror = reject;
    img.src = '../../natural-noise/code/img1.png';
  });
  sourceCanvas = document.createElement('canvas');
  sourceCanvas.width = img.width;
  sourceCanvas.height = img.height;
  const ctx = sourceCanvas.getContext('2d');
  ctx.drawImage(img, 0, 0);
  sourceImageData = ctx.getImageData(0, 0, img.width, img.height);
}

async function renderAll() {
  runCPU();
  runGL();
  await Promise.all([
    runImageDataRenderer(workersRenderer, workersCanvas, 'slot-workers', 'Workers'),
    runImageDataRenderer(wasmRenderer, wasmCanvas, 'slot-wasm', 'WASM'),
    runImageDataRenderer(wasmWorkersRenderer, wasmWorkersCanvas, 'slot-wasm-workers', 'WASM+W'),
    runImageDataRenderer(wasmSimdRenderer, wasmSimdCanvas, 'slot-wasm-simd', 'SIMD'),
    runImageDataRenderer(wasmSimdWorkersRenderer, wasmSimdWorkersCanvas, 'slot-wasm-simd-workers', 'SIMD+W'),
    runGPU(),
  ]);
}

async function main() {
  await loadTestImage();
  await Promise.all([initGL(), initGPU(), initImageDataRenderers()]);
  await renderAll();

  $('run').addEventListener('click', () => renderAll());
  for (const id of ['tfn', 'bands', 'steepness', 'cycles', 'gamma']) {
    $(id).addEventListener('input', () => renderAll());
  }
}

main().catch(e => console.error('Testbed failed:', e));
