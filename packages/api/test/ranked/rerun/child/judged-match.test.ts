import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decodeSnapshot, encodeSnapshot, RelayClient } from '@open-northland/net-client';
import {
  type ClientMessage,
  type OfficialOutcome,
  PROTOCOL_VERSION,
  RANKED_COUNTDOWN_MS,
  RANKED_LOADING_ALLOWANCE_MS,
  type Recording,
  TICK_MS,
} from '@open-northland/net-protocol';
import { adminCommand, type Entity, type SaveGame, type SaveGameSection } from '@open-northland/sim';
import { readRecording } from '@open-northland/world/session/recording/read';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Game } from '../../../../../net-server/src/relay/game/game.js';
import { createMember, type Member } from '../../../../../net-server/src/relay/member.js';
import { RankedReferee } from '../../../../../net-server/src/relay/ranked/judge/ranked-referee.js';
import type { RankedMatch } from '../../../../../net-server/src/relay/ranked/match.js';
import { RETURN_SNAPSHOT_MAX_TICKS } from '../../../../../net-server/src/relay/snapshots/resync.js';
import { verdictOf } from '../../../../src/ranked/link/verdict.js';
import type { Match } from '../../../../src/ranked/matches.js';
import { rerun } from '../../../../src/ranked/rerun/child/rerun.js';
import { conclusionOf } from '../../../../src/ranked/rerun/conclusion.js';
import { gzipped } from '../../../support/ranked-server.js';
import {
  type ContentHost,
  ISLAND,
  islandWorld,
  recordIsland,
  startContentHost,
} from '../../../support/rerun-world.js';

const BUILD = 'the-build';
const ACCOUNTS = ['ann', 'bea'] as const;
/** So far into a match that the relay gives a player back without a world a copy instead of every tick. */
const FAR_TICKS = RETURN_SNAPSHOT_MAX_TICKS + 10;

const RIGHT_ALL_ALONG = {
  seat: 1,
  wrong: 0,
  astraySince: null,
  misledAt: null,
  unusedCopy: null,
  fault: null,
};

type Forgery = (save: SaveGame) => SaveGame;

/** The island under the relay's real referee, with the game's own client and a world for each player. */
class JudgedIsland {
  readonly members: readonly [Member, Member];
  readonly lines: string[] = [];
  outcome: OfficialOutcome | null = null;
  /** Whose client tells a false digest of each tick. */
  liar: Member | null = null;
  /** Whose client sends no copy of its world. */
  withholds: Member | null = null;
  /** What Ann's client makes of the copy of its world before it sends it. It goes on in the same itself. */
  forgery: Forgery | null = null;
  private readonly game: Game;
  private referee: RankedReferee | null = null;
  private readonly clients = new Map<Member, RelayClient>();
  private forged: Promise<void> = Promise.resolve();
  private now = 0;

  constructor(private readonly header: Recording['header']) {
    const { session, identity } = header;
    const [ann, bea] = ACCOUNTS.map((account, seat) => {
      const member = createMember(`token-${account}`, account, 0, { delayTicks: 1, roundTripMs: 0 });
      member.seat = seat;
      return member;
    });
    if (ann === undefined || bea === undefined) throw new Error('two accounts');
    this.members = [ann, bea];
    const match: RankedMatch = {
      matchId: 'm',
      mapId: ISLAND,
      players: ACCOUNTS.map((account, seat) => ({ nick: account, name: account, account, seat, nation: 1 })),
      session,
      compatibility: { ...identity, protocol: PROTOCOL_VERSION },
    };
    this.game = new Game(
      1,
      new Map(this.members.map((member) => [member.token, member])),
      (member, message) => this.clients.get(member)?.receive(message),
      0,
      null,
      () => undefined,
      () => 0,
      (table) => {
        this.referee = new RankedReferee(
          table,
          match,
          {
            started: () => undefined,
            record: (_, line) => this.lines.push(line),
            ended: (_, outcome) => {
              this.outcome = outcome;
            },
          },
          () => Math.round(this.now),
          [],
          () => undefined,
        );
        return this.referee;
      },
    );
    for (const member of this.members) this.startClient(member);
  }

  /** Time goes on until `ms` are over or the match is. */
  async pass(ms: number): Promise<this> {
    await this.settled();
    for (let elapsed = 0; elapsed < ms && this.outcome === null; elapsed += TICK_MS) {
      this.now += TICK_MS;
      for (const member of this.members) member.lastHeardAt = this.now;
      this.game.advance(TICK_MS, this.now);
      // A forged copy stands before its sender runs another tick.
      await this.settled();
      for (const client of this.clients.values()) client.advance(TICK_MS);
      await this.settled();
    }
    return this;
  }

  /** The member's page starts anew, without its world. */
  reload(member: Member): this {
    this.game.dropWorld(member, this.now);
    this.startClient(member);
    return this;
  }

  resign(member: Member): this {
    this.clients.get(member)?.resign();
    return this;
  }

  private startClient(member: Member): void {
    const { seat } = member;
    if (seat === null) throw new Error('a player sits');
    const client = new RelayClient({
      token: member.token,
      nick: member.nick,
      world: {
        open: async (session, snapshotTick) =>
          snapshotTick === null ? { sim: islandWorld(session, null), generation: 0 } : null,
        restore: async (session, bytes) => {
          const sim = islandWorld(session, await decodeSnapshot(bytes));
          return { sim, generation: sim.tick };
        },
      },
      now: () => this.now,
      onError: (what, error) => {
        throw new Error(what, { cause: error });
      },
    });
    client.attach((message) => this.hear(member, client, message));
    this.clients.set(member, client);
    const session = { ...this.header.session, localSeat: seat };
    client.receive({ kind: 'start', session, snapshotTick: this.game.snapshotTick(this.now) });
  }

  private hear(member: Member, client: RelayClient, message: ClientMessage): void {
    const { game, now } = this;
    switch (message.kind) {
      case 'loaded':
        // The relay knows nothing of the world a forger goes on in.
        if (this.forgery === null || member !== this.members[0]) game.loaded(member, message, now);
        return;
      case 'ack': {
        const { tick, digest } = message;
        const told = member === this.liar ? { ...digest, combat: (digest.combat ^ 1) >>> 0 } : digest;
        const world = this.forgery === null || member !== this.members[0] ? message.world : member.world;
        game.ack(member, tick, told, world, now);
        return;
      }
      case 'blob': {
        if (member === this.withholds) return;
        if (message.type !== 'snapshot') throw new Error('only copies of a world go over the relay here');
        const { forgery } = this;
        if (forgery === null) game.blob(member, message, now);
        else {
          this.forged = decodeSnapshot(message.bytes)
            .then((save) => encodeSnapshot(forgery(save)))
            .then((bytes) => {
              game.blob(member, { ...message, bytes }, now);
              client.receive({ kind: 'blob', type: 'snapshot', from: 'bea', tick: message.tick, bytes });
            });
        }
        return;
      }
      case 'resign':
        this.referee?.resign(member);
        return;
      default:
    }
  }

  private async settled(): Promise<void> {
    for (const client of this.clients.values()) await client.settled();
    await this.forged;
    for (const client of this.clients.values()) await client.settled();
  }
}

const sections = (save: SaveGame, change: (section: SaveGameSection) => SaveGameSection): SaveGame => ({
  ...save,
  sections: save.sections.map(change),
});

const settlersOf = (save: SaveGame, seat: number): readonly Entity[] =>
  save.sections.flatMap((section) =>
    section.id === 'component' && section.name === 'Owner'
      ? section.entries.flatMap(([entity, owner]) =>
          (owner as { player: number }).player === seat ? [entity as Entity] : [],
        )
      : [],
  );

const withoutHerSettler: Forgery = (save) => {
  const gone: readonly number[] = settlersOf(save, 1);
  expect(gone).toHaveLength(1);
  return sections(save, (section) => {
    if (section.id === 'entities')
      return { ...section, alive: section.alive.filter((entity) => !gone.includes(entity)) };
    if (section.id !== 'component') return section;
    return { ...section, entries: section.entries.filter(([entity]) => !gone.includes(entity)) };
  });
};

/** The world as it is, whose state hash is true, with an order that waits for the next tick. */
const withAnOrderAgainstHer: Forgery = (save) => {
  const harm = settlersOf(save, 1).map((target) =>
    adminCommand({ kind: 'debugSetHealth', target, percent: 1 }),
  );
  expect(harm).toHaveLength(1);
  return sections(save, (section) => (section.id === 'commands' ? { ...section, pending: harm } : section));
};

describe("a match under the relay's judge, run again", () => {
  let dir: string;
  let host: ContentHost;
  let header: Recording['header'];
  const underWay = () => new JudgedIsland(header).pass(RANKED_COUNTDOWN_MS + FAR_TICKS * TICK_MS);
  const played = async ({ lines }: JudgedIsland) => {
    const recording = join(dir, 'm.jsonl.gz');
    await writeFile(recording, gzipped(lines.join('')));
    const report = await rerun(
      {
        match: 'm',
        map: ISLAND,
        speed: 3,
        players: ACCOUNTS.map((account, seat) => ({ account, seat })),
        recording,
        contentUrl: host.url,
        cacheDir: join(dir, 'content'),
        memoryMb: 64 * 1024,
      },
      BUILD,
    );
    if (report.kind !== 'played') throw new Error('note' in report ? report.note : report.kind);
    return report;
  };
  const evidence = async (island: JudgedIsland) => (await played(island)).evidence;
  /** What becomes of the points. */
  const concluded = async (island: JudgedIsland) => {
    const { outcome } = island;
    if (outcome === null) throw new Error('the match is still open');
    const verdict = verdictOf(outcome);
    if (verdict.state !== 'review') throw new Error('nothing would run the match again');
    const player = { nation: 1, banned: false, change: null };
    const match: Match = {
      ...verdict,
      id: 'm',
      season: 1,
      relay: 'eu',
      map: ISLAND,
      speed: 3,
      startedAt: 1,
      endedAt: 2,
      tick: outcome.tick,
      weight: null,
      recording: null,
      players: ACCOUNTS.map((account, seat) => ({ ...player, account, seat, name: account })),
    };
    return conclusionOf(match, await played(island));
  };
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'on-api-judged-'));
    host = await startContentHost();
    const { text } = await recordIsland({ match: 'm', accounts: ACCOUNTS, build: BUILD });
    header = readRecording(text).header;
  });
  afterAll(async () => {
    await host.close();
    await rm(dir, { recursive: true, force: true });
  });

  it('shows the one the relay measured by as the liar, who kept its world to itself', async () => {
    const island = await underWay();
    const [ann] = island.members;
    island.liar = island.withholds = ann;
    await island.pass(RANKED_LOADING_ALLOWANCE_MS + 10 * TICK_MS);
    expect(island.outcome).toMatchObject({ winner: 'bea', reason: 'review', review: true });
    expect(await evidence(island)).toEqual([
      expect.objectContaining({ wrong: 1, fault: expect.objectContaining({ what: 'worldWithheld' }) }),
      RIGHT_ALL_ALONG,
    ]);
  });

  it('clears one who went on in the copy it was given', async () => {
    const island = await underWay();
    const [, bea] = island.members;
    island.liar = bea;
    await island.pass(TICK_MS);
    island.liar = null;
    await island.pass(20 * TICK_MS);
    expect(bea.outOfSync).toBeNull();
    expect(await evidence(island)).toEqual([
      { ...RIGHT_ALL_ALONG, seat: 0 },
      { ...RIGHT_ALL_ALONG, wrong: 1 },
    ]);
  });

  it('finds out one whose game differs again right after each copy', async () => {
    const island = await underWay();
    const [ann, bea] = island.members;
    island.liar = bea;
    const copies = 3;
    await island.pass(copies * TICK_MS);
    island.withholds = ann;
    await island.pass(2 * TICK_MS);
    expect(await evidence(island)).toEqual([
      { ...RIGHT_ALL_ALONG, seat: 0 },
      { ...RIGHT_ALL_ALONG, wrong: copies + 1, astraySince: expect.any(Number) },
    ]);
  });

  it('settles a match given up after an ordinary reload without the operator', async () => {
    const island = await underWay();
    const [, bea] = island.members;
    await island.reload(bea).pass(RANKED_COUNTDOWN_MS + 2 * TICK_MS);
    expect(island.lines.join('')).toMatch(/"kind":"copy","from":0,"to":1,.*"state":"run","fingerprint"/);
    island.resign(bea);
    expect(await concluded(island)).toMatchObject({
      verdict: { state: 'settled', winner: 'ann', ending: 'resigned' },
      note: expect.not.stringMatching(/copy/),
    });
  });

  it.each([
    ['without her settler', withoutHerSettler],
    ['with an order against her', withAnOrderAgainstHer],
  ])('leaves a match given up in a forged copy %s to the operator', async (_, forgery) => {
    const island = await underWay();
    const [, bea] = island.members;
    island.forgery = forgery;
    await island.reload(bea).pass(RANKED_COUNTDOWN_MS + 2 * TICK_MS);
    island.resign(bea);
    // Both games went on in the forged world, so the relay saw nothing amiss.
    expect(bea.ackedTick).toBeGreaterThan(bea.world);
    expect(island.lines.join('')).not.toMatch(/"divergence"/);
    expect(await concluded(island)).toMatchObject({
      verdict: null,
      note: expect.stringMatching(new RegExp(`seat 1 was sent a copy of tick ${bea.world} .* forged it`)),
    });
  });
});
