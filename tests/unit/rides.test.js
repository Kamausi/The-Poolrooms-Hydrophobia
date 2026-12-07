import { describe, it, expect } from 'vitest';
import { zoneOf, planSlide, SLIDE_COLOURS, SLIDES_FROM, SLIDE_RULE, SLIDE_KIND, DEAD_END_HURT, RIDES, ZONES } from '../../src/rides.js';
import { SECTORS, REFERENCE_CHAPTER } from '../../src/sectors.js';

describe('the park as a park', () => {
  it('every attraction has a zone and a ride family, posted with its capacity', () => {
    expect(zoneOf('lazy-river').line).toBe('ZONE · LEISURE · LAZY RIVER · ~1,000/HR');
    expect(zoneOf('splash-zone').zone).toBe('kids');
    expect(zoneOf('filtration-works').line).toMatch(/BACK OF HOUSE/);
    expect(zoneOf('nowhere').zone).toBe('leisure'); // endless docks
    for (const s of [...SECTORS, REFERENCE_CHAPTER]) { const z = zoneOf(s.id); expect(ZONES[z.zone]).toBeTruthy(); expect(RIDES[z.ride]).toBeTruthy(); }
  });
});
describe('the slides, after the Poolrooms lore', () => {
  it('none in the first attraction; after that the lore\'s colours come round in turn, each with a rule', () => {
    expect(planSlide(SECTORS[0].map, 0)).toBeNull();
    const colours = SECTORS.slice(1, 8).map((s, k) => planSlide(s.map, k + SLIDES_FROM).colour);
    expect(colours).toEqual(SLIDE_COLOURS);
    for (const c of SLIDE_COLOURS) { expect(SLIDE_RULE[c].length).toBeGreaterThan(10); expect(SLIDE_KIND[c]).toBeTruthy(); }
    expect(SLIDE_KIND.blue).toBe('safe'); expect(SLIDE_KIND.yellow).toBe('reset'); expect(SLIDE_KIND.red).toBe('party'); expect(SLIDE_KIND.pink).toBe('party');
    expect(SLIDE_KIND.black).toBe('dark'); expect(SLIDE_KIND.blackwhite).toBe('deadend');
    expect(DEAD_END_HURT).toBeLessThan(100); // a dead end hurts; it never kills
  });
  it('the mouth is against a wall, away from the dock; each colour lets you out where the lore says', () => {
    const map = [
      '##########',
      '#D.......#',
      '#~~......#',
      '#~~......#',
      '#........#',
      '#......~~#',
      '##########',
    ];
    const at = (c) => map[c[1]][c[0]], d = (c) => Math.abs(c[0] - 1) + Math.abs(c[1] - 1);
    for (let i = 1; i <= SLIDE_COLOURS.length; i++) {
      const s = planSlide(map, i);
      expect(at(s.mouth)).toBe('.');
      expect(map[s.mouth[1] + s.wall[1]][s.mouth[0] + s.wall[0]]).toBe('#');
      expect(d(s.mouth)).toBeGreaterThanOrEqual(4);
      if (s.kind === 'safe') { expect(at(s.to)).toBe('~'); expect(d(s.to)).toBe(1); }
      if (s.kind === 'reset') expect(s.to).toEqual([1, 1]);
      if (s.kind === 'loop' || s.kind === 'deadend') expect(s.to).toEqual(s.mouth);
      if (s.kind === 'party') { expect(at(s.to)).toBe('.'); expect(d(s.to)).toBeGreaterThan(8); }
      if (s.kind === 'dark') { expect(at(s.to)).toBe('~'); expect(d(s.to)).toBeGreaterThan(5); }
    }
    expect(planSlide(['#####', '#D..#', '#####'], 1)).toBeNull(); // nowhere four cells from the dock
  });
  it('every authored dock after the first has a slide', () => {
    SECTORS.forEach((s, i) => { if (i >= SLIDES_FROM) expect(planSlide(s.map, i), s.id).not.toBeNull(); });
  });
});
