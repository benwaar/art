# Eight compute paths compared

Same pixel effect, eight rendering backends, timed side-by-side. Three workloads tested: **Natural Noise** (simple per-pixel lookup), **Refract** (Gaussian blur + neural net forward pass), and **Table** (six algorithms over 1M rows of tabular data).

## Key findings

- **GL is the clear winner for per-pixel GPU work.** Fragment shaders parallelise the neural net forward pass across thousands of GPU cores — 339x faster than CPU on Refract.
- **Workers are surprisingly effective once warmed up.** With JIT warmup, JS Workers gave a 7x speedup on Refract and 2.4x on Natural Noise with zero algorithm changes. Previous numbers without warmup understated Workers' benefit.
- **WASM shines on tight numeric loops — table sort, not pixel-level allocation.** Table sort at 1M rows: WASM 39ms vs JS Workers 105ms. But Refract's per-pixel allocations play to JS's JIT strengths; WASM pays crossing overhead instead.
- **WASM+SIMD wins the table benchmark overall (93.8ms at 1M rows).** SIMD lanes help heatmap and filter; scalar fallback for sort. At scale, this is the fastest single-threaded path.
- **Workers add overhead at small scale, win at large scale.** At 200k rows Workers are slower than single-threaded WASM. At 1M rows, WASM+Workers' parallel aggregation offsets the sort merge cost — but WASM+SIMD still wins by avoiding coordination entirely.
- **GPU compute has the fastest sort (20.8ms at 1M) but worst topN (23.7ms).** Bitonic sort's O(log²N) passes map well to GPU. TopN's min-heap per category is inherently sequential — wrong workload for GPU.

## Timings

All times in milliseconds. 1 warmup run + 2 timed runs, averaged. Tested in Chrome on macOS (Apple Silicon).

### Natural Noise (800×800, per-pixel transfer + palette lookup)

| Engine | Time | Notes |
|---|---|---|
| WebGL2 (fragment) | **1.2 ms** | 28x faster than CPU. GPU eats per-pixel maps |
| WebGPU (compute) | 7.2 ms | Fast but pipeline overhead visible |
| WASM + Workers | 10.7 ms | Best CPU path — parallelism + compiled inner loop |
| WASM + SIMD + Workers | 11.9 ms | SIMD adds no benefit here — work too simple |
| Web Workers | 13.9 ms | 2.4x speedup over CPU with warmup |
| WASM + SIMD | 18.1 ms | SIMD lanes wasted on simple lookups |
| WASM (Rust) | 24.6 ms | Crossing overhead on trivial work |
| CPU (JS) | 33.7 ms | Baseline |

With warmup, Workers beat CPU and even WASM on this workload. The old numbers (without warmup) showed Workers at 47ms — that was JIT + worker pool creation, not compute.

### Refract (800×600, Gaussian blur + 4-layer MLP forward pass)

| Engine | Time | Notes |
|---|---|---|
| WebGL2 (fragment) | **14.9 ms** | **339x faster.** Neural net maps perfectly to fragment shaders |
| WebGPU (compute) | 336.8 ms | Blur runs on CPU (JS) before the compute shader |
| Web Workers | 725.5 ms | **7x speedup.** Cheapest win — no code change to algorithm |
| WASM + SIMD + Workers | 873.3 ms | Full CPU stack. 4-wide SIMD on matrix multiply + parallelism |
| WASM + Workers | 1396.5 ms | Parallelism rescues WASM's allocation overhead |
| WASM + SIMD | 4621.9 ms | SIMD helps matrix multiply but allocation pattern still hurts |
| CPU (JS) | 5053.0 ms | Baseline |
| WASM (Rust) | 7045.3 ms | **Slower than JS.** Per-pixel allocation overhead |

### Phase 3 — Table compute (1M rows, 7 algorithms)

A different workload shape: tabular data, not pixels. 1M rows, 12 typed columns (Int32Array, Float64Array, Uint8Array). Seven algorithms: sort (quicksort/bitonic), group-by aggregation, multi-dimensional aggregation, compound filter, running total (sort + prefix sum), top-N per group (min-heap), and heatmap colour mapping.

| Engine | Total | Sort | GroupBy | MultiAgg | Filter | RunTotal | TopN | Heatmap |
|---|---|---|---|---|---|---|---|---|
| **WASM + SIMD** | **93.8** | 40.7 | 1.9 | 5.1 | 6.2 | 22.5 | 2.8 | 14.7 |
| GPU (compute) | 97.1 | **20.8** | 3.7 | 6.7 | 8.4 | 31.0 | 23.7 | 2.8 |
| WASM (Rust) | 98.7 | 39.4 | 2.3 | 4.9 | 8.0 | 21.6 | 2.8 | 19.7 |
| WASM + SIMD + Workers | 98.8 | 61.7 | 1.4 | 3.0 | 2.6 | 24.4 | 2.8 | 3.0 |
| WASM + Workers | 122.8 | 86.5 | 1.5 | 3.0 | 2.6 | 22.8 | 2.6 | 3.8 |
| Web Workers | 205.2 | 105.1 | 1.1 | 2.7 | 2.3 | 83.1 | 8.1 | 2.9 |
| CPU (JS) | N/A | — | — | — | — | — | — | — |
| WebGL2 (fragment) | N/A | — | — | — | — | — | — | — |

CPU disabled (synchronous sort blocks the main thread at this scale). WebGL N/A (fragment shaders aren't designed for tabular data).

## Analysis

### Why GL dominates pixel work

The Refract neural net forward pass is embarrassingly parallel: each pixel runs the same 4-layer MLP independently. A fragment shader runs this across thousands of GPU cores simultaneously. The weight matrix lives in a data texture (R32F, 11075 floats) accessed via `texelFetch` — no memory contention.

### Why WASM is slower than JS on Refract

Counter-intuitive, but the forward pass allocates small arrays per pixel (Fourier encoding vector, layer activations). JS's V8 JIT is heavily optimised for this pattern. WASM pays wasm-bindgen crossing overhead on each allocation. WASM wins when you have tight, allocation-free numeric loops — think table sort, not per-pixel object creation.

### Why WASM+SIMD wins the table benchmark

At 1M rows, WASM+SIMD (93.8ms) edges out plain WASM (98.7ms) and GPU (97.1ms). SIMD's 4-wide lanes help heatmap (14.7ms vs 19.7ms scalar) and filter (6.2ms vs 8.0ms). Sort uses the scalar path (comparison-based sort has no useful SIMD path). The win comes from avoiding worker coordination overhead entirely — single-threaded SIMD beats multi-threaded WASM by 24%.

### Why Workers lose on table sort

The worker variants (WASM+Workers 86.5ms, WASM+SIMD+Workers 61.7ms) are significantly slower on sort than their single-threaded counterparts (39-41ms). The k-way merge of sorted chunks is expensive: each element requires comparing heads across all worker chunks. At 1M rows the merge cost exceeds the parallelism benefit for sort. Workers win on the embarrassingly parallel algos (heatmap: 3ms worker vs 15-20ms single) but lose the total because sort dominates.

### Why GPU sort is fastest but GPU loses overall

Bitonic sort (20.8ms) maps well to GPU — each pass is a simple compare-and-swap dispatched across all elements in parallel. But topN-per-group (23.7ms vs 2.8ms WASM) is a sequential min-heap operation per category — wrong workload for GPU's SIMT model. The GPU's total (97.1ms) nearly matches WASM+SIMD (93.8ms), making it a viable alternative when sort dominates.

### Why GPU compute underperforms GL on Refract

The WebGPU renderer does blur on CPU (JavaScript `blurRgb`) before dispatching the forward pass to the compute shader. That CPU-side blur is the bottleneck — ~300ms of the ~337ms total. Moving blur to GPU (a separable Gaussian in a compute shader with shared memory) would bring this much closer to GL's time.

### Warmup matters

Previous timings (without warmup) showed Workers at 47ms on Natural Noise — 2.4x slower than CPU. With warmup, Workers are 13.9ms — 2.4x *faster*. The first run pays JIT compilation, WASM instantiation, worker pool creation, and GPU pipeline compilation. All benchmarks now run 1 warmup + 2 timed, averaged.

## The complete picture

| Workload | Winner | Runner-up | Why |
|---|---|---|---|
| Simple per-pixel (Natural Noise) | WebGL2 (1.2ms) | WebGPU (7.2ms) | GPU parallel, trivial per-pixel work |
| Heavy per-pixel (Refract MLP) | WebGL2 (14.9ms) | GPU compute (337ms) | Embarrassingly parallel neural net |
| Tabular overall (1M rows) | WASM+SIMD (93.8ms) | GPU (97.1ms) | SIMD wins aggregation; avoids worker overhead |
| Tabular sort (1M rows) | GPU (20.8ms) | WASM (39.4ms) | Bitonic sort = massive GPU parallelism |
| Tabular aggregation (1M rows) | Web Workers (1.1ms) | WASM+Workers (1.5ms) | Partition + merge parallelises well |
| Tabular filter/heatmap (1M rows) | WASM+Workers (2.6/3.8ms) | WASM+SIMD+Workers (2.6/3.0ms) | Per-row predicate is embarrassingly parallel |

**The right tool depends on the workload shape.** GPU for massive parallelism with uniform work. WASM+SIMD for tight numeric loops at scale. Workers when the work is large enough to amortise coordination cost. JS when nothing else is worth the complexity.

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

- 1 warmup run + 2 timed runs, averaged (eliminates JIT, WASM init, worker pool, GPU pipeline compilation from timings)
- 200ms settling pause between renders (flush GPU, GC, release resources)
- No per-colour caching — every pixel runs the full computation
- Times measured with `performance.now()` around the render call only (excludes image loading and setup)
- Table benchmark: typed arrays (Float64Array, Int32Array, Uint8Array) generated from seeded PRNG for reproducibility
- Tested in Chrome on macOS (Apple Silicon)

## How our findings compare to published research

Our results align with published benchmarks across all major findings. Two results appear novel.

### Confirmed by others

**WASM slower than JS on allocation-heavy work.** The Wasm Docs article "When Porting to Wasm Makes Code Slower" explains the mechanism: WASM ships its own heap allocator (`dlmalloc`), which is slower than V8's optimised GC for frequent small allocations. Our Refract result (WASM 7045ms vs JS 5053ms) is a textbook case — per-pixel Fourier encoding and layer activation arrays hit this exact pattern.

**WASM wins on tight numeric loops.** The same article names "predictable performance, 64-bit integers, SIMD, manual memory layout" as WASM's advantages. Our table sort (pre-allocated typed arrays, comparison loop, no allocation) is exactly the workload pattern they describe.

**GPU advantage depends on workload shape.** Federico Calò's WebGPU/WebGL/WASM comparison concludes "the comparison that makes sense is not 'which is faster' but 'for which shape of computation.'" GPU loses when data is small or when each dispatch pass carries overhead that dominates the actual compute — exactly our bitonic sort observation (fastest sort at 20.8ms, but 171 sequential dispatch passes).

**Warmup matters enormously.** SIMD benchmarking literature warns "the first few samples are wild" and prescribes warming up until timings flatten. Our Workers going from 47ms (cold) to 13.9ms (warm) on Natural Noise is a textbook example of accidentally measuring the JIT baseline tier instead of optimised code.

**SIMD speedup is modest and workload-dependent.** Published benchmarks show ~2.6x on element-wise operations at 1M elements. Our heatmap sees ~1.3x (20ms → 15ms) — likely memory-bound at 1M rows, where the bottleneck is reading Float64Array values from RAM rather than computing on them.

### Novel findings

**K-way merge kills parallel sort in the browser.** Worker-parallelised sort is slower than single-threaded WASM sort even at 1M rows (WASM+Workers 86.5ms vs WASM 39.4ms). The k-way merge phase — comparing heads across all worker chunks for every element — costs more than the parallelism saves. This is well-understood in HPC literature (merge-based parallel sort needs O(N) merge work regardless of thread count), but we haven't found it demonstrated in a browser Worker benchmark. Most web Worker benchmarks test embarrassingly parallel tasks (image filters, ray tracing) where coordination cost is trivial. Sorting exposes the coordination overhead that those benchmarks hide.

**GPU worst-in-class on sequential-per-group algorithms.** Our GPU topN (23.7ms) is 8.5x slower than WASM topN (2.8ms). The min-heap-per-category algorithm is inherently sequential within each category — the heap invariant requires ordered insertion. GPU's SIMT model can parallelise across categories but not within them, and 50 categories is far too few to saturate the GPU. Few browser benchmarks mix GPU-friendly algorithms (sort, filter, heatmap) with GPU-hostile ones (topN, running total) in the same suite. Testing both together reveals that **a workload's slowest algorithm determines whether GPU is viable**, not its fastest.
