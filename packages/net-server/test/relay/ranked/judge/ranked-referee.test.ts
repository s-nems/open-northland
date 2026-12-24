import { type PlayerWireEnvelope, type ServerMessage, TICK_MS } from '@open-northland/net-protocol';
import { describe, expect, it } from 'vitest';
import { Game } from '../../../../src/relay/game/game.js';
import { createMember, type Member } from '../../../../src/relay/member.js';
import { AWAY_ALLOWANCE_MS, COUNTDOWN_MS, EARLY_EXIT_MS } from '../../../../src/relay/ranked/judge/limits.js';
import type { RecordingSink } from '../../../../src/relay/ranked/judge/match-recording.js';
import { type JudgedOutcome, RankedReferee } from '../../../../src/relay/ranked/judge/ranked-referee.js';
import { digest, TOKEN_A, TOKEN_B } from '../../../support/message-stage.js';

/** A game under the ranked referee, with no room, socket or sim around it: the test is both clients. */

const ANIA = 2;
const BARTEK = 5;
const HASH = '1234abcd';
const DESCRIPTOR = { kind: 'loaded', tick: 0, world: 0 } as const;
const ORDER: PlayerWireEnvelope = { v: 2, origin: 'player', player: ANIA, command: { kind: 'x' } };

type Line = readonly [kind: keyof RecordingSink, line: unknown];
type Notice<K extends ServerMessage['kind']> = Extract<ServerMessage, { kind: K }>;

function sinkInto(lines: Line[]): RecordingSink {
  const keep = (kind: keyof RecordingSink) => (line: unknown) => {
    lines.push([kind, line]);
  };
  return {
    frame: (frame) => {
      if (frame.commands.length > 0) lines.push(['frame', frame]);
    },
    chat: keep('chat'),
    pause: keep('pause'),
    wait: keep('wait'),
    finish: keep('finish'),
  };
}

class RankedTable {
  readonly a = this.member(TOKEN_A, 'Ania', ANIA);
  readonly b = this.member(TOKEN_B, 'Bartek', BARTEK);
  readonly sent: ServerMessage[] = [];
  readonly outcomes: JudgedOutcome[] = [];
  readonly events: string[] = [];
  readonly game: Game;
  readonly referee: RankedReferee;
  /** The digest each player's world reports. */
  readonly words = new Map([
    [this.a, 1],
    [this.b, 1],
  ]);
  now = 0;
  private readonly members = new Map([
    [TOKEN_A, this.a],
    [TOKEN_B, this.b],
  ]);

  constructor(recording: RecordingSink = sinkInto([]), ended?: () => void) {
    let referee: RankedReferee | null = null;
    this.game = new Game(
      1,
      this.members,
      // What Bartek hears; broadcasts reach both alike.
      (member, message) => {
        if (member === this.b) this.sent.push(message);
      },
      0,
      null,
      (event) => this.events.push(event),
      () => 0,
      (table) => {
        referee = new RankedReferee(table, {
          matchId: 'm1',
          players: [
            { token: TOKEN_A, nick: 'Ania', account: 'acc-a', seat: ANIA },
            { token: TOKEN_B, nick: 'Bartek', account: 'acc-b', seat: BARTEK },
          ],
          recording,
          ended: (outcome) => {
            this.outcomes.push(outcome);
            ended?.();
          },
          wallClock: () => this.now,
        });
        return referee;
      },
    );
    if (referee === null) throw new Error('the game asked for no referee');
    this.referee = referee;
  }

  private member(token: string, nick: string, seat: number): Member {
    const member = createMember(token, nick, 0, { delayTicks: 1, roundTripMs: 0 });
    member.seat = seat;
    return member;
  }

  load(): this {
    this.game.loaded(this.a, DESCRIPTOR, this.now);
    this.game.loaded(this.b, DESCRIPTOR, this.now);
    return this;
  }

  /** Time goes on, both clients keeping up with every frame. */
  pass(ms: number): this {
    for (let elapsed = 0; elapsed < ms; elapsed += TICK_MS) {
      this.now += TICK_MS;
      for (const member of [this.a, this.b]) if (member.connected) member.lastHeardAt = this.now;
      this.game.advance(TICK_MS, this.now);
      for (const member of [this.a, this.b]) this.keepUp(member);
    }
    return this;
  }

  private keepUp(member: Member): void {
    const last = this.of('frame').at(-1)?.tick ?? 0;
    while (member.connected && member.loaded && member.outOfSync === null && member.ackedTick < last) {
      const word = digest(this.words.get(member) ?? 1);
      this.game.ack(member, member.ackedTick + 1, word, member.world, this.now);
    }
  }

  drop(member: Member): void {
    member.connected = false;
    this.game.dropWorld(member, this.now);
  }

  finish(member: Member, winner?: number | null) {
    return this.game.finish(member, {
      kind: 'finish',
      tick: member.ackedTick,
      hash: HASH,
      world: member.world,
      ...(winner === undefined ? {} : { winner }),
    });
  }

  of<K extends ServerMessage['kind']>(kind: K): Notice<K>[] {
    return this.sent.filter((message): message is Notice<K> => message.kind === kind);
  }
}

const running = (...args: ConstructorParameters<typeof RankedTable>) =>
  new RankedTable(...args).load().pass(COUNTDOWN_MS + TICK_MS);
const underWay = (...args: ConstructorParameters<typeof RankedTable>) => running(...args).pass(EARLY_EXIT_MS);

describe('a game under the ranked referee', () => {
  it('starts its clock and takes orders only after the countdown', () => {
    const t = new RankedTable().load().pass(TICK_MS);
    expect(t.of('countdown')).toEqual([{ kind: 'countdown', ms: COUNTDOWN_MS, cause: 'start' }]);
    expect(t.game.submit(t.a, ORDER, 0)).toEqual({ code: 'gamePaused' });
    t.pass(COUNTDOWN_MS - 2 * TICK_MS);
    expect(t.game.running).toBe(false);
    t.pass(2 * TICK_MS);
    expect(t.of('clock').at(-1)).toMatchObject({ tick: 1, paused: false });
    expect(t.game.submit(t.a, ORDER, 0)).toBeNull();
    expect(t.of('frame').length).toBeGreaterThan(0);
  });

  it('stands still through a pause and the countdown after it', () => {
    const t = running();
    expect(t.game.setClock(t.a, undefined, true)).toBeNull();
    const frames = t.of('frame').length;
    t.pass(COUNTDOWN_MS);
    expect(t.game.submit(t.b, ORDER, 0)).toEqual({ code: 'gamePaused' });
    expect(t.game.setClock(t.b, undefined, false)).toBeNull();
    t.pass(COUNTDOWN_MS);
    expect(t.sent.slice(-2)).toEqual([
      expect.objectContaining({ kind: 'clock', paused: false, by: 'Bartek' }),
      { kind: 'countdown', ms: COUNTDOWN_MS, cause: 'resume' },
    ]);
    expect(t.of('frame')).toHaveLength(frames);
    t.pass(2 * TICK_MS);
    expect(t.of('frame').length).toBeGreaterThan(frames);
  });

  it('lets nobody change the speed or vote anyone out', () => {
    const t = running();
    expect(t.game.setClock(t.a, 2, undefined)).toEqual({ code: 'rankedFixed' });
    t.drop(t.a);
    t.pass(AWAY_ALLOWANCE_MS / 2);
    expect(t.game.kick(t.b, ANIA, true, t.now)).toEqual({ refused: { code: 'rankedFixed' } });
  });

  it('tells how long it waits for an absent player, and whoever returns meanwhile as well', () => {
    const t = underWay();
    t.drop(t.a);
    t.pass(TICK_MS);
    expect(t.of('waiting').at(-1)?.for).toEqual([
      { nick: 'Ania', reason: 'gone', voteAfterMs: AWAY_ALLOWANCE_MS },
    ]);
    const absence = { kind: 'absence', nick: 'Ania', claimable: false, autoClaimMs: null };
    expect(t.of('absence')).toEqual([{ ...absence, allowanceMs: AWAY_ALLOWANCE_MS }]);
    t.drop(t.b);
    t.pass(TICK_MS);
    t.b.connected = true;
    t.game.loaded(t.b, { kind: 'loaded', tick: t.b.ackedTick, world: 0 }, t.now);
    expect(t.of('absence').at(-1)).toEqual({
      ...absence,
      allowanceMs: Math.ceil(AWAY_ALLOWANCE_MS - TICK_MS),
    });
  });

  it('stands still once decided, and hands the outcome over once', () => {
    const t = underWay();
    expect(t.referee.claimWin(t.a)).toEqual({ code: 'winNotOffered' });
    expect(t.referee.resign(t.a)).toBeNull();
    expect(t.sent.at(-1)).toEqual({
      kind: 'rankedDecided',
      winner: 'Bartek',
      reason: 'resigned',
      matchId: 'm1',
    });
    const frames = t.of('frame').length;
    t.pass(COUNTDOWN_MS);
    expect(t.of('frame')).toHaveLength(frames);
    expect(t.game.submit(t.b, ORDER, 0)).toEqual({ code: 'matchDecided' });
    expect(t.game.setClock(t.b, undefined, true)).toEqual({ code: 'matchDecided' });
    t.game.forget(t.b);
    t.game.closeClockLog(t.now);
    expect(t.outcomes).toEqual([
      {
        winner: 'acc-b',
        reason: 'resigned',
        tick: frames,
        hash: null,
        review: false,
        exit: null,
        recorded: true,
      },
    ]);
  });

  it('confirms the end both worlds reached to the clients that stopped at it', () => {
    const t = running();
    expect(t.finish(t.a)).toEqual({ code: 'winnerMissing' });
    expect(t.finish(t.a, 0)).toEqual({ code: 'noSeat', player: 0 });
    const tick = t.a.ackedTick;
    t.finish(t.a, ANIA);
    t.finish(t.b, ANIA);
    expect(t.sent.slice(-2)).toEqual([
      { kind: 'ended', tick, hash: HASH },
      { kind: 'rankedDecided', winner: 'Ania', reason: 'map', matchId: 'm1' },
    ]);
    expect(t.outcomes).toEqual([expect.objectContaining({ winner: 'acc-a', tick, hash: HASH })]);
  });

  it('ends with a player who leaves instead of handing the seat on', () => {
    const t = underWay();
    expect(t.game.kicked(t.a, ANIA, 'computer', 'left')).toBeNull();
    t.game.forget(t.a);
    expect(t.outcomes).toEqual([expect.objectContaining({ winner: 'acc-b', reason: 'left' })]);
  });

  it('hands over a match without a result when its room is dropped', () => {
    const t = running();
    t.game.closeClockLog(t.now);
    expect(t.of('rankedDecided').at(-1)).toMatchObject({ winner: null, reason: 'server' });
    expect(t.outcomes).toEqual([expect.objectContaining({ winner: null, reason: 'server' })]);
  });

  it('asks for a re-run after a player was given a world the other one sent', () => {
    const t = underWay();
    const { ackedTick: tick } = t.b;
    t.game.blob(t.b, { type: 'snapshot', world: 0, tick, to: null, bytes: 'AAAA' }, t.now);
    t.drop(t.a);
    t.pass(TICK_MS);
    t.a.connected = true;
    t.game.loaded(t.a, { kind: 'loaded', tick: null }, t.now);
    t.pass(TICK_MS);
    t.referee.resign(t.a);
    expect(t.outcomes).toEqual([expect.objectContaining({ winner: 'acc-b', review: true })]);
  });

  it('asks for a re-run after the worlds differed', () => {
    const t = underWay();
    t.words.set(t.b, 2);
    t.pass(2 * TICK_MS);
    expect(t.of('desync')).toHaveLength(1);
    t.referee.resign(t.a);
    expect(t.outcomes).toEqual([expect.objectContaining({ winner: 'acc-b', review: true })]);
  });

  it('outlives a host that fails to take the outcome', () => {
    const t = underWay(sinkInto([]), () => {
      throw new Error('queue full');
    });
    expect(t.referee.resign(t.a)).toBeNull();
    expect(t.events).toContain('ranked host fault');
    expect(t.of('rankedDecided')).toHaveLength(1);
  });
});

describe('the recording of a ranked game', () => {
  it('gets orders, chat, pauses, waits and the outcome as they happen', () => {
    const lines: Line[] = [];
    const t = underWay(sinkInto(lines));
    lines.length = 0;
    t.game.submit(t.a, ORDER, t.a.ackedTick);
    t.pass(2 * TICK_MS);
    t.referee.chatted({ from: 'Ania', text: 'gg', at: t.now, tick: t.game.chatTick });
    t.game.setClock(t.a, undefined, true);
    t.game.setClock(t.a, undefined, true);
    t.drop(t.a);
    t.pass(TICK_MS);
    t.referee.resign(t.b);
    t.pass(AWAY_ALLOWANCE_MS);
    expect(lines.map(([kind]) => kind)).toEqual(['frame', 'chat', 'pause', 'wait', 'wait', 'finish']);
    expect(lines[2]?.[1]).toMatchObject({ paused: true, by: 'Ania', tick: t.game.chatTick });
    expect(lines[3]?.[1]).toMatchObject({ for: [{ nick: 'Ania', reason: 'gone' }] });
    expect(lines.at(-1)?.[1]).toMatchObject({ hash: null, outcome: { winner: 'acc-b', reason: 'absent' } });
  });

  it('that fails leaves the game running and is named with the outcome', () => {
    const lines: Line[] = [];
    const t = underWay({
      ...sinkInto(lines),
      chat: () => {
        throw new Error('disk full');
      },
    });
    lines.length = 0;
    t.referee.chatted({ from: 'Ania', text: 'gg', at: t.now, tick: t.game.chatTick });
    const frames = t.of('frame').length;
    t.pass(2 * TICK_MS);
    expect(t.of('frame').length).toBeGreaterThan(frames);
    t.referee.resign(t.a);
    expect(t.events.filter((event) => event === 'recording fault')).toHaveLength(1);
    expect(lines).toEqual([]);
    expect(t.outcomes).toEqual([expect.objectContaining({ recorded: false })]);
  });
});
