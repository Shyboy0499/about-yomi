// ---------------------------------------------------------------------------
// Renderer, camera and the post-processing chain:
//   RenderPass (MSAA, half-float) -> GTAOPass (screen-space AO) -> OutputPass
// ---------------------------------------------------------------------------

import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { Quality } from './quality';

export type AOMode = 'on' | 'off' | 'buffer';

export interface Stage {
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    composer: EffectComposer;
    ao: GTAOPass;
    size: { width: number; height: number };
    setAO(mode: AOMode): void;
    /** Shift the picture so the subject sits beside the text (fractions of the screen). */
    setShift(x: number, y: number): void;
    resize(): void;
    render(): void;
}

export function createStage(canvas: HTMLCanvasElement, quality: Quality): Stage {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    renderer.setPixelRatio(quality.dpr);
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.02;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;

    const scene = new THREE.Scene();
    const wall = new THREE.Color('#e9e2d8');
    scene.background = wall;
    scene.fog = new THREE.Fog(wall, 18, 40);
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.38;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 80);
    const size = { width: 1, height: 1 };

    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: quality.msaa });
    const composer = new EffectComposer(renderer, target);
    composer.addPass(new RenderPass(scene, camera));

    const ao = new GTAOPass(scene, camera, 1, 1);
    ao.updateGtaoMaterial({ radius: 0.5, distanceExponent: 1.4, thickness: 1.4, scale: 1.15, samples: quality.aoSamples, distanceFallOff: 1, screenSpaceRadius: false });
    ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, radiusExponent: 1, rings: 2, samples: 16 });
    ao.blendIntensity = 1;
    // Shell fur, whiskers and other see-through bits should not occlude:
    // hide anything flagged `noAO` while GTAO draws its depth/normal buffer.
    const internal = ao as unknown as { _overrideVisibility: () => void; _visibilityCache: THREE.Object3D[] };
    const original = internal._overrideVisibility.bind(ao);
    internal._overrideVisibility = () => {
        original();
        scene.traverse((o) => {
            if (o.userData.noAO && o.visible) {
                o.visible = false;
                internal._visibilityCache.push(o);
            }
        });
    };
    // AO at a reduced resolution on smaller devices
    const aoSetSize = ao.setSize.bind(ao);
    ao.setSize = (w: number, h: number) => aoSetSize(Math.round(w * quality.aoScale), Math.round(h * quality.aoScale));
    composer.addPass(ao);
    composer.addPass(new OutputPass());

    let shiftX = 0, shiftY = 0;
    const applyView = () => {
        const { width, height } = size;
        camera.aspect = width / height;
        camera.setViewOffset(width, height, -shiftX * width, shiftY * height, width, height);
        camera.updateProjectionMatrix();
    };

    const stage: Stage = {
        renderer, scene, camera, composer, ao, size,
        setAO(mode) {
            ao.enabled = mode !== 'off';
            ao.output = mode === 'buffer' ? GTAOPass.OUTPUT.Denoise : GTAOPass.OUTPUT.Default;
        },
        setShift(x, y) {
            if (Math.abs(x - shiftX) < 1e-4 && Math.abs(y - shiftY) < 1e-4) return;
            shiftX = x;
            shiftY = y;
            applyView();
        },
        resize() {
            size.width = window.innerWidth;
            size.height = window.innerHeight;
            renderer.setSize(size.width, size.height, false);
            composer.setPixelRatio(quality.dpr);
            composer.setSize(size.width, size.height);
            applyView();
        },
        render() {
            composer.render();
        },
    };
    stage.resize();
    return stage;
}
