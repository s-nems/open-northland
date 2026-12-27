// @vitest-environment jsdom

import { RankedApi } from '@open-northland/client-shell/api/ranked';
import { formatMessage, messages } from '@open-northland/i18n';
import type { RoomSummary, ServerMessage } from '@open-northland/net-protocol';
import { describe, expect, it, vi } from 'vitest';
import { ticketFor } from '../../../../src/entries/main-menu/network/ranked/ticket.js';
import type { NetworkScreenServices } from '../../../../src/entries/main-menu/network/services.js';
import { OGAR, ok, playerOver, refuse } from '../account/support.js';
import { duel, NICK, rankedSummary, room, roomSummary } from './rooms.js';
import {
  assetsWith,
  button,
  connectedScreen,
  connecting,
  EU,
  enterByNick,
  type FakeConnection,
  fakeConnection,
  freshPage,
  lobby,
  NA,
  NEAR_EUROPE,
  offerForest,
  offering,
  POOL,
  reached,
  roomIn,
  settle,
} from './screen-support.js';

const { account, network, networkRanked, networkRelay } = messages();
const americaSilent = formatMessage(network.entry.regionSilent, { region: network.regions.na });
freshPage();

/** The dialog of a new room, opened from the lobby. */
function newRoom(within: ParentNode) {
  button(within, network.newRoom).click();
  const dialog = document.querySelector<HTMLElement>('.network-new-room');
  if (dialog === null) throw new Error('no dialog of a new room');
  return { dialog, submit: button(dialog, network.create) };
}
/** The field of the password a locked room asks for. */
function passwordField(): HTMLInputElement {
  const input = document.querySelector<HTMLInputElement>('.network-dialog input[type="password"]');
  if (input === null) throw new Error('no password field');
  return input;
}

it('asks the relay for one room however often Create is pressed, and for another after a refusal', async () => {
  offerForest();
  const fake = fakeConnection();
  const screen = await connectedScreen(fake, vi.fn());
  const { submit } = newRoom(screen.element);
  await vi.waitFor(() => expect(submit.disabled).toBe(false));

  submit.click();
  await vi.waitFor(() => expect(fake.client.createRoom).toHaveBeenCalledOnce());
  await settle();
  expect(submit.disabled).toBe(true);

  fake.relay({ kind: 'rejected', of: 'createRoom', reason: { code: 'retryTooSoon' } });
  expect(submit.disabled).toBe(false);
  expect(submit.isConnected).toBe(true);
  screen.dispose();
});

it('takes a room back that is cancelled, before the relay is asked and after', async () => {
  offerForest();
  const fake = fakeConnection();
  const leaveRoom = vi.fn();
  Object.assign(fake.client, { leaveRoom });
  const screen = await connectedScreen(fake, vi.fn());
  const cancel = (dialog: HTMLElement): void => button(dialog, network.cancel).click();

  const early = newRoom(screen.element);
  early.submit.click();
  cancel(early.dialog);
  await settle();
  expect(fake.client.createRoom).not.toHaveBeenCalled();

  const late = newRoom(screen.element);
  late.submit.click();
  await vi.waitFor(() => expect(fake.client.createRoom).toHaveBeenCalledOnce());
  cancel(late.dialog);
  expect(button(screen.element, network.newRoom).disabled).toBe(true);
  fake.relay({ kind: 'room', room: room('lobby') });
  expect(leaveRoom).toHaveBeenCalledOnce();
  expect(screen.element.querySelector('.network-room')).toBeNull();
  fake.relay({ kind: 'left' });
  expect(button(screen.element, network.newRoom).disabled).toBe(false);

  const refused = newRoom(screen.element);
  refused.submit.click();
  await vi.waitFor(() => expect(fake.client.createRoom).toHaveBeenCalledTimes(2));
  cancel(refused.dialog);
  fake.relay({ kind: 'rejected', of: 'createRoom', reason: { code: 'relayFull', rooms: 64 } });
  expect(screen.element.querySelector('.network-notice')?.textContent).toBe('');
  expect(button(screen.element, network.newRoom).disabled).toBe(false);
  screen.dispose();
});

it('makes a ranked room with the ticket of this relay, and says a refused one without asking the relay', async () => {
  const fake = fakeConnection(EU);
  const ticket = vi
    .fn<NetworkScreenServices['ticket']>()
    .mockResolvedValueOnce({ ok: false, text: networkRanked.entering.banned })
    .mockResolvedValueOnce({ ok: true, ticket: 'a.b' });
  const screen = await connectedScreen(fake, vi.fn(), { ticket, ranked: offering(POOL) });
  // Nobody waits for an opponent, so the way into a ranked game is a room of one's own.
  button(screen.element, networkRanked.own.play).click();
  const submit = button(document, network.create);
  submit.click();
  await vi.waitFor(() => expect(screen.element.textContent).toContain(networkRanked.entering.banned));
  expect(fake.client.createRankedRoom).not.toHaveBeenCalled();
  await vi.waitFor(() => expect(submit.disabled).toBe(false));
  submit.click();
  await vi.waitFor(() =>
    expect(fake.client.createRankedRoom).toHaveBeenCalledExactlyOnceWith({
      name: networkRanked.create.defaultName,
      ticket: 'a.b',
    }),
  );
  expect(ticket).toHaveBeenLastCalledWith(EU, undefined);
  screen.dispose();
});

it('goes to the relay a ranked room is on with a ticket for it, and joins there with the typed password', async () => {
  const here = fakeConnection(EU);
  const there = fakeConnection(NA);
  const connect = connecting(here, there);
  const ticket = vi.fn<NetworkScreenServices['ticket']>(async () => ({ ok: true, ticket: 'a.b' }));
  const screen = await connectedScreen(here, vi.fn(), { connect, ticket, ranked: offering(POOL) });
  here.relay({ kind: 'welcome', nick: NICK, relay: 'eu' } as ServerMessage);
  const remote = roomIn('na', rankedSummary('r9', { locked: true }));
  here.relay({ kind: 'rooms', rooms: [rankedSummary('r1', { members: ['A', 'B'] })], remote: [remote] });
  const list = screen.element.querySelector('.network-cards');
  if (list === null) throw new Error('no games');
  expect(list.textContent).toContain(network.regions.na);
  // The full room beside it is not to be joined.
  expect(button(list, networkRanked.full).disabled).toBe(true);
  button(list, network.play).click();
  const input = passwordField();
  input.value = 'secret';
  input.form?.requestSubmit();
  await reached(there);
  expect(connect.mock.calls.map(([url]) => url)).toEqual([EU, NA]);
  expect(ticket).toHaveBeenCalledExactlyOnceWith(NA, undefined);
  await there.letIn({ relay: 'na', rooms: [remote.room] });
  expect(here.dispose).toHaveBeenCalledOnce();
  expect(there.client.joinRoom).toHaveBeenCalledExactlyOnceWith('r9', 'secret', 'a.b');
  // The room is this relay's own now, and its refusal still finds the field.
  there.relay({ kind: 'rejected', of: 'joinRoom', reason: { code: 'wrongPassword' } });
  expect(input.isConnected).toBe(true);
  expect(input.closest('form')?.textContent).toContain(account.errors.wrongPassword);
  screen.dispose();
});

it('leaves the room of a finished match the other relay still kept for the player, and joins after it', async () => {
  const here = fakeConnection(EU);
  const there = fakeConnection(NA);
  const screen = await connectedScreen(here, vi.fn(), {
    connect: connecting(here, there),
    ticket: async () => ({ ok: true, ticket: 'a.b' }),
    ranked: offering(POOL),
  });
  const remote = roomIn('na', rankedSummary('r9'));
  here.relay({ kind: 'rooms', rooms: [], remote: [remote] });
  // Somebody waits, so the player joins them.
  button(screen.element, networkRanked.own.play).click();
  await reached(there);
  const over = { ...duel('decided'), id: 'old' };
  await there.letIn({ kept: over });
  expect(there.client.leaveRoom).toHaveBeenCalledOnce();
  expect(there.client.joinRoom).not.toHaveBeenCalled();
  there.relay({ kind: 'room', room: over });
  expect(screen.element.querySelector('.network-ranked')).toBeNull();
  there.relay({ kind: 'left' });
  expect(there.client.joinRoom).toHaveBeenCalledExactlyOnceWith('r9', undefined, 'a.b');
  screen.dispose();
});

it('says that the sign-in ended where a ranked room is asked for', async () => {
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
  await reached(america);
  await america.letIn({ relay: 'na', rooms: [rankedSummary('r9')] });
  button(screen.element, network.play).click();
  await vi.waitFor(() => expect(text()).toContain(account.create));
  expect(text()).toContain(account.errors.signedOut);
  screen.dispose();
});

describe('from the lobby of one region', () => {
  /** In the hall of Europe, with `one` open in America. */
  async function inEurope(
    one: RoomSummary,
    fakes: readonly FakeConnection[],
    services: Partial<NetworkScreenServices> = {},
  ) {
    const europe = fakeConnection(EU);
    const made = lobby([europe, ...fakes], { ping: NEAR_EUROPE, ...services });
    if (services.account !== undefined) await enterByNick(made.screen);
    await reached(europe);
    await europe.letIn({ remote: [roomIn('na', one)] });
    made.entryTicket.mockClear();
    return { ...made, europe };
  }

  it('joins an ordinary room of another one, with its password', async () => {
    const america = fakeConnection(NA);
    const { screen, europe, urls, entryTicket } = await inEurope(roomSummary('r9', { locked: true }), [
      america,
    ]);
    button(screen.element, network.join).click();
    const input = passwordField();
    input.value = 'secret';
    input.form?.requestSubmit();
    await reached(america);
    expect(europe.client.joinRoom).not.toHaveBeenCalled();
    expect(entryTicket).toHaveBeenCalledExactlyOnceWith(NA);
    // The page behind the dialog is out of the player's sight.
    expect(input.form?.textContent).toContain(
      formatMessage(network.entry.moving, { region: network.regions.na }),
    );
    expect(europe.dispose).not.toHaveBeenCalled();
    await america.letIn();
    expect(europe.dispose).toHaveBeenCalledOnce();
    expect(america.client.joinRoom).toHaveBeenCalledExactlyOnceWith('r9', 'secret');
    america.relay({ kind: 'room', room: room('lobby') });
    expect(screen.element.querySelector('.network-room')?.textContent).toContain(network.regions.na);
    america.relay({ kind: 'left' });
    expect(urls()).toEqual([EU, NA]);
    expect(button(screen.element, network.newRoom).disabled).toBe(false);
    screen.dispose();
  });

  it('never leaves its own while the other one does not answer', async () => {
    const america = fakeConnection(NA);
    const { screen, europe, urls, entryTicket, text } = await inEurope(roomSummary('r9'), [america]);
    button(screen.element, network.join).click();
    await reached(america);
    america.link({ state: 'reconnecting' });
    await settle();
    expect(urls()).toEqual([EU, NA]);
    expect(entryTicket).toHaveBeenCalledExactlyOnceWith(NA);
    expect(screen.element.querySelector('.network-hall')?.closest('[hidden]')).toBeNull();
    expect(text()).toContain(americaSilent);
    expect(america.client.joinRoom).not.toHaveBeenCalled();
    expect(europe.client.joinRoom).not.toHaveBeenCalled();
    expect(europe.dispose).not.toHaveBeenCalled();
    expect(button(screen.element, network.join).disabled).toBe(false);
    screen.dispose();
  });

  it('says beside the password that the other one does not answer', async () => {
    const america = fakeConnection(NA);
    const { screen } = await inEurope(roomSummary('r9', { locked: true }), [america]);
    button(screen.element, network.join).click();
    const input = passwordField();
    input.value = 'secret';
    input.form?.requestSubmit();
    await reached(america);
    america.link({ state: 'reconnecting' });
    await settle();
    expect(input.form?.textContent).toContain(americaSilent);
    screen.dispose();
  });

  it('hears of a chat line refused behind it, and stays on the way all the same', async () => {
    const america = fakeConnection(NA);
    const { screen, europe, text } = await inEurope(roomSummary('r9'), [america]);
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
    const { screen, connect, europe, text } = await inEurope(roomSummary('r9'), [america], {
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
    const { screen, urls, entryTicket } = await inEurope(roomSummary('r9'), [late, america]);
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
    const { screen, connect, entryTicket } = await inEurope(roomSummary('r9'), [america], {
      account: () => nobody,
    });
    button(screen.element, network.join).click();
    await reached(america);
    expect(connect.mock.calls).toEqual([
      [EU, { nick: NICK, account: null }],
      [NA, { nick: NICK, account: null }],
    ]);
    expect(entryTicket).not.toHaveBeenCalled();
    screen.dispose();
  });

  it('asks for both tickets of a ranked room at once', async () => {
    const america = fakeConnection(NA);
    let giveTicket: (ticket: string) => void = () => undefined;
    const ticket: NetworkScreenServices['ticket'] = () =>
      new Promise((resolve) => {
        giveTicket = (one) => resolve({ ok: true, ticket: one });
      });
    const { screen, entryTicket } = await inEurope(rankedSummary('r9'), [america], { ticket });
    button(screen.element, network.play).click();
    // The first is still under way.
    expect(entryTicket).toHaveBeenCalledExactlyOnceWith(NA);
    giveTicket('a.b');
    await reached(america);
    await america.letIn();
    expect(america.client.joinRoom).toHaveBeenCalledExactlyOnceWith('r9', undefined, 'a.b');
    screen.dispose();
  });

  describe('a new room', () => {
    /** The dialog of a new room, filled in for one in America. */
    async function filledIn(fakes: readonly FakeConnection[], services: Partial<NetworkScreenServices> = {}) {
      offerForest();
      const made = await inEurope(roomSummary('r9'), fakes, services);
      const { dialog, submit } = newRoom(made.screen.element);
      const [name, password] = dialog.querySelectorAll<HTMLInputElement>('.network-input');
      const america = dialog.querySelector<HTMLInputElement>('input[value="na"]');
      if (name === undefined || password === undefined || america === null) throw new Error('no fields');
      name.value = 'Raid';
      dialog.querySelector<HTMLButtonElement>('[role="switch"]')?.click();
      password.value = 'secret';
      await vi.waitFor(() => expect(america.disabled).toBe(false));
      america.click();
      return { ...made, submit, name, password };
    }

    it('is made in the region chosen for it, its map given to the connection there', async () => {
      const america = fakeConnection(NA);
      const prepared: unknown[] = [];
      const { screen, europe, submit, text } = await filledIn([america], {
        assets: ((client: unknown) =>
          assetsWith({ prepare: vi.fn(() => prepared.push(client)) })(
            ...([] as unknown as Parameters<NetworkScreenServices['assets']>),
          )) as NetworkScreenServices['assets'],
      });
      submit.click();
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

    it('leaves the player where they were, and the dialog as they filled it in, when the region is silent', async () => {
      const america = fakeConnection(NA);
      const { screen, europe, submit, name, password, text } = await filledIn([america]);
      submit.click();
      await reached(america);
      america.link({ state: 'closed' });
      await settle();
      expect(text()).toContain(networkRelay.closedPlain);
      expect(europe.client.createRoom).not.toHaveBeenCalled();
      expect([name.value, password.value]).toEqual(['Raid', 'secret']);
      await vi.waitFor(() => expect([submit.isConnected, submit.disabled]).toEqual([true, false]));
      screen.dispose();
    });
  });
});
