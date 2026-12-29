// @ts-check
import { createComposer } from './lib/composer.js';
import { connectTikTok } from './lib/euler.js';
import { connectTwitch } from './lib/eventsub.js';
import { createFeed } from './lib/feed.js';
import { readKickChat } from './lib/kick-chat.js';
import { connectKick } from './lib/kick-socket.js';
import { canModerate, createModeration } from './lib/moderation.js';
import { createStatus } from './lib/status.js';
import { pollViewers } from './lib/viewers.js';

const status = createStatus(
  /** @type {HTMLElement} */ (document.querySelector('#connections')),
  /** @type {HTMLElement} */ (document.querySelector('#status')),
);
const tiktokButton = /** @type {HTMLButtonElement} */ (document.querySelector('#tiktok'));
const list = /** @type {HTMLElement} */ (document.querySelector('#feed'));
const composerForm = /** @type {HTMLFormElement} */ (document.querySelector('#composer'));
const result = /** @type {HTMLElement} */ (document.querySelector('#result'));
const key = location.hash.slice(1);

/** @param {string} text */
function say(text, failed = true) {
  result.textContent = text;
  result.dataset.state = failed ? 'error' : 'done';
}
const moderate = createModeration(key, /** @type {HTMLDialogElement} */ (document.querySelector('#moderation')), {
  say,
  remove: (removal) => feed.remove(removal),
});
const feed = createFeed(list, { max: 200, newestFirst: false, canSelect: canModerate, onSelect: moderate });

async function loadBadges() {
  const response = await fetch('/api/twitch/badges', { headers: { authorization: `Bearer ${key}` } });
  if (response.ok) feed.setBadges(await response.json());
}

// Cambiar solo la clave en la URL no recarga la página.
addEventListener('hashchange', () => location.reload());

/** @param {import('./lib/types').FeedEvent | import('./lib/types').Removal} event */
const onEvent = (event) => (event.kind === 'remove' ? feed.remove(event) : feed.add(event));

connectTwitch({
  dock: 'chat',
  key,
  onEvent,
  onStatus: (change) => status.show('twitch', change),
});
if (key) {
  const composer = createComposer(key, composerForm, say);
  composerForm.hidden = false;
  // Sin insignias el chat igual sirve.
  loadBadges().catch((error) => console.error('No se cargaron las insignias:', error));
  connectKick({
    dock: 'chat',
    key,
    onChannel: (slug) => {
      composer.enable('kick');
      readKickChat({ slug, onEvent, onStatus: (change) => status.show('kick-chat', change) });
    },
    onEvent,
    onStatus: (change) => status.show('kick', change),
  });
  pollViewers(key, status.count);
  const connect = connectTikTok({
    key,
    onEvent: feed.add,
    onViewers: (count) => status.count({ tiktok: count }),
    onStatus: (change) => {
      // El número vuelve a llegar solo en cuanto se conecta.
      status.count({ tiktok: undefined });
      status.show('tiktok', change);
      tiktokButton.hidden = !change.offline;
    },
  });
  tiktokButton.addEventListener('click', connect);
}
