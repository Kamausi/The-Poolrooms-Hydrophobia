// The raft's arcade layer: a line of service tokens draws the line and pays FULL LINE when all are taken;
// the facility's drops (double flow, full cell, max pressure, system purge) do what they say when driven
// through or shot; the Attendant offers one optional assessment a sector and pays when it is passed.
const { open, newCampaign, check, finish } = require('./lib.cjs');
(async () => {
  const { browser, page, errors } = await open({ width: 800, height: 450 });
  await newCampaign(page);
  const ride = () => page.evaluate(() => { const u = window.__underflow; u.beginSector(0); u.startRide(); u.setState({ health: 1e6, drift: 0 }); u.step(30); return true; });
  await ride();
  let r = await page.evaluate(() => { const u = window.__underflow, R = window.__ride; R.tokenCool = 0; u.step(2);
    const n = R.tokens.filter((t) => t.active).length; const credit0 = u.state.credit || 0, lines0 = u.state.tally.awards.line || 0;
    for (let k = 0; k < 900 && R.tokens.some((t) => t.active); k++) { const next = R.tokens.filter((t) => t.active).sort((a, b) => a.s - b.s)[0]; if (next) R.offset = next.lane; u.setState({ health: 1e6, drift: 0, sitting: false }); u.step(1); }
    return { n, credit: (u.state.credit || 0) - credit0, lines: (u.state.tally.awards.line || 0) - lines0 }; });
  check('a token line appears, and taking all of it is a FULL LINE', r.n === 7 && r.lines === 1 && r.credit >= 35, JSON.stringify(r));

  r = await page.evaluate(() => { const u = window.__underflow, R = window.__ride; const out = {};
    R.spawnDrop('double'); u.step(1); out.active = R.drop.active; out.shot = R.hitTarget('drop'); out.doubleT = u.state.doubleT;
    const s0 = u.state.score, f = u.state.flow; u.events.score(100, 'ENTITY DISPERSED'); out.paid = u.state.score - s0; out.expected = Math.round(100 * f * 2 / 5) * 5;
    u.setState({ chambers: { left: 40, right: 100, bow: 55, stern: 100 } }); R.spawnDrop('pressure'); R.hitTarget('drop'); out.left = u.state.chambers.left; out.bow = u.state.chambers.bow;
    u.setState({ charge: 1, cells: 0 }); R.spawnDrop('cell'); R.hitTarget('drop'); out.charge = u.state.charge >= u.state.maxCharge; out.cells = u.state.cells;
    const live = R.blooms.filter((b) => !b.active).slice(0, 3); for (const b of live) Object.assign(b, { active: true, dying: 0, hp: 2, pos: [R.eye[0], R.eye[1], R.eye[2] - 6] }); out.before = R.blooms.filter((b) => b.active && !b.dying).length;
    R.spawnDrop('purge'); R.hitTarget('drop'); out.after = R.blooms.filter((b) => b.active && !b.dying).length;
    return out; });
  check('DOUBLE FLOW pays twice; MAX PRESSURE fills the chambers; FULL CELL tops up the tool', r.active && r.shot && r.doubleT > 25 && r.paid === r.expected && r.left === 100 && r.bow === 100 && r.charge && r.cells === 1, JSON.stringify(r));
  check('SYSTEM PURGE clears what is in the channel', r.before >= 3 && r.after === 0, JSON.stringify({ before: r.before, after: r.after }));

  await ride();
  r = await page.evaluate(() => { const u = window.__underflow, R = window.__ride; u.setState({ assessed: {}, flow: 1 }); R.assessAt = 0; u.step(3);
    const a = R.assess; if (!a) return { none: true };
    const credit0 = u.state.credit || 0, s0 = u.state.score;
    // Whatever was asked, do it.
    if (a.id === 'flow') u.setState({ flow: 3.2 });
    else if (a.id === 'lines') { u.events.award('gate'); u.events.award('gate'); }
    else { for (let k = 0; k < 600 && !a.done; k++) { u.setState({ health: 1e6, drift: 0, sitting: false, raft: 100, chambers: { left: 100, right: 100, bow: 100, stern: 100 } }); u.step(15); } }
    u.step(3);
    return { id: a.id, done: a.done, credit: (u.state.credit || 0) - credit0, score: u.state.score - s0, once: !!u.state.assessed[u.state.sectorKey] }; });
  check('the Attendant offers one assessment a sector and pays when it is passed', !r.none && r.done && r.credit >= 150 && r.score >= 1500 && r.once, JSON.stringify(r));
  r = await page.evaluate(() => { const u = window.__underflow, R = window.__ride; u.setState({ health: 1e6 });
    for (const b of R.blooms) b.active = false; u.step(2); const none = R.wedges.length;
    const put = (ds) => { const b = R.blooms.find((x) => !x.active); Object.assign(b, { active: true, dying: 0, hp: 5, noticed: true, flinch: 0, pos: R.track.lateral(R.s + ds, R.offset, 0.6) }); return b; };
    const back = put(-5); u.step(1); const w = R.wedges.slice(); const shown = [...document.querySelectorAll('#wedges i')].filter((x) => !x.hidden).length;
    back.active = false; R.padAssist = true; put(7); u.step(1); const fr = R.aimFriction; R.padAssist = false;
    for (const b of R.blooms) b.active = false; u.step(1);
    return { none, n: w.length, behind: w[0]?.behind, y: w[0]?.y, shown, fr, cleared: [...document.querySelectorAll('#wedges i')].filter((x) => !x.hidden).length }; });
  check('a Bloom behind the raft gets a marker on the rim; one ahead does not, and slows a controller\'s reticle over it', r.none === 0 && r.n === 1 && r.behind && r.y < 0 && r.shown === 1 && r.fr < 1 && r.cleared === 0, JSON.stringify(r));
  r = await page.evaluate(() => { const u = window.__underflow, R = window.__ride; u.setState({ health: 1e6 });
    for (const b of R.blooms) b.active = false; for (const s of R.shots) s.active = false; u.step(1);
    const sh = R.shots[0]; Object.assign(sh, { active: true, reflect: false, t: 0, from: null, pos: R.track.lateral(R.s - 6, R.offset, 1) }); u.step(1);
    const w = R.wedges.slice(); sh.active = false; u.step(1);
    return { n: w.length, behind: w[0]?.behind, after: R.wedges.length }; });
  check('something thrown from behind the raft gets a rim marker until it is gone', r.n === 1 && r.behind && r.after === 0, JSON.stringify(r));
  r = await page.evaluate(() => { const u = window.__underflow; u.beginSector(0); u.startRide(); u.setState({ health: 1e6 }); u.step(3); const R = window.__ride;
    const far = { cols: R.room.columns.filter((c) => c.matrix[13] > -100).length, arch: R.room.arch.matrix[13] > -100 };
    const wide = R.track.rooms.find((x) => x.sec.half >= 5 && !x.sec.sky && x.sec.length >= 16); if (!wide) return { none: true };
    R.s = wide.s0 - 8; u.setState({ health: 1e6 }); u.step(2);
    const cols = R.room.columns.filter((c) => c.matrix[13] > -100);
    const F = { dx: Math.sin(wide.yaw), dz: Math.cos(wide.yaw) };
    // Every column is against a side wall: its distance across the room from the centre line is near the half width.
    const across = cols.map((c) => Math.abs(-(c.matrix[12] - wide.origin[0]) * F.dz + (c.matrix[14] - wide.origin[2]) * F.dx));
    return { far, n: cols.length, plan: R.scenery.columns, arch: R.scenery.arch, archShown: R.room.arch.matrix[13] > -100, half: wide.sec.half, minAcross: Math.min(...across), height: wide.sec.height }; });
  check('a wide room on the route has a colonnade against its walls and a tiled arch over its mouth; the channel before it has neither', !r.none && r.far.cols === 0 && !r.far.arch && r.n === r.plan && r.n >= 2 && r.minAcross > r.half - 1.2 && r.arch > 0 && r.arch < r.height && r.archShown, JSON.stringify(r));
  r = await page.evaluate(() => { const u = window.__underflow, R = window.__ride;
    const wide = R.track.rooms.find((x) => x.sec.half >= 5 && !x.sec.sky && x.sec.length >= 20 && x.sec.height >= 7); if (!wide) return { none: true };
    R.s = wide.s0 + 2; u.setState({ health: 1e6 }); u.step(1);
    const m = R.room.overpass.matrix, len = Math.hypot(m[4], m[5], m[6]), rad = Math.hypot(m[0], m[1], m[2]);
    const ends = [-0.5, 0.5].map((k) => [m[12] + m[4] * k, m[13] + m[5] * k, m[14] + m[6] * k]);
    const water = wide.origin[1];
    const across = ends.map((e) => -(e[0] - wide.origin[0]) * Math.cos(wide.yaw) + (e[2] - wide.origin[2]) * Math.sin(wide.yaw));
    return { colour: R.scenery.overpass, mat: R.room.overpass.material.color.map((x) => +x.toFixed(3)), len, rad, low: Math.min(...ends.map((e) => e[1])) - water - rad, across: across.map((x) => +x.toFixed(2)), half: wide.sec.half }; });
  check('a big room on the route has a slide tube crossing high overhead, wall to wall, in one of the lore\'s colours, clear of the raft', !r.none && !!r.colour && r.len > r.half * 2 && r.low > 3.5 && Math.min(...r.across) < -r.half && Math.max(...r.across) > r.half && ['blue', 'yellow', 'red', 'black', 'blackwhite', 'loop', 'pink'].includes(r.colour) && r.mat.join() !== '0.25,0.55,0.7', JSON.stringify(r));
  r = await page.evaluate(() => { const u = window.__underflow; u.beginSector(4); u.startRide(); u.setState({ health: 1e6 }); u.step(3); const R = window.__ride;
    const tube = R.track.ranges.find((x) => x.sec.round && x.s0 < 5); if (!tube) return { none: true };
    R.s = tube.s0 + 20; u.step(2);
    const shown = (p) => p.matrix[13] > -100 && Math.hypot(p.matrix[0], p.matrix[1], p.matrix[2]) > 0.01;
    const segs = R.parts.filter((p) => /^Bore \d+$/.test(p.name) && shown(p));
    const flat = R.parts.filter((p) => /^(Wall [LR]|Ceiling) \d+$/.test(p.name) && shown(p) && Math.hypot(p.matrix[12] - R.eye[0], p.matrix[14] - R.eye[2]) < 12);
    const b = segs[0]?.matrix; const r = b ? Math.hypot(b[0], b[1], b[2]) : 0;
    return { type: tube.sec.type, bores: segs.length, flatNear: flat.length, r, half: tube.sec.half, height: tube.sec.height }; });
  check('a pressure tube is a round tiled bore: the circle meets the water at the channel edges and the crown at its height, with no flat walls or ceiling', !r.none && r.bores >= 3 && r.flatNear === 0 && r.r > r.half && r.r < r.height, JSON.stringify(r));
  // Pilasters (planPilasters in poolrooms.js): a pair half sunk in the walls of every other segment of a plain channel,
  // standing proud of the tile; none in a round bore.
  r = await page.evaluate(() => { const u = window.__underflow; let R = window.__ride;
    const shown = (p) => p.matrix[13] > -100 && Math.hypot(p.matrix[4], p.matrix[5], p.matrix[6]) > 0.01;
    const near = (p) => Math.hypot(p.matrix[12] - R.eye[0], p.matrix[14] - R.eye[2]) < 30;
    const bore = R.parts.filter((p) => /^Pilaster [LR]\d+$/.test(p.name) && shown(p) && near(p)).length;
    u.beginSector(0); u.startRide(); u.setState({ health: 1e6 }); R = window.__ride;
    const ch = R.track.ranges.find((x) => x.sec.type === 'channel'); if (!ch) return { none: true };
    R.s = ch.s0 + 20; u.step(2);
    const pil = R.parts.filter((p) => /^Pilaster [LR]\d+$/.test(p.name) && shown(p) && near(p));
    const walls = R.parts.filter((p) => /^Wall [LR]\d+$/.test(p.name) && shown(p));
    // How far each stands out from its wall's inner face, across the channel: the wall slab is 0.6 thick.
    const proud = pil.map((p) => { const i = p.name.match(/\d+$/)[0], w = walls.find((q) => q.name === `Wall ${p.name[9]}${i}`);
      if (!w) return null; const ax = [w.matrix[0], w.matrix[2]], t = Math.hypot(...ax), d = Math.abs(((p.matrix[12] - w.matrix[12]) * ax[0] + (p.matrix[14] - w.matrix[14]) * ax[1]) / t);
      return +(Math.hypot(p.matrix[0], p.matrix[1], p.matrix[2]) - (0.3 - d)).toFixed(2); }).filter((x) => x != null);
    return { bore, n: pil.length, proud, scenery: R.parts.filter((p) => p.name === 'Pilaster L0')[0]?.geometry === R.room.columns[0].geometry }; });
  check('a plain channel has pilasters in pairs half sunk in its walls, standing proud of the tile; a round bore has none', !r.none && r.bore === 0 && r.n >= 4 && r.n % 2 === 0 && r.proud.length >= 2 && r.proud.every((x) => x > 0.25 && x < 0.5) && r.scenery, JSON.stringify(r));
  await finish(browser, errors);
})();
