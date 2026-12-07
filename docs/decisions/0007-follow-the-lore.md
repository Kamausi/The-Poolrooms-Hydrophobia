# 0007 · Follow the Backrooms lore where the game uses it

The entity clause below is superseded by [0008](0008-lore-entities.md): the lore's Smilers and Partygoers are now in the game.

## Context

The game is set in the Poolrooms, a place from Backrooms community writing. When a feature comes from that lore (the colour-coded slides were the first), an early version invented its own meanings. The owner asked that the game follow the lore rather than make up its own, unless that is necessary.

## Decision

Where a feature comes from the lore, follow the lore: the slides keep the lore's colours and what they mean (blue safe, back to ordinary water; yellow back to the start; red and pink a party-room trap; pitch-black grins in the dark; black-and-white a dead end, which the lore says may be worse; impossible looping tubes). Invent only where the lore is silent or the game needs it, and say so in the code and the docs (for example: the looping tube's plain white fibreglass, because the lore gives it no colour).

Two places still depart from the lore, and the docs name them:

- **The lore's entities are not added as creatures.** The party room holds a Bloom, not Partygoers; the grins in the dark are scenery, not Smilers. `docs/STORY_AND_LORE.md` says the game's entities are original; adding the lore's would change that and is a separate decision.
- **Nothing kills outright.** The lore says a black-and-white slide may be fatal; here it is a dead end that hurts (25 health) and never kills, because the game's fair rules give every danger a warning and a way out.

No lore text is copied: the rules are described in the game's own words, and the sources are listed in `docs/GAME_DESIGN.md`.

## What would change it

The owner deciding that the lore's entities belong in the game, or that a slide may kill.
