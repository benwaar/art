# Player layout (no build step)

- `player/` sits next to `shaders/` and `assets/` inside this project folder.
- Maintain `shaders/manifest.json` by hand — list the `.frag` files you want in the dropdown.

Use the batch files or scripts to run the player or use Python:
```
cd player
python -m http.server 8000
# open http://localhost:8000
```

Then point your browser to: [http://localhost:8000/player/](http://localhost:8000/player/)