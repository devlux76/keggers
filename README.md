# Keggers

A character studio for real bodies, on your phone. Who needs a six-pack when you've already got a keg?

**Live:** https://devlux76.github.io/keggers/ (add it to your home screen; after the first visit it works offline)

1. **Model** – pick a starter guy, one you saved, or open your own `.glb`.
2. **Body** – shape him in a T-pose: height, weight, belly, muscle, age, face, hair, beard, skin tone, vitiligo, port-wine stains, freckles, tattoos, airbrush, amputations and prosthetics. The time machine shows him 10 or 20 years either way.
3. **Outfit** – clothes that fit whatever shape he is, with fabric, colour and pattern. Add more from MakeHuman's free asset packs.
4. **Pose** – pose library, draggable joints, couch, wheelchair, crutches, canes, lighting.
5. **Share** – picture, spinning video, a small file a friend can open, glTF or USDZ.

No login, no uploads. Everything is stored in your browser (IndexedDB).

## Run it

There is no build step. Serve the folder with any static server, for example `python3 -m http.server`. Opening `index.html` straight from disk won't work, because browsers block modules there.

## More clothes

Their server doesn't let web pages fetch the packs, so it takes two taps: **Get** downloads the zip from MakeHuman, then **Add a pack** opens it. Clothes, shoes, hats and hair are read from the zip and fitted to the body. Some packs are CC-BY: credit the makers if you publish pictures made with them.

## Your own models

**Add models** takes a `.glb`, or a `.zip` holding any number of `.glb` or `.gltf` models. They're saved in your browser. Tap the name at the top to switch between them and the built-in guy, or flip through with the arrows; the pose follows along, which makes it easy to compare. A zip can hold MakeHuman clothes as well.

If a model's skeleton uses common bone names (MakeHuman, Mixamo, Rigify and similar) you can shape and pose it, and any sliders built into the file show up too. Draco and KTX2 compression aren't supported. Wardrobe, skin, hair and tattoos are for the built-in guy only.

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

Female base body, cloth simulation, and the AI copilot from the concept art. The original vision and concept art are in `planning/`.

## Credits

Body, skins, clothes, hair and shape data are from [MakeHuman](http://www.makehumancommunity.org/), released as CC0. The "Fine tuning" sliders load from MakeHuman's GitHub the first time you use them. 3D by [three.js](https://threejs.org/) (MIT, see `vendor/three/LICENSE`).
