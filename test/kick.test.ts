import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromKick } from '../public/lib/kick.js';
import fixtures from './fixtures/kick.json' with { type: 'json' };

const meta = { id: 'evento-1', at: 1736870886000 };
const base = { ...meta, platform: 'kick' };
const image = (id: number) => `https://files.kick.com/emotes/${id}/fullsize`;
const convert = (type: keyof typeof fixtures, changes = {}) => fromKick(type, { ...fixtures[type], ...changes }, meta);
const partsOf = (content: string) => {
  const event = convert('chat.message.sent', { content });
  return event && 'parts' in event ? event.parts : undefined;
};

test('mensaje con color, insignias, respuesta y emotes', () => {
  assert.deepEqual(convert('chat.message.sent'), {
    ...base,
    id: 'mensaje-123',
    kind: 'message',
    user: 'ana_prueba',
    userId: '201',
    color: '#FF5733',
    badges: [
      { id: 'moderator', label: 'Moderator' },
      { id: 'sub_gifter', label: 'Sub Gifter (5)' },
      { id: 'subscriber', label: 'Subscriber (3)' },
    ],
    reply: { user: 'beto_prueba', text: 'Buenas KEKW' },
    parts: [
      { text: 'Hello ' },
      { text: 'HYPERCLAP', image: image(4148074) },
      { text: ' ' },
      { text: 'HYPERCLAP', image: image(4148074) },
      { text: ' ' },
      { text: 'KEKW', image: image(37226) },
    ],
  });
});

test('emotes al inicio, al medio y al final', () => {
  const kekw = { text: 'KEKW', image: image(37226) };
  assert.deepEqual(partsOf('[emote:37226:KEKW] hola'), [kekw, { text: ' hola' }]);
  assert.deepEqual(partsOf('hola [emote:37226:KEKW] chau'), [{ text: 'hola ' }, kekw, { text: ' chau' }]);
  assert.deepEqual(partsOf('hola [emote:37226:KEKW]'), [{ text: 'hola ' }, kekw]);
});

test('HTML y emotes con id no numérico quedan como texto literal', () => {
  for (const text of ['<img src=x onerror=alert(1)>', '[emote:../otra:KEKW]', '[emote:12"x:KEKW]']) {
    assert.deepEqual(partsOf(text), [{ text }]);
  }
});

test('follow, subs, subs regaladas y Kicks', () => {
  assert.deepEqual(convert('channel.followed'), { ...base, kind: 'follow', user: 'caro_prueba', userId: '203' });
  const sub = { ...base, kind: 'sub', user: 'dani_prueba', userId: '204' };
  assert.deepEqual(convert('channel.subscription.new'), { ...sub, amount: 1 });
  assert.deepEqual(convert('channel.subscription.renewal'), { ...sub, amount: 3 });
  assert.deepEqual(convert('channel.subscription.gifts'), {
    ...base,
    kind: 'subgift',
    user: 'beto_prueba',
    userId: '202',
    amount: 2,
  });
  assert.deepEqual(convert('kicks.gifted'), {
    ...base,
    kind: 'tip',
    user: 'eva_prueba',
    userId: '205',
    amount: 500,
    label: 'Rage Quit',
    parts: [{ text: 'w' }],
  });
});

test('subs regaladas de forma anónima', () => {
  const gifter = { is_anonymous: true, user_id: null, username: null, identity: null };
  assert.deepEqual(convert('channel.subscription.gifts', { gifter }), {
    ...base,
    kind: 'subgift',
    user: 'Anónimo',
    amount: 2,
  });
});

test('un ban quita los mensajes de ese usuario, y sin su id no quita nada', () => {
  assert.deepEqual(convert('moderation.banned'), { platform: 'kick', kind: 'remove', userId: '206' });
  assert.equal(convert('moderation.banned', { banned_user: { username: 'fede_prueba' } }), null);
  assert.equal(convert('moderation.banned', { banned_user: { is_anonymous: true } }), null);
});

test('tipos desconocidos y payloads incompletos dan null sin lanzar', () => {
  assert.equal(fromKick('livestream.status.updated', { is_live: true }, meta), null);
  for (const [type, body] of Object.entries(fixtures)) {
    for (const empty of [undefined, null, {}]) assert.equal(fromKick(type, empty, meta), null);
    // Vacía cada campo, a cualquier profundidad: puede dar null o un evento, pero nunca lanzar.
    const copy = structuredClone(body);
    const clearEach = (node: any) => {
      if (!node || typeof node !== 'object') return;
      for (const [key, value] of Object.entries(node)) {
        clearEach(value);
        if (Array.isArray(node)) continue;
        node[key] = null;
        assert.doesNotThrow(() => fromKick(type, copy, meta), `${type}: ${key}`);
        node[key] = value;
      }
    };
    clearEach(copy);
  }
});
