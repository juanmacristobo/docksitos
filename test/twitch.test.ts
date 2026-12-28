import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fromTwitch } from '../public/lib/twitch.js';

const fixtures: Record<string, { type: string; event: any }> = JSON.parse(
  readFileSync(new URL('./fixtures/twitch.json', import.meta.url), 'utf8'),
);
const meta = { id: 'aviso-1', at: 1000 };
const ana = { platform: 'twitch', user: 'Ana_Demo', userId: '2001', at: 1000 };

/** Pasa por JSON para comparar sin los campos `undefined`. */
function convert(name: string) {
  const { type, event } = fixtures[name];
  return JSON.parse(JSON.stringify(fromTwitch(type, event, meta)));
}

test('mensaje con color, insignias y emotes en orden', () => {
  assert.deepEqual(convert('message'), {
    ...ana,
    id: 'chat-1',
    kind: 'message',
    color: '#00FF7F',
    badges: [
      { id: 'moderator/1', label: 'Moderador' },
      { id: 'subscriber/12', label: 'Suscriptor' },
      { id: 'premium/1', label: 'premium' },
    ],
    parts: [
      { text: 'hola ' },
      { text: 'Kappa', image: 'https://static-cdn.jtvnw.net/emoticons/v2/25/static/dark/2.0' },
      { text: ' ' },
      { text: 'demoBaile', image: 'https://static-cdn.jtvnw.net/emoticons/v2/emotesv2_demo/animated/dark/2.0' },
    ],
  });
});

test('un mensaje destacado con puntos queda marcado', () => {
  const { type, event } = fixtures.message;
  const convertType = (message_type: string) => (fromTwitch(type, { ...event, message_type }, meta) as any).highlight;
  assert.equal(convertType('channel_points_highlighted'), true);
  assert.equal(convertType('text'), undefined);
});

test('el HTML de un mensaje queda como texto literal', () => {
  assert.deepEqual(convert('html').parts, [{ text: '<img src=x onerror=alert(1)> <b>hola</b>' }]);
});

test('respuesta', () => {
  const event = convert('reply');
  assert.deepEqual(event.reply, { user: 'Ana_Demo', text: 'hola' });
  assert.deepEqual(event.parts, [{ text: '@Ana_Demo' }, { text: ' buenas' }]);
});

test('bits, desde el chat y desde channel.bits.use', () => {
  const tip = { ...ana, kind: 'tip', amount: 100, parts: [{ text: 'Cheer100' }, { text: ' vamos' }] };
  assert.deepEqual(convert('cheer'), { ...tip, id: 'chat-4', badges: [] });
  assert.deepEqual(convert('bits'), { ...tip, id: 'aviso-1' });
  assert.deepEqual(convert('customPowerUp'), { ...ana, id: 'aviso-1', kind: 'tip', amount: 50, label: 'Cambiar la música' });
});

test('subs, regalos y raids', () => {
  const notice = { ...ana, badges: [] };
  assert.deepEqual(convert('sub'), { ...notice, id: 'notice-sub', kind: 'sub', label: 'Prime' });
  assert.deepEqual(convert('resub'), {
    ...notice, id: 'notice-resub', kind: 'sub', label: 'Nivel 2', amount: 10, parts: [{ text: 'diez meses' }],
  });
  assert.deepEqual(convert('giftPaidUpgrade'), { ...notice, id: 'notice-gift_paid_upgrade', kind: 'sub' });
  assert.deepEqual(convert('primePaidUpgrade'), { ...notice, id: 'notice-prime_paid_upgrade', kind: 'sub', label: 'Nivel 1' });
  assert.deepEqual(convert('subGift'), { ...notice, id: 'notice-sub_gift', kind: 'subgift', label: 'Nivel 1', amount: 1 });
  assert.deepEqual(convert('raid'), {
    ...notice, id: 'notice-raid', user: 'Beto_Demo', userId: '2002', kind: 'raid', amount: 42,
  });
});

test('un regalo masivo da una sola línea', () => {
  assert.deepEqual(convert('communitySubGift'), {
    ...ana, id: 'notice-community_sub_gift', badges: [], kind: 'subgift', label: 'Nivel 1', amount: 5,
  });
  assert.equal(convert('subGiftFromCommunity'), null);
});

test('un regalo anónimo no trae usuario', () => {
  assert.deepEqual(convert('anonymousGift'), {
    id: 'notice-community_sub_gift', platform: 'twitch', at: 1000, user: 'Anónimo', badges: [],
    kind: 'subgift', label: 'Nivel 3', amount: 2,
  });
});

test('follow', () => {
  assert.deepEqual(convert('follow'), { ...ana, id: 'aviso-1', kind: 'follow' });
});

test('canjes propios y automáticos', () => {
  const redeem = { ...ana, id: 'aviso-1', kind: 'redeem' };
  assert.deepEqual(convert('customReward'), { ...redeem, label: 'Hidratate', amount: 500, parts: [{ text: 'agua' }] });
  assert.deepEqual(convert('highlight'), {
    ...redeem,
    label: 'Destacar mi mensaje',
    amount: 100,
    highlight: true,
    parts: [
      { text: 'miren ' },
      { text: 'VoHiYo', image: 'https://static-cdn.jtvnw.net/emoticons/v2/81274/static/dark/2.0' },
    ],
  });
  assert.deepEqual(convert('emoteUnlock'), { ...redeem, label: 'Desbloquear un emote de sub al azar', amount: 200 });
});

test('borrados', () => {
  assert.deepEqual(convert('messageDelete'), { platform: 'twitch', kind: 'remove', messageId: 'chat-2' });
  assert.deepEqual(convert('clearUser'), { platform: 'twitch', kind: 'remove', userId: '2002' });
  assert.deepEqual(convert('clear'), { platform: 'twitch', kind: 'remove' });
});

test('lo que no encaja o llega incompleto da null', () => {
  assert.equal(convert('announcement'), null);
  assert.equal(convert('sharedChatSub'), null);
  assert.equal(fromTwitch('channel.update', fixtures.follow.event, meta), null);

  for (const { type, event } of Object.values(fixtures)) {
    assert.equal(fromTwitch(type, undefined, meta), null);
    // channel.chat.clear no lleva más datos que el canal.
    if (type !== 'channel.chat.clear') assert.equal(fromTwitch(type, {}, meta), null, type);
    for (const key of Object.keys(event)) {
      assert.doesNotThrow(() => fromTwitch(type, { ...event, [key]: null }, meta), `${type} sin ${key}`);
    }
  }
});
