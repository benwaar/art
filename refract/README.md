# PoC Plan: REFRACT — Learned Tone & Color Mappings for Art-to-Music

**REFRACT** (light bending through a medium into something split and musical)

Inspired by cross-sensory links between sound, color, and imagery—taking a single photograph that evokes music and externalizing its shifted tonal bands as both abstract visual art and musical structure.

Compact non-linear mappings (LUTs and small regularized MLPs) teach fast inference, interpolation/grid trade-offs, and smoothness vs. fit regularization—skills directly transferable to curve/surface interpolation, score calibration, and low-latency ML in finance.

## Goal
Build a compact PyTorch proof-of-concept that takes a single base photograph, uses a small neural network (MLP or 1D/3D LUT predictor) to learn non-linear tone and color mappings into abstract visual art, and derives a deterministic musical control stream from the warped image.

## Scope & Learning Focus
- **Inspiration & translation layer:** Treating curve/color warping as a cross-sensory lens—turning distinct tonal bands and visual structure from a single photo into sound rather than treating visuals as mere decoration.
- **Core gap:** Lightweight, fast, differentiable tone/color mappings (per-pixel/per-channel MLPs and LUTs with smoothness/regularization losses).
- **Transferable skill:** Smoothness/regularization trade-offs, fast deterministic inference, and loss design (analogous to feature/score calibration and low-latency ML in finance).
- **Bridge:** Visual structure and color trajectories from one base image driving audio/MIDI/synth parameters (reversing/complementing `prism` and feeding into `beepers`/`chant`/`drift`).

## Milestones

### 1. Base Image & Curve/LUT Baseline
- Load a single base photo (e.g., `abertawe.jpg`) into a normalized tensor (`[0, 1]`).
- Implement a reference `CurveLUT` / non-linear channel mapper (multi-point/wave curves) to establish a baseline for abstract banding and solarization.
- Save baseline abstract renders and inspect histograms/channel distributions.

### 2. Tone & Color Network (PyTorch)
- Implement a small MLP (e.g., mapping `[R, G, B]` or `[R, G, B, luma]` to `[R', G', B']` or LUT control points) with fast CPU/GPU training.
- Add tunable loss terms:
  - **Palette / target distribution loss** (e.g., histogram/moment matching toward bold or psychedelic target colors).
  - **Smoothness / regularization loss** (penalizing sharp/noisy jumps so outputs stay painterly rather than static).
  - **Contrast / saturation term** (optional weight to control abstract punch).
- Log loss curves and save snapshots across epochs/hyperparameters.

### 3. Visual-to-Music Feature & Audio Bridge
- Extract deterministic signals from the generated abstract image (e.g., horizontal/vertical scanlines, luminance/hue rows, edge/contrast energy).
- Map extracted feature sequences to musical parameters (pitch contour, note density/gates, filter/timbre values).
- Export neutral handoff artifacts (warped `PNG`, `JSON`/`CSV` control streams, and optional `MIDI` / `WAV` renders) that decouple the standalone art project from downstream audio repos.

### 4. Evaluation & Next Step
- Compare several loss weights/architectures side-by-side (visual abstraction vs. musical phrasing).
- Document findings in a short explainer note and decide on downstream integration and expansion paths.

## Deliverables
- `tone_net.py`: Dataset/image loader, small MLP/LUT model, composite loss, and training loop.
- `image_to_music.py`: Feature extractor and neutral control/MIDI/audio exporter from the warped image.
- Sample outputs (abstract images + exported control streams/MIDI/audio) and a brief experiment log.

## Next Steps
- **Baked 3D LUT export (`.cube`):** Distill the trained PyTorch tone MLP into a standard `.cube` 3D LUT file so the learned color mapping can be loaded directly into video editors, shaders, or live visual tools without running Python at runtime.
- **Shader / LUT-Driven Audiovisual Loops:** In creative coding communities (TouchDesigner, GLSL shaders, Hydra, p5.js), a popular pattern is using a color lookup / palette-cycling curve where shifting the curve phase animates bands across a still photo while simultaneously modulating synth oscillators or filter cutoffs—turning one static photograph into an evolving audiovisual instrument.
- **Primary downstream target — `prism`:** Feed the exported visual features and musical control parameters into `prism` as a visual-to-audio / cross-modal complement to its melody-to-visual and shared latent space work.
- **Fast sound feedback — `beepers`:** Route exported pitch contours, gates, or step sequences into a 1-bit beeper/chiptune synth for immediate lo-fi audio rendering.
- **Generative follow-ons — `chant` & `drift`:** Use the exported control/feature formats as conditioning or structural guidance for sequence/text-to-chiptune (`chant`) or spectrogram diffusion (`drift`) experiments.