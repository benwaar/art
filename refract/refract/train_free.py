"""Free-form training: no target image, just a style (palette + loss weights).

Phase 3 code. `tone_net.train_reproduce` (phase 2) is left untouched as reference.
"""
from dataclasses import dataclass, field

import torch

from refract.losses import total_loss
from refract.styles import Style
from refract.tone_net import ToneNet, image_to_pixels


@dataclass
class FreeLog:
    steps: list[int] = field(default_factory=list)
    totals: list[float] = field(default_factory=list)
    parts: list[dict[str, float]] = field(default_factory=list)


def train_free(
    net: ToneNet,
    src: torch.Tensor,
    style: Style,
    steps: int = 1500,
    batch: int = 16384,
    lr: float = 3e-3,
    seed: int = 0,
    log_every: int = 100,
) -> FreeLog:
    """Train `net` on random pixel batches of `src` to minimise the style loss."""
    torch.manual_seed(seed)
    gen = torch.Generator().manual_seed(seed)
    x = image_to_pixels(src)
    opt = torch.optim.Adam(net.parameters(), lr=lr)
    sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, steps)
    log = FreeLog()
    for step in range(1, steps + 1):
        idx = torch.randint(0, len(x), (batch,), generator=gen)
        loss, parts = total_loss(net, x[idx], style, x[(idx + 1).clamp(max=len(x) - 1)])
        opt.zero_grad()
        loss.backward()
        opt.step()
        sched.step()
        if step % log_every == 0 or step == 1:
            log.steps.append(step)
            log.totals.append(loss.item())
            log.parts.append(parts)
    return log
