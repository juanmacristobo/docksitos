import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canModerate } from '../public/lib/moderation.js';

test('se modera a quien escribió en Twitch o Kick, menos al dueño del canal', () => {
  const event = { id: '1', platform: 'twitch', kind: 'message', user: 'beto', userId: '9', at: 0 } as const;
  assert.ok(canModerate(event));
  assert.ok(canModerate({ ...event, platform: 'kick', badges: [{ id: 'moderator', label: '' }] }));
  assert.ok(!canModerate({ ...event, platform: 'tiktok' }));
  assert.ok(!canModerate({ ...event, userId: undefined }), 'anónimo');
  assert.ok(!canModerate({ ...event, badges: [{ id: 'broadcaster/1', label: '' }] }));
  assert.ok(!canModerate({ ...event, platform: 'kick', badges: [{ id: 'broadcaster', label: '' }] }));
});
