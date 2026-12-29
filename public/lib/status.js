// @ts-check
/** @typedef {{ state: 'connecting' | 'live' | 'error', message: string }} Status */

/** Una sola línea para todas las plataformas, con el peor estado. @param {HTMLElement} line */
export function createStatus(line) {
  /** @type {Record<string, Status>} */
  const statuses = {};
  /** @param {string} platform @param {Status} status */
  return (platform, status) => {
    statuses[platform] = status;
    const all = Object.values(statuses);
    line.dataset.state = ['error', 'connecting', 'live'].find((state) => all.some((one) => one.state === state));
    // Una URL vencida da el mismo aviso en cada plataforma.
    line.textContent = [...new Set(all.map(({ message }) => message))].filter(Boolean).join(' ');
  };
}
