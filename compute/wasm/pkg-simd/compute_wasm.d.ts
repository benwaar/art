/* tslint:disable */
/* eslint-disable */

/**
 * Forward pass only (no blur) — for use in workers that receive pre-blurred data.
 * Input: RGBA u8 pixels (already blurred). Output: RGBA u8 styled pixels.
 */
export function refract_forward(pixels: Uint8Array | number[], width: number, height: number, weights: Float32Array | number[], fourier_bands: number): Uint8Array;

export function refract_forward_simd(pixels: Uint8Array | number[], width: number, height: number, weights: Float32Array | number[], fourier_bands: number): Uint8Array;

export function refract_render(pixels: Uint8Array | number[], width: number, height: number, weights: Float32Array | number[], sigma: number, fourier_bands: number): Uint8Array;

export function refract_render_simd(pixels: Uint8Array | number[], width: number, height: number, weights: Float32Array | number[], sigma: number, fourier_bands: number): Uint8Array;

/**
 * Scalar render — natural noise effect, one pixel at a time.
 */
export function render(pixels: Uint8Array | number[], _width: number, _height: number, bands: number, transfer_fn: number, steepness: number, cycles: number, gamma: number): Uint8Array;

/**
 * SIMD render — processes 4 pixels per iteration for the greyscale dot product
 * and transfer function. Falls back to scalar for the tail.
 *
 * Compiled only when the `simd` feature is enabled:
 *   RUSTFLAGS='-C target-feature=+simd128' wasm-pack build --target web --release -- --features simd
 */
export function render_simd(pixels: Uint8Array | number[], width: number, height: number, bands: number, transfer_fn: number, steepness: number, cycles: number, gamma: number): Uint8Array;

/**
 * Filter rows: amount > 500 AND score > 50 AND flag == 1 AND rating >= 3.
 * Returns matching row indices.
 */
export function table_filter(amounts: Float64Array | number[], scores: Float64Array | number[], flags: Uint8Array | number[], ratings: Int32Array | number[]): Int32Array;

export function table_filter_simd(amounts: Float64Array | number[], scores: Float64Array | number[], flags: Uint8Array | number[], ratings: Int32Array | number[]): Int32Array;

/**
 * Group rows by category index.
 * Returns flat array [count0, sum0, count1, sum1, ...] (counts as f64 for JS convenience).
 */
export function table_group_by(categories: Int32Array | number[], amounts: Float64Array | number[], num_categories: number): Float64Array;

export function table_group_by_simd(categories: Int32Array | number[], amounts: Float64Array | number[], num_categories: number): Float64Array;

/**
 * Map scores to RGBA. Blue(0,0,255) -> Green(0,255,0) -> Red(255,0,0).
 * Returns 4 bytes per score.
 */
export function table_heatmap(scores: Float64Array | number[], min_score: number, max_score: number): Uint8Array;

export function table_heatmap_simd(scores: Float64Array | number[], min_score: number, max_score: number): Uint8Array;

/**
 * Multi-dimensional group-by + aggregation.
 * Groups by (category * num_regions + region) → num_cats * num_regions groups.
 * Returns flat: [count0, sumAmt0, sumPrice0, maxScore0, count1, ...] — 4 values per group.
 */
export function table_multi_agg(categories: Int32Array | number[], regions: Int32Array | number[], amounts: Float64Array | number[], prices: Float64Array | number[], scores: Float64Array | number[], num_cats: number, num_regions: number): Float64Array;

/**
 * Running total (cumulative sum of amounts) in ascending date order.
 * Uses an iterative quicksort — recursive sort would overflow the WASM stack at 2 M rows.
 */
export function table_running_total(amounts: Float64Array | number[], dates: Int32Array | number[]): Float64Array;

/**
 * Quicksort ids by amounts descending. Returns sorted ids.
 */
export function table_sort_by_amount(amounts: Float64Array | number[], ids: Int32Array | number[]): Int32Array;

/**
 * Top-N row IDs per category by highest amount, using a min-heap per category.
 * Returns flat i32 array of num_cats * top_n entries; -1 for empty slots.
 */
export function table_top_n_per_group(categories: Int32Array | number[], amounts: Float64Array | number[], ids: Int32Array | number[], top_n: number, num_cats: number): Int32Array;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly refract_forward: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => [number, number];
    readonly refract_forward_simd: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => [number, number];
    readonly refract_render: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => [number, number];
    readonly refract_render_simd: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => [number, number];
    readonly render: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number) => [number, number];
    readonly render_simd: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number) => [number, number];
    readonly table_filter: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => [number, number];
    readonly table_filter_simd: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => [number, number];
    readonly table_group_by: (a: number, b: number, c: number, d: number, e: number) => [number, number];
    readonly table_group_by_simd: (a: number, b: number, c: number, d: number, e: number) => [number, number];
    readonly table_heatmap: (a: number, b: number, c: number, d: number) => [number, number];
    readonly table_heatmap_simd: (a: number, b: number, c: number, d: number) => [number, number];
    readonly table_multi_agg: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number, l: number) => [number, number];
    readonly table_running_total: (a: number, b: number, c: number, d: number) => [number, number];
    readonly table_sort_by_amount: (a: number, b: number, c: number, d: number) => [number, number];
    readonly table_top_n_per_group: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => [number, number];
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
