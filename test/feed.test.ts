import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BACKGROUND, contrast, describe, readableColor } from '../public/lib/feed.js';
import type { FeedEvent } from '../public/lib/types.d.ts';

const say = (kind: FeedEvent['kind'], fields: Partial<FeedEvent> = {}) =>
  describe({ id: '1', platform: 'twitch', user: 'ana', at: 0, kind, ...fields });

test('un mensaje común no lleva acción', () => {
  assert.equal(say('message', { parts: [{ text: 'hola' }] }), '');
});

test('canjes', () => {
  assert.equal(say('redeem', { label: 'Hidratate', amount: 500 }), 'canjeó "Hidratate" (500 puntos)');
  assert.equal(say('redeem', { label: 'Hola', amount: 1 }), 'canjeó "Hola" (1 punto)');
});

test('bits y Kicks', () => {
  assert.equal(say('tip', { amount: 100 }), 'envió 100 bits');
  assert.equal(say('tip', { amount: 1 }), 'envió 1 bit');
  assert.equal(say('tip', { amount: 50, label: 'Cambiar la música' }), 'envió 50 bits (Cambiar la música)');
  assert.equal(say('tip', { platform: 'kick', amount: 500 }), 'envió 500 Kicks');
  assert.equal(say('tip', { platform: 'kick', amount: 1, label: 'Hell Yeah' }), 'envió 1 Kick (Hell Yeah)');
});

test('subs: el primer mes es nueva, los demás renovación', () => {
  assert.equal(say('sub', { label: 'Nivel 1' }), 'se suscribió (Nivel 1)');
  assert.equal(say('sub', { platform: 'kick', amount: 1 }), 'se suscribió');
  assert.equal(say('sub', { label: 'Nivel 1', amount: 5 }), 'renovó su sub: 5 meses (Nivel 1)');
});

test('subs regaladas', () => {
  assert.equal(say('subgift', { label: 'Nivel 1', amount: 5 }), 'regaló 5 subs (Nivel 1)');
  assert.equal(say('subgift', { amount: 1 }), 'regaló 1 sub');
});

test('raid, follow y compartido', () => {
  assert.equal(say('raid', { amount: 20 }), 'llegó con una raid de 20 personas');
  assert.equal(say('raid', { amount: 1 }), 'llegó con una raid de 1 persona');
  assert.equal(say('follow'), 'empezó a seguir el canal');
  assert.equal(say('share'), 'compartió el vivo');
});

test('cofres y regalos de TikTok', () => {
  assert.equal(say('chest', { amount: 500, people: 20 }), 'tiró un cofre de 500 monedas para 20 personas');
  assert.equal(say('chest', { amount: 1, people: 1 }), 'tiró un cofre de 1 moneda para 1 persona');
  assert.equal(say('gift', { label: 'Rose ×5', amount: 5 }), 'envió Rose ×5 (5 monedas)');
});

test('sin los campos opcionales no aparece "undefined"', () => {
  assert.equal(say('redeem'), 'canjeó una recompensa');
  assert.equal(say('tip'), 'envió bits');
  assert.equal(say('subgift'), 'regaló subs');
  assert.equal(say('raid'), 'llegó con una raid');
  assert.equal(say('chest'), 'tiró un cofre');
  assert.equal(say('gift'), 'envió un regalo');
});

test('contraste según WCAG', () => {
  assert.equal(contrast('#000000', '#ffffff'), 21);
  assert.equal(contrast('#ffffff', '#ffffff'), 1);
  assert.ok(Math.abs(contrast('#777777', '#ffffff') - 4.48) < 0.01);
});

test('un color oscuro se aclara hasta 4.5:1 y uno legible queda igual', () => {
  for (const color of ['#000000', '#0000FF', '#8A2BE2', '#222222', '#B22222']) {
    const fixed = readableColor(color);
    assert.ok(fixed && contrast(fixed, BACKGROUND) >= 4.5, `${color} → ${fixed}`);
  }
  assert.equal(readableColor('#00FF7F'), '#00FF7F');
});

test('lo que no sea #rrggbb se descarta', () => {
  for (const color of [undefined, '', 'red', '#fff', '#12345g', '#1234567', 'url(https://x)', '#ff0000;x', '#ff0000\n']) {
    assert.equal(readableColor(color), undefined);
  }
});

test('BACKGROUND es el fondo más claro que usa dock.css', () => {
  const css = readFileSync(new URL('../public/dock.css', import.meta.url), 'utf8');
  assert.ok(css.includes(`--notice: ${BACKGROUND};`));
});
