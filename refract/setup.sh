#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

echo "=== refract setup ==="

# --- Python (pyenv) ---
REQUIRED_PY="3.11"
if ! command -v pyenv &>/dev/null; then
  echo "ERROR: pyenv not found. Install it: https://github.com/pyenv/pyenv"
  exit 1
fi

CURRENT_PY="$(pyenv version-name)"
if [[ "$CURRENT_PY" != "$REQUIRED_PY"* ]]; then
  echo "ERROR: Python $REQUIRED_PY required (got $CURRENT_PY). Run: pyenv install 3.11 && pyenv local 3.11"
  exit 1
fi
echo "Python: $CURRENT_PY (pyenv)"

# --- Venv ---
if [ ! -d .venv ]; then
  echo "Creating virtual environment..."
  python -m venv .venv
fi

source .venv/bin/activate
echo "Venv: $(which python)"

# --- Dependencies ---
echo ""
echo "Installing Python dependencies..."
pip install --upgrade pip --quiet
pip install -r requirements.txt --quiet
echo "Dependencies installed"

echo ""
echo "=== setup complete ==="
echo "Activate with: source refract/.venv/bin/activate"
