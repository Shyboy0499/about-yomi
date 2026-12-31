# Yomi

A small website about Yomi, a seal-point cat with blue eyes. Everything in
the 3D room is built in code. There are no model files.

**Stack:** Three.js · TypeScript · GLSL · GSAP · Vite

## What's inside

Scrolling moves the camera through eight stops. A GSAP ScrollTrigger timeline
drives it. The page itself only talks about Yomi and Beibei; this table is the
behind-the-scenes version, one technique per stop.

| Stop | Technique | Where |
| --- | --- | --- |
| Hero | The whole room. Yomi waves hello and watches your pointer. Click Yomi for a scratch; every third scratch gets a blep, every fifth a wave. Rest the mouse on Yomi, quite still, and Yomi slow-blinks back. Come back to the tab after a while away and Yomi waves hello again (and so does Beibei, once she is there). Leave the page alone for about 45 seconds and Yomi nods off; move and the eyes snap open with a double blink and a "mrrp?". The pupils follow the light all the way through: narrow in the afternoon, wider as the evening dims, wide when the pom-pom swings (the tail tip twitches then too); they open slowly and close fast, as real ones do. | `src/main.ts`, `src/world/cat/yomi.ts` |
| 01 Yomi | **Procedural modelling.** Yomi is a sitting kitten made of signed distance functions (ellipsoids, round cones, two cupped ears and carved eye sockets) blended with a smooth minimum: big head, chubby cheeks, a tail wrapped round the front paws, toe beans. A Web Worker samples them and meshes the surface with *surface nets*. | `src/world/cat/sdf.ts`, `mesher.ts`, `yomi.worker.ts` |
| 02 Colour | **Shell fur and a colour-point shader.** 12–22 instanced shells grow the fur in a vertex shader. The seal-point colouring is modelled on how it works in real cats: it depends on temperature, so cooler parts (ears, face, paws, tail) are darker. A heat camera shows it: a lens that follows the pointer (or a tap) and, inside its circle, swaps the fur's colour for the heat map underneath, by testing `gl_FragCoord` against the lens in the fur shader. A thermostat dial (a `role="slider"` you turn round its middle, like a real one, or with the arrow keys) sets the room temperature; when it is cold the points darken, the fur puffs up and Yomi shivers. | `src/shaders/fur.*.glsl`, `src/world/cat/yomi.ts` |
| 03 Gallery | **Shader wall.** Five framed photos use one fragment shader with five looks: liquid, rug-dot halftone, seal-point duotone, mosaic and blue-eyes-only. The frames hang on nails and swing when you arrive; they keep swapping photos with a noise dissolve and tilt when you hover them. Yomi turns to look at them. | `src/shaders/photo.*.glsl`, `src/world/frames.ts` |
| 04 TV | **VideoTexture.** A retro TV plays a real `<video>` as a `THREE.VideoTexture` through a CRT shader (curvature, scanlines, shadow mask, static, on-screen display). Click it to change channel; Yomi watches along and does a little head tilt at each new channel. | `src/world/tv.ts`, `src/shaders/crt.*.glsl` |
| 05 Evening | **Ambient occlusion.** `GTAOPass` runs inside an `EffectComposer`. Fur shells are kept out of the AO pass. As you read, the afternoon turns to evening: the window light fades, the floor lamp takes over, and Yomi gets sleepy. The lamp is a touch point: switch it off and the room goes blue, Yomi wakes, looks round at it and the pupils open wide and round; switch it on and Yomi squints against it. The switch only counts in this chapter, so the lamp is back on as you scroll on. | `src/core/stage.ts`, `src/world/room.ts` |
| 06 Home | **Instancing and verlet physics.** Night falls and Yomi hops across the room to a little house in the corner, then falls asleep in the doorway. The house is code too: hundreds of scalloped roof shingles are copies of one shape drawn by a single `InstancedMesh`, the arched door and heart window are cut out of extruded shapes, and fairy lights hang on sagging curves. A pom-pom swings on a string simulated with verlet integration; bat it with your pointer and Yomi wakes up to swipe at it. Click the house to switch the lights. | `src/world/shelter.ts` |
| 07 Beibei | **A chibi toy, also in code.** Beibei, Yomi's human, kneels on the cushion with Yomi sitting beside her. She is built like a vinyl figure: a big head, stubby limbs, about 60 distance-field shapes blended together and meshed in a second worker once Yomi is on screen. The face is painted in the skin shader rather than modelled: big glossy eyes with a lash line, flicks, sparkles and a clearcoat that only covers the eyes, plus brows, blush and a small smile, all antialiased with screen-space derivatives so they stay crisp at any size. The eyes follow the camera, blink, and close into happy arcs with an open smile while she pets Yomi. The hair is one sculpted shape: a cap cut open along an angled hairline, a soft parting, sidelocks that hang beside the cheeks (laid out by walking points off the face's distance field, then pressed flat against it), and long locks over the shoulders, each split into two strands that taper to a point. It is shaded with a Kajiya–Kay highlight along a per-vertex hair direction, so a shiny ring sits on the crown, and is a little deeper at the roots. The face takes no shadow maps, so the soft shadow the hair throws on the skin is baked into its vertices from the hair's distance field. The hands are plump toy hands with the fingers only just parted, and a small bevelled heart hangs from the necklace. The tiara is wire bent over the hair surface with gems at its peaks; the sweetheart dress has ruffled straps and a frilled hem. The arms are tubes rebuilt every frame around a two-bone IK chain, so a hand can find Yomi's cheek wherever Yomi's head is. Click Yomi and she reaches over for a scratch. Her eyes follow your pointer while it moves, then go back to Yomi. Click her (rather than Yomi) and the other hand comes up beside her face and waves, rocking from the wrist, with a closed-eye smile: the same arm solver, aimed at a point by her cheek instead of at Yomi. | `src/world/owner/` |
| 08 Photos | The ten real photos, in a plain grid with a lightbox. A photo flies out of its tile (or out of its frame on the wall, from the frame's projected corners) into the lightbox and back into the tile of whichever photo you close on, with a move, a scale and a `clip-path` crop that matches the tile's; it starts on the tile's small image and swaps to the full one once it has decoded. | `src/ui/album.ts` |
| Sound | **Generated music.** The sound button plays a lo-fi loop made live with the Web Audio API: FM electric-piano chords, bass, soft drums, a melody that never repeats exactly, tape wobble and vinyl crackle. No audio files. With the sound on, the room makes its own little sounds too, on a bus beside the music: a purr for each scratch (filtered noise pulsed about 25 times a second, a long exhale and a softer inhale, chained so quick scratches keep it going), the click of the lamp and the fairy lights, the little bell inside the pom-pom (as hard as you hit it), a hiss of static shaped like the static on screen, and a tick for each degree of the thermostat, which phones also feel as a tiny buzz. | `src/audio/music.ts`, `src/audio/sfx.ts` |

Between stops, a trail of paw prints walks across the floor from one
chapter's subject to the next (`src/world/paws.ts`).

There are no buttons or sliders in the captions. What you can play with is
marked on the thing itself: a ring on the TV, the fairy lights, the pom-pom and
Yomi, projected from 3D every frame. Each ring is a real `<button>` inside its
chapter, so the keyboard reaches it in reading order (reached from another
chapter, it glides the page there first), and a hairline runs from
the caption to the thing it describes, dropped whenever it would cross Yomi or
Beibei (`src/ui/spots.ts`).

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
