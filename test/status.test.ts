import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describe, notice } from '../public/lib/status.js';

test('cada plataforma muestra su estado y sus espectadores, y el texto queda para el detalle', () => {
  const live = [{ state: 'live', message: 'Conectado a Kick.' }] as const;
  assert.deepEqual(describe([...live], 1), { state: 'live', value: '1', detail: 'Conectado a Kick. 1 espectador.' });
  assert.deepEqual(describe([...live], 'offline'), { state: 'live', value: '–', detail: 'Conectado a Kick. Fuera de línea.' });
  assert.deepEqual(describe([...live], 'error'), { state: 'live', value: '?', detail: 'Conectado a Kick. No se pudieron contar los espectadores.' });
  // El Dock Actividad no cuenta espectadores.
  assert.deepEqual(describe([...live]), { state: 'live', value: '', detail: 'Conectado a Kick.' });
});

test('sin conexión no muestra un número viejo', () => {
  const at = (status: any) => describe([status], 50)!;
  assert.deepEqual([at({ state: 'connecting', message: 'a' }).value, at({ state: 'error', message: 'a' }).value], ['…', '⚠']);
  assert.deepEqual(describe([{ state: 'live', message: 'No está en vivo.', offline: true }], 'offline'),
    { state: 'offline', value: '–', detail: 'No está en vivo.' });
});

test('una plataforma sin conectar no aparece, y con dos conexiones gana la peor', () => {
  assert.equal(describe([]), null);
  assert.equal(describe([{ state: 'live', message: '' }], 5), null);
  assert.deepEqual(describe([{ state: 'live', message: 'Conectado a Kick.' }, { state: 'connecting', message: 'Sin chat.' }], 5),
    { state: 'connecting', value: '…', detail: 'Conectado a Kick. Sin chat.' });
});

test('solo los problemas que piden hacer algo ocupan una línea, sin repetirse', () => {
  assert.equal(notice([{ state: 'live', message: 'Conectado.' }, { state: 'connecting', message: 'Conectando…' }]), '');
  const expired = { state: 'error', message: 'Esta URL ya no sirve.' } as const;
  assert.equal(notice([expired, expired, { state: 'warning', message: 'Falta algo.' }]), 'Esta URL ya no sirve. Falta algo.');
});
