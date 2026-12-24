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

// ─── Phase 3: Table algorithms ───────────────────────────────────────────────

/// Quicksort ids by amounts descending. Returns sorted ids.
#[wasm_bindgen]
pub fn table_sort_by_amount(amounts: &[f64], ids: &[i32]) -> Vec<i32> {
    let n = ids.len();
    let mut indices: Vec<usize> = (0..n).collect();
    indices.sort_unstable_by(|&a, &b| {
        amounts[b].partial_cmp(&amounts[a]).unwrap_or(std::cmp::Ordering::Equal)
    });
    indices.iter().map(|&i| ids[i]).collect()
}

/// Group rows by category index.
/// Returns flat array [count0, sum0, count1, sum1, ...] (counts as f64 for JS convenience).
#[wasm_bindgen]
pub fn table_group_by(categories: &[i32], amounts: &[f64], num_categories: usize) -> Vec<f64> {
    let mut counts = vec![0f64; num_categories];
    let mut sums   = vec![0f64; num_categories];

    for (i, &cat) in categories.iter().enumerate() {
        let c = cat as usize;
        if c < num_categories {
            counts[c] += 1.0;
            sums[c]   += amounts[i];
        }
    }

    let mut out = Vec::with_capacity(num_categories * 2);
    for c in 0..num_categories {
        out.push(counts[c]);
        out.push(sums[c]);
    }
    out
}

// ============================================================
// Phase 3 Table Benchmark — extra algorithms
// ============================================================

/// Multi-dimensional group-by + aggregation.
/// Groups by (category * num_regions + region) → num_cats * num_regions groups.
/// Returns flat: [count0, sumAmt0, sumPrice0, maxScore0, count1, ...] — 4 values per group.
#[wasm_bindgen]
pub fn table_multi_agg(
    categories:  &[i32],
    regions:     &[i32],
    amounts:     &[f64],
    prices:      &[f64],
    scores:      &[f64],
    num_cats:    usize,
    num_regions: usize,
) -> Vec<f64> {
    let num_groups = num_cats * num_regions;
    let mut counts     = vec![0f64; num_groups];
    let mut sum_amts   = vec![0f64; num_groups];
    let mut sum_prices = vec![0f64; num_groups];
    let mut max_scores = vec![f64::NEG_INFINITY; num_groups];

    let n = categories.len();
    for i in 0..n {
        let cat = categories[i] as usize;
        let reg = regions[i] as usize;
        if cat < num_cats && reg < num_regions {
            let g = cat * num_regions + reg;
            counts[g]     += 1.0;
            sum_amts[g]   += amounts[i];
            sum_prices[g] += prices[i];
            if scores[i] > max_scores[g] { max_scores[g] = scores[i]; }
        }
    }

    // Clamp NEG_INFINITY → 0.0 for groups that received no rows
    for g in 0..num_groups {
        if counts[g] == 0.0 { max_scores[g] = 0.0; }
    }

    let mut out = Vec::with_capacity(num_groups * 4);
    for g in 0..num_groups {
        out.push(counts[g]);
        out.push(sum_amts[g]);
        out.push(sum_prices[g]);
        out.push(max_scores[g]);
    }
    out
}

/// Running total (cumulative sum of amounts) in ascending date order.
/// Uses an iterative quicksort — recursive sort would overflow the WASM stack at 2 M rows.
#[wasm_bindgen]
pub fn table_running_total(amounts: &[f64], dates: &[i32]) -> Vec<f64> {
    let n = amounts.len();
    let mut indices: Vec<usize> = (0..n).collect();

    if n > 1 {
        // Iterative quicksort on indices keyed by dates[idx]
        let mut stack: Vec<(usize, usize)> = Vec::with_capacity(64);
        stack.push((0, n - 1));

        while let Some((lo, hi)) = stack.pop() {
            if lo >= hi { continue; }
            let pivot_val = dates[indices[(lo + hi) / 2]];
            let mut l = lo;
            let mut r = hi;
            loop {
                while dates[indices[l]] < pivot_val { l += 1; }
                while dates[indices[r]] > pivot_val { r -= 1; }
                if l >= r { break; }
                indices.swap(l, r);
                l += 1;
                if r == 0 { break; }
                r -= 1;
            }
            if lo < r  { stack.push((lo, r)); }
            if l  < hi { stack.push((l, hi)); }
        }
    }

    let mut cum = Vec::with_capacity(n);
    let mut running = 0.0f64;
    for &idx in &indices {
        running += amounts[idx];
        cum.push(running);
    }
    cum
}

/// Top-N row IDs per category by highest amount, using a min-heap per category.
/// Returns flat i32 array of num_cats * top_n entries; -1 for empty slots.
#[wasm_bindgen]
pub fn table_top_n_per_group(
    categories: &[i32],
    amounts:    &[f64],
    ids:        &[i32],
    top_n:      usize,
    num_cats:   usize,
) -> Vec<i32> {
    // Per-category min-heap: (amount, id).  Min at index 0 so we can evict cheaply.
    let mut heaps: Vec<Vec<(f64, i32)>> = vec![Vec::new(); num_cats];

    let n = categories.len();
    for i in 0..n {
        let cat = categories[i] as usize;
        if cat >= num_cats { continue; }
        let amt = amounts[i];
        let id  = ids[i];
        let heap = &mut heaps[cat];

        if heap.len() < top_n {
            // Heap not full — push and sift up
            heap.push((amt, id));
            let mut pos = heap.len() - 1;
            while pos > 0 {
                let parent = (pos - 1) / 2;
                if heap[pos].0 < heap[parent].0 {
                    heap.swap(pos, parent);
                    pos = parent;
                } else {
                    break;
                }
            }
        } else if top_n > 0 && amt > heap[0].0 {
            // Replace min root and sift down
            heap[0] = (amt, id);
            let len = heap.len();
            let mut pos = 0;
            loop {
                let left  = 2 * pos + 1;
                let right = 2 * pos + 2;
                let mut smallest = pos;
                if left  < len && heap[left].0  < heap[smallest].0 { smallest = left; }
                if right < len && heap[right].0 < heap[smallest].0 { smallest = right; }
                if smallest == pos { break; }
                heap.swap(pos, smallest);
                pos = smallest;
            }
        }
    }

    let total = num_cats * top_n;
    let mut out = vec![-1i32; total];
    for (c, heap) in heaps.iter().enumerate() {
        // Sort descending so slot 0 holds the highest amount
        let mut sorted = heap.clone();
        sorted.sort_unstable_by(|a, b| {
            b.0.partial_cmp(&a.0).unwrap_or(core::cmp::Ordering::Equal)
        });
        for (j, &(_, id)) in sorted.iter().enumerate() {
            out[c * top_n + j] = id;
        }
    }
    out
}

/// Filter rows: amount > 500 AND score > 50 AND flag == 1 AND rating >= 3.
/// Returns matching row indices.
#[wasm_bindgen]
pub fn table_filter(amounts: &[f64], scores: &[f64], flags: &[u8], ratings: &[i32]) -> Vec<i32> {
    let n = amounts.len();
    let mut out = Vec::new();
    for i in 0..n {
        if amounts[i] > 500.0 && scores[i] > 50.0 && flags[i] == 1 && ratings[i] >= 3 {
            out.push(i as i32);
        }
    }
    out
}

/// Map scores to RGBA. Blue(0,0,255) -> Green(0,255,0) -> Red(255,0,0).
/// Returns 4 bytes per score.
#[wasm_bindgen]
pub fn table_heatmap(scores: &[f64], min_score: f64, max_score: f64) -> Vec<u8> {
    let n = scores.len();
    let range = (max_score - min_score).max(1e-9);
    let mut out = vec![0u8; n * 4];

    for i in 0..n {
        let t = ((scores[i] - min_score) / range).clamp(0.0, 1.0);
        let off = i * 4;
        if t <= 0.5 {
            let f = t * 2.0;
            out[off]     = 0;
            out[off + 1] = (f * 255.0).round() as u8;
            out[off + 2] = ((1.0 - f) * 255.0).round() as u8;
        } else {
            let f = (t - 0.5) * 2.0;
            out[off]     = (f * 255.0).round() as u8;
            out[off + 1] = ((1.0 - f) * 255.0).round() as u8;
            out[off + 2] = 0;
        }
        out[off + 3] = 255;
    }
    out
}

// ─── SIMD variants ────────────────────────────────────────────────────────────

#[cfg(feature = "simd")]
#[wasm_bindgen]
pub fn table_filter_simd(amounts: &[f64], scores: &[f64], flags: &[u8], ratings: &[i32]) -> Vec<i32> {
    let n = amounts.len();
    let mut out = Vec::new();
    let chunks = n / 4;

    for c in 0..chunks {
        let base = c * 4;
        let av = f64x4::from_slice(&amounts[base..]);
        let sv = f64x4::from_slice(&scores[base..]);
        let thresh_a = f64x4::splat(500.0);
        let thresh_s = f64x4::splat(50.0);
        // Use simd_gt (SimdPartialOrd) and convert mask to bool array for per-lane checks
        let combined = av.simd_gt(thresh_a) & sv.simd_gt(thresh_s);
        let combined_arr = combined.to_array();

        for lane in 0..4 {
            let i = base + lane;
            if combined_arr[lane] && flags[i] == 1 && ratings[i] >= 3 {
                out.push(i as i32);
            }
        }
    }

    // scalar tail
    for i in (chunks * 4)..n {
        if amounts[i] > 500.0 && scores[i] > 50.0 && flags[i] == 1 && ratings[i] >= 3 {
            out.push(i as i32);
        }
    }
    out
}

#[cfg(feature = "simd")]
#[wasm_bindgen]
pub fn table_heatmap_simd(scores: &[f64], min_score: f64, max_score: f64) -> Vec<u8> {
    let n = scores.len();
    let range = (max_score - min_score).max(1e-9);
    let mut out = vec![0u8; n * 4];
    let chunks = n / 4;

    for c in 0..chunks {
        let base = c * 4;
        let sv = f64x4::from_slice(&scores[base..]);
        let min_v   = f64x4::splat(min_score);
        let range_v = f64x4::splat(range);
        let zero_v  = f64x4::splat(0.0);
        let one_v   = f64x4::splat(1.0);
        // Normalise 4 lanes at once; to_array() gives scalar values for the branch
        let t_arr = ((sv - min_v) / range_v).simd_clamp(zero_v, one_v).to_array();

        for lane in 0..4 {
            let tv = t_arr[lane];
            let off = (base + lane) * 4;
            if tv <= 0.5 {
                let f = tv * 2.0;
                out[off]     = 0;
                out[off + 1] = (f * 255.0).round() as u8;
                out[off + 2] = ((1.0 - f) * 255.0).round() as u8;
            } else {
                let f = (tv - 0.5) * 2.0;
                out[off]     = (f * 255.0).round() as u8;
                out[off + 1] = ((1.0 - f) * 255.0).round() as u8;
                out[off + 2] = 0;
            }
            out[off + 3] = 255;
        }
    }

    // scalar tail
    for i in (chunks * 4)..n {
        let t = ((scores[i] - min_score) / range).clamp(0.0, 1.0);
        let off = i * 4;
        if t <= 0.5 {
            let f = t * 2.0;
            out[off]     = 0;
            out[off + 1] = (f * 255.0).round() as u8;
            out[off + 2] = ((1.0 - f) * 255.0).round() as u8;
        } else {
            let f = (t - 0.5) * 2.0;
            out[off]     = (f * 255.0).round() as u8;
            out[off + 1] = ((1.0 - f) * 255.0).round() as u8;
            out[off + 2] = 0;
        }
        out[off + 3] = 255;
    }
    out
}

#[cfg(feature = "simd")]
#[wasm_bindgen]
pub fn table_group_by_simd(categories: &[i32], amounts: &[f64], num_categories: usize) -> Vec<f64> {
    // scatter-add doesn't vectorise cleanly; manually unroll 4 at a time so the
    // compiler can pipeline the memory loads while doing the indirect writes.
    let mut counts = vec![0f64; num_categories];
    let mut sums   = vec![0f64; num_categories];
    let n = categories.len();
    let chunks = n / 4;

    for c in 0..chunks {
        let base = c * 4;
        for lane in 0..4 {
            let i = base + lane;
            let cat = categories[i] as usize;
            if cat < num_categories {
                counts[cat] += 1.0;
                sums[cat]   += amounts[i];
            }
        }
    }

    for i in (chunks * 4)..n {
        let cat = categories[i] as usize;
        if cat < num_categories {
            counts[cat] += 1.0;
            sums[cat]   += amounts[i];
        }
    }

    let mut out = Vec::with_capacity(num_categories * 2);
    for c in 0..num_categories {
        out.push(counts[c]);
        out.push(sums[c]);
    }
    out
}
