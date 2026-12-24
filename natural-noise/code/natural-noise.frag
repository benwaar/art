#version 300 es
precision highp float;

in vec2 vUV;
out vec4 fragColor;

uniform sampler2D uTexture;
uniform int uBands;
uniform int uTransferFn;
uniform float uSteepness;
uniform float uCycles;
uniform float uGamma;
uniform vec3 uPalette[8];

const float PI = 3.14159265;

float applyTransfer(float x) {
  if (uTransferFn == 0) return x;                                                      // linear
  if (uTransferFn == 1) return 1.0 / (1.0 + exp(-uSteepness * (x - 0.5)));            // gentle-s
  if (uTransferFn == 2) return (sin(x * PI * uCycles) + 1.0) / 2.0;                   // wave
  if (uTransferFn == 3) return floor(x * float(uBands)) / float(uBands);              // posterize
  if (uTransferFn == 4) return pow(x, uGamma);                                         // contrast
  if (uTransferFn == 5) {                                                               // invert-s
    float inv = 1.0 - x;
    return 1.0 / (1.0 + exp(-uSteepness * (inv - 0.5)));
  }
  if (uTransferFn == 6) return 1.0 / (1.0 + exp(-uSteepness * (x - 0.5)));            // sigmoid
  return x;
}

void main() {
  vec4 texel = texture(uTexture, vUV);
  float gray = 0.299 * texel.r + 0.587 * texel.g + 0.114 * texel.b;
  float v = applyTransfer(gray);
  int band = int(min(float(uBands - 1), max(0.0, floor(v * float(uBands)))));
  int idx = band - (band / 8) * 8; // band % 8 (GLSL ES 3.0: % on int is defined but avoids negatives)
  fragColor = vec4(uPalette[idx], 1.0);
}
