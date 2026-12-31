// The plain photo grid and the lightbox. Works with or without WebGL.

import type { Photo } from '../content';

export interface Lightbox {
    /** `from`: the link that opened it; `origin`: or a photo somewhere else on screen (a frame on the wall) to fly from */
    open(index: number, from?: HTMLElement | null, origin?: Origin): void;
}

/** Somewhere on screen a photo can fly out of, and back into. */
export interface Origin {
    /** where it is now, in CSS px, or null if it can't be seen */
    rect(): DOMRect | null;
    /** the photo it shows right now: it flies back only into the same photo */
    photo(): number;
    /** hide it while the photo is out (or on its way) */
    hide(on: boolean): void;
    /** its corner radius, in CSS px */
    radius: number;
    /** how far the photo is zoomed in within its box (a hovered tile is, a touch) */
    zoom?: number;
}

export function buildAlbum(photos: Photo[], base: string): Lightbox {
    const grid = document.getElementById('grid')!;
    const box = document.getElementById('lightbox')!;
    const img = document.getElementById('lb-img') as HTMLImageElement;
    const title = document.getElementById('lb-title')!;
    const note = document.getElementById('lb-note')!;
    const count = document.getElementById('lb-count')!;
    const close = document.getElementById('lb-close') as HTMLButtonElement;
    let current = 0;
    let returnFocus: HTMLElement | null = null;
    const behind = Array.from(document.querySelectorAll<HTMLElement>('.skip, .top, .story, .album, .footer'));
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const BLANK = img.src; // the empty placeholder the page starts with
    const controls = [close, document.getElementById('lb-prev')!, document.getElementById('lb-next')!, box.querySelector('figcaption')!];
    const tile = (i: number) => grid.children[i]?.querySelector('a') as HTMLAnchorElement | null;
    const shotOf = (i: number) => tile(i)?.querySelector<HTMLElement>('.shot') ?? null;
    let placeholder = -1; // the photo whose small copy is showing while the full one loads
    let opens = 0;
    let fromGrid = false; // opened from a tile in the grid, so it can fly back into one
    let origin: Origin | null = null; // or from somewhere else
    let lifted: Origin | null = null; // what the photo is flying out of (or into), hidden meanwhile
    const land = () => { lifted?.hide(false); lifted = null; };
    // a tile in the grid as somewhere to fly from
    const tileOrigin = (i: number): Origin | null => {
        const shot = shotOf(i);
        return shot && {
            rect: () => shot.getBoundingClientRect(),
            photo: () => i,
            hide: (on) => { shot.style.visibility = on ? 'hidden' : ''; },
            radius: 14,
            zoom: parseFloat(getComputedStyle(shot.querySelector('img')!).scale) || 1,
        };
    };

    // the photo flies between where it was and the middle of the screen: a move and a scale,
    // with a crop that matches the place it came from (tiles and frames fill their box, so they cut a little off)
    const fly = (from: Origin, back: boolean) => {
        const R = from.rect();
        const F = img.getBoundingClientRect();
        if (!R || !R.width || !F.width || R.bottom < 0 || R.top > window.innerHeight || R.right < 0 || R.left > window.innerWidth) return null;
        const s = Math.max(R.width / F.width, R.height / F.height) * (from.zoom ?? 1);
        const dx = R.left + R.width / 2 - (F.left + F.width / 2);
        const dy = R.top + R.height / 2 - (F.top + F.height / 2);
        const ix = Math.max(0, (F.width - R.width / s) / 2), iy = Math.max(0, (F.height - R.height / s) / 2);
        const small = { transform: `translate(${dx}px, ${dy}px) scale(${s})`, clipPath: `inset(${iy}px ${ix}px round ${from.radius / s}px)` };
        const big = { transform: 'none', clipPath: 'inset(0px 0px round 10px)' };
        land();
        lifted = from;
        from.hide(true);
        const a = img.animate(back ? [big, small] : [small, big], back
            ? { duration: 280, easing: 'cubic-bezier(0.4, 0, 0.7, 1)', fill: 'forwards' }
            : { duration: 440, easing: 'cubic-bezier(0.2, 0.75, 0.15, 1)' });
        if (!back) a.onfinish = land;
        return a;
    };

    photos.forEach((p, i) => {
        const li = document.createElement('li');
        // a real link to the full photo; with JavaScript it opens in the lightbox instead
        const link = document.createElement('a');
        link.href = `${base}photos/${p.file}`;
        const im = document.createElement('img');
        im.sizes = i === 0 || i === 6 ? '50vw' : '(min-width: 1000px) 25vw, 50vw'; // 1 and 7 are the big tiles
        im.srcset = `${base}photos/sm/${p.file} 540w, ${base}photos/${p.file} 1200w`;
        im.src = `${base}photos/sm/${p.file}`;
        im.alt = `Yomi: ${p.title}. ${p.note}`;
        im.loading = 'lazy';
        im.decoding = 'async';
        const shot = document.createElement('span');
        shot.className = 'shot';
        shot.append(im);
        const cap = document.createElement('span');
        cap.className = 'cap';
        cap.innerHTML = `<strong></strong><span>${String(i + 1).padStart(2, '0')}</span>`;
        cap.querySelector('strong')!.textContent = p.title;
        link.append(shot, cap);
        link.addEventListener('click', (e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; // new tab, as usual
            e.preventDefault();
            lightbox.open(i, link);
        });
        li.append(link);
        grid.append(li);
    });

    const fadeIn = () => img.animate([{ opacity: 0, transform: 'scale(0.98)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' });
    // a fresh open: the first copy of the photo that is ready to draw (usually the small one) flies in
    // from where it was, or fades in if that place is off screen
    let arriving = -1;
    const arrive = () => {
        arriving = -1;
        if (calm) return;
        const out = fromGrid ? tileOrigin(current) : origin;
        if (!out || !fly(out, false)) fadeIn();
    };

    const show = (i: number) => {
        current = (i + photos.length) % photos.length;
        if (arriving !== current) arriving = -1; // moved on before the first one came: the rest just fade
        const at = current;
        const p = photos[current];
        title.textContent = p.title;
        note.textContent = p.note;
        count.textContent = `${current + 1} / ${photos.length}`;
        // swap the photo only once it is ready to draw, so it never fades in half loaded or blank
        const next = new Image();
        next.src = `${base}photos/${p.file}`;
        next.decode().catch(() => undefined).then(() => {
            if (at !== current) return; // already moved on
            img.style.setProperty('--a', String(next.naturalWidth / next.naturalHeight || 0.75));
            img.src = next.src;
            img.alt = `Yomi: ${p.title}. ${p.note}`;
            if (arriving === at) arrive();
            // no fade when the small copy of this same photo is already up (perhaps still flying): just sharpen it
            else if (!calm && placeholder !== at) fadeIn();
            placeholder = -1;
        });
        // have the neighbours ready
        for (const d of [1, -1]) new Image().src = `${base}photos/${photos[(current + d + photos.length) % photos.length].file}`;
    };
    // while a photo is open, the page behind neither scrolls nor takes focus
    const setBehind = (off: boolean) => {
        const bar = window.innerWidth - document.documentElement.clientWidth;
        document.documentElement.classList.toggle('locked', off);
        document.body.style.paddingRight = off && bar > 0 ? `${bar}px` : '';
        behind.forEach((el) => { el.inert = off; });
    };
    let closing: Animation | null = null;
    const hide = () => {
        if (box.hidden || closing) return;
        document.removeEventListener('keydown', keys);
        // focus goes back to the tile of the photo you were last looking at
        if (fromGrid) returnFocus = tile(current) ?? returnFocus;
        const done = () => {
            closing = null;
            arriving = -1;
            box.hidden = true;
            box.getAnimations({ subtree: true }).forEach((a) => a.cancel());
            land();
            img.src = BLANK; // the next photo opens on a clean frame, not the last one
            setBehind(false);
            returnFocus?.focus({ preventScroll: true });
        };
        if (calm) return done();
        img.getAnimations().forEach((a) => a.cancel());
        const back = img.naturalWidth <= 1 ? null : fromGrid ? tileOrigin(current) : origin && origin.photo() === current ? origin : null;
        if (back && fly(back, true)) {
            // back into its tile: the veil lifts and the buttons and caption go first
            for (const el of controls) el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140, easing: 'ease-in', fill: 'forwards' });
            closing = box.animate([{ backgroundColor: getComputedStyle(box).backgroundColor }, { backgroundColor: 'rgba(20, 16, 13, 0)' }], { duration: 280, easing: 'ease-in' });
        } else {
            // a quick fade out, the photo sinking back a little
            img.animate([{ transform: 'none' }, { transform: 'scale(0.98)' }], { duration: 160, easing: 'ease-in', fill: 'forwards' });
            closing = box.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, easing: 'ease-in' });
        }
        closing.onfinish = done;
    };
    const keys = (e: KeyboardEvent) => {
        if (e.key === 'Escape') hide();
        else if (e.key === 'ArrowRight') show(current + 1);
        else if (e.key === 'ArrowLeft') show(current - 1);
    };
    close.addEventListener('click', hide);
    document.getElementById('lb-prev')!.addEventListener('click', () => show(current - 1));
    document.getElementById('lb-next')!.addEventListener('click', () => show(current + 1));
    box.addEventListener('click', (e) => { if (e.target === box) hide(); });
    let x0 = 0, y0 = 0, pinched = false;
    box.addEventListener('touchstart', (e) => { pinched = e.touches.length > 1; x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
    box.addEventListener('touchend', (e) => {
        // zooming in, or looking around while zoomed, is not a swipe
        if (pinched || e.touches.length > 0 || (window.visualViewport?.scale ?? 1) > 1.01) return;
        const dx = e.changedTouches[0].clientX - x0;
        const dy = e.changedTouches[0].clientY - y0;
        if (dy > 90 && dy > Math.abs(dx) * 1.5) hide(); // flick down to close
        else if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) show(current + (dx < 0 ? 1 : -1));
    });

    const lightbox: Lightbox = {
        open(i, from, elsewhere) {
            if (closing) { closing.onfinish = null; closing.cancel(); closing = null; }
            box.getAnimations({ subtree: true }).forEach((a) => a.cancel());
            land();
            returnFocus = from ?? (document.activeElement as HTMLElement | null);
            fromGrid = !!from && grid.contains(from);
            origin = elsewhere ?? null;
            // start on the tile's own small photo, already loaded, so there is something to fly
            // and the frame has the right shape; the full one swaps in once it is ready
            // (the tile's, or the copy the frames on the wall loaded, if the grid hasn't been scrolled to yet)
            let thumb = tile(i)?.querySelector('img') ?? null;
            if (!thumb?.complete || !thumb.naturalWidth) {
                thumb = new Image();
                thumb.src = `${base}photos/sm/${photos[i].file}`;
            }
            const ready = thumb.complete && thumb.naturalWidth > 1;
            const session = ++opens;
            const lift = (small: HTMLImageElement) => {
                if (session !== opens || arriving !== i || current !== i || box.hidden || closing) return; // the full one beat it
                placeholder = i;
                img.src = small.currentSrc || small.src;
                img.style.setProperty('--a', String(small.naturalWidth / small.naturalHeight));
                arrive();
            };
            img.style.setProperty('--a', '0.75');
            placeholder = -1;
            arriving = i;
            show(i);
            box.hidden = false;
            setBehind(true);
            document.addEventListener('keydown', keys);
            if (ready) lift(thumb);
            else {
                // not loaded as an image yet (the wall reads its photos another way): it comes from the cache in a moment
                const small = thumb;
                small.decode().then(() => lift(small)).catch(() => undefined);
            }
            close.focus();
        },
    };
    return lightbox;
}
