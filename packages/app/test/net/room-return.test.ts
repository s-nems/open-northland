import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { NetworkConnection } from '../../src/net/connection.js';
import { swapToEntry } from '../support/swap-to-entry.js';

vi.mock('../../src/launch.js', () => ({ swapToEntry }));

const { returnToRoom, takeRoomReturn } = await import('../../src/net/room-return.js');

beforeEach(() => vi.stubGlobal('window', { location: { search: '?relay=ws://relay.test&room=r1' } }));
afterEach(() => {
  vi.unstubAllGlobals();
  takeRoomReturn();
});
const connection = () => ({ releaseWorld: vi.fn() }) as unknown as NetworkConnection;

it('hands the connection to the multiplayer screen once, the game down and its world given up', async () => {
  const left = connection();
  const teardown = vi.fn(() => expect(left.releaseWorld).not.toHaveBeenCalled());
  await returnToRoom(left, teardown);
  const search = new URLSearchParams(swapToEntry.mock.lastCall?.[0]);
  expect(search.get('menu')).toBe('multiplayer');
  expect(search.has('room')).toBe(false);
  expect(teardown).toHaveBeenCalledOnce();
  expect(left.releaseWorld).toHaveBeenCalledOnce();
  expect(takeRoomReturn()).toBe(left);
  expect(takeRoomReturn()).toBeNull();
});

it('leaves the game its connection when the menu does not load', async () => {
  const kept = connection();
  const teardown = vi.fn();
  swapToEntry.mockImplementationOnce(() => Promise.reject(new Error('offline')));
  await expect(returnToRoom(kept, teardown)).rejects.toThrow('offline');
  expect(teardown).not.toHaveBeenCalled();
  expect(takeRoomReturn()).toBeNull();
});
