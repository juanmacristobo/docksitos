import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import { act } from '../public/lib/composer.js';
import { mockFetch } from './helpers.ts';

afterEach(() => mock.restoreAll());
const input = { platform: 'kick', action: 'send', text: 'hola' };

test('manda la clave en el encabezado, no en la dirección', async () => {
  const fetched = mockFetch(() => Response.json({}));
  assert.equal(await act('42.secreto', input), '');
  const [url, init] = fetched.mock.calls[0].arguments as unknown as [string, any];
  assert.equal(url, '/api/chat');
  assert.equal(init.headers.authorization, 'Bearer 42.secreto');
  assert.deepEqual(JSON.parse(init.body), input);
});

test('el error se lee tal como llega, y sin respuesta no invita a repetir a ciegas', async () => {
  mock.method(console, 'error', () => {});
  mockFetch(() => Response.json({ error: 'Kick no lo aceptó (500).' }, { status: 502 }));
  assert.equal(await act('42.secreto', input), 'Kick no lo aceptó (500).');
  mockFetch(() => { throw new TypeError('sin red'); });
  assert.match(await act('42.secreto', input), /Mira si se hizo/);
});
