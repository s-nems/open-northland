import { NO_RULE_OVERRIDES } from '@open-northland/lockstep';
import {
  MAX_REPORTED_TICK_MS,
  type OfficialOutcome,
  type PlayerWireEnvelope,
  RANKED_AWAY_ALLOWANCE_MS,
  RANKED_COUNTDOWN_MS,
  type ServerMessage,
  TICK_MS,
} from '@open-northland/net-protocol';
import { describe, expect, it, vi } from 'vitest';
import { Game } from '../../../../src/relay/game/game.js';
import { createMember, type Member } from '../../../../src/relay/member.js';
import type { RankedMatch } from '../../../../src/relay/ranked/host.js';
import { Judge } from '../../../../src/relay/ranked/judge/judge.js';
import { RankedReferee } from '../../../../src/relay/ranked/judge/ranked-referee.js';
import { SNAPSHOT_REFRESH_MS, SNAPSHOT_RETRY_MS } from '../../../../src/relay/snapshots/resync.js';
import { SLOW_AT_ONCE_MS } from '../../../../src/relay/timing/governor.js';
import { TEST_COMPATIBILITY } from '../../../support/compatibility.js';
import { digest, TOKEN_A, TOKEN_B } from '../../../support/message-stage.js';

/** A game under the ranked referee, with no room, socket or sim around it: the test is both clients. */

const ANIA = 2;
const BARTEK = 5;
const HASH = '1234abcd';
const SECOND_MS = 1000;
/** As fast as ranked matches are played. */
const RANKED_SPEED = 3;
/** More lines of one kind than the recording takes about one player. */
const MANY_LINES = 40;
const DESCRIPTOR = { kind: 'loaded', tick: 0, world: 0 } as const;
const ORDER: PlayerWireEnvelope = { v: 2, origin: 'player', player: ANIA, command: { kind: 'x' } };
const MATCH: RankedMatch = {
  matchId: 'm1',
  mapId: 'brody',
  players: [
    { nick: 'Ania', name: 'Ania', account: 'acc-a', seat: ANIA, nation: 1 },
    { nick: 'Bartek', name: 'Bartek', account: 'acc-b', seat: BARTEK, nation: 1 },
  ],
  session: {
    world: { kind: 'map', mapId: 'brody' },
    seed: 7,
    seats: [ANIA, BARTEK].map((player) => ({ player, mode: 'human', color: player })),
    rules: NO_RULE_OVERRIDES,
    speed: 1,
    duel: true,
  },
  compatibility: TEST_COMPATIBILITY,
};

type Notice<K extends ServerMessage['kind']> = Extract<ServerMessage, { kind: K }>;

class RankedTable {
  readonly a = this.member(TOKEN_A, 'Ania', ANIA);
  readonly b = this.member(TOKEN_B, 'Bartek', BARTEK);
  readonly sent: ServerMessage[] = [];
  readonly outcomes: OfficialOutcome[] = [];
  readonly events: string[] = [];
  readonly game: Game;
  readonly referee: RankedReferee;
  /** The digest each player's world reports. */
  readonly words = new Map([
    [this.a, 1],
    [this.b, 1],
  ]);
  /** Whose client receives frames and acknowledges none. */
  readonly idle = new Set<Member>();
  now = 0;
  private readonly members = new Map([
    [TOKEN_A, this.a],
    [TOKEN_B, this.b],
  ]);

  /** The recording's lines, read back. */
  readonly lines: Record<string, unknown>[] = [];
  /** Fails the host at one of its parts. */
  fault: 'record' | 'ended' | null = null;

  constructor(speed = 1) {
    let referee: RankedReferee | null = null;
    this.game = new Game(
      speed,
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
        const host = {
          started: () => this.events.push('match started'),
          record: (_match: string, line: string) => {
            if (this.fault === 'record') throw new Error('disk full');
            this.lines.push(JSON.parse(line));
          },
          ended: (_match: RankedMatch, outcome: OfficialOutcome) => {
            this.outcomes.push(outcome);
            if (this.fault === 'ended') throw new Error('queue full');
          },
        };
        const said = [{ from: 'Ania', text: 'hf', at: 0, tick: null }];
        referee = new RankedReferee(
          table,
          MATCH,
          host,
          () => this.now,
          said,
          () => undefined,
        );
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
    if (this.idle.has(member)) return;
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
      ...(winner === undefined ? {} : { duel: { winner, by: 'defeat' } }),
    });
  }

  of<K extends ServerMessage['kind']>(kind: K): Notice<K>[] {
    return this.sent.filter((message): message is Notice<K> => message.kind === kind);
  }
}

const running = () => new RankedTable().load().pass(RANKED_COUNTDOWN_MS + TICK_MS);

describe('a game under the ranked referee', () => {
  it('starts its clock and takes orders only after the countdown', () => {
    const t = new RankedTable().load().pass(TICK_MS);
    expect(t.of('countdown')).toEqual([{ kind: 'countdown', ms: RANKED_COUNTDOWN_MS, cause: 'start' }]);
    expect(t.game.submit(t.a, ORDER, 0)).toEqual({ code: 'gamePaused' });
    t.pass(RANKED_COUNTDOWN_MS - 2 * TICK_MS);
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
    t.pass(RANKED_COUNTDOWN_MS);
    expect(t.game.submit(t.b, ORDER, 0)).toEqual({ code: 'gamePaused' });
    expect(t.game.setClock(t.b, undefined, false)).toBeNull();
    t.pass(RANKED_COUNTDOWN_MS);
    expect(t.sent.slice(-2)).toEqual([
      expect.objectContaining({ kind: 'clock', paused: false, by: 'Bartek' }),
      { kind: 'countdown', ms: RANKED_COUNTDOWN_MS, cause: 'resume' },
    ]);
    expect(t.of('frame')).toHaveLength(frames);
    t.pass(2 * TICK_MS);
    expect(t.of('frame').length).toBeGreaterThan(frames);
  });

  it('takes no order while it waits for a player, nor in the countdown after the return', () => {
    const t = running();
    t.drop(t.a);
    t.pass(2 * SECOND_MS);
    expect(t.game.submit(t.b, ORDER, 0)).toEqual({ code: 'gamePaused' });
    t.a.connected = true;
    t.game.loaded(t.a, DESCRIPTOR, t.now);
    t.pass(SECOND_MS);
    expect(t.game.submit(t.b, ORDER, 0)).toEqual({ code: 'gamePaused' });
    t.pass(RANKED_COUNTDOWN_MS);
    expect(t.game.submit(t.b, ORDER, 0)).toBeNull();
  });

  it('lets nobody change the speed or vote anyone out', () => {
    const t = running();
    expect(t.game.setClock(t.a, 2, undefined)).toEqual({ code: 'rankedFixed' });
    t.drop(t.a);
    t.pass(RANKED_AWAY_ALLOWANCE_MS / 2);
    expect(t.game.kick(t.b, ANIA, true, t.now)).toEqual({ refused: { code: 'rankedFixed' } });
  });

  it('tells how long it waits for an absent player, and whoever returns meanwhile as well', () => {
    const t = running();
    t.drop(t.a);
    t.pass(TICK_MS);
    expect(t.of('waiting').at(-1)?.for).toEqual([
      { nick: 'Ania', reason: 'gone', voteAfterMs: RANKED_AWAY_ALLOWANCE_MS },
    ]);
    const absence = { kind: 'absence', nick: 'Ania', claimable: false, autoClaimMs: null };
    expect(t.of('absence')).toEqual([{ ...absence, allowanceMs: RANKED_AWAY_ALLOWANCE_MS }]);
    t.drop(t.b);
    t.pass(TICK_MS);
    t.b.connected = true;
    t.game.loaded(t.b, { kind: 'loaded', tick: t.b.ackedTick, world: 0 }, t.now);
    expect(t.of('absence').at(-1)).toEqual({
      ...absence,
      allowanceMs: Math.ceil(RANKED_AWAY_ALLOWANCE_MS - TICK_MS),
    });
  });

  it('says that it waits for nobody while it runs on past a player whose world is over', () => {
    const t = running();
    t.idle.add(t.a);
    t.finish(t.a, ANIA);
    t.pass(SECOND_MS).drop(t.a);
    t.pass(TICK_MS);
    expect(t.of('waiting').at(-1)?.for).toMatchObject([{ nick: 'Ania', reason: 'gone' }]);
    t.a.connected = true;
    t.game.loaded(t.a, { kind: 'loaded', tick: t.a.ackedTick, world: 0 }, t.now);
    t.pass(SECOND_MS);
    const frames = t.of('frame').length;
    t.pass(SECOND_MS);
    expect(t.of('frame').length).toBeGreaterThan(frames);
    expect(t.game.submit(t.b, ORDER, 0)).toBeNull();
    expect(t.of('waiting').at(-1)?.for).toEqual([]);
  });

  it('ends on tick 0 before its clock runs, wherever its fresh worlds stand', () => {
    const t = new RankedTable();
    for (const member of [t.a, t.b]) t.game.loaded(member, { kind: 'loaded', tick: 2, world: 0 }, t.now);
    t.pass(SECOND_MS);
    expect(t.game.clockMessage(null).tick).toBe(3);
    t.referee.resign(t.a);
    expect(t.outcomes).toEqual([expect.objectContaining({ winner: 'acc-b', reason: 'resigned', tick: 0 })]);
    expect(t.lines.at(-1)).toMatchObject({ kind: 'footer', tick: 0 });
  });

  it('stands still once decided, and hands the outcome over once', () => {
    const t = running();
    expect(t.referee.claimWin(t.a)).toEqual({ code: 'winNotOffered' });
    expect(t.referee.resign(t.a)).toBeNull();
    expect(t.sent.at(-1)).toEqual({
      kind: 'rankedDecided',
      winner: 'Bartek',
      reason: 'resigned',
      matchId: 'm1',
    });
    const frames = t.of('frame').length;
    t.pass(RANKED_COUNTDOWN_MS);
    expect(t.of('frame')).toHaveLength(frames);
    expect(t.game.submit(t.b, ORDER, 0)).toEqual({ code: 'matchDecided' });
    expect(t.game.setClock(t.b, undefined, true)).toEqual({ code: 'matchDecided' });
    t.game.forget(t.b);
    t.game.close(t.now);
    expect(t.outcomes).toEqual([
      {
        winner: 'acc-b',
        reason: 'resigned',
        tick: frames,
        review: false,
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
      { kind: 'rankedDecided', winner: 'Ania', reason: 'defeat', matchId: 'm1' },
    ]);
    expect(t.outcomes).toEqual([expect.objectContaining({ winner: 'acc-a', tick })]);
  });

  it('ends with a player who leaves instead of handing the seat on', () => {
    const t = running();
    expect(t.game.kicked(t.a, ANIA, 'computer', 'left')).toBeNull();
    t.game.forget(t.a);
    expect(t.outcomes).toEqual([expect.objectContaining({ winner: 'acc-b', reason: 'left' })]);
  });

  it('hands over a match without a result when its room is dropped', () => {
    const t = running();
    t.game.close(t.now);
    expect(t.of('rankedDecided').at(-1)).toMatchObject({ winner: null, reason: 'server' });
    expect(t.outcomes).toEqual([expect.objectContaining({ winner: null, reason: 'server' })]);
  });

  it('asks for a re-run after a player was given a world the other one sent', () => {
    // Ania is asked for a snapshot first, Bartek once she has not sent one.
    const t = running().pass(SNAPSHOT_REFRESH_MS + SNAPSHOT_RETRY_MS + TICK_MS);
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

  it('takes no word of a client for having been given a world', () => {
    const t = running();
    t.drop(t.a);
    t.pass(TICK_MS);
    t.a.connected = true;
    t.game.loaded(t.a, { kind: 'loaded', tick: t.a.ackedTick, world: t.a.ackedTick }, t.now);
    t.pass(TICK_MS);
    t.referee.resign(t.a);
    expect(t.outcomes).toEqual([expect.objectContaining({ winner: 'acc-b', review: false })]);
  });

  it('asks for a re-run after the worlds differed', () => {
    const t = running();
    t.words.set(t.b, 2);
    t.pass(2 * TICK_MS);
    expect(t.of('desync')).toHaveLength(1);
    t.referee.resign(t.a);
    expect(t.outcomes).toEqual([expect.objectContaining({ winner: 'acc-b', review: true })]);
  });

  it('charges a player whose reported load holds the clock to a crawl', () => {
    const t = running();
    // One real lag, then every frame acknowledged in time, by a computer said to need a minute for each.
    t.idle.add(t.a);
    t.pass(SLOW_AT_ONCE_MS + 2 * SECOND_MS);
    t.idle.clear();
    t.a.load = { tickMs: MAX_REPORTED_TICK_MS, buffered: 0 };
    t.pass(RANKED_AWAY_ALLOWANCE_MS / 2);
    expect(t.of('clock').at(-1)?.governed).toMatchObject({ nick: 'Ania', cause: 'load' });
    expect(t.of('waiting').at(-1)?.for).toEqual([
      { nick: 'Ania', reason: 'slow', crawls: true, voteAfterMs: expect.any(Number) },
    ]);
    expect(t.of('absence').at(-1)).toMatchObject({ nick: 'Ania', claimable: false });
    expect(t.game.submit(t.a, ORDER, 0)).toBeNull();
    const frames = t.of('frame').length;
    t.pass(RANKED_AWAY_ALLOWANCE_MS);
    // The clock went on all the while: a better load would have ended it.
    expect(t.of('frame').length).toBeGreaterThan(frames);
    expect(t.referee.claimWin(t.b)).toBeNull();
    expect(t.outcomes).toEqual([expect.objectContaining({ winner: 'acc-b', reason: 'absent' })]);
  });

  it('charges nobody for a computer that keeps the clock at normal speed or above', () => {
    const t = new RankedTable(RANKED_SPEED).load().pass(RANKED_COUNTDOWN_MS + TICK_MS);
    t.idle.add(t.a);
    t.pass(SLOW_AT_ONCE_MS + SECOND_MS);
    t.idle.clear();
    t.a.load = { tickMs: TICK_MS / 2, buffered: 0 };
    t.pass(SECOND_MS);
    expect(t.of('clock').at(-1)?.governed?.speed).toBeGreaterThan(1);
    expect(t.of('absence')).toEqual([]);
  });

  it('hands the outcome over even when its players cannot be told how it stands', () => {
    const t = running();
    vi.spyOn(Judge.prototype, 'takeNotices').mockImplementationOnce(() => {
      throw new Error('no notice');
    });
    expect(() => t.game.close(t.now)).toThrow('no notice');
    expect(t.outcomes).toEqual([expect.objectContaining({ winner: null, reason: 'server' })]);
  });

  it('outlives a host that fails to take the outcome', () => {
    const t = running();
    t.fault = 'ended';
    expect(t.referee.resign(t.a)).toBeNull();
    expect(t.events).toContain('ranked host fault');
    expect(t.of('rankedDecided')).toHaveLength(1);
  });
});

describe('the recording of a ranked game', () => {
  const kinds = (t: RankedTable) => t.lines.map(({ kind }) => kind);

  it('opens with who plays what and what was said before', () => {
    const t = new RankedTable();
    expect(t.lines).toEqual([
      expect.objectContaining({
        kind: 'header',
        match: 'm1',
        session: MATCH.session,
        players: [
          { seat: ANIA, nick: 'Ania', account: 'acc-a' },
          { seat: BARTEK, nick: 'Bartek', account: 'acc-b' },
        ],
      }),
      expect.objectContaining({ kind: 'chat', text: 'hf', tick: null }),
    ]);
  });

  it('gets orders, chat, pauses, waits and the outcome as they happen', () => {
    const t = running();
    t.lines.length = 0;
    t.game.submit(t.a, ORDER, t.a.ackedTick);
    t.pass(2 * TICK_MS);
    t.referee.chatted({ from: 'Ania', text: 'gg', at: t.now, tick: t.game.chatTick });
    t.game.setClock(t.a, undefined, true);
    t.game.setClock(t.a, undefined, true);
    t.drop(t.a);
    t.pass(TICK_MS);
    t.referee.resign(t.b);
    t.pass(RANKED_AWAY_ALLOWANCE_MS);
    expect(kinds(t)).toEqual(['frame', 'chat', 'pause', 'wait', 'pause', 'wait', 'footer']);
    expect(t.lines[2]).toMatchObject({ paused: true, by: 'Ania', tick: t.game.chatTick });
    expect(t.lines[3]).toMatchObject({ for: [{ nick: 'Ania', reason: 'gone' }] });
    // Giving up ends the pause.
    expect(t.lines[4]).toMatchObject({ paused: false, by: 'Bartek' });
    expect(t.lines.at(-1)).toMatchObject({ hash: null, outcome: { winner: 'acc-b', reason: 'absent' } });
  });

  it('tells a re-run who said what of the worlds that differed, and whose copy was passed on', () => {
    const t = running();
    t.lines.length = 0;
    t.words.set(t.b, 2);
    t.pass(TICK_MS);
    const [differed] = t.lines;
    expect(differed).toEqual({
      kind: 'divergence',
      of: t.b.ackedTick,
      reference: { seat: ANIA, digest: digest(1) },
      other: { seat: BARTEK, digest: digest(2) },
      at: t.now,
      tick: t.game.chatTick,
    });
    t.pass(TICK_MS);
    t.words.set(t.b, 1);
    const tick = t.a.ackedTick;
    t.game.blob(t.a, { type: 'snapshot', world: 0, tick, to: null, bytes: 'AAAA' }, t.now);
    // Its first word is lost with the link.
    t.drop(t.b);
    const fingerprint = 'c'.repeat(64);
    t.game.loaded(t.b, { kind: 'loaded', tick, world: tick, fingerprint }, t.now);
    t.pass(2 * TICK_MS);
    const copy = { kind: 'copy', from: ANIA, to: BARTEK, of: tick };
    expect(t.lines.filter(({ kind }) => kind === 'copy')).toEqual([
      expect.objectContaining({ ...copy, state: 'sent' }),
      expect.objectContaining({ ...copy, state: 'run', fingerprint }),
    ]);
  });

  it('tells a re-run every end reported and how it fared, up to a limit', () => {
    const t = running();
    t.lines.length = 0;
    const reports = 2 * MANY_LINES;
    for (let told = 0; told < reports; told++) {
      expect(t.finish(t.a, ANIA)).toBeNull();
      t.pass(TICK_MS);
    }
    const of = expect.any(Number);
    expect(t.lines[0]).toMatchObject({
      kind: 'report',
      seat: ANIA,
      of,
      hash: HASH,
      winner: ANIA,
      by: 'defeat',
    });
    expect(t.lines[1]).toMatchObject({ kind: 'fault', seat: ANIA, what: 'reportRefuted', of });
    expect(t.lines[1]?.of).toBe(t.lines[0]?.of);
    expect(t.lines.length).toBeLessThan(reports);
    t.referee.resign(t.b);
    expect(t.outcomes).toEqual([expect.objectContaining({ winner: 'acc-a', review: true })]);
  });

  it('is not whole without the copies past the limit, any of which may be a false one', () => {
    const t = running();
    // The recording tells of each copy twice: as it is passed on, and when its world stands.
    for (let copies = 0; copies < MANY_LINES / 2; copies++) {
      t.words.set(t.b, 2);
      t.pass(TICK_MS);
      t.words.set(t.b, 1);
      const tick = t.a.ackedTick;
      t.game.blob(t.a, { type: 'snapshot', world: 0, tick, to: null, bytes: 'AAAA' }, t.now);
      t.game.loaded(t.b, { kind: 'loaded', tick, world: tick }, t.now);
      t.pass(TICK_MS);
    }
    t.referee.resign(t.b);
    expect(t.outcomes).toEqual([expect.objectContaining({ winner: 'acc-a', review: true, recorded: false })]);
  });

  it('that fails leaves the game running and is named with the outcome', () => {
    const t = running();
    t.lines.length = 0;
    t.fault = 'record';
    t.referee.chatted({ from: 'Ania', text: 'gg', at: t.now, tick: t.game.chatTick });
    t.fault = null;
    const frames = t.of('frame').length;
    t.pass(2 * TICK_MS);
    expect(t.of('frame').length).toBeGreaterThan(frames);
    t.referee.resign(t.a);
    expect(t.events).toContain('recording fault');
    expect(t.lines).toEqual([]);
    expect(t.outcomes).toEqual([expect.objectContaining({ recorded: false })]);
  });
});
