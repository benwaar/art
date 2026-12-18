# Loss terms

The loss is a score for how good the output looks. Training pushes the score down.
We add several terms and weight each one.

## Palette / distribution

- Compare the output colour histogram to a target.
- Pulls the image toward bold or psychedelic colours.

## Smoothness

- Penalise big jumps between nearby inputs.
- Too low: noisy, static-like output.
- Too high: washed-out, nearly the original.

## Contrast / saturation

- Optional extra push for punch.

## Palette margin and usage

- Margin: a pixel close enough to a palette colour costs nothing. Stops flat blobs from snapping.
- Usage: keeps the palette colours evenly used, so one colour cannot take over.

## Calm neighbours (spatial)

- If two neighbouring pixels have almost the same colour, their outputs should match.
- Removes grain: sharp folds can flip tiny noise into different colours.
- This made the biggest visible difference for `neon`.

## Field count (for `rothko`)

- Reward a few big, flat colour fields instead of many stripes.
- Works against the banding term, so keep banding weak for this style.

## Styles are presets

- A style is a target palette plus a set of loss weights. The training code is the same.
- `neon`: strong banding, bold palette. Sharp stripes.
- `rothko`: few fields, soft edges, muted glowing palette. Feeds the music.
- `turner`: soft haze, almost no edges. Strong smoothness, no banding.
- `newman`: one or two huge flat fields and one sharp line. Field count very low, edges allowed only at the split.
- Ideas: `duotone` (two inks), `haze` (pastel, low contrast).

## Trade-off

- Fit vs smoothness is the main dial.
- Change one weight at a time and compare the results side by side.
