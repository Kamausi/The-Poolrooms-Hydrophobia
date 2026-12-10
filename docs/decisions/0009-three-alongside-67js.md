# 0009 · three.js alongside 67js, offscreen only, where 67js cannot do the job

Narrows [0001](0001-engine.md) and [0006](0006-engineering-foundation.md); does not supersede them. 67js stays the renderer.

## Context

The owner asked for three.js to be used alongside 67js where it performs better. 67js draws the whole scene well (instanced batches, shadows, the four-pass post chain, the liquid water), and two engines cannot share one depth buffer, so moving any part of the visible scene to three.js would cost a second full pass and break occlusion. What 67js cannot express is rendering moved geometry into an offscreen float target: its user passes are full-screen effects only, with no render-to-texture.

Animated caustics need exactly that. The physically based way (the area-ratio method, as in Techartist's Water World, MIT) refracts a grid of rays through the moving surface, moves each vertex to where its ray lands, and adds up how much each triangle has shrunk. On the CPU one 128×128 bake costs about 60 ms, so the net could only be baked once and slid about.

## Decision

three.js (0.187.0, MIT, pinned exactly) runs only offscreen, on its own 128×128 canvas and its own WebGL2 context, for GPU work 67js cannot express. Today that is one job: `src/render/gpucaustics.js` paints the caustic net (pass 1: the refracted grid, additive into a half-float target; pass 2: a 3×3 blur into the canvas) and hands the canvas to 67js with `renderer.updateTexture` (the `67js/addons/texture-update` addon). 67js keeps drawing everything you see.

- The rate is a quality setting (`caustics` in `src/render/tiers.js`: Low off, Medium every other frame, High and Ultra every frame) and is thinned as the automatic render scale falls.
- If three.js cannot start (no WebGL2, no float colour buffers, a lost context, any error), the painter stops for good and the CPU-baked net from `src/render/caustics.js` stays in the texture. Low never starts it.
- The physics is ours and pure: `src/render/caustics.js` (wave set with whole wave numbers so it tiles, finite-depth dispersion, Snell bend, the CPU field with mean exactly 1). The shader uses the same waves through `waveUniforms`.

## What is built

`tests/unit/caustics.test.js` covers the pure physics (dispersion limits, tiling, energy conservation, the alpha curve, the helpers) and `tests/unit/tiers.test.js` the rate. `tests/caustics.cjs` checks in the browser, on SwiftShader at High, that the painter runs on foot and on the raft, that the texture changes over time, that Low never starts it, and that the pool floor carries the net. The milliseconds measured are software GL and say nothing about a real GPU; nobody has looked at it on target hardware.

## What would change it

A measured cost on target GPUs that outweighs the look; 67js gaining render-to-texture (then the painter moves into 67js and three.js goes); or another offscreen job where 67js measurably falls short, which would get its own note here.
