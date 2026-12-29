import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import { createSession, mockFetch } from './helpers.ts';

afterEach(() => mock.restoreAll());

/** Lo que responde cada plataforma sobre el vivo. */
async function count({ twitch, kick }: { twitch: () => Response; kick?: () => Response }) {
  mock.method(console, 'error', () => {});
  mockFetch((url) => {
    if (url === 'https://api.twitch.tv/helix/streams?user_id=42') return twitch();
    if (url === 'https://id.kick.com/oauth/token') return Response.json({ access_token: 't' });
    if (url === 'https://api.kick.com/public/v1/channels?broadcaster_user_id=77') return kick!();
    throw new Error(`Llamada inesperada: ${url}`);
  });
  const { call, key, objects } = await createSession();
  if (kick) await objects.get('42')!.user.setKick({ id: '77', name: 'AnaKick' }, { access: 'k', refresh: 'r', expiresAt: Date.now() + 1e7 });
  return (await call('/api/viewers', { headers: { authorization: `Bearer ${key}` } })).json();
}

const onTwitch = (viewer_count: number) => () => Response.json({ data: [{ viewer_count }] });
const onKick = (is_live: boolean, viewer_count: number) => () => Response.json({ data: [{ stream: { is_live, viewer_count } }] });

test('cuenta los espectadores de cada plataforma, también si son cero', async () => {
  assert.deepEqual(await count({ twitch: onTwitch(12), kick: onKick(true, 0) }), { twitch: 12, kick: 0 });
});

test('distingue estar fuera de línea de un error, y una caída no tapa a la otra', async () => {
  const offline = () => Response.json({ data: [] });
  const down = () => new Response('caído', { status: 503 });
  assert.deepEqual(await count({ twitch: offline, kick: down }), { twitch: 'offline', kick: 'error' });
  mock.restoreAll();
  assert.deepEqual(await count({ twitch: down, kick: onKick(false, 0) }), { twitch: 'error', kick: 'offline' });
});

test('sin Kick conectado no lo nombra, y sin clave no cuenta nada', async () => {
  assert.deepEqual(await count({ twitch: onTwitch(1) }), { twitch: 1 });
  const { call } = await createSession();
  assert.equal((await call('/api/viewers')).status, 401);
});
