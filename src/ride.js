// The raft. Movement is automatic; decisions are not. The ride is a Track built from the sector's plan:
// channel sections recycle a fixed pool of segment parts ahead of the camera, and rooms (holding pools,
// the arrival bay) have their own parts. A 67js renderer keeps the part list it was built with, so every
// entity here is a pool of parts that are moved, recoloured or hidden.
import { timed } from './debug/profile.js';
import { CHAMBER_BEARING, hitKind } from './hudcues.js';
import { Renderer67 } from '67js';
import { box, sphere, cylinder, torus } from './render/shapes.js';
import { dot, writeYaw, writeBasis, writeSegment, hide, add, sub, scale, normalize, clamp, damp, rng, screenRay, raySphere, rayPlaneY, linear, cross, display, project, angleTo, soundDir, distance } from './math.js';
import { tileTexture, tileNormal, causticTexture } from './render/textures.js';
import { signMaterial, quad } from './labels.js';
import { createCrewFigure, hideCrewFigure, poseSeated, poseProne, VISITOR_LOOK } from './crewfigure.js';
import { createCallouts } from './callouts.js';
import { createBlaster, PROFILES, PROFILE_ORDER } from './blaster.js';
import { input, wasPressed, isDown, labelForDefaultKey as labelFor } from './input.js';
import { hud } from './hud.js';
import { sound } from './audio/audio.js';
import { driveCaustics, causticStats } from './render/gpucaustics.js';
import { quality } from './render/quality.js';
import { rumble } from './feel/haptics.js';
import { planColonnade, archRadius, boreCircle, boreGeometry, planOverpass, planPilasters } from './poolrooms.js';
import { SLIDE_COLOURS, SLIDE_TINT } from './rides.js';
import { createBudget } from './ai/pressure.js';
import { createRig } from './feel/spring.js';
import { seaState, raftOnWaves } from './feel/float.js';
import { createRope, settle } from './feel/rope.js';
import { createFloater, stepFloater, knock, floaterBasis } from './feel/body.js';
import { tubeFlicker } from './render/noise.js';
import { dopplerRatio, velocity } from './audio/doppler.js';
import { savePhoto } from './storage.js';
import { createEffectPool } from './render/effectpool.js';
import { createWaterField, ringShape, wakeStrips, streaks, foamLevel, causticDrift, causticStrength, snellWindow } from './render/waterfx.js';
import { assignShadows } from './render/shadows.js';
import { surface } from './render/surfaces.js';
import { createLightPool, mergeLights } from './render/lightpool.js';
import { lightAtEye, targetExposure, adapt as adaptExposure, hazeVolume } from './render/exposure.js';
import { buildChain, shaftSource } from './render/postchain.js';
import { installUserPasses } from '67js/addons/user-pass';
import { magnet, friction, wedges as threatWedges } from './feel/aim.js';
import { settings } from './settings.js';
import { tipAllowed } from './controltiers.js';
import { raftLight, raftZone } from './render/lightstyle.js';
import { chooseRoute, judgeRoute, nextTrust, createLearning } from './ai/attendant.js';
import { createHabits, weigh, pickWeighted, RAFT_ANSWERS, RAFT_SPEED } from './ai/habits.js';
import { DARK_STRETCH, inDarkStretch } from './consequence.js';
import { upstreamStretch, streakFlow } from './ai/wrongwater.js';
import { tickChapter, allows as chapterAllows } from './chapterbeats.js';
import { moves as waterMoves, head as waterHead, gaugeLine, currentFactor } from './flow.js';
import { noteClaim } from './fieldnotes.js';
import { AMBIENT } from './sectors.js';
import { Track, EXIT_OFFSET, section } from './track.js';
import { createDirector, AFTERMATH, BANTER } from './ai/director.js';
import { createHull, CHAMBERS, CHAMBER_NAME } from './hull.js';
import { createLaneRope } from './render/lanerope.js';
import { waterOptics } from './render/waterlook.js';

const SEG = 6;
const SEGMENTS = 28;
const FOV = 72;
const FOCUS_FOV = 30;
const UP = [0, 1, 0];
const FLAT_X = [1, 0, 0], FLAT_Y = [0, 0, -1];

export function createRide(canvas, state, sector, events, opts = {}) {
  const plan = state.ride;
  const track = new Track(plan.items, plan.choices);
  const random = rng(1000 + sector.index * 31 + state.attempt * 7 + (state.seed || 0));
  // Decoration (foam, camera shake) draws from its own seeded stream: it replays from the seed like everything else,
  // and never takes numbers from the stream that decides what the run does.
  const decor = rng(0x51ed + sector.index * 131 + state.attempt * 17 + (state.seed || 0));
  const map = tileTexture(sector);
  const tileMat = { color: [1, 1, 1], metallic: 0, roughness: 0.22, map, normalMap: tileNormal(), normalScale: [1, 1], boxMapScale: 0.5 };
  // Generated surfaces (surfaces.js): stained acoustic ceiling tiles overhead, aqua pool tile under the water.
  const ceilingMat = { color: [0.92, 0.92, 0.9], metallic: 0, roughness: 0.85, map: surface('ceiling'), boxMapScale: 0.3 };
  // The caustic net is also on the floor itself as light (an emissive map), the copy the water's refraction shows.
  // Each segment's floor has its own copy of the material (same textures, so still one batch) so its glow can follow
  // that stretch's lamps.
  const CAUSTIC_GLOW = 0.42;
  const poolFloorMat = { color: [0.9, 0.95, 0.95], metallic: 0, roughness: 0.25, map: surface('aqua'), boxMapScale: 0.45, emissiveMap: causticTexture(), emissiveColor: [0.85, 1, 0.98], emission: 0.02 };
  const lampColor = linear(sector.lamp);
  const bandMat = { color: linear(sector.band || '#4d7472'), metallic: 0, roughness: 0.35 };
  // Refractive water (waterlook.js): blended, so the channel floor shows through, absorbed by depth and lifted by
  // turbidity, with a Fresnel reflection at grazing angles. No planar mirror on the raft: the channel water
  // changes height along the track, and the engine's mirror reflects at one height.
  const optics = waterOptics(sector);
  // Caustic sheets for the channel floor: one shared quad and two shared materials, so they add at most one batch.
  const causticSheet = quad();
  const causticMat = (k) => ({ color: [0.85, 1, 0.98], metallic: 0, roughness: 1, emission: 0.1 + k, emissiveColor: [0.85, 1, 0.98], map: causticTexture(), alphaMode: 'blend', opacity: 0.3, doubleSided: true });
  const causticA = causticMat(causticStrength({ light: 0.8, turbidity: optics.turbidity })), causticB = causticMat(causticStrength({ light: 0.8, turbidity: optics.turbidity }) * 0.8);
  const waterMat = () => ({ tag: 'water', color: optics.scatter, metallic: 0.2, roughness: 0.06, emission: 0.1, emissiveColor: optics.scatter, alphaMode: 'blend', opacity: 0.6, absorption: optics.absorption, turbidity: optics.turbidity });
  const slab = box(0, 1);
  const ball = sphere(28, 18);
  const lumpy = sphere(7, 5);
  const ring = torus(0.16, 40, 12);
  const thinRing = torus(0.06, 48, 10);
  const post = cylinder(16, 0.05, 1);
  const plane = quad();
  // The round tiled bore of the tunnel stretches (tube, flume, descent): one shared open cylinder in the wall tile.
  const boreGeo = boreGeometry(40);
  const parts = [];
  const P = (name, geometry, material) => {
    const p = { name, geometry, matrix: new Float32Array(16), material };
    parts.push(p);
    return p;
  };
  const glow = (color, emission, extra = {}) => ({ color, metallic: 0, roughness: 1, emission, emissiveColor: color, ...extra });
  const dark = (c = [0.02, 0.02, 0.02]) => ({ color: c, metallic: 0.2, roughness: 0.6 });
  const flat = (part, pos, sx, sy, thickness) => writeBasis(part.matrix, pos, FLAT_X, FLAT_Y, UP, sx, sy, thickness);
  /** A quad at pos facing along normal (horizontal), readable by someone looking at it. */
  const facing = (part, pos, normal, w, h) => writeBasis(part.matrix, pos, normalize(cross(scale(normal, -1), UP)), UP, normal, w, h, 1);

  // ---------- Channel segments ----------
  const segments = [];
  // Pilasters (poolrooms.js) in pale aqua glaze, no tile map: box-mapped tile on a column half sunk in a tiled wall
  // carried the wall's grid straight across it and the shape vanished (seen in screenshots). One batch for all.
  const pilMat = { color: [0.78, 0.9, 0.88], metallic: 0, roughness: 0.18 };
  for (let i = 0; i < SEGMENTS; i++) {
    segments.push({
      s: i * SEG,
      left: P(`Wall L${i}`, slab, tileMat), right: P(`Wall R${i}`, slab, tileMat), bore: P(`Bore ${i}`, boreGeo, tileMat),
      ceiling: P(`Ceiling ${i}`, slab, ceilingMat), floor: P(`Floor ${i}`, slab, { ...poolFloorMat }),
      water: P(`Water ${i}`, slab, waterMat()),
      caustA: P(`Caustic ${i}a`, causticSheet, causticA), caustB: P(`Caustic ${i}b`, causticSheet, causticB),
      belt: P(`Lift belt ${i}`, slab, { color: [0.12, 0.13, 0.12], metallic: 0.5, roughness: 0.5 }),
      lamp: P(`Lamp ${i}`, slab, glow(lampColor, 9)),
      rib: P(`Tube rib ${i}`, ring, { color: [0.35, 0.38, 0.36], metallic: 0.8, roughness: 0.35 }),
      winL: P(`Window L${i}`, slab, glow([0.5, 0.42, 0.25], 1.4)), winR: P(`Window R${i}`, slab, glow([0.5, 0.42, 0.25], 1.4)),
      figure: P(`Window figure ${i}`, slab, dark()),
      debris: P(`Debris ${i}`, slab, { color: [0.4, 0.38, 0.33], metallic: 0, roughness: 0.9 }),
      // Pilasters half sunk in the side walls, a pair on every other segment (poolrooms.js).
      pilL: P(`Pilaster L${i}`, cylinder(28, 0, 1), pilMat), pilR: P(`Pilaster R${i}`, cylinder(28, 0, 1), pilMat),
      // Pool hall dressing: decks, plastic chairs, a high window, a slide that goes into the wall.
      deckL: P(`Deck L${i}`, slab, tileMat), deckR: P(`Deck R${i}`, slab, tileMat),
      chairL: P(`Chair L${i}`, box(0.08, 2), { color: [0.93, 0.93, 0.9], metallic: 0, roughness: 0.4 }), chairR: P(`Chair R${i}`, box(0.08, 2), { color: [0.93, 0.93, 0.9], metallic: 0, roughness: 0.4 }),
      backL: P(`Chair back L${i}`, box(0.08, 2), { color: [0.93, 0.93, 0.9], metallic: 0, roughness: 0.4 }), backR: P(`Chair back R${i}`, box(0.08, 2), { color: [0.93, 0.93, 0.9], metallic: 0, roughness: 0.4 }),
      upperWin: P(`Upper window ${i}`, slab, glow([0.55, 0.62, 0.66], 0.9)),
      stairs: [0, 1, 2, 3].map((k) => P(`Stair ${i}.${k}`, slab, dark([0.05, 0.06, 0.07]))),
      slide: P(`Slide ${i}`, torus(0.12, 40, 12, Math.PI * 0.7), { color: [0.95, 0.5, 0.18], metallic: 0, roughness: 0.25 }),
      bigWin: P(`Pool window ${i}`, slab, glow([0.5, 0.75, 0.85], 1.1)),
      farRaft: P(`Far raft ${i}`, slab, dark([0.08, 0.05, 0.04])),
      marker: P(`Depth marker ${i}`, plane, { ...signMaterial('1.2 M', 'depth', 0.3, 256, 128), doubleSided: true }),
      glass: P(`Partition glass ${i}`, slab, { color: [0.6, 0.8, 0.85], metallic: 0.2, roughness: 0.05, alphaMode: 'blend', opacity: 0.25 }),
      farWater: P(`Twin water ${i}`, slab, waterMat()), farWall: P(`Twin wall ${i}`, slab, tileMat),
      post: P(`Aqueduct post ${i}`, cylinder(12, 0, 1), { color: [0.3, 0.32, 0.3], metallic: 0.7, roughness: 0.4 }),
      rules: P(`Pool rules ${i}`, plane, { ...signMaterial('POOL RULES\nNO RUNNING · NO DIVING\nNO GUESTS AFTER CLOSING', 'rule', 0.5, 512, 220), doubleSided: true }),
      // The faded waterline band every pool has. Sometimes it runs at the wrong height.
      bandL: P(`Band L${i}`, slab, bandMat), bandR: P(`Band R${i}`, slab, bandMat),
    });
  }

  // ---------- Rooms: one set of parts placed at the nearest pool or bay ----------
  const room = {
    floor: P('Room floor', slab, poolFloorMat), water: P('Room water', slab, waterMat()), ceiling: P('Room ceiling', slab, ceilingMat),
    wallL: P('Room wall L', slab, tileMat), wallR: P('Room wall R', slab, tileMat),
    back1: P('Room back 1', slab, tileMat), back2: P('Room back 2', slab, tileMat),
    front1: P('Room front 1', slab, tileMat), front2: P('Room front 2', slab, tileMat), front3: P('Room front 3', slab, tileMat),
    lamps: [0, 1, 2, 3].map((i) => P(`Room lamp ${i}`, slab, glow(lampColor, 9))),
    // The Poolrooms grammar on the route: a colonnade along the walls of the wide rooms, a tiled hoop over the mouth.
    columns: Array.from({ length: 8 }, (_, i) => P(`Room column ${i}`, cylinder(28, 0, 1), tileMat)),
    arch: P('Room arch', torus(0.14, 48, 12), tileMat),
    // A slide tube crossing high over the room, wall to wall, painted in one of the lore's colours.
    overpass: P('Room slide', cylinder(16, 0, 1), { color: [0.25, 0.55, 0.7], metallic: 0.1, roughness: 0.35, emission: 0.02 }),
    gates: [0, 1].map((i) => P(`Gate ${i}`, slab, { color: [0.3, 0.32, 0.3], metallic: 0.8, roughness: 0.35 })),
    arrows: [0, 1].map((i) => ({
      shaft: P(`Arrow shaft ${i}`, slab, glow([1, 0.7, 0.2], 3)),
      headA: P(`Arrow head A${i}`, slab, glow([1, 0.7, 0.2], 3)),
      headB: P(`Arrow head B${i}`, slab, glow([1, 0.7, 0.2], 3)),
    })),
    stub: Array.from({ length: 4 }, (_, i) => ({
      left: P(`Stub L${i}`, slab, tileMat), right: P(`Stub R${i}`, slab, tileMat), ceiling: P(`Stub C${i}`, slab, tileMat), water: P(`Stub W${i}`, slab, waterMat()),
    })),
    platform: P('Dock platform', slab, { color: [0.55, 0.57, 0.52], metallic: 0, roughness: 0.8 }),
    tether: P('Mooring post', post, { color: [0.75, 0.6, 0.15], metallic: 0.6, roughness: 0.4 }),
    beacon: P('Safe Room beacon', ball, glow([0.35, 1, 0.5], 6)),
    lampPost: P('Inspection lamp', ball, glow([1, 0.95, 0.8], 7)),
    figure: P('Platform figure', cylinder(12, 0.2, 2), dark([0.05, 0.05, 0.06])),
    door: P('Pressure door', slab, { color: [0.12, 0.3, 0.18], metallic: 0.8, roughness: 0.3 }),
    doorFrame: P('Pressure door frame', slab, { color: [0.15, 0.16, 0.15], metallic: 0.8, roughness: 0.4 }),
  };
  // Signs are textured per room, so each room in the plan gets its own sign parts.
  const roomSigns = new Map();
  for (const r of collectRooms(plan.items)) {
    const set = {};
    if (r.type === 'pool') {
      set.exits = r.exits.map((ex, i) => P(`Exit sign ${r.id}.${i}`, plane, { ...signMaterial(`${ex.label}\n${ex.note}`, ex.locked ? 'amber' : 'sign', 0.9, 512, 160), doubleSided: true }));
      if (r.dock) set.info = P(`Dock info ${r.id}`, plane, { ...signMaterial(`DOCK\n${r.dock.beacon}\n${r.dock.sight}`, 'safe', 0.8, 640, 240), doubleSided: true });
    } else if (r.type === 'bay') {
      set.info = P(`Bay sign ${r.id}`, plane, { ...signMaterial('SAFE ROOM\nARRIVAL BAY · PRESSURE SEALED', 'safe', 1.2, 512, 200), doubleSided: true });
      // The lettering is ordinary. The information is wrong.
      set.count = P(`Bay count ${r.id}`, plane, { ...signMaterial('GUESTS ADMITTED: 04\nGUESTS RETURNED: 03\nDISCREPANCY: NONE', 'count', 1.1, 512, 220), doubleSided: true });
    }
    roomSigns.set(r.id, set);
  }
  const voidWall = P('Spillway void', slab, { color: [0, 0, 0], metallic: 0, roughness: 1 });

  // ---------- The raft ----------
  const raft = {
    lip: P('Raft', torus(0.26, 48, 16), { color: linear('#b19a50'), metallic: 0, roughness: 0.55, map: surface('pvc'), boxMapScale: 1.6 }), // worn safety yellow, damp, patched; PVC seams (generated detail map)
    rope: P('Raft rope', torus(0.025, 64, 6), { color: [0.42, 0.33, 0.2], metallic: 0, roughness: 0.9 }),
    straps: [0, 1, 2, 3, 4, 5].map((i) => P(`Raft strap ${i}`, torus(0.09, 32, 6), { color: [0.06, 0.07, 0.07], metallic: 0.1, roughness: 0.7 })),
    case: P('Supply case', box(0.04, 2), { color: [0.62, 0.63, 0.6], metallic: 0.5, roughness: 0.45 }),
    caseStrap: P('Supply case strap', slab, { color: [0.06, 0.07, 0.07], metallic: 0.1, roughness: 0.7 }),
    seat: P('Opposite seat', box(0.2, 3), { color: [0.07, 0.12, 0.2], metallic: 0, roughness: 0.8 }),
    strap: P('Seat restraint', slab, { color: [0.12, 0.12, 0.13], metallic: 0.3, roughness: 0.6 }),
    panel: P('Maintenance panel', slab, { color: [0.2, 0.22, 0.2], metallic: 0.6, roughness: 0.4, emission: 0.6, emissiveColor: [0.4, 1, 0.6] }),
    patches: [0, 1, 2].map((i) => P(`Raft patch ${i}`, slab, { color: [0.45, 0.45, 0.42], metallic: 0.2, roughness: 0.8 })),
    headlamp: P('Raft headlamp', slab, glow([1, 0.95, 0.85], 8)),
    // Details the crew knows by heart: Dez's repair tape around the tube, June's map under a strap.
    tape: [0, 1, 2].map((i) => P(`Dez's repair tape ${i}`, torus(0.12, 32, 6), { color: [0.6, 0.55, 0.38], metallic: 0, roughness: 0.75 })),
    map: P('June\'s map under a strap', box(0.02, 2), { color: [0.82, 0.8, 0.7], metallic: 0, roughness: 0.95 }),
    // Every scuff and patch the raft has ever had. They stay.
    marks: Array.from({ length: 9 }, (_, i) => P(`Hull mark ${i}`, slab, { color: [0.45, 0.45, 0.42], metallic: 0.2, roughness: 0.8 })),
    bubbles: Array.from({ length: 6 }, (_, i) => P(`Leak bubble ${i}`, sphere(8, 6), { color: [0.8, 0.92, 0.95], metallic: 0, roughness: 0.05 })),
    paddleShaft: P('Paddle shaft', post, { color: [0.55, 0.5, 0.42], metallic: 0.3, roughness: 0.6 }),
    paddleBlade: P('Paddle blade', slab, { color: [0.9, 0.5, 0.12], metallic: 0, roughness: 0.5 }),
    line: P('Safety line', slab, { color: [0.95, 0.8, 0.2], metallic: 0, roughness: 0.6 }),
    handle: P('Grab handle', torus(0.1, 24, 8), glow([1, 0.75, 0.2], 1.2, { color: [1, 0.7, 0.2] })),
    grip: P('Undertow grip', lumpy, dark([0.004, 0.01, 0.012])),
  };
  const passenger = {
    drips: [0, 1, 2].map((i) => P(`Drip ${i}`, sphere(8, 6), { color: [0.6, 0.8, 0.85], metallic: 0, roughness: 0.1 })),
    reflection: P('Reflection', slab, dark([0.01, 0.015, 0.02])),
    body: P('Passenger', cylinder(14, 0.4, 2), { color: [0.78, 0.8, 0.76], metallic: 0, roughness: 0.4 }),
    head: P('Passenger head', sphere(14, 10), { color: [0.8, 0.82, 0.78], metallic: 0, roughness: 0.3 }),
  };

  // ---------- The reference chapter: the closed wave pool ----------
  const wave = {
    sign: P('Wave display', plane, { ...signMaterial('WAVES BEGIN IN\n00:00', 'count', 1.2, 512, 220), doubleSided: true }),
    exit: P('Submerged exit glow', slab, glow([0.45, 0.8, 0.55], 1.4)),
    exitSign: P('Submerged exit sign', plane, { ...signMaterial('EXIT', 'safe', 0.7, 256, 96), doubleSided: true }),
    // A real body of water over the exit: the liquid pass refracts the sign beneath it.
    liquid: P('Water over the exit', slab, { tag: 'liquid', color: linear('#7aa6a8'), metallic: 0, roughness: 0.05 }),
    diverter: P('Diverter relay', box(0.04, 2), { color: linear('#c45a50'), metallic: 0.4, roughness: 0.5, emission: 1.2, emissiveColor: linear('#c45a50') }),
    arc: P('Relay arc', slab, glow([0.8, 0.9, 1], 10)),
    s: 0, active: false, divS: 0, divSide: 1, divActive: false, divDone: false, arcT: 0,
  };
  // Impact effects from a fixed pool (effectpool.js): sparks in the blaster's colour, droplets where a shot hits water.
  const effects = createEffectPool();
  const fxDot = sphere(8, 6);
  // One material per kind, shared, so each kind draws as one instanced batch.
  const bubbleMat = { color: [0.8, 0.93, 0.95], metallic: 0, roughness: 0.05, emission: 0.2, emissiveColor: [0.8, 0.93, 0.95] };
  const foamPatchMat = { color: [0.86, 0.93, 0.92], metallic: 0, roughness: 0.6, emission: 0.2, emissiveColor: [0.86, 0.93, 0.92] };
  const fxParts = {
    spark: Array.from({ length: effects.sizes.spark }, (_, i) => P(`Spark ${i}`, fxDot, glow([1, 0.9, 0.6], 8))),
    droplet: Array.from({ length: effects.sizes.droplet }, (_, i) => P(`Droplet ${i}`, fxDot, { color: [0.75, 0.9, 0.92], metallic: 0, roughness: 0.05, emission: 0.3, emissiveColor: [0.75, 0.9, 0.92] })),
    bubble: Array.from({ length: effects.sizes.bubble }, (_, i) => P(`Bubble ${i}`, fxDot, bubbleMat)),
    foam: Array.from({ length: effects.sizes.foam }, (_, i) => P(`Foam ${i}`, fxDot, foamPatchMat)),
  };
  const drawFx = () => { for (const [k, list] of Object.entries(fxParts)) effects.slots(k).forEach((p, i) => { if (!p.on) { hide(list[i]); return; } const sz = p.size * (1 - effects.fade(p) * 0.7); writeYaw(list[i].matrix, p.pos, 0, sz, k === 'foam' ? sz * 0.06 : sz, sz); if (k === 'spark') list[i].material.emissiveColor = p.color; }); };
  // Water disturbances (waterfx.js): up to six rings at once, the raft's wake (two arms at the Kelvin angle and a
  // churned trail) and foam streaks carried by the current. Fixed parts, hidden when idle.
  const field = createWaterField();
  const foamMat = (e, blend = false) => ({ color: [0.82, 0.92, 0.92], metallic: 0, roughness: 0.15, emission: e, emissiveColor: [0.82, 0.92, 0.92], ...(blend ? { alphaMode: 'blend', opacity: 0.4 } : {}) });
  const ringGeo = thinRing; // a torus the scene already draws, so the rings add no batch
  const ringMat = foamMat(0.25), wakeMat = foamMat(0.2, true), streakMat = foamMat(0.15, true); // shared: one batch each
  const ringParts = field.rings.map((_, i) => P(`Water ring ${i}`, ringGeo, ringMat));
  const wakeParts = [0, 1, 2].map((i) => P(`Wake ${i}`, box(), wakeMat));
  const STREAKS = 8, STREAK_SPAN = 40;
  const streakParts = Array.from({ length: STREAKS }, (_, i) => P(`Current streak ${i}`, box(), streakMat));
  /** A disturbance on the water: a ring, and the engine's own ripple when it is strong enough. */
  const stir = (pos, kind = 'splash') => {
    field.impulse([pos[0], track.at(s).p[1], pos[2]], kind, time);
    const st = field.strongest();
    if (st && st.time === time) { ripple = [...st.at]; rippleTime = time; }
  };
  let strokeSide = 1;
  function drawWater(base, fwd) {
    const wy = track.at(s).p[1];
    field.rings.forEach((r, i) => {
      const sh = ringShape(r, time);
      if (!sh) { hide(ringParts[i]); return; }
      writeBasis(ringParts[i].matrix, [sh.at[0], sh.at[1] + 0.01, sh.at[2]], [1, 0, 0], [0, 0, -1], [0, 1, 0], sh.radius, sh.radius, Math.max(0.05, sh.fade * 0.6));
    });
    const afloat = !overboard && !(capsize && capsize.t > 0.6) && Math.abs(base[1] - wy) < 0.6;
    const strips = afloat ? wakeStrips([base[0], wy, base[2]], [fwd[0], fwd[2]], speed) : [];
    wakeParts.forEach((part, i) => { const w = strips[i]; if (!w) { hide(part); return; } writeYaw(part.matrix, [w.centre[0], wy + 0.012, w.centre[2]], w.yaw, w.width, 0.01, w.length); });
    // Foam where the water makes it (waterfx.js foamLevel): fast sections whiten, still ones stay clear. From the
    // decoration stream, so it never changes what the run does.
    const lvl = foamLevel({ flow: track.sectionAt(s).sec?.speed ?? 0, turbidity: optics.turbidity });
    if (lvl > 0 && decor() < lvl * 0.05) effects.burst('foam', track.lateral(s + 3 + decor() * 10, (decor() * 2 - 1) * (Math.min(track.sectionAt(s).sec?.half ?? 3, 6) - 0.6), 0.01), { count: 1, speed: 0.3, spread: 1 });
    // Current streaks are anchored to the channel, not the raft: they slide past the walls at the current's speed.
    const sec = track.sectionAt(s).sec;
    // Inside the wrong stretch (ai/wrongwater.js) the streaks slide upstream while the raft is carried down.
    const from = s - 10, flow = streakFlow(sec?.speed ?? 0, upstream, s), half = Math.min(sec?.half ?? 3, 6);
    streaks(STREAKS, STREAK_SPAN, flow, time).forEach((st, i) => {
      const sw = from + ((((st.along - from) % STREAK_SPAN) + STREAK_SPAN) % STREAK_SPAN);
      const edge = Math.min(sw - from, from + STREAK_SPAN - sw) / 4;
      const k = st.fade * Math.min(1, edge);
      if (k < 0.05 || sec?.sky) { hide(streakParts[i]); return; }
      const a = track.lateral(sw, st.side * (half - 0.5), 0.008), b = track.lateral(sw + 1, st.side * (half - 0.5), 0.008);
      writeYaw(streakParts[i].matrix, a, Math.atan2(b[0] - a[0], b[2] - a[2]), 0.06 * k, 0.01, 1.6 * k);
    });
  }
  // Remembered death on the water: a flotation vest caught against the wall at the spot.
  const deathAt = sector.variant?.deathAt?.mode === 'ride' && sector.variant.deathAt.f != null ? sector.variant.deathAt : null;
  const deathVest = P('Vest caught against the wall', box(0.03, 2), { color: linear('#b46a3c'), metallic: 0, roughness: 0.65 });
  if (sector.variant && Object.keys(sector.variant).some((k) => k !== 'notes') && !opts.resumeS) setTimeout(() => hud.say('THE ATTENDANT', sector.variant.dangerous ? 'Welcome back, guest. We kept your place.' : 'Welcome back, guest. Some improvements have been made since your last visit.', 'attendant', true), 2500);
  // Where the raft is going: a faint line of foam, so momentum, currents and a soft side can be read before they bite.
  const traj = Array.from({ length: 7 }, (_, i) => P(`Trajectory ${i}`, slab, glow([0.5, 0.56, 0.55], 0.06, { color: [0.2, 0.24, 0.24], roughness: 0.6 })));
  let ambientT = null;
  let reticleTick = 0, hoverTarget = false;
  // Tap Ping to mark or radio-check; hold for the callout strip.
  const callouts = createCallouts({
    step: 0.16,
    ping: () => ping(fx.eye, fx.aim || fx.fwd),
    call: (c) => {
      ping(fx.eye, fx.aim || fx.fwd);
      hud.say(state.name.toUpperCase(), c.line, 'crew');
      const who = crewAvailable()[0];
      if (who) setTimeout(() => hud.say(who.toUpperCase(), c.reply[Math.floor(random() * c.reply.length)], 'crew'), 900);
      if (c.id === 'help' && crewAvailable().length) protect = Math.max(protect, 2); // the crew turns to cover you
    },
  });

  // ---------- Omens ----------
  // Things that happen before anything attacks. Each holds the director (no swarm lands on top of it), hushes
  // the PA and banter, and sometimes pays off with something real. Players should sometimes be right.
  const omenParts = {
    platform: P('Falling maintenance platform', box(0.04, 2), { color: [0.2, 0.22, 0.22], metallic: 0.6, roughness: 0.55 }),
    pale: P('Under the raft', sphere(7, 5), { color: [0.7, 0.72, 0.66], metallic: 0, roughness: 0.3, alphaMode: 'blend', opacity: 0.7 }),
    shadow: P('Its shadow', box(0, 1), { color: [0.004, 0.008, 0.01], metallic: 0.2, roughness: 0.6 }),
    dent: P('Dent in the tube', sphere(10, 6), { color: [0.07, 0.06, 0.03], metallic: 0, roughness: 0.9 }),
  };
  let omen = null, omenCool = 40, lastOmen = '', squeakT = 0;
  // What you have been doing on the raft (ai/habits.js) decides which omen comes, and a hard fight holds them off.
  const habits = createHabits();
  let habHealth = state.health;
  // A learned tell (ai/attendant.js createLearning): on the water the answer to a swelling Bloom is the shove. After you
  // have shoved three of them back, one Bloom in this attraction leans into the shove instead. It breathes in twice as
  // it swells and the first time it is captioned; timing and damage are unchanged. The answer is to shoot it.
  const learning = createLearning();
  let learnedTold = false;
  // A stretch of lamps that has gone out: dark between edge and far. The edge walks toward the raft as the
  // lights die, then away from it as they come back.
  const lightsOut = (segS) => omen?.kind === 'lights' && segS >= omen.edge && segS <= omen.far;

  // ---------- Co-op and arcade parts ----------
  const pingMark = P('Ping marker', torus(0.06, 32, 8), glow([0.4, 1, 0.9], 6));
  const crewBeam = P('Crew cover fire', slab, glow([0.6, 1, 0.8], 10));
  const hookRope = P('Hook line', slab, { color: [0.95, 0.8, 0.2], metallic: 0, roughness: 0.6 });
  const hookHead = P('Hook', torus(0.05, 18, 6), { color: [0.6, 0.6, 0.6], metallic: 0.9, roughness: 0.3 });
  // The crew in the raft (after they regroup at the first Safe Room). Distinct silhouettes, the only warm colours.
  // The crew in the raft (after they regroup at the first Safe Room); the figure itself is in crewfigure.js.
  const crewFigs = ['mars', 'dez', 'tubs', 'june'].map((id) => createCrewFigure(P, id));
  const SEATS = [[-1.0, 1.6], [1.02, 1.4], [-1.1, 0.75]]; // on the gunwales, out of the line of fire
  function placeCrew(base, rgt, fwd, up) {
    const aboard = (state.regrouped || state.sectorIndex > 0) && !state.endless ? Object.keys(state.crewState).filter((c) => !(state.forgotten || []).includes(c) && state.crewState[c] !== 'grabbed') : [];
    let seat = 0;
    for (const f of crewFigs) {
      const on = aboard.includes(f.id) && seat < SEATS.length && !(capsize && capsize.t > 0.6 && capsize.t < 4.4);
      if (!on) { hideCrewFigure(f); continue; }
      const [x, z] = SEATS[seat++];
      const hurt = state.crewState[f.id] === 'hurt';
      const duck = braced || hurt || flowT > 0 || shake > 0.45 ? 0.25 : 0; // they brace with you, and when the water turns
      const sway = Math.sin(time * 1.3 + seat) * 0.03 + (paddleT > 0.5 ? Math.sin(strokePhase * Math.PI * 2) * 0.06 : 0);
      const p = add(add(add(base, scale(rgt, x + sway)), scale(fwd, z)), scale(up, 0.12));
      // They lean into turns (against the slide), and jolt on impacts; bracing hunches them forward.
      // The crew lurch with the same springs as the camera: a hit from the left throws them right, then they settle.
      const lurch = -camRig.get('roll') * 0.12 + camRig.get('heave') * 0.04 * (seat % 2 ? 1 : -1);
      const upL = normalize(add(add(up, scale(rgt, clamp(-velX * 0.05 + lurch, -0.3, 0.3) + (shake > 0.3 ? Math.sin(time * 40 + seat) * 0.05 : 0))), scale(fwd, duck * 0.8)));
      poseSeated(f, { p, rgt, fwd, up, upL, side: x < 0 ? -1 : 1, stroke: paddleT > 0.5 ? Math.sin(strokePhase * Math.PI * 2) * 0.12 : 0, duck });
    }
  }
  // The climber: pale, waterlogged, too long in the arm. It hauls itself over the tube rather than standing up.
  const climberSkin = { color: [0.62, 0.64, 0.58], metallic: 0, roughness: 0.22 };
  const climberPart = {
    body: P('Climber', cylinder(12, 0.45, 3), climberSkin),
    head: P('Climber head', lumpy, climberSkin),
    arms: [0, 1].map((i) => P(`Climber arm ${i}`, cylinder(8, 0.4, 2), climberSkin)),
    hands: [0, 1].map((i) => P(`Climber hand ${i}`, lumpy, { ...climberSkin, color: [0.7, 0.7, 0.64] })),
  };
  const tug = { line: P('Tug line', slab, { color: [0.95, 0.8, 0.2], metallic: 0, roughness: 0.6 }), hand: P('Hand in the water', sphere(10, 8), { color: [0.85, 0.75, 0.68], metallic: 0, roughness: 0.4 }), grip: P('Grip on the crewmate', lumpy, dark([0.004, 0.01, 0.012])) };
  const restrainedPart = { body: P('Restrained figure', cylinder(12, 0.3, 2), { color: [0.75, 0.7, 0.62], metallic: 0, roughness: 0.6 }), strap: P('Restraint', torus(0.08, 24, 8), glow([1, 0.4, 0.2], 2.5)), window: P('Observation window', slab, glow([0.8, 0.9, 1], 1.4)) };
  const ballastParts = {
    body: P('Ballast', lumpy, { color: [0.12, 0.13, 0.1], metallic: 0.2, roughness: 0.7 }),
    core: P('Ballast core', ball, glow([1, 0.3, 0.15], 0.02, { color: [0.3, 0.05, 0.03] })),
    anchors: [0, 1, 2].map((i) => P(`Ballast anchor ${i}`, slab, { color: [0.22, 0.18, 0.15], metallic: 0, roughness: 0.8 })),
    knots: [0, 1, 2].map((i) => P(`Ballast growth ${i}`, lumpy, glow([1, 0.5, 0.2], 1.2, { color: [0.4, 0.15, 0.08] }))),
    vests: [0, 1, 2, 3].map((i) => P(`Ballast vest ${i}`, box(0.05, 2), { color: [0.95, 0.45, 0.08], metallic: 0, roughness: 0.6 })),
  };

  // ---------- Entities ----------
  const blooms = Array.from({ length: 20 }, (_, i) => ({
    core: P(`Bloom ${i}`, ball, { color: [0.62, 0.66, 0.6], metallic: 0, roughness: 0.15, emission: 0.02, emissiveColor: [0.77, 0.35, 0.31], alphaMode: 'blend', opacity: 0.62 }),
    heart: P(`Bloom heart ${i}`, sphere(12, 8), glow(linear('#c45a50'), 2.2, { color: [0.35, 0.06, 0.05] })),
    spikes: P(`Bloom spikes ${i}`, slab, dark([0.12, 0.02, 0.02])),
    // Folds of the same waterlogged stuff, faceted and uneven, so no two Blooms share an outline.
    lobes: [0, 1, 2].map((j) => P(`Bloom fold ${i}.${j}`, lumpy, { color: [0.5, 0.54, 0.5], metallic: 0, roughness: 0.25, emission: 0.02, emissiveColor: [0.77, 0.35, 0.31], alphaMode: 'blend', opacity: 0.7 })),
    threads: [0, 1].map((j) => P(`Bloom thread ${i}.${j}`, cylinder(6, 0, 1), { color: [0.32, 0.34, 0.31], metallic: 0, roughness: 0.4, alphaMode: 'blend', opacity: 0.55 })),
    seed: i * 2.39,
    active: false, pos: [0, 0, 0], hp: 2, phase: 0, dying: 0, drift: [0, 0, 0],
  }));
  const signals = Array.from({ length: 8 }, (_, i) => ({ ring: P(`Signal ${i}`, ring, glow(linear('#86aa8a'), 1.4, { color: linear('#86aa8a'), roughness: 0.4 })), plate: P(`Signal plate ${i}`, box(0.06, 2), { color: [0.05, 0.07, 0.07], metallic: 0.3, roughness: 0.7 }), active: false, pos: [0, 0, 0], yaw: 0, used: 0 }));
  // Lane ropes: disc floats on a steel cable between two wall anchors (lanerope.js). Each float target is a run of discs.
  const ropes = Array.from({ length: 2 }, (_, i) => ({
    body: createLaneRope(P, `Lane rope ${i}`, 5, { emission: 0.6 }),
    floats: Array.from({ length: 5 }, () => ({ alive: true, pos: [0, 0, 0] })),
    active: false, s: 0,
  }));
  const patches = Array.from({ length: 3 }, (_, i) => ({
    patch: P(`Undertow ${i}`, cylinder(48, 0, 1), { color: [0.004, 0.01, 0.012], metallic: 0.9, roughness: 0.02 }),
    eye: P(`Undertow glint ${i}`, ball, glow([1, 0.1, 0.05], 0.02, { color: [0.2, 0, 0] })),
    active: false, s: 0, offset: 0, hp: 4,
  }));
  const wake = {
    a: P('Wake A', slab, dark([0.01, 0.02, 0.03])), b: P('Wake B', slab, dark([0.01, 0.02, 0.03])), shape: P('Wake shape', lumpy, dark([0.005, 0.008, 0.01])),
    active: false, phase: 'idle', ws: 0, dist: 30, thumpTimer: 0, stun: 0,
  };
  const valve = {
    wheel: P('Drain valve', torus(0.12, 40, 12), glow([0.3, 0.65, 1], 2.5, { color: [0.2, 0.55, 1], roughness: 0.3 })),
    bar: P('Drain valve spoke', slab, glow([0.3, 0.65, 1], 2.5, { color: [0.2, 0.55, 1], roughness: 0.3 })),
    plate: P('Drain valve plate', slab, dark([0.06, 0.08, 0.1])),
    grout: P('Grout over valve', sphere(16, 8), dark([0.03, 0.03, 0.025])),
    active: false, pos: [0, 0, 0], yaw: 0, turned: 0, hits: 0, covered: 0, side: 1,
  };
  const breaker = {
    bar: P('Breaker bar', slab, glow([1, 0.75, 0.2], 2.5)), plate: P('Breaker plate', slab, dark([0.06, 0.06, 0.05])),
    active: false, pos: [0, 0, 0], yaw: 0, sec: null,
  };
  const linked = {
    rings: [0, 1, 2].map((i) => ({
      part: P(`Linked target ${i}`, thinRing, glow([1, 0.85, 0.3], 2.5)),
      digit: P(`Linked digit ${i + 1}`, plane, { ...signMaterial(String(i + 1), 'amber', 1.5, 128, 128), doubleSided: true }),
      unknown: P(`Linked unknown ${i}`, plane, { ...signMaterial('?', 'amber', 1, 128, 128), doubleSided: true }),
      pos: [0, 0, 0], hit: false, number: 0,
    })),
    sensor: P('Maintenance sensor', slab, glow([0.4, 0.85, 1], 1.5, { color: [0.1, 0.2, 0.25] })),
    active: false, s: 0, next: 1, read: 0, sensorPos: [0, 0, 0], yaw: 0, flash: 0,
  };
  const anomalies = Array.from({ length: 3 }, (_, i) => ({ part: P(`Anomaly ${i}`, lumpy, glow([0.85, 0.8, 1], 1.6, { color: [0.85, 0.85, 0.9], roughness: 0.2 })), active: false, pos: [0, 0, 0], outcome: 'cache', visible: false }));
  const caches = Array.from({ length: 3 }, (_, i) => ({ part: P(`Supply crate ${i}`, box(0.06, 2), { color: [0.75, 0.62, 0.2], metallic: 0.2, roughness: 0.6, emission: 0.5, emissiveColor: [1, 0.8, 0.3] }), active: false, pos: [0, 0, 0], falling: 0, item: 'cell' }));
  const spill = { grate: P('Spillway grate', slab, dark([0.05, 0.05, 0.05])), sheet: P('Spillway water', slab, glow([0.75, 0.9, 1], 1.4)), active: false, s: 0, side: 1, passed: false };
  const lifeguard = {
    legs: [P('Chair leg L', post, { color: [0.92, 0.92, 0.9], metallic: 0, roughness: 0.4 }), P('Chair leg R', post, { color: [0.92, 0.92, 0.9], metallic: 0, roughness: 0.4 })],
    seat: P('Chair seat', slab, { color: [0.92, 0.92, 0.9], metallic: 0, roughness: 0.4 }),
    body: P('Lifeguard', cylinder(20, 0.3, 3), { color: [0.82, 0.55, 0.45], metallic: 0, roughness: 0.75 }),
    head: P('Lifeguard head', ball, { color: [0.8, 0.55, 0.45], metallic: 0, roughness: 0.7 }),
    glasses: P('Lifeguard glasses', slab, { color: [0.01, 0.01, 0.01], metallic: 1, roughness: 0.05 }),
    lamp: P('Warning lamp', ball, glow([1, 0.2, 0.1], 8)),
    breaker: P('Lamp breaker', slab, glow([1, 0.75, 0.2], 2)),
    sign: P('Lifeguard rule', plane, { ...signMaterial('NO BLASTER DISCHARGE\nWHILE THE LAMP IS LIT', 'rule', 0.7, 512, 200), doubleSided: true }),
    active: false, s: 0, side: 1, violations: 0, stopped: false, gone: false, lampOn: false,
  };
  const unloading = {
    platform: P('Unloading platform', slab, { color: [0.6, 0.6, 0.55], metallic: 0, roughness: 0.8 }),
    sign: P('Unloading sign', plane, { ...signMaterial('UNLOADING STATION\nPLEASE REMAIN SEATED', 'sign', 0.8, 512, 160), doubleSided: true }),
    active: false, s: 0, said: false,
  };
  const distant = {
    lip: P('Distant raft', torus(0.3, 32, 12), { color: [0.75, 0.32, 0.12], metallic: 0, roughness: 0.6, map: surface('pvc'), boxMapScale: 1.6 }),
    figure: P('Distant rider', cylinder(12, 0.3, 2), dark([0.04, 0.04, 0.05])),
    vests: [0, 1, 2, 3].map((i) => P(`Folded vest ${i}`, box(0.2, 2), { color: [1, 0.45, 0.1], metallic: 0, roughness: 0.6 })),
    active: false, parked: false,
  };
  const locker = {
    frame: P('Locker window', slab, dark([0.08, 0.07, 0.06])), light: P('Locker light', slab, glow([1, 0.85, 0.6], 2)),
    items: [P('Locker towels', box(0.1, 2), { color: [0.9, 0.9, 0.88], metallic: 0, roughness: 0.9 }), P('Locker armband', torus(0.3, 24, 10), { color: [1, 0.5, 0.1], metallic: 0, roughness: 0.5 }), P('Locker wristband', torus(0.2, 24, 10), { color: [0.9, 0.9, 0.9], metallic: 0, roughness: 0.4 }), P('Locker folded guest', box(0.3, 2), { color: [0.85, 0.83, 0.78], metallic: 0, roughness: 0.4 })],
    pump: P('Locker pump ring', torus(0.12, 40, 12), glow([1, 0.6, 0.2], 2.2)),
    active: false, sec: null, s: 0, lightOn: false,
  };
  const clouds = Array.from({ length: 14 }, (_, i) => ({ part: P(`Cloud ${i}`, box(0.4, 3), { tag: 'unlit', color: [0.97, 0.98, 1], metallic: 0, roughness: 1 }), base: [0, 0, 0] }));
  const towers = Array.from({ length: 7 }, (_, i) => P(`Tower ${i}`, slab, tileMat));
  const floaters = Array.from({ length: 2 }, (_, i) => ({
    fig: createCrewFigure(P, 'visitor', ` floater ${i}`, VISITOR_LOOK),
    active: false, s: 0, offset: 0, survivor: true, state: 'floating', hp: 2,
  }));
  // ---------- Raft movement content ----------
  // Gate markers are channel buoys: a worn safety-yellow can with a black band and a small lamp on top. The lamp
  // carries the readability; the body stays matte so it never blooms into a blob up close.
  const buoy = () => P('Gate marker', cylinder(14, 0.3, 3), { color: linear('#b19a50'), metallic: 0, roughness: 0.7 });
  const buoyBand = () => P('Gate marker band', cylinder(14, 0.1, 2), { color: [0.03, 0.035, 0.035], metallic: 0, roughness: 0.8 });
  const buoyLamp = () => P('Gate marker lamp', sphere(10, 6), glow([1, 0.6, 0.2], 2.2, { color: [0.6, 0.35, 0.1] }));
  const gateSets = Array.from({ length: 3 }, () => ({ a: buoy(), b: buoy(), aBand: buoyBand(), bBand: buoyBand(), aLamp: buoyLamp(), bLamp: buoyLamp(), active: false, s: 0, lane: 0, done: false }));
  let gateStreak = 0;
  // Service tokens: a line of them on the water draws the line to take. All of one line is a FULL LINE.
  const tokens = Array.from({ length: 7 }, (_, i) => ({ part: P(`Service token ${i}`, cylinder(14, 0, 1), glow(linear('#b19a50'), 0.9, { color: linear('#b19a50'), metallic: 0.8, roughness: 0.3 })), active: false, s: 0, lane: 0, line: 0 }));
  let tokenCool = 22, tokenLine = 0, tokenGot = 0, tokenMissed = false;
  // A drop: something the facility lets go of after a fight. Drive through it or shoot it.
  const DROPS = {
    double: { name: 'DOUBLE FLOW', color: [1, 0.85, 0.3], line: 'Guest performance is being counted twice. Thirty seconds.' },
    cell: { name: 'FULL CELL', color: [0.6, 1, 0.5], line: 'Your equipment has been topped up. You are welcome.' },
    pressure: { name: 'MAX PRESSURE', color: [0.5, 0.85, 1], line: 'Flotation restored to operating pressure.' },
    purge: { name: 'SYSTEM PURGE', color: [1, 0.45, 0.4], line: 'System purge. Please keep hands and faces away from the drains.' },
  };
  const drop = { part: P('Facility drop', cylinder(16, 0.1, 2), glow([1, 0.85, 0.3], 2.2, { color: [0.3, 0.3, 0.28], metallic: 0.7, roughness: 0.3 })), ring: P('Facility drop ring', torus(0.08, 24, 8), glow([1, 0.85, 0.3], 1.4)), active: false, s: 0, lane: 0, kind: 'double' };
  // An Attendant assessment: an optional test, offered once a sector. Passing pays; failing costs nothing.
  let assess = null, assessAt = 18 + random() * 10;
  const debrisPool = Array.from({ length: 3 }, (_, i) => ({ a: P(`Floating debris ${i}`, box(0.15, 2), { color: [0.6, 0.55, 0.45], metallic: 0, roughness: 0.8 }), b: P(`Floating chair ${i}`, box(0.08, 2), { color: [0.93, 0.93, 0.9], metallic: 0, roughness: 0.4 }), active: false, s: 0, lane: 0, done: false }));
  const pickups = Array.from({ length: 3 }, (_, i) => ({ part: P(`Air pickup ${i}`, box(0.12, 2), glow([0.6, 0.85, 0.7], 1.6, { color: [0.4, 0.6, 0.5] })), active: false, s: 0, lane: 0, item: 'parts', done: false }));
  const ramp = {
    lip: P('Ramp lip', slab, tileMat), foam: P('Ramp foam', slab, glow([0.9, 0.97, 1], 2.2)),
    chev: [0, 1, 2].map((i) => P(`Ramp chevron ${i}`, slab, glow([1, 0.8, 0.2], 2.5))),
    active: false, s: 0, lane: 0, fork: null, decided: false,
  };
  const sluice = {
    wheel: P('Sluice control', torus(0.12, 40, 12), glow([0.2, 1, 0.9], 2.5)),
    sign: P('Sluice sign', plane, { ...signMaterial('SLUICE\nMAINTENANCE BYPASS', 'sign', 0.8, 384, 160), doubleSided: true }),
    active: false, pos: [0, 0, 0], yaw: 0, hits: 0, fork: null, side: 1,
  };
  const stranded = {
    body: P('Stranded Drainer', cylinder(12, 0.3, 2), { color: [0.95, 0.55, 0.15], metallic: 0, roughness: 0.6 }),
    head: P('Stranded Drainer head', sphere(12, 8), { color: [0.75, 0.6, 0.5], metallic: 0, roughness: 0.6 }),
    ledge: P('Ledge', slab, tileMat),
    active: false, s: 0, side: 1, hp: 4, window: 0, spawnT: 0, fork: null, resolved: false, pos: [0, 0, 0],
  };
  const bulkhead = { door: P('Bulkhead', slab, { color: [0.35, 0.36, 0.33], metallic: 0.8, roughness: 0.35 }), active: false, fork: null, forkS: 0, t: 0, total: 0, decided: false };
  const crewRaft = {
    lip: P('Crew raft', torus(0.3, 32, 12), { color: [0.75, 0.32, 0.12], metallic: 0, roughness: 0.6 }),
    riders: [0, 1, 2].map((i) => P(`Crew rider ${i}`, cylinder(12, 0.3, 2), { color: [0.95, 0.5, 0.15], metallic: 0, roughness: 0.6 })),
    active: false, sec: null, hits: 0, spawnT: 0, pos: [0, 0, 0],
  };
  const lockMarks = Array.from({ length: 6 }, (_, i) => P(`Lock ${i}`, torus(0.05, 32, 8), glow(linear('#c45a50'), 3)));
  const volleyBeams = Array.from({ length: 6 }, (_, i) => P(`Volley beam ${i}`, box(0, 1), glow([1, 0.5, 0.4], 12)));
  const shots = Array.from({ length: 8 }, (_, i) => ({ part: P(`Spitter shot ${i}`, sphere(14, 10), glow([0.8, 0.3, 1], 5)), active: false, pos: [0, 0, 0], from: null, reflect: false, t: 0 }));
  const abyss = P('Abyss water', slab, waterMat());
  const foam = Array.from({ length: 8 }, (_, i) => P(`Current foam ${i}`, slab, glow([0.85, 0.95, 1], 0.6)));
  const ghost = P('Distant figure', cylinder(12, 0.3, 2), dark([0.02, 0.02, 0.03]));

  const blaster = createBlaster(state);
  // Shots light the room for a moment (lightpool.js): a flash at the muzzle and a smaller one where it lands.
  const flashes = createLightPool({ slots: 4 });
  { const showBeam = blaster.showBeam; blaster.showBeam = (from, to, ...rest) => {
    const c = PROFILES[state.profile]?.color || [1, 0.85, 0.6];
    flashes.flash(from, { color: c, intensity: state.profile === 'scatter' ? 9 : 6, range: 7, life: 0.07 });
    if (to) flashes.flash(to, { color: c, intensity: 3, range: 3.5, life: 0.12 });
    return showBeam(from, to, ...rest);
  }; }
  parts.push(...blaster.parts);
  for (const p of parts) if (p.matrix[15] === 0) hide(p);

  const sky = sector.sky;
  const renderer = new Renderer67(canvas, parts, {
    ground: false, world: true, hdr: true, ...quality.renderer,
    environment: {
      keyIntensity: sky ? 1 : 0.05, fillIntensity: sky ? 0.6 : 0.12, ambientIntensity: sky ? 0.7 : 0.16,
      fogColor: linear(sector.fog), fogDensity: sky ? 0.004 : 0.036 + sector.index * 0.004,
      skyTop: display(sky ? sky.top : sector.fog), skyBottom: display(sky ? sky.bottom : sector.fog),
      lightDirection: [0.4, 1, 0.3],
    },
  });
  { const draw = renderer.render.bind(renderer); renderer.render = (o) => timed('render', () => draw(o)); } // per-subsystem timing (debug/profile.js)
  renderer.resize();
  // The depth target is fixed for the life of this scene: AO, haze and the post chain all need it.
  const hasDepth = !!quality.renderer.depth;
  let lastChain = [];
  if (hasDepth) installUserPasses(renderer);

  // ---------- Ride state ----------
  let s = opts.resumeS ?? 3;
  // Resuming: everything behind the raft already happened. Without this, every scrape, grab and climber
  // behind the resume point would fire at once.
  if (opts.resumeS) for (const enc of track.encounters) if (enc.s < opts.resumeS - 5) enc.e.done = true;
  for (const enc of track.encounters) if (enc.s < s - 1) enc.e.done = true;
  let speed = opts.resumeS ? 0 : 6;
  let offset = 0;
  let viewYaw = 0;
  let time = 0;
  let frameDt = 1 / 60;
  let ripple = [0, -100, 0];
  let rippleTime = -10;
  let shake = 0;
  // The camera's springs (spring.js): a jolt is a kick, not noise. The view dips and comes back (heave), rolls
  // toward the side that was hit and swings back (roll), and nods (pitch). A little jitter stays on top for grit.
  const camRig = createRig({ heave: { stiffness: 150, damping: 0.5 }, roll: { stiffness: 100, damping: 0.45 }, pitch: { stiffness: 170, damping: 0.55 } });
  /** A jolt of strength k (about 0.1 a tap, 1 a heavy hit); side -1 left, 1 right, 0 none; kind 'recoil' for a shot. */
  function jolt(k, side = 0, kind = 'hit') {
    shake = Math.max(shake, k * 0.35);
    if (kind === 'recoil') { camRig.kick('pitch', k * 1.4); return; }
    camRig.kick('heave', -k * 1.6);
    if (side) camRig.kick('roll', side * k * 0.9);
    camRig.kick('pitch', (k * 0.5) * (side >= 0 ? 1 : -1));
  }
  let helmTakeback = 0;
  let nextLine = 6;
  let crewLine = state.crewLine || 0;
  let held = 0; // seconds the raft is held (Undertow / wake)
  let holding = null; // the holding pool the raft waits in
  const departed = new Set(opts.departed || []);
  let finished = false;
  let saveTimer = 0;
  let silence = 0;
  let nextSilence = 40 + random() * 30;
  let ghostTimer = 0;
  let ghostShow = 0;
  let ghostPos = [0, -500, 0];
  let cloudCycle = 0;
  let skyAnchor = null;
  let lastSec = null;
  let revealTimer = 0;
  let scanTarget = null;
  let raftSeat = null;
  const fx = { eye: [0, 0, 0], look: [0, 0, 0], fwd: [0, 0, -1] };
  let sink = 0;
  let dressing = 0;
  let velX = 0; // lateral velocity: the raft has weight
  let jumpY = 0, jumpV = 0, lastHop = -10;
  // The raft as an inflatable body: a spring that squashes on landings and scrapes and stretches on a hop.
  let raftSq = 0, raftSqV = 0, hopBuf = 0, airT = 0;
  let braced = false, braceStart = -10;
  const locks = [];
  let lockTimer = 0, volleyT = 0;
  let volleyLines = [];
  let photoPending = null;
  let attendantCall = 0;
  // The Attendant before a junction (ai/attendant.js chooseRoute): it names a channel; a false instruction miscounts.
  const raftPA = { trust: 0, lastFalse: false, d: null, outcome: null, issued: 0 };
  const guestsAboard = () => 1 + crewAvailable().filter((c) => state.crewState[c] !== 'grabbed').length;
  function directRoute(junction, force = {}) {
    const d = chooseRoute({ trust: raftPA.trust, lastFalse: raftPA.lastFalse, sectorIndex: sector.index, guests: guestsAboard(), exits: junction.sec.exits, random, lie: force.lie ?? null });
    raftPA.d = { ...d, id: junction.sec.id, s1: junction.s1, exits: junction.sec.exits, defaultExit: junction.sec.defaultExit ?? 0 };
    raftPA.issued++;
    sound.chime?.();
    hud.say('THE ATTENDANT', d.text, 'attendant', true);
    noteClaim(state.claims ||= [], { sector: sector.name, said: d.count, actual: guestsAboard(), what: 'route', t: time });
    return raftPA.d;
  }
  function settleRoute() {
    const d = raftPA.d;
    const chosen = track.choices[d.id] ?? d.defaultExit;
    const outcome = judgeRoute(d, chosen);
    if (outcome === 'complied' && d.lie) {
      // It sent you down the harder channel, and you went. That is the consequence.
      hud.caption(`[the ${d.exits[d.exit].label.toLowerCase()} channel. Nothing in the other one was being cleaned]`);
      events.ledger?.('changes', `${sector.name}: the Attendant named a channel and miscounted the raft`);
    } else if (outcome === 'complied') setTimeout(() => hud.say('THE ATTENDANT', 'Thank you for keeping to the designated channel.', 'attendant'), 1500);
    raftPA.trust = d.lie ? 0 : nextTrust(raftPA.trust, outcome);
    raftPA.lastFalse = d.lie;
    raftPA.outcome = outcome;
    raftPA.d = null;
  }
  const director = createDirector(random, { relax: [26, 42], level: sector.index });
  let lastHealth = state.health;
  const setpiece = { active: false, t: 0, step: 0 };
  // The hull, the paddle, and the water outside the raft.
  const hull = createHull(state, { hud, sound, random });
  let hullFx = hull.effects();
  let raftUpTest = [0, 1, 0], seaSec = null, seaPool = false, sea = seaState({}), waveRide = { heave: 0, roll: 0, pitch: 0 };
  let paddleT = 0, strokeTimer = 0, strokePhase = 0, bladeHeld = 0;
  let repairing = false, hullPrompt = '';
  let lastHullHealth = state.health;
  let overboard = null; // { t, back, x, line, lineT, onLine, tug, solo }
  let capsize = null; // { t, said }
  let trailGrab = null; // the Undertow on the trailing edge: { t, hp, lean }
  let turnDrift = 0, tautLine = 0, crewStopped = 0;
  const pendingPaddle = []; // paddle-feedback events waiting for the player to be paddling
  const saidHull = new Set();
  let underFloorUsed = false;
  // Arcade and co-op state.
  let fov = FOV, focusing = false;
  let shoveCool = 0, shoveFatigue = 0;
  let hookLine = null; // { t, to, hit }
  let lastHitPoint = null, shotProfile = 'pulse';
  let protect = 0; // seconds of grace after a rescue: no instant recapture
  let climber = null; // { side, t, lean, hp }
  let crewGrab = null; // { who, t, tension, hp, low }
  let ballast = null; // { s, offset, anchors: [hp], core, surge, t }
  let restrained = null; // { s, side, freed }
  let coverT = 2, coverBeam = 0, coverFrom = null, coverTo = null;
  let pingT = 0, pingPos = null, pinged = null;
  let callerAt = -100, callerWho = null;
  let reservoirUsed = false;
  let lampSag = 1, lampSagT = 0; // machinery loading pulls the lights down for a moment
  // The consequence stage (consequence.js): a dock left without power leaves the stretch after it on emergency light,
  // from the dock's holding pool to the next room.
  // The stretch after this attraction's dock: from the holding pool to the next room (flow.js and consequence.js).
  const afterDock = (() => {
    for (let s0 = 0, k = 0; k < 40; k++) {
      const p = track.nextRoom(s0, 'pool');
      if (!p) return null;
      if (p.sec.dock) { const nx = track.nextRoom(p.s1 + 1); return [p.s1, nx ? nx.s0 : track.length]; }
      s0 = p.s1 + 1;
    }
    return null;
  })();
  let darkRange = state.departures?.[state.sectorKey]?.dim ? afterDock : null;
  // Water that breaks the rules (ai/wrongwater.js): one stretch of fast channel where the current streaks run upstream.
  // Its own seed, so it never changes the run.
  const upstream = upstreamStretch(track.ranges, { sectorIndex: sector.index, random: rng(0x7e57 + sector.index * 97 + state.attempt) });
  let upstreamSeen = false;
  /** How the head of water changes the current here: only in the stretch after the dock, only where the water moves. */
  const flowHere = (sec) => (afterDock && s >= afterDock[0] && s < afterDock[1] && !['pool', 'lift', 'bay'].includes(sec.type) ? currentFactor(waterHead(waterMoves(state, state.sectorKey))) : 1);
  state.profile ||= 'pulse';
  state.special ??= 60;
  state.stats ||= { freed: 0, revives: 0, repairs: 0, pressureRepairs: 0, survivors: 0, routes: [], shared: 0, shoves: 0 };
  state.crewState ||= {};
  for (const c of ['mars', 'dez', 'tubs', 'june']) if (c !== state.character) state.crewState[c] ||= 'ok';
  const crewAvailable = () => Object.keys(state.crewState).filter((c) => !(state.forgotten || []).includes(c) && state.crewState[c] !== 'hurt');
  const gear = (g) => (state.gear || []).includes(g);
  const crewName = () => pick(['DEZ', 'TUBS', 'JUNE', 'MARS'].filter((n) => n !== state.name.toUpperCase()));
  const isSolo = () => (state.forgotten || []).length >= 3;
  const stretch = (part, a, b, w) => {
    const d = sub(b, a);
    const L = Math.hypot(d[0], d[1], d[2]) || 1e-3;
    const y = scale(d, 1 / L);
    const c = cross(y, UP);
    const x = Math.hypot(c[0], c[1], c[2]) < 0.05 ? [1, 0, 0] : normalize(c);
    writeBasis(part.matrix, scale(add(a, b), 0.5), x, y, cross(x, y), w, L, w);
  };

  /** Over the side. A crewmate throws a line; alone, you swim for the grab handle. Too long in the water is a checkpoint failure. */
  function goOverboard(cause) {
    if (overboard || capsize || track.roomAt(s, 4) || state.sitting) return;
    const solo = isSolo();
    const side = random() < 0.5 ? -1 : 1;
    overboard = { t: 0, back: 2.4, x: offset + side * 1.7, line: null, lineT: solo ? Infinity : 2 + random(), onLine: false, tug: 0, tugged: false, solo, cause, chambers: { ...state.chambers } };
    events.log?.('overboard', { cause, s: Math.round(s), sector: state.sectorKey });
    sound.splash();
    jolt(0.9);
    trailGrab = null;
    budget.release('trailGrab');
    hud.caption(cause === 'dragged' ? '[the trailing edge goes under and takes you with it]' : cause === 'knocked' ? '[it hits you square — you go over the side]' : '[the raft bucks — you go over the side]');
    if (solo) hud.say(state.name.toUpperCase(), 'Nobody\'s going to throw a line. Swim. The handle. Get the handle.', 'crew');
    else hud.say(crewName(), 'Overboard! Swim for the handle — line coming!', 'crew');
    hud.toast('OVERBOARD · W swim · A/D · E grab the handle or the line · SPACE kick free');
  }

  function updateOverboard(dt, steerIn, lim) {
    const ob = overboard;
    ob.t += dt;
    const swim = devBot ? 1 : clamp(input.move[1] + (isDown('w') || isDown('arrowup') ? 1 : 0), 0, 1);
    if (devBot) { if (ob.tug > 0 && random() < 0.3) input.pressed.add(' '); if ((ob.line && ob.line.t > 0.5) || ob.back < 1.5) input.pressed.add('e'); }
    ob.x = clamp(ob.x + steerIn * dt * 2, -lim - 0.4, lim + 0.4);
    // The raft keeps going; your crew back-paddles to hold it for you.
    ob.back = Math.max(0.6, ob.back + (speed - swim * 2.5 - 0.3) * dt); // you can reach the stern, not swim through the raft
    if (ob.onLine) {
      ob.back -= dt * 3.4;
      ob.x = damp(ob.x, offset, 2.5, dt);
    }
    // Something under the water takes an ankle. Kick.
    if (!ob.tugged && ob.t > 2.5 && random() < dt * 0.3) {
      ob.tugged = true;
      ob.tug = 2.6;
      sound.gurgle();
      hud.caption('[something has your ankle — SPACE, kick]');
    }
    if (ob.tug > 0) {
      ob.tug -= dt;
      ob.back += dt * 1.4;
      ob.onLine = false;
      if (wasPressed(' ')) { ob.tug -= 0.7; sound.splash(); }
    }
    if (!ob.line && ob.t > ob.lineT) {
      ob.line = { t: 0, x: ob.x + (random() - 0.5) * 1.4, back: Math.max(1.5, ob.back - 0.5) };
      sound.splash();
      hud.say(crewName(), 'LINE! Grab it!', 'crew');
    }
    let prompt = ob.tug > 0 ? 'SPACE · KICK FREE' : '';
    if (ob.line && !ob.onLine) {
      ob.line.t += dt;
      const near = Math.abs(ob.x - ob.line.x) < 1.5 && Math.abs(ob.back - ob.line.back) < 2.2;
      if (near && ob.line.t > 0.4) prompt ||= 'E · GRAB THE LINE';
      if (near && wasPressed('e') && ob.line.t > 0.4 && ob.tug <= 0) {
        ob.onLine = true;
        hud.caption('[the line goes tight — they are pulling you in]');
      } else if (ob.line.t > 5) {
        ob.line = null;
        ob.lineT = ob.t + 2.2;
        hud.say(crewName(), 'Missed — coiling it — again!', 'crew');
      }
    }
    // Close behind the raft, swimming pulls you in toward the handle's side.
    if (ob.back < 2) ob.x = damp(ob.x, offset, swim * 1.5, dt);
    if (ob.back < 1.5 && Math.abs(ob.x - offset) < 1.8) {
      prompt = 'E · GRAB THE HANDLE';
      if (wasPressed('e')) {
        overboard = null;
        jolt(0.5);
        sound.splash();
        hud.caption(ob.solo ? '[you drag yourself over the side by the handle — alone, shaking]' : '[hands on your vest — you are hauled back in]');
        protect = 3;
        events.log?.('rescue', { what: ob.solo ? 'self-recovery from the water' : 'hauled back aboard' });
        if (!ob.solo) { state.stats.freed += 1; setTimeout(() => hud.say('THE ATTENDANT', 'Thank you for returning your passenger to the designated seating area.', 'attendant'), 3200); }
        if (!ob.solo) setTimeout(() => hud.say('MARS', 'Count off. Four? Four. Good. Don\'t do that again.', 'crew'), 1200);
        return '';
      }
    }
    // A swimmer is exactly what the Lifeguard watches for. Its chair creaks before the whistle.
    if (lifeguard.active && lifeguard.lampOn && !lifeguard.gone && Math.abs(lifeguard.s - s) < 55 && !ob.lg) {
      ob.lg = true;
      sound.chair(0);
      hud.caption('[a chair creaks somewhere above. The lamp swings toward the swimmer — you]');
      setTimeout(() => { if (overboard === ob) violate(); }, 2500);
    }
    // The water wants you to stay in it.
    state.drift = Math.min(100, state.drift + dt * 4);
    if (ob.back > 15 || ob.t > 24 || state.drift >= 100) {
      overboard = null;
      events.damage(999, ob.solo ? 'You went over the side, and there was nobody left to throw you a line.' : 'You went over the side, and the water kept you.');
    }
    return prompt;
  }

  /** The rare one: the raft turns over. Under the hull the light is wrong; then the crew rights it. Things are lost. */
  function startCapsize() {
    if (capsize || hull.state.capsized || track.roomAt(s, 4)) return;
    hull.state.capsized = true;
    overboard = null;
    trailGrab = null;
    budget.release('trailGrab');
    capsize = { t: 0, said: 0 };
    sound.splash();
    jolt(1.2);
    hud.caption('[the soft side folds under — the raft turns over]');
  }

  function updateCapsize(dt) {
    const c = capsize;
    c.t += dt;
    if (c.t > 0.8 && c.said === 0) { c.said = 1; sound.setMuffle(true); }
    if (c.t > 1.6 && c.said === 1) { c.said = 2; hud.caption('[under the raft. The light through the hull is the wrong colour.]'); }
    if (c.t > 2.8 && c.said === 2) { c.said = 3; sound.knock(3); hud.caption('[something pats the hull from below. It is below you, too.]'); }
    if (c.t > 4.4) {
      capsize = null;
      sound.setMuffle(!!track.sectionAt(s).sec.muffle);
      for (const k of CHAMBERS) state.chambers[k] = Math.max(state.chambers[k], 30);
      state.charge = 0;
      const lost = [];
      if (state.cells > 0) { state.cells -= 1; lost.push('a power cell'); }
      if (state.filters > 0) { state.filters -= 1; lost.push('a filter'); }
      if (state.dressings > 0) { state.dressings -= 1; lost.push('a dressing'); }
      hud.toast(`THE CREW RIGHTED THE RAFT · LOST: ${lost.join(', ') || 'nothing you can name'}`);
      sound.splash();
      setTimeout(() => hud.say('MARS', 'Count off! One. Two. Three. Four. … Say it again. Four. We\'re four.', 'crew'), 900);
      state.drift = Math.min(100, state.drift + 10);
    }
  }

  function knockUnderPatch() {
    hull.state.knockAt = -1;
    sound.knock(3);
    jolt(0.2);
    hud.caption('[knock. knock. knock. From underneath — right under the new patch.]');
    setTimeout(() => hud.say('MARS', 'Nobody answer it.', 'crew'), 1400);
  }

  function selectProfile(id) {
    if (state.profile === id) return;
    state.profile = id;
    sound.tick?.(2);
    hud.toast(`${PROFILES[id].label} · ${PROFILES[id].job}`);
  }

  /** First-time tips: each one shown once ever, at the moment it is useful. Off in Settings. */
  const taught = (() => { try { return new Set(JSON.parse(localStorage.getItem('underflow-tips') || '[]')); } catch { return new Set(); } })();
  let shotsFired = 0;
  function teach(key, text) {
    if (!settings.tips || taught.has(key)) return;
    if (!tipAllowed(key, { shots: shotsFired, time })) return; // an advanced tip waits for the primary actions (controltiers.js)
    taught.add(key);
    try { localStorage.setItem('underflow-tips', JSON.stringify([...taught])); } catch {}
    hud.toast(text);
  }
  function tips(sec) {
    if (time > 2.5) teach('steer', 'A/D STEER · THE RAFT HAS WEIGHT · THE FOAM LINE SHOWS WHERE IT IS GOING');
    if (blooms.some((b) => b.active && !b.dying && distance(b.pos, fx.eye) < 22)) teach('fire', 'CLICK TO FIRE · AIM LOW TO BURST THE SAC · Z SHOVES WHAT GETS CLOSE');
    if (ropes.some((r) => r.active && r.s - s < 30)) teach('hop', 'SPACE HOPS THE ROPE · OR SPLIT IT AT A WALL ANCHOR');
    if (state.leaks.length) teach('patch', 'HOLD G TO PATCH: FIND THE HISS, PRESS, PUMP');
    if (track.nextRoom(s, 'pool')?.sec.junction && track.nextRoom(s, 'pool').s0 - s < 40) teach('gate', 'SHOOT AN ARROW TO CHOOSE A GATE');
    if (holding?.sec.dock) teach('moor', 'E MOORS AT THE DOCK · SPACE DEPARTS · G PATCHES WHILE THE WATER IS STILL');
    if (sec.paddle) teach('paddle', 'HOLD V TO PADDLE · THE CREW PADDLES IF YOU SHOOT');
    if (time > 40) teach('profiles', '1–5 OR TAB: BLASTER PROFILES · B PINGS A TARGET OR CHECKS THE RADIO');
  }

  /** Fire the selected profile. Pulse and Repeater shoot a ray; Scatter a short cone; Disruptor a heavy shot; Hook a line. */
  function fireProfile(eye, look, aimDir) {
    const P = PROFILES[state.profile] || PROFILES.pulse;
    shotsFired++;
    shotProfile = state.profile;
    const muzzle = blaster.muzzle(eye, look, aimDir);
    if (state.profile === 'hook') return throwHook(eye, aimDir);
    const base = state.damage;
    state.damage = base * P.damage * (state.downed ? 0.6 : 1);
    if (state.profile === 'scatter') {
      const rgt = normalize(cross(aimDir, UP));
      const upv = cross(rgt, aimDir);
      let to = null;
      for (let k = 0; k < P.pellets; k++) {
        const a = (k / P.pellets) * Math.PI * 2, r = k ? P.spread : 0;
        const d = normalize(add(aimDir, add(scale(rgt, Math.cos(a) * r), scale(upv, Math.sin(a) * r))));
        const hitAt = shoot(eye, d, P.range);
        to ||= hitAt;
      }
      blaster.showBeam(muzzle, to);
      jolt(0.18 * settings.camera, 0, 'recoil');
    } else {
      blaster.showBeam(muzzle, shoot(eye, aimDir));
      if (state.profile === 'disruptor') jolt(0.25 * settings.camera, 0, 'recoil');
    }
    state.damage = base;
    sound.accent?.('shot');
  }

  /** The hook line: equipped deliberately, thrown at what you aim at. While the line is loaded you are not shooting. */
  function throwHook(eye, dir) {
    const range = gear('hookgear') ? 24 : 16;
    const hooks = [];
    const H = (pos, r, fn, label) => hooks.push({ pos, r, fn, label });
    for (const c of caches) if (c.active) H(c.pos, 0.9, () => { c.active = false; give(c.item); }, 'supplies');
    for (const k of pickups) if (k.active && !k.done) H(track.lateral(k.s, k.lane, 1.9), 0.8, () => { k.done = true; k.active = false; give(k.item === 'tag' ? 'parts' : k.item); }, 'pickup');
    for (const f of floaters) if (f.active && f.state === 'floating') H(track.lateral(f.s, f.offset, 0.1), 1, () => { f.state = 'gone'; if (f.survivor) { state.rescued += 1; state.stats.survivors += 1; give('cell'); hud.say('VOICE · IN THE WATER', 'You came back. You came back for me.', 'voice'); hud.toast(`SURVIVOR HAULED IN ON THE LINE · ${state.rescued} RESCUED`); } else { held = 1.5; sound.gurgle(); hud.caption('[it was never breathing. It holds the line — then lets go]'); } }, 'floater');
    if (trailGrab?.pos) H(trailGrab.pos, 0.9, () => { trailGrab.lean += 1.6; hud.caption('[you haul on the line against the grip]'); }, 'grip');
    if (crewGrab) H(crewGrab.handPos || [0, -500, 0], 0.9, () => { crewGrab.tension = Math.min(100, crewGrab.tension + 25); crewGrab.hooked = true; hud.caption('[the hook catches the vest — now you can pull]'); }, 'crew');
    if (room.tether && holding) H(room.tether.matrix ? [room.tether.matrix[12], room.tether.matrix[13], room.tether.matrix[14]] : [0, -500, 0], 1, () => hud.toast('LINE ON THE MOORING POST · E to moor'), 'post');
    let best = range, pick = null;
    for (const h of hooks) { const d = raySphere(eye, dir, h.pos, h.r); if (d < best) { best = d; pick = h; } }
    const to = pick ? pick.pos : add(eye, scale(dir, Math.min(range, rayPlaneY(eye, dir, track.at(s).p[1]) || range)));
    hookLine = { t: 0, to, pick };
  }

  function updateHook(dt, base) {
    if (!hookLine) { hide(hookRope); hide(hookHead); return; }
    hookLine.t += dt;
    const out = Math.min(1, hookLine.t / 0.35);
    const back = hookLine.t > 0.35 ? Math.min(1, (hookLine.t - 0.35) / (gear('hookgear') ? 0.4 : 0.7)) : 0;
    const from = add(base, [0, 0.9, 0]);
    const tip = add(from, scale(sub(hookLine.to, from), out * (1 - back)));
    stretch(hookRope, from, tip, 0.02);
    writeYaw(hookHead.matrix, tip, time * 3, 1, 1, 1);
    if (hookLine.t > 0.35 && !hookLine.done) {
      hookLine.done = true;
      if (hookLine.pick) { hookLine.pick.fn(); sound.pickup(); state.stats.shared += hookLine.pick.label === 'supplies' ? 1 : 0; }
      else sound.splash();
    }
    if (back >= 1) hookLine = null;
  }

  /** Shove: dependable the first time, weaker if you keep spamming it. Knocks off climbers, staggers what is close. */
  function shove(eye, fwd) {
    if (shoveCool > 0) return;
    shoveCool = 0.35;
    const power = shoveFatigue < 2 ? 1 : shoveFatigue < 4 ? 0.5 : 0.2;
    shoveFatigue += 1;
    state.stats.shoves += 1;
    sound.shove();
    if (climber) {
      climber.hp -= power * (climber.lean > 1 ? 3 : 1.2);
      if (climber.hp <= 0) knockClimber('shove');
      else hud.caption(power < 0.5 ? '[your arms are spent — the shove barely moves it]' : '[it slips — but holds on. Lean away and shove again]');
      return;
    }
    let any = false;
    for (const b of blooms) if (b.active && !b.dying && distance(b.pos, eye) < 3.4) {
      if (b.heavy) {
        // The exception: it leans into the shove and keeps coming.
        if (!learnedTold) { learnedTold = true; hud.caption('[it leans into the shove. It does not flinch. Shoot it]'); }
        any = true;
        continue;
      }
      if (b.warned) learning.stepAway(); // a swelling Bloom shoved back: the tell, answered
      b.stagger = 0.9 * power;
      b.flinch = power; // interrupted: it backs off before it comes again
      b.pos = add(b.pos, scale(normalize(sub(b.pos, eye)), 2.5 * power));
      any = true;
    }
    for (const sh of shots) if (sh.active && distance(sh.pos, eye) < 2.5) { sh.reflect = true; any = true; }
    if (any && power < 0.5) hud.caption('[tired arms — the shove is weak]');
  }

  function knockClimber(how) {
    sound.splash();
    hud.caption(how === 'shove' ? '[you shove it off the side — it goes under without a splash]' : '[it lets go of the raft]');
    events.score(120, 'CLIMBER REPELLED');
    climber = null;
    budget.release('climber');
    protect = Math.max(protect, 1.5);
  }

  /** Ping: mark what you are aiming at. With nothing to mark, it is a radio check — the only dependable way to verify a voice. */
  function ping(eye, dir) {
    sound.ping();
    let best = 60, mark = null;
    for (const t of targets()) { const d = raySphere(eye, dir, t.pos, t.r * 1.8); if (d < best) { best = d; mark = t; } }
    pingPos = mark ? [...mark.pos] : add(eye, scale(dir, Math.min(40, rayPlaneY(eye, dir, track.at(s).p[1]) || 20)));
    pingT = 4;
    pinged = mark?.key && mark.key.core ? mark.key : null;
    const who = crewAvailable()[0]?.toUpperCase();
    if (time - callerAt < 25 && callerWho) {
      sound.radio();
      const real = crewAvailable().map((c) => c.toUpperCase());
      if (real.includes(callerWho)) hud.say(callerWho, 'That wasn\'t me. I haven\'t said a word since the junction. Where did you hear it?', 'crew');
      else hud.say(who || state.name.toUpperCase(), `Nobody on the radio said that. ${callerWho} hasn't answered in a while.`, 'crew');
      hud.caption('[radio check: the voice you heard was not on the radio]');
      callerAt = -100;
      return;
    }
    if (!who) { hud.caption('[radio check: static. Nobody answers. You are alone on this channel.]'); return; }
    if (pinged) hud.say(who, pick(['On it.', 'Got the Bloom. Covering.', 'Marked. Watching it.']), 'crew');
    else if (mark?.key === 'strap') hud.say(who, 'A person. Hanging on the window. Shoot the restraint — carefully.', 'crew');
    else if (mark) hud.say(who, pick(['Seen.', 'Got it marked.', 'Yep. I see it.']), 'crew');
    else {
      // A radio check: everyone counts off.
      const all = crewAvailable();
      hud.say(state.name.toUpperCase(), 'Radio check. Count off.', 'crew');
      all.forEach((c, i) => setTimeout(() => hud.say(c.toUpperCase(), pick(['Here.', 'Here. Still here.', 'Here — keep going.']), 'crew'), 700 + i * 650));
    }
  }

  /** The crew covers whoever can't shoot: a paddler, a patcher, someone in the water. Alone, nobody does. */
  function crewCover(dt, eye, busy) {
    coverBeam -= dt;
    const crew = crewAvailable().length;
    if (!crew) return;
    coverT -= dt * (busy ? 1 : 0.6) * (0.5 + crew / 6);
    if (coverT > 0) return;
    coverT = 1.4;
    const live = blooms.filter((b) => b.active && !b.dying && distance(b.pos, eye) < 24);
    // The crew watches the back: whatever is chasing the raft comes first, then your mark, then the nearest.
    const rear = blooms.filter((b) => b.active && !b.dying && b.rear && distance(b.pos, eye) < 20).sort((a, b) => distance(a.pos, eye) - distance(b.pos, eye))[0];
    const target = rear || (pinged && live.includes(pinged) ? pinged : null) || live.sort((a, b) => distance(a.pos, eye) - distance(b.pos, eye))[0];
    if (!target) return;
    target.hp -= 1;
    target.flash = 0.12;
    target.stagger = 0.3;
    if (target.hp <= 0) { target.dying = 0.001; sound.burst(); flashes.flash(target.pos, { color: [0.77, 0.35, 0.31], intensity: 5, range: 6, life: 0.15 }); events.cleared(); }
    if (!((state.regrouped || state.sectorIndex > 0) && !state.endless) && !state.endless) return; // still on the other channel
    coverFrom = track.lateral(s + 1.6, offset - 0.7, 1.15);
    coverTo = [...target.pos];
    coverBeam = 0.08;
    sound.fire();
  }

  function freeRestrained() {
    restrained.freed = true;
    sound.gate();
    state.rescued += 1;
    state.stats.survivors += 1;
    events.score(400, 'SURVIVOR CUT DOWN');
    events.log?.('rescue', { what: 'restrained survivor' });
    hud.say('VOICE · AT THE WINDOW', 'I\'m down — I\'m down. I know the service spillway. I\'ll open it for you. Supplies on the ledge. Go.', 'voice');
    // The rescue changes the route: the dock's service gate opens without the circuit, and supplies come down.
    (state.power ||= {})[state.sectorKey] ||= 'survivor';
    const c = caches.find((x) => !x.active);
    if (c) Object.assign(c, { active: true, pos: track.lateral(restrained.s + 6, 0, 2.4), falling: 0.001, item: 'cell' });
    setTimeout(() => hud.toast('SERVICE GATE OPENED BY THE SURVIVOR · THE SAFE ROOM ROUTE IS OPEN'), 2500);
  }

  function hitAnchor(i) {
    ballast.anchors[i] -= state.damage;
    sound.hit();
    hud.hitmarker(hitKind({ weak: true, killed: ballast.anchors[i] <= 0 }));
    if (ballast.anchors[i] <= 0) {
      sound.burst();
      hud.caption(`[an anchoring growth tears free — ${ballast.anchors.filter((a) => a > 0).length} left]`);
      if (ballast.anchors.every((a) => a <= 0)) {
        ballast.exposed = true;
        sound.duck(1.5);
        hud.say('DEZ', 'It\'s loose! There — the middle, the red bit. Everything into it!', 'crew');
      }
    }
  }

  /**
   * The water as one system: a pump reverses or a diverter swings, and every layer agrees at once — the
   * surface ripples, foam and debris change direction, the raft starts pulling, the sound shifts, the crew braces.
   */
  let flowT = 0;
  let devBot = false, botE = false;
  let crewPatchT = 0;
  let dockSeq = null;
  function reverseFlow(dir, caption) {
    const sec = track.sectionAt(s).sec;
    sec.bias = dir * 1.1;
    for (const d of debrisPool) if (d.active) d.drift = dir;
    flowT = 2.4;
    stir(track.lateral(s + 6, 0, 0), 'surface');
    sound.release(dir * 0.6);
    sound.duck(1.5);
    jolt(0.25 * settings.camera);
    hud.caption(`[${caption}]`);
  }

  /** Things the paddle finds. Only ever while you are paddling, in still water. */
  function paddleEvent(kind) {
    if (kind === 'deep') hud.caption('[the paddle goes in up to your shoulder. It doesn\'t find the bottom. The chart says one metre twenty.]');
    else if (kind === 'held') {
      bladeHeld = 1.4;
      velX += 2.2;
      sound.gurgle();
      hud.caption('[something holds the blade — then lets go]');
    } else if (kind === 'struck') {
      sound.thump(0.6);
      hud.caption('[the blade hits something soft. It moves away from the raft.]');
    }
  }

  function hop(power) {
    jumpV = (state.fit === 'handling' ? 5.2 : 4.3) * power;
    lastHop = time;
    hopBuf = 0;
    airT = 0;
    raftSqV -= 5; // the tubes snap back as it leaves the water
    sound.splash();
  }

  /** Ride control: the park steers. It reads the water well and it is very smooth. */
  function autopilotSteer(lim, caller = 'RIDE CONTROL') {
    let target = 0;
    const near = (list) => list.filter((x) => x.active && x.s > s && x.s - s < 40).sort((a, b) => a.s - b.s)[0];
    const g = near(gateSets), d = near(debrisPool), k = near(pickups);
    if (ramp.active && ramp.s > s && ramp.s - s < 60) target = ramp.lane;
    else if (g) target = g.lane;
    else if (k) target = k.lane;
    if (d && Math.abs(target - d.lane) < 1.4) target = d.lane + (d.lane > 0 ? -2.2 : 2.2);
    for (const u of patches) if (u.active && u.s > s && u.s - s < 30 && Math.abs(target - u.offset) < 1.6) target = u.offset + (u.offset > 0 ? -2.4 : 2.4);
    if (ballast && !ballast.done && ballast.surge < 2.2) target = ballast.offset + (ballast.offset > 0 ? -3 : 3); // out of its lane before it surges
    target = clamp(target, -lim, lim);
    // It also calls the jumps.
    const jumpables = [ramp.active ? ramp.s : null, d?.s, ...ropes.filter((r) => r.active).map((r) => r.s), k?.s].filter((x) => x != null && x - s > 0);
    const next = Math.min(...jumpables, Infinity);
    if (next - s < speed * 0.45 && next - s > 0 && jumpY === 0 && time - attendantCall > 1.5) {
      attendantCall = time;
      if (caller === 'RIDE CONTROL') hud.say('RIDE CONTROL', 'Please brace for the splash.', 'attendant');
      else hud.say(caller, pick(['Hold on — jumping!', 'Brace! Over it!', 'Up we go —']), 'crew');
      hop(1);
    }
    return clamp((target - offset) * 0.9 - velX * 0.35, -1, 1);
  }

  /** Mark and release: hold right mouse, sweep across targets, release for a linked volley. Each lock costs charge. */
  function updateLocks(dt, eye, look, aimDir) {
    const list = targets().filter((t) => t.key);
    if (input.locking && !braced) {
      if (locks.length < 6 && state.charge > 0) {
        let best = null, bestA = 0.14;
        for (const t of list) {
          if (locks.includes(t.key) || distance(eye, t.pos) > 45) continue;
          const a = angleTo(eye, aimDir, t.pos);
          if (a < bestA) { bestA = a; best = t; }
        }
        if (best) {
          lockTimer += dt;
          if (lockTimer > 0.12) {
            lockTimer = 0;
            locks.push(best.key);
            state.charge -= 1;
            sound.tick?.(locks.length);
          }
        } else lockTimer = 0;
      }
    } else if (locks.length) {
      // Release: the volley.
      volleyLines = [];
      const from = blaster.muzzle(eye, look, aimDir);
      for (const key of locks) {
        const t = list.find((x) => x.key === key);
        if (!t) continue;
        t.fn();
        const again = targets().find((x) => x.key === key);
        again?.fn();
        volleyLines.push([from, t.pos]);
        sound.accent?.('hit');
      }
      volleyT = 0.18;
      locks.length = 0;
      sound.fire();
    }
    volleyT -= dt;
    lockMarks.forEach((m, i) => {
      const t = locks[i] && list.find((x) => x.key === locks[i]);
      if (t) writeBasis(m.matrix, t.pos, cameraRight(eye, look), UP, normalize(sub(eye, t.pos)), 0.6, 0.6, 0.6);
      else hide(m);
    });
    volleyBeams.forEach((bm, i) => {
      const ln = volleyT > 0 && volleyLines[i];
      if (!ln) return hide(bm);
      const d = sub(ln[1], ln[0]);
      const z = normalize(d);
      const x = normalize(cross(Math.abs(z[1]) > 0.95 ? [1, 0, 0] : UP, z));
      writeBasis(bm.matrix, add(ln[0], scale(d, 0.5)), x, cross(z, x), z, 0.025, 0.025, Math.hypot(...d));
    });
  }
  const cameraRight = (eye, look) => normalize(cross(sub(look, eye), UP));

  function runDirector(dt, sec, curRoom) {
    const hurt = Math.max(0, lastHealth - state.health);
    lastHealth = state.health;
    const live = blooms.filter((b) => b.active && !b.dying && !b.retreat);
    const nearby = live.filter((b) => distance(b.pos, fx.eye) < 12).length;
    state.directorPhase = director.phase;
    // Everything demanding attention counts against the pressure budget: no extra swarm on top of a rescue.
    const busy = (overboard ? 1 : 0) + (crewGrab ? 0.8 : 0) + (trailGrab ? 0.8 : 0) + (ballast ? 1 : 0) + (climber ? 0.5 : 0) + (repairing ? 0.5 : 0) + (state.downed ? 1 : 0) + (sec.brake ? 0.25 : 0) + (hullFx.awash ? 0.3 : 0);
    for (const a of director.update(dt, { hurt, enemies: live.length, nearby, busy })) {
      if (a.type === 'unease' || a.type === 'warn') {
        hud.caption(a.caption);
        if (a.type === 'warn') {
          sound.pump(0);
          lampSagT = 0.9;
          if (!curRoom && !sec.paddle && random() < 0.3) setTimeout(() => reverseFlow(random() < 0.5 ? -1 : 1, 'a pump reverses somewhere — the current turns under the raft'), 1200);
        }
        else if (random() < 0.5) sound.splash();
      } else if (a.type === 'spawn' && !curRoom && sec.type !== 'lift') {
        // Groups arrive from more than one direction: ahead, from the wall grates, and behind the raft.
        for (let k = 0; k < a.count; k++) {
          // In slow water (the reservoir, a paddled stretch) nothing spawns behind: it would catch the raft for free.
          // The pressure comes from the grates instead, where it can be seen and answered.
          let from = a.flank ? k % 3 : 0;
          if (from === 2 && (speed < 4 || sec.paddle)) from = 1;
          if (from === 2) spawnBloom(s - 14 - random() * 8, (random() - 0.5) * sec.half, 0.8 + random() * 1.6);
          else if (from === 1) spawnBloom(s + 18 + random() * 14, (random() < 0.5 ? -1 : 1) * (Math.min(sec.half, 6) - 0.3), 0.3 + random() * 0.4);
          else spawnBloom(s + 35 + random() * 25, (random() - 0.5) * Math.min(sec.half, 6) * 1.4, 0.8 + random() * 2);
        }
        if (a.flank) hud.caption('[movement in the overflow grates — both walls]');
      } else if (a.type === 'recover') {
        // The swarm disperses; something useful drifts into reach; the crew breathes.
        for (const b of live) b.retreat = true;
        const c = caches.find((x) => !x.active);
        if (c && !curRoom) Object.assign(c, { active: true, pos: track.lateral(s + 30, (random() < 0.5 ? -1 : 1) * (Math.min(sec.half, 6) - 0.4), 2.4), falling: 0, item: ['cell', 'filter', 'parts'][Math.floor(random() * 3)] });
        const [who, line] = AFTERMATH[Math.floor(random() * AFTERMATH.length)];
        hud.say(who, line, 'crew');
        // After a fight the facility sometimes lets something go downstream.
        if (!drop.active && !curRoom && random() < 0.45) spawnDrop();
        // The Attendant speaks in the quiet after danger, never during it.
        if (random() < 0.3) setTimeout(() => hud.say('THE ATTENDANT', 'Your party has qualified for the lower attractions.', 'attendant'), 5000);
      }
    }
    updateSetpiece(dt);
  }

  /** The pool hall scene: an impossible stairway, then a rope, the grates, and the Undertow. */
  function updateSetpiece(dt) {
    if (!setpiece.active) return;
    setpiece.t += dt;
    const sec = track.sectionAt(s).sec;
    const half = Math.min(sec.half, 6);
    if (setpiece.step === 0) {
      setpiece.step = 1;
      (state.sawStairway ||= {})[state.sectorKey] = true;
      hud.say('JUNE', 'Look up. That stairway behind the window. On my map it\'s below us. It\'s supposed to be below us.', 'crew');
    } else if (setpiece.step === 1 && setpiece.t > 9) {
      setpiece.step = 2;
      const r = ropes.find((x) => !x.active);
      if (r) {
        r.active = true;
        r.s = s + 28;
        r.floats.forEach((f, j) => Object.assign(f, { alive: true, lat: (j - 2) * 1.2, pos: track.lateral(r.s, (j - 2) * 1.2, 1.25) }));
        r.sim = null;
      }
      sound.thump();
      hud.caption('[a lane rope snaps taut across the channel — ahead]');
      hud.say('TUBS', 'Rope! Rope across the channel, pop the floats!', 'crew');
    } else if (setpiece.step === 2 && setpiece.t > 11) {
      setpiece.step = 3;
      for (let k = 0; k < 6; k++) spawnBloom(s + 12 + k * 3, (k % 2 ? -1 : 1) * (half - 0.3), 0.3);
      for (let k = 0; k < 2; k++) spawnBloom(s - 12 - k * 4, (random() - 0.5) * 3, 1.2);
      director.crescendo();
      hud.caption('[overflow grates bursting — both walls, and behind]');
      hud.say('DEZ', 'They\'re coming out of the grates! Both walls! Mars, far bank!', 'crew');
    } else if (setpiece.step === 3 && setpiece.t > 15) {
      setpiece.step = 4;
      const u = patches.find((x) => !x.active);
      if (u) Object.assign(u, { active: true, s: s + 9, offset, hp: 5, grabbed: false, warned: true });
      hud.say('MARS', 'Undertow, right under us! It\'s got the edge of the raft!', 'crew');
    } else if (setpiece.step === 4) setpiece.active = false;
  }
  const pick = (list) => list[Math.floor(random() * list.length)];
  const powered = () => !!(state.power || {})[state.sectorKey];

  const roomFrame = (r) => {
    const dir = [Math.sin(r.yaw), 0, Math.cos(r.yaw)];
    const right = [-Math.cos(r.yaw), 0, Math.sin(r.yaw)];
    const at = (u, v, h) => [r.origin[0] + dir[0] * u + right[0] * v, r.origin[1] + h, r.origin[2] + dir[2] * u + right[2] * v];
    return { dir, right, at };
  };
  const stopOf = (r) => r.s0 + r.sec.length * 0.42;

  let lastForkLow = false;
  const findItem = (id, list = plan.items) => {
    for (const it of list) {
      if (it.id === id) return it;
      if (it.exits) for (const ex of it.exits) { const f = findItem(id, ex.sections); if (f) return f; }
    }
    return null;
  };
  function decideFork(id, success, why) {
    if (!state.stats.routes.includes(why)) state.stats.routes.push(why);
    events.log?.('route', { label: why });
    if (id == null) return;
    track.choose(id, success ? 1 : 0);
    lastForkLow = !success;
    hud.toast(why);
    sound.accent?.(success ? 'gate' : 'low');
  }

  function spawnBloom(atS, off, y) {
    const b = blooms.find((x) => !x.active);
    if (!b) return;
    const spitter = sector.index >= 1 && atS > s && random() < 0.2;
    Object.assign(b, { active: true, hp: 2 + (sector.index > 3 ? 1 : 0) + (spitter ? 1 : 0), dying: 0, phase: random() * 6, pos: track.lateral(atS, off, y), drift: [(random() - 0.5) * 0.8, 0, 0], rear: atS < s, stagger: 0, flash: 0, retreat: false, spitter, spit: 2 + random() * 2, goal: null });
    b.heart.material.emissiveColor = spitter ? linear('#a78cde') : linear('#c45a50');
    return b;
  }

  /** Yaw for a wall-mounted target, angled 45 degrees toward the oncoming raft. */
  function facingYaw(at, side) {
    const yaw = track.at(at).yaw;
    const r = track.right(at);
    const back = [-Math.sin(yaw), 0, -Math.cos(yaw)];
    return Math.atan2(back[0] - side * r[0], back[2] - side * r[2]);
  }

  function give(item) {
    if (item === 'cell') {
      state.cells = Math.min(3, state.cells + 1);
      hud.toast('+1 CHARGE CELL');
    } else if (item === 'filter') {
      state.filters = Math.min(3, state.filters + 1);
      if (state.filter <= 0) state.filter = 100;
      hud.toast('+1 FILTER');
    } else {
      state.scrap += 2;
      hud.toast('+2 PARTS');
    }
    sound.pickup();
  }

  // ---------- Encounters ----------
  // Grabs on the raft (a climber, a crewmate taken, the Undertow on the trailing edge) take the one grab slot. One
  // that finds it taken is not dropped: it stays pending (the encounter loop asks again every frame) and comes when
  // the other lets go, so the ride is as hard as it was, just never two grabs at once.
  const GRABS = new Set(['climber', 'crewGrab', 'trailGrab']);
  function spawn(enc) {
    const e = enc.e;
    if (GRABS.has(e.kind) && !budget.request(e.kind, 'grab', 1)) return;
    e.done = true;
    const at = enc.s;
    const sec = enc.sec;
    const half = sec.half;
    if (e.kind === 'blooms') {
      for (let k = 0; k < e.count; k++) spawnBloom(at + k * 4, (random() - 0.5) * half * 1.4, 0.7 + random() * Math.min(2.6, sec.height - 1.5));
    } else if (e.kind === 'signal') {
      const g = signals.find((x) => !x.active);
      if (!g) return;
      const side = random() < 0.5 ? -1 : 1;
      Object.assign(g, { active: true, used: 0, pos: track.lateral(at, side * (half - 0.25), Math.min(2 + random() * 1.4, sec.height - 0.8)), yaw: facingYaw(at, side) });
    } else if (e.kind === 'rope') {
      const r = ropes.find((x) => !x.active);
      if (!r) return;
      r.active = true;
      r.s = at;
      r.floats.forEach((f, j) => Object.assign(f, { alive: true, lat: (j - 2) * (half * 0.38), pos: track.lateral(at, (j - 2) * (half * 0.38), 1.25) }));
      r.sim = null;
      r.anchors = [2, 2];
      r.tight = false;
      sound.floatKnock(0);
      hud.say('DEZ', 'Rope across the channel. Pop the floats — or split it at the wall anchor!', 'crew');
    } else if (e.kind === 'hullScrape') {
      // A ladder rail under the surface: it opens the left chamber.
      sound.scrape(-0.8);
      jolt(0.4, e.side === 'right' ? 1 : -1);
      hull.puncture(e.side || 'left', 'ladder');
      setTimeout(() => hud.say('JUNE', 'Left side! There\'s a ladder under the water. There shouldn\'t be a ladder in a reservoir.', 'crew'), 600);
    } else if (e.kind === 'grate') {
      hud.caption('[the overflow grate on the wall Blooms]');
      sound.gurgle();
      const side = random() < 0.5 ? -1 : 1;
      for (let k = 0; k < (e.count || 4); k++) spawnBloom(at + 6 + k * 2.5, side * (half - 0.6 - random()), 0.5 + random() * 1.2);
    } else if (e.kind === 'trailGrab') {
      if (overboard || capsize) return;
      trailGrab = { t: 0, hp: 4, lean: 0, pos: null };
      held = 5;
      sound.gurgle();
      hull.hit('stern', 12, 'entity', 0.6);
      hud.caption('[the Undertow has the trailing edge — the rear of the raft is going under]');
      events.ledger?.('behaviours', 'Undertow: takes the trailing edge; counterweight and shoot the grip');
      hud.say('MARS', 'Weight forward and to a side! Everybody! Shoot the thing on the back!', 'crew');
    } else if (e.kind === 'crewStop') {
      if (isSolo()) return;
      crewStopped = 6;
      hud.caption('[everyone stopped paddling at once]');
      setTimeout(() => { hud.say('MARS', 'Don\'t. Listen.', 'crew'); sound.knock(2, -0.3); }, 1800);
      setTimeout(() => hud.caption('[under the raft — something keeping pace with you]'), 3800);
    } else if (e.kind === 'turnDrift') {
      turnDrift = 7;
      hud.caption('[the raft is turning. Nobody is steering it. The paddles are all straight.]');
    } else if (e.kind === 'tautLine') {
      tautLine = 7;
      hud.caption('[the safety line at the back is pulled tight into the water. Everyone is in the raft. One. Two. Three. Four.]');
    } else if (e.kind === 'extended') {
      // World authoring, announced as maintenance. Last time this was a short passage.
      hud.say('THE ATTENDANT', 'The service corridor has been extended to accommodate your return.', 'attendant');
      setTimeout(() => hud.say(crewName(), 'This was a corridor. Last time this was a corridor. It\'s a pool hall now. It\'s running.', 'crew'), 4000);
      events.ledger?.('changes', `${sector.name}: the service corridor became a working pool hall`);
    } else if (e.kind === 'deja') {
      // The Yellow Channel's lesson: the marked outlet returns you to a room you already passed.
      hud.caption('[the circulation outlet opens into the pool hall. The same chairs, facing the same wall. The stairway is on the other side now.]');
      setTimeout(() => hud.say(crewName(), 'We were here. We were HERE. The sign said outlet. It\'s a loop. The whole circuit is a loop.', 'crew'), 3000);
      events.ledger?.('changes', `${sector.name}: the circulation outlet returns to the pool hall`);
    } else if (e.kind === 'wavesign') {
      Object.assign(wave, { active: true, s: at + 40 });
      sound.duck(2);
    } else if (e.kind === 'diverter') {
      Object.assign(wave, { divActive: true, divS: at, divSide: -1, divDone: false });
      hud.say(crewName(), 'Diverter relay on the left wall. Shoot it and the current takes us to the maintenance landing. Or don\'t, and we take the dock.', 'crew');
    } else if (e.kind === 'climber') {
      if (climber || overboard || capsize) return;
      climber = { side: random() < 0.5 ? -1 : 1, t: 0, lean: 0, hp: 2.5, pos: null };
      events.ledger?.('behaviours', 'Climbers: lean away, then shove');
      sound.splash();
      sound.duck(1);
      hud.caption(`[something has the ${climber.side < 0 ? 'left' : 'right'} side of the raft — it is climbing on]`);
      hud.say('MARS', `${climber.side < 0 ? 'Left' : 'Right'} side! Weight to the ${climber.side < 0 ? 'right' : 'left'} and shove it off!`, 'crew');
    } else if (e.kind === 'crewGrab') {
      const who = crewAvailable().filter((c) => state.crewState[c] === 'ok')[0];
      if (!who || crewGrab || overboard || capsize) return;
      crewGrab = { who, t: 0, tension: 50, hp: 4, low: 0, side: random() < 0.5 ? -1 : 1 };
      state.crewState[who] = 'grabbed';
      sound.intake(crewGrab.side * 0.7);
      sound.duck(1.5);
      hud.say(who.toUpperCase(), 'It\'s got my leg — it\'s got — PULL!', 'crew');
      hud.caption(`[the Undertow has ${who.toUpperCase()} over the ${crewGrab.side < 0 ? 'left' : 'right'} side. Hold E to keep the line tight — not too tight — and shoot the grip]`);
    } else if (e.kind === 'restrained') {
      if (restrained) return;
      restrained = { s: at + 45, side: random() < 0.5 ? -1 : 1, freed: false };
      hud.caption('[across the water, something hangs beside a maintenance window]');
    } else if (e.kind === 'ballast') {
      if (ballast) return;
      ballast = { s: at + 34, offset: (random() - 0.5) * 2, anchors: [6, 6, 6], core: 18 + sector.index * 2, exposed: false, surge: 6, warn: 0, t: 0, done: false };
      sound.intake(0);
      hud.caption('[the current turns. Everything floating in the room is drifting toward one spot.]');
      setTimeout(() => hud.say('JUNE', 'There\'s something in the middle of the room. Holding on to the walls. Holding the water.', 'crew'), 1800);
    } else if (e.kind === 'paddleHorror') {
      pendingPaddle.push(e.what);
    } else if (e.kind === 'undertow') {
      const u = patches.find((x) => !x.active);
      if (!u) return;
      Object.assign(u, { active: true, s: at, offset: (random() - 0.5) * half, hp: 4 + Math.floor(sector.index / 2), grabbed: false, warned: false });
    } else if (e.kind === 'valve') {
      const side = random() < 0.5 ? -1 : 1;
      Object.assign(valve, { active: true, side, pos: track.lateral(at, side * (half - 0.2), 2.4), yaw: facingYaw(at, side), turned: 0, hits: 0, covered: e.covered ? 2 : 0 });
      hud.say('DEZ', `Blue valve on the ${side < 0 ? 'left' : 'right'} wall. Three hits drains ${sector.valve}.${e.covered ? ' Grout has grown over it. Clear that first.' : ''}`, 'crew');
    } else if (e.kind === 'bar') {
      const side = random() < 0.5 ? -1 : 1;
      Object.assign(breaker, { active: true, sec, pos: track.lateral(at + 8, side * (half - 0.15), 1.8), yaw: facingYaw(at + 8, side) });
      hud.say('DEZ', 'Tube\'s dark. Breaker bar on the wall. Shoot it for lights.', 'crew');
    } else if (e.kind === 'linked') {
      linked.active = true;
      linked.s = at + 22;
      linked.next = 1;
      linked.read = state.upgrades.includes('recorder') ? 1 : 0;
      const side = random() < 0.5 ? -1 : 1;
      linked.sensorPos = track.lateral(at, side * (half - 0.12), 2.2);
      linked.yaw = facingYaw(at, side);
      linked.rings.forEach((r, i) => Object.assign(r, { pos: track.lateral(linked.s + i * 3, (i - 1) * half * 0.55, 2.1 + (i % 2) * 0.5), hit: false, number: e.order[i] }));
      hud.say('MARS', state.upgrades.includes('recorder') ? 'Recorder has the order. Hit them one, two, three.' : 'Numbered targets. Scan the sensor on the wall to read the order.', 'crew');
    } else if (e.kind === 'anomaly') {
      const a = anomalies.find((x) => !x.active);
      if (!a) return;
      const side = random() < 0.5 ? -1 : 1;
      Object.assign(a, { active: true, pos: track.lateral(at, side * (half - 0.6), 1.2 + random() * 2), outcome: ['cache', 'passenger', 'blooms'][Math.floor(random() * 3)] });
    } else if (e.kind === 'cache') {
      const c = caches.find((x) => !x.active);
      if (!c) return;
      const side = random() < 0.5 ? -1 : 1;
      Object.assign(c, { active: true, pos: track.lateral(at, side * (half - 0.4), 2.6), falling: 0, item: e.item });
    } else if (e.kind === 'wake') {
      Object.assign(wake, { active: true, phase: 'approach', ws: at + 40, dist: 30, thumpTimer: 0, stun: 0, strikes: 0 });
      hud.say('JUNE', 'There\'s a wake ahead. Moving against the current. Toward us.', 'crew');
    } else if (e.kind === 'spillway') {
      Object.assign(spill, { active: true, s: at, side: random() < 0.5 ? -1 : 1, passed: false });
    } else if (e.kind === 'lifeguard') {
      Object.assign(lifeguard, { active: true, s: at + 25, side: random() < 0.5 ? -1 : 1, violations: 0, stopped: false, gone: false });
      hud.say('MARS', 'Lifeguard chair. Read the sign. Don\'t fire while its lamp is lit.', 'crew');
      // A tempting supply crate right beside the chair.
      const c = caches.find((x) => !x.active);
      if (c) Object.assign(c, { active: true, pos: track.lateral(at + 21, lifeguard.side * (half - 0.4), 2.2), falling: 0, item: 'cell' });
    } else if (e.kind === 'unloading') {
      Object.assign(unloading, { active: true, s: at + 20, said: false });
    } else if (e.kind === 'distantRaft') {
      Object.assign(distant, { active: true, parked: false });
    } else if (e.kind === 'floater') {
      const f = floaters.find((x) => !x.active);
      if (!f) return;
      Object.assign(f, { active: true, s: at, offset: (random() < 0.5 ? -1 : 1) * half * 0.45, survivor: e.survivor, state: 'floating', hp: 2 });
      hud.say('JUNE', 'Someone in the water ahead. Steer to them, or don\'t. I can\'t tell if they\'re breathing.', 'crew');
    } else if (e.kind === 'gates') {
      const lim = Math.min(half, 6) - 1;
      e.lanes.forEach((lane, k) => {
        const g = gateSets.find((x) => !x.active);
        if (g) Object.assign(g, { active: true, s: at + k * 11, lane: lane * lim, done: false });
      });
    } else if (e.kind === 'debris') {
      const d = debrisPool.find((x) => !x.active);
      if (d) { Object.assign(d, { active: true, s: at, lane: e.lane * (Math.min(half, 6) - 1), done: false }); d.body = createFloater({ x: d.lane, z: at }); d.body.spin = at; }
    } else if (e.kind === 'airPickup') {
      const k = pickups.find((x) => !x.active);
      if (k) Object.assign(k, { active: true, s: at, lane: e.lane * (half - 0.9), item: e.item, done: false });
    } else if (e.kind === 'ramp') {
      Object.assign(ramp, { active: true, s: at, lane: e.side * (Math.min(half, 6) - 1.3), fork: e.fork, decided: false });
      hud.say('TUBS', `Water's piling up on the ${e.side < 0 ? 'left' : 'right'} wall. That's a launch. Get in its lane and hop, or boost into it.`, 'crew');
    } else if (e.kind === 'sluice') {
      const side = random() < 0.5 ? -1 : 1;
      Object.assign(sluice, { active: true, side, pos: track.lateral(at, side * (half - 0.2), 2.3), yaw: facingYaw(at, side), hits: 0, fork: e.fork });
      hud.say('DEZ', 'Sluice control on the wall. Two hits opens the maintenance bypass. Miss it and we take the overflow.', 'crew');
    } else if (e.kind === 'stranded' || e.kind === 'rescue') {
      if (e.kind === 'rescue' && state.strandedSaved?.[state.sectorKey]) {
        decideFork(e.fork, true, 'THE DRAINER YOU PROTECTED OPENED THIS GATE');
        hud.say('???', 'Told you I\'d get it open. Go. I\'ll find my own way.', 'marco');
        return;
      }
      const side = random() < 0.5 ? -1 : 1;
      Object.assign(stranded, { active: true, s: at + 45, side, hp: 4, window: 12, spawnT: 1, fork: e.kind === 'rescue' ? e.fork : null, resolved: false });
      stranded.pos = track.lateral(stranded.s, side * (half + 0.2), 1.4);
      hud.say('JUNE', 'There\'s someone on the ledge ahead! A Drainer! They\'re working a door and the Blooms are going for them. Cover them!', 'crew');
    } else if (e.kind === 'bulkhead') {
      const f = findItem(e.fork);
      const forkS = f?.at ?? at + 120;
      const total = (forkS - at) / (sec.speed * 1.35);
      Object.assign(bulkhead, { active: true, fork: e.fork, forkS, t: total, total, decided: false });
      hud.say('MARS', 'Bulkhead\'s closing ahead! Boost! Shift, now!', 'crew');
    } else if (e.kind === 'crewRaft') {
      Object.assign(crewRaft, { active: true, sec, hits: 0, spawnT: 2 });
      hud.say('JUNE', 'That\'s us! The other raft, on the other side of the glass! There are Blooms behind them. Cover us through the gaps!', 'crew');
    } else if (e.kind === 'setpiece') {
      Object.assign(setpiece, { active: true, t: 0, step: 0 });
      photoPending = 'THE POOL HALL';
    } else if (e.kind === 'lockerRoom') {
      Object.assign(locker, { active: true, sec, s: at + 30, sameBox: !!e.sameBox });
      sec.pass = sec.pass || 1;
      if (e.sameBox) hud.caption('[the hum stops. Even the water is quiet]');
    }
  }

  /** chamber and cause say where the raft was hit and what did it: it can open a leak, or put you over the side. */
  function damage(n, reason, raftHit = 0, chamber = null, cause = null) {
    if (protect > 0) return; // just rescued: a moment to get your hands back
    const k = raftHit ? chamber || CHAMBERS[Math.floor(random() * 4)] : chamber;
    events.damage(n, reason, false, k ? CHAMBER_BEARING[k] : null); // the arc shows the side of the raft that was hit
    if (raftHit) {
      const housed = k === 'bow' && gear('bow');
      hull.hit(k, raftHit * (housed ? 0.6 : 1.2), cause, cause ? (housed ? 0.08 : 0.22) : 0);
      const soft = CHAMBERS.filter((c) => state.chambers[c] < 20).length;
      if (state.raft <= 3) events.damage(999, 'The raft came apart under you.');
      else if (soft >= 2 && !hull.state.capsized) startCapsize();
      else if (!braced && cause && state.chambers[k] < 35 && random() < 0.3) goOverboard(cause === 'entity' ? 'knocked' : 'thrown');
    }
    jolt(0.5);
  }

  // ---------- Shooting ----------
  let eyeExposure = 1;
  // Ranged pressure (pressure.js): two spitters may wind up at once; the rest hold their shot.
  const budget = createBudget();
  let lastWedges = [], padAssistTest = false, lastScenery = { columns: 0, arch: 0 };
  function targets() {
    const list = [];
    const T = (pos, r, fn, key = null) => list.push({ pos, r, fn, key });
    if (drop.active) T(track.lateral(drop.s, drop.lane, 0.55), 0.6, () => takeDrop(), 'drop');
    if (trailGrab?.pos) T(trailGrab.pos, 0.6, () => { trailGrab.hp -= shotProfile === 'scatter' ? 2 : 1; sound.hit(); }, 'grip');
    if (omen?.kind === 'beneath' && omen.revealed && omen.pos) T(omen.pos, 0.7, () => { omen.hp -= 1; sound.hit(); jolt(0.2); if (omen.hp <= 0) endBeneath('shot'); }, 'beneath');
    if (wave.divActive && !wave.divDone && wave.divPos) T(wave.divPos, 0.5, () => {
      // One shot, three layers that agree: the relay arcs, the water turns, the crew braces, the sound shifts.
      wave.divDone = true;
      wave.arcT = 0.6;
      state.landing = state.sectorKey;
      sound.disrupt();
      sound.pump(-0.6);
      reverseFlow(-1, 'the diverter swings — the current bends toward the maintenance landing');
      events.score(150, 'DIVERTER THROWN · MAINTENANCE LANDING');
      events.ledger?.('machinery', 'Diverter relay: bends the current toward a landing');
    }, 'diverter');
    if (crewGrab?.gripPos) T(crewGrab.gripPos, 0.6, () => { crewGrab.hp -= shotProfile === 'scatter' ? 2 : shotProfile === 'disruptor' ? 2 : 1; sound.hit(); hud.hitmarker(); }, 'crewgrip');
    if (climber?.pos) T(climber.pos, 0.5, () => { climber.hp -= shotProfile === 'scatter' ? 2 : 0.5; sound.hit(); hud.hitmarker(); if (climber.hp <= 0) knockClimber('shot'); }, 'climber');
    if (restrained && !restrained.freed && restrained.strapPos) T(restrained.strapPos, 0.28, () => freeRestrained(), 'strap');
    if (ballast && !ballast.done) {
      ballast.anchorPos?.forEach((pos, i) => { if (ballast.anchors[i] > 0) T(pos, 0.7, () => hitAnchor(i), `anchor${i}`); });
      if (ballast.exposed) T(ballast.corePos, 1.1, () => { ballast.core -= state.damage; sound.hit(); hud.hitmarker(hitKind({ weak: true, killed: ballast.core <= 0 })); ballastParts.core.material.emission = 12; }, 'ballast');
    }
    for (const b of blooms) if (b.active && !b.dying) T(b.pos, 0.75, () => {
      b.hp -= state.damage;
      sound.hit();
      hud.hitmarker(hitKind({ killed: b.hp <= 0 }));
      // Every hit reads: a flash, a stagger, a shove backwards.
      b.flash = 0.12;
      b.stagger = shotProfile === 'scatter' ? 0.7 : 0.3;
      b.pos = add(b.pos, scale(normalize(sub(b.pos, fx.eye)), shotProfile === 'scatter' ? 1.6 : 0.6));
      // Shoot low: the buoyant sac. Rupture it and the Bloom goes under.
      if (lastHitPoint && lastHitPoint[1] < b.pos[1] - 0.2 && b.hp > 0) {
        b.hp = 0;
        if (!saidHull.has('sac')) { saidHull.add('sac'); hud.caption('[the sac under it ruptures — it goes under like a stone]'); events.ledger?.('behaviours', 'Bloom: a low shot ruptures the buoyant sac'); }
        events.award('weak', 'PRECISION · SAC RUPTURED');
      }
      if (b.hp <= 0) {
        b.dying = 0.001;
        sound.burst();
        events.score(100, 'ENTITY DISPERSED', 'kill');
        if (jumpY > 0.3) events.award('airShot');
        events.cleared();
        stir(b.pos, 'burst');
        sound.accent?.('hit');
      }
    }, b);
    for (const g of signals) if (g.active && !g.used) T(g.pos, 0.85, () => {
      g.used = 0.001;
      sound.heal();
      events.heal(16);
      events.score(50, 'SIGNAL · VITALS RESTORED');
      state.drift = Math.max(0, state.drift - 20);
    });
    // Split a Lane Rope at an anchor and the whole line drops. The Disruptor does it in one.
    for (const r of ropes) if (r.active) [-1, 1].forEach((side, i) => {
      // The anchor is the eye bolt you can see where the cable meets the wall.
      const half = track.sectionAt(r.s).sec.half;
      T(track.lateral(r.s, side * (half - 0.15), 1.25), 0.4, () => {
        r.anchors = r.anchors || [2, 2];
        r.anchors[i] -= shotProfile === 'disruptor' ? 2 : 1;
        sound.hit();
        hud.hitmarker(hitKind({ weak: true, killed: r.anchors[i] <= 0 }));
        if (r.anchors[i] <= 0) {
          r.floats.forEach((f) => (f.alive = false));
          r.active = false;
          sound.splash();
          events.score(200, 'ROPE ANCHOR SPLIT');
          events.cleared();
          hud.caption('[the anchor tears out of the tile — the whole rope drops into the water]');
          events.ledger?.('behaviours', 'Lane Rope: split an anchor and the whole line drops');
        }
      }, `ropeanchor${i}`);
    });
    for (const r of ropes) if (r.active) for (const f of r.floats) if (f.alive) T(f.pos, 0.45, () => {
      f.alive = false;
      // The shot knocks the line down where it hit and takes that target's floats: the dip runs along the rope
      // and the gap sags (feel/rope.js).
      if (r.sim) { const u = ropeU(r, f); r.sim.kick(u, -3); r.sim.floats(u - 0.07, u + 0.07, false); }
      sound.burst();
      hud.hitmarker();
      sound.accent?.('snap');
      if (r.floats.every((x) => !x.alive)) {
        events.score(150, 'LANE ROPE CUT');
        r.active = false;
        events.cleared();
      }
    }, f);
    if (valve.active && !valve.turned) {
      if (valve.covered > 0) T(valve.pos, 0.8, () => {
        valve.covered -= 1;
        hud.hitmarker();
        sound.splash();
        if (!valve.covered) hud.toast('GROUT CLEARED');
      });
      else T(valve.pos, 0.75, () => {
        valve.hits += 1;
        hud.hitmarker();
        sound.hit();
        if (valve.hits >= 3) {
          valve.turned = 0.001;
          (state.drained ||= {})[state.sectorKey] = true;
          (state.drainedBy ||= {})[state.sectorKey] = 'raft';
          sound.gurgle();
          events.score(150, 'VALVE OPENED · PASSAGE DRAINING');
          hud.caption('[water draining somewhere below — ahead]');
        }
      });
    }
    if (breaker.active && !breaker.sec.lit) T(breaker.pos, 0.6, () => {
      breaker.sec.lit = true;
      sound.gate();
      hud.toast('BREAKER THROWN · TUBE LIGHTS ON');
      (state.pumps ||= {})[state.sectorKey] = true; // the water rises here (flow.js)
      // Lights need pumps. Pumps move water. Something moves with the water.
      sound.pump();
      hud.caption('[pumps starting up — ahead]');
      const u = patches.find((x) => !x.active);
      if (u) Object.assign(u, { active: true, s: s + 45, offset: 0, hp: 5, grabbed: false, warned: false });
    });
    if (linked.active) for (const r of linked.rings) if (!r.hit) T(r.pos, 0.55, () => {
      if (r.number === linked.next) {
        r.hit = true;
        linked.next += 1;
        sound.hit();
        hud.hitmarker();
        if (linked.next > 3) {
          linked.active = false;
          sound.gate();
          give('cell');
          hud.toast('SEQUENCE ACCEPTED · MAINTENANCE SHORTCUT OPEN');
          for (const enc of track.encounters) if (!enc.e.done && enc.s > s && enc.s < s + 160 && ['rope', 'undertow', 'blooms'].includes(enc.e.kind)) enc.e.done = true;
        }
      } else {
        linked.next = 1;
        linked.rings.forEach((x) => (x.hit = false));
        linked.flash = 0.5;
        sound.wrong();
        hud.toast('WRONG ORDER · SEQUENCE RESET');
      }
    });
    for (const a of anomalies) if (a.active && a.visible) T(a.pos, 0.6, () => {
      a.active = false;
      hud.hitmarker();
      if (a.outcome === 'cache') give(random() < 0.5 ? 'cell' : 'parts');
      else if (a.outcome === 'passenger') {
        passengerStep(1);
        state.drift = Math.min(100, state.drift + 10);
        hud.caption('[something climbs aboard — behind you]');
      } else {
        sound.burst();
        for (let k = 0; k < 3; k++) spawnBloom(s + 10 + k * 2, (random() - 0.5) * 3, 1 + random() * 2);
        hud.caption('[it splits open — ahead]');
      }
    });
    for (const f of floaters) if (f.active && f.state !== 'gone') T(track.lateral(f.s, f.offset, 0.1), 0.7, () => {
      hud.hitmarker();
      if (f.survivor) {
        f.state = 'gone';
        hud.say('JUNE', 'They flinched. They were alive. They went under.', 'crew');
        state.drift = Math.min(100, state.drift + 8);
      } else if (--f.hp <= 0) {
        f.state = 'gone';
        sound.burst();
        events.cleared();
      }
    });
    if (sluice.active) T(sluice.pos, 0.75, () => {
      sluice.hits += 1;
      hud.hitmarker();
      sound.accent?.('valve');
      if (sluice.hits >= 2) {
        sluice.active = false;
        decideFork(sluice.fork, true, 'SLUICE OPEN · YOU SHOT THE CONTROL, SO THE BYPASS IS OPEN');
      }
    }, sluice);
    for (const sh of shots) if (sh.active && !sh.reflect) T(sh.pos, 0.45, () => { sh.active = false; sound.hit(); hud.hitmarker(); }, sh);
    for (const c of caches) if (c.active && !c.falling) T(c.pos, 0.6, () => {
      c.falling = 0.001;
      sound.splash();
      hud.toast('SUPPLIES DRIFTING TOWARD THE RAFT');
    });
    if (lifeguard.active && !lifeguard.stopped && lifeguard.breakerPos) T(lifeguard.breakerPos, 0.5, () => {
      if (lifeguard.lampOn) return; // the shot itself already broke the rule (see shoot)
      lifeguard.stopped = true;
      sound.gate();
      hud.toast('LAMP BREAKER CUT · CYCLE STOPPED');
    });
    if (locker.active && locker.pumpPos) T(locker.pumpPos, 0.6, () => {
      if (locker.lightOn) {
        locker.sec.solved = true;
        locker.active = false;
        sound.gate();
        hud.toast('THE LOOP BREAKS');
        hud.caption('[the pump coughs and stops — left]');
      } else {
        sound.wrong();
        hud.caption('[the pump stutters — nothing changes]');
      }
    });
    const r = track.nextRoom(s - 2);
    if (r && r.sec.type === 'pool' && s > r.s0 - 70) {
      const F = roomFrame(r);
      r.sec.exits.forEach((ex, i) => T(F.at(r.sec.length - 0.4, ex.side * EXIT_OFFSET, r.sec.height - 1.4), 0.75, () => switchGate(r, i)));
    }
    return list;
  }

  function switchGate(r, i) {
    const ex = r.sec.exits[i];
    if (s > r.s0 + r.sec.length * 0.5) {
      sound.wrong();
      hud.toast('GATE MECHANISM COMMITTED');
      return;
    }
    if (ex.locked && !powered()) {
      sound.wrong();
      hud.toast('SERVICE GATE LOCKED · NO POWER');
      return;
    }
    if (track.choose(r.sec.id, i)) {
      sound.gate();
      hud.toast(`GATE OPEN · ${ex.label}`);
    }
  }

  function shoot(eye, dir, range = 60) {
    let best = range, hit = null;
    for (const t of targets()) {
      const d = raySphere(eye, dir, t.pos, t.r);
      if (d < best) { best = d; hit = t.fn; }
    }
    lastHitPoint = add(eye, scale(dir, best));
    for (const u of patches) if (u.active) {
      const t = rayPlaneY(eye, dir, track.at(u.s).p[1] + 0.02);
      if (t < best) {
        const p = add(eye, scale(dir, t));
        const c = track.lateral(u.s, u.offset, 0);
        if (Math.hypot(p[0] - c[0], p[2] - c[2]) < 1.6) {
          best = t;
          hit = () => {
            u.hp -= state.damage;
            hud.hitmarker(hitKind({ killed: u.hp <= 0 }));
            sound.hit();
            stir(c, 'shot');
            if (u.hp <= 0) {
              u.active = false;
              sound.splash();
              events.score(180, 'UNDERTOW DISPERSED');
              events.cleared();
              held = 0;
            }
          };
        }
      }
    }
    const tw = rayPlaneY(eye, dir, track.at(s).p[1]);
    if (tw < best) { best = tw; hit = () => stir(add(eye, scale(dir, tw)), 'shot'); }
    lastHitPoint = add(eye, scale(dir, best));
    if (hit) {
      effects.burst('spark', lastHitPoint, { count: 5, dir: scale(dir, -1), speed: 3.2, spread: 0.9, color: (PROFILES[shotProfile] || PROFILES.pulse).color, density: quality.particles ?? 1 });
      if (tw <= best + 1e-6) effects.burst('droplet', lastHitPoint, { count: 6, dir: [0, 1, 0], speed: 2.4, spread: 0.5, density: quality.particles ?? 1 });
    }
    hit?.();
    if (lifeguard.active && lifeguard.lampOn && !lifeguard.gone && Math.abs(lifeguard.s - s) < 55) violate();
    return add(eye, scale(dir, best));
  }

  function violate() {
    lifeguard.violations += 1;
    const info = soundDir(fx.eye, fx.fwd, track.lateral(lifeguard.s, lifeguard.side * 2, 4));
    sound.whistle(info.pan);
    hud.caption(`[whistle — ${info.label}]`);
    if (lifeguard.violations === 1) {
      hud.say('THE LIFEGUARD', '— one long whistle —', 'attendant');
      state.drift = Math.min(100, state.drift + 10);
      for (let k = 0; k < 4; k++) spawnBloom(s + 14 + k * 2.5, (random() - 0.5) * 4, 0.8 + random() * 2);
    } else if (!lifeguard.gone) {
      lifeguard.gone = true;
      hud.say('JUNE', 'It got down off the chair. It\'s in the water. It\'s in the water!', 'crew');
      state.drift = Math.min(100, state.drift + 15);
      Object.assign(wake, { active: true, phase: 'pursue', dist: 22, thumpTimer: 0, stun: 0 });
    }
  }

  // ---------- The Passenger ----------
  const passengerOn = sector.index >= 2;
  state.passenger ||= { stage: 0, t: 0 };
  function passengerStep(n) {
    const p = state.passenger;
    const before = p.stage;
    p.stage = clamp(p.stage + n, 0, 5);
    p.t = 0;
    if (p.stage > before) {
      const lines = ['', '[the opposite cushion dips]', '[water dripping onto the empty seat]', '[the restraint clicks shut]', '[a reflection in the water — someone sitting with you]', '[the raft lists to one side]'];
      hud.caption(lines[p.stage]);
      if (p.stage === 5) hud.say('MARS', 'The raft\'s heavy on one side. There\'s nobody there. There\'s nobody there.', 'crew');
    } else if (p.stage < before) hud.caption('[the seat rises again]');
  }

  // ---------- Frame ----------
  function update(dt) {
    flashes.tick(dt);
    budget.tick(dt);
    budget.sweep((b) => typeof b !== 'object' || b.active === undefined || (b.active && !b.dying)); // only Blooms are swept; grab and surge slots are given back by their owners
    time += dt;
    // The reference chapter's beats (chapterbeats.js): no escalation in false safety, no omens before suspicion.
    { const entered = tickChapter(state, dt);
      if (state.custom?.chapter) { const ch = chapterAllows(state.chapterBeat); if (!ch.escalate) director.omen(0, 1); if (!ch.omens) omenCool = Math.max(omenCool, 5); if (entered === 'escalation') director.crescendo();
        // False safety's own moment, once: the park's music, and the crew letting themselves enjoy it.
        if (state.chapterBeat === 'false-safety' && time > 6 && !(state.chapterSaid ||= {}).falseSafety) {
          state.chapterSaid.falseSafety = true;
          sound.chime?.();
          hud.caption('[somewhere, the park\'s music is playing: the wave pool jingle, warm and a little slow]');
          if (!isSolo()) setTimeout(() => hud.say(crewName(), 'Hear that? Nothing\'s come at us for a whole minute. It\'s actually nice in here.', 'crew'), 2500);
        } } }
    // Habits (ai/habits.js), every frame on the water: looking back or scanning, rushing, holding still, being hurt.
    habits.observe({ dt, scanning: !!input.scanning || isDown('x'), speed, fast: RAFT_SPEED, hurt: Math.max(0, habHealth - state.health), still: speed < 1.5 || isDown('s') || isDown('arrowdown') });
    habHealth = state.health;
    frameDt = dt;
    hud.update(dt);
    state.mounted = true;

    const sec = track.sectionAt(s).sec;
    const curRoom = track.roomAt(s);
    if (sec !== lastSec) {
      lastSec = sec;
      sound.setMuffle(!!sec.muffle);
      sound.setSpace(sec.reservoir ? 'reservoir' : sec.hall || sec.type === 'pool' ? 'hall' : sec.type === 'tube' ? 'tube' : sec.open || sec.sky ? 'dry' : 'tile');
      if (sec.type === 'lift') hud.say('TUBS', 'Lift. We can\'t get off. Don\'t look in the windows.', 'crew');
      if (sec.aqueduct) setTimeout(() => hud.say('JUNE', 'This isn\'t on any floor of the map. We\'re above the building. There is no above the building.', 'crew'), 6000);
      if (sec.type === 'overflow' && lastForkLow) hud.caption('[the lower channel is dark and loud]');
      if (sec.type === 'tube' && sec.muffle) hud.caption('[pressure tube — sound goes dull]');
    }

    // The wrong stretch (ai/wrongwater.js): the crew say something only if they are there to see it.
    if (upstream && !upstreamSeen && s >= upstream[0] && s < upstream[1]) {
      upstreamSeen = true;
      if (!isSolo()) {
        events.ledger?.('changes', `${sector.name}: a stretch of channel where the current marks slid upstream`);
        setTimeout(() => hud.say(crewName(), 'Look at the wall. The marks on the water. They\'re going back the way we came.', 'crew'), 1800);
      }
    }
    // Speed
    let target = sec.type === 'pool' ? 3.2 : sec.speed;
    // Paddling: hold V. The blaster goes down; one steady stroke rhythm, never mashing. S while paddling backstrokes.
    const wantPaddle = input.paddling && !overboard && !capsize && !state.sitting && sec.type !== 'lift';
    paddleT = damp(paddleT, wantPaddle ? 1 : 0, 8, dt);
    const paddling = wantPaddle && paddleT > 0.6;
    const stickBack = input.move[1] < -0.5; // a controller's left stick pulled back
    const backstroke = paddling && (isDown('s') || isDown('arrowdown') || stickBack);
    const boosting = isDown('shift') && !['lift', 'pool', 'bay'].includes(sec.type) && !sec.paddle;
    const braking = (isDown('s') || isDown('arrowdown') || stickBack) && !!sec.brake && !paddling;
    if (boosting) target *= 1.6;
    if (braking) target *= 0.38;
    // The head of water (flow.js): after the dock the current runs faster on high water and slower on low.
    target *= flowHere(sec);
    if (paddling && !backstroke) target += sec.paddle ? 3.4 : 1;
    if (backstroke) target = Math.max(0, target - (sec.paddle ? 1.5 : 2.6));
    // In still water the crew paddles too, so you can shoot. Alone, nobody does. If they all stop at once, listen.
    if (sec.paddle && !paddling && !isSolo() && crewStopped <= 0) target += 1.6;
    if (paddling) {
      strokeTimer -= dt;
      if (strokeTimer <= 0) {
        strokeTimer = 1.05;
        sound.stroke(0.55);
        strokeSide = -strokeSide; // the blade goes in on alternate sides
        stir(track.lateral(s + 0.4, offset + strokeSide * 0.95, 0), 'paddle');
        if (pendingPaddle.length && sec.paddle && random() < 0.35) paddleEvent(pendingPaddle.shift());
      }
      strokePhase = 1 - strokeTimer / 1.05;
    } else strokeTimer = 0.2;
    if (bladeHeld > 0) { bladeHeld -= dt; target *= 0.4; }
    crewStopped = Math.max(0, crewStopped - dt);
    if (overboard) target = Math.min(target, 1.4);
    if (capsize) target = Math.min(target, 0.6);
    target *= hullFx.speedScale;
    if (state.raft < 40) target *= 0.85;
    if (held > 0) target *= 0.3;
    held = Math.max(0, held - dt);
    if (trailGrab) target *= 0.25;
    holding = null;
    if (curRoom && curRoom.sec.type === 'pool' && (curRoom.sec.holding || state.upgrades.includes('tether')) && !departed.has(curRoom.sec.id)) {
      const left = stopOf(curRoom) - s;
      target = Math.max(0, Math.min(target || 3, left * 0.8));
      if (left < 0.25) holding = curRoom;
    }
    if (curRoom && curRoom.sec.type === 'bay') {
      const left = curRoom.s1 - 5 - s;
      target = Math.max(0, Math.min(3, left * 0.8));
      if (left < 0.25) finished = true;
    }
    speed = damp(speed, target, 2.5, dt);
    s = Math.min(track.length - 0.5, s + speed * dt);

    // Dodge, or look around while held in a pool.
    let steerIn = clamp((isDown('a') || isDown('arrowleft') ? -1 : 0) + (isDown('d') || isDown('arrowright') ? 1 : 0) + input.move[0], -1, 1);
    // Test bot: leans away from a climber and shoves it off, counterweights a grip, keeps the line in the band.
    if (devBot) {
      if (climber) { steerIn = -climber.side; if (climber.lean > 1.1) input.pressed.add('z'); }
      if (trailGrab) steerIn = 1;
      if (crewGrab) { botE = true; if (crewGrab.tension < 50) input.keys.add('e'); else input.keys.delete('e'); } else if (botE) { botE = false; input.keys.delete('e'); }
    }
    // The helm: one helmsman at a time, handed over in a moment. A crewmate at the helm steers for the line and
    // calls the jumps while you aim and shoot. Steer hard yourself and you take it back.
    const helmFree = (id) => id && state.crewState?.[id] && !['grabbed', 'hurt'].includes(state.crewState[id]) && !(state.forgotten || []).includes(id);
    if (wasPressed('y') && !state.downed) {
      if (state.helm) { hud.say(state.helm.toUpperCase(), 'Yours.', 'crew', true); state.helm = null; }
      else {
        const id = Object.keys(state.crewState || {}).find(helmFree);
        if (id) { state.helm = id; hud.say(id.toUpperCase(), pick(['I\'ve got the helm. Shoot.', 'Helm\'s mine. Watch the sides.', 'Got it. Eyes up.']), 'crew', true); }
        else hud.toast('NOBODY CAN TAKE THE HELM');
      }
    }
    if (state.helm && !helmFree(state.helm)) { hud.toast(`${state.helm.toUpperCase()} LET GO OF THE HELM · YOU HAVE IT`); state.helm = null; }
    helmTakeback = state.helm && Math.abs(steerIn) > 0.6 ? helmTakeback + dt : 0;
    if (helmTakeback > 0.35) { hud.say(state.helm.toUpperCase(), 'Okay — yours!', 'crew', true); state.helm = null; helmTakeback = 0; }
    hud.helm(state.helm ? state.helm.toUpperCase() : state.autopilot ? 'RIDE CONTROL' : 'YOU');
    if (wasPressed('t')) {
      state.autopilot = !state.autopilot;
      hud.toast(state.autopilot ? 'RIDE CONTROL IS STEERING · it is very smooth · Drift rises while you let it' : 'YOU HAVE THE RAFT');
    }
    const lim = Math.max(0.5, Math.min(sec.half, 6) - 0.95);
    updateArcade(dt, sec, curRoom, lim);
    // The hull: leaks drain, a soft side lists and pulls, low chambers let the water in.
    hullFx = hull.update(dt, { silence: silence > 0, onWash: () => { state.drift = Math.min(100, state.drift + 3); jolt(0.25); } });
    const hurtNow = state.health < lastHullHealth - 0.5;
    lastHullHealth = state.health;
    const rep = overboard || capsize ? { active: false, prompt: '' } : hull.updateRepair(dt, (input.patching || (devBot && state.leaks.length > 0 && !blooms.some((b) => b.active && !b.dying && distance(b.pos, fx.eye) < 18))) && !paddling, hurtNow, ['buildup', 'peak'].includes(director.phase));
    repairing = rep.active;
    hullPrompt = rep.prompt;
    if (hull.state.knockAt > 0) {
      hull.state.knockAt += dt;
      if (hull.state.knockAt > 9 && !holding) knockUnderPatch();
    }
    hullLines(sec);
    tips(sec);
    let swimPrompt = '';
    if (overboard) {
      swimPrompt = updateOverboard(dt, steerIn, lim);
      offset = damp(offset, 0, 0.6, dt);
      velX = damp(velX, 0, 2, dt);
    } else if (capsize) {
      updateCapsize(dt);
      velX = damp(velX, 0, 2, dt);
    } else if (trailGrab) {
      // The Undertow has the trailing edge. Throw your weight to a side (A or D) and shoot the grip (hold X to look back).
      trailGrab.t += dt;
      if (Math.abs(steerIn) > 0.5) trailGrab.lean += dt;
      else trailGrab.lean = Math.max(0, trailGrab.lean - dt * 0.5);
      hull.hit('stern', dt * (trailGrab.lean > 0.3 ? 1 : 5), null);
      if (trailGrab.lean > 2.6 || trailGrab.hp <= 0) {
        hud.toast(trailGrab.hp <= 0 ? 'SHOT THE GRIP · THE TRAILING EDGE COMES UP' : 'COUNTERWEIGHT · THE TRAILING EDGE COMES UP');
        trailGrab = null;
        budget.release('trailGrab');
        held = 0;
      } else if (trailGrab.t > 6) {
        trailGrab = null;
        budget.release('trailGrab');
        goOverboard('dragged');
      }
    }
    if (holding) {
      viewYaw = clamp(viewYaw - steerIn * dt * 1.6, -1.2, 1.2);
      offset = damp(offset, 0, 3, dt);
      velX = 0;
    } else {
      viewYaw = damp(viewYaw, 0, 3, dt);
      // The raft has weight: steering accelerates it sideways, water drag slows it, currents push it.
      let steer = steerIn;
      if (state.helm) steer = autopilotSteer(lim, state.helm.toUpperCase()) * 0.9;
      else if (state.autopilot && Math.abs(steerIn) < 0.1) steer = autopilotSteer(lim);
      if (state.downed) steer = autopilotSteer(lim); // you're on the floor of the raft; the crew steers
      if (state.autopilot && !state.helm) state.drift = Math.min(100, state.drift + dt * 0.35);
      if (overboard || capsize) steer = 0;
      const accel = (state.fit === 'handling' ? 15 : 10) * (paddling ? 1.4 : 1) * settings.steer;
      const current = (sec.current || 0) * Math.sin(s * 0.035 + sec.id);
      // A soft side pulls the raft toward its wall. So does the water sometimes, with nobody steering.
      if (turnDrift > 0) turnDrift -= dt;
      velX += (steer * accel - velX * 2.6 + current * 2.4 + (sec.bias || 0) * 2.4 + (state.passenger.stage >= 5 ? 1.2 : 0) + hullFx.pull + (turnDrift > 0 ? 1.6 : 0)) * dt;
      // Push off: paddling near a wall, the blade shoves the raft away instead of letting it scrape.
      if (paddling && Math.abs(offset) > lim - 0.45) velX -= Math.sign(offset) * 14 * dt;
      offset += velX * dt;
      if (Math.abs(offset) > lim) {
        if (Math.abs(velX) > 2.4 && jumpY < 0.1) {
          if (paddling) {
            sound.stroke(Math.sign(offset) * 0.8);
            if (!saidHull.has('pushoff')) { saidHull.add('pushoff'); hud.caption('[you push off the tile with the blade]'); }
          } else {
            sound.scrape(Math.sign(offset) * 0.7);
            raftSqV += 5; // the tube folds against the tile
            hull.hit(offset < 0 ? 'left' : 'right', 4, 'scrape', 0.25);
            hud.caption('[the raft scrapes the tile]');
            // The same scrape, at the same point, on a different slide.
            if (state.scrapeMark == null) state.scrapeMark = { f: s / track.length, sector: state.sectorKey };
          }
        }
        offset = clamp(offset, -lim, lim);
        velX *= -0.25;
      }
      if (state.scrapeMark && state.scrapeMark.sector !== state.sectorKey && !saidHull.has('echo') && Math.abs(s / track.length - state.scrapeMark.f) < 0.003) {
        saidHull.add('echo');
        sound.scrape(-0.6);
        hud.caption('[that scrape again. The same scrape, at the same point, on a different slide.]');
      }
      // Hop: Space. Clears low ropes, floating debris and still water; the launch on a ramp.
      // A press slightly early still counts: it is held for a moment and used the instant the raft can hop.
      if (wasPressed(' ')) hopBuf = 0.14;
      hopBuf = Math.max(0, hopBuf - dt);
      if (hopBuf > 0 && !state.sitting && !overboard && !capsize && jumpY <= 0.001 && sec.type !== 'lift' && !curRoom) hop(hullFx.hopScale);
    }
    // The hull's spring: stiff when firm, slow and soggy when the chambers are soft.
    {
      const firm = 0.5 + 0.5 * (state.raft ?? 100) / 100;
      raftSqV += (-raftSq * 140 * firm - raftSqV * (7 + 5 * firm)) * dt;
      raftSq = clamp(raftSq + raftSqV * dt, -0.6, 1.2);
    }
    if (jumpY > 0 || jumpV > 0) {
      airT += dt;
      jumpV -= 12 * dt;
      jumpY = Math.max(0, jumpY + jumpV * dt);
      if (jumpY === 0) {
        jumpV = 0;
        raftSqV += 9; // it lands, flattens, rebounds
        const onDebris = debrisPool.some((d) => d.active && Math.abs(d.s - s) < 3 && Math.abs(d.lane - offset) < 1.4);
        if (airT > 0.45) state.wetLens = Math.max(state.wetLens || 0, 0.6); // spray off a landing
        if (airT > 0.45 && !onDebris && state.chambers.stern >= 40 && Math.abs(offset) < Math.max(0.5, Math.min(sec.half, 6) - 1.2)) events.award('landing');
        jolt(0.3);
        sound.splash();
        sound.accent?.('land');
        state.noise = Math.min(100, state.noise + 12);
        stir(track.lateral(s + 1, offset, 0), 'splash');
        effects.burst('foam', track.lateral(s + 1, offset, 0.01), { count: 5, speed: 1.2, spread: 1, density: quality.particles ?? 1 });
        // Coming down on debris, or coming down soft, tears the rear chamber.
        // Brace before you land and the hull takes it.
        if (braced) hud.toast('BRACED FOR THE LANDING');
        else if (debrisPool.some((d) => d.active && Math.abs(d.s - s) < 3 && Math.abs(d.lane - offset) < 1.4)) hull.hit('stern', 8, 'landing', 0.7);
        else if (state.chambers.stern < 40 && random() < 0.4) hull.hit('stern', 5, 'landing', 0.5);
      }
    }
    // Brace: duck behind the hull. Safer, faster recharge, no firing.
    const nowBraced = input.bracing && !state.sitting && !overboard && !capsize && !paddling;
    if (nowBraced && !braced) braceStart = time;
    braced = nowBraced;
    state.braced = braced;

    // Drift: warm water, calm channels, isolation.
    // Beautiful, calm spaces are where people stop wanting to leave.
    const driftRate = (0.3 + sector.index * 0.1) * (sec.hall ? 2 : sec.calm ? 1.3 : 1) * (sec.sky ? 0.5 : 1);
    state.drift = Math.min(100, state.drift + dt * driftRate);
    if (boosting) state.drift = Math.max(0, state.drift - dt * 2);

    // Filters: hazardous channels use them up.
    if (sec.filter || sec.type === 'drop') useFilter(dt);

    // The director: quiet, warning, build-up, peak, fade, recovery.
    runDirector(dt, sec, curRoom);

    // A grab slot whose grabber never came (overboard, capsized) or has gone is given back.
    if (budget.holds('climber') && !climber) budget.release('climber');
    if (budget.holds('crewGrab') && !crewGrab) budget.release('crewGrab');
    if (budget.holds('trailGrab') && !trailGrab) budget.release('trailGrab');
    // Encounters ahead. During the director's rest, scheduled swarms stay away: quiet is part of the ride.
    for (const enc of track.encounters) {
      if (enc.e.done) continue;
      if (enc.e.kind === 'blooms' && director.phase === 'relax' && enc.s <= s + 70) { enc.e.done = true; continue; }
      const lead = enc.e.kind === 'wake' || enc.e.kind === 'distantRaft' ? 0 : 70;
      if (enc.s <= s + lead) spawn(enc);
      else break;
    }

    // Camera on the rail
    const swayOn = settings.sway ? 1 : 0;
    // The raft rides a Gerstner surface (feel/float.js): heave from the water under its four chambers, roll and pitch
    // from the slope. A wave pool's swell comes from the same sum, so what you see is what you ride.
    if (seaSec !== sec || seaPool !== !!sec.wavepool) { seaSec = sec; seaPool = !!sec.wavepool; sea = seaState(sec); }
    waveRide = raftOnWaves(sea, offset, s, time);
    const bob = waveRide.heave * swayOn;
    waveRide.roll *= swayOn; waveRide.pitch *= swayOn;
    shake = Math.max(0, shake - dt);
    camRig.step(dt);
    const camK = settings.camera ?? 1;
    const jitter = shake > 0 ? [(decor() - 0.5) * shake * 0.3 * settings.camera, (decor() - 0.5) * shake * 0.3 * settings.camera, 0] : [0, 0, 0];
    // Sitting down in the water: the camera sinks toward the surface.
    sink = damp(sink, state.sitting ? 0.7 : 0, 1.5, dt);
    const duck = (braced ? 0.5 : 0) + (state.downed ? 0.75 : 0);
    let eye = add(track.lateral(s, offset, 1.35 + bob - sink - duck + jumpY - hullFx.sag - Math.max(0, raftSq) * 0.09 * settings.camera + camRig.get('heave') * 0.12 * camK), jitter);
    if (dockSeq) eye = add(eye, [0, Math.min(1, dockSeq.t / 1.2) * 0.45, 0]); // standing up to step out
    const ahead = track.lateral(s + 10, offset * 0.6, 1.2 + bob * 0.5 - sink * 1.6 - duck + jumpY * 0.6);
    let look = ahead;
    // Hold X to look back over the raft at whatever is chasing it.
    if (isDown('x')) look = add(eye, sub(eye, ahead));
    if (Math.abs(viewYaw) > 0.001) {
      const d = sub(ahead, eye);
      const c = Math.cos(viewYaw), sn = Math.sin(viewYaw);
      look = add(eye, [d[0] * c + d[2] * sn, d[1], -d[0] * sn + d[2] * c]);
    }
    let roll = (settings.distortion ? (state.passenger.stage >= 5 ? 0.1 : 0) + (state.raft < 40 ? 0.05 : 0) : 0) + hullFx.list * (settings.sway ? 1 : 0.4) * settings.camera + camRig.get('roll') * 0.08 * camK + waveRide.roll * 0.6 * camK;
    look = add(look, [0, camRig.get('pitch') * 0.25 * camK, 0]);
    if (overboard) {
      // In the water, behind the raft, looking at it.
      eye = track.lateral(s - overboard.back, overboard.x, 0.25 + bob * 0.6);
      look = track.lateral(s + 3, offset, 0.5);
      roll = Math.sin(time * 1.7) * 0.06;
    }
    if (capsize) {
      const c = capsize.t;
      const under = c > 0.8 && c < 4.4;
      if (under) {
        eye = track.lateral(s, offset, -0.7);
        look = track.lateral(s + 3, offset * 0.8, 0.4);
      }
      roll = c < 0.8 ? (c / 0.8) * Math.PI * 0.9 : under ? 0.3 * Math.sin(c * 2) : 0;
    }
    const fwd = normalize(sub(look, eye));
    const rgt = normalize(cross(fwd, UP));
    const up = normalize(add(scale(UP, Math.cos(roll)), scale(rgt, Math.sin(roll))));
    state.cameraUp = up;
    fx.eye = eye; fx.look = look; fx.fwd = fwd;
    const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
    let aimNdc = input.touch && !input.firing ? [0, 0] : [...input.aim];
    if (input.touch && input.firing && settings.aimAssist) {
      let bestD = 0.16;
      for (const t of targets()) {
        const p = project(eye, look, fov, aspect, t.pos, up);
        if (!p) continue;
        const d = Math.hypot(p[0] - aimNdc[0], p[1] - aimNdc[1]);
        if (d < bestD) { bestD = d; aimNdc = [p[0], p[1]]; }
      }
    }
    // Controller: the shot bends a little toward a target the reticle is already near, and the stick slows over it.
    input.aimFriction = 1;
    if ((input.pad || padAssistTest) && !input.touch && (settings.padAssist ?? 0) > 0) {
      const pts = targets().map((t) => project(eye, look, fov, aspect, t.pos, up));
      input.aimFriction = 1 - (1 - friction(aimNdc, pts)) * settings.padAssist;
      aimNdc = magnet(aimNdc, pts, { pull: settings.padAssist });
    }
    // Close threats you cannot see get a marker on the rim of the view. Only ones that have noticed you: the HUD
    // reports what is coming for you, not what is waiting.
    {
      const near = [];
      if (settings.threatWedges !== false) for (const b of blooms) {
        if (!b.active || b.dying || !(b.noticed || b.rear)) continue;
        const rel = sub(b.pos, eye), d = Math.hypot(...rel);
        if (d < 12) near.push({ rel, urgency: 1 / Math.max(0.5, d) });
      }
      // Something thrown at you from out of view outranks anything merely approaching.
      if (settings.threatWedges !== false) for (const sh of shots) {
        if (!sh.active || sh.reflect) continue;
        const rel = sub(sh.pos, eye);
        near.push({ rel, urgency: 2 / Math.max(0.5, Math.hypot(...rel)) });
      }
      lastWedges = near.length ? threatWedges(near, fwd, rgt, up, Math.tan((fov * Math.PI) / 360), aspect) : [];
      hud.wedges(lastWedges);
    }
    // Speed opens the view a little and braking closes it; focus overrides both. Scaled by the camera-motion setting.
    fov = damp(fov, focusing ? FOCUS_FOV : FOV + clamp((speed - 6) * 0.9, -2, 7) * (settings.camera ?? 1), focusing ? 9 : 3, dt);
    let aimDir = screenRay(eye, look, fov, aspect, aimNdc[0], aimNdc[1], up);
    // Test bot (DEV only): aims at the nearest Bloom like a competent player, so balance can be measured.
    let botFire = false;
    if (devBot) {
      const t = blooms.filter((b) => b.active && !b.dying && distance(b.pos, eye) < 30 && dot(sub(b.pos, eye), fwd) > 0).sort((a, b) => distance(a.pos, eye) - distance(b.pos, eye))[0];
      if (t) { aimDir = normalize(sub(add(t.pos, [0, -0.25, 0]), eye)); botFire = true; }
      else if (ballast && !ballast.done) {
        const tgt = ballast.exposed ? ballast.corePos : ballast.anchorPos?.find((_, i) => ballast.anchors[i] > 0);
        if (tgt) { aimDir = normalize(sub(tgt, eye)); botFire = true; }
      }
      if (state.health < 40 && state.dressings > 0 && !dressing) input.pressed.add('h');
    }
    hud.crosshair(aimNdc[0], aimNdc[1], false);

    placeSegments();
    placeRoom(curRoom || track.nextRoom(s - 2));
    placeRaft(dt, fwd, rgt, bob);
    updateEntities(dt, eye, fwd, aimDir);
    const coopPrompt = updateCoop(dt, eye, fwd, aimDir, steerIn, sec);
    const omenPrompt = updateOmens(dt, eye, aimDir, sec);

    // Holding pool decisions
    let prompt = '';
    if (holding) {
      const p = holding.sec;
      const chosen = p.exits[track.choices[p.id] ?? p.defaultExit ?? 0];
      const lines = [];
      if (p.dock) lines.push('E · Moor and explore the dock');
      lines.push(`SPACE · Depart through ${chosen.label.split('·')[0].trim()}`);
      lines.push('Shoot an arrow to switch gates · A/D look');
      if (state.leaks.length) lines.push('G · Patch now, while the water is still');
      const lockedEx = p.exits.findIndex((ex) => ex.locked && !powered());
      if (lockedEx >= 0 && state.overrides > 0) {
        lines.push(`O · Use a maintenance override (${state.overrides})`);
        if (wasPressed('o')) {
          state.overrides -= 1;
          (state.power ||= {})[state.sectorKey] = 'override';
          track.choose(p.id, lockedEx);
          sound.gate();
          hud.toast('MAINTENANCE OVERRIDE ACCEPTED · SERVICE GATE OPEN');
        }
      }
      prompt = lines.join('   ');
      if (p.dock && !holding.inspected) {
        holding.inspected = true;
        if (state.passenger.stage > 0) {
          hud.say('INSPECTION LAMP', 'RAFT OCCUPANCY: 2. CLEANSING AVAILABLE IN THE SAFE ROOM.', 'attendant');
          revealTimer = 2.5;
        } else hud.caption('[the inspection lamp sweeps the raft — clear]');
      }
      // Docking is a sequence, not a cut: the line goes over the post, the raft settles, you stand and step out.
      if (p.dock && wasPressed('e') && !dockSeq) {
        dockSeq = { t: 0 };
        sound.hookThrow();
        hud.caption('[the line goes over the mooring post — the raft settles against the landing]');
      }
      if (dockSeq) {
        dockSeq.t += dt;
        const post = [room.tether.matrix[12], room.tether.matrix[13] + 0.4, room.tether.matrix[14]];
        stretch(raft.line, add(raftSeat || eye, [0, -0.1, 0]), post, 0.025);
        if (dockSeq.t > 0.7 && !dockSeq.splash) { dockSeq.splash = true; sound.splash(); sound.footstep?.(0, true); }
        if (dockSeq.t > 1.7) {
          events.moor({ s, departed: [...departed] });
          return;
        }
        prompt = 'DOCKING · stepping out onto the landing';
      }
      if (wasPressed(' ')) {
        if (chosen.locked && !powered()) {
          sound.wrong();
          hud.toast('THAT GATE IS LOCKED · NO POWER');
        } else {
          departed.add(p.id);
          sound.gate();
          if (hull.state.knockAt > 0) hull.state.knockAt = 8.4; // pushing off: whatever is under the patch knocks
          if (chosen.route === 'bypass') hud.say('DEZ', 'Bypass. No Safe Room this time. Hope you\'ve got filters.', 'crew');
        }
      }
    }
    if (finished && curRoom?.sec.type === 'bay' && state.drift > 85) {
      // The door does not register you. Say your name until it does.
      prompt = `NO GUEST DETECTED · the door does not notice you · E · say your name out loud`;
      if (wasPressed('e')) {
        state.drift -= 6;
        hud.say(state.name.toUpperCase(), `${state.name}. ${state.name} ${state.band}. I'm here.`, 'crew');
      }
    } else if (finished && curRoom?.sec.type === 'bay') {
      prompt = 'E · Enter the Safe Room';
      if (!curRoom.vent) {
        curRoom.vent = true;
        sound.vent();
        hud.caption('[a steady ventilation tone — ahead. The door is real.]');
      }
      if (wasPressed('e')) {
        state.passenger.stage = 0;
        events.safeRoom();
        return;
      }
    }
    if (sec.type === 'drop' && s >= track.length - 1) {
      events.drop();
      return;
    }
    if (state.filters === 0 && state.filter <= 0 && (sec.filter || sec.type === 'drop')) prompt ||= 'NO FILTER · the chlorine is getting in';
    if (coopPrompt) prompt = coopPrompt;
    else if (omenPrompt) prompt = omenPrompt;
    if (swimPrompt) prompt = swimPrompt;
    else if (capsize) prompt = 'UNDER THE RAFT · HOLD YOUR BREATH';
    else if (trailGrab) prompt = 'THE UNDERTOW HAS THE TRAILING EDGE · HOLD A or D · counterweight · X look back and shoot the grip';
    else if (hullPrompt && (repairing || !prompt)) prompt = hullPrompt + (holding && !repairing ? '' : '');
    else if (paddling) prompt ||= sec.paddle ? 'PADDLING · A/D stroke a side · S backstroke · release to shoot' : 'PADDLING · blaster down';
    const rearCount = blooms.filter((b) => b.active && !b.dying && b.rear && distance(b.pos, eye) < 20).length;
    if (rearCount && !isDown('x')) prompt ||= `BEHIND THE RAFT · ${rearCount} · hold X to turn and shoot`;

    // Inspection beam
    let scanText = '';
    if (input.scanning) {
      blaster.showScan(true, blaster.muzzle(eye, look, aimDir), add(eye, scale(aimDir, 30)));
      scanText = scanTick(dt, eye, aimDir);
      state.visible = true;
    } else {
      blaster.showScan(false);
      state.visible = false;
      scanTarget = null;
    }
    if (!focusing || input.scanning) hud.scan(scanText);

    // Blaster
    if (wasPressed('r')) blaster.recharge();
    if (state.downed && state.profile !== 'pulse') state.profile = 'pulse';
    const canFire = !braced && !(input.locking && state.profile === 'disruptor') && !paddling && !repairing && !overboard && !capsize;
    if (braced && !state.recharging) state.charge = Math.min(state.maxCharge, state.charge + dt * (state.fit === 'capacity' ? 14 : 10));
    // Profiles: 1–5, Tab or the wheel. The equipped one is always on the HUD.
    for (const id of PROFILE_ORDER) if (wasPressed(PROFILES[id].key)) selectProfile(id);
    if (wasPressed('tab') || wasPressed('cycle-')) selectProfile(PROFILE_ORDER[(PROFILE_ORDER.indexOf(state.profile) + (wasPressed('tab') ? 1 : PROFILE_ORDER.length - 1)) % PROFILE_ORDER.length]);
    if (blaster.trigger(dt, (input.firing || botFire) && canFire && !hookLine, true)) fireProfile(eye, look, aimDir);
    // Right mouse: the Disruptor acquires a volley; everything else focuses (magnifies) for a precise shot.
    focusing = input.locking && state.profile !== 'disruptor' && !overboard && !capsize;
    if (canFire && state.profile === 'disruptor') updateLocks(dt, eye, look, aimDir);
    else if (locks.length) locks.length = 0;
    // Reticle: brackets over anything the shot would act on (checked every few frames), a lock frame when a
    // volley is ready, an arc while an action is held. The reticle itself never shakes.
    if ((reticleTick = (reticleTick + 1) % 4) === 0) hoverTarget = targets().some((t) => raySphere(eye, aimDir, t.pos, t.r * 1.2) < 60);
    const rr = hull.state.repair;
    const holdP = repairing && rr ? Math.min(1, rr.t / (rr.step === 'locate' ? 0.8 : rr.step === 'patch' ? 1.4 : 2)) : crewGrab && isDown('e') ? crewGrab.tension / 100 : dockSeq ? Math.min(1, dockSeq.t / 1.2) : 0;
    hud.reticle({ interact: hoverTarget, lock: locks.length > 0, progress: holdP });
    if (wasPressed('z')) shove(eye, fwd);
    fx.aim = aimDir;
    callouts.update(dt, input.aim[0]);
    if (wasPressed('f')) burst(eye, aimDir);
    if (wasPressed('h') && state.dressings > 0 && state.health < 100 && !dressing) { dressing = 2.5; state.dressings -= 1; hud.toast('APPLYING A FIELD DRESSING'); }
    if (dressing > 0) { dressing -= dt; events.heal(dt * 16); }
    blaster.place(eye, look, aimDir, bob * 0.3 - Math.max(paddleT, repairing ? 1 : 0, overboard || capsize ? 1.4 : 0) * 0.45);

    voices(dt, sec, curRoom);

    // The Caller gives route advice in a crewmate's voice. It is not to be trusted.
    const nj = track.nextRoom(s, 'pool');
    // Before that, the Attendant may name a channel (ai/attendant.js). Settled when the raft leaves the junction.
    if (nj && nj.sec.junction && nj.s0 - s < 170 && nj.s0 - s > 115 && !nj.sec.directed && sector.index > 0 && !state.endless && !raftPA.d) {
      nj.sec.directed = true;
      if (random() < 0.6) directRoute(nj);
    }
    if (raftPA.d && s > raftPA.d.s1) settleRoute();
    if (nj && nj.sec.junction && nj.s0 - s < 110 && nj.s0 - s > 60 && !nj.sec.called && sector.index > 0) {
      nj.sec.called = true;
      if (random() < 0.5) {
        const ex = nj.sec.exits[Math.floor(random() * 2)];
        const who = pick(['DEZ', 'TUBS', 'JUNE', 'MARS'].filter((n) => n !== state.name.toUpperCase()));
        // The Caller borrows a crewmate's words, not their radio. Ping (B) for a radio check to verify.
        hud.say(`VOICE · ${random() < 0.5 ? 'LEFT' : 'RIGHT'} PASSAGE`, `${who[0] + who.slice(1).toLowerCase()} here. Take the ${ex.side < 0 ? 'left' : 'right'} gate. ${ex.side < 0 ? 'Left' : 'Right'} is safe. Trust me.`, 'voice');
        callerAt = time;
        callerWho = who;
      }
    }
    hud.route(routeLines(sec));
    hud.depth(`${(sector.depth + (s / track.length) * 4).toFixed(1)} M · ${Math.round(speed * 3.6)} KM/H${braking ? ' · BRAKING' : ''}`);
    hud.prompt(prompt);

    saveTimer -= dt;
    if (saveTimer <= 0) {
      saveTimer = 3;
      events.position({ mode: 'ride', s: holding ? stopOf(holding) : s, departed: [...departed] });
    }
    events.tick(dt);

    if (quality.skipRender) return;
    renderer.updateParts(parts);
    const frameLights = gatherLights(eye), frameAmbient = (sec.hall ? 0.5 : sec.sky ? 0.7 : 0.16) * (0.6 + lampSag * 0.4);
    // Eye adaptation: the dark lifts slowly, a lit room clamps down at once.
    eyeExposure = settings.autoExposure === false ? 1 : adaptExposure(eyeExposure, targetExposure(lightAtEye(frameLights, eye, frameAmbient)), dt);
    if (overboard || capsize) state.wetLens = 1; // water on the lens runs off over a few seconds once you are out
    lastChain = !hasDepth || settings.postChain === false ? [] : buildChain(quality.tier, { shaft: settings.shafts === false ? null : shaftSource(frameLights.filter((l) => l.range > 6), { eye, forward: fwd, right: rgt, up, tanHalf: Math.tan((fov * Math.PI) / 360), aspect }), drift: state.drift, health: state.health, hurt: state.hurtFx, wet: state.wetLens, reduceFlash: settings.flashReduce, distortion: settings.distortion, under: capsize && capsize.t > 0.8 && capsize.t < 4.4 ? 1 : overboard ? 0.35 : 0, window: (capsize && capsize.t > 0.8 && capsize.t < 4.4) || eye[1] < track.at(s).p[1] ? snellWindow({ right: rgt, up, forward: fwd }, fov, aspect) : null, warm: sector.index === 0, damp: sec.sky ? 0 : 1, waterLevel: 0 });
    // Animated caustics: three.js paints the net offscreen and 67js re-uploads the texture (render/gpucaustics.js).
    driveCaustics(renderer, causticTexture(), time, quality.caustics ?? 0);
    if (hasDepth) renderer.userPasses.set(lastChain);
    renderer.render({
      eye, target: look, up, fov, time,
      waterRipple: ripple, rippleTime: time - rippleTime,
      environment: { pointLights: hasDepth && settings.shadows !== false && quality.shadows > 0 ? assignShadows(frameLights, eye, quality.shadows) : frameLights, ambientIntensity: frameAmbient, volumeFog: hazeVolume(eye, { density: !hasDepth || settings.haze === false ? 0 : quality.haze, steps: quality.hazeSteps, color: linear(sector.fog), sky: !!sec.sky }) },
      exposure: ((sec.sky ? 0.95 : 1.05) - state.drift * 0.002) * eyeExposure,
      effects: {
        ambientOcclusion: !hasDepth || settings.ambientOcclusion === false ? 0 : quality.ao, ambientOcclusionRadius: 0.6,
        bloom: { strength: quality.bloom, threshold: 1, radius: 1.3 },
        vignette: settings.distortion ? Math.min(1, 0.32 + state.drift * 0.004) : 0.25,
        grain: settings.grain ? 0.035 : 0,
        saturation: 1 - state.drift * 0.006,
        temperature: sector.index === 0 ? 0.08 : -0.04,
      },
    });
    // The ride photo: taken by the park, at the top of a launch or a set piece.
    if (photoPending && (jumpV < 0.5 || setpiece.active)) {
      try {
        const shot = { sector: state.sectorKey, label: photoPending, url: canvas.toDataURL('image/jpeg', 0.5) };
        (state.photos ||= []).push(shot);
        savePhoto(shot); // kept across sessions in IndexedDB (storage.js)
        if (state.photos.length > 4) state.photos.shift();
      } catch {}
      photoPending = null;
    }
  }

  function useFilter(dt) {
    state.filter -= dt * (gear('filtration') ? 1.4 : 2.4);
    if (state.filter > 0) return;
    if (state.filters > 1) {
      state.filters -= 1;
      state.filter = 100;
      hud.toast('FILTER SPENT · SWAPPED');
    } else {
      state.filters = 0;
      state.filter = 0;
      events.damage(dt * 2, 'Chlorine fumes. No filter left.', true);
      state.drift = Math.min(100, state.drift + dt);
    }
  }

  function voices(dt, sec, curRoom) {
    nextLine -= dt;
    if (nextLine <= 0) {
      nextLine = 16 + random() * 14;
      // Leave silence: a third of the time, nobody says anything.
      if (random() < 0.33 && crewLine >= sector.crew.length) return;
      if (crewLine < sector.crew.length) {
        const [who, line] = sector.crew[crewLine++];
        state.crewLine = crewLine;
        hud.say(who, line, 'crew');
      } else if (state.drift > 60) hud.say('THE ATTENDANT', pick(AMBIENT.drift), 'drift');
      else if (state.drift > 40) hud.say('THE ATTENDANT', pick(AMBIENT.personal).replace('{name}', state.name).replace('{band}', state.band), 'attendant');
      else if (sector.index > 0 && random() < 0.3) {
        hud.say(`VOICE · ${random() < 0.5 ? 'LEFT' : 'RIGHT'} SIDE PASSAGE`, pick(AMBIENT.marco), 'voice');
        state.drift = Math.min(100, state.drift + 4);
      } else hud.say('THE ATTENDANT', pick(AMBIENT.attendant), 'attendant');
    }
    // Brief near-silences in calm water.
    nextSilence -= dt;
    if (nextSilence <= 0 && sec.calm && silence <= 0) {
      silence = 6;
      nextSilence = 50 + random() * 40;
      hud.caption('[the hum stops]');
    }
    silence -= dt;
    sound.setHum(state.drift / 100, silence > 0);
    // Low composure: a figure where there should not be one.
    ghostTimer -= dt;
    if (state.drift > 60 && ghostTimer <= 0 && !curRoom) {
      ghostTimer = 14 + random() * 10;
      ghostShow = 1.3;
      ghostPos = track.lateral(s + 40, (random() - 0.5) * sec.half, 0.9);
    }
  }

  function routeLines(sec) {
    const lines = [`▸ ${sec.label}${sec.brake ? ' · S TO BRAKE' : ''}${sec.filter ? ' · USES FILTER' : ''}`];
    const next = track.nextRoom(s - 1);
    if (next && next.s1 > s) {
      const d = Math.max(0, Math.round(next.s0 - s));
      if (next.sec.type === 'pool') {
        const chosen = track.choices[next.sec.id] ?? next.sec.defaultExit ?? 0;
        lines.push(`${next.sec.dock ? 'HOLDING POOL · DOCK' : 'JUNCTION'} ${d ? `IN ${d} M` : 'HERE'}`);
        next.sec.exits.forEach((ex, i) => lines.push(`${i === chosen ? '●' : '○'} ${ex.side < 0 ? '◀' : '▶'} ${ex.label}${ex.locked && !powered() ? ' · LOCKED' : ''}`));
        if (state.upgrades.includes('headlamp') || state.memory?.route) lines.push(`  ${state.memory?.route && !state.upgrades.includes('headlamp') ? 'JUNE\'S OLD ROUTE: ' : ''}${next.sec.exits[chosen].note}`);
      } else if (next.sec.type === 'bay') lines.push(`SAFE ROOM ARRIVAL BAY ${d ? `IN ${d} M` : 'HERE'}`);
      else if (next.sec.type === 'drop') lines.push(`SPILLWAY DROP IN ${d} M · NO CHECKPOINT`);
    }
    { const ms = waterMoves(state, state.sectorKey); if (ms.some((m) => m.d)) lines.push(gaugeLine(ms)); }
    // Steady facts (fit, Ride Control piloting) live in the Safe Room and pause; the HUD shows what changes.
    const stance = [ locks.length ? `LOCKS ${locks.length}` : '', braced ? 'BRACED' : ''].filter(Boolean).join(' · ');
    if (stance) lines.push(stance);
    if (state.upgrades.includes('depth')) lines.push(`DEPTH SENSOR: ${sec.shallow ? 'SHALLOW · SAFE' : sec.type === 'tube' || sec.type === 'overflow' ? 'DEEP · CONNECTED · DANGER' : 'DEEP'}`);
    return lines;
  }

  function scanTick(dt, eye, dir) {
    const lens = state.upgrades.includes('lens');
    const cone = lens ? 0.14 : 0.08;
    const range = lens ? 90 : 45;
    const cands = [];
    for (const a of anomalies) if (a.active) cands.push({ obj: a, pos: a.pos, need: 0.8, done: (o) => `ANOMALY · READING: ${o.outcome === 'cache' ? 'INERT' : 'WARM'}`, label: 'UNIDENTIFIED OBJECT' });
    if (linked.active) cands.push({ obj: linked, pos: linked.sensorPos, need: 1.2, done: () => { linked.read = 1; return 'SENSOR READ · SEQUENCE SHOWN'; }, label: 'MAINTENANCE SENSOR' });
    if (valve.active) cands.push({ obj: valve, pos: valve.pos, need: 0.3, done: () => (valve.covered ? 'GROUT · CLEAR IT FIRST' : `DRAIN VALVE · ${Math.max(0, 3 - valve.hits)} HITS`), label: 'VALVE' });
    if (lifeguard.active && !lifeguard.gone) cands.push({ obj: lifeguard, pos: lifeguard.breakerPos || [0, -999, 0], need: 0.4, done: () => 'LAMP BREAKER · SHOOT WHILE THE LAMP IS DARK', label: 'LIFEGUARD CHAIR' });
    if (locker.active && locker.pumpPos) cands.push({ obj: locker, pos: locker.pumpPos, need: 0.5, done: () => 'PUMP RING · THE SAME ON EVERY PASS', label: 'PUMP' });
    for (const f of floaters) if (f.active && f.state === 'floating') cands.push({ obj: f, pos: track.lateral(f.s, f.offset, 0.1), need: 1, label: 'FIGURE IN THE WATER', done: (o) => `PULSE: ${(o.survivor === (hash(o.s) < 0.7)) ? 'FAINT' : 'NONE'} · READING UNRELIABLE` });
    if (raftSeat) cands.push({ obj: state.passenger, pos: raftSeat, need: 1, done: (o) => { revealTimer = 2; return o.stage > 0 ? `SEAT OCCUPIED · STAGE ${o.stage}` : 'SEAT EMPTY'; }, label: 'OPPOSITE SEAT' });
    let best = null, bestA = cone;
    for (const c of cands) {
      if (distance(eye, c.pos) > range) continue;
      const a = angleTo(eye, dir, c.pos);
      if (a < bestA) { bestA = a; best = c; }
    }
    if (!best) { scanTarget = null; return 'SCANNING…'; }
    if (!scanTarget || scanTarget.obj !== best.obj) scanTarget = { obj: best.obj, t: 0 };
    scanTarget.t += dt;
    if (scanTarget.t >= best.need) return best.done(best.obj);
    return `${best.label} · ${Math.round((scanTarget.t / best.need) * 100)}%`;
  }

  function spawnDrop(kind) {
    const kinds = Object.keys(DROPS);
    const lim = Math.max(0.5, Math.min(track.sectionAt(s).sec.half, 6) - 1.2);
    Object.assign(drop, { active: true, s: s + 42, lane: (random() * 2 - 1) * lim, kind: kind || kinds[Math.floor(random() * kinds.length)] });
    drop.part.material.emissiveColor = drop.ring.material.emissiveColor = DROPS[drop.kind].color;
    hud.caption('[something bright comes down the channel ahead, turning slowly]');
  }
  function takeDrop() {
    rumble('drop');
    const D = DROPS[drop.kind];
    drop.active = false;
    hud.toast(D.name);
    hud.say('THE ATTENDANT', D.line, 'attendant', true);
    if (drop.kind === 'double') { state.doubleT = 30; sound.pump(); sound.switchOn(); }
    else if (drop.kind === 'cell') { state.charge = state.maxCharge; state.heat = 0; state.cells = Math.min(3, state.cells + 1); sound.pickup(); sound.switchOn(); }
    else if (drop.kind === 'pressure') { for (const k of CHAMBERS) if (state.chambers[k] > 0) state.chambers[k] = 100; raftSqV -= 6; sound.accent?.('gate'); sound.pump(); }
    else {
      // Every drain in the channel lets go at once. Not an explosion: a hydraulic event.
      sound.burstBig?.(); sound.pump(); jolt(0.6);
      for (const b of blooms) if (b.active && !b.dying) { b.dying = 0.001; events.cleared(); events.score(100, 'PURGED', 'kill'); }
      hud.caption('[every drain in the channel erupts at once]');
    }
  }
  function updateArcade(dt, sec, curRoom, lim) {
    // --- Token lines: a curve of service tokens from where you are to where the line wants you.
    tokenCool -= dt;
    if (tokenCool <= 0 && !curRoom && !tokens.some((t) => t.active) && sec.type !== 'lift' && sec.type !== 'drop') {
      tokenCool = 34 + random() * 22;
      tokenLine += 1; tokenGot = 0; tokenMissed = false;
      const g = gateSets.find((x) => x.active && x.s > s + 30 && x.s < s + 70);
      const to = g ? g.lane : (random() * 2 - 1) * lim * 0.85;
      const s1 = g ? g.s - 2 : s + 52;
      tokens.forEach((t, i) => { const k = i / (tokens.length - 1); const e = k * k * (3 - 2 * k); Object.assign(t, { active: true, s: s + 24 + (s1 - s - 24) * k, lane: offset + (to - offset) * e, line: tokenLine }); });
    }
    for (const t of tokens) {
      if (!t.active) { hide(t.part); continue; }
      const p = track.lateral(t.s, t.lane, 0.16 + Math.sin(time * 3 + t.s) * 0.03);
      writeYaw(t.part.matrix, p, time * 2 + t.s, 0.2, 0.025, 0.2);
      if (t.s < s + 0.6) {
        t.active = false;
        if (Math.abs(offset - t.lane) < 1.0 && !overboard && !capsize) { tokenGot += 1; state.credit = (state.credit || 0) + 5; sound.tick(tokenGot); }
        else tokenMissed = true;
        if (!tokens.some((x) => x.active)) { if (!tokenMissed && tokenGot === tokens.length) events.award('line'); }
      }
    }
    // --- The drop.
    if (drop.active) {
      const p = track.lateral(drop.s, drop.lane, 0.55 + Math.sin(time * 2) * 0.08);
      writeYaw(drop.part.matrix, p, time * 1.2, 0.2, 0.5, 0.2);
      writeBasis(drop.ring.matrix, p, [Math.cos(time), 0, Math.sin(time)], [0, 1, 0], [-Math.sin(time), 0, Math.cos(time)], 0.42, 0.42, 0.42);
      if (Math.abs(drop.s - s) < 1.4 && Math.abs(offset - drop.lane) < 1.3) takeDrop();
      else if (drop.s < s - 4) drop.active = false;
    } else { hide(drop.part); hide(drop.ring); }
    // --- The assessment.
    if (!assess && !state.custom && !state.endless && time > assessAt && !curRoom && !state.assessed?.[state.sectorKey]) {
      (state.assessed ||= {})[state.sectorKey] = true;
      const kinds = [
        { id: 'hull', text: 'Reach the next dock with the raft as firm as it is now.', base: state.raft },
        { id: 'flow', text: 'Reach FLOW ×3.', base: 0 },
        { id: 'lines', text: 'Take two perfect lines.', base: state.tally?.awards?.gate || 0 },
      ];
      assess = { ...kinds[Math.floor(random() * kinds.length)], done: false };
      hud.say('THE ATTENDANT', `Your party has been selected for a circulation assessment. ${assess.text} Participation is voluntary.`, 'attendant', true);
      hud.ticker(`ASSESSMENT · ${assess.text}`);
    }
    if (assess && !assess.done) {
      // true: passed · false: failed (only the hull test can fail, at the dock) · null: still open
      const pass = assess.id === 'flow' ? ((state.flow || 1) >= 3 ? true : null) : assess.id === 'lines' ? ((state.tally?.awards?.gate || 0) >= assess.base + 2 ? true : null) : curRoom?.sec.dock ? state.raft >= assess.base - 2 : null;
      if (pass === true) { assess.done = true; events.score(1500, 'ASSESSMENT PASSED', 'other'); state.credit = (state.credit || 0) + 150; hud.say('THE ATTENDANT', 'Assessment complete. Your party has qualified.', 'attendant', true); }
      else if (pass === false) { assess.done = true; hud.say('THE ATTENDANT', 'Assessment complete. Your party remains eligible for standard passage.', 'attendant'); }
    }
  }

  function burst(eye, dir) {
    if (!blaster.burst(eye)) {
      hud.toast('NO CHARGE CELLS');
      return;
    }
    hud.caption('[disruption burst]');
    if (lifeguard.active && Math.abs(lifeguard.s - s) < 55) {
      if (lifeguard.lampOn && !lifeguard.stopped) violate();
      lifeguard.stopped = true;
    }
    for (const b of blooms) if (b.active && !b.dying && distance(b.pos, eye) < 14) { b.dying = 0.001; events.cleared(); }
    for (const u of patches) if (u.active && Math.abs(u.s - s) < 18) { u.active = false; held = 0; }
    if (wake.active) { wake.phase = 'pursue'; wake.dist = 45; wake.stun = 6; hud.caption('[the wake falls back — behind]'); }
    if (state.passenger.stage > 0) passengerStep(-2);
    if (valve.covered) valve.covered = 0;
    // Emergency override: a burst at a locked gate forces it open.
    if (holding) {
      const p = holding.sec;
      const F = roomFrame(holding);
      p.exits.forEach((ex, i) => {
        if (!ex.locked || powered()) return;
        if (raySphere(eye, dir, F.at(p.length, ex.side * EXIT_OFFSET, 2), 2.4) < 60) {
          (state.power ||= {})[state.sectorKey] = 'forced';
          track.choose(p.id, i);
          sound.gate();
          hud.toast('EMERGENCY OVERRIDE · SERVICE GATE FORCED');
          hud.say('DEZ', 'That\'ll do it. Loud, though. Everything heard that.', 'crew');
        }
      });
    }
  }

  function placeRaft(dt, fwd, rgt, bob) {
    const base = add(track.lateral(s + 0.85, offset, 0.08 + jumpY - hullFx.sag), [0, bob * 0.5, 0]);
    const upV = capsize && capsize.t > 0.6 && capsize.t < 4.4 ? scale(cross(rgt, fwd), -1) : cross(rgt, fwd);
    const list = (state.passenger.stage >= 5 ? 0.12 : 0) + hullFx.list * 1.4 + waveRide.roll;
    const pitch = (hullFx.pitch || 0) * 1.4 + waveRide.pitch; // + bow down
    const tiltUp = normalize(add(add(upV, scale(rgt, list)), scale(fwd, pitch)));
    raftUpTest = tiltUp;
    // Squash and stretch: wider and flatter on a landing, taller as it leaves; flatter overall when soft.
    const soft = 1 - 0.28 * (1 - (state.raft ?? 100) / 100);
    writeBasis(raft.lip.matrix, base, rgt, fwd, tiltUp, 1.05 * (1 + raftSq * 0.07), 1.05 * (1 + raftSq * 0.07), Math.max(0.45, soft * (1 - raftSq * 0.3)));
    drawWater(base, fwd);
    const seatPos = add(add(base, scale(fwd, 0.82)), scale(tiltUp, 0.1));
    raftSeat = add(seatPos, [0, 0.2, 0]);
    const dip = state.passenger.stage >= 1 ? 0.62 : 1;
    writeBasis(raft.seat.matrix, add(seatPos, scale(tiltUp, 0.12 - 0.08 * (1 - dip))), rgt, tiltUp, fwd, 0.7, 0.3 * dip, 0.28);
    if (state.passenger.stage >= 3) writeBasis(raft.strap.matrix, add(seatPos, scale(tiltUp, 0.22 * dip)), rgt, tiltUp, fwd, 0.95, 0.04, 0.06);
    else writeBasis(raft.strap.matrix, add(add(seatPos, scale(rgt, 0.5)), scale(tiltUp, 0.3)), rgt, tiltUp, fwd, 0.05, 0.5, 0.06);
    writeBasis(raft.panel.matrix, add(add(base, scale(rgt, -0.8)), scale(fwd, 0.35)), rgt, tiltUp, fwd, 0.22, 0.12, 0.3);
    raft.panel.material.emission = 0.4 + state.upgrades.length * 0.25;
    raft.patches.forEach((p) => hide(p));
    writeBasis(raft.rope.matrix, add(base, scale(tiltUp, 0.08)), rgt, fwd, tiltUp, 1.06, 1.06, 1);
    raft.straps.forEach((st, i) => {
      const a = (i / raft.straps.length) * Math.PI * 2 + 0.3;
      // A flat band wrapped around the tube's cross-section, not a loop standing up from it.
      const radial = normalize(add(scale(rgt, Math.cos(a)), scale(fwd, Math.sin(a))));
      writeBasis(st.matrix, add(add(base, scale(radial, 1.05)), scale(tiltUp, 0.01)), radial, tiltUp, cross(radial, tiltUp), 0.285, 0.275, 0.285);
    });
    // Dez's tape: three wraps around the tube where it was patched at the first dock, and every dock since.
    raft.tape.forEach((t, i) => {
      const a = 2.35 + i * 0.07;
      const radial = normalize(add(scale(rgt, Math.cos(a)), scale(fwd, Math.sin(a))));
      writeBasis(t.matrix, add(base, scale(radial, 1.05)), radial, tiltUp, cross(radial, tiltUp), 0.28, 0.27, 0.28);
    });
    {
      // June's map, folded under the strap at the bow: it lifts a little on every impact.
      const a = (1 / 6) * Math.PI * 2 + 0.3;
      const radial = normalize(add(scale(rgt, Math.cos(a)), scale(fwd, Math.sin(a))));
      writeBasis(raft.map.matrix, add(add(base, scale(radial, 1.0)), scale(tiltUp, 0.29 + shake * 0.05)), cross(tiltUp, radial), tiltUp, radial, 0.28, 0.012, 0.2);
    }
    const caseAt = add(add(add(add(base, scale(rgt, -0.25)), scale(fwd, 0.25)), scale(tiltUp, 0.12)), scale(rgt, Math.sin(time * 7) * shake * 0.05)); // the case shifts against a boot
    writeBasis(raft.case.matrix, caseAt, rgt, tiltUp, fwd, 0.55, 0.22, 0.32);
    writeBasis(raft.caseStrap.matrix, add(caseAt, scale(tiltUp, 0.01)), rgt, tiltUp, fwd, 0.08, 0.235, 0.33);
    placeCrew(base, rgt, fwd, tiltUp);
    placeHull(dt, base, rgt, fwd, tiltUp);
    if (state.upgrades.includes('headlamp')) writeBasis(raft.headlamp.matrix, add(add(base, scale(fwd, 1.15)), scale(tiltUp, 0.35)), rgt, tiltUp, fwd, 0.18, 0.08, 0.06);
    else hide(raft.headlamp);
    const st = state.passenger.stage;
    passenger.drips.forEach((d, i) => {
      if (st >= 2) {
        const t = (time * 0.9 + i / 3) % 1;
        writeYaw(d.matrix, add(seatPos, [Math.sin(i * 2.1) * 0.2, 1.1 - t * 0.9, Math.cos(i * 1.7) * 0.05]), 0, 0.025, 0.035, 0.025);
      } else hide(d);
    });
    if (st >= 4 && Math.sin(time * 0.9) > 0.75) writeBasis(passenger.reflection.matrix, track.lateral(s + 3.2, offset, 0.015), rgt, UP, fwd, 0.5, 0.01, 1.3);
    else hide(passenger.reflection);
    revealTimer -= dt;
    if (st > 0 && revealTimer > 0) {
      writeBasis(passenger.body.matrix, add(seatPos, scale(tiltUp, 0.55)), rgt, tiltUp, fwd, 0.22, 0.75, 0.16);
      writeBasis(passenger.head.matrix, add(seatPos, scale(tiltUp, 1.05)), rgt, tiltUp, fwd, 0.13, 0.16, 0.13);
    } else {
      hide(passenger.body);
      hide(passenger.head);
    }
  }

  /** Omens on the water: scheduled in the quiet, never on top of a crisis. Returns a prompt while one needs action. */
  function updateOmens(dt, eye, aimDir, sec) {
    const calm = director.phase === 'relax' && !curRoomNow() && !overboard && !capsize && !crewGrab && !climber && !trailGrab && !ballast && !state.downed && !dockSeq;
    if (squeakT > 0 && (squeakT -= dt) <= 0 && calm) { sound.scrape(0); hud.caption('[one rubber squeak, from under the raft. Then nothing]'); director.omen(0.2, 8); }
    if (!omen) {
      hide(omenParts.platform); hide(omenParts.pale); hide(omenParts.shadow); hide(omenParts.dent);
      if (!calm || sec.paddle || sec.type === 'lift') return '';
      omenCool -= dt / habits.recovery(); // after a hard fight the omens hold off: a protected recovery
      if (omenCool > 0) return '';
      const pool = ['lights', 'platform', 'footsteps', 'rub', 'beneath'].filter((k) => k !== lastOmen && !(k === 'beneath' && (sector.index === 0 || !crewAvailable().length)) && !(k === 'platform' && sec.half < 2.2));
      startOmen(pickWeighted(pool, weigh(pool, habits.h, RAFT_ANSWERS), random));
      return '';
    }
    omen.t += dt;
    const o = omen;
    if (o.kind === 'lights') {
      if (o.stage === 'dying') {
        const before = Math.floor(o.edge / 8);
        o.edge -= 13 * dt;
        if (Math.floor(o.edge / 8) !== before) sound.switchOn();
        if (o.edge <= s - 2) { o.stage = 'dark'; o.t = 0; o.edge = s - 2; }
      } else if (o.stage === 'dark') {
        o.edge = s - 2;
        if (o.t > 2.8) {
          // The payoff varies: sometimes nothing, sometimes something was coming with the dark.
          const r = random();
          if (r < 0.4) o.outcome = 'nothing';
          else { o.outcome = 'blooms'; for (let k = 0; k < 2; k++) spawnBloom(s + 11 + k * 3, (random() - 0.5) * Math.min(sec.half, 5), 0.8 + random()); }
          o.stage = 'returning'; o.t = 0; o.edge = s - 2;
        }
      } else {
        o.edge += 16 * dt;
        if (o.outcome === 'blooms' && !o.said && o.t > 0.4) { o.said = true; hud.caption('[the lights come back on — and they are already close]'); sound.breath(0); }
        if (o.edge > o.far) endOmen();
      }
      return '';
    }
    if (o.kind === 'platform') {
      const fall = Math.min(1, o.t / 0.45);
      const at = track.lateral(o.s, o.side * Math.min(sec.half - 0.6, 1.8), 4.2 - fall * 4.3);
      writeBasis(omenParts.platform.matrix, at, [1, 0, 0], [0, 1, 0], [0, 0, 1], 1.6, 0.08, 2.4);
      if (fall >= 1 && !o.hit) {
        o.hit = true;
        jolt(0.7 * settings.camera + 0.2);
        sound.thump(o.side * 0.7); sound.splash();
        hud.caption(`[a maintenance platform crashes into the water ${o.side < 0 ? 'left' : 'right'} of the raft — BRACE]`);
      }
      // The shock first; the wave a beat later, so bracing and steering can answer it.
      if (o.hit && !o.wave && o.t > 1.1) {
        o.wave = true;
        velX += -o.side * 3.2;
        if (!braced) { hull.hit(o.side < 0 ? 'right' : 'left', 5, 'scrape', 0.25); damage(4, 'The wave from the platform threw the raft into the wall.', 2, o.side < 0 ? 'right' : 'left', 'impact'); }
        else hud.caption('[the wave lifts the raft — you were braced]');
      }
      if (o.s < s - 6) endOmen();
      return o.hit && !o.wave ? 'BRACE · the wave is coming' : '';
    }
    if (o.kind === 'footsteps') {
      o.step = (o.step || 0) - dt;
      if (o.t < 8 && o.step <= 0) { o.step = 60 / Math.max(60, speed * 30); sound.footstep(o.side * 0.5); }
      if (o.t > 8 && !o.done) {
        o.done = true;
        if (lifeguard.active && lifeguard.s > s && lifeguard.s - s < 220) { lifeguard.lampOn = true; hud.caption('[the footsteps stop where the walkway ends. Further along, a lamp is already on — waiting]'); }
        else if (random() < 0.35) hud.caption('[the footsteps stop. Then one more — ahead of the raft now]');
        else hud.caption('[the footsteps stop where the walkway ends]');
      }
      if (o.t > 11) endOmen();
      return '';
    }
    if (o.kind === 'rub') {
      o.step = (o.step || 0) - dt;
      if (o.t < 6 && o.step <= 0) { o.step = 1.1; sound.scrape(o.side * 0.8); }
      if (o.t > 7) endOmen();
      return '';
    }
    if (o.kind === 'beneath') return updateBeneath(dt, eye, aimDir, sec);
    return '';
  }
  function curRoomNow() { return !!track.roomAt(s); }
  function startOmen(kind) {
    lastOmen = kind;
    omen = { kind, t: 0, side: random() < 0.5 ? -1 : 1 };
    const who = (crewAvailable()[0] || state.name).toUpperCase();
    director.omen(0.3, kind === 'beneath' ? 30 : 14);
    if (kind === 'lights') {
      Object.assign(omen, { stage: 'dying', far: s + 60, edge: s + 60 });
      hud.hush(14, who, 'Lights. Watch the lights.');
      hud.caption('[the lights ahead are going out — one bank at a time — toward you]');
    } else if (kind === 'platform') {
      omen.s = s + 9;
      hud.hush(10);
    } else if (kind === 'footsteps') {
      hud.hush(14, who, 'Did you hear that? Up there.');
      hud.caption(`[footsteps on the walkway above — ${omen.side < 0 ? 'left' : 'right'} — keeping pace with the raft]`);
    } else if (kind === 'rub') {
      hud.hush(12, who, 'That\'s us. That\'s our sound. Over there.');
      hud.caption(`[the raft's rub against the wall — the same sound, through the ${omen.side < 0 ? 'left' : 'right'} wall, from an empty channel, keeping pace]`);
    } else if (kind === 'beneath') {
      const victim = crewAvailable()[0];
      Object.assign(omen, { victim, hp: 2, braceT: 0, edgeT: 0, revealed: false, step: 0 });
      hud.hush(20);
      hud.caption('[wet rubber, rubbing against porcelain — under the raft. The floor is much too far down to touch]');
    }
  }
  function endOmen() {
    omen = null;
    omenCool = 50 + random() * 40;
  }
  /** Something beneath the raft: rubbing, a list, a dent from underneath; brace and make for the shallows, or shoot it. */
  function updateBeneath(dt, eye, aimDir, sec) {
    const o = omen;
    o.step -= dt;
    if (o.step <= 0) { o.step = 1.3; sound.scrape(0); }
    const lim = Math.max(0.5, Math.min(sec.half, 6) - 0.95);
    o.pos = track.lateral(s + 0.9, offset + o.side * 0.3, -1.4);
    // It travels at exactly the raft's speed. Its shadow is far larger than the part you can see.
    writeYaw(omenParts.pale.matrix, o.pos, track.at(s).yaw, 0.32, 0.12, 0.55);
    writeYaw(omenParts.shadow.matrix, track.lateral(s + 0.9, offset + o.side * 0.3, -2.2), track.at(s).yaw, 2.6, 0.01, 3.4);
    if (o.t > 3) {
      // The raft lists toward an occupied seat; the tube dents inward from underneath.
      velX += o.side * 0.5 * dt;
      writeYaw(omenParts.dent.matrix, track.lateral(s + 0.85, offset + o.side * 1.0, 0.16), 0, 0.22, 0.06, 0.3);
      if (!o.listed) { o.listed = true; hud.caption(`[the raft lists toward ${o.victim ? o.victim.toUpperCase() + '\'s' : 'your'} seat — the tube dents inward, from underneath]`); hud.say(o.victim?.toUpperCase() || state.name.toUpperCase(), 'Something\'s pushing up under me. Someone look over the side.', 'crew'); }
    }
    // Look over the side with the inspection beam: aim low and scan.
    if (!o.revealed && input.scanning && aimDir[1] < -0.25) {
      o.revealed = true;
      hud.caption('[the beam finds it: pale, moving at exactly your speed. Its shadow is much larger than it is]');
      events.ledger?.('behaviours', 'Under the raft: a pale shape at the raft\'s speed; its shadow far larger than the shape');
    }
    if (braced) o.braceT += dt;
    if (Math.abs(offset) > lim - 0.35) o.edgeT += dt;
    if (o.braceT > 1.5 && o.edgeT > 2.5) { endBeneath('shallows'); return ''; }
    // Before a grab: the tube compresses, the ropes tighten, water rises over the inside edge.
    if (o.t > 15 && !o.warned) { o.warned = true; jolt(0.35); sound.intake(o.side * 0.6); hud.caption('[the tube folds in — the ropes go tight — water over the inside edge]'); }
    if (o.t > 18) {
      // It takes someone. The ordinary rescue rules apply from here.
      endBeneath('grab');
      spawn({ e: { kind: 'crewGrab' }, s: s + 1, sec });
      return '';
    }
    return o.t > 3 ? `UNDER THE RAFT · [${labelFor('q')}] beam over the side · BRACE and steer for the shallow edge · or shoot it` : '';
  }
  function endBeneath(how) {
    hide(omenParts.pale); hide(omenParts.shadow); hide(omenParts.dent);
    if (how === 'shallows') hud.caption('[the spillway floor comes up under you — the rubbing stops. It let go]');
    if (how === 'shot') hud.caption('[it flinches away from the beam and the shots, down into the shadow]');
    if (how !== 'grab') { director.omen(0, 40); squeakT = 90 + random() * 60; } // a real recovery stretch; much later, one squeak
    endOmen();
  }

  /** Climbers, the tug-of-war, the restrained survivor, Ballast, crew cover, pings, the hook. Returns a prompt. */
  function updateCoop(dt, eye, fwd, aimDir, steerIn, sec) {
    let prompt = '';
    protect = Math.max(0, protect - dt);
    lampSagT = Math.max(0, lampSagT - dt);
    flowT = Math.max(0, flowT - dt);
    for (const d of debrisPool) if (d.active && d.drift) d.lane = clamp(d.lane + d.drift * dt * 0.5, -2.2, 2.2);
    lampSag = lampSagT > 0 ? 0.45 + Math.abs(Math.sin(time * 31)) * 0.2 : damp(lampSag, 1, 3, dt);
    if (protect > 0) state.protectT = Math.max(state.protectT || 0, protect);
    shoveCool -= dt;
    shoveFatigue = Math.max(0, shoveFatigue - dt * 0.6);
    const base = track.lateral(s + 0.85, offset, 0.1);
    updateHook(dt, base);
    // Ping marker
    pingT -= dt;
    if (pingT > 0 && pingPos) writeYaw(pingMark.matrix, pinged?.active ? pinged.pos : pingPos, time * 2, 0.6 + Math.sin(time * 8) * 0.05, 0.6, 0.6);
    else hide(pingMark);
    // Crew cover fire
    const busy = paddleT > 0.5 || repairing || !!overboard || !!crewGrab || !!state.downed;
    crewCover(dt, eye, busy);
    if (coverBeam > 0 && coverFrom) stretch(crewBeam, coverFrom, coverTo, 0.03);
    else hide(crewBeam);
    // A climber: the raft lists toward it. Lean away (hold the other direction), then shove it off.
    if (climber) {
      climber.t += dt;
      if (Math.sign(steerIn) === -climber.side && Math.abs(steerIn) > 0.5) climber.lean += dt;
      else climber.lean = Math.max(0, climber.lean - dt * 0.4);
      velX += climber.side * (climber.lean > 1 ? 0.6 : 2.4) * dt;
      climber.pos = track.lateral(s + 1.1, offset + climber.side * 1.05, 0.55);
      {
        // Rises out of the water over the first second, then slumps over the tube toward the middle of the raft.
        const rise = clamp(climber.t / 1.1, 0, 1);
        const outside = track.lateral(s + 1.1, offset + climber.side * 1.55, -0.35 + rise * 0.45);
        const inward = normalize(sub(track.lateral(s + 1.1, offset, 0), track.lateral(s + 1.1, offset + climber.side, 0)));
        const heave = Math.sin(climber.t * 5) * 0.04;
        const shoulders = add(climber.pos, add(scale(inward, 0.1 + climber.lean * -0.05), [0, 0.12 + heave, 0]));
        writeSegment(climberPart.body.matrix, outside, shoulders, 0.2);
        const headAt = add(add(shoulders, scale(inward, 0.2)), [0, -0.02 - heave, 0]);
        writeBasis(climberPart.head.matrix, headAt, [1, 0, 0], [0, 1, 0], [0, 0, 1], 0.14, 0.12, 0.15);
        const along = normalize(cross([0, 1, 0], inward));
        climberPart.arms.forEach((arm, i) => {
          const k = i ? 1 : -1;
          const reach = 0.55 + rise * 0.35 + Math.max(0, Math.sin(climber.t * 2.4 + i * Math.PI)) * 0.15;
          const hand = add(add(add(shoulders, scale(inward, reach)), scale(along, k * 0.32)), [0, -0.32, 0]);
          writeSegment(arm.matrix, add(shoulders, scale(along, k * 0.16)), hand, 0.055);
          writeBasis(climberPart.hands[i].matrix, hand, [1, 0, 0], [0, 1, 0], [0, 0, 1], 0.09, 0.04, 0.11);
        });
      }
      prompt = climber.lean > 1 ? 'IT IS SLIPPING · Z / tap B · SHOVE IT OFF' : `SOMETHING ON THE ${climber.side < 0 ? 'LEFT' : 'RIGHT'} · hold ${climber.side < 0 ? 'D' : 'A'} to counterbalance · Z shove · Scatter`;
      if (climber.t > 7) {
        hull.hit(climber.side < 0 ? 'left' : 'right', 10, 'entity', 0.7);
        damage(10, 'Something climbed into the raft.');
        hud.caption('[it bites into the side chamber and drops back into the water]');
        // It only takes you with it if that side is already soft.
        if (climber.lean < 0.5 && state.chambers[climber.side < 0 ? 'left' : 'right'] < 50 && random() < 0.4) goOverboard('knocked');
        climber = null;
        budget.release('climber');
      }
    } else { hide(climberPart.body); hide(climberPart.head); climberPart.arms.forEach(hide); climberPart.hands.forEach(hide); }
    // Tug-of-war: hold E to keep the line in the band; shoot the grip; don't pull so hard the line slips.
    if (crewGrab) {
      const g = crewGrab;
      g.t += dt;
      const pulling = isDown('e');
      g.tension += (pulling ? 34 : -22) * dt - 6 * dt;
      if (g.tension > 90) { g.tension = 35; sound.splash(); hud.caption('[too hard — the line slips through your hands]'); }
      g.tension = clamp(g.tension, 0, 100);
      if (g.tension < 28) g.low += dt; else g.low = Math.max(0, g.low - dt * 0.5);
      g.handPos = track.lateral(s + 1.4, offset + g.side * 2.2, 0.05);
      g.gripPos = add(g.handPos, [0, -0.1, 0]);
      stretch(tug.line, track.lateral(s + 1.2, offset + g.side * 0.9, 0.5), g.handPos, 0.025);
      writeYaw(tug.hand.matrix, g.handPos, 0, 0.12, 0.08, 0.16);
      writeYaw(tug.grip.matrix, add(g.handPos, [g.side * 0.4, -0.05, 0]), time, 0.5, 0.2, 0.45);
      const band = g.tension >= 28 && g.tension <= 78;
      prompt = `HOLD E · LINE TENSION ${Math.round(g.tension)} ${band ? '· GOOD' : g.tension < 28 ? '· SLACK — PULL' : '· TOO TIGHT — EASE OFF'} · shoot the grip beside ${g.who.toUpperCase()}`;
      if (g.hp <= 0) {
        sound.release(g.side * 0.7);
        state.crewState[g.who] = 'ok';
        state.stats.freed += 1;
        events.log?.('rescue', { what: `${g.who} from the Undertow` });
        events.score(300, `${g.who.toUpperCase()} PULLED FREE`);
        hud.say(g.who.toUpperCase(), pick(['Thank you. Thank you. Don\'t let go of that line again, I\'m keeping it.', 'You had me. You actually had me.', 'Okay. Okay. Nobody look at my leg.']), 'crew');
        setTimeout(() => hud.say('THE ATTENDANT', 'Thank you for returning your passenger to the designated seating area.', 'attendant'), 2200);
        protect = 3;
        crewGrab = null;
        budget.release('crewGrab');
      } else if (g.low > 2.6 || g.t > 16) {
        sound.gurgle();
        state.crewState[g.who] = 'hurt';
        events.log?.('missed', { what: `${g.who} went under` });
        state.drift = Math.min(100, state.drift + 15);
        hud.caption(`[${g.who.toUpperCase()} goes under. The line comes back empty.]`);
        setTimeout(() => hud.say(g.who.toUpperCase(), 'I\'m — I came up in the other channel. I don\'t know how. I\'m cold. I\'m going to be quiet for a while.', 'crew'), 4000);
        crewGrab = null;
        budget.release('crewGrab');
      }
    } else { hide(tug.line); hide(tug.hand); hide(tug.grip); }
    // The restrained survivor: far away, beside a window. Focus to see it; shoot the restraint.
    if (restrained) {
      const r = restrained;
      const half = Math.min(track.sectionAt(r.s).sec.half, 9);
      const wall = track.lateral(r.s, r.side * (half - 0.1), 3.6);
      writeYaw(restrainedPart.window.matrix, add(wall, [0, 0.3, 0]), track.at(r.s).yaw, 1.8, 1.2, 0.05);
      const body = track.lateral(r.s, r.side * (half - 0.5), r.freed ? -3 : 2.6);
      writeBasis(restrainedPart.body.matrix, body, [1, 0, 0], [0, 1, 0], [0, 0, 1], 0.22, 0.75, 0.18);
      r.strapPos = add(body, [0, 0.95, 0]);
      if (!r.freed) writeYaw(restrainedPart.strap.matrix, r.strapPos, time, 0.6, 0.6, 0.6);
      else hide(restrainedPart.strap);
      if (!r.freed && focusing && Math.abs(r.s - s) < 60 && !r.seen) { r.seen = true; hud.caption('[through the focus: a person. Breathing. A strap at the wrist, tied to the window frame.]'); }
      if (r.s < s - 8) { if (!r.freed) { hud.caption('[the window falls behind. Nobody cut the strap.]'); events.log?.('missed', { what: 'restrained survivor' }); } restrained = null; hide(restrainedPart.body); hide(restrainedPart.strap); hide(restrainedPart.window); }
    } else { hide(restrainedPart.body); hide(restrainedPart.strap); hide(restrainedPart.window); }
    if (focusing && !input.scanning) {
      // Focus reads what is in the middle of the view: the Silent Scope moment.
      let best = 0.06, read = '';
      for (const f of floaters) if (f.active && f.state === 'floating') {
        const a = angleTo(eye, aimDir, track.lateral(f.s, f.offset, 0.1));
        if (a < best) { best = a; read = f.survivor ? 'FOCUS · FLOATER · BREATHING · chest moving · a survivor' : 'FOCUS · FLOATER · NOT BREATHING · it turned toward the light'; }
      }
      if (restrained && !restrained.freed && restrained.strapPos && angleTo(eye, aimDir, restrained.strapPos) < 0.05) read = 'FOCUS · RESTRAINT · one shot at the strap';
      if (ballast && !ballast.done) ballast.anchorPos?.forEach((pos, i) => { if (ballast.anchors[i] > 0 && angleTo(eye, aimDir, pos) < 0.05) read = 'FOCUS · ANCHOR GROWTH · tear it loose (Disruptor)'; });
      hud.scan(read);
    }
    if (wave.active) {
      const half = Math.min(track.sectionAt(wave.s).sec.half, 9);
      facing(wave.sign, track.lateral(wave.s, -(half - 0.1), 4.2), track.right(wave.s), 3.2, 1.4);
      writeYaw(wave.exit.matrix, track.lateral(wave.s + 30, 0, 0.004), track.at(wave.s + 30).yaw, 2.2, 0.02, 1.2);
      // The sign lies just above the channel's opaque water plane, and a thin layer of real (refracting) water
      // lies over it, so it is seen through water rather than painted on it.
      writeBasis(wave.exitSign.matrix, track.lateral(wave.s + 30, 0, 0.012), [1, 0, 0], [0, 0, 1], [0, 1, 0], 0.9, 0.34, 1);
      writeYaw(wave.liquid.matrix, track.lateral(wave.s + 30, 0, 0.06), track.at(wave.s + 30).yaw, 3.2, 0.1, 2.6);
      if (!wave.said && wave.s - s < 25) { wave.said = true; hud.caption('[the wave display reads 00:00. The water is perfectly still. Below the surface: a lit exit sign]'); }
      if (wave.s < s - 60) { wave.active = false; hide(wave.sign); hide(wave.exit); hide(wave.exitSign); hide(wave.liquid); }
    } else { hide(wave.sign); hide(wave.exit); hide(wave.exitSign); hide(wave.liquid); }
    if (wave.divActive) {
      const half = Math.min(track.sectionAt(wave.divS).sec.half, 9);
      wave.divPos = track.lateral(wave.divS, wave.divSide * (half - 0.25), 2);
      writeYaw(wave.diverter.matrix, wave.divPos, track.at(wave.divS).yaw, 0.5, 0.7, 0.4);
      wave.diverter.material.emission = wave.divDone ? 0.3 : 1.2 + Math.sin(time * 5) * 0.5;
      wave.arcT -= dt;
      if (wave.arcT > 0) stretch(wave.arc, wave.divPos, add(wave.divPos, [Math.sin(time * 70) * 0.5, 0.6, Math.cos(time * 53) * 0.5]), 0.02);
      else hide(wave.arc);
      if (wave.divS < s - 20) { wave.divActive = false; hide(wave.diverter); hide(wave.arc); }
    } else { hide(wave.diverter); hide(wave.arc); }
    // Trajectory preview: only when momentum, a current or a soft chamber is actually moving you.
    const sec0 = track.sectionAt(s).sec;
    const drive = Math.abs(velX) > 0.6 || Math.abs(hullFx.pull) > 0.3 || Math.abs(sec0.bias || 0) > 0.1;
    if (drive && !track.roomAt(s, 6) && !overboard && !capsize && !dockSeq) {
      let x = offset, v = velX;
      const lim = Math.max(0.5, Math.min(sec0.half, 6) - 0.95);
      traj.forEach((t, i) => {
        for (let k = 0; k < 4; k++) { v += (-v * 2.6 + (sec0.bias || 0) * 2.4 + hullFx.pull) * 0.06; x = clamp(x + v * 0.06, -lim, lim); }
        const at = s + 4 + speed * 0.24 * (i + 1);
        // Foam flecks, thinning with distance: a read of the water, not a painted lane.
        writeYaw(t.matrix, track.lateral(at, x, 0.02), track.at(at).yaw + Math.sin(i * 1.9) * 0.25, 0.045 * (1 - i * 0.08), 0.006, 0.24 + (i % 2) * 0.08);
      });
    } else traj.forEach(hide);
    if (deathAt) {
      const ds = deathAt.f * track.length;
      if (Math.abs(ds - s) < 70) {
        const half = Math.min(track.sectionAt(ds).sec.half, 6);
        writeYaw(deathVest.matrix, track.lateral(ds, half - 0.35, 0.05 + Math.sin(time * 1.3) * 0.02), track.at(ds).yaw + 0.4, 0.42, 0.12, 0.32);
        if (!saidHull.has('deathvest') && ds - s < 14 && ds > s) { saidHull.add('deathvest'); hud.caption('[a flotation vest, caught against the wall — right where it happened last time]'); events.ledger?.('changes', `${sector.name}: a vest where we went down`); }
      } else hide(deathVest);
    } else hide(deathVest);
    // Impact sparks: where the shot landed, in the profile's colour.
    effects.tick(dt);
    drawFx();
    // Ballast: a heavy, defeatable mass anchored across the room. It holds the raft and the water.
    if (ballast) prompt = updateBallast(dt, eye) || prompt;
    else { hide(ballastParts.body); hide(ballastParts.core); ballastParts.anchors.forEach(hide); ballastParts.knots.forEach(hide); ballastParts.vests.forEach(hide); }
    // Gear: the emergency pressure reservoir, once per ride.
    if (gear('reservoir') && !reservoirUsed && hullFx.lowest < 25) {
      reservoirUsed = true;
      const k = CHAMBERS.reduce((a, b) => (state.chambers[a] <= state.chambers[b] ? a : b));
      state.chambers[k] = Math.min(100, state.chambers[k] + 45);
      hud.toast(`EMERGENCY RESERVOIR · ${CHAMBER_NAME[k]} +45`);
      sound.patch();
    }
    return prompt;
  }

  function updateBallast(dt, eye) {
    const b = ballast;
    if (b.done) return '';
    b.t += dt;
    const c = track.lateral(b.s, b.offset, -0.2);
    const yaw = track.at(b.s).yaw;
    const half = Math.min(track.sectionAt(b.s).sec.half, 8);
    const ends = [track.lateral(b.s - 4, -half, 2.2), track.lateral(b.s + 3, half, 3), track.lateral(b.s + 6, b.offset * 0.5, 0.2)];
    b.anchorPos = ends.map((e) => add(c, scale(sub(e, c), 0.62)));
    writeYaw(ballastParts.body.matrix, c, yaw + b.t * 0.1, 2.4, 1.2 + Math.sin(b.t * 1.3) * 0.1, 2.1);
    b.corePos = add(c, [0, 0.9, 0]);
    ballastParts.core.material.emission = b.exposed ? Math.max(3 + Math.sin(b.t * 6) * 2, ballastParts.core.material.emission * 0.9) : 0.02;
    writeYaw(ballastParts.core.matrix, b.corePos, 0, b.exposed ? 0.8 : 0.5, b.exposed ? 0.8 : 0.5, b.exposed ? 0.8 : 0.5);
    ends.forEach((e, i) => {
      if (b.anchors[i] > 0) { stretch(ballastParts.anchors[i], c, e, 0.22); writeYaw(ballastParts.knots[i].matrix, b.anchorPos[i], b.t, 0.55, 0.45, 0.5); }
      else { hide(ballastParts.anchors[i]); hide(ballastParts.knots[i]); }
    });
    ballastParts.vests.forEach((v, i) => writeYaw(v.matrix, add(c, [Math.cos(i * 1.7 + b.t * 0.2) * 2.2, 0.4 + (i % 2) * 0.3, Math.sin(i * 1.7 + b.t * 0.2) * 2.2]), i + b.t * 0.3, 0.4, 0.15, 0.3));
    // It holds the raft in the room and pulls it toward itself.
    const near = b.s - s;
    if (near < 18) {
      held = Math.max(held, 0.2);
      if (near < 14) s -= (14 - near) * dt * 2;
      velX += Math.sign(b.offset - offset) * 1.6 * dt;
      b.surge -= dt;
      if (b.surge < 1.6 && !b.warn) { b.warn = 1; sound.intake(Math.sign(b.offset - offset) * 0.4); sound.duck(1.6); hud.caption('[the water bulges toward the mass — get out of its lane]'); }
      if (b.surge <= 0) {
        b.surge = 6.5 + random() * 2;
        b.warn = 0;
        // A surge is the disruptive move: it takes that slot while it lands, so nothing else disruptive stacks on it.
        const slot = budget.request('ballast', 'disruptive', 1);
        if (slot) setTimeout(() => budget.release('ballast'), 1500);
        if (slot && Math.abs(offset - b.offset) < 2.2) { damage(8, 'Ballast surged into the raft.', 6, 'bow', 'entity'); jolt(0.9 * settings.camera, Math.sign(b.offset - offset) || 1); }
        else hud.toast('CLEAR OF THE SURGE');
        if (random() < 0.6) spawnBloom(b.s - 4, (random() - 0.5) * 6, 0.8);
      }
    }
    if (b.core <= 0) {
      b.done = true;
      sound.burstBig();
      events.score(1000, 'BALLAST SUNK');
      events.ledger?.('behaviours', 'Ballast: tear the anchoring growths, then the core');
      events.cleared();
      hud.caption('[it lets go of the walls. The water goes slack. The vests come up one by one.]');
      setTimeout(() => hud.say('THE ATTENDANT', 'Your party has qualified for the lower attractions.', 'attendant'), 2500);
      for (const p of [ballastParts.body, ballastParts.core, ...ballastParts.anchors, ...ballastParts.knots, ...ballastParts.vests]) hide(p);
      give('cell');
      ballast = null;
      return '';
    }
    if (b.t > 75) {
      b.done = true;
      hud.caption('[it lets go, all at once, and sinks out of sight. It isn\'t dead. It is somewhere else now.]');
      for (const p of [ballastParts.body, ballastParts.core, ...ballastParts.anchors, ...ballastParts.knots, ...ballastParts.vests]) hide(p);
      ballast = null;
      return '';
    }
    return near < 22 ? (b.exposed ? 'BALLAST IS LOOSE · SHOOT THE CORE' : `BALLAST · tear the anchoring growths loose (${b.anchors.filter((a) => a > 0).length}) · stay out of its lane when the water bulges`) : '';
  }

  /** Scuffs, patches, leak bubbles, the paddle, and the safety line. */
  const CHAMBER_ANGLE = { right: 0, bow: Math.PI / 2, left: Math.PI, stern: -Math.PI / 2 };
  function onLip(base, rgt, fwd, up, chamber, u, r = 1.05, y = 0.24) {
    const a = CHAMBER_ANGLE[chamber] + (u - 0.5) * 1.1;
    return add(add(add(base, scale(rgt, Math.cos(a) * r)), scale(fwd, Math.sin(a) * r)), scale(up, y));
  }
  function placeHull(dt, base, rgt, fwd, up) {
    const marks = state.hullMarks || [];
    raft.marks.forEach((m, i) => {
      const mk = marks[i];
      if (!mk) return hide(m);
      const pos = onLip(base, rgt, fwd, up, mk.chamber, mk.u);
      const a = CHAMBER_ANGLE[mk.chamber] + (mk.u - 0.5) * 1.1;
      const tangent = normalize(add(scale(rgt, -Math.sin(a)), scale(fwd, Math.cos(a))));
      const outward = normalize(cross(up, tangent));
      if (mk.kind === 'patch') {
        m.material.color = mk.bench ? [0.62, 0.62, 0.56] : [0.42, 0.44, 0.4];
        // A patch that is lifting shows its corner.
        const lifting = state.leaks.some((l) => l.cause === 'lifting' && l.chamber === mk.chamber);
        writeBasis(m.matrix, pos, tangent, up, outward, 0.26, 0.05 + (lifting ? 0.04 * (1 + Math.sin(time * 6)) : 0), 0.18);
      } else {
        m.material.color = [0.12, 0.1, 0.08];
        writeBasis(m.matrix, pos, tangent, up, outward, 0.34, 0.03, 0.05);
      }
    });
    // Bubbles at each open leak, rising from the waterline. That's where the hiss is.
    const open = state.leaks.filter((l) => state.chambers[l.chamber] > 1).slice(0, 2);
    raft.bubbles.forEach((b, i) => {
      const l = open[Math.floor(i / 3)];
      if (!l) return hide(b);
      const t = (time * (0.8 + l.rate) + (i % 3) / 3) % 1;
      const p = onLip(base, rgt, fwd, up, l.chamber, l.u, 1.2 + (i % 3) * 0.04, -0.05 + t * 0.35);
      const r = 0.03 + (i % 3) * 0.012;
      writeYaw(b.matrix, p, 0, r, r, r);
    });
    // The paddle: blade dips at the right side, pulls back, lifts. One rhythm.
    if (paddleT > 0.05 && !overboard && !capsize) {
      const ph = strokePhase;
      const inWater = ph < 0.65;
      const fz = inWater ? 0.9 - (ph / 0.65) * 1.5 : -0.6 + ((ph - 0.65) / 0.35) * 1.5;
      const blade = add(add(add(base, scale(rgt, 1.3)), scale(fwd, fz - 0.85)), scale(up, (inWater ? -0.02 : 0.4) - (1 - paddleT) * 0.8 - (bladeHeld > 0 ? 0.25 : 0)));
      const hand = add(add(add(base, scale(rgt, 0.45)), scale(fwd, -0.35)), scale(up, 0.95 - (1 - paddleT) * 0.6));
      stretch(raft.paddleShaft, blade, hand, 0.045);
      const dir = normalize(sub(hand, blade));
      const bx = normalize(cross(dir, fwd));
      writeBasis(raft.paddleBlade.matrix, add(blade, scale(dir, -0.15)), Math.hypot(...bx) > 0.1 ? bx : rgt, dir, fwd, 0.2, 0.45, 0.035);
    } else {
      hide(raft.paddleShaft);
      hide(raft.paddleBlade);
    }
    // The handle, the line: thrown to you, or pulled tight into the water with nobody on it.
    const handlePos = onLip(base, rgt, fwd, up, 'stern', 0.5, 1.1, 0.3);
    if (overboard) {
      writeYaw(raft.handle.matrix, handlePos, track.at(s).yaw, 0.22, 0.22, 0.22);
      const ob = overboard;
      if (ob.onLine) stretch(raft.line, handlePos, track.lateral(s - ob.back, ob.x, 0.3), 0.025);
      else if (ob.line) stretch(raft.line, handlePos, track.lateral(s - ob.line.back, ob.line.x, 0.02), 0.025);
      else hide(raft.line);
    } else if (tautLine > 0) {
      tautLine -= dt;
      hide(raft.handle);
      stretch(raft.line, handlePos, track.lateral(s - 3.4, offset + 0.6, -1.2), 0.025);
    } else {
      hide(raft.handle);
      hide(raft.line);
    }
    if (trailGrab) {
      const g = onLip(base, rgt, fwd, up, 'stern', 0.5, 1.25, -0.05);
      trailGrab.pos = g;
      writeYaw(raft.grip.matrix, g, time * 0.7, 0.55, 0.3 + Math.sin(time * 5) * 0.05, 0.45);
    } else hide(raft.grip);
  }

  /** What the crew says about the hull: practical, and about choices. */
  function hullLines(sec) {
    const once = (k, who, line) => { if (!saidHull.has(k)) { saidHull.add(k); hud.say(who, line, 'crew'); } };
    if (state.leaks.length && !repairing) once('firstleak', 'TUBS', 'We\'re losing air. Hold G — find the hiss, press the patch, pump it up. Somebody cover us.');
    const c = state.chambers;
    if (Math.min(c.left, c.right) < 45 && Math.max(c.left, c.right) > 70) once('stabilise', 'MARS', `${c.left < c.right ? 'Left' : 'Right'}'s soft and it's dragging us into the wall. Everybody shift ${c.left < c.right ? 'right' : 'left'} — hold against the pull.`);
    if (ramp.active && ramp.s - s < 55 && ramp.s > s && hullFx.hopScale < 0.8) once('softbow', 'JUNE', 'Front\'s soft. We won\'t clear that lip like this. Patch it now or we take the low channel.');
    const nd = track.nextRoom(s, 'pool');
    if (nd?.sec.dock && nd.s0 - s < 60 && nd.s0 > s && (state.raft < 65 || state.leaks.length)) once(`dock${nd.sec.id}`, 'DEZ', nd.sec.dock.kind === 'repair' ? 'Maintenance platform. There\'s a compressor up there. We dock, we come back firm.' : 'We should dock early. Get off the water and get this thing pumped up.');
    // The crew patches too: in the quiet, with a kit, a leak that has been hissing for a while gets fixed by
    // whoever is nearest it. They tell you; it costs the kit; it gives basic control, not full pressure.
    crewPatchT -= frameDt;
    const crewAboard = (state.regrouped || state.sectorIndex > 0) && !state.endless ? crewAvailable() : [];
    const oldLeak = state.leaks.find((l) => l.t > 18);
    if (oldLeak && crewAboard.length && state.patchKits > 0 && director.phase === 'relax' && !repairing && !overboard && !crewGrab && crewPatchT <= 0) {
      crewPatchT = 20;
      const who = crewAboard[Math.floor(random() * crewAboard.length)].toUpperCase();
      state.patchKits -= 1;
      state.leaks = state.leaks.filter((l) => l !== oldLeak);
      state.hullMarks.push({ chamber: oldLeak.chamber, kind: 'patch', u: oldLeak.u, cause: oldLeak.cause });
      state.chambers[oldLeak.chamber] = Math.max(state.chambers[oldLeak.chamber], 55);
      sound.patch();
      hud.say(who, `Got the ${CHAMBER_NAME[oldLeak.chamber].toLowerCase()} — patched. It'll hold till a compressor. That was a kit.`, 'crew');
      state.stats.repairs += 1;
    }
    // Banter, only when nothing is happening. It stops the moment someone is grabbed.
    if (director.phase === 'relax' && !overboard && !crewGrab && !climber && !trailGrab && !state.downed && !saidHull.has('banter') && random() < frameDt * 0.01) {
      saidHull.add('banter');
      const lines = BANTER[(sector.index + state.attempt) % BANTER.length].filter(([who]) => who === state.name.toUpperCase() || crewAvailable().includes(who.toLowerCase()));
      lines.forEach(([who, line], i) => setTimeout(() => { if (!overboard && !crewGrab && !climber && !trailGrab && director.phase === 'relax') hud.say(who, line, 'banter'); }, i * 2600));
    }
    // Under the flexible floor, during the quiet.
    if (!underFloorUsed && director.phase === 'relax' && sector.index > 0 && random() < frameDt * 0.004) {
      underFloorUsed = true;
      jolt(0.15);
      sound.knock(1);
      hud.caption('[something moves under the floor of the raft — right under your knees — and is gone]');
    }
  }

  // ---------- Geometry placement ----------
  const hash = (n) => {
    const x = Math.sin(n * 127.1 + sector.index * 311.7) * 43758.5453;
    return x - Math.floor(x);
  };

  function segBasis(at) {
    const a = track.at(at);
    const cp = Math.cos(a.pitch);
    const z = [Math.sin(a.yaw) * cp, Math.sin(a.pitch), Math.cos(a.yaw) * cp];
    const xL = [Math.cos(a.yaw), 0, -Math.sin(a.yaw)];
    const y = normalize(cross(z, xL));
    return { a, z, xL, y, right: [-xL[0], 0, -xL[2]] };
  }

  const TWIN_KEYS = ['glass', 'farWater', 'farWall', 'post'];
  const HALL_KEYS = ['deckL', 'deckR', 'chairL', 'chairR', 'backL', 'backR', 'upperWin', 'slide', 'bigWin', 'farRaft', 'marker', 'rules'];
  const SEG_KEYS = ['bore', 'bandL', 'bandR', 'left', 'right', 'ceiling', 'floor', 'water', 'caustA', 'caustB', 'belt', 'lamp', 'rib', 'winL', 'winR', 'figure', 'debris', 'pilL', 'pilR', ...HALL_KEYS, ...TWIN_KEYS];
  function placeSegments() {
    for (const seg of segments) {
      while (seg.s + SEG < s - SEG) seg.s += SEGMENTS * SEG;
      const mid = seg.s + SEG / 2;
      const r = track.roomAt(mid, 1);
      seg.lampPos = null;
      seg.flickerDark = false;
      if (mid > track.length + 2 || (r && r.sec.type !== 'drop')) {
        for (const k of SEG_KEYS) hide(seg[k]);
        seg.stairs.forEach(hide);
        continue;
      }
      const sec = track.sectionAt(mid).sec;
      const B = segBasis(mid);
      const put = (part, right, up, sx, sy, sz) => writeBasis(part.matrix, add(add(B.a.p, scale(B.right, right)), scale(B.y, up)), B.xL, B.y, B.z, sx, sy, sz);
      const open = sec.sky || sec.open;
      const half = sec.half, H = open ? 1.1 : sec.height;
      const n = Math.floor(seg.s / SEG);
      const L = SEG + 0.9;
      // A round section is one tiled bore: the circle meets the water at both edges and the crown at the section's height.
      const bore = sec.round && !open && !sec.parallel ? boreCircle(half, H) : null;
      if (bore) {
        put(seg.bore, 0, bore.c, bore.r, bore.r, L);
        hide(seg.left); hide(seg.right); hide(seg.glass); hide(seg.farWater); hide(seg.farWall);
      } else hide(seg.bore);
      if (bore) { /* walls are the bore */ } else if (sec.parallel) {
        put(seg.left, -(half + 0.3), H / 2 - 0.6, 0.6, H + 1.2, L);
        // A glass partition (with gaps to shoot through) and the crew's channel beyond it.
        hide(seg.right);
        if (n % 3 !== 0) put(seg.glass, half + 0.1, H / 2 - 0.6, 0.12, H + 1.2, L); else hide(seg.glass);
        put(seg.farWater, half + 4.4, -0.01, 8, 0.02, L);
        put(seg.farWall, half + 8.7, H / 2 - 0.6, 0.6, H + 1.2, L);
      } else {
        put(seg.left, -(half + 0.3), H / 2 - 0.6, 0.6, H + 1.2, L);
        put(seg.right, half + 0.3, H / 2 - 0.6, 0.6, H + 1.2, L);
        hide(seg.glass); hide(seg.farWater); hide(seg.farWall);
      }
      if (!open && !sec.hall && !bore) {
        const wrong = hash(n + 0.5) > 0.94 ? 0.7 : 0; // a band continuing at the wrong height
        put(seg.bandL, -(half + 0.005), 0.95 + wrong, 0.02, 0.16, L);
        if (sec.parallel) hide(seg.bandR); else put(seg.bandR, half + 0.005, 0.95, 0.02, 0.16, L);
      } else { hide(seg.bandL); hide(seg.bandR); }
      // Pilasters from the channel floor to the ceiling, standing in the water against the tile.
      const pil = bore ? [] : planPilasters({ n, half, height: H, sec });
      const floorY = sec.shallow ? -0.45 : -0.6;
      for (const [part, side] of [[seg.pilL, -1], [seg.pilR, 1]]) {
        const k = pil.find((q) => Math.sign(q.v) === side);
        if (k) put(part, k.v, (floorY + H) / 2, k.r, H - floorY, k.r); else hide(part);
      }
      if (sec.aqueduct && n % 2 === 0) put(seg.post, -(half + 0.3), -6, 0.3, 12, 0.3); else hide(seg.post);
      if (open || bore) hide(seg.ceiling);
      else put(seg.ceiling, 0, H + 0.3, half * 2 + 1.8, 0.6, L);
      put(seg.floor, 0, sec.shallow ? -0.75 : -0.9, half * 2 + 1.2, 0.6, L);
      if (sec.belt) {
        hide(seg.water); hide(seg.caustA); hide(seg.caustB); seg.floor.material.emission = 0.02; // no water, no net
        put(seg.belt, 0, -0.06, half * 2 - 0.3, 0.1, L);
      } else {
        hide(seg.belt);
        put(seg.water, 0, sec.shallow ? -0.32 : -0.01, half * 2 + 0.2, 0.02, L);
        // Caustics on the channel floor: two sheets of the caustic web drifting against each other (waterfx.js), under
        // lit water only. A flat quad: across the channel, along it, facing up.
        const caustLit = !(sec.sky || sec.lamps === 'none' || sec.lamps === 'dark') && !lightsOut(seg.s);
        seg.floor.material.emission = caustLit ? CAUSTIC_GLOW : 0.02;
        if (sec.sky || sec.lamps === 'none' || sec.lamps === 'dark') { hide(seg.caustA); hide(seg.caustB); }
        else {
          const [da, db] = causticDrift(time), fy = (sec.shallow ? -0.45 : -0.6) + 0.012;
          const sheet = (part, d, up, k) => writeBasis(part.matrix, add(add(add(B.a.p, scale(B.xL, d[0])), scale(B.z, d[1])), scale(B.y, up)), B.xL, B.z, B.y, (half * 2 + 0.2) * k, L * k, 1);
          sheet(seg.caustA, da, fy, 1);
          sheet(seg.caustB, db, fy + 0.006, 0.86);
        }
      }
      const lampOn = sec.sky ? false : sec.lamps === 'posts' ? n % 2 === 0 : sec.lamps === 'none' ? false : sec.lamps === 'bright' ? true : sec.lamps === 'normal' || sec.lamps === 'flicker' ? n % 2 === 0 : sec.lamps === 'sparse' ? n % 3 === 0 : !!sec.lit && n % 2 === 0;
      if (lampOn && sec.lamps === 'posts') {
        put(seg.lamp, -(half + 0.3), 1.6, 0.25, 0.25, 0.25);
        seg.lamp.material.emission = lightsOut(seg.s) ? 0.02 : 9;
        seg.flickerDark = lightsOut(seg.s);
        seg.lampPos = add(add(B.a.p, scale(B.right, -(half + 0.3))), scale(B.y, 1.6));
      } else if (lampOn) {
        // In a bore the tube hangs a little below the crown so its ends stay out of the curve.
        put(seg.lamp, 0, bore ? H - 0.2 : H - 0.02, bore ? 1.1 : 1.5, 0.06, 0.5);
        const f = hash(n);
        // Failing tubes stutter in stretches (render/noise.js): a flicker section's are badly gone, a few others start to go.
        const flick = sec.lamps === 'flicker' ? tubeFlicker(time, f * 100 + n, 0.85) : f > 0.85 ? tubeFlicker(time, f * 100 + n, 0.35) : 1;
        const out = lightsOut(seg.s);
        seg.lamp.material.emission = 9 * flick * (out ? 0.002 : 1);
        seg.flickerDark = flick < 0.5 || out;
        seg.lampPos = add(B.a.p, scale(B.y, H - 0.4));
      } else {
        hide(seg.lamp);
        seg.flickerDark = !sec.sky;
      }
      if (sec.ribs && bore) writeBasis(seg.rib.matrix, add(B.a.p, scale(B.y, bore.c)), B.xL, B.y, B.z, bore.r - 0.04, bore.r - 0.04, 1);
      else if (sec.ribs) writeBasis(seg.rib.matrix, add(B.a.p, scale(B.y, H / 2 - 0.4)), B.xL, B.y, B.z, half + 0.15, H / 2 + 0.55, 1);
      else hide(seg.rib);
      if (sec.lockers) {
        // Locker banks that go on further than the building should allow.
        for (const [part, side] of [[seg.winL, -1], [seg.winR, 1]]) {
          part.material.color = [0.16, 0.26, 0.36];
          part.material.emissiveColor = [0.3, 0.45, 0.6];
          part.material.emission = 0.08;
          put(part, side * (half - 0.25), 1.2, 0.5, 2.4, SEG - 0.1);
        }
        hide(seg.figure);
      } else if (sec.windows && n % 2 === 0) {
        for (const part of [seg.winL, seg.winR]) { part.material.color = [0.5, 0.42, 0.25]; part.material.emissiveColor = [0.5, 0.42, 0.25]; part.material.emission = 1.4; }
        put(seg.winL, -(half - 0.02), 1.9, 0.05, 1.5, 2.4);
        put(seg.winR, half - 0.02, 1.9, 0.05, 1.5, 2.4);
        // Someone is standing in most of them.
        if (hash(n + 0.5) < 0.7) put(seg.figure, (hash(n + 0.2) < 0.5 ? -1 : 1) * (half - 0.07), 1.75, 0.04, 1.15, 0.38);
        else hide(seg.figure);
      } else {
        hide(seg.winL); hide(seg.winR); hide(seg.figure);
      }
      if (sec.debris && hash(n + 0.7) < 0.5) put(seg.debris, (hash(n + 0.9) - 0.5) * half * 1.4, -0.2, 0.8 + hash(n) * 0.8, 0.5, 1.2);
      else hide(seg.debris);
      if (sec.hall) placeHall(seg, sec, B, put, n, half, H);
      else { for (const k of HALL_KEYS) hide(seg[k]); seg.stairs.forEach(hide); }
    }
    // The spillway drop ends in nothing.
    const last = track.ranges[track.ranges.length - 1];
    if (last.sec.type === 'drop' && s > last.s0 - 80) {
      const B = segBasis(track.length - 1);
      writeBasis(voidWall.matrix, add(B.a.p, scale(B.y, 1.5)), B.xL, B.y, B.z, last.sec.half * 2 + 1, 5, 0.3);
    } else hide(voidWall);
  }

  /** A vast, clean, empty pool hall: decks, rows of plastic chairs, depth markings, rules, high windows. */
  function placeHall(seg, sec, B, put, n, half, H) {
    const at = (along, right, up) => add(add(add(B.a.p, scale(B.z, along)), scale(B.right, right)), scale(B.y, up));
    put(seg.deckL, -(half - 1.5), 0.2, 3, 0.5, SEG + 0.9);
    put(seg.deckR, half - 1.5, 0.2, 3, 0.5, SEG + 0.9);
    // One chair per side per segment, facing the water. Nobody in any of them.
    put(seg.chairL, -(half - 1.6), 0.7, 0.55, 0.12, 0.55);
    put(seg.backL, -(half - 1.3), 1.0, 0.08, 0.55, 0.55);
    put(seg.chairR, half - 1.6, 0.7, 0.55, 0.12, 0.55);
    put(seg.backR, half - 1.3, 1.0, 0.08, 0.55, 0.55);
    // Depth marking on the deck edge, readable from the water.
    writeBasis(seg.marker.matrix, at(0, -(half - 3.02), 0.25), scale(B.z, -1), B.y, B.right, 0.7, 0.32, 1);
    if (n % 4 === 1) writeBasis(seg.rules.matrix, at(0, half - 0.04, 3.2), B.z, B.y, scale(B.right, -1), 2.6, 1.1, 1);
    else hide(seg.rules);
    // High observation windows. In a stairway hall, some show stairs at an impossible height.
    if (n % 3 === 0) {
      put(seg.upperWin, half - 0.02, H - 3.2, 0.05, 2.2, 3.4);
      if (sec.stairway) seg.stairs.forEach((st, k) => writeBasis(st.matrix, at((k - 1.5) * 0.75, half - 0.06, H - 4 + k * 0.45), B.xL, B.y, B.z, 0.03, 0.16, 0.7));
      else seg.stairs.forEach(hide);
    } else { hide(seg.upperWin); seg.stairs.forEach(hide); }
    // A slide that disappears into the wall with no room behind it.
    if (n % 4 === 2) writeBasis(seg.slide.matrix, at(0, half + 2.2, H - 2.5), B.z, B.xL, B.y, 3.2, 3.2, 3.2);
    else hide(seg.slide);
    // Through a big window: another pool, enormous, with another raft crossing it.
    if (n % 7 === 3) {
      put(seg.bigWin, -(half - 0.02), 4, 0.05, 4.5, SEG - 0.4);
      const slideX = Math.sin(time * 0.15 + n) * (SEG / 2 - 0.8);
      writeBasis(seg.farRaft.matrix, at(slideX, -(half - 0.05), 2.6), B.xL, B.y, B.z, 0.02, 0.18, 0.7);
    } else { hide(seg.bigWin); hide(seg.farRaft); }
  }

  const roomParts = () => [...room.columns, room.arch, room.overpass, room.floor, room.water, room.ceiling, room.wallL, room.wallR, room.back1, room.back2, room.front1, room.front2, room.front3, ...room.lamps, ...room.gates, ...room.arrows.flatMap((a) => [a.shaft, a.headA, a.headB]), ...room.stub.flatMap((x) => [x.left, x.right, x.ceiling, x.water]), room.platform, room.tether, room.beacon, room.lampPost, room.figure, room.door, room.doorFrame];
  function placeRoom(r) {
    for (const set of roomSigns.values()) {
      for (const ex of set.exits || []) hide(ex);
      if (set.info) hide(set.info);
      if (set.count) hide(set.count);
    }
    if (!r || r.sec.type === 'drop' || s < r.s0 - 140) {
      for (const p of roomParts()) hide(p);
      return;
    }
    const p = r.sec;
    const F = roomFrame(r);
    const L = p.length, Hf = p.half, Ht = p.sky ? 1.8 : p.height;
    const put = (part, u, v, h, sx, sy, sz) => writeYaw(part.matrix, F.at(u, v, h), r.yaw, sx, sy, sz);
    put(room.floor, L / 2, 0, -0.9, Hf * 2 + 1.2, 0.6, L + 6);
    put(room.water, L / 2, 0, -0.01, Hf * 2, 0.02, L + 6);
    if (p.sky) hide(room.ceiling);
    else put(room.ceiling, L / 2, 0, Ht + 0.3, Hf * 2 + 1.8, 0.6, L + 6);
    put(room.wallL, L / 2, -(Hf + 0.3), Ht / 2 - 0.6, 0.6, Ht + 1.2, L + 6);
    put(room.wallR, L / 2, Hf + 0.3, Ht / 2 - 0.6, 0.6, Ht + 1.2, L + 6);
    const inHalf = track.sectionAt(r.s0 - 1).sec.half;
    const backW = Math.max(0.1, Hf - inHalf - 0.6);
    put(room.back1, -0.3, -(inHalf + 0.6 + backW / 2), Ht / 2 - 0.6, backW, Ht + 1.2, 0.6);
    put(room.back2, -0.3, inHalf + 0.6 + backW / 2, Ht / 2 - 0.6, backW, Ht + 1.2, 0.6);
    room.lamps.forEach((lamp, i) => (p.sky ? hide(lamp) : put(lamp, L * (0.2 + i * 0.2), (i % 2 ? 1 : -1) * Hf * 0.4, Ht - 0.02, 1.6, 0.06, 0.6)));
    // Columns stand in the water against the walls; they are scenery, clear of the line the raft can take.
    const colonnade = planColonnade({ length: L, half: Hf, sky: !!p.sky });
    room.columns.forEach((c, i) => { const k = colonnade[i]; if (k) put(c, k.u, k.v, Ht / 2 - 0.3, k.r, Ht + 0.6, k.r); else hide(c); });
    const aR = p.sky ? 0 : archRadius(inHalf, Ht);
    if (aR) writeBasis(room.arch.matrix, F.at(0.05, 0, 0), F.right, UP, F.dir, aR, aR, 1.6); else hide(room.arch);
    const over = planOverpass({ length: L, half: Hf, height: Ht, sky: !!p.sky });
    let overColour = null;
    if (over) {
      overColour = SLIDE_COLOURS[(sector.index + p.id) % SLIDE_COLOURS.length];
      // Glossy plastic catching what light there is: a little of its own colour, so it reads against a dark ceiling.
      room.overpass.material.color = room.overpass.material.emissiveColor = linear(SLIDE_TINT[overColour]);
      room.overpass.material.emission = lightsOut(r.s0) ? 0.02 : 0.35;
      writeSegment(room.overpass.matrix, F.at(...over.a), F.at(...over.b), over.r);
    } else hide(room.overpass);
    lastScenery = { columns: colonnade.length, arch: aR, overpass: overColour };
    const signs = roomSigns.get(p.id) || {};
    const toRaft = scale(F.dir, -1);
    if (p.type === 'pool') {
      const chosen = track.choices[p.id] ?? p.defaultExit ?? 0;
      const exitHalf = p.exits.map((ex) => Math.min(ex.sections[0]?.half ?? 2.6, 2.6));
      const hl = exitHalf[p.exits.findIndex((ex) => ex.side < 0)], hr = exitHalf[p.exits.findIndex((ex) => ex.side > 0)];
      const outerL = Hf - EXIT_OFFSET - hl - 0.6, outerR = Hf - EXIT_OFFSET - hr - 0.6;
      const midL = -EXIT_OFFSET + hl + 0.6, midR = EXIT_OFFSET - hr - 0.6;
      if (outerL > 0.05) put(room.front1, L + 0.3, -(Hf - outerL / 2), Ht / 2 - 0.6, outerL, Ht + 1.2, 0.6); else hide(room.front1);
      if (midR - midL > 0.05) put(room.front2, L + 0.3, (midL + midR) / 2, Ht / 2 - 0.6, midR - midL, Ht + 1.2, 0.6); else hide(room.front2);
      if (outerR > 0.05) put(room.front3, L + 0.3, Hf - outerR / 2, Ht / 2 - 0.6, outerR, Ht + 1.2, 0.6); else hide(room.front3);
      p.exits.forEach((ex, i) => {
        ex.gate = damp(ex.gate ?? 0, i === chosen ? 1 : 0, 2.5, frameDt);
        put(room.gates[i], L + 0.1, ex.side * EXIT_OFFSET, Ht / 2 + ex.gate * (Ht - 0.4), exitHalf[i] * 2 + 0.4, Ht, 0.25);
        const a = room.arrows[i];
        const center = F.at(L - 0.4, ex.side * EXIT_OFFSET, Ht - 1.4);
        const locked = ex.locked && !powered();
        const col = locked ? [1, 0.15, 0.08] : i === chosen ? [0.4, 1, 0.5] : [1, 0.7, 0.2];
        for (const part of [a.shaft, a.headA, a.headB]) {
          part.material.color = col;
          part.material.emissiveColor = col;
          part.material.emission = 2.5 + Math.sin(time * 4) * 0.6;
        }
        const side = F.right;
        writeBasis(a.shaft.matrix, add(center, [0, 0.25, 0]), side, UP, toRaft, 0.14, 0.7, 0.08);
        const diagA = normalize(add(side, UP)), diagB = normalize(sub(UP, side));
        writeBasis(a.headA.matrix, add(center, add(scale(side, 0.14), [0, -0.18, 0])), cross(diagA, toRaft), diagA, toRaft, 0.12, 0.5, 0.08);
        writeBasis(a.headB.matrix, add(center, add(scale(side, -0.14), [0, -0.18, 0])), cross(diagB, toRaft), diagB, toRaft, 0.12, 0.5, 0.08);
        if (signs.exits?.[i]) facing(signs.exits[i], F.at(L - 0.05, ex.side * EXIT_OFFSET, Ht - 2.7), toRaft, 3.2, 1);
      });
      const other = p.exits.find((_, i) => i !== chosen);
      room.stub.forEach((st, k) => {
        if (!other) { hide(st.left); hide(st.right); hide(st.ceiling); hide(st.water); return; }
        const u = L + 3 + k * 6, v = other.side * EXIT_OFFSET, h2 = 2.6;
        put(st.left, u, v - h2 - 0.3, Ht / 2 - 0.6, 0.6, Ht + 1.2, 6.4);
        put(st.right, u, v + h2 + 0.3, Ht / 2 - 0.6, 0.6, Ht + 1.2, 6.4);
        if (p.sky) hide(st.ceiling); else put(st.ceiling, u, v, Ht + 0.3, h2 * 2 + 1.2, 0.6, 6.4);
        put(st.water, u, v, -0.01, h2 * 2, 0.02, 6.4);
      });
      hide(room.door); hide(room.doorFrame);
      if (p.dock) {
        put(room.platform, L * 0.45, -(Hf - 1.3), 0.25, 2.4, 0.5, 12);
        writeYaw(room.tether.matrix, F.at(L * 0.42, -(Hf - 2.3), 0.9), r.yaw, 0.08, 1.2, 0.08);
        put(room.beacon, L * 0.7, -(Hf - 0.6), Ht - 1.2, 0.35, 0.35, 0.35);
        room.beacon.material.emission = 4 + Math.sin(time * 5) * 3;
        put(room.lampPost, L * 0.3, -(Hf - 0.6), 3.2, 0.25, 0.25, 0.25);
        if (p.dock.figure) put(room.figure, L * 0.55, -(Hf - 1.0), 1.3, 0.18, 1.1, 0.14); else hide(room.figure);
        if (signs.info) facing(signs.info, F.at(L * 0.45, -(Hf - 0.02), 3.3), F.right, 4, 1.5);
      } else for (const x of [room.platform, room.tether, room.beacon, room.lampPost, room.figure]) hide(x);
    } else {
      // Arrival bay: a pressure door, a beacon, a terminal. The real thing.
      put(room.front1, L + 0.3, -(Hf / 2 + 0.8), Ht / 2 - 0.6, Hf - 1.6, Ht + 1.2, 0.6);
      put(room.front3, L + 0.3, Hf / 2 + 0.8, Ht / 2 - 0.6, Hf - 1.6, Ht + 1.2, 0.6);
      put(room.front2, L + 0.3, 0, Ht - 0.6, 3.2, 2.4, 0.6);
      put(room.door, L + 0.1, 0, 1.4, 2.8, 3.2, 0.35);
      put(room.doorFrame, L + 0.2, 0, 1.5, 3.3, 3.6, 0.3);
      put(room.beacon, L - 0.2, 0, 3.6, 0.35, 0.35, 0.35);
      room.beacon.material.emission = 5 + Math.sin(time * 3) * 2;
      put(room.platform, L - 2.5, 0, 0.2, 4, 0.4, 4);
      if (signs.info) facing(signs.info, F.at(L - 0.1, -(Hf / 2 + 0.8), 2.6), toRaft, 3.4, 1.3);
      if (signs.count) facing(signs.count, F.at(L - 0.1, Hf / 2 + 0.8, 2.6), toRaft, 2.6, 1.1);
      for (const x of [...room.gates, ...room.arrows.flatMap((a) => [a.shaft, a.headA, a.headB]), ...room.stub.flatMap((x) => [x.left, x.right, x.ceiling, x.water]), room.tether, room.lampPost, room.figure]) hide(x);
    }
  }

  function gatherLights(eye) {
    const lights = [];
    for (const seg of segments) if (seg.lampPos) {
      const tall = seg.lampPos[1] - track.at(seg.s).p[1] > 7;
      const sec2 = track.sectionAt(seg.s).sec;
      // Each kind of section has its light (render/lightstyle.js): tubes cold and close, pools and halls bright and far,
      // calm stretches warm and soft where stopping is tempting, the reservoir cold.
      const L = raftLight(sec2, lampColor, { intensity: tall ? 18 : 9.5, range: tall ? 22 : 10.5 });
      lights.push({ position: seg.lampPos, color: L.color, intensity: L.intensity * (seg.lamp.material.emission / 9) * lampSag * (inDarkStretch(darkRange, s) ? DARK_STRETCH : 1), radius: 0.4, range: L.range, d: distance(seg.lampPos, eye), zone: raftZone(sec2) });
    }
    const r = track.nextRoom(s - 2);
    if (r && r.sec.type !== 'drop' && !r.sec.sky && s > r.s0 - 60) {
      const F = roomFrame(r);
      for (let i = 0; i < 2; i++) {
        const pos = F.at(r.sec.length * (0.3 + i * 0.4), 0, r.sec.height - 0.6);
        lights.push({ position: pos, color: lampColor, intensity: 12, radius: 0.5, range: 26, d: distance(pos, eye) });
      }
    }
    if (lifeguard.active && lifeguard.lampOn) {
      const pos = track.lateral(lifeguard.s, lifeguard.side * 2, 5);
      lights.push({ position: pos, color: [1, 0.25, 0.12], intensity: 8, radius: 0.3, range: 18, d: distance(pos, eye) - 50 });
    }
    lights.sort((a, b) => a.d - b.d);
    const out = mergeLights(lights.slice(0, quality.lights).map(({ d, zone, ...l }) => l), flashes.lights(), 16);
    if (state.upgrades.includes('headlamp')) out.push({ position: track.lateral(s + 3, offset, 1.2), color: [1, 0.95, 0.85], intensity: 6, radius: 0.3, range: 22 });
    return out;
  }

  // ---------- Entities per frame ----------
  /** Where a rope target sits along its line, 0 (left anchor) to 1 (right anchor). */
  function ropeU(r, f) { return clamp(((f.lat ?? 0) + (r.simHalf || 3)) / (2 * (r.simHalf || 3)), 0, 1); }

  /**
   * A Bloom's sound as heard on the raft (audio/doppler.js): you ride toward it at the raft's speed and it comes at
   * you, so it is pitched up a few per cent.
   */
  let lastDt = 1 / 60;
  const bloomDoppler = (b) => dopplerRatio(b.pos, velocity(b.prevPos, b.pos, lastDt), fx.eye, scale(fx.fwd, speed), 343);
  function updateEntities(dt, eye, fwd, aimDir) {
    // The raft's gauge trembles while something grips it; a crewmate in trouble gets a marker at that edge.
    hud.carry('');
    state.hullStrain = !!(climber || crewGrab || (restrained && !restrained.freed) || ballast);
    if (crewGrab) hud.help(crewGrab.side || 1, crewGrab.who);
    else hud.help(0);
    // The building, recorded: now and then something large moves far off; at high Drift, whispers.
    ambientT = (ambientT ?? 20) - dt;
    if (ambientT <= 0) {
      ambientT = 25 + random() * 30;
      const pan = random() * 1.6 - 0.8;
      if (state.drift > 65) sound.whispers?.(pan);
      else if (director.phase === 'relax') sound.farCreature?.(pan);
    }
    const behind = (p) => {
      const d = sub(p, eye);
      return d[0] * fwd[0] + d[2] * fwd[2] < -3;
    };
    const closeRate = state.visible ? 1.35 : 1;
    lastDt = dt;
    for (const b of blooms) {
      const was = b.seenPos; b.prevPos = was; b.seenPos = [...b.pos]; // for the Doppler of its sounds
      if (!b.active) { hide(b.core); hide(b.spikes); hide(b.heart); b.lobes.forEach(hide); b.threads.forEach(hide); continue; }
      if (b.dying) {
        b.dying += dt;
        const k = 1 + b.dying * 6;
        writeYaw(b.core.matrix, b.pos, 0, 0.45 * k, 0.25 * k, 0.45 * k); // collapsing into folds
        writeYaw(b.heart.matrix, b.pos, 0, 0.2 * k, 0.2 * k, 0.2 * k);
        b.heart.material.emission = Math.max(0.02, 6 - b.dying * 30);
        hide(b.spikes);
        b.lobes.forEach((l, j) => writeYaw(l.matrix, add(b.pos, [Math.cos(b.seed + j * 2.1) * 0.3 * k, -0.1 * k, Math.sin(b.seed + j * 2.1) * 0.3 * k]), b.seed + j, 0.3 * k, 0.12 * k, 0.3 * k));
        b.threads.forEach(hide);
        if (b.dying > 0.18) b.active = false;
        continue;
      }
      const toCam = sub(eye, b.pos);
      const d = Math.hypot(...toCam);
      b.stagger = Math.max(0, b.stagger - dt);
      b.flash = Math.max(0, b.flash - dt);
      // Rear swarms chase the raft, so they have to be faster than it.
      let closing = d < 22 ? (2.2 + sector.index * 0.3) * closeRate : 0;
      // A full performance: rest far off, notice (a turn and an intake), approach, swell, then commit with a lunge.
      if (d < 22 && !b.noticed && !b.rear) { b.noticed = true; sound.doppler(bloomDoppler(b), () => sound.breath(soundDir(fx.eye, fx.fwd, b.pos).pan * 0.6)); }
      if (d < 2.6 && !b.goal && !b.spitter) { closing *= 2.2; if (!b.lunged) { b.lunged = true; b.flash = 0.15; } }
      if (b.flinch > 0) { b.flinch -= dt; closing = -2.2; }
      if (b.rear) closing = speed + 2.4;
      // Spitters hold their distance and throw.
      if (b.spitter && !b.goal) {
        if (d < 16) closing = -speed * 0.0 + (d < 13 ? -1.5 : 0);
        b.spit -= dt;
        if (b.spit < 0.7 && b.spit + dt >= 0.7) {
          const spitters = blooms.filter((x) => x.active && !x.dying && x.spitter).length;
          if (budget.request(b, 'ranged', spitters)) { sound.tick?.(8); b.flash = 0.7; } else b.spit = 1 + random() * 0.6; // no slot: hold the shot
        }
        if (b.spit <= 0 && d < 30) {
          b.spit = 3.2 + random() * 1.5;
          const sh = shots.find((x) => !x.active);
          if (sh) Object.assign(sh, { active: true, pos: [...b.pos], from: b, reflect: false, t: 0 });
          budget.release(b);
        }
      }
      // Some Blooms go for someone else: a stranded Drainer, or the crew's raft.
      if (b.goal) {
        const g = sub(b.goal(), b.pos);
        const gd = Math.hypot(...g);
        if (gd < 1) { b.active = false; b.onGoal?.(); continue; }
        b.pos = add(b.pos, scale(normalize(g), (3.5 + (crewRaft.active ? speed : 0)) * dt));
        closing = 0;
      }
      if (b.stagger > 0) closing = 0;
      if (b.retreat) {
        b.pos = add(b.pos, [0, -dt * 1.5, 0]);
        if (b.pos[1] < track.at(s).p[1] - 1) b.active = false;
      } else b.pos = add(b.pos, add(scale(normalize(toCam), closing * dt), scale(b.drift, dt)));
      b.phase += dt * 3;
      // Wind-up: a Bloom about to burst swells and brightens. Readable, so you can answer it.
      const windup = !b.goal && !b.spitter ? clamp((4.5 - d) / 3.4, 0, 1) : 0;
      if (windup > 0 && !b.warned) {
        b.warned = true;
        b.heavy = learning.takeException(); // the one that breaks the learned answer
        const pan = soundDir(fx.eye, fx.fwd, b.pos).pan;
        sound.doppler(bloomDoppler(b), () => sound.breath(pan));
        if (b.heavy) setTimeout(() => sound.breath(pan), 300); // it breathes in twice
      }
      const pulse = (0.45 + Math.sin(b.phase * (1 + windup * 3)) * 0.05) * (1 + windup * 0.45);
      const squash = (b.stagger > 0 ? 0.75 : 1) * (d > 22 ? 1 + Math.sin(b.phase * 0.5) * 0.04 : 1); // resting: slow breathing
      writeYaw(b.core.matrix, [b.pos[0], b.pos[1] + Math.sin(b.phase * 0.7) * 0.15, b.pos[2]], b.phase * 0.4, pulse / squash, pulse * 0.92 * squash, pulse);
      hide(b.spikes);
      // Folds swell with the body and shift on their own slow beats; threads trail back into the water.
      const centre = [b.pos[0], b.pos[1] + Math.sin(b.phase * 0.7) * 0.15, b.pos[2]];
      b.lobes.forEach((l, j) => {
        const a = b.seed + j * 2.1 + Math.sin(b.phase * 0.3 + j) * 0.25;
        const r = pulse * (0.62 + 0.12 * Math.sin(b.phase * 0.9 + j * 1.7));
        const at = add(centre, [Math.cos(a) * r, (j - 1) * 0.16 * pulse + Math.sin(b.phase * 0.6 + j) * 0.05, Math.sin(a) * r]);
        const sz = pulse * (0.55 + 0.1 * j) * (1 + windup * 0.2);
        writeYaw(l.matrix, at, a * 1.3 + b.phase * 0.1, sz, sz * 0.72, sz * 0.85);
      });
      b.threads.forEach((th, j) => {
        const from = add(centre, [Math.cos(b.seed + j * 3) * pulse * 0.4, -pulse * 0.6, Math.sin(b.seed + j * 3) * pulse * 0.4]);
        // Short strands that hang and trail away from the raft, swinging with the body.
        const tail = add(sub(from, scale(normalize(toCam), 0.25 + j * 0.15)), [Math.sin(b.phase * 0.8 + j * 2) * 0.12, -(0.45 + j * 0.2), Math.cos(b.phase * 0.7 + j) * 0.1]);
        writeSegment(th.matrix, from, tail, 0.018 * (1 + windup));
      });
      writeYaw(b.heart.matrix, [b.pos[0], b.pos[1] + Math.sin(b.phase * 0.7) * 0.15, b.pos[2]], 0, pulse * 0.42, pulse * 0.42, pulse * 0.42);
      b.heart.material.emission = b.flash > 0 ? 9 : (1.4 + Math.sin(b.phase * 2) * 0.6) * (1 + windup * 2.5);
      if (d < 1.1 && !b.goal) {
        b.active = false;
        sound.burst();
        const front = !b.rear;
        damage(braced && front ? (state.fit === 'protection' ? 2 : 4) : b.rear ? 7 : 10, b.rear ? 'A Bloom caught the raft from behind.' : 'A Bloom burst against you.', braced && front ? 0 : 3, b.rear ? 'stern' : pick(['bow', 'left', 'right']), 'entity');
      } else if (behind(b.pos) && !b.rear) b.active = false;
      else if (b.rear && d > 45) b.active = false;
    }
    for (const g of signals) {
      if (!g.active) { hide(g.ring); hide(g.plate); continue; }
      if (g.used) {
        g.used += dt;
        g.ring.material.emission = Math.max(0.02, 8 - g.used * 20);
        if (g.used > 0.4) g.active = false;
      } else g.ring.material.emission = 1.4 + Math.sin(time * 4) * 0.5;
      // A lit ring on a wall-mounted plate: a fixture you can shoot, not a hoop floating in the air.
      writeYaw(g.ring.matrix, g.pos, g.yaw, 0.34, 0.34, 0.34);
      writeYaw(g.plate.matrix, g.pos, g.yaw, 0.9, 0.9, 0.04);
      if (behind(g.pos)) g.active = false;
    }
    for (const r of ropes) {
      if (!r.active) { r.body.hideAll(); continue; }
      const rh = track.sectionAt(r.s).sec.half;
      // The line is a Verlet rope on the water (feel/rope.js): each target rides the rope's height where it sits.
      if (!r.sim || r.simHalf !== rh) { r.sim = settle(createRope({ length: rh * 2 })); r.simHalf = rh; r.simRest = r.sim.heightAt(0.5); }
      r.sim.step(dt);
      r.body.place(track.lateral(r.s, -rh, 1.25), track.lateral(r.s, rh, 1.25), r.floats.map((f) => f.pos), r.floats.map((f) => f.alive), (j) => Math.sin(time * 3 + j) * 0.05 + r.sim.heightAt(ropeU(r, r.floats[j])) - r.simRest);
      if (r.s < s + 0.5) {
        r.active = false;
        if (jumpY > 0.35) {
          hud.toast('HOPPED THE ROPE');
          sound.accent?.('gate');
        } else {
          sound.splash();
          damage(18, 'The Lane Rope dragged you through the water.', 12, random() < 0.5 ? 'left' : 'right', 'rope');
          state.drift = Math.min(100, state.drift + 12);
        }
      }
    }
    for (const u of patches) {
      if (!u.active) { hide(u.patch); hide(u.eye); continue; }
      const c = track.lateral(u.s, u.offset, 0.012);
      const br = 1.5 + Math.sin(time * 0.8) * 0.1;
      writeYaw(u.patch.matrix, c, 0, br, 0.01, br);
      const near = u.s - s;
      u.eye.material.emission = near < 18 ? 3 + Math.sin(time * 10) * 2 : 0.02;
      writeYaw(u.eye.matrix, add(c, [0, 0.01, 0]), 0, 0.12, 0.03, 0.12);
      if (near < 14 && !u.warned) { u.warned = true; hud.say('JUNE', 'Still water. Shoot the still water!', 'crew'); }
      if (near < 0.5 && !u.grabbed && jumpY > 0.3) { u.grabbed = true; events.award('hop', 'HOPPED THE STILL WATER'); }
      if (near < 0.5 && !u.grabbed) {
        u.grabbed = true;
        held = 3.5;
        sound.gurgle();
        damage(10, 'The Undertow took hold of the raft.', 8, 'stern', 'entity');
        state.drift = Math.min(100, state.drift + 15);
        for (let k = 0; k < 3; k++) spawnBloom(s + 14 + k * 3, (random() - 0.5) * 4, 0.6 + random() * 2);
      }
      if (near < -6) u.active = false;
    }
    updateWake(dt);
    if (valve.active) {
      if (valve.turned) valve.turned += dt;
      const spin = valve.turned ? valve.turned * 6 : 0;
      const n = [Math.sin(valve.yaw), 0, Math.cos(valve.yaw)];
      const tx = [Math.cos(valve.yaw), 0, -Math.sin(valve.yaw)];
      const ax = add(scale(tx, Math.cos(spin)), [0, Math.sin(spin), 0]);
      const ay = add(scale(tx, -Math.sin(spin)), [0, Math.cos(spin), 0]);
      writeBasis(valve.wheel.matrix, valve.pos, ax, ay, n, 0.5, 0.5, 0.5);
      writeBasis(valve.bar.matrix, valve.pos, ax, ay, n, 0.95, 0.07, 0.07);
      writeYaw(valve.plate.matrix, add(valve.pos, scale(n, -0.1)), valve.yaw, 1.3, 1.3, 0.06);
      if (valve.covered) writeYaw(valve.grout.matrix, add(valve.pos, scale(n, 0.08)), valve.yaw, 0.7, 0.7, 0.15 * valve.covered);
      else hide(valve.grout);
      valve.wheel.material.emission = valve.bar.material.emission = valve.turned ? 0.4 : 2 + Math.sin(time * 5) * 0.8 + valve.hits;
      if (behind(valve.pos)) {
        if (!valve.turned) hud.say('DEZ', 'Missed the valve. That passage stays flooded.', 'crew');
        valve.active = false;
      }
    } else for (const p of [valve.wheel, valve.bar, valve.plate, valve.grout]) hide(p);
    if (breaker.active) {
      const n = [Math.sin(breaker.yaw), 0, Math.cos(breaker.yaw)];
      writeYaw(breaker.plate.matrix, add(breaker.pos, scale(n, -0.06)), breaker.yaw, 1, 0.6, 0.06);
      writeYaw(breaker.bar.matrix, breaker.pos, breaker.yaw, 0.8, 0.14, 0.12);
      breaker.bar.material.emission = breaker.sec.lit ? 0.3 : 2.5 + Math.sin(time * 6);
      if (behind(breaker.pos)) breaker.active = false;
    } else { hide(breaker.bar); hide(breaker.plate); }
    updateLinked(dt);
    // Anomalies: only visible to the inspection beam, or in the dark of a flicker.
    const flickerDark = segments.some((g) => g.flickerDark && Math.abs(g.s + SEG / 2 - s - 8) < 10);
    for (const a of anomalies) {
      if (!a.active) { hide(a.part); continue; }
      a.visible = (input.scanning && angleTo(eye, aimDir, a.pos) < 0.3) || flickerDark;
      if (a.visible) writeYaw(a.part.matrix, a.pos, time * 0.7, 0.42 + Math.sin(time * 3) * 0.05, 0.5, 0.38);
      else hide(a.part);
      if (behind(a.pos)) a.active = false;
    }
    for (const c of caches) {
      if (!c.active) { hide(c.part); continue; }
      if (c.falling) {
        c.falling += dt;
        const target = track.lateral(s + 1.4, offset, 0.15);
        c.pos = c.pos[1] > target[1] + 0.05 ? [c.pos[0], c.pos[1] - dt * 4, c.pos[2]] : add(c.pos, scale(sub(target, c.pos), Math.min(1, dt * 1.5)));
        if (distance(c.pos, target) < 0.8) { c.active = false; give(c.item); hide(c.part); continue; }
      }
      writeYaw(c.part.matrix, c.pos, time * (c.falling ? 1 : 0), 0.45, 0.35, 0.35);
      if (!c.falling && behind(c.pos)) c.active = false;
    }
    if (spill.active) {
      const half = track.sectionAt(spill.s).sec.half;
      writeYaw(spill.grate.matrix, track.lateral(spill.s, spill.side * (half - 0.1), 2), track.at(spill.s).yaw, 0.15, 1.6, 3);
      writeYaw(spill.sheet.matrix, track.lateral(spill.s, spill.side * (half - 0.35), 1.2), track.at(spill.s).yaw, 0.05, 2.4 + Math.sin(time * 9) * 0.05, 2.6);
      if (spill.s < s && !spill.passed) {
        spill.passed = true;
        sound.splash();
        if (wake.active) {
          wake.active = false;
          hud.caption('[the spillway roars — the wake is gone, behind]');
          hud.toast('PURSUIT BROKEN AT THE SPILLWAY');
        }
      }
      if (spill.s < s - 10) spill.active = false;
    } else { hide(spill.grate); hide(spill.sheet); }
    for (const f of floaters) {
      if (!f.active || f.state === 'gone') { hideCrewFigure(f.fig); if (f.active && f.s < s - 5) f.active = false; continue; }
      const p = track.lateral(f.s, f.offset, 0.08 + Math.sin(time + f.s) * 0.02);
      const yaw = track.at(f.s).yaw;
      poseProne(f.fig, { at: add(p, [0, -0.04, 0]), dir: [Math.sin(yaw), 0, Math.cos(yaw)], drift: time + f.s });
      // Steering the raft over them is the rescue (or the mistake).
      if (Math.abs(f.s - s - 1) < 1.2 && Math.abs(f.offset - offset) < 1.3 && f.state === 'floating') {
        f.state = 'gone';
        if (f.survivor) {
          state.rescued += 1;
          give(random() < 0.5 ? 'cell' : 'filter');
          hud.say('???', 'You came back. You came back for me.', 'marco');
          hud.toast(`SURVIVOR PULLED ABOARD · ${state.rescued} RESCUED · they swim for the next dock`);
        } else {
          held = 2.5;
          sound.gurgle();
          damage(10, 'A Floater rolled over and held the raft.', 8, random() < 0.5 ? 'left' : 'right', 'entity');
          hud.caption('[it rolls over — beside the raft]');
        }
      }
      if (f.s < s - 5) f.active = false;
    }
    updateRaftContent(dt, eye);
    updateLifeguard(eye);
    updateUnloading();
    updateDistant();
    updateLocker();
    updateSky(dt, eye);
    ghostShow -= dt;
    if (ghostShow > 0) writeYaw(ghost.matrix, ghostPos, 0, 0.22, 0.9, 0.18);
    else hide(ghost);
    if (passengerOn) {
      const p = state.passenger;
      p.t += dt * (1 + state.drift / 80);
      if (p.t > 70 && p.stage < 5) passengerStep(1);
      if (p.stage >= 5) {
        events.damage(dt, 'Something heavy sat with you until the raft went under.', true);
        state.drift = Math.min(100, state.drift + dt);
      }
    }
  }

  function updateRaftContent(dt, eye) {
    const half = track.sectionAt(s).sec.half;
    // Gate markers: thread the pair.
    for (const g of gateSets) {
      if (!g.active) { [g.a, g.b, g.aBand, g.bBand, g.aLamp, g.bLamp].forEach(hide); continue; }
      const bob2 = Math.sin(time * 2 + g.s) * 0.06;
      for (const [body, band, lamp, k] of [[g.a, g.aBand, g.aLamp, -1], [g.b, g.bBand, g.bLamp, 1]]) {
        const at = track.lateral(g.s, g.lane + k * 1.05, 0.2 + bob2);
        const tilt = Math.sin(time * 1.7 + g.s + k) * 0.08;
        writeBasis(body.matrix, at, [Math.cos(tilt), Math.sin(tilt), 0], [-Math.sin(tilt), Math.cos(tilt), 0], [0, 0, 1], 0.17, 0.55, 0.17);
        writeBasis(band.matrix, add(at, [0, 0.08, 0]), [Math.cos(tilt), Math.sin(tilt), 0], [-Math.sin(tilt), Math.cos(tilt), 0], [0, 0, 1], 0.175, 0.09, 0.175);
        writeYaw(lamp.matrix, add(at, [-Math.sin(tilt) * 0.3, 0.32, 0]), 0, 0.05, 0.05, 0.05);
      }
      if (!g.done && g.s < s) {
        g.done = true;
        if (Math.abs(offset - g.lane) < 0.95) {
          gateStreak += 1;
          // Dead centre is a PERFECT LINE; anywhere between the buoys still counts.
          if (Math.abs(offset - g.lane) < 0.4) events.award('gate', gateStreak > 1 ? `PERFECT LINE ×${gateStreak}` : 'PERFECT LINE');
          else events.score(40 * gateStreak, `GATE ×${gateStreak}`, 'other');
          sound.accent?.('gate');
          if (gateStreak === 3) { hud.ticker('CLEAN LINE · +1 PART'); state.scrap += 1; }
        } else gateStreak = 0;
      }
      if (g.s < s - 6) g.active = false;
    }
    // Floating debris: steer around it or hop it.
    for (const d of debrisPool) {
      if (!d.active) { hide(d.a); hide(d.b); continue; }
      // A floating body (feel/body.js) on the section's waves: it bobs and tips with the water, and a knock from the
      // raft shoves it aside and spins it. Snagged in the channel, it does not drift with the current.
      if (d.body) {
        stepFloater(d.body, seaState(track.sectionAt(d.body.z).sec), time, dt, 0);
        d.lane = d.body.x; d.s = d.body.z;
      }
      const p = track.lateral(d.s, d.lane, 0.12 + (d.body ? d.body.y + d.body.draft : 0));
      const fw = normalize(sub(track.at(d.s + 0.5).p, track.at(d.s).p)), flatF = normalize([fw[0], 0, fw[2]]);
      const B = d.body ? floaterBasis(d.body, cross(flatF, [0, 1, 0]), flatF) : { right: cross(flatF, [0, 1, 0]), up: [0, 1, 0], forward: flatF };
      writeBasis(d.a.matrix, p, B.right, B.up, B.forward, 1.1, 0.25, 0.7);
      writeBasis(d.b.matrix, add(add(p, scale(B.right, 0.3)), scale(B.up, 0.35)), B.forward, B.up, scale(B.right, -1), 0.5, 0.45, 0.5);
      if (!d.done && Math.abs(d.s - s - 1.2) < 0.8) {
        d.done = true;
        if (Math.abs(offset - d.lane) < 1.15 && jumpY < 0.3) {
          sound.thump();
          jolt(0.5);
          held = Math.max(held, 0.6);
          damage(6, 'The raft hit floating debris.', 8, 'bow', 'scrape');
          if (d.body) knock(d.body, Math.sign(d.lane - offset || 1) * 3.2, 1.5, -1.2, (d.lane > offset ? 1 : -1) * 5);
        } else if (jumpY >= 0.3) { if (Math.abs(offset - d.lane) < 1.15) events.award('hop'); }
        // Past it with a hand's width to spare: nothing was hit, and it still counts for something.
        else if (Math.abs(offset - d.lane) < 1.75) { events.award('nearMiss'); jolt(0.12); sound.splash(); if (d.body) knock(d.body, Math.sign(d.lane - offset || 1) * 1.2, 0.4, -0.4, 1.5); }
      }
      if (d.s < s - 6) d.active = false;
    }
    // Things caught in the air: only reachable mid-jump.
    for (const k of pickups) {
      if (!k.active) { hide(k.part); continue; }
      const p = track.lateral(k.s, k.lane, 1.9 + Math.sin(time * 2 + k.s) * 0.08);
      writeYaw(k.part.matrix, p, time, k.item === 'tag' ? 0.3 : 0.45, k.item === 'tag' ? 0.05 : 0.35, k.item === 'tag' ? 0.2 : 0.35);
      if (!k.done && Math.abs(k.s - s - 0.8) < 1) {
        k.done = true;
        if (Math.abs(offset - k.lane) < 1.1 && jumpY > 0.4) {
          if (k.item === 'tag') {
            const names = ['Caleb Teague', 'Priya Natarajan', 'Rosa Imbert', 'Okon Bassey'];
            const name = names[(state.tags || []).length % names.length];
            (state.tags ||= []).push(name);
            state.logbook.push({ id: `tag-${name}`, title: `CREW SEVEN ID TAG · ${name.toUpperCase()}`, text: `A Pumphouse ID tag on a broken lanyard, caught in the air above an aqueduct that has no source. ${name}. Crew Seven. Still warm.` });
            hud.toast(`CREW SEVEN ID TAG · ${name.toUpperCase()}`);
            sound.pickup();
          } else give(k.item);
        }
      }
      if (k.s < s - 6) k.active = false;
    }
    // The ramp: piled water against a lip, foam, chevrons. Line up, then hop or boost.
    if (ramp.active) {
      const yaw = track.at(ramp.s).yaw;
      const p = track.lateral(ramp.s, ramp.lane, 0);
      const z = [Math.sin(yaw), 0, Math.cos(yaw)];
      const pitch = 0.32;
      const fz = normalize([z[0] * Math.cos(pitch), Math.sin(pitch), z[2] * Math.cos(pitch)]);
      const fx = [Math.cos(yaw), 0, -Math.sin(yaw)];
      writeBasis(ramp.lip.matrix, add(p, [0, 0.15, 0]), fx, normalize(cross(fz, fx)), fz, 2.2, 0.3, 4);
      writeBasis(ramp.foam.matrix, add(p, [0, 0.33, 0]), fx, normalize(cross(fz, fx)), fz, 2.1, 0.04, 3.8);
      ramp.chev.forEach((c, i) => writeYaw(c.matrix, track.lateral(ramp.s - 8 - i * 6, ramp.lane, 0.02), yaw, 0.9, 0.02, 0.25));
      if (!ramp.decided && ramp.s - s < 1.5) {
        ramp.decided = true;
        const inLane = Math.abs(offset - ramp.lane) < 1.25;
        const committed = time - lastHop < 0.6 || jumpY > 0.05 || speed > track.sectionAt(s).sec.speed * 1.25;
        if (inLane && committed && hullFx.hopScale < 0.75) {
          decideFork(ramp.fork, false, 'SOFT BOW · THE RAFT FOLDS ON THE LIP · LOWER CHANNEL');
          hull.hit('bow', 6, 'scrape', 0.4);
        } else if (inLane && committed) {
          decideFork(ramp.fork, true, 'LAUNCH · THE UPPER CHANNEL');
          jumpV = 6.8;
          photoPending = 'THE LAUNCH';
          setTimeout(() => hud.say('TUBS', 'Where is this water coming from? There\'s nothing up here feeding it.', 'crew'), 2500);
        } else {
          decideFork(ramp.fork, false, inLane ? 'NOT ENOUGH SPEED · LOWER CHANNEL' : 'MISSED THE LAUNCH · LOWER CHANNEL');
          state.noise = Math.min(100, state.noise + 30);
          hud.caption('[the raft slams down into the lower channel — everything heard that]');
        }
      }
      if (ramp.s < s - 10) ramp.active = false;
    } else { hide(ramp.lip); hide(ramp.foam); ramp.chev.forEach(hide); }
    // Aqueduct: a vast pool far below.
    if (track.sectionAt(s).sec.aqueduct) writeYaw(abyss.matrix, add(track.at(s).p, [0, -24, -40]), track.at(s).yaw, 160, 0.02, 200);
    else hide(abyss);
    // Currents: foam streaks drift with the push, so the water can be read.
    const cur = (track.sectionAt(s).sec.current || 0) * Math.sin(s * 0.035 + track.sectionAt(s).sec.id) + (track.sectionAt(s).sec.bias || 0);
    foam.forEach((f, i) => {
      if (Math.abs(cur) < 0.15 || track.roomAt(s)) return hide(f);
      const at = s + 6 + i * 5;
      const lane = ((time * cur * 0.6 + i * 0.37) % 1) * 2 - 1;
      writeYaw(f.matrix, track.lateral(at, lane * (Math.min(half, 6) - 1), 0.015), track.at(at).yaw + cur * 0.4, 0.12, 0.01, 1.6);
    });
    // Sluice control.
    if (sluice.active) {
      writeBasis(sluice.wheel.matrix, sluice.pos, [Math.cos(sluice.yaw), 0, -Math.sin(sluice.yaw)], UP, [Math.sin(sluice.yaw), 0, Math.cos(sluice.yaw)], 0.5, 0.5, 0.5);
      facing(sluice.sign, add(sluice.pos, [0, 0.9, 0]), [Math.sin(sluice.yaw), 0, Math.cos(sluice.yaw)], 1.6, 0.65);
      const f = findItem(sluice.fork);
      if (f && s > f.at - 15) {
        sluice.active = false;
        decideFork(sluice.fork, false, 'SLUICE MISSED · OVERFLOW CHANNEL');
      }
    } else { hide(sluice.wheel); hide(sluice.sign); }
    // A stranded Drainer on a ledge: protect them while they work the door.
    if (stranded.active) {
      const yaw = track.at(stranded.s).yaw;
      writeYaw(stranded.ledge.matrix, track.lateral(stranded.s, stranded.side * (half + 0.4), 0.7), yaw, 1.6, 0.3, 5);
      writeYaw(stranded.body.matrix, stranded.pos, yaw, 0.2, 0.75, 0.16);
      writeYaw(stranded.head.matrix, add(stranded.pos, [0, 0.95, 0]), yaw, 0.15, 0.18, 0.15);
      if (!stranded.resolved && stranded.s - s < 70) {
        stranded.window -= dt;
        stranded.spawnT -= dt;
        if (stranded.spawnT <= 0 && stranded.window > 2) {
          stranded.spawnT = 1.8;
          const b = spawnBloom(stranded.s + 10 + random() * 8, stranded.side * (half - 0.3), 0.4);
          if (b) {
            b.goal = () => stranded.pos;
            b.onGoal = () => {
              stranded.hp -= 1;
              hud.caption(`[the Drainer cries out — ${stranded.side < 0 ? 'left' : 'right'}]`);
            };
          }
        }
        if (stranded.hp <= 0 || stranded.window <= 0 || stranded.s < s + 2) {
          stranded.resolved = true;
          if (stranded.hp > 0) {
            state.rescued += 1;
            (state.strandedSaved ||= {})[state.sectorKey] = true;
            hud.say('???', 'Got it! Door\'s open. I\'ll release the gate up ahead for you. Go!', 'marco');
            hud.toast(`DRAINER PROTECTED · ${state.rescued} RESCUED`);
            give('cell');
            if (stranded.fork != null) decideFork(stranded.fork, true, 'YOU PROTECTED THE DRAINER, SO THE GATE IS OPEN');
          } else {
            hud.say('JUNE', 'They went under. They went under and we watched.', 'crew');
            state.drift = Math.min(100, state.drift + 12);
            if (stranded.fork != null) decideFork(stranded.fork, false, 'NOBODY OPENED THE GATE · OVERFLOW CHANNEL');
          }
        }
      }
      if (stranded.s < s - 15) stranded.active = false;
    } else { hide(stranded.body); hide(stranded.head); hide(stranded.ledge); }
    // A closing bulkhead: beat it or take the detour.
    if (bulkhead.active) {
      bulkhead.t -= dt;
      const frac = clamp(bulkhead.t / bulkhead.total, 0, 1);
      const sec2 = track.sectionAt(Math.max(0, bulkhead.forkS - 1)).sec;
      writeYaw(bulkhead.door.matrix, track.lateral(bulkhead.forkS, 0, 0.1 + (sec2.height - 0.2) * (0.5 + frac * 0.9)), track.at(bulkhead.forkS).yaw, sec2.half * 2 + 0.6, sec2.height, 0.4);
      if (!bulkhead.decided) {
        hud.objective(`BULKHEAD CLOSING · ${Math.max(0, bulkhead.t).toFixed(1)} s · BOOST (Shift)`);
        if (bulkhead.forkS - s < 14) {
          bulkhead.decided = true;
          const made = bulkhead.t > (bulkhead.forkS - s) / Math.max(1, speed);
          decideFork(bulkhead.fork, made, made ? 'THROUGH THE BULKHEAD · SHORTCUT' : 'THE BULKHEAD SEALED · DETOUR');
          hud.objective('Shoot what moves. Scan what hides. Watch the route.');
          if (!made) bulkhead.t = -1;
        }
      }
      if (bulkhead.forkS < s - 8) bulkhead.active = false;
    } else hide(bulkhead.door);
    // The crew's raft beyond the glass: cover them.
    if (crewRaft.active) {
      const sec2 = crewRaft.sec;
      crewRaft.pos = track.lateral(s + 10, sec2.half + 4.4, 0.12);
      flat(crewRaft.lip, crewRaft.pos, 0.95, 0.95, 1.1);
      crewRaft.riders.forEach((r, i) => writeYaw(r.matrix, add(crewRaft.pos, [Math.cos(i * 2.1) * 0.5, 0.75, Math.sin(i * 2.1) * 0.5]), 0, 0.2, 0.7, 0.16));
      crewRaft.spawnT -= dt;
      if (crewRaft.spawnT <= 0) {
        crewRaft.spawnT = 2.6;
        const b = spawnBloom(s - 10, sec2.half + 4.4, 1.2);
        if (b) {
          b.rear = false;
          b.goal = () => crewRaft.pos;
          b.onGoal = () => {
            crewRaft.hits += 1;
            hud.say(pick(['DEZ', 'TUBS', 'JUNE', 'MARS'].filter((n) => n !== state.name.toUpperCase())), pick(['We\'re hit!', 'Behind us! Behind us!', 'Cover us!']), 'crew');
          };
        }
      }
      const range = track.ranges.find((r) => r.sec === sec2);
      if (range && s > range.s1 - 2) {
        crewRaft.active = false;
        if (crewRaft.hits < 3) {
          state.overrides += 1;
          hud.say('DEZ', 'Thanks for the cover. I patched your next gate into our board: you have an override.', 'crew');
          hud.toast('THE CREW HAD YOUR BACK · +1 OVERRIDE');
        } else hud.say('MARS', 'We made it. Barely. We\'ll see you at the drain.', 'crew');
      }
    } else { hide(crewRaft.lip); crewRaft.riders.forEach(hide); }
    // Spitter projectiles: shoot them, dodge them, brace for them, or time the brace and send them back.
    for (const sh of shots) {
      if (!sh.active) { hide(sh.part); continue; }
      sh.t += dt;
      const goal = sh.reflect ? (sh.from?.active ? sh.from.pos : null) : eye;
      if (!goal) { sh.active = false; continue; }
      const dvec = sub(goal, sh.pos);
      const dd = Math.hypot(...dvec);
      sh.pos = add(sh.pos, scale(normalize(dvec), Math.min(dd, (sh.reflect ? 20 : 10) * dt)));
      writeYaw(sh.part.matrix, sh.pos, time * 4, 0.22, 0.22, 0.22);
      if (dd < 0.9) {
        if (sh.reflect) {
          sh.active = false;
          if (sh.from?.active && !sh.from.dying) { sh.from.dying = 0.001; events.cleared(); sound.burst(); events.score(150, 'RETURNED TO SENDER'); }
        } else if (braced && time - braceStart < 0.4) {
          sh.reflect = true;
          sound.accent?.('parry');
          hud.toast('ARC PULSE · RETURNED');
        } else if (braced) {
          sh.active = false;
          sound.thump();
          hud.caption('[it splashes against the hull]');
        } else {
          sh.active = false;
          damage(9, 'A Spitter\'s glob hit you.', 0, 'bow'); // globs come at you over the bow
        }
      }
      if (sh.t > 8) sh.active = false;
    }
  }

  function updateLinked(dt) {
    if (!linked.active) {
      hide(linked.sensor);
      for (const r of linked.rings) { hide(r.part); hide(r.unknown); hide(r.digit); }
      return;
    }
    linked.flash = Math.max(0, linked.flash - dt);
    writeYaw(linked.sensor.matrix, linked.sensorPos, linked.yaw, 0.5, 0.3, 0.12);
    linked.sensor.material.emission = linked.read ? 0.6 : 1.5 + Math.sin(time * 8);
    const yaw = track.at(linked.s).yaw;
    const toRaft = [-Math.sin(yaw), 0, -Math.cos(yaw)];
    for (const r of linked.rings) hide(r.digit);
    for (const r of linked.rings) {
      const col = linked.flash > 0 ? [1, 0.1, 0.05] : r.hit ? [0.3, 1, 0.4] : [1, 0.85, 0.3];
      r.part.material.color = col;
      r.part.material.emissiveColor = col;
      writeYaw(r.part.matrix, r.pos, yaw, 0.45, 0.45, 0.45);
      const lab = add(r.pos, [0, 0.72, 0]);
      // The digit quad whose texture matches this ring's number.
      if (linked.read) { facing(linked.rings[r.number - 1].digit, lab, toRaft, 0.45, 0.45); hide(r.unknown); }
      else facing(r.unknown, lab, toRaft, 0.45, 0.45);
    }
    if (linked.s + 10 < s) linked.active = false;
  }

  function updateWake(dt) {
    if (!wake.active) { hide(wake.a); hide(wake.b); hide(wake.shape); return; }
    if (track.roomAt(s)) wake.dist = Math.max(wake.dist, 20);
    if (wake.phase === 'approach') {
      wake.ws -= dt * 3;
      if (wake.ws <= s + 0.5) {
        wake.phase = 'pursue';
        wake.dist = 26;
        sound.thump();
        jolt(0.6);
        hud.caption('[something passes under the raft]');
      }
    } else {
      wake.stun = Math.max(0, wake.stun - dt);
      // Firing draws it, but not so hard that a crew defending itself is surfaced under every few seconds (measured
      // with the bot: at 0.05 per point of noise it struck nine times in 90 m of the Rooftop Lagoon).
      if (!wake.stun) wake.dist -= dt * (0.9 + state.noise * 0.03 + (state.visible ? 0.6 : 0));
      wake.ws = s - wake.dist;
      if (wake.dist < 8) {
        wake.thumpTimer -= dt;
        if (wake.thumpTimer <= 0) {
          wake.thumpTimer = 1.7;
          sound.thump();
          jolt(0.45);
          hud.caption('[impact beneath the raft]');
        }
      }
      if (wake.dist < 1.5) {
        held = 4;
        sound.gurgle();
        damage(12, 'The Undertow surfaced under the raft.', 15);
        { const at = track.lateral(s, offset, 0); stir(at, 'surface'); effects.burst('bubble', add(at, [0, -0.1, 0]), { count: 6, speed: 0.8, spread: 1, density: quality.particles ?? 1 }); effects.burst('foam', add(at, [0, 0.01, 0]), { count: 4, speed: 1, spread: 1, density: quality.particles ?? 1 }); }
        state.drift = Math.min(100, state.drift + 12);
        wake.dist = 34;
        wake.stun = 5; // it circles wide after surfacing before it comes again
        // Three strikes and it sinks away: a pursuit ends on its own, not only at a spillway. The next wake brings it back.
        wake.strikes = (wake.strikes || 0) + 1;
        if (wake.strikes >= 3) { wake.active = false; hud.caption('[the wake sinks away — behind]'); }
      }
    }
    const c = track.lateral(wake.ws, 0, 0.015);
    const yaw = track.at(wake.ws).yaw;
    writeYaw(wake.a.matrix, add(c, [Math.sin(yaw + 0.5) * 1.2, 0, Math.cos(yaw + 0.5) * 1.2]), yaw + 0.35, 0.12, 0.02, 2.6);
    writeYaw(wake.b.matrix, add(c, [Math.sin(yaw - 0.5) * 1.2, 0, Math.cos(yaw - 0.5) * 1.2]), yaw - 0.35, 0.12, 0.02, 2.6);
    writeYaw(wake.shape.matrix, add(c, [0, -0.05, 0]), yaw, 0.8, 0.06, 1.8);
  }

  function updateLifeguard(eye) {
    const L = lifeguard;
    if (!L.active) { for (const p of [...L.legs, L.seat, L.body, L.head, L.glasses, L.lamp, L.sign, L.breaker]) hide(p); return; }
    const half = track.sectionAt(L.s).sec.half;
    const base = track.lateral(L.s, L.side * (half - 0.7), 0);
    const yaw = track.at(L.s).yaw;
    const r = track.right(L.s);
    writeYaw(L.legs[0].matrix, add(base, [r[0] * -0.35, 1.6, r[2] * -0.35]), yaw, 0.08, 3.2, 0.08);
    writeYaw(L.legs[1].matrix, add(base, [r[0] * 0.35, 1.6, r[2] * 0.35]), yaw, 0.08, 3.2, 0.08);
    writeYaw(L.seat.matrix, add(base, [0, 3.2, 0]), yaw, 0.9, 0.08, 0.6);
    L.breakerPos = add(base, [r[0] * -0.35 * L.side, 1.3, r[2] * -0.35 * L.side]);
    writeYaw(L.breaker.matrix, L.breakerPos, yaw, 0.3, 0.12, 0.3);
    L.breaker.material.emission = L.stopped ? 0.1 : 1.5 + Math.sin(time * 6);
    if (!L.gone) {
      writeYaw(L.body.matrix, add(base, [0, 3.95, 0]), yaw, 0.17, 1.5, 0.13);
      const head = add(base, [0, 4.85, 0]);
      const watch = Math.atan2(eye[0] - head[0], eye[2] - head[2]);
      writeYaw(L.head.matrix, head, watch, 0.17, 0.24, 0.17);
      writeYaw(L.glasses.matrix, add(head, [Math.sin(watch) * 0.13, 0.03, Math.cos(watch) * 0.13]), watch, 0.3, 0.06, 0.04);
    } else { hide(L.body); hide(L.head); hide(L.glasses); }
    // The warning lamp cycles: 4 s lit, 4 s dark, until its breaker is cut.
    L.lampOn = !L.stopped && Math.floor(time / 4) % 2 === 0;
    writeYaw(L.lamp.matrix, add(base, [0, 5.4, 0]), 0, 0.28, 0.28, 0.28);
    L.lamp.material.emission = L.lampOn ? 9 : 0.05;
    facing(L.sign, track.lateral(L.s - 9, L.side * (half - 0.03), 2.7), scale(r, -L.side), 2.6, 1);
    if (Math.abs(L.s - s) < 50 && !L.gone && !L.stopped) hud.objective(L.lampOn ? 'LIFEGUARD: LAMP LIT · HOLD YOUR FIRE' : 'LIFEGUARD: LAMP DARK · cut the breaker on its chair');
    if (L.s < s - 20) {
      L.active = false;
      hud.objective('Shoot what moves. Scan what hides. Watch the route.');
    }
  }

  function updateUnloading() {
    if (!unloading.active) { hide(unloading.platform); hide(unloading.sign); return; }
    const half = track.sectionAt(unloading.s).sec.half;
    writeYaw(unloading.platform.matrix, track.lateral(unloading.s, -(half - 0.9), -0.45), track.at(unloading.s).yaw, 1.8, 0.5, 12);
    facing(unloading.sign, track.lateral(unloading.s, -(half - 0.03), 2.8), track.right(unloading.s), 3, 0.95);
    if (!unloading.said && unloading.s - s < 30) {
      unloading.said = true;
      hud.say('THE ATTENDANT', 'This raft is now passing the unloading station. Unloading is unavailable. Please remain seated.', 'attendant');
      hud.caption('[the platform is under the water — left]');
      hud.say('JUNE', 'That\'s the fourth time we\'ve passed it. It was dry the first time.', 'crew');
    }
    if (unloading.s < s - 14) unloading.active = false;
  }

  function updateDistant() {
    if (!distant.active) { hide(distant.lip); hide(distant.figure); distant.vests.forEach(hide); return; }
    const pool = track.nextRoom(s, 'pool');
    const at = s + 55;
    if (pool && at > pool.s0 + 8) {
      // Waiting in the pool by the gate you did not take. Empty. Vests folded on the seat.
      const F = roomFrame(pool);
      const other = pool.sec.exits.find((_, i) => i !== (track.choices[pool.sec.id] ?? 0));
      const pos = F.at(pool.sec.length - 5, (other?.side ?? 1) * EXIT_OFFSET, 0.15);
      flat(distant.lip, pos, 0.9, 0.9, 1.1);
      hide(distant.figure);
      distant.vests.forEach((v, i) => writeYaw(v.matrix, add(pos, [(i % 2 - 0.5) * 0.4, 0.3 + Math.floor(i / 2) * 0.12, 0]), pool.yaw, 0.35, 0.1, 0.3));
      if (!distant.parked) { distant.parked = true; hud.say('JUNE', 'That\'s the raft. It\'s empty. The vests are folded on the seat.', 'crew'); }
      if (s > pool.s1) distant.active = false;
    } else {
      flat(distant.lip, track.lateral(at, 0, 0.15), 0.9, 0.9, 1.1);
      writeYaw(distant.figure.matrix, track.lateral(at, 0, 0.9), 0, 0.2, 0.75, 0.16);
      distant.vests.forEach(hide);
    }
  }

  function updateLocker() {
    const k = locker;
    if (!k.active) { for (const p of [k.frame, k.light, ...k.items, k.pump]) hide(p); return; }
    const half = k.sec.half;
    const yaw = track.at(k.s).yaw;
    const pass = k.sec.pass || 1;
    k.lightOn = pass % 2 === 0;
    writeYaw(k.frame.matrix, track.lateral(k.s, half - 0.02, 1.9), yaw, 0.08, 2, 4.2);
    writeYaw(k.light.matrix, track.lateral(k.s, half - 0.05, 1.9), yaw, 0.04, 1.7, 3.8);
    k.light.material.emission = k.lightOn ? 3 : 0.05;
    k.items.forEach((item, i) => (i === (pass - 1) % k.items.length ? writeYaw(item.matrix, track.lateral(k.s, half - 0.25, 1.5), yaw, 0.35, 0.35, 0.5) : hide(item)));
    k.pumpPos = track.lateral(k.s - 4, -(half - 0.15), 2.3);
    writeBasis(k.pump.matrix, k.pumpPos, [Math.sin(yaw), 0, Math.cos(yaw)], UP, track.right(k.s), 0.5, 0.5, 0.5);
    k.pump.material.emission = 2 + Math.sin(time * 4);
    const range = track.ranges.find((r) => r.sec === k.sec);
    if (range && s > range.s1 - 1) {
      k.active = false;
      if (!k.sec.solved) {
        if (pass < 5) {
          hud.say('TUBS', 'Same locker room. Again.', 'crew');
          hud.caption('[the same room — ahead]');
          const again = section('loop', { pass: pass + 1 });
          again.encounters = [{ at: again.length * 0.5, kind: 'lockerRoom' }];
          track.insertAfter(k.sec, [again]);
        } else hud.say('THE ATTENDANT', 'We apologise for the delay.', 'attendant');
      }
    }
  }

  function updateSky(dt, eye) {
    const sec = track.sectionAt(s).sec;
    if (!sec.sky) {
      clouds.forEach((c) => hide(c.part));
      towers.forEach(hide);
      return;
    }
    if (!skyAnchor) {
      skyAnchor = [...eye];
      clouds.forEach((c, i) => (c.base = [eye[0] + (hash(i) - 0.5) * 400, eye[1] + 55 + hash(i + 3) * 30, eye[2] - 60 - hash(i + 7) * 300]));
    }
    towers.forEach((t, i) => {
      const a = (i / towers.length) * Math.PI * 2 + 0.3;
      writeYaw(t.matrix, [skyAnchor[0] + Math.cos(a) * 260, skyAnchor[1] + 40, skyAnchor[2] - 200 + Math.sin(a) * 260], a, 30, 140 + hash(i) * 80, 30);
    });
    // The clouds drift for forty seconds, then jump back to where they started.
    cloudCycle += dt;
    if (cloudCycle > 40) {
      cloudCycle = 0;
      hud.caption('[the clouds jump back]');
      hud.say('THE ATTENDANT', 'The air has been changed.', 'attendant');
    }
    clouds.forEach((c, i) => writeYaw(c.part.matrix, [c.base[0] + cloudCycle * 3, c.base[1], c.base[2]], 0, 30 + hash(i + 1) * 30, 4 + hash(i + 2) * 4, 14 + hash(i + 4) * 14));
  }

  if (import.meta.env.DEV) window.__rideTest = {
    shotAhead(dist = 8) { const sh = shots.find((x) => !x.active); const b = spawnBloom(s + dist + 4, offset, 1.3); Object.assign(sh, { active: true, pos: track.lateral(s + dist, offset, 1.3), from: b, reflect: false, t: 0 }); return { sh, b }; },
    bloomAhead() { return spawnBloom(s + 10, offset * 0.6, 1.2); },
    get locks() { return locks.length; },
  };
  if (import.meta.env.DEV) window.__ride = { causticStats, get jumpY() { return jumpY; }, get darkRange() { return darkRange; }, upstream, get upstreamSeen() { return upstreamSeen; }, streakFlowAt: (v) => streakFlow(v ?? track.sectionAt(s).sec.speed, upstream, s), afterDock, routeLines: () => routeLines(track.sectionAt(s).sec), get speed() { return speed; }, flowHere: () => flowHere(track.sectionAt(s).sec), set darkRange(v) { darkRange = v; }, learning, habits, omenWeights: (pool) => weigh(pool, habits.h, RAFT_ANSWERS), set omenCool(v) { omenCool = v; }, get omenCool() { return omenCool; }, raftPA, directRoute, settleRoute, lampLights: () => { return segments.filter((g) => g.lampPos).map((g) => ({ zone: raftZone(track.sectionAt(g.s).sec), ...raftLight(track.sectionAt(g.s).sec, lampColor, { intensity: 9.5, range: 10.5 }) })); }, get shotsFired() { return shotsFired; }, get taught() { return [...taught]; }, parts, camRig, effects, undertowWake: wake, waterField: field, ringParts, wakeParts, streakParts, stir, flashes, gatherLights: () => gatherLights(fx.eye), budget, blaster, get wedges() { return lastWedges; }, get chain() { return lastChain; }, get eyeExposure() { return eyeExposure; }, renderer, get scenery() { return lastScenery; }, room, shots, set padAssist(v) { padAssistTest = v; }, get aimFriction() { return input.aimFriction; }, parts, blooms, tokens, drop, spawnDrop, get assess() { return assess; }, set assessAt(v) { assessAt = v; }, set tokenCool(v) { tokenCool = v; }, get offset() { return offset; }, set offset(v) { offset = v; }, omen: (k) => startOmen(k), get omenState() { return omen; }, get director() { return director; }, get eye() { return fx.eye; }, track, hull, puncture: (c, cause = 'scrape') => hull.puncture(c, cause), overboard: () => goOverboard('test'), free: () => restrained && !restrained.freed && freeRestrained(), shove: () => shove(fx.eye, fx.fwd), ping: () => ping(fx.eye, fx.fwd), fireAt: (dir) => { fireProfile(fx.eye, fx.look, dir || fx.fwd); return state.profile; }, hitTarget: (key) => { const t = targets().find((x) => x.key === key); if (t) { shotProfile = state.profile; t.fn(); } return !!t; }, get wave() { return wave; }, set bot(v) { devBot = v; }, spawnEnc: (kind, extra = {}) => spawn({ e: { kind, ...extra }, s: s + 10, sec: track.sectionAt(s).sec }), get coop() { return { climber, crewGrab, ballast, restrained, protect, focusing, fov, profile: state.profile, special: state.special }; }, reset: () => { overboard = null; capsize = null; trailGrab = null; hull.state.capsized = false; }, capsize: () => startCapsize(), get swimming() { return overboard; }, get capsized() { return capsize; }, get grab() { return trailGrab; }, valve, linked, lifeguard, locker, wake, passengerStep, burst: () => burst(fx.eye, fx.fwd), get s() { return s; }, set s(v) { s = v; }, get waveRide() { return waveRide; }, ropes, debrisPool, get sea() { return sea; }, get hullFx() { return hullFx; }, get raftUp() { return raftUpTest; } };

  /** ?show=: put the ride into a fixed, readable state for screenshots and visual review. */
  function showcase(name) {
    const room = track.rooms.find((r) => r.sec.half >= 5 && !r.sec.sky) || track.rooms[0];
    for (const b of blooms) b.active = false;
    state.health = 100; state.drift = 0; state.hurtFx = 0; state.wetLens = 0;
    if (name === 'water' || name === 'architecture') s = room ? room.s0 + 4 : s;
    if (name === 'entities') {
      s = room ? room.s0 - 14 : s;
      blooms.filter((b) => !b.active).slice(0, 3).forEach((b, i) => Object.assign(b, { active: true, dying: 0, hp: 3, noticed: true, pos: track.lateral(s + 7 + i * 2.5, (i - 1) * 1.4, 0.8) }));
    }
    if (name === 'drift') { s = room ? room.s0 - 6 : s; state.drift = 85; }
    if (name === 'hurt') { s = room ? room.s0 - 6 : s; state.health = 14; state.hurtFx = 1; }
    if (name === 'overboard') { s = room ? room.s0 - 6 : s; goOverboard('test'); }
    if (name === 'omen') { s = room ? room.s0 - 20 : s; startOmen('lights'); }
    return true;
  }

  return {
    update,
    showcase,
    resize: () => renderer.resize(),
    /** Render scale relative to the quality tier's own pixel ratio (automatic resolution). */
    setScale: (k) => { renderer.pixelRatio = quality.renderer.pixelRatio * k; renderer.resize(); },
    dispose: () => {
      sound.setMuffle(false);
      renderer.dispose();
    },
    get position() {
      return s;
    },
    get trackLength() {
      return track.length;
    },
    /** Where the raft is right now, for an immediate resume save. */
    snapshot: () => (finished ? null : { mode: 'ride', s: holding ? stopOf(holding) : s, departed: [...departed] }),
  };
}

/** Every pool and bay in a plan, including those inside route exits. */
function collectRooms(items, out = []) {
  for (const it of items) {
    if (it.type === 'pool' || it.type === 'bay') out.push(it);
    if (it.exits) for (const ex of it.exits) collectRooms(ex.sections, out);
  }
  return out;
}
