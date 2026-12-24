# WebGPU Compute Shader Cheat Sheet

> Target: image-processing compute shaders (Natural Noise, Refract).  
> Assumes WebGL2 background — notes focus on what's different.

---

## 1. Setup

```ts
// Requires HTTPS (or localhost). Check first:
if (!navigator.gpu) throw new Error('WebGPU not supported');

const adapter = await navigator.gpu.requestAdapter();
if (!adapter) throw new Error('No GPU adapter');

const device = await adapter.requestDevice();

// Error handling — validation errors are async:
device.addEventListener('uncapturederror', (e) => {
  console.error('WebGPU device error:', e.error.message);
});
```

**Browser support (Dec 2025):** Chrome/Edge (stable), Safari (TP), Firefox (nightly only).  
Unlike WebGL, no fallback — feature-detect and bail gracefully.

---

## 2. Compute Pipeline

```ts
const shaderModule = device.createShaderModule({
  label: 'my-effect',
  code: wgslSource, // string of WGSL
});

const pipeline = device.createComputePipeline({
  label: 'my-effect',
  layout: 'auto',          // let WebGPU infer bind group layout from shader
  compute: {
    module: shaderModule,
    entryPoint: 'main',    // optional if only one @compute fn
  },
});
```

`layout: 'auto'` is fine for single-pass work. Use an explicit
`GPUPipelineLayout` when two pipelines need to share bind groups.

---

## 3. Bind Groups — Textures + Uniforms

### JS side

```ts
// --- Input texture (read-only sampled) ---
const inputTex = device.createTexture({
  size: [width, height],
  format: 'rgba8unorm',
  usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
});

// --- Output texture (storage write) ---
const outputTex = device.createTexture({
  size: [width, height],
  format: 'rgba8unorm',
  usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_SRC,
});

// --- Uniform buffer (params) ---
const uniforms = new Float32Array([width, height, param1, param2]);
const uniformBuf = device.createBuffer({
  size: uniforms.byteLength,
  usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
});
device.queue.writeBuffer(uniformBuf, 0, uniforms);

// --- Bind group ---
const bindGroup = device.createBindGroup({
  layout: pipeline.getBindGroupLayout(0),
  entries: [
    { binding: 0, resource: inputTex.createView() },
    { binding: 1, resource: outputTex.createView() },
    { binding: 2, resource: { buffer: uniformBuf } },
  ],
});
```

### WGSL side

```wgsl
@group(0) @binding(0) var inputTex  : texture_2d<f32>;
@group(0) @binding(1) var outputTex : texture_storage_2d<rgba8unorm, write>;
@group(0) @binding(2) var<uniform>  params : Params;

struct Params {
  width  : f32,
  height : f32,
  param1 : f32,
  param2 : f32,
}
```

---

## 4. WGSL Syntax Quick-Ref

```wgsl
// Types
var x   : f32;
var v   : vec2<f32>;      // or vec2f (shorthand in WGSL 2023)
var uv  : vec4<f32>;
var idx : u32;
var i   : i32;

// Casts
let f = f32(some_u32);
let u = u32(some_f32);

// Vec construction / swizzle
let col = vec4<f32>(r, g, b, 1.0);
let rgb = col.rgb;         // swizzle
let grey = dot(col.rgb, vec3<f32>(0.299, 0.587, 0.114));

// Maths (all built-in)
clamp(v, 0.0, 1.0);  mix(a, b, t);  floor(x);  fract(x);
pow(x, 2.0);  exp(x);  log(x);  sqrt(x);  abs(x);  sign(x);

// Array indexing
var lut : array<f32, 256>;
let val = lut[idx];
```

---

## 5. Compute Entry Point

```wgsl
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid : vec3<u32>) {
  let pos = gid.xy;                       // pixel coordinate
  let dims = textureDimensions(outputTex);

  // Guard — threads beyond texture edge still fire
  if (pos.x >= dims.x || pos.y >= dims.y) { return; }

  // Read input
  let texel : vec4<f32> = textureLoad(inputTex, pos, 0); // mip 0

  // Write output
  let result = vec4<f32>(texel.r, texel.r, texel.r, 1.0);
  textureStore(outputTex, pos, result);
}
```

**Workgroup size 8×8 = 64 threads** — good default for image work. Max is 256
total (`device.limits.maxComputeInvocationsPerWorkgroup`).

---

## 6. Storage Textures vs Regular Textures

| Feature | `texture_2d<f32>` | `texture_storage_2d<fmt, mode>` |
|---|---|---|
| Read | `textureLoad(t, pos, mip)` | `textureLoad(t, pos, 0)` |
| Write | No | `textureStore(t, pos, val)` |
| Sample (bilinear etc) | Yes | No |
| Mip levels | Yes | 0 only |

**Storage format constraints:** `write`: `rgba8unorm`, `rgba16float`, `rgba32float`, `r32float` etc. `read_write`: **only** `r32float`, `r32sint`, `r32uint`. `bgra8unorm` (canvas default) **cannot** be a storage texture → see §8.

---

## 7. Workgroup Shared Memory (Tiled Blur)

Load a tile once into shared mem, avoid re-fetching from VRAM per sample.

```wgsl
const TILE   = 8u;
const RADIUS = 2u;
const PADDED = TILE + 2u * RADIUS;  // 12

var<workgroup> tile : array<array<f32, PADDED>, PADDED>;

@compute @workgroup_size(8, 8)
fn main(
  @builtin(global_invocation_id) gid : vec3<u32>,
  @builtin(local_invocation_id)  lid : vec3<u32>,
) {
  let pos  = gid.xy;
  let lpos = lid.xy;

  // Phase 1: load padded tile (each thread loads its texel + border)
  let src = vec2<i32>(pos) - vec2<i32>(RADIUS);
  let clamped = clamp(src, vec2<i32>(0), vec2<i32>(textureDimensions(inputTex)) - 1);
  tile[lpos.y + RADIUS][lpos.x + RADIUS] = textureLoad(inputTex, clamped, 0).r;

  workgroupBarrier(); // sync before reading shared mem

  // Phase 2: convolve from tile
  var acc = 0.0; var wsum = 0.0;
  for (var dy = -i32(RADIUS); dy <= i32(RADIUS); dy++) {
    let w = gaussian_weight(dy);
    acc  += tile[lpos.y + RADIUS + u32(dy)][lpos.x + RADIUS] * w;
    wsum += w;
  }
  textureStore(outputTex, pos, vec4<f32>(acc / wsum, 0.0, 0.0, 1.0));
}
```

`workgroupBarrier()` — mandatory memory fence before cross-thread reads. All
threads in the workgroup must reach it unconditionally (no conditional barriers).

---

## 8. Dispatch

```ts
const enc  = device.createCommandEncoder();
const pass = enc.beginComputePass();

pass.setPipeline(pipeline);
pass.setBindGroup(0, bindGroup);

// Dispatch enough workgroups to cover the image
// Integer ceiling: Math.ceil(w / 8)
const wgX = Math.ceil(width  / 8);
const wgY = Math.ceil(height / 8);
pass.dispatchWorkgroups(wgX, wgY);

pass.end();
device.queue.submit([enc.finish()]);
```

The shader guards `if (pos >= dims) return` to handle the partial last workgroup.

---

## 9. Getting Results to Canvas

`bgra8unorm` (canvas default) is not a valid storage texture. Use `rgba8unorm` and copy:

```ts
const ctx = canvas.getContext('webgpu')!;
ctx.configure({ device, format: navigator.gpu.getPreferredCanvasFormat() });

// After dispatch:
const enc = device.createCommandEncoder();
enc.copyTextureToTexture(
  { texture: outputTex },
  { texture: ctx.getCurrentTexture() },
  [width, height],
);
device.queue.submit([enc.finish()]);
```

**Direct canvas write** (skips copy, Chrome-only): configure canvas with
`usage: GPUTextureUsage.STORAGE_BINDING` and format `'bgra8unorm'` only if
`device.features.has('bgra8unorm-storage')` is true. Not portable — use the
copy approach unless perf demands it.

---

## 10. Uniform Buffer Alignment

WGSL structs follow std140-like alignment. Key rule: `vec3<f32>` is **16-byte
aligned** (not 12). Safe pattern — pack into `vec4` groups:

```wgsl
struct Params {
  dims  : vec2<f32>,   // width, height  — offset 0, size 8
  misc  : vec2<f32>,   // extra params   — offset 8, size 8
  time  : f32,                            // offset 16, size 4
  _pad  : vec3<f32>,  // explicit pad    — offset 20 → total 32
}
```

Or annotate with `@align(16)` on fields you're unsure about.

---

## 11. Common Gotchas

| Issue | Fix |
|---|---|
| `navigator.gpu` is undefined | Needs HTTPS or `localhost`. Chrome flags: `chrome://flags/#enable-unsafe-webgpu` |
| Shader silently does nothing | Add `device.pushErrorScope('validation')` / `popErrorScope()` around pipeline create |
| `bgra8unorm` as storage texture fails | Use `rgba8unorm` output + `copyTextureToTexture` to canvas |
| Texture format mismatch | Bind group format must exactly match WGSL `texture_storage_2d<FORMAT, ...>` |
| Uniform buffer reads zeros | `writeBuffer` before submit, not before `createBindGroup` |
| Dispatch crashes | Check `maxComputeWorkgroupsPerDimension` (usually 65535) |
| Barrier in conditional | `workgroupBarrier()` must be unconditionally reachable by all threads |
| `textureLoad` on storage tex | Use `read` or `read_write` access mode — default `write` only is not readable |

---

## 12. Multi-Pass Skeleton (Blur → Neural Net)

```ts
async function runRefract(device: GPUDevice, inputTex: GPUTexture) {
  // Intermediate textures
  const blurred = device.createTexture({ size, format: 'rgba8unorm',
    usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING });
  const output  = device.createTexture({ size, format: 'rgba8unorm',
    usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_SRC });

  const enc = device.createCommandEncoder();

  // Pass 1: Gaussian blur
  {
    const pass = enc.beginComputePass();
    pass.setPipeline(blurPipeline);
    pass.setBindGroup(0, blurBindGroup(inputTex, blurred));
    pass.dispatchWorkgroups(Math.ceil(W / 8), Math.ceil(H / 8));
    pass.end();
  }

  // No explicit barrier needed between passes — WebGPU handles
  // texture hazards at submit boundaries automatically.

  // Pass 2: MLP forward pass
  {
    const pass = enc.beginComputePass();
    pass.setPipeline(mlpPipeline);
    pass.setBindGroup(0, mlpBindGroup(blurred, output));
    pass.dispatchWorkgroups(Math.ceil(W / 8), Math.ceil(H / 8));
    pass.end();
  }

  enc.copyTextureToTexture({ texture: output }, { texture: ctx.getCurrentTexture() }, size);
  device.queue.submit([enc.finish()]);
}
```

Between compute passes in the same command encoder, texture read-after-write hazards are resolved automatically. `workgroupBarrier()` is only for **within** a single dispatch.

---

## Sources

- [MDN: WebGPU API](https://developer.mozilla.org/en-US/docs/Web/API/WebGPU_API)
- [WebGPU Fundamentals: Compute Shaders](https://webgpufundamentals.org/webgpu/lessons/webgpu-compute-shaders.html)
- [WebGPU Fundamentals: Storage Textures](https://webgpufundamentals.org/webgpu/lessons/webgpu-storage-textures.html)
- [WGSL Spec](https://gpuweb.github.io/gpuweb/wgsl/)
