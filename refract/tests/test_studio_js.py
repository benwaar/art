"""The JS network and blur in studio/ must match PyTorch."""
import json
import shutil
import subprocess
from pathlib import Path

import pytest
import torch

from refract.blur import blur
from refract.tone_net import load_tone_net

ROOT = Path(__file__).resolve().parent.parent
WEIGHTS = ROOT / "studio" / "weights" / "rothko-smooth.json"
PT = ROOT / "outputs" / "free" / "rothko-smooth-f6-s1000-init-b25.pt"

pytestmark = pytest.mark.skipif(
    shutil.which("node") is None or not PT.exists(), reason="needs node and trained weights"
)

POINTS = [[0.0, 0.0, 0.0], [1.0, 1.0, 1.0], [0.2, 0.5, 0.8], [0.9, 0.3, 0.1], [0.55, 0.45, 0.35]]


def run_js() -> dict:
    res = subprocess.run(
        ["node", str(ROOT / "tests" / "js_check.js"), str(WEIGHTS), json.dumps(POINTS)],
        capture_output=True, text=True, check=True,
    )
    return json.loads(res.stdout)


def test_js_net_matches_torch():
    net = load_tone_net(PT)
    want = net(torch.tensor(POINTS)).detach()
    got = torch.tensor(run_js()["out"])
    # JS caches on 8-bit keys, so inputs are only exact at k/255; these points are within 1/255.
    assert torch.allclose(got, want, atol=0.05)


def test_js_blur_matches_torch():
    data = run_js()
    h, w = 4, 5
    img = torch.tensor(data["img"]).reshape(h, w, 3).permute(2, 0, 1)
    want = blur(img, 1.5)
    got = torch.tensor(data["blurred"]).reshape(h, w, 3).permute(2, 0, 1)
    assert torch.allclose(got, want, atol=1e-4)
