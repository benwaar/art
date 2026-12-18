"""Loss terms for free-form training. Each returns a scalar tensor (lower is better).

Phase 3 code. Phase 2 (`tone_net.train_reproduce`) is left untouched as reference.
"""
import torch

from refract.styles import Style


def palette_loss(out: torch.Tensor, palette: torch.Tensor, margin: float = 0.0) -> torch.Tensor:
    """Mean squared distance from each output pixel to its nearest palette colour.

    out: (N, 3), palette: (K, 3). Distance inside `margin` is free, so pixels
    need not snap exactly onto a palette colour.
    """
    d = torch.cdist(out, palette).min(dim=1).values
    return (torch.relu(d - margin) ** 2).mean()


def usage_loss(out: torch.Tensor, palette: torch.Tensor, temp: float = 0.05) -> torch.Tensor:
    """Soft share of pixels per palette colour should be even (stops one colour taking over)."""
    d2 = torch.cdist(out, palette) ** 2
    share = torch.softmax(-d2 / temp, dim=1).mean(dim=0)  # (K,)
    target = torch.full_like(share, 1.0 / len(share))
    return ((share - target) ** 2).sum()


def spatial_loss(net, a: torch.Tensor, b: torch.Tensor, sigma: float = 0.05) -> torch.Tensor:
    """For image neighbours a, b with near-identical colour, outputs should be near-identical.

    This targets grain: tiny input noise flipped across a sharp fold.
    """
    w = torch.exp(-((a - b) ** 2).sum(dim=1) / sigma**2)
    return (w * ((net(a) - net(b)) ** 2).sum(dim=1)).mean()


def grey_ramp(n: int = 256) -> torch.Tensor:
    t = torch.linspace(0.0, 1.0, n)
    return torch.stack([t, t, t], dim=1)


def banding_loss(net, n: int = 256) -> torch.Tensor:
    """Negative total variation of the output along a grey ramp.

    A steadily rising curve has low variation. Folds raise it, so minimising
    this loss rewards folding. Normalised by ramp length.
    """
    out = net(grey_ramp(n))
    tv = (out[1:] - out[:-1]).abs().sum(dim=1).mean()
    return -tv


def smoothness_loss(net, x: torch.Tensor, eps: float = 0.01) -> torch.Tensor:
    """Penalise output jumps between nearby inputs."""
    noise = (torch.rand_like(x) - 0.5) * 2 * eps
    near = (x + noise).clamp(0.0, 1.0)
    return ((net(x) - net(near)) ** 2).mean()


def total_loss(
    net, x: torch.Tensor, style: Style, x_next: torch.Tensor | None = None
) -> tuple[torch.Tensor, dict[str, float]]:
    """x_next: the right-hand image neighbour of each pixel in x (for the spatial term)."""
    palette = torch.tensor(style.palette, dtype=x.dtype)
    out = net(x)
    parts = {
        "palette": palette_loss(out, palette, style.palette_margin),
        "banding": banding_loss(net),
        "smooth": smoothness_loss(net, x),
    }
    total = (
        style.w_palette * parts["palette"]
        + style.w_banding * parts["banding"]
        + style.w_smooth * parts["smooth"]
    )
    if style.w_usage > 0:
        parts["usage"] = usage_loss(out, palette)
        total = total + style.w_usage * parts["usage"]
    if style.w_spatial > 0 and x_next is not None:
        parts["spatial"] = spatial_loss(net, x, x_next)
        total = total + style.w_spatial * parts["spatial"]
    return total, {k: v.item() for k, v in parts.items()}
