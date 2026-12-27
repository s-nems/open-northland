// @vitest-environment jsdom
import { messages } from '@open-northland/i18n';
import type { HallChatLine, OnlinePlayer, RemoteRoom, RoomSummary } from '@open-northland/net-protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { networkHall } from '../../../../../src/entries/main-menu/network/hall/index.js';
import type { HallClient, HallDeps } from '../../../../../src/entries/main-menu/network/hall/types.js';
import { roomSummary } from '../rooms.js';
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
  const create = vi.fn<HallDeps['create']>();
  const openProfile = vi.fn<HallDeps['openProfile']>();
  const hall = networkHall({
    client: () => client,
    linked: () => true,
    self: () => ({ nick, account: own ? null : 'Ania' }),
    official: () => ({ here: own ? null : EU, notHere: own }),
    worldTitle: () => 'Forest',
    mapItem: () => null,
    play: { status: () => (own ? 'notHere' : 'open'), config: null, own: null, placeOf: () => null },
    join,
    asksPassword: vi.fn(),
    takeBack: vi.fn(),
    create,
    openProfile,
    retry: vi.fn(),
    pings: regions.pings,
  });
  document.body.append(hall.element);
  hall.setState('on');
  hall.enable(true);
  hall.showRooms();
  hall.showChat();
  return { hall, client, join, create, openProfile, measure: regions.measure };
}
const hallOf = (lines: readonly HallChatLine[]) => hallWith({ hallChat: lines }).hall;

const RANKED = { choice: { kind: 'veto' }, speed: 3, rating: 1500, account: 'a' } as const;
const overThere = (one: RoomSummary): RemoteRoom => ({ relay: NA.id, url: NA.url, room: one });

it('signs the lines of a deleted account as the ranking does, and marks a nick of the same words apart', () => {
  const { deleted } = messages().ranking;
  const hall = hallOf([
    { from: null, text: 'gg', at: 1 },
    { from: deleted, text: 'hej', at: 2 },
  ]);
  const speakers = [...hall.element.querySelectorAll('.network-chat__log strong')];
  expect(speakers.map(({ textContent }) => textContent)).toEqual([deleted, deleted]);
  expect(speakers.map(({ className }) => className)).toEqual(['is-deleted', '']);
  hall.dispose();
});

it('marks the lines that name the player, not those that name another of the same account', () => {
  const texts = ['ania, gramy?', 'Ania#2, gramy?', 'Aniami', 'to Ania #1'];
  const hall = hallOf(texts.map((text, at) => ({ from: 'Bartek', text, at })));
  const marked = [...hall.element.querySelectorAll('.is-mention')].map(
    ({ textContent }) => textContent ?? '',
  );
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
  const own = [...hall.element.querySelectorAll('.is-own')].map(({ textContent }) => textContent ?? '');
  expect(own).toHaveLength(2);
  expect(own[1]).toContain('from there');
  expect(hall.element.textContent).not.toContain(regions.na);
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
  expect(hall.element.querySelectorAll('.is-own')).toHaveLength(2);
  expect(hall.element.querySelectorAll('.is-mention')).toHaveLength(1);
  expect(hall.element.querySelector('.network-people .is-self')?.textContent).toBe('Ania');
  hall.dispose();
});

describe('the games of every region', () => {
  const { network } = messages();
  const cardOf = (name: string): HTMLElement => {
    const found = [...document.querySelectorAll<HTMLElement>('.network-card')].find(
      (card) => card.querySelector('.network-card__title bdi')?.textContent === name,
    );
    if (found === undefined) throw new Error(`no card of ${name}`);
    return found;
  };
  const markOf = (name: string) => {
    const mark = cardOf(name).querySelector<HTMLElement>('.network-region');
    return mark === null ? null : { quality: mark.dataset.quality, text: mark.textContent };
  };

  it('say their region and its ping alike, ordinary and ranked', () => {
    const { hall, measure } = hallWith(
      {
        rooms: [roomSummary('plain'), roomSummary('r1', { ranked: RANKED, seats: 2, members: ['Duelist'] })],
        remoteRooms: [
          overThere(roomSummary('far')),
          overThere(roomSummary('r2', { ranked: RANKED, seats: 2, members: ['Far duelist'] })),
        ],
      },
      { pings: { eu: 23 } },
    );
    hall.showRooms();
    const near = { quality: 'good', text: `${network.regions.eu}23 ms` };
    expect(markOf('plain')).toEqual(near);
    expect(markOf('Duelist')).toEqual(near);
    expect(markOf('far')).toEqual({
      quality: 'unknown',
      text: `${network.regions.na}${network.pingMeasuring}`,
    });
    measure({ eu: 23, na: 304 });
    const far = { quality: 'fair', text: `${network.regions.na}304 ms` };
    expect(markOf('far')).toEqual(far);
    expect(markOf('Far duelist')).toEqual(far);
    measure({ eu: 23, na: null });
    expect(markOf('far')).toEqual({
      quality: 'silent',
      text: `${network.regions.na}${network.pingUnavailable}`,
    });
    hall.dispose();
  });

  it('list the players of every region once, each with what they do, and lead to their profiles', () => {
    const { hall, client, openProfile } = hallWith({
      rooms: [roomSummary('Here')],
      remoteRooms: [overThere(roomSummary('There')), overThere(roomSummary('Game', { state: 'running' }))],
      online: [
        { nick: 'Ania', room: null },
        { nick: 'Quinn', relay: 'na', room: 'There' },
        { nick: 'Emil', relay: 'na', room: 'Game' },
      ],
    });
    hall.showPresence();
    const people = [...hall.element.querySelectorAll<HTMLElement>('.network-people li')];
    expect(people.map(({ textContent }) => textContent)).toEqual([
      'Ania',
      `Emil${network.playing}`,
      `Quinn${network.inRoom}`,
    ]);
    const quinn = people[2]?.querySelector('button');
    quinn?.focus();
    // Another player's news leaves the line, and the keyboard on it, alone.
    client.online = client.online.filter(({ nick }) => nick !== 'Emil');
    hall.showPresence();
    expect(document.querySelectorAll('.network-people li')).toHaveLength(2);
    expect(document.activeElement).toBe(quinn);
    quinn?.click();
    expect(openProfile).toHaveBeenCalledExactlyOnceWith({ name: 'Quinn' });
    hall.dispose();
  });

  it('counts the players against the seats of the room, and only lets them watch a full one', () => {
    const full = { seats: 2, members: ['Bjorn', 'Cola'] };
    const { hall } = hallWith({
      rooms: [
        roomSummary('free', { seats: 3, members: ['Emil'] }),
        roomSummary('full', full),
        roomSummary('r1', { ...full, ranked: RANKED, members: ['Dag', 'Egil'] }),
      ],
    });
    const says = (name: string) => {
      const card = cardOf(name);
      const press = card.querySelector('button');
      return [card.querySelector('.network-heads')?.textContent, press?.textContent, press?.disabled];
    };
    expect(says('free')).toEqual(['1/3', network.join, false]);
    expect(says('full')).toEqual(['2/2', network.watch, false]);
    expect(says('Dag - Egil')).toEqual(['2/2', messages().networkRanked.full, true]);
    hall.dispose();
  });

  it('take the player who asks for a ranked game to whoever waits, else to a room of their own', () => {
    const { hall, client, join, create } = hallWith({});
    const play = [...hall.element.querySelectorAll('button')].find(
      ({ textContent }) => textContent === messages().networkRanked.own.play,
    );
    play?.click();
    expect(create).toHaveBeenCalledExactlyOnceWith(true);
    const waits = roomSummary('r1', { seats: 2, ranked: RANKED });
    client.rooms = [waits];
    hall.showRooms();
    play?.click();
    expect(create).toHaveBeenCalledOnce();
    expect(join).toHaveBeenCalledExactlyOnceWith({ room: waits, on: null }, { watch: false });
    hall.dispose();
  });

  it("tell of no region on a server of one's own, nor of rooms it says are elsewhere", () => {
    const { hall } = hallWith(
      {
        rooms: [roomSummary('mine')],
        remoteRooms: [overThere(roomSummary('elsewhere'))],
        online: [{ nick: 'Ania', room: null }],
      },
      { own: true, pings: { eu: 23, na: 126, ap: 269 } },
    );
    hall.showRooms();
    expect(markOf('mine')).toBeNull();
    const text = document.body.textContent ?? '';
    expect(text).not.toContain('elsewhere');
    for (const region of Object.values(network.regions)) expect(text).not.toContain(region);
    hall.dispose();
  });

  it('stand still while a ping goes to and fro over a bound or is lost, and move when a region got far', () => {
    const { hall, measure } = hallWith(
      { rooms: [roomSummary('b')], remoteRooms: [overThere(roomSummary('a'))] },
      { pings: { eu: 40, na: 199 } },
    );
    hall.showRooms();
    const order = () =>
      [...hall.element.querySelectorAll('.network-card__title')].map(({ textContent }) => textContent);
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
    const { hall, client, join, measure } = hallWith({ rooms: [roomSummary('mine')] }, { pings: { eu: 23 } });
    hall.showRooms();
    const press = cardOf('mine').querySelector('button');
    press?.focus();
    client.rooms = [roomSummary('another'), roomSummary('mine')];
    client.remoteRooms = [overThere(roomSummary('far'))];
    hall.showRooms();
    measure({ eu: 25, na: 126 });
    expect(cardOf('mine').querySelector('button')).toBe(press);
    expect(document.activeElement).toBe(press);
    // Its place in the list changes with the pings.
    measure({ eu: 304, na: 20 });
    measure({ eu: 25, na: 304 });
    expect(document.activeElement).toBe(press);
    // Its own room changed, so the row is a new one, and the keyboard goes on from it.
    client.rooms = [roomSummary('mine', { members: ['Bjorn', 'Cola'] })];
    hall.showRooms();
    const next = cardOf('mine').querySelector('button');
    expect(next).not.toBe(press);
    expect(document.activeElement).toBe(next);
    next?.click();
    expect(join).toHaveBeenCalledExactlyOnceWith({ room: client.rooms[0], on: null }, { watch: false });
    hall.dispose();
  });
});
