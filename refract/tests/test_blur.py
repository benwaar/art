import torch

from refract.blur import blur


def test_sigma_zero_is_identity():
    img = torch.rand(3, 8, 8)
    assert torch.equal(blur(img, 0), img)


def test_shape_and_range_kept():
    out = blur(torch.rand(3, 20, 30), 2.0)
    assert out.shape == (3, 20, 30)
    assert out.min() >= 0.0 and out.max() <= 1.0


def test_blur_reduces_detail():
    torch.manual_seed(0)
    img = torch.rand(3, 32, 32)
    assert blur(img, 2.0).std() < img.std()


def test_flat_image_unchanged():
    img = torch.full((3, 16, 16), 0.4)
    assert torch.allclose(blur(img, 3.0), img, atol=1e-5)
