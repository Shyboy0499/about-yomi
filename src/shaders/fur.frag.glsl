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
uniform float uThermal;
uniform vec3 uLens;    // the heat camera's lens on screen: centre and radius, in drawing-buffer pixels
uniform float uLensOn;
uniform float uScanY;
uniform float uScanHalf;
uniform float uScanOn;
uniform vec3 uLampPos;
uniform vec3 uLampColor;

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

// what a thermal camera would show: cold blue extremities, a hot core
vec3 thermal(float t) {
    vec3 c = mix(vec3(0.03, 0.07, 0.28), vec3(0.09, 0.36, 0.82), smoothstep(0.0, 0.3, t));
    c = mix(c, vec3(0.1, 0.68, 0.72), smoothstep(0.3, 0.45, t));
    c = mix(c, vec3(0.96, 0.46, 0.14), smoothstep(0.45, 0.65, t));
    c = mix(c, vec3(1.0, 0.82, 0.25), smoothstep(0.65, 0.85, t));
    return mix(c, vec3(1.0, 0.97, 0.8), smoothstep(0.88, 1.0, t));
}

void main() {
    float L = vLayer;
    // the scanner: inside its band the fur is gone and the mesh shows through
    float dy = abs(vWorldPos.y - uScanY);
    float band = (1.0 - smoothstep(uScanHalf - 0.012, uScanHalf, dy)) * uScanOn;
    if (L > 0.0 && band > 0.5) discard;
    // warp the strand lattice a little, so it never lines up into rings
    vec3 w = vObjPos * 21.0;
    vec3 q = vObjPos * uDensity + (vec3(vnoise(w), vnoise(w + 7.13), vnoise(w + 3.71)) - 0.5) * 3.0;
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
    col = mix(col, uTint, uTintAmount * (1.0 - band));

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
    // the floor lamp, once it is evening
    vec3 toLamp = uLampPos - vWorldPos;
    float lampDist = length(toLamp);
    float lampDiff = max(0.0, (dot(N, toLamp / lampDist) + 0.5) / 1.5) / (1.0 + lampDist * lampDist * 0.05);
    vec3 lit = col * (ambient + uLightColor * diff + uLampColor * lampDiff) * occlusion;
    lit += (rim * 0.22 * L + sheen) * uLightColor * mix(col, vec3(1.0), 0.35);
    lit = mix(lit, lit * 1.15 + 0.02, vMisc.x * pow(max(dot(N, H), 0.0), 40.0));

    // thermal view: the heat map that decides where the points go
    vec3 heat = thermal(clamp(vWarm + (n - 0.5) * 0.06, 0.0, 1.0)) * (0.72 + 0.28 * diff);
    float lens = uLensOn * (1.0 - smoothstep(uLens.z - 1.5, uLens.z, length(gl_FragCoord.xy - uLens.xy)));
    lit = mix(lit, heat, max(uThermal, lens));

    // scanner: a cool tint inside the band and a bright line at each edge
    lit = mix(lit, lit * 0.3 + uTint * 0.22, band * 0.9);
    float edge = (1.0 - smoothstep(0.0, 0.012, abs(dy - uScanHalf))) * uScanOn * step(uScanHalf, 1.0);
    lit += vec3(0.45, 0.8, 1.0) * edge * 1.4;

    gl_FragColor = vec4(lit, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}
