import { deletedPlayerNick } from '@open-northland/net-protocol';
import { mapSession } from '@open-northland/world/game/match/session-url';
import { expect, it } from 'vitest';
import { playbackRoomOf } from '../../../../src/view/runtime/save-load/replay-room.js';

it('says of a seat whose player deleted the account that it was one, and names the other', () => {
  const room = playbackRoomOf({
    descriptor: mapSession(new URLSearchParams({ map: 'brody', seed: '1' }), []),
    players: [
      { seat: 0, nick: 'Ania' },
      { seat: 1, nick: deletedPlayerNick(1) },
    ],
    chat: [{ from: 'Ania', text: 'Powodzenia', at: 1, tick: 12 }],
  });
  expect([0, 1, 2].map(room.nickOf)).toEqual(['Ania', 'Usunięty gracz', undefined]);
  expect(room.chat).toMatchObject([{ from: 'Ania', text: 'Powodzenia', tick: 12 }]);
});
