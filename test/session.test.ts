import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import { createApp, createSession, dump, mockFetch, ORIGIN } from './helpers.ts';

afterEach(() => mock.restoreAll());

const bearer = (key: string) => ({ authorization: `Bearer ${key}` });
/** Una llamada que acepta sesión o clave de dock. */
const tiktok = (call: ReturnType<typeof createApp>['call'], headers: HeadersInit = {}) =>
  call('/api/tiktok/token?user=ana', { method: 'POST', headers }).then((response) => response.status);

test('la clave de dock se crea una vez, se puede volver a ver y se guarda cifrada', async () => {
  const { call, cookie, key, data } = await createSession();
  assert.match(key, /^42\.[0-9a-f-]{36}$/);
  assert.ok(!dump(data).includes(key.split('.')[1]));

  const response = await call('/api/dock-key', { headers: { cookie } });
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), { key });

  data.delete('dock');
  const [one, two] = await Promise.all([1, 2].map(async () => (await call('/api/dock-key', { headers: { cookie } })).json()));
  assert.deepEqual(one, two);
});

test('regenerar exige el origen propio e invalida la clave anterior al instante', async () => {
  mockFetch(() => Response.json({ token: 'jwt' }));
  const { call, cookie, key } = await createSession();
  for (const origin of [undefined, 'https://otro.example']) {
    const response = await call('/api/dock-key', { method: 'POST', headers: { cookie, ...(origin && { origin }) } });
    assert.equal(response.status, 403);
  }
  assert.equal(await tiktok(call, bearer(key)), 200);

  const response = await call('/api/dock-key', { method: 'POST', headers: { cookie, origin: ORIGIN } });
  const renewed = ((await response.json()) as { key: string }).key;
  assert.notEqual(renewed, key);
  assert.equal(await tiktok(call, bearer(key)), 401);
  // En el navegador donde está la sesión, una URL vieja tampoco debe funcionar.
  assert.equal(await tiktok(call, { ...bearer(key), cookie }), 401);
  assert.equal(await tiktok(call, bearer(renewed)), 200);
});

test('una clave de dock no sirve como sesión, ni una sesión como clave de dock', async () => {
  const { call, cookie, key } = await createSession();
  for (const headers of [bearer(key), { cookie: `session=${key}` }]) {
    const own = { ...headers, origin: ORIGIN } as Record<string, string>;
    assert.equal((await call('/api/me', { headers: own })).status, 401);
    assert.equal((await call('/api/dock-key', { headers: own })).status, 401);
    assert.equal((await call('/api/dock-key', { method: 'POST', headers: own })).status, 401);
    await call('/auth/logout', { method: 'POST', headers: own });
  }
  assert.equal((await call('/api/me', { headers: { cookie } })).status, 200);
  assert.deepEqual(await (await call('/api/dock-key', { headers: { cookie } })).json(), { key });
  assert.equal(await tiktok(call, bearer(cookie.replace('session=', ''))), 401);
});

test('sin sesión ni clave válida no se gasta la cuota de TikTok', async () => {
  const euler = mockFetch(() => Response.json({ token: 'jwt' }));
  const { call, cookie } = await createSession();
  for (const headers of [{}, bearer(''), bearer('42'), bearer(`42.${crypto.randomUUID()}`), bearer(`7.${crypto.randomUUID()}`)]) {
    assert.equal(await tiktok(call, headers), 401);
  }
  assert.equal(euler.mock.callCount(), 0);
  assert.equal(await tiktok(call, { cookie }), 200);
});

test('quitar a alguien de la lista también corta sus docks', async () => {
  const { call, env, key } = await createSession();
  env.ALLOWED_TWITCH_LOGINS = 'beto';
  assert.equal(await tiktok(call, bearer(key)), 401);
});

test('el usuario de TikTok se guarda con la sesión, y el dock solo puede conectarse a ese', async () => {
  const { call, cookie, key } = await createSession();
  const euler = mockFetch(() => Response.json({ token: 'jwt' }));
  const dock = { method: 'POST', headers: { authorization: `Bearer ${key}` } };
  const save = (user: unknown, headers: Record<string, string> = { cookie, origin: ORIGIN }) =>
    call('/api/tiktok/user', { method: 'POST', headers, body: JSON.stringify({ user }) });

  assert.deepEqual(await (await call('/api/tiktok/token', dock)).json(), { user: null });
  assert.equal(euler.mock.callCount(), 0);

  assert.equal((await save('ana', { cookie })).status, 403);
  assert.equal((await save('ana', { authorization: `Bearer ${key}`, origin: ORIGIN })).status, 401);
  for (const user of ['../otra', 'a', 5, null]) assert.equal((await save(user)).status, 400);

  assert.deepEqual(await (await save(' @Ana.Live ')).json(), { user: 'ana.live' });
  assert.equal(((await (await call('/api/me', { headers: { cookie } })).json()) as any).tiktok, 'ana.live');
  assert.deepEqual(await (await call('/api/tiktok/token?user=otra', dock)).json(), { user: 'ana.live', token: 'jwt' });

  assert.deepEqual(await (await save('')).json(), { user: null });
  assert.deepEqual(await (await call('/api/tiktok/token', dock)).json(), { user: null });
});

test('con la sala de TikTok creada pero sin empezar, dice que hay que esperar', async () => {
  const { call, key, user } = await createSession().then((app) => ({ ...app, user: app.objects.get('42')!.user }));
  await user.setTikTokUser('ana.live');
  mock.method(console, 'error', () => {});
  let room = () => Response.json({ data: { user: { status: 1 } } });
  mockFetch((url, init) => {
    if (!url.startsWith('https://www.tiktok.com/')) return Response.json({ token: 'jwt' });
    assert.equal(new URL(url).searchParams.get('uniqueId'), 'ana.live');
    assert.match((init.headers as Record<string, string>)['user-agent'], /Chrome/);
    return room();
  });
  const ask = async () => (await call('/api/tiktok/token', { method: 'POST', headers: bearer(key) })).json();
  assert.deepEqual(await ask(), { user: 'ana.live', waiting: true });

  // Con el vivo empezado, o si TikTok no contesta como se espera, decide Euler.
  for (const reply of [
    () => Response.json({ data: { user: { status: 2 } } }),
    () => new Response('<html>', { status: 403 }),
    () => { throw new TypeError('sin red'); },
  ]) {
    room = reply;
    assert.deepEqual(await ask(), { user: 'ana.live', token: 'jwt' });
  }
});
