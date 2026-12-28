// @ts-check
import { connectTikTok } from './lib/euler.js';
import { connectTwitch } from './lib/eventsub.js';
import { createFeed } from './lib/feed.js';

const statusLine = /** @type {HTMLElement} */ (document.querySelector('#status'));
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

/** @typedef {{ state: 'connecting' | 'live' | 'error', message: string }} Status */
/** @type {Record<string, Status>} */
const statuses = {};

/** Una sola línea para todas las plataformas, con el peor estado. @param {string} platform @param {Status} status */
function showStatus(platform, status) {
  statuses[platform] = status;
  const all = Object.values(statuses);
  statusLine.dataset.state = ['error', 'connecting', 'live'].find((state) => all.some((one) => one.state === state));
  statusLine.textContent = all.map(({ message }) => message).filter(Boolean).join(' ');
}

connectTwitch({
  dock: 'chat',
  key,
  onEvent: (event) => (event.kind === 'remove' ? feed.remove(event) : feed.add(event)),
  onStatus: (status) => showStatus('twitch', status),
});
if (key) {
  // Sin insignias el chat igual sirve.
  loadBadges().catch((error) => console.error('No se cargaron las insignias:', error));
  const connect = connectTikTok({
    key,
    onEvent: feed.add,
    onStatus: (status) => {
      tiktokButton.hidden = !status.offline;
      showStatus('tiktok', status);
    },
  });
  tiktokButton.addEventListener('click', connect);
}
