// @ts-check
import { connectTwitch } from './lib/eventsub.js';
import { createFeed } from './lib/feed.js';
import { loadHistory, saveEvent } from './lib/history.js';
import { connectKick } from './lib/kick-socket.js';
import { createStatus } from './lib/status.js';

const status = createStatus(
  /** @type {HTMLElement} */ (document.querySelector('#connections')),
  /** @type {HTMLElement} */ (document.querySelector('#status')),
);
const list = /** @type {HTMLElement} */ (document.querySelector('#feed'));
const key = location.hash.slice(1);
const feed = createFeed(list, { max: 100, newestFirst: true });

for (const event of loadHistory(key)) {
  try {
    feed.add(event);
  } catch (error) {
    console.error('Evento guardado ignorado:', error);
  }
}

// Cambiar solo la clave en la URL no recarga la página.
addEventListener('hashchange', () => location.reload());

/** @param {import('./lib/types').FeedEvent | import('./lib/types').Removal} event */
function onEvent(event) {
  if (event.kind === 'remove') return;
  feed.add(event);
  saveEvent(key, event);
}

connectTwitch({ dock: 'activity', key, onEvent, onStatus: (change) => status.show('twitch', change) });
if (key) connectKick({ dock: 'activity', key, onEvent, onStatus: (change) => status.show('kick', change) });
