// @ts-check
const statusLine = /** @type {HTMLElement} */ (document.querySelector('#status'));
const login = /** @type {HTMLAnchorElement} */ (document.querySelector('#login'));
const logout = /** @type {HTMLButtonElement} */ (document.querySelector('#logout'));
const docks = /** @type {HTMLElement} */ (document.querySelector('#docks'));
const docksStatus = /** @type {HTMLElement} */ (document.querySelector('#docks-status'));
const reveal = /** @type {HTMLButtonElement} */ (document.querySelector('#reveal'));
const regenerate = /** @type {HTMLButtonElement} */ (document.querySelector('#regenerate'));
const chatUrl = /** @type {HTMLInputElement} */ (document.querySelector('#chat-url'));
const activityUrl = /** @type {HTMLInputElement} */ (document.querySelector('#activity-url'));

/** Pide la clave de los docks, o una nueva con POST, y arma las dos URLs. @param {'GET' | 'POST'} method */
async function loadDocks(method) {
  const response = await fetch('/api/dock-key', { method });
  if (!response.ok) throw new Error(`/api/dock-key respondió ${response.status}`);
  const { key } = await response.json();
  chatUrl.value = `${location.origin}/chat#${key}`;
  activityUrl.value = `${location.origin}/activity#${key}`;
  docks.hidden = false;
}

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
  await loadDocks('GET').catch(() => { statusLine.textContent += '. No se pudieron cargar las URLs de tus docks: recarga la página.'; });
}

for (const button of /** @type {NodeListOf<HTMLButtonElement>} */ (document.querySelectorAll('[data-copy]'))) {
  const input = button.dataset.copy === 'chat-url' ? chatUrl : activityUrl;
  button.addEventListener('click', async () => {
    // Vaciarlo antes hace que el lector de pantalla repita el aviso al copiar otra vez.
    docksStatus.textContent = '';
    try {
      await navigator.clipboard.writeText(input.value);
      docksStatus.textContent = `${input.labels?.[0].textContent} copiada.`;
    } catch {
      docksStatus.textContent = 'No se pudo copiar. Pulsa "Mostrar URLs" y cópiala a mano.';
    }
  });
}

reveal.addEventListener('click', () => {
  const show = chatUrl.type === 'password';
  chatUrl.type = activityUrl.type = show ? 'text' : 'password';
  reveal.textContent = show ? 'Ocultar URLs' : 'Mostrar URLs';
});

regenerate.addEventListener('click', async () => {
  if (!confirm('Las URLs actuales dejarán de funcionar y tendrás que pegar las nuevas en OBS. ¿Regenerarlas?')) return;
  regenerate.disabled = true;
  docksStatus.textContent = '';
  try {
    await loadDocks('POST');
    docksStatus.textContent = 'URLs regeneradas. Copia las nuevas y pégalas en OBS.';
  } catch {
    docksStatus.textContent = 'No se pudieron regenerar. Recarga la página y prueba de nuevo.';
  }
  regenerate.disabled = false;
});

logout.addEventListener('click', async () => {
  const response = await fetch('/auth/logout', { method: 'POST' }).catch(() => null);
  if (response?.ok) location.reload();
  else statusLine.textContent = 'No se pudo salir. Prueba de nuevo.';
});

showAccount().catch(() => { statusLine.textContent = 'No se pudo cargar tu cuenta. Recarga la página.'; });
