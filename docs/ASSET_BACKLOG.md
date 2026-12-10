# The Poolrooms: Hydrophobia asset backlog

This is the production asset list, with what exists today next to each entry. Anything that defines Hydrophobia stays custom. Commodity assets come from CC0 and similarly permissive libraries and are reworked to fit. Every shipped third-party or generated file is listed in `assets/registry.json` and credited in `docs/CREDITS.md`.

Priority: **P0** is required for the Closed Wave Pool reference chapter, **P1** for Campaign 1, and **P2** is polish, variety and replayability. Source: **CUSTOM** is made for Hydrophobia; **SOURCE** is a free or open asset we modify.

Status words used below:

- **Model**: a mesh file ships and `tests/models.cjs` checks that it loads and is placed. Generated models come from Higgsfield (a generated reference image turned into a mesh). CC0 models come from Poly Haven.
- **Generated texture**: a Higgsfield image used as a surface (`src/render/surfaces.js`).
- **Procedural**: drawn or computed in code at run time.
- **Primitive**: built in code from boxes, cylinders, spheres and tori. It works and is tested, but it is a stand-in for a real asset.
- **Recorded**: an audio file from the Oculus Audio Pack (CC BY 4.0). **Synth**: sound synthesised in `src/audio/audio.js`.
- **Not built**: nothing yet.

Nothing here has been checked by human play or on target GPUs. Generated models are made with Tripo 3D H3.1 at a game triangle count (about 4,000 to 20,000) with PBR maps, and their geometry is used as generated: earlier SAM 3D meshes and heavily simplified ones were replaced because they looked rough. "Model" means it loads and stands in place in a headless browser.

**Model files are compressed** by `scripts/compress-models.mjs` (duplicate data merged, attributes quantised, buffers packed with meshoptimizer; textures untouched), which 67js decodes itself: the 48 models went from 12.9 MB to 7.3 MB with the same triangle counts and sizes within 0.1 mm. A unit test fails on a model added without it.

## Reachable sources

From this environment: Poly Haven (models and textures, CC0), ambientCG (materials, CC0), Kenney (kenney.nl, CC0), GitHub, and Higgsfield (generation on the account's credits). Quaternius, OpenGameArt and Freesound are blocked by the network policy. Higgsfield's SAM 3D converter (1 credit) works for solid objects and fails on open frames (the lifeguard chair twice, a sun lounger once). Tripo (9 credits) handled the open-frame chair. Its output is about 1.4 million triangles, simplified with gltfpack to about 8,000.

## 1. Poolrooms architectural kit

| Asset | P | Source | Now |
|---|---|---|---|
| Ivory / cream / blue / teal / dark tile sets, grout | P0–P1 | SOURCE | Procedural tile per sector (`tileTexture`), CC0 normal map; generated aqua floor tile and painted cloud tile |
| Wet tile, mineral stain, hairline cracks | P0–P1 | procedural | Wet band and stains in the post grade from depth; tile stain in `tileTexture`; no cracks |
| Missing / broken tile decals | P1 | SOURCE/custom | Not built |
| Walls, floors, ceilings | P0 | CUSTOM | Primitive slabs on the cell grid with tile materials; generated stained ceiling tile |
| Round columns, nested arches | P0 | CUSTOM | Primitive (`src/poolrooms.js` placement, tested). On the raft route, pilasters in the channels between rooms: a pair of round columns half sunk in the side walls on every other 6 m segment, about 0.4 m proud of the tile, in a pale aqua glaze without the tile map (the tile's grid ran straight across a column in a tiled wall and hid it), one batch; not in the round bores, open or sky stretches, pool halls, the locker passage or the spillway, and on the twin channel only against the solid wall (`planPilasters`) |
| Square columns, curved walls, curved pool edges, circular tunnels | P1 | CUSTOM | Circular tunnels on the raft route: the tube, flume and descent are one generated open bore in the wall tile (`boreGeometry`). Curved pool edges on foot: every corner where a pool's two edges meet the deck is rounded (radius 0.9 m, `planPoolCorners` in `poolrooms.js`): a generated quarter-round wall in the sector tile curving down into the water, a band of the coping stone following the curve with the bullnose lip along it, and the straight ledges, lips, coping and overflow grates cut back to where the curve starts; you stand on the curve at deck level. Corners on an edge with entry steps stay square. Two shared shapes, two batches. Square columns and curved walls not built |
| Stairs, ramps, ledges, raised galleries | P0 | CUSTOM | Primitive (gallery with parapet and rail; ramps on the raft route; on foot, every pool of four or more wadeable cells has a flight of two tiled entry steps from the deck with a steel handrail either side, placed by `planEntrySteps` in `architecture.js`, built from shapes already in the scene so they add no batches, and you stand on the treads) |
| Balconies, bridges, impossible transitions, voids, Main Drain | P1–P2 | CUSTOM | Not built |

## 2. Pool components

| Asset | P | Now |
|---|---|---|
| Pool ladders | P0 | **Model** (generated, at the basin edge) |
| Drains, grates, overflow channels, skimmers, coping, handrails | P0 | Drains and overflow grates **Model** (generated); gallery rail primitive in brushed stainless; coping **Procedural**: a pale stone cap on the deck edge and a rounded bullnose lip over the water on every edge where a pool meets the deck (two shared shapes, two batches); skimmers not built. A generated skimmer lid was tried and rejected: its flange came out warped |
| Lane anchors, depth markers, starting platforms | P0 | Depth markers: procedural deck markings (1.2 M, NO DIVING) along the pool edges plus wall signs; starting blocks **Model** (generated, a row of three at one straight pool edge); a skimmer reference is made but not converted; lane anchors not built |
| Wave basin, filtration outlets, pump intakes, emergency shutoffs | P0 | Primitive (the Closed Wave Pool basin, outlet, pump control panel) |
| Diving boards, showers, foot-wash, cubicles, hooks, benches | P1 | Bench: **Model** (CC0); a vest hook vignette is primitive; the rest not built |
| Jacuzzi, splash pad, cannons, fountains, level rulers | P1 | Not built |
| Children's pool structures, mascots | P2 | The cloud-painted room only |

## 3. Water-slide kit (CUSTOM)

All P0–P2 pieces: **Primitive / procedural**. The raft rides a track built from data (`src/track.js`, `src/plans.js`) as channels, drops, ramps, branches and tubes. The round tunnel stretches are a generated open bore, and a primitive cylinder painted in a lore colour crosses each big room overhead as a slide tube (`planOverpass`). No dedicated flume, bowl, transparent tube or support meshes yet. This is the largest custom gap after the characters.

## 4. Raft (CUSTOM P0)

Four-chamber logic (bow, stern, left, right), punctures, patching, list, sag and squash all exist in code (`src/hull.js`, `src/ride.js`) and are tested. The mesh is **primitive** (tori and slabs). No modelled raft, no blend shapes, no modelled equipment (paddles, hook and compressor are primitive or HUD only).

## 5–7. Crew characters, first-person body, animation

| Asset | Now |
|---|---|
| Mars, Dez, Tubs, June: body, head, hair, clothing, vest, gear | **Primitive** figures (`src/crewfigure.js`): seated, walking, Safe Room poses; colour identity per crew member |
| Wet / soaked / injured / Drift variants | Drift and wetness are screen effects and HUD; no figure variants |
| LODs | Not built |
| First-person hands, gloves, sleeves, vest edge | **Primitive** hand and glove with Drift swelling (`src/blaster.js`) |
| Animation library (locomotion, raft, combat, interaction, horror) | **Procedural** poses and springs in code; no skeletal animation, no retargeted clips |

These need real modelling, rigging and animation, which Higgsfield's image-to-mesh cannot provide (it makes static, unrigged meshes; its rigging model takes a finished mesh). Candidates for the commodity part: retargeted CC0 animation sets once a rig exists.

## 8–15. Entities

| Entity | Now |
|---|---|
| Lifeguard | **Primitive** figure with uniform colours, glasses, whistle cord, clipboard, inspection lamp, sitting on a **Model** lifeguard chair; behaviour (rules, ladder inspection, hunt) is coded and tested |
| Blooms | **Primitive** chambered bodies with inflation and collapse in code |
| Undertow | Procedural ripple, pull and bubbles; no mesh |
| Marco | Uses crew figures and borrowed gestures (coded) |
| Grout | Screen and sound effects; no seam decals |
| Lane Rope | **Procedural** (`src/render/lanerope.js`): a racing lane line, runs of red and white disc floats on a steel cable between stainless anchor plates and eye bolts in the wall; each float target is six discs from one shared shape. On the raft the anchors you shoot are the eye bolts where the cable meets the wall; on foot an anchor is drawn only where a wall is |
| Floaters / survivors | **Primitive** |
| Ballast | **Primitive** |

## 16. Maintenance environment kit (SOURCE)

| Asset | Now |
|---|---|
| Valves | **Model** (generated gate valve, pump valves A–C) |
| Electrical cabinet, junction box | **Model** (CC0: utility box beside the service panel, power box above) |
| Lockers | **Model** (generated: supply lockers, locker 0417, Safe Room) |
| Tool chest, tool cart, shelving | **Model** (CC0: maintenance platform landing; Safe Room) |
| Fire extinguisher, bins | **Model** (CC0: every landing) |
| Wet-floor signs, cleaning supplies, clutter | **Model** (CC0: wet-floor signs on the pool deck; wall clock and security camera at the service panel; stool, broom, chemical jug, drain cleaner, toolbox, generator and a caged hanging lamp at a maintenance platform; megaphone, bin bags, cardboard boxes and a searchlight at other landings; an empty wheelchair at the pool edge). Dock dressing lines the side wall, clear of the moored raft |
| Pipes, pumps, compressors, tanks, catwalks, ducts, generators, crates, pallets | Primitive or not built. Pipe sections and plastic crates: **Model** (CC0: spare pipe sections at a maintenance platform, equipment crates at other landings) |

## 17. Safe Room kit

Kettle, rack, tool chest, two chairs, two lockers, extinguisher, wall lamp, radio, first aid kit, raft pump, jerrycan, wall clock, stool, bleach and cleaner bottles, cardboard box, bin bag, toolbox: **Model** (CC0 and generated). Pump housings, workbench, cot, mugs, towels, terminal: primitive. The Safe Room camera faces the glass, so props on the back wall are out of view; the newer ones stand where it looks. Bedding, drying rack, maps, charger: not built.

## 18. Doors and barriers

The tiled service door (handle, crack, keyhole, hold shut, forced), shelter doors, gates and the winch gate are **primitive** with coded states. No modelled doors, hatches or shutters. The fake shelters are closed roller shutters: **Model** (CC0, Poly Haven).

## 19. Children's aquatic area

Cloud mural: **generated texture**. Rubber ducks: **Model** (generated). The rest: not built.

## 20. Facility signage

Normal and wrong signs are **procedural** text materials (`src/labels.js`, `src/driftsign.js`). Wrong signs at high Drift, headcount and locker 0417 signs exist. No illustrated sign art.

## 21–22. Collectibles and power-ups

Ducks: **Model**. Wristbands, tokens, cards, photos, notes, cells, canisters, patch kits, dressings, filters, Dry Pack and the rest: **primitive** shapes with authored text (`src/collectibles.js`).

## 23–24. Blaster and work lamp (CUSTOM P0)

The blaster body is a **Model** (generated with Tripo from a GPT Image reference: orange-and-grey maintenance tool, green charge window, cable spool), moved by the same springs. The primitive charge window and inspection lens sit on its flanks so heat, charge and scanning still read. The five profiles share one body: no per-profile attachments yet. The work lamp is a **Model** when set down. Behaviour is unchanged: five profiles, charge and heat, Hook cable, springs; the lamp's white and UV modes, battery, set-down and recharge.

## 25. VFX

Splashes, wake, sparks, shot lights, beam, muzzle flash, bubbles, Undertow ripple, fog and haze, flicker, light dropout, UV reveal, chromatic aberration, wet lens, light shafts: **procedural** (parts, post passes in `src/render/postchain.js`). No particle sprites or flipbooks.

## 26. Water

Pool and channel water is the engine's refractive `water` sheet, configured per attraction by `src/render/waterlook.js` (pure, unit-tested): the sheet is blended, so the floor shows through; everything under it is darkened by its real depth below the surface, per colour channel (Beer-Lambert, absorption derived from the attraction's water colour, so 30 cm barely dims the tile and a 2 m deep end reads clearly darker); turbidity lifts it toward the water colour (the Filtration Works is murkiest); a Fresnel reflection takes over at grazing angles. On the high and ultra tiers the largest still sheet on foot is a planar mirror (67js `water-reflection`, half and three-quarter resolution); it is dropped when the Closed Wave Pool's basin drains away from its height, and the raft has none because its water changes height along the track. Disturbances are **procedural geometry** from fixed pools (`src/render/waterfx.js`, pure, unit-tested): up to six rings at once (shots, splashes, wading strides, paddle strokes on alternate sides, Bloom bursts and hits on the Undertow on the raft, a pump reversing), flat tori that widen and thin out, while the strongest also drives the engine's one normal ripple; on the raft a wake of two arms at the Kelvin angle (19.5° either side of the line behind it) and a churned trail, scaled by speed, plus foam streaks carried down the channel at the section's current; flat foam patches from the effect pool where the water makes them (sections faster than 5 m/s, more in the flume; a hard landing; the Undertow surfacing, with bubbles), and bubbles under a shot into water and while the Undertow holds you; caustics on foot and on the raft: a physically computed caustic net (`src/render/caustics.js`, pure, unit-tested: rays refracted through a tileable set of ripples by Snell's law, brightness from how much each patch of light is squeezed, the mean exactly 1, the area-ratio method as in Techartist's Water World, MIT), laid on the pool and lit channel floors as an emissive map so it shows through the refractive water from above (it dims with failing lights and is off in dark and open-sky sections), and as two drifting sheets just above the floor, dimmed by turbidity; from Medium up the net is repainted on the GPU each frame (every other on Medium) by three.js offscreen and handed to 67js (`src/render/gpucaustics.js`, decision 0009), so it ripples rather than slides; on Low, or if three.js cannot start, the CPU-baked net stays; on foot, wet marks: a puddle where you climb out of the water and footprints for six strides after, dark patches from a pool of ten that shrink as they dry over 14 seconds. The underwater grade tints the picture when you capsize, go overboard, or are held under (Undertow, Floater, Lane Rope); held under on foot, the view sinks 0.3 m below the surface, and whenever the eye is under water the grade pass draws Snell's window (the world above only within 48.6° of straight up, with a wavering bright rim, and a dark mirror outside it), and a darker wet band sits on the walls just above the waterline (post chain, medium tier and up). **Not built:** a simulated height field, refraction of the rings, wet marks on the raft or on walls, light shafts and floating particles under water, and the separate water states (stagnant, filtration, turbulent, UV-reactive, Main Drain). The engine's material fragment hooks would allow surface patterns, but they did not run in the renderer path the game uses (tested; see `docs/ARCHITECTURE.md`).

## 27. Lighting assets

Ceiling fixtures: **Model** (CC0 mounted fluorescent lights; the lit tube, flicker and dead lamps are coded). Wall lamps: **Model** (CC0) over the valves and in the Safe Room. Emergency lights, EXIT lights and UV fixtures: emissive primitives.

## 28–31. Audio and music

| Category | Now |
|---|---|
| Environment: water lap, underwater, bubbles, pump hum, machine room, vent, hydraulic, valve, levers, hatches, gears, chains, scrapes, tile and metal footsteps | **Recorded** |
| Fluorescent buzz, splashes, wading, doors, gates, raft rubber | **Synth** |
| Horror: whispers, stings, drone, distant creatures | **Recorded**; whistle, breath, radio, wrong-PA **synth** |
| Entity sound grammar (Bloom, Undertow, Lifeguard, Marco, Grout) | Mixed recorded and synth per entity |
| Crew and Attendant voices | Text captions only; no voice recordings |
| Music | Adaptive synth layers driven by the director; no composed stems |

## 32–33. UI art and diegetic interfaces

The HUD, reticle family, profile labels, raft chamber schematic, crew status, Drift indicator, debrief and grade screen, survey map, journal and Safe Room sheets are **procedural** HTML/CSS. Controller glyphs are text. Diegetic panels (service panel, pump control, gauges as text, occupancy counters) are primitive with text materials.

## 34. Decals

Not built as a decal system. Stains and wet bands come from the procedural tile and the post grade.

## 35. Reflections

The Marco reflection and Drift effects are coded. There are no reflection-specific meshes or mirror materials.

## 36. Closed Wave Pool P0 package (40 items)

| # | Item | Now |
|---|---|---|
| 1 | Ivory square-tile PBR | Procedural + CC0 normal map |
| 2 | Brushed stainless PBR | Factor material with an anisotropic lobe (rails, gallery rails, ladder fallbacks); no texture |
| 3 | Rubber / PVC | Generated PVC seam detail map on the raft hulls (keeps the raft's colour) |
| 4 | Painted metal PBR | Generated texture |
| 5 | Wet concrete | Generated texture on the landing slab where you dock |
| 6 | Frosted / wired glass | Transmissive glass (transmission, IOR 1.52, faint green absorption) in the observation windows; no wire pattern |
| 7 | Fluorescent fixtures | **Model** (CC0) |
| 8 | Pool ladders | **Model** (generated) |
| 9 | Handrails | Primitive (gallery rail; entry-step rails) |
| 10 | Drains / grates | **Model** (generated): the shower drain, main drains in the basin floor, overflow grates along every deck edge |
| 11 | Pipes / valves / pumps | Valves **Model**; pipes and pumps primitive |
| 12 | Electrical cabinet | **Model** (CC0) |
| 13 | Lockers | **Model** (generated) |
| 14 | Changing-room benches | **Model** (CC0) |
| 15 | Lifeguard chair | **Model** (generated with Tripo after SAM 3D failed twice) |
| 16 | Rescue equipment | Extinguisher and ring buoys **Model**; rescue hooks not built |
| 17 | Four crew models | Primitive |
| 18 | Lifeguard model | Primitive |
| 19 | Bloom model | Primitive |
| 20 | Raft with independent chambers | Primitive (chambers are logic) |
| 21 | Blaster | **Model** (generated body); charge window, lens and hand are primitive |
| 22 | Work lamp | **Model** (generated) when set down |
| 23–25 | Animation sets | Procedural poses; no clips |
| 26 | Pool / water ambience | Recorded |
| 27 | Tile footsteps | Recorded |
| 28 | Wet footsteps | Synth |
| 29 | Machinery / pump loops | Recorded |
| 30 | Doors / lockers / valves / hydraulics | Recorded + synth |
| 31 | Lifeguard whistle / chair / lamp | Synth |
| 32 | Bloom breathing / inflation | Recorded + synth |
| 33 | Undertow water | Recorded + synth |
| 34 | Fluorescent buzz | Synth |
| 35 | Stingers and drones | Recorded |
| 36 | Water VFX | Procedural |
| 37 | Electrical / spark VFX | Procedural |
| 38 | Wetness / mineral / stain decals | Not built |
| 39 | Facility signage | Procedural text |
| 40 | Wristband / token / photo / record collectibles | Primitive |

## Next, in order

1. Skimmer lid (a second attempt, from a cleaner reference image).
2. ambientCG's downloads come from a host the network policy blocks; Poly Haven has no brushed-steel or rubber set, so those stay factor materials.
3. More Higgsfield image-to-mesh for rigid custom props: per-profile blaster attachments, a pump housing, rescue hooks, collectibles (wristband, token, photo).
4. The custom families (raft, blaster, work lamp, crew, Lifeguard, Blooms, slide kit) need a modelling and rigging pipeline outside this environment. The game is ready to load them: `src/render/props.js` takes any GLB, and the importer supports skinning and animation clips.
