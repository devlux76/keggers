# Keggers

A character studio for real bodies, on your phone. Who needs a six-pack when you've already got a keg?

**Live:** https://devlux76.github.io/keggers/ (add it to your home screen; after the first visit it works offline)

1. **Model** – pick a starter guy, one you saved, or open your own `.glb`.
2. **Body** – shape him in a T-pose: height, weight, belly, muscle, masculine to feminine features, chest, age, face, hair, beard, skin tone, vitiligo, port-wine stains, freckles, tattoos, airbrush, amputations and prosthetics at the wrist or ankle, below the joint or above it. The time machine shows him 10 or 20 years either way.
3. **Outfit** – clothes that fit whatever shape he is, with fabric, colour and pattern. Add more from MakeHuman's free asset packs.
4. **Pose** – pose library, draggable joints, couch, wheelchair, crutches, canes, lighting.
5. **Share** – full-size picture, spinning video, a small file a friend can open, glTF or USDZ.

No login, no uploads. Everything is stored in your browser (IndexedDB).

## Run it

There is no build step. Serve the folder with any static server, for example `python3 -m http.server`. Opening `index.html` straight from disk won't work, because browsers block modules there.

## More clothes

Their server doesn't let web pages fetch the packs, so it takes two taps: **Get** downloads the zip from MakeHuman, then **Add a pack** opens it. Clothes, shoes, hats and hair are read from the zip and fitted to the body. Some packs are CC-BY: credit the makers if you publish pictures made with them.

## Your own models

Tap **Add a model** (or drop files on the page) and pick `.glb`, `.obj`, `.stl` or `.ply` files, or a `.zip` of them. Zipping a whole project folder is fine: folders and zips inside the zip are searched however deep they go. Add a newer zip later and Keggers offers to update the models you already have, keeping their names and sliders. Exact copies are skipped, and files it can't read are listed. Everything you add shows up under **Pick a guy**, newest first, and stays on your device.

- **No skeleton needed.** A bare mesh can be viewed, sized, dressed and photographed. With a skeleton it can also be posed.
- **Dressing.** An invisible MakeHuman body is stretched to match the model, and the wardrobe is fitted to that (`js/tailor.js`). Under **Outfit → Parts** you can switch off clothes the model came with, loosen the fit, or say how the arms are held if sleeves land in the wrong place.
- **Send to a friend** carries the whole look, pose, scene and tile picture. It opens posed and dressed.
- **Hold a tile** (or right-click) to reset a model to how it was when you added it, or remove it and free its space.
- **Tile pictures.** The camera button makes the current view that model's picture on Pick a Guy. A built-in guy is saved at the same time.
- **Quality check.** Each model is checked for holes when it is added (`js/checkup.js`). Tiles show a red badge, and **Body → Shape → Show** points the camera at each hole. Sleeve and neck openings, eye sockets and holes covered by something solid are not counted. It doesn't look for other faults.
- Tap the name at the top to switch between models, or use the arrows.

## How it's put together

| | |
|---|---|
| `js/app.js` | The interface |
| `js/human.js`, `geo.js` | MakeHuman's body: shape sliders, joints, clothes fitting |
| `js/character.js` | Turns a saved character into a dressed, posed body |
| `js/skin.js`, `fur.js`, `wear.js` | Skin, paint and tattoos; beards; fabric |
| `js/poses.js`, `props.js`, `stage.js` | Poses, furniture and aids, camera and lights |
| `js/guest.js`, `models.js`, `packs.js`, `store.js` | Your own models and their library, asset packs, saving |
| `tools/build-assets.py`, `build-sliders.py` | Pack MakeHuman's data into `assets/` |
| `tools/build-sw.py` | **Run after changing any file.** Refreshes the offline copy, or phones keep the old version |

## Not in this version

Cloth simulation, and the AI copilot from the concept art. The original vision and concept art are in `planning/`.

## Credits

Body, skins, clothes, hair and shape data are from [MakeHuman](http://www.makehumancommunity.org/), released as CC0. That includes every "Fine tuning" slider, so the app needs nothing from outside to work. 3D by [three.js](https://threejs.org/) (MIT, see `vendor/three/LICENSE`).
