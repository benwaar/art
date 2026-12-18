# Tone curves and LUTs

A tone curve remaps pixel values. Input brightness goes in, new brightness comes out.

## Curve

- A straight line changes nothing.
- An S-shape adds contrast.
- A wave makes bright and dark swap back and forth. This gives banding and solarization.

## LUT (lookup table)

- A LUT is the curve stored as a list of numbers.
- 1D LUT: one list per channel (R, G, B). 256 entries covers 8-bit.
- 3D LUT: maps a whole colour (R, G, B) to a new colour. This is what `.cube` files hold.
- Applying it is just a table lookup, so it is very fast.

## Why start here

- It is the baseline the network has to beat.
- It shows what "abstract banding" looks like before any learning.
