// @ts-check
import { connectTwitch } from './lib/eventsub.js';
import { createFeed } from './lib/feed.js';
import { loadHistory, saveEvent } from './lib/history.js';

const statusLine = /** @type {HTMLElement} */ (document.querySelector('#status'));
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

connectTwitch({
  dock: 'activity',
  key,
  onEvent: (event) => {
    if (event.kind === 'remove') return;
    feed.add(event);
    saveEvent(key, event);
  },
  onStatus: ({ state, message }) => {
    statusLine.dataset.state = state;
    statusLine.textContent = message;
  },
});
