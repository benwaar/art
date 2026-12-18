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

1. Run a batch of pixels through the network.
2. Score the result with the loss terms.
3. Adjust the weights. Repeat.

## How the small sections were used

The "small sections" are random batches of pixels, not image patches.

- The photo is flattened to a list of pixels. Position is thrown away.
- Each step picks 32,768 pixels at random (with replacement).
- The net maps those pixels. The loss compares them to the same pixels in the GIMP result.
- One step of Adam (the optimiser) nudges the weights. Learning rate 3e-3, cosine-decayed to zero.
- Repeat for 2,000 steps. Each step sees a fresh random batch.

Why batches:

- A full photo has millions of pixels. A batch is much cheaper per step.
- Random picks give a fair sample of all the colours, so each step is a noisy copy of the full loss.
- No crops needed: the net only sees colour, never position.

How the pairing works:

- Source and target are the same photo, before and after GIMP.
- Pixel `i` in the source pairs with pixel `i` in the target.
- Same index is used for both, so each input has its right answer.

The loss curve is logged every 100 steps. Final score vs GIMP: 0.0059.
Code: `train_reproduce` in `refract/tone_net.py`.

## Fourier features

- A plain MLP was too smooth (score 0.0398).
- The input is expanded with sin/cos at several frequencies, so the net can make sharp bends.
