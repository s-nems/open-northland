import { isLobbyAction } from '@open-northland/net-client';
import type { RoomSettings } from '@open-northland/net-protocol';
import { expect, it } from 'vitest';
import type { ToNetWorker } from '../../../src/session/worker/net-protocol.js';
import { RelayClientMirror } from '../../../src/session/worker/net-worker-client.js';

const SETTINGS = { name: 'Wieczorem' } as RoomSettings;

it('hands each ranked request to the worker’s client by the name it has there', () => {
  const posted: ToNetWorker<never>[] = [];
  const mirror = new RelayClientMirror('Ania', (message) => posted.push(message));
  const creation = { name: 'Wieczorem', ticket: 't' };
  const rules = { choice: { kind: 'veto' }, speed: 2 } as const;
  const setup = { mapRevision: 2, settings: SETTINGS, seats: [] };
  mirror.createRankedRoom(creation);
  mirror.setNations([1, 4]);
  mirror.setRankedRules(rules);
  mirror.veto(['wyspa']);
  mirror.sendRankedSetup(setup);
  mirror.resign();
  mirror.claimWin();
  mirror.keepWaiting();
  const asked = posted.flatMap((message) => (message.kind === 'lobby' ? [message] : []));
  expect(asked.map(({ name, args }) => [name, ...args])).toEqual([
    ['createRankedRoom', creation],
    ['setNations', [1, 4]],
    ['setRankedRules', rules],
    ['veto', ['wyspa']],
    ['sendRankedSetup', setup],
    ['resign'],
    ['claimWin'],
    ['keepWaiting'],
  ]);
  expect(asked.every(({ name }) => isLobbyAction(name))).toBe(true);
});
