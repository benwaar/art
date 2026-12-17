import pytest
import torch

from refract.curve_lut import (
    GIMP_ABERTAWE_POINTS,
    apply_lut,
    build_lut,
    identity_lut,
    wave_lut,
)


def test_identity_lut_returns_same_image():
    img = torch.rand(3, 10, 12)
    assert torch.allclose(apply_lut(img, identity_lut()), img, atol=1e-6)


def test_straight_line_points_give_identity():
    lut = build_lut([(0.0, 0.0), (0.5, 0.5), (1.0, 1.0)])
    assert torch.allclose(lut, identity_lut(), atol=1e-5)


def test_curve_passes_through_control_points():
    pts = [(0.0, 0.0), (0.3, 0.8), (0.7, 0.2), (1.0, 1.0)]
    lut = build_lut(pts, size=1001)
    for x, y in pts:
        assert lut[round(x * 1000)].item() == pytest.approx(y, abs=1e-3)


def test_lut_stays_in_unit_range():
    lut = build_lut(GIMP_ABERTAWE_POINTS)
    assert lut.min() >= 0.0 and lut.max() <= 1.0
    assert len(lut) == 256


def test_unsorted_points_are_sorted():
    a = build_lut([(1.0, 1.0), (0.0, 0.0), (0.5, 0.2)])
    b = build_lut([(0.0, 0.0), (0.5, 0.2), (1.0, 1.0)])
    assert torch.equal(a, b)


def test_bad_points_raise():
    with pytest.raises(ValueError):
        build_lut([(0.0, 0.0)])
    with pytest.raises(ValueError):
        build_lut([(0.0, 0.0), (0.0, 1.0), (1.0, 1.0)])


def test_wave_lut_matches_formula():
    lut = wave_lut(cycles=2.0, size=5)
    # x = 0, .25, .5, .75, 1 -> (sin(x*2pi)+1)/2
    expected = torch.tensor([0.5, 1.0, 0.5, 0.0, 0.5])
    assert torch.allclose(lut, expected, atol=1e-6)


def test_apply_lut_per_channel_and_shape():
    img = torch.rand(3, 4, 5)
    out = apply_lut(img, 1.0 - identity_lut())
    assert out.shape == img.shape
    assert torch.allclose(out, 1.0 - img, atol=1e-6)


def test_apply_lut_clamps_input():
    out = apply_lut(torch.tensor([-1.0, 2.0]), identity_lut())
    assert out.tolist() == [0.0, 1.0]
