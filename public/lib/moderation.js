// @ts-check
import { act } from './composer.js';
import { platforms } from './feed.js';

/** @typedef {import('./types').FeedEvent} FeedEvent */

/** TikTok no se modera desde aquí, y ninguna plataforma deja moderar al dueño del canal. @param {FeedEvent} event */
export const canModerate = ({ platform, userId, badges }) =>
  platform !== 'tiktok' && !!userId && !badges?.some(({ id }) => id.split('/')[0] === 'broadcaster');

const done = {
  delete: () => 'mensaje borrado',
  timeout: (/** @type {string | undefined} */ minutes) => `silenciado por ${minutes === '60' ? '1 hora' : `${minutes} min`}`,
  ban: () => 'baneado',
  unban: () => 'ya puede volver a escribir',
};

/**
 * Ventana para moderar a quien escribió. Los botones llevan `data-action`, y el ban se pulsa dos veces.
 * @param {string} key @param {HTMLDialogElement} dialog
 * @param {{ say: (text: string, failed: boolean) => void, remove: (removal: import('./types').Removal) => void }} options
 * @returns {(event: FeedEvent) => void}
 */
export function createModeration(key, dialog, { say, remove }) {
  const [title, quote] = /** @type {HTMLElement[]} */ ([...dialog.querySelectorAll('h2, p')]);
  const buttons = /** @type {HTMLButtonElement[]} */ ([...dialog.querySelectorAll('[data-action]')]);
  const ban = /** @type {HTMLButtonElement} */ (buttons.find(({ dataset }) => dataset.action === 'ban'));
  /** @type {FeedEvent} */
  let event;

  /** @param {boolean} asking */
  function askBan(asking) {
    ban.dataset.asking = asking ? 'true' : '';
    ban.textContent = asking ? 'Pulsa otra vez para banear' : 'Banear';
  }

  for (const button of buttons) {
    button.addEventListener('click', async ({ detail }) => {
      // `detail` cuenta los clics seguidos: un doble clic no es una confirmación.
      if (button === ban && (!ban.dataset.asking || detail > 1)) return askBan(true);
      dialog.close();
      const { platform, id, user, userId } = event;
      const { minutes } = button.dataset;
      const action = /** @type {keyof typeof done} */ (button.dataset.action);
      const error = await act(key, action === 'delete'
        ? { platform, action, messageId: id }
        : { platform, action, userId, ...(minutes && { minutes: Number(minutes) }) });
      say(error || `${user}: ${done[action](minutes)} en ${platforms[platform]}.`, !!error);
      // Twitch también avisa, pero Kick no avisa de un mensaje borrado.
      if (!error && action !== 'unban') remove({ platform, kind: 'remove', ...(action === 'delete' ? { messageId: id } : { userId }) });
    });
  }

  return (selected) => {
    event = selected;
    askBan(false);
    title.textContent = `${event.user} (${platforms[event.platform]})`;
    quote.textContent = event.parts?.map(({ text }) => text).join('') ?? '';
    for (const button of buttons) if (button.dataset.action === 'delete') button.hidden = event.kind !== 'message';
    dialog.showModal();
  };
}
