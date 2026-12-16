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

## Trade-off

- Fit vs smoothness is the main dial.
- Change one weight at a time and compare the results side by side.
