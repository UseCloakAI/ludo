/* Update channels. Regular is what every player gets (main → ludo.usecloak.org). Beta is unreleased work that needs
   testing: the `beta` branch, built by Workers Builds to its own address (BETA_HOST). Nothing about Regular changes.

   The switch is Settings > System > Update Channel. It shows with ?dev (and always once this device is on Beta, so
   it can switch back). On Beta:
   - Ludo updates itself from BETA_HOST: same hash-checked install as any update, onto this computer, so the address
     stays the same and ?dev no longer swaps in main's files (sw.js).
   - Store apps built in this repo (apps/<id>/) come from BETA_HOST too, and any game with `beta: { url, mirrors }`
     in games.js installs that build instead (it skips the license gate: beta builds are public test builds).
     A game with `beta: { private: true }` keeps its beta build in Ludo's private bucket (games/<id>/beta.json)
     and comes through private delivery, for testers only (src/licenses.js).
   - Drafts (`draft: true` in games.js) show in the Store, as with ?dev.
   Every beta build has its own version (release + "+beta.<build>"), so each push shows up as an update.
   To put something on Beta: merge its branch into `beta`. Never into main until it's released. */
export const BETA_HOST = 'https://beta-ludo.weston07052010.workers.dev/';
const KEY = 'ludo.channel';
export const channel = () => { try { return localStorage.getItem(KEY) === 'beta' ? 'beta' : 'regular'; } catch { return 'regular'; } };
export function setChannel(c) { try { c === 'beta' ? localStorage.setItem(KEY, 'beta') : localStorage.removeItem(KEY); } catch {} }
// The beta address itself runs the beta build already: no switching there.
export const onBetaHost = () => location.origin === new URL(BETA_HOST).origin;
export const isBeta = () => channel() === 'beta' && !onBetaHost();
// ?dev, localhost, or already on Beta: the switch is shown
export const canSwitch = () => !onBetaHost() && (isBeta() || /^(localhost|127\.0\.0\.1)$/.test(location.hostname) || new URLSearchParams(location.search).has('dev'));
// Where a game or app comes from on Beta (null: its regular build)
export const betaSource = (g) => isBeta() && g.beta?.url ? { url: g.beta.url, mirrors: g.beta.mirrors || [] } : null;
