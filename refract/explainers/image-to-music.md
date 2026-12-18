# Image to music

Read the warped image like a score. The same image always gives the same music.

The input is the `rothko` render. Broad soft fields change slowly, so the music is calm and readable. A `neon` render gives a busier stream, useful as a contrast.

## Steps

1. Take a line through the image: a row, a column or a path.
2. Read a value at each step: luminance, hue, edge strength.
3. Map each value to a musical parameter.

## Example mappings

| Image value | Music parameter |
|-------------|-----------------|
| Luminance | Pitch |
| Edge / contrast energy | Note density or gate |
| Hue | Timbre or filter |

## Output

- A control stream saved as JSON or CSV.
- Optional MIDI or WAV.
- Plain files, so other projects (`prism`, `beepers`, `chant`, `drift`) can use them.

## Deterministic

- No randomness and no model in this step.
- Any change in the music comes from a change in the image.
