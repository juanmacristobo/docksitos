import {
  authorizeUrl, exchangeCode, fetchProfile, isAllowed, isValidState, readCookie, revokeToken,
} from './oauth.ts';
import { createTikTokToken, isWaitingToStart, parseTikTokUser } from './tiktok.ts';
import { badges, closeDocks, subscribe } from './twitch.ts';
import { SESSION_SECONDS } from './user.ts';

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

/** Acepta la clave de un dock o la sesión. Si llega una clave, solo cuenta ella: una URL regenerada no debe revivir por la cookie. */
async function getDockUser(request: Request, env: Env) {
  const authorization = request.headers.get('authorization');
  if (authorization === null) return getUser(request, env);
  const key = parseKey(authorization.replace(/^Bearer /i, ''));
  const user = key && (await env.USERS.getByName(key.id).dockOwner(key.secret));
  return user && isAllowed(env.ALLOWED_TWITCH_LOGINS, user.login) ? user : null;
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

async function finishLogin(request: Request, url: URL, env: Env): Promise<Response> {
  const headers = new Headers({ 'cache-control': 'no-store' });
  headers.append('set-cookie', cookie(url, 'state', '', 0));

  /** `message` es siempre un texto fijo: se inserta sin escapar. */
  const notice = (status: number, message: string) => {
    headers.set('content-type', 'text/html; charset=utf-8');
    return new Response(
      `<!doctype html><html lang="es"><meta name="viewport" content="width=device-width"><title>docksitos</title>
<style>body{margin:2rem;background:#111;color:#eee;font:16px/1.5 system-ui,sans-serif}a{color:#bf94ff}</style>
<main><h1>No se pudo entrar</h1><p>${message}</p><p><a href="/">Volver</a></p></main></html>`,
      { status, headers },
    );
  };

  if (!isValidState(url.searchParams.get('state'), readCookie(request, 'state'))) {
    return notice(400, 'El intento de entrada venció o no es válido. Prueba de nuevo.');
  }
  if (url.searchParams.get('error') === 'access_denied') {
    return notice(403, 'Cancelaste el permiso en Twitch. Sin él, docksitos no puede conectarse a tu canal.');
  }

  try {
    const code = url.searchParams.get('code');
    if (!code) throw new Error(`Twitch volvió sin código (${url.searchParams.get('error')})`);
    const tokens = await exchangeCode(env, code, `${url.origin}/auth/twitch/callback`);
    const profile = await fetchProfile(env, tokens.access);
    if (!isAllowed(env.ALLOWED_TWITCH_LOGINS, profile.login)) {
      await revokeToken(env, tokens.access).catch((error) => console.error(error.message));
      return notice(403, 'Tu cuenta de Twitch no está en la lista de cuentas permitidas. No se guardó nada.');
    }
    const secret = await env.USERS.getByName(profile.id).login(profile, tokens);
    headers.append('set-cookie', cookie(url, 'session', `${profile.id}.${secret}`, SESSION_SECONDS));
    headers.set('location', '/');
    return new Response(null, { status: 302, headers });
  } catch (error) {
    console.error('Falló la entrada con Twitch:', (error as Error).message);
    return notice(502, 'No se pudo completar la conexión con Twitch. Prueba de nuevo en un momento.');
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
  return Response.json({ login: user.login, name: user.name, reconnect: user.reconnect, tiktok: user.tiktok }, { headers: NO_STORE });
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
  // Los docks están conectados directo a Twitch: sin esto, uno abierto con la URL vieja seguiría recibiendo.
  const closed = await closeDocks(env, account).then(() => true, (error) => {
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
  if (await isWaitingToStart(user)) return Response.json({ user, waiting: true }, { headers: NO_STORE });
  return createTikTokToken(env, user);
}

async function forDocks(request: Request, env: Env, reply: (userId: string) => Promise<Response>): Promise<Response> {
  const user = await getDockUser(request, env);
  return user ? reply(user.id) : unauthorized();
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    switch (`${request.method} ${url.pathname}`) {
      case 'GET /auth/twitch': return startLogin(url, env);
      case 'GET /auth/twitch/callback': return finishLogin(request, url, env);
      case 'POST /auth/logout': return logout(request, url, env);
      case 'GET /api/me': return me(request, env);
      case 'GET /api/dock-key':
      case 'POST /api/dock-key': return dockKey(request, url, env);
      case 'POST /api/tiktok/user': return saveTikTokUser(request, url, env);
      case 'POST /api/tiktok/token': return forDocks(request, env, (id) => tiktokToken(env, id));
      case 'POST /api/twitch/subscribe': return forDocks(request, env, (id) => subscribe(env, id, request));
      case 'GET /api/twitch/badges': return forDocks(request, env, (id) => badges(env, id));
    }
    return Response.json({ error: 'No encontrado' }, { status: 404 });
  },
} satisfies ExportedHandler<Env>;
