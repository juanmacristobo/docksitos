import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { readKickChat } from '../public/lib/kick-chat.js';

const message = (id: string, second: number, fields = {}) => ({
  id, content: `texto ${id}`, type: 'message', created_at: `2026-12-29T01:00:${String(second).padStart(2, '0')}Z`, metadata: '{"message_ref":"x"}',
  sender: { id: 9, username: 'beto', identity: { color: '#FF5733', badges: [{ type: 'moderator', text: 'Moderator', sort_order: 1 }] } },
  ...fields,
});

let messages: any[];
let broken: boolean;
let urls: string[];
let events: any[];
let statuses: any[];
const flush = async () => { for (let i = 0; i < 5; i++) await new Promise((ok) => setImmediate(ok)); };
const wait = async (ms: number) => { mock.timers.tick(ms); await flush(); };

beforeEach(async () => {
  messages = [message('viejo', 1)];
  broken = false;
  urls = [];
  events = [];
  statuses = [];
  mock.timers.enable({ apis: ['setTimeout'] });
  mock.method(globalThis, 'fetch', async (url: string) => {
    urls.push(url);
    if (broken) return new Response('no', { status: 403 });
    // Kick manda la lista de lo más nuevo a lo más viejo.
    return Response.json(url.endsWith('/messages') ? { data: { messages: messages.toReversed() } } : { id: 65 });
  });
  readKickChat({ slug: 'ana-kick', onEvent: (event) => events.push(event), onStatus: (status) => statuses.push(status) });
  await flush();
});
afterEach(() => { mock.restoreAll(); mock.timers.reset(); });

test('no muestra lo anterior a abrir el dock, y después cada mensaje nuevo una vez y en orden', async () => {
  assert.deepEqual(urls, ['https://kick.com/api/v2/channels/ana-kick', 'https://kick.com/api/v2/channels/65/messages']);
  assert.deepEqual(events, []);
  messages.push(message('a', 5), message('b', 6));
  await wait(10_000);
  await wait(10_000);
  assert.deepEqual(events.map(({ id }) => id), ['a', 'b']);
  assert.deepEqual(events[0], {
    id: 'a', platform: 'kick', at: Date.parse('2026-12-29T01:00:05Z'), kind: 'message', user: 'beto', userId: '9', color: '#FF5733',
    parts: [{ text: 'texto a' }], badges: [{ id: 'moderator', label: 'Moderator' }], reply: undefined,
  });
  assert.equal(urls.length, 4, 'el número de canal se pide una sola vez');
});

test('si se borra un mensaje, uno viejo que vuelve a la lista no aparece como nuevo', async () => {
  messages = [message('mas-viejo', 0), ...messages, message('a', 5)];
  await wait(10_000);
  assert.deepEqual(events.map(({ id }) => id), ['a']);
});

test('muestra a quién responde, y un mensaje roto no corta los demás', async () => {
  const metadata = JSON.stringify({ original_sender: { id: '3', username: 'caro' }, original_message: { id: 'x', content: 'hola [emote:1:KEKW]' } });
  messages.push(message('roto', 4, { sender: null, metadata: '{' }), message('r', 5, { type: 'reply', metadata }));
  await wait(10_000);
  assert.deepEqual(events.map(({ reply }) => reply), [{ user: 'caro', text: 'hola KEKW' }]);
});

test('si Kick lo rechaza avisa, espera cada vez más y se recupera sin perder mensajes', async () => {
  broken = true;
  messages.push(message('a', 5));
  await wait(10_000);
  assert.equal(statuses.at(-1).state, 'connecting');
  const calls = urls.length;
  await wait(10_000);
  assert.equal(urls.length, calls);
  broken = false;
  await wait(10_000);
  assert.deepEqual(statuses.at(-1), { state: 'live', message: '' });
  assert.deepEqual(events.map(({ id }) => id), ['a']);
});
