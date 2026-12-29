// @ts-check
// Códigos de cierre: https://www.eulerstream.com/docs/api/websockets
import { fromTikTok } from './tiktok.js';

const NOT_LIVE = 4404;
const STREAM_ENDED = 4005;
const LIMIT_REACHED = 4429;

const MAX_RETRY_MS = 30_000;
/** Al pulsar "Conectar" antes de transmitir, reintenta hasta 20 veces: cada una gasta 1 de la cuota de Euler. */
const WAITING_MS = 30_000;
const WAITING_TOTAL_MS = 10 * 60_000;
const HEALTHY_MS = 30_000;
/** Un vivo manda el número de espectadores cada pocos segundos: tanto silencio es una conexión muerta. */
const SILENCE_MS = 90_000;

const clock = new Intl.DateTimeFormat('es', { hour: '2-digit', minute: '2-digit' });

/**
 * Se conecta al vivo de TikTok del dueño del dock. Si se corta, reconecta sola; si no hay vivo, avisa con `offline`
 * y espera a que se llame a la función que devuelve, porque cada intento gasta una de las 1500 solicitudes diarias
 * que se comparten entre todos los usuarios.
 * @param {{
 *   key: string,
 *   onEvent: (event: import('./types').FeedEvent) => void,
 *   onViewers?: (count: number) => void,
 *   onStatus: (status: import('./status').Status) => void,
 * }} options
 * @returns {() => void}
 */
export function connectTikTok({ key, onEvent, onViewers, onStatus }) {
  /** @type {WebSocket | undefined} */
  let active;
  let attempts = 0;
  /** Hay un intento, una conexión o un reintento en curso. */
  let busy = false;
  let liveSince = Infinity;
  let waitUntil = 0;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let silenceTimer;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let retryTimer;

  function drop() {
    clearTimeout(silenceTimer);
    const socket = active;
    active = undefined;
    socket?.close();
    liveSince = Infinity;
  }

  /** @param {string} message @param {'live' | 'warning'} [state] */
  function goOffline(message, state = 'live') {
    drop();
    attempts = 0;
    busy = false;
    onStatus({ state, message, offline: true });
  }

  function retrySoon() {
    if (Date.now() - liveSince >= HEALTHY_MS) attempts = 0;
    onStatus({ state: 'connecting', message: 'Sin conexión con TikTok. Reintentando…' });
    drop();
    retryTimer = setTimeout(connect, Math.min(MAX_RETRY_MS, 1000 * 2 ** attempts++) * (0.5 + Math.random() / 2));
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
        waitUntil = 0;
        onStatus({ state: 'live', message: 'Conectado a TikTok.' });
      }
      for (const message of messages) {
        try {
          if (message.type === 'WebcastRoomUserSeqMessage') onViewers?.(Number(message.data.viewerCount) || 0);
          const event = fromTikTok(message.type, message.data);
          if (event) onEvent(event);
        } catch (error) {
          console.error('Mensaje de TikTok ignorado:', error);
        }
      }
    };

    socket.onclose = ({ code }) => {
      if (socket !== active) return;
      if (code === NOT_LIVE && Date.now() < waitUntil) {
        drop();
        const until = clock.format(waitUntil);
        onStatus({ state: 'connecting', message: `TikTok: esperando a que transmitas. Reintenta solo hasta las ${until}.` });
        retryTimer = setTimeout(connect, WAITING_MS);
        return;
      }
      if (code === NOT_LIVE || code === STREAM_ENDED) {
        return goOffline(`TikTok: @${user} no está en vivo.`);
      }
      if (code === LIMIT_REACHED) return goOffline('TikTok: se alcanzó el límite gratis. Prueba más tarde.', 'warning');
      retrySoon();
    };
  }

  addEventListener('online', () => {
    if (!retryTimer) return;
    clearTimeout(retryTimer);
    attempts = 0;
    connect();
  });

  function start() {
    if (busy) return;
    busy = true;
    onStatus({ state: 'connecting', message: 'Conectando con TikTok…' });
    connect();
  }
  start();
  return () => {
    if (!busy) waitUntil = Date.now() + WAITING_TOTAL_MS;
    start();
  };
}
