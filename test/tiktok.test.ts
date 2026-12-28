import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import { createTikTokToken, parseTikTokUser } from '../src/tiktok.ts';

const env = { EULER_API_KEY: 'clave-secreta', EULER_ACCOUNT_ID: '42' };
afterEach(() => mock.restoreAll());

test('pide un token limitado a un solo canal y no expone la clave', async () => {
  const euler = mock.method(globalThis, 'fetch', async () => Response.json({ token: 'jwt' }));
  const response = await createTikTokToken(env, 'ana.live');
  const [url, init] = euler.mock.calls[0].arguments as unknown as [string, RequestInit];

  assert.equal(url, 'https://api.eulerstream.com/accounts/42/jwt/create');
  assert.deepEqual(JSON.parse(String(init.body)).websockets.config, {
    allowedChannels: { tiktok: ['ana.live'] },
    maxWebSockets: 1,
  });
  assert.deepEqual(await response.json(), { user: 'ana.live', token: 'jwt' });
});

test('limpia el usuario y rechaza los no válidos', () => {
  assert.equal(parseTikTokUser(' @Ana.Live '), 'ana.live');
  for (const user of ['', 'a', '../otra', 'ana&x=1', 'a'.repeat(25), null, 5]) assert.equal(parseTikTokUser(user), null);
});

test('un error de Euler llega como 502 sin su detalle', async () => {
  mock.method(console, 'error', () => {});
  mock.method(globalThis, 'fetch', async () => Response.json({ message: 'clave inválida' }, { status: 401 }));
  const response = await createTikTokToken(env, 'ana');
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { error: 'No se pudo conectar con TikTok' });
});
