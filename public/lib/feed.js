// @ts-check

/** @typedef {import('./types').FeedEvent} FeedEvent */
/** @typedef {import('./types').Removal} Removal */
/** @typedef {Record<string, { label: string, image: string }>} Badges Por `set_id/id`. */

/** El fondo más claro de dock.css (`--notice`): lo que contrasta con él contrasta con todos. */
export const BACKGROUND = '#242428';

export const platforms = { twitch: 'Twitch', kick: 'Kick', tiktok: 'TikTok' };
const clock = new Intl.DateTimeFormat('es', { hour: '2-digit', minute: '2-digit' });
const fullDate = new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short' });

/** @param {number | undefined} amount @param {string} one @param {string} many */
function count(amount, one, many) {
  return amount == null ? many : `${amount.toLocaleString('es')} ${amount === 1 ? one : many}`;
}

/**
 * La acción de un evento, en español. Un mensaje común no tiene.
 * @param {FeedEvent} event
 * @returns {string}
 */
export function describe({ kind, platform, amount, label, people }) {
  const detail = label ? ` (${label})` : '';
  switch (kind) {
    case 'message': return '';
    case 'tip': return `envió ${platform === 'kick' ? count(amount, 'Kick', 'Kicks') : count(amount, 'bit', 'bits')}${detail}`;
    case 'gift': return `envió ${label ?? 'un regalo'}${amount == null ? '' : ` (${count(amount, 'moneda', 'monedas')})`}`;
    case 'chest': {
      const coins = amount == null ? '' : ` de ${count(amount, 'moneda', 'monedas')}`;
      return `tiró un cofre${coins}${people == null ? '' : ` para ${count(people, 'persona', 'personas')}`}`;
    }
    case 'join': return 'se unió';
    case 'share': return 'compartió el vivo';
    case 'follow': return 'empezó a seguir el canal';
    // Kick manda 1 mes en las subs nuevas.
    case 'sub': return `${amount && amount > 1 ? `renovó su sub: ${count(amount, 'mes', 'meses')}` : 'se suscribió'}${detail}`;
    case 'subgift': return `regaló ${count(amount, 'sub', 'subs')}${detail}`;
    case 'raid': return `llegó con una raid${amount == null ? '' : ` de ${count(amount, 'persona', 'personas')}`}`;
    case 'redeem':
      return `canjeó ${label ? `"${label}"` : 'una recompensa'}${amount == null ? '' : ` (${count(amount, 'punto', 'puntos')})`}`;
  }
}

/** @param {string} color #rrggbb */
const channels = (color) => [1, 3, 5].map((start) => parseInt(color.slice(start, start + 2), 16));

/** Luminancia relativa de WCAG. @param {string} color */
function luminance(color) {
  const [r, g, b] = channels(color).map((value) => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Contraste de WCAG entre dos #rrggbb, de 1 a 21. @param {string} a @param {string} b */
export function contrast(a, b) {
  const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (light + 0.05) / (dark + 0.05);
}

/**
 * Aclara un color hasta que se lea sobre BACKGROUND (4.5:1). Lo que no sea #rrggbb se descarta.
 * @param {string | undefined} color
 * @returns {string | undefined}
 */
export function readableColor(color) {
  if (!color || !/^#[\da-f]{6}$/i.test(color)) return undefined;
  while (contrast(color, BACKGROUND) < 4.5) {
    color = `#${channels(color).map((c) => Math.ceil(c + (255 - c) * 0.1).toString(16).padStart(2, '0')).join('')}`;
  }
  return color;
}

/**
 * @param {string} tag
 * @param {string} className
 * @param {string} [text] Siempre como texto: puede venir de un usuario.
 */
export function element(tag, className, text = '') {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

/** @param {string} src @param {string} text @param {string} className */
export function picture(src, text, className) {
  const image = new Image();
  image.className = className;
  image.alt = image.title = text;
  image.decoding = 'async';
  image.loading = 'lazy';
  image.src = src;
  return image;
}

/** @param {string | undefined} url @returns {url is string} */
const isHttps = (url) => url?.startsWith('https://') ?? false;

/** @param {import('./types').Part} part */
function renderPart({ text, image }) {
  if (!isHttps(image)) return text;
  const emote = picture(image, text, 'emote');
  emote.onerror = () => emote.replaceWith(text);
  return emote;
}

/**
 * Sin imagen queda solo para lectores de pantalla, y `data-badge` permite ponerla cuando llegue.
 * @param {{ id: string, label: string, image?: string }} badge
 * @param {Badges} known
 */
function renderBadge({ id, label, image }, known) {
  const found = isHttps(image) ? { label, image } : known[id];
  const hidden = element('span', 'sr-only', label);
  hidden.dataset.badge = id;
  if (!isHttps(found?.image)) return hidden;
  const badge = picture(found.image, found.label, 'badge');
  badge.onerror = () => badge.replaceWith(hidden);
  return badge;
}

/**
 * `[ícono] - Usuario: acción — texto`
 * @param {FeedEvent} event @param {Badges} known @param {boolean} withTime
 * @param {(() => void) | false} [onSelect] Al pulsar el nombre.
 */
function renderLine(event, known, withTime, onSelect) {
  const line = document.createElement('li');
  const content = element('div', 'content');
  line.append(content);

  if (event.reply) content.append(element('div', 'reply', `Responde a ${event.reply.user}: ${event.reply.text}`));

  const name = platforms[event.platform];
  content.append(picture(`icons/${event.platform}.svg`, name, 'platform'), ' - ');
  for (const badge of event.badges ?? []) {
    // Kick no manda la imagen de sus insignias, solo el nombre.
    content.append(event.platform === 'kick' ? element('span', 'tag', badge.label) : renderBadge(badge, known), ' ');
  }

  // <bdi>: un nombre en árabe o hebreo no desordena el resto de la línea.
  const user = element('bdi', 'user', event.user);
  user.style.fontWeight = '600';
  user.style.color = readableColor(event.color) ?? '';
  if (onSelect) {
    const button = element('button', 'select');
    button.title = `Moderar a ${event.user}`;
    button.append(user);
    button.addEventListener('click', onSelect);
    content.append(button, ': ');
  } else {
    content.append(user, ': ');
  }

  const action = describe(event);
  if (action) line.className = 'notice';
  content.append(action);
  if (event.parts?.length) {
    const text = element('span', event.highlight ? 'highlight' : '');
    if (event.highlight) text.append(element('span', 'sr-only', 'Destacado: '));
    text.append(...event.parts.map(renderPart));
    content.append(action ? ' — ' : '', text);
  }

  if (withTime) {
    const time = element('time', '', clock.format(event.at));
    time.title = fullDate.format(event.at);
    line.append(time);
  }
  return line;
}

/**
 * Lista de eventos dentro de su contenedor con desplazamiento, que es el padre de `list`.
 * @param {HTMLElement} list
 * @param {{
 *   max: number,
 *   newestFirst: boolean,
 *   canSelect?: (event: FeedEvent) => boolean,
 *   onSelect?: (event: FeedEvent) => void,
 * }} options `newestFirst`: actividad, con hora. Si no, chat: lo nuevo abajo.
 */
export function createFeed(list, { max, newestFirst, canSelect, onSelect }) {
  const scroller = /** @type {HTMLElement} */ (list.parentElement);
  /** De la más vieja a la más nueva, incluidas las que esperan su cuadro. @type {Map<string, { event: FeedEvent, line: HTMLElement }>} */
  const lines = new Map();
  /** @type {HTMLElement[]} */
  let pending = [];
  /** @type {Badges} */
  let known = {};

  const newer = /** @type {HTMLButtonElement} */ (element('button', 'newer', 'Mensajes nuevos'));
  newer.type = 'button';
  newer.hidden = true;
  if (!newestFirst) {
    // En una columna invertida, 0 es el final y subir da negativo.
    scroller.addEventListener('scroll', () => { if (scroller.scrollTop > -2) newer.hidden = true; }, { passive: true });
    newer.addEventListener('click', () => {
      scroller.scrollTop = 0;
      scroller.focus();
    });
    scroller.after(newer);
  }

  function flush() {
    if (newestFirst) {
      list.prepend(...pending.reverse());
      // Recién ahora, para no leer en voz alta todo el historial que se restaura al abrir.
      scroller.ariaLive = 'polite';
    } else {
      if (scroller.scrollTop <= -2) newer.hidden = false;
      list.append(...pending);
    }
    pending = [];
  }

  return {
    /** Ignora los ids que ya están en la lista, salvo una racha de regalos que creció: actualiza su línea. @param {FeedEvent} event */
    add(event) {
      const key = `${event.platform}/${event.id}`;
      const shown = lines.get(key);
      if (shown) {
        if (event.kind === 'gift' && (event.amount ?? 0) > (shown.event.amount ?? 0)) {
          shown.event = event;
          shown.line.replaceChildren(...renderLine(event, known, newestFirst).childNodes);
        }
        return;
      }
      const line = renderLine(event, known, newestFirst, !!canSelect?.(event) && (() => onSelect?.(event)));
      lines.set(key, { event, line });
      // Con la página oculta no hay cuadros: las líneas esperan aquí, con el mismo tope.
      if (pending.push(line) === 1) requestAnimationFrame(flush);

      if (lines.size > max) {
        const [oldest, { line: dropped }] = /** @type {[string, { line: HTMLElement }]} */ (lines.entries().next().value);
        lines.delete(oldest);
        if (dropped === pending[0]) pending.shift();
        dropped.remove();
      }
    },

    /** Tacha las líneas en vez de quitarlas. @param {Removal} removal */
    remove({ platform, messageId, userId }) {
      for (const { event, line } of lines.values()) {
        if (event.platform !== platform || line.classList.contains('removed')) continue;
        if (messageId !== undefined && event.id !== messageId) continue;
        if (userId !== undefined && event.userId !== userId) continue;
        line.classList.add('removed');
        line.firstElementChild?.prepend(element('span', 'sr-only', 'Borrado: '));
      }
    },

    /** Insignias de la plataforma; completa también las líneas ya mostradas. @param {Badges} badges */
    setBadges(badges) {
      known = badges;
      for (const { line } of lines.values()) {
        for (const hidden of /** @type {NodeListOf<HTMLElement>} */ (line.querySelectorAll('[data-badge]'))) {
          hidden.replaceWith(renderBadge({ id: hidden.dataset.badge ?? '', label: hidden.textContent ?? '' }, known));
        }
      }
    },
  };
}
