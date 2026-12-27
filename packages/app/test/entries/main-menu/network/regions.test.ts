// @vitest-environment jsdom

import { RankedApi } from '@open-northland/client-shell/api/ranked';
import { formatMessage, messages } from '@open-northland/i18n';
import type { RemoteRoom, RoomSummary } from '@open-northland/net-protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { entryTicketFor } from '../../../../src/entries/main-menu/network/entry/ticket.js';
import { rankedPlay } from '../../../../src/entries/main-menu/network/ranked/play.js';
import { ticketFor } from '../../../../src/entries/main-menu/network/ranked/ticket.js';
import type { NetworkScreenServices } from '../../../../src/entries/main-menu/network/services.js';
import { pageIdentity } from '../../../../src/entries/relay/identity.js';
import * as roomReturn from '../../../../src/net/room-return.js';
import { keepStartedGame } from '../../../../src/net/started-game.js';
import { browserLocks } from '../../../support/page-locks.js';
import { OGAR, ok, playerOver, refuse } from '../account/support.js';
import {
  assetsWith,
  button,
  EU,
  enter,
  fakeConnection,
  lobby,
  NA,
  NEAR_EUROPE,
  NICK,
  offerForest,
  offering,
  openScreen,
  POOL,
  pings,
  RELAYS,
  rankedRoom,
  room,
  settle,
  signedIn,
} from './screen-support.js';

const { account, network, networkRanked, networkRelay, networkRoom } = messages();
const americaSilent = formatMessage(network.entry.regionSilent, { region: network.regions.na });

type Fake = ReturnType<typeof fakeConnection>;
const open: RoomSummary = {
  id: 'r9',
  name: 'Expedition',
  state: 'lobby',
  members: ['Bjorn'],
  seats: 4,
  world: { kind: 'map', mapId: 'forest' },
  locked: false,
  playedMs: null,
};
const reached = (fake: Fake) => vi.waitFor(() => expect(fake.listened()).toBe(true));

beforeEach(() => {
  vi.stubGlobal('fetch', async () => {
    throw new Error('no server in this test');
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
  window.sessionStorage.clear();
  document.body.replaceChildren();
});

describe('the way into the lobby', () => {
  it('leads to the fastest region, and asks for none', async () => {
    const america = fakeConnection(NA);
    const { screen, urls, entryTicket, text } = lobby([america]);
    await enter(screen);
    expect(screen.element.querySelector('.network-entry [role="radio"]')).toBeNull();
    await reached(america);
    expect(urls()).toEqual([NA]);
    expect(entryTicket).toHaveBeenCalledExactlyOnceWith(NA);
    await america.letIn();
    expect(text()).toContain(formatMessage(network.connected, { nick: NICK }));
    screen.dispose();
  });

  it('waits for the pings of a button pressed before they are in', async () => {
    const answers = new Map<string, (ms: number) => void>();
    const america = fakeConnection(NA);
    const { screen, urls, entryTicket } = lobby([america], {
      ping: (url) => new Promise((resolve) => answers.set(url, resolve)),
    });
    await enter(screen);
    answers.get(EU)?.(120);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(entryTicket).not.toHaveBeenCalled();
    answers.get(NA)?.(40);
    await reached(america);
    expect(urls()).toEqual([NA]);
    screen.dispose();
  });

  it('takes the best so far when a region keeps it waiting for its ping', async () => {
    vi.useFakeTimers();
    const europe = fakeConnection(EU);
    const { screen, urls } = lobby([europe], {
      ping: (url) => (url === EU ? Promise.resolve(120) : new Promise(() => undefined)),
    });
    await enter(screen);
    await vi.advanceTimersByTimeAsync(1000);
    expect(urls()).toEqual([]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(urls()).toEqual([EU]);
    screen.dispose();
  });

  it('takes the nearest region although its last ping was lost', async () => {
    const america = fakeConnection(NA);
    const answers = [null, 40];
    const { screen, urls } = lobby([america], {
      ping: async (url) => (url === NA ? (answers.shift() ?? null) : url === EU ? 120 : null),
    });
    // The first pings are in, one of them lost.
    await new Promise((resolve) => setTimeout(resolve, 0));
    await enter(screen);
    await reached(america);
    expect(urls()).toEqual([NA]);
    screen.dispose();
  });

  it('tries a region that answers no ping too before it says that none answers', async () => {
    const [europe, america] = [fakeConnection(EU), fakeConnection(NA)];
    const { screen, urls, text } = lobby([europe, america], { ping: pings({ [EU]: 300 }) });
    await enter(screen);
    await reached(europe);
    europe.link({ state: 'reconnecting' });
    await reached(america);
    expect(urls()).toEqual([EU, NA]);
    expect(text()).not.toContain(network.entry.noRegion);
    screen.dispose();
  });

  it('goes on by itself from a region that does not let the player in, and says so after the last one', async () => {
    const [america, europe, again] = [fakeConnection(NA), fakeConnection(EU), fakeConnection(NA)];
    const { screen, urls, text } = lobby([america, europe, again]);
    await enter(screen);
    await reached(america);
    america.link({ state: 'reconnecting' });
    await reached(europe);
    expect(america.dispose).toHaveBeenCalledOnce();
    expect(text()).not.toContain(network.entry.noRegion);
    europe.link({ state: 'reconnecting' });
    await vi.waitFor(() => expect(text()).toContain(network.entry.noRegion));
    expect(urls()).toEqual([NA, EU]);
    // Pressed again, it starts from the nearest anew.
    button(screen.element, network.entry.enter).click();
    await reached(again);
    expect(urls()).toEqual([NA, EU, NA]);
    screen.dispose();
  });

  it('says what a region gave as its reason rather than that none answers', async () => {
    const [america, europe] = [fakeConnection(NA), fakeConnection(EU)];
    const { screen, text } = lobby([america, europe]);
    await enter(screen);
    await reached(america);
    america.link({ state: 'closed', reason: 'accountsUnreachable' });
    await reached(europe);
    europe.link({ state: 'reconnecting' });
    await vi.waitFor(() => expect(text()).toContain(networkRelay.reasons.accountsUnreachable));
    expect(text()).not.toContain(network.entry.noRegion);
    screen.dispose();
  });

  it('gives a region that opens the link and stays silent a while, and no more', async () => {
    vi.useFakeTimers();
    const [america, europe] = [fakeConnection(NA), fakeConnection(EU)];
    const { screen, urls } = lobby([america, europe]);
    await enter(screen);
    // However long the page takes to get its own worker.
    await vi.advanceTimersByTimeAsync(60_000);
    america.link({ state: 'ok' });
    await vi.advanceTimersByTimeAsync(5000);
    expect(urls()).toEqual([NA]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(urls()).toEqual([NA, EU]);
    screen.dispose();
  });

  it('tries the next region where the account is not good on one, and none without a ticket at all', async () => {
    const refused = { ok: false, text: 'why not', signedOut: false } as const;
    const europe = fakeConnection(EU);
    const unknown = lobby([europe], {
      entryTicket: async (url) =>
        url === NA
          ? { ...refused, relayUnknown: true }
          : { ok: true, account: OGAR.id, nick: NICK, ticket: 'entry.ticket' },
    });
    await enter(unknown.screen);
    await reached(europe);
    expect(unknown.urls()).toEqual([EU]);
    unknown.screen.dispose();

    const america = fakeConnection(NA);
    const none = lobby([america], { entryTicket: async () => ({ ...refused, relayUnknown: false }) });
    await enter(none.screen);
    await reached(america);
    america.link({ state: 'closed', reason: 'ticketRequired' });
    await settle();
    expect(none.text()).toContain(refused.text);
    expect(none.urls()).toEqual([NA]);
    none.screen.dispose();
  });

  it('tries no other region when the page cannot run its network worker, and says why', async () => {
    const america = fakeConnection(NA);
    const { screen, urls, text } = lobby([america]);
    await enter(screen);
    await reached(america);
    america.failure('worker', new Error('the worker did not load'));
    await settle();
    expect(text()).toContain('the worker did not load');
    expect(button(screen.element, network.entry.enter).disabled).toBe(false);
    expect(urls()).toEqual([NA]);
    screen.dispose();
  });

  it('stops where the player gives it up', async () => {
    const america = fakeConnection(NA);
    const { screen, urls } = lobby([america]);
    await enter(screen);
    await reached(america);
    button(screen.element, network.disconnect).click();
    america.link({ state: 'closed' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(urls()).toEqual([NA]);
    expect(button(screen.element, network.entry.enter).disabled).toBe(false);
    screen.dispose();
  });

  it('leaves no connection behind that was only being made when the player gave it up', async () => {
    const america = fakeConnection(NA);
    let make: () => void = () => undefined;
    const { screen } = lobby([], {
      connect: () =>
        new Promise((resolve) => {
          make = () => resolve(america.connection);
        }),
    });
    await enter(screen);
    await settle();
    button(screen.element, network.disconnect).click();
    make();
    await settle();
    expect(america.dispose).toHaveBeenCalledExactlyOnceWith(false);
    expect(america.listened()).toBe(false);
    screen.dispose();
  });

  it('says that the sign-in ended where the accounts server knows of none', async () => {
    const { account: player, client } = playerOver(
      { '/v1/ranked/tickets': () => refuse('signedOut') },
      null,
      OGAR,
    );
    const api = new RankedApi(client);
    const { screen, text } = lobby([], {
      account: () => player,
      entryTicket: (address) => entryTicketFor(address, { account: player, api }),
    });
    await enter(screen);
    await vi.waitFor(() => expect(text()).toContain(network.entry.why));
    expect(text()).toContain(account.errors.signedOut);
    screen.dispose();
  });

  it('says so too where a ranked room is asked for from the lobby', async () => {
    const { account: player, client } = playerOver(
      { '/v1/auth/me': () => ok({ account: OGAR }), '/v1/ranked/tickets': () => refuse('signedOut') },
      null,
      OGAR,
    );
    const api = new RankedApi(client);
    const america = fakeConnection(NA);
    const { screen, text } = lobby([america], {
      account: () => player,
      ticket: (address, region) => ticketFor(address, region, api),
    });
    await enter(screen);
    await reached(america);
    await america.letIn({ relay: 'na', rooms: [rankedRoom('r9')] });
    button(screen.element, network.join).click();
    await vi.waitFor(() => expect(text()).toContain(network.entry.why));
    expect(text()).toContain(account.errors.signedOut);
    screen.dispose();
  });

  it('ends when the player signs out on it', async () => {
    const america = fakeConnection(NA);
    const player = signedIn();
    const { screen, urls, text } = lobby([america], { account: () => player });
    await enter(screen);
    await reached(america);
    await player.signedIn();
    await player.signOut();
    expect(america.dispose).toHaveBeenCalledOnce();
    await america.letIn();
    expect(text()).toContain(network.entry.why);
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
    const before = ['/v1/auth/features', '/v1/auth/me', '/v1/ranked/config', `/v1/ranked/players/${OGAR.id}`];
    await vi.waitFor(() => expect(paths()).toEqual(before));
    await enter(screen);
    await reached(america);
    america.client.offersRanked = true;
    await america.letIn();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(paths()).toEqual([...before, '/v1/ranked/tickets']);
    screen.dispose();
  });
});

it('offers ranked rooms as soon as the player is in again, in the same region or another one', async () => {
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
  const fakes = [fakeConnection(NA), fakeConnection(NA), fakeConnection(EU)] as const;
  for (const { client } of fakes) client.offersRanked = true;
  const [america, again, europe] = fakes;
  let changed: () => void = () => undefined;
  const { screen } = lobby(fakes, {
    account: () => player.account,
    ranked: (relay, onChanged) => {
      changed = onChanged;
      return rankedPlay({ api, account: player.account, relay, onChanged });
    },
  });
  const ranked = () => button(screen.element, messages().networkRanked.create.ranked);
  await enter(screen);
  await reached(america);
  await america.letIn({ relay: 'na' });
  expect(ranked().disabled).toBe(false);
  button(screen.element, network.disconnect).click();
  // Such as the player's points, which arrive meanwhile.
  changed();
  await enter(screen);
  await reached(again);
  await again.letIn({ relay: 'na', remote: [{ relay: 'eu', url: EU, room: open }] });
  expect(ranked().disabled).toBe(false);
  button(screen.element, network.join).click();
  await reached(europe);
  changed();
  await europe.letIn({ relay: 'eu' });
  europe.relay({ kind: 'rejected', of: 'joinRoom', reason: { code: 'gameStarted' } });
  expect(ranked().disabled).toBe(false);
  screen.dispose();
});

describe('a player whose started game runs on another region', () => {
  let seats = 0;
  /** Keeps a game in which a page before this one had a seat of `account`; the token it goes by. */
  function seatOn(relay: string, account: string): string {
    const token = `seat-of-${account}-${seats++}`;
    keepStartedGame({ relay, account, token });
    return token;
  }
  /** Notes the token each connection is made by. */
  function byToken(fakes: readonly Fake[]) {
    const left = [...fakes];
    const tokens: string[] = [];
    const connect: NetworkScreenServices['connect'] = async (url, { nick, account }) => {
      tokens.push((await pageIdentity(url, nick, account)).token);
      const next = left.shift();
      if (next === undefined) throw new Error('one connection too many');
      return next.connection;
    };
    return { tokens, connect };
  }
  /** Another page of this browser that has `token` until it is closed. */
  function pageWith(token: string): { close(): void } {
    const browser = browserLocks();
    const [here, there] = [browser(), browser()];
    vi.stubGlobal('navigator', { ...navigator, languages: navigator.languages, locks: here.locks });
    void there.locks.request(`open-northland.token:${token}`, { ifAvailable: true }, () => undefined);
    return there;
  }

  it('gets back into it after a restart, past the fastest region and without a ticket', async () => {
    seatOn(EU, OGAR.id);
    const europe = fakeConnection(EU);
    const { screen, connect, entryTicket, text } = lobby([europe]);
    await enter(screen);
    await reached(europe);
    expect(connect).toHaveBeenCalledExactlyOnceWith(EU, { nick: OGAR.name, account: OGAR.id });
    expect(entryTicket).not.toHaveBeenCalled();
    await europe.letIn({ kept: room('running') });
    expect(text()).toContain(networkRoom.rejoin);
    screen.dispose();
  });

  it('gets back into it by the address of its relay, whatever other game waits elsewhere', async () => {
    const seat = seatOn(EU, OGAR.id);
    seatOn(NA, OGAR.id);
    const { tokens, connect } = byToken([fakeConnection(EU)]);
    const screen = openScreen({ connect, ranked: offering(POOL) }, `${EU}/`);
    await enter(screen);
    await vi.waitFor(() => expect(tokens).toEqual([seat]));
    screen.dispose();
  });

  it('gets back into it by a reload too, in the lobby of whatever region', async () => {
    seatOn(EU, OGAR.id);
    const place = { relay: NA, inRoom: false, byAccount: true, official: true };
    window.sessionStorage.setItem('open-northland.multiplayer', JSON.stringify(place));
    vi.spyOn(performance, 'getEntriesByType').mockReturnValue([
      { type: 'reload' } as unknown as PerformanceEntry,
    ]);
    const europe = fakeConnection(EU);
    const { screen, urls } = lobby([europe]);
    await reached(europe);
    expect(urls()).toEqual([EU]);
    screen.dispose();
  });

  it('waits there for a link that fails once or twice', async () => {
    seatOn(EU, OGAR.id);
    const europe = fakeConnection(EU);
    const { screen, urls, text } = lobby([europe]);
    await enter(screen);
    await reached(europe);
    europe.link({ state: 'reconnecting' });
    europe.link({ state: 'reconnecting' });
    await settle();
    await europe.letIn({ kept: room('running') });
    expect(urls()).toEqual([EU]);
    expect(text()).toContain(networkRoom.rejoin);
    screen.dispose();
  });

  it('does not wait long for a relay that hangs', async () => {
    vi.useFakeTimers();
    seatOn(EU, OGAR.id);
    const [europe, america] = [fakeConnection(EU), fakeConnection(NA)];
    const { screen, urls } = lobby([europe, america]);
    await enter(screen);
    await reached(europe);
    await vi.advanceTimersByTimeAsync(10_000);
    europe.link({ state: 'reconnecting' });
    await vi.waitFor(() => expect(urls()).toEqual([EU, NA]));
    screen.dispose();
  });

  describe('that does not let them in', () => {
    const waits = formatMessage(network.entry.gameElsewhere, { region: network.regions.eu });

    /** In the lobby of America after three tries for Europe, where the seat is. */
    async function elsewhere(later: readonly Fake[]) {
      seatOn(EU, OGAR.id);
      const [europe, america] = [fakeConnection(EU), fakeConnection(NA)];
      const made = lobby([europe, america, ...later]);
      await enter(made.screen);
      await reached(europe);
      for (let attempt = 0; attempt < 3; attempt++) europe.link({ state: 'reconnecting' });
      await reached(america);
      // The seat is not given up by it.
      expect(europe.dispose).toHaveBeenCalledExactlyOnceWith(false);
      await america.letIn();
      return { ...made, back: () => button(made.screen.element, networkRoom.rejoin) };
    }

    it('is told so in the lobby they come to, and gets back into the game from there', async () => {
      const [silent, europe] = [fakeConnection(EU), fakeConnection(EU)];
      const { screen, urls, text, back } = await elsewhere([silent, europe]);
      expect(text()).toContain(waits);
      back().click();
      await reached(silent);
      silent.link({ state: 'reconnecting' });
      await settle();
      expect(text()).toContain(formatMessage(network.entry.regionSilent, { region: network.regions.eu }));
      back().click();
      await reached(europe);
      await europe.letIn({ kept: room('running') });
      expect(urls()).toEqual([EU, NA, EU, EU]);
      expect(screen.element.querySelector('.network-room')).not.toBeNull();
      screen.dispose();
    });

    it('is told when the game ended meanwhile', async () => {
      const europe = fakeConnection(EU);
      const { screen, text, back } = await elsewhere([europe]);
      back().click();
      await reached(europe);
      await europe.letIn();
      expect(text()).toContain(messages().net.roomGoneWhileAway);
      expect(text()).not.toContain(waits);
      screen.dispose();
    });
  });

  it('leaves the seat to the page that plays it, and takes it over once that page is gone', async () => {
    const seat = seatOn(EU, OGAR.id);
    const playing = pageWith(seat);
    const fakes = [fakeConnection(NA), fakeConnection(EU), fakeConnection(EU)] as const;
    const [america, beside, europe] = fakes;
    const { tokens, connect } = byToken(fakes);
    const { screen, text } = lobby([], { connect });
    await enter(screen);
    await reached(america);
    await america.letIn({ remote: [{ relay: 'eu', url: EU, room: open }] });
    expect(text()).not.toContain(network.entry.gameElsewhere.split('{')[0]);
    // A room there is joined as one more player, not in place of the one who plays.
    button(screen.element, network.join).click();
    await reached(beside);
    await beside.letIn();
    expect(tokens).not.toContain(seat);
    playing.close();
    button(screen.element, network.disconnect).click();
    await enter(screen);
    await reached(europe);
    expect(tokens.at(-1)).toBe(seat);
    screen.dispose();
  });

  describe('and who wants to play a ranked one', () => {
    const { backToMatch } = networkRanked.entering;
    const matchOn = (relay: string): NetworkScreenServices['ticket'] => {
      return async () => ({ ok: false, text: 'your match still runs', matchOn: relay });
    };
    const offered = (within: ParentNode): boolean =>
      [...within.querySelectorAll('button')].some(({ textContent }) => textContent === backToMatch);

    it('gets back to the match in the other region, once no page plays it any more', async () => {
      const seat = seatOn(EU, OGAR.id);
      const playing = pageWith(seat);
      const fakes = [fakeConnection(NA), fakeConnection(EU)] as const;
      const [america, europe] = fakes;
      const { tokens, connect } = byToken(fakes);
      const { screen, text } = lobby([], { connect, ticket: matchOn('eu') });
      await enter(screen);
      await reached(america);
      await america.letIn({ rooms: [rankedRoom('r9')] });
      button(screen.element, network.join).click();
      await settle();
      expect(text()).toContain('your match still runs');
      expect(offered(screen.element)).toBe(false);
      playing.close();
      button(screen.element, network.join).click();
      await vi.waitFor(() => expect(offered(screen.element)).toBe(true));
      button(screen.element, backToMatch).click();
      await reached(europe);
      expect(tokens.at(-1)).toBe(seat);
      await europe.letIn({ kept: room('running') });
      expect(text()).toContain(networkRoom.rejoin);
      screen.dispose();
    });

    it('gets back to the match in the region they are in', async () => {
      const seat = seatOn(NA, OGAR.id);
      const playing = pageWith(seat);
      const fakes = [fakeConnection(NA), fakeConnection(NA)] as const;
      const [beside, back] = fakes;
      const { tokens, connect } = byToken(fakes);
      const { screen, text } = lobby([], { connect, ticket: async () => ({ ok: true, ticket: 'a.b' }) });
      await enter(screen);
      await reached(beside);
      await beside.letIn({ rooms: [rankedRoom('r9')] });
      playing.close();
      button(screen.element, network.join).click();
      await vi.waitFor(() => expect(beside.client.joinRoom).toHaveBeenCalledOnce());
      beside.relay({ kind: 'rejected', of: 'joinRoom', reason: { code: 'accountInRoom' } });
      await vi.waitFor(() => expect(offered(screen.element)).toBe(true));
      expect(text()).toContain(networkRelay.reasons.accountInRoom);
      button(screen.element, backToMatch).click();
      await reached(back);
      expect(tokens.at(-1)).toBe(seat);
      expect(tokens[0]).not.toBe(seat);
      screen.dispose();
    });
  });

  it('shows a ticket there once the region forgot them, and is in the lobby all the same', async () => {
    seatOn(EU, OGAR.id);
    const [europe, again] = [fakeConnection(EU), fakeConnection(EU)];
    const { screen, urls, entryTicket, text } = lobby([europe, again]);
    await enter(screen);
    await reached(europe);
    europe.link({ state: 'closed', reason: 'ticketRequired' });
    await reached(again);
    expect(urls()).toEqual([EU, EU]);
    expect(entryTicket).toHaveBeenCalledExactlyOnceWith(EU);
    await again.letIn();
    expect(text()).toContain(network.create);
    screen.dispose();
  });

  it('is not sent to the game of somebody else on the same machine, nor to a relay that is gone', async () => {
    seatOn(EU, 'fedcba9876543210');
    seatOn('ws://closed.test', OGAR.id);
    const america = fakeConnection(NA);
    const { screen, urls } = lobby([america]);
    await enter(screen);
    await reached(america);
    expect(urls()).toEqual([NA]);
    screen.dispose();
  });
});

describe('back from a ranked game on the connection it left', () => {
  /** The screen on a connection whose link did `reports` while the menu was loading. */
  async function returned(next: Fake, ...reports: Parameters<Fake['link']>[0][]) {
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
    expect(button(screen.element, network.create).disabled).toBe(false);
    screen.dispose();
  });

  it('says that it is connecting again where the link is down', async () => {
    const { screen, left, text } = await returned(fakeConnection(EU), { state: 'reconnecting' });
    expect(text()).toContain(network.reconnecting);
    left.link({ state: 'ok' });
    await left.letIn({ relay: 'na' });
    expect(text()).toContain(formatMessage(network.connected, { nick: NICK }));
    screen.dispose();
  });
});

describe('from the lobby of one region', () => {
  const inAmerica = (one: RoomSummary): RemoteRoom => ({ relay: 'na', url: `${NA}/`, room: one });

  /** In the hall of Europe, with `one` open in America. */
  async function inEurope(
    one: RoomSummary,
    fakes: readonly Fake[],
    services: Partial<NetworkScreenServices> = {},
  ) {
    const europe = fakeConnection(EU);
    const made = lobby([europe, ...fakes], { ping: NEAR_EUROPE, ...services });
    await enter(made.screen);
    await reached(europe);
    await europe.letIn({ remote: [inAmerica(one)] });
    made.entryTicket.mockClear();
    return { ...made, europe };
  }

  it('joins an ordinary room of another one, with its password', async () => {
    const america = fakeConnection(NA);
    const { screen, europe, urls, entryTicket, text } = await inEurope({ ...open, locked: true }, [america]);
    button(screen.element, network.join).click();
    const input = screen.element.querySelector<HTMLInputElement>('.network-hall__password input');
    if (input === null) throw new Error('no password field');
    input.value = 'secret';
    input.form?.requestSubmit();
    await reached(america);
    expect(europe.client.joinRoom).not.toHaveBeenCalled();
    expect(entryTicket).toHaveBeenCalledExactlyOnceWith(NA);
    expect(text()).toContain(formatMessage(network.entry.moving, { region: network.regions.na }));
    expect(europe.dispose).not.toHaveBeenCalled();
    await america.letIn();
    expect(europe.dispose).toHaveBeenCalledOnce();
    expect(america.client.joinRoom).toHaveBeenCalledExactlyOnceWith('r9', 'secret');
    america.relay({ kind: 'room', room: room('lobby') });
    expect(text()).toContain(formatMessage(network.regionLine, { region: network.regions.na }));
    america.relay({ kind: 'left' });
    expect(urls()).toEqual([EU, NA]);
    expect(button(screen.element, network.create).disabled).toBe(false);
    screen.dispose();
  });

  it('never leaves its own while the other one does not answer', async () => {
    const america = fakeConnection(NA);
    const { screen, europe, urls, entryTicket, text } = await inEurope(open, [america]);
    button(screen.element, network.join).click();
    await reached(america);
    america.link({ state: 'reconnecting' });
    await settle();
    expect(urls()).toEqual([EU, NA]);
    expect(entryTicket).toHaveBeenCalledExactlyOnceWith(NA);
    expect(screen.element.querySelector('.network-entry')).toBeNull();
    expect(text()).toContain(americaSilent);
    expect(america.client.joinRoom).not.toHaveBeenCalled();
    expect(europe.client.joinRoom).not.toHaveBeenCalled();
    expect(europe.dispose).not.toHaveBeenCalled();
    expect(button(screen.element, network.join).disabled).toBe(false);
    screen.dispose();
  });

  it('hears of a chat line refused behind it, and stays on the way all the same', async () => {
    const america = fakeConnection(NA);
    const { screen, europe, text } = await inEurope(open, [america]);
    button(screen.element, network.join).click();
    await reached(america);
    europe.relay({ kind: 'rejected', of: 'hallChat', reason: { code: 'retryTooSoon' } });
    expect(text()).toContain(networkRelay.reasons.retryTooSoon);
    expect(button(screen.element, network.join).disabled).toBe(true);
    screen.dispose();
  });

  it('is told why the accounts server gives no ticket for the other one, once that asks for it', async () => {
    const refused = {
      ok: false,
      text: account.errors.unreachable,
      signedOut: false,
      relayUnknown: false,
    } as const;
    const america = fakeConnection(NA);
    const { screen, connect, europe, text } = await inEurope(open, [america], {
      entryTicket: async (url) =>
        url === NA ? refused : { ok: true, account: OGAR.id, nick: NICK, ticket: 'entry.ticket' },
    });
    button(screen.element, network.join).click();
    // It may still know this browser from a moment ago.
    await reached(america);
    expect(connect).toHaveBeenLastCalledWith(NA, { nick: OGAR.name, account: OGAR.id });
    america.link({ state: 'closed', reason: 'ticketRequired' });
    await settle();
    expect(text()).toContain(refused.text);
    expect(europe.dispose).not.toHaveBeenCalled();
    expect(button(screen.element, network.join).disabled).toBe(false);
    screen.dispose();
  });

  it('asks for another ticket where the one asked for ahead ran out on the way', async () => {
    const [late, america] = [fakeConnection(NA), fakeConnection(NA)];
    const { screen, urls, entryTicket } = await inEurope(open, [late, america]);
    button(screen.element, network.join).click();
    await reached(late);
    late.link({ state: 'closed', reason: 'ticketExpired' });
    await reached(america);
    expect(urls()).toEqual([EU, NA, NA]);
    expect(entryTicket).toHaveBeenCalledTimes(2);
    await america.letIn();
    expect(america.client.joinRoom).toHaveBeenCalledExactlyOnceWith('r9', undefined);
    screen.dispose();
  });

  it('goes from region to region by the nick alone where nobody has an account', async () => {
    const features = { accounts: false, google: false, discord: false, email: false, terms: 1 };
    const nobody = playerOver({ '/v1/auth/features': () => ok(features) }).account;
    const america = fakeConnection(NA);
    const { screen, connect, entryTicket } = await inEurope(open, [america], { account: () => nobody });
    button(screen.element, network.join).click();
    await reached(america);
    expect(connect.mock.calls).toEqual([
      [EU, { nick: NICK, account: null }],
      [NA, { nick: NICK, account: null }],
    ]);
    expect(entryTicket).not.toHaveBeenCalled();
    screen.dispose();
  });

  it('comes back after a reload to the region it was on, or to another where that one is gone', async () => {
    const place = { relay: EU, inRoom: false, byAccount: true, official: true };
    window.sessionStorage.setItem('open-northland.multiplayer', JSON.stringify(place));
    vi.spyOn(performance, 'getEntriesByType').mockReturnValue([
      { type: 'reload' } as unknown as PerformanceEntry,
    ]);
    const [europe, america] = [fakeConnection(EU), fakeConnection(NA)];
    const { screen, urls } = lobby([europe, america]);
    await reached(europe);
    europe.link({ state: 'reconnecting' });
    await reached(america);
    expect(urls()).toEqual([EU, NA]);
    screen.dispose();
  });

  it('asks for both tickets of a ranked room at once', async () => {
    const america = fakeConnection(NA);
    let giveTicket: (ticket: string) => void = () => undefined;
    const ticket: NetworkScreenServices['ticket'] = () =>
      new Promise((resolve) => {
        giveTicket = (one) => resolve({ ok: true, ticket: one });
      });
    const { screen, entryTicket } = await inEurope(rankedRoom('r9'), [america], { ticket });
    button(screen.element, network.join).click();
    // The first is still under way.
    expect(entryTicket).toHaveBeenCalledExactlyOnceWith(NA);
    giveTicket('a.b');
    await reached(america);
    await america.letIn();
    expect(america.client.joinRoom).toHaveBeenCalledExactlyOnceWith('r9', undefined, 'a.b');
    screen.dispose();
  });

  describe('a new room', () => {
    /** The create card, filled in for a room in America. */
    async function filledIn(fakes: readonly Fake[], services: Partial<NetworkScreenServices> = {}) {
      offerForest();
      const made = await inEurope(open, fakes, services);
      const card = made.screen.element.querySelector<HTMLFormElement>('.network-menu__create');
      const [name, password] = card?.querySelectorAll<HTMLInputElement>('input:not([type="radio"])') ?? [];
      const america = card?.querySelector<HTMLInputElement>('input[type="radio"][value="na"]');
      if (card === null || name === undefined || password === undefined || america == null)
        throw new Error('no create card');
      name.value = 'Raid';
      password.value = 'secret';
      await vi.waitFor(() => expect(america.disabled).toBe(false));
      america.click();
      return { ...made, card, name, password };
    }

    it('is made in the region chosen for it, its map given to the connection there', async () => {
      const america = fakeConnection(NA);
      const prepared: unknown[] = [];
      const { screen, europe, card, text } = await filledIn([america], {
        assets: ((client: unknown) =>
          assetsWith({ prepare: vi.fn(() => prepared.push(client)) })(
            ...([] as unknown as Parameters<NetworkScreenServices['assets']>),
          )) as NetworkScreenServices['assets'],
      });
      card.requestSubmit();
      await reached(america);
      expect(prepared).toEqual([]);
      await america.letIn({ relay: 'na' });
      expect(prepared).toEqual([america.client]);
      expect(america.client.createRoom).toHaveBeenCalledExactlyOnceWith(room('lobby').settings, [], 'secret');
      expect(europe.client.createRoom).not.toHaveBeenCalled();
      america.relay({ kind: 'rejected', of: 'createRoom', reason: { code: 'relayFull', rooms: 64 } });
      expect(text()).toContain(formatMessage(network.entry.regionFull, { region: network.regions.na }));
      screen.dispose();
    });

    it('leaves the player where they were, and the card as they filled it in, when the region is silent', async () => {
      const america = fakeConnection(NA);
      const { screen, europe, card, name, password, text } = await filledIn([america]);
      card.requestSubmit();
      await reached(america);
      america.link({ state: 'closed' });
      await settle();
      expect(text()).toContain(networkRelay.closedPlain);
      expect(europe.client.createRoom).not.toHaveBeenCalled();
      expect([name.value, password.value]).toEqual(['Raid', 'secret']);
      await vi.waitFor(() => expect(button(card, network.create).disabled).toBe(false));
      screen.dispose();
    });
  });
});
