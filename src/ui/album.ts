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

    const show = (i: number) => {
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
            img.src = next.src;
            img.alt = `Yomi: ${p.title}. ${p.note}`;
            if (!calm) img.animate([{ opacity: 0, transform: 'scale(0.98)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' });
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
        const done = () => {
            closing = null;
            box.hidden = true;
            img.src = BLANK; // the next photo opens on a clean frame, not the last one
            setBehind(false);
            returnFocus?.focus({ preventScroll: true });
        };
        if (calm) return done();
        // a quick fade out, the photo sinking back a little
        img.animate([{ transform: 'none' }, { transform: 'scale(0.98)' }], { duration: 160, easing: 'ease-in', fill: 'forwards' });
        closing = box.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, easing: 'ease-in' });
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
            img.getAnimations().forEach((a) => a.cancel());
            returnFocus = from ?? (document.activeElement as HTMLElement | null);
            show(i);
            box.hidden = false;
            setBehind(true);
            document.addEventListener('keydown', keys);
            close.focus();
        },
    };
    return lightbox;
}
