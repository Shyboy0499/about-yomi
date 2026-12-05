// A human eye: a brown iris seen through a clear, curved cornea, a soft white,
// and the shadow the lids cast on both.
uniform vec3 uLightDir;
uniform vec3 uLightColor;
uniform vec3 uAmbient;
uniform vec3 uIrisInner;
uniform vec3 uIrisOuter;
uniform vec3 uLimbus;
uniform float uPupil;
uniform mat3 uToSocket;   // ball space -> socket space, where the lids live
uniform float uLidUp;     // the lid edges' elevation in the socket
uniform float uLidDown;

varying vec3 vLocal;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vViewLocal;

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

const float IRIS = 0.5; // the iris's angular radius on the ball

void main() {
    vec3 p = normalize(vLocal);
    vec3 Vl = normalize(vViewLocal);
    float theta = acos(clamp(p.z, -1.0, 1.0));

    // look through the cornea: bend the view ray and find where it meets the flat iris behind
    vec2 ip = p.xy;
    float zi = cos(IRIS) - 0.03;
    if (theta < IRIS + 0.06) {
        vec3 rd = refract(-Vl, p, 1.0 / 1.376);
        float t = (zi - p.z) / min(rd.z, -0.25);
        ip = (p + rd * t).xy;
    }
    float rr = length(ip) / sin(IRIS);
    float ang = atan(ip.y, ip.x);

    // the iris: radial fibres, a paler ring around the pupil, a few darker crypts, a dark rim
    float fib = noise2(vec2(ang * 15.0, rr * 4.0)) * 0.55 + noise2(vec2(ang * 47.0, rr * 12.0)) * 0.45;
    vec3 iris = mix(uIrisInner, uIrisOuter, smoothstep(0.3, 1.0, rr));
    iris *= 0.7 + 0.55 * fib;
    float collar = smoothstep(0.36, 0.44, rr) * (1.0 - smoothstep(0.46, 0.58, rr));
    iris = mix(iris, uIrisInner * 1.3, collar * 0.4);
    float crypt = smoothstep(0.6, 0.72, noise2(vec2(ang * 8.0, rr * 6.0))) * smoothstep(0.45, 0.6, rr) * (1.0 - smoothstep(0.82, 0.92, rr));
    iris *= 1.0 - crypt * 0.4;
    iris = mix(iris, uLimbus, smoothstep(0.8, 1.0, rr));
    iris = mix(vec3(0.012, 0.009, 0.008), iris, smoothstep(uPupil - 0.02, uPupil + 0.025, rr));

    // the white: never pure white, a little warmer towards the corners
    vec3 sclera = vec3(0.84, 0.8, 0.77);
    sclera = mix(sclera, vec3(0.8, 0.6, 0.56), smoothstep(0.9, 1.55, theta) * 0.45);
    vec3 col = mix(iris, sclera, smoothstep(IRIS - 0.012, IRIS + 0.03, theta));

    // the lids' shadow
    vec3 sp = uToSocket * p;
    float below = -(sp.y * cos(uLidUp) - sp.z * sin(uLidUp));
    float above = sp.y * cos(uLidDown) - sp.z * sin(uLidDown);
    float occ = mix(0.22, 1.0, smoothstep(0.0, 0.34, below)) * mix(0.5, 1.0, smoothstep(0.0, 0.2, above));
    occ *= mix(0.55, 1.0, 1.0 - smoothstep(0.5, 0.95, abs(sp.x)));

    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float NL = max(dot(N, uLightDir), 0.0);
    vec3 lit = col * (uAmbient + uLightColor * (0.25 + 0.75 * NL)) * occ;

    // the cornea: a sharp glint of the light, a soft one of the room, and a wet sheen at the edges
    vec3 R = reflect(-V, N);
    float cornea = 1.0 - smoothstep(IRIS, IRIS + 0.1, theta);
    float glint = pow(max(dot(R, uLightDir), 0.0), 1200.0) * 5.0;
    float soft = pow(max(dot(R, normalize(uLightDir + vec3(0.0, 0.6, 0.2))), 0.0), 40.0) * 0.08;
    float fres = pow(1.0 - max(dot(N, V), 0.0), 5.0) * 0.2;
    lit += (uLightColor * glint * mix(0.35, 1.0, cornea) + vec3(soft + fres)) * occ;
    vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    float catch1 = smoothstep(0.9968, 0.9986, dot(N, normalize(V + camUp * 0.3 - camRight * 0.22)));
    lit += vec3(catch1 * 0.6) * smoothstep(0.3, 0.6, occ);

    gl_FragColor = vec4(lit, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}
