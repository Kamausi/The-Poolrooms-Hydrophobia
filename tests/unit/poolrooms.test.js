import { describe, it, expect } from 'vitest';
import { planColumns, pushOutOfColumns, columnBlocks, planArches } from '../../src/poolrooms.js';
import { SECTORS, REFERENCE_CHAPTER } from '../../src/sectors.js';

const grid = (map) => { const H = map.length, W = map[0].length; const at = (x, z) => (z < 0 || z >= H || x < 0 || x >= W ? '#' : map[z][x]); return { W, H, at, isWall: (x, z) => at(x, z) === '#' }; };
const hash = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };

describe('Poolrooms grammar', () => {
  it('columns only stand where four cells are open, never adjacent, never near what you must reach', () => {
    for (const s of [...SECTORS, REFERENCE_CHAPTER]) {
      const g = grid(s.map);
      const avoid = [];
      s.map.forEach((r, z) => [...r].forEach((c, x) => { if ('DSPLh'.includes(c)) avoid.push([x * 4 + 2, 0, z * 4 + 2]); }));
      const cols = planColumns({ ...g, hash, cell: 4, avoid });
      for (const c of cols) {
        const x = c.x / 4, z = c.z / 4;
        expect([g.at(x - 1, z - 1), g.at(x, z - 1), g.at(x - 1, z), g.at(x, z)].every((ch) => '.~uk'.includes(ch))).toBe(true);
        expect(avoid.every((a) => Math.hypot(a[0] - c.x, a[2] - c.z) >= 3)).toBe(true);
      }
      for (const a of cols) for (const b of cols) if (a !== b) expect(Math.abs(a.x - b.x) + Math.abs(a.z - b.z)).toBeGreaterThan(4);
    }
  });
  it('a column pushes you out and blocks a line through it', () => {
    const cols = [{ x: 4, z: 4, r: 0.6 }];
    const p = pushOutOfColumns([4.2, 0, 4], cols, 0.45);
    expect(Math.hypot(p[0] - 4, p[2] - 4)).toBeCloseTo(1.05, 5);
    expect(columnBlocks([0, 0, 4], [8, 0, 4], cols)).toBe(true);
    expect(columnBlocks([0, 0, 0], [8, 0, 0], cols)).toBe(false);
  });
  it('arches mark where a corridor opens into a wider space', () => {
    const g = grid(['#####', '#...#', '##.##', '#...#', '#####']);
    const arches = planArches({ ...g });
    expect(arches.length).toBeGreaterThan(0);
  });
});

import { planColonnade, archRadius } from '../../src/poolrooms.js';
describe('the colonnade on the raft route', () => {
  it('gives narrow, short and open-sky rooms no columns', () => {
    expect(planColonnade({ length: 60, half: 3 })).toEqual([]);
    expect(planColonnade({ length: 10, half: 8 })).toEqual([]);
    expect(planColonnade({ length: 60, half: 8, sky: true })).toEqual([]);
  });
  it('stands pairs against both walls, clear of the mouths and of the middle of the room', () => {
    const c = planColonnade({ length: 60, half: 8 });
    expect(c.length).toBeGreaterThan(0); expect(c.length).toBeLessThanOrEqual(8); expect(c.length % 2).toBe(0);
    for (const k of c) { expect(k.u).toBeGreaterThanOrEqual(4); expect(k.u).toBeLessThanOrEqual(56); expect(Math.abs(k.v)).toBeCloseTo(7.3); expect(Math.abs(k.v) + k.r).toBeLessThan(8); }
    expect(c.filter((k) => k.v < 0).length).toBe(c.length / 2);
  });
  it('an arch fits under the ceiling or is left out', () => {
    expect(archRadius(2.6, 5)).toBeCloseTo(3.15);
    expect(archRadius(4.8, 5)).toBe(0);
  });
});

describe('round bores and crossing slides', () => {
  it('the bore circle meets the water at both channel edges and the crown at the height', async () => {
    const { boreCircle } = await import('../../src/poolrooms.js');
    for (const [half, height] of [[1.9, 3], [2.3, 3.6], [2.4, 3.4], [3, 6]]) {
      const { c, r } = boreCircle(half, height);
      expect(Math.hypot(half, c) - r).toBeCloseTo(0, 6);
      expect(c + r).toBeCloseTo(height, 6);
    }
    // Lower than wide: a half pipe on the water line, as wide as the channel.
    expect(boreCircle(3, 2)).toEqual({ c: 0, r: 3 });
  });
  it('the bore geometry is an open tube seen from inside: normals point at the axis, faces wind toward it', async () => {
    const { boreGeometry } = await import('../../src/poolrooms.js');
    const g = boreGeometry(24);
    expect(g.indices.length).toBe(24 * 6);
    const P = (i) => [g.positions[i * 3], g.positions[i * 3 + 1], g.positions[i * 3 + 2]];
    for (let t = 0; t < g.indices.length; t += 3) {
      const [a, b, c] = [P(g.indices[t]), P(g.indices[t + 1]), P(g.indices[t + 2])];
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const mid = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3];
      expect(n[0] * mid[0] + n[1] * mid[1]).toBeLessThan(0); // facing the axis
    }
    for (let i = 0; i < g.positions.length / 3; i++) {
      const [x, y, z] = P(i);
      expect(Math.hypot(x, y)).toBeCloseTo(1, 6);
      expect(Math.abs(z)).toBeCloseTo(0.5, 6);
      expect(g.normals[i * 3] * x + g.normals[i * 3 + 1] * y).toBeCloseTo(-1, 6);
    }
  });
  it('a crossing slide runs wall to wall, falling, and stays clear of the raft; none in a low, narrow or open-sky room', async () => {
    const { planOverpass } = await import('../../src/poolrooms.js');
    const o = planOverpass({ length: 40, half: 7, height: 7 });
    expect(o.a[1]).toBeLessThan(-7);
    expect(o.b[1]).toBeGreaterThan(7);
    expect(o.a[2]).toBeGreaterThan(o.b[2]);
    expect(Math.min(o.a[2], o.b[2]) - o.r).toBeGreaterThanOrEqual(3.6);
    expect(o.a[0]).toBeGreaterThan(0);
    expect(o.b[0]).toBeLessThan(40);
    expect(planOverpass({ length: 40, half: 7, height: 5 })).toBeNull();
    expect(planOverpass({ length: 40, half: 4, height: 9 })).toBeNull();
    expect(planOverpass({ length: 40, half: 7, height: 9, sky: true })).toBeNull();
  });
});
