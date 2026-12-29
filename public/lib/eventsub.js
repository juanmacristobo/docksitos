// @ts-check
// Protocolo: https://dev.twitch.tv/docs/eventsub/handling-websocket-events/
import { fromTwitch } from './twitch.js';

const SOCKET_URL = 'wss://eventsub.wss.twitch.tv/ws';
const DEFAULT_KEEPALIVE_SECONDS = 10;
const KEEPALIVE_MARGIN_SECONDS = 5;
const MAX_RETRY_MS = 30_000;
const HEALTHY_MS = 30_000;
const MAX_SEEN = 1000;

export const COPY_URL = 'Vuelve a copiar la URL de este dock desde la página de docksitos.';
const RECONNECT = 'Vuelve a conectar Twitch en la página de docksitos y abre de nuevo este dock.';

/** @type {Record<string, string>} */
const typeLabels = {
  'channel.chat.message': 'mensajes',
  'channel.chat.notification': 'subs y raids',
  'channel.chat.message_delete': 'mensajes borrados',
  'channel.chat.clear_user_messages': 'mensajes borrados',
  'channel.chat.clear': 'mensajes borrados',
  'channel.bits.use': 'bits',
  'channel.follow': 'follows',
  'channel.channel_points_custom_reward_redemption.add': 'canjes de puntos',
  'channel.channel_points_automatic_reward_redemption.add': 'canjes de puntos',
};

/** @param {string} url */
function isTwitchSocket(url) {
  const { protocol, hostname } = new URL(url);
  return protocol === 'wss:' && hostname.endsWith('.twitch.tv');
}

/**
 * Se conecta a Twitch y se reconecta sola hasta que haga falta que el usuario intervenga.
 * @param {{
 *   dock: 'chat' | 'activity',
 *   key: string,
 *   onEvent: (event: import('./types').FeedEvent | import('./types').Removal) => void,
 *   onStatus: (status: { state: 'connecting' | 'live' | 'error', message: string }) => void,
 * }} options
 */
export function connectTwitch({ dock, key, onEvent, onStatus }) {
  /** @type {WebSocket | undefined} */
  let active;
  /** La que reemplaza a `active` durante un session_reconnect. @type {WebSocket | undefined} */
  let next;
  /** Cambia con cada conexión desde cero: descarta respuestas de una anterior. */
  let run = 0;
  let attempts = 0;
  let liveSince = Infinity;
  let keepalive = DEFAULT_KEEPALIVE_SECONDS;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let silenceTimer;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let retryTimer;
  /** @type {Set<string>} */
  const seen = new Set();
  /** Tipos que Twitch no envía. @type {Set<string>} */
  let missing = new Set();

  function stop() {
    run++;
    clearTimeout(silenceTimer);
    clearTimeout(retryTimer);
    retryTimer = undefined;
    const sockets = [active, next];
    active = next = undefined;
    for (const socket of sockets) socket?.close();
  }

  /** @param {string} message */
  function fail(message) {
    stop();
    onStatus({ state: 'error', message });
  }

  function retry() {
    stop();
    if (Date.now() - liveSince >= HEALTHY_MS) attempts = 0;
    liveSince = Infinity;
    const delay = Math.min(MAX_RETRY_MS, 1000 * 2 ** attempts++) * (0.5 + Math.random() / 2);
    retryTimer = setTimeout(connect, delay);
    onStatus({ state: 'connecting', message: 'Sin conexión con Twitch. Reintentando…' });
  }

  function connect() {
    stop();
    keepalive = DEFAULT_KEEPALIVE_SECONDS;
    active = open(SOCKET_URL);
    watchSilence();
  }

  function watchSilence() {
    clearTimeout(silenceTimer);
    silenceTimer = setTimeout(retry, (keepalive + KEEPALIVE_MARGIN_SECONDS) * 1000);
  }

  function showLive() {
    const labels = [...new Set([...missing].map((type) => typeLabels[type] ?? type))];
    onStatus({
      state: 'live',
      message: labels.length ? `Conectado a Twitch, pero sin: ${labels.join(', ')}.` : 'Conectado a Twitch.',
    });
  }

  /** @param {string} sessionId */
  async function subscribe(sessionId) {
    const current = run;
    /** @type {Response | undefined} */
    let response;
    /** @type {any} */
    let body;
    try {
      response = await fetch('/api/twitch/subscribe', {
        method: 'POST',
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId, dock }),
        signal: AbortSignal.timeout(15_000),
      });
      body = await response.json();
    } catch {
      // Sin red o sin JSON: lo deciden el estado HTTP y `failed`.
    }
    if (current !== run) return;
    if (response?.status === 401) return fail(`Esta URL ya no sirve. ${COPY_URL}`);
    if (response?.status === 409) return fail(`Twitch se desconectó. ${RECONNECT}`);
    if (!response?.ok || !Array.isArray(body?.failed)) return retry();

    liveSince = Date.now();
    missing = new Set(body.failed);
    showLive();
  }

  /** @param {WebSocket} socket @param {{ metadata: any, payload: any }} message */
  function handle(socket, { metadata, payload }) {
    switch (metadata.message_type) {
      case 'session_welcome':
        keepalive = Number(payload.session.keepalive_timeout_seconds) || DEFAULT_KEEPALIVE_SECONDS;
        watchSilence();
        if (socket !== next) return void subscribe(payload.session.id);
        // Las suscripciones pasan solas a la conexión nueva.
        active?.close();
        active = next;
        next = undefined;
        return;
      case 'session_reconnect':
        if (!next && isTwitchSocket(payload.session.reconnect_url)) next = open(payload.session.reconnect_url);
        return;
      case 'revocation':
        if (payload.subscription.status === 'authorization_revoked') return fail(`Twitch retiró el permiso. ${RECONNECT}`);
        missing.add(payload.subscription.type);
        return showLive();
      case 'notification': {
        const id = metadata.message_id;
        if (!id || seen.has(id)) return;
        seen.add(id);
        if (seen.size > MAX_SEEN) seen.delete(/** @type {string} */ (seen.values().next().value));
        const at = Date.parse(metadata.message_timestamp) || Date.now();
        const event = fromTwitch(metadata.subscription_type, payload.event, { id, at });
        if (event) onEvent(event);
      }
    }
  }

  /** @param {string} url */
  function open(url) {
    const socket = new WebSocket(url);
    socket.onmessage = ({ data }) => {
      if (socket !== active && socket !== next) return;
      watchSilence();
      try {
        handle(socket, JSON.parse(data));
      } catch (error) {
        console.error('Mensaje de Twitch ignorado:', error);
      }
    };
    socket.onclose = () => {
      if (socket === active && next) active = undefined;
      else if (socket === active || socket === next) retry();
    };
    return socket;
  }

  if (!key) return fail(`Falta la clave en la URL. ${COPY_URL}`);

  addEventListener('online', () => {
    if (!retryTimer) return;
    attempts = 0;
    connect();
  });
  onStatus({ state: 'connecting', message: 'Conectando con Twitch…' });
  connect();
}
