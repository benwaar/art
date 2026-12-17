import torch

from refract.image_io import load_image, save_image


def test_roundtrip_is_lossless_for_png(tmp_path):
    img = torch.rand(3, 8, 6)
    path = tmp_path / "a.png"
    save_image(img, path)
    back = load_image(path)
    assert back.shape == (3, 8, 6)
    assert back.dtype == torch.float32
    assert torch.allclose(back, img, atol=1 / 255)


def test_load_range_is_unit(tmp_path):
    path = tmp_path / "b.png"
    save_image(torch.tensor([0.0, 1.0]).view(1, 1, 2).expand(3, 1, 2), path)
    img = load_image(path)
    assert img.min().item() == 0.0 and img.max().item() == 1.0


def test_save_clamps_out_of_range(tmp_path):
    path = tmp_path / "c.png"
    save_image(torch.full((3, 2, 2), 2.0), path)
    assert load_image(path).min().item() == 1.0


def test_save_creates_parent_dirs(tmp_path):
    path = tmp_path / "x" / "y" / "d.png"
    save_image(torch.zeros(3, 2, 2), path)
    assert path.exists()
