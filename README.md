# Yomi's Adventure

A 3D showcase of Yomi the cat, built with [Three.js](https://threejs.org/).

- **Meet Yomi** on her pedestal. Tap her to pet her, drag to spin her around.
- **Her profile:** breed, birthday, favourite things, and character stats.
- **A day in her life:** scroll and she walks to four little scenes and acts them out: breakfast, a sunbeam nap, hunting a yarn ball, and curling up for the night.
- **Show off:** her photos spiral up a tower around her; click any to see it up close.
- **The Keeper**, and a message **For You** at the end of the path.

## Make it yours

- **Yomi's details** live in [`yomi.js`](yomi.js): her profile, stats, the day-in-the-life captions, what she says when petted, and the colours of the 3D Yomi. Anything in `[square brackets]` is a blank waiting for the real answer.
- **Photos** go in [`images/`](images/README.md).

## Run it locally

It's a static site with no build step. Browsers won't load the 3D files straight from disk, so serve the folder:

```
python3 -m http.server
```

Then open http://localhost:8000.

## Publish it

Any static host works. With GitHub Pages: push this folder to a repository, then go to **Settings → Pages** and publish from the main branch.

## Files

```
index.html     the page: text, layout, and styles
main.js        the 3D world: Yomi, the scenes, the camera, interactions
yomi.js        everything about Yomi (edit this one)
images/        her photos
vendor/        Three.js (bundled, so the site never depends on a CDN)
```

Three.js is MIT licensed; see `vendor/three-LICENSE.txt`.
