# compute

Shared GPU scaffolding for the art project. Provides reusable WebGL2 and WebGPU helpers that the studio pages import.

## Modules

| File | What |
|------|------|
| `gl.js` | WebGL2: compile/link, fullscreen quad, textures, FBO ping-pong, uniforms |
| `gpu.js` | WebGPU: adapter/device init, compute pipeline, storage textures, dispatch |
| `timing.js` | `time()` / `timeSync()` wrappers + timing badge renderer |

## Testbed

`testbed/index.html` renders the natural-noise effect (greyscale → transfer → palette) on three side-by-side canvases — CPU, WebGL2, WebGPU — with timing badges.

```bash
# from the art project root
python3 -m http.server 8000
# open http://localhost:8000/compute/testbed/
```

WebGPU requires a secure context (localhost or HTTPS).

## Usage

```js
import { initGL, compileProgram, createQuad, textureFromImage } from '../compute/gl.js';
import { initGPU, createComputePipeline, dispatch } from '../compute/gpu.js';
import { time, renderBadge } from '../compute/timing.js';
```
