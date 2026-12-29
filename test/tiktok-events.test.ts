import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fromTikTok } from '../public/lib/tiktok.js';

const fixtures: { type: string; data: any }[] = JSON.parse(
  readFileSync(new URL('./fixtures/tiktok.json', import.meta.url), 'utf8'),
);
const [chat, follow, share, rose, heart, chest, removedChest] = fixtures;
const ana = { platform: 'tiktok', user: 'Ana', userId: '1001', at: 1000 };

/** Pasa por JSON para comparar sin los campos `undefined`. */
const convert = ({ type, data }: { type: string; data: any }) => JSON.parse(JSON.stringify(fromTikTok(type, data, 1000)));

test('mensaje con el emote en su lugar', () => {
  const image = 'https://example.com/emote.webp';
  assert.deepEqual(convert(chat), {
    ...ana, id: '9001', kind: 'message', parts: [{ text: 'hola!' }, { text: 'emote', image }],
  });
  const emotes = [
    { placeInComment: 4, emote: { image: { imageUrl: image } } },
    { placeInComment: 0, emote: { image: { imageUrl: image } } },
  ];
  assert.deepEqual(convert({ ...chat, data: { ...chat.data, emotes } }).parts, [
    { text: 'emote', image }, { text: 'hola' }, { text: 'emote', image }, { text: '!' },
  ]);
});

test('muestra si es miembro del club, si se le venció o si no lo es', () => {
  const badgesFor = (icon: string, badgeScene = 10) => {
    const badge = { badgeScene, logExtra: { level: '5' }, combine: { icon: { url: [icon] } } };
    return convert({ ...chat, data: { ...chat.data, user: { ...chat.data.user, badges: [{ badgeScene: 8 }, badge] } } }).badges;
  };
  const active = 'https://example.com/fans_badge_icon_lv1_v2.png~x.image';
  const expired = 'https://example.com/fans_badge_icon_lv1_grey_v2.png~x.image';
  assert.deepEqual(badgesFor(active), [{ id: 'club', label: 'Miembro del club, nivel 5', image: active }]);
  assert.deepEqual(badgesFor(expired), [{ id: 'club', label: 'Miembro vencido, nivel 5', image: expired }]);
  assert.equal(badgesFor(active, 1), undefined);
});

test('follow y compartido', () => {
  assert.deepEqual(convert(follow), { ...ana, id: '9001', kind: 'follow' });
  assert.deepEqual(convert(share), { ...ana, id: '9001', kind: 'share' });
});

test('una racha conserva su id y suma monedas; los regalos sueltos van por separado', () => {
  assert.deepEqual(convert(rose), { ...ana, id: 'gift/1001/5655/7001', kind: 'gift', label: 'Rose', amount: 1 });
  const later = { ...rose, data: { ...rose.data, common: { ...rose.data.common, msgId: '9009' }, repeatCount: 50, repeatEnd: 1 } };
  assert.deepEqual(convert(later), { ...ana, id: 'gift/1001/5655/7001', kind: 'gift', label: 'Rose ×50', amount: 50 });
  assert.equal(convert(heart).id, '9001');
});

test('cofre con autor, monedas y personas; se ignora el aviso de retirado', () => {
  assert.deepEqual(convert(chest), { ...ana, id: 'chest/8001', kind: 'chest', amount: 100, people: 50 });
  assert.equal(convert(removedChest), null);
});

test('lo que no encaja o llega incompleto da null', () => {
  assert.equal(fromTikTok('WebcastLikeMessage', chat.data), null);
  for (const { type, data } of fixtures) {
    assert.equal(fromTikTok(type, undefined), null);
    assert.equal(fromTikTok(type, {}), null, type);
    for (const key of Object.keys(data)) assert.doesNotThrow(() => fromTikTok(type, { ...data, [key]: null }), `${type} sin ${key}`);
  }
  for (const badges of [null, [null], [{ badgeScene: 10 }]]) {
    assert.doesNotThrow(() => fromTikTok(chat.type, { ...chat.data, user: { ...chat.data.user, badges } }));
  }
});

test('avisa quién se une al vivo, y nada más de ese tipo de mensaje', () => {
  const data = { common: { msgId: '9' }, user: { userId: '7', nickname: 'Ana' }, action: 1 };
  const event = fromTikTok('WebcastMemberMessage', data, 5);
  assert.deepEqual(event, { id: '9', platform: 'tiktok', kind: 'join', user: 'Ana', userId: '7', at: 5, badges: undefined });
  assert.equal(fromTikTok('WebcastMemberMessage', { ...data, action: 3 }), null);
});
