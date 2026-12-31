// The chapter nav: marks where you are, glides between chapters, and folds into a menu on small screens.

import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

/** Glide the page to an element, so the camera travels through the room instead of jumping. */
export function glideTo(target: HTMLElement, reduceMotion: boolean) {
    const y = target.getBoundingClientRect().top + window.scrollY;
    const screens = Math.abs(y - window.scrollY) / window.innerHeight;
    gsap.to(window, {
        scrollTo: { y, autoKill: true },
        duration: reduceMotion ? 0 : Math.min(2.4, 0.9 + screens * 0.18),
        ease: 'power2.inOut',
        overwrite: true,
    });
}

export function buildNav(reduceMotion: boolean) {
    const nav = document.getElementById('chapters')!;
    const button = document.getElementById('menu') as HTMLButtonElement;
    const prefix = document.getElementById('menu-prefix')!;
    const label = document.getElementById('menu-label')!;
    const links = Array.from(nav.querySelectorAll<HTMLAnchorElement>('a'));

    const setOpen = (open: boolean) => {
        nav.classList.toggle('open', open);
        button.setAttribute('aria-expanded', String(open));
    };
    const isOpen = () => nav.classList.contains('open');
    button.addEventListener('click', () => {
        setOpen(!isOpen());
        if (isOpen()) (links.find((a) => a.hasAttribute('aria-current')) ?? links[0]).focus({ preventScroll: true });
    });
    nav.addEventListener('focusout', (e) => {
        const to = e.relatedTarget as Node | null;
        if (to && !nav.contains(to) && !button.contains(to)) setOpen(false);
    });
    document.addEventListener('pointerdown', (e) => {
        if (isOpen() && !nav.contains(e.target as Node) && !button.contains(e.target as Node)) setOpen(false);
    });
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape' || !isOpen()) return;
        setOpen(false);
        button.focus();
    });

    // where you are
    const mark = (id: string | null) => {
        links.forEach((a) => {
            if (a.hash === `#${id}`) a.setAttribute('aria-current', 'true');
            else a.removeAttribute('aria-current');
        });
        const current = links.find((a) => a.hash === `#${id}`);
        prefix.textContent = current ? 'Chapters, now at: ' : '';
        label.textContent = current ? current.lastChild!.textContent!.trim() : 'Chapters';
    };
    ['top', ...links.map((a) => a.hash.slice(1))].forEach((id) => {
        ScrollTrigger.create({
            trigger: `#${id}`, start: 'top center', end: 'bottom center',
            onToggle: (s) => { if (s.isActive) mark(id); },
        });
    });

    // glide there, so the camera travels through the room instead of jumping
    document.querySelectorAll<HTMLAnchorElement>('.chapters-nav a, .cue, .brand, .footer a').forEach((a) => {
        a.addEventListener('click', (e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; // new tab, as usual
            const target = document.querySelector<HTMLElement>(a.hash);
            if (!target) return;
            e.preventDefault();
            setOpen(false);
            if (location.hash !== a.hash) history.pushState(null, '', a.hash);
            target.tabIndex = -1;
            target.focus({ preventScroll: true });
            glideTo(target, reduceMotion);
        });
    });
}
