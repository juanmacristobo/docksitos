// @ts-check
import { element, picture, platforms } from './feed.js';

const POLL_MS = 50_000;

/** @typedef {number | 'offline' | 'error'} Viewers */

/** @param {Viewers} viewers @returns {[text: string, title: string]} */
function describe(viewers) {
  if (viewers === 'offline') return ['–', 'fuera de línea'];
  if (viewers === 'error') return ['⚠', 'no se pudo consultar'];
  return [viewers.toLocaleString('es'), viewers === 1 ? 'espectador' : 'espectadores'];
}

/** Espectadores de cada plataforma; la que no tiene valor no se muestra. @param {HTMLElement} container */
export function createViewers(container) {
  /** @type {Partial<Record<keyof typeof platforms, Viewers>>} */
  const all = {};
  /** @param {typeof all} changes */
  return (changes) => {
    Object.assign(all, changes);
    container.replaceChildren(...Object.entries(platforms).flatMap(([platform, name]) => {
      const viewers = all[/** @type {keyof typeof platforms} */ (platform)];
      if (viewers === undefined) return [];
      const [text, title] = describe(viewers);
      const item = element('span', 'viewers');
      item.title = `${name}: ${typeof viewers === 'number' ? `${text} ` : ''}${title}`;
      const value = element('span', '', text);
      if (typeof viewers !== 'number') value.ariaHidden = 'true';
      item.append(picture(`icons/${platform}.svg`, name, 'platform'), ' ', value, element('span', 'sr-only', ` ${title}`));
      return item;
    }));
  };
}

/** Los de Twitch y Kick. @param {string} key @param {ReturnType<typeof createViewers>} show */
export async function pollViewers(key, show) {
  try {
    const response = await fetch('/api/viewers', { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15_000) });
    // La conexión con Twitch ya explica qué hacer con una clave inválida.
    if (response.status === 401) return show({ twitch: undefined, kick: undefined });
    if (!response.ok) throw new Error(`/api/viewers respondió ${response.status}`);
    const { twitch, kick } = await response.json();
    show({ twitch, kick });
  } catch (error) {
    console.error('No se contaron los espectadores:', error);
    show({ twitch: 'error' });
  }
  setTimeout(pollViewers, POLL_MS, key, show);
}
