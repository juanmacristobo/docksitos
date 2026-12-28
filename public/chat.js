// @ts-check
// Prueba de TikTok (T2): abrir /chat.html?tiktok=usuario. T5 y T7 la reemplazan por el dock real.

const statusLine = /** @type {HTMLElement} */ (document.querySelector('#status'));
const feed = /** @type {HTMLElement} */ (document.querySelector('#feed'));

/** @type {Record<string, number>} */
const counts = {};
/** Un ejemplo por tipo de evento, para armar los fixtures. @type {Record<string, unknown>} */
const samples = {};
Object.assign(window, { counts, samples });

/** @param {{ type: string, data: any }} message */
function describe({ type, data }) {
  const user = data?.user?.nickname;
  switch (type) {
    case 'WebcastChatMessage': return `${user}: ${data.comment}`;
    case 'WebcastGiftMessage':
      return `${user}: ${data.giftDetails?.giftName} x${data.repeatCount} (${data.giftDetails?.diamondCount} monedas c/u)`;
    case 'WebcastSocialMessage': return `${user}: ${data.common?.displayText?.key ?? data.action}`;
    case 'WebcastEnvelopeMessage': {
      const chest = data.envelopeInfo;
      return `${chest?.sendUserName}: cofre de ${chest?.diamondCount} monedas para ${chest?.peopleCount} personas`;
    }
  }
}

/** @param {{ type: string, data: any }} message */
function onMessage(message) {
  counts[message.type] = (counts[message.type] ?? 0) + 1;
  samples[message.type] ??= message.data;
  if (message.type === 'WebcastRoomUserSeqMessage') statusLine.textContent = `TikTok: ${message.data.viewerCount} espectadores`;

  const text = describe(message);
  if (!text) return;
  const line = document.createElement('li');
  line.textContent = `[TikTok] - ${text}`;
  feed.prepend(line);
  if (feed.childElementCount > 200) feed.lastElementChild?.remove();
}

async function connect() {
  const user = new URLSearchParams(location.search).get('tiktok') ?? '';
  const response = await fetch(`/api/tiktok/token?user=${encodeURIComponent(user)}`, { method: 'POST' });
  const session = await response.json();
  if (!response.ok) throw new Error(session.error);

  const query = new URLSearchParams({ uniqueId: session.user, jwtKey: session.token });
  const socket = new WebSocket(`wss://ws.eulerstream.com?${query}`);
  socket.onopen = () => { statusLine.textContent = 'TikTok: conectado'; };
  socket.onmessage = (event) => JSON.parse(event.data).messages?.forEach(onMessage);
  socket.onclose = (event) => { statusLine.textContent = `TikTok: cerrado (${event.code} ${event.reason})`; };
}

connect().catch((error) => { statusLine.textContent = error.message; });
