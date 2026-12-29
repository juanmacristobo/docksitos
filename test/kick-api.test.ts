import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { afterEach, mock, test } from 'node:test';
import { createApp, createSession, dump, mockFetch, ORIGIN } from './helpers.ts';

afterEach(() => mock.restoreAll());

const SUBSCRIPTIONS = 'https://api.kick.com/public/v1/events/subscriptions';
const { publicKey, privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

/** Kick de mentira. `existing` son los eventos ya suscritos y `reject` los que no acepta. */
function mockKick({ existing = [] as string[], reject = [] as string[] } = {}) {
  const calls: { url: string; body: any; auth: string | null }[] = [];
  mockFetch((url, init) => {
    const { headers } = new Request(url, { headers: init.headers });
    const body = init.body instanceof URLSearchParams ? Object.fromEntries(init.body) : init.body && JSON.parse(init.body as string);
    calls.push({ url, body, auth: headers.get('authorization') });
    if (url === 'https://id.kick.com/oauth/token') return Response.json({ access_token: `token-${body.grant_type}`, refresh_token: 'token-refresco', expires_in: 7200 });
    if (url.endsWith('/public-key')) return Response.json({ data: { public_key: publicKey } });
    if (url.endsWith('/users')) return Response.json({ data: [{ user_id: 77, name: 'AnaKick', email: 'ana@ejemplo.com' }] });
    if (url === `${SUBSCRIPTIONS}?broadcaster_user_id=77`) return Response.json({ data: existing.map((event) => ({ event })) });
    if (url === 'https://api.kick.com/public/v1/channels?broadcaster_user_id=77') return Response.json({ data: [{ slug: 'anakick' }] });
    if (url === SUBSCRIPTIONS) {
      return Response.json({ data: body.events.map(({ name }: any) => (reject.includes(name) ? { name, error: 'no' } : { name, subscription_id: 's' })) });
    }
    throw new Error(`Llamada inesperada: ${url}`);
  });
  return calls;
}

type App = Awaited<ReturnType<typeof createSession>>;

/** Recorre la entrada con Kick como lo haría el navegador. */
async function connect({ call, cookie }: Pick<App, 'call' | 'cookie'>) {
  const start = await call('/auth/kick', { headers: { cookie } });
  const kickCookie = start.headers.get('set-cookie')!.split(';')[0];
  const authorize = new URL(start.headers.get('location')!);
  const state = authorize.searchParams.get('state');
  const finish = await call(`/auth/kick/callback?code=abc&state=${state}`, { headers: { cookie: `${cookie}; ${kickCookie}` } });
  return { authorize, finish };
}

const subscribe = (call: App['call'], key: string) =>
  call('/api/kick/subscribe', { method: 'POST', headers: { authorization: `Bearer ${key}` } });

test('conectar Kick usa PKCE, pide solo los permisos que usa, cifra el acceso y no guarda el correo', async () => {
  const calls = mockKick();
  const app = await createSession();
  const { authorize, finish } = await connect(app);

  assert.equal(authorize.origin + authorize.pathname, 'https://id.kick.com/oauth/authorize');
  assert.equal(authorize.searchParams.get('scope'), 'user:read chat:write moderation:ban moderation:chat_message:manage');
  assert.equal(authorize.searchParams.get('redirect_uri'), `${ORIGIN}/auth/kick/callback`);
  const { code_verifier: verifier, ...sent } = calls[0].body;
  assert.equal(authorize.searchParams.get('code_challenge'), createHash('sha256').update(verifier).digest('base64url'));
  assert.deepEqual(sent, {
    grant_type: 'authorization_code', client_id: 'id-kick', client_secret: 'secreto-kick', code: 'abc', redirect_uri: `${ORIGIN}/auth/kick/callback`,
  });

  assert.equal(finish.status, 302);
  assert.equal(finish.headers.get('location'), '/');
  const me = (await (await app.call('/api/me', { headers: { cookie: app.cookie } })).json()) as any;
  assert.equal(me.kick, 'AnaKick');
  assert.equal(me.kickReconnect, false);
  assert.doesNotMatch(dump(app.data), /ejemplo\.com|token-/);
});

test('sin sesión, o con un state ajeno, no se conecta ningún Kick', async () => {
  const calls = mockKick();
  const app = await createSession();
  const anonymous = await app.call('/auth/kick');
  assert.equal(anonymous.headers.get('location'), '/');
  for (const cookie of [app.cookie, `${app.cookie}; kick=otro.v`, 'kick=s1.v']) {
    const response = await app.call('/auth/kick/callback?code=abc&state=s1', { headers: { cookie } });
    assert.ok([400, 401].includes(response.status));
  }
  assert.equal(calls.length, 0);
  assert.equal(app.data.has('kick'), false);
});

test('al abrir un dock se crean solo las suscripciones que faltan, y se dice cuáles fallaron', async () => {
  const calls = mockKick({ existing: ['chat.message.sent', 'channel.followed'], reject: ['kicks.gifted'] });
  const app = await createSession();
  assert.deepEqual(await (await subscribe(app.call, app.key)).json(), { user: null });
  await connect(app);
  calls.length = 0;

  assert.deepEqual(await (await subscribe(app.call, app.key)).json(), { user: 'AnaKick', slug: 'anakick', failed: ['kicks.gifted'] });
  const { body, auth } = calls.find(({ url, body }) => url === SUBSCRIPTIONS && body)!;
  assert.equal(auth, 'Bearer token-client_credentials');
  assert.equal(body.broadcaster_user_id, 77);
  assert.deepEqual(body.events.map(({ name }: any) => name).sort(), [
    'channel.subscription.gifts', 'channel.subscription.new', 'channel.subscription.renewal', 'kicks.gifted', 'moderation.banned',
  ]);
});

test('sin clave válida no se suscribe ni se abre el canal de eventos, tampoco con la cookie', async () => {
  const calls = mockKick();
  const { call, key, cookie } = await createSession();
  assert.equal((await subscribe(call, `${key.slice(0, -1)}x`)).status, 401);
  const open = (protocol?: string) =>
    call('/api/kick/events?dock=chat', { headers: { cookie, upgrade: 'websocket', ...(protocol && { 'sec-websocket-protocol': protocol }) } });
  assert.equal((await open()).status, 401);
  assert.equal((await open('docksitos')).status, 401);
  assert.equal((await open(`docksitos, ${key}`)).status, 404, 'todavía no conectó Kick');
  assert.equal(calls.length, 0);
});

const post = (call: App['call'], type: string, event: unknown, signed = JSON.stringify(event)) => {
  const at = new Date().toISOString();
  return call('/webhooks/kick', {
    method: 'POST',
    headers: {
      'kick-event-message-id': 'm1', 'kick-event-message-timestamp': at, 'kick-event-type': type,
      'kick-event-signature': sign('sha256', Buffer.from(`m1.${at}.${signed}`), privateKey).toString('base64'),
    },
    body: JSON.stringify(event),
  });
};

test('un aviso firmado llega a los docks que lo muestran, y solo a los de ese canal', async () => {
  mockKick();
  const { call, relay } = createApp('ana');
  const [chat, activity, other] = [relay('77').open('chat'), relay('77').open('activity'), relay('78').open('chat')];
  const event = { broadcaster: { user_id: 77 }, content: 'hola' };

  assert.equal((await post(call, 'chat.message.sent', event)).status, 200);
  assert.equal(chat.sent[0].type, 'chat.message.sent');
  assert.equal(chat.sent[0].id, 'm1');
  assert.deepEqual(chat.sent[0].body, event);
  assert.ok(Math.abs(chat.sent[0].at - Date.now()) < 5000);
  await post(call, 'channel.followed', event);
  await post(call, 'kicks.gifted', event);
  await post(call, 'livestream.status.updated', event);
  assert.deepEqual(chat.sent.map(({ type }) => type), ['chat.message.sent', 'kicks.gifted']);
  assert.deepEqual(activity.sent.map(({ type }) => type), ['channel.followed', 'kicks.gifted']);
  assert.equal(other.sent.length, 0);
});

test('un aviso con firma falsa no llega a ningún dock', async () => {
  mockKick();
  const { call, relay } = createApp('ana');
  const chat = relay('77').open('chat');
  const event = { broadcaster: { user_id: 77 }, content: 'falso' };
  assert.equal((await post(call, 'chat.message.sent', event, 'otro cuerpo')).status, 401);
  assert.equal(chat.sent.length, 0);
});

test('regenerar las URLs corta también los docks de Kick', async () => {
  mockKick();
  const app = await createSession();
  await connect(app);
  const chat = app.relay('77').open('chat');
  mock.restoreAll();
  mockFetch(() => Response.json({ data: [] }));
  await app.call('/api/dock-key', { method: 'POST', headers: { cookie: app.cookie, origin: ORIGIN } });
  assert.equal(chat.closed, true);
});
