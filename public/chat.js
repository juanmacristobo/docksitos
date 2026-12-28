// @ts-check
import { connectTwitch } from './lib/eventsub.js';
import { createFeed } from './lib/feed.js';

const statusLine = /** @type {HTMLElement} */ (document.querySelector('#status'));
const list = /** @type {HTMLElement} */ (document.querySelector('#feed'));
const key = location.hash.slice(1);
const feed = createFeed(list, { max: 200, newestFirst: false });

async function loadBadges() {
  const response = await fetch('/api/twitch/badges', { headers: { authorization: `Bearer ${key}` } });
  if (response.ok) feed.setBadges(await response.json());
}

// Cambiar solo la clave en la URL no recarga la página.
addEventListener('hashchange', () => location.reload());

connectTwitch({
  dock: 'chat',
  key,
  onEvent: (event) => (event.kind === 'remove' ? feed.remove(event) : feed.add(event)),
  onStatus: ({ state, message }) => {
    statusLine.dataset.state = state;
    statusLine.textContent = message;
  },
});
// Sin insignias el chat igual sirve.
if (key) loadBadges().catch((error) => console.error('No se cargaron las insignias:', error));
