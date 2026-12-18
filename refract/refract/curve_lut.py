"""1D look-up tables (LUTs) built from curve control points.

A LUT maps input level -> output level, both in [0, 1].
Applied per channel it works like a Curves tool in GIMP.
"""
import math

import numpy as np
import torch

LUT_SIZE = 256

# Control points (input, output) for the abertawe curve.
# Started from docs/abertawe-adjust-curves.jpg (GIMP Curves, Value channel),
# then tuned against docs/abertawe-adj.jpg: more points, y values hill-climbed
# to minimise mean abs diff (0.047 by eye -> 0.009). Not GIMP's exact points.
GIMP_ABERTAWE_POINTS: list[tuple[float, float]] = [
    (0.00, 0.000),
    (0.15, 0.004),
    (0.25, 0.077),
    (0.35, 0.106),
    (0.45, 0.070),
    (0.52, 0.053),
    (0.60, 0.141),
    (0.665, 0.522),
    (0.75, 0.330),
    (0.83, 0.104),
    (0.90, 0.425),
    (0.95, 0.875),
    (1.00, 0.945),
]


def _natural_spline_second_derivs(xs: np.ndarray, ys: np.ndarray) -> np.ndarray:
    """Second derivatives of a natural cubic spline (zero at both ends)."""
    n = len(xs)
    h = np.diff(xs)
    a = np.zeros((n, n))
    rhs = np.zeros(n)
    a[0, 0] = a[-1, -1] = 1.0
    for i in range(1, n - 1):
        a[i, i - 1] = h[i - 1]
        a[i, i] = 2.0 * (h[i - 1] + h[i])
        a[i, i + 1] = h[i]
        rhs[i] = 6.0 * ((ys[i + 1] - ys[i]) / h[i] - (ys[i] - ys[i - 1]) / h[i - 1])
    return np.linalg.solve(a, rhs)


def build_lut(
    points: list[tuple[float, float]], size: int = LUT_SIZE
) -> torch.Tensor:
    """Smooth (natural cubic spline) LUT through the control points.

    Points need strictly increasing x. Output is clamped to [0, 1].
    """
    pts = sorted(points)
    xs = np.array([p[0] for p in pts], dtype=np.float64)
    ys = np.array([p[1] for p in pts], dtype=np.float64)
    if len(xs) < 2 or np.any(np.diff(xs) <= 0):
        raise ValueError("need at least 2 points with strictly increasing x")

    m = _natural_spline_second_derivs(xs, ys)
    t = np.linspace(0.0, 1.0, size)
    idx = np.clip(np.searchsorted(xs, t, side="right") - 1, 0, len(xs) - 2)
    x0, x1 = xs[idx], xs[idx + 1]
    h = x1 - x0
    a = (x1 - t) / h
    b = (t - x0) / h
    y = (
        a * ys[idx]
        + b * ys[idx + 1]
        + ((a**3 - a) * m[idx] + (b**3 - b) * m[idx + 1]) * h**2 / 6.0
    )
    return torch.from_numpy(np.clip(y, 0.0, 1.0)).float()


def identity_lut(size: int = LUT_SIZE) -> torch.Tensor:
    return torch.linspace(0.0, 1.0, size)


def wave_lut(cycles: float = 2.0, size: int = LUT_SIZE) -> torch.Tensor:
    """Sine-wave LUT: (sin(x * pi * cycles) + 1) / 2, same as the p5 studio."""
    x = torch.linspace(0.0, 1.0, size)
    return (torch.sin(x * math.pi * cycles) + 1.0) / 2.0


def apply_lut(img: torch.Tensor, lut: torch.Tensor) -> torch.Tensor:
    """Apply a LUT to every channel of img (any shape, values in [0, 1]).

    Uses linear interpolation between LUT entries.
    """
    pos = img.clamp(0.0, 1.0) * (len(lut) - 1)
    lo = pos.floor().long().clamp(max=len(lut) - 2)
    frac = pos - lo
    return lut[lo] * (1.0 - frac) + lut[lo + 1] * frac
