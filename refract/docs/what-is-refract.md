# What is Refract?

**Refract**: light bending through a medium into something split and musical.

Take one photograph. Bend its tones and colours with a learned curve. Get an abstract image, then read that image as music.

## The idea

A quiet photo can feel like music already. Refract makes that link explicit.

- Warp the tones so the photo splits into bold colour bands.
- Treat those bands as structure.
- Turn that structure into sound.

## The example: Abertawe sunrise

**1. The photograph.** A calm dawn over the beach. Smooth blue sky, an orange glow at the horizon.

![Original photo](abertawe.jpg)

**2. The curve.** A hand-drawn tone curve (made in GIMP). Instead of a gentle S-shape, it rises and falls several times. Each wiggle sends a different brightness range to a different value.

![GIMP curves dialog with the preview](abertawe-adjust-curves.jpg)

**3. The result.** The smooth gradient breaks into green, magenta, red and yellow bands. The sky goes almost black.

![Result of the curve](abertawe-adj.jpg)

Refract replaces step 2. A small network learns the curve instead of a person drawing it.

## The goal

Build a compact PyTorch proof of concept that:

1. Takes a single base photograph.
2. Uses a small neural network (an MLP, or a 1D/3D LUT predictor) to learn non-linear tone and colour mappings into abstract art.
3. Derives a deterministic musical control stream from the warped image.

## What it teaches

- Fast, differentiable tone and colour mappings (per-pixel MLPs and LUTs).
- Smoothness vs fit: how regularisation changes the result.
- Fast, deterministic inference.
- Loss design. This carries over to curve and surface interpolation, score calibration and low-latency ML in finance.

## Milestones

### 1. Base image and curve/LUT baseline
- Load one photo (`abertawe.jpg`) as a tensor in `[0, 1]`.
- Build a reference curve/LUT mapper (multi-point and wave curves) for banding and solarization.
- Save baseline renders. Check histograms.

### 2. Tone and colour network
- Small MLP: `[R, G, B]` (or with luma) to `[R', G', B']`, or to LUT control points.
- Loss terms:
  - **Palette / distribution**: pull toward bold target colours.
  - **Smoothness**: avoid noisy jumps so the result stays painterly.
  - **Contrast / saturation**: optional extra punch.
- Log loss curves. Save snapshots across epochs and settings.

### 3. Visual-to-music bridge
- Read signals from the abstract image: scanlines, luminance and hue rows, edge energy.
- Map them to pitch contour, note density and gates, and filter/timbre values.
- Export neutral files: warped PNG, JSON/CSV control streams, optional MIDI/WAV.

### 4. Evaluation
- Compare loss weights and architectures side by side.
- Write a short note on what worked. Decide what comes next.

## Deliverables

- `tone_net.py`: image loader, small MLP/LUT model, loss, training loop.
- `image_to_music.py`: feature extractor and control/MIDI/audio exporter.
- Sample outputs (images and control streams) and a short experiment log.

## Next steps

- **`.cube` export.** Bake the trained MLP into a standard 3D LUT file. It then loads in video editors, shaders and live visual tools with no Python.
- **Animated bands.** Shift the curve phase over time. The bands move across the still photo, and can drive synth oscillators or filter cutoff.
- **`prism`.** Feed the visual features and control parameters into [prism](https://github.com/benwaar/music/tree/main/prism) as a visual-to-audio route.
- **`beepers`.** Send pitch contours or step sequences to a 1-bit chiptune synth.
- **`chant` and `drift`.** Use the control format to guide sequence generation (`chant`) or spectrogram diffusion (`drift`).

Related work lives in [music](https://github.com/benwaar/music).
