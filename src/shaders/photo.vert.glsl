uniform float uHover;
varying vec2 vUv;
void main() {
    vUv = uv;
    vec3 p = position;
    // the print bows out towards you a touch when hovered
    p.z += sin(uv.x * 3.14159) * sin(uv.y * 3.14159) * 0.035 * uHover;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
