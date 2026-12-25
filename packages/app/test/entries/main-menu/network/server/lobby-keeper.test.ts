// @vitest-environment jsdom

import { formatMessage, messages } from '@open-northland/i18n';
import type { HallChatLine, RemoteRoom, RoomSummary } from '@open-northland/net-protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NetworkScreenServices } from '../../../../../src/entries/main-menu/network/index.js';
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

beforeEach(() => {
  vi.useFakeTimers();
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

  it('takes the player to the entry with the reason only when no region is left', async () => {
    const [europe, america] = [fakeConnection(EU), fakeConnection(NA)];
    const { screen, atEntry, text, chatField } = await inLobby([europe, america]);
    chatField().value = 'I am';
    europe.link({ state: 'closed', reason: 'serverRestart' });
    await settle();
    america.link({ state: 'reconnecting' });
    await settle();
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
    const [europe, america] = [fakeConnection(EU), fakeConnection(NA)];
    const { screen, atEntry, text } = await inLobby([europe, america]);
    europe.relay({ kind: 'room', room: room('lobby') });
    europe.link({ state: 'closed', reason: 'serverRestart' });
    await settle();
    america.link({ state: 'reconnecting' });
    await settle();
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

  it('stays while the player does something', async () => {
    const europe = fakeConnection(EU);
    const { screen, urls, chatField } = await backInLobby([europe], NEAR_EUROPE);
    for (let second = 0; second < 10; second++) {
      await vi.advanceTimersByTimeAsync(MOMENT_MS);
      chatField().dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    }
    expect(urls()).toEqual([NA]);
    await vi.advanceTimersByTimeAsync(FEW_SECONDS_MS);
    expect(urls()).toEqual([NA, EU]);
    // Not even under way.
    chatField().dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    await settle();
    expect(europe.dispose).toHaveBeenCalledOnce();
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
    await vi.advanceTimersByTimeAsync(HALF_MINUTE_MS - MOMENT_MS);
    expect(urls()).toEqual([NA, EU]);
    await vi.advanceTimersByTimeAsync(2 * MOMENT_MS);
    expect(urls()).toEqual([NA, EU, EU]);
    screen.dispose();
  });
});
