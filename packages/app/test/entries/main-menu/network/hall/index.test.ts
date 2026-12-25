// @vitest-environment jsdom
import { messages } from '@open-northland/i18n';
import type { HallChatLine, OnlinePlayer, RemoteRoom, RoomSummary } from '@open-northland/net-protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { networkHall } from '../../../../../src/entries/main-menu/network/hall/index.js';
import type { HallClient, HallDeps } from '../../../../../src/entries/main-menu/network/hall/types.js';
import { EU, NA, regionsAt } from '../server/support.js';

afterEach(() => {
  document.body.replaceChildren();
});

interface Lobby {
  rooms?: readonly RoomSummary[];
  remoteRooms?: readonly RemoteRoom[];
  online?: readonly OnlinePlayer[];
  hallChat?: readonly HallChatLine[];
}

/** The hall of Ania's screen on the European relay, or on a server of her own. */
function hallWith(
  lobby: Lobby,
  { own = false, nick = 'Ania', pings = {} as Parameters<typeof regionsAt>[0] } = {},
) {
  const client: HallClient & Required<Lobby> = {
    rooms: [],
    remoteRooms: [],
    officialRelay: own ? null : 'eu',
    online: [],
    recent: [],
    hallChat: [],
    sayInHall: () => undefined,
    ...lobby,
  };
  const regions = regionsAt(pings);
  const join = vi.fn<HallDeps['join']>();
  const hall = networkHall({
    client: () => client,
    linked: () => true,
    self: () => ({ nick, account: own ? null : 'Ania' }),
    official: () => ({ here: own ? null : EU, notHere: own }),
    worldTitle: () => 'Forest',
    join,
    pings: regions.pings,
  });
  document.body.append(hall.rooms, hall.players, hall.chat);
  hall.enable(true);
  hall.showChat();
  return { hall, client, join, measure: regions.measure };
}
const hallOf = (lines: readonly HallChatLine[]) => hallWith({ hallChat: lines }).hall;

function room(id: string, more: Partial<RoomSummary> = {}): RoomSummary {
  return {
    id,
    name: id,
    state: 'lobby',
    members: ['Bjorn'],
    seats: 4,
    world: { kind: 'map', mapId: 'forest' },
    locked: false,
    playedMs: null,
    ...more,
  };
}
const RANKED = { choice: { kind: 'veto' }, mapId: null, speed: 3, rating: 1500, account: 'a' } as const;
const overThere = (one: RoomSummary): RemoteRoom => ({ relay: NA.id, url: NA.url, room: one });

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

it("takes a line for the player's own whatever region it was said on, and says no region beside any", () => {
  const { regions } = messages().network;
  const hall = hallOf([
    { from: 'Ania', text: 'from here', at: 1 },
    { from: 'Ania', text: 'from there', at: 2, relay: 'na' },
    { from: 'Quinn', text: 'hi', at: 3, relay: 'na' },
  ]);
  const own = [...hall.chat.querySelectorAll('.is-own')].map(({ textContent }) => textContent ?? '');
  expect(own).toHaveLength(2);
  expect(own[1]).toContain('from there');
  expect(hall.chat.textContent).not.toContain(regions.na);
  hall.dispose();
});

it("knows the player's own lines and name under the number a second connection got", () => {
  const { hall } = hallWith(
    {
      hallChat: [
        { from: 'Ania', text: 'before', at: 1 },
        { from: 'Ania#2', text: 'after', at: 2 },
        { from: 'Quinn', text: 'ania?', at: 3 },
      ],
      online: [{ nick: 'Ania', relay: 'na', room: null }],
    },
    { nick: 'Ania#2' },
  );
  hall.showPresence();
  expect(hall.chat.querySelectorAll('.is-own')).toHaveLength(2);
  expect(hall.chat.querySelectorAll('.is-mention')).toHaveLength(1);
  expect(hall.players.querySelector('.is-self')?.textContent).toContain(messages().network.you);
  hall.dispose();
});

describe('the games of every region', () => {
  const { network } = messages();
  const rowOf = (name: string): HTMLElement => {
    const found = [...document.querySelectorAll<HTMLElement>('.network-hall__room')].find(
      (row) => row.querySelector('.network-hall__room-name')?.textContent?.includes(name) === true,
    );
    if (found === undefined) throw new Error(`no row of ${name}`);
    return found;
  };
  const markOf = (name: string) => {
    const mark = rowOf(name).querySelector<HTMLElement>('.network-region');
    return mark === null ? null : { quality: mark.dataset.quality, text: mark.textContent };
  };

  it('say their region and its ping alike, ordinary and ranked, open and running', () => {
    const { hall, measure } = hallWith(
      {
        rooms: [room('plain'), room('duel', { ranked: RANKED, seats: 2 })],
        remoteRooms: [
          overThere(room('far', { state: 'running', playedMs: 5000 })),
          overThere(room('far-duel', { ranked: RANKED, seats: 2 })),
        ],
      },
      { pings: { eu: 23 } },
    );
    hall.showRooms();
    const near = { quality: 'good', text: `${network.regions.eu}23 ms` };
    expect(markOf('plain')).toEqual(near);
    expect(markOf('duel')).toEqual(near);
    expect(markOf('far')).toEqual({
      quality: 'unknown',
      text: `${network.regions.na}${network.pingMeasuring}`,
    });
    measure({ eu: 23, na: 304 });
    const far = { quality: 'fair', text: `${network.regions.na}304 ms` };
    expect(markOf('far')).toEqual(far);
    expect(markOf('far-duel')).toEqual(far);
    measure({ eu: 23, na: null });
    expect(markOf('far')).toEqual({
      quality: 'silent',
      text: `${network.regions.na}${network.pingUnavailable}`,
    });
    hall.dispose();
  });

  it('list the players of every region once, each with the region and the room they are in', () => {
    const { hall } = hallWith({
      rooms: [room('Here')],
      remoteRooms: [overThere(room('There'))],
      online: [
        { nick: 'Ania', room: null },
        { nick: 'Quinn', relay: 'na', room: 'There' },
      ],
    });
    hall.showRooms();
    const [ania, quinn] = [...hall.players.querySelectorAll('.is-online')].map((row) => row.textContent);
    expect(ania).toContain(network.regions.eu);
    expect(quinn).toContain(network.regions.na);
    expect(quinn).toContain(network.inRoom.replace('{room}', 'There'));
    hall.dispose();
  });

  it("tell of no region on a server of one's own, nor of rooms it says are elsewhere", () => {
    const { hall } = hallWith(
      {
        rooms: [room('mine')],
        remoteRooms: [overThere(room('elsewhere'))],
        online: [{ nick: 'Ania', room: null }],
      },
      { own: true, pings: { eu: 23, na: 126, ap: 269 } },
    );
    hall.showRooms();
    expect(markOf('mine')).toBeNull();
    const text = document.body.textContent ?? '';
    expect(text).not.toContain('elsewhere');
    for (const region of Object.values(network.regions)) expect(text).not.toContain(region);
    expect(text).toContain(network.hallChatHint);
    hall.dispose();
  });

  it('stand still while a ping goes to and fro over a bound or is lost, and move when a region got far', () => {
    const { hall, measure } = hallWith(
      { rooms: [room('b')], remoteRooms: [overThere(room('a'))] },
      { pings: { eu: 40, na: 199 } },
    );
    hall.showRooms();
    const order = () =>
      [...hall.rooms.querySelectorAll('.network-hall__room-name')].map(({ textContent }) => textContent);
    for (const na of [199, 203, 190, 230, null, 199]) {
      measure({ eu: 40, na });
      expect(order()).toEqual(['a', 'b']);
    }
    measure({ eu: 40, na: 290 });
    expect(order()).toEqual(['b', 'a']);
    measure({ eu: 40, na: 195 });
    expect(order()).toEqual(['b', 'a']);
    measure({ eu: 40, na: 60 });
    expect(order()).toEqual(['a', 'b']);
    hall.dispose();
  });

  it('keep the button under the pointer while other rooms and the pings change', () => {
    const { hall, client, join, measure } = hallWith({ rooms: [room('mine')] }, { pings: { eu: 23 } });
    hall.showRooms();
    const press = rowOf('mine').querySelector('button');
    press?.focus();
    client.rooms = [room('another'), room('mine')];
    client.remoteRooms = [overThere(room('far'))];
    hall.showRooms();
    measure({ eu: 25, na: 126 });
    expect(rowOf('mine').querySelector('button')).toBe(press);
    expect(document.activeElement).toBe(press);
    // Its place in the list changes with the pings.
    measure({ eu: 304, na: 20 });
    measure({ eu: 25, na: 304 });
    expect(document.activeElement).toBe(press);
    // Its own room changed, so the row is a new one, and the keyboard goes on from it.
    client.rooms = [room('mine', { members: ['Bjorn', 'Cola'] })];
    hall.showRooms();
    const next = rowOf('mine').querySelector('button');
    expect(next).not.toBe(press);
    expect(document.activeElement).toBe(next);
    next?.click();
    expect(join).toHaveBeenCalledExactlyOnceWith({ room: client.rooms[0], on: null }, undefined);
    hall.dispose();
  });
});
