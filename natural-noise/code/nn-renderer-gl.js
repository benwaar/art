// natural-noise/code/nn-renderer-gl.js — WebGL2 fragment shader renderer for the Natural Noise effect.
import {
  initGL,
  compileProgram,
  createQuad,
  drawQuad,
  textureFromImage,
  setUniforms,
  bindTexture,
  PASSTHROUGH_VERT,
} from '../../compute/gl.js';

const FRAG_SRC_URL = new URL('./natural-noise.frag', import.meta.url);

const TFN_MAP = {
  'linear': 0,
  'gentle-s': 1,
  'wave': 2,
  'posterize': 3,
  'contrast': 4,
  'invert-s': 5,
  'sigmoid': 6,
};

// Default palette — 8 colours as normalised RGB triples.
const PALETTE = [
  0x68/255, 0x43/255, 0x43/255,
  0x35/255, 0x23/255, 0x1a/255,
  0x9c/255, 0x84/255, 0x58/255,
  0x03/255, 0x6c/255, 0x44/255,
  0x22/255, 0x27/255, 0x45/255,
  0x01/255, 0x4f/255, 0xcd/255,
  0x73/255, 0x3e/255, 0x3d/255,
  0xf3/255, 0x65/255, 0x1b/255,
];

// Module-level state — single GL context per page.
let _gl = null;
let _program = null;
let _quad = null;

/**
 * Set up the GL context, compile the shader program, create the fullscreen quad,
 * and upload the palette uniform (it doesn't change between renders).
 *
 * @param {HTMLCanvasElement} canvas
 */
export async function init(canvas) {
  const fragSrc = await fetch(FRAG_SRC_URL).then(r => r.text());

  _gl = initGL(canvas);
  _program = compileProgram(_gl, PASSTHROUGH_VERT, fragSrc);
  _quad = createQuad(_gl, _program);

  // Upload palette — one vec3 per entry, 8 entries.
  _gl.useProgram(_program);
  for (let i = 0; i < 8; i++) {
    const loc = _gl.getUniformLocation(_program, `uPalette[${i}]`);
    if (loc) _gl.uniform3f(loc, PALETTE[i * 3], PALETTE[i * 3 + 1], PALETTE[i * 3 + 2]);
  }
}

/**
 * Render the Natural Noise effect onto the canvas.
 *
 * @param {HTMLCanvasElement} canvas       — output canvas (sized here to match source)
 * @param {HTMLCanvasElement} sourceCanvas — canvas holding the original source image
 * @param {{ transferFn: string, bands: number, steepness: number, cycles: number, gamma: number }} params
 */
export function render(canvas, sourceCanvas, params) {
  if (!_gl || !_program || !_quad) throw new Error('nn-renderer-gl: call init() first');

  canvas.width = sourceCanvas.width;
  canvas.height = sourceCanvas.height;
  _gl.viewport(0, 0, canvas.width, canvas.height);

  const tex = textureFromImage(_gl, sourceCanvas, { filter: 'nearest' });

  setUniforms(_gl, _program, {
    uBands:      { int: params.bands },
    uTransferFn: { int: TFN_MAP[params.transferFn] ?? 0 },
    uSteepness:  params.steepness,
    uCycles:     params.cycles,
    uGamma:      params.gamma,
  });

  bindTexture(_gl, tex, 0);
  _gl.useProgram(_program);
  _gl.uniform1i(_gl.getUniformLocation(_program, 'uTexture'), 0);

  drawQuad(_gl, _program, _quad);
  _gl.finish();

  _gl.deleteTexture(tex);
}

/**
 * Release all WebGL resources.
 */
export function dispose() {
  if (!_gl) return;
  if (_quad)    _gl.deleteVertexArray(_quad);
  if (_program) _gl.deleteProgram(_program);
  _quad = null;
  _program = null;
  _gl = null;
}
