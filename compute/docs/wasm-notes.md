# WASM Image Processing — Cheat Sheet

Target audience: web dev who knows Rust basics, hasn't done WASM.  
Use case: pixel loops (greyscale → LUT → palette) and neural net forward passes.

---

## 1. Toolchain setup

```bash
# Install wasm-pack (once)
curl https://rustwasm.github.io/wasm-pack/installer/init.sh -sSf | sh

# Or via cargo
cargo install wasm-pack
```

---

## 2. Cargo.toml

```toml
[package]
name = "compute-wasm"
version = "0.1.0"
edition = "2021"

[lib]
crate-type = ["cdylib"]   # required — produces .wasm + JS glue

[dependencies]
wasm-bindgen = "0.2"

[features]
default = []
simd = []                 # feature-gate so scalar build still works

# Release profile — critical for performance
[profile.release]
opt-level = 3
lto = true
codegen-units = 1

# wasm-pack profile config
[package.metadata.wasm-pack.profile.release]
wasm-opt = ["-O4"]        # runs wasm-opt after build
```

---

## 3. Build commands

```bash
# Standard release build (outputs to pkg/)
wasm-pack build --target web --release

# With SIMD enabled
RUSTFLAGS='-C target-feature=+simd128' \
  wasm-pack build --target web --release -- --features simd
```

**Output in `pkg/`:**
```
pkg/
  compute_wasm_bg.wasm      ← the binary
  compute_wasm.js           ← JS glue (init + exports)
  compute_wasm.d.ts         ← TypeScript types
  package.json
```

---

## 4. Exposing functions — wasm-bindgen basics

```rust
use wasm_bindgen::prelude::*;

// Simple: accepts slice, returns new Vec (involves a copy)
#[wasm_bindgen]
pub fn greyscale(pixels: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(pixels.len() / 4);
    for chunk in pixels.chunks_exact(4) {
        let grey = (chunk[0] as f32 * 0.299
            + chunk[1] as f32 * 0.587
            + chunk[2] as f32 * 0.114) as u8;
        out.push(grey);
    }
    out
}
```

For `ImageData.data` (Uint8ClampedArray), use `Clamped`:

```rust
use wasm_bindgen::Clamped;

// Accepts Uint8ClampedArray, returns Uint8ClampedArray
#[wasm_bindgen]
pub fn apply_lut(pixels: Clamped<Vec<u8>>, lut: &[u8]) -> Clamped<Vec<u8>> {
    let mut out = vec![0u8; pixels.len()];
    for (i, chunk) in pixels.chunks_exact(4).enumerate() {
        let grey = ((chunk[0] as u32 * 299
            + chunk[1] as u32 * 587
            + chunk[2] as u32 * 114) / 1000) as usize;
        let col = grey * 3;
        out[i * 4]     = lut[col];
        out[i * 4 + 1] = lut[col + 1];
        out[i * 4 + 2] = lut[col + 2];
        out[i * 4 + 3] = chunk[3];  // preserve alpha
    }
    Clamped(out)
}
```

---

## 5. JS side — passing ImageData

```js
import init, { apply_lut } from './pkg/compute_wasm.js';

await init();  // loads and compiles .wasm once

const ctx = canvas.getContext('2d');
const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);

// imageData.data is Uint8ClampedArray — pass directly
const result = apply_lut(imageData.data, lutTable);

// Put result back
const outImageData = new ImageData(result, canvas.width, canvas.height);
ctx.putImageData(outImageData, 0, 0);
```

---

## 6. Zero-copy pattern (avoid allocation in hot loop)

Allocate output buffer once in Rust, expose a pointer; JS writes input and reads output via views into WASM linear memory — no copy on the JS/WASM boundary.

```rust
use wasm_bindgen::prelude::*;

static mut INPUT_BUF: Vec<u8> = Vec::new();
static mut OUTPUT_BUF: Vec<u8> = Vec::new();

#[wasm_bindgen]
pub fn alloc_buffers(len: usize) {
    unsafe {
        INPUT_BUF = vec![0u8; len];
        OUTPUT_BUF = vec![0u8; len];
    }
}

#[wasm_bindgen]
pub fn input_ptr() -> *const u8 {
    unsafe { INPUT_BUF.as_ptr() }
}

#[wasm_bindgen]
pub fn output_ptr() -> *const u8 {
    unsafe { OUTPUT_BUF.as_ptr() }
}

#[wasm_bindgen]
pub fn process() {
    unsafe {
        // work directly on INPUT_BUF → OUTPUT_BUF
        // no allocation, no copy
    }
}
```

```js
import init, { alloc_buffers, input_ptr, output_ptr, process }
  from './pkg/compute_wasm.js';

const { memory } = await init();
const W = canvas.width, H = canvas.height;
const len = W * H * 4;

alloc_buffers(len);

// Views into WASM linear memory — no copy
const inView  = new Uint8ClampedArray(memory.buffer, input_ptr(), len);
const outView = new Uint8ClampedArray(memory.buffer, output_ptr(), len);

function render() {
    const src = ctx.getImageData(0, 0, W, H);
    inView.set(src.data);    // one typed-array copy (unavoidable for ImageData)
    process();
    ctx.putImageData(new ImageData(outView, W, H), 0, 0);
}
```

> Note: `memory.buffer` can be detached if WASM grows its heap — recreate views after each `alloc_buffers` call.

---

## 7. SIMD with `core::simd` (portable_simd)

Stable since **Rust 1.78**. Feature-gate so the crate compiles without it.

```rust
#[cfg(feature = "simd")]
use core::simd::prelude::*;

/// Greyscale dot product: 0.299R + 0.587G + 0.114B
/// Process 4 pixels per loop iteration (16 bytes at once)
#[cfg(feature = "simd")]
pub fn greyscale_simd(pixels: &[u8], out: &mut [u8]) {
    // weight vectors (broadcast same value to all 4 lanes)
    let wr = f32x4::splat(0.299);
    let wg = f32x4::splat(0.587);
    let wb = f32x4::splat(0.114);

    let chunks = pixels.chunks_exact(16);  // 4 pixels × 4 bytes
    let rem = chunks.remainder();

    for (i, chunk) in chunks.enumerate() {
        // extract R, G, B from interleaved RGBA
        let r = f32x4::from_array([
            chunk[0] as f32, chunk[4] as f32, chunk[8] as f32, chunk[12] as f32,
        ]);
        let g = f32x4::from_array([
            chunk[1] as f32, chunk[5] as f32, chunk[9] as f32, chunk[13] as f32,
        ]);
        let b = f32x4::from_array([
            chunk[2] as f32, chunk[6] as f32, chunk[10] as f32, chunk[14] as f32,
        ]);

        let grey = wr * r + wg * g + wb * b;
        let arr = grey.to_array();
        for (j, v) in arr.iter().enumerate() {
            out[i * 4 + j] = *v as u8;
        }
    }

    // scalar tail for leftover pixels
    scalar_tail(rem, out, (pixels.len() / 16) * 4);
}

// Always have a scalar fallback
#[cfg_attr(not(feature = "simd"), allow(dead_code))]
fn scalar_tail(rem: &[u8], out: &mut [u8], out_offset: usize) {
    for (i, chunk) in rem.chunks_exact(4).enumerate() {
        out[out_offset + i] = (chunk[0] as f32 * 0.299
            + chunk[1] as f32 * 0.587
            + chunk[2] as f32 * 0.114) as u8;
    }
}
```

**Build with SIMD:**
```bash
RUSTFLAGS='-C target-feature=+simd128' \
  wasm-pack build --target web --release -- --features simd
```

---

## 8. Lib structure — scalar + SIMD from same lib.rs

```
compute/wasm/
  Cargo.toml
  src/
    lib.rs          ← #[wasm_bindgen] exports, routes to impl
    greyscale.rs    ← scalar impl
    greyscale_simd.rs  ← SIMD impl, #[cfg(feature="simd")]
    lut.rs
    neural.rs
```

```rust
// lib.rs
mod greyscale;
#[cfg(feature = "simd")]
mod greyscale_simd;

#[wasm_bindgen]
pub fn apply_greyscale(pixels: &[u8]) -> Vec<u8> {
    #[cfg(feature = "simd")]
    return greyscale_simd::run(pixels);
    #[cfg(not(feature = "simd"))]
    return greyscale::run(pixels);
}
```

---

## 9. Browser SIMD support

WASM SIMD (128-bit fixed-width) is widely supported:

| Browser | Min version |
|---------|-------------|
| Chrome  | 91 (2021)   |
| Edge    | 91 (2021)   |
| Firefox | 89 (2021)   |
| Safari  | 16.4 (2023) |
| Samsung Internet | 16+ |

Global usage ~95%. Safe to ship without a fallback for modern targets.  
Ship two `.wasm` builds and feature-detect at runtime if you need to support Safari < 16.4.

---

## 10. Performance tips

- **Release build only.** Debug WASM is 10–50× slower. Always `--release`.
- **Avoid allocation in hot loops.** Pre-allocate output buffers, pass `&mut [u8]` refs.
- **`#[inline]`** on small inner functions the compiler may not auto-inline across modules.
- **`lto = true` + `codegen-units = 1`** in `[profile.release]` — meaningful size/speed gains.
- **wasm-opt `-O4`** (via `wasm-pack` metadata) shaves 10–30% off `.wasm` size.
- Prefer `chunks_exact` over `chunks` — avoids a bounds-check-laden remainder path in the main loop.

---

## 11. Common gotchas

| Issue | Fix |
|-------|-----|
| **Panics become JS exceptions** (unwind disabled by default) | Add `console_error_panic_hook` crate for readable messages in dev |
| **memory.buffer detached** after WASM heap growth | Recreate `Uint8ClampedArray` views after any WASM allocation |
| **`&[u8]` parameter copies data** on the boundary | Use zero-copy ptr pattern (§6) for large pixel buffers |
| **SIMD not activating** | Check `RUSTFLAGS` is set; verify with `wasm-objdump -d` for `v128` ops |
| **`.wasm` too large** | Enable LTO + wasm-opt; remove unused wasm-bindgen features |
| **init() not awaited** | `init()` returns a Promise — must `await` before calling exports |

---

## 12. Web Workers + WASM

WASM modules can be loaded inside a Worker — useful for off-main-thread pixel processing.

```js
// worker.js
import init, { apply_lut } from './pkg/compute_wasm.js';
let ready = init();  // load once per worker

self.onmessage = async ({ data: { pixels, lut } }) => {
    await ready;
    const result = apply_lut(pixels, lut);
    self.postMessage(result, [result.buffer]);  // transfer, not copy
};
```

```js
// main thread
const worker = new Worker('./worker.js', { type: 'module' });
worker.postMessage({ pixels: imageData.data, lut: lutTable });
worker.onmessage = ({ data }) => {
    ctx.putImageData(new ImageData(data, W, H), 0, 0);
};
```

> SharedArrayBuffer + Atomics enables true zero-copy to workers, but requires `Cross-Origin-Opener-Policy: same-origin` headers.

---

## Quick reference

```
cargo check --target wasm32-unknown-unknown        # fast typecheck
wasm-pack build --target web --dev                 # fast dev build (no opt)
wasm-pack build --target web --release             # production
wasm-objdump -x pkg/compute_wasm_bg.wasm | grep v128  # verify SIMD ops
```
