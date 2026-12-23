// Browser probe for locked recordings. Run without Playwright's focus emulation.
// The caller collects trace events and chooses whether to open another tab.
import { QueueMix } from '../../apps/encore/queue-mix.js';
import { EncorePlayer } from '../../apps/encore/player.js';

export async function playlist(entries, genre, mode, report, background) {
  const player = new EncorePlayer();
  const ctx = player._ensureContext();
  const queue = new QueueMix(player, entries.map(entry => ({ entry, curated: true })), genre, () => {}, mode);
  // End at the last song. Suppress only speculative and end-of-list discovery.
  queue.discover = null;
  queue.research = async function* () {};
  const log = event => report({
    event, visibility: document.visibilityState, state: ctx.state, time: ctx.currentTime,
    position: queue.pos, songTime: queue.deck?.track && queue.deck.pos(),
    events: queue.events.map(e => e.plan?.type || e.kind), status: queue.status,
  });
  document.addEventListener('visibilitychange', () => log('visibility'));
  ctx.addEventListener('statechange', () => log('context'));
  queue.addEventListener('change', () => log('queue'));
  await queue.start();
  log('start');
  if (background) window.open('about:blank', '_blank');
  const timer = setInterval(() => {
    log(queue.running ? 'tick' : 'end');
    if (!queue.running) clearInterval(timer);
  }, 10000);
}
