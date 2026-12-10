// The Poolrooms grammar: grid, circle, arch. Round tiled columns rising straight out of floor and water, arches
// over the mouths of corridors, and, rarely, a painted children's room. Structurally simple at first glance,
// wrong on inspection. Pure placement logic here; explore.js builds the parts.

/**
 * Columns stand on grid corners where all four surrounding cells are open, away from anything the player has to
 * reach. Deterministic per map (hash), so the same room keeps the same columns.
 * @param {{ W: number, H: number, at: (x: number, z: number) => string, hash: (a: number, b: number) => number, cell: number, avoid: number[][], density?: number }} o
 * @returns {{ x: number, z: number, r: number }[]}
 */
export function planColumns({ W, H, at, hash, cell, avoid, density = 0.32 }) {
  const OPEN = new Set(['.', '~', 'u', 'k']);
  const out = [];
  for (let z = 1; z < H; z++) {
    for (let x = 1; x < W; x++) {
      const four = [at(x - 1, z - 1), at(x, z - 1), at(x - 1, z), at(x, z)];
      if (!four.every((c) => OPEN.has(c))) continue;
      if (hash(x * 1.7 + 0.31, z * 2.3 + 0.77) > density) continue;
      const p = [x * cell, 0, z * cell];
      if (avoid.some((a) => Math.hypot(a[0] - p[0], a[2] - p[2]) < 3)) continue;
      // Never two side by side: the grid should read as a colonnade, not a wall.
      if (out.some((c) => Math.abs(c.x - p[0]) + Math.abs(c.z - p[2]) <= cell)) continue;
      out.push({ x: p[0], z: p[2], r: 0.55 + hash(x, z) * 0.25 });
    }
  }
  return out;
}

/** Push a point out of any column it overlaps (the player, a follower, a creature). Mutates and returns pos. */
export function pushOutOfColumns(pos, columns, radius) {
  for (const c of columns) {
    const dx = pos[0] - c.x, dz = pos[2] - c.z;
    const d = Math.hypot(dx, dz), min = c.r + radius;
    if (d < min) {
      const k = d > 1e-4 ? min / d : 0;
      if (k) { pos[0] = c.x + dx * k; pos[2] = c.z + dz * k; } else pos[0] = c.x + min;
    }
  }
  return pos;
}

/** True if a segment from a to b (xz) passes through a column: columns block sight and shots. */
export function columnBlocks(a, b, columns) {
  const dx = b[0] - a[0], dz = b[2] - a[2];
  const L2 = dx * dx + dz * dz || 1;
  for (const c of columns) {
    const t = Math.max(0, Math.min(1, ((c.x - a[0]) * dx + (c.z - a[2]) * dz) / L2));
    const px = a[0] + dx * t - c.x, pz = a[2] + dz * t - c.z;
    if (px * px + pz * pz < c.r * c.r * 0.8) return true;
  }
  return false;
}

/**
 * Arches: where a one-cell corridor opens into something wider, the boundary between them gets an arch.
 * Returns boundaries { x, z, dx, dz } meaning "between cell (x, z) and (x + dx, z + dz)".
 */
export function planArches({ W, H, at, isWall, limit = 10 }) {
  const open = (x, z) => !isWall(x, z);
  const out = [];
  for (let z = 1; z < H - 1; z++) {
    for (let x = 1; x < W - 1; x++) {
      if (!open(x, z) || at(x, z) === 'o') continue;
      for (const [dx, dz] of [[1, 0], [0, 1]]) {
        const nx = x + dx, nz = z + dz;
        if (!open(nx, nz) || at(nx, nz) === 'o') continue;
        // The perpendicular neighbours of each side.
        const px = dz, pz = dx;
        const narrowA = isWall(x + px, z + pz) && isWall(x - px, z - pz);
        const narrowB = isWall(nx + px, nz + pz) && isWall(nx - px, nz - pz);
        if (narrowA !== narrowB) out.push({ x, z, dx, dz });
      }
    }
  }
  return out.slice(0, limit);
}

/** A sky-blue tile wall with painted clouds: the children's room. The tile grid shows through the paint. */
export function cloudTexture() {
  const size = 512, tiles = 8, step = size / tiles;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  g.fillStyle = '#3f8fbf';
  g.fillRect(0, 0, size, size);
  const blobs = [[120, 140, 1], [360, 110, 0.8], [250, 330, 1.1], [70, 420, 0.7], [440, 400, 0.9]];
  g.fillStyle = '#f2f4f2';
  for (const [cx, cy, s] of blobs) {
    for (const [ox, oy, r] of [[-38, 8, 30], [-10, -14, 38], [26, -6, 34], [50, 12, 26], [0, 16, 36]]) {
      g.beginPath();
      g.arc(cx + ox * s, cy + oy * s, r * s, 0, Math.PI * 2);
      g.fill();
    }
  }
  // Grout lines over the paint: it was painted on tile.
  g.strokeStyle = 'rgba(30, 60, 80, 0.45)';
  g.lineWidth = 3;
  for (let i = 0; i <= tiles; i++) {
    g.beginPath(); g.moveTo(i * step, 0); g.lineTo(i * step, size); g.stroke();
    g.beginPath(); g.moveTo(0, i * step); g.lineTo(size, i * step); g.stroke();
  }
  return { image: canvas, colorSpace: 'srgb' };
}

/**
 * A colonnade for a room the raft passes through: round columns in two rows hard against the side walls, evenly
 * spaced, never in the first or last few metres where the channel mouths are. Narrow rooms and open-sky rooms get
 * none. Returns [{ u (along the room), v (across, signed), r }], at most `max` of them.
 * @param {{ length: number, half: number, sky?: boolean, max?: number }} o
 */
export function planColonnade({ length, half, sky = false, max = 8 }) {
  if (sky || half < 5 || length < 16) return [];
  const perSide = Math.min(Math.floor(max / 2), Math.max(1, Math.floor((length - 8) / 9)));
  const out = [];
  for (let k = 0; k < perSide; k++) {
    const u = 4 + ((length - 8) * (k + 0.5)) / perSide;
    for (const side of [-1, 1]) out.push({ u, v: side * (half - 0.7), r: 0.42 });
  }
  return out;
}

/** The radius of the tiled hoop over a channel mouth, or 0 if the ceiling is too low for one. */
export function archRadius(mouthHalf, ceiling) {
  const r = mouthHalf + 0.55;
  return r <= ceiling - 0.15 ? r : 0;
}

/**
 * A round tiled bore for a tunnel stretch: the circle that meets the water at both channel edges (±half, 0) and
 * touches the crown at `height`. Returns the centre's height above the water and the radius. A bore lower than its
 * width sits on its centre line (a half pipe).
 */
export function boreCircle(half, height) {
  const c = Math.max(0, (height * height - half * half) / (2 * height));
  return { c, r: Math.max(height - c, half) };
}

/**
 * The bore as geometry: an open cylinder of radius 1 along z from -0.5 to 0.5, no caps (you look down it), faces
 * and normals turned inward so it is seen from inside. Tiles come from the material's box mapping, so the UVs only
 * run once round and once along.
 */
export function boreGeometry(segments = 40) {
  const n = segments + 1;
  const positions = new Float32Array(n * 2 * 3), normals = new Float32Array(n * 2 * 3), uvs = new Float32Array(n * 2 * 2);
  for (let i = 0; i < n; i++) {
    const a = (i / segments) * Math.PI * 2, x = Math.cos(a), y = Math.sin(a);
    for (let k = 0; k < 2; k++) {
      const j = i * 2 + k;
      positions.set([x, y, k - 0.5], j * 3);
      normals.set([-x, -y, 0], j * 3);
      uvs.set([i / segments, k], j * 2);
    }
  }
  const indices = new Uint32Array(segments * 6);
  for (let i = 0; i < segments; i++) {
    const a0 = i * 2, a1 = a0 + 1, b0 = a0 + 2, b1 = a0 + 3;
    indices.set([a0, a1, b1, a0, b1, b0], i * 6);
  }
  return { positions, normals, uvs, indices };
}

/**
 * A slide tube crossing a big room overhead, wall to wall, falling as it goes: the Poolrooms' slides run through
 * impossible architecture and come out of nowhere. Room coordinates: u along the route from the mouth, v across
 * (negative left), h above the water. Null when the room is open to the sky, too narrow, or too low to keep the
 * tube clear of the raft (its underside stays at least `clear` metres over the water).
 */
export function planOverpass({ length, half, height, sky = false, r = 0.45, clear = 3.6 }) {
  if (sky || half < 5 || length < 20) return null;
  const hi = height - 1, lo = height - 2.2;
  if (lo - r < clear) return null;
  return { a: [length * 0.3, -(half + 0.5), hi], b: [length * 0.75, half + 0.5, lo], r };
}

// ---------- Rounded pool corners ----------
// The Poolrooms grammar has no sharp corners on the water: where a pool's two edges meet the deck, the deck curves
// round into the pool. A quarter round of deck fills the pool cell's corner (a tiled wall curving down into the
// water, capped in the pale coping stone), the bullnose lip follows the curve, and the straight ledges and lips stop
// where the curve begins. Pure: placement, trims, footing and the two meshes; explore.js builds the parts.

/** The radius of a rounded pool corner, in metres. Entry steps (2.2 m wide, centred in a 4 m cell) end 0.9 m short of a corner. */
export const CORNER_R = 0.9;

/**
 * The pool corners to round: a pool cell whose neighbours along x (dx = a) and along z (dz = c) are both deck at the
 * coping's level and whose diagonal neighbour is not pool. `skip(x, z, a, c)` vetoes a corner (an entry-step flight
 * on one of its two edges). Returns [{ x, z, a, c }], a and c each ±1, pointing from the pool cell to the deck.
 * @param {{ W: number, H: number, pool: (x: number, z: number) => boolean, deck: (x: number, z: number) => boolean, skip?: (x: number, z: number, a: number, c: number) => boolean }} o
 */
export function planPoolCorners({ W, H, pool, deck, skip = () => false }) {
  const out = [];
  for (let z = 0; z < H; z++) for (let x = 0; x < W; x++) {
    if (!pool(x, z)) continue;
    for (const [a, c] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      if (!deck(x + a, z) || !deck(x, z + c) || pool(x + a, z + c)) continue;
      if (skip(x, z, a, c)) continue;
      out.push({ x, z, a, c });
    }
  }
  return out;
}

/**
 * How much each straight edge of a pool cell is cut back for its rounded corners: a Map from `x,z,dx,dz` (the edge
 * of pool cell x,z facing the deck at dx,dz) to [neg, pos], the metres cut from the edge's negative and positive end
 * along its own axis (z for an edge facing along x, x for one facing along z).
 * @param {{ x: number, z: number, a: number, c: number }[]} corners
 */
export function edgeTrims(corners, r = CORNER_R) {
  const trims = new Map();
  const cut = (key, end) => {
    const t = trims.get(key) || [0, 0];
    t[end > 0 ? 1 : 0] = r;
    trims.set(key, t);
  };
  for (const { x, z, a, c } of corners) {
    cut(`${x},${z},${a},0`, c); // the edge facing along x runs along z: its end on the corner's side
    cut(`${x},${z},0,${c}`, a);
  }
  return trims;
}

/**
 * Length and centre shift (along the edge's axis, towards +) of an edge after its trims: an edge of `length` cut by
 * [neg, pos] keeps length - neg - pos and its middle moves by (neg - pos) / 2.
 * @param {number[] | undefined} trim
 */
export function trimmedEdge(length, trim) {
  const [neg, pos] = trim || [0, 0];
  return { length: length - neg - pos, shift: (neg - pos) / 2 };
}

/**
 * The world corner point (xz) of a rounded corner: the pool cell's corner shared with its two deck neighbours.
 * @param {{ x: number, z: number, a: number, c: number }} k
 */
export function cornerPoint(k, cell) {
  return [(k.x + 0.5 + k.a / 2) * cell, (k.z + 0.5 + k.c / 2) * cell];
}

/**
 * True when the point (xz) stands on a rounded corner's quarter round of deck: inside the pool cell's corner square
 * of side r and outside the circle of radius r whose centre is r in from the corner along both edges.
 * @param {number[]} p
 * @param {{ x: number, z: number, a: number, c: number }[]} corners
 */
export function onCorner(p, corners, cell, r = CORNER_R) {
  for (const k of corners) {
    const [kx, kz] = cornerPoint(k, cell);
    const s = (kx - p[0]) * k.a, t = (kz - p[2]) * k.c; // metres in from the corner along each edge
    if (s < 0 || t < 0 || s > r || t > r) continue;
    if ((s - r) ** 2 + (t - r) ** 2 > r * r) return true;
  }
  return false;
}

/**
 * The world axes for a corner's meshes, which are built with the corner at the origin and the quarter round in +x,+z:
 * x and z run from the corner into the pool cell along its two edges, ordered so that x, up, z is right-handed (the
 * mesh's faces keep their winding). Returns { x, z } as world vectors.
 * @param {{ a: number, c: number }} k
 */
export function cornerAxes(k) {
  const s = [-k.a, 0, 0], t = [0, 0, -k.c];
  // s × up = (-a)(x × y) = -a·z; that is t when a = c.
  return k.a === k.c ? { x: s, z: t } : { x: t, z: s };
}

/** Orient each triangle so its face normal agrees with its vertices' normals (counter-clockwise seen from outside). */
function orient(positions, normals, indices) {
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [indices[i], indices[i + 1], indices[i + 2]];
    const P = (j, k) => positions[j * 3 + k];
    const u = [P(b, 0) - P(a, 0), P(b, 1) - P(a, 1), P(b, 2) - P(a, 2)], v = [P(c, 0) - P(a, 0), P(c, 1) - P(a, 1), P(c, 2) - P(a, 2)];
    const f = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    let dot = 0;
    for (const j of [a, b, c]) for (let k = 0; k < 3; k++) dot += f[k] * normals[j * 3 + k];
    if (dot < 0) { indices[i + 1] = c; indices[i + 2] = b; }
  }
  return indices;
}

/**
 * The tiled body of a rounded corner: a quarter cylinder of radius r about (r, r), from the deck (y 0) down to y -1
 * (scaled to the pool's depth), facing the water (normals towards the circle's centre), and the deck it holds up: the
 * corner square less the quarter circle, flat at y 0 (scaling y leaves it there). The pool floor closes the bottom.
 * Box-mapped tile, so the UVs only run once round and once down.
 */
export function cornerWallGeometry(r = CORNER_R, segments = 12) {
  const pos = [], nor = [], uv = [], idx = [];
  for (let i = 0; i <= segments; i++) {
    const th = Math.PI + (i / segments) * (Math.PI / 2), cx = Math.cos(th), cz = Math.sin(th);
    for (let k = 0; k < 2; k++) { pos.push(r + r * cx, -k, r + r * cz); nor.push(-cx, 0, -cz); uv.push(i / segments, k); }
    if (i) { const a0 = (i - 1) * 2, a1 = a0 + 1, b0 = a0 + 2, b1 = a0 + 3; idx.push(a0, a1, b1, a0, b1, b0); }
  }
  fan(pos, nor, uv, idx, r, r, 0, segments);
  const positions = new Float32Array(pos), normals = new Float32Array(nor);
  return { positions, normals, uvs: new Float32Array(uv), indices: orient(positions, normals, new Uint32Array(idx)) };
}

/** Width of the coping stone round a pool's edge, in metres (the straight coping slabs on the deck are this wide). */
export const COPING_W = 0.32;

/** A flat face at height y: the corner square (side `side`) less the circle of radius `rad` about (r, r), as a fan from the corner. */
function fan(pos, nor, uv, idx, r, rad, y, segments) {
  const o = pos.length / 3;
  pos.push(0, y, 0); nor.push(0, 1, 0); uv.push(0, 0);
  for (let i = 0; i <= segments; i++) {
    const th = Math.PI + (i / segments) * (Math.PI / 2);
    pos.push(r + rad * Math.cos(th), y, r + rad * Math.sin(th)); nor.push(0, 1, 0); uv.push(i / segments, 1);
    if (i) idx.push(o, o + i, o + i + 1);
  }
}

/**
 * The coping round a rounded corner: a band of the pale stone COPING_W wide following the curve, flat at the coping's
 * height (0.025 m), which carries on the straight coping slabs at both ends, and the bullnose lip (a tube of radius
 * 0.045 m, its centre 0.005 m below the deck and 0.02 m out over the water) along its inner edge, meeting the straight
 * lips. One mesh, one material.
 */
export function cornerCapGeometry(r = CORNER_R, segments = 12, sides = 10) {
  const top = 0.025, lipR = 0.045, lipY = -0.005, lipIn = 0.02, w = COPING_W;
  const pos = [], nor = [], uv = [], idx = [];
  // The band: from the water's edge (radius r) out to r + w, as a strip of quads round the arc.
  for (let i = 0; i <= segments; i++) {
    const th = Math.PI + (i / segments) * (Math.PI / 2), ox = Math.cos(th), oz = Math.sin(th);
    pos.push(r + r * ox, top, r + r * oz, r + (r + w) * ox, top, r + (r + w) * oz); nor.push(0, 1, 0, 0, 1, 0); uv.push(i / segments, 0, i / segments, 1);
    if (i) { const a = (i - 1) * 2; idx.push(a, a + 1, a + 3, a, a + 3, a + 2); }
  }
  // The lip: rings of `sides` vertices round the arc of radius r - lipIn.
  const base = pos.length / 3, R = r - lipIn;
  for (let i = 0; i <= segments; i++) {
    const th = Math.PI + (i / segments) * (Math.PI / 2), ox = Math.cos(th), oz = Math.sin(th);
    for (let k = 0; k <= sides; k++) {
      const ph = (k / sides) * Math.PI * 2, out = Math.cos(ph), up = Math.sin(ph);
      // out > 0 is away from the circle's centre (towards the corner).
      pos.push(r + (R + lipR * out) * ox, lipY + lipR * up, r + (R + lipR * out) * oz);
      nor.push(out * ox, up, out * oz); uv.push(i / segments, k / sides);
    }
  }
  for (let i = 0; i < segments; i++) for (let k = 0; k < sides; k++) {
    const a = base + i * (sides + 1) + k, b = a + sides + 1;
    idx.push(a, b, b + 1, a, b + 1, a + 1);
  }
  const positions = new Float32Array(pos), normals = new Float32Array(nor);
  return { positions, normals, uvs: new Float32Array(uv), indices: orient(positions, normals, new Uint32Array(idx)) };
}

// ---------- Pilasters in the channels ----------

/**
 * Round tiled pilasters half sunk in the side walls of the channels between rooms, a pair on every other 6 m segment
 * (the odd ones: the even ones carry the windows, the figures in them and the lockers' banks), so the tunnels keep
 * the rooms' colonnade rhythm. Only where there are flat tiled walls under a ceiling: not in the round bores, the open
 * or sky stretches, the pool halls, the locker passage or the spillway, and on the twin channel only on the solid
 * side (the other is glass). Returns [{ v (across, signed: the centre's offset from the channel's middle), r }].
 * The centre sits `sunk` metres inside the wall face, so each stands r - sunk proud of the tile.
 * @param {{ n: number, half: number, height: number, sec: { type?: string, sky?: boolean, open?: boolean, round?: boolean, hall?: boolean, lockers?: boolean, parallel?: boolean }, r?: number, sunk?: number }} o
 */
export function planPilasters({ n, half, height, sec, r = 0.5, sunk = 0.1 }) {
  if (n % 2 === 0 || height < 3.5) return [];
  if (sec.type === 'drop' || sec.sky || sec.open || sec.round || sec.hall || sec.lockers) return [];
  const sides = sec.parallel ? [-1] : [-1, 1];
  return sides.map((side) => ({ v: side * (half + sunk), r }));
}
