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

Where we are after two phases.

---

## The aim

1. **Art first.** Turn a photo into colour-field art, in the spirit of **Rothko**: a few big, soft, glowing fields of colour.
2. **Then music.** Feed that art to the music projects.

Same process, different **styles** (a palette plus loss weights):

| Style | Look | Role |
|---|---|---|
| `neon` | Sharp bright bands | First experiment |
| `rothko` | Broad soft fields | **Feeds the music** |
| `turner` | Soft sunrise haze, no edges | Next to try |
| `newman` | Huge flat fields, one sharp line | Next to try |
| `duotone`, `haze` | More ideas | Art |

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

**Next:** train it with no GIMP target, one preset per style. Then read the `rothko` render as music.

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

