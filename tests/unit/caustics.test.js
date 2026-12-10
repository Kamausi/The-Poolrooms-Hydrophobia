import { describe, it, expect } from 'vitest';
import { dispersion, ripples, slopeAt, bend, causticField, soften, causticAlpha, waveUniforms, causticMargin, causticDue } from '../../src/render/caustics.js';
import { omega, seaState, G } from '../../src/feel/float.js';

describe('caustics from refracted light', () => {
  it('waves run at the finite-depth speed: deep water sqrt(gk), shallow water about sqrt(g d)', () => {
    const k = (2 * Math.PI) / 36;
    expect(dispersion(k)).toBeCloseTo(Math.sqrt(G * k), 9);
    expect(dispersion(k, 0.6) / k).toBeCloseTo(Math.sqrt(G * 0.6), 1); // phase speed ~ sqrt(g d) when k d is small
    expect(omega(36, 0.6)).toBeCloseTo(dispersion(k, 0.6), 9);
    expect(omega(36)).toBeCloseTo(dispersion(k), 9);
  });
  it('the raft\'s waves know the water\'s depth, shallower and slower in the shallows', () => {
    expect(seaState({}).every((w) => w.depth === 0.6)).toBe(true);
    expect(seaState({ shallow: true })[0].depth).toBeLessThan(seaState({})[0].depth);
    expect(seaState({ wavepool: true }).every((w) => w.depth > 1)).toBe(true);
  });
  it('a flat surface does not bend light; a tilted one moves it downslope by the depth times the refracted angle', () => {
    expect(bend([0, 0], 1.2)).toEqual([0, 0]);
    const [dx, dz] = bend([0.2, 0], 1);
    expect(dx).toBeGreaterThan(0.04); expect(dx).toBeLessThan(0.07); // tan(theta_t) for a 0.2 slope, eta 0.75
    expect(dz).toBeCloseTo(0, 9);
  });
  it('the ripples tile: whole wave numbers on the tile, so the slope repeats across it', () => {
    const w = ripples({ tile: 4 });
    expect(w.length).toBe(9);
    for (const [x, z] of [[0.3, 1.7], [2.2, 3.9]]) {
      const a = slopeAt(w, x, z, 1.3), b = slopeAt(w, x + 4, z - 4, 1.3);
      expect(b[0]).toBeCloseTo(a[0], 9); expect(b[1]).toBeCloseTo(a[1], 9);
    }
    expect(ripples({ seed: 3 })).toEqual(ripples({ seed: 3 }));
  });
  it('no light is made or lost: the field averages 1, with dim cells and bright lines where the rays bunch', () => {
    const f = soften(causticField({ size: 64, rays: 192 }), 64);
    const mean = f.reduce((a, b) => a + b, 0) / f.length, s = [...f].sort((a, b) => a - b);
    expect(mean).toBeCloseTo(1, 5);
    expect(s[Math.floor(s.length * 0.1)]).toBeLessThan(0.8);
    expect(s[s.length - 1]).toBeGreaterThan(3);
    const flat = causticField({ size: 32, rays: 96, waves: [] });
    expect(Math.max(...flat) - Math.min(...flat)).toBeLessThan(1e-6);
  });
  it('the overlay shows only light above the mean', () => {
    expect(causticAlpha(1)).toBe(0); expect(causticAlpha(0.4)).toBe(0);
    expect(causticAlpha(2)).toBeGreaterThan(0.5); expect(causticAlpha(9)).toBe(1);
  });
  it('packs the waves for the shader, sizes the margin to the furthest push, and paces redraws by the rate', () => {
    const w = ripples();
    const u = waveUniforms(w);
    expect(u.waves.length).toBe(w.length); expect(u.phases.length).toBe(w.length);
    expect(u.waves[0]).toEqual([w[0].kx, w[0].kz, w[0].amp, w[0].omega]);
    const m = causticMargin(w, 1.2, 4);
    expect(m).toBeGreaterThan(0.01); expect(m).toBeLessThan(0.5);
    expect(causticMargin(w, 2.4, 4)).toBeGreaterThan(m); // deeper water carries the light further
    // no ray of the CPU field lands further than the margin says
    const steep = w.reduce((s, q) => s + Math.hypot(q.kx, q.kz) * Math.abs(q.amp), 0);
    expect(Math.abs(bend([steep, 0], 1.2)[0]) / 4).toBeLessThanOrEqual(m);
    const count = (rate) => { let n = 0; for (let f = 1; f <= 60; f++) if (causticDue(f, rate)) n++; return n; };
    expect(count(1)).toBe(60); expect(count(0.5)).toBe(30); expect(count(0.33)).toBeGreaterThanOrEqual(19); expect(count(0)).toBe(0);
  });
});
