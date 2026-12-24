# Web Workers Cheat Sheet

> Target: CPU-side image tiling (Natural Noise, Refract).  
> Split pixel work across cores — each worker owns a strip, returns processed pixels.

---

## 1. Worker Basics

```ts
// Classic worker (separate .js file)
const w = new Worker('./worker.js');

// ES module worker — supports top-level import, tree-shaking
const w = new Worker('./worker.js', { type: 'module' });

// Main → worker
w.postMessage({ cmd: 'process', data: pixels });

// Worker receives
self.onmessage = (e) => {
  const { cmd, data } = e.data;
};

// Worker → main
self.postMessage({ result: output });

// Cleanup
w.terminate();
```

**Workers can't access the DOM** — no `document`, no `window.canvas`. They get their own global (`self`).

---

## 2. Transferable Objects — Zero-Copy

Default `postMessage` **copies** data (structured clone). For large pixel buffers, transfer instead:

```ts
// Transfer the ArrayBuffer — sender loses access, receiver owns it
const buf = new ArrayBuffer(width * height * 4);
w.postMessage({ pixels: buf }, [buf]);
// buf.byteLength === 0 here — it's gone

// ImageData is NOT directly transferable — transfer its underlying buffer:
const imgData = ctx.getImageData(0, 0, w, h);
worker.postMessage({ buf: imgData.data.buffer }, [imgData.data.buffer]);
// In worker, reconstruct:
const imgData = new ImageData(new Uint8ClampedArray(e.data.buf), width, height);
```

**Transferable types (2024):**
- `ArrayBuffer` ✓
- `MessagePort` ✓  
- `OffscreenCanvas` ✓  
- `ReadableStream` / `WritableStream` ✓  
- `WebAssembly.Memory` ✓  
- `ImageBitmap` ✓  
- `ImageData` ✗ (not directly — transfer its `.data.buffer`)

---

## 3. Tiling Strategy

Split the image into horizontal strips — one per logical CPU core:

```ts
const N = navigator.hardwareConcurrency ?? 4; // e.g. 8 on a typical laptop

function computeTiles(imageWidth: number, imageHeight: number, n: number) {
  const rowsPerTile = Math.ceil(imageHeight / n);
  return Array.from({ length: n }, (_, i) => ({
    startRow: i * rowsPerTile,
    endRow:   Math.min((i + 1) * rowsPerTile, imageHeight),
    width:    imageWidth,
  }));
}

// Worker receives a tile descriptor + its pixel slice
// Returns processed pixels for that strip
```

**Minimum tile size:** don't go smaller than ~10,000 pixels per tile — the message-passing overhead dominates below that. For a 512×512 image with 8 cores: ~32,768 px/tile → fine.

---

## 4. Worker Pool Pattern

Create workers **once** at startup; reuse across frames. Avoid `new Worker()` per render.

```ts
// pool.ts
type Task = { resolve: (v: unknown) => void; data: object; transfer: Transferable[] };

export class WorkerPool {
  readonly size: number;
  private workers: Worker[];
  private queue: Task[] = [];
  private idle: number[];

  constructor(WorkerCtor: new () => Worker, size = navigator.hardwareConcurrency ?? 4) {
    this.size = size;
    this.workers = Array.from({ length: size }, () => new WorkerCtor());
    this.idle = this.workers.map((_, i) => i);
  }

  dispatch(data: object, transfer: Transferable[] = []): Promise<unknown> {
    return new Promise((resolve) => {
      const task = { resolve, data, transfer };
      const idx = this.idle.pop();
      if (idx !== undefined) this.send(idx, task);
      else this.queue.push(task);
    });
  }

  private send(idx: number, task: Task) {
    this.workers[idx].onmessage = (e) => {
      task.resolve(e.data);
      const next = this.queue.shift();
      if (next) this.send(idx, next);
      else this.idle.push(idx);
    };
    this.workers[idx].postMessage(task.data, task.transfer);
  }

  terminate() { this.workers.forEach(w => w.terminate()); }
}
```

```ts
// Per render
const tiles = computeTiles(W, H, pool.size);
const results = await Promise.all(
  tiles.map(tile => {
    const slice = src.data.buffer.slice(tile.byteStart, tile.byteEnd);
    return pool.dispatch({ tile, buf: slice }, [slice]);
  })
);
```

---

## 5. WASM in Workers

Workers are the right place to run WASM — heavy compute, off the main thread.

```ts
// In the worker: instantiate WASM
// Option A: fetch + instantiate per worker
const { instance } = await WebAssembly.instantiateStreaming(fetch('/refract.wasm'));

// Option B: main thread compiles once, posts the compiled Module
// WebAssembly.Module IS structured-clonable (not transferable — it's shared by value)
// Main thread:
const module = await WebAssembly.compileStreaming(fetch('/refract.wasm'));
workers.forEach(w => w.postMessage({ module })); // sends compiled bytecode to each

// Worker receives:
self.onmessage = async (e) => {
  if (e.data.module) {
    const { instance } = await WebAssembly.instantiate(e.data.module);
    wasmFn = instance.exports.processPixels as (ptr: number, len: number) => void;
  }
};
```

**Key point:** `WebAssembly.Module` is **structured-clonable** (copied, not transferred). Each worker gets its own independent copy of the compiled code. Memory (`WebAssembly.Memory`) is transferable and can be shared if you use `SharedArrayBuffer` as the backing store.

---

## 6. WASM + Web Workers — Practical Setup

```ts
// worker.ts (ES module worker)
import init, { process_strip } from './pkg/refract.js'; // wasm-bindgen output

let ready = false;

self.onmessage = async (e) => {
  if (!ready) {
    await init(); // instantiates the WASM module
    ready = true;
  }
  const { buf, width, startRow, endRow } = e.data;
  const pixels = new Uint8ClampedArray(buf);
  process_strip(pixels, width, startRow, endRow); // mutates in-place
  self.postMessage({ buf }, [buf]); // transfer back
};
```

The compiled `.wasm` is fetched once per worker. With the pool pattern and `WebAssembly.compileStreaming` on the main thread, you can avoid redundant fetches.

---

## 7. SharedArrayBuffer + Atomics

Write results directly to a **shared output buffer** — no transfer back needed.

```ts
// Main thread
const shared = new SharedArrayBuffer(W * H * 4);
const output = new Uint8ClampedArray(shared);

workers.forEach((w, i) =>
  w.postMessage({ shared, tile: tiles[i] })
);

// Worker writes directly into shared memory — no postMessage result needed
self.onmessage = (e) => {
  const { shared, tile } = e.data;
  const buf = new Uint8ClampedArray(shared);
  for (let i = tile.startRow * tile.width; ...) {
    buf[i] = ...; // safe — workers own non-overlapping ranges
  }
  self.postMessage({ done: true }); // signal only, no data
};
```

**Gotcha:** `SharedArrayBuffer` requires COOP/COEP headers — your server must send:

```
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

For tile processing where workers own non-overlapping rows, `Atomics` isn't needed — no contention. `Atomics.wait` / `Atomics.notify` is for coordination (semaphores), not needed for simple tiling.

**When to use:** Worth it for large images (>2MP) or high frame rates where even transfer overhead matters. For typical art canvas sizes (512–2048px), transfer is usually fast enough.

---

## 8. OffscreenCanvas

Workers can hold a canvas and draw to it — but this is about **rendering**, not compute:

```ts
// Main: transfer canvas control to a worker
const offscreen = canvas.transferControlToOffscreen();
worker.postMessage({ canvas: offscreen }, [offscreen]);

// Worker: use it like a normal canvas
const ctx = e.data.canvas.getContext('2d');
ctx.putImageData(result, 0, 0);
```

**For the art project:** not needed — we process pixels in an `ArrayBuffer` and write back via `putImageData`. OffscreenCanvas is useful if you want to avoid the main thread for drawing too.

---

## 9. Performance Notes

| Factor | Guidance |
|---|---|
| Worker creation | ~5–50ms. Create once at app start, not per render. |
| `postMessage` copy | ~1ms/MB. Use transfer (`[buf]`) for >50KB. |
| `postMessage` transfer | ~0.1ms, near-zero for `ArrayBuffer`. |
| Optimal worker count | `navigator.hardwareConcurrency` (don't exceed — context switching). |
| Minimum useful tile | ~10K px. Below that, overhead > work. |
| WASM init per worker | ~5–20ms first call. Cache the instance. |
| SharedArrayBuffer | Saves return transfer; needs headers. Best for sustained processing. |

**Rough sizing:** A 1024×1024 RGBA image = 4MB. With 8 workers: 512KB/tile. Transfer: ~0.05ms. Compute dominates — parallelism is worth it.

---

## 10. Common Gotchas

**No DOM in workers**
```ts
// BAD — throws ReferenceError
document.getElementById('canvas');

// OK — workers have these:
self, fetch, setTimeout, WebAssembly, crypto, performance, URL, Blob
```

**ES module imports in workers**
```ts
// Only works with { type: 'module' } option
import { lut } from './palette.js'; // fine in module worker
// In classic worker, use importScripts():
importScripts('./palette.js');
```

**Error handling across the boundary**
```ts
// Main — catch worker errors
w.onerror = (e) => console.error('Worker error:', e.message, e.filename, e.lineno);

// Worker — catch unhandled promise rejections
self.onunhandledrejection = (e) => self.postMessage({ error: e.reason?.message });

// Best: wrap worker handler in try/catch, always postMessage an error shape back
self.onmessage = async (e) => {
  try {
    const result = await process(e.data);
    self.postMessage({ ok: true, result }, [result]);
  } catch (err) {
    self.postMessage({ ok: false, error: String(err) });
  }
};
```

**DevTools debugging**
- Chrome: Sources → Threads panel — workers appear as separate threads
- Breakpoints work in worker code
- `console.log` from workers appears in the main console (tagged with the worker URL)

**Vite / bundler**
```ts
// Vite handles worker bundling automatically with ?worker suffix:
import PixelWorker from './pixel-worker.js?worker';
const w = new PixelWorker(); // typed, bundled

// Or inline:
import PixelWorker from './pixel-worker.js?worker&inline';
```

---

## vs. GPU Approaches

| | Workers (CPU) | WebGL2 | WebGPU |
|---|---|---|---|
| Parallelism | N cores | 1000s shader threads | 1000s shader threads |
| Throughput | Medium | High | Highest |
| Portability | Universal | Broad | Modern only |
| WASM integration | Native | N/A | N/A |
| Useful for Tessera | Yes — WASM AOT logic | Yes | Yes |
| Setup complexity | Low | Medium | High |

Workers shine when the compute is **WASM-based** (Tessera's Rust kernels) or when GPU isn't available/worth spinning up for small images.
