# 0008 · Include the lore's entities beside the game's own

Supersedes the entity clause of [0007](0007-follow-the-lore.md).

## Context

0007 followed the Backrooms lore for the slides but kept its entities out: the party room held a Bloom, and the grins in the dark were scenery. The owner asked that the lore's entities be included as well as the game's own.

## Decision

Two of the lore's entities are in the game, on foot, beside the Blooms, the Undertow, the Lifeguard and the rest (`src/ai/lore.js`):

- **Smilers:** seen only as a glowing grin and eyes in the dark. Staring at one provokes it and it rushes you. Light dispels it (the work lamp, a working fixture, the flash of the blaster), and walking far enough away leaves it behind. It cannot be killed. They come to whoever has stood in the dark a while, from the third attraction on, and wait at the bottom of a pitch-black slide.
- **Partygoers:** yellow figures with a fixed smiling face (=)). They greet you and invite you to their party, then run at you. They can be shot down. Two wait in the party room at the bottom of a red or pink slide, and one turns up in the Family Splash Zone, the park's kids' zone.

They behave as the lore describes them, within the game's fair rules: each gives a warning before it hurts you (the grin before the rush, the invitation before the chase), and a strike hurts but never kills outright. Where the lore is silent the game chooses, and the code says so: how long the dark lasts before a Smiler comes, the strike damage, the Partygoer's three shots.

0007 still holds otherwise: the slides keep the lore's colours and meanings, nothing kills outright, and no lore text is copied.

## What is built

`tests/unit/lore.test.js` covers the rules; `tests/lore.cjs` covers them in the game (staring provokes a strike, a flash dispels, none come in the light, the greeting then the chase, shooting one down, the kids' zone); `tests/slides.cjs` checks the Smiler and the Partygoers at the slides. Nobody has played them; how they feel is not verified.

## What would change it

The owner asking for more of the lore's entities, or for any of these to be removed.
