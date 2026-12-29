// @ts-check
import { platforms } from './feed.js';

/**
 * Escribe o modera en el canal propio. Devuelve '' o el error, listo para mostrar.
 * @param {string} key @param {{ platform: string, action: string, [field: string]: unknown }} input @returns {Promise<string>}
 */
export async function act(key, input) {
  const name = platforms[/** @type {keyof typeof platforms} */ (input.platform)];
  try {
    const response = await fetch('/api/chat', {
      method: 'POST',
      headers: { authorization: `Bearer ${key}` },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(15_000),
    });
    if (response.ok) return '';
    return (await response.json()).error ?? `${name} no respondió.`;
  } catch (error) {
    console.error(`Falló ${input.action} en ${name}:`, error);
    // El pedido pudo haber llegado: reintentar a ciegas podría repetir el mensaje.
    return `No hubo respuesta de ${name}. Mira si se hizo antes de repetirlo.`;
  }
}

/**
 * Manda el texto a las plataformas marcadas. Si una falla, el texto queda y solo esa sigue marcada, para no repetirlo en la otra.
 * @param {string} key @param {HTMLFormElement} form @param {(text: string) => void} say
 */
export function createComposer(key, form, say) {
  const targets = /** @type {HTMLButtonElement[]} */ ([...form.querySelectorAll('[data-platform]')]);
  const input = /** @type {HTMLInputElement} */ (form.elements.namedItem('text'));
  const isOn = (/** @type {HTMLButtonElement} */ target) => !target.hidden && target.ariaPressed === 'true';
  let busy = false;
  /** Las que estaban marcadas antes de una falla parcial. @type {HTMLButtonElement[]} */
  let chosen = [];

  for (const target of targets) {
    target.addEventListener('click', () => {
      target.ariaPressed = String(!isOn(target));
      chosen = [];
    });
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (busy || !text) return;
    const selected = targets.filter(isOn);
    if (!selected.length) return say('Marca al menos una plataforma para enviar.');

    busy = input.readOnly = true;
    say('');
    const errors = await Promise.all(selected.map((target) => act(key, { platform: target.dataset.platform ?? '', action: 'send', text })));
    busy = input.readOnly = false;

    say(errors.filter(Boolean).join(' '));
    if (errors.some(Boolean)) {
      if (!chosen.length) chosen = selected;
      selected.forEach((target, index) => { target.ariaPressed = String(!!errors[index]); });
      return;
    }
    input.value = '';
    for (const target of chosen) target.ariaPressed = 'true';
    chosen = [];
  });

  return {
    /** Muestra la plataforma cuando su canal está conectado. @param {string} platform */
    enable(platform) {
      for (const target of targets) if (target.dataset.platform === platform) target.hidden = false;
    },
  };
}
