# How to rebuild everything

From `refract/`, on a fresh clone. Needs pyenv with Python 3.11. Node is optional (JS test only).

```bash
bash setup.sh                                   # venv + dependencies
.venv/bin/python -m pytest -q                   # 37 tests
.venv/bin/python scripts/train_reproduce.py --fourier 6 --steps 2000 --name tone-net --save   # phase 2 weights (styles start from these)
bash scripts/run_matrix.sh                      # 4 styles x 6 test photos
.venv/bin/python scripts/train_free.py --style rothko-smooth --init --steps 1000 --blur 25     # one style on abertawe.jpg
.venv/bin/python scripts/make_grid.py           # outputs/grid.png
.venv/bin/python scripts/export_studio.py       # weights JSON + samples into studio/
bash docs/build.sh                              # the deck
```

Note: `export_studio.py` reads the four abertawe-trained style files in `outputs/free/`
(`neon-calm`, `rothko-smooth` blur 25, `turner` blur 40, `newman` blur 25, all `--init --steps 1000`).
Train those first. The exported JSON in `studio/weights/` is committed, so the studio works without retraining.

Run the studio locally: `cd studio && python3 -m http.server 8765`, then open `http://localhost:8765/studio.html`.

Outputs in `outputs/` are not committed.
