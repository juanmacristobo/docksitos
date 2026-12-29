// @ts-check
import { element, picture, platforms } from './feed.js';

/** `warning`: funciona a medias. `offline`: no se conecta porque no hay vivo. */
/** @typedef {{ state: 'connecting' | 'live' | 'warning' | 'error', message: string, offline?: boolean }} Status */
/** @typedef {number | 'offline' | 'error'} Viewers */
/** @typedef {keyof typeof platforms} Platform */

/** De peor a mejor. */
const STATES = /** @type {const} */ (['error', 'warning', 'connecting', 'live']);
const SYMBOLS = { error: '⚠', warning: '⚠', connecting: '…', offline: '–' };

/** @param {Viewers | undefined} viewers @returns {[value: string, detail: string]} */
function describeViewers(viewers) {
  if (viewers === undefined) return ['', ''];
  if (viewers === 'offline') return ['–', 'Fuera de línea.'];
  if (viewers === 'error') return ['?', 'No se pudieron contar los espectadores.'];
  const value = viewers.toLocaleString('es');
  return [value, `${value} ${viewers === 1 ? 'espectador' : 'espectadores'}.`];
}

/** @param {Status[]} statuses */
const worst = (statuses) => STATES.find((state) => statuses.some((one) => one.state === state));

/** @param {Status[]} statuses */
const join = (statuses) => [...new Set(statuses.map(({ message }) => message))].filter(Boolean).join(' ');

/**
 * Lo que muestra una plataforma, o null si no está conectada a docksitos.
 * @param {Status[]} statuses @param {Viewers} [viewers]
 */
export function describe(statuses, viewers) {
  const message = join(statuses);
  if (!message) return null;
  const connection = worst(statuses) ?? 'live';
  const state = connection === 'live' && statuses.some(({ offline }) => offline) ? 'offline' : connection;
  if (state !== 'live') return { state, value: SYMBOLS[state], detail: message };
  const [value, detail] = describeViewers(viewers);
  return { state, value, detail: detail ? `${message} ${detail}` : message };
}

/** Lo que hay que leer sin pulsar nada. Una URL vencida da el mismo aviso en cada plataforma. @param {Status[]} statuses */
export const notice = (statuses) => join(statuses.filter(({ state }) => state === 'error' || state === 'warning'));

/**
 * Un botón por plataforma con su estado y sus espectadores; al pulsarlo, `line` muestra el detalle.
 * @param {HTMLElement} container @param {HTMLElement} line
 */
export function createStatus(container, line) {
  /** Por conexión: Kick tiene dos, "kick" y "kick-chat". @type {Record<string, Status>} */
  const statuses = {};
  /** @type {Partial<Record<Platform, Viewers>>} */
  const counts = {};
  /** @type {string | undefined} */
  let opened;

  const buttons = Object.entries(platforms).map(([platform, name]) => {
    const button = /** @type {HTMLButtonElement} */ (element('button', 'connection'));
    const value = element('span', '');
    button.type = 'button';
    button.hidden = true;
    button.append(picture(`icons/${platform}.svg`, '', 'platform'), value);
    button.addEventListener('click', () => {
      opened = opened === platform ? undefined : platform;
      render();
    });
    container.append(button);
    return { platform: /** @type {Platform} */ (platform), name, button, value };
  });

  function render() {
    const all = Object.values(statuses);
    const texts = [notice(all)];
    for (const { platform, name, button, value } of buttons) {
      const own = Object.entries(statuses).filter(([source]) => source.split('-')[0] === platform).map(([, status]) => status);
      const shown = describe(own, counts[platform]);
      button.hidden = !shown;
      button.ariaExpanded = String(opened === platform);
      if (!shown) continue;
      button.dataset.state = shown.state;
      button.title = button.ariaLabel = `${name}: ${shown.detail}`;
      value.textContent = shown.value;
      if (opened === platform && !texts[0].includes(shown.detail)) texts.push(shown.detail);
    }
    const text = texts.filter(Boolean).join(' ');
    line.dataset.state = worst(all);
    // Reescribir lo mismo haría que un lector de pantalla lo repita.
    if (line.textContent !== text) line.textContent = text;
  }

  return {
    /** @param {string} source @param {Status} status */
    show(source, status) {
      statuses[source] = status;
      render();
    },
    /** @param {typeof counts} changes */
    count(changes) {
      Object.assign(counts, changes);
      render();
    },
  };
}
