# Vision & Requirements

## Core Idea

A mobile-first, local-first character studio that lets you morph real bodies (dad bod, age, disabilities, race continuum, etc.), paint skin with airbrush that wraps the mesh, dress with simple materials, pose with furniture, and export packages to share with friends. Everything stays on the device after first load.

Built because the usual AI filters and character creators skip the real people who show up on the couch.

## Must-have

- Mobile-first bottom-sheet UI with large touch sliders and chips
- Live morphs: BMI, age, height, waist, muscle, skin tone, gender
- Disabilities: wheelchair, crutches, prosthetic
- Airbrush paint on skin (raycast + UV canvas texture that wraps)
- Clothing presets with colors
- Pose presets (stand, T-pose, sit, lean, arms up, flex) + furniture interaction
- PNG cameo export
- JSON package export/import for sharing full character (morphs + paint)
- Local persistence (OPFS primary, IndexedDB fallback)
- Installable PWA with keg icon
- Support for free rigged GLB models (Blender exports, Vinish.dev base bodies, etc.) as drop-in replacement for procedural body

## Nice-to-have / Later

- Better joint-limited skeleton / IK posing
- Tattoo stamp presets that wrap
- Shader clothing materials
- Optional AGI hair card / face fitting integration (same owner)
- IndexedDB / OPFS model caching of larger free assets
- Multi-angle renders or simple video export
- Catalog by gender/age presets

## Constraints

- No login, no subscription, no server
- Single HTML file preferred for easy GitHub Pages deploy
- Procedural fallback always available
- Works offline after first load
