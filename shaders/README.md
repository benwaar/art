# 🎨 Shader Study

[![Deploy to GitHub Pages](https://github.com/benwaar/art/actions/workflows/pages.yml/badge.svg)](https://github.com/benwaar/art/actions/workflows/pages.yml)

This is a GLSL Shader study to add some pizzazz to the art from an earlier prompt engineering art study
> [Prompt engineering art study](docs/art-prompts-to-specs/ART_PROMPT_TO_SPECS_STUDY.md)   
> [Shader languages Notes](docs/shader_languages.md)

---

## 🚀 Live Player

Deployed automatically via GitHub Pages on pushes to `main`.
Built by the repo-level `site/build.sh`; the player is served at
`https://benwaar.github.io/art/shaders/`.

**[Play online →](https://benwaar.github.io/art/shaders/)**

---

## Quick Setup for coding your own

See the player README: [player/README_PLAYER.md](player/README_PLAYER.md) (no build step required for local experimentation; the `build.sh` script is only used for packaging/deployment)

- **Install GLSL validator:** `brew install glslang`
- **Install git hooks (optional):** run `bash shaders/install-hooks.sh` from the art repo root; they apply to every commit in the repo

**To produce a deployable copy of the site:**

```bash
# packages everything under `dist/` and runs validation
bash build.sh
# serve the production build locally
cd dist && python3 -m http.server 8000
# open http://localhost:8000 and make sure the player still works
```

(you normally don't need to run this unless you want to verify the GitHub Pages output)

---

## Completed

Read the [shaders intro](docs/shaders_intro.md) and the [glossary](docs/shaders_glossary.md) first.

### Phase 0: Setup
- 0.1 Passthrough
- 0.2 Tint
- 0.3 Magenta blend (tests `#include`)

### Phase 1: [Fundamentals](docs/shader_fundamentals.md)
- 1.1 Linear gradient
- 1.2 Radial gradient
- 1.3 Cosine palette (player default)
- 1.4 Scale transform
- 1.5 Rotate transform
- 1.6 Polar transform
- 1.7 Tiling (repeat)
- 1.8 Clamping
- 1.9 Wave distortion
- 1.10 Debug rotate transform

Notes: [light constraints](docs/shader_light_constraints.md)

---

## Key Learning Resources

- [The Book of Shaders](https://thebookofshaders.com/)
- [Inigo Quilez](https://iquilezles.org/) – SDFs, noise, domain tricks
- [Shadertoy](https://www.shadertoy.com/)
