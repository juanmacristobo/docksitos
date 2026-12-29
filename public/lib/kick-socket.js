// @ts-check
import { COPY_URL } from './eventsub.js';
import { fromKick } from './kick.js';

const MAX_RETRY_MS = 30_000;
const HEALTHY_MS = 30_000;
/** Los avisos de chat pueden llegar horas tarde: para entonces ya se mostraron desde kick-chat.js. */
const LATE_MS = 60_000;
/** Un corte de internet no cierra la conexión: se nota porque nadie responde al "ping". */
const PING_MS = 30_000;

/** @type {Record<string, string>} */
const typeLabels = {
  'chat.message.sent': 'mensajes',
  'moderation.banned': 'mensajes borrados por un ban',
  'channel.followed': 'follows',
  'channel.subscription.new': 'subs',
  'channel.subscription.renewal': 'subs',
  'channel.subscription.gifts': 'subs regaladas',
  'kicks.gifted': 'Kicks',
};

/**
 * Kick solo avisa a una URL pública: el servidor recibe los eventos y los reenvía por esta conexión.
 * @param {{
 *   dock: 'chat' | 'activity',
 *   key: string,
 *   onChannel?: (slug: string) => void,
 *   onEvent: (event: import('./types').FeedEvent | import('./types').Removal) => void,
 *   onStatus: (status: { state: 'connecting' | 'live' | 'error', message: string }) => void,
 * }} options
 */
export function connectKick({ dock, key, onChannel, onEvent, onStatus }) {
  let attempts = 0;
  let announced = false;

  function retry() {
    onStatus({ state: 'connecting', message: 'Sin conexión con Kick. Reintentando…' });
    setTimeout(connect, Math.min(MAX_RETRY_MS, 1000 * 2 ** attempts++) * (0.5 + Math.random() / 2));
  }

  async function connect() {
    let session;
    try {
      const response = await fetch('/api/kick/subscribe', {
        method: 'POST',
        headers: { authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(15_000),
      });
      if (response.status === 401) return onStatus({ state: 'error', message: `Esta URL ya no sirve. ${COPY_URL}` });
      if (!response.ok) return retry();
      session = await response.json();
    } catch {
      return retry();
    }
    if (!session.user) return onStatus({ state: 'live', message: '' });
    if (!announced) onChannel?.(session.slug);
    announced = true;
    open(session.failed);
  }

  /** @param {string[]} failed */
  function open(failed) {
    const url = new URL(`/api/kick/events?dock=${dock}`, location.href);
    url.protocol = url.protocol.replace('http', 'ws');
    const socket = new WebSocket(url, ['docksitos', key]);
    let alive = false;
    let liveSince = Infinity;

    const timer = setInterval(() => {
      if (!alive) return end();
      alive = false;
      socket.send('ping');
    }, PING_MS);

    function end() {
      clearInterval(timer);
      socket.onmessage = socket.onclose = null;
      socket.close();
      if (Date.now() - liveSince >= HEALTHY_MS) attempts = 0;
      retry();
    }

    socket.onclose = end;
    socket.onopen = () => {
      alive = true;
      liveSince = Date.now();
      const labels = [...new Set(failed.map((type) => typeLabels[type] ?? type))];
      onStatus({ state: 'live', message: labels.length ? `Conectado a Kick, pero sin: ${labels.join(', ')}.` : 'Conectado a Kick.' });
    };
    socket.onmessage = ({ data }) => {
      alive = true;
      if (data === 'pong') return;
      try {
        const { type, id, at, body } = JSON.parse(data);
        if (type === 'chat.message.sent' && Date.now() - Date.parse(body.created_at) > LATE_MS) return;
        const event = fromKick(type, body, { id, at });
        if (event) onEvent(event);
      } catch (error) {
        console.error('Aviso de Kick ignorado:', error);
      }
    };
  }

  onStatus({ state: 'connecting', message: 'Conectando con Kick…' });
  connect();
}
