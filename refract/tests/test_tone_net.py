import torch

from refract.tone_net import (
    ToneNet,
    image_to_pixels,
    pixels_to_image,
    render,
    train_reproduce,
)


def test_output_shape_and_range():
    net = ToneNet(hidden=8, layers=2)
    out = net(torch.rand(50, 3))
    assert out.shape == (50, 3)
    assert out.min() >= 0.0 and out.max() <= 1.0


def test_fourier_features_change_input_width():
    net = ToneNet(hidden=8, layers=1, fourier_bands=3)
    assert net.encode(torch.rand(5, 3)).shape == (5, 3 + 3 * 2 * 3)
    assert net(torch.rand(5, 3)).shape == (5, 3)


def test_pixel_roundtrip():
    img = torch.rand(3, 4, 7)
    assert torch.equal(pixels_to_image(image_to_pixels(img), 4, 7), img)


def test_render_returns_image_shape():
    net = ToneNet(hidden=8, layers=1)
    img = torch.rand(3, 6, 5)
    assert render(net, img, chunk=7).shape == (3, 6, 5)


def test_training_lowers_the_loss():
    torch.manual_seed(0)
    src = torch.rand(3, 16, 16)
    target = 1.0 - src  # simple inversion
    net = ToneNet(hidden=16, layers=2)
    log = train_reproduce(net, src, target, steps=200, batch=256, log_every=50)
    assert log.losses[-1] < log.losses[0]


def test_training_is_deterministic():
    src = torch.rand(3, 8, 8)
    target = src**2

    def run():
        torch.manual_seed(1)
        net = ToneNet(hidden=8, layers=1)
        return train_reproduce(net, src, target, steps=20, batch=32, log_every=10).losses

    assert run() == run()


def test_save_and_load_gives_same_output(tmp_path):
    from refract.tone_net import load_tone_net, save_tone_net

    torch.manual_seed(2)
    net = ToneNet(hidden=8, layers=2, fourier_bands=3)
    path = tmp_path / "sub" / "net.pt"
    save_tone_net(net, path)
    loaded = load_tone_net(path)
    x = torch.rand(20, 3)
    assert (loaded.hidden, loaded.layers, loaded.fourier_bands) == (8, 2, 3)
    assert torch.equal(net(x), loaded(x))
