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

## Phase 3 — Table compute (200k rows)

A different workload shape: tabular data, not pixels. 200k rows, 12 columns. Four algorithms tested: sort (quicksort/bitonic), group-by aggregation, compound filter, and heatmap colour mapping.

### Key findings

- **WASM sort (34.6ms) beats JS sort (41ms).** Tight comparison loop with pre-allocated buffers — the workload WASM was designed for. No per-element allocation, no crossing overhead.
- **Workers are slower than single-threaded** for this dataset size. At ~46ms total, the coordination cost (tile, post, merge) exceeds the parallelism benefit — same pattern as Natural Noise.
- **GPU is slowest (111ms).** Bitonic sort requires 171 sequential dispatch passes for 200k elements. Each pass is a GPU round-trip. The overhead per dispatch dominates the actual compute.
- **GroupBy, Filter, Heatmap are trivial** (~1-7ms). Sort dominates the total. A larger dataset or more complex aggregation would shift the balance.

### Overall timings (200k rows)

| Engine | Total | Sort | GroupBy | Filter | Heatmap |
|---|---|---|---|---|---|
| CPU (JS) | **46.0 ms** | 41.0 | 1.0 | 1.7 | 2.3 |
| WASM (Rust) | **46.9 ms** | 34.6 | 1.3 | 3.8 | 7.2 |
| WASM + SIMD | **49.4 ms** | 39.3 | 1.4 | 3.2 | 5.5 |
| Web Workers | **52.2 ms** | 45.6 | 2.1 | 1.7 | 2.8 |
| WASM + SIMD + Workers | **54.7 ms** | 51.7 | 0.8 | 1.1 | 1.1 |
| WASM + Workers | **58.5 ms** | 55.1 | 0.9 | 1.2 | 1.3 |
| WebGL2 (fragment) | N/A | — | — | — | — |
| WebGPU (compute) | **111.4 ms** | 102.0 | 3.2 | 4.4 | 1.8 |

### Analysis

**WASM finds its stride on sort.** Unlike Refract's forward pass (allocation-heavy, small arrays per pixel), sorting 200k floats is a tight loop over pre-allocated arrays. WASM's ahead-of-time compilation and predictable memory layout beat JS's JIT here. This is the workload pattern where WASM makes sense in production.

**SIMD doesn't help sort.** Comparison-based sorting is inherently sequential per element. SIMD lanes help with filter predicate evaluation and heatmap mapping (embarrassingly parallel per row), but the SIMD sort just calls the scalar version.

**Workers + WASM has the best group-by/filter/heatmap** (sub-1ms). But the sort merge phase (k-way merge of sorted chunks) is expensive enough to negate the savings. For a workload dominated by aggregation rather than sorting, Workers would win.

**GPU's bitonic sort is architecturally correct but practically slow.** Each of the O(log²N) passes requires a separate dispatch. GPU compute shines when you can do one large dispatch with high occupancy — not 171 tiny ones. A radix sort (fewer passes, more work per pass) would be faster.

### The complete picture

| Workload | Winner | Why |
|---|---|---|
| Simple per-pixel (Natural Noise) | WebGL2 | GPU parallel, work too trivial for CPU overhead |
| Heavy per-pixel (Refract MLP) | WebGL2 | Embarrassingly parallel neural net, GPU has 1000s of cores |
| Tabular sort (200k rows) | WASM | Tight numeric loop, pre-allocated, no allocation overhead |
| Tabular aggregation | WASM + Workers | Partition + merge parallelises well, WASM wins the inner loop |
| Tabular filter/heatmap | Workers or WASM+Workers | Per-row predicate is embarrassingly parallel |

**The right tool depends on the workload shape.** GPU for massive parallelism with uniform work. WASM for tight numeric loops. Workers when the work is large enough to amortise coordination cost. JS when nothing else is worth the complexity.
