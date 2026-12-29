import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { connectKick } from '../public/lib/kick-socket.js';

class FakeSocket {
  static all: FakeSocket[] = [];
  onopen?: () => void;
  onmessage?: (event: { data: string }) => void;
  onclose?: () => void;
  closed = false;
  sent: string[] = [];
  url: URL;
  protocols: string[];
  constructor(url: URL, protocols: string[]) { this.url = url; this.protocols = protocols; FakeSocket.all.push(this); }
  send(text: string) { this.sent.push(text); }
  close() { this.closed = true; }
}

let events: any[];
let statuses: any[];
let channels: string[];
let reply: () => Response;
const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); await new Promise((ok) => setImmediate(ok)); };
const last = () => FakeSocket.all.at(-1)!;
const start = async () => {
  connectKick({ dock: 'chat', key: '42.clave', onChannel: (slug) => channels.push(slug), onEvent: (event) => events.push(event), onStatus: (status) => statuses.push(status) });
  await flush();
};

beforeEach(() => {
  FakeSocket.all = [];
  events = [];
  statuses = [];
  channels = [];
  reply = () => Response.json({ user: 'AnaKick', slug: 'anakick', failed: [] });
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_000_000 });
  mock.method(globalThis, 'fetch', async () => reply());
  Object.assign(globalThis, { WebSocket: FakeSocket, location: { href: 'https://docks.test/chat' } });
});
afterEach(() => { mock.restoreAll(); mock.timers.reset(); });

test('la clave viaja como subprotocolo y no en la URL, y los avisos llegan como eventos', async () => {
  await start();
  assert.equal(last().url.href, 'wss://docks.test/api/kick/events?dock=chat');
  assert.deepEqual(last().protocols, ['docksitos', '42.clave']);
  last().onopen!();
  assert.deepEqual(statuses.at(-1), { state: 'live', message: 'Conectado a Kick.' });

  last().onmessage!({ data: 'pong' });
  last().onmessage!({ data: '{roto' });
  last().onmessage!({ data: JSON.stringify({ type: 'channel.followed', id: 'm1', at: 5, body: { follower: { user_id: 9, username: 'beto' } } }) });
  assert.deepEqual(events, [{ id: 'm1', platform: 'kick', at: 5, user: 'beto', userId: '9', kind: 'follow' }]);
});

test('sin Kick conectado no dice nada, y con una clave vieja avisa sin insistir', async () => {
  reply = () => Response.json({ user: null });
  await start();
  assert.deepEqual(statuses.at(-1), { state: 'live', message: '' });
  reply = () => new Response('{}', { status: 401 });
  await start();
  assert.equal(statuses.at(-1).state, 'error');
  mock.timers.tick(60_000);
  await flush();
  assert.equal(FakeSocket.all.length, 0);
});

test('dice qué eventos no aceptó Kick', async () => {
  reply = () => Response.json({ user: 'AnaKick', failed: ['kicks.gifted', 'channel.subscription.new', 'channel.subscription.renewal'] });
  await start();
  last().onopen!();
  assert.equal(statuses.at(-1).message, 'Conectado a Kick, pero sin: Kicks, subs.');
});

test('se reconecta si se cierra o si deja de responder', async () => {
  await start();
  last().onopen!();
  last().onclose!();
  assert.equal(statuses.at(-1).state, 'connecting');
  mock.timers.tick(1000);
  await flush();
  assert.equal(FakeSocket.all.length, 2);

  last().onopen!();
  mock.timers.tick(30_000);
  assert.deepEqual(last().sent, ['ping']);
  last().onmessage!({ data: 'pong' });
  mock.timers.tick(30_000);
  assert.equal(last().closed, false);
  mock.timers.tick(30_000);
  assert.equal(last().closed, true);
  mock.timers.tick(1000);
  await flush();
  assert.equal(FakeSocket.all.length, 3);
  assert.deepEqual(channels, ['anakick']);
});

test('un mensaje que llega muy tarde no aparece como nuevo', async () => {
  await start();
  const send = (id: string, age: number) => last().onmessage!({ data: JSON.stringify({
    type: 'chat.message.sent', id, at: Date.now(),
    body: { message_id: id, content: 'hola', created_at: new Date(Date.now() - age).toISOString(), sender: { user_id: 9, username: 'beto' } },
  }) });
  send('tarde', 9 * 60_000);
  send('a-tiempo', 2000);
  assert.deepEqual(events.map(({ id }) => id), ['a-tiempo']);
});
