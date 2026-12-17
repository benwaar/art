# Refract log

Newest first. Plan: `../NEXT.md`.

## Phase 2: a small network learns the GIMP look (done)

**Built:** `ToneNet`, a small MLP mapping one pixel `[R, G, B]` to `[R', G', B']`, trained to reproduce the GIMP result.
**Result:** mean abs diff vs GIMP 0.0059 (13-point LUT: 0.0094).
**Saved:** `outputs/reproduce/tone-net.pt` (11,075 weights, 48 KB). Reload with `load_tone_net`.
**Next:** phase 3, free-form training with no GIMP target.

Run: `.venv/bin/python scripts/train_reproduce.py --fourier 6 --steps 2000 --name tone-net --save` (about 30-55 s on CPU)

| Input | Diff vs GIMP |
|---|---|
| Plain RGB | 0.0398 |
| Fourier 4 bands | 0.0073 |
| Fourier 6 bands | 0.0059 |
| Fourier 8 bands | 0.0059 |

- Plain MLP is too smooth for the sharp folds. Fourier features (sin/cos at doubling frequencies) fix it.
- Beats the LUT because it sees R, G, B together. It also copies some JPEG noise, so it is a fit to one image.
- Supervised on GIMP's output: it shows the net can represent the look, not find one.

How it works: pixel in, expand to 39 Fourier features, 3 layers of 64 with SiLU, sigmoid out. Trained on 32,768 random pixels per step with MSE and Adam. Same weights and photo give the same image.

Files: `refract/tone_net.py`, `scripts/train_reproduce.py`, `tests/test_tone_net.py`.

## Phase 1: curve / LUT baseline (done)

**Built:** code that does what GIMP Curves does: control points to a smooth curve, applied per channel.
**Result:** 0.0094 from the GIMP image (0.047 by eye).
**Commit:** `5fd2255`

Run: `.venv/bin/python scripts/baseline.py`

- GIMP used one curve on all three channels.
- The curve is non-monotonic (solarisation). The folds make the bands. A smooth S-curve gives none.
- It was tuned by eye, so the goal is the look, not a match.
- Fit: by-eye points 0.047, then 13 points read off the measured curve and hill-climbed 0.0094. The points are a fit, not GIMP's own.
- Hill-climbing (nudge, re-render, keep if better) is training with 13 parameters.

Files: `refract/image_io.py`, `refract/curve_lut.py`, `scripts/baseline.py`, `tests/test_image_io.py`, `tests/test_curve_lut.py`.

## Notes

- The venv is Python 3.14, not 3.11 as `setup.sh` expects. It works.
- `outputs/` is gitignored. Regenerate it with the run commands above.
