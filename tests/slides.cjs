// The park as a park (rides.js): every dock's reservation board posts its zone, and from the second attraction one
// wall holds a slide whose colour says where it lets you out. Each colour is ridden: blue by the raft, yellow back
// out of the same slide, red at the far end with something waiting, black in far dark water with Drift up. The crew
// who ride with you learn the rule, and the ledger keeps it.
const { open, check, finish } = require('./lib.cjs');
(async () => {
  const { browser, page, errors } = await open({ width: 640, height: 360 });
  await page.click('#start-exp'); await page.click('#start');
  await page.waitForTimeout(600);
  await page.evaluate(() => { document.querySelector('#modal-body .choice')?.click(); document.querySelector('#modal-actions button')?.click(); });
  await page.waitForTimeout(300);
  const out = await page.evaluate(() => { const u = window.__underflow, res = [];
    for (const i of [0, 1, 2, 3, 4]) {
      u.beginSector(i); u.startRide(); u.startExplore(); u.setState({ health: 1e6, drift: 0 }); u.sim(1);
      const E = window.__explore, S = E.slide;
      const r = { sector: i, board: /ZONE · /.test(E.expected.board?.text || ''), slide: !!S };
      if (S) {
        E.blooms.forEach((b) => { b.active = false; });
        // Walk up to it: the prompt names the colour.
        E.player.pos[0] = S.pos[0]; E.player.pos[2] = S.pos[2]; u.step(2);
        r.prompt = E.prompts.find((p) => /slide/.test(p)) || null;
        const before = { drift: u.state.drift, blooms: E.blooms.filter((b) => b.active).length };
        r.colour = E.rideSlide(); u.sim(2);
        const p = E.player.pos, dock = E.raftPos;
        r.toRaft = Math.hypot(p[0] - dock[0], p[2] - dock[2]);
        r.toMouth = Math.hypot(p[0] - S.pos[0], p[2] - S.pos[2]);
        r.water = E.isWater(...E.cellOf(p[0], p[2]));
        r.drift = u.state.drift - before.drift;
        r.blooms = E.blooms.filter((b) => b.active).length - before.blooms;
        r.parts = E.parts.filter((q) => /^Slide (tube|mouth)/.test(q.name)).length;
      }
      res.push(r);
    }
    return { res, ledger: localStorage.getItem('underflow-facility') || '' }; });
  const by = (c) => out.res.find((r) => r.colour === c);
  check('every dock posts its zone on the reservation board', out.res.every((r) => r.board), JSON.stringify(out.res.map((r) => r.board)));
  check('no slide in the first attraction; each later dock has one, a tube and a mouth in its colour, and the prompt names the colour', !out.res[0].slide && out.res.slice(1).every((r) => r.slide && r.parts === 2 && new RegExp(r.colour).test(r.prompt || '')), JSON.stringify(out.res.map((r) => [r.sector, r.colour, r.parts, r.prompt])));
  check('blue lets you out in the water by the raft', by('blue') && by('blue').water && by('blue').toRaft < 9, JSON.stringify(by('blue')));
  check('yellow lets you out of the slide you went into', by('yellow') && by('yellow').toMouth < 0.5, JSON.stringify(by('yellow')));
  check('red drops you at the far end with something waiting', by('red') && by('red').blooms >= 1 && by('red').toRaft > 10, JSON.stringify(by('red')));
  check('black drops you in far, dark water and Drift rises', by('black') && by('black').water && by('black').drift >= 10, JSON.stringify(by('black')));
  check('the crew who rode with you learn the rule, and the ledger keeps it', /Slides: the blue slides/.test(out.ledger) && /Slides: the black slides/.test(out.ledger), out.ledger.match(/Slides:[^"]*/g)?.join(' | ') || 'none');
  await finish(browser, errors);
})();
