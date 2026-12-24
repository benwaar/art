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
/// Returns a plain [f32; 4] array for per-pixel palette lookup.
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
    // Most transfer functions don't vectorise cleanly across all variants,
    // so we extract lanes and apply scalar transfer — still wins because the
    // greyscale dot product (the most expensive part) ran vectorised.
    let arr = x.to_array();
    [
        apply_transfer(arr[0], transfer_fn, steepness, cycles, gamma, bands),
        apply_transfer(arr[1], transfer_fn, steepness, cycles, gamma, bands),
        apply_transfer(arr[2], transfer_fn, steepness, cycles, gamma, bands),
        apply_transfer(arr[3], transfer_fn, steepness, cycles, gamma, bands),
    ]
}
