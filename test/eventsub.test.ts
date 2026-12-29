import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { connectTwitch } from '../public/lib/eventsub.js';
import { loadHistory, saveEvent } from '../public/lib/history.js';

const fixtures = JSON.parse(readFileSync(new URL('./fixtures/twitch.json', import.meta.url), 'utf8'));
const MAIN_URL = 'wss://eventsub.wss.twitch.tv/ws';
const NEXT_URL = 'wss://cell-a.eventsub.wss.twitch.tv/ws?challenge=abc';
const KEY = '1001.clave-secreta';

class FakeSocket {
  onmessage?: (event: { data: string }) => void;
  onclose?: () => void;
  closed = false;
  url: string;
  constructor(url: string) {
    this.url = url;
    sockets.push(this);
  }
  close() { this.closed = true; }
  drop() {
    this.closed = true;
    this.onclose?.();
  }
  raw(data: string) { this.onmessage?.({ data }); }
  send(type: string, payload: unknown = {}, metadata = {}) {
    const base = { message_id: `m-${++messages}`, message_type: type, message_timestamp: '2026-01-02T03:04:05.123456789Z' };
    this.raw(JSON.stringify({ metadata: { ...base, ...metadata }, payload }));
  }
  welcome(id = 'sesion-1', keepalive = 10) {
    this.send('session_welcome', { session: { id, status: 'connected', keepalive_timeout_seconds: keepalive } });
  }
  notify(name: string, metadata = {}) {
    const { type, event } = fixtures[name];
    this.send('notification', { event }, { subscription_type: type, ...metadata });
  }
}

let sockets: FakeSocket[];
let messages: number;
let requests: { url: string; init: any }[];
let respond: () => Response | Promise<Response>;
let events: any[];
let statuses: { state: string; message: string }[];
let goOnline: () => void;

const open = () => sockets.filter((socket) => !socket.closed);
const last = <T>(list: T[]) => list.at(-1)!;
/** Deja correr las promesas de fetch. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

function start(key = KEY) {
  connectTwitch({
    dock: 'chat',
    key,
    onEvent: (event) => events.push(event),
    onStatus: (status) => statuses.push(status),
  });
}

async function startLive() {
  start();
  sockets[0].welcome();
  await settle();
  assert.ok(['live', 'warning'].includes(last(statuses).state));
}

beforeEach(() => {
  sockets = [];
  messages = 0;
  requests = [];
  events = [];
  statuses = [];
  respond = () => Response.json({ failed: [] });
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  mock.method(Math, 'random', () => 1);
  mock.method(console, 'error', () => {});
  Object.assign(globalThis, {
    WebSocket: FakeSocket,
    fetch: async (url: string, init: any) => {
      requests.push({ url, init });
      return respond();
    },
    addEventListener: (type: string, listener: () => void) => { if (type === 'online') goOnline = listener; },
  });
});

afterEach(() => {
  mock.timers.reset();
  mock.restoreAll();
});

test('con la bienvenida suscribe una vez y queda en vivo', async () => {
  start();
  assert.equal(sockets[0].url, MAIN_URL);
  assert.equal(last(statuses).state, 'connecting');
  assert.equal(requests.length, 0);

  sockets[0].welcome('sesion-1');
  await settle();
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, '/api/twitch/subscribe');
  assert.equal(requests[0].init.method, 'POST');
  assert.equal(requests[0].init.headers.authorization, `Bearer ${KEY}`);
  assert.deepEqual(JSON.parse(requests[0].init.body), { sessionId: 'sesion-1', dock: 'chat' });
  assert.deepEqual(statuses.map(({ state }) => state), ['connecting', 'live']);
});

test('sin clave no conecta y dice de dónde copiar la URL', () => {
  start('');
  assert.equal(sockets.length, 0);
  assert.equal(last(statuses).state, 'error');
  assert.match(last(statuses).message, /copiar la URL/);
});

test('los tipos rechazados se avisan sin cortar la conexión', async () => {
  respond = () => Response.json({
    failed: ['channel.channel_points_custom_reward_redemption.add', 'channel.channel_points_automatic_reward_redemption.add'],
  });
  await startLive();
  assert.equal(last(statuses).state, 'warning');
  assert.equal(last(statuses).message.match(/canjes/g)?.length, 1);
});

test('convierte las notificaciones con el id y la hora del aviso', async () => {
  await startLive();
  sockets[0].notify('follow', { message_id: 'aviso-1' });
  sockets[0].notify('announcement');
  sockets[0].notify('messageDelete');
  assert.equal(events.length, 2);
  assert.equal(events[0].kind, 'follow');
  assert.equal(events[0].id, 'aviso-1');
  assert.equal(events[0].at, Date.UTC(2026, 0, 2, 3, 4, 5, 123));
  assert.deepEqual(events[1], { platform: 'twitch', kind: 'remove', messageId: 'chat-2' });
});

test('descarta avisos repetidos, también tras reconectar', async () => {
  await startLive();
  sockets[0].notify('follow', { message_id: 'aviso-1' });
  sockets[0].notify('follow', { message_id: 'aviso-1' });
  sockets[0].drop();
  mock.timers.tick(1000);
  sockets[1].notify('follow', { message_id: 'aviso-1' });
  assert.equal(events.length, 1);
});

test('un mensaje malformado no corta la conexión', async () => {
  await startLive();
  for (const data of ['', 'no es json', 'null', '{}', '{"metadata":{"message_type":"notification"}}']) sockets[0].raw(data);
  sockets[0].send('session_reconnect', {});
  sockets[0].notify('follow');
  assert.equal(events.length, 1);
  assert.equal(open().length, 1);
});

test('si vence el keepalive reconecta y vuelve a suscribir', async () => {
  await startLive();
  mock.timers.tick(10_000);
  sockets[0].send('session_keepalive');
  mock.timers.tick(14_000);
  assert.equal(sockets[0].closed, false);

  mock.timers.tick(1000);
  assert.equal(sockets[0].closed, true);
  assert.equal(last(statuses).state, 'connecting');
  mock.timers.tick(1000);
  assert.equal(open().length, 1);
  last(sockets).welcome('sesion-2');
  await settle();
  assert.equal(JSON.parse(last(requests).init.body).sessionId, 'sesion-2');
  assert.equal(last(statuses).state, 'live');
});

test('una conexión que nunca saluda también vence', () => {
  start();
  mock.timers.tick(15_000);
  assert.equal(sockets[0].closed, true);
  mock.timers.tick(1000);
  assert.equal(sockets.length, 2);
});

test('session_reconnect cambia de conexión sin perder eventos ni volver a suscribir', async () => {
  await startLive();
  sockets[0].send('session_reconnect', { session: { reconnect_url: NEXT_URL } });
  assert.equal(sockets[1].url, NEXT_URL);
  assert.equal(sockets[0].closed, false);
  sockets[0].notify('follow');
  assert.equal(events.length, 1);

  sockets[1].welcome('sesion-1');
  await settle();
  assert.equal(sockets[0].closed, true);
  sockets[0].onclose?.();
  sockets[1].notify('follow');
  assert.equal(events.length, 2);
  mock.timers.tick(5000);
  assert.equal(sockets.length, 2);
  assert.equal(requests.length, 1);
});

test('si Twitch cierra la vieja antes del saludo, espera a la nueva', async () => {
  await startLive();
  sockets[0].send('session_reconnect', { session: { reconnect_url: NEXT_URL } });
  sockets[0].drop();
  mock.timers.tick(2000);
  assert.equal(sockets.length, 2);
  sockets[1].welcome();
  sockets[1].notify('follow');
  assert.equal(events.length, 1);
  assert.equal(requests.length, 1);
});

test('si falla la conexión nueva, empieza de cero con una sola', async () => {
  await startLive();
  sockets[0].send('session_reconnect', { session: { reconnect_url: NEXT_URL } });
  sockets[1].drop();
  mock.timers.tick(1000);
  assert.equal(last(sockets).url, MAIN_URL);
  assert.equal(open().length, 1);
  last(sockets).welcome('sesion-2');
  await settle();
  assert.equal(requests.length, 2);
});

test('no sigue una reconnect_url ajena a Twitch', async () => {
  await startLive();
  const urls = ['ws://eventsub.wss.twitch.tv/ws', 'wss://twitch.tv.malo.example/ws', 'wss://malotwitch.tv/ws', 'nada', null];
  for (const url of urls) sockets[0].send('session_reconnect', { session: { reconnect_url: url } });
  assert.equal(sockets.length, 1);
});

test('la espera crece hasta 30 s y vuelve a empezar tras una conexión sana', async () => {
  start();
  for (const seconds of [1, 2, 4, 8, 16, 30, 30]) {
    const count = sockets.length;
    last(sockets).drop();
    mock.timers.tick(seconds * 1000 - 1);
    assert.equal(sockets.length, count, `antes de ${seconds} s`);
    mock.timers.tick(1);
    assert.equal(sockets.length, count + 1, `a los ${seconds} s`);
  }
  last(sockets).welcome();
  await settle();
  for (let i = 0; i < 4; i++) {
    mock.timers.tick(10_000);
    last(sockets).send('session_keepalive');
  }
  const count = sockets.length;
  last(sockets).drop();
  mock.timers.tick(1000);
  assert.equal(sockets.length, count + 1);
});

test('el azar acorta la espera', () => {
  mock.method(Math, 'random', () => 0);
  start();
  sockets[0].drop();
  mock.timers.tick(500);
  assert.equal(sockets.length, 2);
});

test('un fallo pasajero al suscribir se reintenta', async () => {
  start();
  const failures = [
    () => new Response('{}', { status: 502 }),
    () => new Response('<html>'),
    () => Promise.reject(new TypeError('sin red')),
  ];
  for (const failure of failures) {
    respond = failure;
    last(sockets).welcome();
    await settle();
    assert.equal(last(statuses).state, 'connecting');
    assert.equal(open().length, 0);
    mock.timers.tick(30_000);
    assert.equal(open().length, 1);
  }
});

test('al volver la red reintenta ya, sin abrir una segunda conexión', async () => {
  await startLive();
  goOnline();
  assert.equal(sockets.length, 1);
  sockets[0].drop();
  goOnline();
  assert.equal(sockets.length, 2);
  mock.timers.tick(5000);
  assert.equal(sockets.length, 2);
});

for (const [status, message] of [[401, /copiar la URL/], [409, /conectar Twitch/]] as const) {
  test(`un ${status} se detiene y dice qué hacer`, async () => {
    respond = () => Response.json({ error: 'x', reconnect: true }, { status });
    start();
    sockets[0].welcome();
    await settle();
    sockets[0].onclose?.();
    goOnline();
    mock.timers.tick(120_000);
    assert.equal(sockets.length, 1);
    assert.equal(sockets[0].closed, true);
    assert.equal(last(statuses).state, 'error');
    assert.match(last(statuses).message, message);
  });
}

test('ignora la respuesta de una conexión que ya cayó', async () => {
  let reply!: (response: Response) => void;
  respond = () => new Promise((resolve) => { reply = resolve; });
  start();
  sockets[0].welcome();
  await settle();
  sockets[0].drop();
  reply(Response.json({ failed: [] }));
  await settle();
  assert.equal(last(statuses).state, 'connecting');
});

test('una revocación avisa; si se retiró el permiso, pide reconectar', async () => {
  await startLive();
  const revoke = (type: string, status: string) =>
    sockets[0].send('revocation', { subscription: { type, status } }, { subscription_type: type });
  revoke('channel.follow', 'version_removed');
  assert.equal(last(statuses).state, 'warning');
  assert.match(last(statuses).message, /follows/);

  revoke('channel.bits.use', 'authorization_revoked');
  mock.timers.tick(120_000);
  assert.equal(last(statuses).state, 'error');
  assert.match(last(statuses).message, /conectar Twitch/);
  assert.equal(open().length, 0);
  assert.equal(sockets.length, 1);
});

// --- Actividad guardada ---

function fakeStorage(overrides = {}) {
  const data = new Map<string, string>();
  const storage = {
    data,
    getItem: (name: string) => data.get(name) ?? null,
    setItem: (name: string, value: string) => { data.set(name, value); },
    ...overrides,
  };
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
  return storage;
}

const follow = (id: string) => ({ id, platform: 'twitch', kind: 'follow', user: 'Ana_Demo', at: 1000 }) as const;

test('guarda los últimos 100 eventos en orden y sin repetir', () => {
  fakeStorage();
  for (let i = 0; i < 105; i++) saveEvent(KEY, follow(`e-${i}`));
  saveEvent(KEY, follow('e-104'));
  const ids = loadHistory(KEY).map(({ id }) => id);
  assert.equal(ids.length, 100);
  assert.equal(ids[0], 'e-5');
  assert.equal(ids[99], 'e-104');
});

test('separa por usuario y nunca guarda el secreto', () => {
  const { data } = fakeStorage();
  saveEvent(KEY, follow('e-1'));
  assert.deepEqual(loadHistory('2002.otra'), []);
  assert.equal(loadHistory('1001.clave-regenerada').length, 1);
  saveEvent('sin-formato', follow('e-2'));
  assert.doesNotMatch(JSON.stringify([...data]), /secreta|sin-formato/);
});

test('tolera datos corruptos', () => {
  const { data } = fakeStorage();
  saveEvent(KEY, follow('e-1'));
  const [name] = data.keys();
  for (const bad of ['{', 'null', '{}', '5']) {
    data.set(name, bad);
    assert.deepEqual(loadHistory(KEY), []);
  }
  data.set(name, JSON.stringify([null, 3, {}, { ...follow('x'), at: 'ayer' }, { ...follow('y'), parts: [null] }, follow('e-2')]));
  assert.deepEqual(loadHistory(KEY), [follow('e-2')]);
});

test('tolera almacenamiento lleno o bloqueado', () => {
  fakeStorage({ setItem: () => { throw new Error('QuotaExceededError'); } });
  assert.doesNotThrow(() => saveEvent(KEY, follow('e-1')));

  Object.defineProperty(globalThis, 'localStorage', { get: () => { throw new Error('SecurityError'); }, configurable: true });
  assert.deepEqual(loadHistory(KEY), []);
  assert.doesNotThrow(() => saveEvent(KEY, follow('e-1')));
});
