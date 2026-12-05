// Shell fur. The same mesh is drawn many times (one instance per shell);
// each shell is pushed a little further out along the normal.
attribute float aWarm;
attribute float aFur;
attribute vec2 aMisc;

uniform float uShells;
uniform float uFurLength;
uniform float uGrow;
uniform float uPuff;
uniform float uTime;
uniform float uPurr;
uniform float uWind;

varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vObjPos;
varying float vLayer;
varying float vWarm;
varying float vFur;
varying vec2 vMisc;

void main() {
#ifdef SHELLS
    float layer = (float(gl_InstanceID) + 1.0) / uShells;
#else
    float layer = 0.0;
#endif
    float len = uFurLength * aFur * uGrow * (1.0 + uPuff);
    vec3 p = position + normal * len * layer;

    // the tips droop a little and sway; purring makes the coat shiver
    float tip = layer * layer;
    p.y -= len * 0.45 * tip;
    p += normal * len * tip * 0.18 * sin(uTime * 1.7 + position.x * 9.0 + position.z * 7.0) * uWind;
    p += normal * uPurr * 0.006 * sin(uTime * 52.0 + position.y * 31.0) * layer;

    vec4 world = modelMatrix * vec4(p, 1.0);
    vWorldPos = world.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    vObjPos = position;
    vLayer = layer;
    vWarm = aWarm;
    vFur = aFur;
    vMisc = aMisc;
    gl_Position = projectionMatrix * viewMatrix * world;
}
