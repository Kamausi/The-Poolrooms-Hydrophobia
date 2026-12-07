// Entities from Backrooms community lore, beside the game's own (Blooms, the Undertow, the Lifeguard and the rest).
// They behave as the lore describes them, within this game's fair rules: every one gives a warning first, and
// nothing kills outright.
//
// Smilers: live in darkness and are seen only as a glowing grin and eyes. Staring at one provokes it, and it rushes
// you; light drives it off (your work lamp, a lit fixture, the flash of the blaster), and walking calmly away from it
// leaves it behind. It cannot be killed, only dispelled. Here they come to you when you have stood in the dark a
// while, from the third attraction on, and at the bottom of a pitch-black slide.
//
// Partygoers: from Level Fun, behind the red and pink slides. Yellow figures with a fixed smiling face (=)) who greet
// you like guests at a party and invite you to it, then run at you. They can be shot down. Here they wait in the party
// room at the bottom of a red or pink slide, and one turns up in the Family Splash Zone, the park's kids' zone.
//
// Following the lore's behaviour; no lore text is used. Pure and unit-tested.

export const SMILER = {
  from: 2,       // first attraction (by index) where they come: the dark has to mean something first
  darkFor: 4,    // seconds you have stood in the dark before one shows itself
  cool: 45,      // seconds after one is gone before another can come
  stare: 2.5,    // seconds of looking straight at it that provoke it
  cone: 0.3,     // how straight (radians) counts as staring
  rush: 5.5,     // how fast it comes when provoked (m/s)
  reach: 1.1,    // close enough to strike
  damage: 30,    // what a strike costs; never all of it
  lose: 18,      // walk this far from it and it is left behind
};

/**
 * One step of a Smiler. `s` is { state: 'watch' | 'rush' | 'gone', stared }. Inputs: `dark` (is it still dark
 * where it is), `lit` (light reached it this step: a lamp, a fixture, a blaster flash), `angle` (between where you
 * look and it), `dist` (to you). Returns the next { state, stared, event } where event is null, 'provoked',
 * 'dispelled', 'left' or 'strike'.
 */
export function smilerStep(s, { dt, dark, lit, angle, dist }) {
  if (s.state === 'gone') return { ...s, event: null };
  if (lit || !dark) return { ...s, state: 'gone', event: 'dispelled' };
  if (s.state === 'rush') {
    if (dist <= SMILER.reach) return { ...s, state: 'gone', event: 'strike' };
    return { ...s, event: null };
  }
  if (dist > SMILER.lose) return { ...s, state: 'gone', event: 'left' };
  // Staring builds; looking away lets it drain, slowly. It is the looking that it answers.
  const stared = angle < SMILER.cone ? s.stared + dt : Math.max(0, s.stared - dt * 0.5);
  if (stared >= SMILER.stare) return { ...s, state: 'rush', stared, event: 'provoked' };
  return { ...s, stared, event: null };
}

/** May a Smiler come now? */
export const smilerMay = ({ sectorIndex, darkT, active, cool }) => sectorIndex >= SMILER.from && darkT >= SMILER.darkFor && !active && cool <= 0;

export const PARTYGOER = {
  greet: 3,      // seconds it stands and invites you before it runs (the warning)
  speed: 3.4,    // running at you (m/s): a little slower than you can run
  reach: 1.2,
  damage: 12,    // per strike
  every: 1.2,    // seconds between strikes
  hp: 3,         // shots to put one down
  kidsAfter: 30, // seconds into a Family Splash Zone dock before one turns up
};

/** What a Partygoer says when it greets you. */
export const PARTY_LINES = ['Hey! You came! Do you want to come to my party? =)', 'Everyone is here. You should come too. =)', 'We saved you a seat. =)'];

/**
 * One step of a Partygoer. `p` is { state: 'greet' | 'chase' | 'down', t, hitCool, hp }. Returns the next one with
 * `event`: null, 'chase' (it stopped greeting) or 'strike'.
 */
export function partyStep(p, { dt, dist }) {
  if (p.state === 'down') return { ...p, event: null };
  const t = p.t + dt, hitCool = Math.max(0, p.hitCool - dt);
  if (p.state === 'greet') return t >= PARTYGOER.greet ? { ...p, t, hitCool, state: 'chase', event: 'chase' } : { ...p, t, hitCool, event: null };
  if (dist <= PARTYGOER.reach && hitCool <= 0) return { ...p, t, hitCool: PARTYGOER.every, event: 'strike' };
  return { ...p, t, hitCool, event: null };
}

/** A shot that lands on a Partygoer: returns the next one, `down` when it has taken its last. */
export function partyShot(p, damage = 1) {
  const hp = p.hp - damage;
  return { ...p, hp, state: hp <= 0 ? 'down' : p.state === 'greet' ? 'chase' : p.state };
}

/** Where Partygoers come: the party room at the bottom of a red or pink slide, and the park's kids' zone. */
export const partyHere = ({ zone, slideKind }) => slideKind === 'party' || zone === 'kids';

/** What the crew learn, the first time they see each (into the ledger's behaviours). */
export const LORE_RULE = {
  smiler: 'Smilers: in the dark, a grin and eyes. Don\'t stare at it. Light drives it off; it can\'t be killed',
  partygoer: 'Partygoers: yellow, smiling, they invite you to a party and then run at you. They can be shot down',
};
