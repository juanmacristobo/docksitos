import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { createSession, mockFetch, ORIGIN } from './helpers.ts';

beforeEach(() => { mock.method(console, 'error', () => {}); });
afterEach(() => mock.restoreAll());

const EVENTSUB = 'https://api.twitch.tv/helix/eventsub/subscriptions';
const accepted = () => Response.json({ data: [] }, { status: 202 });

async function createDock() {
  const { call, key, cookie } = await createSession();
  const headers = { authorization: `Bearer ${key}` };
  return {
    cookie,
    call,
    subscribe: (body: unknown) => call('/api/twitch/subscribe', { method: 'POST', headers, body: JSON.stringify(body) }),
    badges: () => call('/api/twitch/badges', { headers }),
  };
}

test('cada dock pide sus suscripciones con la versión y la condición de Twitch', async () => {
  const twitch = mockFetch(accepted);
  const { subscribe } = await createDock();
  const channel = { broadcaster_user_id: '42' };
  const chat = { ...channel, user_id: '42' };
  const expected = {
    chat: [
      ['channel.chat.message', '1', chat],
      ['channel.chat.notification', '1', chat],
      ['channel.chat.message_delete', '1', chat],
      ['channel.chat.clear_user_messages', '1', chat],
      ['channel.chat.clear', '1', chat],
    ],
    activity: [
      ['channel.chat.notification', '1', chat],
      ['channel.bits.use', '1', channel],
      ['channel.follow', '2', { ...channel, moderator_user_id: '42' }],
      ['channel.channel_points_custom_reward_redemption.add', '1', channel],
      ['channel.channel_points_automatic_reward_redemption.add', '2', channel],
    ],
  };
  for (const [dock, subscriptions] of Object.entries(expected)) {
    twitch.mock.resetCalls();
    const response = await subscribe({ sessionId: 's-1', dock });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { failed: [] });
    const calls = twitch.mock.calls.map((call) => call.arguments as unknown as [string, RequestInit]);
    for (const [url, init] of calls) {
      assert.equal(url, EVENTSUB);
      assert.equal(init.method, 'POST');
      assert.deepEqual(init.headers, { authorization: 'Bearer viejo', 'client-id': 'id-app', 'content-type': 'application/json' });
    }
    assert.deepEqual(calls.map(([, init]) => JSON.parse(String(init.body))), subscriptions.map(([type, version, condition]) => (
      { type, version, condition, transport: { method: 'websocket', session_id: 's-1' } }
    )));
  }
});

test('un tipo rechazado no impide los otros, y un 409 cuenta como correcto', async () => {
  mockFetch((_, init) => {
    const { type } = JSON.parse(String(init.body));
    if (type.includes('custom_reward')) return Response.json({ message: 'sin puntos' }, { status: 403 });
    if (type === 'channel.bits.use') throw new TypeError('sin red');
    return type === 'channel.follow' ? new Response('{}', { status: 409 }) : accepted();
  });
  const response = await (await createDock()).subscribe({ sessionId: 's-1', dock: 'activity' });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    failed: ['channel.bits.use', 'channel.channel_points_custom_reward_redemption.add'],
  });
});

test('si fallan todas responde 502', async () => {
  mockFetch(() => new Response('caído', { status: 503 }));
  assert.equal((await (await createDock()).subscribe({ sessionId: 's-1', dock: 'chat' })).status, 502);
});

test('sin permiso o con datos no válidos no llama a Twitch', async () => {
  const twitch = mockFetch(accepted);
  const { call, subscribe } = await createDock();
  assert.equal((await call('/api/twitch/subscribe', { method: 'POST' })).status, 401);
  assert.equal((await call('/api/twitch/badges')).status, 401);
  for (const body of [null, 5, {}, { sessionId: 's-1' }, { sessionId: '', dock: 'chat' }, { sessionId: 1, dock: 'chat' },
    { sessionId: 'x'.repeat(257), dock: 'chat' }, { sessionId: 's-1', dock: 'toString' }]) {
    assert.equal((await subscribe(body)).status, 400);
  }
  assert.equal(twitch.mock.callCount(), 0);
});

test('un 401 renueva el token una sola vez y reintenta', async () => {
  let renewals = 0;
  const twitch = mockFetch((url, init) => {
    if (url.endsWith('/oauth2/token')) {
      renewals++;
      return Response.json({ access_token: 'nuevo', refresh_token: 'r2', expires_in: 14400 });
    }
    return (init.headers as Record<string, string>).authorization === 'Bearer nuevo' ? accepted() : new Response('{}', { status: 401 });
  });
  const response = await (await createDock()).subscribe({ sessionId: 's-1', dock: 'chat' });
  assert.deepEqual(await response.json(), { failed: [] });
  assert.equal(renewals, 1);
  assert.equal(twitch.mock.callCount(), 11);
});

test('si no se puede renovar pide reconectar; si la renovación falla de paso, no', async () => {
  let token = () => new Response('caído', { status: 503 });
  mockFetch((url) => (url.endsWith('/oauth2/token') ? token() : new Response('{}', { status: 401 })));
  const { subscribe, badges, call, cookie } = await createDock();
  const reconnect = async () => ((await (await call('/api/me', { headers: { cookie } })).json()) as any).reconnect;
  assert.equal((await subscribe({ sessionId: 's-1', dock: 'chat' })).status, 502);
  assert.equal((await badges()).status, 502);
  assert.equal(await reconnect(), false);

  token = () => Response.json({ message: 'Invalid refresh token' }, { status: 400 });
  for (const response of [await subscribe({ sessionId: 's-1', dock: 'chat' }), await badges()]) {
    assert.equal(response.status, 409);
    assert.equal(((await response.json()) as any).reconnect, true);
  }
  assert.equal(await reconnect(), true);
});

test('las insignias del canal ganan a las globales', async () => {
  const version = (id: string, title: string) => ({ id, title, image_url_1x: '1x', image_url_2x: `https://cdn/${title}`, image_url_4x: '4x' });
  mockFetch((url) => Response.json({
    data: url === 'https://api.twitch.tv/helix/chat/badges?broadcaster_id=42'
      ? [{ set_id: 'subscriber', versions: [version('0', 'propia')] }]
      : [{ set_id: 'subscriber', versions: [version('0', 'global')] }, { set_id: 'vip', versions: [version('1', 'VIP')] }],
  }));
  const response = await (await createDock()).badges();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    'subscriber/0': { label: 'propia', image: 'https://cdn/propia' },
    'vip/1': { label: 'VIP', image: 'https://cdn/VIP' },
  });
});

/** Twitch con dos suscripciones de docks abiertos y una de otro transporte. */
function mockOpenDocks() {
  const deleted: string[] = [];
  let validations = 0;
  const open = [
    { id: 'a', transport: { method: 'websocket' } },
    { id: 'b', transport: { method: 'websocket' } },
    { id: 'c', transport: { method: 'webhook' } },
  ];
  mockFetch((url, init) => {
    if (url.endsWith('/oauth2/validate')) {
      validations++;
      return Response.json({});
    }
    if (init.method === 'DELETE') {
      deleted.push(new URL(url).searchParams.get('id')!);
      return new Response(null, { status: 204 });
    }
    if (init.method === 'POST') return accepted();
    assert.equal(url, `${EVENTSUB}?status=enabled`);
    return Response.json({ data: open });
  });
  return { deleted, open, validations: () => validations };
}

test('regenerar la clave corta los docks abiertos; si Twitch falla, avisa', async () => {
  const { deleted } = mockOpenDocks();
  const { call, cookie } = await createSession();
  const renew = async () => (await call('/api/dock-key', { method: 'POST', headers: { cookie, origin: ORIGIN } })).json() as Promise<any>;
  assert.equal((await renew()).closed, true);
  assert.deepEqual(deleted, ['a', 'b']);

  mock.restoreAll();
  mock.method(console, 'error', () => {});
  mockFetch(() => new Response('caído', { status: 503 }));
  const { key, closed } = await renew();
  assert.ok(key);
  assert.equal(closed, false);
});

test('con un dock abierto valida el token cada hora, y deja de hacerlo al cerrarlo', async () => {
  mock.timers.enable({ apis: ['Date'], now: Date.now() });
  try {
    const { open, validations } = mockOpenDocks();
    const { call, key, objects } = await createSession();
    const { alarm, user } = objects.get('42')!;
    const HOUR = 3600_000;
    /** Como Cloudflare: la alarma deja de estar programada al dispararse. */
    const fire = async () => { mock.timers.tick(HOUR); alarm.at = null; await (user as any).alarm(); };

    const body = JSON.stringify({ sessionId: 's-1', dock: 'chat' });
    await call('/api/twitch/subscribe', { method: 'POST', headers: { authorization: `Bearer ${key}` }, body });
    assert.equal(alarm.at, Date.now() + HOUR);
    await fire();
    assert.equal(validations(), 1);
    assert.equal(alarm.at, Date.now() + HOUR);

    open.length = 0;
    await fire();
    assert.equal(alarm.at, null);
  } finally {
    mock.timers.reset();
  }
});

test('quitar a alguien de la lista corta sus docks abiertos en la siguiente revisión', async () => {
  const { deleted } = mockOpenDocks();
  const { env, objects } = await createSession();
  env.ALLOWED_TWITCH_LOGINS = 'beto';
  const { alarm, user } = objects.get('42')!;
  await (user as any).alarm();
  assert.deepEqual(deleted, ['a', 'b']);
  assert.equal(alarm.at, null);
});
