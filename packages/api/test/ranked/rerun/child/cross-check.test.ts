import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { WireDigest } from '@open-northland/net-protocol';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rerun } from '../../../../src/ranked/rerun/child/rerun.js';
import { gzipped } from '../../../support/ranked-server.js';
import {
  type ContentHost,
  type Evidence,
  ISLAND,
  type IslandTruth,
  recordIsland,
  startContentHost,
} from '../../../support/rerun-world.js';

const BUILD = 'the-build';
const ACCOUNTS = ['ann', 'bea'] as const;
const ENDS_AT = 20;
/** A world comes built with two ticks behind it. */
const FIRST = 3;

/** The relay's lines, as short as a table needs them. Digests and reports are true unless they lie. */
class Seen {
  readonly lines: Evidence[] = [];
  constructor(private readonly truth: IslandTruth) {}

  /** The seats `liars` told a false digest; the relay measured by `reference`. */
  differ(of: number, reference: number, liars: readonly number[]): this {
    const side = (seat: number) => ({ seat, digest: this.digest(of, liars.includes(seat) ? seat + 1 : 0) });
    this.lines.push({
      kind: 'divergence',
      of,
      reference: side(reference),
      other: side(1 - reference),
      ...this.now,
    });
    return this;
  }

  sent(of: number, from: number, to: number): this {
    this.lines.push({ kind: 'copy', of, from, to, state: 'sent', ...this.now });
    return this;
  }

  /** The receiver's world stands: another than the copy, unless its `fingerprint` is told. */
  stands(of: number, from: number, to: number, fingerprint?: string): this {
    const told = fingerprint === undefined ? {} : { fingerprint };
    this.lines.push({ kind: 'copy', of, from, to, state: 'run', ...told, ...this.now });
    return this;
  }

  /** A copy handed over that was this world, by the receiver's word. */
  copy(of: number, from: number, to: number): this {
    return this.sent(of, from, to).stands(of, from, to, this.truth.fingerprints.get(of));
  }

  /** One that was another world, by the same. */
  forged(of: number, from: number, to: number): this {
    return this.sent(of, from, to).stands(of, from, to, 'f'.repeat(64));
  }

  report(of: number, seat: number, claim: { readonly winner?: number; readonly hash?: string } = {}): this {
    const { winner = 0, hash = this.truth.hashes.get(of) ?? '00000000' } = claim;
    this.lines.push({ kind: 'report', of, seat, hash, winner, by: 'defeat', ...this.now });
    return this;
  }

  fault(of: number, seat: number, what: Extract<Evidence, { kind: 'fault' }>['what']): this {
    this.lines.push({ kind: 'fault', of, seat, what, ...this.now });
    return this;
  }

  private readonly now = { at: 2, tick: ENDS_AT };

  private digest(of: number, off: number): WireDigest {
    const digest = this.truth.digests.get(of);
    if (digest === undefined)
      throw new Error(`tick ${of} was not played, the first was ${Math.min(...this.truth.digests.keys())}`);
    return { ...digest, economy: (digest.economy + off) >>> 0 };
  }
}

describe('holding what the players told against the world', () => {
  let dir: string;
  let host: ContentHost;
  /** Who is astray since when, and who was misled when, by seat. */
  const standingsAfter = async (see: (seen: Seen) => Seen) => {
    const played = await recordIsland({
      match: 'm',
      accounts: ACCOUNTS,
      build: BUILD,
      evidence: (truth) => see(new Seen(truth)).lines,
      reported: null,
    });
    const recording = join(dir, 'm.jsonl.gz');
    await writeFile(recording, gzipped(played.text));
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
    expect(report.hash).toBe(played.hash);
    return report.standings;
  };
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'on-api-cross-check-'));
    host = await startContentHost();
  });
  afterAll(async () => {
    await host.close();
    await rm(dir, { recursive: true, force: true });
  });

  it.each<[string, (seen: Seen) => Seen, (number | null)[], (number | null)[]]>([
    ['nothing was amiss', (seen) => seen, [null, null], [null, null]],
    ['one lied on the first tick', (seen) => seen.differ(FIRST, 0, [1]), [null, FIRST], [null, null]],
    ['the one the relay measured by lied', (seen) => seen.differ(7, 0, [0]), [7, null], [null, null]],
    ['both were wrong', (seen) => seen.differ(7, 0, [0, 1]), [7, 7], [null, null]],
    ['a copy only sent', (seen) => seen.differ(7, 0, [1]).sent(9, 0, 1), [null, 7], [null, null]],
    ['a copy taken', (seen) => seen.differ(7, 0, [1]).copy(9, 0, 1), [null, null], [null, null]],
    ['a copy of a stray world', (seen) => seen.differ(7, 0, [0]).forged(9, 0, 1), [7, null], [null, 9]],
    ['a stray one sent a true copy', (seen) => seen.differ(7, 0, [0]).copy(9, 0, 1), [7, null], [null, null]],
    [
      'whom a false copy misled told what it saw there',
      (seen) => seen.differ(7, 0, [0]).forged(9, 0, 1).differ(12, 0, [0, 1]),
      [7, null],
      [null, 9],
    ],
    ['a copy was false and nothing else amiss', (seen) => seen.forged(9, 0, 1), [null, null], [null, 9]],
    [
      'one is wrong after a true copy',
      (seen) => seen.copy(9, 0, 1).differ(12, 0, [1]),
      [null, 12],
      [null, null],
    ],
    [
      'one went on in the world it had before the copy',
      (seen) => seen.sent(9, 0, 1).stands(9, 0, 1).differ(12, 0, [1]),
      [null, 12],
      [null, null],
    ],
    [
      'one saw an end in a false copy that was none',
      (seen) => seen.forged(9, 0, 1).report(15, 1),
      [null, null],
      [null, 9],
    ],
    [
      'the match came to its end in a true copy after a false one',
      (seen) => seen.forged(9, 0, 1).differ(10, 0, [1]).copy(12, 0, 1).report(ENDS_AT, 1),
      [null, null],
      [null, 9],
    ],
    [
      'a false copy was handed on to the one it came from',
      (seen) => seen.forged(9, 0, 1).differ(10, 1, [1]).forged(12, 1, 0),
      [null, null],
      [12, 9],
    ],
    [
      'its own later copy led on from the false one',
      (seen) => seen.forged(9, 0, 1).forged(11, 1, 1),
      [null, null],
      [null, 9],
    ],
    [
      'a liar was wrong again right after each copy',
      (seen) => seen.differ(7, 0, [1]).copy(9, 0, 1).differ(10, 0, [1]).copy(12, 0, 1).differ(13, 0, [1]),
      [null, 13],
      [null, null],
    ],
    [
      'a liar told the truth for once',
      (seen) => seen.differ(7, 0, [1]).differ(8, 0, [0]),
      [8, 7],
      [null, null],
    ],
    ['its own earlier copy', (seen) => seen.differ(7, 0, [1]).copy(6, 1, 1), [null, null], [null, null]],
    ['its own false copy', (seen) => seen.forged(6, 1, 1), [null, 6], [null, null]],
    ['true reports', (seen) => seen.report(ENDS_AT, 0).report(ENDS_AT, 1), [null, null], [null, null]],
    ['an end that was none', (seen) => seen.report(15, 1), [null, 15], [null, null]],
    ['another winner', (seen) => seen.report(ENDS_AT, 1, { winner: 1 }), [null, ENDS_AT], [null, null]],
    ['another state', (seen) => seen.report(ENDS_AT, 1, { hash: 'ffffffff' }), [null, ENDS_AT], [null, null]],
    [
      'a true report after a lie',
      (seen) => seen.differ(7, 0, [1]).report(ENDS_AT, 1),
      [null, null],
      [null, null],
    ],
  ])('%s', async (_, see, astray, misled) => {
    const standings = await standingsAfter(see);
    expect(standings.map(({ astraySince }) => astraySince)).toEqual(astray);
    expect(standings.map(({ misledAt }) => misledAt)).toEqual(misled);
  });

  it('knows of a copy nobody went on from', async () => {
    const after = async (see: (seen: Seen) => Seen) =>
      (await standingsAfter(see)).map(({ unusedCopy }) => unusedCopy);
    expect(await after((seen) => seen.copy(7, 0, 1).sent(9, 0, 1))).toEqual([null, 9]);
    expect(await after((seen) => seen.sent(9, 0, 1).stands(9, 0, 1))).toEqual([null, null]);
    // His own earlier world may be too old to be of use, which is nobody's fault.
    expect(await after((seen) => seen.sent(9, 1, 1))).toEqual([null, null]);
  });

  it('counts the lies, keeps the last fault, and says nothing of a tick it did not reach', async () => {
    const [ann, bea] = await standingsAfter((seen) =>
      seen
        .differ(7, 0, [1])
        .copy(8, 0, 1)
        .differ(9, 0, [1])
        .fault(9, 1, 'worldUnused')
        .fault(12, 1, 'reportWithheld')
        .report(ENDS_AT + 5, 0),
    );
    expect(ann).toEqual({
      seat: 0,
      wrong: 0,
      astraySince: null,
      misledAt: null,
      unusedCopy: null,
      fault: null,
    });
    expect(bea).toMatchObject({ wrong: 2, astraySince: 9, fault: { what: 'reportWithheld', tick: 12 } });
  });
});
