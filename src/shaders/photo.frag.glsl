// The photo wall: one shader, five looks. Every frame cross-fades to the
// next photo through a noise dissolve; hovering plays that frame's effect.
uniform sampler2D uTexA;
uniform sampler2D uTexB;
uniform vec2 uSizeA;
uniform vec2 uSizeB;
uniform vec2 uPlane;
uniform float uMix;
uniform float uHover;
uniform vec2 uMouse;
uniform float uTime;
uniform int uMode;
uniform vec3 uGreen;
uniform vec3 uDot;
uniform vec3 uSeal;
uniform vec3 uFawn;
uniform vec3 uCream;
uniform float uLight;

varying vec2 vUv;

#include <yomi_noise>

vec2 cover(vec2 uv, vec2 img) {
    float pa = uPlane.x / uPlane.y, ia = img.x / img.y;
    vec2 s = pa > ia ? vec2(1.0, ia / pa) : vec2(pa / ia, 1.0);
    return (uv - 0.5) * s + 0.5;
}

vec3 photo(vec2 uv) {
    vec3 a = texture2D(uTexA, cover(uv, uSizeA)).rgb;
    if (uMix <= 0.001) return a;
    vec3 b = texture2D(uTexB, cover(uv, uSizeB)).rgb;
    float n = snoise(vec3(uv * 2.6, 1.7)) * 0.5 + 0.5;
    float t = uMix * 1.24 - 0.12;
    float keepA = smoothstep(t - 0.035, t + 0.035, n);
    vec3 col = mix(b, a, keepA);
    float edge = 1.0 - abs(keepA * 2.0 - 1.0);
    return col + edge * vec3(1.0, 0.82, 0.55) * 0.55;
}

float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

vec3 rgb2hsv(vec3 c) {
    vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
    vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
    vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
    float d = q.x - min(q.w, q.y);
    float e = 1.0e-10;
    return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x);
}

void main() {
    vec2 asp = vec2(uPlane.x / uPlane.y, 1.0);
    float spot = (1.0 - smoothstep(0.1, 0.34, distance(vUv * asp, uMouse * asp))) * uHover;
    vec3 col;

    if (uMode == 0) {
        // Liquid: domain-warped flow plus ripples from the pointer
        vec2 uv = vUv;
        float t = uTime * 0.22;
        vec2 warp = vec2(snoise(vec3(uv * 2.4, t)), snoise(vec3(uv * 2.4 + 7.31, t)));
        uv += warp * (0.004 + 0.03 * uHover);
        vec2 d = (uv - uMouse) * asp;
        float r = length(d);
        uv += d / asp * sin(r * 48.0 - uTime * 6.0) * 0.018 * uHover * exp(-r * 4.5);
        col = photo(uv);
    } else if (uMode == 1) {
        // Rug dots: a halftone in the colours of Yomi's rug
        float size = 0.026;
        vec2 g = vUv * asp / size;
        float row = floor(g.y);
        g.x += mod(row, 2.0) * 0.5;
        vec2 cell = floor(g);
        vec2 centre = vec2(cell.x + 0.5 - mod(row, 2.0) * 0.5, cell.y + 0.5) * size / asp;
        float l = luma(photo(centre));
        float r = 0.52 * sqrt(clamp(l * 1.15, 0.0, 1.0));
        float dotMask = 1.0 - smoothstep(r - 0.07, r + 0.07, length(fract(g) - 0.5));
        vec3 ht = mix(uGreen, uDot, dotMask);
        col = mix(ht, photo(vUv), spot);
    } else if (uMode == 2) {
        // Seal point: a duotone from seal brown through fawn to cream
        vec3 c = photo(vUv);
        float l = smoothstep(0.04, 0.92, luma(c));
        vec3 duo = l < 0.5 ? mix(uSeal, uFawn, l * 2.0) : mix(uFawn, uCream, l * 2.0 - 1.0);
        col = mix(duo, c, spot);
    } else if (uMode == 3) {
        // Mosaic: big tiles that resolve into the photo on hover
        float px = mix(0.07, 0.004, smoothstep(0.0, 1.0, uHover));
        vec2 cells = vUv * asp / px;
        vec2 uv = (floor(cells) + 0.5) * px / asp;
        col = photo(uv);
        vec2 f = fract(cells);
        float grout = step(0.06, f.x) * step(0.06, f.y);
        col *= mix(0.86, 1.0, mix(grout, 1.0, smoothstep(0.6, 1.0, uHover)));
    } else {
        // Blue eyes only: everything grey except Yomi's blues
        vec3 c = photo(vUv);
        vec3 hsv = rgb2hsv(c);
        float hue = abs(hsv.x - 0.57);
        float blue = smoothstep(0.1, 0.035, hue) * smoothstep(0.07, 0.2, hsv.y) * smoothstep(0.1, 0.25, hsv.z);
        vec3 grey = vec3(luma(c)) * vec3(1.0, 0.98, 0.95);
        col = mix(grey, c * 1.12, max(blue, smoothstep(0.0, 1.0, uHover)));
    }

    // print finish: soft vignette, a little grain, room light
    float vig = smoothstep(0.95, 0.35, length((vUv - 0.5) * vec2(1.0, 0.9)));
    col *= mix(0.82, 1.0, vig);
    col += (hash12(vUv * 900.0 + uTime) - 0.5) * 0.025;
    col *= uLight * (1.0 + 0.06 * uHover);

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}
