// Entities from the Backrooms lore (ai/lore.js), beside the game's own. Smilers: only in the dark, a grin and eyes;
// staring provokes a rush that strikes; light (a blaster flash) dispels one; they come to whoever stands in the dark.
// Partygoers: in the party rooms and the kids' zone; they greet you with =) first, then run at you, and can be shot.
const { open, check, finish } = require('./lib.cjs');
(async () => {
  const { browser, page, errors } = await open({ width: 640, height: 360 });
  await page.click('#start-exp'); await page.click('#start');
  await page.waitForTimeout(600);
  await page.evaluate(() => { document.querySelector('#modal-body .choice')?.click(); document.querySelector('#modal-actions button')?.click(); });
  await page.waitForTimeout(300);
  const sm = await page.evaluate(() => { const u = window.__underflow;
    u.beginSector(4); u.startRide(); u.startExplore(); u.setState({ health: 100, drift: 0 }); u.sim(1);
    const E = window.__explore; E.blooms.forEach((b) => { b.active = false; }); E.darkForce = true;
    const face = (p) => { E.player.yaw = Math.atan2(-(p[0] - E.player.pos[0]), -(p[2] - E.player.pos[2])); E.player.pitch = -0.05; };
    const out = {};
    // Standing in the dark brings one.
    u.sim(150); out.came = E.smilers.filter((m) => m.active).length;
    E.smilers.forEach((m) => { m.active = false; });
    // Staring provokes it; it rushes and strikes.
    const p = E.player.pos, m = E.spawnSmiler([p[0] + 6, 0, p[2]]);
    face([m.pos[0], 1.6, m.pos[2]]); u.step(2);
    const h0 = u.state.health; let rushed = false;
    for (let k = 0; k < 150 && m.active; k++) { E.player.pos[0] = p[0]; E.player.pos[2] = p[2]; face([m.pos[0], 1.6, m.pos[2]]); u.step(1); if (m.state === 'rush') rushed = true; }
    out.stare = { rushed, gone: !m.active, hurt: h0 - u.state.health, alive: u.state.health > 0 };
    // A blaster flash dispels one.
    const m2 = E.spawnSmiler([p[0] + 5, 0, p[2] + 1]);
    const eye = [p[0], 1.6, p[2]], dir = (() => { const d = [m2.pos[0] - p[0], 0, m2.pos[2] + 0 - p[2]]; const l = Math.hypot(...d); return [d[0] / l, -0.02, d[2] / l]; })();
    E.shoot(eye, dir); u.sim(1);
    out.flash = { gone: !m2.active, caption: document.getElementById('caption').textContent };
    // Out of the dark, one never comes.
    E.darkForce = false; E.smilers.forEach((x) => { x.active = false; });
    u.sim(200); out.lit = E.smilers.filter((x) => x.active).length;
    out.ledger = /Smilers: in the dark/.test(localStorage.getItem('underflow-facility') || '');
    return out; });
  check('standing in the dark brings a Smiler: a grin and eyes', sm.came === 1, JSON.stringify(sm));
  check('staring at it provokes it: it rushes and strikes, hurting but not killing', sm.stare.rushed && sm.stare.gone && sm.stare.hurt >= 25 && sm.stare.alive, JSON.stringify(sm.stare));
  check('a blaster flash is light, and light dispels it', sm.flash.gone && /grin is gone/.test(sm.flash.caption), JSON.stringify(sm.flash));
  check('none come where it is lit; the crew learn the rule into the ledger', sm.lit === 0 && sm.ledger, JSON.stringify({ lit: sm.lit, ledger: sm.ledger }));

  const pg = await page.evaluate(() => { const u = window.__underflow;
    u.beginSector(3); u.startRide(); u.startExplore(); u.setState({ health: 100, drift: 0 }); u.sim(1);
    const E = window.__explore; E.blooms.forEach((b) => { b.active = false; });
    const out = { slots: E.partygoers.length };
    const p = E.player.pos, g = E.spawnPartygoer([p[0] + 5, 0, p[2]]);
    out.greet = { state: g.state, caption: document.getElementById('caption').textContent };
    const d0 = Math.hypot(g.pos[0] - p[0], g.pos[2] - p[2]);
    u.sim(30); out.stillGreeting = g.state === 'greet' && Math.abs(Math.hypot(g.pos[0] - p[0], g.pos[2] - p[2]) - d0) < 0.01;
    const h0 = u.state.health;
    u.sim(120); out.chase = { state: g.state, closer: Math.hypot(g.pos[0] - p[0], g.pos[2] - p[2]) < d0, hurt: h0 - u.state.health };
    // Shoot it down.
    for (let k = 0; k < 6 && g.active; k++) { const d = [g.pos[0] - E.player.pos[0], 0, g.pos[2] - E.player.pos[2]]; const l = Math.hypot(...d) || 1; E.shoot([E.player.pos[0], 1.1, E.player.pos[2]], [d[0] / l, 0, d[2] / l]); }
    out.down = !g.active;
    // The kids' zone: one turns up on its own after a while.
    E.partygoers.forEach((x) => { x.active = false; });
    u.sim(30 * 32); out.kids = E.partygoers.filter((x) => x.active).length;
    u.beginSector(1); u.startRide(); u.startExplore(); u.sim(1); out.leisureSlots = window.__explore.partygoers.length;
    return out; });
  check('Partygoers live in the kids\' zone and the party rooms only', pg.slots === 3 && pg.leisureSlots === 0, JSON.stringify(pg));
  check('a Partygoer greets you first with =) and does not move while it does', pg.greet.state === 'greet' && /=\)/.test(pg.greet.caption) && pg.stillGreeting, JSON.stringify(pg.greet));
  check('then it runs at you and strikes', pg.chase.state === 'chase' && pg.chase.closer && pg.chase.hurt >= 10, JSON.stringify(pg.chase));
  check('it can be shot down', pg.down, JSON.stringify(pg));
  check('in the Family Splash Zone one turns up on its own after a while', pg.kids >= 1, JSON.stringify(pg));
  await finish(browser, errors);
})();
