import torch

from refract.styles import NEON
from refract.tone_net import ToneNet
from refract.train_free import train_free


def _run(seed: int):
    torch.manual_seed(0)
    net = ToneNet(hidden=16, layers=2, fourier_bands=2)
    src = torch.rand(3, 16, 16)
    log = train_free(net, src, NEON, steps=60, batch=256, seed=seed, log_every=20)
    return net, log


def test_loss_goes_down():
    _, log = _run(0)
    assert log.totals[-1] < log.totals[0]


def test_deterministic():
    _, a = _run(0)
    _, b = _run(0)
    assert a.totals == b.totals
