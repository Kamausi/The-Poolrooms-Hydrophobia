// The park as a park. Every attraction belongs to a zone and a ride family, the way a real waterpark is laid out (a
// field guide to waterpark rides: body slides, raft and tube slides, rivers, pools, explore-and-play; and zones for
// thrill, family, kids and leisure). The facility still labels itself this way, with its posted hourly capacity, while
// nobody comes; the reservation board at each dock carries the label.
//
// And the slides, after Backrooms community lore about the Poolrooms, where slides built into the walls lead
// somewhere other than down and their colour says where. From the second attraction one dock wall holds a slide
// mouth with no destination posted. The lore's colours, as this game has them:
//   blue          safe: back into the ordinary water, the channel the raft is on (lore: the Poolrooms or the Blue Channel)
//   yellow        a reset: back to the mooring where you came in (lore: back to the start, Level 0)
//   red, pink     a party-room trap: balloons, streamers, and Partygoers waiting (lore: Level Fun)
//   black         pitch dark water with a Smiler in it (lore: Smilers)
//   black-white   a dead end: the tube is capped, and you climb back out hurt (lore: dead ends, or death)
//   unpainted     an impossible loop: no supports, and it lets you out of the same mouth (lore: looping tubes)
// The lore's entities at the bottom are in ai/lore.js. No lore text is used. Pure and unit-tested.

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

/** The slide colours, in the order the attractions meet them. */
export const SLIDE_COLOURS = ['blue', 'yellow', 'red', 'black', 'blackwhite', 'loop', 'pink'];
/** The first attraction (by index) with a slide. The first teaches the park; the second hides something in it. */
/** The paint of each colour, shared by the dock slide mouths and the slide tubes that cross the big rooms on the raft. */
export const SLIDE_TINT = { blue: '#3f8fb3', yellow: '#d6b13c', red: '#b8483f', pink: '#d98aa8', black: '#0b0d0e', blackwhite: '#101214', loop: '#e6e3d8' };
export const SLIDES_FROM = 1;
/** What each colour does, by the lore: where it lets you out. */
export const SLIDE_KIND = { blue: 'safe', yellow: 'reset', red: 'party', pink: 'party', black: 'dark', blackwhite: 'deadend', loop: 'loop' };
/** How the slide is named in a prompt or a reading. */
export const SLIDE_NAME = { blue: 'blue', yellow: 'yellow', red: 'red', pink: 'pink', black: 'pitch-black', blackwhite: 'black-and-white', loop: 'unpainted' };
/** What the crew learn about each colour, the first time someone rides it with them. */
export const SLIDE_RULE = {
  blue: 'the blue slides are safe: they set you down in the channel water by the raft',
  yellow: 'the yellow slides send you back to the start: out at the mooring where you came in',
  red: 'the red slides end in a party room, and the Partygoers are waiting',
  pink: 'the pink slides end in a party room too',
  black: 'the pitch-black slides end in dark water with a Smiler in it',
  blackwhite: 'the black-and-white slides are dead ends: capped at the bottom',
  loop: 'the unpainted slides go round and let you out where you went in',
};
/** Damage taken climbing back out of a capped (dead-end) slide: it hurts, it never kills (the lore says worse). */
export const DEAD_END_HURT = 25;

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const cell = (map, x, z) => map[z]?.[x];
const isWall = (map, x, z) => { const c = cell(map, x, z); return !c || c === '#'; };

/**
 * This dock's slide: { colour, kind, mouth: [x, z], wall: [dx, dz], to: [x, z] }, or null (the first attraction, or no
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
  const kind = SLIDE_KIND[colour];
  const to = kind === 'safe' ? near(water) || near(floor)
    : kind === 'reset' ? D
      : kind === 'loop' || kind === 'deadend' ? mouth
        : kind === 'party' ? far(floor)
          : far(water) || far(floor);
  return to ? { colour, kind, mouth, wall: [dx, dz], to } : null;
}
