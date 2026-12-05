# Yomi

A small website about Yomi, a seal-point cat with blue eyes. Everything in
the 3D room is built in code. There are no model files.

**Stack:** Three.js · TypeScript · GLSL · GSAP · Vite

## What's inside

Scrolling moves the camera through eight stops. A GSAP ScrollTrigger timeline
drives it. Each stop shows one technique, and something happens in the room
while you read it.

| Stop | Technique | Where |
| --- | --- | --- |
| Hero | The whole room. Yomi waves hello and watches your pointer. Click Yomi for a scratch; every third scratch gets a blep, every fifth a wave. | `src/main.ts` |
| 01 Model | **Procedural modelling.** Yomi is a sitting kitten made of signed distance functions (ellipsoids, round cones, two cupped ears and carved eye sockets) blended with a smooth minimum: big head, chubby cheeks, a tail wrapped round the front paws, toe beans. A Web Worker samples them and meshes the surface with *surface nets*. As you read, a scanner band passes up through Yomi, hides the fur and shows the triangles underneath. | `src/world/cat/sdf.ts`, `mesher.ts`, `yomi.worker.ts` |
| 02 Colour | **Shell fur and a colour-point shader.** 12–22 instanced shells grow the fur in a vertex shader. The seal-point colouring is modelled on how it works in real cats: it depends on temperature, so cooler parts (ears, face, paws, tail) are darker. You arrive in a thermal view and the real colours develop out of it as you read. The slider changes the "room temperature"; when it is cold the fur puffs up and Yomi shivers. | `src/shaders/fur.*.glsl`, `src/world/cat/yomi.ts` |
| 03 Shaders | **Shader wall.** Five framed photos use one fragment shader with five looks: liquid, rug-dot halftone, seal-point duotone, mosaic and blue-eyes-only. The frames hang on nails and swing when you arrive; they keep swapping photos with a noise dissolve and tilt when you hover them. Yomi turns to look at them. | `src/shaders/photo.*.glsl`, `src/world/frames.ts` |
| 04 Video | **VideoTexture.** A retro TV plays a real `<video>` as a `THREE.VideoTexture` through a CRT shader (curvature, scanlines, shadow mask, static, on-screen display). Click it to change channel; Yomi watches along and does a little head tilt at each new channel. | `src/world/tv.ts`, `src/shaders/crt.*.glsl` |
| 05 SSAO | **Ambient occlusion.** `GTAOPass` runs inside an `EffectComposer`. You can switch it off or view the raw AO buffer. Fur shells are kept out of the AO pass. As you read, the afternoon turns to evening: the window light fades, the floor lamp takes over, and Yomi gets sleepy. | `src/core/stage.ts`, `src/world/room.ts` |
| 06 Shelter | **Instancing and verlet physics.** Night falls and Yomi hops across the room to a little house in the corner, then falls asleep in the doorway. The house is code too: hundreds of scalloped roof shingles are copies of one shape drawn by a single `InstancedMesh`, the arched door and heart window are cut out of extruded shapes, and fairy lights hang on sagging curves. A pom-pom swings on a string simulated with verlet integration; bat it with your pointer (or the button) and Yomi wakes up to swipe at it. Click the house to switch the lights. | `src/world/shelter.ts` |
| 07 Beibei | **A realistic person, also in code.** Beibei, Yomi's human, kneels on the cushion. The face and figure are about 100 distance-field shapes blended together (skull, cheekbones, jaw, a nose from five shapes, lips swept along the curve of the teeth, a soft roll under each eye), meshed in a second worker once Yomi is on screen. The skin is detailed as it is drawn: soft blotches in the colour, pores that break up the highlights, a shinier T-zone and more light scattered through tightly curved parts; all of it fades out once it is smaller than a pixel. The satin top gets its folds the same way. About 4,200 hairs are grown strand by strand: combed from a centre parting, pulled down by gravity, pushed out by the head and shoulders and clumped at the ends, then drawn as ribbons with a Kajiya–Kay hair shader. The eyes refract the iris through the cornea, and the skin lets light wrap round as if it scattered underneath. The arms are tubes rebuilt every frame around a two-bone IK chain, so a hand can find Yomi's cheek wherever Yomi's head is. Click Yomi and she reaches over for a scratch. | `src/world/owner/` |
| 08 Photos | The ten real photos, in a plain grid with a lightbox. | `src/ui/album.ts` |
| Sound | **Generated music.** The sound button plays a lo-fi loop made live with the Web Audio API: FM electric-piano chords, bass, soft drums, a melody that never repeats exactly, tape wobble and vinyl crackle. No audio files. | `src/audio/music.ts` |

Between stops, a trail of paw prints walks across the floor from one
chapter's subject to the next (`src/world/paws.ts`), and each chapter heading
writes itself in word by word with GSAP's SplitText.

The room copies the one in photo 01: green dotted rug with a scalloped edge,
mustard cushion, black turned lamp, curtain and picture frames. Yomi's house,
with its two black cat ears on the ridge, is the one thing added. Each piece is
built from Three.js primitives, extrusions and lathes (`src/world/room.ts`).

Quality adapts to the device: phones get fewer fur shells, less AO and smaller
shadow maps. You can force a level with `?quality=low` or `?quality=high`, or
with `?shells=16` and `?dpr=1`. Without WebGL2 the page falls back to the
photos.

## Run it

Needs Node 20.19+ or 22.12+.

```bash
npm install
npm run dev       # local dev server
npm run build     # type-check, then build into dist/
npm run preview   # serve dist/ locally
```

## Changing the photos, the TV video or the music

- **Photos:** put the full-size images in `public/photos/` (about 1600px on
  the long side) and smaller copies in `public/photos/sm/` (about 720px). The
  smaller copies are used as WebGL textures. List them, with a title and a
  note, in `src/content.ts`. Strip location data before you commit; the
  current photos have none.
- **TV:** replace `public/video/yomi-tv.mp4`. Use an H.264 MP4; it always plays muted.
  The channel titles assume each photo gets `TV_SEGMENT` seconds of video, in
  the same order as `photos`. Change `TV_SEGMENT` in `src/content.ts` if your
  clip is cut differently.
- **Music:** to play your own track instead of the generated one, put it in
  `public/audio/` and set `MUSIC` in `src/content.ts` (for example
  `'audio/yomi.mp3'`). Only use music you have the rights to. Browsers
  only allow sound after a click, so music always starts from the sound
  button; visitors who left it on get it back on their next click.

## Deploy

`.github/workflows/deploy.yml` builds the site and publishes it to GitHub
Pages on every push to `main`. In the repository's **Settings → Pages**, set
**Source** to **GitHub Actions** once.

`vite.config.ts` uses `base: './'`, so `dist/` also works from any static
host or subfolder.
