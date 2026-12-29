import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { createSession, mockFetch } from './helpers.ts';

beforeEach(() => { mock.method(console, 'error', () => {}); });
afterEach(() => mock.restoreAll());

const sent = () => Response.json({ data: [{ is_sent: true }] });

/** El dock de Ana (Twitch 42, Kick 77) y las llamadas que salen hacia las plataformas. */
async function createDock({ kick = true, expiresAt = Date.now() + 1e7 } = {}) {
  const app = await createSession();
  if (kick) await app.objects.get('42')!.user.setKick({ id: '77', name: 'AnaKick' }, { access: 'k1', refresh: 'rk1', expiresAt });
  const calls: { method: string; url: string; body: any; auth: string }[] = [];
  let answer: (url: string, auth: string) => Response = sent;
  mockFetch((url, init) => {
    const auth = (init.headers as Record<string, string>)?.authorization;
    const body = init.body instanceof URLSearchParams ? Object.fromEntries(init.body) : init.body && JSON.parse(String(init.body));
    calls.push({ method: init.method!, url, body, auth });
    return answer(url, auth);
  });
  const act = async (input: unknown, headers: Record<string, string> = { authorization: `Bearer ${app.key}` }) => {
    const response = await app.call('/api/chat', { method: 'POST', headers, body: JSON.stringify(input) });
    return { status: response.status, ...((await response.json()) as { error?: string }) };
  };
  return { ...app, calls, act, answerWith: (next: typeof answer) => { answer = next; } };
}

test('escribe en el canal propio de cada plataforma, con el acceso de su dueño', async () => {
  const { act, calls } = await createDock();
  assert.deepEqual(await act({ platform: 'twitch', action: 'send', text: ' hola ', broadcaster_id: '99' }), { status: 200 });
  assert.deepEqual(await act({ platform: 'kick', action: 'send', text: 'hola' }), { status: 200 });
  assert.deepEqual(calls, [
    {
      method: 'POST', url: 'https://api.twitch.tv/helix/chat/messages', auth: 'Bearer viejo',
      body: { broadcaster_id: '42', sender_id: '42', message: 'hola' },
    },
    {
      method: 'POST', url: 'https://api.kick.com/public/v1/chat', auth: 'Bearer k1',
      body: { type: 'user', broadcaster_user_id: 77, content: 'hola' },
    },
  ]);
});

test('sin la clave del dock no se hace nada, tampoco con la cookie', async () => {
  const { act, calls, cookie, key } = await createDock();
  for (const headers of [{}, { cookie }, { authorization: `Bearer ${key.slice(0, -1)}x` }] as Record<string, string>[]) {
    assert.equal((await act({ platform: 'twitch', action: 'send', text: 'hola' }, headers)).status, 401);
  }
  assert.equal(calls.length, 0);
});

test('rechaza textos vacíos o largos, y plataformas o acciones que no existen', async () => {
  const { act, calls } = await createDock();
  const send = { platform: 'twitch', action: 'send', text: 'hola' };
  for (const bad of [{ text: '  ' }, { text: 'a'.repeat(501) }, { text: 5 }, { platform: 'tiktok' }, { platform: 'toString' }, { action: 'otra' }]) {
    assert.equal((await act({ ...send, ...bad })).status, 400, JSON.stringify(bad));
  }
  assert.equal((await act(null)).status, 400);
  assert.equal(calls.length, 0);
});

test('un mensaje que la plataforma no publicó cuenta como error, y dice cuál', async () => {
  const { act, answerWith } = await createDock();
  answerWith(() => Response.json({ data: [{ is_sent: false, drop_reason: { code: 'msg_duplicate', message: 'x' } }] }));
  assert.deepEqual(await act({ platform: 'twitch', action: 'send', text: 'hola' }), { status: 502, error: 'Twitch no publicó el mensaje: es igual al anterior.' });
  answerWith(() => Response.json({ data: { is_sent: false } }));
  assert.match((await act({ platform: 'kick', action: 'send', text: 'hola' })).error!, /^Kick no publicó/);
  answerWith(() => new Response('interno', { status: 500 }));
  assert.deepEqual(await act({ platform: 'kick', action: 'send', text: 'hola' }), { status: 502, error: 'Kick no lo aceptó (500).' });
});

test('el acceso vencido de Kick se renueva una sola vez para varios pedidos', async () => {
  const { act, answerWith, calls } = await createDock({ expiresAt: Date.now() - 1 });
  answerWith((url) => (url.endsWith('/token') ? Response.json({ access_token: 'k2', refresh_token: 'rk2', expires_in: '7200' }) : sent()));
  const both = await Promise.all(['a', 'b'].map((text) => act({ platform: 'kick', action: 'send', text })));
  assert.deepEqual(both.map(({ status }) => status), [200, 200]);
  const renewals = calls.filter(({ url }) => url.endsWith('/token'));
  assert.equal(renewals.length, 1);
  assert.equal(renewals[0].body.refresh_token, 'rk1');
  assert.deepEqual(calls.filter(({ url }) => url.endsWith('/chat')).map(({ auth }) => auth), ['Bearer k2', 'Bearer k2']);
});

test('si Kick rechaza el acceso lo renueva y reintenta; si ya no lo renueva, pide reconectar', async () => {
  const { act, answerWith, call, cookie } = await createDock();
  answerWith((url, auth) => {
    if (url.endsWith('/token')) return Response.json({ access_token: 'k2', refresh_token: 'rk2', expires_in: 7200 });
    return auth === 'Bearer k2' ? sent() : new Response('', { status: 401 });
  });
  const send = { platform: 'kick', action: 'send', text: 'hola' };
  assert.equal((await act(send)).status, 200);

  // Un corte de Kick no debe borrar el acceso guardado.
  answerWith((url) => new Response('', { status: url.endsWith('/token') ? 503 : 401 }));
  assert.equal((await act(send)).status, 502);
  answerWith((url) => new Response('', { status: url.endsWith('/token') ? 400 : 401 }));
  assert.match((await act(send)).error!, /Vuelve a conectar Kick/);
  assert.equal(((await (await call('/api/me', { headers: { cookie } })).json()) as any).kickReconnect, true);
});

test('sin Kick conectado lo dice, y Twitch sigue andando', async () => {
  const { act } = await createDock({ kick: false });
  assert.deepEqual(await act({ platform: 'kick', action: 'send', text: 'hola' }), { status: 409, error: 'Kick no está conectado.' });
  assert.equal((await act({ platform: 'twitch', action: 'send', text: 'hola' })).status, 200);
});

test('modera con la duración en la unidad de cada plataforma: segundos en Twitch, minutos en Kick', async () => {
  const { act, calls, answerWith } = await createDock();
  answerWith(() => new Response(null, { status: 204 }));
  const user = { userId: '9' };
  for (const platform of ['twitch', 'kick']) {
    for (const action of [{ action: 'delete', messageId: 'm-1' }, { action: 'timeout', ...user, minutes: 10 }, { action: 'ban', ...user, minutes: 10 }, { action: 'unban', ...user }]) {
      assert.deepEqual(await act({ platform, ...action }), { status: 200 });
    }
  }
  const twitch = 'https://api.twitch.tv/helix/moderation';
  const channel = 'broadcaster_id=42&moderator_id=42';
  const kick = 'https://api.kick.com/public/v1';
  const target = { broadcaster_user_id: 77, user_id: 9 };
  assert.deepEqual(calls.map(({ method, url, body }) => [method, url, body]), [
    ['DELETE', `${twitch}/chat?${channel}&message_id=m-1`, undefined],
    ['POST', `${twitch}/bans?${channel}`, { data: { user_id: '9', duration: 600 } }],
    ['POST', `${twitch}/bans?${channel}`, { data: { user_id: '9' } }],
    ['DELETE', `${twitch}/bans?${channel}&user_id=9`, undefined],
    ['DELETE', `${kick}/chat/m-1`, undefined],
    ['POST', `${kick}/moderation/bans`, { ...target, duration: 10 }],
    ['POST', `${kick}/moderation/bans`, target],
    ['DELETE', `${kick}/moderation/bans`, target],
  ]);
});

test('un pedido de moderación incompleto no sale: podría borrar todo el chat o banear para siempre', async () => {
  const { act, calls } = await createDock();
  for (const platform of ['twitch', 'kick', 'tiktok']) {
    for (const bad of [
      { action: 'delete' }, { action: 'delete', messageId: '' }, { action: 'delete', messageId: '1&x=2' }, { action: 'delete', messageId: '../bans' },
      { action: 'timeout', userId: '9' }, { action: 'timeout', userId: '9', minutes: 0 }, { action: 'timeout', userId: '9', minutes: '10' },
      { action: 'ban' }, { action: 'ban', userId: 9 }, { action: 'ban', userId: '9&broadcaster_id=1' }, { action: 'unban', userId: '' },
    ]) assert.equal((await act({ platform, ...bad })).status, 400, JSON.stringify(bad));
  }
  assert.equal(calls.length, 0);
});
