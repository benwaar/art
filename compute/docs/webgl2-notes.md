# WebGL2 Cheat Sheet

Aimed at JS developers new to WebGL. Covers only what we actually use.

---

## 1. Minimal Setup

```js
const canvas = document.getElementById('c');
const gl = canvas.getContext('webgl2', {
  antialias: false,
  premultipliedAlpha: false,  // avoid alpha compositing surprises
});
if (!gl) throw new Error('WebGL2 not supported');
```

**Always set `premultipliedAlpha: false`** when you're processing images — browsers pre-multiply by default and you'll get darkened edges.

---

## 2. Compile + Link a Program

```js
function compileShader(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(s);
    gl.deleteShader(s);
    throw new Error(log);
  }
  return s;
}

function createProgram(gl, vertSrc, fragSrc) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  const p = gl.createProgram();
  gl.attachShader(p, vs);
  gl.attachShader(p, fs);
  gl.linkProgram(p);
  gl.deleteShader(vs);  // safe to delete after linking
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(p);
    gl.deleteProgram(p);
    throw new Error(log);
  }
  return p;
}
```

---

## 3. Fullscreen Quad

Every image shader runs over a fullscreen quad. Two triangles cover the clip-space rectangle:

```js
const quad = new Float32Array([
  -1, -1,   1, -1,  -1,  1,
  -1,  1,   1, -1,   1,  1,
]);

// Vertex shader (shader.vert):
// in vec2 aPos;
// out vec2 vUV;
// void main() {
//   vUV = aPos * 0.5 + 0.5;      // clip [-1,1] → UV [0,1]
//   gl_Position = vec4(aPos, 0.0, 1.0);
// }

function setupQuad(gl, program) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);

  const vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);

  const aPos = gl.getAttribLocation(program, 'aPos');
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

  gl.bindVertexArray(null);
  return vao;
}

// Draw:
gl.useProgram(program);
gl.bindVertexArray(vao);
gl.drawArrays(gl.TRIANGLES, 0, 6);
```

---

## 4. Shader File Structure

Every shader must start with `#version 300 es`.

```glsl
// fragment shader template
#version 300 es
precision mediump float;

uniform sampler2D uTexture;
uniform float uStrength;
uniform vec2 uResolution;
uniform float uTime;

in vec2 vUV;         // from vertex shader
out vec4 fragColor;  // WebGL2: explicit output, not gl_FragColor

void main() {
  fragColor = texture(uTexture, vUV);
}
```

**Key WebGL2 differences from WebGL1:**
- `in`/`out` instead of `varying`
- `out vec4 fragColor` instead of `gl_FragColor`
- `texture()` instead of `texture2D()`

---

## 5. Precision Qualifiers

```glsl
precision mediump float;  // good default — fast, enough for colour work
precision highp float;    // use for positions, blur kernels, coordinates
precision lowp float;     // avoid — too coarse for most image work
```

Rule of thumb: `mediump` for colours, `highp` for coordinates and kernel weights.

---

## 6. Loading an Image as a Texture

```js
function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';  // required for canvas readback
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed: ' + url));
    img.src = url;
  });
}

function createTextureFromImage(gl, img) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);

  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);  // images are top-down; GL is bottom-up

  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
  gl.bindTexture(gl.TEXTURE_2D, null);
  return tex;
}
```

**Y-flip gotcha:** HTML images have (0,0) at top-left. GL textures have (0,0) at bottom-left. `UNPACK_FLIP_Y_WEBGL` corrects this. If you create an FBO texture (not from an image), do NOT flip — the framebuffer is already bottom-up and re-flipping is wrong.

**Sampling in the shader:**
```glsl
uniform sampler2D uTexture;
// ...
vec4 col = texture(uTexture, vUV);  // vUV in [0,1]
```

**Binding in JS:**
```js
gl.activeTexture(gl.TEXTURE0);
gl.bindTexture(gl.TEXTURE_2D, tex);
gl.uniform1i(gl.getUniformLocation(program, 'uTexture'), 0);  // unit 0
```

---

## 7. Uniforms

```js
// Cache locations once after linking:
const uStrength = gl.getUniformLocation(program, 'uStrength');
const uTint     = gl.getUniformLocation(program, 'uTint');
const uRes      = gl.getUniformLocation(program, 'uResolution');

// Set each frame:
gl.useProgram(program);
gl.uniform1f(uStrength, 0.5);           // float
gl.uniform3f(uTint, 1.0, 0.0, 0.0);    // vec3
gl.uniform2f(uRes, canvas.width, canvas.height); // vec2
gl.uniform1i(uTex, 0);                  // sampler2D → texture unit int
```

**Common uniform types:**

| GLSL type    | JS setter         |
|--------------|-------------------|
| `float`      | `uniform1f`       |
| `int`/`bool` | `uniform1i`       |
| `vec2`       | `uniform2f`       |
| `vec3`       | `uniform3f`       |
| `vec4`       | `uniform4f`       |
| `sampler2D`  | `uniform1i`       |

`getUniformLocation` returns `null` if the uniform doesn't exist or was optimised out. Calling `uniformXf(null, ...)` is a no-op — safe to ignore.

---

## 8. FBO Ping-Pong (Multi-Pass Rendering)

Used for Gaussian blur: horizontal pass writes to FBO A, vertical pass reads A and writes to screen.

```js
function createFBO(gl, width, height) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0,
                gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0,
                          gl.TEXTURE_2D, tex, 0);

  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  if (status !== gl.FRAMEBUFFER_COMPLETE) throw new Error('FBO incomplete: ' + status);

  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.bindTexture(gl.TEXTURE_2D, null);
  return { fbo, tex };
}

// Two-pass blur render loop:
function renderBlur(gl, srcTex, fboA, programH, programV, vao) {
  const w = gl.canvas.width, h = gl.canvas.height;

  // Pass 1: horizontal blur → fboA
  gl.bindFramebuffer(gl.FRAMEBUFFER, fboA.fbo);
  gl.viewport(0, 0, w, h);
  gl.useProgram(programH);
  gl.bindVertexArray(vao);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, srcTex);
  gl.uniform1i(gl.getUniformLocation(programH, 'uTexture'), 0);
  gl.drawArrays(gl.TRIANGLES, 0, 6);

  // Pass 2: vertical blur → screen
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);  // back to canvas
  gl.viewport(0, 0, w, h);
  gl.useProgram(programV);
  gl.bindVertexArray(vao);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, fboA.tex);  // read from pass 1
  gl.uniform1i(gl.getUniformLocation(programV, 'uTexture'), 0);
  gl.drawArrays(gl.TRIANGLES, 0, 6);
}
```

**FBO texture gotcha:** Do NOT set `UNPACK_FLIP_Y_WEBGL` for FBO textures. Only flip when uploading from an HTML image element. FBO-rendered content is already in GL coordinate space.

---

## 9. Reading Pixel Data

For saving output or use in CPU code:

```js
// Must be done while fbo is bound (or null for canvas):
const pixels = new Uint8Array(width * height * 4);
gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
// pixels is bottom-up! Flip rows if you need top-down (e.g. for Canvas2D).
```

---

## 10. Common Gotchas

| Problem | Cause | Fix |
|---------|-------|-----|
| Image too dark / black edges | `premultipliedAlpha: true` (default) | Add `premultipliedAlpha: false` to `getContext` |
| Texture upside down | HTML images are top-down, GL is bottom-up | `gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)` before uploading image textures |
| FBO renders flipped | Applied UNPACK_FLIP_Y to FBO texture | Only flip when uploading from an `<img>` |
| `texture()` returns black | Mipmap filter set, no mipmaps generated | Use `gl.LINEAR` or `gl.NEAREST` for `MIN_FILTER`, or call `gl.generateMipmap` |
| Non-power-of-2 texture black | WebGL1 restriction | WebGL2 handles NPOT textures natively — no issue |
| Uniform silently ignored | Unused → optimised out by driver | Check that the uniform is actually used in the shader |
| Lost context (mobile / tab switch) | GPU reset | Listen for `webglcontextlost` / `webglcontextrestored` and re-init |
| `#include` not supported | GLSL has no native includes | Resolve in JS before compiling (see `resolveIncludes` in player.js) |

---

## 11. Lost Context Handling

```js
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();  // required to allow restoration
  cancelAnimationFrame(rafId);
}, false);

canvas.addEventListener('webglcontextrestored', () => {
  // Re-create all GL resources: textures, programs, buffers, FBOs
  init();
}, false);
```

---

## 12. Texture Units

You have at least 16 texture units (`TEXTURE0`–`TEXTURE15`). Most image shaders only need 1–2.

```js
// Bind two textures:
gl.activeTexture(gl.TEXTURE0);
gl.bindTexture(gl.TEXTURE_2D, texA);
gl.uniform1i(uTexA, 0);

gl.activeTexture(gl.TEXTURE1);
gl.bindTexture(gl.TEXTURE_2D, texB);
gl.uniform1i(uTexB, 1);
```

---

## Quick Reference: Our Shader Convention

```
Vertex:   shader.vert  — fullscreen quad, outputs vUV
Fragment: *.frag       — reads uTexture, writes fragColor
Uniforms: uTexture, uResolution, uTime, uStrength, uTint
```

Fragment shader minimum:
```glsl
#version 300 es
precision mediump float;
uniform sampler2D uTexture;
in vec2 vUV;
out vec4 fragColor;
void main() { fragColor = texture(uTexture, vUV); }
```
