# Natural Noise

p5.js sketches that turn a photo into bands of flat colour.

## The idea

Start with something organic and chaotic – a field of grass. Run it through a digital process meant to filter out noise. Then push that process until the subject almost disappears.

What's left is the artifact of the filtering: clumps, islands and voids. We're no longer looking at the grass, but at how the system *thinks* about the grass – what it decided matters and what it discarded.

- Nature already *is* noise.
- "Cleaning it up" with software doesn't reveal truth. It reveals the biases of the filter.

## Inspiration

- Artists who treat compression, blur and error (JPEG artifacts, motion blur, glitches) as the subject, not a mistake.
- Generative, code-based art that simulates natural processes (growth, erosion, diffusion).
- Topographic maps and CT scans – the result reads like a relief map of the photo.

Sits between landscape, abstraction and data art.

## How it works

1. Convert each pixel of the photo to greyscale.
2. Optionally reshape the brightness with a transfer function.
3. Split brightness into N bands.
4. Paint each band with a colour from a fixed palette.

The result is a topographic-style map of the photo.

## Run

Open the HTML files in a browser. p5.js loads from a CDN.

- `code/studio.html` – interactive studio (`sketch-studio.js`)
- `code/sketch.html` – main sketch (`sketch.js`)

## Studio controls

- **Image** – foliage or dried grass
- **Transfer function** – `gentle-s`, `linear`, `wave`, `posterize`, `contrast`, `invert-s`, `sigmoid`
- **Bands** – number of colour bands (2–24)
- **Steepness** – curve strength for the S-curve functions
- **Wave cycles** – used by `wave`
- **Gamma** – used by `contrast`
- **Save PNG** – export the result

## Early steps

Small sketches that build up the idea using Perlin noise instead of a photo:

- `1draw-noise.js` – draw raw noise
- `2zoom-in-noise.js` – scale the noise
- `3noise-banded-together.js` – split noise into colour bands

## Other files

- `sketch1.js`, `sketch2.js`, `sketch-nn1.js` to `sketch-nn4.js` – earlier iterations
- `img1.png`, `img2.png` – source photos
