// @vitest-environment jsdom
import { messages } from '@open-northland/i18n';
import type { HallChatLine } from '@open-northland/net-protocol';
import { expect, it } from 'vitest';
import { type HallClient, networkHall } from '../../../../../src/entries/main-menu/network/hall/index.js';

/** The hall of Ania's screen with `lines` as its chat. */
function hallOf(lines: readonly HallChatLine[]) {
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
  return hall;
}

it('signs the lines of a deleted account as the ranking does, and marks a nick of the same words apart', () => {
  const { deleted } = messages().ranking;
  const hall = hallOf([
    { from: null, text: 'gg', at: 1 },
    { from: deleted, text: 'hej', at: 2 },
  ]);
  const speakers = [...hall.chat.querySelectorAll('.network-hall__chat-log strong')];
  expect(speakers.map(({ textContent }) => textContent)).toEqual([deleted, deleted]);
  expect(speakers.map(({ className }) => className)).toEqual(['is-deleted', '']);
  hall.dispose();
});

it('marks the lines that name the player, not those that name another of the same account', () => {
  const texts = ['ania, gramy?', 'Ania#2, gramy?', 'Aniami', 'to Ania #1'];
  const hall = hallOf(texts.map((text, at) => ({ from: 'Bartek', text, at })));
  const marked = [...hall.chat.querySelectorAll('.is-mention')].map(({ textContent }) => textContent ?? '');
  expect(marked).toHaveLength(2);
  expect(marked[0]).toContain(texts[0]);
  expect(marked[1]).toContain(texts[3]);
  hall.dispose();
});
