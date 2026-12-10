# Decisions

Short records of choices that shape the code: what was decided, why, and what would change it. Add one when a choice would surprise someone reading the code later. Number them in order; never rewrite an old one, supersede it.

| # | Decision |
|---|---|
| [0001](0001-engine.md) | Stay on 67js until a measured bottleneck says otherwise |
| [0002](0002-synthesised-audio.md) | All sound is synthesised until there is a sound team (superseded by 0005) |
| [0003](0003-rule-based-authoring.md) | Between-expedition authoring is deterministic and rule-based, not generated live |
| [0004](0004-ai-crew-before-netcode.md) | Single player with an AI crew before online play |
| [0005](0005-recorded-sound.md) | Recorded sound where a free recording fits, synthesis everywhere else |
| [0006](0006-engineering-foundation.md) | Keep 67js; fix CI, add unit tests and type checking first; workers, WASM and a server only when measured or needed |
| [0007](0007-follow-the-lore.md) | Where a feature comes from the Backrooms lore, follow the lore; invent only where it is silent; its entities are not added without a decision (superseded by 0008) |
| [0008](0008-lore-entities.md) | Include the lore's Smilers and Partygoers beside the game's own entities, within the fair rules |
| [0009](0009-three-alongside-67js.md) | three.js runs only offscreen, for GPU work 67js cannot express (today the animated caustics); 67js stays the renderer |
