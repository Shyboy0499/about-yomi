// The plain photo grid and the lightbox. Works with or without WebGL.

import type { Photo } from '../content';

export interface Lightbox {
    open(index: number, from?: HTMLElement | null): void;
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
    let fromGrid = false; // opened from a tile in the grid, so it can fly back into one
    let lifted: HTMLElement | null = null; // the tile the photo is flying out of (or into), hidden meanwhile
    const land = () => { if (lifted) lifted.style.visibility = ''; lifted = null; };

    // the photo flies between its tile and the middle of the screen: a move and a scale,
    // with a crop that matches the tile's (the tiles fill their box, so they cut a little off)
    const fly = (shot: HTMLElement, back: boolean) => {
        const R = shot.getBoundingClientRect();
        const F = img.getBoundingClientRect();
        if (!R.width || !F.width || R.bottom < 0 || R.top > window.innerHeight) return null;
        const hover = parseFloat(getComputedStyle(shot.querySelector('img')!).scale) || 1; // a hovered tile is zoomed in a touch
        const s = Math.max(R.width / F.width, R.height / F.height) * hover;
        const dx = R.left + R.width / 2 - (F.left + F.width / 2);
        const dy = R.top + R.height / 2 - (F.top + F.height / 2);
        const ix = Math.max(0, (F.width - R.width / s) / 2), iy = Math.max(0, (F.height - R.height / s) / 2);
        const small = { transform: `translate(${dx}px, ${dy}px) scale(${s})`, clipPath: `inset(${iy}px ${ix}px round ${14 / s}px)` };
        const big = { transform: 'none', clipPath: 'inset(0px 0px round 10px)' };
        land();
        lifted = shot;
        shot.style.visibility = 'hidden';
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

    const show = (i: number, fade = true) => {
        current = (i + photos.length) % photos.length;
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
            if (fade && !calm) img.animate([{ opacity: 0, transform: 'scale(0.98)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' });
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
            box.hidden = true;
            box.getAnimations({ subtree: true }).forEach((a) => a.cancel());
            land();
            img.src = BLANK; // the next photo opens on a clean frame, not the last one
            setBehind(false);
            returnFocus?.focus({ preventScroll: true });
        };
        if (calm) return done();
        img.getAnimations().forEach((a) => a.cancel());
        const shot = fromGrid && img.naturalWidth > 1 ? shotOf(current) : null;
        if (shot && fly(shot, true)) {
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
        open(i, from) {
            if (closing) { closing.onfinish = null; closing.cancel(); closing = null; }
            box.getAnimations({ subtree: true }).forEach((a) => a.cancel());
            land();
            returnFocus = from ?? (document.activeElement as HTMLElement | null);
            fromGrid = !!from && grid.contains(from);
            // start on the tile's own small photo, already loaded, so there is something to fly
            // and the frame has the right shape; the full one swaps in once it is ready
            const thumb = tile(i)?.querySelector('img');
            const ready = !!thumb && thumb.complete && thumb.naturalWidth > 1;
            if (ready) {
                img.src = thumb.currentSrc || thumb.src;
                img.style.setProperty('--a', String(thumb.naturalWidth / thumb.naturalHeight));
            } else {
                img.style.setProperty('--a', '0.75');
            }
            show(i, !ready);
            box.hidden = false;
            setBehind(true);
            document.addEventListener('keydown', keys);
            if (ready && !calm) {
                // out of its tile if the tile is on screen, otherwise the usual soft fade in
                const shot = fromGrid ? from!.querySelector<HTMLElement>('.shot') ?? shotOf(i) : null;
                if (!shot || !fly(shot, false)) img.animate([{ opacity: 0, transform: 'scale(0.98)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' });
            }
            close.focus();
        },
    };
    return lightbox;
}
