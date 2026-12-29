import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { connectTikTok } from '../public/lib/euler.js';

const [chat] = JSON.parse(readFileSync(new URL('./fixtures/tiktok.json', import.meta.url), 'utf8'));

class FakeSocket {
  static all: FakeSocket[] = [];
  onmessage?: (event: { data: string }) => void;
  onclose?: (event: { code: number }) => void;
  closed = false;
  url: string;
  constructor(url: string) { this.url = url; FakeSocket.all.push(this); }
  close() { this.closed = true; }
  send(messages: unknown) { this.onmessage?.({ data: JSON.stringify({ messages }) }); }
}

let events: any[];
let statuses: any[];
let reply: () => Response;
let connect: () => void;
const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); await new Promise((ok) => setImmediate(ok)); };
const last = () => FakeSocket.all.at(-1)!;
const count = () => FakeSocket.all.length;

beforeEach(() => {
  FakeSocket.all = [];
  events = [];
  statuses = [];
  reply = () => Response.json({ user: 'ana.live', token: 'jwt' });
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  mock.method(Math, 'random', () => 1);
  mock.method(console, 'error', () => {});
  mock.method(globalThis, 'fetch', async () => reply());
  Object.assign(globalThis, { WebSocket: FakeSocket, addEventListener: () => {} });
});
afterEach(() => { mock.timers.reset(); mock.restoreAll(); });

async function start() {
  connect = connectTikTok({ key: '42.secreto', onEvent: (event) => events.push(event), onStatus: (status) => statuses.push(status) });
  await flush();
}

test('pide permiso con la clave del dock, conecta y entrega eventos', async () => {
  await start();
  const [url, init] = (fetch as any).mock.calls[0].arguments;
  assert.equal(url, '/api/tiktok/token');
  assert.equal(init.headers.authorization, 'Bearer 42.secreto');
  assert.equal(last().url, 'wss://ws.eulerstream.com?uniqueId=ana.live&jwtKey=jwt');
  last().send([{ type: 'roomInfo', data: {} }, chat]);
  assert.equal(statuses.at(-1).state, 'live');
  assert.equal(events[0].user, 'Ana');
});

test('sin usuario de TikTok no conecta ni muestra nada', async () => {
  reply = () => Response.json({ user: null });
  await start();
  assert.equal(count(), 0);
  assert.equal(statuses.at(-1).message, '');
});

test('sin vivo, al terminar o con el límite alcanzado espera a que se pulse el botón', async () => {
  await start();
  for (const [code, message] of [[4404, /@ana.live no está en vivo/], [4005, /@ana.live no está en vivo/], [4429, /límite/]] as const) {
    const before = count();
    last().onclose!({ code });
    assert.equal(statuses.at(-1).offline, true);
    assert.match(statuses.at(-1).message, message);
    mock.timers.tick(3600_000);
    await flush();
    assert.equal(count(), before);

    connect();
    assert.equal(statuses.at(-1).state, 'connecting');
    assert.ok(!statuses.at(-1).offline);
    await flush();
    assert.equal(count(), before + 1);
  }
});

test('pulsar el botón antes de transmitir reintenta solo, con un límite de intentos', async () => {
  await start();
  last().onclose!({ code: 4404 });
  connect();
  await flush();
  const before = count();
  while (!statuses.at(-1).offline) {
    last().onclose!({ code: 4404 });
    if (!statuses.at(-1).offline) assert.match(statuses.at(-1).message, /esperando a que transmitas/);
    mock.timers.tick(30_000);
    await flush();
  }
  assert.equal(count() - before, 20);
});

test('después de estar en vivo, el fin del vivo no deja al dock reintentando', async () => {
  await start();
  last().onclose!({ code: 4404 });
  connect();
  await flush();
  last().send([chat]);
  last().onclose!({ code: 1006 });
  mock.timers.tick(1000);
  await flush();
  last().onclose!({ code: 4404 });
  assert.equal(statuses.at(-1).offline, true);
});

test('informa los espectadores', async () => {
  const counts: number[] = [];
  connectTikTok({ key: '42.secreto', onEvent: () => {}, onStatus: () => {}, onViewers: (count) => counts.push(count) });
  await flush();
  last().send([{ type: 'WebcastRoomUserSeqMessage', data: { viewerCount: 243 } }, { type: 'WebcastRoomUserSeqMessage', data: { viewerCount: '7' } }]);
  assert.deepEqual(counts, [243, 7]);
});

test('pulsar dos veces no abre dos conexiones', async () => {
  await start();
  last().onclose!({ code: 4404 });
  connect();
  connect();
  await flush();
  connect();
  await flush();
  assert.equal(count(), 2);
});

test('una caída reintenta con espera creciente', async () => {
  await start();
  for (const wait of [1000, 2000, 4000]) {
    const before = count();
    last().onclose!({ code: 1006 });
    mock.timers.tick(wait - 1);
    await flush();
    assert.equal(count(), before);
    mock.timers.tick(1);
    await flush();
    assert.equal(count(), before + 1);
  }
});

test('si deja de llegar todo durante 90 s, reconecta', async () => {
  await start();
  const first = last();
  first.send([chat]);
  mock.timers.tick(90_000);
  assert.ok(first.closed);
  mock.timers.tick(1000);
  await flush();
  assert.equal(count(), 2);
  first.send([chat]);
  assert.equal(events.length, 1);
});

test('con la clave inválida se detiene; un mensaje malformado no corta', async () => {
  await start();
  last().onmessage!({ data: '{' });
  last().send([null, { type: 'WebcastChatMessage' }, chat]);
  assert.equal(events.length, 1);

  reply = () => Response.json({ error: 'No' }, { status: 401 });
  last().onclose!({ code: 1006 });
  mock.timers.tick(1000);
  await flush();
  mock.timers.tick(3600_000);
  await flush();
  assert.equal(count(), 1);
});
