# NEXT — eight compute paths compared

Branch: `feature/no-ticket-gpu-rendering`

Goal: rebuild the Natural Noise and Refract rendering pipelines eight ways — from plain JS to WebGPU compute — and let the user flip between them from a dropdown in each studio page. Learn each compute model; compare speed, complexity, and trade-offs. This is tessera's entire SMART pillar (scalar → SIMD → multi-threaded → GPU) built as interactive art.

Reference: `misc/wip/shaders-FUTURE.md` (the original plan), `shaders/player/player.js` (working WebGL2 pipeline to reuse).

## The two effects

**Natural Noise** (`natural-noise/code/sketch-studio.js`)
- Greyscale → transfer function → band → palette lookup
- Per-pixel, no neighbour reads
- Currently ~2.4s at 800×800 using p5 `get()`/`set()`

**Refract** (`refract/studio/studio.js` + `net.js`)
- Gaussian blur → per-pixel neural net forward (fourier encode → 3-layer MLP → sigmoid)
- Blur reads neighbours; forward pass is per-pixel
- Chunked into 20k-pixel batches with progress indicator

## Design: renderer dropdown, not separate pages

Each studio page gets a `<select id="renderer">` with eight options:

| # | Option | What it teaches | Tessera relevance |
|---|--------|----------------|-------------------|
| 1 | **CPU (JS)** | Baseline, main thread | — |
| 2 | **Web Workers** | Parallelism without changing the algorithm — tile the image across `navigator.hardwareConcurrency` workers | Offloading compute from the UI thread |
| 3 | **WASM (Rust)** | Cross-language compilation, wasm-bindgen, passing pixel buffers | Tessera's core compute path |
| 4 | **WASM + Workers** | WASM instantiated inside worker(s), tiled parallelism | Tessera with multi-threaded aggregation |
| 5 | **WASM + SIMD** | Rust with `core::simd`, processing 4 pixels per instruction | Tessera's SIMD tier |
| 6 | **WASM + SIMD + Workers** | The full CPU stack: vectorised Rust across multiple workers | Tessera's peak CPU performance |
| 7 | **WebGL2 (fragment)** | GPU fragment shaders, textures, uniforms | Per-pixel effects, visual output |
| 8 | **WebGPU (compute)** | Compute shaders, workgroups, storage buffers | Tessera's future GPU aggregation tier |

Switching renderer re-renders with the same parameters. A timing badge shows ms after each render. All eight paths produce the same visual output.

The existing controls (sliders, image picker, style picker) stay the same — only the rendering backend changes.

## New project: `compute/`

A shared GPU scaffolding library alongside `natural-noise/`, `refract/`, `shaders/`. Both studios import from it. Future GPU work (tessera aggregation, new effects) builds on the same base.

```
compute/
  gl.js          — WebGL2 helpers: createProgram, fullscreen quad, texture from image,
                   FBO ping-pong, uniform setters, #include resolution
  gpu.js         — WebGPU helpers: adapter/device init, pipeline builder, bind group
                   helpers, storage texture setup, dispatch + readback
  timing.js      — performance.now() wrapper, renders a timing badge into any container
  shader.vert    — shared passthrough vertex shader (move from shaders/player/)
  wasm/          — Rust crate for WASM compute (wasm-pack, wasm-bindgen)
  README.md      — what this is, how to use it, what each module covers
```

Extracted from `shaders/player/player.js` (working WebGL2 pipeline) + new WebGPU equivalents. ES modules — each studio page imports what it needs.

## Steps

### Phase 0 — Research, scaffolding, baseline
- [x] **0a. Research: WebGL2 patterns** — sonnet agent. Cheat sheet → `compute/docs/webgl2-notes.md`.
- [x] **0b. Research: WebGPU patterns** — sonnet agent. Cheat sheet → `compute/docs/webgpu-notes.md`.
- [x] **0b2. Research: WASM image processing** — sonnet agent. wasm-bindgen, wasm-pack, passing ImageData to Rust, returning pixel buffers, SIMD via `core::simd` (stable in Rust 1.78+). → `compute/docs/wasm-notes.md`.
- [x] **0b3. Research: Web Workers for image tiling** — sonnet agent. Worker pool, `postMessage` with transferable `ImageData`, tiling strategy, `navigator.hardwareConcurrency`, instantiating WASM in workers. → `compute/docs/workers-notes.md`.
- [x] **0c. Build `compute/` scaffolding + testbed** — `compute/gl.js`, `compute/gpu.js`, `compute/timing.js`, `compute/testbed/` with CPU/GL/GPU side-by-side.
- [x] **0d. Baseline timing** — add `performance.now()` to both studio renderers. For natural-noise, rewrite `renderArt()` to use `pixels[]`.

### Phase 1 — Natural Noise (simpler effect first)
- [x] **1a. Web Workers renderer** — `natural-noise/code/nn-renderer-workers.js`. Tile the image into N chunks, post each to a worker, combine results. Shared worker script in `compute/worker-tile.js`.
- [x] **1b. WASM renderer** — Rust crate `compute/wasm/`. Port the render (greyscale → transfer → band → palette) to Rust. Expose via wasm-bindgen. Build with `wasm-pack build --target web`. JS wrapper `natural-noise/code/nn-renderer-wasm.js`.
- [x] **1c. WASM + Workers renderer** — `natural-noise/code/nn-renderer-wasm-workers.js`. Instantiate the WASM module in each worker, tile the image. Shared module worker `compute/worker-wasm-tile.js`.
- [x] **1d. WASM + SIMD renderer** — same Rust crate, feature-gated SIMD path using `core::simd`. Build with `RUSTFLAGS='-C target-feature=+simd128'`. Processes 4 pixels per lane. JS wrapper `natural-noise/code/nn-renderer-wasm-simd.js`.
- [x] **1e. WASM + SIMD + Workers renderer** — `natural-noise/code/nn-renderer-wasm-simd-workers.js`. SIMD-enabled WASM in workers. The full CPU stack.
- [x] **1f. WebGL2 renderer** — `natural-noise/code/nn-renderer-gl.js` + `natural-noise.frag`. Imports `compute/gl.js`.
- [x] **1g. WebGPU renderer** — `natural-noise/code/nn-renderer-gpu.js` + `natural-noise.wgsl`. Imports `compute/gpu.js`.
- [x] **1h. Dropdown + timing** — add renderer `<select>` to `studio.html` with all eight options. Each swaps the render path. Timing via `compute/timing.js`. Verify visual parity.

### Phase 2 — Refract (harder: blur + neural net)
- [x] **2a. Web Workers renderer** — tile the neural net forward pass across workers.
- [x] **2b. WASM renderer** — port `blurRgb` + `makeNet`/`forward` to Rust.
- [x] **2c. WASM + Workers renderer** — WASM net forward in workers.
- [x] **2d. WASM + SIMD renderer** — SIMD-vectorised blur and matrix multiply.
- [x] **2e. WASM + SIMD + Workers renderer** — full CPU stack for refract.
- [x] **2f. WebGL2 renderer** — FBO ping-pong blur + neural net forward in GLSL.
- [x] **2g. WebGPU renderer** — blur + neural net as compute shaders.
- [x] **2h. Dropdown + timing** — same pattern as natural-noise.
- [x] **2i. Testbed tabs** — both Natural Noise and Refract in testbed with tabs.
- [x] **2j. Fair timing** — sequential rendering (one at a time), remove CPU cache for equal work.

### Phase 3 — Table rendering from mock API data
- [ ] **3a. Mock API + data model** — a small mock REST endpoint (or JSON file) returning tabular data (rows × columns). Generic dataset — no product-specific references.
- [ ] **3b. CPU renderer** — render the table to canvas using 2D context. Measure layout + paint.
- [ ] **3c. Apply all 8 engines** — whichever compute paths make sense for table rendering (sorting, aggregation, cell colouring). Some engines may not apply — document which and why.
- [ ] **3d. Timing comparison** — same testbed pattern: sequential, one at a time, timing badges.

### Phase 4 — Write-up + site integration
- [ ] **4a. Explainer page** — `compute/docs/comparison.md` (or HTML). Timings table, what each approach taught, when to use which. Audience: web developers curious about compute in the browser.
- [ ] **4b. Site integration** — update `site/index.html` links, rebuild with `bash site/build.sh`, verify from `_site/`.
- [ ] **4c. Commit + push** — squash merge to main (see memory: art git workflow).

## Timings table

Collect after each step. Fill in as we go.

| Version | Natural Noise (800×800) | Refract (800×600) |
|---|---|---|
| CPU — p5 get/set (original) | ~2400 ms | — |
| CPU — pixels[] (step 0d) | ~39 ms | — |
| CPU — getImageData (current) | — | ~3404 ms |
| Web Workers (N tiles) | ~36 ms | ~727 ms |
| WASM (Rust, main thread) | ~23 ms | ~6894 ms |
| WASM + Workers (Rust, N tiles) | ~29 ms | ~1597 ms |
| WASM + SIMD | ~24 ms | ~4751 ms |
| WASM + SIMD + Workers | ~32 ms | ~898 ms |
| WebGL2 fragment shader | ~3 ms | ~10 ms |
| WebGPU compute shader | ~10-16 ms | ~344 ms |
| WebGPU compute + blur (naive) | — | |
| WebGPU compute + blur (shared mem) | — | |

## Agent parallelism

- **Phase 0**: 0a, 0b, 0b2, 0b3 are independent research — parallel sonnet agents. 0c builds scaffolding. 0d is a quick edit.
- **Phase 1**: 1a, 1b, 1f, 1g are independent — parallel sonnet agents. 1d depends on 1b (same crate, SIMD feature flag). 1c and 1e depend on 1b + workers. 1h wires them together, do in main.
- **Phase 2**: 2a–2g are largely independent — parallel sonnet agents. 2h in main.
- **Phase 3**: sequential.

## File structure

```
compute/                          ← NEW: shared compute scaffolding
  gl.js                           — WebGL2 helpers (extracted from shaders/player)
  gpu.js                          — WebGPU helpers
  timing.js                       — performance.now() wrapper + timing badge
  shader.vert                     — shared passthrough vertex shader
  worker-tile.js                  — generic tiling worker (receives a chunk, runs a render fn)
  wasm/                           — Rust crate (wasm-pack, wasm-bindgen)
    Cargo.toml
    src/lib.rs                    — natural-noise + refract render in Rust
  testbed/
    index.html                    — test page: runs the effect on all backends, side-by-side
    testbed.js                    — wires up all renderers on the same input image
    baseline-cpu.js               — standalone JS render (no p5 dependency)
  docs/
    webgl2-notes.md               — research cheat sheet (phase 0a)
    webgpu-notes.md               — research cheat sheet (phase 0b)
    wasm-notes.md                 — research cheat sheet (phase 0b2)
    workers-notes.md              — research cheat sheet (phase 0b3)
  README.md

natural-noise/code/
  sketch-studio.js                — existing CPU renderer (unchanged, baseline option)
  nn-renderer-workers.js          — Web Workers renderer
  nn-renderer-wasm.js             — WASM renderer (loads compute/wasm/)
  nn-renderer-wasm-workers.js     — WASM + Workers renderer
  nn-renderer-wasm-simd.js        — WASM + SIMD renderer
  nn-renderer-wasm-simd-workers.js — WASM + SIMD + Workers renderer
  nn-renderer-gl.js               — WebGL2 renderer (imports compute/gl.js)
  natural-noise.frag              — GLSL fragment shader
  nn-renderer-gpu.js              — WebGPU renderer (imports compute/gpu.js)
  natural-noise.wgsl              — WGSL compute shader

refract/studio/
  studio.js + net.js              — existing CPU renderer (unchanged, baseline option)
  refract-renderer-workers.js     — Web Workers renderer
  refract-renderer-wasm.js        — WASM renderer
  refract-renderer-wasm-workers.js — WASM + Workers renderer
  refract-renderer-wasm-simd.js   — WASM + SIMD renderer
  refract-renderer-wasm-simd-workers.js — WASM + SIMD + Workers renderer
  refract-renderer-gl.js          — WebGL2 renderer (imports compute/gl.js)
  refract.frag                    — GLSL fragment shader
  refract-renderer-gpu.js         — WebGPU renderer (imports compute/gpu.js)
  refract.wgsl                    — WGSL compute shader (+ shared memory blur variant)
```

## Notes

- Keep the current JS code as-is — it's the "CPU (JS)" option in the dropdown, not replaced.
- WebGPU needs secure context — `localhost` or HTTPS. `python3 -m http.server` works.
- WebGPU browser support: Chrome, Edge, Firefox. Not Safari/iOS yet. Show a message if `navigator.gpu` is missing.
- WASM built with `wasm-pack build --target web` into `compute/wasm/pkg/`.
- Keep finished reference versions intact (memory: keep-reference-versions).
- No PII in fixtures/samples.
- Commit after each phase completes.
