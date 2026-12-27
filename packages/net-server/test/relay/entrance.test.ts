import { PROTOCOL_VERSION } from '@open-northland/net-protocol';
import { describe, expect, it } from 'vitest';
import { ADMISSION_KEPT_MS } from '../../src/relay/entrance.js';
import { HALL_REFRESH_MS } from '../../src/relay/hall/board.js';
import { SEATS, SETTINGS, stage, TOKEN_A, TOKEN_B, TOKEN_C } from '../support/message-stage.js';
import { FakeOfficialHost } from '../support/official-host.js';

const LOADED = { kind: 'loaded', tick: 0, world: 0 } as const;

/** An official relay whose accounts server has accounts. */
function official(accounts: boolean | null = true) {
  const host = new FakeOfficialHost();
  host.accounts = accounts;
  const s = stage(true, undefined, { official: host });
  /** Says hello as `nick`, with a ticket of `account` when named. */
  const come = (token: string, nick: string, account?: string) => {
    const peer = s.peer();
    const ticket = account === undefined ? {} : { ticket: host.ticket(account) };
    peer.send({ kind: 'hello', protocol: PROTOCOL_VERSION, token, nick, ...ticket });
    return peer;
  };
  return { ...s, host, come };
}

describe('the way onto an official relay', () => {
  it('is by an account, whose name is the nick', () => {
    const { come } = official();
    const nameless = come(TOKEN_A, 'Ania');
    expect(nameless.last('error')?.reason).toEqual({ code: 'ticketRequired' });
    expect(nameless.closed()).toBe('ticketRequired');
    expect(nameless.of('welcome')).toEqual([]);
    expect(come(TOKEN_A, 'Somebody', 'Ania').last('welcome')).toMatchObject({ nick: 'Ania', relay: 'eu' });
  });

  it('is shut to a ticket that proves nothing, and to one used before', () => {
    const { come, peer, host } = official();
    const hello = { kind: 'hello', protocol: PROTOCOL_VERSION, nick: 'Ania' } as const;
    const forged = peer();
    forged.send({ ...hello, token: TOKEN_A, ticket: 'a.b' });
    expect(forged.closed()).toBe('ticketInvalid');
    const ticket = host.ticket('Ania');
    const first = peer();
    first.send({ ...hello, token: TOKEN_A, ticket });
    const second = peer();
    second.send({ ...hello, token: TOKEN_B, ticket });
    expect(second.closed()).toBe('ticketUsed');
    expect(first.closed()).toBeNull();
    // The same ticket on the token it let in is only a hello sent again.
    const again = peer();
    again.send({ ...hello, token: TOKEN_A, ticket });
    expect(again.last('welcome')?.nick).toBe('Ania');
    expect(come(TOKEN_C, 'Celina').closed()).toBe('ticketRequired');
  });

  it('needs no other ticket for a while after a lost link, and then it does', () => {
    const { come, relay, advance } = official();
    const a = come(TOKEN_A, 'Ania', 'Ania');
    relay.disconnect(a.handle);
    advance(ADMISSION_KEPT_MS - 1);
    const back = come(TOKEN_A, 'Another nick');
    expect(back.last('welcome')?.nick).toBe('Ania');
    relay.disconnect(back.handle);
    advance(ADMISSION_KEPT_MS);
    expect(come(TOKEN_A, 'Ania').closed()).toBe('ticketRequired');
  });

  it('leads back into a started game however long the player was away', () => {
    const { come, relay, advance } = official();
    const [a, b] = [come(TOKEN_A, 'Ania', 'Ania'), come(TOKEN_B, 'Bartek', 'Bartek')];
    a.send({ kind: 'createRoom', settings: SETTINGS, seats: SEATS });
    b.send({ kind: 'joinRoom', roomId: a.last('room')?.room.id });
    for (const [player, peer] of [a, b].entries()) {
      peer.send({ kind: 'claimSeat', player });
      peer.send({ kind: 'setReady', ready: true });
    }
    a.send({ kind: 'start' });
    for (const peer of [a, b]) peer.send(LOADED);
    relay.disconnect(b.handle);
    advance(2 * ADMISSION_KEPT_MS);
    const back = come(TOKEN_B, 'Bartek');
    expect(back.last('room')?.room).toMatchObject({ state: 'running' });
    back.send({ kind: 'leaveRoom' });
    advance(HALL_REFRESH_MS);
    expect(relay.hall.accounts()).toContain('account-bartek');
  });

  it('lets one account in twice, the second under a nick with a number', () => {
    const { come, relay, advance } = official();
    const [first, twin] = [come(TOKEN_A, 'Ania', 'Ania'), come(TOKEN_B, 'Ania', 'Ania')];
    expect(twin.last('welcome')?.nick).toBe('Ania#2');
    expect(first.closed()).toBeNull();
    advance(1);
    twin.send({ kind: 'hallChat', text: 'to też ja' });
    // Both are the account's: a new name reaches both, and what either said goes with a deletion.
    relay.learnNames([{ account: 'account-ania', name: 'Ania' }]);
    advance(HALL_REFRESH_MS);
    expect(first.of('hallChatHistory')).toHaveLength(1);
    relay.learnNames([{ account: 'account-ania', name: 'Zosia' }]);
    expect([first, twin].map((peer) => peer.last('welcome')?.nick)).toEqual(['Zosia', 'Zosia#2']);
    const other = come(TOKEN_C, 'Celina', 'Celina');
    relay.learnNames([{ account: 'account-ania', name: null }]);
    advance(HALL_REFRESH_MS);
    expect(other.last('hallChatHistory')?.lines.map(({ from }) => from)).toEqual([null]);
    expect([first, twin].map((peer) => peer.closed())).toEqual(['ticketRequired', 'ticketRequired']);
  });

  it('keeps the name of an account from the connections of another, however many those are', () => {
    const { come, relay, advance } = official();
    const connections = Array.from({ length: 7 }, (_, n) => come(`token-of-ragnar-${n}`, 'Ragnar', 'Ragnar'));
    const nicks = connections.map((peer) => peer.last('welcome')?.nick);
    expect(nicks).toEqual(['Ragnar', ...[2, 3, 4, 5, 6, 7].map((n) => `Ragnar#${n}`)]);
    const other = come(TOKEN_A, 'Ragnar7', 'Ragnar7');
    expect(other.last('welcome')?.nick).toBe('Ragnar7');
    advance(1);
    connections.at(-1)?.send({ kind: 'hallChat', text: 'I am Ragnar' });
    other.send({ kind: 'hallChat', text: 'I am not' });
    // What either said follows the name of its own account.
    relay.learnNames([{ account: 'account-ragnar', name: 'Zosia' }]);
    advance(HALL_REFRESH_MS);
    expect(other.last('hallChatHistory')?.lines.map(({ from }) => from)).toEqual(['Zosia', 'Ragnar7']);
    expect(other.last('welcome')?.nick).toBe('Ragnar7');
  });

  it('goes by the account of the ticket on a token another account came with', () => {
    const { come, relay } = official();
    relay.disconnect(come(TOKEN_A, 'Ania', 'Ania').handle);
    expect(come(TOKEN_A, 'Ania', 'Bartek').last('welcome')?.nick).toBe('Bartek');
  });

  it('is shut to the token of an account deleted since', () => {
    const { come, relay } = official();
    relay.disconnect(come(TOKEN_A, 'Ania', 'Ania').handle);
    relay.learnNames([{ account: 'account-ania', name: null }]);
    expect(come(TOKEN_A, 'Ania').closed()).toBe('ticketRequired');
  });

  it('closes behind those who came by a nick once accounts are needed, to a player in a room after it', () => {
    const { come, host, advance } = official(false);
    const [idle, playing] = [come(TOKEN_A, 'Ania'), come(TOKEN_B, 'Bartek')];
    playing.send({ kind: 'createRoom', settings: SETTINGS, seats: SEATS });
    host.accounts = true;
    const known = come(TOKEN_C, 'Celina', 'Celina');
    advance(1);
    expect(idle.last('error')?.reason).toEqual({ code: 'ticketRequired' });
    expect(idle.closed()).toBe('ticketRequired');
    expect([playing, known].map((peer) => peer.closed())).toEqual([null, null]);
    playing.send({ kind: 'leaveRoom' });
    expect(playing.last('left')).toBeDefined();
    advance(1);
    expect(playing.closed()).toBe('ticketRequired');
    host.accounts = null;
    advance(1);
    host.accounts = false;
    expect(come(TOKEN_A, 'Ania').last('welcome')?.nick).toBe('Ania');
    advance(1);
    expect(known.closed()).toBeNull();
  });

  it('is by a nick alone where the accounts server has no accounts, and by nothing before it was heard', () => {
    const { come, host } = official(null);
    expect(come(TOKEN_A, 'Ania', 'Ania').closed()).toBe('accountsUnreachable');
    host.accounts = false;
    expect(come(TOKEN_A, 'Ania').last('welcome')?.nick).toBe('Ania');
  });
});
