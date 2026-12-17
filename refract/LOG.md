# Refract log

## Phase 1: curve / LUT baseline (done)

Commit: `5fd2255`. Plan: `NEXT.md` step 1.

### Summary

- **Built:** code that does what the GIMP Curves tool does. Control points go in, a smooth curve comes out, and it is applied to every pixel.
- **To:** recreate the hand-made GIMP look on `abertawe.jpg` in code, as a baseline for a learned version.
- **Result:** within 0.0094 of the GIMP image (was 0.047 by eye). Bands and near-black sky match.
- **Learned:** the bands come from a non-monotonic curve (solarisation). The curve was tuned by eye, so the goal is the look, not a match.
- **Next:** a small network learns the mapping instead of a hand-drawn curve.

### What we built

- `refract/image_io.py`: photo to float tensor `(3, H, W)` in `[0, 1]`, and back to a file.
- `refract/curve_lut.py`: control points to a 256-entry LUT (natural cubic spline), plus identity and wave LUTs, and `apply_lut` per channel.
- `scripts/baseline.py`: applies the curve to `data/abertawe.jpg`, compares to the GIMP result, writes renders and histograms to `outputs/baseline/` (gitignored).
- 13 tests (load/save round trip, identity curve returns the same image, spline passes through points, range clamps).

### What we found

- GIMP applied one curve to all three channels. Per-channel comparison of the original and the GIMP result agrees across R, G and B.
- The curve is non-monotonic (solarisation): brightness rises, falls, rises again. The folds make the bands. A smooth S-curve gives none.
- The curve was tuned by eye in GIMP. There was no formula or target.

### How we matched GIMP

| Attempt | Mean abs diff vs GIMP |
|---|---|
| 6 points read by eye off the screenshot | 0.047 |
| Fit with few points (dropped the low hump) | 0.016 |
| Fit with x held near the hump (overshot below zero) | 0.023 |
| 13 points on the measured curve, then hill-climbed | 0.0094 |

- The measured per-level curve alone reaches about 0.004, so the 13 points are a fit, not GIMP's exact points.
- The by-eye version put the mid-range dip too high (0.12 instead of about 0.05). That lifted the sky to purple. GIMP's sky is near black.
- The hill-climb (nudge a point, re-render, keep if the diff shrinks) is the same idea as training, with 13 parameters.

### Decisions

- The goal is the look, not matching GIMP. The 0.0094 score only proves the pipeline works. It is the number to beat in phase 2.
- Phase 2 reproduces the GIMP result first as a sanity check, then goes free-form.
- The net sees R, G, B together, so it can band by hue as well as brightness. Hypothesis to test.
- Smoothness loss can flatten the folds. Add a banding/folding loss and keep smoothness weak.

### Notes

- The venv is Python 3.14, not 3.11 as `setup.sh` expects. Everything works.
- Docs rewritten: `docs/what-is-refract.md` now has what, why, why the bands appear, and where a network could do better.

### Next

Phase 2: `tone_net.py`, a small MLP on pixels of the one photo.
