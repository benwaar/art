// natural-noise.wgsl — WebGPU compute shader for the Natural Noise effect.
// Greyscale → transfer function → band index → palette colour.

struct Params {
  bands: u32,
  transfer_fn: u32,
  steepness: f32,
  cycles: f32,
  gamma: f32,
}

@group(0) @binding(0) var inputTex: texture_2d<f32>;
@group(0) @binding(1) var outputTex: texture_storage_2d<rgba8unorm, write>;
@group(0) @binding(2) var<uniform> params: Params;

const palette = array<vec3<f32>, 8>(
  vec3<f32>(0.408, 0.263, 0.263),
  vec3<f32>(0.208, 0.137, 0.102),
  vec3<f32>(0.612, 0.518, 0.345),
  vec3<f32>(0.012, 0.424, 0.267),
  vec3<f32>(0.133, 0.153, 0.271),
  vec3<f32>(0.004, 0.310, 0.804),
  vec3<f32>(0.451, 0.243, 0.239),
  vec3<f32>(0.953, 0.396, 0.106),
);

fn apply_transfer(x: f32) -> f32 {
  let tf = params.transfer_fn;
  if (tf == 0u) { return x; } // linear
  if (tf == 1u) { return 1.0 / (1.0 + exp(-params.steepness * (x - 0.5))); } // gentle-s
  if (tf == 2u) { return (sin(x * 3.14159265 * params.cycles) + 1.0) / 2.0; } // wave
  if (tf == 3u) { return floor(x * f32(params.bands)) / f32(params.bands); } // posterize
  if (tf == 4u) { return pow(x, params.gamma); } // contrast
  if (tf == 5u) { // invert-s
    let inv = 1.0 - x;
    return 1.0 / (1.0 + exp(-params.steepness * (inv - 0.5)));
  }
  if (tf == 6u) { return 1.0 / (1.0 + exp(-params.steepness * (x - 0.5))); } // sigmoid
  return x;
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let dims = textureDimensions(inputTex);
  if (gid.x >= dims.x || gid.y >= dims.y) { return; }

  let texel = textureLoad(inputTex, vec2<i32>(i32(gid.x), i32(gid.y)), 0);
  let gray = 0.299 * texel.r + 0.587 * texel.g + 0.114 * texel.b;
  let v = apply_transfer(gray);
  let band = u32(min(f32(params.bands - 1u), floor(v * f32(params.bands))));
  let idx = band % 8u;
  let color = palette[idx];
  textureStore(outputTex, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(color, 1.0));
}
