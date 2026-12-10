// The architectural credibility rules on foot (src/architecture.js): every pool in the dock has main drains in its
// floor, and every machine that works the water has a service pipe run from it to the pool it serves.
const { open, check, finish } = require('./lib.cjs');
(async () => {
  const { browser, page, errors } = await open({ width: 640, height: 360 });
  await page.click('#start-exp'); await page.click('#start');
  await page.waitForTimeout(600);
  await page.evaluate(() => { document.querySelector('#modal-body .choice')?.click(); document.querySelector('#modal-actions button')?.click(); });
  await page.waitForTimeout(300);
  const out = await page.evaluate(() => { const u = window.__underflow, res = [];
    for (const i of [0, 3, 5, 7]) {
      u.beginSector(i); u.startRide(); u.startExplore(); u.sim(1);
      const E = window.__explore, names = E.parts.map((p) => p.name);
      const machines = E.rows.join('').split('').filter((c) => 'SCQo'.includes(c)).length;
      const pipes = names.filter((n) => n.startsWith('Service pipe')).length;
      const runs = E.pipeRuns.length;
      // Every pipe end at the water is over a pool edge: the last cell of each run borders water.
      const edges = E.pipeRuns.every(({ run }) => { const [x, z] = run[run.length - 1]; return [[1, 0], [-1, 0], [0, 1], [0, -1], [0, 0]].some(([dx, dz]) => '~ulrfo'.includes(E.rows[z + dz]?.[x + dx])); });
      const drains = names.filter((n) => n.startsWith('Main drain')).length;
      const lines = names.filter((n) => n.startsWith('Service line')).length, staff = names.filter((n) => n.startsWith('Sign STAFF ONLY')).length;
      res.push({ sector: i, machines, runs, pipes, edges, drains, models: E.models().length > 0, lines, serviceEdges: E.service.edges.length, staff, plant: E.service.cells.length });
    }
    return res; });
  check('every machine that works the water has a service pipe run to the pool it serves', out.every((r) => r.runs === r.machines && r.pipes >= r.runs * 2 && r.edges), JSON.stringify(out));
  check('every dock with pools has main drains in their floors (when the drain model is loaded)', out.every((r) => !r.models || r.drains > 0), JSON.stringify(out));
  check('the plant around each machine is marked off: a yellow line on every edge onto public floor, and a STAFF ONLY sign', out.every((r) => r.lines === r.serviceEdges && r.lines > 0 && r.staff >= 1 && r.plant > 0), JSON.stringify(out.map((r) => ({ s: r.sector, lines: r.lines, edges: r.serviceEdges, staff: r.staff, plant: r.plant }))));
  // Entry steps: every pool big enough to wade has a flight of tiled steps with a steel rail either side, and you
  // stand on them as you climb out.
  const steps = await page.evaluate(() => { const u = window.__underflow, res = [];
    for (let i = 0; i < 8; i++) {
      u.beginSector(i); u.startRide(); u.startExplore(); u.sim(1);
      const E = window.__explore, names = E.parts.map((p) => p.name);
      const flights = E.entrySteps.length;
      const treads = names.filter((n) => n.startsWith('Entry step')).length, rails = names.filter((n) => n.startsWith('Step rail')).length;
      let footing = null;
      if (flights) {
        const { at: [x, z], deck: [dx, dz] } = E.entrySteps[0], c = E.center(x, z);
        const edge = [c[0] + dx * 2, c[2] + dz * 2];
        footing = [0.2, 0.6, 1.2, 2.5].map((d) => +E.stepTop([edge[0] - dx * d, 0, edge[1] - dz * d]).toFixed(2));
        const onDeck = E.rows[z + dz][x + dx];
        res.push({ sector: i, flights, treads, rails, footing, onDeck, ladderClash: E.lifeguard?.ladders?.some((l) => Math.hypot(l.stand[0] - (c[0] + dx * 4), l.stand[2] - (c[2] + dz * 4)) < 1) || false });
      } else res.push({ sector: i, flights, treads, rails });
    }
    return res; });
  check('every wadeable pool has tiled entry steps from the deck with a steel handrail either side', steps.some((r) => r.flights > 0) && steps.every((r) => r.treads === r.flights * 2 && r.rails === r.flights * 8), JSON.stringify(steps));
  check('your footing follows the steps: the upper tread, the lower, then the pool floor', steps.filter((r) => r.footing).every((r) => r.footing[0] === -0.2 && r.footing[1] === -0.42 && r.footing[2] < -1 && r.footing[3] < -1 && r.onDeck === '.' && !r.ladderClash), JSON.stringify(steps));
  // Rounded pool corners (poolrooms.js): where a pool's two edges meet the deck, the deck curves round into the pool,
  // the straight ledges and lips stop where the curve starts, and you stand on the curve at deck level.
  const round = await page.evaluate(() => { const u = window.__underflow, res = [];
    for (let i = 0; i < 8; i++) {
      u.beginSector(i); u.startRide(); u.startExplore(); u.setState({ health: 1e6 }); u.sim(1);
      const E = window.__explore, names = E.parts.map((p) => p.name), corners = E.poolCorners(), R = E.cornerR;
      const walls = names.filter((n) => n.startsWith('Corner wall')).length, caps = names.filter((n) => n.startsWith('Corner cap')).length;
      const shapes = new Set(E.parts.filter((p) => /^Corner (wall|cap)/.test(p.name)).map((p) => p.geometry)).size;
      if (!corners.length) { res.push({ sector: i, corners: 0, walls, caps }); continue; }
      const k = corners[0], cx = (k.x + 0.5 + k.a / 2) * 4, cz = (k.z + 0.5 + k.c / 2) * 4;
      // The ledge along the corner's x-facing edge is cut to 4 - r (or 4 - 2r when both its ends are rounded).
      const ledge = E.parts.find((p) => p.name === `Ledge ${k.x},${k.z},${k.a},0`), len = ledge && Math.hypot(ledge.matrix[8], ledge.matrix[9], ledge.matrix[10]);
      // Your footing: deck level on the curve; beyond it the pool floor (deep water keeps you at the surface, 0).
      const stand = (dx, dz) => { E.player.pos = [cx - k.a * dx, 0, cz - k.c * dz]; u.sim(40); return { floor: +E.player.floor.toFixed(2), wet: E.inWaterAt(E.player.pos[0], E.player.pos[2]) }; };
      const deep = E.floorTop(k.x, k.z) < -1, curve = stand(0.12, 0.12), pool = stand(R * 1.2, R * 1.2);
      const onCurve = curve.floor, inPool = deep ? -1 : pool.floor, dry = !curve.wet && (pool.wet || !E.isWater(k.x, k.z)); // deep 'x' water is not entered
      const steps = E.entrySteps.filter(({ at: [x, z], deck: [dx, dz] }) => corners.some((q) => q.x === x && q.z === z && ((dx === q.a && dz === 0) || (dx === 0 && dz === q.c)))).length;
      res.push({ sector: i, corners: corners.length, walls, caps, shapes, len: +len.toFixed(2), onCurve, inPool, dry, deep, steps });
    }
    return res; });
  check('pool corners are rounded: a curved tiled wall and a coping cap at each, two shared shapes, the straight ledge cut back to the curve', round.some((r) => r.corners > 0) && round.every((r) => r.walls === r.corners && r.caps === r.corners && (!r.corners || (r.shapes === 2 && (Math.abs(r.len - 3.1) < 0.01 || Math.abs(r.len - 2.2) < 0.01) && r.steps === 0))), JSON.stringify(round));
  check('you stand on a rounded corner at deck level and out of the water, and are in the pool beyond the curve', round.filter((r) => r.corners).every((r) => Math.abs(r.onCurve) < 0.05 && r.inPool < -0.3 && r.dry), JSON.stringify(round));
  await finish(browser, errors);
})();
