# Eight compute paths compared

Same pixel effect, eight rendering backends, timed side-by-side. Two effects tested: **Natural Noise** (simple per-pixel lookup) and **Refract** (Gaussian blur + neural net forward pass).

## Key findings

- **GL is the clear winner for per-pixel GPU work.** Fragment shaders parallelise the neural net forward pass across thousands of GPU cores — 175x faster than CPU on Refract.
- **Parallelism (Workers) matters more than language (WASM) or vectorisation (SIMD)** when the workload is allocation-heavy. JS Workers gave a 4.5x speedup on Refract with zero algorithm changes.
- **WASM shines on tight numeric loops with minimal allocation — Refract's forward pass isn't that.** Per-pixel array allocations play to JS's JIT strengths; WASM pays crossing overhead instead.
- **The workload shape determines the winner.** Natural Noise is too fast (~20ms) for parallelism to help — the coordination cost exceeds the compute saved. Refract's heavier forward pass rewards every parallelism strategy.

## Timings

All times in milliseconds. Sequential execution with 200ms settling pause between renders. No caching — every pixel computed fresh.

### Natural Noise (800x800, per-pixel transfer + palette lookup)

| Engine | Time | Notes |
|---|---|---|
| CPU (JS) | ~20 ms | Baseline. Too fast for parallelism to help |
| Web Workers | ~47 ms | Slower — worker spin-up exceeds compute |
| WASM (Rust) | ~42 ms | Slower — crossing overhead on trivial work |
| WASM + Workers | ~59 ms | Coordination cost dominates |
| WASM + SIMD | ~44 ms | SIMD lanes wasted on simple lookups |
| WASM + SIMD + Workers | ~66 ms | Most overhead, least benefit |
| WebGL2 (fragment) | **~0.2 ms** | 100x faster. GPU eats per-pixel maps |
| WebGPU (compute) | ~8 ms | Fast but pipeline setup cost visible |

Natural Noise is too simple to benchmark compute paths fairly. The actual pixel work (greyscale, transfer function, palette lookup) is a handful of operations — any overhead from Workers, WASM, or GPU pipeline setup swamps the savings.

### Refract (800x600, Gaussian blur + 4-layer MLP forward pass)

| Engine | Time | Notes |
|---|---|---|
| CPU (JS) | ~3354 ms | Baseline. Full forward pass per pixel, no cache |
| Web Workers | ~739 ms | **4.5x speedup.** Cheapest win — no code change to the algorithm |
| WASM (Rust) | ~6812 ms | **Slower than JS.** Per-pixel allocation overhead |
| WASM + Workers | ~1296 ms | Parallelism rescues WASM |
| WASM + SIMD | ~4553 ms | 4-wide lanes help matrix multiply, but allocation pattern still hurts |
| WASM + SIMD + Workers | ~984 ms | Full CPU stack. Competitive with Workers alone |
| WebGL2 (fragment) | **~19 ms** | **175x faster.** Neural net maps perfectly to fragment shaders |
| WebGPU (compute) | ~333 ms | Blur runs on CPU (JS) before the compute shader — bottleneck is the CPU side |

## Analysis

### Why GL dominates

The Refract neural net forward pass is embarrassingly parallel: each pixel runs the same 4-layer MLP independently. A fragment shader runs this across thousands of GPU cores simultaneously. The weight matrix lives in a data texture (R32F, 11075 floats) accessed via `texelFetch` — no memory contention.

### Why WASM is slower than JS

Counter-intuitive, but the forward pass allocates small arrays per pixel (Fourier encoding vector, layer activations). JS's V8 JIT is heavily optimised for this pattern. WASM pays wasm-bindgen crossing overhead on each allocation. WASM wins when you have tight, allocation-free numeric loops — think matrix multiply on a pre-allocated buffer, not per-pixel object creation.

### Why Workers win on CPU

The forward pass is independent per pixel — perfect for tiling across `navigator.hardwareConcurrency` cores. No shared state, no synchronisation beyond the initial tile split and final recombination. 8 cores = nearly 8x speedup in theory; ~4.5x in practice due to tile coordination and uneven work distribution.

### Why GPU compute underperforms GL

The WebGPU renderer does blur on CPU (JavaScript `blurRgb`) before dispatching the forward pass to the compute shader. That CPU-side blur is the bottleneck — ~300ms of the ~333ms total. Moving blur to GPU (a separable Gaussian in a compute shader with shared memory) would bring this much closer to GL's time.

### The workload shape matters

Natural Noise proves that not every workload benefits from more compute power. At ~20ms baseline, the overhead of spinning up Workers, instantiating WASM, or setting up a GPU pipeline exceeds the compute itself. The right tool depends on the work, not the technology.

This is exactly why Phase 3 (table rendering from API data) will tell a different story — sorting, aggregation, and cell colouring over thousands of rows is a different workload shape where WASM and GPU compute may find their stride.

## The eight engines

| # | Engine | What it teaches |
|---|---|---|
| 1 | CPU (JS) | Baseline, main thread |
| 2 | Web Workers | Parallelism without changing the algorithm |
| 3 | WASM (Rust) | Cross-language compilation, wasm-bindgen, pixel buffer passing |
| 4 | WASM + Workers | WASM instantiated inside workers, tiled parallelism |
| 5 | WASM + SIMD | Rust `core::simd`, vectorised 4-wide lanes |
| 6 | WASM + SIMD + Workers | Full CPU stack: SIMD Rust across multiple workers |
| 7 | WebGL2 (fragment) | GPU fragment shaders, textures, uniforms, FBO ping-pong |
| 8 | WebGPU (compute) | Compute shaders, workgroups, storage buffers, WGSL |

## Test methodology

- Renders run sequentially, one at a time
- 200ms settling pause between each render (flush GPU, GC, release resources)
- No per-colour caching — every pixel runs the full computation
- Times measured with `performance.now()` around the render call only (excludes image loading and setup)
- Tested in Chrome on macOS (Apple Silicon)
