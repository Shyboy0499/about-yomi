# Yomi's Adventure

A little website all about Yomi the cat, written in Yomi's own voice.

- **Hi, I'm Yomi.** An illustrated Yomi who watches your cursor, blinks, twitches an ear and swishes a tail. Tap to pet: happy eyes, a purr, floating hearts, and a running pet count.
- **About me:** a short bio and a pet passport that flips over to show a personality chart.
- **A day with me:** breakfast, a sunbeam nap, hunting hour and lights out.
- **Favourite things:** food, toy, nap spot, and one sworn enemy.
- **Photo evidence:** every photo on a polaroid wall. Tap one to see it big, then use the arrows or swipe.
- **The Keeper**, and a note **For You** in an envelope at the end.

There's depth where it helps: the hero tilts in 3D with the pointer, polaroids lean toward the cursor, the passport flips, and the envelope opens. Motion is switched off for anyone who prefers reduced motion.

## Make it yours

- **Yomi's details** live in [`yomi.js`](yomi.js): the tagline, bio, passport, personality stats, favourite things, the day's schedule, photo captions, what Yomi says when petted, and the colours of the illustrated Yomi (fur, markings, chest, eyes, nose). Anything in `[square brackets]` shows as a dotted blank until you fill it in.
- **Photos** go in [`images/`](images/README.md).

## Run it locally

It's a static site with no build step. Browsers won't load JavaScript modules straight from disk, so serve the folder:

```
python3 -m http.server
```

Then open http://localhost:8000.

## Publish it

Any static host works. With GitHub Pages: go to **Settings → Pages** and publish from the `main` branch, root folder.

## Files

```
index.html     the page
styles.css     the look
main.js        the behaviour: petting, tilt, passport, photos, lightbox, envelope
cat.js         the illustrated Yomi and the small icons, as SVG
yomi.js        everything about Yomi (edit this one)
images/        the photos
fonts/         Fraunces, Inter and Caveat, self-hosted (SIL Open Font License)
```

No libraries and no CDNs: everything the site needs is in this folder.
