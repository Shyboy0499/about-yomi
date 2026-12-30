// The room's thermostat: a round dial you turn by dragging (up or right makes it warmer, as
// turning a real one clockwise would) or with the arrow keys. It is a slider to assistive tech,
// with the temperature as its value.

const WARM = 28, COLD = 8; // °C at each end of the dial

export function buildDial(el: HTMLElement, onChange: (cold: number) => void, start = 0.5) {
    const readout = el.querySelector<HTMLElement>('.dial-value')!;
    let v = start;
    const degrees = () => Math.round(WARM + (COLD - WARM) * v);
    const set = (next: number, announce = true) => {
        v = Math.min(1, Math.max(0, next));
        const t = degrees();
        el.style.setProperty('--turn', `${(135 - v * 270).toFixed(1)}deg`);
        el.style.setProperty('--chill', v.toFixed(3));
        readout.textContent = `${t}°`;
        el.setAttribute('aria-valuenow', String(t));
        el.setAttribute('aria-valuetext', `${t} degrees, ${v < 0.33 ? 'warm' : v > 0.66 ? 'cold' : 'mild'}`);
        if (announce) onChange(v);
    };
    set(start, false);

    let drag: { id: number; x: number; y: number; v: number } | null = null;
    el.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        drag = { id: e.pointerId, x: e.clientX, y: e.clientY, v };
        el.setPointerCapture(e.pointerId);
        el.classList.add('turning');
        e.preventDefault();
    });
    el.addEventListener('pointermove', (e) => {
        if (!drag || e.pointerId !== drag.id) return;
        set(drag.v - ((e.clientX - drag.x) - (e.clientY - drag.y)) / 180);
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
