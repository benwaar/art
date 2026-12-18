# Explainers

Short concept notes for each step of refract. Plain language, no code needed.

1. [Tone curves and LUTs](tone-curves-and-luts.md) – the baseline: remap brightness with a curve or lookup table
2. [Tone network](tone-network.md) – replace the hand-made curve with a small MLP that learns it
3. [Loss terms](loss-terms.md) – palette, smoothness, contrast and field count: how we steer the network, and how styles (`neon`, `rothko`) are presets of these
4. [Image to music](image-to-music.md) – read the warped image as a control stream for sound
