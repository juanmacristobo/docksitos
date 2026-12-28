type TwitchEnv = { TWITCH_CLIENT_ID: string; TWITCH_CLIENT_SECRET: string };
export type Tokens = { access: string; refresh: string; expiresAt: number };
export type Profile = { id: string; login: string; name: string };

const SCOPES = [
  'user:read:chat',
  'user:write:chat',
  'moderator:read:followers',
  'channel:read:subscriptions',
  'bits:read',
  'channel:read:redemptions',
  'moderator:manage:banned_users',
  'moderator:manage:chat_messages',
];

export function authorizeUrl(clientId: string, redirectUri: string, state: string): string {
  const query = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: SCOPES.join(' '),
    state,
  });
  return `https://id.twitch.tv/oauth2/authorize?${query}`;
}

export function isValidState(received: string | null, expected: string | undefined): boolean {
  return !!expected && received === expected;
}

export function isAllowed(list: string | undefined, login: string): boolean {
  const allowed = (list ?? '').split(',').map((name) => name.trim().toLowerCase());
  return login !== '' && allowed.includes(login.toLowerCase());
}

export function readCookie(request: Request, name: string): string | undefined {
  const cookies = request.headers.get('cookie')?.split('; ');
  return cookies?.find((cookie) => cookie.startsWith(`${name}=`))?.slice(name.length + 1);
}

function postForm(path: string, body: Record<string, string>): Promise<Response> {
  return fetch(`https://id.twitch.tv/oauth2/${path}`, { method: 'POST', body: new URLSearchParams(body) });
}

async function readTokens(response: Response): Promise<Tokens> {
  const data = (await response.json()) as { access_token: string; refresh_token: string; expires_in: number };
  return { access: data.access_token, refresh: data.refresh_token, expiresAt: Date.now() + data.expires_in * 1000 };
}

export async function exchangeCode(env: TwitchEnv, code: string, redirectUri: string): Promise<Tokens> {
  const response = await postForm('token', {
    client_id: env.TWITCH_CLIENT_ID,
    client_secret: env.TWITCH_CLIENT_SECRET,
    code,
    grant_type: 'authorization_code',
    redirect_uri: redirectUri,
  });
  if (!response.ok) throw new Error(`Twitch rechazó el código (${response.status})`);
  return readTokens(response);
}

/** Devuelve null si Twitch ya no acepta el refresh token; cualquier otro fallo es pasajero y lanza error. */
export async function renewTokens(env: TwitchEnv, refresh: string): Promise<Tokens | null> {
  const response = await postForm('token', {
    client_id: env.TWITCH_CLIENT_ID,
    client_secret: env.TWITCH_CLIENT_SECRET,
    grant_type: 'refresh_token',
    refresh_token: refresh,
  });
  if (response.ok) return readTokens(response);

  // Un 400 también puede ser un client_id mal puesto, y eso no se arregla reconectando la cuenta.
  const { message } = (await response.json().catch(() => ({}))) as { message?: string };
  if (response.status === 401 || (response.status === 400 && /invalid refresh token/i.test(message ?? ''))) return null;
  throw new Error(`Twitch no renovó el token (${response.status})`);
}

/** Solo un 401 dice que el token ya no vale; cualquier otro fallo es pasajero y lanza error. */
export async function isTokenValid(access: string): Promise<boolean> {
  const response = await fetch('https://id.twitch.tv/oauth2/validate', { headers: { authorization: `OAuth ${access}` } });
  if (!response.ok && response.status !== 401) throw new Error(`Twitch no validó el token (${response.status})`);
  return response.ok;
}

export async function fetchProfile(env: TwitchEnv, access: string): Promise<Profile> {
  const response = await fetch('https://api.twitch.tv/helix/users', {
    headers: { authorization: `Bearer ${access}`, 'client-id': env.TWITCH_CLIENT_ID },
  });
  if (!response.ok) throw new Error(`Twitch no devolvió el perfil (${response.status})`);
  const { data } = (await response.json()) as { data: { id: string; login: string; display_name: string }[] };
  return { id: data[0].id, login: data[0].login, name: data[0].display_name };
}

export async function revokeToken(env: TwitchEnv, access: string): Promise<void> {
  const response = await postForm('revoke', { client_id: env.TWITCH_CLIENT_ID, token: access });
  if (!response.ok) throw new Error(`Twitch no revocó el token (${response.status})`);
}

function importKey(key: string): Promise<CryptoKey> {
  const bytes = Uint8Array.from(atob(key), (char) => char.charCodeAt(0));
  if (bytes.length !== 32) throw new Error('TOKEN_KEY debe tener 32 bytes en base64');
  return crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

/** Los primeros 12 bytes del resultado son el IV. */
export async function encrypt(key: string, text: string): Promise<Uint8Array> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await importKey(key), new TextEncoder().encode(text));
  return new Uint8Array([...iv, ...new Uint8Array(data)]);
}

export async function decrypt(key: string, sealed: Uint8Array): Promise<string> {
  const algorithm = { name: 'AES-GCM', iv: sealed.slice(0, 12) };
  return new TextDecoder().decode(await crypto.subtle.decrypt(algorithm, await importKey(key), sealed.slice(12)));
}

export async function sha256(text: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return btoa(String.fromCharCode(...new Uint8Array(hash)));
}
