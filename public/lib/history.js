// @ts-check
/** @typedef {import('./types').FeedEvent} FeedEvent */

const MAX_EVENTS = 100;

/** Solo el id del usuario: la otra parte de la clave es secreta. @param {string} key */
function storageName(key) {
  const id = key.match(/^(\d+)\./)?.[1];
  return id && `docksitos:activity:${id}`;
}

/** @param {any} event @returns {event is FeedEvent} */
function isEvent(event) {
  return ['id', 'platform', 'kind', 'user'].every((field) => typeof event?.[field] === 'string')
    && Number.isFinite(event.at)
    && (event.parts === undefined
      || (Array.isArray(event.parts) && event.parts.every((/** @type {any} */ part) => typeof part?.text === 'string')));
}

/** @param {string} key @returns {FeedEvent[]} Del más viejo al más nuevo. */
export function loadHistory(key) {
  const name = storageName(key);
  if (!name) return [];
  try {
    return JSON.parse(localStorage.getItem(name) ?? '[]').filter(isEvent);
  } catch {
    return [];
  }
}

/** @param {string} key @param {FeedEvent} event */
export function saveEvent(key, event) {
  const name = storageName(key);
  const events = loadHistory(key);
  if (!name || events.some(({ id }) => id === event.id)) return;
  try {
    localStorage.setItem(name, JSON.stringify([...events, event].slice(-MAX_EVENTS)));
  } catch {
    // Lleno o bloqueado: el dock sigue, solo que no recordará este evento.
  }
}
