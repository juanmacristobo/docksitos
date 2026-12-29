// @ts-check
const statusLine = /** @type {HTMLElement} */ (document.querySelector('#status'));
const login = /** @type {HTMLAnchorElement} */ (document.querySelector('#login'));
const logout = /** @type {HTMLButtonElement} */ (document.querySelector('#logout'));
const docks = /** @type {HTMLElement} */ (document.querySelector('#docks'));
const docksStatus = /** @type {HTMLElement} */ (document.querySelector('#docks-status'));
const reveal = /** @type {HTMLButtonElement} */ (document.querySelector('#reveal'));
const regenerate = /** @type {HTMLButtonElement} */ (document.querySelector('#regenerate'));
const tiktok = /** @type {HTMLFormElement} */ (document.querySelector('#tiktok'));
const tiktokUser = /** @type {HTMLInputElement} */ (document.querySelector('#tiktok-user'));
const tiktokStatus = /** @type {HTMLElement} */ (document.querySelector('#tiktok-status'));
const kick = /** @type {HTMLElement} */ (document.querySelector('#kick'));
const kickStatus = /** @type {HTMLElement} */ (document.querySelector('#kick-status'));
const kickLogin = /** @type {HTMLAnchorElement} */ (document.querySelector('#kick-login'));
const chatUrl = /** @type {HTMLInputElement} */ (document.querySelector('#chat-url'));
const activityUrl = /** @type {HTMLInputElement} */ (document.querySelector('#activity-url'));

/** Pide la clave de los docks, o una nueva con POST, y arma las dos URLs. @param {'GET' | 'POST'} method */
async function loadDocks(method) {
  const response = await fetch('/api/dock-key', { method });
  if (!response.ok) throw new Error(`/api/dock-key respondió ${response.status}`);
  const { key, closed } = await response.json();
  chatUrl.value = `${location.origin}/chat#${key}`;
  activityUrl.value = `${location.origin}/activity#${key}`;
  docks.hidden = false;
  return closed;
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
  tiktokUser.value = user.tiktok ?? '';
  tiktok.hidden = false;
  if (user.kick) {
    kickStatus.textContent = `Canal conectado: ${user.kick}. Vuelve a abrir los docks en OBS para aplicarlo.`;
    kickLogin.textContent = 'Cambiar de canal';
    if (user.kickReconnect) {
      kickStatus.textContent = `Canal conectado: ${user.kick}. Para escribir y moderar desde el dock, vuelve a conectarlo.`;
      kickLogin.textContent = 'Volver a conectar Kick';
    }
  }
  kick.hidden = false;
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
    const closed = await loadDocks('POST');
    docksStatus.textContent = `URLs regeneradas. Copia las nuevas y pégalas en OBS.${closed ? '' : ' No se pudieron cortar los docks que ya estaban abiertos: ciérralos.'}`;
  } catch {
    docksStatus.textContent = 'No se pudieron regenerar. Recarga la página y prueba de nuevo.';
  }
  regenerate.disabled = false;
});

tiktok.addEventListener('submit', async (event) => {
  event.preventDefault();
  tiktokStatus.textContent = '';
  const response = await fetch('/api/tiktok/user', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ user: tiktokUser.value.trim() }),
  }).catch(() => null);
  if (response?.status === 400) {
    tiktokStatus.textContent = 'Ese usuario no es válido. Escríbelo como aparece en tu perfil, por ejemplo @ana.live.';
    return;
  }
  if (!response?.ok) {
    tiktokStatus.textContent = 'No se pudo guardar. Recarga la página y prueba de nuevo.';
    return;
  }
  const { user } = await response.json();
  tiktokUser.value = user ?? '';
  tiktokStatus.textContent = `${user ? `Guardado: @${user}` : 'TikTok quitado'}. Vuelve a abrir el Dock Chat en OBS para aplicarlo.`;
});

logout.addEventListener('click', async () => {
  const response = await fetch('/auth/logout', { method: 'POST' }).catch(() => null);
  if (response?.ok) location.reload();
  else statusLine.textContent = 'No se pudo salir. Prueba de nuevo.';
});

showAccount().catch(() => { statusLine.textContent = 'No se pudo cargar tu cuenta. Recarga la página.'; });
