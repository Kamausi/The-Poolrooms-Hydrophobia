// Caustics from the water itself: the bright net on a pool floor is sunlight (here, the hall's lamps) bent by the
// moving surface and bunched where the surface lenses it. This bakes one tile of that net the physical way: a fine
// grid of light rays falls on a rippled surface, each ray is refracted by the surface slope (Snell, air to water),
// carried down to the floor, and its share of the light is added where it lands. Where rays crowd together the floor
// is bright; where they spread it is dim. The mean is exactly 1, because no light is made or lost.
//
// The surface is a sum of travelling sine waves with whole wave numbers on the tile, so the pattern repeats without a
// seam, each moving at the speed water waves of that length move in that depth (omega^2 = g k tanh(k d)).
//
// The method (rays through a tileable sine-wave sum, brightness from how the light bunches) follows Techartist's
// Water World (MIT; see docs/THIRD_PARTY_CODE.md), which does it on the GPU every frame. Here it is CPU code of our
// own that runs once and feeds the caustic texture the two drifting sheets already use. Pure, unit-tested.
import { rng } from '../math.js';

const G = 9.81;

/** Angular frequency of a water wave of wave number k (rad/m) in water of depth d (m): omega^2 = g k tanh(k d). */
export const dispersion = (k, depth = Infinity) => Math.sqrt(G * k * (Number.isFinite(depth) ? Math.tanh(k * depth) : 1));

/**
 * A tileable set of ripples: `count` waves with whole wave numbers on a tile of `tile` metres, wavelengths between
 * `minLen` and `maxLen`, mostly travelling one way (`dir`, radians) with some spread, each with the slope amplitude
 * `slope` (so long and short waves tilt the surface alike). Deterministic for a seed.
 */
export function ripples({ tile = 4, count = 9, minLen = 0.9, maxLen = 4, slope = 0.18, dir = 0.5, spread = 1.2, depth = 1.5, seed = 7 } = {}) {
  const r = rng(seed), k0 = (2 * Math.PI) / tile, used = new Set(), out = [];
  for (let tries = 0; out.length < count && tries < count * 200; tries++) {
    const mag = tile / (minLen + (maxLen - minLen) * r());
    const th = dir + (r() + r() - 1) * spread;
    const i = Math.round(mag * Math.cos(th)), j = Math.round(mag * Math.sin(th));
    if ((!i && !j) || used.has(`${i},${j}`) || used.has(`${-i},${-j}`)) continue;
    used.add(`${i},${j}`);
    const kx = i * k0, kz = j * k0, k = Math.hypot(kx, kz);
    out.push({ kx, kz, amp: (slope * (0.65 + 0.7 * r())) / k, omega: dispersion(k, depth), phase: r() * Math.PI * 2 });
  }
  return out;
}

/**
 * Surface slope (dh/dx, dh/dz) of a ripple set at (x, z), time t.
 * @returns {[number, number]}
 */
export function slopeAt(waves, x, z, t = 0) {
  let sx = 0, sz = 0;
  for (const w of waves) {
    const c = w.amp * Math.cos(w.kx * x + w.kz * z - w.omega * t + w.phase);
    sx += w.kx * c; sz += w.kz * c;
  }
  return [sx, sz];
}

/**
 * Where a ray falling straight down through a surface of slope s lands on a floor `depth` below, relative to where it entered (m).
 * @param {number[]} slope
 */
export function bend(slope, depth, eta = 1 / 1.333) {
  const [sx, sz] = slope;
  // Surface normal n = normalize(-sx, 1, -sz); the ray is (0, -1, 0). Snell: r = eta i + (eta c - sqrt(1 - eta^2 (1 - c^2))) n.
  const l = Math.hypot(sx, 1, sz), nx = -sx / l, ny = 1 / l, nz = -sz / l;
  const c = ny, k = 1 - eta * eta * (1 - c * c);
  const f = eta * c - Math.sqrt(Math.max(0, k));
  const rx = f * nx, ry = -eta + f * ny, rz = f * nz;
  return [(rx / -ry) * depth, (rz / -ry) * depth];
}

/**
 * The caustic net on the floor: a size x size grid of light (mean 1) over one tile, from `rays` x `rays` rays per
 * tile falling through the ripples, each splatted bilinearly where it lands (wrapping, so the tile repeats).
 * @returns {Float32Array} row-major, size*size
 */
export function causticField({ size = 128, rays = 384, tile = 4, depth = 1.2, t = 0, waves = ripples({ tile }) } = {}) {
  const field = new Float32Array(size * size);
  const per = (size * size) / (rays * rays); // each ray's share, so a flat surface gives exactly 1 everywhere
  for (let j = 0; j < rays; j++) for (let i = 0; i < rays; i++) {
    const x = ((i + 0.5) / rays) * tile, z = ((j + 0.5) / rays) * tile;
    const [ox, oz] = bend(slopeAt(waves, x, z, t), depth);
    const u = ((x + ox) / tile) * size - 0.5, v = ((z + oz) / tile) * size - 0.5;
    const u0 = Math.floor(u), v0 = Math.floor(v), fu = u - u0, fv = v - v0;
    const a = ((u0 % size) + size) % size, b = ((v0 % size) + size) % size, a1 = (a + 1) % size, b1 = (b + 1) % size;
    field[b * size + a] += per * (1 - fu) * (1 - fv);
    field[b * size + a1] += per * fu * (1 - fv);
    field[b1 * size + a] += per * (1 - fu) * fv;
    field[b1 * size + a1] += per * fu * fv;
  }
  return field;
}

/** Soften a wrapped field with a small box blur (the rays are finite, the light is not). */
export function soften(field, size, passes = 1) {
  let src = field;
  for (let p = 0; p < passes; p++) {
    const dst = new Float32Array(size * size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      let s = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += src[((y + dy + size) % size) * size + ((x + dx + size) % size)];
      dst[y * size + x] = s / 9;
    }
    src = dst;
  }
  return src;
}

/** Opacity (0..1) of the caustic overlay for a light level: nothing at or below the mean, the bright lines strongest. */
export const causticAlpha = (light) => Math.max(0, Math.min(1, (light - 1) * 0.55));

// ---------- For the GPU version (render/gpucaustics.js) ----------

/** The ripples packed for a shader: one vec4 (kx, kz, amp, omega) and one phase per wave. */
export function waveUniforms(waves) {
  return { waves: waves.map((w) => [w.kx, w.kz, w.amp, w.omega]), phases: waves.map((w) => w.phase) };
}

/**
 * How far (as a fraction of the tile) light can be pushed sideways at most. The GPU grid of rays covers the tile plus
 * this margin on every side, so rays from the neighbouring tiles that land inside are counted: the result repeats
 * without a seam, as the CPU version's wrapping does.
 */
export function causticMargin(waves, depth, tile) {
  const steepest = waves.reduce((s, w) => s + Math.hypot(w.kx, w.kz) * Math.abs(w.amp), 0);
  const [dx] = bend([steepest, 0], depth);
  return Math.abs(dx) / tile + 0.01;
}

/** Whether frame `n` redraws at `rate` (1 every frame, 0.5 every other, 0 never). */
export const causticDue = (n, rate) => rate > 0 && Math.floor(n * rate) !== Math.floor((n - 1) * rate);
