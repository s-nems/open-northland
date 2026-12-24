// @vitest-environment jsdom
import { messages } from '@open-northland/i18n';
import type { HallChatLine } from '@open-northland/net-protocol';
import { expect, it } from 'vitest';
import { type HallClient, networkHall } from '../../../../../src/entries/main-menu/network/hall/index.js';

it('signs the lines of a deleted account as the ranking does, and marks a nick of the same words apart', () => {
  const { deleted } = messages().ranking;
  const lines: readonly HallChatLine[] = [
    { from: null, text: 'gg', at: 1 },
    { from: deleted, text: 'hej', at: 2 },
  ];
  const client: HallClient = {
    nick: 'Ania',
    rooms: [],
    remoteRooms: [],
    officialRelay: null,
    online: [],
    recent: [],
    hallChat: lines,
    sayInHall: () => undefined,
  };
  const hall = networkHall({
    client: () => client,
    official: () => ({ relays: [], notHere: false }),
    worldTitle: () => '',
    join: () => undefined,
    ping: async () => null,
  });
  hall.showChat();
  const speakers = [...hall.chat.querySelectorAll('.network-hall__chat-log strong')];
  expect(speakers.map(({ textContent }) => textContent)).toEqual([deleted, deleted]);
  expect(speakers.map(({ className }) => className)).toEqual(['is-deleted', '']);
  hall.dispose();
});
