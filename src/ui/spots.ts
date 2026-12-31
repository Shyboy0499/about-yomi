// Touch points: small rings that sit on the things you can play with (the telly, the fairy
// lights, the pom-pom, Yomi). Each is a real button, so a keyboard reaches it in reading order,
// and a fine line runs back to the caption that mentions it. They come and go with their chapter.

import * as THREE from 'three';

export interface SpotDef {
    /** its chapter: the button lives in that section, so Tab reaches it in reading order */
    section: HTMLElement;
    /** the chapter's place on the camera tour */
    index: number;
    label: string | (() => string);
    /** where it sits (world), asked every frame */
    at: (out: THREE.Vector3) => THREE.Vector3;
    /** what pressing it does; without one it is only a marker for the caption's line */
    act?: () => void;
    /** for things that are on or off */
    pressed?: () => boolean;
    /** shown only while this holds */
    ready?: () => boolean;
    /** the caption's line ends here (one per chapter) */
    line?: boolean;
    /** the things it stands for, in the pointer's terms (cat, owner, tv, house, toy), so the hover tip doesn't repeat it */
    kind?: string[];
}

export interface SpotOptions {
    /** a touch point was reached with the keyboard while its chapter is elsewhere: go there */
    reach?: (section: HTMLElement) => void;
}

interface Spot extends SpotDef {
    el: HTMLElement;
    labelEl: HTMLElement | null;
    labelW: number;
    card: HTMLElement | null;
    side: string;
    shown: number;
    text: string;
    world: THREE.Vector3;
    screen: THREE.Vector3;
    x: number;
    y: number;
    visible: boolean;
}

const SVG = 'http://www.w3.org/2000/svg';

/** a patch of screen a line must not cross (CSS px) */
export interface Circle { x: number; y: number; r: number }

/** whether the line x0,y0 → x1,y1 → x2,y2 runs through any of the circles, away from its end at ex,ey */
function crosses(avoid: Circle[], x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, ex: number, ey: number) {
    const pts = [x0, y0, x1, y1, x2, y2];
    for (let i = 0; i < 4; i += 2) {
        const ax = pts[i], ay = pts[i + 1], bx = pts[i + 2], by = pts[i + 3];
        const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 8));
        for (let k = 0; k <= steps; k++) {
            const x = ax + ((bx - ax) * k) / steps, y = ay + ((by - ay) * k) / steps;
            if (Math.hypot(x - ex, y - ey) < 36) continue; // the last stretch may land on the thing itself
            for (const c of avoid) if ((x - c.x) ** 2 + (y - c.y) ** 2 < c.r * c.r) return true;
        }
    }
    return false;
}
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export function buildSpots(defs: SpotDef[], layer: SVGSVGElement, options: SpotOptions = {}) {
    const textOf = (d: SpotDef) => (typeof d.label === 'function' ? d.label() : d.label);
    const spots: Spot[] = defs.map((d) => {
        const el = document.createElement(d.act ? 'button' : 'span');
        el.className = d.act ? 'spot' : 'spot marker';
        let labelEl: HTMLElement | null = null;
        if (d.act) {
            (el as HTMLButtonElement).type = 'button';
            el.innerHTML = '<span class="spot-ring" aria-hidden="true"></span><span class="spot-label"></span>';
            labelEl = el.querySelector('.spot-label');
            labelEl!.textContent = textOf(d); // named from the start, for the keyboard and screen readers
            if (d.pressed) el.setAttribute('aria-pressed', String(d.pressed()));
            el.addEventListener('click', (e) => {
                e.stopPropagation();
                d.act!();
                el.classList.add('used');
            });
        } else {
            el.setAttribute('aria-hidden', 'true');
            el.innerHTML = '<span class="spot-ring"></span>';
        }
        d.section.append(el);
        return {
            ...d, el, labelEl, labelW: 0, card: d.section.querySelector<HTMLElement>('.card'), side: '',
            shown: -1, text: '', world: new THREE.Vector3(), screen: new THREE.Vector3(), x: 0, y: 0, visible: false,
        };
    });
    // every touch point stays in the Tab order; reached from another chapter, it takes you to its own
    for (const s of spots) {
        if (!s.act) continue;
        s.el.addEventListener('focus', () => { if (!s.visible) options.reach?.(s.section); });
    }

    // one line per chapter, from the edge of its caption to the thing it talks about
    const lines = spots.filter((s) => s.line).map((s) => {
        const path = document.createElementNS(SVG, 'path');
        const dot = document.createElementNS(SVG, 'circle');
        dot.setAttribute('r', '2.5');
        layer.append(path, dot);
        return { spot: s, card: s.card, path, dot, shown: -1 };
    });

    return {
        /** whether a touch point for this kind of thing is on screen with its label showing */
        labelShowing(kind: string) {
            return spots.some((s) => !!s.kind?.includes(kind) && s.visible && s.shown > 0.5 && !s.el.classList.contains('used'));
        },
        /** T: where along the tour the camera is; W, H: the viewport */
        update(T: number, camera: THREE.PerspectiveCamera, W: number, H: number, avoid: Circle[] = []) {
            for (const s of spots) {
                const near = clamp01(1 - (Math.abs(T - s.index) - 0.12) / 0.3);
                let k = near * near * (3 - 2 * near);
                if (k > 0 && s.ready && !s.ready()) k = 0;
                if (k > 0) {
                    s.at(s.world);
                    s.screen.copy(s.world).project(camera);
                    if (s.screen.z > 1) k = 0;
                    s.x = (s.screen.x * 0.5 + 0.5) * W;
                    s.y = (-s.screen.y * 0.5 + 0.5) * H;
                    if (s.x < 8 || s.x > W - 8 || s.y < 64 || s.y > H - 8) k = 0;
                }
                const visible = k > 0.05;
                if (visible !== s.visible) {
                    s.visible = visible;
                    s.el.classList.toggle('on', visible);
                }
                if (visible) {
                    s.el.style.transform = `translate3d(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px, 0)`;
                    if (s.labelEl) {
                        const text = typeof s.label === 'function' ? s.label() : s.label;
                        if (text !== s.text) { s.text = text; s.labelEl.textContent = text; s.labelW = s.labelEl.offsetWidth; }
                        // the label faces away from its caption, so it never sits on the line; failing that, any
                        // side that keeps it on screen and off Yomi's face
                        const r = s.card?.getBoundingClientRect();
                        const beside = r && r.width > 0 && (s.x > r.right || s.x < r.left);
                        const first = beside ? (r!.left + r!.width / 2 < s.x ? 'right' : 'left') : s.x > W * 0.55 ? 'left' : 'right';
                        const order = [first, first === 'right' ? 'left' : 'right', 'above', 'below'];
                        const w = s.labelW, h = 30;
                        const box = (side: string): [number, number, number, number] =>
                            side === 'right' ? [s.x + 36, s.y - h / 2, s.x + 36 + w, s.y + h / 2]
                                : side === 'left' ? [s.x - 36 - w, s.y - h / 2, s.x - 36, s.y + h / 2]
                                    : side === 'above' ? [s.x - w / 2, s.y - 26 - h, s.x + w / 2, s.y - 26]
                                        : [s.x - w / 2, s.y + 26, s.x + w / 2, s.y + 26 + h];
                        const fits = (b: number[]) => b[0] > 8 && b[2] < W - 8 && b[1] > 64 && b[3] < H - 8;
                        const clear = (b: number[]) => avoid.every((c) => {
                            const dx = Math.max(b[0] - c.x, 0, c.x - b[2]), dy = Math.max(b[1] - c.y, 0, c.y - b[3]);
                            return dx * dx + dy * dy >= c.r * c.r;
                        });
                        const side = order.find((o) => fits(box(o)) && clear(box(o))) ?? order.find((o) => fits(box(o))) ?? first;
                        if (side !== s.side) {
                            s.side = side;
                            s.el.classList.toggle('flip', side === 'left');
                            s.el.classList.toggle('above', side === 'above');
                            s.el.classList.toggle('below', side === 'below');
                        }
                    }
                    if (s.pressed) s.el.setAttribute('aria-pressed', String(s.pressed()));
                }
                if (Math.abs(k - s.shown) > 0.01) {
                    s.shown = k;
                    s.el.style.opacity = k.toFixed(3);
                }
            }

            for (const l of lines) {
                const s = l.spot;
                const op = l.card ? Number(l.card.style.opacity || '1') : 1;
                const k = s.visible ? Math.min(s.shown, op) : 0;
                if (k <= 0.02 || !l.card) {
                    if (l.shown !== 0) { l.shown = 0; l.path.style.opacity = '0'; l.dot.style.opacity = '0'; }
                    continue;
                }
                const r = l.card.getBoundingClientRect();
                const ring = s.act ? 13 : 6; // stop short of the ring
                let x0: number, y0: number, x1: number, y1: number;
                if (s.x > r.right + 24 || s.x < r.left - 24) {
                    // beside the caption: out of its edge, a short level run, then on to the ring
                    const right = s.x > r.right;
                    x0 = right ? r.right : r.left;
                    y0 = Math.min(r.bottom - 32, Math.max(r.top + 40, s.y));
                    x1 = x0 + (right ? 28 : -28);
                    y1 = y0;
                } else if (s.y < r.top - 24) {
                    // above it (phones): up from the caption's top edge
                    x0 = Math.min(r.right - 32, Math.max(r.left + 32, s.x));
                    y0 = r.top;
                    x1 = x0;
                    y1 = y0 - 22;
                } else {
                    x0 = y0 = x1 = y1 = NaN; // the thing is behind its caption
                }
                const len = Math.hypot(s.x - x1, s.y - y1);
                const x2 = s.x - ((s.x - x1) / len) * ring, y2 = s.y - ((s.y - y1) / len) * ring;
                // a line is a pointer, not a scribble: none at all rather than one drawn across Yomi
                if (Number.isNaN(x0) || crosses(avoid, x0, y0, x1, y1, x2, y2, s.x, s.y)) {
                    if (l.shown !== 0) { l.shown = 0; l.path.style.opacity = '0'; l.dot.style.opacity = '0'; }
                    continue;
                }
                const d = `M${x0.toFixed(1)} ${y0.toFixed(1)}L${x1.toFixed(1)} ${y1.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}`;
                l.path.setAttribute('d', d);
                l.dot.setAttribute('cx', x0.toFixed(1));
                l.dot.setAttribute('cy', y0.toFixed(1));
                if (Math.abs(k - l.shown) > 0.01) {
                    l.shown = k;
                    l.path.style.opacity = l.dot.style.opacity = (k * 0.85).toFixed(3);
                }
            }
        },
    };
}
