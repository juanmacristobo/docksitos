import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { test } from 'node:test';
import { verifyKickSignature } from '../src/kick-webhook.ts';

const newKeys = () =>
  generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
const { publicKey, privateKey } = newKeys();
const body = '{"content":"¡hola! 👋"}';
const timestamp = '2025-01-14T16:08:06Z';
const now = Date.parse(timestamp);
const HOUR = 60 * 60 * 1000;

const signedHeaders = (sentAt = timestamp) =>
  new Headers({
    'Kick-Event-Message-Id': '01KBHE78QE4HZY1617DK5FC7YD',
    'Kick-Event-Message-Timestamp': sentAt,
    'Kick-Event-Signature': sign('sha256', Buffer.from(`01KBHE78QE4HZY1617DK5FC7YD.${sentAt}.${body}`), privateKey).toString('base64'),
  });

test('acepta una firma válida', async () => {
  assert.equal(await verifyKickSignature(signedHeaders(), body, publicKey, now), true);
});

test('rechaza cuerpo, id o fecha alterados y firmas de otra clave', async () => {
  assert.equal(await verifyKickSignature(signedHeaders(), body.replace('hola', 'chau'), publicKey, now), false);
  assert.equal(await verifyKickSignature(signedHeaders(), body, newKeys().publicKey, now), false);
  for (const [name, value] of [
    ['Kick-Event-Message-Id', 'otro'],
    ['Kick-Event-Message-Timestamp', '2025-01-14T16:08:07Z'],
  ]) {
    const headers = signedHeaders();
    headers.set(name, value);
    assert.equal(await verifyKickSignature(headers, body, publicKey, now), false, name);
  }
});

test('rechaza encabezados ausentes y firmas que no son base64', async () => {
  for (const name of ['Kick-Event-Message-Id', 'Kick-Event-Message-Timestamp', 'Kick-Event-Signature']) {
    const headers = signedHeaders();
    headers.delete(name);
    assert.equal(await verifyKickSignature(headers, body, publicKey, now), false, name);
  }
  const headers = signedHeaders();
  headers.set('Kick-Event-Signature', '%%%');
  assert.equal(await verifyKickSignature(headers, body, publicKey, now), false);
});

test('acepta reintentos de horas y rechaza fechas muy desfasadas o inválidas', async () => {
  assert.equal(await verifyKickSignature(signedHeaders(), body, publicKey, now + 23 * HOUR), true);
  assert.equal(await verifyKickSignature(signedHeaders(), body, publicKey, now + 25 * HOUR), false);
  assert.equal(await verifyKickSignature(signedHeaders(), body, publicKey, now - 25 * HOUR), false);
  assert.equal(await verifyKickSignature(signedHeaders('ayer'), body, publicKey, now), false);
});
