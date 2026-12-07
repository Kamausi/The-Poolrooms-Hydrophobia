import { describe, it, expect } from 'vitest';
import { SMILER, smilerStep, smilerMay, PARTYGOER, partyStep, partyShot, partyHere, PARTY_LINES, LORE_RULE } from '../../src/ai/lore.js';

const step = (s, o, n = 1, dt = 0.1) => { let e = []; for (let i = 0; i < n; i++) { s = smilerStep(s, { dt, ...o }); if (s.event) e.push(s.event); } return [s, e]; };
describe('Smilers, as the lore has them', () => {
  const w = { state: 'watch', stared: 0 };
  it('only in the dark, after a while, from the third attraction, one at a time', () => {
    expect(smilerMay({ sectorIndex: 1, darkT: 99, active: false, cool: 0 })).toBe(false);
    expect(smilerMay({ sectorIndex: 2, darkT: SMILER.darkFor, active: false, cool: 0 })).toBe(true);
    expect(smilerMay({ sectorIndex: 2, darkT: 1, active: false, cool: 0 })).toBe(false);
    expect(smilerMay({ sectorIndex: 2, darkT: 9, active: true, cool: 0 })).toBe(false);
  });
  it('staring provokes it; looking away does not', () => {
    const [a, ea] = step(w, { dark: true, lit: false, angle: 0.1, dist: 8 }, 30);
    expect(a.state).toBe('rush'); expect(ea).toContain('provoked');
    const [b] = step(w, { dark: true, lit: false, angle: 1.2, dist: 8 }, 100);
    expect(b.state).toBe('watch');
  });
  it('light dispels it, even mid-rush; walking far enough away leaves it behind; a rush that arrives strikes', () => {
    expect(smilerStep({ state: 'rush', stared: 3 }, { dt: 0.1, dark: true, lit: true, angle: 0, dist: 3 }).event).toBe('dispelled');
    expect(smilerStep(w, { dt: 0.1, dark: false, lit: false, angle: 2, dist: 3 }).event).toBe('dispelled');
    expect(smilerStep(w, { dt: 0.1, dark: true, lit: false, angle: 2, dist: SMILER.lose + 1 }).event).toBe('left');
    expect(smilerStep({ state: 'rush', stared: 3 }, { dt: 0.1, dark: true, lit: false, angle: 0, dist: 1 }).event).toBe('strike');
    expect(SMILER.damage).toBeLessThan(100);
  });
});
describe('Partygoers, as the lore has them', () => {
  const p0 = { state: 'greet', t: 0, hitCool: 0, hp: PARTYGOER.hp };
  it('greets you first (the warning), then runs at you and strikes in reach, not every frame', () => {
    let p = p0, events = [];
    for (let i = 0; i < 40; i++) { p = partyStep(p, { dt: 0.1, dist: 1 }); if (p.event) events.push(p.event); }
    expect(events[0]).toBe('chase');
    expect(events.filter((e) => e === 'strike').length).toBeLessThanOrEqual(Math.ceil(1 / PARTYGOER.every) + 1);
    expect(PARTY_LINES.every((l) => l.endsWith('=)'))).toBe(true);
  });
  it('can be shot down; a shot ends the greeting', () => {
    let p = partyShot(p0);
    expect(p.state).toBe('chase');
    for (let k = 1; k < PARTYGOER.hp; k++) p = partyShot(p);
    expect(p.state).toBe('down');
  });
  it('lives in the party rooms and the kids\' zone', () => {
    expect(partyHere({ zone: 'leisure', slideKind: 'party' })).toBe(true);
    expect(partyHere({ zone: 'kids', slideKind: null })).toBe(true);
    expect(partyHere({ zone: 'leisure', slideKind: 'safe' })).toBe(false);
    expect(LORE_RULE.smiler).toMatch(/stare/);
  });
});
