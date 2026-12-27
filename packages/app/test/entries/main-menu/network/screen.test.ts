// @vitest-environment jsdom

import { RankedApi } from '@open-northland/client-shell/api/ranked';
import * as storeBrowser from '@open-northland/client-shell/runtime/save-load/store-browser';
import * as mapSources from '@open-northland/content/map-source/index';
import { verifiedMapListing, verifyMapDocuments } from '@open-northland/content/transfer/index';
import { formatMessage, messages } from '@open-northland/i18n';
import { encodeTerrain } from '@open-northland/map-format';
import type { RoomSummary, RoomView, ServerMessage } from '@open-northland/net-protocol';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  briefingDocument,
  metaDocument,
  scriptDocument,
  textsDocument,
} from '../../../../../content/test/support/catalog-maps.js';
import { decodedTerrain } from '../../../../../content/test/support/world-maps.js';
import { entryTicketFor } from '../../../../src/entries/main-menu/network/entry/ticket.js';
import { type RankedPlay, rankedPlay } from '../../../../src/entries/main-menu/network/ranked/play.js';
import { NEWS_EVERY_MS } from '../../../../src/entries/main-menu/network/ranked/room/news.js';
import type { NetworkScreenServices } from '../../../../src/entries/main-menu/network/services.js';
import * as roomReturn from '../../../../src/net/room-return.js';
import * as worldNames from '../../../../src/view/runtime/save-load/world-names.js';
import { OGAR, ok, playerOver, refuse } from '../account/support.js';
import { SEASON } from '../ranking/server.js';
import { duel, NICK, rankedPlayer, rankedSummary, room, roomSummary } from './rooms.js';
import {
  assetsWith,
  button,
  connectedScreen,
  connecting,
  cue,
  EU,
  enterByNick,
  type FakeConnection,
  fakeConnection,
  freshPage,
  lobby,
  NA,
  NO_RANKED,
  nickField,
  offering,
  openScreen,
  POOL,
  RELAYS,
  reached,
  roomIn,
  settle,
  signedIn,
} from './screen-support.js';

const { network } = messages();
freshPage();
beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );
});

it('shows the games, players and chat the relay pushes to the hall, and says a line to it', async () => {
  const fake = fakeConnection();
  const screen = await connectedScreen(fake, vi.fn());
  fake.relay({
    kind: 'rooms',
    rooms: [
      roomSummary('r1', { name: 'Open' }),
      roomSummary('r2', { name: 'Battle', state: 'running', members: ['Emil'], playedMs: 3_661_000 }),
    ],
  });
  fake.relay({
    kind: 'presence',
    online: [
      { nick: NICK, room: null },
      { nick: 'Emil', room: 'r2' },
    ],
    recent: [{ nick: 'Space', at: Date.now() - 3 * 60 * 60 * 1000 }],
  });
  fake.relay({ kind: 'hallChat', from: 'Emil', text: 'gg', at: Date.now() });
  const text = screen.element.textContent ?? '';
  for (const shown of ['Open', 'Bjorn', 'Battle', '1:01:01', 'Space', 'gg']) expect(text).toContain(shown);
  expect(screen.element.querySelector('.network-people .is-playing')?.textContent).toContain('Emil');
  const input = screen.element.querySelector<HTMLInputElement>('.network-hall .network-chat__form input');
  if (input === null) throw new Error('no chat field');
  input.value = ' hej ';
  input.form?.requestSubmit();
  expect(fake.client.sayInHall).toHaveBeenCalledExactlyOnceWith('hej');
  screen.dispose();
});

it('picks the game over the room, and Esc leads back to it without leaving', async () => {
  vi.spyOn(mapSources, 'listedMapSources').mockResolvedValue([]);
  vi.spyOn(storeBrowser, 'browserSaveStore').mockReturnValue({
    list: async () => [],
    read: async () => null,
    write: async () => undefined,
    remove: async () => undefined,
  });
  vi.spyOn(worldNames, 'worldNameIndex').mockResolvedValue(() => null);
  const fake = fakeConnection();
  const screen = await connectedScreen(fake, vi.fn());
  const copy = messages();
  const labelled = (label: string) =>
    [...screen.element.querySelectorAll('button')].find((button) => button.textContent === label);
  const hidden = () => screen.element.querySelector('.network-room')?.closest('[hidden]') != null;
  fake.relay({ kind: 'room', room: room('lobby') });
  const change = labelled(copy.networkRoom.changeMap);
  change?.click();
  expect(hidden()).toBe(true);
  const search = () => screen.element.querySelector<HTMLInputElement>('.main-menu__map-body input');
  const typed = search();
  if (typed === null) throw new Error('no search over the maps');
  typed.value = 'isle';
  typed.dispatchEvent(new Event('input'));
  labelled(copy.network.fromSave)?.click();
  expect(screen.element.querySelector('.main-menu__map-body')).toBeNull();
  expect(screen.element.querySelector('.on-saves')).not.toBeNull();
  // The focus left on the page, where the screen's own Esc listener never hears the key.
  (document.activeElement as HTMLElement | null)?.blur();
  expect(screen.escape?.()).toBe(true);
  expect(hidden()).toBe(false);
  expect(document.activeElement).toBe(change);
  expect(screen.element.querySelector('.on-saves')).toBeNull();
  // The game starts under the open list: the room comes back to show it.
  change?.click();
  expect(search()?.value).toBe('isle');
  fake.relay({ kind: 'room', room: room('running') });
  expect(hidden()).toBe(false);
  expect(fake.client.leaveRoom).not.toHaveBeenCalled();
  screen.dispose();
});

it('shows a guest without the map the card of the copy the room delivered', async () => {
  const handle = verifyMapDocuments('forest', encodeTerrain(decodedTerrain(8, 8)), scriptDocument('forest'), {
    meta: metaDocument('forest', { title: { pol: 'Puszcza' }, listing: { types: ['multiplayer'] } }),
    texts: textsDocument('forest'),
    briefing: briefingDocument('forest'),
  });
  const listing = verifiedMapListing(handle, { tribes: [] });
  const fake = fakeConnection();
  const screen = await connectedScreen(fake, vi.fn(), {
    assets: assetsWith({
      verifiedMap: () => handle,
      mapListing: () => listing?.item ?? null,
    }),
  });
  fake.relay({ kind: 'room', room: { ...room('lobby'), creator: 'Bjorn' } });
  const side = () => screen.element.querySelector('.network-room__side')?.textContent;
  expect(side()).toContain('Puszcza');
  // A card of another map than the room plays is no card of this room.
  fake.relay({
    kind: 'room',
    room: {
      ...room('lobby'),
      creator: 'Bjorn',
      mapRevision: 1,
      settings: { ...room('lobby').settings, world: { kind: 'map', mapId: 'coast' } },
    },
  });
  expect(side()).not.toContain('Puszcza');
  screen.dispose();
});

it('says a refusal of the map change itself, and nothing of requests the change overtook', async () => {
  const fake = fakeConnection();
  const screen = await connectedScreen(fake, vi.fn());
  const { reasons } = messages().networkRelay;
  const refuse = (of: 'setReady' | 'blob' | 'requestInitialSave' | 'changeMap', code: keyof typeof reasons) =>
    fake.relay({ kind: 'rejected', of, reason: { code } } as ServerMessage);
  fake.relay({ kind: 'room', room: { ...room('lobby'), mapRevision: 1 } });
  refuse('setReady', 'seatRequired');
  refuse('blob', 'initialSaveFingerprintMismatch');
  refuse('requestInitialSave', 'notFromSave');
  // Asked for before the creator's upload, which then reaches everyone.
  refuse('requestInitialSave', 'initialSaveMissing');
  for (const code of [
    'seatRequired',
    'initialSaveFingerprintMismatch',
    'notFromSave',
    'initialSaveMissing',
  ] as const)
    expect(screen.element.textContent).not.toContain(reasons[code]);
  refuse('changeMap', 'gameStarted');
  expect(screen.element.textContent).toContain(
    messages().network.mapNotChanged.replace('{reason}', reasons.gameStarted),
  );
  screen.dispose();
});

it('keeps a started room up when the game it hands over to never loads, instead of leaving it', async () => {
  const fake = fakeConnection();
  // The handover is staged; the menu's load of the game's module then fails.
  const startGame: NetworkScreenServices['startGame'] = async (
    _connection,
    _assets,
    launch,
    _current,
    abandoned,
  ) => {
    launch('?relay');
    abandoned(new Error('the game module failed to load'));
  };
  const screen = await connectedScreen(fake, startGame);
  fake.relay({ kind: 'room', room: room('lobby') });
  fake.relay({ kind: 'room', room: room('running') });
  fake.relay({ kind: 'start' } as ServerMessage);
  await vi.waitFor(() => expect(screen.element.textContent).toContain('the game module failed to load'));
  expect(fake.client.leaveRoom).not.toHaveBeenCalled();
  const labels = [...screen.element.querySelectorAll('button')].map((button) => button.textContent);
  expect(labels).toContain(messages().networkRoom.rejoin);
  // Leaving the screen now keeps the seat, which the room hands over if the player never returns.
  screen.dispose();
  expect(fake.dispose).toHaveBeenCalledExactlyOnceWith(false);
});

it('says that a started room went on without the player, once the link is back', async () => {
  const fake = fakeConnection();
  const screen = await connectedScreen(fake, vi.fn());
  fake.relay({ kind: 'room', room: room('running') });
  fake.link({ state: 'reconnecting' });
  fake.relay({ kind: 'welcome', nick: NICK } as ServerMessage);
  const { roomGoneWhileAway } = messages().net;
  fake.failure('room', new Error(roomGoneWhileAway));
  fake.relay({ kind: 'left' });
  expect(screen.element.querySelector('.network-room')).toBeNull();
  expect(screen.element.textContent).toContain(roomGoneWhileAway);
  expect(screen.element.textContent).not.toContain(messages().network.left);
  screen.dispose();
});

it('says that a broken link took the place in an open room, and rings', async () => {
  const fake = fakeConnection();
  const screen = await connectedScreen(fake, vi.fn());
  const { left, placeLost } = messages().network;
  fake.relay({ kind: 'room', room: room('lobby') });
  cue.mockClear();
  fake.link({ state: 'reconnecting' });
  fake.relay({ kind: 'left' });
  fake.link({ state: 'ok' });
  await fake.letIn();
  expect(screen.element.textContent).toContain(placeLost);
  expect(screen.element.textContent).not.toContain(left);
  expect(cue).toHaveBeenCalledExactlyOnceWith('chat');
  screen.dispose();
});

it('serves a started room the relay kept map when this browser lost its own', async () => {
  const fake = fakeConnection();
  let delivered: Promise<string> | null = null;
  const startGame: NetworkScreenServices['startGame'] = async (...args) => {
    delivered = args[5]();
  };
  const screen = await connectedScreen(fake, startGame);
  fake.relay({ kind: 'room', room: room('running') });
  const rejoin = [...screen.element.querySelectorAll('button')].find(
    (button) => button.textContent === messages().networkRoom.rejoin,
  );
  rejoin?.click();
  expect(fake.client.requestMap).toHaveBeenCalledOnce();
  fake.relay({ kind: 'blob', type: 'map', from: NICK, tick: null, bytes: 'map text' });
  await expect(delivered).resolves.toBe('map text');
  screen.dispose();
});

it('words the relay refusal of the kept map instead of showing its code', async () => {
  const fake = fakeConnection();
  const startGame: NetworkScreenServices['startGame'] = async (...args) => {
    await args[5]();
  };
  const screen = await connectedScreen(fake, startGame);
  fake.relay({ kind: 'room', room: room('running') });
  const rejoin = [...screen.element.querySelectorAll('button')].find(
    (button) => button.textContent === messages().networkRoom.rejoin,
  );
  rejoin?.click();
  fake.relay({ kind: 'rejected', of: 'requestMap', reason: { code: 'mapNotKept' } });
  await vi.waitFor(() =>
    expect(screen.element.textContent).toContain(messages().networkRelay.reasons.mapNotKept),
  );
  expect(screen.element.textContent).not.toContain('mapNotKept');
  screen.dispose();
});

it("asks a locked room's password, keeps the typing through news of the rooms and asks again after a refusal", async () => {
  const fake = fakeConnection();
  const screen = await connectedScreen(fake, vi.fn());
  const rooms = (): RoomSummary[] => [roomSummary('r1', { locked: true })];
  const press = (): HTMLInputElement => {
    button(screen.element, network.join).click();
    const field = document.querySelector<HTMLInputElement>('.network-dialog input[type="password"]');
    if (field === null) throw new Error('no password field');
    return field;
  };
  fake.relay({ kind: 'rooms', rooms: rooms() });
  const input = press();
  expect(fake.client.joinRoom).not.toHaveBeenCalled();
  input.value = ' tajne ';
  fake.relay({ kind: 'rooms', rooms: rooms() });
  expect([input.isConnected, input.value, document.activeElement]).toEqual([true, ' tajne ', input]);
  input.form?.requestSubmit();
  expect(fake.client.joinRoom).toHaveBeenCalledExactlyOnceWith('r1', 'tajne');
  fake.relay({ kind: 'rejected', of: 'joinRoom', reason: { code: 'wrongPassword' } });
  expect(input.closest('form')?.textContent).toContain(messages().account.errors.wrongPassword);
  expect([input.selectionStart, input.selectionEnd]).toEqual([0, input.value.length]);
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  expect(input.isConnected).toBe(false);
  expect(fake.client.leaveRoom).not.toHaveBeenCalled();
  // A refusal no password answers closes the dialog and says why over the lobby.
  const again = press();
  again.value = 'tajne';
  again.form?.requestSubmit();
  fake.relay({ kind: 'rejected', of: 'joinRoom', reason: { code: 'gameStarted' } });
  expect(again.isConnected).toBe(false);
  expect(screen.element.textContent).toContain(messages().networkRelay.reasons.gameStarted);
  screen.dispose();
});

it('asks for the server again with the reason once its link is lost, and gives it up when the player does', async () => {
  const [own, official] = [fakeConnection(), fakeConnection(EU)];
  const connect = connecting(own, official);
  const screen = openScreen({ connect, ranked: offering(POOL) });
  await enterByNick(screen);
  await reached(own);
  await own.letIn();
  const asks = () => document.querySelector<HTMLElement>('.network-server');
  expect(asks()).toBeNull();
  own.link({ state: 'closed', reason: 'replaced' });
  expect(asks()?.textContent).toContain(messages().networkRelay.reasons.replaced);
  expect(asks()?.querySelector('input')?.value).toBe(own.connection.url);
  expect(connect).toHaveBeenCalledOnce();
  button(document, network.cancel).click();
  await reached(official);
  expect(asks()).toBeNull();
  screen.dispose();
});

it('gives whoever comes into a room a free seat, but not in a room from a save, nor to one who returns', async () => {
  const fake = fakeConnection();
  const screen = await connectedScreen(fake, vi.fn());
  const claimSeat = vi.fn();
  Object.assign(fake.client, { claimSeat });
  const open = room('lobby');
  const [seat] = open.seats;
  if (seat === undefined) throw new Error('no seat');
  const vacant = { ...seat, nick: null, ready: false };
  const unseated: RoomView = {
    ...open,
    seats: [
      { ...vacant, player: 0, claimable: false },
      { ...vacant, player: 1, nick: 'Bjorn' },
      { ...vacant, player: 2 },
    ],
    members: open.members.map((member) => ({ ...member, seat: null })),
  };
  const join = (view: RoomView): void => {
    fake.relay({ kind: 'rooms', rooms: [roomSummary('r1')] });
    button(screen.element, network.join).click();
    fake.relay({ kind: 'room', room: view });
  };
  const leave = (): void => fake.relay({ kind: 'left' });
  join(unseated);
  expect(claimSeat).toHaveBeenCalledExactlyOnceWith(2);
  fake.relay({ kind: 'room', room: unseated });
  leave();
  fake.relay({ kind: 'room', room: unseated });
  leave();
  const initialSave = { fingerprint: 'd'.repeat(64), tick: 20 };
  join({ ...unseated, settings: { ...unseated.settings, initialSave } });
  expect(claimSeat).toHaveBeenCalledOnce();
  screen.dispose();
});

it('sits a player down on the next seat when another took the first one, and says nothing of it', async () => {
  const fake = fakeConnection();
  const screen = await connectedScreen(fake, vi.fn());
  const claimSeat = vi.fn();
  Object.assign(fake.client, { claimSeat });
  const open = room('lobby');
  const [seat] = open.seats;
  if (seat === undefined) throw new Error('no seat');
  const taken = (...nicks: readonly (string | null)[]): RoomView => ({
    ...open,
    seats: nicks.map((nick, player) => ({ ...seat, player, nick, ready: false })),
    members: open.members.map((member) => ({ ...member, seat: null })),
  });
  const refuse = (): void =>
    fake.relay({ kind: 'rejected', of: 'claimSeat', reason: { code: 'seatTaken', nick: 'Bjorn' } } as never);
  const says = () => screen.element.querySelector('.network-room .network-bar__words')?.textContent;
  fake.relay({ kind: 'rooms', rooms: [roomSummary('r1')] });
  button(screen.element, network.join).click();
  fake.relay({ kind: 'room', room: taken(null, null) });
  fake.relay({ kind: 'room', room: taken('Bjorn', null) });
  const before = says();
  refuse();
  expect(claimSeat.mock.calls).toEqual([[0], [1]]);
  fake.relay({ kind: 'room', room: taken('Bjorn', 'Emil') });
  refuse();
  expect(claimSeat).toHaveBeenCalledTimes(2);
  expect(says()).toBe(before);
  // A seat pressed by the player is one they are told of, until the room is another.
  refuse();
  expect(says()).not.toBe(before);
  fake.relay({ kind: 'room', room: taken('Bjorn', null) });
  expect(says()).toBe(before);
  screen.dispose();
});

it('keeps the address of an own server while the lobby comes and goes behind it', async () => {
  const fake = fakeConnection(EU);
  const { screen } = lobby([fake]);
  await reached(fake);
  await fake.letIn({ relay: 'eu' });
  button(screen.element, network.entry.ownServer).click();
  const field = document.querySelector<HTMLInputElement>('.network-server .network-input');
  if (field === null) throw new Error('no field of the address');
  field.value = 'wss://ho';
  fake.link({ state: 'reconnecting' });
  expect(field.disabled).toBe(false);
  fake.link({ state: 'ok' });
  await fake.letIn({ relay: 'eu' });
  expect([field.isConnected, field.value]).toEqual([true, 'wss://ho']);
  screen.dispose();
});

it('gives the address of an own server back with the reason where nothing answers there', async () => {
  const [wrong, right] = [fakeConnection(), fakeConnection()];
  const screen = openScreen({ connect: connecting(wrong, right) });
  await enterByNick(screen);
  await reached(wrong);
  const dialog = document.querySelector<HTMLElement>('.network-server');
  const field = dialog?.querySelector<HTMLInputElement>('.network-input');
  if (dialog === null || field == null) throw new Error('no dialog of the server');
  expect(field.disabled).toBe(true);
  wrong.link({ state: 'reconnecting' });
  expect(wrong.dispose).toHaveBeenCalledOnce();
  expect(dialog.textContent).toContain(network.noServer);
  expect([field.disabled, document.activeElement]).toEqual([false, field]);
  field.form?.requestSubmit();
  await reached(right);
  expect(dialog.textContent).not.toContain(network.noServer);
  await right.letIn();
  expect(dialog.isConnected).toBe(false);
  screen.dispose();
});

it('takes the dialog of an own server away as a room comes on the screen, which keeps the seat in it', async () => {
  const fake = fakeConnection(EU);
  const { screen } = lobby([fake]);
  await reached(fake);
  button(screen.element, network.entry.ownServer).click();
  expect(document.querySelector('.network-server')).not.toBeNull();
  await fake.letIn({ relay: 'eu', kept: room('running') });
  expect(document.querySelector('.network-server')).toBeNull();
  expect(screen.element.querySelector('.network-room')).not.toBeNull();
  expect(fake.dispose).not.toHaveBeenCalled();
  screen.dispose();
});

it('only watches in a full room, whoever of those in it has a seat', async () => {
  const fake = fakeConnection();
  const screen = await connectedScreen(fake, vi.fn());
  const claimSeat = vi.fn();
  Object.assign(fake.client, { claimSeat });
  const open = room('lobby');
  fake.relay({ kind: 'rooms', rooms: [roomSummary('r1', { seats: 1, members: ['Bjorn'] })] });
  button(screen.element, network.watch).click();
  fake.relay({
    kind: 'room',
    room: {
      ...open,
      seats: open.seats.map((seat) => ({ ...seat, nick: null })),
      members: open.members.map((member) => ({ ...member, seat: null })),
    },
  });
  expect(claimSeat).not.toHaveBeenCalled();
  screen.dispose();
});

it('tells the peace of the settings as they are by now to a player who waits in a ranked room', async () => {
  vi.useFakeTimers();
  const settings = { ...POOL };
  const { account: player, client } = playerOver(
    {
      '/v1/auth/me': () => ok({ account: OGAR }),
      '/v1/ranked/config': () =>
        ok({ open: true, season: SEASON, settings: { ...settings }, relays: RELAYS }),
      [`/v1/ranked/players/${OGAR.id}`]: () => refuse('notFound'),
      '/v1/ranked/matches': () => ok({ total: 0, offset: 0, matches: [] }),
    },
    null,
    OGAR,
  );
  const europe = fakeConnection(EU);
  const { screen, text } = lobby([europe], {
    account: () => player,
    ranked: (relay, onChanged) =>
      rankedPlay({ api: new RankedApi(client), account: player, relay, onChanged }),
  });
  await reached(europe);
  await europe.letIn({ relay: 'eu' });
  const self = rankedPlayer(OGAR.name, { account: OGAR.id, nick: NICK });
  europe.client.ranked = { ...europe.client.ranked, self };
  europe.relay({ kind: 'room', room: duel('open') });
  const { minutes: told } = messages().networkRanked.rules;
  expect(text()).toContain(formatMessage(told, { minutes: POOL.peaceMinutes }));
  settings.peaceMinutes = 45;
  await vi.advanceTimersByTimeAsync(NEWS_EVERY_MS);
  expect(text()).toContain(formatMessage(told, { minutes: 45 }));
  screen.dispose();
});

it('takes neither the name nor the rooms of a relay on its word', async () => {
  const fake = fakeConnection(EU);
  const ping = vi.fn<NetworkScreenServices['ping']>(async () => null);
  const evil = { relay: 'na', url: 'ws://evil.test/', room: rankedSummary('r9') };
  let list: typeof RELAYS = [];
  let changed: () => void = () => undefined;
  const play: RankedPlay = {
    ...NO_RANKED,
    get relays() {
      return list;
    },
  };
  const screen = await connectedScreen(fake, vi.fn(), {
    ping,
    ranked: (_relay, onChanged) => {
      changed = onChanged;
      return play;
    },
  });
  const regionsOffered = (): boolean => {
    button(screen.element, network.newRoom).click();
    const offered = document.querySelector('.network-region-choice')?.closest('[hidden]') === null;
    button(document, network.cancel).click();
    return offered;
  };
  fake.relay({ kind: 'welcome', nick: NICK, relay: 'eu', ranked: true } as ServerMessage);
  fake.relay({ kind: 'rooms', rooms: [rankedSummary('r1')], ranked: true, remote: [evil] });
  list = [{ id: 'eu', url: 'ws://eu.test' }];
  changed();
  expect(screen.element.querySelectorAll('.network-cards > *')).toHaveLength(0);
  expect(ping).not.toHaveBeenCalledWith(evil.url);
  expect(regionsOffered()).toBe(false);
  // On the list after all: the same relay is what it says.
  list = RELAYS;
  changed();
  expect(regionsOffered()).toBe(true);
  screen.dispose();
});

it('offers ranked games as soon as the player is in, and again in another region', async () => {
  const player = playerOver(
    {
      '/v1/auth/me': () => ok({ account: OGAR }),
      '/v1/ranked/config': () => ok({ open: true, season: null, settings: POOL, relays: RELAYS }),
      [`/v1/ranked/players/${OGAR.id}`]: () => refuse('notFound'),
    },
    null,
    OGAR,
  );
  const api = new RankedApi(player.client);
  const fakes = [fakeConnection(NA), fakeConnection(EU)] as const;
  for (const { client } of fakes) client.offersRanked = true;
  const [america, europe] = fakes;
  let changed: () => void = () => undefined;
  const { screen } = lobby(fakes, {
    account: () => player.account,
    ranked: (relay, onChanged) => {
      changed = onChanged;
      return rankedPlay({ api, account: player.account, relay, onChanged });
    },
  });
  const ranked = () => button(screen.element, messages().networkRanked.own.play);
  await reached(america);
  await america.letIn({ relay: 'na', remote: [roomIn('eu', roomSummary('r9'))] });
  expect(ranked().disabled).toBe(false);
  button(screen.element, network.join).click();
  await reached(europe);
  // Such as the player's points, which arrive meanwhile.
  changed();
  await europe.letIn({ relay: 'eu' });
  europe.relay({ kind: 'rejected', of: 'joinRoom', reason: { code: 'gameStarted' } });
  expect(ranked().disabled).toBe(false);
  screen.dispose();
});

it('goes a step back from the ranking to the games, and only from there out of multiplayer', async () => {
  const fake = fakeConnection(EU);
  const { screen } = lobby([fake]);
  await reached(fake);
  await fake.letIn({ relay: 'eu' });
  const shown = () => screen.element.querySelector('.network-hall')?.closest('[hidden]') === null;
  button(screen.element, messages().ranking.title).click();
  expect(shown()).toBe(false);
  expect(screen.escape()).toBe(true);
  expect(shown()).toBe(true);
  expect(fake.dispose).not.toHaveBeenCalled();
  expect(screen.escape()).toBe(false);
  screen.dispose();
});

describe('back from a ranked game on the connection it left', () => {
  /** The screen on a connection whose link did `reports` while the menu was loading. */
  async function returned(next: FakeConnection, ...reports: Parameters<FakeConnection['link']>[0][]) {
    const left = fakeConnection(NA);
    left.client.officialRelay = 'na';
    for (const report of reports) left.link(report);
    vi.spyOn(roomReturn, 'takeRoomReturn').mockReturnValue(left.connection);
    return { left, ...lobby([next]) };
  }

  it('goes on in another region where that one closed it meanwhile', async () => {
    const europe = fakeConnection(EU);
    const { screen, left } = await returned(europe, { state: 'closed', reason: 'serverRestart' });
    await reached(europe);
    await europe.letIn({ relay: 'eu' });
    expect(left.dispose).toHaveBeenCalledOnce();
    expect(button(screen.element, network.newRoom).disabled).toBe(false);
    screen.dispose();
  });

  it('says that it is connecting again where the link is down', async () => {
    const { screen, left, text } = await returned(fakeConnection(EU), { state: 'reconnecting' });
    expect(text()).toContain(network.reconnecting);
    left.link({ state: 'ok' });
    await left.letIn({ relay: 'na' });
    expect(text()).not.toContain(network.reconnecting);
    screen.dispose();
  });
});

describe('the way onto an official relay', () => {
  const { account, network, networkRelay } = messages();
  type EntryTicket = NetworkScreenServices['entryTicket'];
  const NO_SESSION = {
    ok: false,
    text: account.errors.signedOut,
    signedOut: true,
    relayUnknown: false,
  } as const;

  /** A screen whose connections come from `fakes` in their order. */
  function official(fakes: FakeConnection[], services: Partial<NetworkScreenServices> = {}) {
    const connect = connecting(...fakes);
    const screen = openScreen({ connect, ranked: offering(POOL), ...services }, EU);
    return { screen, connect, text: () => screen.element.textContent ?? '' };
  }

  it('asks a player who is not signed in for an account, and lets them onto a server of their own without', async () => {
    const own = fakeConnection(EU);
    const { screen, connect, text } = official([own], { account: () => playerOver({}).account });
    await vi.waitFor(() => expect(text()).toContain(account.create));
    expect(nickField(screen)).toBeNull();
    // What the player has to know is read before the form.
    expect(screen.element.querySelector('.network-entry__news + .account-window__body')).not.toBeNull();
    button(screen.element, network.entry.ownAddress).click();
    const address = screen.element.querySelector<HTMLInputElement>('input[placeholder="wss://"]');
    if (address === null) throw new Error('no address field');
    address.value = 'ws://home.test/';
    await enterByNick(screen);
    expect(connect).toHaveBeenCalledExactlyOnceWith('ws://home.test/', { nick: NICK, account: null });
    screen.dispose();
  });

  it('lets a player onto a server of their own while the accounts server says nothing', async () => {
    const nothing = (): Promise<never> => new Promise(() => undefined);
    const { account: known } = playerOver(
      { '/v1/auth/features': nothing, '/v1/auth/me': nothing },
      null,
      OGAR,
    );
    const own = fakeConnection();
    const connect = connecting(own);
    const screen = openScreen({
      connect,
      account: () => known,
      ranked: (relay, onChanged) =>
        rankedPlay({
          api: { config: nothing, profile: nothing, matches: nothing, match: nothing, report: nothing },
          account: known,
          relay,
          onChanged,
        }),
    });
    await enterByNick(screen);
    expect(connect).toHaveBeenCalledExactlyOnceWith(own.connection.url, { nick: NICK, account: null });
    screen.dispose();
  });

  it('takes the nick alone where the accounts server has no accounts', async () => {
    const features = { accounts: false, google: false, discord: false, email: false, terms: 1 };
    const { account: nobody } = playerOver({ '/v1/auth/features': () => ok(features) });
    const { screen, connect } = official([fakeConnection(EU)], { account: () => nobody });
    await enterByNick(screen);
    await vi.waitFor(() =>
      expect(connect).toHaveBeenCalledExactlyOnceWith(EU, { nick: NICK, account: null }),
    );
    screen.dispose();
  });

  describe('while the accounts of the server are switched', () => {
    /** The accounts server, which answers by `on`. */
    const switching = (on: { accounts: boolean }, answers: Parameters<typeof playerOver>[0] = {}) => ({
      '/v1/auth/features': () =>
        ok({ accounts: on.accounts, google: false, discord: false, email: on.accounts, terms: 1 }),
      ...answers,
    });

    it('on: asks whoever came by a nick to sign in, once the relay closes', async () => {
      const on = { accounts: false };
      const { account: nobody } = playerOver(switching(on));
      const fake = fakeConnection(EU);
      const { screen, text } = official([fake], { account: () => nobody });
      await enterByNick(screen);
      await reached(fake);
      await fake.letIn();
      on.accounts = true;
      fake.link({ state: 'closed', reason: 'ticketRequired' });
      await vi.waitFor(() => expect(text()).toContain(account.create));
      expect(text()).toContain(networkRelay.reasons.ticketRequired);
      screen.dispose();
    });

    it('off: asks a player who gets no ticket any more for a nick', async () => {
      const on = { accounts: true };
      const { account: player, client } = playerOver(
        switching(on, {
          '/v1/auth/me': () => (on.accounts ? ok({ account: OGAR }) : refuse('notOffered')),
          '/v1/ranked/tickets': () => {
            on.accounts = false;
            return refuse('notOffered');
          },
        }),
        null,
        OGAR,
      );
      const api = new RankedApi(client);
      const { screen, text } = official([], {
        account: () => player,
        entryTicket: (address) => entryTicketFor(address, { account: player, api }),
      });
      await vi.waitFor(() => expect(text()).toContain(network.entry.accountsOff));
      expect(nickField(screen)).not.toBeNull();
      expect(text()).not.toContain(account.errors.signedOut);
      screen.dispose();
    });

    it('off: gives the sign-in up for a nick when the server offers none', async () => {
      const on = { accounts: true };
      const login = () => refuse('notOffered');
      const { account: nobody } = playerOver(switching(on, { '/v1/auth/login': login }));
      const { screen, text } = official([], { account: () => nobody });
      await vi.waitFor(() => expect(text()).toContain(account.create));
      on.accounts = false;
      const form = screen.element.querySelector<HTMLFormElement>('.account-window form');
      const [name, password] = form?.querySelectorAll('input') ?? [];
      if (name === undefined || password === undefined) throw new Error('no sign-in form');
      name.value = 'Ogar';
      password.value = 'a long password';
      form?.requestSubmit();
      await vi.waitFor(() => expect(text()).toContain(network.entry.accountsOff));
      expect(nickField(screen)).not.toBeNull();
      screen.dispose();
    });
  });

  it('says why no ticket is to be had once the relay asks for one', async () => {
    const entryTicket: EntryTicket = async () => ({
      ok: false,
      text: account.errors.unreachable,
      signedOut: false,
      relayUnknown: false,
    });
    const fake = fakeConnection(EU);
    const { screen, connect, text } = official([fake], { entryTicket });
    await reached(fake);
    // The relay may still know this browser from a moment ago, so it is asked without a ticket.
    expect(connect).toHaveBeenCalledExactlyOnceWith(EU, {
      nick: OGAR.name,
      account: OGAR.id,
    });
    fake.link({ state: 'closed', reason: 'ticketRequired' });
    await settle();
    expect(text()).toContain(account.errors.unreachable);
    expect(button(screen.element, networkRelay.retry).disabled).toBe(false);
    screen.dispose();
  });

  it('says a refused ticket and does not ask for another by itself', async () => {
    const fake = fakeConnection(EU);
    const { screen, connect, text } = official([fake]);
    await reached(fake);
    fake.link({ state: 'closed', reason: 'ticketUsed' });
    await vi.waitFor(() => expect(text()).toContain(networkRelay.reasons.ticketUsed));
    expect(connect).toHaveBeenCalledOnce();
    screen.dispose();
  });

  it('ends when the player signs out on the way', async () => {
    const america = fakeConnection(NA);
    const player = signedIn();
    const { screen, urls, text } = lobby([america], { account: () => player });
    await reached(america);
    await player.signedIn();
    await player.signOut();
    expect(america.dispose).toHaveBeenCalledOnce();
    await america.letIn();
    expect(text()).toContain(account.create);
    expect(urls()).toEqual([NA]);
    screen.dispose();
  });

  it('asks the accounts server for the ticket alone, and everything else once', async () => {
    const {
      account: player,
      client,
      asked,
    } = playerOver(
      {
        '/v1/auth/me': () => ok({ account: OGAR }),
        '/v1/ranked/config': () => ok({ open: true, season: null, settings: POOL, relays: RELAYS }),
        [`/v1/ranked/players/${OGAR.id}`]: () => refuse('notFound'),
        '/v1/ranked/tickets': () =>
          ok({
            ticket: 'entry.ticket',
            account: { id: OGAR.id, name: OGAR.name },
          }),
      },
      null,
      OGAR,
    );
    const api = new RankedApi(client);
    const america = fakeConnection(NA);
    const { screen } = lobby([america], {
      account: () => player,
      ranked: (relay, onChanged) => rankedPlay({ api, account: player, relay, onChanged }),
      entryTicket: (address) => entryTicketFor(address, { account: player, api }),
    });
    const paths = (): string[] => asked.map(({ path }) => path).sort();
    await reached(america);
    america.client.offersRanked = true;
    await america.letIn();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(paths()).toEqual([
      '/v1/auth/features',
      '/v1/auth/me',
      '/v1/ranked/config',
      `/v1/ranked/players/${OGAR.id}`,
      '/v1/ranked/tickets',
    ]);
    screen.dispose();
  });

  describe('once the relay forgot the player of a started room', () => {
    const { roomGoneWhileAway } = messages().net;

    /** The room is on the screen when the relay, back after a long sleep, wants a new ticket. */
    async function forgotten(entryTicket: EntryTicket[]) {
      const [first, second] = [fakeConnection(EU), fakeConnection(EU)];
      const made = official([first, second], {
        entryTicket: async (address) => (entryTicket.shift() ?? entry)(address),
      });
      await reached(first);
      await first.letIn({ kept: room('running') });
      expect(made.screen.element.querySelector('.network-room')).not.toBeNull();
      first.link({ state: 'reconnecting' });
      first.link({ state: 'closed', reason: 'ticketExpired' });
      expect(made.screen.element.querySelector('.network-room')).toBeNull();
      return { ...made, second };
    }
    const entry: EntryTicket = async () => ({
      ok: true,
      account: OGAR.id,
      nick: NICK,
      ticket: 'entry.ticket',
    });

    it('gives the room up and says so in the hall', async () => {
      const { screen, second, text } = await forgotten([]);
      await reached(second);
      await second.letIn();
      expect(text()).toContain(roomGoneWhileAway);
      expect(button(screen.element, network.newRoom).disabled).toBe(false);
      screen.dispose();
    });

    it('says so at the entry too when the player gets no further', async () => {
      const { signedOut } = account.errors;
      const { screen, text } = await forgotten([entry, async () => NO_SESSION]);
      await vi.waitFor(() => expect(text()).toContain(signedOut));
      expect(text()).toContain(roomGoneWhileAway);
      screen.dispose();
    });
  });

  describe('after a reload', () => {
    beforeEach(() => {
      vi.spyOn(performance, 'getEntriesByType').mockReturnValue([
        { type: 'reload' } as unknown as PerformanceEntry,
      ]);
      window.sessionStorage.setItem(
        'open-northland.multiplayer',
        JSON.stringify({ relay: `${EU}/`, inRoom: false, byAccount: true, official: true }),
      );
    });

    it('comes back without a ticket, and with one once the relay forgot the browser', async () => {
      const first = fakeConnection(EU);
      const second = fakeConnection(EU);
      const { screen, connect } = official([first, second]);
      await reached(first);
      expect(connect).toHaveBeenLastCalledWith(`${EU}/`, { nick: OGAR.name, account: OGAR.id });
      first.link({ state: 'closed', reason: 'ticketRequired' });
      await reached(second);
      expect(connect).toHaveBeenLastCalledWith(`${EU}/`, {
        nick: NICK,
        account: OGAR.id,
        ticket: 'entry.ticket',
      });
      await second.letIn();
      expect(screen.element.querySelector('.network-entry')?.closest('[hidden]')).not.toBeNull();
      screen.dispose();
    });

    it('comes back to the region it was on, or to another where that one is gone', async () => {
      const [europe, america] = [fakeConnection(EU), fakeConnection(NA)];
      const { screen, urls } = lobby([europe, america]);
      await reached(europe);
      europe.link({ state: 'reconnecting' });
      await reached(america);
      expect(urls()).toEqual([`${EU}/`, NA]);
      screen.dispose();
    });

    it('leaves the hall for the sign-in when the player signs out', async () => {
      const fake = fakeConnection(EU);
      const player = signedIn();
      const { screen, text } = official([fake], { account: () => player });
      await reached(fake);
      await fake.letIn();
      expect(text()).not.toContain(account.create);
      await player.signedIn();
      await player.signOut();
      await vi.waitFor(() => expect(text()).toContain(account.create));
      expect(fake.dispose).toHaveBeenCalledOnce();
      screen.dispose();
    });
  });
});
