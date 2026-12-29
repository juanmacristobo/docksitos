import { act } from './actions.ts';
import { fetchKickAccount, kickAuthorizeUrl, receiveKick, subscribeKick } from './kick.ts';
import {
  authorizeUrl, exchangeCode, fetchProfile, isAllowed, isValidState, readCookie, revokeToken, sha256,
} from './oauth.ts';
import { createTikTokToken, parseTikTokUser } from './tiktok.ts';
import { badges, subscribe } from './twitch.ts';
import { SESSION_SECONDS } from './user.ts';
import { viewers } from './viewers.ts';

export { KickRelay } from './kick-relay.ts';
export { User } from './user.ts';

function cookie(url: URL, name: string, value: string, maxAge: number): string {
  const secure = url.protocol === 'http:' && url.hostname === 'localhost' ? '' : '; Secure';
  return `${name}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure}`;
}

const NO_STORE = { 'cache-control': 'no-store' };
const unauthorized = () => Response.json({ error: 'No has entrado' }, { status: 401, headers: NO_STORE });

/** Sesiones y docks usan el mismo formato: `<id de Twitch>.<secreto>`. */
function parseKey(text: string | undefined): { id: string; secret: string } | null {
  const [, id, secret] = text?.match(/^(\d{1,20})\.([0-9a-f-]{36})$/) ?? [];
  return id ? { id, secret } : null;
}

const readSession = (request: Request) => parseKey(readCookie(request, 'session'));

// Quitar a alguien de la lista también corta sus sesiones abiertas y sus docks.
async function getUser(request: Request, env: Env) {
  const session = readSession(request);
  const user = session && (await env.USERS.getByName(session.id).me(session.secret));
  return user && isAllowed(env.ALLOWED_TWITCH_LOGINS, user.login) ? user : null;
}

async function getKeyUser(text: string | undefined, env: Env) {
  const key = parseKey(text);
  const user = key && (await env.USERS.getByName(key.id).dockOwner(key.secret));
  return user && isAllowed(env.ALLOWED_TWITCH_LOGINS, user.login) ? user : null;
}

/** Acepta la clave de un dock o la sesión. Si llega una clave, solo cuenta ella: una URL regenerada no debe revivir por la cookie. */
async function getDockUser(request: Request, env: Env) {
  const authorization = request.headers.get('authorization');
  return authorization === null ? getUser(request, env) : getKeyUser(authorization.replace(/^Bearer /i, ''), env);
}

/** Rechaza las peticiones que lanza otra web con la cookie del usuario. */
function rejectForeignOrigin(request: Request, url: URL): Response | null {
  if (request.headers.get('origin') === url.origin) return null;
  return Response.json({ error: 'Origen no permitido' }, { status: 403 });
}

function startLogin(url: URL, env: Env): Response {
  const state = crypto.randomUUID();
  return new Response(null, {
    status: 302,
    headers: {
      location: authorizeUrl(env.TWITCH_CLIENT_ID, `${url.origin}/auth/twitch/callback`, state),
      'set-cookie': cookie(url, 'state', state, 600),
      'cache-control': 'no-store',
    },
  });
}

/** `message` es siempre un texto fijo: se inserta sin escapar. */
function notice(headers: Headers, status: number, message: string): Response {
  headers.set('content-type', 'text/html; charset=utf-8');
  return new Response(
    `<!doctype html><html lang="es"><meta name="viewport" content="width=device-width"><title>docksitos</title>
<style>body{margin:2rem;background:#111;color:#eee;font:16px/1.5 system-ui,sans-serif}a{color:#bf94ff}</style>
<main><h1>No se pudo entrar</h1><p>${message}</p><p><a href="/">Volver</a></p></main></html>`,
    { status, headers },
  );
}

async function finishLogin(request: Request, url: URL, env: Env): Promise<Response> {
  const headers = new Headers({ 'cache-control': 'no-store' });
  headers.append('set-cookie', cookie(url, 'state', '', 0));

  if (!isValidState(url.searchParams.get('state'), readCookie(request, 'state'))) {
    return notice(headers, 400, 'El intento de entrada venció o no es válido. Prueba de nuevo.');
  }
  if (url.searchParams.get('error') === 'access_denied') {
    return notice(headers, 403, 'Cancelaste el permiso en Twitch. Sin él, docksitos no puede conectarse a tu canal.');
  }

  try {
    const code = url.searchParams.get('code');
    if (!code) throw new Error(`Twitch volvió sin código (${url.searchParams.get('error')})`);
    const tokens = await exchangeCode(env, code, `${url.origin}/auth/twitch/callback`);
    const profile = await fetchProfile(env, tokens.access);
    if (!isAllowed(env.ALLOWED_TWITCH_LOGINS, profile.login)) {
      await revokeToken(env, tokens.access).catch((error) => console.error(error.message));
      return notice(headers, 403, 'Tu cuenta de Twitch no está en la lista de cuentas permitidas. No se guardó nada.');
    }
    const secret = await env.USERS.getByName(profile.id).login(profile, tokens);
    headers.append('set-cookie', cookie(url, 'session', `${profile.id}.${secret}`, SESSION_SECONDS));
    headers.set('location', '/');
    return new Response(null, { status: 302, headers });
  } catch (error) {
    console.error('Falló la entrada con Twitch:', (error as Error).message);
    return notice(headers, 502, 'No se pudo completar la conexión con Twitch. Prueba de nuevo en un momento.');
  }
}

/** Kick se agrega a una cuenta que ya entró con Twitch. La cookie lleva `<state>.<verificador de PKCE>`. */
async function startKick(request: Request, url: URL, env: Env): Promise<Response> {
  if (!(await getUser(request, env))) return new Response(null, { status: 302, headers: { location: '/', ...NO_STORE } });
  const state = crypto.randomUUID();
  const verifier = crypto.randomUUID() + crypto.randomUUID();
  const challenge = (await sha256(verifier)).replaceAll('+', '-').replaceAll('/', '_').replace('=', '');
  return new Response(null, {
    status: 302,
    headers: {
      location: kickAuthorizeUrl(env.KICK_CLIENT_ID, `${url.origin}/auth/kick/callback`, state, challenge),
      'set-cookie': cookie(url, 'kick', `${state}.${verifier}`, 600),
      ...NO_STORE,
    },
  });
}

async function finishKick(request: Request, url: URL, env: Env): Promise<Response> {
  const headers = new Headers({ ...NO_STORE, 'set-cookie': cookie(url, 'kick', '', 0) });
  const [state, verifier] = readCookie(request, 'kick')?.split('.') ?? [];
  if (!isValidState(url.searchParams.get('state'), state)) {
    return notice(headers, 400, 'El intento de conectar Kick venció o no es válido. Prueba de nuevo.');
  }
  const user = await getUser(request, env);
  if (!user) return notice(headers, 401, 'Entra primero con Twitch y después conecta Kick.');
  const code = url.searchParams.get('code');
  if (!code) return notice(headers, 403, 'Kick no dio el permiso. Sin él, docksitos no sabe cuál es tu canal.');
  try {
    const { account, tokens } = await fetchKickAccount(env, code, verifier, `${url.origin}/auth/kick/callback`);
    await env.USERS.getByName(user.id).setKick(account, tokens);
    headers.set('location', '/');
    return new Response(null, { status: 302, headers });
  } catch (error) {
    console.error('Falló la conexión con Kick:', (error as Error).message);
    return notice(headers, 502, 'No se pudo completar la conexión con Kick. Prueba de nuevo en un momento.');
  }
}

async function logout(request: Request, url: URL, env: Env): Promise<Response> {
  const rejection = rejectForeignOrigin(request, url);
  if (rejection) return rejection;
  const session = readSession(request);
  if (session) await env.USERS.getByName(session.id).logout(session.secret);
  return new Response(null, { status: 204, headers: { 'set-cookie': cookie(url, 'session', '', 0) } });
}

async function me(request: Request, env: Env): Promise<Response> {
  const user = await getUser(request, env);
  if (!user) return unauthorized();
  const { login, name, reconnect, tiktok, kick, kickReconnect } = user;
  return Response.json({ login, name, reconnect, tiktok, kick, kickReconnect }, { headers: NO_STORE });
}

async function dockKey(request: Request, url: URL, env: Env): Promise<Response> {
  const renew = request.method === 'POST';
  const rejection = renew ? rejectForeignOrigin(request, url) : null;
  if (rejection) return rejection;
  const user = await getUser(request, env);
  if (!user) return unauthorized();
  const account = env.USERS.getByName(user.id);
  if (!renew) return Response.json({ key: `${user.id}.${await account.dockSecret()}` }, { headers: NO_STORE });

  const key = `${user.id}.${await account.renewDockSecret()}`;
  // Los docks siguen conectados: sin esto, uno abierto con la URL vieja seguiría recibiendo.
  const closed = await account.closeDocks().then(() => true, (error) => {
    console.error('No se cortaron los docks abiertos:', error.message);
    return false;
  });
  return Response.json({ key, closed }, { headers: NO_STORE });
}

/** Un usuario vacío quita TikTok. */
async function saveTikTokUser(request: Request, url: URL, env: Env): Promise<Response> {
  const rejection = rejectForeignOrigin(request, url);
  if (rejection) return rejection;
  const account = await getUser(request, env);
  if (!account) return unauthorized();
  const { user: input } = ((await request.json().catch(() => null)) ?? {}) as { user?: unknown };
  const user = parseTikTokUser(input);
  if (!user && input !== '') return Response.json({ error: 'Usuario de TikTok no válido' }, { status: 400 });
  await env.USERS.getByName(account.id).setTikTokUser(user);
  return Response.json({ user });
}

/** Solo da acceso al canal guardado: una URL de dock filtrada no sirve para mirar otros con la cuota de Euler. */
async function tiktokToken(env: Env, userId: string): Promise<Response> {
  const user = await env.USERS.getByName(userId).tiktokUser();
  if (!user) return Response.json({ user: null }, { headers: NO_STORE });
  return createTikTokToken(env, user);
}

/** Un navegador no puede mandar encabezados propios en un WebSocket: la clave viaja como subprotocolo, no en la URL. */
async function kickEvents(request: Request, url: URL, env: Env): Promise<Response> {
  const user = await getKeyUser(request.headers.get('sec-websocket-protocol')?.split(/,\s*/)[1], env);
  if (!user) return unauthorized();
  if (request.headers.get('upgrade') !== 'websocket' || !['chat', 'activity'].includes(url.searchParams.get('dock') ?? '')) {
    return Response.json({ error: 'Pedido no válido' }, { status: 400 });
  }
  const account = await env.USERS.getByName(user.id).kick();
  return account ? env.KICK.getByName(account.id).fetch(request) : Response.json({ error: 'Kick no está conectado' }, { status: 404 });
}

async function forDocks(request: Request, env: Env, reply: (userId: string) => Promise<Response>): Promise<Response> {
  const user = await getDockUser(request, env);
  return user ? reply(user.id) : unauthorized();
}

/** Solo con la clave de un dock: con la cookie, otra web podría escribir o banear en nombre del usuario. */
async function actOnChat(request: Request, env: Env): Promise<Response> {
  return request.headers.has('authorization') ? forDocks(request, env, (id) => act(env, id, request)) : unauthorized();
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    switch (`${request.method} ${url.pathname}`) {
      case 'GET /auth/twitch': return startLogin(url, env);
      case 'GET /auth/twitch/callback': return finishLogin(request, url, env);
      case 'GET /auth/kick': return startKick(request, url, env);
      case 'GET /auth/kick/callback': return finishKick(request, url, env);
      case 'POST /webhooks/kick': return receiveKick(request, env);
      case 'POST /auth/logout': return logout(request, url, env);
      case 'GET /api/me': return me(request, env);
      case 'GET /api/dock-key':
      case 'POST /api/dock-key': return dockKey(request, url, env);
      case 'POST /api/tiktok/user': return saveTikTokUser(request, url, env);
      case 'POST /api/tiktok/token': return forDocks(request, env, (id) => tiktokToken(env, id));
      case 'GET /api/viewers': return forDocks(request, env, (id) => viewers(env, id));
      case 'POST /api/chat': return actOnChat(request, env);
      case 'POST /api/kick/subscribe': return forDocks(request, env, (id) => subscribeKick(env, id));
      case 'GET /api/kick/events': return kickEvents(request, url, env);
      case 'POST /api/twitch/subscribe': return forDocks(request, env, (id) => subscribe(env, id, request));
      case 'GET /api/twitch/badges': return forDocks(request, env, (id) => badges(env, id));
    }
    return Response.json({ error: 'No encontrado' }, { status: 404 });
  },
} satisfies ExportedHandler<Env>;
