// ---------------------------------------------------------------------------
// Yomi's Adventure: page behaviour. Content comes from yomi.js; the drawing of
// Yomi comes from cat.js. No libraries, no build step.
// ---------------------------------------------------------------------------
import { yomi } from './yomi.js';
import { catSVG, icons } from './cat.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

// ---------- small helpers ----------
const escapeHTML = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isBlank = (s) => /^\[.*\]$/.test(String(s).trim());
/** Text from yomi.js; "[like this]" becomes a dotted fill-me-in blank. */
const fill = (s) => (isBlank(s)
    ? `<span class="blank" title="Fill this in yomi.js">${escapeHTML(String(s).trim().slice(1, -1))}</span>`
    : escapeHTML(s));
const pad = (n) => String(n).padStart(2, '0');
const rand = (a, b) => a + Math.random() * (b - a);

function shade(hex, amount) {
    const n = parseInt(hex.replace('#', ''), 16);
    const ch = (v) => Math.max(0, Math.min(255, Math.round(v * (1 + amount))));
    const r = ch(n >> 16), g = ch((n >> 8) & 255), b = ch(n & 255);
    return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

const store = {
    get(key, fallback) { try { const v = localStorage.getItem(key); return v === null ? fallback : v; } catch { return fallback; } },
    set(key, value) { try { localStorage.setItem(key, value); } catch { /* private mode: fine */ } },
};

// ---------- 1. colours, names and text ----------
function applyLook() {
    const L = yomi.look || {};
    const root = document.documentElement.style;
    if (L.fur) {
        root.setProperty('--fur', L.fur);
        root.setProperty('--fur-shade', shade(L.fur, -0.12));
        root.setProperty('--fur-line', shade(L.fur, -0.22));
    }
    for (const k of ['markings', 'chest', 'eyes', 'nose']) if (L[k]) root.setProperty(`--${k}`, L[k]);
}

function renderText() {
    $$('[data-name]').forEach((el) => { el.textContent = yomi.name; });
    document.title = `${yomi.name}'s Adventure`;
    $$('[data-icon]').forEach((el) => { el.innerHTML = icons[el.dataset.icon] || ''; });

    $('#tagline').textContent = yomi.tagline;
    $('#bio').innerHTML = yomi.bio.map((p) => `<p>${fill(p)}</p>`).join('');
    $('#signature').innerHTML = fill(yomi.signatureMove);

    // Ticker
    const words = ['naps', 'snacks', 'zoomies', 'chin scratches', 'sunbeams', 'cardboard boxes', '3am sprints', 'slow blinks', 'window watching'];
    const run = words.map((w) => `<span>${w}</span>`).join('');
    $('#ticker').innerHTML = run + run;

    // Passport
    const fields = [['Name', yomi.name], ...yomi.passport];
    $('#pp-fields').innerHTML = fields.map(([k, v], i) =>
        `<span class="pp-field${i === 0 ? ' name' : ''}"><small>${escapeHTML(k)}</small><span>${fill(v)}</span></span>`).join('');
    const mrzName = yomi.name.toUpperCase().replace(/[^A-Z]/g, '');
    $('#pp-mrz').textContent = `P<CAT<${mrzName}<<THE<GOOD<KITTY<<<<<<<<<<<<<<<<<<<<<<`.slice(0, 44);
    $('#stats').innerHTML = yomi.stats.map(([k, v]) =>
        `<span class="stat"><span>${escapeHTML(k)}</span><span class="stat-bar"><i style="--v:${Number(v)}"></i></span><b>${Number(v)}</b></span>`).join('');

    // Day
    $('#day-list').innerHTML = yomi.day.map((d, i) => `
        <li class="day-card ${escapeHTML(d.id)}" data-reveal style="--d:${i * 0.1}s">
            <span class="day-time">${escapeHTML(d.time)}</span>
            <div class="day-art">${icons[d.id] || ''}</div>
            <h3>${fill(d.title)}</h3>
            <p>${fill(d.text)}</p>
        </li>`).join('');
    $('#trail').innerHTML = Array.from({ length: 18 }, () => `<span class="print">${icons.paw}</span>`).join('');

    // Favourites
    $('#fav-grid').innerHTML = yomi.favourites.map((f, i) => `
        <li class="fav" data-reveal style="--d:${i * 0.08}s">
            <div class="fav-icon">${icons[f.icon] || icons.paw}</div>
            <small>${escapeHTML(f.label)}</small>
            <strong>${fill(f.value)}</strong>
        </li>`).join('');

    // Little cats used as placeholders and in the letter
    $('#pp-photo').innerHTML = catSVG('pp', { head: true });
    $('#letter-cat').innerHTML = catSVG('lt', { head: true });
}

// ---------- 2. the hero cat: eyes, blinks, petting ----------
const heroHolder = $('#hero-cat');
heroHolder.innerHTML = catSVG('hero');
const cat = $('.cat', heroHolder);
const pupils = $$('.pupil', cat);
const eyes = $$('.eye', cat);
const head = $('.head', cat);

let pointer = { x: innerWidth * 0.5, y: innerHeight * 0.4, active: false };
let heroVisible = true;

function lookAt() {
    if (!heroVisible) return;
    eyes.forEach((eye, i) => {
        const r = eye.getBoundingClientRect();
        const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        const dx = pointer.x - cx, dy = pointer.y - cy;
        const d = Math.hypot(dx, dy) || 1;
        const reach = Math.min(1, d / 260);
        pupils[i].style.transform = `translate(${(dx / d) * 8.5 * reach}px, ${(dy / d) * 4.5 * reach}px)`;
    });
    const hr = heroHolder.getBoundingClientRect();
    const tilt = Math.max(-1, Math.min(1, (pointer.x - (hr.left + hr.width / 2)) / (hr.width * 1.4)));
    if (!cat.classList.contains('purr')) head.style.transform = `rotate(${tilt * 6}deg)`;
}

function blink() {
    cat.classList.add('blink');
    setTimeout(() => cat.classList.remove('blink'), 140);
    if (Math.random() < 0.25) setTimeout(() => { cat.classList.add('blink'); setTimeout(() => cat.classList.remove('blink'), 130); }, 260);
    setTimeout(blink, rand(2400, 5600));
}
function twitch() {
    const ear = $(Math.random() < 0.5 ? '.ear-l' : '.ear-r', cat);
    ear.classList.remove('twitch'); void ear.getBBox(); ear.classList.add('twitch');
    setTimeout(() => ear.classList.remove('twitch'), 520);
    setTimeout(twitch, rand(4000, 9000));
}
if (!reduceMotion) { setTimeout(blink, 1800); setTimeout(twitch, 3200); }

// Petting
let pets = parseInt(store.get('yomi-pets', '0'), 10) || 0;
const chip = $('#pet-chip');
function showPets() {
    $('#pet-count').textContent = pets;
    $('#pet-total').textContent = pets;
}
showPets();

const bubble = $('#bubble');
const heartsLayer = $('#hearts');
let bubbleTimer, happyTimer, lineIndex = -1;

function pet(clientX, clientY) {
    pets += 1;
    store.set('yomi-pets', String(pets));
    showPets();
    chip.classList.remove('bump'); void chip.offsetWidth; chip.classList.add('bump');
    $('#hint').classList.add('gone');

    // Happy face + purr
    cat.classList.remove('purr'); void cat.getBBox();
    cat.classList.add('happy', 'purr');
    head.style.transform = '';
    clearTimeout(happyTimer);
    happyTimer = setTimeout(() => cat.classList.remove('happy', 'purr'), 1300);

    // Say something (never the same line twice in a row)
    let next = Math.floor(Math.random() * yomi.petLines.length);
    if (next === lineIndex) next = (next + 1) % yomi.petLines.length;
    lineIndex = next;
    bubble.textContent = pets === 1 ? 'oh! hello ♥' : (pets % 25 === 0 ? `${pets} pets?! you're the best` : yomi.petLines[next]);
    bubble.classList.add('show');
    clearTimeout(bubbleTimer);
    bubbleTimer = setTimeout(() => bubble.classList.remove('show'), 1600);

    // Hearts, from where the tap landed
    const box = heartsLayer.getBoundingClientRect();
    const x = clientX - box.left, y = clientY - box.top;
    const count = reduceMotion ? 1 : 5;
    for (let i = 0; i < count; i++) {
        const h = document.createElement('span');
        h.className = 'heart';
        h.innerHTML = icons.heart;
        h.style.left = `${x + rand(-24, 24)}px`;
        h.style.top = `${y + rand(-10, 10)}px`;
        h.style.setProperty('--dx', `${rand(-70, 70)}px`);
        h.style.setProperty('--rot', `${rand(-30, 30)}deg`);
        h.style.animationDelay = `${i * 0.06}s`;
        h.style.color = ['#ef6b80', '#f59fb0', '#e0566d', '#ff8fa3'][i % 4];
        heartsLayer.appendChild(h);
        setTimeout(() => h.remove(), 1600 + i * 60);
    }
}
function petCentre() {
    const r = $('.head', cat).getBoundingClientRect();
    pet(r.left + r.width / 2, r.top + r.height * 0.35);
}

heroHolder.addEventListener('click', (e) => pet(e.clientX, e.clientY));
heroHolder.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); petCentre(); } });
$('#pet-button').addEventListener('click', petCentre);
chip.addEventListener('click', () => {
    const hero = $('#hero');
    if (hero.getBoundingClientRect().bottom < 120) {
        hero.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth' });
        setTimeout(petCentre, 700);
    } else {
        petCentre();
    }
});

// ---------- 3. the 3D tilt on the hero stage ----------
const stage = $('#stage');
const tilt = { x: 0, y: 0, tx: 0, ty: 0 };
let t0 = performance.now();

addEventListener('pointermove', (e) => {
    pointer = { x: e.clientX, y: e.clientY, active: true };
    if (finePointer) {
        tilt.tx = (e.clientX / innerWidth - 0.5) * 2;
        tilt.ty = (e.clientY / innerHeight - 0.5) * 2;
    }
}, { passive: true });
addEventListener('pointerdown', (e) => { pointer = { x: e.clientX, y: e.clientY, active: true }; }, { passive: true });

function frame(now) {
    if (heroVisible) {
        if (!finePointer && !reduceMotion) {
            // No mouse: drift gently instead
            const t = (now - t0) / 1000;
            tilt.tx = Math.sin(t * 0.6) * 0.45;
            tilt.ty = Math.cos(t * 0.45) * 0.3;
        }
        tilt.x += (tilt.tx - tilt.x) * 0.08;
        tilt.y += (tilt.ty - tilt.y) * 0.08;
        if (!reduceMotion) {
            stage.style.setProperty('--ry', `${tilt.x * 9}deg`);
            stage.style.setProperty('--rx', `${-tilt.y * 7}deg`);
        }
        lookAt();
    }
    requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

new IntersectionObserver(([entry]) => { heroVisible = entry.isIntersecting; }).observe($('#hero'));

// ---------- 4. passport flip ----------
const passport = $('#passport');
passport.addEventListener('click', () => {
    const on = passport.getAttribute('aria-pressed') !== 'true';
    passport.setAttribute('aria-pressed', String(on));
});

// ---------- 5. scroll reveals, paw trail, active nav ----------
const revealer = new IntersectionObserver((entries) => {
    entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); revealer.unobserve(e.target); } });
}, { rootMargin: '0px 0px -10% 0px', threshold: 0.12 });
function observeReveals(root = document) { $$('[data-reveal]:not(.in)', root).forEach((el) => revealer.observe(el)); }

const trail = $('#trail');
const daySection = $('#day');
function updateTrail() {
    const r = daySection.getBoundingClientRect();
    const p = Math.max(0, Math.min(1, (innerHeight * 0.85 - r.top) / (r.height * 0.75)));
    const prints = trail.children;
    const lit = Math.round(p * prints.length);
    for (let i = 0; i < prints.length; i++) prints[i].classList.toggle('on', i < lit);
}

const navLinks = $$('.nav-links a');
const sections = navLinks.map((a) => $(a.getAttribute('href')));
function updateNav() {
    let current = -1;
    sections.forEach((s, i) => { if (s && s.getBoundingClientRect().top < innerHeight * 0.45) current = i; });
    navLinks.forEach((a, i) => a.classList.toggle('active', i === current));
}
let scrollQueued = false;
addEventListener('scroll', () => {
    if (scrollQueued) return;
    scrollQueued = true;
    requestAnimationFrame(() => { scrollQueued = false; updateTrail(); updateNav(); });
}, { passive: true });

// ---------- 6. photos ----------
const exts = yomi.photos.extensions || ['jpg', 'png'];
function loadImage(src) {
    return new Promise((resolve) => {
        const img = new Image();
        img.decoding = 'async';
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = src;
    });
}
async function findPhoto(base) {
    for (const ext of exts) {
        const img = await loadImage(`${base}.${ext}`);
        if (img) return img;
    }
    return null;
}

const wall = $('#wall');
const photos = []; // { src, caption, n }
const tilts = [-3, 2, -1.5, 3, -2.5, 1, -0.5, 2.5];

function addTilt(el) {
    if (!finePointer || reduceMotion) return;
    el.addEventListener('pointermove', (e) => {
        const r = el.getBoundingClientRect();
        el.style.setProperty('--ty', `${((e.clientX - r.left) / r.width - 0.5) * 14}deg`);
        el.style.setProperty('--tx', `${-((e.clientY - r.top) / r.height - 0.5) * 14}deg`);
    });
    el.addEventListener('pointerleave', () => { el.style.setProperty('--tx', '0deg'); el.style.setProperty('--ty', '0deg'); });
}

async function buildWall() {
    const total = yomi.photos.count;
    const slots = [];
    for (let i = 1; i <= total; i++) {
        const fig = document.createElement('figure');
        fig.className = 'polaroid' + (i % 5 === 1 ? ' tape' : '');
        fig.style.setProperty('--r', `${tilts[i % tilts.length]}deg`);
        fig.hidden = true;
        wall.appendChild(fig);
        slots.push(fig);
    }

    // Load a few at a time, in order, so the wall fills top-down.
    let loaded = 0, next = 0;
    const appear = new IntersectionObserver((entries) => {
        entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); appear.unobserve(e.target); } });
    }, { rootMargin: '0px 0px -5% 0px' });

    async function worker() {
        while (next < total) {
            const i = next++;
            const n = pad(i + 1);
            const img = await findPhoto(`images/${n}`);
            const fig = slots[i];
            if (!img) { fig.remove(); continue; }
            loaded++;
            const caption = yomi.photos.captions?.[n] || '';
            img.alt = caption || `${yomi.name}, photo ${n}`;
            img.loading = 'lazy';
            fig.innerHTML = `<button class="ph" type="button" aria-label="Open photo ${n}"></button>${caption ? `<figcaption>${escapeHTML(caption)}</figcaption>` : '<figcaption>&nbsp;</figcaption>'}`;
            $('.ph', fig).appendChild(img);
            fig.dataset.n = n;
            fig.hidden = false;
            appear.observe(fig);
            addTilt(fig);
        }
    }
    await Promise.all(Array.from({ length: 6 }, worker));

    // Keep the lightbox order the same as the wall order.
    $$('.polaroid[data-n]', wall).forEach((fig) => {
        const img = $('img', fig);
        const index = photos.length;
        photos.push({ src: img.currentSrc || img.src, caption: yomi.photos.captions?.[fig.dataset.n] || '', n: fig.dataset.n });
        $('.ph', fig).addEventListener('click', () => openLightbox(index));
    });

    if (loaded === 0) showPlaceholders();
    return photos;
}

function showPlaceholders() {
    $('#photo-note').textContent = 'Photos are on their way. Here is a sneak peek of the frames.';
    const tints = ['#cfe9e5', '#fde4cf', '#d9d0f3', '#fbedb8', '#f5c4c6', '#d4ece7', '#f7c6a3', '#e7e1d7'];
    const ratios = [1, 1.3, 0.8, 1.15, 0.9, 1.25, 1, 0.85];
    const notes = ['first day home', 'nap no. 4,182', 'caught mid-zoom', 'box: claimed', 'the slow blink', 'sunbeam o’clock', 'judging you'];
    wall.innerHTML = `<div class="wall-empty"><strong>Photos coming soon</strong>Put Yomi’s photos in <code>images/</code> named <code>01.jpg</code> to <code>${pad(yomi.photos.count)}.jpg</code> and they’ll appear here as polaroids.</div>` +
        notes.map((note, i) => `
        <figure class="polaroid placeholder${i % 3 === 0 ? ' tape' : ''}" style="--r:${tilts[i]}deg; --tint:${tints[i]}; --ar:${ratios[i]}">
            ${i % 2 === 0 ? `<span class="ph">${catSVG(`ph${i}`, { head: true })}</span>` : `<span class="ph paw">${icons.paw}</span>`}
            <figcaption>${note}</figcaption>
        </figure>`).join('');
    $$('.polaroid', wall).forEach((p) => { addTilt(p); p.classList.add('in'); });
}

// Lightbox
const lb = $('#lightbox');
const lbImg = $('#lb-img');
let lbIndex = 0, lastFocus = null;
function showPhoto(i) {
    lbIndex = (i + photos.length) % photos.length;
    const p = photos[lbIndex];
    lbImg.style.animation = 'none'; void lbImg.offsetWidth; lbImg.style.animation = '';
    lbImg.src = p.src;
    lbImg.alt = p.caption || `${yomi.name}, photo ${p.n}`;
    $('#lb-caption').textContent = p.caption;
    $('#lb-count').textContent = `${lbIndex + 1} / ${photos.length}`;
}
function openLightbox(i) {
    lastFocus = document.activeElement;
    showPhoto(i);
    lb.hidden = false;
    document.body.style.overflow = 'hidden';
    $('#lb-close').focus();
}
function closeLightbox() {
    lb.hidden = true;
    document.body.style.overflow = '';
    lastFocus?.focus();
}
$('#lb-close').addEventListener('click', closeLightbox);
$('#lb-prev').addEventListener('click', () => showPhoto(lbIndex - 1));
$('#lb-next').addEventListener('click', () => showPhoto(lbIndex + 1));
lb.addEventListener('click', (e) => { if (e.target === lb) closeLightbox(); });
addEventListener('keydown', (e) => {
    if (lb.hidden) return;
    if (e.key === 'Escape') closeLightbox();
    if (e.key === 'ArrowLeft') showPhoto(lbIndex - 1);
    if (e.key === 'ArrowRight') showPhoto(lbIndex + 1);
});
let touchX = null;
lb.addEventListener('touchstart', (e) => { touchX = e.touches[0].clientX; }, { passive: true });
lb.addEventListener('touchend', (e) => {
    if (touchX === null) return;
    const dx = e.changedTouches[0].clientX - touchX;
    if (Math.abs(dx) > 50) showPhoto(lbIndex + (dx < 0 ? 1 : -1));
    touchX = null;
});

// Profile and owner photos
async function loadPortraits(galleryReady) {
    const profile = await findPhoto('images/profile');
    const pp = $('#pp-photo');
    if (profile) { profile.alt = yomi.name; pp.innerHTML = ''; pp.appendChild(profile); }
    else {
        const list = await galleryReady;
        if (list.length) { pp.innerHTML = `<img src="${list[0].src}" alt="${escapeHTML(yomi.name)}">`; }
    }
}
(async () => {
    const owner = await findPhoto('images/owner');
    const box = $('#owner-photo');
    if (owner) { owner.alt = 'The keeper'; box.appendChild(owner); }
    else box.innerHTML = '<span class="placeholder-face">hi!</span>';
})();

// ---------- 7. the envelope ----------
const envelope = $('#envelope');
envelope.addEventListener('click', () => {
    if (envelope.classList.contains('open')) return;
    envelope.classList.add('open');
    envelope.setAttribute('aria-expanded', 'true');
    $('.env-label').textContent = '';
    setTimeout(() => {
        $('#envelope-stage').classList.add('gone');
        const letter = $('#letter');
        letter.hidden = false;
        letter.setAttribute('tabindex', '-1');
        letter.focus({ preventScroll: true });
        letter.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    }, reduceMotion ? 0 : 1100);
});

// ---------- go ----------
applyLook();
renderText();
observeReveals();
updateTrail();
updateNav();
const galleryReady = buildWall();
loadPortraits(galleryReady);
