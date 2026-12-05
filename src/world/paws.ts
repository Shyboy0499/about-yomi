// ---------------------------------------------------------------------------
// Paw prints. While the camera travels from one chapter to the next, a trail
// of little prints stamps across the floor towards whatever comes next, and
// fades once you have moved on. One instanced mesh, one tiny shader.
// ---------------------------------------------------------------------------

import * as THREE from 'three';

export interface PawTrail {
    group: THREE.Group;
    /** T is the camera's position in the tour: 0 = first stop, 1 = second, … */
    update(T: number): void;
}

const STRIDE = 0.3;
const SIZE = 0.2;

/**
 * @param paths one floor path (x, z points) per transition; `paths[i]` is
 *              walked while the tour goes from stop i to stop i + 1
 */
export function buildPawTrail(paths: [number, number][][], heightAt: (x: number, z: number) => number): PawTrail {
    type Print = { leg: number; at: number };
    const prints: Print[] = [];
    const matrices: THREE.Matrix4[] = [];
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);

    paths.forEach((path, leg) => {
        if (path.length < 2) return;
        const curve = new THREE.CatmullRomCurve3(path.map(([x, z]) => new THREE.Vector3(x, 0, z)));
        const count = Math.max(2, Math.floor(curve.getLength() / STRIDE));
        for (let k = 0; k < count; k++) {
            const t = (k + 0.5) / count;
            const p = curve.getPointAt(t);
            const tan = curve.getTangentAt(t);
            const side = new THREE.Vector3(-tan.z, 0, tan.x).multiplyScalar(k % 2 ? 0.055 : -0.055);
            p.add(side);
            p.y = heightAt(p.x, p.z);
            q.setFromAxisAngle(up, Math.atan2(tan.x, tan.z) + Math.PI); // toes point along the path
            matrices.push(m.compose(p, q, new THREE.Vector3(1, 1, 1)).clone());
            prints.push({ leg, at: t });
        }
    });

    const geo = new THREE.InstancedBufferGeometry();
    const plane = new THREE.PlaneGeometry(SIZE * 0.86, SIZE).rotateX(-Math.PI / 2);
    geo.index = plane.index;
    geo.setAttribute('position', plane.attributes.position);
    geo.setAttribute('uv', plane.attributes.uv);
    const pop = new THREE.InstancedBufferAttribute(new Float32Array(prints.length), 1);
    pop.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aPop', pop);
    const material = new THREE.ShaderMaterial({
        uniforms: { uMap: { value: pawTexture() }, uColor: { value: new THREE.Color('#4e3a2d') } },
        vertexShader: /* glsl */ `
            attribute float aPop;
            varying vec2 vUv;
            varying float vPop;
            void main() {
                vUv = uv;
                vPop = aPop;
                float s = mix(0.4, 1.0, smoothstep(0.0, 0.6, aPop)) + 0.12 * sin(aPop * 3.14159); // a little pop as it lands
                gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position * s, 1.0);
            }`,
        fragmentShader: /* glsl */ `
            uniform sampler2D uMap;
            uniform vec3 uColor;
            varying vec2 vUv;
            varying float vPop;
            void main() {
                float a = texture2D(uMap, vUv).a * vPop * 0.8;
                if (a < 0.01) discard;
                gl_FragColor = vec4(uColor, a);
                #include <colorspace_fragment>
            }`,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
    });
    const mesh = new THREE.InstancedMesh(geo, material, prints.length);
    matrices.forEach((mat, i) => mesh.setMatrixAt(i, mat));
    mesh.frustumCulled = false;
    mesh.userData.noAO = true;
    const group = new THREE.Group();
    group.add(mesh);

    let last = -1;
    return {
        group,
        update(T) {
            if (Math.abs(T - last) < 1e-4) return;
            last = T;
            const arr = pop.array as Float32Array;
            prints.forEach((p, i) => {
                const f = T - p.leg; // 0 → 1 while walking this leg
                const appear = THREE.MathUtils.smoothstep(f, p.at * 0.85, p.at * 0.85 + 0.08);
                const fade = 1 - THREE.MathUtils.smoothstep(f, 1.35, 1.8);
                arr[i] = appear * fade;
            });
            pop.needsUpdate = true;
            mesh.visible = arr.some((v) => v > 0.01);
        },
    };
}

/** a paw print: one big pad and four toes, drawn once into a canvas */
export function pawTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff';
    g.beginPath();
    g.ellipse(64, 84, 27, 22, 0, 0, Math.PI * 2);
    g.fill();
    for (const [x, y, r] of [[30, 50, 11], [50, 32, 11.5], [78, 32, 11.5], [98, 50, 11]]) {
        g.beginPath();
        g.ellipse(x, y, r * 0.9, r * 1.15, (x - 64) / 140, 0, Math.PI * 2);
        g.fill();
    }
    const t = new THREE.CanvasTexture(c);
    t.anisotropy = 4;
    return t;
}
