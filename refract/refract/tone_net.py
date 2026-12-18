"""Tone network: a small MLP mapping [R, G, B] -> [R', G', B'] per pixel.

Inputs and outputs are in [0, 1]. Optional Fourier features let the network
fit sharp folds (a plain MLP is biased towards smooth curves).
"""
import math
from dataclasses import dataclass
from pathlib import Path

import torch
from torch import nn


class ToneNet(nn.Module):
    def __init__(self, hidden: int = 64, layers: int = 3, fourier_bands: int = 0):
        super().__init__()
        self.hidden = hidden
        self.layers = layers
        self.fourier_bands = fourier_bands
        in_dim = 3 + 3 * 2 * fourier_bands
        dims = [in_dim] + [hidden] * layers
        blocks: list[nn.Module] = []
        for a, b in zip(dims[:-1], dims[1:]):
            blocks += [nn.Linear(a, b), nn.SiLU()]
        blocks += [nn.Linear(hidden, 3), nn.Sigmoid()]
        self.mlp = nn.Sequential(*blocks)

    def encode(self, rgb: torch.Tensor) -> torch.Tensor:
        """(N, 3) in [0, 1] -> (N, 3 + 6 * fourier_bands)."""
        if self.fourier_bands == 0:
            return rgb
        freqs = 2.0 ** torch.arange(self.fourier_bands, device=rgb.device)
        ang = rgb.unsqueeze(-1) * freqs * math.pi  # (N, 3, B)
        feats = torch.cat([torch.sin(ang), torch.cos(ang)], dim=-1).flatten(1)
        return torch.cat([rgb, feats], dim=-1)

    def forward(self, rgb: torch.Tensor) -> torch.Tensor:
        return self.mlp(self.encode(rgb))


def save_tone_net(net: ToneNet, path: str | Path) -> None:
    """Save weights plus the settings needed to rebuild the net."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    config = {"hidden": net.hidden, "layers": net.layers, "fourier_bands": net.fourier_bands}
    torch.save({"config": config, "state_dict": net.state_dict()}, path)


def load_tone_net(path: str | Path) -> ToneNet:
    """Rebuild a ToneNet from a file written by save_tone_net."""
    data = torch.load(path, map_location="cpu", weights_only=True)
    net = ToneNet(**data["config"])
    net.load_state_dict(data["state_dict"])
    net.eval()
    return net


def image_to_pixels(img: torch.Tensor) -> torch.Tensor:
    """(3, H, W) -> (H*W, 3)."""
    return img.flatten(1).t().contiguous()


def pixels_to_image(pix: torch.Tensor, height: int, width: int) -> torch.Tensor:
    """(H*W, 3) -> (3, H, W)."""
    return pix.t().reshape(3, height, width)


@torch.no_grad()
def render(net: ToneNet, img: torch.Tensor, chunk: int = 262144) -> torch.Tensor:
    """Run the whole image through the net. Returns (3, H, W) in [0, 1]."""
    _, h, w = img.shape
    pix = image_to_pixels(img)
    out = torch.cat([net(pix[i : i + chunk]) for i in range(0, len(pix), chunk)])
    return pixels_to_image(out, h, w)


@dataclass
class TrainLog:
    steps: list[int]
    losses: list[float]


def train_reproduce(
    net: ToneNet,
    src: torch.Tensor,
    target: torch.Tensor,
    steps: int = 2000,
    batch: int = 32768,
    lr: float = 3e-3,
    seed: int = 0,
    log_every: int = 100,
) -> TrainLog:
    """Sanity check: learn src -> target (e.g. photo -> GIMP result) with MSE."""
    gen = torch.Generator().manual_seed(seed)
    x = image_to_pixels(src)
    y = image_to_pixels(target)
    opt = torch.optim.Adam(net.parameters(), lr=lr)
    sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, steps)
    log = TrainLog([], [])
    for step in range(1, steps + 1):
        idx = torch.randint(0, len(x), (batch,), generator=gen)
        loss = torch.mean((net(x[idx]) - y[idx]) ** 2)
        opt.zero_grad()
        loss.backward()
        opt.step()
        sched.step()
        if step % log_every == 0 or step == 1:
            log.steps.append(step)
            log.losses.append(loss.item())
    return log
