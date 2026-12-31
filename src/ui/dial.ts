// The room's thermostat: a round dial you turn like a real one, by dragging round its middle
// (clockwise is warmer), or with the arrow keys. It is a slider to assistive tech, with the
// temperature as its value.

const WARM = 28, COLD = 8; // °C at each end of the dial

export function buildDial(el: HTMLElement, onChange: (cold: number) => void, start = 0.5, onNotch?: () => void) {
    const readout = el.querySelector<HTMLElement>('.dial-value')!;
    let v = start;
    let shown = -1;
    let drag: { id: number; x: number; y: number; cx: number; cy: number; a: number; touch: boolean } | null = null;
    const degrees = () => Math.round(WARM + (COLD - WARM) * v);
    const set = (next: number, announce = true) => {
        v = Math.min(1, Math.max(0, next));
        const t = degrees();
        // each whole degree is a notch you can hear (with the sound on) and, turning by finger, feel
        if (announce && t !== shown && shown !== -1) {
            onNotch?.();
            if (drag?.touch) navigator.vibrate?.(3);
        }
        shown = t;
        el.style.setProperty('--turn', `${(135 - v * 270).toFixed(1)}deg`);
        el.style.setProperty('--chill', v.toFixed(3));
        readout.textContent = `${t}°`;
        el.setAttribute('aria-valuenow', String(t));
        el.setAttribute('aria-valuetext', `${t} degrees, ${v < 0.33 ? 'warm' : v > 0.66 ? 'cold' : 'mild'}`);
        if (announce) onChange(v);
    };
    set(start, false);

    // turning: the pointer's angle round the middle moves the bead with it, 270 degrees end to end.
    // Close to the middle the angle jumps about, so there a plain drag (up or right is warmer) takes over.
    const SWEEP = Math.PI * 1.5;
    el.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        const r = el.getBoundingClientRect();
        const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        drag = { id: e.pointerId, x: e.clientX, y: e.clientY, cx, cy, a: Math.atan2(e.clientY - cy, e.clientX - cx), touch: e.pointerType === 'touch' };
        el.setPointerCapture(e.pointerId);
        el.classList.add('turning');
        e.preventDefault();
    });
    el.addEventListener('pointermove', (e) => {
        if (!drag || e.pointerId !== drag.id) return;
        const a = Math.atan2(e.clientY - drag.cy, e.clientX - drag.cx);
        if (Math.hypot(e.clientX - drag.cx, e.clientY - drag.cy) > 14) {
            let da = a - drag.a;
            if (da > Math.PI) da -= Math.PI * 2;
            else if (da < -Math.PI) da += Math.PI * 2;
            set(v - da / SWEEP); // clockwise on screen is warmer
        } else {
            set(v - ((e.clientX - drag.x) - (e.clientY - drag.y)) / 180);
        }
        drag.a = a;
        drag.x = e.clientX;
        drag.y = e.clientY;
    });
    const end = (e: PointerEvent) => {
        if (!drag || e.pointerId !== drag.id) return;
        drag = null;
        el.classList.remove('turning');
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('keydown', (e) => {
        const step = 1 / (WARM - COLD);
        const to: Record<string, number> = {
            ArrowUp: v - step, ArrowRight: v - step, ArrowDown: v + step, ArrowLeft: v + step,
            PageUp: v - step * 5, PageDown: v + step * 5, Home: 1, End: 0,
        };
        if (!(e.key in to)) return;
        e.preventDefault();
        set(to[e.key]);
    });
}
