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
