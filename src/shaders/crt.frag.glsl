// Yomi TV: the <video> arrives as a VideoTexture; this shader turns the
// flat frames into a warm old CRT (curvature, scanlines, shadow mask,
// colour fringing, rolling bar, static between channels, on-screen display).
uniform sampler2D uVideo;
uniform sampler2D uOsd;
uniform float uOsdAlpha;
uniform float uStatic;
uniform float uPower;
uniform float uTime;
uniform float uReady;
uniform vec2 uRes;

varying vec2 vUv;

#include <yomi_noise>

vec2 barrel(vec2 uv, float k) {
    vec2 c = uv * 2.0 - 1.0;
    c *= 1.0 + k * dot(c, c);
    return c * 0.5 + 0.5;
}

void main() {
    vec2 uv = barrel(vUv, 0.075);
    // power-on: the picture opens out from a bright line
    float open = smoothstep(0.0, 0.6, uPower);
    uv.y = (uv.y - 0.5) / max(open, 0.002) + 0.5;
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
        gl_FragColor = vec4(vec3(0.004), 1.0);
        #include <colorspace_fragment>
        return;
    }

    // a little horizontal jitter, worse with static
    float jitter = (hash12(vec2(floor(uv.y * 240.0), floor(uTime * 30.0))) - 0.5) * (0.0015 + 0.03 * uStatic);
    vec2 suv = uv + vec2(jitter, 0.0);
    float fringe = 0.0018 + 0.006 * uStatic;
    vec3 col;
    col.r = texture2D(uVideo, suv + vec2(fringe, 0.0)).r;
    col.g = texture2D(uVideo, suv).g;
    col.b = texture2D(uVideo, suv - vec2(fringe, 0.0)).b;
    col = mix(vec3(0.02), col, uReady);

    // scanlines, shadow mask, rolling bar
    col *= 0.78 + 0.22 * sin(uv.y * uRes.y * 3.14159);
    float m = mod(gl_FragCoord.x, 3.0);
    col *= vec3(m < 1.0 ? 1.08 : 0.94, m >= 1.0 && m < 2.0 ? 1.08 : 0.94, m >= 2.0 ? 1.08 : 0.94);
    col *= 1.0 + 0.06 * smoothstep(0.92, 1.0, sin((uv.y - uTime * 0.12) * 6.2831));

    // snow
    float snow = hash12(uv * vec2(420.0, 320.0) + fract(uTime * 7.31) * 91.0);
    col = mix(col, vec3(snow) * 0.9, clamp(uStatic + (1.0 - uReady) * 0.65, 0.0, 1.0));

    // on-screen display
    vec4 osd = texture2D(uOsd, uv);
    col = mix(col, osd.rgb, osd.a * uOsdAlpha);

    // tube: vignette, glare and the power line
    vec2 c = uv * 2.0 - 1.0;
    col *= smoothstep(1.25, 0.55, length(c * vec2(0.9, 1.0)));
    col += vec3(0.9, 0.95, 1.0) * 0.05 * smoothstep(0.7, 0.0, length(c - vec2(-0.45, 0.5)));
    col += vec3(1.0) * (1.0 - smoothstep(0.0, 0.06, abs(vUv.y - 0.5))) * (1.0 - open) * uPower * 4.0;
    col *= 1.25 * mix(1.0, 0.0, step(uPower, 0.001));

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}
