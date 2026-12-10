import { describe, it, expect } from 'vitest';
import { CORNER_R, COPING_W, planPoolCorners, edgeTrims, trimmedEdge, cornerPoint, onCorner, cornerAxes, cornerWallGeometry, cornerCapGeometry, planPilasters } from '../../src/poolrooms.js';
import { PRESETS } from '../../src/track.js';

// A 3 x 2 pool ('~') in deck ('.') inside walls ('#'), with one notch of deck so one corner is inside the L.
const MAP = ['#######', '#.....#', '#.~~~.#', '#.~~..#', '#.....#', '#######'];
const at = (x, z) => MAP[z]?.[x] ?? '#';
const pool = (x, z) => at(x, z) === '~';
const deck = (x, z) => at(x, z) === '.';
const corners = planPoolCorners({ W: 7, H: 6, pool, deck });
const key = (k) => `${k.x},${k.z},${k.a},${k.c}`;

describe('rounded pool corners', () => {
  it('rounds every corner where both edges meet deck and the diagonal is not pool', () => {
    // (2,2) top-left, (4,2) top-right and its bottom-right (the notch: deck below and to the right), (2,3) bottom-left,
    // (3,3) bottom-right. (3,3)'s top-right has the pool cell (4,2) on its diagonal: not a corner.
    expect(corners.map(key).sort()).toEqual(['2,2,-1,-1', '2,3,-1,1', '3,3,1,1', '4,2,1,-1', '4,2,1,1'].sort());
    for (const k of corners) {
      expect(pool(k.x, k.z) && deck(k.x + k.a, k.z) && deck(k.x, k.z + k.c) && !pool(k.x + k.a, k.z + k.c)).toBe(true);
    }
  });
  it('a vetoed corner (an entry-step flight on one of its edges) is left square', () => {
    const some = planPoolCorners({ W: 7, H: 6, pool, deck, skip: (x, z, a) => x === 2 && a === -1 });
    expect(some.map(key)).not.toContain('2,2,-1,-1');
    expect(some.map(key)).not.toContain('2,3,-1,1');
    expect(some).toHaveLength(corners.length - 2);
  });
  it('cuts each straight edge back by the radius at its rounded end, and only there', () => {
    const t = edgeTrims(corners);
    expect(t.get('2,2,-1,0')).toEqual([CORNER_R, 0]); // the west edge of (2,2) runs along z; its corner is at -z
    expect(t.get('2,2,0,-1')).toEqual([CORNER_R, 0]); // the north edge runs along x; its corner is at -x
    expect(t.get('4,2,1,0')).toEqual([CORNER_R, CORNER_R]); // the east edge of (4,2) is rounded at both ends
    expect(t.get('3,2,0,-1')).toBeUndefined(); // a middle edge stays whole
    const e = trimmedEdge(4, t.get('2,2,-1,0'));
    expect(e.length).toBeCloseTo(4 - CORNER_R, 9);
    expect(e.shift).toBeCloseTo(CORNER_R / 2, 9); // what is left runs from -2 + r to 2
    expect(trimmedEdge(4, undefined)).toEqual({ length: 4, shift: 0 });
  });
  it('you stand on the quarter round of deck, and on the water beyond the curve', () => {
    const k = corners.find((q) => key(q) === '2,2,-1,-1');
    const [kx, kz] = cornerPoint(k, 4);
    expect([kx, kz]).toEqual([8, 8]); // cell (2,2) spans 8..12 in x and z
    expect(onCorner([kx + 0.05, 0, kz + 0.05], corners, 4)).toBe(true); // right in the corner
    expect(onCorner([kx + 0.02, 0, kz + CORNER_R / 2], corners, 4)).toBe(true); // hard against one edge, halfway along the curve
    expect(onCorner([kx + CORNER_R * 0.9, 0, kz + CORNER_R * 0.9], corners, 4)).toBe(false); // inside the circle: water
    expect(onCorner([kx + 2, 0, kz + 0.1], corners, 4)).toBe(false); // beside the straight edge: water
    expect(onCorner([kx - 0.1, 0, kz + 0.1], corners, 4)).toBe(false); // on the deck cell itself: not this test's business
  });
  it('the mesh axes are right-handed and run from the corner into the pool cell', () => {
    for (const k of corners) {
      const { x, z } = cornerAxes(k);
      const c = [x[1] * z[2] - x[2] * z[1], x[2] * z[0] - x[0] * z[2], x[0] * z[1] - x[1] * z[0]]; // x × z = -up when right-handed
      expect(c[1]).toBeCloseTo(-1, 9);
      const into = [x[0] + z[0], x[2] + z[2]];
      expect(Math.sign(into[0])).toBe(-k.a);
      expect(Math.sign(into[1])).toBe(-k.c);
    }
  });
  it('every face of both meshes is wound to face the way its normals point', () => {
    for (const g of [cornerWallGeometry(), cornerCapGeometry()]) {
      const P = (j) => [g.positions[j * 3], g.positions[j * 3 + 1], g.positions[j * 3 + 2]];
      for (let i = 0; i < g.indices.length; i += 3) {
        const [a, b, c] = [g.indices[i], g.indices[i + 1], g.indices[i + 2]].map(P);
        const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        const f = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        const n = g.indices[i] * 3, dot = f[0] * g.normals[n] + f[1] * g.normals[n + 1] + f[2] * g.normals[n + 2];
        expect(dot).toBeGreaterThanOrEqual(0);
      }
    }
  });
  it('the curved wall meets the straight edges where they were cut, and the coping band carries on the straight coping', () => {
    const w = cornerWallGeometry();
    const tops = [];
    for (let j = 0; j < w.positions.length / 3; j++) if (w.positions[j * 3 + 1] === 0) tops.push([w.positions[j * 3], w.positions[j * 3 + 2]]);
    // The curve's two ends lie on the two edges (x = 0 or z = 0) at the radius from the corner.
    expect(tops.some(([x, z]) => Math.abs(x) < 1e-6 && Math.abs(z - CORNER_R) < 1e-6)).toBe(true);
    expect(tops.some(([x, z]) => Math.abs(z) < 1e-6 && Math.abs(x - CORNER_R) < 1e-6)).toBe(true);
    // Every curve point is at the radius from the circle's centre.
    const cap = cornerCapGeometry();
    let inner = 0, outer = 0;
    for (let j = 0; j < cap.positions.length / 3; j++) {
      if (Math.abs(cap.positions[j * 3 + 1] - 0.025) > 1e-6) continue;
      const d = Math.hypot(cap.positions[j * 3] - CORNER_R, cap.positions[j * 3 + 2] - CORNER_R);
      if (Math.abs(d - CORNER_R) < 1e-5) inner++; else if (Math.abs(d - CORNER_R - COPING_W) < 1e-5) outer++;
    }
    expect(inner).toBeGreaterThan(8);
    expect(outer).toBe(inner);
  });
});

describe('pilasters in the channels', () => {
  const ch = { type: 'channel', ...PRESETS.channel };
  it('a pair on every other segment of a plain channel, half sunk in the walls', () => {
    expect(planPilasters({ n: 2, half: ch.half, height: ch.height, sec: ch })).toEqual([]);
    const p = planPilasters({ n: 3, half: ch.half, height: ch.height, sec: ch });
    expect(p.map((q) => Math.sign(q.v))).toEqual([-1, 1]);
    for (const q of p) {
      const proud = q.r - (Math.abs(q.v) - ch.half);
      expect(proud).toBeGreaterThan(0.25); // it reads as a column
      expect(proud).toBeLessThan(q.r); // and the wall holds most of its back
    }
  });
  it('none in the bores, the open and sky stretches, the halls, the locker passage, the spillway or under a low ceiling', () => {
    for (const type of ['flume', 'tube', 'descent', 'launch', 'aqueduct', 'hall', 'loop']) {
      expect(planPilasters({ n: 1, half: PRESETS[type].half, height: PRESETS[type].height, sec: { type, ...PRESETS[type] } })).toEqual([]);
    }
    expect(planPilasters({ n: 1, half: 2.6, height: 4, sec: { type: 'drop' } })).toEqual([]);
    expect(planPilasters({ n: 1, half: 3.2, height: 3, sec: ch })).toEqual([]);
    expect(planPilasters({ n: 1, half: 3.2, height: 5, sec: { ...ch, sky: true } })).toEqual([]);
  });
  it('on the twin channel only against the solid wall; the other side is glass', () => {
    const tw = { type: 'parallel', ...PRESETS.parallel };
    expect(planPilasters({ n: 5, half: tw.half, height: tw.height, sec: tw }).map((q) => Math.sign(q.v))).toEqual([-1]);
  });
});
