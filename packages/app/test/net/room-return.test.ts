import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { NetworkConnection } from '../../src/net/connection.js';
import { swapToEntry } from '../support/swap-to-entry.js';

vi.mock('../../src/launch.js', () => ({ swapToEntry }));

const { returnToHall, takeRoomReturn } = await import('../../src/net/room-return.js');

beforeEach(() => vi.stubGlobal('window', { location: { search: '?relay=ws://relay.test&room=r1' } }));
afterEach(() => {
  vi.unstubAllGlobals();
  takeRoomReturn();
});

/** A connection in a room, which the relay answers a leave of with `answers`. */
function inRoom(answers: 'left' | 'nothing' | 'drops') {
  let listener = (): void => undefined;
  const link = {
    connected: true,
    client: {
      room: {} as object | null,
      leaveRoom: vi.fn(() => {
        if (answers === 'left') link.client.room = null;
        if (answers === 'drops') link.connected = false;
        if (answers !== 'nothing') queueMicrotask(() => listener());
      }),
    },
    subscribe: (next: () => void) => {
      listener = next;
      return () => undefined;
    },
    releaseWorld: vi.fn(),
  };
  return link as typeof link & NetworkConnection;
}

it('leads from a ranked game into the hall on the same link, out of the room and its world given up', async () => {
  const link = inRoom('left');
  const teardown = vi.fn(() => expect(link.releaseWorld).not.toHaveBeenCalled());
  await returnToHall(link, teardown);
  expect(teardown).toHaveBeenCalledExactlyOnceWith('keep');
  expect(link.releaseWorld).toHaveBeenCalledOnce();
  const search = new URLSearchParams(swapToEntry.mock.lastCall?.[0]);
  expect(search.get('menu')).toBe('multiplayer');
  expect(search.has('room')).toBe(false);
  expect(takeRoomReturn()).toBe(link);
  expect(takeRoomReturn()).toBeNull();
});

it('takes no link along that is down or whose room will not let the player go', async () => {
  vi.useFakeTimers();
  try {
    for (const answers of ['nothing', 'drops'] as const) {
      const teardown = vi.fn();
      const returned = returnToHall(inRoom(answers), teardown);
      await vi.runAllTimersAsync();
      await returned;
      expect(teardown).toHaveBeenCalledExactlyOnceWith('leave');
      expect(takeRoomReturn()).toBeNull();
    }
  } finally {
    vi.useRealTimers();
  }
});

it('leaves the game its connection when the menu does not load', async () => {
  const kept = inRoom('left');
  const teardown = vi.fn();
  swapToEntry.mockImplementationOnce(() => Promise.reject(new Error('offline')));
  await expect(returnToHall(kept, teardown)).rejects.toThrow('offline');
  expect(teardown).not.toHaveBeenCalled();
  expect(takeRoomReturn()).toBeNull();
});
