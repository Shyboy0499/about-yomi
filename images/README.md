# Photos

Put Yomi's photos in this folder. The site picks them up automatically.

| File | Where it appears |
|---|---|
| `01.jpg` … `41.jpg` | The polaroid wall ("Photo evidence"), in order |
| `profile.jpg` | The pet passport photo (optional: without it, the passport uses `01.jpg`) |
| `owner.jpg` | The Keeper's polaroid |

- `.jpeg`, `.png` and `.webp` work too (`07.png`).
- Any shape is fine: the wall keeps each photo's shape, and the passport and Keeper photos are cropped to fit.
- Gaps are fine: a missing number is simply skipped.
- Keep each photo under about 1 MB (roughly 1600 px on the long side) so the site loads quickly. Most phones and photo apps can export at that size.
- Want more or fewer than 41, or captions under the photos? Change `photos` in [`../yomi.js`](../yomi.js).
- Until any photos are added, the wall shows a few illustrated placeholder frames.
