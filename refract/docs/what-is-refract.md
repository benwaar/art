# What is Refract?

**Refract**: light bending through a medium into something split and musical.

Take one photograph. Bend its tones and colours with a learned curve. Get an abstract image, then read that image as music.

## The aim

1. **Make art from photos.** The main goal: turn a photograph into colour-field art, in the spirit of Rothko. A few large, soft-edged, glowing fields of colour.
2. **Use that art in music.** The second goal: take the Rothko-style output and feed it to the music projects.

Same process for every look. Only the **style** changes. A style is a preset: a target palette plus loss weights.

| Style | Look | Used for |
|---|---|---|
| `neon` | Sharp bright bands (the GIMP result). First experiment. | Art, and a contrast for the music |
| `rothko` | Few broad fields, soft edges, muted glowing colour | **The music projects** |
| `turner` (next) | Sunrise haze: soft gradients, warm glow, almost no edges | Art, and a flowing music stream |
| `newman` (next) | One or two huge flat fields split by a thin sharp line | Art, and a single sudden change in the music |
| `duotone` (idea) | Two inks, everything between | Art |
| `haze` (idea) | Pastel, low contrast, dreamy | Art |

The neon look was only a first experiment to see if the idea works. It is not the destination.

## What it is

Refract bends the tones and colours of one photograph until it breaks into bold bands of colour, then reads those bands as music.

- **Warp:** a tone mapping splits the photo into flat colour bands.
- **Structure:** the band edges and shapes become the structure of the piece.
- **Sound:** that structure is turned into a control stream (pitch, density, timbre).

## Why

- **A quiet photo can feel like music already.** Refract makes that link explicit and repeatable.
- **Colour-field art suits music.** Broad fields change slowly, so they make a calm, readable control stream. Sharp neon bands would be busy.
- **The look came from play.** The first version was a curve in GIMP, moved by hand until it looked striking. There was no formula and no target. Refract asks whether a model can find that kind of look, or a better one, on its own.
- **It is a small, safe place to learn loss design.** One image, one small network, and a result you can judge with your eyes.

## The example: Abertawe sunrise

**1. The photograph.** A calm dawn over the beach. Smooth blue sky, an orange glow at the horizon.

![Original photo](abertawe.jpg)

**2. The curve.** A hand-drawn tone curve (made in GIMP). Instead of a gentle S-shape, it rises and falls several times. It was tuned by eye, not by any rule, until the result looked good.

![GIMP curves dialog with the preview](abertawe-adjust-curves.jpg)

**3. The result.** The smooth gradient breaks into green, magenta, red and yellow bands. The sky goes almost black.

![Result of the curve](abertawe-adj.jpg)

Refract replaces the curve in step 2. A small network learns the curve instead of a person drawing it.

## Why the bands appear

The curve is **non-monotonic**: brighter input does not always mean brighter output. Brightness goes up, back down, then up again.

- This is a form of **solarisation**. The tones fold back on themselves.
- Each fold sends a different brightness range to a different value, so one smooth gradient becomes several flat bands.
- Because the same curve acts on red, green and blue, each channel folds at the same input levels. Different colours land in different bands.
- A smooth, steadily rising curve (like a normal S-curve) gives no bands. The folding is the effect.

This is the thing a model has to learn, and the thing a "make it smooth" loss will try to remove.

## Where a network could do better

The GIMP curve acts on brightness only. Every pixel with the same brightness gets the same treatment, whatever its colour. A network sees `[R, G, B]` together, so it can do more.

- **Band by hue, not just brightness.** Two pixels with the same brightness but different colours (a blue sky and an orange glow) can land in different bands.
- **Use colour relationships.** Saturation, hue and brightness can all steer the result, which a single curve can't.
- **Learn a bold palette.** The loss can pull outputs toward chosen colours, instead of whatever the curve happens to give.

This is a hypothesis to test, not a result. Milestone 2 first reproduces the hand-made look as a sanity check. Milestone 3 lets the network go beyond it.

## The goal

Build a compact PyTorch proof of concept that:

1. Takes a single base photograph.
2. Uses a small neural network (an MLP, or a 1D/3D LUT predictor) to learn non-linear tone and colour mappings into abstract art.
3. Derives a deterministic musical control stream from the warped image.

## What it teaches

- Fast, differentiable tone and colour mappings (per-pixel MLPs and LUTs).
- Smoothness vs fit: how regularisation changes the result, and how it can fight the effect you want.
- Fast, deterministic inference.
- Loss design. This carries over to curve and surface interpolation, score calibration and low-latency ML in finance.

## Milestones

### 1. Base image and curve/LUT baseline
- Load one photo (`abertawe.jpg`) as a tensor in `[0, 1]`.
- Build a reference curve/LUT mapper (multi-point and wave curves) for banding and solarization.
- Save baseline renders. Check histograms.

### 2. Tone network: reproduce the hand-made look
- Small MLP: `[R, G, B]` to `[R', G', B']`, with Fourier features on the input so it can fit sharp folds.
- Train toward the GIMP result and confirm the network can reproduce it. Sanity check before going free-form.
- Save the weights.

### 3. Free-form training
- No GIMP target. Aim for the look, not a match.
- Styles are presets (palette + loss weights) on one training process. Build `neon` and `rothko` first, then `turner` and `newman`.
- For `rothko`: add a **field count** loss (few dominant, flat colour fields) and keep the banding loss weak, so we get blocks rather than stripes.
- Loss terms:
  - **Palette / distribution**: pull toward bold target colours.
  - **Banding / folding**: reward the output for folding back on itself and spreading across several bands. Without this, the other losses tend to produce a plain smooth curve.
  - **Smoothness**: avoid noisy jumps so the result stays painterly. It must be weak enough that it does not flatten the folds.
  - **Contrast / saturation**: optional extra punch.
- Log loss curves. Save snapshots across epochs and settings.

### 4. Visual-to-music bridge
- Input is the `rothko` render. `neon` is kept for comparison.
- Read signals from the abstract image: scanlines, luminance and hue rows, edge energy.
- Map them to pitch contour, note density and gates, and filter/timbre values.
- Export neutral files: warped PNG, JSON/CSV control streams, optional MIDI/WAV.

### 5. Evaluation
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
