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

    photos.forEach((p, i) => {
        const li = document.createElement('li');
        // a real link to the full photo; with JavaScript it opens in the lightbox instead
        const link = document.createElement('a');
        link.href = `${base}photos/${p.file}`;
        const im = document.createElement('img');
        im.src = `${base}photos/sm/${p.file}`;
        im.alt = `Yomi: ${p.title}. ${p.note}`;
        im.loading = 'lazy';
        im.decoding = 'async';
        im.width = 720;
        im.height = 960;
        im.addEventListener('load', () => { im.removeAttribute('width'); im.removeAttribute('height'); }, { once: true });
        const cap = document.createElement('span');
        cap.className = 'cap';
        cap.innerHTML = `<strong></strong><span>${String(i + 1).padStart(2, '0')}</span>`;
        cap.querySelector('strong')!.textContent = p.title;
        link.append(im, cap);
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
        const p = photos[current];
        img.src = `${base}photos/${p.file}`;
        img.alt = `Yomi: ${p.title}. ${p.note}`;
        title.textContent = p.title;
        note.textContent = p.note;
        count.textContent = `${current + 1} / ${photos.length}`;
    };
    const hide = () => {
        box.hidden = true;
        document.removeEventListener('keydown', keys);
        returnFocus?.focus();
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
    let x0 = 0;
    box.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
    box.addEventListener('touchend', (e) => {
        const dx = e.changedTouches[0].clientX - x0;
        if (Math.abs(dx) > 50) show(current + (dx < 0 ? 1 : -1));
    });

    const lightbox: Lightbox = {
        open(i, from) {
            returnFocus = from ?? (document.activeElement as HTMLElement | null);
            show(i);
            box.hidden = false;
            document.addEventListener('keydown', keys);
            close.focus();
        },
    };
    return lightbox;
}
