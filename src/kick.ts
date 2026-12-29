// API de Kick: https://docs.kick.com
import { verifyKickSignature } from './kick-webhook.ts';
import type { Tokens } from './oauth.ts';

export type KickAccount = { id: string; name: string };

/** Eventos que se piden a Kick y los docks que los muestran. */
const EVENTS = new Map([
  ['chat.message.sent', ['chat']],
  ['moderation.banned', ['chat']],
  ['channel.followed', ['activity']],
  ['channel.subscription.new', ['chat', 'activity']],
  ['channel.subscription.renewal', ['chat', 'activity']],
  ['channel.subscription.gifts', ['chat', 'activity']],
  ['kicks.gifted', ['chat', 'activity']],
]);

// A los eventos se suscribe la app con su propio permiso, sin events:subscribe.
const SCOPES = ['user:read', 'chat:write', 'moderation:ban', 'moderation:chat_message:manage'];

export function kickAuthorizeUrl(clientId: string, redirectUri: string, state: string, challenge: string): string {
  const query = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: SCOPES.join(' '),
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  });
  return `https://id.kick.com/oauth/authorize?${query}`;
}

function requestToken(env: Env, params: Record<string, string>): Promise<Response> {
  const body = new URLSearchParams({ client_id: env.KICK_CLIENT_ID, client_secret: env.KICK_CLIENT_SECRET, ...params });
  return fetch('https://id.kick.com/oauth/token', { method: 'POST', body });
}

async function readTokens(response: Response): Promise<Tokens> {
  if (!response.ok) throw new Error(`Kick no dio acceso (${response.status})`);
  const data = (await response.json()) as { access_token: string; refresh_token: string; expires_in: number | string };
  return { access: data.access_token, refresh: data.refresh_token, expiresAt: Date.now() + Number(data.expires_in) * 1000 };
}

/** null si Kick ya no acepta el refresh token; cualquier otro fallo es pasajero y lanza error. */
export async function renewKickTokens(env: Env, refresh: string): Promise<Tokens | null> {
  const response = await requestToken(env, { grant_type: 'refresh_token', refresh_token: refresh });
  return response.status === 400 ? null : readTokens(response);
}

let cachedToken: { value: string; expiresAt: number } | undefined;

/** Acceso de la app, no del usuario. Kick lo da por 60 días. */
async function appToken(env: Env): Promise<string> {
  if (!cachedToken || cachedToken.expiresAt <= Date.now()) {
    const { access } = await readTokens(await requestToken(env, { grant_type: 'client_credentials' }));
    cachedToken = { value: access, expiresAt: Date.now() + 60 * 60 * 1000 };
  }
  return cachedToken.value;
}

function send(path: string, token: string, body?: unknown, method = body ? 'POST' : 'GET'): Promise<Response> {
  return fetch(`https://api.kick.com/public/v1/${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
}

/** Llama a la API de Kick en nombre del dueño del canal. Devuelve null si hay que volver a conectar Kick. */
export async function kickAsOwner(
  env: Env, account: { kickToken(rejected?: string): Promise<string | null> }, path: string, body?: unknown, method?: string,
): Promise<Response | null> {
  const access = await account.kickToken();
  if (!access) return null;
  const response = await send(path, access, body, method);
  if (response.status !== 401) return response;
  const renewed = await account.kickToken(access);
  const retry = renewed && (await send(path, renewed, body, method));
  return retry && retry.status !== 401 ? retry : null;
}

/** Con el permiso de la app. */
async function api<T>(path: string, token: string, body?: unknown): Promise<T> {
  const response = await send(path, token, body);
  if (response.status === 401) cachedToken = undefined;
  if (!response.ok) throw new Error(`${path}: ${response.status} ${await response.text()}`);
  return ((await response.json()) as { data: T }).data;
}

export async function fetchKickAccount(
  env: Env, code: string, verifier: string, redirectUri: string,
): Promise<{ account: KickAccount; tokens: Tokens }> {
  const params = { grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirectUri };
  const tokens = await readTokens(await requestToken(env, params));
  const [user] = await api<{ user_id: number; name: string }[]>('users', tokens.access);
  return { account: { id: String(user.user_id), name: user.name }, tokens };
}

/** Crea las suscripciones que falten: Kick las quita si los avisos fallan más de un día. */
export async function subscribeKick(env: Env, userId: string): Promise<Response> {
  const headers = { 'cache-control': 'no-store' };
  const account = await env.USERS.getByName(userId).kick();
  if (!account) return Response.json({ user: null }, { headers });
  try {
    const token = await appToken(env);
    const path = 'events/subscriptions';
    const current = await api<{ event: string }[] | null>(`${path}?broadcaster_user_id=${account.id}`, token);
    const missing = [...EVENTS.keys()].filter((name) => !current?.some(({ event }) => event === name));
    const results = missing.length
      ? await api<{ name: string; error?: string }[]>(path, token, {
        broadcaster_user_id: Number(account.id),
        events: missing.map((name) => ({ name, version: 1 })),
        method: 'webhook',
      })
      : [];
    const [{ slug }] = await api<{ slug: string }[]>(`channels?broadcaster_user_id=${account.id}`, token);
    const failed = results.filter(({ error }) => error);
    if (failed.length) console.error('Kick no aceptó:', JSON.stringify(failed));
    return Response.json({ user: account.name, slug, failed: failed.map(({ name }) => name) }, { headers });
  } catch (error) {
    console.error('Falló la suscripción a Kick:', (error as Error).message);
    return Response.json({ error: 'Kick no respondió' }, { status: 502, headers });
  }
}

/** null: fuera de línea. */
export async function kickViewers(env: Env, account: KickAccount): Promise<number | null> {
  const [{ stream }] = await api<{ stream?: { is_live: boolean; viewer_count: number } }[]>(
    `channels?broadcaster_user_id=${account.id}`, await appToken(env));
  return stream?.is_live ? stream.viewer_count : null;
}

// Kick puede cambiar la clave en cualquier momento. Los avisos rechazados mientras tanto los vuelve a enviar.
const KEY_TTL_MS = 5 * 60 * 1000;
let cachedKey = { pem: '', expiresAt: 0 };

async function publicKey(): Promise<string> {
  if (cachedKey.expiresAt <= Date.now()) {
    const response = await fetch('https://api.kick.com/public/v1/public-key');
    if (!response.ok) throw new Error(`Kick no dio su clave pública (${response.status})`);
    const { data } = (await response.json()) as { data: { public_key: string } };
    cachedKey = { pem: data.public_key, expiresAt: Date.now() + KEY_TTL_MS };
  }
  return cachedKey.pem;
}

/** Recibe un aviso de Kick y lo pasa a los docks abiertos. No se guarda nada. */
export async function receiveKick(request: Request, env: Env): Promise<Response> {
  const { headers } = request;
  if (!headers.has('kick-event-signature')) return new Response(null, { status: 401 });
  const text = await request.text();
  if (!(await verifyKickSignature(headers, text, await publicKey()))) return new Response(null, { status: 401 });

  const body = JSON.parse(text) as { broadcaster?: { user_id?: number } };
  const type = headers.get('kick-event-type') ?? '';
  const docks = EVENTS.get(type);
  const channel = body.broadcaster?.user_id;
  if (docks && channel) {
    // Los repetidos los descarta el dock por id: aquí habría que guardarlos.
    const event = { type, id: headers.get('kick-event-message-id'), at: Date.parse(headers.get('kick-event-message-timestamp')!), body };
    await env.KICK.getByName(String(channel)).deliver(JSON.stringify(event), docks);
  }
  return new Response(null, { status: 200 });
}
