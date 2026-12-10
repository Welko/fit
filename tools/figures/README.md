# Exercise figures

Exercise thumbnails drawn with a three.js figure posed from JSON, rendered headless with Playwright.

- `poses/ex/*.json`: one pose per exercise (`_*.json` are shared bases used via `extends`)
- `catalog.json`: database exercise id → pose file
- `figure.js`: the figure and pose solver; `equipment.js`: equipment builders
- `render.html`: renders `?pose=ex/<name>` (serve this folder: `python3 -m http.server 8765`)

Scripts (server running, `npm install` once):

- `node thumbs.js outDir [id ...]`: 256 px JPG thumbnails from the catalog
- `node grid.js out.png [ex/<name> ...]`: comparison sheet
- `node shot.js ex/<name> out.png`: single image
- `node joints.cjs ex/<name>`: joint positions, for placing hands and feet
