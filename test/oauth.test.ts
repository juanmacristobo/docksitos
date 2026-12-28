import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { afterEach, mock, test } from 'node:test';
import { authorizeUrl, decrypt, encrypt, isAllowed, isValidState, renewTokens } from '../src/oauth.ts';

// Node no tiene 'cloudflare:workers': basta una clase base mínima para probar el objeto y las rutas reales.
const STUB = 'data:text/javascript,export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }';
registerHooks({
  resolve: (specifier, context, next) =>
    specifier === 'cloudflare:workers' ? { url: STUB, shortCircuit: true } : next(specifier, context),
});
const { default: worker, User } = await import('../src/index.ts');

const ORIGIN = 'http://localhost:8787';
const KEY = Buffer.alloc(32, 7).toString('base64');
const secrets = { TWITCH_CLIENT_ID: 'id-app', TWITCH_CLIENT_SECRET: 'secreto-app', TOKEN_KEY: KEY };
const profile = { id: '42', login: 'ana', name: 'Ana' };

afterEach(() => mock.restoreAll());

function createUser() {
  const data = new Map<string, any>();
  const kv = {
    get: (key: string) => data.get(key),
    put: (key: string, value: unknown) => data.set(key, value),
    delete: (key: string) => data.delete(key),
    list: ({ prefix }: { prefix: string }) => [...data].filter(([key]) => key.startsWith(prefix)),
  };
  return { data, user: new User({ storage: { kv } } as any, secrets as any) };
}

function createApp(allowed: string) {
  const objects = new Map<string, ReturnType<typeof createUser>>();
  const getByName = (id: string) => {
    if (!objects.has(id)) objects.set(id, createUser());
    return objects.get(id)!.user;
  };
  const env = { ...secrets, ALLOWED_TWITCH_LOGINS: allowed, USERS: { getByName } } as any;
  const call = (path: string, init: RequestInit = {}, origin = ORIGIN): Promise<Response> =>
    (worker as any).fetch(new Request(origin + path, init), env);
  return { objects, env, call };
}

/** Twitch de mentira: responde según la ruta y anota las llamadas. */
function mockTwitch(token: () => Response | Promise<Response> = () => Response.json({ access_token: 'acceso', refresh_token: 'renueva', expires_in: 14400 })) {
  return mock.method(globalThis, 'fetch', async (url: string) => {
    if (url.endsWith('/oauth2/token')) return token();
    if (url.endsWith('/oauth2/revoke')) return new Response(null);
    return Response.json({ data: [{ id: '42', login: 'ana', display_name: 'Ana' }] });
  });
}

const CALLBACK = '/auth/twitch/callback?code=abc&state=s1';
const withState = { headers: { cookie: 'otra=1; state=s1' } };

test('cifra ida y vuelta, con un IV distinto cada vez', async () => {
  const sealed = await encrypt(KEY, 'señal secreta');
  assert.equal(await decrypt(KEY, sealed), 'señal secreta');
  assert.notDeepEqual(await encrypt(KEY, 'señal secreta'), sealed);
});

test('rechaza datos alterados, otra clave y claves de otro tamaño', async () => {
  const sealed = await encrypt(KEY, 'secreto');
  for (const index of [0, 12, sealed.length - 1]) {
    const altered = sealed.slice();
    altered[index] ^= 1;
    await assert.rejects(decrypt(KEY, altered));
  }
  await assert.rejects(decrypt(Buffer.alloc(32, 8).toString('base64'), sealed));
  await assert.rejects(encrypt(Buffer.alloc(16).toString('base64'), 'x'), /32 bytes/);
});

test('lista permitida: sin distinguir mayúsculas, y vacía no deja entrar a nadie', () => {
  assert.ok(isAllowed(' Beto, ANA ', 'ana'));
  assert.ok(!isAllowed('anabel,beto', 'ana'));
  for (const list of [undefined, '', ' , ']) {
    assert.ok(!isAllowed(list, 'ana'));
    assert.ok(!isAllowed(list, ''));
  }
});

test('state ausente o distinto no vale', () => {
  assert.ok(isValidState('s1', 's1'));
  assert.ok(!isValidState('s1', 's2'));
  assert.ok(!isValidState(null, 's1'));
  assert.ok(!isValidState('s1', undefined));
  assert.ok(!isValidState('', ''));
});

test('la URL de Twitch lleva el origen, los permisos y el state', () => {
  const url = new URL(authorizeUrl('id-app', `${ORIGIN}/auth/twitch/callback`, 's1'));
  assert.equal(url.origin + url.pathname, 'https://id.twitch.tv/oauth2/authorize');
  assert.equal(url.searchParams.get('redirect_uri'), `${ORIGIN}/auth/twitch/callback`);
  assert.equal(url.searchParams.get('response_type'), 'code');
  assert.equal(url.searchParams.get('state'), 's1');
  assert.equal(url.searchParams.get('scope')?.split(' ').length, 8);
});

test('/auth/twitch guarda el mismo state en una cookie, Secure salvo en localhost', async () => {
  const { call } = createApp('ana');
  const response = await call('/auth/twitch');
  const state = new URL(response.headers.get('location')!).searchParams.get('state');
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('set-cookie'), `state=${state}; Path=/; Max-Age=600; HttpOnly; SameSite=Lax`);
  for (const origin of ['https://docksitos.example', 'http://localhost.example']) {
    assert.match((await call('/auth/twitch', {}, origin)).headers.get('set-cookie')!, /; Secure$/);
  }
});

test('el callback no llama a Twitch si el state no coincide o el usuario cancela', async () => {
  const twitch = mockTwitch();
  const { call, objects } = createApp('ana');
  assert.equal((await call(CALLBACK)).status, 400);
  assert.equal((await call(CALLBACK, { headers: { cookie: 'state=otro' } })).status, 400);
  const denied = await call('/auth/twitch/callback?error=access_denied&state=s1', withState);
  assert.equal(denied.status, 403);
  assert.match(await denied.text(), /Cancelaste/);
  assert.equal(twitch.mock.callCount(), 0);
  assert.equal(objects.size, 0);
});

test('una cuenta permitida entra, se ve en /api/me y puede salir', async () => {
  mockTwitch();
  const { call, objects, env } = createApp('Ana');
  const response = await call(CALLBACK, withState);
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('location'), '/');
  const [cleared, session] = response.headers.getSetCookie();
  assert.match(cleared, /^state=; .*Max-Age=0/);

  const cookie = session.split(';')[0];
  const secret = cookie.split('.')[1];
  const stored = [...objects.get('42')!.data].map(([key, value]) => key + (ArrayBuffer.isView(value) ? Buffer.from(value as Uint8Array) : JSON.stringify(value))).join();
  for (const hidden of [secret, 'acceso', 'renueva']) assert.ok(!stored.includes(hidden));

  const headers = { cookie };
  assert.deepEqual(await (await call('/api/me', { headers })).json(), { login: 'ana', name: 'Ana', reconnect: false });
  assert.equal((await call('/api/me')).status, 401);
  assert.equal((await call('/api/me', { headers: { cookie: `session=42.${crypto.randomUUID()}` } })).status, 401);

  env.ALLOWED_TWITCH_LOGINS = 'beto';
  assert.equal((await call('/api/me', { headers })).status, 401);
  env.ALLOWED_TWITCH_LOGINS = 'ana';

  for (const origin of [undefined, 'https://otro.example']) {
    const response = await call('/auth/logout', { method: 'POST', headers: { cookie, ...(origin && { origin }) } });
    assert.equal(response.status, 403);
  }
  assert.equal((await call('/api/me', { headers })).status, 200);
  assert.equal((await call('/auth/logout', { method: 'POST', headers: { cookie, origin: ORIGIN } })).status, 204);
  assert.equal((await call('/api/me', { headers })).status, 401);
});

test('una cuenta fuera de la lista ve un aviso, no se guarda y se revoca su token', async () => {
  const twitch = mockTwitch();
  const { call, objects } = createApp('beto');
  const response = await call(CALLBACK, withState);
  assert.equal(response.status, 403);
  assert.match(await response.text(), /no está en la lista/);
  assert.equal(objects.size, 0);
  const [url, init] = twitch.mock.calls.at(-1)!.arguments as unknown as [string, RequestInit];
  assert.equal(url, 'https://id.twitch.tv/oauth2/revoke');
  assert.equal(String(init.body), 'client_id=id-app&token=acceso');
});

test('un fallo de Twitch al entrar da un aviso y no crea sesión', async () => {
  mock.method(console, 'error', () => {});
  mockTwitch(() => Response.json({ message: 'Invalid authorization code' }, { status: 400 }));
  const response = await createApp('ana').call(CALLBACK, withState);
  assert.equal(response.status, 502);
  assert.equal(response.headers.getSetCookie().length, 1);
});

test('las sesiones caducan y se limpian al volver a entrar', async () => {
  const { user, data } = createUser();
  const tokens = { access: 'a', refresh: 'r', expiresAt: Date.now() + 1e7 };
  const secret = await user.login(profile, tokens);
  const [key] = [...data.keys()].filter((name) => name.startsWith('session:'));
  data.set(key, Date.now() - 1);
  assert.equal(await user.me(secret), null);
  await user.login(profile, tokens);
  assert.ok(!data.has(key));
});

test('un token vigente no se renueva; uno por vencer, una sola vez aunque haya llamadas simultáneas', async () => {
  const twitch = mockTwitch(() => Response.json({ access_token: 'nuevo', refresh_token: 'r2', expires_in: 14400 }));
  const { user } = createUser();
  await user.login(profile, { access: 'viejo', refresh: 'r1', expiresAt: Date.now() + 3600_000 });
  assert.equal(await user.accessToken(), 'viejo');
  assert.equal(twitch.mock.callCount(), 0);

  await user.login(profile, { access: 'viejo', refresh: 'r1', expiresAt: Date.now() + 60_000 });
  assert.deepEqual(await Promise.all([user.accessToken(), user.accessToken()]), ['nuevo', 'nuevo']);
  assert.equal(await user.accessToken(), 'nuevo');
  assert.equal(twitch.mock.callCount(), 1);
});

test('si Twitch rechaza el refresh token hay que reconectar; un fallo pasajero no desconecta', async () => {
  let reply = () => new Response('caído', { status: 503 });
  mockTwitch(() => reply());
  const { user } = createUser();
  const expired = { access: 'viejo', refresh: 'r1', expiresAt: 0 };
  const secret = await user.login(profile, expired);
  await assert.rejects(user.accessToken(), /503/);
  assert.equal((await user.me(secret))?.reconnect, false);

  reply = () => Response.json({ status: 400, message: 'Invalid refresh token' }, { status: 400 });
  assert.equal(await user.accessToken(), null);
  assert.equal(await user.accessToken(), null);
  assert.equal((await user.me(secret))?.reconnect, true);
});

test('volver a entrar durante una renovación conserva los tokens nuevos', async () => {
  let release = (_: Response) => {};
  mockTwitch(() => new Promise<Response>((resolve) => { release = resolve; }));
  const { user } = createUser();
  await user.login(profile, { access: 'viejo', refresh: 'r1', expiresAt: 0 });
  const renewal = user.accessToken();
  const login = user.login(profile, { access: 'reciente', refresh: 'r9', expiresAt: Date.now() + 1e7 });
  await new Promise((resolve) => setTimeout(resolve, 20));
  release(Response.json({ message: 'Invalid refresh token' }, { status: 400 }));
  assert.equal(await renewal, null);
  await login;
  assert.equal(await user.accessToken(), 'reciente');
});

test('un client_id mal puesto no se confunde con un refresh token rechazado', async () => {
  mockTwitch(() => Response.json({ message: 'invalid client' }, { status: 400 }));
  await assert.rejects(renewTokens(secrets, 'r1'), /400/);
});
