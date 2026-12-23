import type { RelayReason } from '@open-northland/net-protocol';
import { describe, expect, it } from 'vitest';
import { roomExitObserver } from '../../../src/entries/relay/room-exit.js';

describe('room termination', () => {
  it('ends the view with the relay reason even though the socket stays connected', () => {
    const exits: Array<RelayReason | null> = [];
    const observe = roomExitObserver((reason) => exits.push(reason));
    expect(observe({ kind: 'error', reason: { code: 'historyAge' } })).toBe(false);
    expect(exits).toEqual([]);
    expect(observe({ kind: 'left' })).toBe(true);
    expect(exits).toEqual([{ code: 'historyAge' }]);
  });
});
