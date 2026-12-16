# Tone network

A small neural network that learns the colour mapping instead of us drawing it.

## The idea

- Input: one pixel, `[R, G, B]` (optionally plus luma).
- Output: the new pixel, `[R', G', B']`.
- The same tiny network runs on every pixel. It has no idea where the pixel sits in the image.

## Why an MLP

- An MLP (multi-layer perceptron) is a few linear layers with non-linear activations between them.
- Non-linear is the point: it can make bends, bands and flips that a straight line cannot.
- Small means fast. It trains in seconds on a CPU.

## LUT or MLP

- LUT: exact and fast, but every entry is separate.
- MLP: smooth by nature and compact. It can also be baked into a LUT afterwards.

## Training loop

1. Run all pixels through the network.
2. Score the result with the loss terms.
3. Adjust the weights. Repeat.
