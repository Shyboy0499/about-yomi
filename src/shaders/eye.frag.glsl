// Yomi's blue eye (and the human's brown ones): a procedural iris under a glossy cornea.
uniform float uPupil;
uniform float uPupilTall;  // the pupil's height: tall for a cat, round for a person
uniform float uIrisSize;   // the iris radius, as an angle from the centre of the eye
uniform vec3 uSclera;
uniform vec3 uIrisInner;
uniform vec3 uIrisOuter;
uniform vec3 uLimbus;
uniform vec3 uLightDir;
uniform vec3 uLightColor;

varying vec3 vLocal;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;

float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}
float noise2(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y);
}

void main() {
    vec3 p = normalize(vLocal);
    float theta = acos(clamp(p.z, -1.0, 1.0));   // 0 at the centre of the eye
    float t = theta / uIrisSize;                  // 1 at the edge of the iris
    float ang = atan(p.y, p.x);

    // iris: pale centre, deeper rim, radial fibres
    float fib = noise2(vec2(ang * 10.0, t * 3.0)) * 0.6 + noise2(vec2(ang * 31.0, t * 9.0)) * 0.4;
    vec3 iris = mix(uIrisInner, uIrisOuter, smoothstep(0.25, 1.0, t));
    iris *= 0.78 + 0.42 * fib;
    iris = mix(iris, uLimbus, smoothstep(0.8, 1.0, t));

    // pupil: an upright oval that widens with uPupil
    vec2 planar = vec2(cos(ang), sin(ang)) * t;
    float pr = length(vec2(planar.x / mix(0.16, 0.58, uPupil), planar.y / uPupilTall));
    vec3 col = mix(vec3(0.006, 0.006, 0.01), iris, smoothstep(0.96, 1.06, pr));
    col = mix(col, uSclera, smoothstep(1.0, 1.08, t)); // the sclera

    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    col *= 0.45 + 0.55 * max(dot(N, uLightDir) * 0.5 + 0.5, 0.0);

    // cornea: a sharp catchlight, a softer window glint and a fresnel sheen
    vec3 R = reflect(-V, N);
    float spec = pow(max(dot(R, uLightDir), 0.0), 220.0) * 4.0;
    spec += pow(max(dot(R, normalize(uLightDir + vec3(0.35, 0.25, 0.1))), 0.0), 36.0) * 0.25;
    float fres = pow(1.0 - max(dot(N, V), 0.0), 4.0);
    col += uLightColor * spec + fres * 0.1;

    // two big sparkles that always face the camera, as in a cartoon
    vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    float s1 = smoothstep(0.962, 0.972, dot(N, normalize(V + camUp * 0.5 - camRight * 0.38)));
    float s2 = smoothstep(0.986, 0.991, dot(N, normalize(V - camUp * 0.32 + camRight * 0.3)));
    col = mix(col, vec3(1.0), max(s1, s2 * 0.9));

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}
