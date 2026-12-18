"""Load and save images as float tensors in [0, 1], shape (3, H, W)."""
from pathlib import Path

import numpy as np
import torch
from PIL import Image


def load_image(path: str | Path) -> torch.Tensor:
    """Read an image file into a float32 tensor (3, H, W) in [0, 1]."""
    with Image.open(path) as im:
        arr = np.asarray(im.convert("RGB"), dtype=np.float32) / 255.0
    return torch.from_numpy(arr).permute(2, 0, 1).contiguous()


def to_uint8(img: torch.Tensor) -> np.ndarray:
    """Tensor (3, H, W) in [0, 1] to uint8 array (H, W, 3). Clamps, then rounds."""
    arr = img.clamp(0.0, 1.0).permute(1, 2, 0).cpu().numpy()
    return np.rint(arr * 255.0).astype(np.uint8)


def save_image(img: torch.Tensor, path: str | Path) -> None:
    """Write a (3, H, W) tensor in [0, 1] to disk. Creates parent folders."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(to_uint8(img), mode="RGB").save(path)
