"""Export trained style nets to JSON and copy sample photos for the studio page.

Run from refract/:  .venv/bin/python scripts/export_studio.py
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from PIL import Image

from refract.tone_net import load_tone_net

ROOT = Path(__file__).resolve().parent.parent
FREE = ROOT / "outputs" / "free"
STUDIO = ROOT / "studio"

# style -> (weights file, blur sigma in pixels at the 1778 px wide training photo)
STYLES = {
    "neon-calm": ("neon-calm-f6-s1000-init", 0),
    "rothko-smooth": ("rothko-smooth-f6-s1000-init-b25", 25),
    "turner": ("turner-f6-s1000-init-b40", 40),
    "newman": ("newman-f6-s1000-init-b25", 25),
}
SAMPLES = ["monet", "earthrise", "wave", "bluemarble", "forest", "city"]


def export_net(stem: str, blur: float) -> dict:
    net = load_tone_net(FREE / f"{stem}.pt")
    linears = [m for m in net.mlp if hasattr(m, "weight")]
    return {
        "fourier_bands": net.fourier_bands,
        "blur": blur,
        "train_width": 1778,
        "layers": [
            {"w": m.weight.detach().tolist(), "b": m.bias.detach().tolist()} for m in linears
        ],
    }


def main() -> None:
    (STUDIO / "weights").mkdir(parents=True, exist_ok=True)
    (STUDIO / "samples").mkdir(parents=True, exist_ok=True)
    for name, (stem, blur) in STYLES.items():
        data = export_net(stem, blur)
        (STUDIO / "weights" / f"{name}.json").write_text(json.dumps(data, separators=(",", ":")))
        print("wrote", name)
    for s in SAMPLES + ["abertawe"]:
        src = ROOT / "data" / ("test" if s != "abertawe" else "") / f"{s}.jpg"
        im = Image.open(src).convert("RGB")
        im.thumbnail((1200, 1200))
        im.save(STUDIO / "samples" / f"{s}.jpg", quality=88)
    print("copied samples")


if __name__ == "__main__":
    main()
