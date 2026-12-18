import torch

from refract.losses import (
    banding_loss,
    palette_loss,
    smoothness_loss,
    spatial_loss,
    total_loss,
    usage_loss,
)
from refract.styles import NEON, get_style, hex_to_rgb
from refract.tone_net import ToneNet


class Identity(torch.nn.Module):
    def forward(self, x):
        return x


class Zigzag(torch.nn.Module):
    """Folds the ramp back and forth several times."""

    def forward(self, x):
        v = (torch.sin(x[:, :1] * 6 * torch.pi) + 1) / 2
        return v.repeat(1, 3)


def test_palette_zero_when_on_palette():
    pal = torch.tensor([[1.0, 0.0, 0.0], [0.0, 1.0, 0.0]])
    out = torch.tensor([[1.0, 0.0, 0.0], [0.0, 1.0, 0.0]])
    assert palette_loss(out, pal).item() == 0.0


def test_palette_grows_with_distance():
    pal = torch.tensor([[0.0, 0.0, 0.0]])
    near = palette_loss(torch.full((4, 3), 0.1), pal)
    far = palette_loss(torch.full((4, 3), 0.9), pal)
    assert far > near


def test_monotonic_curve_scores_worse_on_banding():
    assert banding_loss(Identity()) > banding_loss(Zigzag())


def test_smoothness_zero_for_constant_net():
    class Const(torch.nn.Module):
        def forward(self, x):
            return torch.full_like(x, 0.5)

    assert smoothness_loss(Const(), torch.rand(20, 3)).item() == 0.0


def test_total_loss_is_finite_and_has_parts():
    torch.manual_seed(0)
    net = ToneNet(hidden=8, layers=2)
    total, parts = total_loss(net, torch.rand(64, 3), NEON)
    assert torch.isfinite(total)
    assert set(parts) == {"palette", "banding", "smooth"}


def test_style_lookup():
    assert get_style("neon") is NEON
    assert hex_to_rgb("#ff0000") == (1.0, 0.0, 0.0)
    try:
        get_style("nope")
    except KeyError:
        pass
    else:
        raise AssertionError("expected KeyError")


def test_palette_margin_makes_near_pixels_free():
    pal = torch.tensor([[0.0, 0.0, 0.0]])
    out = torch.full((4, 3), 0.05)
    assert palette_loss(out, pal, margin=0.2).item() == 0.0
    assert palette_loss(out, pal, margin=0.0).item() > 0.0


def test_usage_loss_prefers_even_use():
    pal = torch.tensor([[0.0, 0.0, 0.0], [1.0, 1.0, 1.0]])
    even = torch.tensor([[0.0, 0.0, 0.0], [1.0, 1.0, 1.0]]).repeat(5, 1)
    one = torch.zeros(10, 3)
    assert usage_loss(even, pal) < usage_loss(one, pal)


def test_spatial_penalises_flips_between_similar_inputs():
    class Step(torch.nn.Module):
        def forward(self, x):
            return (x > 0.5).float()

    a = torch.full((4, 3), 0.499)
    b = torch.full((4, 3), 0.501)
    far = torch.full((4, 3), 0.9)
    assert spatial_loss(Step(), a, b) > spatial_loss(Step(), a, far)
