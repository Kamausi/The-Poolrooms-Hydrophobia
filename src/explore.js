// On foot at a dock. You can go anywhere you can reach, but you must find your own way back to the raft.
// The goal: carry the power cell to the service panel (which opens the gate to the Safe Room's arrival
// bay), then return to the moored raft. Each attraction adds its own rules (see sectors.js).
import { timed } from './debug/profile.js';
import { bearing, hitKind } from './hudcues.js';
import { waterOptics } from './render/waterlook.js';
import { applyWaterReflection, attachWaterReflection } from '67js/addons/water-reflection';
import { createLaneRope } from './render/lanerope.js';
import { createRope, settle } from './feel/rope.js';
import { steer } from './ai/steering.js';
import { takeSpread } from './scatter.js';
import { findPath, flowField, flowStep, nextCorner, straight } from './ai/path.js';
import { choose, TARGETING } from './ai/utility.js';
import { createWaveGrid, sheetGeometry } from './render/wavegrid.js';
import { tubeFlicker } from './render/noise.js';
import { dopplerRatio } from './audio/doppler.js';
import { createHabits, weigh, pickWeighted } from './ai/habits.js';
import { describeAI } from './debug/aiview.js';
import { updatePartVertices } from '67js/addons/update-part-vertices';
import { rumble } from './feel/haptics.js';
import { wedges as threatWedges } from './feel/aim.js';
import { driftSign, driftState } from './driftsign.js';
import { createBudget } from './ai/pressure.js';
import { createLightPool, mergeLights } from './render/lightpool.js';
import { scoreSpawns } from './ai/spawnscore.js';
import { createPerceiver, sense } from './ai/perception.js';
import { createPursuit, advance } from './ai/pursuit.js';
import { createRig } from './feel/spring.js';
import { createEffectPool } from './render/effectpool.js';
import { createWaterField, ringShape, causticDrift, causticStrength, createWetMarks, footprint, WET_STRIDES, snellWindow, IMPULSE } from './render/waterfx.js';
import { assignShadows, handLamp } from './render/shadows.js';
import { surface as genSurface } from './render/surfaces.js';
import { model, modelPart, placeModel } from './render/props.js';
import { lightAtEye, targetExposure, adapt as adaptExposure, hazeVolume } from './render/exposure.js';
import { buildChain, shaftSource } from './render/postchain.js';
import { installUserPasses } from '67js/addons/user-pass';
import '67js/addons/material-layer-shaders'; // brushed stainless (anisotropy) and transmissive glass
import { createSurvey, visit as surveyVisit, mark as surveyMark, coverage as surveyCoverage, render as surveyRender, seenList, carryList, disagreements } from './survey.js';
import { Renderer67 } from '67js';
import { box, sphere, cylinder, torus } from './render/shapes.js';
import { writeYaw, writeBasis, writeSegment, hide, add, sub, scale, normalize, clamp, damp, rng, raySphere, rayPlaneY, linear, distance, cross, display, angleTo, soundDir } from './math.js';
import { tileTexture, tileNormal, causticTexture } from './render/textures.js';
import { signMaterial, quad } from './labels.js';
import { createBlaster, PROFILES, PROFILE_ORDER } from './blaster.js';
import { createCrewFigure, hideCrewFigure, poseStanding, poseProne, VISITOR_LOOK, CREW_LOOK } from './crewfigure.js';
import { createCallouts } from './callouts.js';
import { input, wasPressed, isDown, requestLock, bindingLabel } from './input.js';
import { hud } from './hud.js';
import { sound } from './audio/audio.js';
import { driveCaustics, causticStats } from './render/gpucaustics.js';
import { quality } from './render/quality.js';
import { settings } from './settings.js';
import { AMBIENT } from './sectors.js';
import { documentFor } from './documents.js';
import { createDirector, AFTERMATH } from './ai/director.js';
import { compressorRefill } from './hull.js';
import { facility as facilityMem, saveFacility, recordSurvey, surveyMem } from './memory.js';
import { createObserver, stepObserver, placeObserver, choosePerch } from './ai/observer.js';
import { driftStage, sideWord, OPPOSITE, pickPassed } from './ai/driftfx.js';
import { zoneAt, createZoneTracker } from './audio/zones.js';
import { ventRoute, ventCells } from './audio/vents.js';
import { chooseClosure } from './ai/corridor.js';
import { planDrains, planEntrySteps, serviceRuns, serviceSpace } from './architecture.js';
import { tickChapter, allows as chapterAllows, floorAfter } from './chapterbeats.js';
import { reservation, sevenMark, CREW_ON_BOARD, crewOnMark } from './expected.js';
import { zoneOf, planSlide, SLIDE_RULE, SLIDE_NAME, DEAD_END_HURT, SLIDE_TINT } from './rides.js';
import { SMILER, smilerStep, smilerMay, PARTYGOER, PARTY_LINES, partyStep, partyShot, partyHere, LORE_RULE } from './ai/lore.js';
import { RING_TIMES, ringSpot, mayHappen as wrongWaterMay } from './ai/wrongwater.js';
import { lightFor, isFailing } from './render/lightstyle.js';
import { noteClaim, noteReading } from './fieldnotes.js';
import { reflectionMode, delayedPose, trimHistory, turnUnder, tiltFor, LAG_SECONDS, SEE_RANGE, LEFT_BEHIND } from './ai/reflection.js';
import { chooseDirective, judge as judgeDirective, BUDDY, countWord, nextTrust, placeName, createLearning } from './ai/attendant.js';
import { plan as planFinds, collect as collectFind, headcountLine } from './collectibles.js';
import { planColumns, pushOutOfColumns, columnBlocks, planArches, CORNER_R, planPoolCorners, edgeTrims, trimmedEdge, cornerPoint, onCorner, cornerAxes, cornerWallGeometry, cornerCapGeometry } from './poolrooms.js';
import { showModal, hideModal } from './ui.js';
import { moves as waterMoves, gaugeLine, head as waterHead, surfaceOffset, arrivalLine } from './flow.js';

/** Machines whose setting changes the way out: [title, option A, option B] with [label, routeMod, toast]. */
const ROUTE_CHOICES = {
  water: ['Raise or drain?', ['RAISE THE POOL · fast, flooded outlet', 'flooded', 'THE OUTLET WILL BE FLOODED · FAST, DEEP, THINGS IN IT'], ['DRAIN THE SIDE CHANNEL · slow, exposed outlet', 'drained', 'THE OUTLET WILL BE EXPOSED · SLOW, SHALLOW, SUPPLIES ON THE LEDGES']],
  // The Closed Wave Pool: which half of the escape is dangerous. A safer walk back, or a safer raft.
  divert: ['Safer walk back, or safer raft?', ['DRAIN THE BASIN INTO THE EXIT CHANNEL · walk back across the dry floor · the raft rides out on the discharge: fast and rough', 'drained', 'THE BASIN IS EMPTYING · DRY WALK BACK · ROUGH EXIT'], ['KEEP IT CIRCULATING · OPEN THE BYPASS · the basin stays deep and moving between you and the dock · the raft rides out calm', 'bypass', 'THE BYPASS IS OPEN · WET WALK BACK · CALM EXIT']],
};

/** What the stop is for. Every kind restores or reroutes the raft; every kind opens the way on. */
const DOCK = {
  power: { item: 'power cell', sign: 'SERVICE GATE\nCIRCUIT 3', machine: 'SERVICE PANEL', verb: 'restoring the circuit', hold: 5,
    find: 'Find the power cell. Restore the service gate. Return to the raft.', carry: 'Bring the power cell to the service panel.' },
  repair: { item: 'compressor fitting', sign: 'COMPRESSOR\nSERVICE AIR · GATE 3', machine: 'COMPRESSOR', verb: 'priming the compressor', hold: 5,
    find: 'Repair stop. Find a fitting for the compressor: it refills the raft and powers the gate back onto the slide.', carry: 'Fit it to the compressor.' },
  water: { item: 'pump fuse', sign: 'POOL PUMP\nRAISE LEVEL', machine: 'POOL PUMP', verb: 'raising the holding pool', hold: 5,
    find: 'Water-control stop. Find the pump fuse and raise the holding pool so the raft can reach the high outlet.', carry: 'Bring the fuse to the pool pump.' },
  retrieval: { item: 'power cell', sign: 'SERVICE GATE\nCIRCUIT 3', machine: 'SERVICE PANEL', verb: 'restoring the circuit', hold: 5,
    find: 'Restore the service gate. A supply container fell onto the deck somewhere: worth the detour.', carry: 'Bring the power cell to the service panel.' },
  divert: { item: 'pressure key', sign: 'WAVE GENERATOR\nPRESSURE · DIVERT', machine: 'WAVE GENERATOR', verb: 'diverting pressure', hold: 6,
    find: 'Find the pressure key in the changing rooms (west). Pump control is north, across the basin or round the gallery. Decide where the water goes.', carry: 'Take the key to pump control (north): across the basin, or round the gallery under the lamp.' },
  winch: { item: 'winch handle', sign: 'GATE WINCH\nHAND OPERATED', machine: 'GATE WINCH', verb: 'winching the gate up', hold: 8,
    find: 'Winch stop. The gate collapsed behind the raft. Find the winch handle, then winch it up while the crew holds them off.', carry: 'Fit the handle to the winch.' },
};

const CELL = 4;
const FOV = 74;
// The generated lifeguard tower at its own proportions: total height so its seat sits at 3.7 m.
const TOWER_H = 4.45, TOWER_ASPECT = 1;
const EYE = 1.65;
const POOL = -0.65;
const DEEP = -2.2;
const RADIUS = 0.45;
const UP = [0, 1, 0];
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const CURRENT = { '>': [1, 0], '<': [-1, 0], '^': [0, -1], v: [0, 1] };
const WATERISH = new Set(['~', 'u', 'L', 'f', 'R', 'r', '>', '<', '^', 'v']);

export function createExplore(canvas, state, sector, events, opts = {}) {
  const rules = sector.explore || {};
  const random = rng(2000 + sector.index * 17 + state.attempt * 3 + (state.seed || 0));
  // Decoration (the cold shiver in the view) has its own seeded stream, apart from the one that builds the map.
  const decor = rng(0x7a11 + sector.index * 131 + state.attempt * 17 + (state.seed || 0));
  const rows = sector.map;
  const H = rows.length, W = rows[0].length;
  const key = state.sectorKey;
  const drained = !!state.drained?.[key];
  const powered = () => !!state.power?.[key];
  const dockItem = (state.ride?.items || []).find((it) => it.type === 'pool' && it.dock);
  const dockKind = DOCK[dockItem?.dock?.kind] ? dockItem.dock.kind : 'power';
  const K = DOCK[dockKind];
  const grid = rows.map((row) => [...row]);
  const find = (ch) => {
    const out = [];
    grid.forEach((row, z) => row.forEach((c, x) => c === ch && out.push([x, z])));
    return out;
  };
  // Authored landmarks stay; which candidate is used varies by run.
  const choose = (ch, keepAs) => {
    const list = find(ch);
    const keep = list.length ? list[Math.floor(random() * list.length)] : null;
    for (const [x, z] of list) if (keep && (x !== keep[0] || z !== keep[1])) grid[z][x] = keepAs;
    return keep;
  };
  const cellP = choose('P', '.');
  const cellU = choose('u', '~');
  choose('L', '~'); // the Lifeguard's tower stands somewhere different each expedition
  const at = (x, z) => (z < 0 || z >= H || x < 0 || x >= W ? '#' : grid[z][x]);
  const cellOf = (x, z) => [Math.floor(x / CELL), Math.floor(z / CELL)];
  const center = (x, z) => [x * CELL + CELL / 2, 0, z * CELL + CELL / 2];
  // Facility state: under the emergency lighting circuit one wall is a doorway. Nothing animates; the light
  // changes and the room is simply different. eCell is that wall; emergency is which circuit is live.
  let emergency = false, eCell = null;
  // Power loss: the relay trips if it is thrown too often. No fixtures, no strips, no lit signs, until the breaker
  // is reset at the relay. The architecture stays as it was when the power went.
  let blackout = false, resetT = 0;
  let lastWedges = [], eyeExposure = 1, lastEnv = null;
  const signParts = [];
  const isWall = (x, z) => at(x, z) === '#' && !(emergency && eCell && x === eCell[0] && z === eCell[1]);

  // Mutable world state
  let highWater = false; // floating bridge raised
  let pumpOn = true; // currents
  let lagoonLevel = 0; // rooftop: 0 low, 1 mid, 2 high
  let waveT = 0;
  let waveOn = false;
  let keypadOpen = false;
  let gateOpen = false;
  /** A door the Attendant really has locked (ai/attendant.js): [x, z] while it holds, otherwise null. */
  let lockCell = null;
  const lockedHere = (x, z) => !!lockCell && lockCell[0] === x && lockCell[1] === z;
  /** A corridor tiled over at high Drift (ai/corridor.js): [x, z] while it stands, otherwise null. */
  let closedCell = null;
  const closedHere = (x, z) => !!closedCell && closedCell[0] === x && closedCell[1] === z;
  let sensorRevealed = false;
  // The Closed Wave Pool: once the crew chooses, the basin is drained (dry floor) or kept circulating (a current).
  let basin = 'full', basinLevel = -0.05;
  let basinC = null;
  const basinCentre = () => basinC ||= (() => { const cs = find('~').map(([x, z]) => center(x, z)); return cs.reduce((a, c) => add(a, scale(c, 1 / cs.length)), [0, 0, 0]); })();
  // The head of water (flow.js) stands the dock's ordinary water a few centimetres higher or lower than its normal line.
  const headHere = waterHead(waterMoves(state, key)), headLift = surfaceOffset(headHere);
  const surface = (x, z) => (rules.reflection && WATERISH.has(at(x, z)) ? [-0.45, -0.2, -0.05][lagoonLevel] : -0.05 + headLift);
  const isWater = (x, z) => {
    const c = at(x, z);
    if (basin === 'drained' && (c === '~' || c === 'u' || c === 'L')) return false;
    if (WATERISH.has(c)) return true;
    if (c === 'd') return !drained;
    if (c === 'w') return waveOn;
    return false;
  };
  const floorTop = (x, z) => {
    const c = at(x, z);
    if (c === 'x') return DEEP;
    if (c === 'B') return highWater ? 0.07 : DEEP;
    if (c === 'y') return 0.6; // the raised maintenance gallery
    if (WATERISH.has(c) || c === 'd') return POOL;
    return 0;
  };
  const blocked = (x, z) => {
    const c = at(x, z);
    if (c === '#') return isWall(x, z);
    return c === 'x' || c === 'o' || (c === 'B' && !highWater) || (c === 'K' && !keypadOpen) || (c === 'G' && !gateOpen) || lockedHere(x, z) || closedHere(x, z);
  };
  // Rounded pool corners (poolrooms.js), placed with the parts below: their quarter round of deck is dry footing.
  let poolCorners = [];
  const inWaterAt = (px, pz) => isWater(...cellOf(px, pz)) && !(poolCorners.length && onCorner([px, 0, pz], poolCorners, CELL));

  // ---------- Parts ----------
  // Rooms that stand in water (the tidal hall, the wave pool's basin) are damper: more stain and drip on the tile.
  const map = tileTexture(sector, { flooded: rules.waves ? 0.7 : rules.basin ? 0.4 : 0 });
  const tileMat = { color: [1, 1, 1], metallic: 0, roughness: 0.22, map, normalMap: tileNormal(), normalScale: [1, 1], boxMapScale: 0.5 };
  // Generated surfaces (surfaces.js): stained acoustic ceiling tiles overhead, aqua pool tile under the water.
  const ceilingMat = { color: [0.92, 0.92, 0.9], metallic: 0, roughness: 0.85, map: genSurface('ceiling'), boxMapScale: 0.3 };
  // The caustic net is on the pool floor itself as light (an emissive map): the water's refraction shows only what is
  // opaque, so this is the copy you see from the deck. Its strength follows the hall's lights (drawCaustics).
  const CAUSTIC_GLOW = rules.openSky ? 0.8 : 0.42;
  const poolFloorMat = { color: [0.9, 0.95, 0.95], metallic: 0, roughness: 0.25, map: genSurface('aqua'), boxMapScale: 0.45, emissiveMap: causticTexture(), emissiveColor: [0.85, 1, 0.98], emission: CAUSTIC_GLOW };
  // The landing you dock at is a wet concrete service slab, not tile (generated surface).
  const landingMat = { color: [0.9, 0.9, 0.88], metallic: 0, roughness: 0.35, map: genSurface('concrete'), boxMapScale: 0.4 };
  const [landX, landZ] = find('D')[0];
  // Brushed stainless for rails and ladders: the anisotropic lobe stretches highlights along the grain.
  const stainless = { color: [0.75, 0.77, 0.76], metallic: 0.9, roughness: 0.3, anisotropy: 0.6 };
  const lampColor = linear(sector.lamp);
  const slab = box(0, 1);
  const copingLip = cylinder(16, 0, 1);
  const copingMat = { color: [0.86, 0.84, 0.78], metallic: 0, roughness: 0.5 };
  const ball = sphere(28, 18);
  const plane = quad();
  const parts = [];
  const P = (name, geometry, material) => {
    const p = { name, geometry, matrix: new Float32Array(16), material };
    parts.push(p);
    return p;
  };
  // A generated model (props.js) as a part, or null while it loads: callers keep their primitive stand-in.
  const M = (name, label, extra) => { const p = modelPart(name, label, extra); if (p) parts.push(...p.group); return p; };
  const glow = (color, emission, extra = {}) => ({ color, metallic: 0, roughness: 1, emission, emissiveColor: color, ...extra });
  const dark = (c = [0.02, 0.02, 0.02]) => ({ color: c, metallic: 0.2, roughness: 0.6 });
  // Refractive water (waterlook.js): the sheet is blended, so the pool floor shows through it, darkened by its
  // real depth below the surface (Beer-Lambert per colour channel) and lifted toward the water colour by turbidity.
  // A Fresnel reflection takes over at grazing angles. Depth reads by colour: shallow tile, aqua, teal, then dark.
  const optics = waterOptics(sector);
  const waterMat = () => ({ tag: 'water', color: optics.scatter, metallic: 0.1, roughness: 0.06, emission: rules.uv ? 0.05 : 0.06, emissiveColor: optics.scatter, alphaMode: 'blend', opacity: 0.55, absorption: optics.absorption, turbidity: optics.turbidity });
  const facing = (part, pos, normal, w, h) => writeBasis(part.matrix, pos, normalize(cross(scale(normal, -1), UP)), UP, normal, w, h, 1);
  const wallH = rules.openSky ? 1.4 : 5;
  const hash = (a, b) => {
    const v = Math.sin(a * 127.1 + b * 311.7 + sector.index * 74.7) * 43758.5453;
    return v - Math.floor(v);
  };

  let vignetteExtra = null;
  const wallParts = new Map();
  const waterParts = [];
  const tidal = [];
  const lamps = [];
  // Ceiling vents (audio/vents.js): a dark grille over about one dry floor cell in eight. The ducts behind them carry sound.
  const vents = ventCells(find('.'), { ok: (x, z) => !rules.openSky && !isWall(x, z), seed: (x, z) => hash(x + 17, z + 31) })
    .map(([x, z]) => { const c = center(x, z); const g = P(`Vent ${x},${z}`, slab, { color: [0.1, 0.11, 0.11], metallic: 0.6, roughness: 0.5, emission: 0.02 });
      writeYaw(g.matrix, [c[0] + 1.1, wallH - 0.015, c[2] - 1.1], 0, 0.7, 0.03, 0.5); return [c[0] + 1.1, wallH - 0.1, c[2] - 1.1]; });
  for (let z = 0; z < H; z++) {
    for (let x = 0; x < W; x++) {
      const c = center(x, z);
      if (isWall(x, z)) {
        if (DIRS.some(([dx, dz]) => !isWall(x + dx, z + dz))) { const wp = P(`Wall ${x},${z}`, slab, tileMat); writeYaw(wp.matrix, [c[0], wallH / 2 - 0.5, c[2]], 0, CELL, wallH + 1, CELL); wallParts.set(`${x},${z}`, wp); }
        continue;
      }
      const ch = at(x, z);
      if (ch === 'o') {
        // An observation window: tiled below and above, wired glass between. You see through it; you can't pass.
        writeYaw(P(`Window sill ${x},${z}`, slab, tileMat).matrix, [c[0], 0.5, c[2]], 0, CELL, 1.0, CELL);
        writeYaw(P(`Window head ${x},${z}`, slab, tileMat).matrix, [c[0], (2.6 + wallH) / 2, c[2]], 0, CELL, wallH - 2.6, CELL);
        writeYaw(P(`Observation glass ${x},${z}`, slab, { color: [0.75, 0.85, 0.85], metallic: 0, roughness: 0.12, transmission: 0.92, ior: 1.52, thickness: 0.01, attenuationColor: [0.7, 0.85, 0.8], attenuationDistance: 0.4 }).matrix, [c[0], 1.8, c[2]], 0, 0.06, 1.6, CELL * 0.9);
        continue;
      }
      const top = ch === 'B' ? DEEP : floorTop(x, z);
      // Under the water the floor is the saturated aqua pool tile; dry floor stays the sector's tile.
      writeYaw(P(`Floor ${x},${z}`, slab, top < 0 || WATERISH.has(ch) ? poolFloorMat : x === landX && z === landZ ? landingMat : tileMat).matrix, [c[0], top > 0 ? (top - 0.5) / 2 : top - 0.25, c[2]], 0, CELL, top > 0 ? top + 0.5 : 0.5, CELL);
      // The gallery's open edge over the basin: a low tiled parapet with a steel rail you can see and shoot over.
      if (ch === 'y') for (const [dx, dz] of DIRS) {
        const n = at(x + dx, z + dz);
        if (n !== '~' && n !== 'u' && n !== 'L') continue;
        writeYaw(P(`Gallery parapet ${x},${z}`, slab, tileMat).matrix, [c[0] + dx * (CELL / 2 - 0.08), top + 0.25, c[2] + dz * (CELL / 2 - 0.08)], 0, dx ? 0.16 : CELL, 0.5, dz ? 0.16 : CELL);
        writeYaw(P(`Gallery rail ${x},${z}`, slab, stainless).matrix, [c[0] + dx * (CELL / 2 - 0.08), top + 0.95, c[2] + dz * (CELL / 2 - 0.08)], 0, dx ? 0.05 : CELL, 0.05, dz ? 0.05 : CELL);
      }
      if (WATERISH.has(ch) || ch === 'x' || ch === 'B' || (ch === 'd' && !drained)) waterParts.push({ part: P(`Water ${x},${z}`, slab, waterMat()), x, z });
      if (ch === 'w') tidal.push({ part: P(`Tide ${x},${z}`, slab, waterMat()), x, z });
      if (ch === 'd' && drained) writeYaw(P(`Marking ${x},${z}`, slab, glow([1, 0.8, 0.2], 0.3, { color: [0.9, 0.75, 0.15], roughness: 0.6 })).matrix, [c[0], POOL + 0.01, c[2]], 0, 0.35, 0.02, CELL * 0.8);
      if ((x + z) % 2 === 0 && !rules.openSky) {
        // Each kind of space has its own light (render/lightstyle.js), read from the same zones as the reverb.
        const style = lightFor(zoneAt(x, z, { open: (a, b) => at(a, b) !== '#', water: isWater }), lampColor);
        const lamp = P(`Lamp ${x},${z}`, slab, glow(style.color, 9));
        // The fixture housing (CC0 mounted fluorescent lights) stays up whether the tube is lit, flickering or dead.
        const fixture = M('fluorescent', `Light fixture ${x},${z}`);
        if (fixture) placeModel(fixture, [c[0], wallH - model('fluorescent').size[1] - 0.01, c[2]], 0);
        lamps.push({ part: lamp, pos: [c[0], wallH - 0.4, c[2]], x, z, dark: hash(x, z) < (rules.dark || 0), broken: 0, flicker: hash(z, x), on: false, level: 0, fixture: !!fixture, style });
      }
    }
  }
  if (!rules.openSky) writeYaw(P('Ceiling', slab, ceilingMat).matrix, [(W * CELL) / 2, wallH + 0.25, (H * CELL) / 2], 0, W * CELL, 0.5, H * CELL);
  // Entry steps (architecture.js), planned here because a rounded corner never takes an edge that has a flight.
  const entrySteps = planEntrySteps(grid.map((r) => r.join('')));
  // Rounded corners: where a pool's two edges meet the deck, the deck curves round into the pool (poolrooms.js). The
  // straight ledges and lips stop where the curve begins; the curve is one tiled wall shape and one coping cap shape
  // for every corner, so all of it adds two batches.
  const poolCell = (x, z) => !isWall(x, z) && floorTop(x, z) < 0 && at(x, z) !== 'B';
  const deckCell = (x, z) => !isWall(x, z) && floorTop(x, z) === 0 && at(x, z) !== 'B';
  poolCorners = planPoolCorners({ W, H, pool: poolCell, deck: deckCell,
    skip: (x, z, a, c) => entrySteps.some(({ at: [sx, sz], deck: [dx, dz] }) => sx === x && sz === z && ((dx === a && dz === 0) || (dx === 0 && dz === c))) });
  const trims = edgeTrims(poolCorners);
  const cornerWall = cornerWallGeometry(), cornerCap = cornerCapGeometry();
  for (const k of poolCorners) {
    const [kx, kz] = cornerPoint(k, CELL), ax = cornerAxes(k), depth = -floorTop(k.x, k.z);
    writeBasis(P(`Corner wall ${k.x},${k.z},${k.a},${k.c}`, cornerWall, tileMat).matrix, [kx, 0, kz], ax.x, UP, ax.z, 1, depth, 1);
    writeBasis(P(`Corner cap ${k.x},${k.z},${k.a},${k.c}`, cornerCap, copingMat).matrix, [kx, 0, kz], ax.x, UP, ax.z, 1, 1, 1);
  }
  // Ledges where a pool meets dry floor.
  for (let z = 0; z < H; z++) for (let x = 0; x < W; x++) {
    const top = floorTop(x, z);
    if (isWall(x, z) || top >= 0 || at(x, z) === 'B') continue;
    for (const [dx, dz] of DIRS) {
      if (isWall(x + dx, z + dz) || floorTop(x + dx, z + dz) < 0 || at(x + dx, z + dz) === 'B') continue;
      const c = center(x, z);
      // Cut back where a rounded corner takes over; the shift runs along the edge (z for an edge facing along x).
      const { length: run, shift } = trimmedEdge(CELL, trims.get(`${x},${z},${dx},${dz}`));
      const cx = c[0] + (dz ? shift : 0), cz = c[2] + (dx ? shift : 0);
      writeYaw(P(`Ledge ${x},${z},${dx},${dz}`, slab, tileMat).matrix, [cx + dx * (CELL / 2 - 0.12), top / 2, cz + dz * (CELL / 2 - 0.12)], 0, dx ? 0.24 : run, -top, dz ? 0.24 : run);
      // Coping where the pool meets the deck: a pale stone cap on the deck edge and a rounded bullnose lip that
      // overhangs the water. One slab and one cylinder shape for every edge, so all of it draws as two batches.
      if (floorTop(x + dx, z + dz) !== 0) continue;
      const along = [dz, 0, dx], into = [dx, 0, dz];
      writeBasis(P(`Coping ${x},${z},${dx},${dz}`, slab, copingMat).matrix, [cx + dx * (CELL / 2 + 0.16), 0.0125, cz + dz * (CELL / 2 + 0.16)], into, [0, 1, 0], along, 0.32, 0.025, run);
      writeBasis(P(`Coping lip ${x},${z},${dx},${dz}`, copingLip, copingMat).matrix, add([cx + dx * CELL / 2, 0, cz + dz * CELL / 2], [-dx * 0.02, -0.005, -dz * 0.02]), into, along, [0, 1, 0], 0.045, run, 0.045);
    }
  }
  // Entry steps (architecture.js): every pool big enough to wade has a flight of two tiled steps down from the deck
  // on a straight stretch of edge, with a brushed-steel handrail either side curving from the deck into the water.
  // Built from the slab and the coping's cylinder with the sector tile and plain steel: no new shapes or shaders, so no new batches.
  const STEP_W = 2.2, STEP_D = 0.42, STEP_TOPS = [-0.2, -0.42];
  // Polished steel without the anisotropic layer, so the rails ride in the coping lip's batch.
  const railMat = { color: [0.78, 0.8, 0.79], metallic: 0.9, roughness: 0.28 };
  for (const { at: [x, z], deck: [dx, dz] } of entrySteps) {
    const c = center(x, z), along = [dz, 0, dx], into = [-dx, 0, -dz];
    const edge = [c[0] + dx * CELL / 2, 0, c[2] + dz * CELL / 2];
    STEP_TOPS.forEach((top, k) => {
      const mid = add(edge, scale(into, STEP_D * (k + 0.5)));
      // Each step stands on the pool floor, so its riser is the tile face you see from the water.
      writeBasis(P(`Entry step ${x},${z}.${k}`, slab, tileMat).matrix, [mid[0], (top + POOL) / 2, mid[2]], into, [0, 1, 0], along, STEP_D, top - POOL, STEP_W);
    });
    for (const sg of [-1, 1]) {
      const off = scale(along, sg * (STEP_W / 2 + 0.12));
      const deckFoot = add(add(edge, off), scale(into, -0.55)), lowFoot = add(add(edge, off), scale(into, STEP_D * 2 - 0.1));
      const deckTop = [deckFoot[0], 0.9, deckFoot[2]], lipTop = [edge[0] + off[0], 0.95, edge[2] + off[2]], lowTop = [lowFoot[0], STEP_TOPS[1] + 0.85, lowFoot[2]];
      writeSegment(P(`Step rail post ${x},${z},${sg}`, copingLip, railMat).matrix, [deckFoot[0], 0, deckFoot[2]], deckTop, 0.024);
      writeSegment(P(`Step rail ${x},${z},${sg}`, copingLip, railMat).matrix, deckTop, lipTop, 0.024);
      writeSegment(P(`Step rail down ${x},${z},${sg}`, copingLip, railMat).matrix, lipTop, lowTop, 0.024);
      writeSegment(P(`Step rail foot ${x},${z},${sg}`, copingLip, railMat).matrix, lowTop, [lowFoot[0], POOL, lowFoot[2]], 0.024);
    }
  }
  /** The top of an entry step under a point, or -Infinity when there is none: you climb the steps, not wade through. */
  const stepTop = (p) => {
    for (const { at: [x, z], deck: [dx, dz] } of entrySteps) {
      const c = center(x, z), into = (c[0] + dx * CELL / 2 - p[0]) * dx + (c[2] + dz * CELL / 2 - p[2]) * dz;
      const side = Math.abs((p[0] - c[0]) * dz + (p[2] - c[2]) * dx);
      if (into >= 0 && into < STEP_D * STEP_TOPS.length && side <= STEP_W / 2) return STEP_TOPS[Math.floor(into / STEP_D)];
    }
    return -Infinity;
  };
  // Depth markings on pool walls. The Blacklight Pavilion's keypad code is painted here.
  const code = [1 + Math.floor(random() * 9), Math.floor(random() * 10), Math.floor(random() * 10)];
  const markings = find('n').map(([x, z], i) => {
    const wd = DIRS.find(([dx, dz]) => isWall(x + dx, z + dz)) || [0, -1];
    const c = center(x, z);
    const pos = [c[0] + wd[0] * (CELL / 2 - 0.04), 1.6, c[2] + wd[1] * (CELL / 2 - 0.04)];
    const part = P(`Depth marking ${i}`, plane, { ...signMaterial(`${['I', 'II', 'III'][i] || 'IV'} · ${code[i] ?? 0}`, rules.uv ? 'uv' : 'depth', rules.uv ? 2 : 0.4, 256, 128), doubleSided: true });
    return { part, pos, normal: [-wd[0], 0, -wd[1]] };
  });
  const uvArrows = rules.uv && cellP ? Array.from({ length: 6 }, (_, i) => ({ part: P(`UV arrow ${i}`, slab, glow([0.8, 0.5, 1], 3)) })) : [];

  // The moored raft at the dock
  const [dx0, dz0] = find('D')[0];
  const dockC = center(dx0, dz0);
  const dockWall = DIRS.find(([dx, dz]) => isWall(dx0 + dx, dz0 + dz)) || [-1, 0];
  const raftPos = [dockC[0] + dockWall[0] * 0.8, 0.05, dockC[2] + dockWall[1] * 0.8];
  writeBasis(P('Moored raft', torus(0.3, 48, 16), { color: [0.75, 0.32, 0.12], metallic: 0, roughness: 0.6, map: genSurface('pvc'), boxMapScale: 1.6 }).matrix, raftPos, [1, 0, 0], [0, 0, -1], UP, 1.05, 1.05, 1.3);
  writeYaw(P('Tether post', cylinder(16, 0.05, 1), { color: [0.75, 0.6, 0.15], metallic: 0.6, roughness: 0.4 }).matrix, [dockC[0] - dockWall[0] * 0.6, 0.6, dockC[2] - dockWall[1] * 0.6], 0, 0.08, 1.2, 0.08);

  // ---------- Pool drains (generated model): main drains in the basin floor, an overflow grate along every deck edge ----------
  // Sunk so only the slotted top shows; the drained basin shows them plainly.
  if (model('drain')) {
    const dm = model('drain'), sink = (h) => 0.008 - h;
    // Every pool has main drains, about one for eight cells, spread over it (architecture.js).
    for (const [x, z] of planDrains(grid.map((r) => r.join('')))) {
      const g = M('drain', `Main drain ${x},${z}`), h = 0.07;
      placeModel(g, add(center(x, z), [0, floorTop(x, z) + sink(h), 0]), 0, h, 0.55 / (dm.size[0] * h / dm.size[1]));
    }
    for (const [x, z] of find('.')) for (const [dx, dz] of DIRS) {
      if (at(x + dx, z + dz) !== '~') continue;
      // Along the edge: the grate's width runs with the coping, its depth is a narrow gutter.
      // Cut back with the pool edge it runs beside where that edge ends in a rounded corner (the gutter stops at the curve).
      const g = M('drain', `Overflow grate ${x},${z},${dx},${dz}`), h = 0.05, k = h / dm.size[1];
      const tr = trims.get(`${x + dx},${z + dz},${-dx},${-dz}`), { length: run, shift } = trimmedEdge(CELL, tr), len = tr ? run - 0.2 : CELL * 0.9;
      placeModel(g, add(center(x, z), [dx * (CELL / 2 - 0.2) + (dz ? shift : 0), sink(h), dz * (CELL / 2 - 0.2) + (dx ? shift : 0)]), Math.atan2(dx, dz), h, [len / (dm.size[0] * k), 0.2 / (dm.size[2] * k)]);
    }
  }
  // ---------- Service pipes (architecture.js): every machine that works the water has a pipe run to the water it serves ----------
  // Under the ceiling from the machine to the nearest pool edge, dropping at each end: down to the machine, and into
  // the pool over the coping. On an open roof it runs along the floor instead. One shape and one material: one batch.
  const pipeGeo = cylinder(12, 0, 1), pipeMat = { color: [0.42, 0.47, 0.46], metallic: 0.7, roughness: 0.45, map: genSurface('metal'), boxMapScale: 0.6 };
  const pipeRuns = serviceRuns(grid.map((r) => r.join(''))).filter((r) => r.run);
  const pipeY = rules.openSky ? 0.09 : wallH - 0.32;
  for (const { machine, run } of pipeRuns) {
    const pts = run.map(([x, z], i) => { const c = center(x, z); return [c[0] + 0.6, pipeY, c[2] + 0.6 * (i % 2 ? 1 : 1)]; });
    pts.forEach((p, i) => { if (i) writeSegment(P(`Service pipe ${machine} ${i}`, pipeGeo, pipeMat).matrix, pts[i - 1], p, 0.07); });
    const first = pts[0], last = pts[pts.length - 1];
    if (!rules.openSky) writeSegment(P(`Service pipe ${machine} drop`, pipeGeo, pipeMat).matrix, first, [first[0], 1.3, first[2]], 0.07);
    // Into the water: over the nearest pool edge and down past the coping.
    const [lx, lz] = run[run.length - 1];
    const dir = DIRS.find(([dx, dz]) => '~ulrfo'.includes(at(lx + dx, lz + dz))) || [0, 0];
    const lip = [last[0] + dir[0] * (CELL / 2 - 0.4), pipeY, last[2] + dir[1] * (CELL / 2 - 0.4)];
    writeSegment(P(`Service pipe ${machine} out`, pipeGeo, pipeMat).matrix, last, lip, 0.07);
    writeSegment(P(`Service pipe ${machine} fall`, pipeGeo, pipeMat).matrix, lip, [lip[0], POOL + 0.2, lip[2]], 0.07);
  }
  // Starting blocks: a row of up to three along one straight edge of the pool, facing the water (generated model).
  if (model('startingBlock')) {
    const edges = find('.').flatMap(([x, z]) => DIRS.filter(([dx, dz]) => at(x + dx, z + dz) === '~').map(([dx, dz]) => ({ x, z, dx, dz })));
    const run = edges.filter((e) => edges.some((f) => f.dx === e.dx && f.dz === e.dz && Math.abs(f.x - e.x) + Math.abs(f.z - e.z) === 1)).sort((a, b) => hash(a.x, a.z) - hash(b.x, b.z))[0];
    if (run) {
      const along = [run.dz, 0, -run.dx], c = center(run.x, run.z);
      [-1, 0, 1].forEach((k, i) => { const g = M('startingBlock', `Starting block ${i + 4}`); placeModel(g, add(c, [run.dx * (CELL / 2 - 0.55) + along[0] * k * 1.2, 0, run.dz * (CELL / 2 - 0.55) + along[2] * k * 1.2]), Math.atan2(run.dx, run.dz), 0.75); });
    }
  }
  // Depth markings on the deck behind the gutter, read from the deck toward the water. One shared material per text,
  // so every marking of a kind draws in one batch.
  {
    const marks = { depth: { ...signMaterial('1.2 M', 'depth', 0.8, 256, 128), doubleSided: true }, dive: { ...signMaterial('NO\nDIVING', 'rule', 0.8, 256, 128), doubleSided: true } };
    let n = 0;
    for (const [x, z] of find('.')) for (const [dx, dz] of DIRS) {
      if (at(x + dx, z + dz) !== '~' || hash(x * 5.3 + dx, z * 2.9 + dz) > 0.34) continue;
      const kind = n++ % 2 ? 'dive' : 'depth';
      writeBasis(P(`Deck marking ${kind} ${x},${z}`, plane, marks[kind]).matrix, add(center(x, z), [dx * (CELL / 2 - 0.75), 0.012, dz * (CELL / 2 - 0.75)]), [-dz, 0, dx], [dx, 0, dz], [0, 1, 0], 0.7, 0.35, 1);
    }
  }
  // Wet-floor signs on the deck, back from the water (CC0 model): a few per map, never two in one cell.
  {
    let n = 0;
    for (const [x, z] of find('.')) {
      const d = DIRS.find(([dx, dz]) => at(x + dx, z + dz) === '~');
      if (!d || n >= 3 || hash(x * 3.7 + 11, z * 1.9) > 0.16) continue;
      const ws = M('wetFloorSign', `Wet floor sign ${n++}`);
      if (ws) placeModel(ws, add(center(x, z), [d[0] * (CELL / 2 - 1.5) + d[1] * 0.8, 0, d[1] * (CELL / 2 - 1.5) + d[0] * 0.8]), Math.atan2(-d[0], -d[1]) + (hash(x, z) - 0.5) * 0.8);
    }
  }
  // One empty wheelchair per map at the pool edge, turned to face the water (CC0 model).
  {
    let best = null, bh = -1;
    for (const [x, z] of find('.')) {
      const d = DIRS.find(([dx, dz]) => at(x + dx, z + dz) === '~');
      const h = d ? hash(x * 1.3 + 5, z * 7.1) : -1;
      if (h > bh) { bh = h; best = [x, z, d]; }
    }
    const wc = best && M('wheelchair', 'Wheelchair');
    if (wc) { const [x, z, d] = best; placeModel(wc, add(center(x, z), [d[0] * (CELL / 2 - 1.1) - d[1] * 0.9, 0, d[1] * (CELL / 2 - 1.1) - d[0] * 0.9]), Math.atan2(d[0], d[1]) + 0.15); }
  }

  // ---------- Dock dressing (CC0 models): an extinguisher on every landing; tools on a maintenance platform ----------
  // The moored raft is pulled up against the dock wall and fills the middle of the landing, so the dressing lines the
  // side wall instead: `row(t, depth)` stands a prop t metres along that wall from the corner, its back on the wall.
  // Past the raft (t > 2.6) the strip is free to full depth; beside it only shallow props fit (depth under 0.55).
  {
    const side = DIRS.find(([a, b]) => a * dockWall[0] + b * dockWall[1] === 0 && isWall(dx0 + a, dz0 + b));
    const nextOk = side && !isWall(dx0 - dockWall[0], dz0 - dockWall[1]) && isWall(dx0 - dockWall[0] + side[0], dz0 - dockWall[1] + side[1]);
    const corner = side && [dockC[0] + (dockWall[0] + side[0]) * CELL / 2, dockC[2] + (dockWall[1] + side[1]) * CELL / 2];
    const yaw = side && Math.atan2(-side[0], -side[1]);
    const row = (t, depth) => [corner[0] - dockWall[0] * t - side[0] * depth, floorTop(dx0, dz0), corner[1] - dockWall[1] * t - side[1] * depth];
    // Stand a model with its back to the side wall, `t` along it, `out` further from the wall, `up` above the floor.
    const put = (name, label, t, { out = 0, up = 0, turn = 0 } = {}) => {
      if (!side || (t > CELL && !nextOk)) return null;
      const p = M(name, label); if (!p) return null;
      const at = row(t, model(name).size[2] / 2 + 0.03 + out); at[1] += up;
      return placeModel(p, at, yaw + turn);
    };
    put('extinguisher', 'Fire extinguisher', 4.6);
    if (dockKind === 'repair') {
      put('rack', 'Parts rack', 0.55);
      put('jerrycan', 'Jerrycan', 1.2, { turn: 0.3 });
      put('pipes', 'Spare pipe sections', 2.0);
      put('toolCart', 'Tool cart', 3.4);
      put('toolChest', 'Tool chest', 3.2, { up: model('toolCart') ? model('toolCart').size[1] : 0, out: 0.1 });
      // Cleaning supplies on the cart beside the chest; a stool and a toolbox in front of it (CC0 models).
      put('jug', 'Chemical jug', 3.75, { up: model('toolCart') ? model('toolCart').size[1] : 0, out: 0.15, turn: -0.4 });
      put('drainCleaner', 'Drain cleaner', 3.92, { up: model('toolCart') ? model('toolCart').size[1] : 0, out: 0.4, turn: 0.5 });
      put('stool', 'Workshop stool', 2.75, { out: 0.75, turn: 0.5 });
      put('toolbox', 'Toolbox', 3.35, { out: 0.8, turn: 0.2 });
      put('broom', 'Broom', 4.15);
      put('generator', 'Generator', 5.45, { turn: -0.1 });
      // A caged lamp hangs from the ceiling over the cart.
      const hl = side && !rules.openSky && M('hangingLight', 'Caged hanging lamp');
      if (hl) { const at = row(3.0, 0.9); at[1] = wallH - model('hangingLight').size[1] - 0.02; placeModel(hl, at, yaw); }
    } else {
      put('bin', 'Bins', 1.0);
      // Equipment crates: two side by side, one on top, the lifeguards' megaphone left on it (CC0 models).
      const ch = model('crate') ? model('crate').size[1] : 0;
      put('crate', 'Equipment crate 0', 2.3, { turn: -0.1 });
      put('crate', 'Equipment crate 1', 2.85, { turn: 0.1 });
      put('crate', 'Equipment crate 2', 2.57, { up: ch, turn: 0.05 });
      put('megaphone', 'Megaphone', 2.57, { up: 2 * ch, turn: 0.9 });
      // A full bin bag, a cardboard box and a searchlight further along (CC0 models).
      put('trashBag', 'Bin bag', 3.5, { turn: 1.3 });
      put('box', 'Cardboard box', 4.05, { turn: -0.2 });
      put('searchlight', 'Searchlight', 5.0, { turn: 0.6 });
    }
  }

  // ---------- The Poolrooms grammar: grid, circle, arch ----------
  // Round tiled columns rise straight out of floor and water; arches stand where a corridor opens into a room.
  const avoidPts = [...'DSPLhlsTKGjmfrgCQR'].flatMap((ch) => find(ch).map(([x, z]) => center(x, z)));
  const columns = rules.openSky ? [] : planColumns({ W, H, at, hash, cell: CELL, avoid: avoidPts, density: 0.3 });
  for (const c of columns) writeYaw(P(`Column ${c.x},${c.z}`, cylinder(28, 0, 1), tileMat).matrix, [c.x, (POOL - 0.1 + wallH) / 2, c.z], 0, c.r, wallH - POOL + 0.1, c.r);
  for (const a of rules.openSky ? [] : planArches({ W, H, at, isWall, limit: 8 })) {
    const ca = center(a.x, a.z), cb = center(a.x + a.dx, a.z + a.dz);
    const mid = [(ca[0] + cb[0]) / 2, 0, (ca[2] + cb[2]) / 2];
    const n = [a.dx, 0, a.dz], t = [a.dz, 0, a.dx];
    const fl = Math.max(floorTop(a.x, a.z), floorTop(a.x + a.dx, a.z + a.dz), 0);
    const R = CELL / 2 - 0.3, spring = fl + 2.3, top = spring + R;
    if (top > wallH - 0.2) continue;
    const piece = (name, off, y, w, h) => writeBasis(P(name, slab, tileMat).matrix, [mid[0] + t[0] * off, y, mid[2] + t[2] * off], t, UP, n, w, h, 0.34);
    piece('Arch header', 0, (top + wallH) / 2, CELL, wallH - top);
    for (const sg of [-1, 1]) {
      piece('Arch pier', sg * (CELL / 2 - 0.15), (fl + spring) / 2, 0.3, spring - fl);
      // The curve, stepped in courses the way tile would be cut.
      for (let k = 0; k < 6; k++) {
        const y0 = spring + (R * k) / 6, y1 = spring + (R * (k + 1)) / 6;
        const w = Math.sqrt(Math.max(0, R * R - (y0 - spring) ** 2));
        piece('Arch course', sg * (w + CELL / 2) / 2, (y0 + y1) / 2, CELL / 2 - w, y1 - y0);
      }
    }
  }
  // The painted room: clouds over the tile grid, three slides into the water, and nobody.
  if (rules.kids) {
    const [kx0, kz0, kx1, kz1] = rules.kids;
    const cloud = { color: [1, 1, 1], metallic: 0, roughness: 0.4, map: genSurface('clouds'), boxMapScale: 0, emission: 0.03, emissiveColor: [0.5, 0.75, 0.95] };
    // Brightly, evenly lit: the one room where every lamp works.
    for (const l of lamps) if (l.x >= kx0 && l.x <= kx1 && l.z >= kz0 && l.z <= kz1) { l.dark = false; l.always = true; }
    let slideCell = null;
    for (let z = kz0; z <= kz1; z++) for (let x = kx0; x <= kx1; x++) {
      if (isWall(x, z)) continue;
      const c = center(x, z);
      for (const [dx, dz] of DIRS) if (isWall(x + dx, z + dz)) {
        facing(P(`Cloud wall ${x},${z},${dx},${dz}`, plane, { ...cloud, doubleSided: true }), [c[0] + dx * (CELL / 2 - 0.03), wallH / 2, c[2] + dz * (CELL / 2 - 0.03)], [-dx, 0, -dz], CELL, wallH);
        if (!slideCell && (WATERISH.has(at(x, z)) || at(x, z) === 'd')) slideCell = { c, d: [dx, dz] };
      }
    }
    if (slideCell) {
      const { c, d } = slideCell;
      const side = [d[1], 0, d[0]];
      [[0.86, 0.12, 0.1], [0.95, 0.8, 0.1], [0.1, 0.62, 0.22]].forEach((col, i) => {
        const o = (i - 1) * 0.62;
        const a0 = [c[0] + d[0] * 1.9 + side[0] * o, 2.3, c[2] + d[1] * 1.9 + side[2] * o];
        const b0 = [c[0] - d[0] * 1.2 + side[0] * o, POOL + 0.5, c[2] - d[1] * 1.2 + side[2] * o];
        const zAx = normalize(sub(b0, a0));
        writeBasis(P(`Painted slide ${i}`, slab, { color: col, metallic: 0, roughness: 0.25 }).matrix, scale(add(a0, b0), 0.5), side, cross(zAx, side), zAx, 0.55, 0.07, distance(a0, b0));
      });
      vignetteExtra = { pos: slideCell.c, cap: '[clouds painted over the tiles. Three slides, red, yellow, green, running into still water. The paint is fresh]' };
    }
  }

  // Power cell and service panel
  const cellPos = cellP ? add(center(...cellP), [0, 0.9, 0]) : null;
  const powerCell = P('Power cell', cylinder(24, 0.1, 2), glow([0.85, 1, 0.35], 4, { color: [0.9, 1, 0.4], roughness: 0.3 }));
  if (cellPos) writeYaw(P('Cell stand', slab, { color: [0.2, 0.22, 0.2], metallic: 0.6, roughness: 0.4 }).matrix, [cellPos[0], 0.3 + floorTop(...cellP), cellPos[2]], 0, 0.8, 0.6, 0.8);
  let hasCell = !!opts.hasCell || powered();
  const [scx, scz] = find('S')[0];
  const sWall = DIRS.find(([dx, dz]) => isWall(scx + dx, scz + dz)) || [1, 0];
  const sC = center(scx, scz);
  const panelPos = [sC[0] + sWall[0] * (CELL / 2 - 0.05), 1.4, sC[2] + sWall[1] * (CELL / 2 - 0.05)];
  const panel = P('Service panel', slab, glow([1, 0.15, 0.1], 1.2, { color: [0.4, 0.06, 0.05], metallic: 0.5, roughness: 0.35 }));
  writeYaw(panel.matrix, panelPos, 0, sWall[0] ? 0.12 : 1.6, 2.2, sWall[1] ? 0.12 : 1.6);
  {
    // Beside the panel: the electrical cabinet that feeds it, a junction box above (CC0 models).
    const along = [sWall[1], 0, -sWall[0]], out = [-sWall[0], 0, -sWall[1]], yaw = Math.atan2(out[0], out[2]);
    const cab = M('utilityBox', 'Electrical cabinet');
    if (cab) placeModel(cab, [panelPos[0] + along[0] * 1.45 + out[0] * 0.25, 0, panelPos[2] + along[2] * 1.45 + out[2] * 0.25], yaw);
    const fa = M('fireAlarm', 'Fire alarm');
    if (fa) placeModel(fa, [panelPos[0] - along[0] * 1.3 + out[0] * (0.02 + model('fireAlarm').size[2] / 2), 1.0, panelPos[2] - along[2] * 1.3 + out[2] * (0.02 + model('fireAlarm').size[2] / 2)], yaw);
    const jb = M('powerBox', 'Junction box');
    if (jb) placeModel(jb, [panelPos[0] - along[0] * 1.3 + out[0] * 0.22, 1.5, panelPos[2] - along[2] * 1.3 + out[2] * 0.22], yaw);
    // A wall clock above the cabinet (CC0 model), hung flat on the wall.
    const ck = M('clock', 'Wall clock');
    if (ck) placeModel(ck, [panelPos[0] + along[0] * 1.45 + out[0] * (0.02 + model('clock').size[2] / 2), 2.3, panelPos[2] + along[2] * 1.45 + out[2] * (0.02 + model('clock').size[2] / 2)], yaw);
    // A security camera high in the corner, watching the panel (CC0 model).
    const cam = M('camera', 'Security camera');
    if (cam) placeModel(cam, [panelPos[0] - along[0] * 1.7 + out[0] * (0.02 + model('camera').size[2] / 2), 3.6, panelPos[2] - along[2] * 1.7 + out[2] * (0.02 + model('camera').size[2] / 2)], yaw + 0.5);
  }
  facing(P('Service sign', plane, { ...signMaterial(K.sign, 'sign', 0.6, 256, 128), doubleSided: true }), add(panelPos, [-sWall[0] * 0.08, 1.6, -sWall[1] * 0.08]), [-sWall[0], 0, -sWall[1]], 1.4, 0.7);

  // Fake shelters: amber beacon, no vent tone.
  const fake = find('F').map(([x, z]) => {
    const wd = DIRS.find(([dx, dz]) => isWall(x + dx, z + dz)) || [0, 1];
    const c = center(x, z);
    const pos = [c[0] + wd[0] * (CELL / 2 - 0.05), 1.4, c[2] + wd[1] * (CELL / 2 - 0.05)];
    // A closed roller shutter (CC0 model), stretched to the opening; the primitive slab stands in until it loads.
    const sh = M('shutter', 'Shelter shutter');
    if (sh) placeModel(sh, [c[0] + wd[0] * (CELL / 2 - 0.22), 0, c[2] + wd[1] * (CELL / 2 - 0.22)], Math.atan2(-wd[0], -wd[1]), 2.8, 1.59);
    else writeYaw(P('Shelter door', slab, { color: [0.15, 0.25, 0.18], metallic: 0.7, roughness: 0.4 }).matrix, pos, 0, wd[0] ? 0.14 : 2, 2.8, wd[1] ? 0.14 : 2);
    writeYaw(P('Shelter beacon', ball, glow([1, 0.65, 0.15], 4)).matrix, add(pos, [-wd[0] * 0.15, 1.9, -wd[1] * 0.15]), 0, 0.22, 0.22, 0.22);
    facing(P('Shelter sign', plane, { ...signMaterial('SHELTER\nPRESSURE SEALED', 'amber', 0.7, 256, 128), doubleSided: true }), add(pos, [-wd[0] * 0.09, 1.7, -wd[1] * 0.09]), [-wd[0], 0, -wd[1]], 1.3, 0.6);
    return { pos, used: false };
  });

  // Pickups and props
  // A retrieval stop: a supply container knocked onto the deck, as far from the raft as the level allows.
  let container = null;
  if (dockKind === 'retrieval') {
    const spots = find('.').filter(([x, z]) => Math.abs(x - dx0) + Math.abs(z - dz0) > 5);
    const c = spots.length ? spots[Math.floor(random() * spots.length)] : null;
    if (c) container = { part: P('Supply container', box(0.08, 2), { color: [0.85, 0.55, 0.12], metallic: 0.3, roughness: 0.5, emission: 0.4, emissiveColor: [1, 0.6, 0.2] }), pos: add(center(...c), [0, 0.45, 0]), taken: false };
  }
  let paddleCool = 0;
  let deathCache = null;
  let surge = null;
  const facility = facilityMem;

  // ---------- Exploration pass: puzzles, architecture, the thread, the crew ----------
  const label = (text, style, pos, normal, w, h, px = 384, py = 160, { drift = true } = {}) => { const part = P(`Sign ${text.slice(0, 12)}`, plane, { ...signMaterial(text, style, 0.8, px, py), doubleSided: true });
    // A second panel for high Drift, where the rule allows one (driftsign.js). It waits hidden in the same place.
    // Signs that are evidence (a reservation, a mark, a staff notice) keep their words: no second panel, and no batch for one.
    const other = drift ? driftSign(text, style, state.band) : null;
    const alt = other ? P(`Drift sign ${signParts.length}`, plane, { ...signMaterial(other, style, 0.8, px, py), doubleSided: true }) : null;
    if (alt) hide(alt);
    signParts.push({ part, style, alt, home: null, text, other });
    return facing(part, pos, normal, w, h);
  };
  const wallSpot = (x, z) => {
    const wd = DIRS.find(([dx, dz]) => isWall(x + dx, z + dz)) || [0, 1];
    const c = center(x, z);
    return { pos: [c[0] + wd[0] * (CELL / 2 - 0.08), 1.7, c[2] + wd[1] * (CELL / 2 - 0.08)], normal: [-wd[0], 0, -wd[1]] };
  };
  const floorCells = find('.').filter(([x, z]) => Math.abs(x - dx0) + Math.abs(z - dz0) > 3);
  // Spread, not clumped: each taken cell keeps 3 cells from the others while the map has room (scatter.js).
  const takenCells = [];
  const takeCell = () => takeSpread(floorCells, takenCells, random, 3);

  // ---------- The lighting circuit ----------
  // A relay on the wall switches the dock between its main lights and the emergency strips. Under emergency
  // light a wall between two rooms is a doorway, with a service cache in it. The dark costs composure.
  const circuit = rules.openSky ? null : (() => {
    const plain = (x, z) => at(x, z) === '.';
    const cands = [];
    for (let z = 1; z < H - 1; z++) for (let x = 1; x < W - 1; x++) {
      if (at(x, z) !== '#' || !wallParts.has(`${x},${z}`)) continue;
      const ew = plain(x - 1, z) && plain(x + 1, z), ns = plain(x, z - 1) && plain(x, z + 1);
      if ((ew || ns) && Math.abs(x - dx0) + Math.abs(z - dz0) > 2) cands.push([x, z, ew ? 1 : 0]);
    }
    const relayCells = find('.').filter(([x, z]) => { const md = Math.abs(x - dx0) + Math.abs(z - dz0); return md >= 2 && md <= 6 && DIRS.some(([ddx, ddz]) => at(x + ddx, z + ddz) === '#'); });
    if (!cands.length || !relayCells.length) return null;
    const [ex, ez, ew] = cands[Math.floor(hash(3.3, 9.1) * cands.length)];
    // The relay is never beside the doorway it opens: you switch it, then go and look.
    const apart = relayCells.filter(([x, z]) => Math.abs(x - ex) + Math.abs(z - ez) >= 3);
    const rcPool = apart.length ? apart : relayCells;
    const rc = rcPool[Math.floor(hash(5.7, 2.2) * rcPool.length)];
    const rs = wallSpot(...rc);
    const c = center(ex, ez);
    const floor = P('Emergency doorway floor', slab, tileMat);
    const trim = { color: linear('#3c3a36'), metallic: 0.3, roughness: 0.7 };
    const along = ew ? [0, 0, 1] : [1, 0, 0]; // the doorway's width runs across the passage
    const frame = [-1, 1].map((k) => ({ part: P('Emergency doorway jamb', slab, trim), pos: [c[0] + along[0] * k * (CELL / 2 - 0.1), wallH / 2, c[2] + along[2] * k * (CELL / 2 - 0.1)], size: ew ? [CELL, wallH, 0.2] : [0.2, wallH, CELL] }));
    const relay = P('Lighting relay', box(0.03, 2), glow(linear('#b19a50'), 1.4, { color: [0.3, 0.3, 0.28], metallic: 0.7, roughness: 0.4 }));
    writeYaw(relay.matrix, [rs.pos[0], 1.35, rs.pos[2]], Math.atan2(rs.normal[0], rs.normal[2]), 0.34, 0.46, 0.1);
    label('LIGHTING\nMAIN · EMERGENCY', 'amber', [rs.pos[0] + rs.normal[0] * 0.02, 1.95, rs.pos[2] + rs.normal[2] * 0.02], rs.normal, 0.7, 0.3, 256, 110);
    const cache = P('Service cache (emergency side)', box(0.06, 2), glow([0.6, 1, 0.8], 0.5, { color: [0.3, 0.36, 0.34], metallic: 0.6, roughness: 0.4 }));
    return { cell: [ex, ez], c, floor, frame, relay, relayPos: [rs.pos[0], 1.35, rs.pos[2]], cache, cacheTaken: false, crossed: false, told: false, switches: 0 };
  })();
  if (circuit) eCell = circuit.cell;
  function setEmergency(v) {
    if (!circuit || v === emergency) return false;
    const [px, pz] = cellOf(player.pos[0], player.pos[2]);
    if (!v && px === eCell[0] && pz === eCell[1]) { hud.toast('NOT WHILE YOU ARE STANDING IN IT'); return false; }
    if (blackout) { sound.wrong(); hud.toast('NO POWER · RESET THE BREAKER AT THE RELAY'); return false; }
    // The relay takes three throws. It warns on the third and trips on the fourth.
    if (circuit.switches >= 3) { setBlackout(true); return false; }
    emergency = v;
    circuit.switches += 1;
    if (circuit.switches === 3) hud.caption('[the relay housing is hot. It will not take another throw]');
    sound.switchOn(); sound.lever();
    if (v) {
      hud.caption(circuit.told ? '[the main lights drop out. Coral strips. The doorway is there again]' : '[the main lights drop out and the emergency strips come up coral. There is a doorway in the wall that was not a doorway]');
      if (!circuit.told) { circuit.told = true; director.omen(0.5, 16); hud.hush(10, followers[0]?.id.toUpperCase() || null, 'That was a wall. I had my hand on it.'); events.ledger?.('changes', `${sector.name}: under emergency light there is a doorway where the main lights show a wall`); }
    } else hud.caption('[the lights come back. The wall is a wall]');
    return true;
  }
  // High Drift: the signs that are allowed to change are about you now. Swapped in place, and only while you are not
  // looking at them (the audit's low-Drift inconsistency): turn back and the sign you just read says something else.
  // Nothing animates. Coming back down works the same way.
  let driftSigns = false, driftSignsTold = false, driftSignT = 0;
  function signSeen(m) {
    const p = [m[12], m[13], m[14]];
    if (angleTo(viewEye, viewDir, p) > 0.75) return false;
    // A sign is on a wall: test the line to a point just in front of it, not into the tile.
    const toEye = normalize(sub(viewEye, p));
    return lineOfSight(viewEye, add(p, scale(toEye, 0.4)));
  }
  function tickDriftSigns() {
    let n = 0;
    for (const s of signParts) {
      if (!s.alt) continue;
      if (driftSigns && !s.home) {
        if (s.part.matrix[13] < -100 || signSeen(s.part.matrix)) continue; // not standing anywhere, or being looked at
        s.home = Float32Array.from(s.part.matrix);
        s.alt.matrix.set(s.home); hide(s.part); n += 1;
      } else if (!driftSigns && s.home) {
        if (signSeen(s.alt.matrix)) continue;
        s.part.matrix.set(s.home); hide(s.alt); s.home = null; n += 1;
      }
    }
    if (driftSigns && n && !driftSignsTold) {
      driftSignsTold = true;
      hud.caption('[the sign you passed has your wristband number on it now. You did not see it change]');
      hud.say(followers[0]?.id.toUpperCase() || 'MARS', 'Don\'t read the signs. Read the map.', 'crew');
      events.ledger?.('changes', `${sector.name}: at high Drift the signs are addressed to you`);
    }
    return n;
  }
  function setDriftSigns(v) { driftSigns = v; return tickDriftSigns(); }
  function setBlackout(v) {
    if (!circuit || v === blackout) return false;
    blackout = v;
    resetT = 0;
    // Lit signs go dark with the power. Blacklight paint was never on the circuit: it is all you can read.
    for (const s of signParts) { s.part.material.emission = v ? (s.style === 'uv' ? 1.4 : 0.02) : 0.8; if (s.alt) s.alt.material.emission = s.part.material.emission; }
    if (v) {
      sound.lever(); sound.duck(4); sound.thump(0);
      hud.caption('[a breaker lets go somewhere in the wall. Everything is out: the fixtures, the strips, the signs]');
      director.omen(0.6, 20);
      if (!circuit.tripped) { circuit.tripped = true; hud.hush(12, followers[0]?.id.toUpperCase() || null, 'Nobody touch anything. Back to the relay.'); events.ledger?.('machinery', `${sector.name}: the lighting relay trips on the fourth throw`); }
    } else {
      circuit.switches = 0;
      sound.switchOn(); sound.pump(0);
      hud.caption(emergency ? '[the breaker holds. The coral strips come back]' : '[the breaker holds. The lights come back]');
      events.award('machine', 'BREAKER RESET');
    }
    return true;
  }
  // Pump sequence (water-control and repair stops): three valves, an order on a diagram at the dock that varies by run.
  // The diagram shows four pumps. You will only ever find three.
  const valvesOn = dockKind === 'water' || dockKind === 'repair';
  const valveOrder = ['A', 'B', 'C'].sort(() => random() - 0.5);
  const pumpValves = valvesOn ? ['A', 'B', 'C'].map((id) => {
    const c = takeCell();
    if (!c) return null;
    const w = wallSpot(...c);
    // The generated gate valve stands on the floor against the wall; its glow says closed (blue) or open (green).
    const mv = M('valve', `Pump valve ${id}`, { emission: 0.05, emissiveColor: [0.3, 0.65, 1] });
    const wheel = mv ? placeModel(mv, [w.pos[0] + w.normal[0] * 0.45, 0, w.pos[2] + w.normal[2] * 0.45], Math.atan2(w.normal[0], w.normal[2]), 1.6) : P(`Pump valve ${id}`, torus(0.1, 32, 10), glow([0.3, 0.65, 1], 1.5, { color: [0.2, 0.5, 1] }));
    if (!mv) writeBasis(wheel.matrix, add(w.pos, scale(w.normal, 0.1)), normalize(cross(w.normal, UP)), UP, w.normal, 0.45, 0.45, 0.45);
    // A hose reel on the wall beside each valve (CC0 model), its back against the tiles.
    const hr = M('hose', `Hose reel ${id}`);
    if (hr) { const al = normalize(cross(w.normal, UP)), off = 0.01 + model('hose').size[2] / 2; placeModel(hr, [w.pos[0] + al[0] * 1.1 + w.normal[0] * off, 0.95, w.pos[2] + al[2] * 1.1 + w.normal[2] * off], Math.atan2(w.normal[0], w.normal[2])); }
    const wl = M('wallLamp', `Valve lamp ${id}`);
    if (wl) placeModel(wl, [w.pos[0] + w.normal[0] * 0.08, 2.35, w.pos[2] + w.normal[2] * 0.08], Math.atan2(w.normal[0], w.normal[2]));
    label(`VALVE ${id}\nPUMP ${'ABC'.indexOf(id) + 1} OF 4`, 'sign', add(w.pos, [0, 0.8, 0]), w.normal, 1, 0.42);
    return { id, pos: w.pos, wheel, open: false };
  }).filter(Boolean) : [];
  let valveStep = 0;
  if (valvesOn) {
    const w = wallSpot(dx0, dz0);
    label(`PRESSURE DIAGRAM\nOPEN IN ORDER: ${valveOrder.join(' → ')}\nPUMPS: 1 2 3 4`, 'rule', add(w.pos, [0, 0.2, 0]), w.normal, 1.6, 0.7, 512, 220);
  }
  // ---------- What the facility remembers (memory.js authored this expedition's variation) ----------
  // The payoff is physical first: the player should notice the contradiction before any caption explains it.
  // Captions only come when you are close and looking at it, and the ledger records only what the crew saw.
  const variant = sector.variant || {};
  const remembered = [];
  const prop = (name, mat, pos, size, yaw = 0) => { const p = P(name, box(0.02, 2), mat); writeYaw(p.matrix, pos, yaw, ...size); return p; };

  // ---------- The service door ----------
  // One ordinary door in every dock, set in a wall away from the raft: teal paint, wired glass, a handle, a
  // keyhole. Omens use it (the handle turns, it opens a crack, water runs from the keyhole) and sometimes
  // something forces it, and a player can hold it shut.
  const door = (() => {
    const [sx0, sz0] = find('S')[0];
    const cands = rules.basin
      ? find('.').filter(([x, z]) => Math.abs(x - sx0) + Math.abs(z - sz0) <= 3 && Math.abs(x - sx0) + Math.abs(z - sz0) >= 1 && DIRS.some(([ddx, ddz]) => isWall(x + ddx, z + ddz)))
      : find('.').filter(([x, z]) => { const md = Math.abs(x - dx0) + Math.abs(z - dz0); return md >= 4 && md <= 10 && DIRS.some(([ddx, ddz]) => isWall(x + ddx, z + ddz)); });
    if (!cands.length) return null;
    const [cx, cz] = cands[Math.floor(random() * cands.length)];
    const w = wallSpot(cx, cz);
    const n = w.normal, t = [n[2], 0, -n[0]];
    const fl = floorTop(cx, cz);
    const hinge = [w.pos[0] - t[0] * 0.45 + n[0] * 0.02, fl, w.pos[2] - t[2] * 0.45 + n[2] * 0.02];
    const teal = { color: [0.95, 0.95, 0.95], metallic: 0.25, roughness: 0.6, map: genSurface('metal'), boxMapScale: 0.9 }; // painted steel, chipped
    // A worn safety-yellow frame and a stencilled sign, so the door reads at a glance in poor light.
    const trim = { color: linear('#b19a50'), metallic: 0.1, roughness: 0.7 };
    for (const [nm, off, size] of [['Door jamb L', -0.5, [0.08, 2.1, 0.06]], ['Door jamb R', 0.5, [0.08, 2.1, 0.06]]]) writeBasis(P(nm, box(0.02, 2), trim).matrix, [w.pos[0] + t[0] * off + n[0] * 0.02, fl + 1.05, w.pos[2] + t[2] * off + n[2] * 0.02], t, UP, n, ...size);
    label('SERVICE · KEEP CLOSED', 'rule', [w.pos[0] + n[0] * 0.03, fl + 2.42, w.pos[2] + n[2] * 0.03], n, 1.0, 0.24, 384, 92);
    writeBasis(P('Door header', box(0.02, 2), trim).matrix, [w.pos[0] + n[0] * 0.02, fl + 2.12, w.pos[2] + n[2] * 0.02], t, UP, n, 1.08, 0.08, 0.06);
    return {
      cell: [cx, cz], n, t, hinge, angle: 0, turn: 0, fl,
      gap: P('Service door opening', box(0, 1), { color: [0.01, 0.012, 0.014], metallic: 0, roughness: 1 }),
      leaf: P('Service door', box(0.02, 2), teal),
      glass: P('Service door wired glass', box(0, 1), { color: [0.12, 0.16, 0.15], metallic: 0.3, roughness: 0.15 }),
      handle: P('Service door handle', cylinder(8, 0.2, 2), { color: [0.55, 0.55, 0.5], metallic: 0.8, roughness: 0.35 }),
      stream: P('Water from the keyhole', cylinder(6, 0, 1), { color: [0.5, 0.6, 0.6], metallic: 0.2, roughness: 0.05, alphaMode: 'blend', opacity: 0.6 }),
      puddle: P('Puddle under the door', cylinder(20, 0, 1), { color: [0.05, 0.07, 0.07], metallic: 0.6, roughness: 0.05 }),
      prints: [0, 1, 2, 3].map((i) => P(`Wet footprint ${i}`, box(0.2, 2), { color: [0.06, 0.07, 0.07], metallic: 0.5, roughness: 0.1 })),
      puddleR: 0, streamT: 0, printsOn: false, forced: null, heldT: 0, reopenAt: 0,
    };
  })();
  function placeDoor() {
    if (!door) return;
    const { n, t, hinge } = door;
    const a = door.angle;
    const d = [t[0] * Math.cos(a) + n[0] * Math.sin(a), 0, t[2] * Math.cos(a) + n[2] * Math.sin(a)];
    const z = cross(d, UP);
    const c = add(hinge, [d[0] * 0.45, 1.0, d[2] * 0.45]);
    writeBasis(door.gap.matrix, add(hinge, [t[0] * 0.45 - n[0] * 0.03, 1.0, t[2] * 0.45 - n[2] * 0.03]), t, UP, n, 0.92, 2.02, 0.01);
    writeBasis(door.leaf.matrix, c, d, UP, z, 0.9, 2.0, 0.05);
    writeBasis(door.glass.matrix, add(c, [-z[0] * 0.03, 0.5, -z[2] * 0.03]), d, UP, z, 0.32, 0.4, 0.01);
    const hp = add(hinge, [d[0] * 0.78 - z[0] * 0.05, 1.0, d[2] * 0.78 - z[2] * 0.05]);
    writeSegment(door.handle.matrix, hp, add(hp, [-d[0] * 0.13 * Math.cos(door.turn), -0.13 * Math.sin(door.turn), -d[2] * 0.13 * Math.cos(door.turn)]), 0.014);
    const keyhole = add(hp, [0, -0.08, 0]);
    if (door.streamT > 0) writeSegment(door.stream.matrix, keyhole, [keyhole[0] - z[0] * 0.08, door.fl + 0.01, keyhole[2] - z[2] * 0.08], 0.008); else hide(door.stream);
    if (door.puddleR > 0) writeBasis(door.puddle.matrix, [keyhole[0] - z[0] * 0.3, door.fl + 0.005, keyhole[2] - z[2] * 0.3], [1, 0, 0], [0, 1, 0], [0, 0, 1], door.puddleR, 0.004, door.puddleR * 0.8); else hide(door.puddle);
    door.prints.forEach((p, i) => {
      if (!door.printsOn) return hide(p);
      const along = 0.5 + i * 0.55, side = (i % 2 ? 0.12 : -0.12);
      writeYaw(p.matrix, add(hinge, [t[0] * (0.45 + side) + n[0] * along, door.fl + 0.004, t[2] * (0.45 + side) + n[2] * along]), Math.atan2(n[0], n[2]), 0.11, 0.004, 0.26);
    });
  }
  const omenFigure = createCrewFigure(P, 'visitor', ' standing at the far lamp', { ...VISITOR_LOOK, jacket: '#5d6461', vest: '#6d4a36' });
  // The Observer (ai/observer.js): tall, still, dressed like staff. It has its own figure so it never steals an omen's.
  const watcherFig = createCrewFigure(P, 'visitor', ' watching from the far end', { ...VISITOR_LOOK, jacket: '#3c4643', vest: '#3c4643', tall: 1.08, broad: 0.9 });
  hideCrewFigure(watcherFig);
  // Your reflection in still water (ai/reflection.js), in your own crew colours. Hidden until you stand at the edge.
  const selfFig = createCrewFigure(P, CREW_LOOK[state.character] ? state.character : 'mars', ' reflected in the water');
  hideCrewFigure(selfFig);
  // Moderate Drift (ai/driftfx.js): a wet floor sign that is somewhere you have already walked. Hidden until then.
  const movedSign = M('wetFloorSign', 'Wet floor sign (somewhere you passed)');
  const hideMoved = () => { if (movedSign) (movedSign.group || [movedSign]).forEach(hide); };
  hideMoved();
  // High Drift: the parts of a doorway that is not there (placed on a wall face when it shows).
  const falseGap = P('False doorway', slab, { color: [0.012, 0.014, 0.016], metallic: 0, roughness: 1, emission: 0.02 });
  const falseLintel = P('False doorway frame', slab, { color: linear('#3c3a36'), metallic: 0.3, roughness: 0.7 });
  hide(falseGap); hide(falseLintel);
  // The tile that closes a corridor at high Drift (ai/corridor.js). Made now, hidden until then.
  const closedWall = P('Drift corridor wall', slab, tileMat);
  hide(closedWall);
  const vestMat = { color: linear('#b46a3c'), metallic: 0, roughness: 0.65 };
  const cupMat = { color: [0.88, 0.88, 0.84], metallic: 0, roughness: 0.4 };
  // The same small details, in the same places relative to a wall: they will be here, and again later.
  const repeatDetails = (w) => {
    const side = normalize(cross(w.normal, UP));
    prop('Missing tile', { color: [0.05, 0.06, 0.06], metallic: 0, roughness: 1 }, add(add(w.pos, scale(side, -1.1)), [0, -0.5, 0]), [0.24, 0.24, 0.03], Math.atan2(w.normal[0], w.normal[2]));
    writeYaw(P('Discarded cup', cylinder(14, 0.05, 1), cupMat).matrix, add(add(w.pos, scale(side, 0.9)), add(scale(w.normal, 0.35), [0, -1.65, 0])), 0, 0.06, 0.1, 0.06);
  };
  if (variant.plaque) {
    // The repair is still there: your tape is still on the handle. The plate credits Crew Seven, twenty years ago.
    const w = wallSpot(dx0, dz0);
    label('PUMP REPAIRED · 2006\nCREDIT: DRAINER CREW SEVEN\nINSPECTION PLATE 14', 'count', add(w.pos, [0.9, -0.3, 0]), w.normal, 1.3, 0.6, 512, 220);
    prop('Fresh tape on the handle', { color: linear('#b19a50'), metallic: 0, roughness: 0.7 }, add(panelPos, [0, -0.35, 0]), [0.32, 0.08, 0.32]);
    repeatDetails(w);
    remembered.push({ pos: add(w.pos, [0.9, -0.3, 0]), cap: '[the plate says Crew Seven repaired this in 2006. The tape on the handle is the tape you wrapped. The wrench marks are yours.]', ledger: `${sector.name}: our repair, credited to Crew Seven in 2006` });
  }
  // ---------- Public and service spaces (architecture.js) ----------
  // A yellow line across the floor wherever the plant around a machine meets public floor, and a STAFF ONLY sign on
  // the nearest wall to the first edge of each machine's plant. One slab and one material: one batch.
  const service = serviceSpace(grid.map((r) => r.join('')));
  const lineMat = { color: [0.85, 0.68, 0.12], metallic: 0, roughness: 0.7, emission: 0.05, emissiveColor: [0.85, 0.68, 0.12] };
  for (const e of service.edges) {
    const a = center(...e.at), dx = e.to[0] - e.at[0], dz = e.to[1] - e.at[1];
    writeYaw(P(`Service line ${e.at}`, slab, lineMat).matrix, [a[0] + dx * (CELL / 2), floorTop(...e.at) + 0.012, a[2] + dz * (CELL / 2)], Math.atan2(dx, dz), CELL * 0.92, 0.01, 0.12);
  }
  const signedAt = [];
  for (const e of service.edges) {
    if (signedAt.some((p) => Math.abs(p[0] - e.at[0]) + Math.abs(p[1] - e.at[1]) <= 3)) continue;
    if (!DIRS.some(([dx, dz]) => isWall(e.at[0] + dx, e.at[1] + dz))) continue;
    signedAt.push(e.at);
    const w = wallSpot(...e.at);
    label('STAFF ONLY\nPLANT ROOM · NO BATHERS', 'amber', add(w.pos, [0, 0.3, 0]), w.normal, 1.1, 0.45, 384, 160, { drift: false });
  }
  // ---------- The facility expected you (expected.js) ----------
  // By the mooring, a reservation for this crew, booked the week Crew Seven went down. On a wall further in, a mark
  // from Crew Seven to one of you by name. Both are read with the beam.
  const hasWall = ([x, z]) => DIRS.some(([dx, dz]) => isWall(x + dx, z + dz));
  const expected = (() => {
    const near = find('.').filter((c) => { const d = Math.abs(c[0] - dx0) + Math.abs(c[1] - dz0); return d >= 1 && d <= 3 && hasWall(c); });
    const far = floorCells.filter(hasWall);
    // Everyone who set out and is still remembered (the followers are made further down, from the same crew).
    const present = ['mars', 'june', 'dez', 'tubs'].filter((id) => !(state.forgotten || []).includes(id));
    const out = { board: null, mark: null };
    if (near.length) {
      const r = reservation({ party: ['mars', 'dez', 'tubs', 'june'], forgotten: state.forgotten || [], zone: zoneOf(sector.id).line });
      const w = wallSpot(...near[0]);
      label(r.text, 'count', add(w.pos, [0, -0.2, 0]), w.normal, 1.4, 0.8, 512, 300, { drift: false });
      out.board = { ...r, pos: add(w.pos, [0, -0.2, 0]), read: false };
    }
    const m = far.length ? sevenMark(sector.index, present) : null;
    if (m) {
      const w = wallSpot(...far[(sector.index * 7 + 3) % far.length]);
      label(m.text, 'count', add(w.pos, [0, -0.4, 0]), w.normal, 1.1, 0.75, 384, 260, { drift: false });
      out.mark = { ...m, pos: add(w.pos, [0, -0.4, 0]), read: false };
    }
    return out;
  })();
  // ---------- The slide (rides.js) ----------
  // A slide mouth built into one wall, its tube climbing to the ceiling. No sign says where it goes; its colour does,
  // as the Poolrooms lore has it. What waits at the landing (balloons for a party room, grins in the dark) is made now
  // and hidden until someone rides.
  const slide = (() => {
    const p = planSlide(grid.map((r) => r.join('')), sector.index);
    if (!p) return null;
    const c = center(...p.mouth), n = [-p.wall[0], 0, -p.wall[1]];
    const back = [c[0] + p.wall[0] * (CELL / 2 - 0.5), 0, c[2] + p.wall[1] * (CELL / 2 - 0.5)];
    const mat = { color: linear(SLIDE_TINT[p.colour]), metallic: 0.1, roughness: 0.35, emission: 0.02 };
    const geo = cylinder(16, 0, 1);
    const top = wallH - 0.25;
    if (p.colour === 'blackwhite') {
      // Black and white bands, a hand's width each way: two materials, alternating up the tube.
      const white = { ...mat, color: linear('#e8e6df') }, bands = 8;
      for (let k = 0; k < bands; k++) writeSegment(P(`Slide tube band ${k}`, geo, k % 2 ? white : mat).matrix, [back[0], 0.75 + (top - 0.75) * k / bands, back[2]], [back[0], 0.75 + (top - 0.75) * (k + 1) / bands, back[2]], 0.42);
    } else writeSegment(P(`Slide tube ${p.colour}`, geo, mat).matrix, [back[0], 0.75, back[2]], [back[0], top, back[2]], 0.42);
    writeSegment(P(`Slide mouth ${p.colour}`, geo, mat).matrix, [back[0], 0.75, back[2]], add([back[0], 0.55, back[2]], scale(n, 0.75)), 0.48);
    if (p.kind === 'loop') {
      // The impossible tube: a full loop overhead with nothing holding it up.
      writeBasis(P('Slide loop', torus(0.12, 40, 12), mat).matrix, [back[0] + n[0] * 1.4, top - 1.2, back[2] + n[2] * 1.4], [n[2], 0, -n[0]], [0, 1, 0], n, 1.2, 1.2, 1.2);
    }
    const t = center(...p.to);
    // A party room: balloons tied to nothing, at the landing. Hidden until someone comes down.
    const balloons = p.kind === 'party' ? [0, 1, 2].map((k) => { const b = P(`Slide balloon ${k}`, sphere(12, 8), { color: linear(k % 2 ? '#d98aa8' : '#b8483f'), metallic: 0, roughness: 0.3 }); writeYaw(b.matrix, [t[0] + (k - 1) * 0.7, 1.6 + k * 0.25, t[2] + 0.9], 0, 0.22, 0.28, 0.22); hide(b); return b; }) : [];
    return { ...p, pos: add([back[0], 0.6, back[2]], scale(n, 0.9)), rides: 0, balloons };
  })();
  function rideSlide() {
    if (!slide) return null;
    slide.rides += 1;
    const t = center(...slide.to);
    const kind = slide.kind;
    if (kind === 'reset') { player.pos[0] = arrivedAt[0]; player.pos[2] = arrivedAt[2]; }
    else if (kind === 'loop' || kind === 'deadend') { player.pos[0] = slide.pos[0]; player.pos[2] = slide.pos[2]; }
    else { player.pos[0] = t[0]; player.pos[2] = t[2]; }
    sound.splash();
    stir(player.pos, 'splash');
    jolt(0.5);
    hud.caption({
      safe: '[the tube spins you twice and lets you out into warm channel water. The raft is right there]',
      reset: '[a long yellow slide that goes on too long. It lets you out at the mooring, where you first stepped off]',
      party: '[it drops you onto tile at the far end. Balloons. Streamers in the water. Something here was waiting for whoever came down]',
      dark: '[pitch black the whole way. You land in deep water you do not recognise, and in the dark there are teeth, smiling]',
      deadend: '[forty metres down the tube stops at a welded cap. You climb back up the way you came, on your elbows]',
      loop: slide.rides > 1 ? '[round again, and out of the same mouth. The tube has no supports. It never did]' : '[it goes round, and round, and lets you out of the mouth you went in by]',
    }[kind]);
    // The party room (lore: Level Fun): balloons, and Partygoers who were waiting for whoever came down.
    if (kind === 'party') { slide.balloons.forEach((b, k) => writeYaw(b.matrix, [t[0] + (k - 1) * 0.7, 1.6 + k * 0.25, t[2] + 0.9], 0, 0.22, 0.28, 0.22)); spawnPartygoer([t[0] + 2.2, 0, t[2] + 0.6]); spawnPartygoer([t[0] - 1.8, 0, t[2] + 1.8]); }
    // Pitch black (lore: Smilers): the dark at the bottom has something smiling in it.
    if (kind === 'dark') { state.drift = Math.min(100, state.drift + 12); landedDark = 30; spawnSmiler([t[0] + 3, 0, t[2] + 2.5]); if (!fomen && lamps.some((l) => !l.broken && distance(l.pos, player.pos) < 22)) startFomen('lights'); }
    if (kind === 'deadend') { state.health = Math.max(1, state.health - DEAD_END_HURT); state.drift = Math.min(100, state.drift + 5); sound.thump?.(0.6); }
    // The crew learn the rule only by riding with you: a crewmate who is here says it, and the ledger keeps it.
    const w = followers.find((f) => !f.gone && !(state.forgotten || []).includes(f.id));
    if (w) {
      events.ledger?.('behaviours', `Slides: ${SLIDE_RULE[slide.colour]}`);
      setTimeout(() => hud.say(w.id.toUpperCase(), { safe: 'Blue\'s the safe one. Blue goes back to the water.', reset: 'Yellow sends you back to the start. Every time.', party: 'Never the red ones. Never the pink.', dark: 'Don\'t take the black ones. And don\'t look at what\'s smiling.', deadend: 'Black and white is a dead end. Some people say worse.', loop: 'It goes round forever. It\'s not even holding on to anything.' }[kind], 'crew'), 2200);
    }
    return slide.colour;
  }
  const lockerCell = variant.lockers ? takeCell() : null;
  if (lockerCell) {
    // A second changing room: the same locker numbers, the same broken hinge, the same missing tile, the same cup.
    const w = wallSpot(...lockerCell);
    const side = normalize(cross(w.normal, UP));
    const yaw = Math.atan2(w.normal[0], w.normal[2]);
    for (let i = 0; i < 6; i++) {
      const at = add(add(w.pos, scale(side, (i - 2.5) * 0.62)), [0, -0.7, 0]);
      prop(`Remembered locker ${i}`, { color: [0.18, 0.28, 0.38], metallic: 0.6, roughness: 0.45 }, at, [0.58, 2, 0.5], yaw);
      if (i === 1) prop('Broken locker door', { color: [0.2, 0.3, 0.4], metallic: 0.6, roughness: 0.45 }, add(at, add(scale(w.normal, 0.45), scale(side, 0.2))), [0.56, 1.9, 0.04], yaw + 0.9);
    }
    label('0415 · 0416 · 0417 · 0418 · 0419 · 0420', 'count', add(w.pos, [0, 0.6, 0]), w.normal, 2.4, 0.3, 640, 80);
    repeatDetails(w);
    // In 0417: a dry flotation vest, folded. The name in the collar is someone you brought back.
    const vestAt = add(add(w.pos, scale(side, (1 - 2.5) * 0.62 + 0.62)), add(scale(w.normal, 0.38), [0, -0.9, 0]));
    prop('Dry vest in 0417', vestMat, vestAt, [0.42, 0.14, 0.32], yaw);
    const visitor = (state.visitorsThisRun || [])[0] || facility.visitors[facility.visitors.length - 1]?.name;
    label(visitor ? visitor.toUpperCase() : `DRAINER ${state.band}`, 'count', add(vestAt, add(scale(w.normal, 0.17), [0, 0.12, 0])), w.normal, 0.36, 0.08, 384, 64);
    remembered.push({ pos: vestAt, cap: visitor ? `[locker 0417: a dry flotation vest. The name in the collar is ${visitor}.]` : `[locker 0417: a dry flotation vest with your wristband number in the collar. You are wearing your vest.]`, ledger: `${sector.name}: a second changing room with the same lockers, the same hinge, the same cup` });
  }
  if (variant.left) {
    // You left this dock unfinished: a notice on the wall by the mooring, wall side, where the raft ties up.
    const at = [dockC[0] + dockWall[0] * (CELL / 2 - 0.04), 1.7, dockC[2] + dockWall[1] * (CELL / 2 - 0.04)];
    label(`YOUR PARTY STOPPED HERE\nPLEASE CONTINUE · VISIT ${variant.left + 1}`, 'rule', at, [-dockWall[0], 0, -dockWall[1]], 1.1, 0.42, 512, 192);
    remembered.push({ pos: [dockC[0], 0, dockC[2]], cap: '[a notice by the mooring: YOUR PARTY STOPPED HERE. PLEASE CONTINUE. It is dated the day you left.]', ledger: `${sector.name}: the dock kept our place` });
  }
  if (variant.waiting) {
    // The dock you skipped last time: every light on, the tether post polished.
    for (let i = 0; i < 4; i++) prop(`Waiting light ${i}`, { color: [1, 1, 1], metallic: 0, roughness: 1, emission: 7, emissiveColor: linear('#d8d6a6') }, add(dockC, [Math.cos(i * 1.57) * 1.6, 3.2, Math.sin(i * 1.57) * 1.6]), [0.9, 0.05, 0.25]);
    writeYaw(P('Polished tether ring', torus(0.04, 32, 8), { color: [0.95, 0.8, 0.45], metallic: 1, roughness: 0.08 }).matrix, [dockC[0] - dockWall[0] * 0.6, 1.05, dockC[2] - dockWall[1] * 0.6], 0, 0.22, 0.22, 0.22);
    remembered.push({ pos: [dockC[0], 0, dockC[2]], cap: '[last time you skipped this dock. Every light in it is on. Someone polished the tether post.]', ledger: `${sector.name}: the skipped dock was waiting with its lights on` });
  }
  if (variant.dangerous) {
    // Where you died: a vest caught where it happened, a warning in two hands, an incident notice for an incident
    // that "did not occur", and an abandoned cache. The place is observant, not harder.
    const d = variant.deathAt || {};
    const at = d.pos ? [d.pos[0], 0, d.pos[2]] : [dockC[0], 0, dockC[2]];
    const [ax, az] = cellOf(at[0], at[2]);
    if (d.pos) prop('Vest where you died', vestMat, [at[0] + 0.3, floorTop(ax, az) + 0.1, at[2]], [0.42, 0.12, 0.32], 0.7);
    const w = wallSpot(dx0, dz0);
    label("DON'T STAY HERE\ndon't stay here", 'hand', add(w.pos, [-0.9, -0.6, 0]), w.normal, 1.2, 0.55, 512, 220);
    label('INCIDENT REPORT\nNO INCIDENT OCCURRED\nGUESTS ACCOUNTED FOR: ALL', 'count', add(w.pos, [-0.9, 0.35, 0]), w.normal, 1.2, 0.5, 512, 200);
    const cacheAt = add(at, [-0.6, 0, 0.5]);
    deathCache = { pos: [cacheAt[0], floorTop(ax, az) + 0.25, cacheAt[2]], part: prop('Abandoned cache', { color: [0.55, 0.5, 0.3], metallic: 0.3, roughness: 0.6 }, [cacheAt[0], floorTop(ax, az) + 0.25, cacheAt[2]], [0.6, 0.4, 0.4]), taken: false };
    remembered.push({ pos: at, cap: `[a flotation vest, caught right where it happened. ${d.cause ? `The report on the wall says no incident occurred.` : ''}]`, ledger: `${sector.name}: it remembers where you died` });
  }
  if (variant.map) {
    // The water stayed where you left it. When it drops, the old line is still there: on the ceiling.
    if (variant.water === 'drained') for (let i = 0; i < 3; i++) { const w = wallSpot(dx0 + i, dz0); prop(`Ceiling waterline ${i}`, { color: linear('#4d7472'), metallic: 0, roughness: 0.4 }, add(w.pos, [0, 1.35, 0]), [CELL, 0.12, 0.04], Math.atan2(w.normal[0], w.normal[2]) + Math.PI / 2); }
    remembered.push({ pos: [dockC[0], 0, dockC[2]], cap: variant.water === 'drained' ? '[the water is lower than you left it. There is a waterline on the ceiling. Everything below it is cleaner.]' : '[the water is higher than you left it. Your last diversion held, and then some.]', ledger: `${sector.name}: the water is where we left it` });
  }

  // A pool clock that only moves while nobody is looking at it.
  const clockCell = takeCell();
  const clock = clockCell ? (() => {
    const w = wallSpot(...clockCell);
    const faces = ['03:14', '03:14', '04:51', '11:02', '03:13'].map((t, i) => {
      const part = P(`Pool clock ${i}`, plane, { ...signMaterial(`POOL CLOCK\n${t}`, 'depth', 0.8, 256, 128), doubleSided: true });
      facing(part, add(w.pos, [0, 0.9, 0]), w.normal, 0.8, 0.4);
      return { part, m: Float32Array.from(part.matrix) };
    });
    return { pos: w.pos, faces, i: 0, away: 0 };
  })() : null;
  // The same maintenance notice, every attraction, one more name each time.
  const NOTICE_NAMES = ['R. Imbert', 'C. Teague', 'P. Natarajan', 'O. Bassey', 'H. Vance', 'J. Sato', state.name];
  const noticeCell = takeCell();
  const notice = noticeCell ? (() => {
    const w = wallSpot(...noticeCell);
    const names = NOTICE_NAMES.slice(0, Math.min(NOTICE_NAMES.length, 1 + sector.index));
    label(`MAINTENANCE NOTICE\nDO NOT ENTER THE OVERFLOW ALONE\n${names.join(' · ')}`, 'sign', add(w.pos, [0, 0.4, 0]), w.normal, 1.7, 0.75, 512, 220);
    return { pos: w.pos, seen: false, names };
  })() : null;
  // Every depth marker says 1.2 metres. Including the one by the shaft with no bottom.
  const shafts = find('x').slice(0, 2);
  // Laid flat at the edge of the shaft (a flat basis: the wall-facing helper has no 'up' for a floor sign).
  for (const [x, z] of shafts) writeBasis(P('Depth 1.2', plane, { ...signMaterial('1.2 M', 'depth', 0.8, 256, 128), doubleSided: true }).matrix, add(center(x, z), [0, 0.06, CELL * 0.3]), [1, 0, 0], [0, 0, -1], [0, 1, 0], 0.8, 0.4, 1);
  // June in the water: the defining moment. After a fight, she sits down in the warm water and looks relieved.
  const juneCan = sector.index >= 4 && state.character !== 'june' && !(state.forgotten || []).includes('june') && !sector.custom;
  const juneParts = { body: P('June, sitting', cylinder(12, 0.3, 2), { color: [0.25, 0.4, 0.6], metallic: 0, roughness: 0.6 }), head: P('June head', sphere(12, 8), { color: [0.75, 0.62, 0.52], metallic: 0, roughness: 0.4 }) };
  const juneEvent = { state: juneCan ? 'waiting' : 'none', pos: null, lift: 0 };
  // Ariadne's thread: a line paid out from the raft behind you, so you can find the way back. Grout cuts it.
  const threadParts = Array.from({ length: 70 }, (_, i) => P(`Thread ${i}`, slab, glow([1, 0.82, 0.25], 0.55, { color: [0.75, 0.6, 0.2] })));
  const thread = [];
  // Fumes: only in marked stagnant pockets, and around a pump you have just started.
  const stagnant = new Set();
  for (const [x, z] of [...find('~'), ...find('x')]) if (hash(x * 3.1, z * 1.7) < 0.22 && stagnant.size < 10) stagnant.add(`${x},${z}`);
  const haze = [...stagnant].map((k) => {
    const [x, z] = k.split(',').map(Number);
    const part = P(`Stagnant haze ${k}`, slab, { color: [0.55, 0.8, 0.4], metallic: 0, roughness: 1, emission: 0.25, emissiveColor: [0.6, 0.9, 0.4], alphaMode: 'blend', opacity: 0.07 });
    writeYaw(part.matrix, add(center(x, z), [0, 0.35, 0]), 0, CELL * 0.95, 0.7, CELL * 0.95);
    return part;
  });
  let vapour = 0; // seconds of trapped vapour after a pump starts
  // Pump Defence (challenge): hold the chamber through five cycles.
  const pumpChallenge = opts.challenge === 'pump' ? { cycle: 0, t: 0 } : null;
  let shoveCool = 0, shoveFatigue = 0, pingT = 0, callerAt = -100, callerWho = null;
  const pingMark = P('Ping marker', torus(0.06, 32, 8), glow([0.4, 1, 0.9], 6));
  // The crew on foot: they walk your own trail behind you (so they never take a route you couldn't), cover you,
  // come to you when you are down, and are at the raft when you board. Distinct silhouettes, as on the raft.
  const followers = (state.regrouped || sector.index > 0) && !state.endless && (!sector.custom || sector.chapter)
    ? Object.keys(state.crewState || {}).filter((c) => !(state.forgotten || []).includes(c) && state.crewState[c] !== 'hurt').slice(0, 3).map((id, k) => ({
      id, k, pos: null, cool: 1 + k * 0.5,
      fig: createCrewFigure(P, id, ' on foot'), walk: 0, pace: 0, yaw: 0,
    }))
    : [];
  const crewShot = P('Crew shot on foot', slab, glow([0.85, 1, 0.45], 10));
  let crewShotT = 0;
  const scrap = find('s').map(([x, z], i) => ({ part: P(`Scrap ${i}`, box(0.1, 2), glow([0.6, 1, 0.8], 0.4, { color: [0.55, 0.6, 0.58], metallic: 0.9, roughness: 0.3 })), pos: add(center(x, z), [(random() - 0.5) * 1.5, 0.25 + floorTop(x, z), (random() - 0.5) * 1.5]), taken: false }));
  const lockers = find('h').map(([x, z], i) => {
    const wd = DIRS.find(([dx, dz]) => isWall(x + dx, z + dz)) || [0, 1];
    const c = center(x, z);
    const pos = [c[0] + wd[0] * (CELL / 2 - 0.4), 1, c[2] + wd[1] * (CELL / 2 - 0.4)];
    const lit = { emission: 0.3, emissiveColor: [0.4, 0.9, 1] };
    const mp = M('locker', `Supply locker ${i}`, { ...lit, emission: 0.06 });
    const part = mp ? placeModel(mp, [c[0] + wd[0] * (CELL / 2 - 0.42), 0, c[2] + wd[1] * (CELL / 2 - 0.42)], Math.atan2(-wd[0], -wd[1]), 2) : P(`Supply locker ${i}`, box(0.05, 2), { color: [0.35, 0.45, 0.5], metallic: 0.7, roughness: 0.35, ...lit });
    if (!mp) writeYaw(part.matrix, pos, 0, 0.8, 2, 0.6);
    return { part, pos, wd, opened: false, item: random() < 0.55 ? 'cell' : 'filter' };
  });
  // The first supply locker is always 0417.
  if (lockers[0]) { const { pos, wd } = lockers[0]; label('0417', 'count', [pos[0] - wd[0] * 0.31, 1.75, pos[2] - wd[1] * 0.31], [-wd[0], 0, -wd[1]], 0.36, 0.12, 192, 64); }
  let attendant0417 = false, attendant0417T = 0;

  // ---------- Things worth picking up: collectibles (kept in the ledger across expeditions) and one power-up ----------
  const found = (facilityMem.found ||= {});
  const findCells = find('.').filter(([x, z]) => Math.abs(x - dx0) + Math.abs(z - dz0) >= 4);
  const finds = planFinds({ sectorIndex: sector.index, cells: findCells, found, hash }).map((it, i) => {
    const c = center(...it.cell);
    const pos = [c[0] + (hash(i, 3) - 0.5) * 1.6, floorTop(...it.cell) + 0.1, c[2] + (hash(i, 7) - 0.5) * 1.6];
    const duck = it.set === 'ducks';
    const part = it.type === 'powerup' ? P(`Found ${it.id}`, cylinder(12, 0.1, 2), glow(linear('#4d7472'), 0.5, { color: [0.5, 0.6, 0.58], metallic: 0.7, roughness: 0.3 }))
      : duck ? (M('duck', `Found ${it.id}`) || P(`Found ${it.id}`, ball, { color: [0.95, 0.8, 0.15], metallic: 0, roughness: 0.4 }))
        : P(`Found ${it.id}`, box(0.03, 2), glow([0.85, 0.85, 0.78], 0.1, { color: [0.85, 0.85, 0.8], metallic: 0, roughness: 0.6 }));
    const head = duck && !part.model ? P(`Found ${it.id} head`, ball, { color: [0.95, 0.8, 0.15], metallic: 0, roughness: 0.4 }) : null;
    return { ...it, pos, part, head, taken: false, yaw: hash(i, 11) * 6 };
  });
  // ---------- The work lamp: carried or set down, white or UV, a limited charge ----------
  state.lamp ||= { charge: 100, mode: 0 }; // mode: 0 off, 1 white, 2 UV
  const lampPart = P('Work lamp', box(0.04, 2), glow([1, 0.95, 0.85], 0.02, { color: [0.75, 0.6, 0.15], metallic: 0.5, roughness: 0.5 }));
  const lampBody = M('workLamp', 'Work lamp body'); // generated model; the lit face stays an emissive panel
  if (lampBody) hide(lampBody), lampBody.group.forEach(hide);
  let lampPlaced = null, lampTold = false, lastLit = true;
  const lampOn = () => state.lamp.mode > 0 && state.lamp.charge > 0;
  const lampAt = () => lampPlaced || add(player.pos, [0, 1.3, 0]);
  const uvNear = (p, r = 8) => lampOn() && state.lamp.mode === 2 && distance(lampAt(), p) < r;
  const docs = find('l').map(([x, z], i) => {
    const doc = documentFor(sector.index, i);
    const pos = add(center(x, z), [(random() - 0.5) * 1.2, 0.95 + floorTop(x, z), (random() - 0.5) * 1.2]);
    writeYaw(P(`Document ${i}`, slab, glow([1, 0.97, 0.85], 0.8, { color: [0.95, 0.93, 0.85], roughness: 0.9 })).matrix, pos, random() * 3, 0.32, 0.02, 0.42);
    writeYaw(P(`Document stand ${i}`, slab, { color: [0.3, 0.3, 0.28], metallic: 0.3, roughness: 0.6 }).matrix, [pos[0], pos[1] - 0.5, pos[2]], 0, 0.5, 0.9, 0.5);
    return { doc, pos };
  });
  const fountains = find('o').map(([x, z]) => ({ part: P('Fountain', cylinder(16, 0, 1), glow([0.7, 0.9, 1], 0.4)), pos: center(x, z), active: 0 }));
  const jets = rules.jets ? find('j').map(([x, z]) => ({ part: P(`Jet ${x},${z}`, cylinder(16, 0, 1), glow([0.85, 0.95, 1], 1.2)), pos: add(center(x, z), [0, floorTop(x, z), 0]), phase: hash(x, z) * 5, on: false, extra: 0 })) : [];
  const ring = torus(0.16, 40, 12);
  const signalSpots = [];
  for (let z = 1; z < H - 1; z++) for (let x = 1; x < W - 1; x++) if (!blocked(x, z)) for (const [dx, dz] of DIRS) if (isWall(x + dx, z + dz)) signalSpots.push({ x, z, dx, dz });
  const signals = Array.from({ length: 3 }, (_, i) => {
    const spot = signalSpots.splice(Math.floor(random() * signalSpots.length), 1)[0];
    const c = center(spot.x, spot.z);
    const pos = [c[0] + spot.dx * (CELL / 2 - 0.1), Math.min(2.2, wallH + 0.3), c[2] + spot.dz * (CELL / 2 - 0.1)];
    const part = P(`Signal ${i}`, ring, glow([0.55, 1, 0.5], 3, { color: [0.5, 1, 0.55], roughness: 0.4 }));
    writeYaw(part.matrix, pos, spot.dx ? Math.PI / 2 : 0, 0.5, 0.5, 0.5);
    return { part, pos, used: 0 };
  });

  // Floating bridge platforms and controls
  const platforms = find('B').map(([x, z]) => ({ part: P(`Platform ${x},${z}`, box(0.05, 2), { color: [0.5, 0.45, 0.35], metallic: 0.3, roughness: 0.7 }), x, z }));
  const panelAt = (cellXZ, label, color) => {
    if (!cellXZ) return null;
    const [x, z] = cellXZ;
    const wd = DIRS.find(([dx, dz]) => isWall(x + dx, z + dz)) || [0, 1];
    const c = center(x, z);
    const pos = [c[0] + wd[0] * (CELL / 2 - 0.1), 1.3, c[2] + wd[1] * (CELL / 2 - 0.1)];
    writeYaw(P(`${label} panel`, slab, glow(color, 1.5, { color: [0.15, 0.15, 0.15], metallic: 0.6 })).matrix, pos, 0, wd[0] ? 0.15 : 1, 1, wd[1] ? 0.15 : 1);
    facing(P(`${label} sign`, plane, { ...signMaterial(label, 'sign', 0.6, 256, 96), doubleSided: true }), add(pos, [-wd[0] * 0.1, 0.8, -wd[1] * 0.1]), [-wd[0], 0, -wd[1]], 1.2, 0.45);
    return pos;
  };
  const levelPos = panelAt(find('Q')[0], rules.reflection ? 'LAGOON LEVEL' : 'WATER LEVEL', [0.3, 0.7, 1]);
  const pumpPos = panelAt(find('C')[0], 'PUMP CONTROL', [1, 0.6, 0.2]);
  const keypads = find('K').map(([x, z]) => ({ part: P(`Keypad door ${x},${z}`, slab, { color: [0.3, 0.15, 0.4], metallic: 0.6, roughness: 0.4, emission: 0.6, emissiveColor: [0.7, 0.4, 1] }), x, z }));
  const gates = find('G').map(([x, z]) => ({ part: P(`Gate ${x},${z}`, slab, { color: [0.3, 0.32, 0.3], metallic: 0.8, roughness: 0.35 }), x, z }));
  const loops = find('T');
  // Rooftop reflection puzzle: the sensor exists only in the reflection until the level is right.
  const reflCell = find('R')[0];
  const reflection = reflCell ? P('Reflected sensor', plane, { ...signMaterial('◉', 'uv', 2.5, 128, 128), doubleSided: true }) : null;
  const sensorPos = reflCell ? [center(...reflCell)[0], wallH + 0.25, CELL + 0.1] : null;
  const sensor = reflCell ? P('Balcony sensor', ball, glow([0.4, 0.85, 1], 3)) : null;
  const towers = rules.openSky ? Array.from({ length: 7 }, (_, i) => P(`Tower ${i}`, slab, tileMat)) : [];
  const clouds = rules.openSky ? Array.from({ length: 12 }, (_, i) => ({ part: P(`Cloud ${i}`, box(0.4, 3), { tag: 'unlit', color: [0.97, 0.98, 1], metallic: 0, roughness: 1 }), base: [(W * CELL) / 2 + (hash(i, 1) - 0.5) * 500, 60 + hash(i, 2) * 30, (H * CELL) / 2 - 100 - hash(i, 3) * 300] })) : [];

  // ---------- Vignettes: ordinary pool details with one thing wrong. No loot, no enemy. ----------
  const VIGNETTES = [
    { cap: '[three plastic chairs, arranged to face the wall]', build: (c, wd) => [0, 1, 2].map((k) => chair(add(c, [(k - 1) * 0.8 * (wd[1] ? 1 : 0), 0, (k - 1) * 0.8 * (wd[0] ? 1 : 0)]), Math.atan2(wd[0], wd[1]))) },
    { cap: '[a pair of sandals at the edge, still wet. Nobody else\'s footprints]', build: (c) => [P('Sandal A', box(0.1, 2), { color: [0.85, 0.3, 0.25], metallic: 0, roughness: 0.6 }), P('Sandal B', box(0.1, 2), { color: [0.85, 0.3, 0.25], metallic: 0, roughness: 0.6 })].map((p, k) => (writeYaw(p.matrix, add(c, [k * 0.28 - 0.14, 0.04, 0]), 0.1 * k, 0.12, 0.04, 0.3), p)) },
    { cap: '[towels folded on a bench. Still warm]', build: (c) => { const mb = M('bench', 'Bench'); const b = mb ? placeModel(mb, c, 0) : P('Bench', slab, { color: [0.55, 0.42, 0.3], metallic: 0, roughness: 0.7 }); if (!mb) writeYaw(b.matrix, add(c, [0, 0.35, 0]), 0, 1.8, 0.1, 0.45); const t = P('Towels', box(0.2, 2), { color: [0.95, 0.95, 0.93], metallic: 0, roughness: 0.9 }); writeYaw(t.matrix, add(c, [0.3, mb ? model('bench').size[1] * 0.55 : 0.5, 0]), 0, 0.4, 0.2, 0.35); return [b, t]; } },
    { cap: '[a locker standing open. Number 0417. Empty, except for a folded vest]', build: (c, wd) => { const ml = M('locker', 'Open locker'); const l = ml ? placeModel(ml, add(c, [wd[0] * 1.5, 0, wd[1] * 1.5]), Math.atan2(-wd[0], -wd[1]), 2) : P('Open locker', box(0.05, 2), { color: [0.18, 0.28, 0.38], metallic: 0.6, roughness: 0.4 }); if (!ml) writeYaw(l.matrix, add(c, [wd[0] * 1.5, 1, wd[1] * 1.5]), 0, 0.7, 2, 0.6); const v = P('Locker vest', box(0.2, 2), { color: [1, 0.45, 0.1], metallic: 0, roughness: 0.6 }); writeYaw(v.matrix, add(c, [wd[0] * 1.4, 0.6, wd[1] * 1.4]), 0, 0.4, 0.12, 0.3); return [l, v]; } },
    { cap: '[a radio on the floor, tuned to a station that reads the weather for a town that does not exist]', build: (c) => { const r = P('Radio', box(0.15, 2), glow([0.4, 1, 0.5], 0.4, { color: [0.2, 0.2, 0.2], metallic: 0.4 })); writeYaw(r.matrix, add(c, [0, 0.15, 0]), 0.4, 0.45, 0.28, 0.18); return [r]; } },
    { cap: '[a shower drain gurgles under your feet, then goes quiet as if it noticed you]', build: (c) => { const md = M('drain', 'Drain'); if (md) { const h = model('drain').size[1] * 0.35 / model('drain').size[0]; return [placeModel(md, add(c, [0, 0.012 - h, 0]), 0, h)]; } const d = P('Drain', cylinder(24, 0, 1), { color: [0.25, 0.27, 0.27], metallic: 0.9, roughness: 0.3 }); writeYaw(d.matrix, add(c, [0, 0.01, 0]), 0, 0.3, 0.02, 0.3); return [d]; } },
    // Things maintained for people who are becoming something else.
    { cap: '[a life vest on a hook. Six armholes, and every strap has been adjusted to fit]', build: (c, wd) => {
      const w = onWall(c, wd, 0.16); const n = [-wd[0], 0, -wd[1]]; const t = [n[2], 0, -n[0]];
      const v = P('Six-hole vest', box(0.12, 2), { color: [1, 0.45, 0.1], metallic: 0, roughness: 0.6 });
      writeBasis(v.matrix, add(w, [0, 1.25, 0]), t, UP, n, 0.5, 0.62, 0.12);
      for (let k = 0; k < 6; k++) writeBasis(P(`Vest armhole ${k}`, slab, dark([0.05, 0.03, 0.02])).matrix, add(w, [t[0] * (k % 2 ? 0.255 : -0.255) + n[0] * 0.01, 1.47 - Math.floor(k / 2) * 0.2, t[2] * (k % 2 ? 0.255 : -0.255) + n[2] * 0.01]), t, UP, n, 0.03, 0.12, 0.1);
      return [v];
    } },
    { cap: '[a pool ladder bolted to a dry wall. The rungs get closer together toward the floor, and keep going into it]', build: (c, wd) => {
      const w = onWall(c, wd, 0.12); const n = [-wd[0], 0, -wd[1]]; const t = [n[2], 0, -n[0]];
      const steel = stainless;
      for (const sx of [-0.25, 0.25]) writeBasis(P('Ladder rail', box(0.02, 2), steel).matrix, add(w, [t[0] * sx, 0.95, t[2] * sx]), t, UP, n, 0.05, 1.9, 0.05);
      let y = 1.7, gap = 0.32;
      for (let k = 0; k < 9 && y > 0.02; k++) { writeBasis(P(`Ladder rung ${k}`, box(0.02, 2), steel).matrix, add(w, [0, y, 0]), t, UP, n, 0.5, 0.035, 0.05); gap *= 0.7; y -= gap + 0.04; }
      return [];
    } },
    { cap: '[a bench worn into four shallow hollows. Something sat here long enough to change its shape]', build: (c) => {
      const b = P('Worn bench', slab, { color: [0.55, 0.42, 0.3], metallic: 0, roughness: 0.7 }); writeYaw(b.matrix, add(c, [0, 0.35, 0]), 0, 1.8, 0.1, 0.45);
      for (let k = 0; k < 4; k++) writeYaw(P(`Bench hollow ${k}`, cylinder(16, 0, 1), { color: [0.34, 0.25, 0.17], metallic: 0, roughness: 0.4 }).matrix, add(c, [-0.66 + k * 0.44, 0.4, 0]), 0, 0.17, 0.006, 0.15);
      return [b];
    } },
    { cap: '[a laminated maintenance card. It calls removing a guest from the filter "cleaning"]', build: (c, wd) => {
      label('FILTER BASKET · WEEKLY\n1 ISOLATE PUMP   2 OPEN LID\n3 REMOVE GUEST FROM BASKET\n4 RINSE · RETURN GUEST TO POOL', 'sign', add(onWall(c, wd, 0.03), [0, 1.5, 0]), [-wd[0], 0, -wd[1]], 1.1, 0.55, 512, 256);
      return [];
    } },
    { cap: '[a plastic chair, repaired. The seat is braced flat and the back splinted dead straight, for someone who no longer bends]', build: (c, wd) => {
      const yaw = Math.atan2(-wd[0], -wd[1]); chair(add(c, [wd[0] * 0.8, 0, wd[1] * 0.8]), yaw);
      const p0 = add(c, [wd[0] * 0.8, 0, wd[1] * 0.8]);
      for (const sx of [-0.2, 0.2]) writeYaw(P('Chair splint', box(0.01, 2), { color: [0.55, 0.55, 0.5], metallic: 0.8, roughness: 0.4 }).matrix, add(p0, [Math.cos(yaw) * sx - Math.sin(yaw) * 0.26, 0.7, -Math.sin(yaw) * sx - Math.cos(yaw) * 0.26]), yaw, 0.04, 1.0, 0.03);
      writeYaw(P('Chair tape', box(0.01, 2), { color: [0.75, 0.7, 0.45], metallic: 0, roughness: 0.8 }).matrix, add(p0, [-Math.sin(yaw) * 0.25, 0.92, -Math.cos(yaw) * 0.25]), yaw, 0.55, 0.06, 0.08);
      return [];
    } },
    { cap: '[a depth sign. The second number is not for swimmers]', build: (c, wd) => {
      label('POOL DEPTH: 1.2 M\nRECOVERY DEPTH: 18.6 M', 'depth', add(onWall(c, wd, 0.03), [0, 1.6, 0]), [-wd[0], 0, -wd[1]], 1.2, 0.42, 512, 180);
      return [];
    } },
    { cap: '[a notice, recently laminated]', build: (c, wd) => {
      label('PLEASE REPORT ANY GUEST WHO HAS\nSTOPPED CASTING A REFLECTION.\nDO NOT INTERRUPT THEIR ACTIVITY.', 'rule', add(onWall(c, wd, 0.03), [0, 1.55, 0]), [-wd[0], 0, -wd[1]], 1.3, 0.48, 576, 212);
      return [];
    } },
  ];
  function onWall(c, wd, off) { return add(c, [wd[0] * (CELL / 2 - off), 0, wd[1] * (CELL / 2 - off)]); }
  function chair(pos, yaw) {
    // The CC0 monobloc chair faces +Z; the primitive's backrest sits behind -yaw, so it faces the same way.
    const mc = M('chair', 'Plastic chair');
    if (mc) return placeModel(mc, pos, yaw);
    const seat = P('Plastic chair', box(0.08, 2), { color: [0.93, 0.93, 0.9], metallic: 0, roughness: 0.4 });
    writeYaw(seat.matrix, add(pos, [0, 0.45, 0]), yaw, 0.5, 0.06, 0.5);
    const back = P('Plastic chair back', box(0.08, 2), { color: [0.93, 0.93, 0.9], metallic: 0, roughness: 0.4 });
    writeYaw(back.matrix, add(pos, [-Math.sin(yaw) * 0.22, 0.75, -Math.cos(yaw) * 0.22]), yaw, 0.5, 0.55, 0.06);
    return seat;
  }
  const vignettes = [];
  if (vignetteExtra) vignettes.push({ ...vignetteExtra, seen: false });
  for (let z = 1; z < H - 1; z++) for (let x = 1; x < W - 1; x++) {
    if (at(x, z) !== '.' || hash(x + 0.3, z + 0.7) > 0.11 || Math.abs(x - find('D')[0][0]) + Math.abs(z - find('D')[0][1]) < 2) continue;
    const wd = DIRS.find(([dx, dz]) => isWall(x + dx, z + dz)) || [0, 1];
    const v = VIGNETTES[Math.floor(hash(z, x + 5) * VIGNETTES.length)];
    v.build(center(x, z), wd);
    vignettes.push({ pos: center(x, z), cap: v.cap, seen: false });
  }

  // ---------- The Closed Wave Pool: the benchmark beats ----------
  // An empty lifeguard chair with wet prints on its ladder. Look away long enough and its lamp is on and it
  // is occupied. A wave display that advances while the pool stays flat. Something crossing under the surface
  // against the way the water goes.
  const wavePool = sector.chapter ? (() => {
    const cell = find('.').find(([x, z]) => at(x + 1, z) === '~' && isWall(x - 1, z)) || find('.').find(([x, z]) => DIRS.some(([dx, dz]) => at(x + dx, z + dz) === '~'));
    if (!cell) return null;
    const c = center(...cell);
    const wd = DIRS.find(([dx, dz]) => at(cell[0] + dx, cell[1] + dz) === '~') || [1, 0];
    const yaw = Math.atan2(wd[0], wd[1]);
    const fwd = [Math.sin(yaw), 0, Math.cos(yaw)], side = [Math.cos(yaw), 0, -Math.sin(yaw)];
    const white = { color: [0.92, 0.92, 0.9], metallic: 0, roughness: 0.4 };
    const wet = { color: [0.05, 0.06, 0.06], metallic: 0.6, roughness: 0.08 };
    const o = (f, s0, y) => add(c, add(add(scale(fwd, f), scale(side, s0)), [0, y, 0]));
    for (const [f, s0] of [[0.25, 0.28], [0.25, -0.28], [-0.25, 0.28], [-0.25, -0.28]]) writeYaw(P('Wave chair leg', box(0.02, 2), white).matrix, o(f, s0, 1.1), yaw, 0.07, 2.2, 0.07);
    writeYaw(P('Wave chair seat', slab, white).matrix, o(0, 0, 2.22), yaw, 0.62, 0.06, 0.55);
    writeYaw(P('Wave chair back', slab, white).matrix, o(-0.27, 0, 2.55), yaw, 0.62, 0.6, 0.05);
    for (let k = 0; k < 5; k++) {
      const y = 0.35 + k * 0.4;
      writeYaw(P(`Wave chair step ${k}`, slab, white).matrix, o(-0.42, 0, y), yaw, 0.56, 0.04, 0.12);
      // Wet prints, bare, going up. None coming down.
      writeYaw(P(`Wet print on rung ${k}`, slab, wet).matrix, o(-0.42, (k % 2 ? 0.1 : -0.1), y + 0.022), yaw, 0.1, 0.004, 0.11);
    }
    writeYaw(P('Puddle at the chair ladder', cylinder(20, 0, 1), wet).matrix, o(-0.6, 0, 0.012), 0, 0.42, 0.004, 0.3);
    const lamp = P('Wave chair lamp', ball, glow([1, 0.85, 0.6], 0.05));
    writeYaw(P('Wave chair lamp pole', box(0.02, 2), white).matrix, o(-0.3, 0.32, 2.9), yaw, 0.04, 1.2, 0.04);
    writeYaw(lamp.matrix, o(-0.1, 0.32, 3.5), 0, 0.14, 0.14, 0.14);
    const red = { color: linear('#9a5a50'), metallic: 0, roughness: 0.85 };
    const fig = {
      torso: P('Wave chair occupant', cylinder(16, 0.3, 3), red),
      head: P('Wave chair occupant head', ball, { color: [0.78, 0.76, 0.7], metallic: 0, roughness: 0.6 }),
      thighs: [0, 1].map((k) => P(`Wave chair occupant leg ${k}`, cylinder(10, 0.3, 2), { color: linear('#3c3a36'), metallic: 0, roughness: 0.85 })),
    };
    // The wave display: twelve lamps under a label, on the wall nearest the deep end.
    const wcell = find('~').map(([x, z]) => [x, z - 1]).find(([x, z]) => isWall(x, z)) || [Math.floor(W / 2), 0];
    const wc = center(wcell[0], wcell[1] + 1);
    const wpos = [wc[0], 0, wc[2] - CELL / 2 + 0.04];
    label('WAVE SEQUENCE', 'count', add(wpos, [0, 2.75, 0]), [0, 0, 1], 1.4, 0.22, 384, 60);
    const steps = Array.from({ length: 12 }, (_, k) => {
      const q = P(`Wave display step ${k}`, slab, glow([0.55, 0.85, 0.8], 0.04, { color: [0.1, 0.14, 0.14] }));
      writeYaw(q.matrix, add(wpos, [(k - 5.5) * 0.12, 2.5, 0]), 0, 0.08, 0.12, 0.02);
      return q;
    });
    const wake = P('Disturbance under the surface', slab, { color: [0.01, 0.025, 0.03], metallic: 0.8, roughness: 0.02 });
    return { c, yaw, fwd, side, lamp, fig, steps, wake, o, seenEmpty: false, awayT: 0, seated: false, seatSaid: false, step: 0, stepT: 12, wakeT: -1, wakeDone: false, stepSaid: false };
  })() : null;

  // ---------- Entities ----------
  const blooms = Array.from({ length: 16 }, (_, i) => ({
    core: P(`Bloom ${i}`, ball, { color: [0.62, 0.66, 0.6], metallic: 0, roughness: 0.15, emission: 0.02, emissiveColor: [0.77, 0.35, 0.31], alphaMode: 'blend', opacity: 0.62 }),
    heart: P(`Bloom heart ${i}`, sphere(12, 8), glow(linear('#c45a50'), 2, { color: [0.35, 0.06, 0.05] })),
    spikes: P(`Bloom spikes ${i}`, slab, dark([0.12, 0.02, 0.02])),
    // Two side chambers. They fill one after the other, and a hit that doesn't kill collapses one.
    lobes: [0, 1].map((k) => P(`Bloom chamber ${i}.${k}`, ball, { color: [0.58, 0.62, 0.57], metallic: 0, roughness: 0.2, emission: 0.02, emissiveColor: [0.77, 0.35, 0.31], alphaMode: 'blend', opacity: 0.7 })),
    active: false, pos: [0, 0, 0], hp: 2, phase: 0, dying: 0, ch: [1, 1], dormant: false, waking: 0, lunge: 0,
  }));
  // A body folded into a supply locker. It is breathing. It is holding what you came for.
  // ---------- Entities from the lore (ai/lore.js): Smilers in the dark, Partygoers from the party rooms ----------
  // Their bodies are made now and hidden. Smilers are only a grin and eyes; Partygoers are only made where they live.
  const smilerGlow = glow([0.95, 0.95, 0.88], 2.2);
  const smilers = [0, 1].map((i) => ({ eyes: [0, 1].map((k) => P(`Smiler ${i} eye ${k}`, slab, smilerGlow)), mouth: P(`Smiler ${i} grin`, slab, smilerGlow), active: false, state: 'gone', stared: 0, pos: [0, 0, 0], flashed: false }));
  smilers.forEach((m) => { m.eyes.forEach(hide); hide(m.mouth); });
  let smilerCool = 0, darkT = 0, landedDark = 0, darkForce = null, loreTold = new Set();
  const lorePartyHere = partyHere({ zone: zoneOf(sector.id).zone, slideKind: slide?.kind });
  const partyMat = { color: linear('#d8c14a'), metallic: 0, roughness: 0.7 }, partyFace = { color: [0.04, 0.04, 0.04], metallic: 0, roughness: 0.9 };
  const partygoers = (lorePartyHere ? [0, 1, 2] : []).map((i) => ({ body: P(`Partygoer ${i}`, cylinder(12, 0, 1), partyMat), head: P(`Partygoer ${i} head`, sphere(12, 8), partyMat), face: [0, 1, 2].map((k) => P(`Partygoer ${i} face ${k}`, slab, partyFace)), active: false, state: 'down', t: 0, hitCool: 0, hp: 0, pos: [0, 0, 0] }));
  partygoers.forEach((g) => { hide(g.body); hide(g.head); g.face.forEach(hide); });
  let kidsParty = false;
  const darkAt = (pos) => (darkForce ?? ((blackout || !lamps.some((l) => l.on && !l.broken && distance(l.pos, pos) < 9)) && !(lampPlaced && distance(lampPlaced, pos) < 5)));
  const loreLearn = (kind, line) => {
    const w = followers.find((f) => !f.gone && !(state.forgotten || []).includes(f.id));
    if (!w || loreTold.has(kind)) return;
    loreTold.add(kind);
    events.ledger?.('behaviours', LORE_RULE[kind]);
    setTimeout(() => hud.say(w.id.toUpperCase(), line, 'crew'), 1600);
  };
  function spawnSmiler(at) {
    const m = smilers.find((x) => !x.active);
    if (!m) return null;
    Object.assign(m, { active: true, state: 'watch', stared: 0, pos: [at[0], 0, at[2]], flashed: false });
    sound.drip?.();
    hud.caption('[in the dark: two eyes, and under them a smile]');
    loreLearn('smiler', 'Don\'t look at it. Don\'t stare. Get to the light.');
    return m;
  }
  function spawnPartygoer(at) {
    const g = partygoers.find((x) => !x.active);
    if (!g) return null;
    Object.assign(g, { active: true, state: 'greet', t: 0, hitCool: 0, hp: PARTYGOER.hp, pos: [at[0], 0, at[2]] });
    hud.caption(`[a yellow figure with a fixed smile: "${PARTY_LINES[partygoers.indexOf(g) % PARTY_LINES.length]}"]`);
    loreLearn('partygoer', 'Don\'t go to the party. Whatever it says. Shoot it.');
    return g;
  }
  function updateLore(dt, eye, dir) {
    landedDark = Math.max(0, landedDark - dt);
    // Smilers: they come to whoever stands in the dark.
    darkT = darkAt(player.pos) ? darkT + dt : 0;
    smilerCool -= dt;
    if (smilerMay({ sectorIndex: sector.index, darkT, active: smilers.some((m) => m.active), cool: smilerCool })) {
      // Somewhere dark at the edge of what you can see: out of view if there is such a place, else anywhere near.
      const near = find(".").map(([x, z]) => center(x, z)).filter((c) => { const d = Math.hypot(c[0] - player.pos[0], c[2] - player.pos[2]); return d > 5 && d < 14 && darkAt(c); });
      const hidden = near.filter((c) => angleTo(eye, dir, [c[0], 1.5, c[2]]) > 0.8);
      const cands = hidden.length ? hidden : near;
      if (cands.length) { spawnSmiler(cands[Math.floor(hash(cands.length, Math.floor(time)) * cands.length)]); smilerCool = SMILER.cool; }
    }
    for (const m of smilers) {
      if (!m.active) continue;
      const head = [m.pos[0], 1.6, m.pos[2]];
      const dist = Math.hypot(m.pos[0] - player.pos[0], m.pos[2] - player.pos[2]);
      const r = smilerStep(m, { dt, dark: landedDark > 0 || darkAt(m.pos), lit: m.flashed || (lampPlaced && distance(lampPlaced, m.pos) < 5), angle: angleTo(eye, dir, head), dist });
      m.state = r.state; m.stared = r.stared; m.flashed = false;
      if (r.event === 'provoked') { sound.whistle?.(0); hud.caption('[you looked too long. The grin widens, and it comes]'); }
      if (r.event === 'strike') events.damage(SMILER.damage, 'A Smiler reached you in the dark.', false, bearing(player.yaw, player.pos, m.pos));
      if (r.event === 'dispelled') hud.caption('[light reaches it, and the grin is gone]');
      if (m.state === 'gone') { m.active = false; m.eyes.forEach(hide); hide(m.mouth); smilerCool = SMILER.cool; continue; }
      if (m.state === 'rush') { const to = normalize([player.pos[0] - m.pos[0], 0, player.pos[2] - m.pos[2]]); m.pos = add(m.pos, scale(to, SMILER.rush * dt)); }
      const yaw = Math.atan2(player.pos[0] - m.pos[0], player.pos[2] - m.pos[2]), side = [Math.cos(yaw), 0, -Math.sin(yaw)];
      m.eyes.forEach((e, k) => writeYaw(e.matrix, add(head, scale(side, k ? 0.14 : -0.14)), yaw, 0.07, 0.05, 0.02));
      writeYaw(m.mouth.matrix, add(head, [0, -0.22, 0]), yaw, m.state === 'rush' ? 0.42 : 0.3, 0.06, 0.02);
    }
    // Partygoers: one turns up in the kids' zone a while after you arrive.
    if (zoneOf(sector.id).zone === 'kids' && !kidsParty && time > PARTYGOER.kidsAfter && partygoers.length) {
      kidsParty = true;
      const far = floorCells.map(([x, z]) => center(x, z)).filter((c) => Math.hypot(c[0] - player.pos[0], c[2] - player.pos[2]) > 9);
      if (far.length) spawnPartygoer(far[0]);
    }
    for (const g of partygoers) {
      if (!g.active) continue;
      const dist = Math.hypot(g.pos[0] - player.pos[0], g.pos[2] - player.pos[2]);
      const r = partyStep(g, { dt, dist });
      Object.assign(g, { state: r.state, t: r.t, hitCool: r.hitCool });
      if (r.event === 'strike') events.damage(PARTYGOER.damage, 'A Partygoer caught you.', false, bearing(player.yaw, player.pos, g.pos));
      if (g.state === 'chase' && dist > PARTYGOER.reach * 0.8) {
        const to = normalize([player.pos[0] - g.pos[0], 0, player.pos[2] - g.pos[2]]);
        const next = add(g.pos, scale(to, PARTYGOER.speed * dt));
        if (!isWall(...cellOf(next[0], next[2]))) g.pos = next;
        pushOutOfColumns(g.pos, columns, 0.35);
      }
      const yaw = Math.atan2(player.pos[0] - g.pos[0], player.pos[2] - g.pos[2]), side = [Math.cos(yaw), 0, -Math.sin(yaw)], fwd = [Math.sin(yaw), 0, Math.cos(yaw)];
      const bob = g.state === 'chase' ? Math.abs(Math.sin(time * 9)) * 0.06 : 0;
      writeYaw(g.body.matrix, [g.pos[0], 0.65 + bob, g.pos[2]], yaw, 0.22, 1.3, 0.16);
      writeYaw(g.head.matrix, [g.pos[0], 1.55 + bob, g.pos[2]], yaw, 0.19, 0.21, 0.19);
      const face = add([g.pos[0], 1.58 + bob, g.pos[2]], scale(fwd, 0.18));
      // =) : two short bars for eyes, a wide bar for the smile.
      writeYaw(g.face[0].matrix, add(face, add(scale(side, -0.06), [0, 0.04, 0])), yaw, 0.05, 0.012, 0.01);
      writeYaw(g.face[1].matrix, add(face, add(scale(side, 0.06), [0, 0.04, 0])), yaw, 0.05, 0.012, 0.01);
      writeYaw(g.face[2].matrix, add(face, [0, -0.06, 0]), yaw, 0.12, 0.014, 0.01);
    }
  }
  const occupant = {
    torso: P('Locker occupant', ball, { color: linear('#8f8a80'), metallic: 0, roughness: 0.8 }),
    head: P('Locker occupant head', ball, { color: [0.74, 0.72, 0.66], metallic: 0, roughness: 0.6 }),
    knees: P('Locker occupant knees', ball, { color: linear('#3c3a36'), metallic: 0, roughness: 0.85 }),
    locker: null, state: 'none', t: 0, away: 0,
  };
  if (lockers.length && sector.index >= 1 && random() < 0.4) occupant.locker = lockers[lockers.length - 1];
  const undertow = {
    patch: P('Undertow', cylinder(48, 0, 1), { color: [0.004, 0.01, 0.012], metallic: 0.9, roughness: 0.02 }),
    eye: P('Undertow glint', ball, glow([1, 0.1, 0.05], 0.02, { color: [0.2, 0, 0] })),
    pos: cellU ? center(...cellU) : [0, 0, 0], hp: 5 + Math.floor(sector.index / 2) * 2, holding: 0, alive: !!cellU, cooldown: 0, agitated: 0,
  };
  const towerCell = find('L')[0];
  const ruleText = { swim: 'NO SWIMMING DURING\nTHE MAINTENANCE CYCLE', run: 'NO RUNNING\nON DECK', fire: 'NO BLASTER DISCHARGE\nWHILE THE LAMP IS LIT', inspect: 'GUESTS MUST NOT STAND\nIN THE INSPECTION LAMP' }[rules.lifeguard];
  const lifeguard = towerCell && rules.lifeguard ? {
    rule: rules.lifeguard,
    base: center(...towerCell),
    legs: [P('Tower leg A', cylinder(12, 0, 1), { color: [0.92, 0.92, 0.9], metallic: 0, roughness: 0.4 }), P('Tower leg B', cylinder(12, 0, 1), { color: [0.92, 0.92, 0.9], metallic: 0, roughness: 0.4 })],
    tower: M('tower', 'Lifeguard chair'), // generated model of a tall wooden lifeguard chair
    seat: P('Tower seat', slab, { color: [0.92, 0.92, 0.9], metallic: 0, roughness: 0.4 }),
    body: P('Lifeguard', cylinder(20, 0.3, 3), { color: linear('#9a5a50'), metallic: 0, roughness: 0.85 }), // a faded red uniform
    head: P('Lifeguard head', ball, { color: [0.78, 0.76, 0.7], metallic: 0, roughness: 0.6 }),
    hands: [0, 1].map((k) => P(`Lifeguard hand ${k}`, sphere(10, 8), { color: [0.85, 0.84, 0.8], metallic: 0, roughness: 0.5 })),
    shoulders: P('Lifeguard shoulders', box(0.2, 3), { color: linear('#9a5a50'), metallic: 0, roughness: 0.85 }),
    arms: [0, 1].map((k) => P(`Lifeguard arm ${k}`, cylinder(10, 0.3, 2), { color: linear('#9a5a50'), metallic: 0, roughness: 0.85 })),
    legs2: [0, 1].map((k) => P(`Lifeguard leg ${k}`, cylinder(10, 0.3, 2), { color: linear('#3c3a36'), metallic: 0, roughness: 0.85 })),
    cord: P('Whistle cord', slab, glow(linear('#c45a50'), 0.6, { color: linear('#c45a50') })),
    glasses: P('Lifeguard glasses', slab, { color: [0.01, 0.01, 0.01], metallic: 1, roughness: 0.05 }),
    lamp: P('Cycle lamp', ball, glow([1, 0.2, 0.1], 8)),
    breaker: P('Cycle breaker', slab, glow([1, 0.75, 0.2], 2)),
    sign: P('Rule sign', plane, { ...signMaterial(ruleText, 'rule', 0.7, 512, 200), doubleSided: true }),
    clip: P('Lifeguard clipboard', slab, { color: [0.5, 0.42, 0.3], metallic: 0, roughness: 0.7 }),
    ladders: [], idx: 0, act: 0, roundsT: 18, noticeT: 0,
    beam: P('Inspection lamp pool', cylinder(32, 0, 1), glow([1, 0.93, 0.78], 0.5, { color: [1, 0.95, 0.85], alphaMode: 'blend', opacity: 0.18 })),
    spot: null,
    pos: null, state: 'watching', violations: 0, calm: 0, blind: 0, stopped: false, lostSight: 0, lampOn: false, breakerPos: null,
  } : null;
  // The ladders it inspects on its rounds. The last one was removed years ago: four mounting holes in the tile.
  if (lifeguard && (rules.lifeguard === 'run' || rules.lifeguard === 'swim')) {
    const stepDeck = new Set(entrySteps.map(({ at: [x, z], deck: [dx, dz] }) => `${x + dx},${z + dz}`));
    const edge = find('.').filter(([x, z]) => DIRS.some(([dx, dz]) => at(x + dx, z + dz) === '~') && distance(center(x, z), lifeguard.base) > 5 && !stepDeck.has(`${x},${z}`));
    const picks = [];
    for (const c of edge) if (picks.every((q) => Math.abs(q[0] - c[0]) + Math.abs(q[1] - c[1]) >= 3) && picks.length < 3) picks.push(c);
    const steel = stainless;
    picks.forEach(([x, z], i) => {
      const [dx, dz] = DIRS.find(([ax, az]) => at(x + ax, z + az) === '~');
      const c = center(x, z);
      const lip = [c[0] + dx * (CELL / 2 - 0.1), 0, c[2] + dz * (CELL / 2 - 0.1)];
      const side = [dz, 0, dx];
      const missing = i === picks.length - 1 && picks.length > 1;
      const ml = !missing && M('ladder', `Pool ladder ${i}`);
      // A ring buoy on the deck beside each ladder (generated model).
      const rb = M('buoy', `Ring buoy ${i}`);
      if (rb) placeModel(rb, [lip[0] - dx * 0.9 + side[0] * 0.95, 0, lip[2] - dz * 0.9 + side[2] * 0.95], hash(i, 9) * 6, 0.12);
      // The generated ladder: steps toward the water, handrails curving back over the deck.
      if (ml) placeModel(ml, [lip[0] + dx * 0.2, -0.6, lip[2] + dz * 0.2], Math.atan2(dx, dz), 1.6);
      else if (!missing) {
        for (const sg of [-1, 1]) {
          writeYaw(P(`Pool ladder rail ${i}`, cylinder(8, 0, 1), steel).matrix, [lip[0] + side[0] * 0.28 * sg, 0.45, lip[2] + side[2] * 0.28 * sg], 0, 0.025, 0.9, 0.025);
          writeYaw(P(`Pool ladder rail low ${i}`, cylinder(8, 0, 1), steel).matrix, [lip[0] + dx * 0.25 + side[0] * 0.28 * sg, -0.3, lip[2] + dz * 0.25 + side[2] * 0.28 * sg], 0, 0.025, 0.9, 0.025);
        }
        for (let k = 0; k < 3; k++) writeYaw(P(`Pool ladder rung ${i}.${k}`, slab, steel).matrix, [lip[0] + dx * 0.25, -0.1 - k * 0.25, lip[2] + dz * 0.25], 0, dx ? 0.05 : 0.56, 0.03, dz ? 0.05 : 0.56);
      } else {
        for (const sg of [-1, 1]) for (const f of [0, 0.14]) writeYaw(P(`Ladder mounting hole ${i}`, cylinder(10, 0, 1), dark([0.03, 0.03, 0.03])).matrix, [lip[0] - dx * f + side[0] * 0.28 * sg, 0.012, lip[2] - dz * f + side[2] * 0.28 * sg], 0, 0.03, 0.004, 0.03);
      }
      lifeguard.ladders.push({ stand: [lip[0] - dx * 0.75, 0, lip[2] - dz * 0.75], yaw: Math.atan2(dx, dz), missing });
    });
  }
  const floaters = find('f').map(([x, z], i) => ({
    fig: createCrewFigure(P, 'visitor', ` floater ${i}`, VISITOR_LOOK),
    eyes: P(`Floater eyes ${i}`, slab, glow([0.7, 0.9, 1], 0.02)),
    cell: [x, z], pos: center(x, z), survivor: random() < 0.4, state: 'floating', hp: 3, holdT: 0,
  }));
  // Lane ropes across water crossings: they wrap anyone wading through until their floats are cut.
  const ropes = find('r').map(([x, z], i) => ({
    body: createLaneRope(P, `Foot rope ${i}`, 3, { emission: 0.6 }),
    floats: [0, 1, 2].map(() => ({ alive: true })),
    x, z, cut: false, holding: 0, cooldown: 0,
    // The line itself: a Verlet rope resting on the water between the walls (feel/rope.js).
    sim: settle(createRope({ length: CELL })),
  }));
  for (const r of ropes) r.simRest = r.sim.heightAt(0.5);
  /** Where float j sits along its rope, 0..1. */
  const ropeU = (j) => ((j - 1) * 1.2 + CELL / 2) / CELL;
  let marcoApart = false;
  let blown = 0; // how far the inspection lamp has blown the picture out (0..1)
  // The camera's springs (spring.js), as on the raft: a hit dips and nods the view, then it comes back.
  const camRig = createRig({ heave: { stiffness: 150, damping: 0.5 }, pitch: { stiffness: 170, damping: 0.55 } });
  const jolt = (k) => { camRig.kick('heave', -k * 1.6); camRig.kick('pitch', -k * 0.6); };
  const marcos = find('m').map(([x, z]) => ({ pos: center(x, z), timer: 4 + random() * 6, throat: P('Marco throat', sphere(16, 12), { color: [0.85, 0.7, 0.68], metallic: 0, roughness: 0.3 }), shown: 0, throatPos: null }));
  const groutSources = find('g');
  const grout = new Map(); // "x,z" -> { cleared }
  const groutParts = Array.from({ length: 24 }, (_, i) => P(`Grout ${i}`, slab, dark([0.025, 0.028, 0.022])));
  let groutTimer = 6;
  let groutTold = false;

  const blaster = createBlaster(state);
  // Shots light the room for a moment (lightpool.js): a flash at the muzzle and a smaller one where it lands.
  const flashes = createLightPool({ slots: 4 });
  // Impact effects from a fixed pool (effectpool.js), as on the raft: sparks off tile, droplets off water.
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
  // Water disturbances (waterfx.js): up to six rings at once, flat tori that widen and thin out on the surface.
  const field = createWaterField();
  const ringGeo = torus(0.06, 32, 8); // the ping marker's torus: same shape, so the rings join its batch
  const ringMat = { color: [0.82, 0.92, 0.92], metallic: 0, roughness: 0.15, emission: 0.25, emissiveColor: [0.82, 0.92, 0.92] }; // shared: one batch
  const ringParts = field.rings.map((_, i) => P(`Water ring ${i}`, ringGeo, ringMat));
  const drawRings = () => field.rings.forEach((r, i) => {
    const sh = ringShape(r, time);
    if (!sh) { hide(ringParts[i]); return; }
    writeBasis(ringParts[i].matrix, [sh.at[0], sh.at[1] + 0.01, sh.at[2]], [1, 0, 0], [0, 0, -1], [0, 1, 0], sh.radius, sh.radius, Math.max(0.05, sh.fade * 0.6));
  });
  // Caustics: two sheets of the caustic web just above the floor of every flooded cell, drifting against each other.
  const causticK = causticStrength({ light: rules.openSky ? 1.2 : 0.8, turbidity: optics.turbidity });
  const causticMat = (k) => ({ color: [0.85, 1, 0.98], metallic: 0, roughness: 1, emission: 0.1 + k, emissiveColor: [0.85, 1, 0.98], map: causticTexture(), alphaMode: 'blend', opacity: 0.3 });
  const causticA = causticMat(causticK), causticB = causticMat(causticK * 0.8); // two shared materials: two batches
  const sheet = quad(); // flat, with the UVs a textured part needs
  const caustics = waterParts.map((w, i) => ({ x: w.x, z: w.z, a: P(`Caustic ${i}a`, sheet, causticA), b: P(`Caustic ${i}b`, sheet, causticB) }));
  const flat = (part, pos, yaw, size) => { const c = Math.cos(yaw), sn = Math.sin(yaw); writeBasis(part.matrix, pos, [c, 0, -sn], [-sn, 0, -c], [0, 1, 0], size, size, 1); };
  const drawCaustics = () => {
    poolFloorMat.emission = blackout ? 0.02 : emergency ? CAUSTIC_GLOW * 0.3 : CAUSTIC_GLOW;
    const [da, db] = causticDrift(time);
    for (const c of caustics) {
      const h = waterLevel(c.x, c.z);
      if (h < POOL + 0.12) { hide(c.a); hide(c.b); continue; }
      const m = center(c.x, c.z);
      flat(c.a, [m[0] + da[0], POOL + 0.012, m[2] + da[1]], 0, CELL);
      flat(c.b, [m[0] + db[0], POOL + 0.018, m[2] + db[1]], 0.6, CELL * 0.8);
    }
  };
  /** A disturbance on the water: a ring, and the engine's own ripple when it is strong enough. */
  const stir = (pos, kind = 'splash') => {
    const [cx, cz] = cellOf(pos[0], pos[2]);
    const h = WATERISH.has(at(cx, cz)) || at(cx, cz) === 'x' || at(cx, cz) === 'B' ? waterLevel(cx, cz) : pos[1];
    field.impulse([pos[0], h, pos[2]], kind, time);
    const local = ripIn(pos);
    if (local) ripGrid.disturb(local[0], local[1], 0.045 * (typeof kind === 'number' ? kind : IMPULSE[kind] ?? 0.6), 0.45);
    const st = field.strongest();
    if (st && st.time === time) { ripple = [...st.at]; rippleTime = time; }
  };
  // Ripples by the wave equation (render/wavegrid.js) on a sheet over the water around you: they cross each other and
  // bounce off the pool walls. The sheet re-centres when you wade into another cell; its vertices are rewritten each
  // frame while anything is moving (67js updatePartVertices), and it is hidden when the water is still.
  const RIP = 3 * CELL, RIP_N = 40;
  const ripGrid = createWaveGrid({ n: RIP_N, size: RIP });
  const ripGeo = sheetGeometry(RIP_N, RIP);
  const ripPart = P('Ripple sheet', ripGeo, { color: [0.82, 0.93, 0.95], metallic: 0, roughness: 0.04, emission: 0.02, alphaMode: 'blend', opacity: 0.16 });
  let ripCell = null, ripY = 0, ripOrigin = [0, 0, 0], ripShown = false;
  const ripIn = (pos) => { const x = pos[0] - ripOrigin[0], z = pos[2] - ripOrigin[2]; return ripCell && x >= 0 && z >= 0 && x <= RIP && z <= RIP ? [x, z] : null; };
  let ripLast = null;
  function updateRipples(dt) {
    const moving = !!ripLast && dt > 0 && Math.hypot(player.pos[0] - ripLast[0], player.pos[2] - ripLast[2]) / dt > 0.5;
    ripLast = [player.pos[0], player.pos[2]];
    const [pcx, pcz] = cellOf(player.pos[0], player.pos[2]);
    if (isWater(pcx, pcz) && (!ripCell || ripCell[0] !== pcx || ripCell[1] !== pcz)) {
      ripCell = [pcx, pcz]; ripY = waterLevel(pcx, pcz);
      const c = center(pcx, pcz);
      ripOrigin = [c[0] - RIP / 2, 0, c[2] - RIP / 2];
      ripGrid.clear();
      ripGrid.setMask((x, z) => { const [cx, cz] = cellOf(ripOrigin[0] + x, ripOrigin[2] + z); return isWater(cx, cz) && Math.abs(waterLevel(cx, cz) - ripY) < 0.05; });
    }
    if (!ripCell) { hide(ripPart); return; }
    // Wading pushes a bow wave ahead of your legs.
    const local = ripIn(player.pos);
    if (local && moving && isWater(pcx, pcz)) ripGrid.disturb(local[0], local[1], 0.012 * dt * 60, 0.35);
    ripGrid.step(dt);
    if (ripGrid.energy() < 1e-7) { if (ripShown) { hide(ripPart); ripShown = false; } return; }
    ripGrid.writeMesh(ripGeo.positions, ripGeo.normals, 2.2);
    updatePartVertices(renderer, ripPart, ripGeo.positions, ripGeo.normals);
    writeBasis(ripPart.matrix, [ripOrigin[0], ripY + 0.008, ripOrigin[2]], [1, 0, 0], [0, 1, 0], [0, 0, 1], 1, 1, 1);
    ripShown = true;
  }
  let wadeT = 0;
  // Wet marks on dry floor: a puddle where you climb out and footprints for a few strides after, shrinking as they dry.
  const wet = createWetMarks();
  const wetMat = { color: [0.02, 0.04, 0.05], metallic: 0, roughness: 0.08, alphaMode: 'blend', opacity: 0.42 };
  const wetParts = wet.marks.map((_, i) => P(`Wet mark ${i}`, cylinder(), wetMat));
  const drawWet = () => wet.marks.forEach((m, i) => { const sh = wet.shape(m, time); if (!sh) { hide(wetParts[i]); return; } writeYaw(wetParts[i].matrix, sh.at, i * 1.3, sh.size, 0.004, sh.size * 0.8); });
  let wetStrides = 0, wetStepT = 0;
  const drawFx = () => { for (const [k, list] of Object.entries(fxParts)) effects.slots(k).forEach((p, i) => { if (!p.on) { hide(list[i]); return; } const sz = p.size * (1 - effects.fade(p) * 0.7); writeYaw(list[i].matrix, p.pos, 0, sz, k === 'foam' ? sz * 0.06 : sz, sz); if (k === 'spark') list[i].material.emissiveColor = p.color; }); };
  { const showBeam = blaster.showBeam; blaster.showBeam = (from, to, ...rest) => {
    const c = PROFILES[state.profile]?.color || [1, 0.85, 0.6];
    flashes.flash(from, { color: c, intensity: state.profile === 'scatter' ? 9 : 6, range: 7, life: 0.07 });
    if (to) flashes.flash(to, { color: c, intensity: 3, range: 3.5, life: 0.12 });
    return showBeam(from, to, ...rest);
  }; }
  parts.push(...blaster.parts);
  for (const p of parts) if (p.matrix[15] === 0) hide(p);

  const sky = sector.sky;
  // Planar reflection on the high tiers (67js water-reflection): the largest still water sheet becomes a mirror.
  // The wrapped water parts replace the originals in place, so the per-frame code keeps moving the same matrices.
  /** The water surface over a cell this frame (below POOL means drained). */
  const waterLevel = (x, z) => { const ch = at(x, z); return ch === 'x' || ch === 'B' ? (highWater ? -0.05 : -0.9) : rules.basin && (ch === '~' || ch === 'u' || ch === 'L') ? basinLevel : surface(x, z); };
  function placeWater() {
    for (const w of waterParts) {
      const c = center(w.x, w.z);
      const h = waterLevel(w.x, w.z);
      if (h < POOL + 0.02) hide(w.part);
      else writeYaw(w.part.matrix, [c[0], h - 0.01, c[2]], 0, CELL, 0.02, CELL);
    }
  }
  placeWater(); // the mirror finds the water by its placed sheets, so place them before the renderer is built
  let mirrorSurface = null;
  if (quality.reflection > 0) {
    const r = applyWaterReflection(parts);
    if (r.surface) {
      const swap = new Map();
      r.parts.forEach((p, i) => { if (p !== parts[i]) { swap.set(parts[i], p); parts[i] = p; } });
      for (const w of [...waterParts, ...tidal]) w.part = swap.get(w.part) || w.part;
      mirrorSurface = r.surface;
    }
  }
  const renderer = new Renderer67(canvas, parts, {
    ground: false, world: true, hdr: true, ...quality.renderer,
    environment: {
      keyIntensity: rules.openSky ? 1 : 0.04, fillIntensity: rules.openSky ? 0.6 : 0.1, ambientIntensity: rules.openSky ? 0.7 : rules.uv ? 0.08 : 0.15,
      fogColor: linear(sector.fog), fogDensity: rules.openSky ? 0.005 : 0.05 + sector.index * 0.006,
      skyTop: display(sky ? sky.top : sector.fog), skyBottom: display(sky ? sky.bottom : sector.fog), lightDirection: [0.4, 1, 0.3],
    },
  });
  { const draw = renderer.render.bind(renderer); renderer.render = (o) => timed('render', () => draw(o)); } // per-subsystem timing (debug/profile.js)
  let mirrorKey = mirrorSurface ? `${quality.reflection}/${quality.reflectionEvery}` : '';
  let detachMirror = mirrorSurface ? attachWaterReflection(renderer, mirrorSurface, { scale: quality.reflection, updateEvery: quality.reflectionEvery }) : null;
  // Automatic quality may redraw the mirror less often, at lower resolution, or drop it (tiers.js `thinning`).
  const keepMirror = () => {
    if (!mirrorSurface) return;
    const key = `${quality.reflection}/${quality.reflectionEvery}`;
    if (key === mirrorKey) return;
    mirrorKey = key;
    detachMirror?.();
    detachMirror = quality.reflection > 0 ? attachWaterReflection(renderer, mirrorSurface, { scale: quality.reflection, updateEvery: quality.reflectionEvery }) : null;
  };
  renderer.resize();
  // The depth target is fixed for the life of this scene: AO, haze and the post chain all need it.
  const hasDepth = !!quality.renderer.depth;
  let lastChain = [];
  if (hasDepth) installUserPasses(renderer);

  // ---------- Player ----------
  const player = { pos: opts.pos ? [...opts.pos] : [dockC[0] - dockWall[0] * 1.2, 0, dockC[2] - dockWall[1] * 1.2], yaw: 0, pitch: 0, floor: 0 };
  // Where you first stepped off: a yellow slide sends you back here (rides.js).
  const arrivedAt = [dockC[0] - dockWall[0] * 1.2, 0, dockC[2] - dockWall[1] * 1.2];
  player.yaw = opts.yaw ?? ([[0, -1, 0], [1, 0, -Math.PI / 2], [0, 1, Math.PI], [-1, 0, Math.PI / 2]].find(([dx, dz]) => !blocked(dx0 + dx, dz0 + dz))?.[2] ?? 0);
  let time = 0;
  let ripple = [0, -100, 0], rippleTime = -10;
  let waveTimer = 30;
  let nextLine = 8;
  let bob = 0;
  let wasWater = false;
  let saveTimer = 0;
  let moving = false;
  let stoppedAt = -10;
  let footstepCooldown = 0;
  let lastLoop = null;
  let scanTarget = null;
  let operating = 0;
  let lastPanelHealth = state.health;
  let waterT = 0;
  let stillT = 0;
  // What the player has been doing lately, for the omens (ai/habits.js).
  const habits = createHabits();
  // ?debug=ai: what every entity believes and intends, on screen (debug/aiview.js).
  const aiView = typeof location !== 'undefined' && new URLSearchParams(location.search).get('debug') === 'ai'
    ? (document.getElementById('ai-debug') || document.body.appendChild(Object.assign(document.createElement('pre'), { id: 'ai-debug', className: 'mono', style: 'position:fixed;left:8px;top:8px;z-index:98;margin:0;padding:8px 10px;max-width:60vw;font-size:11px;line-height:1.35;background:#080d10d9;color:#cfe8e4;pointer-events:none;white-space:pre-wrap' })))
    : null;
  let aiViewT = 0;
  let habLast = null, habHealth = state.health;
  let vel = [0, 0, 0];
  let hesitation = 0;
  let sink = 0;
  let healing = 0;
  let fumeSaid = false;
  const pick = (list) => list[Math.floor(random() * list.length)];
  const forwardVec = () => [-Math.sin(player.yaw), 0, -Math.cos(player.yaw)];
  hud.objective(hasCell ? (powered() ? 'Done. Return to the raft.' : K.carry) : K.find);
  sound.setSpace(rules.openSky ? 'dry' : 'room');
  if (opts.challenge === 'pump') setTimeout(() => { director.crescendo(); hud.say('DEZ', 'Pump\'s running and it\'s loud. Five cycles. Stay near it — it stalls without us.', 'crew'); }, 1500);
  if (state.highWater) hud.caption('[the water is up. The tidal floors are under. The air over the water is heavy.]');
  if (state.landing === key && !state.landingTaken?.[key]) {
    (state.landingTaken ||= {})[key] = true;
    state.patchKits = (state.patchKits || 0) + 2;
    state.cells = Math.min(3, state.cells + 1);
    hud.toast('MAINTENANCE LANDING · EQUIPMENT CRATES · +2 PATCH KITS · +1 CELL');
  }
  if (dockKind === 'repair') {
    hud.caption('[a maintenance platform: a dead compressor, a route diagram under plastic, a pile of discarded life vests]');
    setTimeout(() => hud.say('TUBS', 'Vests. Eleven of them. Somebody counted them off and left them here.', 'crew'), 3500);
  } else if (dockKind === 'water') hud.say('JUNE', 'The outlet\'s too high. Raise the pool, the raft floats up to it. Pump house first.', 'crew');
  else if (dockKind === 'winch') hud.say('DEZ', 'Gate came down behind us. Winch is manual, and it\'s going to be loud. We hold, you crank.', 'crew');
  else if (dockKind === 'retrieval') hud.say('JUNE', 'Container fell off a cart up here. Supplies. It\'s a detour. Your call.', 'crew');
  // The water stands where upstream left it (flow.js): the crew notice when it is off its line.
  { const l = arrivalLine(headHere); if (l && followers.length) setTimeout(() => hud.say(followers[0].id.toUpperCase(), l, 'crew'), 4000); }
  if (find('d').length) hud.say('DEZ', drained ? 'Valve worked. That passage is drained. Walk it dry.' : 'You missed the valve, so that passage is still flooded. Watch the water.', 'crew');
  if (rules.uv) hud.say('DEZ', 'Black light. Hold right-click to scan: the marks only show up in the beam.', 'crew');
  if (rules.currents) hud.say('TUBS', 'Currents. The pump control stops them. Restart it before you board.', 'crew');
  if (rules.waves) hud.say('JUNE', 'Waves every fourteen seconds. Stay on the beach when one comes in.', 'crew');
  if (lifeguard) hud.say('MARS', `Lifeguard on the tower. Its rule: ${ruleText.replace('\n', ' ').toLowerCase()}.`, 'crew');

  const spawnBloom = (pos, dormant = false) => {
    const b = blooms.find((x) => !x.active);
    // A wave arrives suspicious, heading for where you were; one lying on the floor knows nothing yet.
    if (b) b.perc = createPerceiver(dormant ? {} : { awareness: 0.6, lastKnown: [...player.pos] });
    // What it does with that (pursuit.js): it never reads where you really are once it has lost you; it goes to
    // where it last sensed you, searches there, then drifts back to the grate it came out of.
    if (b) b.pur = createPursuit({ home: [...pos], profile: 'bloom' });
    if (b) Object.assign(b, { active: true, pos: [...pos], hp: 2 + (sector.index > 3 ? 1 : 0), phase: random() * 6, dying: 0, stagger: 0, flash: 0, windup: 0, retreat: false, ch: [1, 1], dormant, waking: 0, lunge: 0, woken: false, floorY: pos[1] });
    return b;
  };
  // Placed Blooms wait collapsed on the floor: a heap of wet vinyl, a dropped jacket. Close enough, it breathes in.
  let dormantTold = false;
  for (const [x, z] of find('b')) {
    const wd = DIRS.find(([dx, dz]) => isWall(x + dx, z + dz)) || [0, 0];
    const c = center(x, z);
    spawnBloom([c[0] + wd[0] * (CELL / 2 - 0.7), floorTop(x, z) + 0.07, c[2] + wd[1] * (CELL / 2 - 0.7)], true);
  }
  const spawnRecent = new Map();
  /** A wave spawns out of sight: an open cell at least 14 m away. */
  function wave(count, flank = false) {
    const options = [];
    for (let z = 0; z < H; z++) for (let x = 0; x < W; x++) if (!blocked(x, z) && distance(center(x, z), player.pos) > (flank ? 9 : 14)) options.push(center(x, z));
    if (!options.length) return;
    if (!flank) {
      // Out of sight, at a fair distance, ahead of where you are looking, not where the last one came from
      // (spawnscore.js). Falls back to any far cell if every candidate is in view.
      const eye = add(player.pos, [0, 1.6, 0]);
      const ranked = scoreSpawns(options.map((p) => ({ pos: p })), { eye, forward: forwardVec(), visible: (p) => lineOfSight(eye, add(p, [0, 1, 0])), near: 12, far: 30, recent: spawnRecent, now: time, random });
      for (let k = 0; k < count; k++) {
        const c = ranked.filter((r) => r.score > 0)[k % Math.max(1, ranked.filter((r) => r.score > 0).length)] || ranked[0];
        spawnRecent.set(c.id, time);
        spawnBloom(add(c.pos, [0, 1.2 + random(), 0]));
      }
      return;
    }
    // Flanking: spread the group around you by direction, so it comes from more than one side.
    const byQuarter = [[], [], [], []];
    for (const o of options) {
      const a = Math.atan2(o[0] - player.pos[0], o[2] - player.pos[2]);
      byQuarter[Math.floor(((a + Math.PI) / (Math.PI * 2)) * 4) % 4].push(o);
    }
    const quarters = byQuarter.filter((q) => q.length);
    for (let k = 0; k < count; k++) {
      const q = quarters[k % quarters.length];
      spawnBloom(add(q[Math.floor(random() * q.length)], [0, 1.2 + random(), 0]));
    }
  }

  const director = createDirector(random, { relax: [30, 46], level: sector.index });

  // ---------- Omens on foot ----------
  let fomen = null, fomenCool = 28 + random() * 18, lastFomen = '', fused = new Set();
  const doorDist = () => (door ? Math.hypot(door.hinge[0] - player.pos[0], door.hinge[2] - player.pos[2]) : 99);
  let viewEye = [0, 1.6, 0], viewDir = [0, 0, -1];
  const panTo = (p) => soundDir(viewEye, viewDir, p).pan;
  /** Play a sound from `p` as heard from here: through a wall it comes out duller and quieter (audio occlusion). */
  // Behind a wall it would be muffled, but the facility is ducted (audio/vents.js): if the sound is near one vent and you
  // are near another, it comes out of yours, thin and metallic, from above.
  const ventHeard = { n: 0, last: null, told: false };
  const heard = (p, fn) => {
    if (!viewEye || lineOfSight(viewEye, p)) return sound.occluded(0, fn);
    const r = ventRoute(p, viewEye, vents, { sees: (a, b) => lineOfSight(a, b) });
    if (!r) return sound.occluded(1, fn);
    ventHeard.n++; ventHeard.last = { ...r, src: p };
    if (!ventHeard.told && sector.index > 0) { ventHeard.told = true; hud.caption('[that came out of the vent above you. It is in the next room]'); }
    return sound.vented(panTo(r.at), r.gain, fn);
  };
  function startFomen(kind) {
    lastFomen = kind;
    fused.add(kind);
    fomen = { kind, t: 0 };
    const crew = Object.keys(state.crewState || {}).filter((c) => !(state.forgotten || []).includes(c) && state.crewState[c] !== 'hurt' && followers.some((f) => f.id === c));
    const who = (crew[0] || state.name).toUpperCase();
    director.omen(0.3, kind === 'forced' ? 30 : 14); // the door is the event: no swarm on top of it
    if (kind === 'handle') { hud.hush(12); sound.lever(panTo(door.hinge)); hud.caption('[the handle of the service door is turning — slowly — nobody behind the glass]'); }
    else if (kind === 'crack') { hud.hush(12, who, 'Did that door just open?'); sound.chair(panTo(door.hinge)); hud.caption('[the service door opens a few centimetres, and stops]'); }
    else if (kind === 'keyhole') { hud.hush(10); door.streamT = 10; hud.caption('[water running out of the service door\'s keyhole. The lock was dry a minute ago]'); }
    else if (kind === 'forced') { hud.hush(20); fomen.push = 0; hud.caption('[something is forcing the service door — get to it and HOLD IT SHUT]'); hud.say(who, 'The door — someone hold the door!', 'crew'); }
    else if (kind === 'lights') {
      hud.hush(14, who, 'Lights. Stay close.');
      fomen.order = lamps.filter((l) => !l.broken && distance(l.pos, player.pos) < 22).sort((a, b) => distance(b.pos, player.pos) - distance(a.pos, player.pos));
      fomen.i = 0; fomen.step = 0;
      hud.caption('[the lights are going out — one at a time — toward you]');
    }
    else if (kind === 'extraStep') fomen.armed = true;
    else if (kind === 'silence') { hud.hush(24); sound.silence(); director.omen(0.25, 24); } // no caption, no prompt, no attack: the pumps simply stop
    else if (kind === 'drain') { sound.gurgle(); setTimeout(() => { sound.breath(0); hud.caption('[the drain empties — and at the end of it, a breath drawn in]'); }, 1900); hud.hush(10); }
    else if (kind === 'echo') { hud.say(who, 'Radio check. Everyone okay?', 'crew'); setTimeout(() => { hud.say('VOICE · UNDER THE WATER', '…okay?', 'voice'); hud.caption('[the last word again — from under the water]'); }, 3200); hud.hush(12); }
    else if (kind === 'name') { sound.gurgle(); setTimeout(() => { hud.say('VOICE · THE DRAIN', `${state.name}?`, 'voice'); hud.caption('[your own voice, calling your name, from the drain]'); }, 1200); hud.hush(12); }
  }
  function endFomen() { if (fomen?.kind === 'silence') sound.release(); fomen = null; fomenCool = 40 + random() * 35; }
  // ---------- High Drift: a false route (the audit's third stage) ----------
  // Once per dock, from Drift 70, while you are not looking: a doorway in a wall, dark beyond, the way on that is not on
  // the survey. It is still a wall. Walk up to it and your hand is flat on tile, and the doorway is gone. Only the
  // picture lies: collision, routing and the survey map are untouched.
  const falseDoor = (() => {
    const cands = [];
    for (let z = 0; z < H; z++) for (let x = 0; x < W; x++) {
      if (at(x, z) !== '#' || !wallParts.has(`${x},${z}`) || (eCell && x === eCell[0] && z === eCell[1])) continue;
      for (const [dx, dz] of DIRS) if (at(x + dx, z + dz) === '.' && Math.abs(x + dx - dx0) + Math.abs(z + dz - dz0) > 2) cands.push([x, z, dx, dz]);
    }
    return { cands, gap: falseGap, lintel: falseLintel, cell: null, face: null, shown: false, done: false };
  })();
  function showFalseDoor(force = false) {
    const F = falseDoor;
    if (F.shown || F.done || !F.cands.length) return false;
    const faceOf = ([x, z, dx, dz]) => { const c = center(x, z); return [c[0] + dx * (CELL / 2 + 0.012), 1.05, c[2] + dz * (CELL / 2 + 0.012)]; };
    const ok = F.cands.filter((k) => { const f = faceOf(k), d = Math.hypot(f[0] - player.pos[0], f[2] - player.pos[2]); return d > 5 && d < 22 && (force || !inViewNow(f)); });
    if (!ok.length) return false;
    const k = ok[Math.floor(random() * ok.length)];
    const f = faceOf(k), yaw = Math.atan2(k[2], k[3]);
    writeYaw(F.gap.matrix, f, yaw, 1.15, 2.1, 0.02);
    writeYaw(F.lintel.matrix, [f[0] + k[2] * 0.005, 2.14, f[2] + k[3] * 0.005], yaw, 1.35, 0.12, 0.03);
    Object.assign(F, { cell: [k[0], k[1]], face: f, shown: true });
    return true;
  }
  function closeFalseDoor(told) {
    const F = falseDoor;
    if (!F.shown) return;
    hide(F.gap); hide(F.lintel);
    F.shown = false;
    if (told) {
      F.done = true;
      hud.caption('[tile. Your hand is flat on tile. There was never a doorway here]');
      director.omen(0.2, 6);
      jolt(0.3);
      events.ledger?.('changes', `${sector.name}: at high Drift a doorway showed where there was only wall`);
    }
  }
  function updateFalseDoor() {
    const F = falseDoor;
    if (F.done || sector.index === 0) return;
    const high = driftStage(state.drift) === 'high';
    if (!F.shown) { if (high) showFalseDoor(); return; }
    // You reach the wall where the doorway seemed to be.
    if (Math.hypot(player.pos[0] - F.face[0], player.pos[2] - F.face[2]) < 1.1) return closeFalseDoor(true);
    // Drift has come down: the wall is plain again, but only once you are not looking.
    if (state.drift < 55 && !inViewNow(F.face)) closeFalseDoor(false);
  }

  // ---------- High Drift: a corridor you came down is tiled over (ai/corridor.js) ----------
  // Once per dock, never in the first attraction: a corridor cell you walked through at least twenty seconds ago, out
  // of sight and empty, is closed with old tile, but only if everything else can still be reached. It is a real wall
  // while it stands. It opens again (unseen) when Drift falls or after ninety seconds.
  const corridor = { done: false, told: false, t: 0, walked: new Map(), isCorridor: new Map() };
  const corridorCell = (x, z) => {
    const k = `${x},${z}`;
    if (!corridor.isCorridor.has(k)) corridor.isCorridor.set(k, !isWater(x, z) && zoneAt(x, z, { open: (a, b) => at(a, b) !== '#', water: isWater }) === 'tile');
    return corridor.isCorridor.get(k);
  };
  const nearCell = (p, c) => { const [px, pz] = cellOf(p[0], p[2]); return Math.abs(px - c[0]) <= 1 && Math.abs(pz - c[1]) <= 1; };
  function closeCorridor() {
    const [px, pz] = cellOf(player.pos[0], player.pos[2]);
    const cands = [...corridor.walked.keys()].map((k) => k.split(',').map(Number));
    const c = chooseClosure(cands, { open: (x, z) => !isWall(x, z) && !blocked(x, z), W, H, start: [px, pz], now: time, lastAt: (c) => corridor.walked.get(c.join()),
      busy: (c) => nearCell(player.pos, c) || followers.some((f) => f.pos && nearCell(f.pos, c)) || blooms.some((b) => b.active && nearCell(b.pos, c)) || (!!lifeguard?.pos && nearCell(lifeguard.pos, c)),
      seen: (c) => { const p = center(...c); return inViewNow([p[0], 1.5, p[2]]); } });
    if (!c) return null;
    closedCell = c;
    const p = center(...c);
    writeYaw(closedWall.matrix, [p[0], wallH / 2 - 0.5, p[2]], 0, CELL, wallH + 1, CELL);
    corridor.t = 0;
    return c;
  }
  function openCorridor() { closedCell = null; hide(closedWall); corridor.done = true; }
  function updateCorridor(dt, calm) {
    const [px, pz] = cellOf(player.pos[0], player.pos[2]);
    if (corridorCell(px, pz)) corridor.walked.set(`${px},${pz}`, time);
    if (corridor.done || sector.index === 0) return;
    if (!closedCell) { if (driftStage(state.drift) === 'high' && calm && !fomen) closeCorridor(); return; }
    corridor.t += dt;
    // Its near face, toward you: the cell's centre is inside the new wall, where no line of sight reaches.
    const p = center(...closedCell), toMe = normalize([player.pos[0] - p[0], 0, player.pos[2] - p[2]]);
    const face = [p[0] + toMe[0] * (CELL / 2 + 0.15), 1.5, p[2] + toMe[2] * (CELL / 2 + 0.15)];
    if (!corridor.told && inViewNow(face) && distance(face, player.pos) < 16) {
      corridor.told = true;
      hud.caption('[the corridor you came down is tiled over. The grout is old, and dry]');
      director.omen(0.15, 8);
      events.ledger?.('changes', `${sector.name}: at high Drift a corridor you had walked was a wall`);
    }
    if ((state.drift < 55 || corridor.t > 90) && !inViewNow(face)) openCorridor();
  }

  // ---------- Moderate Drift (ai/driftfx.js): a voice from the wrong side; an object on a spot you already passed ----------
  const trail = []; let trailT = 0;
  const moved = { at: null, moves: 0, noticed: false, cool: 15 + random() * 15, sightings: 0 };
  let voiceT = 45 + random() * 30, voices0 = 0;
  const VOICE_LINES = ['Over here.', 'Keep moving. I\'m right behind you.', 'Did you hear that?', 'This way.'];
  function wrongVoice() {
    const f = followers.filter((x) => x.pos && !(state.forgotten || []).includes(x.id))[0];
    if (!f) return null;
    const fwd = forwardVec(), real = sideWord([fwd[0], fwd[2]], [f.pos[0] - player.pos[0], f.pos[2] - player.pos[2]]), fake = OPPOSITE[real];
    // A point on the side it seems to come from, for the pan.
    const dir = { ahead: fwd, 'behind you': scale(fwd, -1), 'to your right': [-fwd[2], 0, fwd[0]], 'to your left': [fwd[2], 0, -fwd[0]] }[fake];
    const from = add(player.pos, scale(dir, 6));
    sound.whispers(panTo(from));
    const name = f.id[0].toUpperCase() + f.id.slice(1);
    hud.say(f.id.toUpperCase(), VOICE_LINES[voices0++ % VOICE_LINES.length], 'crew');
    hud.caption(`[${name}'s voice, from ${fake}. ${name} is ${real}]`);
    return { real, fake, who: f.id };
  }
  function placeMoved() {
    if (!movedSign) return null;
    const pos = pickPassed(trail, { now: time, me: player.pos, random, inView: (p) => inViewNow(add(p, [0, 0.5, 0])) });
    if (!pos) return null;
    const [cx, cz] = cellOf(pos[0], pos[2]);
    placeModel(movedSign, [pos[0], floorTop(cx, cz), pos[2]], Math.atan2(player.pos[0] - pos[0], player.pos[2] - pos[2]));
    Object.assign(moved, { at: [pos[0], floorTop(cx, cz), pos[2]], noticed: false, cool: 25 + random() * 20 });
    moved.moves++;
    return moved.at;
  }
  // ---------- Acoustic zones and the muffle under water (audio/zones.js) ----------
  // Where you stand decides the reverb: a corridor rings, a pool hall is long and wet, an annex is a room, the roof is
  // dry. With your head under the water (wading in deep, held under) everything goes dull.
  const zones = createZoneTracker();
  const acousticOpen = (x, z) => at(x, z) !== '#';
  let acousticZone = null, submerged = false;
  function updateAcoustics(dt, eye) {
    const [cx, cz] = cellOf(player.pos[0], player.pos[2]);
    const z = zones.step(zoneAt(cx, cz, { open: acousticOpen, water: isWater, openSky: !!rules.openSky }), dt);
    if (z !== acousticZone) { acousticZone = z; sound.setSpace(z); }
    const under = eye[1] < waterLevel(cx, cz) || (undertow.alive && undertow.holding > 0) || floaters.some((f) => f.state === 'holding');
    if (under !== submerged) { submerged = under; sound.setMuffle(under); }
  }

  // ---------- The reflection (ai/reflection.js) ----------
  // At the edge of still water you see yourself in it. From moderate Drift it follows you late; at high Drift, once
  // per dock, it stops following and looks up at where you are now, and is gone when you look away.
  const refl = { history: [], mode: 'follow', own: null, spent: false, shown: false, seenT: 0, told: false, sightings: 0 };
  /** The point in the nearest still water where you would see yourself: just past the edge, toward you. */
  function reflectionSpot() {
    const [cx, cz] = cellOf(player.pos[0], player.pos[2]);
    if (isWater(cx, cz)) return null; // standing in it: the ripples you make hide it
    let best = null;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const x = cx + dx, z = cz + dz;
      if (!isWater(x, z) || (at(x, z) === 'w' && waveOn)) continue;
      const c = center(x, z), h = CELL / 2;
      // The nearest point of that cell's square, then a little further in.
      const n = [clamp(player.pos[0], c[0] - h, c[0] + h), 0, clamp(player.pos[2], c[2] - h, c[2] + h)];
      const d = Math.hypot(n[0] - player.pos[0], n[2] - player.pos[2]);
      if (d > SEE_RANGE - 0.5 || (best && d >= best.d)) continue;
      const dir = d > 0.01 ? [(n[0] - player.pos[0]) / d, 0, (n[2] - player.pos[2]) / d] : [c[0] - player.pos[0], 0, c[2] - player.pos[2]];
      const len = Math.hypot(dir[0], dir[2]) || 1;
      const img = [n[0] + (dir[0] / len) * 0.5, 0, n[2] + (dir[2] / len) * 0.5];
      const level = waterLevel(x, z), depth = level - floorTop(x, z);
      best = { d, feet: [img[0], level, img[2]], tilt: tiltFor(depth), cell: [x, z] };
    }
    return best;
  }
  function poseReflection(feet, yaw, tilt, walk, pace) {
    poseStanding(selfFig, { feet, yaw, walk, pace });
    const axis = [Math.sin(yaw), 0, Math.cos(yaw)];
    for (const part of selfFig.all) if (part.matrix[13] > -100) turnUnder(part.matrix, feet, axis, tilt);
  }
  function hideReflection() { if (refl.shown) { hideCrewFigure(selfFig); refl.shown = false; } }
  function updateReflection(dt, calm) {
    const spot = reflectionSpot();
    const yawNow = player.yaw + Math.PI; // the figure's facing (crewfigure.js) for the way you face
    refl.history.push({ t: time, yaw: yawNow, pos: [...player.pos] });
    trimHistory(refl.history, time, 2);
    if (refl.own) {
      const O = refl.own, there = add(O.feet, [0, -0.3, 0]);
      const away = Math.hypot(player.pos[0] - O.from[0], player.pos[2] - O.from[2]);
      if (!refl.told && away > LEFT_BEHIND && inViewNow(there)) {
        refl.told = true; refl.sightings++;
        hud.caption('[in the water your reflection has not moved. It is looking up at where you are now]');
        director.omen(0.12, 5);
      }
      if (refl.told && !inViewNow(there)) { refl.own = null; refl.spent = true; hideReflection(); return; }
      // It turns, slowly, to keep looking at you.
      const want = Math.atan2(player.pos[0] - O.feet[0], player.pos[2] - O.feet[2]);
      O.yaw += Math.atan2(Math.sin(want - O.yaw), Math.cos(want - O.yaw)) * Math.min(1, dt * 1.5);
      poseReflection(O.feet, O.yaw, O.tilt, 0, 0);
      refl.shown = true;
      return;
    }
    if (!spot) { hideReflection(); refl.seenT = 0; return; }
    refl.mode = reflectionMode(state.drift, { sectorIndex: sector.index, spent: refl.spent });
    const pose = refl.mode === 'follow' ? refl.history[refl.history.length - 1] : delayedPose(refl.history, time, LAG_SECONDS);
    // The image moves with you: offset from where you stood then, by as much as you have moved since.
    const shift = [pose.pos[0] - player.pos[0], 0, pose.pos[2] - player.pos[2]];
    const feet = [spot.feet[0] + shift[0], spot.feet[1], spot.feet[2] + shift[2]];
    const i = refl.history.indexOf(pose), prev = refl.history[Math.max(0, i - 1)];
    const v = prev && pose.t > prev.t ? Math.hypot(pose.pos[0] - prev.pos[0], pose.pos[2] - prev.pos[2]) / (pose.t - prev.t) : 0;
    poseReflection(feet, pose.yaw, spot.tilt, pose.t * 7, Math.min(1, v / 4));
    refl.shown = true;
    if (inViewNow(add(feet, [0, -0.3, 0]))) refl.seenT += dt; else refl.seenT = 0;
    if (refl.mode === 'own' && calm && !fomen && refl.seenT > 1.5) {
      refl.own = { feet, yaw: pose.yaw, tilt: spot.tilt, from: [...player.pos] };
      refl.told = false;
    }
  }

  function updateModerateDrift(dt, calm) {
    if ((trailT -= dt) <= 0) { trailT = 1; trail.push({ t: time, pos: [...player.pos] }); if (trail.length > 60) trail.shift(); }
    const stage = driftStage(state.drift);
    const on = sector.index > 0 && (stage === 'moderate' || stage === 'high');
    if (!on) {
      // Below it, the sign is put away, but only where you are not looking.
      if (moved.at && !inViewNow(add(moved.at, [0, 0.5, 0]))) { hideMoved(); moved.at = null; }
      return;
    }
    if (moved.at && !moved.noticed && inViewNow(add(moved.at, [0, 0.5, 0])) && distance(moved.at, player.pos) < 14) {
      moved.noticed = true; moved.sightings++;
      hud.caption(moved.sightings === 1 ? '[a wet floor sign, standing where you walked a minute ago. It was not there]' : '[the sign again. Somewhere you have already been]');
      director.omen(0.1, 4);
    }
    if ((moved.cool -= dt) <= 0 && (!moved.at || !inViewNow(add(moved.at, [0, 0.5, 0])))) { if (!placeMoved()) moved.cool = 4; }
    if (calm && !fomen && followers.length && (voiceT -= dt) <= 0) { voiceT = 60 + random() * 40; wrongVoice(); }
  }

  // ---------- Low Drift: footsteps that stop when you look (the audit's first Drift stage) ----------
  // From Drift 30, now and then: someone walking behind you, out of sight. Turn and look at where they are and they stop.
  // Nothing is there. It brings nothing with it; it is information you cannot trust, not a threat.
  let driftSteps = null, driftStepsT = 70 + random() * 30, driftStepsTold = false;
  function startDriftSteps() {
    const back = scale(forwardVec(), -1);
    const cands = floorCells.map(([x, z]) => { const c = center(x, z); return [c[0], floorTop(x, z), c[2]]; })
      .filter((p) => { const d = Math.hypot(p[0] - player.pos[0], p[2] - player.pos[2]); return d > 7 && d < 15 && ((p[0] - player.pos[0]) * back[0] + (p[2] - player.pos[2]) * back[2]) > d * 0.6; });
    if (!cands.length) return null;
    driftSteps = { at: cands[Math.floor(random() * cands.length)], t: 0, next: 0, n: 0, stopped: false };
    return driftSteps;
  }
  function updateDriftSteps(dt, calm) {
    if (!driftSteps) {
      if (sector.index === 0 || state.drift < 30 || !calm || fomen) return;
      if ((driftStepsT -= dt) > 0) return;
      driftStepsT = 70 + random() * 40;
      startDriftSteps();
      return;
    }
    const D = driftSteps;
    D.t += dt;
    const where = add(D.at, [0, 1, 0]);
    if (inViewNow(where) || angleTo(viewEye, viewDir, where) < 0.6) {
      // Looked at: they stop, mid-stride.
      D.stopped = true;
      if (!driftStepsTold && D.n > 2) { driftStepsTold = true; hud.caption('[footsteps behind you. When you turn, they stop. Nobody there]'); }
      driftSteps = null;
      return;
    }
    if ((D.next -= dt) <= 0 && D.t < 8) { D.next = 0.55; D.n++; heard(D.at, () => sound.footstep(panTo(D.at), false)); }
    if (D.t >= 8) driftSteps = null;
  }

  // ---------- The Observer (ai/observer.js) ----------
  // From the third attraction on, once per dock: something that watches from where you cannot get to it, and is
  // somewhere else when you look back. It never attacks and cannot be shot.
  const watcher = createObserver();
  let watcherT = 50 + random() * 30, watcherTold = 0;
  const watcherHead = () => add(watcher.at, [0, 1.65, 0]);
  const inViewNow = (p) => angleTo(viewEye, viewDir, p) < 0.75 && lineOfSight(viewEye, p);
  function perchWatcher() {
    const cands = floorCells.map(([x, z]) => { const c = center(x, z); return [c[0], floorTop(x, z), c[2]]; });
    const at = choosePerch(cands, { me: player.pos, moves: watcher.moves, random, last: watcher.at,
      inView: (p) => inViewNow(add(p, [0, 1.65, 0])), sees: (p) => lineOfSight(add(p, [0, 1.65, 0]), viewEye) });
    if (!at) { watcher.mode = 'waiting'; watcherT = 3; hideCrewFigure(watcherFig); return false; }
    placeObserver(watcher, at);
    return true;
  }
  function updateObserver(dt, calm) {
    if (sector.index < 2 || watcher.mode === 'gone') return;
    if (watcher.mode === 'waiting') {
      if (!calm || fomen || state.downed) return;
      if ((watcherT -= dt) > 0) return;
      perchWatcher();
      return;
    }
    const head = watcherHead();
    poseStanding(watcherFig, { feet: watcher.at, yaw: Math.atan2(player.pos[0] - watcher.at[0], player.pos[2] - watcher.at[2]), walk: 0, pace: 0 });
    const looked = angleTo(viewEye, viewDir, head) < 0.35 && lineOfSight(viewEye, head);
    const ev = stepObserver(watcher, { dt, looked, dist: Math.hypot(watcher.at[0] - player.pos[0], watcher.at[2] - player.pos[2]) });
    if (ev === 'seen') {
      watcherTold++;
      hud.caption(watcherTold === 1 ? '[at the far end, someone in staff colours, standing still. Watching you]' : '[it is there again. Closer than before]');
      director.omen(0.15, 6);
      state.drift = Math.min(100, state.drift + 2);
    } else if (ev === 'move') {
      hideCrewFigure(watcherFig);
      perchWatcher();
    } else if (ev === 'leave') {
      hideCrewFigure(watcherFig);
      watcher.mode = 'gone';
      if (watcherTold) hud.caption('[the far end is empty. Where it stood, the tiles are dry: the only dry tiles in the hall]');
    }
  }

  // ---------- The Attendant acts (ai/attendant.js) ----------
  // Instructions over the public address that the facility then acts on. Most are honest. Once you have done as told
  // twice running, one may be false, and a false one always gets the number of guests wrong. Following a false one
  // costs you (the lights here go, or something is waiting where it sent you); ignoring any instruction costs nothing.
  let lastPrompts = []; // every prompt asked for last frame (tests: the one shown is only the most urgent)
  const attendantAI = { trust: 0, lastFalse: false, d: null, t: 0, held: 0, at: null, cool: 35 + random() * 15, issued: 0, lies: 0, caught: 0 };
  const learning = createLearning();
  let learnedSeen = false;
  const guestsHere = () => 1 + followers.filter((f) => !f.gone && !(state.forgotten || []).includes(f.id)).length;
  /** A door you have opened (a code door, a sensor gate), near you but not where you stand. */
  function openDoorNear() {
    const [px, pz] = cellOf(player.pos[0], player.pos[2]);
    const open = [...(keypadOpen ? keypads.map((k) => ({ x: k.x, z: k.z, name: 'code door' })) : []), ...(gateOpen ? gates.map((g) => ({ x: g.x, z: g.z, name: 'lagoon gate' })) : [])];
    return open.find((o) => { const c = center(o.x, o.z), dd = Math.hypot(c[0] - player.pos[0], c[2] - player.pos[2]);
      return dd < 14 && Math.abs(o.x - px) + Math.abs(o.z - pz) > 1; }) || null;
  }
  /** The crewmate you are standing with for a buddy check (present, remembered, within `reach`), or null. */
  const buddyOf = (reach = BUDDY.reach) => followers.find((f) => !f.gone && f.pos && !(state.forgotten || []).includes(f.id) && Math.hypot(f.pos[0] - player.pos[0], f.pos[2] - player.pos[2]) < reach) || null;
  function issueDirective(force = {}) {
    const near = floorCells.filter(([x, z]) => { const c = center(x, z); const dd = Math.hypot(c[0] - player.pos[0], c[2] - player.pos[2]); return dd > 10 && dd < 24; });
    const cell = near.length ? near[Math.floor(random() * near.length)] : null;
    const place = cell ? (() => { const c = center(...cell); return { pos: [c[0], floorTop(...cell), c[2]], name: placeName(c[0] - player.pos[0], c[2] - player.pos[2]) }; })() : null;
    const nearExit = force.kind ? force.kind === 'gate' : powered() && Math.hypot(raftPos[0] - player.pos[0], raftPos[2] - player.pos[2]) < 10;
    const doorCell = openDoorNear();
    const door = doorCell && { name: doorCell.name };
    const water = floorCells.length && [...Array(9)].some((_, i) => isWater(...cellOf(player.pos[0] + ((i % 3) - 1) * 6, player.pos[2] + (Math.floor(i / 3) - 1) * 6)));
    const buddy = !!buddyOf(Infinity);
    const d = chooseDirective({ trust: attendantAI.trust, lastFalse: attendantAI.lastFalse, sectorIndex: sector.index, guests: guestsHere(), place, area: 'this hall', random, kind: force.kind ?? null, lie: force.lie ?? (state.custom?.chapter && !chapterAllows(state.chapterBeat).lies ? false : null), nearExit, door, water, buddy });
    attendantAI.tried = false;
    // An honest closure really holds the gate; a false one leaves it open (the boarding prompt says so).
    attendantAI.gateT = d.kind === 'gate' && !d.lie ? d.seconds : 0;
    attendantAI.gateHealth = state.health;
    // A lock: an honest one really shuts the door; a false one leaves it open, and walking through it is noticed.
    attendantAI.lockAt = d.kind === 'lock' ? [doorCell.x, doorCell.z] : null;
    attendantAI.lockT = d.kind === 'lock' && !d.lie ? d.seconds : 0;
    lockCell = attendantAI.lockT > 0 ? attendantAI.lockAt : null;
    // A dose: an honest one really clouds the water, and nothing in it can take hold while it lasts.
    attendantAI.doseT = d.kind === 'dose' && !d.lie ? d.seconds : 0;
    if (attendantAI.doseT) { if (undertow.holding > 0) undertow.holding = 0; floaters.forEach((f) => { if (f.state === 'holding') f.holdT = 0; }); setTimeout(() => hud.caption('[the water turns milky. Whatever was moving in it goes still]'), 1500); }
    attendantAI.d = d; attendantAI.t = 0; attendantAI.held = 0; attendantAI.at = [...player.pos]; attendantAI.issued++;
    if (d.lie) attendantAI.lies++;
    sound.chime?.();
    hud.say('THE ATTENDANT', d.text, 'attendant', true);
    // The field notes (fieldnotes.js): what it said, beside how many of you there were. Read in the pause journal.
    noteClaim(state.claims ||= [], { sector: sector.name, said: d.count, actual: guestsHere(), what: d.kind, t: time });
    return d;
  }
  // Water that breaks the facility's rules (ai/wrongwater.js): once per dock, rings on still water that close on a
  // point instead of spreading from it. Never explained; the crew remark on it only if one of them is there to see.
  const wrongWater = { done: false, wait: 50, at: null, t: 0, rings: 0, witness: null };
  function updateWrongWater(dt, quiet) {
    const Wn = wrongWater;
    if (Wn.at) {
      Wn.t += dt;
      while (Wn.rings < RING_TIMES.length && Wn.t >= RING_TIMES[Wn.rings]) { field.impulse(Wn.at, 0.9, time, { inward: true }); Wn.rings++; }
      return;
    }
    if (!wrongWaterMay({ sectorIndex: sector.index, done: Wn.done, quiet })) return;
    if ((Wn.wait -= dt) > 0) return;
    const cands = waterParts.filter((w) => isWater(w.x, w.z)).map((w) => { const c = center(w.x, w.z); return [c[0], waterLevel(w.x, w.z), c[2]]; });
    const p = ringSpot(cands, player.pos, (q) => inViewNow([q[0], q[1] + 0.05, q[2]]));
    if (!p) { Wn.wait = 3; return; }
    Wn.done = true; Wn.at = p; Wn.t = 0;
    const w = followers.find((f) => !f.gone && f.pos && distance(f.pos, p) < 14);
    if (w) {
      Wn.witness = w.id;
      events.ledger?.('changes', `${sector.name}: rings on still water that closed on a point instead of spreading from it`);
      setTimeout(() => hud.say(w.id.toUpperCase(), 'Did you see that? The rings. They went in.', 'crew'), 2600);
    }
  }
  function updateAttendant(dt, calm) {
    const A = attendantAI, d = A.d;
    // The gate counts down whatever happens to the instruction, so it can never stay shut.
    if (A.gateT > 0) {
      A.gateT = Math.max(0, A.gateT - dt);
      // Never a trap: hurt while it holds the gate, and it opens.
      if (state.health < A.gateHealth - 0.5) { A.gateT = 0; hud.toast('SAFETY OVERRIDE · BOARDING GATE OPEN'); }
      A.gateHealth = state.health;
    }
    if (A.lockT > 0) {
      A.lockT = Math.max(0, A.lockT - dt);
      if (state.health < A.lockHealth - 0.5) { A.lockT = 0; hud.toast('SAFETY OVERRIDE · DOOR OPEN'); }
      if (A.lockT === 0) lockCell = null;
    }
    A.lockHealth = state.health;
    if (A.doseT > 0) A.doseT = Math.max(0, A.doseT - dt);
    // It said leave the water: being in it after the grace is not doing as told.
    if (d?.kind === 'dose' && A.t > d.grace && inWaterAt(player.pos[0], player.pos[2])) A.tried = true;
    // It said the door was locked: walking through it is trying it.
    if (d?.kind === 'lock' && A.lockAt) { const [px, pz] = cellOf(player.pos[0], player.pos[2]); if (px === A.lockAt[0] && pz === A.lockAt[1]) A.tried = true; }
    if (!d) {
      if (!calm || fomen || state.downed) return;
      if ((A.cool -= dt) > 0) return;
      issueDirective();
      return;
    }
    A.t += dt;
    const near = Math.hypot(player.pos[0] - A.at[0], player.pos[2] - A.at[2]) < 2.5;
    if (d.kind === 'wait' && near) A.held += dt;
    if (d.kind === 'buddy' && buddyOf()) A.held += dt;
    const outcome = judgeDirective(d, { tried: A.tried, held: A.held, t: A.t, moved: d.kind === 'wait' && !near, distance: d.pos ? Math.hypot(player.pos[0] - d.pos[0], player.pos[2] - d.pos[2]) : Infinity });
    if (!outcome) return;
    if (outcome === 'complied' && d.lie) {
      // It was wrong about how many of you there are, and you did as it said.
      if (d.kind === 'gate') {
        // You waited at a gate that was never closed.
        hud.caption('[the gate was open the whole time. Its lamp was green]');
      } else if (d.kind === 'lock') {
        hud.caption(`[the ${d.door} stood open the whole time. Nothing was being serviced]`);
      } else if (d.kind === 'dose') {
        // Nothing was dosed. It kept you on the dry tiles, and something was there with you.
        const dry = floorCells.filter(([x, z]) => !isWater(x, z) && distance(center(x, z), player.pos) > 5 && distance(center(x, z), player.pos) < 11);
        const c = dry.length ? center(...dry[Math.floor(random() * dry.length)]) : null;
        if (c && spawnBloom([c[0], 1.2, c[2]])) hud.caption('[the water never clouded. Something was waiting on the dry tiles]');
        else { if (!fomen && lamps.some((l) => !l.broken && distance(l.pos, player.pos) < 22)) startFomen('lights'); hud.caption('[the water never clouded. The lights over the dry floor go out]'); }
      } else if (d.kind === 'buddy') {
        // It counted a guest who is not one of you, and kept you standing still while that one came.
        const fwd = forwardVec();
        const ring = find('.').map(([x, z]) => center(x, z)).filter((c) => { const l = Math.hypot(c[0] - player.pos[0], c[2] - player.pos[2]); return l > 3 && l < 14; });
        const back = ring.filter((c) => { const v = [c[0] - player.pos[0], c[2] - player.pos[2]]; return (v[0] * fwd[0] + v[1] * fwd[2]) / Math.hypot(...v) < -0.3; });
        const pool = back.length ? back : ring; // behind you if there is floor there, else somewhere near
        const c = pool.length ? pool[Math.floor(random() * pool.length)] : null;
        const extra = d.count > guestsHere();
        if (c && spawnBloom([c[0], 1.2, c[2]])) hud.caption(extra ? '[it counted one more of you than there are. The one it counted is behind you]' : '[it counted one fewer of you. Something has taken a place in the line, behind you]');
        else { if (!fomen && lamps.some((l) => !l.broken && distance(l.pos, player.pos) < 22)) startFomen('lights'); hud.caption('[the count was wrong. The lights over the line go out]'); }
      } else if (d.kind === 'wait') {
        if (!fomen && lamps.some((l) => !l.broken && distance(l.pos, player.pos) < 22)) startFomen('lights');
        else { hud.caption('[the lights in this hall go out, then come back on]'); director.omen(0.3, 10); }
      } else if (spawnBloom(add(d.pos, [1.5, 1.2, 0]))) {
        hud.caption('[nobody from the staff. Something was waiting where it sent you]');
      } else {
        // Every Bloom is already out: the lights here go instead.
        if (!fomen && lamps.some((l) => !l.broken && distance(l.pos, player.pos) < 22)) startFomen('lights');
        hud.caption('[nobody from the staff. The lights over the gallery go out, one by one]');
      }
      events.facility?.('attendant-lie-followed');
    } else if (outcome === 'complied' && d.kind === 'buddy') {
      // An honest count, with a crewmate at your side: the water's peace loosens its hold.
      state.drift = Math.max(0, state.drift - BUDDY.steady);
      hud.say('THE ATTENDANT', `Thank you. ${countWord(d.count)[0].toUpperCase()}${countWord(d.count).slice(1)} ${d.count === 1 ? 'guest' : 'guests'}, all accounted for.`, 'attendant');
    } else if (outcome === 'complied') {
      hud.say('THE ATTENDANT', d.kind === 'gate' ? 'Thank you. The boarding gate is open.' : d.kind === 'dose' ? 'Thank you. The pools are open.' : d.kind === 'lock' ? `Thank you. The ${d.door} is open.` : 'Thank you.', 'attendant');
    } else if (d.lie) {
      A.caught++;
      if (d.kind === 'lock') hud.caption(`[you walk through the ${d.door}. It was never locked]`);
      if (d.kind === 'dose') hud.caption('[you are in the water. It is as clear as it was. Nothing was dosed]');
      if (d.kind === 'buddy') hud.caption(`[you did not pair up. It had counted ${countWord(d.count)} of you anyway]`);
      hud.say('THE ATTENDANT', 'Thank you for your patience.', 'attendant'); // it carries on as if you had
    }
    A.trust = d.lie ? 0 : nextTrust(A.trust, outcome);
    A.lastFalse = d.lie;
    A.outcome = outcome;
    A.d = null;
    A.cool = 50 + random() * 30;
  }

  function updateFomens(dt, ask) {
    // Door bookkeeping that outlives any one omen.
    if (door) {
      if (door.streamT > 0) { door.streamT -= dt; door.puddleR = Math.min(0.55, door.puddleR + dt * 0.05); }
      if (door.reopenAt && time > door.reopenAt && doorDist() > 7) { door.reopenAt = 0; door.angle = 0.9; door.printsOn = true; events.ledger?.('changes', `${sector.name}: the service door you held shut was open later, with wet prints over the threshold`); }
      placeDoor();
    }
    const quiet = director.phase === 'relax' && !surge && !(undertow.alive && undertow.holding > 0) && !state.downed && !(lifeguard && lifeguard.state !== 'watching');
    if (!fomen) {
      if (!quiet) return;
      // Hesitation: standing still with the objective known, or doubling back, is noticed. It brings the next
      // unexplained thing sooner. It never brings enemies: confusion should be frightening, not punished.
      hesitation = stillT > 8 ? Math.min(1, hesitation + dt / 20) : Math.max(0, hesitation - dt / 30);
      // After a hard fight the omens hold off (ai/habits.js): a protected recovery, not a pile-on.
      if ((fomenCool -= dt * (1 + hesitation * 1.5) / habits.recovery()) > 0) return;
      const CAT = { handle: 'door', crack: 'door', keyhole: 'door', forced: 'door', lights: 'light', extraStep: 'presence', drain: 'sound', echo: 'voice', name: 'voice', silence: 'sound' };
      let pool = ['handle', 'crack', 'keyhole', 'forced', 'lights', 'extraStep', 'drain', 'echo', 'name', 'silence'].filter((k) => !fused.has(k) && k !== lastFomen
        && (door || !['handle', 'crack', 'keyhole', 'forced'].includes(k))
        && !(k === 'forced' && (sector.index === 0 || !fused.has('handle') && !fused.has('crack')))
        && !(k === 'name' && state.drift < 35)
        && !(k === 'echo' && !followers.length)
        && !(k === 'silence' && sector.index === 0));
      // Not the same kind of thing twice running: a door, then a sound, then a voice, not door, door, door.
      const varied = pool.filter((k) => CAT[k] !== CAT[lastFomen]);
      if (varied.length) pool = varied;
      // What you have been doing decides what comes (ai/habits.js): scan a lot and things happen outside the beam,
      // rush and the facility misdirects you, linger and the slow ones come.
      if (pool.length) startFomen(pickWeighted(pool, weigh(pool, habits.h), random));
      else fomenCool = 60;
      return;
    }
    const f = fomen;
    f.t += dt;
    if (f.kind === 'handle') {
      door.turn = f.t < 1.4 ? Math.sin(Math.min(1, f.t / 1.2) * Math.PI / 2) * 0.7 : Math.max(0, 0.7 - (f.t - 1.8) * 1.2);
      if (f.t > 4) { door.turn = 0; endFomen(); }
    } else if (f.kind === 'crack') {
      if (!f.wider) door.angle = Math.min(0.1, door.angle + dt * 0.3);
      // It opens farther once you walk away from it.
      if (!f.wider && (doorDist() > 6 || f.t > 30)) { f.wider = true; sound.chair(panTo(door.hinge)); hud.caption('[behind you — the door, opening wider]'); }
      if (f.wider) door.angle = Math.min(0.5, door.angle + dt * 0.4);
      if (f.wider && door.angle >= 0.5) endFomen();
    } else if (f.kind === 'silence') {
      if (f.t > 22) endFomen();
    } else if (f.kind === 'keyhole') {
      if (f.t > 10) endFomen();
    } else if (f.kind === 'forced') {
      f.bang = (f.bang || 0) - dt;
      if (f.bang <= 0) { f.bang = 1.1; sound.thump(panTo(door.hinge)); }
      door.angle = Math.min(1.5, door.angle + dt * 0.09);
      const near = doorDist() < 1.9;
      if (near) {
        ask(5, `HOLD E · Hold the door shut · ${Math.round((door.heldT / 6) * 100)}%`);
        if (isDown('e')) { door.angle = Math.max(0, door.angle - dt * 0.3); door.heldT += dt; }
      }
      if (door.heldT >= 6) {
        hud.caption('[the pushing stops. Wet footsteps on the other side, going away]');
        door.angle = 0; door.reopenAt = time + 70; endFomen();
      } else if (door.angle >= 1.1) {
        // The hinges give: what was pushing comes through.
        door.angle = 1.5;
        sound.burstBig?.();
        hud.caption('[the hinges give — it\'s through]');
        for (let k = 0; k < 3; k++) spawnBloom(add(door.hinge, [door.n[0] * (1 + k * 0.4) + door.t[0] * 0.45, 1.3, door.n[2] * (1 + k * 0.4) + door.t[2] * 0.45]));
        endFomen();
      }
    } else if (f.kind === 'lights') {
      f.step -= dt;
      if (f.i < f.order.length && f.step <= 0) { f.step = 0.5; f.order[f.i++].out = true; sound.switchOn(); }
      if (f.i >= f.order.length && !f.darkT) f.darkT = f.t;
      if (f.darkT && f.t - f.darkT > 3 && !f.outcome) {
        const r = random();
        f.outcome = r < 0.4 ? 'nothing' : r < 0.7 ? 'blooms' : 'figure';
        if (f.outcome === 'blooms') { const dir = normalize(sub(f.order[0]?.pos || player.pos, player.pos)); for (let k = 0; k < 2; k++) spawnBloom(add(player.pos, [dir[0] * (7 + k) || 6, 1.2, dir[2] * (7 + k) || 6])); }
        if (f.outcome === 'figure' && f.order[0]) { f.figAt = [f.order[0].pos[0], floorTop(f.order[0].x, f.order[0].z), f.order[0].pos[2]]; f.persist = random() < 0.35; f.figT = 0; }
        for (const l of f.order) l.out = false;
        sound.switchOn();
        if (f.outcome === 'blooms') hud.caption('[the lights come back — and they are already close]');
      }
      if (f.figAt) {
        f.figT += dt;
        const yaw = Math.atan2(player.pos[0] - f.figAt[0], player.pos[2] - f.figAt[2]);
        poseStanding(omenFigure, { feet: f.figAt, yaw, walk: 0, pace: 0 });
        if (f.figT < 0.2 && !f.said) { f.said = true; hud.caption('[at the far end, under the last lamp: someone standing still]'); }
        // Most are gone a moment later. Some stay, until someone walks up to them.
        const gone = f.persist ? Math.hypot(f.figAt[0] - player.pos[0], f.figAt[2] - player.pos[2]) < 4 : f.figT > 2.4;
        if (gone) {
          hideCrewFigure(omenFigure);
          if (f.persist) hud.caption('[nobody there. A wet patch on the tiles, the size of two feet]');
          endFomen();
        }
      } else if (f.outcome && f.outcome !== 'figure') endFomen();
    } else if (f.kind === 'extraStep') {
      // The next time you stop: the crew's steps stop with yours, then one more.
      if (f.armed && !moving && time - stoppedAt > 0.5) {
        f.armed = false;
        setTimeout(() => sound.footstep(-0.5, false), 450);
        hud.caption(followers.length ? `[${followers.length + 1} of you stopped walking. One more step — behind you]` : '[you stopped. One more step — behind you]');
        hud.hush(10);
      }
      if (!f.armed && f.t > 3 || f.t > 40) endFomen();
    } else if (f.t > 6) endFomen();
  }
  let lastHealth = state.health;
  function runDirector(dt, eye) {
    const hurt = Math.max(0, lastHealth - state.health);
    lastHealth = state.health;
    const live = blooms.filter((b) => b.active && !b.dying && !b.retreat && !b.dormant);
    const nearby = live.filter((b) => distance(b.pos, eye) < 10).length;
    state.directorPhase = director.phase;
    for (const a of director.update(dt, { hurt, enemies: live.length, nearby })) {
      if (a.type === 'unease') {
        hud.caption(a.caption);
        if (random() < 0.4) sound.splash();
      } else if (a.type === 'warn') {
        hud.caption(a.caption);
        sound.pump();
        if (random() < 0.5) hud.say('THE ATTENDANT', 'Attention guests: rush hour.', 'attendant');
      } else if (a.type === 'spawn') wave(a.count, a.flank);
      else if (a.type === 'recover') {
        for (const b of live) b.retreat = true;
        const [who, line] = AFTERMATH[Math.floor(random() * AFTERMATH.length)];
        hud.say(who, line, 'crew');
        // Something useful within reach after a fight.
        const sc = scrap.find((x) => x.taken);
        if (sc) { sc.taken = false; sc.pos = add(player.pos, [(random() - 0.5) * 4, 0.25 + floorTop(...cellOf(player.pos[0], player.pos[2])), (random() - 0.5) * 4]); collide(sc.pos); }
      }
    }
  }

  function collide(pos) {
    const [cx, cz] = cellOf(pos[0], pos[2]);
    if (blocked(cx, cz)) {
      // A gate closed on you, or a platform sank: step back to the nearest open neighbour.
      const open = DIRS.find(([dx, dz]) => !blocked(cx + dx, cz + dz));
      if (open) { pos[0] = center(cx + open[0], cz + open[1])[0]; pos[2] = center(cx + open[0], cz + open[1])[2]; }
      return;
    }
    for (let z = cz - 1; z <= cz + 1; z++) for (let x = cx - 1; x <= cx + 1; x++) {
      if (!blocked(x, z)) continue;
      const nx = clamp(pos[0], x * CELL, x * CELL + CELL);
      const nz = clamp(pos[2], z * CELL, z * CELL + CELL);
      const ddx = pos[0] - nx, ddz = pos[2] - nz;
      const d = Math.hypot(ddx, ddz);
      if (d < RADIUS && d > 1e-6) {
        pos[0] = nx + (ddx / d) * RADIUS;
        pos[2] = nz + (ddz / d) * RADIUS;
      }
    }
  }
  // Ways round walls for things that float or walk (ai/path.js). One flow field toward the player serves every Bloom
  // closing in, rebuilt only when the player changes cell or the emergency doorway opens or shuts.
  const openCell = (x, z) => !isWall(x, z) && !closedHere(x, z);
  let toPlayer = null, toPlayerKey = '';
  /**
   * A direction from `pos` toward `target` that goes round walls: straight at it when it can be seen, else toward the
   * next cell on a route (the shared field for the player, A* for anything else, cached in `memo`).
   */
  function routeTo(pos, target, memo = {}) {
    if (lineOfSight(pos, target)) return sub(target, pos);
    const from = cellOf(pos[0], pos[2]), goal = cellOf(target[0], target[2]);
    const pc = cellOf(player.pos[0], player.pos[2]);
    let next = null;
    if (goal[0] === pc[0] && goal[1] === pc[1]) {
      const key = `${pc[0]},${pc[1]},${!!emergency},${closedCell}`;
      if (key !== toPlayerKey) { toPlayer = flowField(openCell, W, H, pc); toPlayerKey = key; }
      next = flowStep(toPlayer, openCell, from[0], from[1]);
    } else {
      const key = `${from[0]},${from[1]}>${goal[0]},${goal[1]},${!!emergency},${closedCell}`;
      if (memo.key !== key) { memo.key = key; memo.path = findPath(openCell, W, H, from, goal); }
      next = nextCorner(memo.path, from, (a, b) => straight(openCell, a, b));
    }
    if (!next) return sub(target, pos);
    const c = center(next[0], next[1]);
    return [c[0] - pos[0], target[1] - pos[1], c[2] - pos[2]];
  }
  function lineOfSight(a, b) {
    const d = sub(b, a);
    const n = Math.ceil(Math.hypot(d[0], d[2]) / 0.5);
    for (let i = 1; i < n; i++) if (isWall(...cellOf(a[0] + (d[0] * i) / n, a[2] + (d[2] * i) / n))) return false;
    return !columnBlocks(a, b, columns);
  }
  function rayWorld(eye, dir) {
    for (let t = 0.2; t < 50; t += 0.15) {
      const p = add(eye, scale(dir, t));
      const [x, z] = cellOf(p[0], p[2]);
      if ((!rules.openSky && p[1] > 5) || (isWall(x, z) && p[1] < wallH)) return t;
      if (columns.length && columns.some((c) => (p[0] - c.x) ** 2 + (p[2] - c.z) ** 2 < c.r * c.r)) return t;
      if (p[1] < (isWater(x, z) ? surface(x, z) : floorTop(x, z))) return t;
    }
    return 50;
  }

  // ---------- Shooting ----------
  function shoot(eye, dir) {
    let best = rayWorld(eye, dir), hit = null;
    const test = (c, r, fn) => {
      const t = raySphere(eye, dir, c, r);
      if (t < best) { best = t; hit = fn; }
    };
    for (const b of blooms) if (b.active && !b.dying) test(b.dormant ? add(b.pos, [0, 0.1, 0]) : b.pos, b.dormant ? 0.55 : 0.75, () => {
      b.hp -= state.damage;
      if (b.dormant) b.woken = true;
      // A hit that doesn't kill collapses a chamber: it sags, hisses, and the Bloom lurches to the other side.
      else if (b.hp > 0) { const k = b.ch[0] > 0.5 ? 0 : 1; if (b.ch[k] > 0.5) { b.ch[k] = 0.2; sound.gurgle(); } }
      hud.hitmarker(hitKind({ killed: b.hp <= 0 }));
      sound.hit();
      b.flash = 0.12;
      b.stagger = 0.35;
      const away = normalize(sub(b.pos, eye));
      const pushed = add(b.pos, scale([away[0], 0, away[2]], 0.8));
      if (!isWall(...cellOf(pushed[0], pushed[2]))) b.pos = pushed;
      if (b.hp <= 0) { b.dying = 0.001; sound.burst(); flashes.flash(b.pos, { color: [0.77, 0.35, 0.31], intensity: 5, range: 5, life: 0.15 }); events.score(100, 'ENTITY DISPERSED'); events.cleared(); }
    });
    // The lore's entities: a blaster flash is light, and light dispels a Smiler; a Partygoer can be shot down.
    for (const m of smilers) if (m.active) test([m.pos[0], 1.5, m.pos[2]], 0.6, () => { m.flashed = true; hud.hitmarker(); });
    for (const g of partygoers) if (g.active) test([g.pos[0], 1.1, g.pos[2]], 0.6, () => {
      const r = partyShot(g, state.damage);
      Object.assign(g, { hp: r.hp, state: r.state });
      hud.hitmarker(hitKind({ killed: g.state === 'down' }));
      sound.hit();
      if (g.state === 'down') { g.active = false; hide(g.body); hide(g.head); g.face.forEach(hide); sound.burst(); events.score(100, 'PARTYGOER DOWN'); }
    });
    for (const g of signals) if (!g.used) test(g.pos, 0.8, () => {
      g.used = 0.001;
      sound.heal();
      events.heal(20);
      events.score(50, 'SIGNAL · VITALS RESTORED');
      state.drift = Math.max(0, state.drift - 25);
    });
    for (const l of lamps) if (l.on) test(l.pos, 0.5, () => {
      l.broken = 20;
      sound.burst();
      hud.caption('[glass breaking — above]');
    });
    for (const f of floaters) if (f.state === 'floating' || f.state === 'revealed' || f.state === 'holding') test(add(f.pos, [0, surface(...f.cell) + 0.1, 0]), 0.75, () => {
      hud.hitmarker();
      if (f.survivor) {
        f.state = 'gone';
        hud.say('JUNE', 'It flinched. It was alive. It\'s gone under.', 'crew');
        state.drift = Math.min(100, state.drift + 8);
      } else {
        f.state = 'revealed';
        f.hp -= state.damage;
        sound.hit();
        if (f.hp <= 0) { f.state = 'gone'; sound.burst(); events.score(150, 'FLOATER DISPERSED'); events.cleared(); }
      }
    });
    if (circuit) test(circuit.relayPos, 0.4, () => { sound.hit(); setEmergency(!emergency); });
    if (lifeguard && lifeguard.breakerPos && !lifeguard.stopped) test(lifeguard.breakerPos, 0.5, () => {
      if (lifeguard.rule === 'fire' && lifeguard.lampOn) return;
      lifeguard.stopped = true;
      sound.gate();
      hud.toast('CYCLE BREAKER CUT · THAT RULE NO LONGER APPLIES');
    });
    if (sensor && sensorRevealed && !gateOpen) test(sensorPos, 0.5, () => {
      gateOpen = true;
      sound.gate();
      hud.toast('SENSOR TRIPPED · GATE OPEN');
    });
    for (const r of ropes) if (!r.cut) r.floats.forEach((f, j) => f.alive && test(ropeFloatPos(r, j), 0.4, () => {
      f.alive = false;
      r.sim.kick(ropeU(j), -3);
      r.sim.floats(ropeU(j) - 0.12, ropeU(j) + 0.12, false);
      sound.burst();
      hud.hitmarker();
      if (r.floats.every((q) => !q.alive)) { r.cut = true; r.holding = 0; hud.toast('LANE ROPE CUT'); events.cleared(); }
    }));
    for (const m of marcos) if (m.shown > 0 && m.throatPos) test(m.throatPos, 0.6, () => {
      m.shown = 0;
      sound.burst();
      hud.caption('[the voice stops — for now]');
      m.timer = 25;
    });
    if (undertow.alive) {
      const t = rayPlaneY(eye, dir, undertowY());
      if (t < best + 0.3) {
        const p = add(eye, scale(dir, t));
        if (Math.hypot(p[0] - undertow.pos[0], p[2] - undertow.pos[2]) < 1.5) {
          best = t;
          hit = () => {
            undertow.hp -= state.damage;
            hud.hitmarker(hitKind({ killed: undertow.hp <= 0 }));
            sound.hit();
            stir(undertow.pos, 'shot');
            undertow.holding = 0;
            if (undertow.hp <= 0) {
              undertow.alive = false;
              sound.splash();
              events.score(250, 'UNDERTOW DISPERSED');
              events.cleared();
            }
          };
        }
      }
    }
    // Grout on the floor: shooting it clears that patch for a while.
    const end0 = add(eye, scale(dir, best));
    const gk = cellOf(end0[0], end0[2]).join(',');
    if (!hit && grout.has(gk) && !grout.get(gk).cleared && end0[1] < 0.3) hit = () => {
      grout.get(gk).cleared = 12;
      sound.splash();
      hud.toast('GROUT DISPERSED · IT WILL COME BACK');
    };
    if (!hit && end0[1] < 0.2) stir(end0, 'shot');
    {
      const c = PROFILES[state.profile]?.color || [1, 0.9, 0.6], k = quality.particles ?? 1;
      const wet = isWater(...cellOf(end0[0], end0[2])) && end0[1] < 0.3;
      if (wet) { effects.burst('droplet', end0, { count: 6, dir: [0, 1, 0], speed: 2.4, spread: 0.5, density: k }); effects.burst('bubble', add(end0, [0, -0.2, 0]), { count: 3, speed: 0.4, spread: 1, density: k }); }
      else effects.burst('spark', end0, { count: 5, dir: scale(dir, -1), speed: 3.2, spread: 0.9, color: c, density: k });
    }
    hit?.();
    if (lifeguard && lifeguard.rule === 'fire' && lifeguard.lampOn && !lifeguard.stopped && distance(player.pos, lifeguard.base) < 22 && lineOfSight(lifeguard.base, player.pos)) violate('You fired while the lamp was lit.');
    else noise(player.pos);
    return end0;
  }

  function violate(why) {
    const L = lifeguard;
    if (!L || L.blind > 0 || L.state !== 'watching' || L.cooldown > 0) return;
    L.violations += 1;
    L.calm = 0;
    L.cooldown = 3;
    const info = soundDir(player.pos, forwardVec(), L.base);
    sound.whistle(info.pan);
    hud.caption(`[whistle — ${info.label}]`);
    hud.toast(`RULE BROKEN · ${why}`);
    if (L.violations === 1) {
      hud.say('THE LIFEGUARD', '— one long whistle —', 'attendant');
      state.drift = Math.min(100, state.drift + 12);
      wave(3 + Math.floor(sector.index / 2));
    } else {
      L.state = 'pursuit';
      L.pos = [...L.base];
      L.lostSight = 0;
      L.next = null;
      hud.say('MARS', 'It\'s off the tower. It\'s coming. Break its line of sight!', 'crew');
      state.drift = Math.min(100, state.drift + 15);
    }
  }

  function burst(eye) {
    if (!blaster.burst(eye)) { hud.toast('NO CHARGE CELLS'); return; }
    hud.caption('[disruption burst]');
    for (const b of blooms) if (b.active && !b.dying && distance(b.pos, eye) < 14) { b.dying = 0.001; events.cleared(); }
    if (undertow.alive && distance(undertow.pos, player.pos) < 10) { undertow.holding = 0; undertow.cooldown = 8; }
    if (lifeguard && distance(lifeguard.pos || lifeguard.base, player.pos) < 24) {
      lifeguard.blind = 10;
      if (['pursuit', 'search', 'investigate', 'grab', 'rounds', 'noticed'].includes(lifeguard.state)) { if (lifeguard.state !== 'grab') { lifeguard.fromRounds = ['rounds', 'noticed'].includes(lifeguard.state); lifeguard.state = 'returning'; } lifeguard.next = null; hud.toast('LIFEGUARD BLINDED'); }
    }
    const [cx, cz] = cellOf(player.pos[0], player.pos[2]);
    for (const [k, gr] of grout) {
      const [x, z] = k.split(',').map(Number);
      if (Math.abs(x - cx) <= 2 && Math.abs(z - cz) <= 2) gr.cleared = 15;
    }
    for (const f of floaters) if (f.state === 'holding') f.state = 'revealed';
  }

  // ---------- Scanning ----------
  function scanTick(dt, eye, dir) {
    const lens = state.upgrades.includes('lens');
    const cone = lens ? 0.16 : 0.1;
    const range = lens ? 40 : 22;
    const cands = [];
    markings.forEach((m, i) => cands.push({ key: `marking ${i}`, obj: m, pos: m.pos, need: 0.6, label: 'MARKING', done: () => 'DEPTH MARKING · READ' }));
    floaters.forEach((f, i) => f.state !== 'gone' && cands.push({ key: `figure ${i}`, obj: f, pos: f.pos, need: 1, label: 'FIGURE IN THE WATER', done: () => {
      const honest = hash(f.cell[0], f.cell[1] + 9) < 0.7; // readings are honest about 70% of the time
      return `PULSE: ${f.survivor === honest ? 'FAINT' : 'NONE'} · READING UNRELIABLE`;
    } }));
    fake.forEach((f, i) => cands.push({ key: `shelter ${i}`, obj: f, pos: f.pos, need: 0.6, label: 'SHELTER', done: () => 'BEACON: AMBER · NO PRESSURE SEAL · NO VENT TONE' }));
    if (lifeguard) cands.push({ key: 'lifeguard', obj: lifeguard, pos: add(lifeguard.base, [0, 4.5, 0]), need: 0.4, label: 'LIFEGUARD', done: () => `RULE: ${ruleText.replace('\n', ' ')}${lifeguard.rule !== 'run' ? ' · BREAKER ON THE TOWER LEG' : ''}` });
    if (reflection) cands.push({ key: 'reflection', obj: 'reflection', pos: reflectionPos(), need: 1, label: 'REFLECTION', done: () => {
      if (lagoonLevel !== 1) return 'MISALIGNED · CHANGE THE LAGOON LEVEL';
      if (!sensorRevealed) { sensorRevealed = true; sound.gate(); hud.toast('THE SENSOR IS REAL · IT IS ON THE NORTH PARAPET'); }
      return 'ALIGNED · SENSOR ON THE NORTH PARAPET';
    } });
    for (const [k, gr] of grout) if (!gr.cleared) {
      const [x, z] = k.split(',').map(Number);
      cands.push({ key: `grout ${k}`, obj: gr, pos: add(center(x, z), [0, 0.1, 0]), need: 0.5, label: 'GROUT', done: () => 'SPREADS THROUGH WET, DARK TILE · LIGHT AND DRY FLOOR STOP IT' });
    }
    // What the facility had ready for you (expected.js). The crew speak the first time each is read.
    const crewVoice = () => followers.find((f) => !f.gone && !(state.forgotten || []).includes(f.id))?.id;
    if (expected.board) cands.push({ key: 'reservation', obj: expected.board, pos: expected.board.pos, need: 0.6, label: 'RESERVATION', done: () => {
      if (!expected.board.read) { expected.board.read = true; const v = crewVoice(); if (v) setTimeout(() => hud.say(v.toUpperCase(), CREW_ON_BOARD, 'crew'), 1200); events.ledger?.('changes', `${sector.name}: a reservation for our party, booked the week Crew Seven went down`); }
      return expected.board.reading;
    } });
    if (expected.mark) cands.push({ key: 'crew seven', obj: expected.mark, pos: expected.mark.pos, need: 0.6, label: 'CREW SEVEN', done: () => {
      const m = expected.mark;
      if (!m.read) { m.read = true; const v = m.to !== (state.character || 'mars') && followers.some((f) => f.id === m.to && !f.gone) ? m.to : crewVoice(); if (v) setTimeout(() => hud.say(v.toUpperCase(), v === m.to ? crewOnMark(m) : `It's for ${m.to === (state.character || 'mars') ? 'you' : m.to[0].toUpperCase() + m.to.slice(1)}. It's from ${m.from}.`, 'crew'), 1200); events.ledger?.('changes', `${sector.name}: a mark from ${m.from} on Crew Seven, written to ${m.to[0].toUpperCase() + m.to.slice(1)}`); }
      return `MARK · TO ${m.to.toUpperCase()} · FROM ${m.from.toUpperCase()} · ${m.text.split('\n').slice(1, -1).join(' ')}`;
    } });
    if (slide) cands.push({ key: 'slide', obj: slide, pos: slide.pos, need: 0.5, label: 'SLIDE', done: () => `SLIDE · ${SLIDE_NAME[slide.colour].toUpperCase()} · NO DESTINATION POSTED · ${slide.kind === 'deadend' ? 'NO WATER RUNNING' : 'WATER RUNNING'}` });
    // Signs read in the beam say what they say now: at high Drift that is not what they said before (driftsign.js).
    signParts.forEach((s, i) => {
      const m = s.home ? s.alt.matrix : s.part.matrix;
      if (m[13] < -100) return;
      cands.push({ key: `sign ${i}`, obj: s, pos: [m[12], m[13], m[14]], need: 0.5, label: 'SIGN', done: () => `"${(s.home ? s.other : s.text).replace(/\n/g, ' ')}"` });
    });
    let best = null, bestA = cone;
    for (const c of cands) {
      if (distance(eye, c.pos) > range) continue;
      const a = angleTo(eye, dir, c.pos);
      if (a < bestA) { bestA = a; best = c; }
    }
    if (!best) { scanTarget = null; return 'SCANNING…'; }
    if (!scanTarget || scanTarget.obj !== best.obj) scanTarget = { obj: best.obj, t: 0 };
    scanTarget.t += dt;
    if (scanTarget.t >= best.need) {
      const text = best.done();
      // The field notes (fieldnotes.js): a reading enters the journal only when the beam has read it.
      if (!scanTarget.noted) { scanTarget.noted = true; noteReading(state.readings ||= [], { sector: sector.name, key: best.key, label: best.label, text, t: time }); }
      return text;
    }
    return `${best.label} · ${Math.round((scanTarget.t / best.need) * 100)}%`;
  }
  function ropeFloatPos(r, j) {
    const c = center(r.x, r.z);
    return [c[0] + (j - 1) * 1.2, surface(r.x, r.z) + 0.2 + r.sim.heightAt(ropeU(j)) - r.simRest, c[2]];
  }
  function reflectionPos() {
    const c = center(...reflCell);
    return [c[0], surface(...reflCell) + 0.02, c[2]];
  }
  function undertowY() {
    const [ux, uz] = cellOf(undertow.pos[0], undertow.pos[2]);
    return at(ux, uz) === 'x' || at(ux, uz) === 'B' ? (highWater ? -0.05 : -0.9) : surface(ux, uz);
  }

  // ---------- Frame ----------
  // The reference chapter's beats (chapterbeats.js): arriving on foot is at least mastery.
  if (state.custom?.chapter) state.chapterFloor = floorAfter(state.chapterFloor, 'dock');
  function chapterBeat(dt) {
    const entered = tickChapter(state, dt);
    if (!state.custom?.chapter) return;
    const ch = chapterAllows(state.chapterBeat);
    if (!ch.escalate) director.omen(0, 1); // false safety: nothing escalates
    if (!ch.omens) fomenCool = Math.max(fomenCool, 5);
    if (state.routeMod?.[key]) state.chapterFloor = floorAfter(state.chapterFloor, 'decision');
    // The water decision made, heading back to the raft: that is leaving.
    if (state.routeMod?.[key] && Math.hypot(raftPos[0] - player.pos[0], raftPos[2] - player.pos[2]) < 16) state.chapterFloor = floorAfter(state.chapterFloor, 'leave');
    // Each beat's own moment in the Closed Wave Pool. Mastery: the crew teach the rule out loud, once.
    if (state.chapterBeat === 'mastery' && !(state.chapterSaid ||= {}).mastery && followers.length) {
      state.chapterSaid.mastery = true;
      hud.say(followers[0].id.toUpperCase(), 'Lamp on the tower is the rule. Stay out of its light and it leaves us alone. Do the job, keep together, out the way we came.', 'crew');
    }
    if (entered === 'escalation') {
      director.crescendo(); sound.pump?.(); hud.caption('[every pump in the building starts at once]');
      // The wave display runs to the end in one go: every step lit.
      if (wavePool) { wavePool.steps.forEach((q) => { q.material.emission = 2.2; }); wavePool.step = 12; }
    }
    if (entered === 'compromised' && !state.chapterCompromised) {
      // The one place that has been safe all chapter, the dock with the raft, is not.
      state.chapterCompromised = true;
      const n = guestsHere();
      hud.say('THE ATTENDANT', `${countWordCap(n)} ${n === 1 ? 'guest' : 'guests'}, the arrival dock is a safe area. Please make your way to your raft.`, 'attendant', true);
      const spot = [raftPos[0] - dockWall[0] * 2.2, 1.2, raftPos[2] - dockWall[1] * 2.2];
      setTimeout(() => { if (spawnBloom(spot)) hud.caption('[something is standing on the dock, beside the raft]'); else { if (!fomen) startFomen('lights'); hud.caption('[the lights over the dock go out]'); } }, 2500);
      events.ledger?.('changes', `${sector.name}: something waiting on the arrival dock, the one place that had been safe`);
    }
  }
  const countWordCap = (n) => { const w = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six'][n] || String(n); return w; };
  function update(dt) {
    chapterBeat(dt);
    flashes.tick(dt);
    effects.tick(dt);
    drawFx();
    drawRings();
    updateRipples(dt);
    drawCaustics();
    drawWet();
    time += dt;
    hud.update(dt);
    state.mounted = false;
    const prompts = [];
    const ask = (p, text) => prompts.push([p, text]);

    const sens = 0.0022 * (settings.sensitivity || 1);
    player.yaw -= input.look[0] * sens + ((isDown('arrowright') ? 1 : 0) - (isDown('arrowleft') ? 1 : 0)) * dt * 2.2;
    player.pitch = clamp(player.pitch - input.look[1] * sens + ((isDown('arrowup') ? 1 : 0) - (isDown('arrowdown') ? 1 : 0)) * dt * 1.6, -1.35, 1.35);
    const forward = forwardVec();
    const right = [Math.cos(player.yaw), 0, -Math.sin(player.yaw)];
    const [pcx, pcz] = cellOf(player.pos[0], player.pos[2]);
    const water = inWaterAt(player.pos[0], player.pos[2]);
    const groutHere = grout.get(`${pcx},${pcz}`);

    // Move, unless something has you.
    let mx = (isDown('d') ? 1 : 0) - (isDown('a') ? 1 : 0) + input.move[0];
    let mz = (isDown('w') ? 1 : 0) - (isDown('s') ? 1 : 0) + input.move[1];
    const len = Math.hypot(mx, mz);
    if (len > 1) { mx /= len; mz /= len; }
    const running = isDown('shift') && len > 0.1;
    runHeard = running ? runHeard + dt : 0;
    if (runHeard > 1) { runHeard = 0; noise(player.pos, 'run'); }
    let speed = (water ? 2.3 : 4.2) * (running ? (water ? 1.35 : 1.45) : 1);
    if (groutHere && !groutHere.cleared) speed *= 0.5;
    const held = undertow.holding > 0 || (lifeguard && lifeguard.state === 'grab') || floaters.some((f) => f.state === 'holding') || ropes.some((r) => r.holding > 0) || state.sitting || !!state.downed;
    if (held) vel = [0, 0, 0];
    if (!held) {
      // Immediate response, a little weight: quick to start and quicker to stop on tile; in water you carry on.
      const wantV = add(scale(forward, mz * speed), scale(right, mx * speed));
      const rate = len > 0.1 ? (water ? 6 : 15) : (water ? 4.5 : 22);
      vel = [damp(vel[0], wantV[0], rate, dt), 0, damp(vel[2], wantV[2], rate, dt)];
      player.pos = add(player.pos, scale(vel, dt));
      if (rules.basin && basin === 'bypass' && WATERISH.has(at(pcx, pcz))) {
        // The basin turning: a slow circulation that carries you sideways while you wade.
        const bc = basinCentre();
        const t = normalize([-(player.pos[2] - bc[2]), 0, player.pos[0] - bc[0]]);
        player.pos = add(player.pos, scale(t, 1.3 * dt));
      }
      const cur = CURRENT[at(pcx, pcz)];
      if (cur && pumpOn) player.pos = add(player.pos, [cur[0] * 2.4 * dt, 0, cur[1] * 2.4 * dt]);
      if (waveOn && at(pcx, pcz) === 'w') player.pos = add(player.pos, [0, 0, -1.6 * dt]);
    }
    collide(player.pos);
    pushOutOfColumns(player.pos, columns, RADIUS);
    const nowMoving = len > 0.1 && !held;
    if (moving && !nowMoving) stoppedAt = time;
    moving = nowMoving;
    if (nowMoving) bob += dt * (water ? 5 : 8);
    if (water && !wasWater) { jolt(0.35); sound.splash(); stir(player.pos, 'splash'); noise(player.pos, 'splash'); effects.burst('foam', [player.pos[0], waterLevel(pcx, pcz) + 0.01, player.pos[2]], { count: 4, speed: 0.6, spread: 1, density: quality.particles ?? 1 }); }
    // Wading: every stride through water sends out a ring.
    wadeT -= dt;
    if (water && nowMoving && wadeT <= 0) { wadeT = 0.45; stir(player.pos, 'step'); }
    // Climbing out leaves a puddle, then wet footprints for a few strides.
    { const ft0 = floorTop(pcx, pcz), dry = !water && ft0 > -1;
      if (wasWater && dry) { wet.add([player.pos[0], ft0 + 0.006, player.pos[2]], 0.5, time); wetStrides = WET_STRIDES; wetStepT = 0.4; }
      wetStepT -= dt;
      if (dry && nowMoving && wetStrides > 0 && wetStepT <= 0) { wetStepT = 0.4; wetStrides -= 1; const f = forwardVec(); wet.add(footprint([player.pos[0], ft0 + 0.006, player.pos[2]], [f[0], f[2]], wetStrides), 0.17, time); }
      if (water) wetStrides = 0; }
    wasWater = water;
    const ft = Math.max(floorTop(pcx, pcz), stepTop(player.pos), onCorner(player.pos, poolCorners, CELL) ? 0 : -Infinity);
    player.floor = damp(player.floor, ft > -1 ? ft : 0, 10, dt);

    // Looping doorways: step into one T, come out of its partner.
    const [qx, qz] = cellOf(player.pos[0], player.pos[2]);
    const tIdx = loops.findIndex(([x, z]) => x === qx && z === qz);
    if (tIdx >= 0 && lastLoop !== tIdx) {
      const partner = loops[tIdx ^ 1];
      if (partner) {
        const from = center(...loops[tIdx]), to = center(...partner);
        player.pos = [to[0] + (player.pos[0] - from[0]), player.pos[1], to[2] + (player.pos[2] - from[2])];
        lastLoop = tIdx ^ 1;
        hud.caption('[the corridor repeats]');
      }
    } else if (tIdx < 0) lastLoop = null;

    const swayY = settings.sway ? Math.sin(bob) * 0.045 : 0;
    // Cold water makes you shiver. The shivering stops as the water starts to feel warm, which is worse.
    const shiver = water && state.drift < 35 && settings.sway ? (35 - state.drift) / 35 * 0.008 : 0;
    // Sitting down in the water: you lower yourself until your eyes are almost at the surface.
    // Held under: the view goes below the surface (the eye ends 0.3 m under it), and comes back up when you are let go.
    const pulledUnder = undertow.holding > 0 || floaters.some((f) => f.state === 'holding') || ropes.some((r) => r.holding > 0);
    const surfaceHere = waterLevel(...cellOf(player.pos[0], player.pos[2]));
    sink = damp(sink, state.sitting ? EYE - 0.35 : pulledUnder ? Math.min(EYE - 0.2, player.floor + EYE - (surfaceHere - 0.3)) : 0, pulledUnder ? 4 : 1.2, dt); // never through the floor
    if (state.sitting) player.pitch = damp(player.pitch, -0.25, 1, dt);
    camRig.step(dt);
    const camK = settings.camera ?? 1;
    const eye = [player.pos[0] + (decor() - 0.5) * shiver, player.floor + EYE - sink - (state.downed ? 1.1 : 0) + swayY + (decor() - 0.5) * shiver + camRig.get('heave') * 0.12 * camK, player.pos[2]];
    // Field dressing: H. Takes a moment, and you cannot fire while you do it.
    if (wasPressed('h') && !healing && state.dressings > 0 && state.health < 100) { healing = 2.5; state.dressings -= 1; hud.toast('APPLYING A FIELD DRESSING'); }
    if (healing > 0) {
      healing -= dt;
      events.heal(dt * 16);
      ask(3, 'DRESSING THE WOUND…');
    }
    const viewPitch = player.pitch + camRig.get('pitch') * 0.12 * camK; // a jolt nods the view; your aim comes back with it
    const dir = [-Math.sin(player.yaw) * Math.cos(viewPitch), Math.sin(viewPitch), -Math.cos(player.yaw) * Math.cos(viewPitch)];
    const target = add(eye, dir);
    state.cameraUp = UP;
    hud.crosshair(0, 0, true);

    // Composure: warm water, the dark, being alone.
    const litHere = rules.openSky || lamps.some((l) => Math.abs(l.x - pcx) <= 1 && Math.abs(l.z - pcz) <= 1 && l.on) || (lampOn() && distance(lampAt(), add(player.pos, [0, 1.3, 0])) < 6);
    lastLit = litHere;
    // Drift builds from prolonged immersion, stillness, being far from the raft, and the dark.
    // A short scouting trip is cheap; staying still in warm water is not.
    waterT = water ? waterT + dt : Math.max(0, waterT - dt * 2);
    stillT = moving ? 0 : stillT + dt;
    {
      const sp = habLast && dt > 0 ? Math.hypot(player.pos[0] - habLast[0], player.pos[2] - habLast[2]) / dt : 0;
      habits.observe({ dt, scanning: !!input.scanning, speed: sp, hurt: Math.max(0, habHealth - state.health), still: stillT > 8 });
      habLast = [player.pos[0], player.pos[2]]; habHealth = state.health;
    }
    if (aiView && (aiViewT -= dt) <= 0) { aiViewT = 0.25; aiView.textContent = describeAI({ blooms, lifeguard, followers, habits: habits.h, attendant: attendantAI, learned: learning.s, observer: watcher, phase: director.phase, me: player.pos }); }
    const fromRaft = Math.hypot(raftPos[0] - player.pos[0], raftPos[2] - player.pos[2]);
    const driftRate = (water ? 0.6 + Math.min(2.4, waterT * 0.12) : 0.08) + (stillT > 6 ? 0.8 : 0) + (fromRaft > 34 ? 0.35 : 0) + (litHere ? 0 : 0.5);
    // A dry pack: out of the water, Drift does not rise while it lasts.
    if (!(state.dryT > 0 && !water)) state.drift = clamp(state.drift + dt * driftRate * (1 + sector.index * 0.1), 0, 100);
    // Fumes are a condition, not a clock: a marked stagnant pocket, or the vapour a pump releases when you start it.
    vapour = Math.max(0, vapour - dt);
    const inFumes = (water && stagnant.has(`${pcx},${pcz}`)) || (vapour > 0 && Math.hypot(panelPos[0] - player.pos[0], panelPos[2] - player.pos[2]) < 9) || (state.highWater && water);
    if (inFumes && !fumeSaid) { fumeSaid = true; hud.caption('[the air here is thick and sweet — chlorine. Your filter starts working]'); }
    if (inFumes) {
      state.filter -= dt * 2.4;
      if (state.filter <= 0) {
        if (state.filters > 1) { state.filters -= 1; state.filter = 100; hud.toast('FILTER SPENT · SWAPPED'); }
        else { state.filters = 0; state.filter = 0; events.damage(dt * 1.5, 'Chlorine fumes. No filter left.', true); }
      }
    }
    if (groutHere && !groutHere.cleared) {
      events.damage(dt * 5, 'The Grout closed over you.', true);
      state.drift = Math.min(100, state.drift + dt * 3);
      ask(3, 'GROUT · get off the dark tile');
    }
    // Footsteps that keep going after you stop.
    footstepCooldown -= dt;
    if (state.drift > 50 && !moving && time - stoppedAt > 0.4 && time - stoppedAt < 0.5 && footstepCooldown <= 0) {
      footstepCooldown = 20;
      sound.footstep(-0.4, water);
      setTimeout(() => sound.footstep(-0.3, water), 380);
      hud.caption('[footsteps behind you]');
    }

    for (const v of vignettes) if (!v.seen && Math.hypot(v.pos[0] - eye[0], v.pos[2] - eye[2]) < 3) {
      v.seen = true;
      hud.caption(v.cap);
      events.interest?.(1);
      state.drift = Math.min(100, state.drift + 2);
    }

    // ---------- Interactions ----------
    if (!hasCell && cellPos) {
      writeYaw(powerCell.matrix, add(cellPos, [0, floorTop(...cellP) + Math.sin(time * 2) * 0.08, 0]), time, 0.18, 0.55, 0.18);
      if (distance(cellPos, [eye[0], cellPos[1], eye[2]]) < 2.3) {
        ask(2, `E · Take the ${K.item}`);
        if (wasPressed('e')) {
          hasCell = true;
          sound.pickup();
          events.score(250, `${K.item.toUpperCase()} RECOVERED`);
          hud.objective(K.carry);
          hud.say('DEZ', `That ${K.item} fits the ${K.machine.toLowerCase()}. Find it.`, 'crew');
          wave(2 + Math.floor(sector.index / 2));
        }
      }
    } else hide(powerCell);
    panel.material.color = powered() ? [0.08, 0.35, 0.12] : [0.4, 0.06, 0.05];
    panel.material.emissiveColor = powered() ? [0.35, 1, 0.45] : [1, 0.15, 0.1];
    panel.material.emission = 1 + Math.sin(time * 3) * 0.4;
    if (Math.hypot(panelPos[0] - eye[0], panelPos[2] - eye[2]) < 2.6 && !powered()) {
      if (!hasCell) ask(1, `${K.machine} · needs a ${K.item}`);
      else if (pumpValves.length && valveStep < 3) ask(2, `${K.machine} · NO PRESSURE · open the valves in the diagram's order (it is posted at the dock)`);
      else {
        // Operating the panel takes time and noise: hold E while the swarm comes. Getting hit sets you back.
        // At a water machine the crew decides what the water does next. The raft rides out through the result.
        if (wasPressed('e') && ROUTE_CHOICES[dockKind] && !(state.routeMod ||= {})[key] && !(pumpValves.length && valveStep < 3)) {
          const [title, a, b] = ROUTE_CHOICES[dockKind];
          showModal(title, dockKind === 'divert' ? 'Two pipes leave this room. One runs to the exit channel: open it and the basin empties into it, so the floor between you and the dock dries out, and the raft leaves on the discharge. The other loops back into the basin: the water stays deep and moving, and the exit channel stays calm.' : 'This decides the route the raft takes out of here, and what is waiting on it.', [
            [a[0], () => { state.routeMod[key] = a[1]; hideModal(); hud.toast(a[2]); }, true],
            [b[0], () => { state.routeMod[key] = b[1]; hideModal(); hud.toast(b[2]); }],
          ], K.machine);
        }
        if (isDown('e') && !(pumpValves.length && valveStep < 3) && (!ROUTE_CHOICES[dockKind] || state.routeMod?.[key])) {
          if (!operating) { operating = 0.001; director.crescendo(); sound.lever(); if (dockKind === 'winch') sound.chains(); hud.caption(dockKind === 'winch' ? '[the winch chain screams on its drum — and something answers, everywhere]' : '[the machine groans awake — and something answers, everywhere]'); hud.say('DEZ', `That ${K.machine.toLowerCase()}\'s loud. Hold it. Whatever comes, hold it.`, 'crew'); }
          operating += dt;
          if (state.health < lastPanelHealth - 0.5) operating = Math.max(0.001, operating - 1.2);
          ask(4, `HOLD E · ${K.verb} ${Math.min(100, Math.round((operating / holdT) * 100))}%`);
          if (operating >= holdT) { operating = 0; restorePower(); }
        } else if (!crewOperator()) {
          ask(2, operating ? `HOLD E · ${K.verb} ${Math.round((operating / holdT) * 100)}% (paused)` : `HOLD E · ${K.verb} (it takes time, and it is loud)`);
        }
        lastPanelHealth = state.health;
      }
    }
    pumpRoomStep(dt, ask);
    if (Math.hypot(raftPos[0] - eye[0], raftPos[2] - eye[2]) < 2.8) {
      if (state.upgrades.includes('valve') && find('d').length && !drained) {
        ask(3, 'V · Valve tool: drain the flooded passage');
        if (wasPressed('v')) {
          (state.drained ||= {})[key] = true;
          (state.drainedBy ||= {})[key] = 'foot';
          sound.gurgle();
          hud.toast('DRAINED BY HAND · IT TAKES EFFECT NEXT TIME YOU LAND HERE');
        }
      }
      // The Attendant may be holding the boarding gate (ai/attendant.js). The prompt always says what the gate is doing.
      const gateHeld = attendantAI.gateT > 0;
      if (gateHeld) {
        ask(3, `BOARDING GATE CLOSED · MAINTENANCE CYCLE · ${Math.ceil(attendantAI.gateT)} s`);
        if (wasPressed('e')) { attendantAI.tried = true; sound.wrong(); }
      } else ask(2, `${powered() ? 'E · Board the raft (service gate open)' : 'E · Leave early (circuit dark: bypass exit, you keep what you earned, grade capped at B)'} · ${gaugeLine(waterMoves(state, key))}`);
      if (!gateHeld && wasPressed('e') && attendantAI.d?.kind === 'gate') attendantAI.tried = true; // it said closed; you tried it
      if (!gateHeld && wasPressed('e') && surge && !surge.done) {
        // Leaving before the surge passes: the line goes, and the way out floods behind you.
        (state.routeMod ||= {})[key] = 'flooded';
        hud.caption('[behind you the line lets go. The way out is flooding.]');
      }
      if (!gateHeld && wasPressed('e') && juneEvent.state === 'sitting') {
        // Leaving her there. The count closes over her.
        juneEvent.state = 'left';
        (state.forgotten ||= []).push('june');
        hud.say('THE ATTENDANT', 'Thank you, all three guests, for staying together.', 'attendant');
      }
      if (!gateHeld && wasPressed('e')) {
        if (rules.currents && !pumpOn) {
          sound.wrong();
          hud.toast('THE PUMP IS OFF · NO WATER IN THE CHANNEL · RESTART IT');
        } else {
          if (keepsSurvey) recordSurvey(key, W, H, carryList(survey));
          if (!powered()) { (state.early ||= {})[key] = true; events.log('extract', { sector: key, early: true }); }
          else if (state.early) delete state.early[key];
          events.board();
          return;
        }
      }
    }
    if (container && !container.taken) {
      writeYaw(container.part.matrix, container.pos, 0.4, 1.1, 0.8, 0.7);
      if (Math.hypot(container.pos[0] - eye[0], container.pos[2] - eye[2]) < 2.4) {
        ask(2, 'E · Open the supply container');
        if (wasPressed('e')) {
          container.taken = true;
          state.patchKits = (state.patchKits || 0) + 2;
          state.filters += 1;
          state.cells = Math.min(3, state.cells + 1);
          sound.pickup();
          hud.toast('SUPPLY CONTAINER · +2 PATCH KITS · +1 FILTER · +1 CELL');
          events.score(150, 'SUPPLIES RETRIEVED');
          wave(2);
        }
      }
    }
    // The paddle on foot: V. Reach, prod, push, and test whether a surface is really water.
    paddleCool -= dt;
    if (wasPressed('v') && paddleCool <= 0 && !(Math.hypot(raftPos[0] - eye[0], raftPos[2] - eye[2]) < 2.8 && state.upgrades.includes('valve') && find('d').length && !drained)) {
      paddleCool = 0.6;
      paddleProd(eye);
    }
    for (const sc of scrap) {
      if (sc.taken) { hide(sc.part); continue; }
      writeYaw(sc.part.matrix, add(sc.pos, [0, Math.sin(time * 3 + sc.pos[0]) * 0.05, 0]), time, 0.35, 0.18, 0.25);
      if (Math.hypot(sc.pos[0] - eye[0], sc.pos[2] - eye[2]) < 1.3) {
        sc.taken = true;
        state.scrap += 1;
        sound.pickup();
        hud.toast('+1 PART');
      }
    }
    if (circuit) {
      const C = circuit;
      C.relay.material.emission = blackout ? 0.02 : emergency ? 0.5 : 1.2 + Math.sin(time * 2) * 0.2;
      const atCache = emergency && !C.cacheTaken && Math.hypot(C.c[0] - eye[0], C.c[2] - eye[2]) < 1.9;
      const atRelay = Math.hypot(C.relayPos[0] - eye[0], C.relayPos[2] - eye[2]) < 2.3;
      if (blackout) {
        // Resetting takes a few seconds with your hands on it, in the dark. Step away and it winds back.
        if (resetT > 0) {
          if (!atRelay) { resetT = 0; hud.toast('THE BREAKER WINDS BACK'); }
          else { resetT -= dt; ask(3, `Resetting the breaker · ${Math.max(0, resetT).toFixed(1)} s · stay at the relay`); if (resetT <= 0) setBlackout(false); }
        } else if (atRelay && !atCache) {
          ask(2, 'E · Reset the breaker (4 s, stay at the relay)');
          if (wasPressed('e')) { resetT = 4; sound.lever(); return; }
        }
      } else if (!atCache && atRelay) {
        ask(2, emergency ? 'E · Lighting relay: back to MAIN' : 'E · Lighting relay: switch to EMERGENCY (or shoot it)');
        if (wasPressed('e')) { setEmergency(!emergency); return; }
      }
      const wp = wallParts.get(`${eCell[0]},${eCell[1]}`);
      if (emergency) {
        hide(wp);
        writeYaw(C.floor.matrix, [C.c[0], -0.25, C.c[2]], 0, CELL, 0.5, CELL);
        for (const f of C.frame) writeYaw(f.part.matrix, f.pos, 0, ...f.size);
        if (!C.cacheTaken) {
          writeYaw(C.cache.matrix, [C.c[0], 0.3, C.c[2]], 0.5, 0.6, 0.5, 0.4);
          if (Math.hypot(C.c[0] - eye[0], C.c[2] - eye[2]) < 1.9) {
            ask(2, 'E · Open the service cache');
            if (wasPressed('e')) { C.cacheTaken = true; state.cells = Math.min(3, state.cells + 1); state.credit = (state.credit || 0) + 100; sound.pickup(); hud.toast('SERVICE CACHE · +1 CELL · +100 CREDIT'); return; }
          }
        } else hide(C.cache);
        const [px, pz] = cellOf(player.pos[0], player.pos[2]);
        if (!C.crossed && px === eCell[0] && pz === eCell[1]) { C.crossed = true; events.award('route', 'ROUTE FOUND · EMERGENCY DOORWAY'); }
      } else {
        writeYaw(wp.matrix, [C.c[0], wallH / 2 - 0.5, C.c[2]], 0, CELL, wallH + 1, CELL);
        hide(C.floor); hide(C.cache); for (const f of C.frame) hide(f.part);
      }
    }
    for (const f of finds) {
      if (f.taken) { hide(f.part); if (f.head) hide(f.head); continue; }
      if (f.type === 'powerup') writeYaw(f.part.matrix, add(f.pos, [0, 0.12, 0]), time * 0.6, 0.08, 0.3, 0.08);
      else if (f.part.model === 'duck') placeModel(f.part, add(f.pos, [0, -0.09, 0]), f.id === 'duck-facing' ? Math.atan2(eye[0] - f.pos[0], eye[2] - f.pos[2]) : f.yaw, 0.18);
      else if (f.head) {
        // One of them is always facing you.
        const yaw = f.id === 'duck-facing' ? Math.atan2(eye[0] - f.pos[0], eye[2] - f.pos[2]) : f.yaw;
        writeYaw(f.part.matrix, add(f.pos, [0, 0.02, 0]), yaw, 0.1, 0.08, 0.13);
        writeYaw(f.head.matrix, add(f.pos, [Math.sin(yaw) * 0.08, 0.11, Math.cos(yaw) * 0.08]), yaw, 0.06, 0.06, 0.06);
      } else writeYaw(f.part.matrix, f.pos, f.yaw, 0.2, 0.025, 0.12);
      if (Math.hypot(f.pos[0] - eye[0], f.pos[2] - eye[2]) < 1.9) {
        ask(2, f.type === 'powerup' ? `E · Take the ${f.name.toLowerCase()}` : 'E · Pick it up');
        if (wasPressed('e')) { takeFind(f); return; }
      }
    }
    for (const lk of lockers) {
      if (lk.opened || Math.hypot(lk.pos[0] - eye[0], lk.pos[2] - eye[2]) > 2.2) continue;
      ask(2, 'E · Open the supply locker');
      if (wasPressed('e')) {
        lk.opened = true;
        lk.part.material.emission = 0.02;
        // The facility's records are ahead of you: the item is in your hand, and it has already been returned.
        if (lk === lockers[0] && !attendant0417) { attendant0417 = true; attendant0417T = 7; }
        if (occupant.locker === lk) {
          // Not an ambush. Somebody folded in there, knees to chin, breathing in slow, satisfied pulls.
          occupant.state = 'shown'; occupant.t = 0;
          sound.gurgle();
          hud.hush(12, null, null);
          hud.caption('[someone is folded into the locker, knees to chin. It is breathing in. It is holding the cell against its chest]');
          director.omen(0.6, 20);
          setTimeout(() => hud.say(followers[0] ? followers[0].id.toUpperCase() : state.name.toUpperCase(), 'Don\'t. Take it and close it. Please close it.', 'crew', true), 3200);
          events.ledger?.('changes', `${sector.name}: a person folded into a supply locker, breathing, holding a charge cell`);
        }
        if (lk.item === 'cell') { state.cells = Math.min(3, state.cells + 1); hud.toast('+1 CHARGE CELL'); }
        else { state.filters = Math.min(3, state.filters + 1); if (state.filter <= 0) state.filter = 100; hud.toast('+1 FILTER'); }
        sound.pickup();
      }
    }
    for (const d of docs) {
      if (Math.hypot(d.pos[0] - eye[0], d.pos[2] - eye[2]) > 2.2) continue;
      ask(2, `E · Read: ${d.doc.title}`);
      if (wasPressed('e')) { events.read(d.doc); return; }
    }
    for (const f of fake) {
      if (Math.hypot(f.pos[0] - eye[0], f.pos[2] - eye[2]) > 2.6) continue;
      ask(2, 'E · Enter the shelter');
      if (wasPressed('e') && !f.used) {
        f.used = true;
        sound.burst();
        hud.say('JUNE', 'It\'s not sealed. It\'s not sealed! There\'s no hum!', 'crew');
        hud.caption('[the shelter door opens onto water — ahead]');
        state.drift = Math.min(100, state.drift + 20);
        for (let k = 0; k < 3; k++) spawnBloom(add(f.pos, [(random() - 0.5) * 2, 0.6, (random() - 0.5) * 2]));
      }
    }
    for (const fo of fountains) {
      fo.active = Math.max(0, fo.active - dt);
      writeYaw(fo.part.matrix, add(fo.pos, [0, fo.active ? 1.2 : 0.2, 0]), 0, 0.25, fo.active ? 2.4 : 0.4, 0.25);
      fo.part.material.emission = fo.active ? 2 : 0.4;
      if (Math.hypot(fo.pos[0] - eye[0], fo.pos[2] - eye[2]) < 2.4) {
        ask(2, 'E · Start the fountain (draws the Undertow)');
        if (wasPressed('e')) {
          fo.active = 15;
          sound.jet();
          hud.caption('[fountain running — the water moves toward it]');
        }
      }
    }
    if (levelPos && Math.hypot(levelPos[0] - eye[0], levelPos[2] - eye[2]) < 2.4) {
      ask(2, rules.reflection ? `E · Lagoon level: ${['LOW', 'MID', 'HIGH'][lagoonLevel]} → change` : `E · ${highWater ? 'Lower' : 'Raise'} the water`);
      if (wasPressed('e')) {
        sound.gurgle();
        if (rules.reflection) lagoonLevel = (lagoonLevel + 1) % 3;
        else {
          highWater = !highWater;
          if (highWater) {
            hud.toast('WATER RISING · THE PLATFORM FLOATS');
            hud.caption('[water rushing into the deep channel — and something with it]');
            undertow.agitated = 30;
          } else hud.toast('WATER FALLING · THE PLATFORM SINKS');
        }
      }
    }
    if (pumpPos && Math.hypot(pumpPos[0] - eye[0], pumpPos[2] - eye[2]) < 2.4) {
      ask(2, `E · ${pumpOn ? 'Stop' : 'Restart'} the pump`);
      if (wasPressed('e')) {
        pumpOn = !pumpOn;
        sound.pump();
        noise(pumpPos, 'machine');
        hud.toast(pumpOn ? 'PUMP RUNNING · CURRENTS ON' : 'PUMP STOPPED · RESTART IT BEFORE YOU LAUNCH');
        if (!pumpOn) hud.caption('[the machinery stops — and now you can hear everything else]');
      }
    }
    for (const k of keypads) {
      const c = center(k.x, k.z);
      if (keypadOpen && !lockedHere(k.x, k.z)) { hide(k.part); continue; }
      writeYaw(k.part.matrix, [c[0], 1.6, c[2]], 0, CELL, 3.2, CELL);
      if (keypadOpen) { if (Math.hypot(c[0] - eye[0], c[2] - eye[2]) < 3.4) ask(2, `DOOR LOCKED · MAINTENANCE CYCLE · ${Math.ceil(attendantAI.lockT)} s`); continue; }
      if (Math.hypot(c[0] - eye[0], c[2] - eye[2]) < 3.4) {
        ask(2, 'E · Enter the code');
        if (wasPressed('e')) {
          events.keypad(code.join(''), () => {
            keypadOpen = true;
            sound.gate();
            hud.toast('CODE ACCEPTED');
          });
          return;
        }
      }
    }
    for (const g of gates) {
      const c = center(g.x, g.z);
      if (gateOpen && lockedHere(g.x, g.z)) {
        writeYaw(g.part.matrix, [c[0], 1.6, c[2]], 0, CELL, 3.2, CELL);
        if (Math.hypot(c[0] - eye[0], c[2] - eye[2]) < 3.4) ask(2, `GATE LOCKED · MAINTENANCE CYCLE · ${Math.ceil(attendantAI.lockT)} s`);
      } else if (!gateOpen) {
        writeYaw(g.part.matrix, [c[0], 1.6, c[2]], 0, CELL, 3.2, CELL);
        if (Math.hypot(c[0] - eye[0], c[2] - eye[2]) < 3.4) ask(1, 'GATE · opened by a sensor you can only see reflected in the lagoon');
      } else hide(g.part);
    }

    // ---------- World behaviour ----------
    updateWaves(dt);
    if (basin === 'drained') basinLevel = Math.max(POOL - 0.1, basinLevel - dt * 0.12);
    if (basin === 'bypass' && Math.floor(time * 1.5) !== Math.floor((time - dt) * 1.5)) { const cs = find('~'); const [rx, rz] = cs[Math.floor(random() * cs.length)]; stir(center(rx, rz), 'drop'); }
    updateJets(dt, eye);
    updateGrout(dt);
    updateLamps(dt, eye, dir);
    for (const p of platforms) {
      const c = center(p.x, p.z);
      writeYaw(p.part.matrix, [c[0], (highWater ? -0.02 : DEEP + 0.2) + Math.sin(time + p.x) * 0.02, c[2]], 0, CELL - 0.3, 0.25, CELL - 0.3);
    }
    placeWater();
    // The mirror reflects at the height it was built for: when the basin drains away from it, drop the mirror and
    // let the sheet reflect the environment instead.
    if (mirrorSurface && rules.basin && Math.abs(basinLevel - mirrorSurface.height) > 0.05) { detachMirror?.(); detachMirror = null; mirrorSurface = null; }
    keepMirror();
    for (const m of markings) {
      const visible = !rules.uv || (input.scanning && angleTo(eye, dir, m.pos) < 0.6 && distance(eye, m.pos) < 14) || uvNear(m.pos, 10);
      if (visible) facing(m.part, m.pos, m.normal, 1.3, 0.65);
      else hide(m.part);
    }
    uvArrows.forEach((a, i) => {
      const t = (i + 1) / (uvArrows.length + 1);
      const p = [dockC[0] + (cellPos[0] - dockC[0]) * t, 0, dockC[2] + (cellPos[2] - dockC[2]) * t];
      const [ax, az] = cellOf(p[0], p[2]);
      const show = input.scanning && !blocked(ax, az) && angleTo(eye, dir, p) < 0.6 && distance(eye, p) < 16 && !hasCell;
      if (show) writeYaw(a.part.matrix, [p[0], floorTop(ax, az) + 0.03, p[2]], Math.atan2(cellPos[0] - dockC[0], cellPos[2] - dockC[2]), 0.2, 0.02, 0.9);
      else hide(a.part);
    });
    if (reflection) {
      const rp = reflectionPos();
      const aligned = lagoonLevel === 1;
      writeBasis(reflection.matrix, aligned ? rp : add(rp, [1.1, 0, 0.6]), [1, 0, 0], [0, 0, -1], UP, 0.9, 0.9, 1);
      reflection.material.emission = aligned ? 2.5 : 1;
      if (sensorRevealed && !gateOpen) writeYaw(sensor.matrix, sensorPos, 0, 0.28, 0.28, 0.28);
      else hide(sensor);
    }
    updateBlooms(dt, eye);
    updateUndertow(dt, water, running);
    updateLifeguard(dt, eye, water, running);
    updateFloaters(dt, eye);
    updateOccupant(dt, eye, ask);
    updateMarco(dt, eye);
    updateSky();
    for (const g of signals) {
      if (g.used) g.used += dt;
      g.part.material.emission = g.used ? Math.max(0.2, 8 - g.used * 20) : 2.4 + Math.sin(time * 4) * 0.7;
    }
    if (undertow.holding > 0) ask(5, 'THE UNDERTOW HAS YOU · tap SPACE to kick free, shoot the still water, or burst (F)');
    updateRopes(dt);
    if (ropes.some((r) => r.holding > 0)) ask(5, 'THE ROPE HAS YOU · shoot its floats, or tap SPACE to pull free');
    if (floaters.some((f) => f.state === 'holding')) ask(5, 'IT HAS YOU · shoot it, or burst (F)');
    if (floatAsk) ask(3, floatAsk);
    if (lifeguard && lifeguard.state === 'pursuit') ask(4, 'THE LIFEGUARD IS COMING · break its line of sight');
    if (lifeguard && lifeguard.state === 'rounds' && distance(lifeguard.pos, player.pos) < 14) ask(2, 'THE LIFEGUARD IS ON ITS ROUNDS · it only looks where it is going');
    if (lifeguard && lifeguard.state === 'noticed') ask(4, 'IT HAS STOPPED · get out of its sight');
    if (lifeguard && lifeguard.state === 'search') ask(3, 'IT IS LOOKING FOR YOU · stay out of its sight');
    if (lifeguard && lifeguard.state === 'grab') ask(5, `THE LIFEGUARD HAS YOU · tap SPACE to twist free (${Math.max(0, 6 - lifeguard.kicks)}), or burst (F)`);
    if (lifeguard && lifeguard.warn > 0 && lifeguard.state === 'watching') ask(4, `THE LIFEGUARD HAS SEEN YOU · ${lifeguard.rule === 'swim' ? 'get out of the water' : lifeguard.rule === 'inspect' ? 'get out of the light' : 'stop running'} or get out of its sight · ${Math.max(0, 2.5 - lifeguard.warn).toFixed(1)} s`);

    runDirector(dt, eye);
    updateFomens(dt, ask);
    const calmNow = director.phase === 'relax' && !(lifeguard && lifeguard.state !== 'watching') && !(undertow.alive && undertow.holding > 0);
    updateAttendant(dt, calmNow);
    updateWrongWater(dt, calmNow);
    updateObserver(dt, calmNow);
    updateDriftSteps(dt, calmNow);
    updateModerateDrift(dt, calmNow);
    updateReflection(dt, calmNow);
    updateAcoustics(dt, eye);
    updateFalseDoor();
    updateCorridor(dt, calmNow);
    voices(dt);

    let scanText = '';
    if (input.scanning && (input.locked || input.touch || input.pad)) {
      blaster.showScan(true, blaster.muzzle(eye, target, dir), add(eye, scale(dir, Math.min(30, rayWorld(eye, dir)))));
      scanText = scanTick(dt, eye, dir);
      state.visible = true;
    } else {
      blaster.showScan(false);
      state.visible = false;
      scanTarget = null;
    }
    hud.scan(scanText);

    if (wasPressed('r')) blaster.recharge();
    if (!input.locked && !input.touch && !input.pad && (input.firing || input.scanning)) requestLock();
    for (const id of PROFILE_ORDER) if (wasPressed(PROFILES[id].key)) { state.profile = id; hud.toast(`${PROFILES[id].label} · ${PROFILES[id].job}`); }
    if (wasPressed('tab') || wasPressed('cycle-')) { state.profile = PROFILE_ORDER[(PROFILE_ORDER.indexOf(state.profile || 'pulse') + (wasPressed('tab') ? 1 : 4)) % 5]; hud.toast(PROFILES[state.profile].label); }
    if (state.downed) state.profile = 'pulse';
    if (blaster.trigger(dt, input.firing && (input.locked || input.touch || input.pad) && healing <= 0, false)) {
      const P0 = PROFILES[state.profile] || PROFILES.pulse;
      const base = state.damage;
      state.damage = base * P0.damage * (state.downed ? 0.6 : 1);
      if (state.profile === 'hook') hookReach(eye, dir);
      else if (state.profile === 'scatter') {
        const r0 = normalize(cross(dir, UP)), u0 = cross(r0, dir);
        let to = null;
        for (let k = 0; k < P0.pellets; k++) {
          const a = (k / P0.pellets) * Math.PI * 2, rr = k ? P0.spread : 0;
          const d = normalize(add(dir, add(scale(r0, Math.cos(a) * rr), scale(u0, Math.sin(a) * rr))));
          const hitAt = shoot(eye, d);
          if (distance(hitAt, eye) > P0.range) continue;
          to ||= hitAt;
        }
        blaster.showBeam(blaster.muzzle(eye, target, dir), to || add(eye, scale(dir, P0.range)));
        for (const b of blooms) if (b.active && !b.dying && distance(b.pos, eye) < 5 && angleTo(eye, dir, b.pos) < 0.35) { b.stagger = 0.7; b.pos = add(b.pos, scale(dir, 1.4)); }
      } else blaster.showBeam(blaster.muzzle(eye, target, dir), shoot(eye, dir));
      state.damage = base;
    }
    if (wasPressed('z')) shoveFoot(eye, dir);
    callouts.update(dt, -player.yaw);
    lastAim = [eye, dir];
    viewEye = eye; viewDir = dir;
    updateFootExtras(dt, eye, dir, ask);
    if (wasPressed('f')) burst(eye);
    blaster.place(eye, target, dir, swayY * 0.4);

    if (!input.locked && !input.touch && !input.pad) ask(0, 'CLICK to look around');
    prompts.sort((a, b) => b[0] - a[0]);
    lastPrompts = prompts;
    hud.prompt(prompts[0]?.[1] || '');
    // Reticle: brackets while something can be used; an arc while the machine is held.
    hud.reticle({ interact: prompts.some((p) => p[0] > 0), progress: operating && isDown('e') ? Math.min(1, operating / K.hold) : 0 });
    const depthInfo = state.upgrades.includes('depth') ? ` · ${water ? 'WAIST DEEP' : 'DRY'}${undertow.alive ? ` · WAKE ${Math.round(distance(undertow.pos, player.pos))} M` : ''}` : '';
    hud.depth(`${sector.depth.toFixed(1)} M · ON FOOT${water ? ' · IN WATER' : ''}${depthInfo}`);
    hud.route([`▸ ON FOOT · ${sector.name}`, hasCell ? (powered() ? `● ${K.machine} DONE · RETURN TO THE RAFT` : `○ CARRYING THE ${K.item.toUpperCase()} · FIND THE ${K.machine}`) : `○ FIND THE ${K.item.toUpperCase()}`, `MOORED RAFT ${Math.round(Math.hypot(raftPos[0] - eye[0], raftPos[2] - eye[2]))} M`]);

    saveTimer -= dt;
    if (saveTimer <= 0) {
      saveTimer = 3;
      events.position({ mode: 'explore', pos: [...player.pos], yaw: player.yaw, hasCell, taken: takenState() });
    }
    events.tick(dt);

    // Rim markers for a Bloom that has committed to you and is out of view. Ones that are only circling get none.
    {
      const near = [];
      if (settings.threatWedges !== false) for (const b of blooms) {
        if (!b.active || b.dying || b.dormant || !b.commit) continue;
        const rel = sub(b.pos, eye), d = Math.hypot(...rel);
        if (d < 10) near.push({ rel, urgency: 1 / Math.max(0.5, d) });
      }
      // The Lifeguard, once it is coming for you: it outranks everything else.
      if (settings.threatWedges !== false && lifeguard && lifeguard.state === 'pursuit' && lifeguard.pos) {
        const rel = sub(add(lifeguard.pos, [0, 1.4, 0]), eye);
        near.push({ rel, urgency: 3 / Math.max(0.5, Math.hypot(...rel)) });
      }
      if (near.length) {
        const fwd = normalize(sub(target, eye)), rgt = normalize(cross(fwd, [0, 1, 0])), up = cross(rgt, fwd);
        lastWedges = threatWedges(near, fwd, rgt, up, Math.tan((FOV * Math.PI) / 360), canvas.clientWidth / Math.max(1, canvas.clientHeight));
      } else lastWedges = [];
      hud.wedges(lastWedges);
    }

    if (quality.skipRender) return;
    renderer.updateParts(parts);
    const frameLights = gatherLights(eye);
    const camF = normalize(sub(target, eye)), camR = normalize(cross(camF, [0, 1, 0])), camU = cross(camR, camF);
    const frameSpots = spotLightsFor(eye, camF, camR);
    eyeExposure = settings.autoExposure === false ? 1 : adaptExposure(eyeExposure, targetExposure(lightAtEye(frameLights, eye, rules.openSky ? 0.7 : rules.uv ? 0.08 : 0.15)), dt);
    if (undertow.alive && undertow.holding > 0) state.wetLens = 1;
    lastChain = !hasDepth || settings.postChain === false ? [] : buildChain(quality.tier, { shaft: settings.shafts === false ? null : shaftSource(frameLights.filter((l) => l.range > 6), { eye, forward: camF, right: camR, up: camU, tanHalf: Math.tan((FOV * Math.PI) / 360), aspect: canvas.clientWidth / Math.max(1, canvas.clientHeight) }), drift: state.drift, health: state.health, hurt: state.hurtFx, wet: state.wetLens, reduceFlash: settings.flashReduce, distortion: settings.distortion, under: undertow.alive && undertow.holding > 0 ? 0.8 : floaters.some((f) => f.state === 'holding') || ropes.some((r) => r.holding > 0) ? 0.6 : 0, window: eye[1] < waterLevel(...cellOf(player.pos[0], player.pos[2])) ? snellWindow({ right: camR, up: camU, forward: camF }, FOV, canvas.clientWidth / Math.max(1, canvas.clientHeight)) : null, damp: rules.openSky ? 0 : 1, waterLevel: waterLevel(...cellOf(player.pos[0], player.pos[2])), warm: sector.index === 0 });
    // Animated caustics: three.js paints the net offscreen and 67js re-uploads the texture (render/gpucaustics.js).
    driveCaustics(renderer, causticTexture(), time, quality.caustics ?? 0);
    if (hasDepth) renderer.userPasses.set(lastChain);
    renderer.render({
      eye, target, fov: FOV, time,
      waterRipple: ripple, rippleTime: time - rippleTime,
      environment: (lastEnv = { pointLights: shadowsOn() ? assignShadows(frameLights, eye, quality.shadows, frameSpots.length) : frameLights, spotLights: frameSpots, volumeFog: hazeVolume(eye, { density: !hasDepth || settings.haze === false ? 0 : quality.haze, steps: quality.hazeSteps, color: linear(sector.fog), sky: !!rules.openSky }) }),
      exposure: ((rules.openSky ? 0.95 : 1.05) - state.drift * 0.002) * eyeExposure * (1 + blown * 1.8),
      effects: {
        ambientOcclusion: !hasDepth || settings.ambientOcclusion === false ? 0 : quality.ao, ambientOcclusionRadius: 0.6,
        bloom: { strength: quality.bloom, threshold: 1, radius: 1.3 },
        vignette: settings.distortion ? Math.min(1, 0.35 + state.drift * 0.004 + (held ? 0.3 : 0)) : 0.28,
        grain: settings.grain ? 0.04 : 0,
        saturation: 1 - state.drift * 0.006,
        temperature: sector.index === 0 ? 0.08 : -0.04,
      },
    });
  }

  /** The hook line on foot: reach. Pull a part, a cell or a container to you across water or a gap. */
  function hookReach(eye, dir) {
    const range = (state.gear || []).includes('hookgear') ? 18 : 12;
    let best = range, got = null;
    for (const sc of scrap) if (!sc.taken) { const t = raySphere(eye, dir, sc.pos, 0.8); if (t < best) { best = t; got = () => { sc.pos = [eye[0] + dir[0] * 0.8, sc.pos[1], eye[2] + dir[2] * 0.8]; }; } }
    if (!hasCell && cellPos) { const t = raySphere(eye, dir, cellPos, 0.9); if (t < best) { best = t; got = () => { hasCell = true; sound.pickup(); events.score(250, `${K.item.toUpperCase()} HOOKED`); hud.objective(K.carry); wave(2); }; } }
    if (container && !container.taken) { const t = raySphere(eye, dir, container.pos, 1); if (t < best) { best = t; got = () => { container.pos = add(eye, add(scale(forwardVec(), 1.4), [0, -1.2, 0])); hud.caption('[you drag the container across on the line]'); }; } }
    sound.hookThrow();
    if (got) { got(); state.stats && (state.stats.shared += 1); } else hud.caption('[the hook skitters across the tile and comes back empty]');
  }

  function shoveFoot(eye, dir) {
    if (shoveCool > 0) return;
    shoveCool = 0.35;
    const power = shoveFatigue < 2 ? 1 : shoveFatigue < 4 ? 0.5 : 0.2;
    shoveFatigue += 1;
    sound.shove();
    for (const b of blooms) if (b.active && !b.dying && distance(b.pos, eye) < 2.8) { b.stagger = 0.9 * power; b.pos = add(b.pos, scale([dir[0], 0, dir[2]], 2.4 * power)); }
    if (power < 0.5) hud.caption('[tired arms — the shove is weak]');
  }

  /** Ping: mark a spot for the crew; with a recent unverified voice, it is a radio check. */
  let lastAim = null;
  const callouts = createCallouts({
    step: 0.12,
    ping: () => lastAim && pingFoot(...lastAim),
    call: (c) => {
      if (lastAim) pingFoot(...lastAim, true);
      hud.say(state.name.toUpperCase(), c.line, 'crew');
      const crew = Object.keys(state.crewState || {}).filter((x) => !(state.forgotten || []).includes(x) && state.crewState[x] !== 'hurt');
      if (crew.length) setTimeout(() => hud.say(crew[0].toUpperCase(), pick(c.reply), 'crew'), 900);
    },
  });
  function pingFoot(eye, dir, quiet = false) {
    sound.ping();
    pingT = 4;
    const t = rayWorld(eye, dir);
    writeYaw(pingMark.matrix, add(eye, scale(dir, Math.min(t, 25) - 0.2)), 0, 0.5, 0.5, 0.5);
    const crew = Object.keys(state.crewState || {}).filter((c) => !(state.forgotten || []).includes(c) && state.crewState[c] !== 'hurt');
    if (time - callerAt < 25 && callerWho) {
      sound.radio();
      if (crew.includes(callerWho.toLowerCase())) hud.say(callerWho, 'Wasn\'t me. I\'m nowhere near the showers. Don\'t go toward it.', 'crew');
      else hud.say(crew[0]?.toUpperCase() || state.name.toUpperCase(), `${callerWho} isn't on the radio. Whatever that was, it wasn't ${callerWho}.`, 'crew');
      hud.caption('[radio check: that voice was not on the radio]');
      callerAt = -100;
    } else if (quiet) return;
    else if (crew.length) hud.say(crew[0].toUpperCase(), pick(['Marked.', 'Seen. Go.', 'I see it. Careful.']), 'crew');
    else hud.caption('[radio check: static]');
  }

  function updateFollowers(dt) {
    hud.carry(hasCell ? `CARRYING ${K.item.toUpperCase()}` : '');
    crewShotT -= dt;
    if (crewShotT <= 0) hide(crewShot);
    for (const f of followers) {
      f.pos ||= [raftPos[0] + (f.k - 1) * 0.9, 0, raftPos[2] + 0.9];
      const sitting = f.id === 'june' && juneEvent.state === 'sitting';
      if (sitting || juneEvent.state === 'left' && f.id === 'june') { hideCrewFigure(f.fig); continue; }
      // Target: a point on your trail behind you; when you are down, your side.
      const trailPt = thread[thread.length - 1 - (f.k + 1)] || [raftPos[0] + (f.k - 1) * 0.9, 0, raftPos[2] + 0.8];
      const target = state.downed && f.k === 0 ? [player.pos[0] + 0.7, 0, player.pos[2] + 0.4] : f.post || trailPt;
      const to = [target[0] - f.pos[0], 0, target[2] - f.pos[2]];
      const dd = Math.hypot(to[0], to[2]);
      const spd = dd > 6 ? 5.5 : 3.6;
      // Steering (ai/steering.js): arrive at the trail point and ease into it, keep out of the others' space and
      // yours (not when they are kneeling at your side), with limited acceleration so paths bend instead of snapping.
      const near = followers.filter((o) => o !== f && o.pos).map((o) => o.pos);
      if (!(state.downed && f.k === 0)) near.push(player.pos);
      // Out of sight of the point (a wall between): go by a route (ai/path.js), not into the wall.
      f.route ||= {};
      const seesIt = lineOfSight(f.pos, target);
      const aim = seesIt ? target : add(f.pos, routeTo(f.pos, target, f.route));
      const { moving } = steer(f, aim, near, dt, { maxSpeed: spd, slow: seesIt ? 1.6 : 0.3 });
      if (moving) { to[0] = f.vel[0]; to[2] = f.vel[1]; }
      pushOutOfColumns(f.pos, columns, 0.35);
      // Stride from actual movement, so feet don't skate: pace eases in and out.
      f.pace = damp(f.pace, moving ? Math.min(1, spd / 5) : 0, 6, dt);
      f.walk += dt * (4 + f.pace * 6) * (f.pace > 0.05 ? 1 : 0);
      const [cx, cz] = cellOf(f.pos[0], f.pos[2]);
      const fl = floorTop(cx, cz);
      const wet = inWaterAt(f.pos[0], f.pos[2]);
      const kneel = state.downed && f.k === 0 && dd < 1 ? 0.45 : 0;
      const h = 1.25 * f.fig.L.tall - kneel - (wet ? 0.35 : 0);
      // Face where they are going while walking; turn to you when they stop.
      const want = moving ? Math.atan2(to[0], to[2]) : Math.atan2(player.pos[0] - f.pos[0], player.pos[2] - f.pos[2]);
      f.yaw += Math.atan2(Math.sin(want - f.yaw), Math.cos(want - f.yaw)) * Math.min(1, dt * 6);
      poseStanding(f.fig, { feet: [f.pos[0], fl - (wet ? 0.35 : 0), f.pos[2]], yaw: f.yaw, walk: f.walk, pace: f.pace, drop: kneel });
      // Cover fire: the nearest Bloom they can see, or the Undertow if it has you.
      f.cool -= dt;
      if (f.cool > 0) continue;
      f.cool = 1.7 + f.k * 0.3;
      const from = [f.pos[0], fl + h * 0.75, f.pos[2]];
      let tgt = null;
      if (undertow.alive && undertow.holding > 0) tgt = { pos: undertow.pos, hit: () => { undertow.hp -= 1; } };
      else {
        // Utility scoring (ai/utility.js): near the shooter, near you, attacking you, nearly finished.
        const seen = blooms.filter((x) => x.active && !x.dying && !x.dormant && distance(x.pos, from) < 14 && lineOfSight(from, x.pos));
        const pick = choose(seen.map((x) => ({ b: x, dist: distance(x.pos, from), toPlayer: distance(x.pos, player.pos), committed: !!x.commit, hp: x.hp, grabbing: false })), TARGETING);
        const b = pick?.option.b;
        f.lastPick = pick ? { score: pick.score, of: seen.length } : null;
        if (b) tgt = { pos: b.pos, hit: () => { b.hp -= 1; b.stagger = 0.3; if (b.hp <= 0) { b.dying = 0.001; sound.burst(); events.cleared(); } } };
      }
      if (!tgt) continue;
      tgt.hit();
      const d = sub(tgt.pos, from);
      const Lg = Math.hypot(...d) || 1;
      writeBasis(crewShot.matrix, scale(add(from, tgt.pos), 0.5), normalize(cross(d, UP)), scale(d, 1 / Lg), cross(normalize(cross(d, UP)), scale(d, 1 / Lg)), 0.03, Lg, 0.03);
      crewShotT = 0.08;
      sound.fire();
    }
  }

  function updateWavePool(dt, eye, dir) {
    const B = wavePool;
    if (!B) return;
    const seat = B.o(0, 0, 2.25);
    const d = Math.hypot(seat[0] - eye[0], seat[2] - eye[2]);
    const looking = d < 16 && angleTo(eye, dir, seat) < 0.45 && lineOfSight(eye, seat);
    if (!B.seated) {
      if (looking) B.seenEmpty = true;
      B.awayT = B.seenEmpty && !looking && d > 3 ? B.awayT + dt : 0;
      // The reference chapter (chapterbeats.js): the chair is only ever found occupied from suspicion on.
      if (B.awayT > 4 && (!state.custom?.chapter || chapterAllows(state.chapterBeat).omens)) {
        B.seated = true;
        B.lamp.material.emission = 6;
        sound.switchOn();
        hud.caption('[behind you, a lamp clicks on]');
      }
      hide(B.fig.torso); hide(B.fig.head); B.fig.thighs.forEach(hide);
    } else {
      // Seated, facing the pool, the way it is supposed to. It does not move. That is the whole thing.
      writeYaw(B.fig.torso.matrix, B.o(-0.05, 0, 2.62), B.yaw, 0.18, 0.75, 0.13);
      writeYaw(B.fig.head.matrix, B.o(-0.05, 0, 3.15), B.yaw, 0.16, 0.22, 0.16);
      B.fig.thighs.forEach((g, k) => writeSegment(g.matrix, B.o(-0.05, (k ? 0.1 : -0.1), 2.3), B.o(0.42, (k ? 0.1 : -0.1), 1.6), 0.07));
      if (looking && !B.seatSaid) {
        B.seatSaid = true;
        director.omen(0.7, 25);
        hud.hush(14, followers[0]?.id.toUpperCase() || null, 'That chair was empty. I looked at it. It was empty.');
        events.ledger?.('changes', `${sector.name}: the lifeguard chair was empty, and then it was not`);
      }
    }
    // The display advances on its own schedule. The pool does not move.
    B.stepT -= dt;
    if (B.stepT <= 0 && B.step < 12) {
      B.stepT = 16;
      B.steps[B.step].material.emission = 2.2;
      B.step += 1;
      sound.thump?.(0);
      if (!B.stepSaid) { B.stepSaid = true; hud.caption('[on the wall, the wave display advances one step. The water stays flat]'); }
    }
    // Once, after the chair is occupied: something crosses the pool under the surface, against the waves.
    if (B.seated && !B.wakeDone && B.wakeT < 0) B.wakeT = 0;
    if (B.wakeT >= 0 && !B.wakeDone) {
      B.wakeT += dt;
      const pool = find('~').filter(([x, z]) => z < 6);
      const zs = pool.map(([, z]) => z), xs = pool.map(([x]) => x);
      const z0 = Math.max(...zs), z1 = Math.min(...zs), xm = (Math.min(...xs) + Math.max(...xs)) / 2;
      const k = Math.min(1, B.wakeT / 10);
      const p = [center(xm, z0)[0] + Math.sin(B.wakeT * 0.7) * 0.6, -0.02, center(0, z0)[2] + (center(0, z1)[2] - center(0, z0)[2]) * k];
      writeYaw(B.wake.matrix, p, 0, 0.5, 0.01, 1.4);
      if (Math.floor(B.wakeT * 2) !== Math.floor((B.wakeT - dt) * 2)) stir(p, 'step');
      if (B.wakeT > 0.05 && B.wakeT - dt <= 0.05) hud.caption('[out in the pool, something moves under the surface — toward the deep end, against the way the waves go]');
      if (k >= 1) { B.wakeDone = true; hide(B.wake); }
    } else hide(B.wake);
  }

  /** Per-frame: valves, clock, notice, June, the thread, fumes haze, Pump Defence. */
  function updateFootExtras(dt, eye, dir, ask) {
    updateFollowers(dt);
    updateWavePool(dt, eye, dir);
    updateLamp(dt, eye, ask);
    if (slide && Math.hypot(slide.pos[0] - player.pos[0], slide.pos[2] - player.pos[2]) < 2) { ask(2, `E · Ride the ${SLIDE_NAME[slide.colour]} slide · no destination posted`); if (wasPressed('e')) rideSlide(); }
    updateLore(dt, eye, dir);
    updateSurvey();
    if (driftState(driftSigns, state.drift) !== driftSigns) setDriftSigns(!driftSigns);
    else if ((driftSignT -= dt) <= 0) { driftSignT = 0.25; tickDriftSigns(); }
    if (attendant0417T > 0 && (attendant0417T -= dt) <= 0) hud.say('THE ATTENDANT', 'Thank you. The item removed from Locker 0417 has been returned.', 'attendant', true);
    // Where you stand still the longest: the Safe Room window remembers it.
    if (sector.chapter) { const sp = Math.hypot(player.pos[0] - (lastStill?.[0] ?? 0), player.pos[2] - (lastStill?.[2] ?? 0)); if (sp < 0.3) { stillHere += dt; if (stillHere > (state.hesitation?.t || 0)) state.hesitation = { t: stillHere, near: nearestFeature(player.pos) }; } else { stillHere = 0; lastStill = [...player.pos]; } }
    shoveCool -= dt;
    shoveFatigue = Math.max(0, shoveFatigue - dt * 0.6);
    pingT -= dt;
    if (pingT <= 0) hide(pingMark);
    if (deathCache && !deathCache.taken && Math.hypot(deathCache.pos[0] - eye[0], deathCache.pos[2] - eye[2]) < 2.2) {
      ask(2, 'E · Open the abandoned cache');
      if (wasPressed('e')) { deathCache.taken = true; hide(deathCache.part); state.filters = Math.min(3, state.filters + 1); state.dressings = (state.dressings || 0) + 1; state.patchKits = (state.patchKits || 0) + 1; sound.pickup(); hud.toast('ABANDONED CACHE · +1 FILTER · +1 DRESSING · +1 PATCH KIT'); }
    }
    // Close, and looking at it: then the caption, and only then does the crew's ledger record it.
    for (const r of remembered) if (!r.seen && Math.hypot(r.pos[0] - eye[0], r.pos[2] - eye[2]) < 3.4 && angleTo(eye, dir, add(r.pos, [0, 0.8, 0])) < 0.7) {
      r.seen = true;
      hud.caption(r.cap);
      events.ledger?.('changes', r.ledger);
    }
    // Valves in the diagram's order. A wrong one resets them all, loudly.
    for (const v of pumpValves) {
      v.wheel.material.emissiveColor = v.open ? [0.4, 1, 0.5] : [0.3, 0.65, 1];
      if (v.open || Math.hypot(v.pos[0] - eye[0], v.pos[2] - eye[2]) > 2.4) continue;
      ask(3, `E · Open valve ${v.id}`);
      if (wasPressed('e')) {
        if (valveOrder[valveStep] === v.id) {
          v.open = true;
          valveStep += 1;
          sound.valve();
          noise(eye, 'machine');
          sound.gate();
          hud.toast(valveStep === 3 ? 'ALL THREE VALVES OPEN · PRESSURE AT THE PUMP · the diagram says four' : `VALVE ${v.id} OPEN · ${valveStep}/3`);
          if (valveStep === 3) { events.interest?.(2); events.ledger?.('machinery', 'Pressure diagram: valves in the posted order; the fourth pump is behind the glass'); }
          if (valveStep === 3) setTimeout(() => hud.caption('[through a submerged observation window: the fourth pump, in a room that should be where the corridor you just walked through is]'), 2500);
        } else {
          for (const x of pumpValves) x.open = false;
          valveStep = 0;
          sound.wrong();
          sound.thump(0);
          hud.toast('WRONG ORDER · PRESSURE DUMPED · ALL VALVES CLOSED');
          director.crescendo();
        }
      }
    }
    // The clock advances only when you are not looking at it.
    if (clock) {
      const looking = angleTo(eye, dir, add(clock.pos, [0, 0.9, 0])) < 0.5 && distance(clock.pos, eye) < 14;
      if (!looking) clock.away += dt;
      if (!looking && clock.away > 3) { clock.away = 0; clock.i = (clock.i + 1) % clock.faces.length; }
      clock.faces.forEach((f, i) => (i === clock.i ? f.part.matrix.set(f.m) : hide(f.part)));
      if (looking && !clock.told && clock.i > 0) { clock.told = true; hud.caption('[the pool clock has moved. Nobody saw it move.]'); }
    }
    if (notice && !notice.seen && distance(notice.pos, eye) < 3.5) {
      notice.seen = true;
      hud.caption(`[the same maintenance notice as the last attraction. ${notice.names.length} names this time.${notice.names.includes(state.name) ? ' The last one is yours.' : ''}]`);
      if (!state.logbook.some((d) => d.id === `notice-${key}`)) state.logbook.push({ id: `notice-${key}`, title: `MAINTENANCE NOTICE · ${sector.name.toUpperCase()}`, text: `DO NOT ENTER THE OVERFLOW ALONE. Signed: ${notice.names.join(', ')}. The same notice hangs in every attraction. Each copy has one more name than the last.` });
    }
    for (const [x, z] of shafts) if (Math.hypot(center(x, z)[0] - eye[0], center(x, z)[2] - eye[2]) < 3 && !shafts.told) { shafts.told = true; hud.caption('[every depth marker in this room says 1.2 metres. Including this one, beside a shaft whose bottom you cannot see.]'); }
    // June: after the first fight, she stops answering. She is sitting in the warm water, looking relieved.
    if (juneEvent.state === 'waiting' && director.phase === 'relax' && state.cleared > 2 && !juneEvent.pos) {
      const wet = [...find('~')].filter(([x, z]) => distance(center(x, z), player.pos) < 22 && distance(center(x, z), player.pos) > 6);
      const c = wet[Math.floor(random() * wet.length)];
      if (c) {
        juneEvent.pos = add(center(...c), [0, -0.35, 0]);
        juneEvent.state = 'sitting';
        state.crewState.june = 'drifting';
        hud.caption('[June has stopped answering the radio]');
        setTimeout(() => hud.say(state.name.toUpperCase(), 'June? June, count off.', 'crew'), 1500);
      }
    }
    if (juneEvent.state === 'sitting') {
      writeYaw(juneParts.body.matrix, juneEvent.pos, 0, 0.25, 0.55, 0.2);
      writeYaw(juneParts.head.matrix, add(juneEvent.pos, [0, 0.62, 0]), 0, 0.15, 0.17, 0.15);
      if (distance(juneEvent.pos, player.pos) < 2.4) {
        ask(5, `HOLD E · lift June out of the water ${'▮'.repeat(Math.round(juneEvent.lift * 10))}${'▯'.repeat(10 - Math.round(juneEvent.lift * 10))}`);
        if (!juneEvent.met) { juneEvent.met = true; hud.say('JUNE', 'It\'s okay. It\'s so warm. I\'ll catch up. You go on.', 'voice'); }
        juneEvent.lift = isDown('e') ? juneEvent.lift + dt / 3 : Math.max(0, juneEvent.lift - dt * 0.2);
        if (juneEvent.lift >= 1) {
          juneEvent.state = 'lifted';
          state.crewState.june = 'ok';
          if (state.stats) state.stats.freed += 1;
          state.recognized += 1;
          hide(juneParts.body); hide(juneParts.head);
          hud.say('JUNE', 'I — sorry. I was sure I\'d finished. I was sure I was home. Don\'t let me sit down again.', 'crew');
          setTimeout(() => hud.say('THE ATTENDANT', 'Thank you, all three guests, for staying together.', 'attendant'), 3000);
          events.score(300, 'JUNE LIFTED OUT');
        }
      }
    } else { hide(juneParts.body); hide(juneParts.head); }
    // The thread: paid out from the raft behind you, a point every two and a half metres.
    const lastT = thread[thread.length - 1] || [raftPos[0], 0.03, raftPos[2]];
    if (Math.hypot(player.pos[0] - lastT[0], player.pos[2] - lastT[2]) > 2.5) {
      thread.push([player.pos[0], player.floor + 0.03, player.pos[2]]);
      if (thread.length > threadParts.length) thread.shift();
    }
    // Over water the thread floats: each point rides the surface and the ripples on it (render/wavegrid.js). Where it
    // has been cut, the loose line soaks and sinks to the pool floor.
    for (const t of thread) {
      const [cx, cz] = cellOf(t[0], t[2]);
      if (!isWater(cx, cz)) continue;
      const local = ripIn(t);
      const surf = waterLevel(cx, cz) + (local ? ripGrid.heightAt(local[0], local[1]) * 2.2 : 0) + 0.012;
      t.sink = t.cut ? Math.min(1, (t.sink || 0) + dt * 0.25) : 0;
      t[1] = surf + (POOL + 0.03 - surf) * t.sink;
    }
    threadParts.forEach((part, i) => {
      const a = i === 0 ? [raftPos[0], 0.05, raftPos[2]] : thread[i - 1];
      const b = thread[i];
      if (!a || !b || (b.cut && !(b.sink > 0))) return hide(part);
      // Stop short of your own feet, so the line guides from the floor ahead instead of running into the lens.
      if (Math.hypot(b[0] - player.pos[0], b[2] - player.pos[2]) < 1.4) return hide(part);
      const d = [b[0] - a[0], 0, b[2] - a[2]];
      const L = Math.hypot(d[0], d[2]) || 0.01;
      writeYaw(part.matrix, [(a[0] + b[0]) / 2, Math.max(a[1], b[1]), (a[2] + b[2]) / 2], Math.atan2(d[0], d[2]), 0.022, 0.015, L);
    });
    if (surge && !surge.done) {
      const near = Math.hypot(panelPos[0] - player.pos[0], panelPos[2] - player.pos[2]) < 9;
      if (near) surge.t += dt;
      hud.objective(`SURGE · keep the mechanism running ${Math.min(100, Math.round((surge.t / surge.need) * 100))}%${near ? '' : ' · STALLING — get back to it'}`);
      if (surge.t >= surge.need) {
        surge.done = true;
        (state.routeMod ||= {})[key] = 'drained';
        hud.toast('THE LINE HOLDS · THE ESCAPE ROUTE IS SECURE');
        hud.objective('The surge passed. Return to the raft.');
        events.ledger?.('machinery', 'Filtration Works: the compressor surges; hold the valve through it');
      }
    }
    // Pump Defence: the chamber must be held. The pump stalls without you.
    if (pumpChallenge) {
      const nearPump = Math.hypot(panelPos[0] - player.pos[0], panelPos[2] - player.pos[2]) < 12;
      if (nearPump) pumpChallenge.t += dt;
      if (pumpChallenge.t > 28) {
        pumpChallenge.t = 0;
        pumpChallenge.cycle += 1;
        sound.pump(0);
        events.score(250, `PUMP CYCLE ${pumpChallenge.cycle}/5`);
        if (pumpChallenge.cycle >= 5) return events.challengeDone('The pump ran five cycles. The chamber held.');
        director.crescendo();
      }
      hud.objective(`PUMP DEFENCE · cycle ${pumpChallenge.cycle + 1}/5 · ${Math.round((pumpChallenge.t / 28) * 100)}%${nearPump ? '' : ' · STALLED — get back to the pump'}`);
    }
  }

  /** What has been picked up, opened or solved here, so a resume cannot hand out the same supplies twice. */
  function takeFind(f) {
    f.taken = true;
    sound.pickup();
    if (f.type === 'powerup') {
      if (f.id === 'overcharge') state.overchargeT = f.seconds;
      else if (f.id === 'drypack') state.dryT = f.seconds;
      else state.canisters = (state.canisters || 0) + 1;
      hud.toast(`${f.name} · ${f.note}`);
      return;
    }
    const r = collectFind(state, found, f);
    if (!r) return;
    saveFacility();
    hud.caption(`[${r.text}]`);
    events.score(r.score, `RECORDED · ${r.setName}`, 'evidence');
    events.ledger?.('changes', `${r.setName}: ${r.text}`);
    events.interest?.(1);
    if (r.effect === 'dry') hud.say(followers[0]?.id.toUpperCase() || 'JUNE', 'That was under the water. Why is it dry? …Why do you look better?', 'crew', true);
    if (r.complete) events.score(r.bonus, `${r.setName} · COMPLETE`, 'evidence');
    const hc = f.set === 'headcount' ? headcountLine(found, 1 + followers.length) : null;
    if (hc) hud.toast(hc);
  }
  /** The work lamp, each frame: cycle (L), set down or pick up (K), drain, recharge at the raft. */
  function updateLamp(dt, eye, ask) {
    const lamp = state.lamp;
    if (!lampTold) { lampTold = true; hud.toast(`WORK LAMP · ${bindingLabel('lamp')}: off / white / UV · ${bindingLabel('lampPlace')}: set it down or pick it up`); }
    if (wasPressed('l')) { lamp.mode = (lamp.mode + 1) % 3; sound.switchOn(); hud.toast(lamp.charge <= 0 ? 'WORK LAMP · NO CHARGE · the raft recharges it' : ['WORK LAMP OFF', 'WORK LAMP · WHITE', 'WORK LAMP · UV'][lamp.mode]); }
    if (wasPressed('k')) {
      if (lampPlaced && Math.hypot(lampPlaced[0] - player.pos[0], lampPlaced[2] - player.pos[2]) < 2.2) { lampPlaced = null; hud.toast('LAMP PICKED UP'); }
      else if (!lampPlaced) { const f = forwardVec(); lampPlaced = [player.pos[0] + f[0] * 0.7, player.floor + 0.25, player.pos[2] + f[2] * 0.7]; hud.toast('LAMP SET DOWN · it stays lit until its charge runs out'); }
      else hud.toast('THE LAMP IS WHERE YOU LEFT IT');
    }
    if (lampOn()) lamp.charge = Math.max(0, lamp.charge - dt * (lamp.mode === 2 ? 100 / 150 : 100 / 240));
    if (!lampPlaced && Math.hypot(raftPos[0] - player.pos[0], raftPos[2] - player.pos[2]) < 3) lamp.charge = Math.min(100, lamp.charge + dt * 20);
    if (lampPlaced) {
      if (lampBody) {
        placeModel(lampBody, [lampPlaced[0], lampPlaced[1] - 0.25, lampPlaced[2]], 0.4, 0.38);
        writeYaw(lampPart.matrix, [lampPlaced[0] + Math.sin(0.4) * 0.1, lampPlaced[1] - 0.06, lampPlaced[2] + Math.cos(0.4) * 0.1], 0.4, 0.24, 0.15, 0.02);
      } else writeYaw(lampPart.matrix, lampPlaced, 0.4, 0.14, 0.3, 0.14);
      lampPart.material.emission = lampOn() ? 3 : 0.02;
      lampPart.material.emissiveColor = lamp.mode === 2 ? [0.55, 0.3, 1] : [1, 0.95, 0.85];
    } else { hide(lampPart); if (lampBody) lampBody.group.forEach(hide); }
  }

  // The survey map: drawn from the cells you have stood in and what you could see in straight lines from them.
  const keepsSurvey = !state.endless && !state.custom;
  const survey = createSurvey(W, H, [], keepsSurvey ? surveyMem(key, W, H, state.expedition) : []);
  let surveyDoubt = false;
  const surveyOpen = (() => {
    // Only cells you can actually walk to count toward a complete survey.
    const out = [], seen = new Set([`${dx0},${dz0}`]), q = [[dx0, dz0]];
    while (q.length) { const [x, z] = q.pop(); out.push([x, z]); for (const [ax, az] of DIRS) { const k = `${x + ax},${z + az}`; if (!seen.has(k) && at(x + ax, z + az) !== '#' && at(x + ax, z + az) !== 'o') { seen.add(k); q.push([x + ax, z + az]); } } }
    return out;
  })();
  if (cellP) surveyMark(survey, 'P', cellP[0], cellP[1]);
  surveyMark(survey, 'S', scx, scz);
  let surveyCell = '', surveyShown = false;
  function updateSurvey() {
    const [cx, cz] = cellOf(player.pos[0], player.pos[2]);
    const here = `${cx},${cz}`;
    let changed = false;
    if (here !== surveyCell) {
      surveyCell = here;
      changed = true;
      if (surveyVisit(survey, cx, cz, isWall) && !survey.done && surveyCoverage(survey, surveyOpen) >= 0.85) {
        survey.done = true;
        events.award('survey', 'DOCK SURVEYED');
        events.ledger('places', `${sector.name}: surveyed`);
        hud.toast('SURVEY COMPLETE · the map is the crew\'s own, and it is right');
      }
    }
    if (wasPressed('m')) { surveyShown = !surveyShown; changed = true; if (!surveyShown) hud.survey(null); }
    // The first time the open map shows a place the last crew walked that is a wall now, somebody says so.
    if (surveyShown && !surveyDoubt && disagreements(survey, isWall) > 0) {
      surveyDoubt = true;
      hud.caption('[the old survey has floor where this room has wall. It is marked with a question]');
      events.ledger?.('changes', `${sector.name}: last expedition's survey shows a place this room does not have`);
    }
    if (surveyShown && changed) {
      const f = forwardVec();
      const facing = Math.abs(f[0]) > Math.abs(f[2]) ? (f[0] > 0 ? 1 : 3) : f[2] < 0 ? 0 : 2;
      hud.survey(surveyRender(survey, at, isWall, { you: [cx, cz, facing], raft: [dx0, dz0] }), surveyCoverage(survey, surveyOpen));
    }
  }

  function takenState() {
    return {
      survey: seenList(survey), surveyDone: survey.done,
      finds: finds.map((x, i) => (x.taken ? i : -1)).filter((i) => i >= 0),
      circuitCache: !!circuit?.cacheTaken, blackout,
      scrap: scrap.map((x, i) => (x.taken ? i : -1)).filter((i) => i >= 0),
      lockers: lockers.map((x, i) => (x.opened ? i : -1)).filter((i) => i >= 0),
      container: !!container?.taken, cache: !!deathCache?.taken, june: juneEvent.state, valves: valveStep,
    };
  }

  /** The paddle on foot: knock a Bloom back, hook a part out of reach, or sound the water ahead. */
  function paddleProd(eye) {
    const f = forwardVec();
    const tip = add(eye, scale(f, 2.6));
    sound.stroke(0);
    const b = blooms.find((x) => x.active && !x.dying && distance(x.pos, tip) < 1.8);
    if (b) {
      b.stagger = 0.8;
      b.pos = add(b.pos, scale(f, 2.2));
      hud.caption('[you shove it back with the blade — it gives like wet bread]');
      return;
    }
    const sc = scrap.find((x) => !x.taken && distance(x.pos, tip) < 1.9);
    if (sc) {
      sc.pos = [eye[0] + f[0] * 0.6, sc.pos[1], eye[2] + f[2] * 0.6];
      hud.caption('[you hook it with the blade and drag it in]');
      return;
    }
    const [cx, cz] = cellOf(tip[0], tip[2]);
    const c = at(cx, cz);
    if (c === 'x') hud.caption(random() < 0.5 ? '[the blade goes in to the grip. No bottom. Something under there closes on it, and lets go.]' : '[deep water. The paddle finds nothing at all.]');
    else if (WATERISH.has(c) || (c === 'd' && !drained)) hud.caption(random() < 0.3 ? '[water. Knee deep. Something under the surface moves away from the blade.]' : '[water. Knee deep. You can wade it.]');
    else if (c === '#') hud.caption('[tile. Solid. The grout is soft.]');
    else hud.caption('[dry tile. Probably.]');
  }

  // ---------- Pump control: overlapping jobs while the machine is loud ----------
  // Someone operates the diverter, someone watches the approach, someone checks the window. With AI crew,
  // let go of E and a crewmate keeps the diverter turning (slower) while you go and deal with what is coming.
  const holdT = rules.basin ? 12 : K.hold;
  const pumpBeats = { loud: false, handle: false, lamp: false, took: false };
  const panelFront = [panelPos[0] - sWall[0] * 1.3, 0, panelPos[2] - sWall[1] * 1.3];
  function crewOperator() {
    if (!rules.basin || !operating || powered() || isDown('e')) return null;
    const f = followers.find((x) => x.k === 0 && x.pos && Math.hypot(x.pos[0] - panelFront[0], x.pos[2] - panelFront[2]) < 2.5);
    if (!f) return null;
    // Nobody holds a lever with a Bloom on them.
    if (blooms.some((b) => b.active && !b.dying && !b.dormant && distance(b.pos, add(f.pos, [0, 1.2, 0])) < 2.6)) return null;
    return f;
  }
  function pumpRoomStep(dt, ask) {
    if (!rules.basin || !operating || powered()) { for (const f of followers) f.post = null; return; }
    const op = crewOperator();
    if (op) {
      operating += dt * 0.6;
      if (!pumpBeats.took) { pumpBeats.took = true; hud.say(op.id.toUpperCase(), 'Go. I\'ve got the wheel. Watch the door for me.', 'crew', true); }
      ask(3, `${op.id.toUpperCase()} IS HOLDING THE DIVERTER ${Math.round((operating / holdT) * 100)}% · cover them, or take it back (E)`);
      if (operating >= holdT) { operating = 0; restorePower(); return; }
    }
    // Posts: the operator at the machine, one watching the approach, one at the observation window.
    const toBasin = normalize([center(W / 2, H / 2)[0] - panelFront[0], 0, center(W / 2, H / 2)[2] - panelFront[2]]);
    const win = find('o')[0];
    for (const f of followers) {
      f.post = f.k === 0 ? panelFront : f.k === 1 ? add(panelFront, scale(toBasin, 4)) : win ? add(center(...win), [-1.4, 0, 0]) : null;
    }
    const prog = operating / holdT;
    if (prog > 0.15 && !pumpBeats.loud) {
      pumpBeats.loud = true;
      sound.pumpRoom?.(true);
      hud.caption('[the pump room is loud now. You can\'t hear the basin any more]');
    }
    if (prog > 0.35 && !pumpBeats.handle && door) {
      pumpBeats.handle = true;
      if (!fomen) startFomen('handle');
    }
    if (prog > 0.55 && !pumpBeats.lamp && lifeguard && !lifeguard.stopped && lifeguard.state === 'watching') {
      pumpBeats.lamp = true;
      const L = lifeguard;
      L.state = 'investigate'; L.pos = [...L.base]; L.target = [...panelFront]; L.searchT = 0; L.next = null;
      hud.caption('[through the observation window: the inspection lamp has left the tower. It is coming round]');
      const watcher = followers.find((f) => f.k === 1) || followers[0];
      hud.say(watcher ? watcher.id.toUpperCase() : 'MARS', 'It\'s off the chair. Coming this way. Finish it or move — your call.', 'crew', true);
      director.omen(0.5, 20);
    }
  }

  function restorePower() {
    // The breaker arcs as the circuit closes: two blue-white flashes at the panel from the shared light pool.
    flashes.flash(panelPos, { color: [0.7, 0.85, 1], intensity: 10, range: 8, life: 0.12 });
    setTimeout(() => flashes.flash(panelPos, { color: [0.7, 0.85, 1], intensity: 6, range: 6, life: 0.1 }), 140);
    sound.switchOn();
    // The Last Drain's problem (Filtration Works): starting the compressor triggers a surge. Keep the mechanism
    // running through it and the escape route holds; walk away and the way out floods.
    if (sector.id === 'filtration-works' && dockKind === 'repair' && !surge) {
      surge = { t: 0, need: 20, done: false };
      director.crescendo();
      hud.say('DEZ', 'Pressure surge — it\'s going to blow the line. Somebody stays on this valve for twenty seconds or the way out floods.', 'crew');
    }
    vapour = 40;
    events.ledger?.('machinery', `${K.machine}: ${K.verb}`);
    hud.caption('[the pump coughs out trapped vapour — chlorine, thick, around the machine. Get clear or use a filter]');
    (state.power ||= {})[key] = true;
    // What the raft gets from this stop.
    if (dockKind === 'repair') {
      compressorRefill(state);
      state.patchKits = Math.max(state.patchKits || 0, 2);
      hud.toast('COMPRESSOR RUNNING · THE RAFT IS FIRM · FRESH PATCH ON EVERY HOLE');
      if (!state.logbook.some((d) => d.id === `diagram-${key}`)) state.logbook.push({ id: `diagram-${key}`, title: 'ROUTE DIAGRAM · MAINTENANCE PLATFORM', text: 'A laminated diagram of the slide network, water-stained. Someone has drawn the route in grease pencil and counted heads at every dock: 4, 4, 4, 4, 3. The last dock has no number. Underneath, in different handwriting: "the compressor knocks back. Do not answer it."' });
    } else if (dockKind === 'water') {
      hud.caption('[the holding pool rises a metre. The high outlet is level with the water now.]');
    } else if (dockKind === 'winch') {
      hud.caption('[the collapsed gate comes up on its chain and locks]');
    }
    if (rules.basin) {
      // The water physically changes, and stays changed all the way back to the dock.
      basin = state.routeMod?.[key] === 'drained' ? 'drained' : 'bypass';
      if (basin === 'drained') { hud.caption('[the basin drains with a long roar into the exit channel. The tiles come up wet and bare]'); undertow.alive = false; }
      else hud.caption('[the bypass opens. The basin starts to turn, slowly, the whole body of water moving]');
    }
    sound.door();
    noise(player.pos, 'door');
    events.score(300, 'CIRCUIT RESTORED');
    hud.objective({ repair: 'The compressor is running and the gate is live. Return to the raft.', water: 'The pool is up. The raft can reach the outlet. Return to it.', winch: 'The gate is up. Return to the raft.' }[dockKind] || 'Power restored. The service gate is open. Return to the raft.');
    hud.say('DEZ', 'Gate\'s live. Lights too. And the pumps. Get back to the raft.', 'crew');
    // Restoring power starts the pumps: something in the deep water wakes up.
    sound.pump();
    hud.caption('[pumps starting — everywhere]');
    undertow.agitated = 40;
    if (!undertow.alive && cellU && basin !== 'drained') Object.assign(undertow, { alive: true, pos: center(...cellU), hp: 4, holding: 0 });
    // Light stops the Grout.
    for (const [k, gr] of grout) {
      const [x, z] = k.split(',').map(Number);
      if (lamps.some((l) => Math.abs(l.x - x) <= 1 && Math.abs(l.z - z) <= 1)) gr.cleared = 999;
    }
  }

  function voices(dt) {
    nextLine -= dt;
    if (nextLine > 0) return;
    nextLine = 15 + random() * 10;
    if (state.drift > 60) hud.say('THE ATTENDANT', pick(AMBIENT.drift), 'drift');
    else if (state.drift > 40) hud.say('THE ATTENDANT', pick(AMBIENT.personal).replace('{name}', state.name).replace('{band}', state.band), 'attendant');
    else hud.say('THE ATTENDANT', sector.attendant.explore, 'attendant');
  }

  function updateRopes(dt) {
    const [pcx, pcz] = cellOf(player.pos[0], player.pos[2]);
    for (const r of ropes) {
      if (r.cut) { r.body.hideAll(); continue; }
      const c = center(r.x, r.z), y = surface(r.x, r.z) + 0.2;
      r.sim.step(dt);
      // Wading into the line pushes it down where you are.
      if (r.holding > 0 && pcx === r.x && pcz === r.z) r.sim.kick(clamp((player.pos[0] - c[0] + CELL / 2) / CELL, 0, 1), -0.6);
      r.body.place([c[0] - CELL / 2, y, c[2]], [c[0] + CELL / 2, y, c[2]], [0, 1, 2].map((j) => ropeFloatPos(r, j)), r.floats.map((f) => f.alive), (j) => Math.sin(time * 3 + j) * 0.03, [isWall(r.x - 1, r.z), isWall(r.x + 1, r.z)]);
      r.cooldown = Math.max(0, r.cooldown - dt);
      if (r.holding > 0) {
        r.holding -= dt;
        if (wasPressed(' ')) r.holding -= 0.5;
        events.damage(dt * 6, 'The Lane Rope wrapped you under.', true);
        state.drift = Math.min(100, state.drift + dt * 4);
        if (r.holding <= 0) r.cooldown = 4;
      } else if (pcx === r.x && pcz === r.z && r.cooldown <= 0 && budget.request(r, 'grab')) {
        r.holding = 2.5;
        sound.gurgle();
        hud.caption('[the rope tightens around your legs]');
      }
    }
  }

  function updateWaves(dt) {
    if (state.highWater) {
      // High Water: the tidal floors stay under.
      waveOn = true;
      tidal.forEach((t) => { const c = center(t.x, t.z); writeYaw(t.part.matrix, [c[0], 0.25, c[2]], 0, CELL, 0.02, CELL); });
      return;
    }
    if (!rules.waves) { tidal.forEach((t) => hide(t.part)); return; }
    // In an authored silence the wave machine stops with every other pump, and sends nothing in.
    if (fomen?.kind !== 'silence') waveT += dt;
    const was = waveOn;
    waveOn = waveT % 14 > 9;
    if (waveOn && !was) {
      sound.splash();
      hud.caption('[a wave coming in — ahead]');
      // Each wave leaves something closer to shore.
      for (const f of floaters) {
        if (f.state === 'gone' || f.state === 'holding') continue;
        const nz = f.cell[1] - 1;
        if (nz >= 1 && !blocked(f.cell[0], nz)) { f.cell = [f.cell[0], nz]; f.pos = center(...f.cell); }
      }
      if (random() < 0.6) spawnBloom(add(center(1 + Math.floor(random() * (W - 2)), 5), [0, 1, 0]));
    }
    tidal.forEach((t) => {
      const c = center(t.x, t.z);
      if (waveOn) writeYaw(t.part.matrix, [c[0], 0.25 + Math.sin(waveT * 2) * 0.05, c[2]], 0, CELL, 0.02, CELL);
      else hide(t.part);
    });
  }

  function updateJets(dt, eye) {
    for (const j of jets) {
      const t = (time + j.phase) % 5;
      j.extra = Math.max(0, j.extra - dt);
      // Some jets fire for nobody.
      if (random() < dt * 0.02) {
        j.extra = 1.2;
        const info = soundDir(eye, forwardVec(), j.pos);
        sound.laugh(info.pan);
        hud.caption(`[a child laughing — ${info.label}]`);
      }
      const on = t < 2 || j.extra > 0;
      if (on && !j.on) sound.jet(soundDir(eye, forwardVec(), j.pos).pan * 0.5);
      j.on = on;
      writeYaw(j.part.matrix, add(j.pos, [0, on ? 1.6 : 0.05, 0]), 0, 0.3, on ? 3.2 : 0.1, 0.3);
      j.part.material.emission = on ? 1.6 : 0.2;
      if (on && Math.hypot(j.pos[0] - player.pos[0], j.pos[2] - player.pos[2]) < 0.9) {
        events.damage(dt * 14, 'A jet threw you across the tiles.', true);
        const away = normalize(sub(player.pos, j.pos));
        player.pos = add(player.pos, scale([away[0], 0, away[2]], dt * 6));
      }
    }
  }

  function updateGrout(dt) {
    if (!groutSources.length) { groutParts.forEach(hide); return; }
    if (!grout.size) for (const [x, z] of groutSources) grout.set(`${x},${z}`, { cleared: 0 });
    groutTimer -= dt;
    // Grout gives evidence before it moves: fine ceramic clicks, then the grind of a passage changing.
    if (groutTimer < 1.8 && !groutTold) { groutTold = true; sound.clicks((random() - 0.5) * 1.2); if (random() < 0.4) hud.caption('[fine ceramic clicks, moving across the floor]'); }
    if (groutTimer <= 0) {
      groutTimer = 7;
      groutTold = false;
      // Spreads through connected wet, unlit tile. Light and dry floor stop it.
      const wet = (x, z) => isWater(x, z) || at(x, z) === 'd' || DIRS.some(([dx, dz]) => isWater(x + dx, z + dz));
      const lit = (x, z) => lamps.some((l) => l.x === x && l.z === z && l.on);
      const front = [];
      for (const k of grout.keys()) {
        const [x, z] = k.split(',').map(Number);
        for (const [dx, dz] of DIRS) {
          const nx = x + dx, nz = z + dz;
          if (blocked(nx, nz) || grout.has(`${nx},${nz}`) || !wet(nx, nz) || lit(nx, nz)) continue;
          front.push(`${nx},${nz}`);
        }
      }
      if (front.length && grout.size < groutParts.length) {
        const k = front[Math.floor(random() * front.length)];
        grout.set(k, { cleared: 0 });
        const [gx, gz] = k.split(',').map(Number);
        heard(center(gx, gz), () => sound.grind(soundDir(player.pos, forwardVec(), center(gx, gz)).pan));
        hud.caption('[a deeper scrape — the grout lines have moved. That passage is different now]');
        // It cuts the thread where it crosses.
        const before = thread.length;
        for (let i = thread.length - 1; i >= 0; i--) { const [tx, tz] = cellOf(thread[i][0], thread[i][2]); if (tx === gx && tz === gz) thread[i].cut = true; }
        if (thread.some((t) => t.cut) && before) hud.caption('[the thread back to the raft is cut where the grout moved]');
      }
    }
    let i = 0;
    for (const [k, gr] of grout) {
      gr.cleared = Math.max(0, gr.cleared - dt);
      const part = groutParts[i++];
      if (!part) break;
      const [x, z] = k.split(',').map(Number);
      const c = center(x, z);
      if (gr.cleared) hide(part);
      else writeYaw(part.matrix, [c[0], (isWater(x, z) ? surface(x, z) : floorTop(x, z)) + 0.02, c[2]], hash(x, z) * 3, CELL * 0.85, 0.03, CELL * 0.85);
    }
    for (; i < groutParts.length; i++) hide(groutParts[i]);
  }

  function updateLamps(dt, eye, dir) {
    for (const l of lamps) {
      if (l.broken) {
        l.broken -= dt;
        // Repaired while you were not looking.
        if (l.broken <= 0) {
          if (distance(l.pos, eye) > 8 && angleTo(eye, dir, l.pos) > 1.2) {
            l.broken = 0;
            hud.caption('[a ladder scraping — behind you]');
            hud.toast('SOMEONE REPLACED THE TUBE');
          } else l.broken = 3;
        }
      }
      const on = !emergency && !blackout && !l.broken && !l.out && (!l.dark || powered());
      const flick = isFailing(l.flicker, l.style) ? tubeFlicker(time, l.flicker * 100, 0.6) : 1; // a failing tube (render/noise.js)
      if (on) {
        // With a fixture the lit tube sits inside its housing; without, the bare panel.
        if (l.fixture) writeYaw(l.part.matrix, [l.pos[0], wallH - 0.05, l.pos[2]], 0, 0.82, 0.02, 0.36);
        else writeYaw(l.part.matrix, [l.pos[0], wallH - 0.03, l.pos[2]], 0, 1.4, 0.06, 0.5);
        l.part.material.emission = 9 * flick;
      } else hide(l.part);
      l.on = on;
      l.level = on ? flick : 0;
    }
  }

  const shadowsOn = () => hasDepth && settings.shadows !== false && (quality.shadows || 0) > 0;
  const handSpot = () => shadowsOn() && lampOn() && !lampPlaced && state.lamp.mode === 1;
  /** Spot lights this frame: the carried work lamp, along the view, casting shadows. */
  function spotLightsFor(eye, forward, right) {
    return handSpot() ? [handLamp(eye, forward, right)] : [];
  }
  function gatherLights(eye) {
    const out = lamps.filter((l) => l.on).map((l) => ({ l, d: distance(l.pos, eye) })).sort((a, b) => a.d - b.d).slice(0, quality.lights)
      .map(({ l }) => ({ position: l.pos, color: l.style.color, intensity: l.style.intensity * l.level, radius: 0.4, range: l.style.range })); // bleached under the fixture, dark between
    if (lifeguard && lifeguard.lampOn) out.push({ position: add(lifeguard.base, [0, 4.6, 0]), color: lifeguard.rule === 'swim' ? [1, 0.25, 0.12] : [1, 0.9, 0.7], intensity: 9, radius: 0.3, range: 16 });
    if (lifeguard?.spot) out.push({ position: add(lifeguard.spot, [0, 1.6, 0]), color: [1, 0.93, 0.8], intensity: 14, radius: 0.5, range: 5 });
    if (rules.uv) out.push({ position: [eye[0], 3.5, eye[2]], color: [0.5, 0.25, 1], intensity: 3, radius: 1, range: 12 });
    // Emergency strips: a few dim coral lights where the fixtures are. Enough to see shapes, not distances.
    if (emergency && !blackout) for (const l of lamps.map((l) => ({ l, d: distance(l.pos, eye) })).sort((a, b) => a.d - b.d).slice(0, 4)) out.push({ position: [l.l.pos[0], 2.2, l.l.pos[2]], color: [1, 0.3, 0.22], intensity: 2.6, radius: 0.3, range: 7.5 });
    // Carried, the white lamp is a spot light (spotLightsFor) and only a little fill stays here; set down, or UV, it is a point light.
    if (lampOn()) out.push(state.lamp.mode === 2 ? { position: lampAt(), color: [0.5, 0.25, 1], intensity: 5, radius: 0.3, range: 9 } : handSpot() ? { position: lampAt(), color: [1, 0.95, 0.85], intensity: 1.2, radius: 0.3, range: 3 } : { position: lampAt(), color: [1, 0.95, 0.85], intensity: 8, radius: 0.3, range: 11 });
    return mergeLights(out, flashes.lights(), 16);
  }

  // Who may commit an attack (pressure.js): two melee slots, three in the deep sectors. The rest circle.
  const budget = createBudget({ extra: { melee: sector.index >= 5 ? 1 : 0 } });
  /** A Bloom burst on foot: 8 health in the first attraction, rising by 2 a level to 14; the wind-up before it. */
  const burstDamage = Math.min(14, 8 + 2 * sector.index), burstWindup = sector.index === 0 ? 0.8 : sector.index < 3 ? 0.65 : 0.5;
  function updateBlooms(dt, eye) {
    budget.tick(dt);
    for (const b of blooms) if (b.commit && (!b.active || b.dying || b.dormant)) { b.commit = false; budget.release(b); }
    // Grabs give their slot back when they let go: one thing holds you at a time.
    if (budget.holds(undertow) && !(undertow.holding > 0)) budget.release(undertow);
    for (const r of ropes) if (budget.holds(r) && !(r.holding > 0)) budget.release(r);
    for (const f of floaters) if (budget.holds(f) && f.state !== 'holding') budget.release(f);
    budget.sweep((b) => b.active === undefined || (b.active && !b.dying && !b.dormant)); // only Blooms are swept; grabs give their slot back themselves
    const crowd = blooms.filter((b) => b.active && !b.dying && !b.dormant).length;
    for (const b of blooms) {
      if (!b.active) { hide(b.core); hide(b.spikes); hide(b.heart); hide(b.lobes[0]); hide(b.lobes[1]); continue; }
      const dd0 = Math.hypot(b.pos[0] - eye[0], b.pos[2] - eye[2]);
      if (b.dormant) {
        // Collapsed vinyl on the floor. Within a few metres it breathes, slowly, and you can see one side lift.
        const breath = dd0 < 9 ? Math.max(0, Math.sin(time * 0.9 + b.phase)) ** 3 : 0;
        writeYaw(b.core.matrix, b.pos, b.phase, 0.55, 0.06 + breath * 0.035, 0.42);
        const fy = Math.cos(b.phase), fx = Math.sin(b.phase);
        writeYaw(b.lobes[0].matrix, add(b.pos, [fx * 0.38, 0.01, fy * 0.38]), b.phase, 0.26, 0.045 + breath * 0.05, 0.22);
        writeYaw(b.lobes[1].matrix, add(b.pos, [-fy * 0.3, 0.0, fx * 0.3]), b.phase + 1, 0.22, 0.04, 0.2);
        hide(b.spikes); hide(b.heart);
        b.core.material.emission = uvNear(b.pos) ? 0.9 : 0.02; // under UV the heap on the floor shows what it is
        if (dd0 < 4.2 || b.woken) {
          b.dormant = false;
          b.waking = 0.001;
          sound.gurgle();
          if (!dormantTold) { dormantTold = true; hud.caption('[the heap of wet vinyl on the floor takes a breath — one side fills first]'); }
        }
        continue;
      }
      if (b.waking) {
        // One chamber fills, then the body, then the other: uneven, like something remembering its shape.
        b.waking += dt;
        const t = b.waking, c = (v) => Math.max(0, Math.min(1, v));
        const f0 = c(t / 0.45), fc = c((t - 0.3) / 0.6), f1 = c((t - 0.75) / 0.45);
        const y = b.floorY + (1.2 - b.floorY) * fc * fc;
        const p0 = [b.pos[0], y, b.pos[2]];
        writeYaw(b.core.matrix, p0, b.phase, 0.55 - 0.1 * fc, 0.06 + 0.39 * fc, 0.42 + 0.03 * fc);
        const side = [Math.cos(b.phase), 0, -Math.sin(b.phase)];
        writeYaw(b.lobes[0].matrix, add(p0, scale(side, 0.3 + 0.08 * f0)), b.phase, 0.12 + 0.14 * f0, 0.05 + 0.2 * f0, 0.12 + 0.12 * f0);
        writeYaw(b.lobes[1].matrix, add(p0, scale(side, -0.3 - 0.08 * f1)), b.phase, 0.12 + 0.12 * f1, 0.04 + 0.18 * f1, 0.12 + 0.1 * f1);
        if (fc > 0.02) writeYaw(b.heart.matrix, p0, 0, 0.18 * fc, 0.18 * fc, 0.18 * fc); else hide(b.heart);
        b.heart.material.emission = Math.max(0.02, 3 * fc);
        hide(b.spikes);
        if (t > 1.25) { b.waking = 0; b.pos = p0; b.lunge = 0.7; sound.burst(); }
        continue;
      }
      if (b.dying) {
        hide(b.lobes[0]); hide(b.lobes[1]);
        b.dying += dt;
        const k = 1 + b.dying * 6;
        writeYaw(b.core.matrix, b.pos, 0, 0.45 * k, 0.25 * k, 0.45 * k);
        writeYaw(b.heart.matrix, b.pos, 0, 0.2 * k, 0.2 * k, 0.2 * k);
        b.heart.material.emission = Math.max(0.02, 6 - b.dying * 30);
        hide(b.spikes);
        if (b.dying > 0.18) b.active = false;
        continue;
      }
      // A lamp left burning on the floor draws the ones that have not committed to you.
      const lure = lampPlaced && lampOn() && !b.commit && distance(lampPlaced, b.pos) < 10 && distance(lampPlaced, b.pos) < distance(eye, b.pos) * 1.3;
      const d = distance(add(eye, [0, -0.3, 0]), b.pos); // contact and slots are always about you
      // With the power out they find you by your light. One that has not committed, and is not already on top of
      // you, loses you while your lamp is off (or set down elsewhere) and drifts to where it last had you.
      const carrying = lampOn() && !lampPlaced;
      // Perception (perception.js): what it can see from where it is, and what it can hear. Light makes you easier
      // to see; with the power out only your lamp does. Shots and noise carry through walls.
      b.perc ||= createPerceiver({ awareness: 1 });
      const seen = d < 26 && lineOfSight(b.pos, add(eye, [0, -0.4, 0]));
      const lit = blackout ? (carrying ? 1 : 0.05) : (lastLit ? 1 : 0.3) + (carrying ? 0.3 : 0);
      sense(b.perc, { seen, distance: d, lit: Math.min(1, lit), noise: Math.min(1, state.noise / 60), at: [eye[0], eye[1] - 0.3, eye[2]] }, dt);
      b.pur ||= createPursuit({ home: [...b.pos], profile: 'bloom' });
      advance(b.pur, b.perc, b.pos, dt);
      // It knows where you are only while it can still sense you (or has committed to you, close in).
      const knows = b.pur.mode === 'pursue' && b.perc.sinceSensed < b.pur.profile.lose || b.commit;
      b.blind = blackout && !lure && !b.commit && !carrying && d > 3.8;
      if (!b.blind) b.lastSeen = [eye[0], eye[1] - 0.3, eye[2]];
      const unsure = !lure && !b.blind && !knows;
      let to = lure ? sub(add(lampPlaced, [0, 0.9, 0]), b.pos) : b.blind ? sub(b.lastSeen || b.pos, b.pos) : unsure ? sub(b.pur.goal || b.pos, b.pos) : b.commit || !b.perc.lastKnown ? sub(add(eye, [0, -0.3, 0]), b.pos) : sub(b.perc.lastKnown, b.pos); // where it senses you (live while it does), or you, once committed and close
      // Round the walls, not into them: when the point it is heading for is out of sight, follow a route there.
      b.route ||= {};
      if (Math.hypot(to[0], to[2]) > 1.2) to = routeTo(b.pos, add(b.pos, to), b.route);
      b.stagger = Math.max(0, (b.stagger || 0) - dt);
      b.flash = Math.max(0, (b.flash || 0) - dt);
      if (b.retreat) {
        // After the peak, survivors sink back into the grates.
        b.pos = add(b.pos, [0, -dt * 1.2, 0]);
        if (b.pos[1] < -0.5) b.active = false;
      } else if (b.windup && b.creep && !b.stagger) {
        // The exception (ai/attendant.js, learned behaviour): this one keeps coming while it swells.
        const step = scale(normalize([to[0], 0, to[2]]), 4 * dt);
        const next = add(b.pos, step);
        if (!isWall(...cellOf(next[0], next[2]))) b.pos = next;
        pushOutOfColumns(b.pos, columns, 0.4);
      } else if (!b.stagger && !b.windup) { // a Bloom swelling to burst holds where it is: that is the tell
        // Swarm movement: close in, but spread around you instead of queueing in one line.
        // Freshly filled, it launches: a short fast lunge before it settles into the swarm's pace.
        b.lunge = Math.max(0, b.lunge - dt);
        const v = b.blind ? (Math.hypot(...to) > 0.6 ? 0.6 : 0) : unsure ? (b.pur.goal && Math.hypot(...to) > 0.4 ? 1.8 * b.pur.pace : 0) : (d < (blackout && carrying ? 26 : 18) || lure ? 1.5 + sector.index * 0.2 : 0.4) * (state.visible ? 1.3 : 1) * (b.lunge > 0 ? 4 : 1);
        const side = cross(normalize(Math.hypot(...to) > 1e-3 ? to : [1, 0, 0]), UP);
        const orbit = d > 3 ? Math.sin(b.phase * 0.4 + b.hp) * 0.6 : 0;
        // Attack slots: only a couple may commit at once. The rest circle just out of reach, readable and waiting,
        // so five Blooms around you are a threat you can see, not five unavoidable hits.
        if (!b.commit && knows && d < 3.8 && budget.request(b, 'melee', crowd)) b.commit = true;
        if (b.commit && d > 6.5) { b.commit = false; budget.release(b); }
        const holdOff = !b.commit && d < 3.4 && b.lunge <= 0;
        const next = holdOff ? add(b.pos, add(scale(normalize(to), -0.4 * dt), scale(side, (b.hp % 2 ? 1 : -1) * 1.6 * dt))) : v === 0 ? b.pos : add(b.pos, add(scale(normalize(to), v * dt), scale(side, (b.blind ? 0 : orbit) * dt)));
        if (!isWall(...cellOf(next[0], next[2]))) b.pos = next;
        pushOutOfColumns(b.pos, columns, 0.4);
      }
      b.phase += dt * 3;
      const pulse = 0.45 + Math.sin(b.phase) * 0.05;
      const squash = b.stagger > 0 ? 0.75 : 1;
      writeYaw(b.core.matrix, [b.pos[0], b.pos[1] + Math.sin(b.phase * 0.7) * 0.12, b.pos[2]], b.phase * 0.4, pulse / squash, pulse * 0.92 * squash, pulse);
      writeYaw(b.spikes.matrix, b.pos, b.phase, pulse * 2.3, 0.07, 0.07);
      writeYaw(b.heart.matrix, [b.pos[0], b.pos[1] + Math.sin(b.phase * 0.7) * 0.12, b.pos[2]], 0, pulse * 0.42, pulse * 0.42, pulse * 0.42);
      b.heart.material.emission = b.flash > 0 ? 9 : 1.4 + Math.sin(b.phase * 2) * 0.6;
      // Chambers: full ones bulge out of the sides; a collapsed one hangs off it like a flap.
      const core = [b.pos[0], b.pos[1] + Math.sin(b.phase * 0.7) * 0.12, b.pos[2]];
      const sideV = [Math.cos(b.phase * 0.4), 0, -Math.sin(b.phase * 0.4)];
      b.lobes.forEach((lb, k) => {
        const f = b.ch[k];
        const sg = k ? -1 : 1;
        const at = add(core, add(scale(sideV, sg * (0.22 + 0.2 * f) * pulse / 0.45), [0, (k ? -0.08 : 0.06) - (1 - f) * 0.25, 0]));
        writeYaw(lb.matrix, at, b.phase * 0.4, (0.1 + 0.16 * f) * pulse / 0.45, (0.05 + 0.19 * f) * pulse / 0.45, (0.08 + 0.13 * f) * pulse / 0.45);
      });
      // Contact is telegraphed, as on the raft: a Bloom that reaches you swells and gasps before it bursts, so you can
      // step back or stagger it with a shot. The wind-up is longest, and the burst weakest, in the first attractions.
      if (d < 1.1 && !b.windup && !b.stagger) {
        b.windup = 0.001; heard(b.pos, () => sound.breath(panTo(b.pos))); b.flash = 0.15;
        // Learned the tell? One Bloom per dock breaks it, and says so: it breathes in twice.
        b.creep = learning.takeException();
        if (b.creep) {
          setTimeout(() => heard(b.pos, () => sound.breath(panTo(b.pos))), 300);
          if (!learnedSeen) { learnedSeen = true; hud.caption('[it breathes in twice — and this one is still coming while it swells. Shoot it or run]'); }
        }
      }
      if (b.windup) {
        b.windup += dt;
        writeYaw(b.core.matrix, core, b.phase * 0.4, pulse * (1 + b.windup), pulse * (1 + b.windup) * 0.92, pulse * (1 + b.windup));
        b.heart.material.emission = 4 + 10 * b.windup;
        if (b.stagger || d > (b.creep ? 5 : 2.2)) { // shot or stepped away from: it deflates and comes again
          if (!b.stagger && !b.creep) learning.stepAway();
          b.windup = 0; b.creep = false;
        }
        else if (b.windup >= burstWindup) {
          b.windup = 0; b.creep = false;
          b.active = false;
          sound.burst();
          if (d < 1.8) events.damage(burstDamage, 'A Bloom burst against you.', false, bearing(player.yaw, player.pos, b.pos));
          flashes.flash(b.pos, { color: [0.77, 0.35, 0.31], intensity: 6, range: 5, life: 0.18 });
          jolt(d < 1.8 ? 1 : 0.4);
        }
      }
    }
  }

  function updateUndertow(dt, water, running) {
    if (!undertow.alive) { hide(undertow.patch); hide(undertow.eye); return; }
    undertow.agitated = Math.max(0, undertow.agitated - dt);
    undertow.cooldown -= dt;
    const toP = sub(player.pos, undertow.pos);
    const d = Math.hypot(toP[0], toP[2]);
    const canEnter = (x, z) => isWater(x, z) || at(x, z) === 'x' || (at(x, z) === 'B' && highWater);
    if (undertow.holding > 0) {
      undertow.holding -= dt;
      // Your air going up past your face.
      if (Math.floor(time * 3) !== Math.floor((time - dt) * 3)) effects.burst('bubble', add(player.pos, [0, 0.9, 0]), { count: 2, speed: 0.5, spread: 1, density: quality.particles ?? 1 });
      // Solo rule: nobody can pull you out, so you can kick free yourself.
      if (wasPressed(' ')) {
        undertow.holding -= 0.55;
        sound.splash();
        if (undertow.holding <= 0) hud.caption('[you kick free]');
      }
      events.damage(dt * 9, 'The Undertow pulled you under.', true);
      state.drift = Math.min(100, state.drift + dt * 10);
      player.pos = add(player.pos, scale(sub(undertow.pos, player.pos), dt * 0.8));
      if (undertow.holding <= 0) undertow.cooldown = 4;
    } else {
      // A running fountain draws it; otherwise it follows you through connected water. Noise speeds it up.
      const fountain = fountains.find((f) => f.active > 0);
      const goal = fountain ? fountain.pos : water ? player.pos : null;
      if (goal) {
        const g = sub(goal, undertow.pos);
        const gl = Math.hypot(g[0], g[2]);
        const noise = (running ? 0.8 : 0) + state.noise * 0.01 + (undertow.agitated ? 0.6 : 0);
        const next = add(undertow.pos, scale(normalize([g[0], 0, g[2]]), Math.min(gl, (1.2 + sector.index * 0.15 + noise) * dt)));
        if (canEnter(...cellOf(next[0], next[2]))) undertow.pos = next;
      }
      if (!fountain && water && d < 0.9 && undertow.cooldown <= 0 && !(attendantAI.doseT > 0) && budget.request(undertow, 'grab')) {
        undertow.holding = 3.5;
        sound.gurgle();
        hud.say('JUNE', 'It has you! Shoot the water under you!', 'crew');
      }
    }
    const h = undertowY();
    const r = 1.3 + Math.sin(time * 0.8) * 0.1;
    writeYaw(undertow.patch.matrix, [undertow.pos[0], h + 0.012, undertow.pos[2]], 0, r, 0.01, r);
    undertow.eye.material.emission = d < 8 ? 3 + Math.sin(time * 9) * 2 : 0.02;
    writeYaw(undertow.eye.matrix, [undertow.pos[0], h + 0.02, undertow.pos[2]], 0, 0.12, 0.03, 0.12);
  }

  function updateLifeguard(dt, eye, water, running) {
    const L = lifeguard;
    if (!L) return;
    const b = L.base;
    if (L.tower) {
      // Sized so its seat meets the Lifeguard at 3.7 m, the height the primitive tower had.
      placeModel(L.tower, [b[0], b[1], b[2] - 0.15], 0, TOWER_H, TOWER_ASPECT);
      hide(L.legs[0]); hide(L.legs[1]); hide(L.seat);
    } else {
      writeYaw(L.legs[0].matrix, add(b, [-0.4, 1.6, 0]), 0, 0.08, 4.2, 0.08);
      writeYaw(L.legs[1].matrix, add(b, [0.4, 1.6, 0]), 0, 0.08, 4.2, 0.08);
      writeYaw(L.seat.matrix, add(b, [0, 3.7, 0]), 0, 1, 0.08, 0.7);
    }
    L.breakerPos = L.rule === 'run' ? null : add(b, [-0.4, 1.2, 0.05]);
    if (L.breakerPos) { writeYaw(L.breaker.matrix, L.breakerPos, 0, 0.3, 0.12, 0.3); L.breaker.material.emission = L.stopped ? 0.1 : 1.6 + Math.sin(time * 6); }
    else hide(L.breaker);
    facing(L.sign, add(b, [0, 2.5, 0.3]), [0, 0, 1], 2.4, 0.95);
    L.blind = Math.max(0, L.blind - dt);
    L.cooldown = Math.max(0, (L.cooldown || 0) - dt);
    // 'swim': the lamp is the maintenance cycle (lit = no swimming). 'fire': the warning lamp.
    L.lampOn = !L.stopped && L.rule !== 'run' && (L.rule === 'inspect' || Math.floor(time / (L.rule === 'swim' ? 6 : 4)) % 2 === 0);
    // 'inspect': the lamp turns slowly round the basin like a lighthouse and lays a pool of light on the floor,
    // the gallery included. Standing in it is the violation. You time crossings between passes.
    if (L.rule === 'inspect' && L.lampOn && L.state === 'watching') {
      const a = time * 0.33, r = 7.5 + Math.sin(time * 0.47) * 3.2;
      const sp = [b[0] + Math.sin(a) * r, 0, b[2] + Math.cos(a) * r];
      const [sx, sz] = cellOf(sp[0], sp[2]);
      sp[1] = isWall(sx, sz) ? -9 : Math.max(floorTop(sx, sz), isWater(sx, sz) ? -0.05 : -9);
      L.spot = sp[1] > -5 && lineOfSight(add(b, [0, 4.6, 0]), sp) ? sp : null;
      if (L.spot) writeYaw(L.beam.matrix, add(L.spot, [0, 0.03, 0]), 0, 2.3, 0.01, 2.3); else hide(L.beam);
    } else { L.spot = null; hide(L.beam); }
    // Caught in the inspection lamp: the picture blows out, and comes back down slowly when you step out of it.
    const inLamp = L.spot && Math.hypot(L.spot[0] - player.pos[0], L.spot[2] - player.pos[2]) < 1.3;
    blown = inLamp ? Math.min(1, blown + dt * 4) : Math.max(0, blown - dt * 0.6);
    // The cycle lamp hangs on an arm beside the seat, so it never sits in front of the figure.
    writeYaw(L.lamp.matrix, add(b, [0.75, 3.35, 0]), 0, 0.16, 0.16, 0.16);
    L.lamp.material.emission = L.lampOn ? 5 : 0.05;
    const up = L.state === 'watching';
    const pos = up ? add(b, [0, 3.75, 0]) : L.pos;
    const head = add(pos, [0, up ? 1.55 : 2.1, 0]);
    // It does not watch you. It watches the pool. It turns only when you give it a reason:
    // the lamp first, then the head, then the hand to the whistle.
    const toEye = Math.atan2(eye[0] - head[0], eye[2] - head[2]);
    const idle = L.rule === 'inspect' ? time * 0.33 : (L.idleYaw ??= Math.atan2(center(W / 2, H / 2)[0] - b[0], center(W / 2, H / 2)[2] - b[2]));
    const sweep = L.state === 'search' && L.searchT > 0 ? Math.sin(time * 1.3) * 1.1 : 0;
    const wantLook = up ? (L.warn > 0.8 || L.cooldown > 0 ? toEye : idle) : L.state === 'search' || L.state === 'investigate' || L.state === 'rounds' ? (L.heading ?? toEye) + sweep : toEye;
    L.look ??= idle;
    L.look += Math.atan2(Math.sin(wantLook - L.look), Math.cos(wantLook - L.look)) * Math.min(1, dt * (up ? 2.6 : 5));
    L.bodyYaw ??= idle;
    L.bodyYaw += Math.atan2(Math.sin(L.look - L.bodyYaw), Math.cos(L.look - L.bodyYaw)) * Math.min(1, dt * 1.2);
    const watch = L.look, bodyW = L.bodyYaw;
    L.handUp = damp(L.handUp || 0, (up && L.warn > 1.6) || L.cooldown > 1.2 || (L.state === 'noticed' && L.noticeT > 0.7) ? 1 : 0, 5, dt);
    // On its rounds: both hands to the rails, a foot to the first rung, its weight onto it, then the clipboard.
    const ph = L.state === 'rounds' && L.act > 0 ? (L.act < 1.5 ? 'rails' : L.act < 3 ? 'rung' : L.act < 4.2 ? 'weight' : 'write') : null;
    const dip = ph === 'weight' ? 0.1 : 0;
    L.flare = up && L.warn > 0 ? Math.min(1, L.warn * 3) : Math.max(0, (L.flare || 0) - dt);
    if (L.flare > 0) L.lamp.material.emission = 5 + L.flare * 6;
    // Torso only; legs below it. Too tall standing, and the arms too long either way.
    writeYaw(L.body.matrix, add(pos, [0, up ? 0.95 : 1.55, 0]), bodyW, 0.17, up ? 0.8 : 0.85, 0.13);
    writeYaw(L.head.matrix, head, watch, 0.17, 0.24, 0.17);
    // Unnaturally rigid: arms straight down, pale hands, one whistle cord. The posture reads before the face.
    const sideV = [Math.cos(bodyW), 0, -Math.sin(bodyW)];
    const fwdV = [Math.sin(bodyW), 0, Math.cos(bodyW)];
    const grabbing = L.state === 'grab';
    const handAt = (k) => {
      const down = add(pos, add(scale(sideV, (k ? 1 : -1) * 0.24), [0, up ? 0.25 : 0.55, 0]));
      if (grabbing) return add(pos, add(scale(sideV, (k ? 1 : -1) * 0.16), add(scale(fwdV, 0.55), [0, 1.3, 0])));
      if (ph && ph !== 'write') return add(pos, add(scale(sideV, (k ? 1 : -1) * 0.28), add(scale(fwdV, 0.62), [0, 0.92 - dip, 0])));
      if (ph === 'write') return add(pos, add(scale(sideV, k ? 0.02 : -0.14), add(scale(fwdV, k ? 0.3 : 0.34), [0, k ? 1.42 + Math.sin(time * 9) * 0.015 : 1.34, 0])));
      if (k !== 1 || L.handUp < 0.01) return down;
      const mouth = add(head, [Math.sin(watch) * 0.16, -0.14, Math.cos(watch) * 0.16]);
      return add(down, scale(sub(mouth, down), L.handUp));
    };
    L.hands.forEach((h, k) => writeYaw(h.matrix, handAt(k), watch, 0.06, 0.09, 0.06));
    const shY = up ? 1.33 : 1.95;
    writeYaw(L.shoulders.matrix, add(pos, [0, shY, 0]), bodyW, 0.48, 0.1, 0.2);
    L.arms.forEach((a, k) => {
      const sgn = k ? 1 : -1;
      const sh = add(pos, add(scale(sideV, sgn * 0.24), [0, shY - 0.03, 0]));
      const hand = handAt(k);
      writeSegment(a.matrix, sh, add(hand, [0, 0.08 * (1 - (k === 1 ? L.handUp : 0)), 0]), 0.045);
    });
    L.stride = (L.stride || 0) + dt * (L.moving ? 7 : 0);
    L.legs2.forEach((g, k) => {
      const sgn = k ? 1 : -1;
      const hip = add(pos, add(scale(sideV, sgn * 0.09), [0, up ? 0.58 : 1.15, 0]));
      // Seated on the tower, the legs hang off the front of the seat; standing, they are straight and long.
      const swing = L.moving ? Math.sin(L.stride + k * Math.PI) * 0.28 : (ph === 'rung' || ph === 'weight') && k === 0 ? 0.55 : 0;
      const foot = up ? add(add(hip, scale(fwdV, 0.42)), [0, -0.75, 0]) : add(pos, add(add(scale(sideV, sgn * 0.1), scale(fwdV, swing)), [0, 0.05, 0]));
      writeSegment(g.matrix, hip, foot, 0.07);
    });
    if (ph === 'write' || L.state === 'rounds' || L.state === 'noticed') writeYaw(L.clip.matrix, add(handAt(0), [0, 0.04, 0]), bodyW, 0.2, 0.28, 0.02); else hide(L.clip);
    writeYaw(L.cord.matrix, add(head, [Math.sin(watch) * 0.12, -0.42, Math.cos(watch) * 0.12]), watch, 0.012, 0.5, 0.012);
    writeYaw(L.glasses.matrix, add(head, [Math.sin(watch) * 0.13, 0.03, Math.cos(watch) * 0.13]), watch, 0.3, 0.06, 0.04);
    const sees = distance(b, player.pos) < 20 && lineOfSight(b, player.pos) && L.blind <= 0;
    L.calm += dt;
    if (L.calm > 30 && L.violations > 0 && L.state === 'watching') { L.violations -= 1; L.calm = 0; }
    // A violation is: being exposed while breaking the posted rule, after a warning. Getting out of the water,
    // stopping, or breaking line of sight during the warning ends it.
    const inBeam = !!L.spot && Math.hypot(player.pos[0] - L.spot[0], player.pos[2] - L.spot[2]) < 2.3;
    const breaking = sees && L.state === 'watching' && ((L.rule === 'swim' && water && L.lampOn) || (L.rule === 'run' && running) || (L.rule === 'inspect' && inBeam));
    L.warn = breaking ? (L.warn || 0) + dt : Math.max(0, (L.warn || 0) - dt * 2);
    if (breaking && L.warn > 0 && !L.warned) {
      L.warned = true;
      heard(L.base, () => sound.chair(soundDir(player.pos, forwardVec(), L.base).pan * 0.5));
      hud.caption('[the lamp on the tower brightens. The chair creaks. Its head is turning]');
    }
    if (breaking && L.warn > 1.6 && !L.handSaid) { L.handSaid = true; hud.caption('[its hand comes up to the whistle]'); }
    if (!breaking && L.warn <= 0) { L.warned = false; L.handSaid = false; }
    if (L.warn > 2.5) {
      L.warn = 0;
      violate(L.rule === 'swim' ? 'Swimming during the maintenance cycle.' : L.rule === 'inspect' ? 'Standing in the inspection lamp.' : 'Running on deck.');
    }
    if (L.state === 'watching' && L.ladders.length && L.violations === 0 && L.warn <= 0 && !L.stopped) {
      L.roundsT -= dt;
      if (L.roundsT <= 0) {
        L.state = 'rounds'; L.pos = [...b]; L.idx = 0; L.act = 0; L.next = null; L.roundsT = 70 + random() * 30;
        hud.caption('[the Lifeguard climbs down from its chair. It has a clipboard. It is checking the ladders]');
        hud.say(followers[0] ? followers[0].id.toUpperCase() : 'DEZ', 'It\'s doing rounds. It only looks where it\'s going. Stay behind it.', 'crew');
      }
    }
    huntStep(dt);
  }

  // ---------- The Lifeguard hunting on foot ----------
  // pursuit (it sees you) → search (where it last saw you, looking round) → it may come through the
  // service door ahead of you → it gives up and goes back. If it reaches you it grabs and drags you
  // toward the water under its tower: kick free (SPACE), burst it, or a crewmate pulls you loose.
  /** The next point on a shortest walkable path from `from` toward `to`, by cells. */
  function stepToward(from, to) {
    const s0 = cellOf(from[0], from[2]), t0 = cellOf(to[0], to[2]);
    if (s0[0] === t0[0] && s0[1] === t0[1]) return to;
    // A* on the cell grid (ai/path.js): 8-way, never squeezing past a wall corner; then the furthest cell along the
    // path it can walk to in a straight line, so it crosses a room on the diagonal instead of in steps.
    const open = (x, z) => !blocked(x, z) || (x === s0[0] && z === s0[1]);
    const path = findPath(open, W, H, s0, t0);
    if (!path) return to;
    const c = nextCorner(path, s0, (a, b) => straight(open, a, b));
    return c[0] === t0[0] && c[1] === t0[1] ? to : center(c[0], c[1]);
  }
  /** The whistle's pitch as heard by you: higher when it is coming at you (audio/doppler.js). */
  const lgDoppler = (L) => dopplerRatio(L.pos, L.moving ? L.vel || [0, 0, 0] : [0, 0, 0], player.pos, [0, 0, 0]);
  function walkLG(L, target, speed, dt) {
    L.pathT = (L.pathT || 0) - dt;
    if (L.pathT <= 0 || !L.next) { L.next = stepToward(L.pos, target); L.pathT = 0.3; }
    const to = [L.next[0] - L.pos[0], 0, L.next[2] - L.pos[2]];
    const dd = Math.hypot(to[0], to[2]);
    if (dd < 0.05) { L.pathT = 0; L.moving = false; return Math.hypot(target[0] - L.pos[0], target[2] - L.pos[2]); }
    const step = Math.min(dd, speed * dt);
    L.pos = add(L.pos, scale(normalize(to), step));
    L.vel = scale(normalize(to), dt > 0 ? step / dt : 0);
    L.heading = Math.atan2(to[0], to[2]);
    L.moving = true;
    return Math.hypot(target[0] - L.pos[0], target[2] - L.pos[2]);
  }
  // What the Lifeguard hears from the tower, how far each carries, and what you hear when it comes to look. It acts
  // on these only after it has already whistled at you once: the first warning is always a rule you broke in sight.
  const HEARD = {
    shot: { range: 26, caption: '[behind you, somewhere: the tower ladder, one rung at a time]' },
    splash: { range: 16, caption: '[the splash carries. Somewhere behind you, the tower creaks as something climbs down]' },
    run: { range: 10, caption: '[your footsteps slap on the wet tile. Then, behind you: rubber soles, unhurried]' },
    machine: { range: 22, caption: '[the machinery is loud. Over it: the tower ladder]' },
    door: { range: 22, caption: '[the door is loud in the tiled hall. Something comes to see who opened it]' },
    light: { range: 22, caption: '[your lamp moves across the far wall. The tower turns toward it]' },
  };
  /** Something it can hear (or a light it can see moving) but not you: it climbs down and comes to look. */
  let runHeard = 0;
  function noise(at, kind = 'shot') {
    const L = lifeguard, k = HEARD[kind] || HEARD.shot;
    if (!L || L.state !== 'watching' || L.violations < 1 || L.blind > 0 || L.stopped) return false;
    if (distance(at, L.base) > k.range) return false;
    // A sound it could see the source of is a rule matter, handled by the rules; a light is seen, not heard.
    if (kind !== 'light' && lineOfSight(L.base, at)) return false;
    L.state = 'investigate'; L.pos = [...L.base]; L.target = [...at]; L.searchT = 0; L.next = null; L.heard = kind;
    hud.caption(k.caption);
    heard(L.base, () => sound.chair(soundDir(player.pos, forwardVec(), L.base).pan * 0.5));
    return true;
  }
  function huntStep(dt) {
    const L = lifeguard;
    // A work lamp left burning where the tower can see it: it comes down to look at the light.
    if (L && L.state === 'watching' && lampPlaced && lampOn() && !L.lampSeen && lineOfSight(L.base, add(lampPlaced, [0, 0.4, 0]))) L.lampSeen = noise(lampPlaced, 'light');
    if (L && !lampPlaced) L.lampSeen = false;
    L.moving = false;
    if (L.state === 'watching') return;
    const eyeL = add(L.pos, [0, 1.9, 0]);
    const dd = Math.hypot(player.pos[0] - L.pos[0], player.pos[2] - L.pos[2]);
    const facingYou = Math.abs(Math.atan2(Math.sin(Math.atan2(player.pos[0] - L.pos[0], player.pos[2] - L.pos[2]) - L.look), Math.cos(Math.atan2(player.pos[0] - L.pos[0], player.pos[2] - L.pos[2]) - L.look))) < 1.2;
    const sight = 18 + (lampOn() && !lampPlaced ? 6 : 0) - (!lastLit ? 7 : 0);
    const seesYou = L.blind <= 0 && (dd < 2.5 || (dd < sight && facingYou && lineOfSight(eyeL, add(player.pos, [0, 1.2, 0]))));
    const spd = 2.4 + sector.index * 0.1;
    if (L.state === 'rounds') {
      if (seesYou && dd < 9) {
        L.state = 'noticed'; L.noticeT = 0;
        heard(L.pos, () => sound.chair(soundDir(player.pos, forwardVec(), L.pos).pan * 0.5));
        hud.caption('[it stops. Its head comes round. Get out of its sight]');
        return;
      }
      const lad = L.ladders[L.idx];
      if (!lad) { L.state = 'returning'; L.fromRounds = true; L.next = null; return; }
      const left = L.act > 0 ? 0 : walkLG(L, lad.stand, 1.25, dt);
      if (left < 0.45) {
        L.moving = false; L.heading = lad.yaw;
        const before = L.act;
        L.act += dt;
        // At the ladder that was taken out, it does all of it anyway: hands closing on nothing, a foot on no rung.
        if (lad.missing && before < 3.1 && L.act >= 3.1 && dd < 20 && lineOfSight(eyeL, add(player.pos, [0, 1.4, 0]))) {
          hud.caption('[there is no ladder there. It grips the rails anyway, tests a rung, puts its weight on it. Then it writes that down]');
          director.omen(0.5, 16); hud.hush(12);
          events.ledger?.('behaviours', `${sector.name}: the Lifeguard inspected a ladder that was removed, and passed it`);
        }
        if (L.act > 6) { L.act = 0; L.idx += 1; L.next = null; }
      }
    } else if (L.state === 'noticed') {
      L.noticeT += dt;
      if (L.noticeT > 1.9) {
        if (seesYou) { L.state = 'pursuit'; L.lostSight = 0; L.next = null; L.act = 0; L.violations = Math.max(1, L.violations); heard(L.pos, () => sound.doppler(lgDoppler(L), () => sound.whistle(soundDir(player.pos, forwardVec(), L.pos).pan))); hud.say('MARS', 'It saw you. Move!', 'crew'); }
        else { L.state = 'rounds'; hud.caption('[it looks at where you were. It writes something. It goes on]'); }
      }
    } else if (L.state === 'pursuit') {
      if (seesYou) { L.lastSeen = [...player.pos]; L.lostSight = 0; } else L.lostSight += dt;
      walkLG(L, player.pos, spd, dt);
      if (dd < 1.1 && !state.downed) {
        L.state = 'grab'; L.grabT = 0; L.kicks = 0; L.next = null; jolt(0.9);
        sound.whistle(0); sound.hurt(); rumble('grab');
        hud.caption('[its hand closes on your vest strap]');
        hud.say('THE LIFEGUARD', '— three short whistles —', 'attendant', true);
      } else if (L.blind > 0) { L.state = 'returning'; L.next = null; }
      else if (L.lostSight > 1.5) {
        L.state = 'search'; L.target = L.lastSeen || [...player.pos]; L.searchT = 0; L.next = null;
        hud.toast('IT LOST SIGHT OF YOU · it is coming to where you were');
      }
    } else if (L.state === 'investigate' || L.state === 'search') {
      if (seesYou && L.blind <= 0) {
        L.state = 'pursuit'; L.lostSight = 0; L.next = null;
        heard(L.pos, () => sound.doppler(lgDoppler(L), () => sound.whistle(soundDir(player.pos, forwardVec(), L.pos).pan)));
        hud.caption('[a whistle — it has seen you]');
        return;
      }
      const left = walkLG(L, L.target, spd * 0.7, dt);
      if (left < 0.6) {
        L.searchT += dt;
        L.moving = false;
        // Standing where you were, turning its head. Then, sometimes, it goes round to meet you.
        if (L.searchT > 5) {
          const dAhead = doorDist();
          if (door && !L.doorUsed && door.angle < 0.3 && dAhead > 5 && dAhead < 16 && distance(L.pos, player.pos) > 7) {
            L.doorUsed = true;
            L.pos = [door.hinge[0] + door.t[0] * 0.45 + door.n[0] * 0.7, 0, door.hinge[2] + door.t[2] * 0.45 + door.n[2] * 0.7];
            door.angle = 1.5; door.printsOn = true;
            sound.door(); heard(L.pos, () => sound.chains(soundDir(player.pos, forwardVec(), L.pos).pan));
            hud.caption('[the service door slams open. It came round the other way]');
            events.ledger?.('changes', `${sector.name}: the Lifeguard came through the service door to cut us off`);
            L.state = 'search'; L.target = [...player.pos]; L.searchT = 0; L.next = null;
          } else {
            L.state = 'returning'; L.next = null;
            hud.toast('IT LOST YOU');
            hud.caption('[footsteps, going away. The tower ladder]');
          }
        }
      }
    } else if (L.state === 'grab') {
      L.grabT += dt;
      // It drags you toward the water under its tower, without hurry.
      const pull = stepToward(player.pos, L.base);
      const to = [pull[0] - player.pos[0], 0, pull[2] - player.pos[2]];
      const m = Math.hypot(to[0], to[2]);
      if (m > 0.05) player.pos = add(player.pos, scale(to, Math.min(1, (1.1 * dt) / m)));
      const back = normalize([player.pos[0] - L.pos[0], 0, player.pos[2] - L.pos[2]]);
      L.pos = [player.pos[0] - back[0] * 0.7, L.pos[1], player.pos[2] - back[2] * 0.7];
      L.look = Math.atan2(back[0], back[2]);
      events.damage(dt * 7, 'The Lifeguard dragged you to the water.', true);
      state.drift = Math.min(100, state.drift + dt * 5);
      if (wasPressed(' ')) { L.kicks += 1; sound.splash(); }
      const helper = followers.find((f) => f.pos && Math.hypot(f.pos[0] - player.pos[0], f.pos[2] - player.pos[2]) < 9 && !(f.id === 'june' && (juneEvent.state === 'sitting' || juneEvent.state === 'left')));
      const freedBy = L.kicks >= 6 ? 'you' : helper && L.grabT > 1.8 ? helper.id : L.blind > 0 ? 'burst' : null;
      if (freedBy) {
        L.state = 'stunned'; L.stunT = 4; L.next = null;
        player.pos = add(player.pos, scale(back, 1.2));
        collide(player.pos);
    pushOutOfColumns(player.pos, columns, RADIUS);
        if (freedBy === 'you') hud.caption('[you twist out of the strap]');
        else if (freedBy !== 'burst') hud.say(freedBy.toUpperCase(), pick(['Got you — pull! PULL!', 'Let go of them. Let GO.', 'I have your vest. Kick!']), 'crew', true);
        sound.shove();
      } else if (L.grabT > 2.5 && Math.hypot(player.pos[0] - L.base[0], player.pos[2] - L.base[2]) < 1.4) {
        events.damage(30, 'The Lifeguard held you under at its tower.', false, lifeguard.pos ? bearing(player.yaw, player.pos, lifeguard.pos) : null);
        state.drift = Math.min(100, state.drift + 20);
        L.state = 'returning'; L.next = null; L.violations = 1;
      }
    } else if (L.state === 'stunned') {
      L.stunT -= dt;
      if (L.stunT <= 0) { L.state = 'returning'; L.next = null; }
    } else if (L.state === 'returning') {
      const left = walkLG(L, L.base, 3, dt);
      if (left < 0.25) { L.state = 'watching'; if (!L.fromRounds) L.violations = 1; L.fromRounds = false; L.doorUsed = false; L.pos = null; }
    }
  }

  function updateOccupant(dt, eye, ask) {
    const o = occupant;
    if (o.state !== 'shown' && o.state !== 'closed') { hide(o.torso); hide(o.head); hide(o.knees); return; }
    const lk = o.locker;
    const d = Math.hypot(lk.pos[0] - eye[0], lk.pos[2] - eye[2]);
    o.t += dt;
    if (o.state === 'closed') {
      // Closed, it stays closed while you are near. Come back later and the locker stands open and empty.
      hide(o.torso); hide(o.head); hide(o.knees);
      o.away = d > 10 ? o.away + dt : 0;
      if (o.away > 40) { o.state = 'gone'; o.gone = true; }
      return;
    }
    const inhale = 1 + Math.max(0, Math.sin(o.t * 0.8)) * 0.07;
    writeYaw(o.torso.matrix, add(lk.pos, [0, -0.15, 0]), 0, 0.24 * inhale, 0.34 * inhale, 0.2 * inhale);
    writeYaw(o.knees.matrix, add(lk.pos, [0, 0.22, 0]), 0, 0.22, 0.14, 0.14);
    writeYaw(o.head.matrix, add(lk.pos, [0, 0.42, 0]), 0, 0.13, 0.15, 0.13);
    if (d < 2.4 && o.t > 1.2) {
      ask(2, 'E · Close the locker');
      if (wasPressed('e')) { o.state = 'closed'; o.away = 0; lk.part.material.emission = 0.02; sound.lever(); hud.caption('[you close it. The breathing goes on behind the door, the same pace]'); }
    }
  }

  let floatAsk = '';
  let stillHere = 0, lastStill = null;
  function nearestFeature(p) {
    const opts = [['the pool edge', find('~')], ['the beach', find('x')], ['the generator', find('P')], ['the dock', find('D')], ['the locker', find('h')]];
    let best = 'the pool edge', bd = 1e9;
    for (const [name, cells] of opts) for (const [x, z] of cells) { const c = center(x, z); const dd = Math.hypot(c[0] - p[0], c[2] - p[2]); if (dd < bd) { bd = dd; best = name; } }
    return best;
  }
  function updateFloaters(dt, eye) {
    floatAsk = '';
    for (const f of floaters) {
      if (f.state === 'gone') { hideCrewFigure(f.fig); hide(f.eyes); continue; }
      const p = [f.pos[0], surface(...f.cell) + 0.08 + Math.sin(time + f.cell[0]) * 0.02, f.pos[2]];
      poseProne(f.fig, { at: add(p, [0, -0.04, -0.3]), dir: [0, 0, -1], drift: time + f.cell[0] });
      if (f.state === 'revealed' || f.state === 'holding') {
        writeYaw(f.eyes.matrix, add(p, [0, 0.08, -0.74]), 0, 0.12, 0.02, 0.04); // at the face, turned up out of the water
        f.eyes.material.emission = 3;
      } else hide(f.eyes);
      const d = Math.hypot(p[0] - eye[0], p[2] - eye[2]);
      if (f.state === 'floating' && d < 2 && f.survivor) {
        // Lucid, and calm about it. Pull them out slowly: hold E. Let go and they ask again.
        if (!f.spoke) { f.spoke = true; hud.say('???', 'It doesn\'t hurt. Please don\'t pull that quickly.', 'marco', true); }
        floatAsk = 'HOLD E · pull them out slowly';
        f.pull = isDown('e') ? (f.pull || 0) + dt : Math.max(0, (f.pull || 0) - dt * 0.5);
        if (f.pull > 0 && !f.pullSaid && f.pull > 1.2) { f.pullSaid = true; hud.say('???', 'Slower. Thank you. My feet were part of the floor for a while.', 'marco', true); }
      }
      if (f.state === 'floating' && d < 2 && (!f.survivor || f.pull >= 2.6)) {
        if (f.survivor) {
          f.state = 'gone';
          state.towelAsk = state.towelAsk || 'the one from the water';
          const item = random() < 0.5 ? 'cell' : 'filter';
          if (item === 'cell') state.cells = Math.min(3, state.cells + 1);
          else state.filters = Math.min(3, state.filters + 1);
          sound.pickup();
          state.rescued += 1;
          hud.say('???', 'You came back. You came back for me. Is it far? I\'d like a towel.', 'marco');
          hud.toast(`A SURVIVOR · ${state.rescued} RESCUED · +1 ${item === 'cell' ? 'CHARGE CELL' : 'FILTER'} · they swim for the dock`);
        } else if (!(attendantAI.doseT > 0) && budget.request(f, 'grab')) {
          f.state = 'holding';
          f.holdT = 2.5;
          sound.gurgle();
          hud.caption('[it rolls over]');
        } else {
          // Something else already has you: it only turns over and looks.
          f.state = 'revealed';
          hud.caption('[it rolls over, and looks at you, and waits]');
        }
      }
      if (f.state === 'holding') {
        f.holdT -= dt;
        events.damage(dt * 6, 'A Floater held you under.', true);
        state.drift = Math.min(100, state.drift + dt * 6);
        if (f.holdT <= 0) f.state = 'revealed';
      }
    }
  }

  // Borrowed behaviour: a gesture each crewmate makes on the raft or at work, performed accurately by something
  // that has no reason to make it. One inconsistency per figure. arms are [forward, up, outward] from the shoulder.
  const HABITS = {
    TUBS: { cap: 'braces a hand on the edge of a raft that is not there, the way Tubs does before he stands', arms: (t) => ({ R: [0.34, -0.92 + Math.sin(Math.min(1, t) * Math.PI / 2) * 0.05, 0.1], L: [0.05, -0.56, 0.05] }), drop: 0.25 },
    JUNE: { cap: 'lifts a wrist and reads a band that is not on it, the way June does before she answers', arms: (t) => ({ L: [0.28, -0.22 - Math.sin(t * 1.5) * 0.02, -0.12], R: [0.06, -0.56, 0.05] }), drop: 0 },
    DEZ: { cap: 'wipes a tool it is not holding, twice, the way Dez does before he puts one away', arms: (t) => ({ R: [0.3 + Math.sin(t * 5) * 0.06, -0.38, -0.14], L: [0.3, -0.4, -0.12] }), drop: 0 },
    MARS: { cap: 'turns to count the last person in a group that is not behind it, the way Mars does before moving on', arms: () => null, turn: 2.4, drop: 0 },
  };
  let marcoAct = null;
  function updateMarcoAct(dt) {
    const a = marcoAct;
    if (!a) return;
    a.t += dt;
    const h = HABITS[a.who];
    const toYou = Math.atan2(player.pos[0] - a.at[0], player.pos[2] - a.at[2]);
    // The same small corrections and the same pause, every time: it loops on a two-second clock exactly.
    const loop = a.t % 2;
    poseStanding(omenFigure, { feet: a.at, yaw: toYou + (h.turn ? Math.min(1, loop) * h.turn : 0), walk: 0, pace: 0, drop: h.drop, arms: h.arms(loop) });
    const d = Math.hypot(a.at[0] - player.pos[0], a.at[2] - player.pos[2]);
    if (!a.said && a.t > 1.2 && lineOfSight(add(player.pos, [0, 1.5, 0]), add(a.at, [0, 1.5, 0]))) {
      a.said = true;
      const name = a.who[0] + a.who.slice(1).toLowerCase();
      const here = followers.some((f) => f.id === a.who.toLowerCase());
      hud.caption(`[someone by the far wall ${h.cap}. ${here ? `${name} is standing next to you` : `${name} is on the radio, somewhere else`}]`);
      director.omen(0.4, 14);
      hud.hush(10);
    }
    // Recognition, inconsistency, confrontation: walk up to it and it is gone. It was never authenticated.
    if (d < 5 || a.t > 14) {
      hideCrewFigure(omenFigure);
      if (d < 5) { hud.caption('[it stops in the middle of the gesture, and is not there]'); events.ledger?.('behaviours', `${sector.name}: something used ${a.who[0] + a.who.slice(1).toLowerCase()}'s habit where it made no sense`); }
      marcoAct = null;
    }
  }

  function updateMarco(dt, eye) {
    updateMarcoAct(dt);
    // Marco senses separation: with no crewmate within ten metres of you, the voices come nearly twice as often,
    // exactly when you cannot check them against the real crew.
    const apart = !followers.length || Math.min(...followers.map((f) => (f.pos ? Math.hypot(f.pos[0] - player.pos[0], f.pos[2] - player.pos[2]) : 99))) > 10;
    marcoApart = apart;
    for (const m of marcos) {
      m.timer -= dt * (apart ? 1.8 : 1);
      m.shown = Math.max(0, m.shown - dt);
      if (m.timer <= 0) {
        m.timer = 12 + random() * 8;
        const info = soundDir(eye, forwardVec(), m.pos);
        // Unverified speech reads the same whoever said it. Ping (B) for a radio check.
        const who = pick(['JUNE', 'DEZ', 'TUBS', 'MARS'].filter((n) => n !== state.name.toUpperCase()));
        hud.say(`VOICE · ${info.label.toUpperCase()}`, pick([`${who[0] + who.slice(1).toLowerCase()} here — there's another cell through the showers.`, 'Marco…', `It's ${who[0] + who.slice(1).toLowerCase()}. Over here. I found the way out.`]), 'voice');
        callerAt = time;
        callerWho = who;
        state.drift = Math.min(100, state.drift + 3);
        // Sometimes the voice has a body, and the body has one of your crew's habits, used in the wrong place.
        if (!marcoAct && !fomen?.figAt && who !== 'MARCO' && HABITS[who] && random() < 0.6) {
          const [mx, mz] = cellOf(m.pos[0], m.pos[2]);
          marcoAct = { t: 0, who, at: [m.pos[0], floorTop(mx, mz), m.pos[2]], said: false };
        }
      }
      // Following the voice brings you to its source.
      if (Math.hypot(m.pos[0] - player.pos[0], m.pos[2] - player.pos[2]) < 3.5 && !m.shown && !m.moving) {
        m.shown = 8;
        const [mx, mz] = cellOf(m.pos[0], m.pos[2]);
        const wd = DIRS.find(([dx, dz]) => isWall(mx + dx, mz + dz)) || [0, -1];
        m.throatPos = [m.pos[0] + wd[0] * (CELL / 2 - 0.2), 0.4, m.pos[2] + wd[1] * (CELL / 2 - 0.2)];
        hud.say('JUNE', 'It\'s a throat. It\'s just a throat in the wall.', 'crew');
        state.drift = Math.min(100, state.drift + 25);
        for (let k = 0; k < 3; k++) spawnBloom(add(m.pos, [(random() - 0.5) * 3, 1, (random() - 0.5) * 3]));
        // It is not one creature: the voice moves somewhere else.
        const open = [];
        for (let z = 0; z < H; z++) for (let x = 0; x < W; x++) if (!blocked(x, z) && distance(center(x, z), player.pos) > 16) open.push(center(x, z));
        m.moving = true;
        m.next = open.length ? open[Math.floor(random() * open.length)] : m.pos;
      }
      if (m.moving && m.shown <= 0) { m.pos = m.next; m.moving = false; }
      if (m.shown > 0) writeYaw(m.throat.matrix, m.throatPos, time, 0.5 + Math.sin(time * 6) * 0.06, 0.35, 0.5);
      else hide(m.throat);
    }
  }

  function updateSky() {
    if (!rules.openSky) return;
    towers.forEach((t, i) => {
      const a = (i / towers.length) * Math.PI * 2;
      writeYaw(t.matrix, [(W * CELL) / 2 + Math.cos(a) * 240, 60, (H * CELL) / 2 + Math.sin(a) * 240], a, 28, 160 + hash(i, 9) * 80, 28);
    });
    const cycle = time % 40;
    if (cycle < 1 / 30) hud.caption('[the clouds jump back]');
    clouds.forEach((c, i) => writeYaw(c.part.matrix, [c.base[0] + cycle * 3, c.base[1], c.base[2]], 0, 30 + hash(i, 4) * 30, 4 + hash(i, 5) * 4, 14 + hash(i, 6) * 14));
  }

  // Resuming: restore what was already taken, opened or solved.
  if (opts.restore) {
    const r = opts.restore;
    for (const i of r.scrap || []) if (scrap[i]) scrap[i].taken = true;
    for (const i of r.lockers || []) if (lockers[i]) lockers[i].opened = true;
    for (const i of r.finds || []) if (finds[i]) finds[i].taken = true;
    for (const i of r.survey || []) survey.seen[i] = 1;
    survey.done = !!r.surveyDone;
    if (circuit && r.circuitCache) circuit.cacheTaken = true;
    if (circuit && r.blackout) { circuit.tripped = true; setBlackout(true); }
    if (r.container && container) container.taken = true;
    if (r.cache && deathCache) { deathCache.taken = true; hide(deathCache.part); }
    if (r.june && r.june !== 'waiting') juneEvent.state = r.june === 'sitting' ? 'waiting' : r.june;
    for (let i = 0; i < (r.valves || 0); i++) { const v = pumpValves.find((x) => x.id === valveOrder[i]); if (v) v.open = true; }
    valveStep = r.valves || 0;
  }
  if (import.meta.env.DEV) window.__explore = { get prompts() { return lastPrompts.map((p) => p[1]); }, corridor, closeCorridor, openCorridor, corridorCell, get closedCell() { return closedCell; }, closedWall, openCell, vents, ventHeard, heard, scanTick: (dt, eye, dir) => scanTick(dt, eye, dir), get acousticZone() { return acousticZone; }, zoneHere: (x, z) => zoneAt(x, z, { open: acousticOpen, water: isWater, openSky: !!rules.openSky }), get submerged() { return submerged; }, get lockCell() { return lockCell; }, openDoorNear, keypads, gates, openKeypad: () => { keypadOpen = true; }, get keypadOpen() { return keypadOpen; }, blockedAt: (x, z) => blocked(x, z), refl, selfFig, reflectionSpot, parts, camRig, takenCells, habits, falseDoor, showFalseDoor, wallParts, get time() { return time; }, signSeen, moved, placeMoved, wrongVoice, movedSign, trail, watcher, perchWatcher, watcherFig, startDriftSteps, get driftSteps() { return driftSteps; }, attendant: attendantAI, issueDirective, expected, slide, rideSlide, smilers, partygoers, spawnSmiler, spawnPartygoer, set darkForce(v) { darkForce = v; }, get darkT() { return darkT; }, darkAt, headHere, headLift, surface, service, signedAt, wrongWater, updateWrongWater, pipeRuns, learning, guestsHere, get fomen() { return fomen; }, startFomen: (k) => startFomen(k), burstDamage, burstWindup, rows, thread, threadParts, ripGrid, ripPart, get ripCell() { return ripCell; }, routeTo, get W() { return W; }, get H() { return H; }, isWall, cellOf, center, wetMarks: wet, wetParts, waterField: field, ringParts, caustics, waterLevel, stir, jolt, effects, get blown() { return blown; }, flashes, frameEnv: () => lastEnv, marcos, get marcoApart() { return marcoApart; }, mirror: () => mirrorSurface && detachMirror && { height: mirrorSurface.height, parts: mirrorSurface.partIndices.length, key: mirrorKey }, models: () => parts.filter((p) => p.model).map((p) => ({ model: p.model, name: p.name, at: [p.matrix[12], p.matrix[13], p.matrix[14]] })), flashes, budget, wave: (n, f) => wave(n, f), lineOfSight, get remembered() { return remembered; }, get chain() { return lastChain; }, get eyeExposure() { return eyeExposure; }, renderer, get driftSigns() { return driftSigns; }, get wedges() { return lastWedges; }, survey, get surveyCoverage() { return surveyCoverage(survey, surveyOpen); }, surveyOpen, omen: (k) => startFomen(k), circuit, setEmergency, setBlackout, get blackout() { return blackout; }, signParts, get resetT() { return resetT; }, get emergency() { return emergency; }, blocked, isWall, finds, found, get lampPlaced() { return lampPlaced; }, lights: () => gatherLights(add(player.pos, [0, 1.6, 0])), get hesitation() { return hesitation; }, get lastOmen() { return lastFomen; }, get marcoAct() { return marcoAct; }, set marcoAct(v) { marcoAct = v; }, marcos, columns, wavePool, get basin() { return basin; }, isWater, floorTop, get operating() { return operating; }, set operating(v) { operating = v; }, panelFront, holdT, shoot, spawnBloom, occupant, lockers, noise, violate, get omenState() { return fomen; }, door, blooms, lamps, director, followers, get dockKind() { return dockKind; }, get valves() { return { order: valveOrder, step: valveStep, list: pumpValves }; }, june: juneEvent, thread, get clock() { return clock; }, stagnant, player, center, undertow, lifeguard, cellPos, panelPos, raftPos, code, find, floaters, restorePower, entrySteps, stepTop, causticStats, poolCorners: () => poolCorners, cornerR: CORNER_R, inWaterAt };

  /** ?show=: put the dock into a fixed, readable state for screenshots and visual review. */
  function showcase(name) {
    blooms.forEach((b) => { b.active = false; });
    state.health = 100; state.drift = 0;
    if (name === 'blackout' && circuit) setBlackout(true);
    if (name === 'emergency' && circuit) setEmergency(true);
    if (name === 'signs') state.drift = 80;
    if (name === 'lamp') { state.lamp = { ...(state.lamp || {}), mode: 1, charge: 100 }; if (circuit) setBlackout(true); }
    if (name === 'survey') { for (const [x, z] of surveyOpen.slice(0, 30)) surveyVisit(survey, x, z, isWall); surveyShown = true; surveyCell = ''; }
    return true;
  }

  return {
    update,
    showcase,
    resize: () => renderer.resize(),
    /** Render scale relative to the quality tier's own pixel ratio (automatic resolution). */
    setScale: (k) => { renderer.pixelRatio = quality.renderer.pixelRatio * k; renderer.resize(); },
    dispose: () => { sound.release(); if (submerged) sound.setMuffle(false); renderer.dispose(); }, // leaving the dock mid-silence brings the machinery back
    /** Where the player is right now, for an immediate resume save. */
    snapshot: () => ({ mode: 'explore', pos: [...player.pos], yaw: player.yaw, hasCell, taken: takenState() }),
  };
}
