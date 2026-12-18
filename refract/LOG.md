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

## Phase 3 first run: neon preset (free-form)

Code: `refract/styles.py`, `losses.py`, `train_free.py`, `scripts/train_free.py`. Phase 2 untouched (tag `refract-phase2`).
Outputs: `refract/outputs/free/` (not committed).

- From scratch (`neon-f6-s1500`): collapsed. Sky is one flat green, ground is noisy. Palette loss fell fast (0.34 to 0.017).
- From phase 2 weights (`neon-f6-s1000-init`): sky goes black, glow goes flat yellow, sand is very noisy. Better, but posterised and grainy.
- Cause guesses:
  - Palette snapping (nearest palette colour) pushes every pixel to one of six colours, so bands become flat blobs.
  - Banding is measured on a grey ramp only, so it ignores hue.
  - Smoothness is measured on random pixels with tiny noise. It does not stop sharp folds amplifying sand grain.
- Lesson: loss values look fine (palette 0.017) while the picture looks wrong. Judge by eye.

### Step A: softer palette loss (`neon-soft`, init from phase 2)

Change: palette margin 0.15 (near enough is free) plus a usage term (even use of palette colours).
- Big improvement. Sky is now broad bands of blue, pink, red, green and yellow. Closest to the GIMP spirit so far.
- Remaining problem: sand is still grainy (yellow speckle on dark).
- Palette loss 0.0013, usage 0.0002. The numbers are good and so is the picture, this time.

### Step B: calm neighbours (`neon-calm`, init from phase 2)

Change: spatial term (weight 5). Neighbouring pixels with near-identical colour must get near-identical output.
- Grain on the sand is gone. Tyre tracks and sand shape now show as dark green.
- Sky is clean broad bands: blue, green, yellow, pink, red. No GIMP target used.
- Loss: palette 0.0065, spatial 0.015, banding -1.25.
- Verdict: `neon` now works as a free-form style. The preset is `neon-calm`.

## Process note: how neon was made to work

Method, in order:
1. **Build the loop first.** Styles (palette + weights), loss terms with tests, a train loop. Phase 2 code left alone and tagged (`refract-phase2`).
2. **Run it and look.** The loss numbers were fine, the picture was not. Judge by eye, every time.
3. **Name the cause for each flaw.** Flat blobs came from snapping to the palette. Grain came from sharp folds amplifying sand noise.
4. **One change per run.** A: soft palette (margin + usage). B: calm neighbours (spatial). Each run gets its own name, so renders compare side by side.
5. **Start from the phase 2 weights** (`--init`). From scratch it collapsed to flat green.
6. **Log each run** in this file, with the change, the numbers and the verdict.

What fixed it, in short: stop forcing pixels onto exact colours, and make near-identical neighbours agree.

## Phase 3: rothko style (init from phase 2)

Palette (hand-chosen, 4 colours): dark plum, brick red, burnt orange, amber. Banding weak (0.05), spatial 5.

- `rothko` v1 (margin 0.2, no usage): collapsed to all black. The darkest palette colour sits within the margin of black, so black cost nothing. Loss was near zero. Another case of good numbers, bad picture.
- `rothko` v2 (add usage 2.0): warm, glowing, muted. But it reads as a graded sunset photo. Horizon, waves and birds all survive.
- `rothko-flat` (margin 0.05): flatter fields in orange, amber and a plum ground. Closer. Still keeps photo detail: horizon line, waves, birds.
- Verdict: right colours and mood, not yet colour-field. The net can only recolour by input colour, so photo structure always shows through.
- Idea: the detail lives in the input. Try blurring the input first (or a field-count loss), so only broad fields remain.

### Step A: blur the input first (`--blur 25`)

New: `refract/blur.py` (Gaussian blur, tested). The photo is blurred before training and rendering, so fine detail never reaches the network.
- `rothko-flat` + blur 25: all photo detail gone. Soft, glowing fields. But ripples in the gradients (the network still folds them).
- `rothko-smooth` + blur 25 (banding weight 0, smoothness 0.5): broad soft horizontal fields in brick red, orange and amber over a deep plum ground. Reads as colour-field art. A few ripples remain in the glow.
- Verdict: this is the first `rothko` we would use for music. Blur sigma is the main dial for how broad the fields are.

## turner (sunrise haze)

- Preset: `rothko-smooth` weights, pale palette (cream, gold, peach, misty blues), margin 0.08.
- Run: `scripts/train_free.py --style turner --init --steps 1000 --blur 40`.
- Result: soft haze, no hard edges. Warm sky, cool sea. Reads as Turner.
- Needed a bigger blur (40) than rothko (25) to lose the waves.
- Flaw: thin multicolour band at the horizon (fine photo detail the blur did not remove).

## newman (flat fields, one split)

- Preset: `rothko-smooth` weights, palette deep red, navy, cream zip. Margin 0.05, smoothness 0.05.
- Run: `scripts/train_free.py --style newman --init --steps 1000 --blur 25`.
- Result: user judged it good ("looks fab").

## Wrap-up: test images, studio page, deck

- Test set: 6 public-domain or CC BY-SA photos from Wikimedia Commons (`data/test/`, sources in `SOURCES.md`).
- Matrix: 4 styles x 6 photos with `scripts/run_matrix.sh`, then `scripts/make_grid.py`. User verdict: "they are all cool".
- Styles were trained on `abertawe` only. On other photos the same weights give varied looks. The `newman` split is clearest where the photo has a clear light/dark divide.
- Studio page: `studio/` runs the nets in plain JS (about 1.5 s per 800 px image). `scripts/export_studio.py` writes weights as JSON. `tests/test_studio_js.py` checks JS matches PyTorch.
- Blur sigma is scaled by image width in the browser (set at the 1778 px training width).
- Deck finished: phase 3, four styles, grid, process slide, studio link.
- Not done, on purpose: field-count loss, contrast loss, per-photo training in the browser.
- Art to music moves to the music project (phases 4 and 5).
