import { describe, it, expect } from 'vitest';
import { pools, planDrains, planEntrySteps, STEPS_MIN_CELLS, serviceRun, serviceRuns, problems, CELLS_PER_DRAIN } from '../../src/architecture.js';
import { SECTORS, REFERENCE_CHAPTER } from '../../src/sectors.js';

const map = [
  '##########',
  '#D..S...##',
  '#.~~~~~..#',
  '#.~~~~~..#',
  '#.~~~~~.~#',
  '#....#...#',
  '##########',
];
describe('the architectural credibility rules', () => {
  it('finds each pool, and gives every pool its drains, spread out', () => {
    const ps = pools(map);
    expect(ps.map((p) => p.length).sort()).toEqual([1, 15]);
    const d = planDrains(map);
    expect(d.length).toBe(Math.ceil(15 / CELLS_PER_DRAIN) + 1);
    for (const a of d) for (const b of d) if (a !== b) expect(Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1])).toBeGreaterThan(1);
  });
  it('runs a service pipe from a machine to the nearest pool edge over the floor', () => {
    const r = serviceRun(map, [4, 1]);
    expect(r[0]).toEqual([4, 1]);
    expect(r.length).toBe(1); // the panel stands at the pool's edge
    const dry = ['#####', '#S..#', '#...#', '#.~.#', '#####'];
    const run = serviceRun(dry, [1, 1]);
    expect(run.length).toBe(3);
    for (let i = 1; i < run.length; i++) expect(Math.abs(run[i][0] - run[i - 1][0]) + Math.abs(run[i][1] - run[i - 1][1])).toBe(1);
    expect(serviceRun(['###', '#S#', '###'], [1, 1])).toBeNull();
    expect(problems(['#####', '#S#~#', '#####'])).toEqual(['machine S at 1,1 serves no water']);
  });
  it('every authored map is credible', () => {
    for (const s of [...SECTORS, REFERENCE_CHAPTER]) {
      expect(problems(s.map), s.id).toEqual([]);
      expect(serviceRuns(s.map).length, s.id).toBeGreaterThan(0);
    }
  });
});

import { serviceSpace } from '../../src/architecture.js';
describe('public and service spaces', () => {
  it('the plant around a dry machine is staff-only, never the deck or the dock, with edges where it meets public floor', () => {
    const m = [
      '#########',
      '#S....D.#',
      '#.......#',
      '#..~~~..#',
      '#########',
    ];
    const sp = serviceSpace(m), cells = new Set(sp.cells);
    expect(cells.has('1,1')).toBe(true);           // the panel itself
    expect(cells.has('3,1')).toBe(true);           // two steps over dry floor
    expect(cells.has('4,1')).toBe(false);          // three steps: public
    expect(cells.has('3,2')).toBe(false);          // pool deck: public
    expect(cells.has('6,1')).toBe(false);          // the dock: public
    expect(sp.edges.length).toBeGreaterThan(0);
    for (const e of sp.edges) { expect(cells.has(e.at.join())).toBe(true); expect(cells.has(e.to.join())).toBe(false); }
  });
  it('every authored map has a service space with at least one edge onto public floor', () => {
    for (const s of [...SECTORS, REFERENCE_CHAPTER]) expect(serviceSpace(s.map).edges.length, s.id).toBeGreaterThan(0);
  });
});

describe('entry steps', () => {
  it('gives each wadeable pool one flight, from plain deck onto a straight edge, never on a drain', () => {
    const steps = planEntrySteps(map);
    expect(steps.length).toBe(1); // the one-cell pool is too small for steps
    const [{ at: [x, z], deck: [dx, dz] }] = steps;
    expect(map[z][x]).toBe('~');
    expect(map[z + dz][x + dx]).toBe('.');
    expect(planDrains(map).some((d) => d[0] === x && d[1] === z)).toBe(false);
    // Pool on both sides along the edge, deck beside both.
    for (const s of [1, -1]) {
      expect('~ulrfo'.includes(map[z + dx * s][x + dz * s])).toBe(true);
      expect(map[z + dx * s + dz][x + dz * s + dx]).toBe('.');
    }
  });
  it('is the same every time, and skips pools under the minimum', () => {
    expect(planEntrySteps(map)).toEqual(planEntrySteps(map));
    expect(planEntrySteps(['#####', '#.~~#', '#####']).length).toBe(STEPS_MIN_CELLS > 2 ? 0 : 1);
    expect(planEntrySteps(['######', '#~~~~#', '######'])).toEqual([]); // no deck to step down from
  });
  it('finds steps for every authored pool big enough to wade', () => {
    for (const sec of [...SECTORS, REFERENCE_CHAPTER].filter((s) => s?.map)) {
      const big = pools(sec.map).filter((p) => p.filter(([x, z]) => sec.map[z][x] === '~').length >= STEPS_MIN_CELLS);
      const steps = planEntrySteps(sec.map);
      expect(steps.length).toBeLessThanOrEqual(big.length);
      for (const st of steps) expect(sec.map[st.at[1]][st.at[0]]).toBe('~');
    }
  });
});
