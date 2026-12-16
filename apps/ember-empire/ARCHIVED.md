# Ember & Empire (archived)

Archived on 2026-12-16 at version 0.25.2-beta. Development is paused.

**What it is:** a 3D god sim inside Ludo. You make a small round planet, choose a species and a starting age, and watch thinking creatures live, build and advance from the Stone Age to the Modern age.

**Where it stopped:**
- Last build on the Beta channel was 0.25.2 ("People react to what they see"). It has since been taken off Beta and was never on main.
- Creature minds ran through Ludo's Worker (`worker/ember.js`, `/api/ember/*`) on the Cloak gateway at 70 calls a minute, with a local brain as fallback.
- The "donate an NVIDIA key" vault was built but never switched on: the `EMBER_VAULT_KEY` secret was never set on the ludo Worker.
- Not done yet: AI Lorekeeper and Shaper, sieges, a pop cap of 140, Chromebook support, a check on a real Mac.

**What's on this branch:** everything the game needs, in these places:
- `apps/ember-empire/`: the game, its own LGE copy, and its release notes.
- `games/ember-empire/`: store icon and art.
- `src/games.js`: the catalogue entry.
- `worker/ember.js`, plus small edits to `worker/index.js`, `worker/cloak.js` and `worker/README.md`: the minds route.
- `wrangler.jsonc`: the `EMBER_RL_*` rate limits.

The design doc is the Ember & Empire balance plan in Claude. Draft PR #61 was the working PR.

**To bring it back:** branch from this one, rebase onto the latest `beta`, and push to `beta`.
