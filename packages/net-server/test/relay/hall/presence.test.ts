import {
  MAX_ONLINE_PLAYERS,
  MAX_RECENT_PLAYERS,
  type OfficialPlayer,
  type OfficialPlayers,
  type RemotePlayers,
} from '@open-northland/net-protocol';
import { describe, expect, it } from 'vitest';
import { Hall } from '../../../src/relay/hall/hall.js';
import { COMING_BACK_MS, EMPTY_LOBBY, Presence } from '../../../src/relay/hall/presence.js';

type Remote = RemotePlayers['online'][number];

const NOBODY: OfficialPlayers = { online: [], recent: [] };
const ann = { nick: 'Ann', account: 'ann', room: null };
const on = (relay: string, player: OfficialPlayer): Remote => ({ ...player, relay });

describe('the players of all relays in one list', () => {
  const shown = (here: Partial<OfficialPlayers>, elsewhere: Partial<OfficialPlayers> = {}) => {
    const { online, recent } = new Presence(true).message(
      { ...NOBODY, ...here },
      { ...EMPTY_LOBBY, ...(elsewhere as Partial<typeof EMPTY_LOBBY>) },
      0,
    );
    return { online, recent };
  };

  it('has an account once: as this relay knows it, else in a room before the hall', () => {
    const others = [on('na', ann), on('ap', { ...ann, room: 'r1' })];
    expect(shown({ online: [ann] }, { online: others }).online).toEqual([{ nick: 'Ann', room: null }]);
    expect(shown({ online: [ann, { ...ann, room: 'r2' }] }, { online: others }).online).toEqual([
      { nick: 'Ann', room: 'r2' },
    ]);
    expect(shown({}, { online: others }).online).toEqual([{ nick: 'Ann', relay: 'ap', room: 'r1' }]);
  });

  it('takes a mere nick on two relays for two people', () => {
    const bea = { nick: 'Bea', room: null };
    expect(shown({ online: [bea] }, { online: [on('na', bea)] }).online).toHaveLength(2);
  });

  it('has nobody among those seen lately who is there, whatever each relay knows', () => {
    const recent = [
      { nick: 'Anna', at: 5, account: 'ann' },
      { nick: 'Bea', at: 4 },
      { nick: 'Cid', at: 1, account: 'cid' },
    ];
    const elsewhere = { online: [on('na', ann), on('na', { nick: 'Bea', room: null })], recent };
    expect(shown({ recent: [{ nick: 'Cid', at: 3, account: 'cid' }] }, elsewhere).recent).toEqual([
      { nick: 'Cid', at: 3 },
    ]);
  });

  it('keeps to its size, the players of this relay first and the last seen of all', () => {
    const crowd = (prefix: string): readonly OfficialPlayer[] =>
      Array.from({ length: MAX_ONLINE_PLAYERS }, (_, i) => ({ nick: `${prefix}${i}`, room: null }));
    const seen = (prefix: string, at: number) =>
      Array.from({ length: MAX_RECENT_PLAYERS }, (_, i) => ({ nick: `${prefix}${i}`, at }));
    const [here, away] = [crowd('h').slice(1), crowd('a').map((player) => on('na', player))];
    const { online, recent } = shown(
      { online: here, recent: seen('earlier', 1) },
      { online: away, recent: seen('later', 2).slice(1) },
    );
    expect(online).toHaveLength(MAX_ONLINE_PLAYERS);
    expect(online.at(-1)).toMatchObject({ nick: 'a0', relay: 'na' });
    expect(recent).toHaveLength(MAX_RECENT_PLAYERS);
    expect(recent.at(-1)).toEqual({ nick: 'earlier0', at: 1 });
  });

  it('shows who is gone a while longer as there, unless they come up elsewhere or the relay stands alone', () => {
    const recent = [{ nick: 'Ann', at: 1, account: 'ann' }];
    const inRoom = { ...ann, flag: 'PL', room: 'r1', roomName: 'Evening' };
    const after = (presence: Presence, ms: number, online: readonly Remote[] = []) =>
      presence.message({ online: [], recent }, { online, recent: [] }, ms);
    const official = new Presence(true);
    official.message({ online: [inRoom], recent: [] }, EMPTY_LOBBY, 0);
    expect(after(official, COMING_BACK_MS - 1)).toMatchObject({
      online: [{ nick: 'Ann', flag: 'PL', room: null }],
      recent: [],
    });
    expect(after(official, COMING_BACK_MS)).toMatchObject({ online: [], recent: [{ nick: 'Ann' }] });
    official.message({ online: [inRoom], recent: [] }, EMPTY_LOBBY, 0);
    expect(after(official, 1000, [on('na', ann)]).online).toEqual([{ nick: 'Ann', relay: 'na', room: null }]);
    const alone = new Presence(false);
    alone.message({ online: [inRoom], recent: [] }, EMPTY_LOBBY, 0);
    expect(after(alone, 1)).toMatchObject({ online: [], recent: [{ nick: 'Ann' }] });
  });
});

it('tells the other relays of an account once, however many connections it has', () => {
  const hall = new Hall(null, () => undefined);
  hall.prove('by-ann', 'ann', 'Ann');
  hall.saw({ by: 'by-ann', nick: null }, 1000);
  hall.saw({ by: 'by-bea', nick: 'Bea' }, 2000);
  const inRoom = { ...ann, room: 'r1' };
  expect(hall.players([ann, inRoom], 3000)).toEqual({
    online: [inRoom],
    recent: [{ nick: 'Bea', at: 2000 }],
  });
  expect(hall.players([], 3000).recent).toEqual([
    { nick: 'Bea', at: 2000 },
    { nick: 'Ann', at: 1000, account: 'ann' },
  ]);
});
