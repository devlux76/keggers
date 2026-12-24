# Architecture

## Stack

- Single `index.html` + manifest + service worker + keg.svg
- Three.js (CDN importmap) for rendering
- Procedural meshes (spheres, cylinders) as default body
- Shared 1024×1024 canvas texture for skin paint (CanvasTexture)
- Raycaster + UV for airbrush
- GLTFLoader for free .glb models
- OPFS for state + paint + last model cache
- IndexedDB fallback for state
- GitHub Pages from main/root

## Key Systems

### Morphs
Scale and position procedural parts (torso, arms, legs, hair) based on sliders. Gender and disability toggle visibility and pose overrides.

### Paint
- Base skin color fills the canvas
- Paint Mode: pointer events raycast against skin meshes, draw circle on canvas at UV, update texture
- Clear resets to current skin tone
- Saved as dataURL in state and as PNG in OPFS

### Models
- Procedural body is always there
- Load GLB → add to body group, hide procedural parts, cache file in OPFS
- Clear Model restores procedural

### Persistence
- Every slider/chip/paint change calls `saveState()`
- Writes JSON + paint PNG to OPFS
- Also writes to IndexedDB
- On load, prefers OPFS

### Export
- PNG: `preserveDrawingBuffer` + toDataURL
- Package: JSON with all slider values + paint dataURL
- Load Package: restore sliders + paint image

## File Layout

```
/
├── index.html          # entire app
├── manifest.json
├── sw.js
├── keg.svg
├── plan/               # this folder
└── README.md
```
