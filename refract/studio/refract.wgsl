@group(0) @binding(0) var input_tex: texture_2d<f32>;
@group(0) @binding(1) var output_tex: texture_storage_2d<rgba8unorm, write>;
@group(0) @binding(2) var<storage, read> weights: array<f32>;

fn silu(x: f32) -> f32 { return x / (1.0 + exp(-x)); }
fn sigmoid(x: f32) -> f32 { return 1.0 / (1.0 + exp(-x)); }

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let dims = textureDimensions(input_tex);
  if (gid.x >= dims.x || gid.y >= dims.y) { return; }

  let rgb = textureLoad(input_tex, vec2<i32>(vec2(gid.xy)), 0).rgb;

  // Fourier encode: 3 raw + 6 bands × 3 channels × 2 (sin,cos) = 39
  var inp: array<f32, 39>;
  inp[0] = rgb.r; inp[1] = rgb.g; inp[2] = rgb.b;
  var idx: u32 = 3u;
  for (var c: u32 = 0u; c < 3u; c++) {
    var v: f32;
    if (c == 0u) { v = rgb.r; } else if (c == 1u) { v = rgb.g; } else { v = rgb.b; }
    for (var k: u32 = 0u; k < 6u; k++) {
      let a = v * 3.14159265 * exp2(f32(k));
      inp[idx] = sin(a); idx++;
    }
    for (var k: u32 = 0u; k < 6u; k++) {
      let a = v * 3.14159265 * exp2(f32(k));
      inp[idx] = cos(a); idx++;
    }
  }

  // Layer 0: 39 → 64, SiLU (weights offset 0, biases offset 2496)
  var h0: array<f32, 64>;
  for (var o: u32 = 0u; o < 64u; o++) {
    var s: f32 = weights[2496u + o];
    for (var j: u32 = 0u; j < 39u; j++) {
      s += weights[o * 39u + j] * inp[j];
    }
    h0[o] = silu(s);
  }

  // Layer 1: 64 → 64, SiLU (weights 2560, biases 6656)
  var h1: array<f32, 64>;
  for (var o: u32 = 0u; o < 64u; o++) {
    var s: f32 = weights[6656u + o];
    for (var j: u32 = 0u; j < 64u; j++) {
      s += weights[2560u + o * 64u + j] * h0[j];
    }
    h1[o] = silu(s);
  }

  // Layer 2: 64 → 64, SiLU (weights 6720, biases 10816)
  var h2: array<f32, 64>;
  for (var o: u32 = 0u; o < 64u; o++) {
    var s: f32 = weights[10816u + o];
    for (var j: u32 = 0u; j < 64u; j++) {
      s += weights[6720u + o * 64u + j] * h1[j];
    }
    h2[o] = silu(s);
  }

  // Layer 3: 64 → 3, sigmoid (weights 10880, biases 11072)
  var out_r: f32 = weights[11072u];
  var out_g: f32 = weights[11073u];
  var out_b: f32 = weights[11074u];
  for (var j: u32 = 0u; j < 64u; j++) {
    out_r += weights[10880u + j] * h2[j];
    out_g += weights[10880u + 64u + j] * h2[j];
    out_b += weights[10880u + 128u + j] * h2[j];
  }

  textureStore(output_tex, vec2<i32>(vec2(gid.xy)), vec4(sigmoid(out_r), sigmoid(out_g), sigmoid(out_b), 1.0));
}
