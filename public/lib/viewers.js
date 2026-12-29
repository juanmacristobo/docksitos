// @ts-check
const POLL_MS = 50_000;

/**
 * Los espectadores de Twitch y Kick. Los de TikTok llegan con su chat.
 * @param {string} key @param {(counts: { twitch?: import('./status').Viewers, kick?: import('./status').Viewers }) => void} show
 */
export async function pollViewers(key, show) {
  try {
    const response = await fetch('/api/viewers', { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15_000) });
    // La conexión con Twitch ya explica qué hacer con una clave inválida.
    if (response.status === 401) return;
    if (!response.ok) throw new Error(`/api/viewers respondió ${response.status}`);
    const { twitch, kick } = await response.json();
    show({ twitch, kick });
  } catch (error) {
    console.error('No se contaron los espectadores:', error);
    show({ twitch: 'error', kick: 'error' });
  }
  setTimeout(pollViewers, POLL_MS, key, show);
}
