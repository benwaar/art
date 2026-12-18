"""Style presets: a target palette plus loss weights.

One training process, many looks. A style only changes these numbers.
Colours are RGB in [0, 1].
"""
from dataclasses import dataclass, replace


def hex_to_rgb(code: str) -> tuple[float, float, float]:
    code = code.lstrip("#")
    return tuple(int(code[i : i + 2], 16) / 255 for i in (0, 2, 4))  # type: ignore[return-value]


@dataclass(frozen=True)
class Style:
    name: str
    palette: tuple[tuple[float, float, float], ...]
    w_palette: float
    w_banding: float
    w_smooth: float
    palette_margin: float = 0.0  # distance inside which a pixel is "close enough"
    w_usage: float = 0.0  # keep palette colours evenly used
    w_spatial: float = 0.0  # calm output flips between near-identical neighbours


NEON = Style(
    name="neon",
    palette=tuple(
        hex_to_rgb(c)
        for c in ("#000010", "#00c050", "#ff1493", "#ff2000", "#ffe000", "#0020ff")
    ),
    w_palette=1.0,
    w_banding=0.5,
    w_smooth=0.01,
)

# Experiments on one change at a time (see LOG.md). `neon` stays the original reference.
NEON_SOFT = replace(NEON, name="neon-soft", palette_margin=0.15, w_usage=2.0)
NEON_CALM = replace(NEON_SOFT, name="neon-calm", w_spatial=5.0)

# Rothko: few muted, glowing colours, soft edges. Banding kept weak so we get fields, not stripes.
ROTHKO = Style(
    name="rothko",
    palette=tuple(hex_to_rgb(c) for c in ("#2a0f1c", "#8c2a22", "#d9531e", "#e8a33d")),
    w_palette=1.0,
    w_banding=0.05,
    w_smooth=0.05,
    palette_margin=0.2,
    w_usage=2.0,
    w_spatial=5.0,
)

# Step: tighter margin so fields go flat (the first rothko kept too much photo detail).
ROTHKO_FLAT = replace(ROTHKO, name="rothko-flat", palette_margin=0.05)

# Step: no banding reward at all (blurred input still rippled where the net folds gradients).
ROTHKO_SMOOTH = replace(ROTHKO_FLAT, name="rothko-smooth", w_banding=0.0, w_smooth=0.5)

# Turner: sunrise haze. Pale gold, cream, peach and misty blue. No dark colours, no edges.
TURNER = replace(
    ROTHKO_SMOOTH,
    name="turner",
    palette=tuple(
        hex_to_rgb(c) for c in ("#f4e3c1", "#f0c987", "#e8a88a", "#b9c4d0", "#8a9ab0")
    ),
    palette_margin=0.08,
)

# Newman: two huge flat fields, one sharp split. Few colours, flat inside, edge only at the split.
NEWMAN = replace(
    ROTHKO_SMOOTH,
    name="newman",
    palette=tuple(hex_to_rgb(c) for c in ("#b3261e", "#14204a", "#efe6d2")),
    palette_margin=0.05,
    w_smooth=0.05,
)

STYLES: dict[str, Style] = {
    s.name: s
    for s in (NEON, NEON_SOFT, NEON_CALM, ROTHKO, ROTHKO_FLAT, ROTHKO_SMOOTH, TURNER, NEWMAN)
}


def get_style(name: str) -> Style:
    if name not in STYLES:
        raise KeyError(f"unknown style {name!r}, choose from {sorted(STYLES)}")
    return STYLES[name]
