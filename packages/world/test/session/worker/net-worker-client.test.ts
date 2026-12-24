import { isLobbyAction } from '@open-northland/net-client';
import type { RoomSettings } from '@open-northland/net-protocol';
import { expect, it } from 'vitest';
import type { ToNetWorker } from '../../../src/session/worker/net-protocol.js';
import { RelayClientMirror } from '../../../src/session/worker/net-worker-client.js';

const SETTINGS = { name: 'Wieczorem' } as RoomSettings;

it('hands each ranked request to the worker’s client by the name it has there', () => {
  const posted: ToNetWorker<never>[] = [];
  const mirror = new RelayClientMirror('Ania', (message) => posted.push(message));
  const creation = { name: 'Wieczorem', choice: { kind: 'random' }, nations: [1], ticket: 't' } as const;
  const setup = { mapRevision: 2, settings: SETTINGS, seats: [] };
  mirror.createRankedRoom(creation);
  mirror.setNations([1, 4]);
  mirror.setRankedMap({ kind: 'random' });
  mirror.veto(['wyspa']);
  mirror.sendRankedSetup(setup);
  mirror.resign();
  mirror.claimWin();
  mirror.keepWaiting();
  mirror.askRematch('t2');
  mirror.withdrawRematch();
  const asked = posted.flatMap((message) => (message.kind === 'lobby' ? [message] : []));
  expect(asked.map(({ name, args }) => [name, ...args])).toEqual([
    ['createRankedRoom', creation],
    ['setNations', [1, 4]],
    ['setRankedMap', { kind: 'random' }],
    ['veto', ['wyspa']],
    ['sendRankedSetup', setup],
    ['resign'],
    ['claimWin'],
    ['keepWaiting'],
    ['askRematch', 't2'],
    ['withdrawRematch'],
  ]);
  expect(asked.every(({ name }) => isLobbyAction(name))).toBe(true);
});
