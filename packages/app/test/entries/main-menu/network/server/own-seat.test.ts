// @vitest-environment jsdom

import { formatMessage, messages } from '@open-northland/i18n';
import { describe, expect, it, vi } from 'vitest';
import type { NetworkScreenServices } from '../../../../../src/entries/main-menu/network/services.js';
import { pageIdentity } from '../../../../../src/entries/relay/identity.js';
import { keepStartedGame } from '../../../../../src/net/started-game.js';
import { browserLocks } from '../../../../support/page-locks.js';
import { OGAR } from '../../account/support.js';
import { rankedSummary, room, roomSummary } from '../rooms.js';
import {
  button,
  EU,
  enter,
  type FakeConnection,
  fakeConnection,
  freshPage,
  lobby,
  NA,
  offering,
  openScreen,
  POOL,
  reached,
  roomIn,
  settle,
} from '../screen-support.js';

const { network, networkRanked, networkRelay, networkRoom } = messages();
freshPage();

describe('a player whose started game runs on another region', () => {
  let seats = 0;
  /** Keeps a game in which a page before this one had a seat of `account`; the token it goes by. */
  function seatOn(relay: string, account: string): string {
    const token = `seat-of-${account}-${seats++}`;
    keepStartedGame({ relay, account, token });
    return token;
  }
  /** Notes the token each connection is made by. */
  function byToken(fakes: readonly FakeConnection[]) {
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
    async function elsewhere(later: readonly FakeConnection[]) {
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
    await america.letIn({ remote: [roomIn('eu', roomSummary('r9'))] });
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
      await america.letIn({ rooms: [rankedSummary('r9')] });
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
      await beside.letIn({ rooms: [rankedSummary('r9')] });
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
