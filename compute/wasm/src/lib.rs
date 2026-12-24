// portable_simd is nightly-only; the simd feature gate keeps scalar builds on stable.
#![cfg_attr(feature = "simd", feature(portable_simd))]

use wasm_bindgen::prelude::*;

#[cfg(feature = "simd")]
use core::simd::prelude::*;

// Transfer function IDs — must match JS enum order
// 0=linear, 1=gentle-s, 2=wave, 3=posterize, 4=contrast, 5=invert-s, 6=sigmoid
const TFN_LINEAR: u32 = 0;
const TFN_GENTLE_S: u32 = 1;
const TFN_WAVE: u32 = 2;
const TFN_POSTERIZE: u32 = 3;
const TFN_CONTRAST: u32 = 4;
const TFN_INVERT_S: u32 = 5;
const TFN_SIGMOID: u32 = 6;

const PALETTE: [[u8; 3]; 8] = [
    [0x68, 0x43, 0x43],
    [0x35, 0x23, 0x1a],
    [0x9c, 0x84, 0x58],
    [0x03, 0x6c, 0x44],
    [0x22, 0x27, 0x45],
    [0x01, 0x4f, 0xcd],
    [0x73, 0x3e, 0x3d],
    [0xf3, 0x65, 0x1b],
];

#[inline]
fn apply_transfer(x: f32, transfer_fn: u32, steepness: f32, cycles: f32, gamma: f32, bands: f32) -> f32 {
    match transfer_fn {
        TFN_LINEAR => x,
        TFN_GENTLE_S | TFN_SIGMOID => 1.0 / (1.0 + (-steepness * (x - 0.5)).exp()),
        TFN_WAVE => ((x * core::f32::consts::PI * cycles).sin() + 1.0) / 2.0,
        TFN_POSTERIZE => (x * bands).floor() / bands,
        TFN_CONTRAST => x.powf(gamma),
        TFN_INVERT_S => {
            let inv = 1.0 - x;
            1.0 / (1.0 + (-steepness * (inv - 0.5)).exp())
        }
        _ => x,
    }
}

#[inline]
fn lookup_palette(v: f32, bands: u32) -> [u8; 3] {
    let band = ((v * bands as f32).floor() as i32)
        .max(0)
        .min(bands as i32 - 1) as usize;
    PALETTE[band % 8]
}

/// Scalar render — natural noise effect, one pixel at a time.
#[wasm_bindgen]
pub fn render(
    pixels: &[u8],
    _width: u32,
    _height: u32,
    bands: u32,
    transfer_fn: u32,
    steepness: f32,
    cycles: f32,
    gamma: f32,
) -> Vec<u8> {
    let n = pixels.len();
    let mut out = vec![0u8; n];

    for i in (0..n).step_by(4) {
        let r = pixels[i] as f32;
        let g = pixels[i + 1] as f32;
        let b = pixels[i + 2] as f32;

        let gray = 0.299 * r + 0.587 * g + 0.114 * b;
        let v = apply_transfer(gray / 255.0, transfer_fn, steepness, cycles, gamma, bands as f32);
        let c = lookup_palette(v, bands);

        out[i] = c[0];
        out[i + 1] = c[1];
        out[i + 2] = c[2];
        out[i + 3] = 255;
    }

    out
}

/// SIMD render — processes 4 pixels per iteration for the greyscale dot product
/// and transfer function. Falls back to scalar for the tail.
///
/// Compiled only when the `simd` feature is enabled:
///   RUSTFLAGS='-C target-feature=+simd128' wasm-pack build --target web --release -- --features simd
#[wasm_bindgen]
pub fn render_simd(
    pixels: &[u8],
    width: u32,
    height: u32,
    bands: u32,
    transfer_fn: u32,
    steepness: f32,
    cycles: f32,
    gamma: f32,
) -> Vec<u8> {
    #[cfg(feature = "simd")]
    {
        render_simd_impl(pixels, width, height, bands, transfer_fn, steepness, cycles, gamma)
    }
    #[cfg(not(feature = "simd"))]
    {
        // No SIMD feature — fall back to scalar path transparently
        render(pixels, width, height, bands, transfer_fn, steepness, cycles, gamma)
    }
}

/// SIMD implementation — 4-wide f32 lanes for greyscale + transfer.
#[cfg(feature = "simd")]
fn render_simd_impl(
    pixels: &[u8],
    _width: u32,
    _height: u32,
    bands: u32,
    transfer_fn: u32,
    steepness: f32,
    cycles: f32,
    gamma: f32,
) -> Vec<u8> {
    let n = pixels.len();
    let mut out = vec![0u8; n];

    let wr = f32x4::splat(0.299);
    let wg = f32x4::splat(0.587);
    let wb = f32x4::splat(0.114);
    let scale = f32x4::splat(1.0 / 255.0);

    // Process 4 pixels (16 bytes) at a time
    let chunks = pixels.chunks_exact(16);
    let remainder = chunks.remainder();
    let chunk_count = n / 16;

    for (ci, chunk) in chunks.enumerate() {
        let r = f32x4::from_array([
            chunk[0] as f32,
            chunk[4] as f32,
            chunk[8] as f32,
            chunk[12] as f32,
        ]);
        let g = f32x4::from_array([
            chunk[1] as f32,
            chunk[5] as f32,
            chunk[9] as f32,
            chunk[13] as f32,
        ]);
        let b = f32x4::from_array([
            chunk[2] as f32,
            chunk[6] as f32,
            chunk[10] as f32,
            chunk[14] as f32,
        ]);

        let gray = (wr * r + wg * g + wb * b) * scale;
        let v_arr = apply_transfer_simd(gray, transfer_fn, steepness, cycles, gamma, bands as f32);

        for (j, &v) in v_arr.iter().enumerate() {
            let c = lookup_palette(v, bands);
            let off = ci * 16 + j * 4;
            out[off] = c[0];
            out[off + 1] = c[1];
            out[off + 2] = c[2];
            out[off + 3] = 255;
        }
    }

    // Scalar tail for remaining pixels
    let _tail_start = chunk_count * 16;
    for chunk in remainder.chunks_exact(4) {
        // remainder index within the tail bytes
        let rem_off = (chunk.as_ptr() as usize) - (pixels.as_ptr() as usize);
        let r = chunk[0] as f32;
        let g = chunk[1] as f32;
        let b = chunk[2] as f32;
        let gray = 0.299 * r + 0.587 * g + 0.114 * b;
        let v = apply_transfer(gray / 255.0, transfer_fn, steepness, cycles, gamma, bands as f32);
        let c = lookup_palette(v, bands);
        out[rem_off] = c[0];
        out[rem_off + 1] = c[1];
        out[rem_off + 2] = c[2];
        out[rem_off + 3] = 255;
    }

    out
}

/// Apply transfer function to 4 normalised grey values in SIMD lanes.
#[cfg(feature = "simd")]
#[inline]
fn apply_transfer_simd(
    x: f32x4,
    transfer_fn: u32,
    steepness: f32,
    cycles: f32,
    gamma: f32,
    bands: f32,
) -> [f32; 4] {
    let arr = x.to_array();
    [
        apply_transfer(arr[0], transfer_fn, steepness, cycles, gamma, bands),
        apply_transfer(arr[1], transfer_fn, steepness, cycles, gamma, bands),
        apply_transfer(arr[2], transfer_fn, steepness, cycles, gamma, bands),
        apply_transfer(arr[3], transfer_fn, steepness, cycles, gamma, bands),
    ]
}

// ============================================================
// Refract: Gaussian blur + neural net forward pass
// ============================================================

#[inline]
fn silu(x: f32) -> f32 { x / (1.0 + (-x).exp()) }

#[inline]
fn sigmoid(x: f32) -> f32 { 1.0 / (1.0 + (-x).exp()) }

fn blur_1d(data: &[f32], w: usize, h: usize, kernel: &[f32], horizontal: bool) -> Vec<f32> {
    let radius = kernel.len() / 2;
    let mut out = vec![0.0f32; w * h * 3];
    for y in 0..h {
        for x in 0..w {
            for c in 0..3 {
                let mut s = 0.0f32;
                for (ti, &kv) in kernel.iter().enumerate() {
                    let t = ti as isize - radius as isize;
                    let (sx, sy) = if horizontal {
                        ((x as isize + t).max(0).min(w as isize - 1) as usize, y)
                    } else {
                        (x, (y as isize + t).max(0).min(h as isize - 1) as usize)
                    };
                    s += kv * data[(sy * w + sx) * 3 + c];
                }
                out[(y * w + x) * 3 + c] = s;
            }
        }
    }
    out
}

fn gaussian_blur(data: &[f32], w: usize, h: usize, sigma: f32) -> Vec<f32> {
    if sigma <= 0.0 { return data.to_vec(); }
    let radius = (3.0 * sigma).floor().max(1.0) as usize;
    let klen = 2 * radius + 1;
    let mut kernel = vec![0.0f32; klen];
    let mut sum = 0.0f32;
    for i in 0..klen {
        let t = i as f32 - radius as f32;
        let v = (-t * t / (2.0 * sigma * sigma)).exp();
        kernel[i] = v;
        sum += v;
    }
    for v in kernel.iter_mut() { *v /= sum; }
    let tmp = blur_1d(data, w, h, &kernel, true);
    blur_1d(&tmp, w, h, &kernel, false)
}

fn fourier_encode(r: f32, g: f32, b: f32, bands: usize) -> Vec<f32> {
    let mut out = vec![r, g, b];
    for &v in &[r, g, b] {
        for k in 0..bands {
            let a = v * core::f32::consts::PI * (1 << k) as f32;
            out.push(a.sin());
        }
        for k in 0..bands {
            let a = v * core::f32::consts::PI * (1 << k) as f32;
            out.push(a.cos());
        }
    }
    out
}

fn forward_pass(input: &[f32], weights: &[f32], layer_sizes: &[(usize, usize)]) -> [f32; 3] {
    let mut x = input.to_vec();
    let mut offset = 0usize;
    let num_layers = layer_sizes.len();
    for (li, &(in_sz, out_sz)) in layer_sizes.iter().enumerate() {
        let last = li == num_layers - 1;
        let w_start = offset;
        let b_start = w_start + out_sz * in_sz;
        let mut y = vec![0.0f32; out_sz];
        for o in 0..out_sz {
            let mut s = weights[b_start + o];
            let row = &weights[w_start + o * in_sz..w_start + (o + 1) * in_sz];
            for j in 0..in_sz { s += row[j] * x[j]; }
            y[o] = if last { sigmoid(s) } else { silu(s) };
        }
        offset = b_start + out_sz;
        x = y;
    }
    [x[0], x[1], x[2]]
}

#[wasm_bindgen]
pub fn refract_render(
    pixels: &[u8],
    width: u32,
    height: u32,
    weights: &[f32],
    sigma: f32,
    fourier_bands: u32,
) -> Vec<u8> {
    let w = width as usize;
    let h = height as usize;
    let bands = fourier_bands as usize;

    let mut src = vec![0.0f32; w * h * 3];
    for i in 0..w * h {
        src[i * 3]     = pixels[i * 4] as f32 / 255.0;
        src[i * 3 + 1] = pixels[i * 4 + 1] as f32 / 255.0;
        src[i * 3 + 2] = pixels[i * 4 + 2] as f32 / 255.0;
    }

    let blurred = gaussian_blur(&src, w, h, sigma);

    let input_sz = 3 + bands * 3 * 2;
    let layers = [(input_sz, 64), (64, 64), (64, 64), (64, 3)];

    let mut out = vec![0u8; w * h * 4];
    for i in 0..w * h {
        let r = blurred[i * 3];
        let g = blurred[i * 3 + 1];
        let b = blurred[i * 3 + 2];
        let encoded = fourier_encode(r, g, b, bands);
        let rgb = forward_pass(&encoded, weights, &layers);
        out[i * 4]     = (rgb[0] * 255.0 + 0.5) as u8;
        out[i * 4 + 1] = (rgb[1] * 255.0 + 0.5) as u8;
        out[i * 4 + 2] = (rgb[2] * 255.0 + 0.5) as u8;
        out[i * 4 + 3] = 255;
    }
    out
}

#[wasm_bindgen]
pub fn refract_render_simd(
    pixels: &[u8],
    width: u32,
    height: u32,
    weights: &[f32],
    sigma: f32,
    fourier_bands: u32,
) -> Vec<u8> {
    #[cfg(feature = "simd")]
    { refract_render_simd_impl(pixels, width, height, weights, sigma, fourier_bands) }
    #[cfg(not(feature = "simd"))]
    { refract_render(pixels, width, height, weights, sigma, fourier_bands) }
}

/// Forward pass only (no blur) — for use in workers that receive pre-blurred data.
/// Input: RGBA u8 pixels (already blurred). Output: RGBA u8 styled pixels.
#[wasm_bindgen]
pub fn refract_forward(
    pixels: &[u8],
    width: u32,
    height: u32,
    weights: &[f32],
    fourier_bands: u32,
) -> Vec<u8> {
    let w = width as usize;
    let h = height as usize;
    let bands = fourier_bands as usize;
    let input_sz = 3 + bands * 3 * 2;
    let layers = [(input_sz, 64), (64, 64), (64, 64), (64, 3)];

    let mut out = vec![0u8; w * h * 4];
    for i in 0..w * h {
        let r = pixels[i * 4] as f32 / 255.0;
        let g = pixels[i * 4 + 1] as f32 / 255.0;
        let b = pixels[i * 4 + 2] as f32 / 255.0;
        let encoded = fourier_encode(r, g, b, bands);
        let rgb = forward_pass(&encoded, weights, &layers);
        out[i * 4]     = (rgb[0] * 255.0 + 0.5) as u8;
        out[i * 4 + 1] = (rgb[1] * 255.0 + 0.5) as u8;
        out[i * 4 + 2] = (rgb[2] * 255.0 + 0.5) as u8;
        out[i * 4 + 3] = 255;
    }
    out
}

#[wasm_bindgen]
pub fn refract_forward_simd(
    pixels: &[u8],
    width: u32,
    height: u32,
    weights: &[f32],
    fourier_bands: u32,
) -> Vec<u8> {
    #[cfg(feature = "simd")]
    {
        let w = width as usize;
        let h = height as usize;
        let bands = fourier_bands as usize;
        let input_sz = 3 + bands * 3 * 2;
        let layers = [(input_sz, 64), (64, 64), (64, 64), (64, 3)];

        let mut out = vec![0u8; w * h * 4];
        for i in 0..w * h {
            let r = pixels[i * 4] as f32 / 255.0;
            let g = pixels[i * 4 + 1] as f32 / 255.0;
            let b = pixels[i * 4 + 2] as f32 / 255.0;
            let encoded = fourier_encode(r, g, b, bands);
            let rgb = forward_pass_simd(&encoded, weights, &layers);
            out[i * 4]     = (rgb[0] * 255.0 + 0.5) as u8;
            out[i * 4 + 1] = (rgb[1] * 255.0 + 0.5) as u8;
            out[i * 4 + 2] = (rgb[2] * 255.0 + 0.5) as u8;
            out[i * 4 + 3] = 255;
        }
        out
    }
    #[cfg(not(feature = "simd"))]
    { refract_forward(pixels, width, height, weights, fourier_bands) }
}

#[cfg(feature = "simd")]
fn refract_render_simd_impl(
    pixels: &[u8],
    width: u32,
    height: u32,
    weights: &[f32],
    sigma: f32,
    fourier_bands: u32,
) -> Vec<u8> {
    let w = width as usize;
    let h = height as usize;
    let bands = fourier_bands as usize;

    let mut src = vec![0.0f32; w * h * 3];
    for i in 0..w * h {
        src[i * 3]     = pixels[i * 4] as f32 / 255.0;
        src[i * 3 + 1] = pixels[i * 4 + 1] as f32 / 255.0;
        src[i * 3 + 2] = pixels[i * 4 + 2] as f32 / 255.0;
    }

    let blurred = gaussian_blur(&src, w, h, sigma);

    let input_sz = 3 + bands * 3 * 2;
    let layers = [(input_sz, 64), (64, 64), (64, 64), (64, 3)];

    let mut out = vec![0u8; w * h * 4];

    // SIMD opportunity: vectorize the matrix multiply inner loops (4-wide dot products)
    for i in 0..w * h {
        let r = blurred[i * 3];
        let g = blurred[i * 3 + 1];
        let b = blurred[i * 3 + 2];
        let encoded = fourier_encode(r, g, b, bands);
        let rgb = forward_pass_simd(&encoded, weights, &layers);
        out[i * 4]     = (rgb[0] * 255.0 + 0.5) as u8;
        out[i * 4 + 1] = (rgb[1] * 255.0 + 0.5) as u8;
        out[i * 4 + 2] = (rgb[2] * 255.0 + 0.5) as u8;
        out[i * 4 + 3] = 255;
    }
    out
}

#[cfg(feature = "simd")]
fn forward_pass_simd(input: &[f32], weights: &[f32], layer_sizes: &[(usize, usize)]) -> [f32; 3] {
    let mut x = input.to_vec();
    let mut offset = 0usize;
    let num_layers = layer_sizes.len();
    for (li, &(in_sz, out_sz)) in layer_sizes.iter().enumerate() {
        let last = li == num_layers - 1;
        let w_start = offset;
        let b_start = w_start + out_sz * in_sz;
        let mut y = vec![0.0f32; out_sz];
        for o in 0..out_sz {
            let row = &weights[w_start + o * in_sz..w_start + (o + 1) * in_sz];
            let mut s = weights[b_start + o];
            // 4-wide SIMD dot product
            let chunks = in_sz / 4;
            for c in 0..chunks {
                let xv = f32x4::from_slice(&x[c * 4..]);
                let wv = f32x4::from_slice(&row[c * 4..]);
                s += (xv * wv).reduce_sum();
            }
            for j in (chunks * 4)..in_sz { s += row[j] * x[j]; }
            y[o] = if last { sigmoid(s) } else { silu(s) };
        }
        offset = b_start + out_sz;
        x = y;
    }
    [x[0], x[1], x[2]]
}
