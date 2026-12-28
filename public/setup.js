// @ts-check
const statusLine = /** @type {HTMLElement} */ (document.querySelector('#status'));
const login = /** @type {HTMLAnchorElement} */ (document.querySelector('#login'));
const logout = /** @type {HTMLButtonElement} */ (document.querySelector('#logout'));

async function showAccount() {
  const response = await fetch('/api/me');
  if (response.status === 401) {
    statusLine.textContent = 'Conecta tu cuenta para empezar.';
    login.hidden = false;
    return;
  }
  if (!response.ok) throw new Error(`/api/me respondió ${response.status}`);

  const user = await response.json();
  statusLine.textContent = `Conectado como ${user.name}`;
  if (user.reconnect) {
    statusLine.textContent = `${user.name}, Twitch pide que vuelvas a conectar tu cuenta.`;
    login.textContent = 'Volver a conectar Twitch';
    login.hidden = false;
  }
  logout.hidden = false;
}

logout.addEventListener('click', async () => {
  const response = await fetch('/auth/logout', { method: 'POST' }).catch(() => null);
  if (response?.ok) location.reload();
  else statusLine.textContent = 'No se pudo salir. Prueba de nuevo.';
});

showAccount().catch(() => { statusLine.textContent = 'No se pudo cargar tu cuenta. Recarga la página.'; });
