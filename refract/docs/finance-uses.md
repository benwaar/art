# Using the Refract ideas on finance data

A sketch of where the technique could fit in finance work. Nothing here has been tested on financial data.

## LUT (lookup table)

- A LUT maps an input value to an output value. Finance already uses them: rate tables, fee tiers, tax bands, yield-curve points, score-to-grade tables.
- The auditable version is one you can print and read. A regulator or colleague can check every row.
- Banding is bucketing: split a value into ranges and give each range a label. Examples: risk buckets, ageing buckets, credit grades.

## Small network (the same net on every row)

- It maps one record's numbers to new numbers, with no context from neighbouring rows. That is a tabular feature transform, or a calibration step.
- Example: turn a raw model score into a calibrated probability. The classic tools are isotonic regression and Platt scaling. The network is a more flexible version.
- Sine-wave inputs (Fourier features) help the net fit sharp thresholds, such as cliff effects at a limit.

## Style as a set of loss terms

This is the most transferable idea. We had no target. We described the properties we wanted, and training found a mapping that has them.

| Refract loss term | Finance equivalent |
|---|---|
| Usage (all colours used) | Balanced buckets, like quantile bins |
| Smoothness | No cliff effects: similar inputs give similar outputs |
| Calm neighbours | Consistency: similar trades or clients get similar treatment |
| Palette match | Outputs must land on allowed values, such as rating grades |
| Banding (folds) | The opposite of what finance wants. Finance wants monotone: a higher input never gives a lower output. |

## Practical uses

- **Colour scales for dashboards.** Learn or tune the colour map for heatmaps of cash flows, exposures or breaks, so differences near the key thresholds are easy to see. Closest to what was built: it is literally a colour LUT.
- **Calibration and bucketing** of model scores, with the constraints above.
- **Client-side tools.** The studio page shows the pattern: train once, export a small JSON of weights, run it in the browser. The data stays on the user's machine, which matters for client data.

## Cautions

- A network is a black box. For anything regulated, prefer the LUT, or a monotone network constrained never to fold, because you can explain it.
- Judge by eye. A low loss can hide a wrong result, so always check the output against real examples and edge cases.
- Never put real client data or PII in a repo or a test file. Use fake data.

## Cheapest first try

Prototype the colour-scale idea on a sample of fake data.
