// @ts-check
import { connectTikTok } from './lib/euler.js';
import { connectTwitch } from './lib/eventsub.js';
import { createFeed } from './lib/feed.js';
import { readKickChat } from './lib/kick-chat.js';
import { connectKick } from './lib/kick-socket.js';
import { createStatus } from './lib/status.js';
import { createViewers, pollViewers } from './lib/viewers.js';

const showStatus = createStatus(/** @type {HTMLElement} */ (document.querySelector('#status')));
const showViewers = createViewers(/** @type {HTMLElement} */ (document.querySelector('#viewers')));
const tiktokButton = /** @type {HTMLButtonElement} */ (document.querySelector('#tiktok'));
const list = /** @type {HTMLElement} */ (document.querySelector('#feed'));
const key = location.hash.slice(1);
const feed = createFeed(list, { max: 200, newestFirst: false });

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
  onStatus: (status) => showStatus('twitch', status),
});
if (key) {
  // Sin insignias el chat igual sirve.
  loadBadges().catch((error) => console.error('No se cargaron las insignias:', error));
  connectKick({
    dock: 'chat',
    key,
    onChannel: (slug) => readKickChat({ slug, onEvent, onStatus: (status) => showStatus('kick-chat', status) }),
    onEvent,
    onStatus: (status) => showStatus('kick', status),
  });
  pollViewers(key, showViewers);
  const connect = connectTikTok({
    key,
    onEvent: feed.add,
    onViewers: (count) => showViewers({ tiktok: count }),
    onStatus: (status) => {
      // El número vuelve a llegar solo en cuanto se conecta.
      showViewers({ tiktok: status.offline ? 'offline' : undefined });
      tiktokButton.hidden = !status.offline;
      showStatus('tiktok', status);
    },
  });
  tiktokButton.addEventListener('click', connect);
}
