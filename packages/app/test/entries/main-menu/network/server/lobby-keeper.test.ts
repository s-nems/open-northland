// @vitest-environment jsdom

import { formatMessage, messages } from '@open-northland/i18n';
import type { HallChatLine, RemoteRoom, RoomSummary } from '@open-northland/net-protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NetworkScreenServices } from '../../../../../src/entries/main-menu/network/services.js';
import { finishFakeFrame } from '../../../../support/fake-frames.js';
import { OGAR } from '../../account/support.js';
import {
  button,
  EU,
  enter,
  fakeConnection,
  lobby,
  NA,
  NEAR_AMERICA,
  NEAR_EUROPE,
  NICK,
  pings,
  room,
  settle,
} from '../screen-support.js';

const { network, networkRelay } = messages();
type Fake = ReturnType<typeof fakeConnection>;

const MOMENT_MS = 1000;
/** Longer than the lobby waits for anything but a relay's answer and the next round of pings. */
const FEW_SECONDS_MS = 6000;
const HALF_MINUTE_MS = 30_000;

const summary = (id: string, more: Partial<RoomSummary> = {}): RoomSummary => ({
  id,
  name: `Room ${id}`,
  state: 'lobby',
  members: ['Bjorn'],
  seats: 4,
  world: { kind: 'map', mapId: 'forest' },
  locked: false,
  playedMs: null,
  ...more,
});
const inAmerica = (one: RoomSummary): RemoteRoom => ({ relay: 'na', url: `${NA}/`, room: one });
const inEurope = (one: RoomSummary): RemoteRoom => ({ relay: 'eu', url: `${EU}/`, room: one });
const CHAT: readonly HallChatLine[] = [{ from: 'Bjorn', text: 'who plays?', at: 1 }];

/** How the relay at `url` meets each connection. */
type Host = (relay: Fake, url: string) => void;
const letsIn: Host = (relay, url) => void relay.letIn({ relay: url === EU ? 'eu' : 'na' });
const isAway: Host = (relay) => relay.link({ state: 'reconnecting' });

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', async () => {
    throw new Error('no server in this test');
  });
});
afterEach(() => {
  finishFakeFrame();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
  window.sessionStorage.clear();
  document.body.replaceChildren();
});

/** In the lobby by way of the first of `fakes`, with a room open in each region. */
async function inLobby(fakes: readonly [Fake, ...Fake[]], services: Partial<NetworkScreenServices> = {}) {
  const made = lobby(fakes, { ping: NEAR_EUROPE, ...services });
  const [first] = fakes;
  await enter(made.screen);
  await vi.waitFor(() => expect(first.listened()).toBe(true));
  await first.letIn(
    first.connection.url === EU
      ? {
          relay: 'eu',
          rooms: [summary('e')],
          remote: [inAmerica(summary('a', { locked: true }))],
          chat: CHAT,
        }
      : {
          relay: 'na',
          rooms: [summary('a', { locked: true })],
          remote: [inEurope(summary('e'))],
          chat: CHAT,
        },
  );
  made.entryTicket.mockClear();
  const find = (selector: string): HTMLElement => {
    const found = made.screen.element.querySelector<HTMLElement>(selector);
    if (found === null) throw new Error(`nothing at ${selector}`);
    return found;
  };
  const rowOf = (id: string): HTMLElement => {
    const rows = [...made.screen.element.querySelectorAll<HTMLElement>('.network-hall__room')];
    const found = rows.find((row) => row.textContent?.includes(`Room ${id}`) === true);
    if (found === undefined) throw new Error(`no room ${id}`);
    return found;
  };
  return {
    ...made,
    find,
    rowOf,
    chatField: () => find('.network-hall__chat-form input') as HTMLInputElement,
    atEntry: () => made.screen.element.classList.contains('is-entry'),
  };
}
/** The lobby as America's relay has it. */
const letIntoAmerica = (america: Fake) =>
  america.letIn({
    relay: 'na',
    rooms: [summary('a', { locked: true })],
    remote: [inEurope(summary('e'))],
    chat: [...CHAT, { from: 'Quinn', text: 'me', at: 2 }],
  });

describe('when the region of the lobby falls away', () => {
  /** In Europe's lobby, where every connection after that one is met by `host`. */
  async function inEurope(host: Host) {
    const europe = fakeConnection(EU);
    const urls: string[] = [];
    const made = await inLobby([europe], {
      connect: (url) => {
        urls.push(url);
        if (urls.length === 1) return europe.connection;
        const relay = fakeConnection(url);
        setTimeout(() => host(relay, url));
        return relay.connection;
      },
    });
    return { ...made, europe, urls: () => urls };
  }

  it('goes on in the nearest other one, under the hands of a player who types a line', async () => {
    const [europe, america] = [fakeConnection(EU), fakeConnection(NA)];
    const { screen, urls, entryTicket, chatField, rowOf, atEntry, text } = await inLobby([europe, america]);
    const row = rowOf('a');
    button(row, network.join).click();
    const password = row.querySelector('input');
    if (password === null) throw new Error('no password field');
    password.value = 'sec';
    chatField().focus();
    chatField().value = 'I am';
    europe.link({ state: 'closed', reason: 'serverRestart' });
    await settle();
    expect(atEntry()).toBe(false);
    expect(america.listened()).toBe(true);
    expect(entryTicket).toHaveBeenCalledExactlyOnceWith(NA);
    // The line waits for a relay to say it to.
    chatField().form?.requestSubmit();
    expect(chatField().value).toBe('I am');
    expect(chatField().disabled).toBe(false);
    await letIntoAmerica(america);
    expect(urls()).toEqual([EU, NA]);
    expect(europe.dispose).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(chatField());
    expect(rowOf('a')).toBe(row);
    expect([password.isConnected, password.value]).toEqual([true, 'sec']);
    expect(text()).toContain('me');
    expect(text()).not.toContain(networkRelay.reasons.serverRestart);
    chatField().form?.requestSubmit();
    expect(america.client.sayInHall).toHaveBeenCalledExactlyOnceWith('I am');
    // The room is one of the player's own relay by now.
    password.form?.requestSubmit();
    await settle();
    expect(america.client.joinRoom).toHaveBeenCalledExactlyOnceWith('a', 'sec');
    screen.dispose();
  });

  it('offers a new room no region that is gone', async () => {
    const [europe, america] = [fakeConnection(EU), fakeConnection(NA)];
    let ping = NEAR_EUROPE;
    const { screen, find } = await inLobby([europe, america], { ping: (url) => ping(url) });
    const chosen = () =>
      (find('.network-menu__create input[type="radio"]:checked') as HTMLInputElement).value;
    expect(chosen()).toBe('eu');
    ping = pings({ [NA]: 120 });
    europe.link({ state: 'closed', reason: 'serverRestart' });
    await settle();
    expect(chosen()).toBe('na');
    screen.dispose();
  });

  it('waits a few seconds for a lost link, and stays where the old relay is back first', async () => {
    const [europe, america] = [fakeConnection(EU), fakeConnection(NA)];
    const { screen, urls, atEntry, text } = await inLobby([europe, america]);
    europe.link({ state: 'reconnecting' });
    await vi.advanceTimersByTimeAsync(MOMENT_MS);
    expect(text()).toContain(network.reconnecting);
    europe.link({ state: 'ok' });
    await europe.letIn({ relay: 'eu' });
    await vi.advanceTimersByTimeAsync(FEW_SECONDS_MS);
    expect(urls()).toEqual([EU]);

    europe.link({ state: 'reconnecting' });
    await vi.advanceTimersByTimeAsync(FEW_SECONDS_MS);
    expect(urls()).toEqual([EU, NA]);
    await europe.letIn({ relay: 'eu' });
    expect(america.dispose).toHaveBeenCalledOnce();
    expect(europe.dispose).not.toHaveBeenCalled();
    expect(atEntry()).toBe(false);
    expect(text()).toContain(formatMessage(network.connected, { nick: NICK }));
    screen.dispose();
  });

  it('takes a relay that says nothing any more for lost, until it is heard again', async () => {
    const [europe, america] = [fakeConnection(EU), fakeConnection(NA)];
    const { screen, urls, chatField } = await inLobby([europe, america]);
    europe.link({ state: 'quiet' });
    chatField().value = 'I am';
    chatField().form?.requestSubmit();
    expect(europe.client.sayInHall).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(MOMENT_MS);
    europe.link({ state: 'ok' });
    chatField().form?.requestSubmit();
    expect(europe.client.sayInHall).toHaveBeenCalledExactlyOnceWith('I am');
    await vi.advanceTimersByTimeAsync(FEW_SECONDS_MS);
    expect(urls()).toEqual([EU]);
    europe.link({ state: 'quiet' });
    await vi.advanceTimersByTimeAsync(FEW_SECONDS_MS);
    expect(urls()).toEqual([EU, NA]);
    screen.dispose();
  });

  it('lets a join that is pressed meanwhile come first', async () => {
    const [europe, america, again] = [fakeConnection(EU), fakeConnection(NA), fakeConnection(NA)];
    const { screen, urls, rowOf } = await inLobby([europe, america, again]);
    europe.relay({ kind: 'rooms', rooms: [], remote: [inAmerica(summary('a'))] });
    europe.link({ state: 'closed', reason: 'serverRestart' });
    await settle();
    button(rowOf('a'), network.join).click();
    await settle();
    expect(america.dispose).toHaveBeenCalledOnce();
    expect(urls()).toEqual([EU, NA, NA]);
    await letIntoAmerica(again);
    expect(again.client.joinRoom).toHaveBeenCalledExactlyOnceWith('a', undefined);
    screen.dispose();
  });

  it('says at once that no room can be joined in the region that is gone', async () => {
    const [europe, america] = [fakeConnection(EU), fakeConnection(NA)];
    const { screen, rowOf, text } = await inLobby([europe, america]);
    europe.link({ state: 'reconnecting' });
    button(rowOf('e'), network.join).click();
    expect(text()).toContain(formatMessage(network.entry.regionSilent, { region: network.regions.eu }));
    expect(europe.client.joinRoom).not.toHaveBeenCalled();
    screen.dispose();
  });

  it('tries again while no region answers, and is back in the one that restarted', async () => {
    let host = isAway;
    const { screen, europe, urls, atEntry, text } = await inEurope((relay, url) => host(relay, url));
    europe.link({ state: 'closed', reason: 'serverRestart' });
    await vi.advanceTimersByTimeAsync(MOMENT_MS);
    expect([atEntry(), urls()]).toEqual([false, [EU, NA]]);
    host = letsIn;
    await vi.advanceTimersByTimeAsync(FEW_SECONDS_MS);
    expect([atEntry(), urls()]).toEqual([false, [EU, NA, EU]]);
    expect(text()).toContain(formatMessage(network.connected, { nick: NICK }));
    expect(text()).not.toContain(networkRelay.reasons.serverRestart);
    screen.dispose();
  });

  it('waits for a relay that restarted and has yet to hear from the accounts server', async () => {
    const isEarly: Host = (relay) => relay.link({ state: 'closed', reason: 'accountsUnreachable' });
    let host = isEarly;
    const { screen, europe, atEntry, text } = await inEurope((relay, url) => host(relay, url));
    europe.link({ state: 'closed', reason: 'accountsUnreachable' });
    await vi.advanceTimersByTimeAsync(MOMENT_MS);
    expect(atEntry()).toBe(false);
    host = letsIn;
    await vi.advanceTimersByTimeAsync(FEW_SECONDS_MS);
    expect(atEntry()).toBe(false);
    expect(text()).toContain(formatMessage(network.connected, { nick: NICK }));
    screen.dispose();
  });

  it('takes the player to the entry with the reason only when no region was there for a while', async () => {
    const { screen, europe, atEntry, text, chatField } = await inEurope(isAway);
    chatField().value = 'I am';
    europe.link({ state: 'closed', reason: 'serverRestart' });
    await vi.advanceTimersByTimeAsync(FEW_SECONDS_MS);
    expect(atEntry()).toBe(false);
    await vi.advanceTimersByTimeAsync(HALF_MINUTE_MS);
    expect(atEntry()).toBe(true);
    expect(text()).toContain(networkRelay.reasons.serverRestart);
    expect(button(screen.element, network.entry.enter).disabled).toBe(false);
    screen.dispose();
  });

  it("stands a short failure of the player's own line, with every region gone at once", async () => {
    const [europe, america, again] = [fakeConnection(EU), fakeConnection(NA), fakeConnection(NA)];
    const { screen, urls, atEntry, text } = await inLobby([europe, america, again]);
    europe.link({ state: 'reconnecting' });
    await vi.advanceTimersByTimeAsync(FEW_SECONDS_MS);
    america.link({ state: 'reconnecting' });
    await vi.advanceTimersByTimeAsync(FEW_SECONDS_MS);
    expect(atEntry()).toBe(false);
    await europe.letIn({ relay: 'eu' });
    await vi.advanceTimersByTimeAsync(HALF_MINUTE_MS);
    expect(atEntry()).toBe(false);
    expect(urls()).toEqual([EU, NA]);

    europe.link({ state: 'reconnecting' });
    await vi.advanceTimersByTimeAsync(FEW_SECONDS_MS);
    again.link({ state: 'reconnecting' });
    await vi.advanceTimersByTimeAsync(HALF_MINUTE_MS);
    expect(atEntry()).toBe(true);
    expect(text()).toContain(network.entry.noRegion);
    screen.dispose();
  });

  it('tries the relay that is back and wants a ticket before it says that no region answers', async () => {
    const [europe, america, back] = [fakeConnection(EU), fakeConnection(NA), fakeConnection(EU)];
    const { screen, urls, atEntry, text } = await inLobby([europe, america, back]);
    // A computer that woke up: its line is not there yet, and the relay forgot it meanwhile.
    europe.link({ state: 'reconnecting' });
    await vi.advanceTimersByTimeAsync(FEW_SECONDS_MS);
    america.link({ state: 'reconnecting' });
    await settle();
    europe.relay({ kind: 'error', reason: { code: 'ticketRequired' } });
    europe.link({ state: 'closed', reason: 'ticketRequired' });
    await vi.advanceTimersByTimeAsync(FEW_SECONDS_MS);
    expect(atEntry()).toBe(false);
    expect(urls()).toEqual([EU, NA, EU]);
    await back.letIn({ relay: 'eu' });
    expect(atEntry()).toBe(false);
    expect(text()).not.toContain(networkRelay.reasons.ticketRequired);
    expect(europe.dispose).toHaveBeenCalledOnce();
    screen.dispose();
  });

  it('asks again for a ticket the accounts server does not give, as long as it waits for a lost line', async () => {
    const { errors } = messages().account;
    const [europe, ...more] = [EU, EU, EU, EU, EU].map((url) => fakeConnection(url));
    if (europe === undefined) throw new Error('no relay');
    const [, second, third] = more;
    let away = true;
    const noTicket = { ok: false, text: errors.unreachable, signedOut: false, relayUnknown: false } as const;
    const { screen, urls, entryTicket, atEntry, text } = await inLobby([europe, ...more]);
    const given = entryTicket.getMockImplementation();
    entryTicket.mockImplementation(async (address) =>
      away || given === undefined ? noTicket : given(address),
    );
    const forget = async (relay: Fake | undefined): Promise<void> => {
      relay?.link({ state: 'closed', reason: 'ticketRequired' });
      await settle();
    };
    await forget(europe);
    await forget(more[0]);
    expect(atEntry()).toBe(false);
    away = false;
    await vi.advanceTimersByTimeAsync(FEW_SECONDS_MS);
    await second?.letIn({ relay: 'eu' });
    expect([atEntry(), urls().length]).toEqual([false, 3]);
    expect(text()).toContain(formatMessage(network.connected, { nick: NICK }));

    away = true;
    await vi.advanceTimersByTimeAsync(HALF_MINUTE_MS);
    await forget(second);
    await forget(third);
    expect(atEntry()).toBe(false);
    await vi.advanceTimersByTimeAsync(HALF_MINUTE_MS);
    await forget(more[3]);
    expect(atEntry()).toBe(true);
    expect(text()).toContain(errors.unreachable);
    screen.dispose();
  });

  it('goes nowhere when another page took over the player', async () => {
    const europe = fakeConnection(EU);
    const { screen, urls, atEntry, text } = await inLobby([europe]);
    europe.link({ state: 'closed', reason: 'replaced' });
    await vi.advanceTimersByTimeAsync(FEW_SECONDS_MS);
    expect(urls()).toEqual([EU]);
    expect(atEntry()).toBe(true);
    expect(text()).toContain(networkRelay.reasons.replaced);
    screen.dispose();
  });

  it('comes to the lobby of another one from a room that ended with it, and says why', async () => {
    const [europe, america] = [fakeConnection(EU), fakeConnection(NA)];
    const { screen, atEntry, text } = await inLobby([europe, america]);
    europe.relay({ kind: 'room', room: room('lobby') });
    europe.link({ state: 'closed', reason: 'serverRestart' });
    await settle();
    expect(screen.element.querySelector('.network-room')).toBeNull();
    await letIntoAmerica(america);
    expect(atEntry()).toBe(false);
    expect(text()).toContain(networkRelay.reasons.serverRestart);
    screen.dispose();
  });

  it('says once why the room and every region with it are gone', async () => {
    const { screen, europe, atEntry, text } = await inEurope(isAway);
    europe.relay({ kind: 'room', room: room('lobby') });
    europe.link({ state: 'closed', reason: 'serverRestart' });
    await vi.advanceTimersByTimeAsync(HALF_MINUTE_MS);
    expect(atEntry()).toBe(true);
    expect(text().split(networkRelay.reasons.serverRestart)).toHaveLength(2);
    screen.dispose();
  });
});

describe('after a room in a far region', () => {
  /** Out of a room in America, with Europe nearer by what `ping` says. */
  async function backInLobby(next: readonly Fake[], ping: NetworkScreenServices['ping']) {
    const america = fakeConnection(NA);
    // By America first, whose ping was the better one then.
    let measured = NEAR_AMERICA;
    const made = await inLobby([america, ...next], { ping: (url) => measured(url) });
    measured = ping;
    america.relay({ kind: 'room', room: room('lobby') });
    await vi.advanceTimersByTimeAsync(HALF_MINUTE_MS);
    america.relay({ kind: 'left' });
    await settle();
    return { ...made, america };
  }

  it('goes home to the nearest one after a few seconds, unseen but for the region of the player', async () => {
    const europe = fakeConnection(EU);
    const { screen, urls, entryTicket, america, chatField, text, find } = await backInLobby(
      [europe],
      NEAR_EUROPE,
    );
    chatField().value = 'I am';
    chatField().focus();
    expect(urls()).toEqual([NA]);
    await vi.advanceTimersByTimeAsync(FEW_SECONDS_MS);
    expect(urls()).toEqual([NA, EU]);
    expect(entryTicket).toHaveBeenCalledExactlyOnceWith(EU);
    expect(america.dispose).not.toHaveBeenCalled();
    const before = find('.network-menu__browser > :nth-child(2)').textContent;
    await europe.letIn({ relay: 'eu', online: [{ nick: OGAR.name, room: null }], chat: CHAT });
    expect(america.dispose).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(chatField());
    expect(chatField().value).toBe('I am');
    expect(find('.network-menu__browser > :nth-child(2)').textContent).toBe(before);
    expect(find('.is-self').textContent).toContain(network.regions.eu);
    expect(text()).toContain('who plays?');
    screen.dispose();
  });

  it('stays while the player does something, and goes on with what is under way', async () => {
    const europe = fakeConnection(EU);
    const { screen, urls, america, chatField } = await backInLobby([europe], NEAR_EUROPE);
    for (let second = 0; second < 10; second++) {
      await vi.advanceTimersByTimeAsync(MOMENT_MS);
      chatField().dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    }
    expect(urls()).toEqual([NA]);
    await vi.advanceTimersByTimeAsync(FEW_SECONDS_MS);
    expect(urls()).toEqual([NA, EU]);
    chatField().focus();
    chatField().value = 'I am';
    chatField().dispatchEvent(new KeyboardEvent('keydown', { key: 'm', bubbles: true }));
    await europe.letIn({ relay: 'eu' });
    expect(america.dispose).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(chatField());
    expect(chatField().value).toBe('I am');
    screen.dispose();
  });

  it('stays while the password of a room is asked for', async () => {
    const { screen, urls, rowOf } = await backInLobby([fakeConnection(EU)], NEAR_EUROPE);
    button(rowOf('a'), network.join).click();
    await vi.advanceTimersByTimeAsync(3 * FEW_SECONDS_MS);
    expect(urls()).toEqual([NA]);
    const field = rowOf('a').querySelector('input');
    field?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await vi.advanceTimersByTimeAsync(2 * FEW_SECONDS_MS);
    expect(urls()).toEqual([NA, EU]);
    screen.dispose();
  });

  it('stays for a small gain in ping', async () => {
    const { screen, urls } = await backInLobby([], pings({ [EU]: 60, [NA]: 90 }));
    await vi.advanceTimersByTimeAsync(2 * HALF_MINUTE_MS);
    expect(urls()).toEqual([NA]);
    screen.dispose();
  });

  it('says nothing of a way home that failed, and tries again with the next round of pings', async () => {
    const [europe, again] = [fakeConnection(EU), fakeConnection(EU)];
    const { screen, urls, text, atEntry } = await backInLobby([europe, again], NEAR_EUROPE);
    await vi.advanceTimersByTimeAsync(FEW_SECONDS_MS);
    const before = text();
    europe.link({ state: 'closed', reason: 'accountsUnreachable' });
    await settle();
    expect(atEntry()).toBe(false);
    expect(text()).toBe(before);
    await vi.advanceTimersByTimeAsync(HALF_MINUTE_MS - 2 * MOMENT_MS);
    expect(urls()).toEqual([NA, EU]);
    await vi.advanceTimersByTimeAsync(2 * MOMENT_MS);
    expect(urls()).toEqual([NA, EU, EU]);
    screen.dispose();
  });
});

describe('what the trips cost', () => {
  const MINUTE_MS = 60_000;
  const MINUTES = 10;
  /** Of the 60 tickets an account gets in ten minutes, on all its pages. */
  const FEW_TICKETS = 20;
  const FEW_A_MINUTE = 10;
  const A_WHILE_MS = 2 * MOMENT_MS;

  const dropsAfter =
    (report: Parameters<Fake['link']>[0]): Host =>
    (relay, url) => {
      letsIn(relay, url);
      setTimeout(() => relay.link(report), A_WHILE_MS);
    };
  const refuses: Host = (relay) => relay.link({ state: 'closed', reason: 'protocolUnsupported' });
  const nearestOnly =
    (host: Host): Host =>
    (relay, url) =>
      (url === EU ? host : letsIn)(relay, url);

  /** Ten minutes in the lobby of relays that do as `host`; `eachSecond` is what the player does. */
  async function tenMinutes(
    host: Host,
    {
      ping = NEAR_EUROPE,
      answersAfter = MOMENT_MS,
      eachSecond = (_screen: HTMLElement): void => undefined,
    } = {},
  ) {
    const trips: { readonly url: string; readonly at: number }[] = [];
    const { screen, entryTicket } = lobby([], {
      ping,
      connect: (url) => {
        const relay = fakeConnection(url);
        trips.push({ url, at: performance.now() });
        setTimeout(() => {
          if (relay.listened()) host(relay, url);
        }, answersAfter);
        return relay.connection;
      },
    });
    await enter(screen);
    for (let at = 0; at < MINUTES * MINUTE_MS; at += MOMENT_MS) {
      await vi.advanceTimersByTimeAsync(MOMENT_MS);
      eachSecond(screen.element);
    }
    const atEntry = screen.element.classList.contains('is-entry');
    screen.dispose();
    const inAMinute = trips.map(
      ({ at }) => trips.filter((one) => one.at >= at && one.at < at + MINUTE_MS).length,
    );
    return { trips, tickets: entryTicket.mock.calls.length, busiest: Math.max(...inAMinute), atEntry };
  }

  it.each<[string, Host]>([
    [
      'the nearest closes on whom it let in',
      nearestOnly(dropsAfter({ state: 'closed', reason: 'serverRestart' })),
    ],
    ['the nearest loses whom it let in', nearestOnly(dropsAfter({ state: 'reconnecting' }))],
    ['each closes on whom it let in', dropsAfter({ state: 'closed', reason: 'serverRestart' })],
    ['each loses whom it let in', dropsAfter({ state: 'reconnecting' })],
    ['the nearest lets nobody in', nearestOnly(refuses)],
  ])('stays small where %s', async (_what, host) => {
    const { tickets, busiest, atEntry } = await tenMinutes(host);
    expect(atEntry).toBe(false);
    expect(tickets).toBeLessThanOrEqual(FEW_TICKETS);
    expect(busiest).toBeLessThanOrEqual(FEW_A_MINUTE);
  });

  it('grows the time before a region that dropped the player is home again', async () => {
    const { trips } = await tenMinutes(nearestOnly(dropsAfter({ state: 'closed', reason: 'serverRestart' })));
    const home = trips.filter(({ url }) => url === EU).map(({ at }) => at);
    const gaps = home.slice(1).map((at, trip) => at - (home[trip] ?? 0));
    expect(gaps.length).toBeGreaterThan(1);
    expect(gaps[0]).toBeGreaterThanOrEqual(HALF_MINUTE_MS);
    expect(gaps).toEqual([...gaps].sort((a, b) => a - b));
    expect(new Set(gaps).size).toBe(gaps.length);
  });

  it('is one ticket for a player who writes a line now and then on a slow way home', async () => {
    let second = 0;
    let ping = NEAR_AMERICA;
    const { trips } = await tenMinutes(letsIn, {
      ping: (url) => ping(url),
      answersAfter: 3 * MOMENT_MS,
      eachSecond(screen) {
        second++;
        if (second === 10) ping = NEAR_EUROPE;
        if (second % 7 !== 0) return;
        const field = screen.querySelector('.network-hall__chat-form input');
        field?.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
      },
    });
    expect(trips.map(({ url }) => url)).toEqual([NA, EU]);
  });

  it('is nothing once the screen is closed', async () => {
    const [america, again] = [fakeConnection(NA), fakeConnection(NA)];
    let ping = NEAR_AMERICA;
    const { screen, urls } = await inLobby([america, again], { ping: (url) => ping(url) });
    ping = NEAR_EUROPE;
    america.relay({ kind: 'room', room: room('lobby') });
    await vi.advanceTimersByTimeAsync(HALF_MINUTE_MS);
    america.relay({ kind: 'left' });
    america.link({ state: 'reconnecting' });
    await vi.advanceTimersByTimeAsync(MOMENT_MS);
    america.link({ state: 'closed', reason: 'ticketRequired' });
    await settle();
    await again.letIn({ relay: 'na' });
    screen.dispose();
    await vi.advanceTimersByTimeAsync(MINUTE_MS);
    expect(urls()).toEqual([NA, NA]);
  });
});
