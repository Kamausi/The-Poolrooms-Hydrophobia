# Third-party code and references

Assets (sound, textures, fonts) are tracked in `assets/registry.json` and credited in `docs/CREDITS.md`. This file is the same record for code: what came from where, under what terms, and what was only used as a reference.

## Code in the repository from elsewhere

| What | Source | Licence | Where |
|---|---|---|---|
| 67js | npm package `67js` | see `node_modules/67js/LICENSE` | dependency, not copied into `src/` |
| Playwright, Vitest, TypeScript, Vite | npm | their own licences | development only |
| @gltf-transform/core, /extensions, /functions 4.5.1; meshoptimizer 1.3.0 | npm | MIT | development only: `scripts/compress-models.mjs` compresses the models; nothing from them ships in the game (67js decodes the result) |
| fast-check 4.10.2 | npm | MIT | development only: `tests/unit/properties.test.js` |
| three 0.187.0 | npm | MIT, © the three.js authors | dependency, not copied into `src/`: only `src/render/gpucaustics.js` imports it, to paint the caustic texture offscreen ([decision 0009](decisions/0009-three-alongside-67js.md)); it ships in the build |

No other code in `src/` or `tests/` is copied from another project. three.js is used only offscreen, for the caustics (decision 0009).

## References used without copying code

### Published methods

| Hydrophobia module | Method | What we wrote |
|---|---|---|
| `src/feel/float.js` | Gerstner (trochoidal) waves with finite-depth dispersion ω² = g·k·tanh(k·d); Archimedes buoyancy solved as force and moment balance on four supports | Our own wave set per section, raft cross and stiffness model |
| `src/feel/rope.js` | Verlet integration with distance constraints (position-based, as in Jakobsen's "Advanced Character Physics", 2001) | Our own rope, buoyancy term and tuning |
| `src/ai/steering.js` | Reynolds' steering behaviours (arrive, separation), 1999 | Our own weights and limits |
| `src/audio/acoustics.js` | Sabine's reverberation formula with air absorption; critical distance | Our own room models and published typical absorption coefficients |
| `src/scatter.js` | Poisson-disc sampling by dart throwing | Our own discrete version over map cells with a furthest-cell fallback |
| `src/platform.js` | Browser APIs: Pointer Lock `unadjustedMovement`, Screen Wake Lock, `navigator.storage.persist()` | Our own handling, each optional |
| `src/ai/path.js` | A* (Hart, Nilsson and Raphael, 1968) with an octile heuristic; Dijkstra flow fields | Our own grid rules (no corner cutting) and caching |
| `src/ai/utility.js` | Utility scoring with response curves and the compensation factor (Dave Mark, "Infinite Axis Utility System") | Our own considerations for crew targeting |
| `src/render/wavegrid.js` | The 2D wave equation by explicit finite differences, with Courant-limited substeps | Our own grid, mask and mesh writing |
| `src/feel/body.js` | Damped-spring buoyancy on a Gerstner surface, semi-implicit Euler | Our own constants |
| `src/render/noise.js` | Simplex noise as described by Stefan Gustavson ("Simplex noise demystified", 2005) | Written from the description, seeded by our PRNG |
| `src/mapgen.js` | Wave function collapse, simple tiled model (Maxim Gumin, 2016) | Our own adjacency learning from the authored maps, fixed features and solvability check |
| `src/audio/doppler.js` | The Doppler formula for moving source and listener | Our own clamping |
| `src/render/caustics.js`, `src/render/gpucaustics.js` | Caustics by the area-ratio method (rays refracted through the surface by Snell's law; brightness is the area before over the area after), as used in Techartist's Water World (github.com/iamtechartist/water-world, MIT). Its code was read; none was copied | Our own tileable wave set with whole wave numbers, CPU ray splat, energy check, GPU grid pass written for three.js's ShaderMaterial, and the hand-off to 67js |
| `src/render/gputimer.js`, `src/storage.js` | `EXT_disjoint_timer_query_webgl2`; IndexedDB; CompressionStream | Our own handling, each optional |

### Saltline

**Saltline**, a single-file browser shooter, was described to us in prose (a breakdown of its systems, its post-processing chain and its tuning values). No Saltline source has been opened, pasted or copied into this repository. The following were written for Hydrophobia from those descriptions and from general, published techniques:

| Hydrophobia module | Idea taken | What we wrote |
|---|---|---|
| `src/render/autores.js`, `src/render/tiers.js` | Frame-time driven render scale; drop a quality tier when the lowest scale is still too slow | Our own thresholds, windows and tier table |
| `src/render/exposure.js` | Eye adaptation between bright and dark spaces | Light estimated from the frame's light list, not from pixels |
| `src/render/postchain.js` | A post chain: lens effects, grade, FXAA, sharpen, dither | Our own GLSL, written for the 67js user-pass rules; FXAA follows the widely published FXAA 3.11 "console" structure |
| `src/ai/pressure.js` | Attack tokens: only so many enemies may commit at once | Our own kinds, slot counts and cool-downs |
| `src/ai/spawnscore.js` | Prefer concealed spawn points; avoid recently used ones | Our own scoring |
| `src/feel/spring.js` | Spring-driven viewmodel motion | A standard damped spring with substeps |
| `src/render/lightpool.js` | Reuse a small pool of dynamic lights for flashes | Our own slot rule and fade |
| `src/audio/voicepool.js` | Priority-based voice stealing | Our own priorities and limits |
| `src/debug/bench.js`, `?show=` | Benchmark and showcase modes | Our own report and scenes |
| `src/render/effectpool.js` | Pool short-lived effects instead of creating them | Our own kinds, slot counts, motion and steal rule |
| `src/render/tileflavour.js` | Vary one material by seed, place, age, humidity and flooding | Our own parameters, drawn by our existing tile texture |
| `src/hudcues.js` | Health hidden until injured, directional damage, hit-marker variants | Our own rules, bearings and marks |

If Saltline source is ever brought in, record here which file it came from, who generated it, and the terms it is used under, before any of it is copied.

### The Saltline HTML (13 November 2026)

A copy of the built Saltline page (`Saltline_Copy.html`, one bundled file) was provided. It bundles Three.js r180 (MIT, © the three.js authors) alongside game code whose author has not been confirmed, so it is treated as a **behavioural reference only**: its enemies' perception behaviour was read to see what it does (modes patrol, investigate, search and engage; after about 1.5 s unseen an engaged enemy heads for the last-known point; investigating and searching enemies circle that point; mode timers hand them back). No code, shader, value table or text from the file is copied into Hydrophobia; nothing from its bundled Three.js is used (three.js later came in from npm for the caustics, decision 0009).

| Hydrophobia module | Behaviour observed | What we wrote |
|---|---|---|
| `src/ai/pursuit.js` | Losing a target sends an enemy to its last-known point and then to a search around it | Our own eight-mode cycle (unaware, suspicious, investigate, observe, warn, pursue, search, return), per-entity timing, and the rule that an entity never reads your real position after losing you |

If any Saltline code is ever reused directly, first establish who generated it and under what terms, separate the Three.js parts (MIT, keep its notice), and record each copied block here.
