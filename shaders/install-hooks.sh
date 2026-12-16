#!/bin/bash
# Install git hooks for conventional commits and shader validation

set -e

echo "Installing git hooks..."

# Check if we're in a git repository
GIT_ROOT=$(git rev-parse --show-toplevel)
cd "$(dirname "${BASH_SOURCE[0]}")"
if [ ! -d "$GIT_ROOT/.git" ]; then
    echo "Error: Not in a git repository root directory"
    exit 1
fi

# Create "$GIT_ROOT/.git/hooks" directory if it doesn't exist
mkdir -p "$GIT_ROOT/.git/hooks"

# Copy hooks
cp hooks/pre-commit "$GIT_ROOT/.git/hooks"/pre-commit
cp hooks/commit-msg "$GIT_ROOT/.git/hooks"/commit-msg
cp hooks/prepare-commit-msg "$GIT_ROOT/.git/hooks"/prepare-commit-msg

# Make hooks executable
chmod +x "$GIT_ROOT/.git/hooks"/pre-commit
chmod +x "$GIT_ROOT/.git/hooks"/commit-msg
chmod +x "$GIT_ROOT/.git/hooks"/prepare-commit-msg

echo "✅ Git hooks installed successfully!"
echo ""
echo "Installed hooks:"
echo "  - pre-commit: Validates manifest and GLSL syntax"
echo "  - commit-msg: Validates conventional commit format"
echo "  - prepare-commit-msg: Provides commit message template"
echo ""
echo "Pre-commit checks:"
echo "  ✓ Manifest validation (JSON format, shader existence)"
echo "  ✓ GLSL syntax validation (if glslangValidator installed)"
echo ""
echo "Commit message format:"
echo "  Valid types: feat, fix, docs, style, refactor, perf, test, build, ci, chore, revert"
echo "  Example: feat: add radial gradient shader"
echo ""
echo "To skip pre-commit checks (NOT RECOMMENDED): git commit --no-verify"
