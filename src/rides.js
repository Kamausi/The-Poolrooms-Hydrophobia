// The park as a park. Every attraction belongs to a zone and a ride family, the way a real waterpark is laid out (a
// field guide to waterpark rides: body slides, raft and tube slides, rivers, pools, explore-and-play; and zones for
// thrill, family, kids and leisure). The facility still labels itself this way, with its posted hourly capacity, while
// nobody comes; the reservation board at each dock carries the label.
//
// And the slides. From the second attraction one dock wall holds the mouth of a slide, built into the tile, with no
// sign saying where it goes. Its colour does: the crew learn the rule by riding.
//   blue   sets you down in the water by the raft
//   yellow lets you out of the same slide you went into
//   red    drops you at the far end of the dock, where something is waiting
//   black  drops you into the farthest water, in the dark, and Drift rises
// The colour rule is this game's own; the idea of colour-coded slides that go somewhere other than down comes from
// Backrooms community writing about the Poolrooms, as an idea only (no text, no entities). Pure and unit-tested.

/** The ride families of the field guide (what you ride on, and what it is). Capacity is riders per hour, as posted. */
export const RIDES = {
  lagoon: { family: 'pool', label: 'LAGOON', capacity: 'VARIES' },
  lazy: { family: 'river', label: 'LAZY RIVER', capacity: '~1,000/HR' },
  wave: { family: 'pool', label: 'WAVE POOL', capacity: '~100–3,000/HR' },
  fortress: { family: 'play', label: 'PLAY FORTRESS', capacity: '~60–500/HR' },
  enclosed: { family: 'raft', label: 'ENCLOSED RAFT SLIDE', capacity: '~180–1,000/LANE' },
  plant: { family: 'service', label: 'PLANT ROOM', capacity: 'STAFF ONLY' },
  springs: { family: 'pool', label: 'HOT SPRINGS', capacity: 'VARIES' },
};

/** The park's zones: who each part of it is for. */
export const ZONES = { leisure: 'LEISURE', family: 'FAMILY', kids: 'KIDS', thrill: 'THRILL', service: 'BACK OF HOUSE' };

const BY_ID = {
  'welcome-pools': ['leisure', 'lagoon'], 'lazy-river': ['leisure', 'lazy'], 'wave-hall': ['leisure', 'wave'],
  'splash-zone': ['kids', 'fortress'], 'blacklight-pavilion': ['thrill', 'enclosed'], 'filtration-works': ['service', 'plant'],
  'hotel-baths': ['leisure', 'springs'], 'rooftop-lagoon': ['leisure', 'lagoon'], 'closed-wave-pool': ['leisure', 'wave'],
};

/** An attraction's zone and ride, as the facility posts them. Unknown attractions (endless mode) are leisure pools. */
export function zoneOf(id) {
  const [zone, ride] = BY_ID[id] || ['leisure', 'lagoon'];
  const r = RIDES[ride];
  return { zone, ride, line: `ZONE · ${ZONES[zone]} · ${r.label} · ${r.capacity}` };
}

// ---------- The slides ----------

export const SLIDE_COLOURS = ['blue', 'yellow', 'red', 'black'];
/** The first attraction (by index) with a slide. The first teaches the park; the second hides something in it. */
export const SLIDES_FROM = 1;
/** What the crew learn about each colour, the first time someone rides it with them. */
export const SLIDE_RULE = {
  blue: 'the blue slides set you down in the water by the raft',
  yellow: 'the yellow slides let you out of the slide you went into',
  red: 'the red slides drop you at the far end, and something is waiting there',
  black: 'the black slides drop you into dark water, and you come out further gone',
};

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const cell = (map, x, z) => map[z]?.[x];
const isWall = (map, x, z) => { const c = cell(map, x, z); return !c || c === '#'; };

/**
 * This dock's slide: { colour, mouth: [x, z], wall: [dx, dz], to: [x, z] }, or null (the first attraction, or no
 * suitable wall). The mouth is a floor cell against a wall, at least four cells from the dock (the middle one by
 * distance, so it is neither at the mooring nor hidden at the end); `to` is where it lets you out.
 */
export function planSlide(map, sectorIndex) {
  if (sectorIndex < SLIDES_FROM) return null;
  const colour = SLIDE_COLOURS[(sectorIndex - SLIDES_FROM) % SLIDE_COLOURS.length];
  let D = null;
  const floor = [], water = [];
  map.forEach((row, z) => [...row].forEach((c, x) => { if (c === 'D') D = [x, z]; if (c === '.') floor.push([x, z]); if (c === '~') water.push([x, z]); }));
  if (!D) return null;
  const dist = (c) => Math.abs(c[0] - D[0]) + Math.abs(c[1] - D[1]);
  const walled = floor.filter((c) => dist(c) >= 4 && DIRS.some(([dx, dz]) => isWall(map, c[0] + dx, c[1] + dz))).sort((a, b) => dist(a) - dist(b) || a[1] - b[1] || a[0] - b[0]);
  if (!walled.length) return null;
  const mouth = walled[Math.floor(walled.length / 2)];
  const [dx, dz] = DIRS.find(([ddx, ddz]) => isWall(map, mouth[0] + ddx, mouth[1] + ddz));
  const far = (list) => list.filter((c) => c[0] !== mouth[0] || c[1] !== mouth[1]).sort((a, b) => dist(b) - dist(a) || a[1] - b[1] || a[0] - b[0])[0];
  const near = (list) => list.filter((c) => dist(c) >= 1).sort((a, b) => dist(a) - dist(b) || a[1] - b[1] || a[0] - b[0])[0];
  const to = colour === 'blue' ? near(water) || near(floor)
    : colour === 'yellow' ? mouth
      : colour === 'red' ? far(floor)
        : far(water) || far(floor);
  return to ? { colour, mouth, wall: [dx, dz], to } : null;
}
