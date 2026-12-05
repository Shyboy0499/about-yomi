varying vec3 vLocal;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vViewLocal;
void main() {
    vLocal = position;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorldPos = world.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    vViewLocal = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz - position;
    gl_Position = projectionMatrix * viewMatrix * world;
}
