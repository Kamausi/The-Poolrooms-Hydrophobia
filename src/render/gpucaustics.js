// Animated caustics on the GPU, drawn by three.js on a small offscreen canvas and handed to 67js as a texture.
//
// Why three.js here: the physical caustic net (render/caustics.js) needs a pass 67js does not offer, a dense grid of
// light rays drawn as moved geometry into a floating-point target and added up. On the CPU that is about 60 ms, fine
// once at load and far too slow every frame. three.js does it in a fraction of a millisecond, then 67js re-uploads
// the canvas into the caustic texture the floors already use (its texture-update addon), so the scene, its batches
// and its post chain stay 67js. If three.js cannot start (no WebGL2, no float targets, a lost context), the floors
// keep the net baked once on the CPU and nothing else changes. The technique follows Techartist's Water World (MIT);
// the code is ours. See docs/decisions/0009-three-alongside-67js.md.
import { WebGLRenderer, WebGLRenderTarget, HalfFloatType, RGBAFormat, NearestFilter, LinearFilter, RepeatWrapping, Scene, OrthographicCamera, Mesh, PlaneGeometry, ShaderMaterial, AdditiveBlending, NoBlending, DoubleSide, Vector4 } from 'three';
import '67js/addons/texture-update';
import { ripples, waveUniforms, causticMargin, causticDue } from './caustics.js';

const TILE = 4, DEPTH = 1.2, ETA = 1 / 1.333, GRID = 160;

/**
 * Build the offscreen caustic painter. Returns null when the GPU path is not available.
 * @param {{ size?: number, waves?: ReturnType<typeof ripples> }} [opts]
 */
export function createGpuCaustics({ size = 128, waves = ripples({ tile: TILE }) } = {}) {
  let renderer;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    renderer = new WebGLRenderer({ canvas, alpha: true, antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: true, powerPreference: 'low-power' });
    renderer.setPixelRatio(1);
    renderer.setSize(size, size, false);
    renderer.setClearColor(0x000000, 0);
    if (!renderer.capabilities.isWebGL2 || !renderer.extensions.has('EXT_color_buffer_float')) { renderer.dispose(); return null; }
  } catch { return null; }

  const { waves: W, phases } = waveUniforms(waves), NW = W.length;
  const margin = causticMargin(waves, DEPTH, TILE);
  const target = new WebGLRenderTarget(size, size, { type: HalfFloatType, format: RGBAFormat, depthBuffer: false, minFilter: NearestFilter, magFilter: NearestFilter });
  const cam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

  // Pass 1: each vertex of the grid is a ray; it moves to where the bent ray meets the floor, and each pixel adds up
  // how much of the surface (in square metres) its light came from: brightness = area before / area after.
  const rays = new Mesh(new PlaneGeometry(1 + 2 * margin, 1 + 2 * margin, GRID, GRID), new ShaderMaterial({
    depthTest: false, depthWrite: false, transparent: true, blending: AdditiveBlending, side: DoubleSide,
    uniforms: { uW: { value: W.map((w) => new Vector4(w[0], w[1], w[2], w[3])) }, uP: { value: phases }, uTime: { value: 0 } },
    vertexShader: `
      #define NW ${NW}
      uniform vec4 uW[NW]; uniform float uP[NW]; uniform float uTime;
      varying vec2 vOld;
      void main() {
        vec2 p = (position.xy + 0.5) * ${TILE.toFixed(1)};
        vec2 s = vec2(0.0);
        for (int i = 0; i < NW; i++) { vec4 w = uW[i]; s += w.xy * (w.z * cos(dot(w.xy, p) - w.w * uTime + uP[i])); }
        vec3 r = refract(vec3(0.0, -1.0, 0.0), normalize(vec3(-s.x, 1.0, -s.y)), ${ETA.toFixed(6)});
        vec2 q = (p + r.xz / -r.y * ${DEPTH.toFixed(3)}) / ${TILE.toFixed(1)};
        vOld = p;
        gl_Position = vec4(q.x * 2.0 - 1.0, 1.0 - q.y * 2.0, 0.0, 1.0);
      }`,
    fragmentShader: `
      varying vec2 vOld;
      void main() {
        vec2 dx = dFdx(vOld), dy = dFdy(vOld);
        float texel = ${(TILE / size).toFixed(6)};
        gl_FragColor = vec4(vec3(min(abs(dx.x * dy.y - dx.y * dy.x) / (texel * texel), 24.0)), 1.0);
      }`,
  }));
  rays.frustumCulled = false;
  const rayScene = new Scene(); rayScene.add(rays);

  // Pass 2: soften (the rays are finite) and turn light into the overlay's opacity, as the CPU bake does.
  const out = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
    depthTest: false, depthWrite: false, blending: NoBlending,
    uniforms: { uLight: { value: target.texture } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
      uniform sampler2D uLight; varying vec2 vUv;
      void main() {
        float s = 0.0, px = ${(1 / size).toFixed(6)};
        for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) s += texture2D(uLight, fract(vUv + vec2(float(i), float(j)) * px)).r;
        float a = clamp((s / 9.0 - 1.0) * 0.55, 0.0, 1.0);
        gl_FragColor = vec4(vec3(235.0, 250.0, 248.0) / 255.0 * a, a); // light in RGB and alpha, as the CPU bake
      }`,
  }));
  out.frustumCulled = false;
  const outScene = new Scene(); outScene.add(out);
  target.texture.wrapS = target.texture.wrapT = RepeatWrapping;
  target.texture.minFilter = target.texture.magFilter = LinearFilter;

  let lost = false;
  renderer.domElement.addEventListener('webglcontextlost', () => { lost = true; });
  return {
    canvas: renderer.domElement,
    get ok() { return !lost; },
    /** Paint the net at time t (s). */
    draw(t) {
      if (lost) return false;
      rays.material.uniforms.uTime.value = t;
      renderer.setRenderTarget(target); renderer.clear(); renderer.render(rayScene, cam);
      renderer.setRenderTarget(null); renderer.render(outScene, cam);
      return true;
    },
    dispose() { target.dispose(); rays.geometry.dispose(); rays.material.dispose(); out.geometry.dispose(); out.material.dispose(); renderer.dispose(); },
  };
}

// One painter for the whole game, shared by the raft and on foot (they share the caustic texture).
let painter = null, tried = false, frame = 0, failed = false, draws = 0, lastMs = 0, why = '';

/**
 * Called once per frame by a scene: at `rate` (quality.caustics), paint the net for time t and upload it into the
 * scene's caustic texture. Any failure turns the GPU path off for good; the baked net stays.
 * @param {any} renderer the scene's 67js renderer
 * @param {any} descriptor the caustic texture descriptor (render/textures.js causticTexture())
 */
export function driveCaustics(renderer, descriptor, t, rate) {
  frame++;
  if (failed || !causticDue(frame, rate)) return false;
  if (!renderer?.textures?.has?.(descriptor)) return false; // not uploaded by this scene yet (or no water in it)
  if (!tried) { tried = true; painter = createGpuCaustics(); if (!painter) { failed = true; why = 'no WebGL2 float target for three.js'; return false; } }
  if (!painter || !painter.ok) { failed = true; why = 'context lost'; return false; }
  try {
    const t0 = performance.now();
    painter.draw(t);
    renderer.updateTexture(descriptor, { image: painter.canvas });
    lastMs = performance.now() - t0; draws++;
    return true;
  } catch (e) {
    failed = true; why = String(e?.message || e);
    console.warn('GPU caustics off:', e?.message || e);
    return false;
  }
}

/** For tests and ?bench: whether the GPU path is running, how many nets it has painted, the last one's CPU-side time. */
export const causticStats = () => ({ gpu: !!painter && !failed, tried, failed, draws, ms: lastMs, canvas: painter?.canvas || null, why });
