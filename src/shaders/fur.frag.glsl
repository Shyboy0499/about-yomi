// Seal-point fur. Siamese colouring is temperature-sensitive: pigment only
// forms where the body is cool. Every vertex carries how warm it is (aWarm),
// and uThreshold plays the role of the room temperature.
uniform float uThreshold;
uniform float uDensity;
uniform vec3 uCream;
uniform vec3 uFawn;
uniform vec3 uSeal;
uniform vec3 uNoseColor;
uniform vec3 uInnerEar;
uniform vec3 uLightDir;
uniform vec3 uLightColor;
uniform vec3 uSky;
uniform vec3 uGround;
uniform vec3 uTint;
uniform float uTintAmount;

varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vObjPos;
varying float vLayer;
varying float vWarm;
varying float vFur;
varying vec2 vMisc;

float hash13(vec3 p3) {
    p3 = fract(p3 * 0.1031);
    p3 += dot(p3, p3.zyx + 31.32);
    return fract((p3.x + p3.y) * p3.z);
}
vec3 hash33(vec3 p3) {
    p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yxz + 33.33);
    return fract((p3.xxy + p3.yxx) * p3.zyx);
}
float vnoise(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash13(i), hash13(i + vec3(1, 0, 0)), f.x),
                   mix(hash13(i + vec3(0, 1, 0)), hash13(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(hash13(i + vec3(0, 0, 1)), hash13(i + vec3(1, 0, 1)), f.x),
                   mix(hash13(i + vec3(0, 1, 1)), hash13(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}

void main() {
    float L = vLayer;
    vec3 q = vObjPos * uDensity;
    vec3 cell = floor(q);
    float strand = hash13(cell + 17.0);

    if (L > 0.0) {
        if (vFur < 0.05) discard;
        // each cell holds one hair; it thins towards its own random length
        vec3 centre = hash33(cell) * 0.5 + 0.25;
        float d = length(fract(q) - centre);
        float reach = 0.45 + 0.55 * strand;
        if (L > reach) discard;
        float radius = 0.5 * (1.0 - L / reach);
        if (d > radius) discard;
    }

    // colour: cream body, fawn shading, seal points where it is cool
    float cool = 1.0 - vWarm;
    float n = vnoise(vObjPos * 7.0);
    vec3 base = mix(uCream, uFawn, clamp(smoothstep(0.08, 0.6, cool) * 0.9 + (n - 0.5) * 0.25, 0.0, 1.0));
    float point = smoothstep(uThreshold - 0.2, uThreshold + 0.2, cool + (n - 0.5) * 0.08);
    vec3 col = mix(base, uSeal, point);
    col = mix(col, uInnerEar, vMisc.y * 0.85);
    col = mix(col, uNoseColor, vMisc.x);
    col *= mix(0.9, 1.08, strand);
    col = mix(col, uTint, uTintAmount);

    // lighting: wrapped diffuse, sky/ground ambient, soft sheen at the rim
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float wrap = 0.5;
    float diff = max(0.0, (dot(N, uLightDir) + wrap) / (1.0 + wrap));
    vec3 ambient = mix(uGround, uSky, N.y * 0.5 + 0.5);
    float occlusion = mix(0.42, 1.0, pow(L, 0.75));
    float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0);
    vec3 H = normalize(uLightDir + V);
    float sheen = pow(max(dot(N, H), 0.0), 24.0) * 0.12 * L;
    vec3 lit = col * (ambient + uLightColor * diff) * occlusion;
    lit += (rim * 0.22 * L + sheen) * uLightColor * mix(col, vec3(1.0), 0.35);
    lit = mix(lit, lit * 1.15 + 0.02, vMisc.x * pow(max(dot(N, H), 0.0), 40.0));

    gl_FragColor = vec4(lit, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}
