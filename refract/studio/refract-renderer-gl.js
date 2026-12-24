// refract/studio/refract-renderer-gl.js — WebGL2 Gaussian blur + neural net forward pass.
import {
  initGL, compileProgram, createQuad, drawQuad,
  textureFromImage, setUniforms, bindTexture,
  createFBO, bindFBO, PASSTHROUGH_VERT,
} from '../../compute/gl.js';

const BLUR_FRAG = `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 fragColor;
uniform sampler2D uTexture;
uniform vec2 uDir;
uniform float uKernel[201];
uniform int uRadius;
void main() {
  vec3 sum = vec3(0.0);
  for (int t = 0; t < 201; t++) {
    int off = t - uRadius;
    if (t > 2 * uRadius) break;
    vec2 coord = vUV + uDir * float(off);
    coord = clamp(coord, vec2(0.0), vec2(1.0));
    sum += texture(uTexture, coord).rgb * uKernel[t];
  }
  fragColor = vec4(sum, 1.0);
}
`;

const FORWARD_FRAG = `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 fragColor;
uniform sampler2D uBlurred;
uniform sampler2D uWeights;

float W(int idx) { return texelFetch(uWeights, ivec2(idx, 0), 0).r; }
float silu(float x) { return x / (1.0 + exp(-x)); }

void main() {
  vec3 rgb = texture(uBlurred, vUV).rgb;

  float inp[39];
  inp[0] = rgb.r; inp[1] = rgb.g; inp[2] = rgb.b;
  int idx = 3;
  for (int c = 0; c < 3; c++) {
    float v = c == 0 ? rgb.r : (c == 1 ? rgb.g : rgb.b);
    for (int k = 0; k < 6; k++) {
      float a = v * 3.14159265 * exp2(float(k));
      inp[idx] = sin(a); idx++;
    }
    for (int k = 0; k < 6; k++) {
      float a = v * 3.14159265 * exp2(float(k));
      inp[idx] = cos(a); idx++;
    }
  }

  // Layer 0: 39 → 64, SiLU (weights 0, biases 2496)
  float h0[64];
  for (int o = 0; o < 64; o++) {
    float s = W(2496 + o);
    for (int j = 0; j < 39; j++) s += W(o * 39 + j) * inp[j];
    h0[o] = silu(s);
  }

  // Layer 1: 64 → 64, SiLU (weights 2560, biases 6656)
  float h1[64];
  for (int o = 0; o < 64; o++) {
    float s = W(6656 + o);
    for (int j = 0; j < 64; j++) s += W(2560 + o * 64 + j) * h0[j];
    h1[o] = silu(s);
  }

  // Layer 2: 64 → 64, SiLU (weights 6720, biases 10816)
  float h2[64];
  for (int o = 0; o < 64; o++) {
    float s = W(10816 + o);
    for (int j = 0; j < 64; j++) s += W(6720 + o * 64 + j) * h1[j];
    h2[o] = silu(s);
  }

  // Layer 3: 64 → 3, sigmoid (weights 10880, biases 11072)
  vec3 out_rgb;
  for (int o = 0; o < 3; o++) {
    float s = W(11072 + o);
    for (int j = 0; j < 64; j++) s += W(10880 + o * 64 + j) * h2[j];
    if (o == 0) out_rgb.r = 1.0 / (1.0 + exp(-s));
    else if (o == 1) out_rgb.g = 1.0 / (1.0 + exp(-s));
    else out_rgb.b = 1.0 / (1.0 + exp(-s));
  }

  fragColor = vec4(out_rgb, 1.0);
}
`;

// Module-level state.
let _gl = null;
let _blurProg = null;
let _blurQuad = null;
let _fwdProg = null;
let _fwdQuad = null;
let _weightTex = null;

export async function init(canvas, _spec, packedWeights) {
  _gl = initGL(canvas);

  _blurProg = compileProgram(_gl, PASSTHROUGH_VERT, BLUR_FRAG);
  _blurQuad = createQuad(_gl, _blurProg);

  _fwdProg = compileProgram(_gl, PASSTHROUGH_VERT, FORWARD_FRAG);
  _fwdQuad = createQuad(_gl, _fwdProg);

  // Weight texture: R32F, 11075×1.
  _weightTex = _gl.createTexture();
  _gl.bindTexture(_gl.TEXTURE_2D, _weightTex);
  _gl.texImage2D(_gl.TEXTURE_2D, 0, _gl.R32F, 11075, 1, 0, _gl.RED, _gl.FLOAT, packedWeights);
  _gl.texParameteri(_gl.TEXTURE_2D, _gl.TEXTURE_MIN_FILTER, _gl.NEAREST);
  _gl.texParameteri(_gl.TEXTURE_2D, _gl.TEXTURE_MAG_FILTER, _gl.NEAREST);
  _gl.texParameteri(_gl.TEXTURE_2D, _gl.TEXTURE_WRAP_S, _gl.CLAMP_TO_EDGE);
  _gl.texParameteri(_gl.TEXTURE_2D, _gl.TEXTURE_WRAP_T, _gl.CLAMP_TO_EDGE);
  _gl.bindTexture(_gl.TEXTURE_2D, null);
}

export async function render(canvas, photo, sigma) {
  if (!_gl || !_blurProg || !_fwdProg) throw new Error('refract-renderer-gl: call init() first');

  const scale = Math.min(1, 800 / photo.width);
  const w = canvas.width;
  const h = canvas.height;

  const srcTex = textureFromImage(_gl, photo, { filter: 'linear' });

  // Gaussian kernel.
  const radius = Math.max(1, Math.floor(3 * sigma));
  const kernelSize = 2 * radius + 1;
  const raw = new Float32Array(kernelSize);
  for (let i = 0; i < kernelSize; i++) {
    const x = i - radius;
    raw[i] = Math.exp(-(x * x) / (2 * sigma * sigma));
  }
  let sum = 0;
  for (let i = 0; i < kernelSize; i++) sum += raw[i];
  for (let i = 0; i < kernelSize; i++) raw[i] /= sum;

  const fboA = createFBO(_gl, w, h);
  const fboB = createFBO(_gl, w, h);

  const setKernel = (prog) => {
    for (let i = 0; i < kernelSize; i++) {
      const loc = _gl.getUniformLocation(prog, `uKernel[${i}]`);
      if (loc !== null) _gl.uniform1f(loc, raw[i]);
    }
  };

  // Pass 1: horizontal blur → fboA.
  bindFBO(_gl, fboA);
  _gl.useProgram(_blurProg);
  setKernel(_blurProg);
  setUniforms(_gl, _blurProg, {
    uTexture: { int: 0 },
    uDir: [1.0 / w, 0.0],
    uRadius: { int: radius },
  });
  bindTexture(_gl, srcTex, 0);
  drawQuad(_gl, _blurProg, _blurQuad);

  // Pass 2: vertical blur → fboB.
  bindFBO(_gl, fboB);
  _gl.useProgram(_blurProg);
  setKernel(_blurProg);
  setUniforms(_gl, _blurProg, {
    uTexture: { int: 0 },
    uDir: [0.0, 1.0 / h],
    uRadius: { int: radius },
  });
  bindTexture(_gl, fboA.tex, 0);
  drawQuad(_gl, _blurProg, _blurQuad);

  // Pass 3: forward → screen.
  bindFBO(_gl, null);
  _gl.viewport(0, 0, w, h);
  setUniforms(_gl, _fwdProg, {
    uBlurred: { int: 0 },
    uWeights: { int: 1 },
  });
  bindTexture(_gl, fboB.tex, 0);
  bindTexture(_gl, _weightTex, 1);
  drawQuad(_gl, _fwdProg, _fwdQuad);

  _gl.finish();

  _gl.deleteTexture(srcTex);
  _gl.deleteTexture(fboA.tex);
  _gl.deleteFramebuffer(fboA.fbo);
  _gl.deleteTexture(fboB.tex);
  _gl.deleteFramebuffer(fboB.fbo);
}

export function dispose() {
  if (!_gl) return;
  if (_blurQuad)  _gl.deleteVertexArray(_blurQuad);
  if (_fwdQuad)   _gl.deleteVertexArray(_fwdQuad);
  if (_blurProg)  _gl.deleteProgram(_blurProg);
  if (_fwdProg)   _gl.deleteProgram(_fwdProg);
  if (_weightTex) _gl.deleteTexture(_weightTex);
  _blurQuad = null;
  _fwdQuad = null;
  _blurProg = null;
  _fwdProg = null;
  _weightTex = null;
  _gl = null;
}
