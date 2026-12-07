// The park as a park (rides.js): every dock's reservation board posts its zone, and from the second attraction one
// wall holds a slide whose colour says where it leads, after the Poolrooms lore. Each kind is ridden: blue (safe) to
// the channel water by the raft; yellow (reset) back to the mooring you arrived at; red and pink (party room) at the
// far end with balloons and something waiting; pitch-black into far dark water with a Smiler in it (ai/lore.js) and Drift up;
// black-and-white (dead end) back out of the mouth, hurt but alive; the unpainted loop out of the same mouth. The crew
// who ride with you learn the rule, and the ledger keeps it.
const { open, check, finish } = require('./lib.cjs');
(async () => {
  const { browser, page, errors } = await open({ width: 640, height: 360 });
  await page.click('#start-exp'); await page.click('#start');
  await page.waitForTimeout(600);
  await page.evaluate(() => { document.querySelector('#modal-body .choice')?.click(); document.querySelector('#modal-actions button')?.click(); });
  await page.waitForTimeout(300);
  const out = await page.evaluate(() => { const u = window.__underflow, res = [];
    for (const i of [0, 1, 2, 3, 4, 5, 6, 7]) {
      u.beginSector(i); u.startRide(); u.startExplore(); u.setState({ health: 100, drift: 0 }); u.sim(1);
      const E = window.__explore, S = E.slide;
      const r = { sector: i, board: /ZONE · /.test(E.expected.board?.text || ''), slide: !!S };
      if (S) {
        E.blooms.forEach((b) => { b.active = false; });
        const start = [...E.player.pos];
        E.player.pos[0] = S.pos[0]; E.player.pos[2] = S.pos[2]; u.step(2);
        r.prompt = E.prompts.find((p) => /slide/.test(p)) || null;
        const before = { drift: u.state.drift, health: u.state.health, blooms: E.blooms.filter((b) => b.active).length };
        r.colour = E.rideSlide(); r.kind = S.kind; u.sim(2);
        const p = E.player.pos;
        r.toRaft = Math.hypot(p[0] - E.raftPos[0], p[2] - E.raftPos[2]);
        r.toMouth = Math.hypot(p[0] - S.pos[0], p[2] - S.pos[2]);
        r.toStart = Math.hypot(p[0] - start[0], p[2] - start[2]);
        r.water = E.isWater(...E.cellOf(p[0], p[2]));
        r.drift = u.state.drift - before.drift;
        r.hurt = before.health - u.state.health; r.alive = u.state.health > 0;
        r.blooms = E.blooms.filter((b) => b.active).length - before.blooms;
        r.balloons = E.parts.filter((q) => /^Slide balloon/.test(q.name) && Math.abs(q.matrix[0]) > 0.01).length;
        r.smilers = E.smilers.filter((m) => m.active).length; r.partygoers = E.partygoers.filter((g) => g.active).length; E.smilers.forEach((m) => { m.active = false; }); E.partygoers.forEach((g) => { g.active = false; });
        r.bands = E.parts.filter((q) => /^Slide tube band/.test(q.name)).length;
        r.loop = E.parts.filter((q) => q.name === 'Slide loop').length;
      }
      res.push(r);
    }
    return { res, ledger: localStorage.getItem('underflow-facility') || '' }; });
  const by = (k) => out.res.find((r) => r.kind === k);
  check('every dock posts its zone on the reservation board', out.res.every((r) => r.board), JSON.stringify(out.res.map((r) => r.board)));
  check('no slide in the first attraction; each later dock has one, and the prompt names its colour', !out.res[0].slide && out.res.slice(1).every((r) => r.slide && /slide · no destination posted/.test(r.prompt || '')), JSON.stringify(out.res.map((r) => [r.sector, r.colour, r.prompt])));
  check('blue is safe: it lets you out in the channel water by the raft', by('safe')?.water && by('safe').toRaft < 9, JSON.stringify(by('safe')));
  check('yellow sends you back to the start: the mooring where you arrived', by('reset') && by('reset').toStart < 0.5, JSON.stringify(by('reset')));
  check('red and pink end in a party room at the far end: balloons, and Partygoers waiting', out.res.filter((r) => r.kind === 'party').length === 2 && out.res.filter((r) => r.kind === 'party').every((r) => r.balloons === 3 && r.partygoers === 2 && r.toRaft > 10), JSON.stringify(out.res.filter((r) => r.kind === 'party')));
  check('pitch-black ends in far dark water with a Smiler in the dark, and Drift rises', by('dark')?.water && by('dark').smilers === 1 && by('dark').drift >= 10, JSON.stringify(by('dark')));
  check('black-and-white is a dead end: banded tube, back out of the mouth, hurt but alive', by('deadend') && by('deadend').bands === 8 && by('deadend').toMouth < 0.5 && by('deadend').hurt >= 20 && by('deadend').alive, JSON.stringify(by('deadend')));
  check('the unpainted tube loops with no supports and lets you out of the same mouth', by('loop') && by('loop').loop === 1 && by('loop').toMouth < 0.5, JSON.stringify(by('loop')));
  check('the crew who rode with you learn the rule, and the ledger keeps it', /Slides: the blue slides are safe/.test(out.ledger) && /Slides: the black-and-white slides are dead ends/.test(out.ledger), out.ledger.match(/Slides:[^"]*/g)?.join(' | ') || 'none');
  await finish(browser, errors);
})();
