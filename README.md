# Keggers

Local-first character studio.

Morph real bodies (dad bod, missing limbs, wheelchairs, whatever the filters skip), airbrush paint skin that wraps the mesh, dress up, pose with furniture. Load free Blender/GLB models. Everything runs in the browser. Persistent local save via OPFS + IndexedDB. Package export to share characters.

No login. No subscription. Install to home screen from GitHub Pages.

Built for the guys who don't exist in the usual AI filters.

## Related

Character portrait, hair card, and face-fitting work lives in [AGI](https://github.com/devlux76/AGI) (`examples/portrait` and `src/agi/character`). Copy, link, or submodule as needed — same owner.

## Run locally

Open `index.html` or serve the folder with any static server.

## Deploy

GitHub Pages from the `main` branch. Live at https://devlux76.github.io/keggers/

(If not live yet: Settings → Pages → Deploy from a branch → main / root → Save.)

## Models

Models tab: Load a free rigged GLB (Vinish.dev base bodies, Sketchfab free downloads, or export from Blender). Cached in OPFS. Procedural body always available as fallback.

## Share

Export a Package (.json) from the Share tab and send it to your buddies. They can load it.
