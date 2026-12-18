---
marp: true
theme: cerberus
paginate: true
footer: refract
---

<!-- _class: title-slide -->
<!-- _paginate: false -->

![bg left:30% contain](logo.svg)

# Refract

**One photo, bent into colour-field art, then read as music.**

Research summary: the process, four styles, and a studio page.

---

## The aim

1. **Art first.** Turn a photo into colour-field art, in the spirit of **Rothko**: a few big, soft, glowing fields of colour.
2. **Then music.** Feed that art to the music projects.

Same process, different **styles** (a palette plus loss weights):

| Style | Look | Role |
|---|---|---|
| `neon` | Sharp bright bands | First experiment |
| `rothko` | Broad soft fields | **Feeds the music** |
| `turner` | Soft sunrise haze, no edges | Art |
| `newman` | Huge flat fields, one sharp line | Art |
| `duotone`, `haze`, `riso` | More ideas | Not built |

---

## What it is (the neon experiment)

Take one photograph. Bend its brightness and colour with a **tone curve**. The smooth sky breaks into flat bands. Later, those bands become music.

<div style="text-align:center">

![w:430](abertawe.jpg) ![w:430](abertawe-adj.jpg)

*Left: the photo. Right: the same photo after the curve.*

</div>

The curve **folds back on itself**: brighter input does not always mean brighter output. Each fold sends a range of tones to a different colour. That is what makes the bands.

---

## Phase 1: the curve, in code

The coloured picture was made by hand in GIMP (a free photo editor), by moving a curve until it looked striking. There was no formula.

| Phase 1 | In short |
|---|---|
| **Built** | Code that does what GIMP's Curves tool does |
| **Result** | Within **0.9%** of GIMP's picture (first try by eye: 4.7%) |
| **Learned** | The folds make the bands. A smooth curve gives none. |

*The percentage is the average colour difference per pixel.* Why it matters: a **baseline** to compare against, and a clear picture of the effect we want to learn.

---

## Phase 2: a network learns the look

A small neural network (a program that learns from examples) was shown the photo and GIMP's result. It learned the mapping from each pixel's colour to its new colour.

| Phase 2 | In short |
|---|---|
| **Built** | A network that sees Red, Green and Blue (RGB) together |
| **Result** | Within **0.6%** of GIMP's picture, closer than the code curve |
| **Learned** | A plain network was too smooth. Giving it sine-wave inputs let it make sharp folds. |

The curve only sees brightness. The network sees colour, so it could band by hue too.

**Next:** train it with no GIMP target, one preset per style.

---

## How the network was trained

<div style="text-align:center">

![w:900](training-batch.png)

*Dots: one random batch. Same spots in the photo (left) and GIMP's result (right).*

</div>

- Each step picks **32,768 random pixels**, not a crop. The network only sees colour, never position.
- It guesses the new colour for each, compares to GIMP's, and nudges its weights.
- **2,000 steps**, a fresh random batch each time.

More detail: [explainers/tone-network.md](../explainers/tone-network.md)

---

## Phase 3: no target, just a style

No GIMP picture to copy. A **style** is a palette plus loss weights. The loss says what "good" looks like.

- **Palette:** colours should land near the palette (with a margin, so near is free).
- **Usage:** every palette colour gets used. This stopped a collapse to black.
- **Calm neighbours:** pixels that look alike in the photo get alike output. This removed sand grain.
- **Blur first:** blur the photo before training, so fine detail never reaches the network. This was the key to colour-field.

A number can look fine while the picture is wrong. We judged every run **by eye**.

More detail: [explainers/loss-terms.md](../explainers/loss-terms.md)

---

## Same photo, four styles

<div style="text-align:center">

![w:380](neon.png) ![w:380](rothko.png)
![w:380](turner.png) ![w:380](newman.png)

*`neon`, `rothko`, `turner`, `newman`: one photo, one process, four presets.*

</div>

---

## Do the styles work on other photos?

<div style="text-align:center">

![w:1000](grid.png)

*Original, `neon`, `rothko`, `turner`, `newman`. Each style was trained on one photo (the sunrise), then applied to the others with no retraining.*

</div>

Same weights, new photos. The look carries over, but it varies with each photo's colours and light.

---

## The process, in one slide

1. **Photo** in.
2. **Style preset:** palette plus loss weights.
3. **Blur** the photo to remove fine detail.
4. **Train** a tiny network on random pixels, no target.
5. **Render** every pixel through it.
6. **Judge by eye.** Change one setting. Repeat.

Then a trained style is just a small file of weights, so it can run on any photo, even in a browser.

Details: [explainers/](../explainers/) and [LOG.md](../LOG.md)

---

## The studio page

Pick a sample photo or **upload your own**, choose a style, apply, save the PNG.

- The network runs in the browser. Your photo never leaves your machine.
- About 1.5 seconds per image.
- Live: <https://benwaar.github.io/art/refract/studio/studio.html>

---

## What is next

- **Art to music** happens in the music project, with the `rothko` render as input.
- Ideas not built: `duotone`, `haze`, `riso`, a field-count loss for fewer ripples.
- Credits: forest by W.carter (CC BY-SA 4.0); city by Base64 (CC BY-SA 3.0). Others are public domain.

---

## Beyond art: ideas for finance data

- **LUT:** rate tables, fee tiers, risk buckets. Easy to audit.
- **Network:** calibrate a raw score into a probability.
- **Loss terms:** balanced buckets, no cliff effects, similar trades treated alike.
- **Colour scales** for cash-flow and exposure heatmaps: the cheapest first try.
- **Care:** prefer an auditable LUT for anything regulated. Judge by eye.

Details: [finance-uses.md](finance-uses.md)
