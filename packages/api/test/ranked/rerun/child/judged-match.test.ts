import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  PROTOCOL_VERSION,
  RANKED_COUNTDOWN_MS,
  RANKED_LOADING_ALLOWANCE_MS,
  TICK_MS,
  type WireDigest,
} from '@open-northland/net-protocol';
import { readRecording } from '@open-northland/world/session/recording/read';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Game } from '../../../../../net-server/src/relay/game/game.js';
import { createMember, type Member } from '../../../../../net-server/src/relay/member.js';
import type { RankedMatch, RankedOutcome } from '../../../../../net-server/src/relay/ranked/host.js';
import { RankedReferee } from '../../../../../net-server/src/relay/ranked/judge/ranked-referee.js';
import { RETURN_SNAPSHOT_MAX_TICKS } from '../../../../../net-server/src/relay/snapshots/resync.js';
import { rerun } from '../../../../src/ranked/rerun/child/rerun.js';
import { gzipped } from '../../../support/ranked-server.js';
import {
  type ContentHost,
  ISLAND,
  type IslandTruth,
  recordIsland,
  startContentHost,
} from '../../../support/rerun-world.js';

const BUILD = 'the-build';
const ACCOUNTS = ['ann', 'bea'] as const;
/** A world comes built with two ticks behind it. */
const BUILT_AT = 2;
/** So far into a match that the relay gives a player back without a world a copy instead of every tick. */
const FAR_TICKS = RETURN_SNAPSHOT_MAX_TICKS + 10;
const PLAYED_TICKS = 2 * FAR_TICKS;

const RIGHT_ALL_ALONG = {
  seat: 1,
  wrong: 0,
  astraySince: null,
  misledAt: null,
  differedOn: null,
  unusedCopy: null,
  fault: null,
};

/** The island under the relay's real referee. Both clients tell the true digest of each tick, but `liar`. */
class JudgedIsland {
  readonly members: readonly [Member, Member];
  readonly lines: string[] = [];
  outcome: RankedOutcome | null = null;
  liar: Member | null = null;
  private readonly game: Game;
  /** Members sent a copy whose client has not said yet that the world from it stands. */
  private readonly restoring = new Set<Member>();
  private last = BUILT_AT;
  private now = 0;

  constructor(
    text: string,
    private readonly truth: IslandTruth,
  ) {
    const { session, identity } = readRecording(text).header;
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
      (member, message) => {
        if (member === ann && message.kind === 'frame') this.last = message.tick;
        if (message.kind === 'blob') this.restoring.add(member);
      },
      0,
      null,
      () => undefined,
      () => 0,
      (table) =>
        new RankedReferee(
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
        ),
    );
    for (const member of this.members) {
      this.game.loaded(member, { kind: 'loaded', tick: BUILT_AT, world: 0 }, 0);
    }
  }

  /** Time goes on until `ms` are over or the match is. */
  pass(ms: number): this {
    for (let elapsed = 0; elapsed < ms && this.outcome === null; elapsed += TICK_MS) {
      this.now += TICK_MS;
      for (const member of this.members) member.lastHeardAt = this.now;
      for (const member of this.restoring) {
        const { world } = member;
        this.game.loaded(member, { kind: 'loaded', tick: world, world }, this.now);
      }
      this.restoring.clear();
      this.game.advance(TICK_MS, this.now);
      for (const member of this.members) {
        while (member.loaded && member.outOfSync === null && member.ackedTick < this.last) {
          const tick = member.ackedTick + 1;
          this.game.ack(member, tick, this.digest(member, tick), member.world, this.now);
        }
      }
    }
    return this;
  }

  /** The member sends the copy of its world the relay asks for. */
  copyFrom(member: Member): this {
    const { ackedTick: tick, world } = member;
    this.game.blob(member, { type: 'snapshot', world, tick, to: null, bytes: 'AAAA' }, this.now);
    return this;
  }

  /** The member's game starts anew without its world and asks for a copy. */
  reload(member: Member): this {
    this.game.dropWorld(member, this.now);
    this.game.loaded(member, { kind: 'loaded', tick: null }, this.now);
    return this;
  }

  private digest(member: Member, tick: number): WireDigest {
    const digest = this.truth.digests.get(tick);
    if (digest === undefined) throw new Error(`tick ${tick} was not played`);
    return member === this.liar ? { ...digest, combat: (digest.combat ^ 1) >>> 0 } : digest;
  }
}

describe("a match the relay's judge broke off", () => {
  let dir: string;
  let host: ContentHost;
  let text: string;
  let truth: IslandTruth;
  const underWay = () => new JudgedIsland(text, truth).pass(RANKED_COUNTDOWN_MS + FAR_TICKS * TICK_MS);
  const standings = async ({ lines }: JudgedIsland) => {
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
    return report.standings;
  };
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'on-api-judged-'));
    host = await startContentHost();
    const played = await recordIsland({
      match: 'm',
      accounts: ACCOUNTS,
      build: BUILD,
      surrendersAt: null,
      stopsAt: PLAYED_TICKS,
      evidence: (told) => {
        truth = told;
        return [];
      },
    });
    text = played.text;
  });
  afterAll(async () => {
    await host.close();
    await rm(dir, { recursive: true, force: true });
  });

  it('shows the one the relay measured by as the liar, who kept its world to itself', async () => {
    const island = underWay();
    const [ann] = island.members;
    island.liar = ann;
    island.pass(RANKED_LOADING_ALLOWANCE_MS + 10 * TICK_MS);
    expect(island.outcome).toMatchObject({ winner: 'bea', reason: 'review', review: true });
    expect(await standings(island)).toEqual([
      expect.objectContaining({ wrong: 1, fault: expect.objectContaining({ what: 'worldWithheld' }) }),
      RIGHT_ALL_ALONG,
    ]);
  });

  it('clears one who went on in the copy it was given', async () => {
    const island = underWay();
    const [ann, bea] = island.members;
    island.liar = bea;
    island.pass(2 * TICK_MS);
    island.liar = null;
    island.copyFrom(ann).pass(5 * TICK_MS);
    expect(bea.outOfSync).toBeNull();
    island.pass(20 * TICK_MS);
    expect(await standings(island)).toEqual([
      { ...RIGHT_ALL_ALONG, seat: 0 },
      { ...RIGHT_ALL_ALONG, wrong: 1 },
    ]);
  });

  it('holds nothing against one who was right until the copy that brought it back', async () => {
    const island = underWay();
    const [ann, bea] = island.members;
    island.reload(bea);
    // The world Ann sends is another than the match's, and Bea's game tells the truth about it.
    island.liar = bea;
    const { ackedTick: sentOf } = ann;
    island.copyFrom(ann).pass(3 * TICK_MS);
    expect(await standings(island)).toEqual([
      { ...RIGHT_ALL_ALONG, seat: 0 },
      { ...RIGHT_ALL_ALONG, wrong: 1, misledAt: sentOf, differedOn: sentOf + 1 },
    ]);
  });

  it('finds out one whose game differs again right after each copy', async () => {
    const island = underWay();
    const [ann, bea] = island.members;
    island.liar = bea;
    for (let copies = 0; copies < 3; copies++) island.pass(3 * TICK_MS).copyFrom(ann);
    island.pass(3 * TICK_MS);
    expect(await standings(island)).toEqual([
      { ...RIGHT_ALL_ALONG, seat: 0 },
      { ...RIGHT_ALL_ALONG, wrong: 4, astraySince: expect.any(Number) },
    ]);
  });
});
