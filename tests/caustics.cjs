// The caustic net (decision 0009): three.js paints it offscreen on the GPU from Medium up and hands the canvas to
// 67js; Low keeps the CPU-baked net. The net is on the pool floor as an emissive map, so it shows through the water,
// and it dims with the light.
const { open, check, finish } = require('./lib.cjs');
const begin = async (page) => {
  await page.click('#start-exp'); await page.click('#start');
  await page.waitForTimeout(600);
  await page.evaluate(() => { document.querySelector('#modal-body .choice')?.click(); document.querySelector('#modal-actions button')?.click(); });
  await page.waitForTimeout(300);
};
const grab = `(s) => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); g.drawImage(s.canvas, 0, 0);
  const d = g.getImageData(0, 0, 128, 128).data; let lit = 0, sig = ''; for (let i = 3; i < d.length; i += 4) if (d[i] > 80) lit++;
  for (let i = 3; i < d.length; i += 4 * 37) sig += d[i] + ','; return { lit: lit / (d.length / 4), sig }; }`;
(async () => {
  const high = await open({ width: 640, height: 360, query: 'quality=high' });
  await begin(high.page);
  const foot = await high.page.evaluate((src) => { const grabIt = eval(src), u = window.__underflow; for (const i of [1, 0, 2, 3]) { u.beginSector(i); u.startRide(); u.startExplore(); u.setState({ health: 1e6 }); u.step(4); if (window.__explore.circuit) break; }
    const E = window.__explore, s = E.causticStats(); if (!s.canvas) return { s: { ...s, canvas: false } };
    const a = grabIt(s); u.step(20); const b = grabIt(s); const s2 = E.causticStats();
    const floor = E.parts.find((p) => p.name.startsWith('Floor') && p.material?.emissiveMap);
    const lit = floor?.material.emission; const off = E.setBlackout(true); u.step(1); const dim = floor?.material.emission;
    return { off, s: { ...s2, canvas: true }, a: a.lit, b: b.lit, changed: a.sig !== b.sig, floor: !!floor, lit, dim }; }, grab);
  check('on foot at High, three.js paints the caustic net on the GPU and the texture changes over time', foot.s.gpu && !foot.s.failed && foot.s.draws >= 2 && foot.changed, JSON.stringify(foot));
  check('the painted net is a net: a minority of the texture lit, not blank and not flooded', foot.a > 0.04 && foot.a < 0.3 && foot.b > 0.04 && foot.b < 0.3, JSON.stringify(foot));
  check('the pool floor carries the net as an emissive map, and it dims when the lights fail', foot.floor && foot.lit > 0.3 && foot.dim < foot.lit, JSON.stringify(foot));
  const ride = await high.page.evaluate(() => { const u = window.__underflow; u.beginSector(5); u.startRide(); u.setState({ health: 1e6 }); const R = window.__ride; R.s = 332; u.step(8);
    const s = R.causticStats(); return { ...s, canvas: !!s.canvas }; });
  check('on the raft at High the same painter runs, with no errors', ride.gpu && !ride.failed && ride.draws > 0 && high.errors.length === 0, JSON.stringify({ ride, errors: high.errors.slice(0, 3) }));
  await high.browser.close();
  const low = await open({ width: 640, height: 360 });
  await begin(low.page);
  const lo = await low.page.evaluate(() => { const u = window.__underflow; u.beginSector(1); u.startRide(); u.startExplore(); u.step(6); const s = window.__explore.causticStats(); return { tried: s.tried, draws: s.draws }; });
  check('at Low three.js is never started; the CPU-baked net stays', !lo.tried && lo.draws === 0, JSON.stringify(lo));
  finish(low.browser, [...high.errors, ...low.errors]);
})();
