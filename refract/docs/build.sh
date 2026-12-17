#!/usr/bin/env bash
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
# Requires npx. Installs @marp-team/marp-cli on first run.
npx --yes @marp-team/marp-cli --no-stdin --html \
  --theme "$DIR/theme.css" \
  --allow-local-files \
  --output "$DIR/presentation.html" \
  "$DIR/presentation.md"
echo "Built: $DIR/presentation.html"
