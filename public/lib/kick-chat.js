// @ts-check
// Los avisos de chat de Kick llegan tarde o no llegan: https://github.com/KickEngineering/KickDevDocs/issues/461
// Mientras tanto se lee la lista pública de mensajes. No es una API documentada: puede cambiar sin aviso.
import { fromKick } from './kick.js';

/** Kick renueva la lista cada 10 segundos. */
const POLL_MS = 10_000;
const MAX_POLL_MS = 60_000;

/** @param {string} path */
async function get(path) {
  const response = await fetch(`https://kick.com/api/v2/channels/${path}`, { credentials: 'omit', signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`Kick respondió ${response.status}`);
  return response.json();
}

/** @param {any} message */
function readReply({ type, metadata }) {
  if (type !== 'reply') return undefined;
  try {
    const { original_sender: sender, original_message: original } = JSON.parse(metadata);
    return { content: original.content, sender: { user_id: sender.id, username: sender.username } };
  } catch {
    return undefined;
  }
}

/** Con la forma del aviso oficial, para que los dos caminos se lean igual. @param {any} message */
function toEvent(message) {
  const { id, content, created_at, sender } = message;
  return fromKick('chat.message.sent', {
    message_id: id,
    content,
    sender: sender && {
      user_id: sender.id,
      username: sender.username,
      identity: { username_color: sender.identity?.color, badges: sender.identity?.badges },
    },
    replies_to: readReply(message),
  }, { id, at: Date.parse(created_at) });
}

/**
 * shortcut: Kick da los últimos 25 mensajes, así que con más de 25 cada 10 segundos se pierden algunos.
 * Quitar este archivo cuando los avisos oficiales vuelvan a ser confiables.
 * @param {{
 *   slug: string,
 *   onEvent: (event: import('./types').FeedEvent | import('./types').Removal) => void,
 *   onStatus: (status: import('./status').Status) => void,
 * }} options
 */
export function readKickChat({ slug, onEvent, onStatus }) {
  /** @type {number | undefined} */
  let channel;
  /** Ids de la última lista. Sin definir hasta la primera, que ya estaba en el chat al abrir. @type {Set<string> | undefined} */
  let known;
  let newest = '';
  let wait = POLL_MS;

  async function poll() {
    try {
      channel ??= /** @type {number} */ ((await get(encodeURIComponent(slug))).id);
      /** @type {any[]} */
      const messages = (await get(`${channel}/messages`)).data.messages;
      for (const message of messages.toReversed()) {
        // Al borrarse un mensaje vuelve a la lista uno más viejo: la fecha evita mostrarlo como nuevo.
        if (!known || known.has(message.id) || message.created_at < newest) continue;
        const event = toEvent(message);
        if (event) onEvent(event);
      }
      known = new Set(messages.map(({ id }) => id));
      newest = messages[0]?.created_at ?? newest;
      wait = POLL_MS;
      onStatus({ state: 'live', message: '' });
    } catch (error) {
      console.error('No se leyó el chat de Kick:', error);
      wait = Math.min(MAX_POLL_MS, wait * 2);
      onStatus({ state: 'connecting', message: 'No se pudo leer el chat de Kick. Reintentando…' });
    }
    setTimeout(poll, wait);
  }
  poll();
}
