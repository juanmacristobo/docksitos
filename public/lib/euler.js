// @ts-check
// Códigos de cierre: https://www.eulerstream.com/docs/api/websockets
import { fromTikTok } from './tiktok.js';

const NOT_LIVE = 4404;
const STREAM_ENDED = 4005;
const LIMIT_REACHED = 4429;

// Cada intento sin vivo gasta una de las 1500 solicitudes diarias, que se comparten entre todos los usuarios.
const FAST_OFFLINE_RETRIES = 10;
const OFFLINE_RETRY_MS = 60_000;
const SLOW_RETRY_MS = 5 * 60_000;
const MAX_RETRY_MS = 30_000;
const HEALTHY_MS = 30_000;
/** Un vivo manda el número de espectadores cada pocos segundos: tanto silencio es una conexión muerta. */
const SILENCE_MS = 90_000;

/**
 * Se conecta al vivo de TikTok del dueño del dock y se reconecta sola.
 * @param {{
 *   key: string,
 *   onEvent: (event: import('./types').FeedEvent) => void,
 *   onStatus: (status: { state: 'connecting' | 'live' | 'error', message: string }) => void,
 * }} options
 */
export function connectTikTok({ key, onEvent, onStatus }) {
  /** @type {WebSocket | undefined} */
  let active;
  let attempts = 0;
  let offlineTries = 0;
  let liveSince = Infinity;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let silenceTimer;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let retryTimer;

  /** @param {number} delay */
  function retryIn(delay) {
    clearTimeout(silenceTimer);
    const socket = active;
    active = undefined;
    socket?.close();
    liveSince = Infinity;
    retryTimer = setTimeout(connect, delay);
  }

  function retrySoon() {
    if (Date.now() - liveSince >= HEALTHY_MS) attempts = 0;
    onStatus({ state: 'connecting', message: 'Sin conexión con TikTok. Reintentando…' });
    retryIn(Math.min(MAX_RETRY_MS, 1000 * 2 ** attempts++) * (0.5 + Math.random() / 2));
  }

  function watchSilence() {
    clearTimeout(silenceTimer);
    silenceTimer = setTimeout(retrySoon, SILENCE_MS);
  }

  async function connect() {
    retryTimer = undefined;
    let session;
    try {
      const response = await fetch('/api/tiktok/token', {
        method: 'POST',
        headers: { authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(15_000),
      });
      // La conexión con Twitch ya explica qué hacer con una clave inválida.
      if (response.status === 401) return onStatus({ state: 'live', message: '' });
      if (!response.ok) return retrySoon();
      session = await response.json();
    } catch {
      return retrySoon();
    }
    if (!session.user) return onStatus({ state: 'live', message: '' });
    open(session);
  }

  /** @param {{ user: string, token: string }} session */
  function open({ user, token }) {
    const socket = new WebSocket(`wss://ws.eulerstream.com?${new URLSearchParams({ uniqueId: user, jwtKey: token })}`);
    active = socket;
    watchSilence();

    socket.onmessage = ({ data }) => {
      if (socket !== active) return;
      watchSilence();
      let messages;
      try {
        ({ messages } = JSON.parse(data));
      } catch (error) {
        return console.error('Mensaje de TikTok ignorado:', error);
      }
      if (!Array.isArray(messages)) return;
      if (liveSince === Infinity) {
        liveSince = Date.now();
        onStatus({ state: 'live', message: 'Conectado a TikTok.' });
      }
      for (const message of messages) {
        try {
          const event = fromTikTok(message.type, message.data);
          if (event) onEvent(event);
        } catch (error) {
          console.error('Mensaje de TikTok ignorado:', error);
        }
      }
    };

    socket.onclose = ({ code }) => {
      if (socket !== active) return;
      if (code === NOT_LIVE || code === STREAM_ENDED) {
        attempts = 0;
        offlineTries = code === STREAM_ENDED ? 1 : offlineTries + 1;
        onStatus({ state: 'live', message: `TikTok: @${user} no está en vivo.` });
        return retryIn(offlineTries > FAST_OFFLINE_RETRIES ? SLOW_RETRY_MS : OFFLINE_RETRY_MS);
      }
      if (code === LIMIT_REACHED) {
        onStatus({ state: 'connecting', message: 'TikTok: se alcanzó el límite gratis. Reintenta en 5 minutos.' });
        return retryIn(SLOW_RETRY_MS);
      }
      retrySoon();
    };
  }

  addEventListener('online', () => {
    if (!retryTimer) return;
    clearTimeout(retryTimer);
    attempts = 0;
    connect();
  });
  connect();
}
