import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seasonState } from '../../src/ranked/seasons.js';
import { DAY_MS, HOUR_MS, type RankedWorld, rankedWorld, START, won } from '../support/ranked-fixture.js';

describe('Matches', () => {
  let world: RankedWorld;
  let ann: string;
  let bea: string;
  let cid: string;
  const table = (of: RankedWorld, season = 1) =>
    of.ranked.ladder
      .page(season, { region: null, nameKey: '' }, 0)
      .rows.map(({ name, rating, won: wins, lost }) => ({ name, rating, wins, lost }));
  const populated = (): RankedWorld => {
    const made = rankedWorld();
    made.ranked.seasons.start('First');
    [ann, bea, cid] = ['Ann', 'Bea', 'Cid'].map(made.join) as [string, string, string];
    return made;
  };
  beforeEach(() => {
    world = populated();
  });
  afterEach(() => world.database.close());

  it('rates a match once, however often the relay repeats itself', () => {
    world.start('m', ann, bea);
    const first = world.end('m', won(ann));
    expect(first).toMatchObject({ state: 'settled', winner: ann, weight: 1 });
    expect(first?.players.map(({ change }) => change)).toEqual([
      { before: 1500, after: expect.closeTo(1600.76, 2), bonus: 50, placeBefore: null, placeAfter: 1 },
      { before: 1500, after: expect.closeTo(1499.24, 2), bonus: 50, placeBefore: null, placeAfter: 2 },
    ]);
    world.now += HOUR_MS;
    world.start('m', ann, bea);
    expect(world.end('m', won(ann))).toEqual(first);
    expect(world.end('m', won(bea))).toEqual(first);
    expect(table(world)).toEqual([
      { name: 'Ann', rating: expect.closeTo(1600.76, 2), wins: 1, lost: 0 },
      { name: 'Bea', rating: expect.closeTo(1499.24, 2), wins: 0, lost: 1 },
    ]);
  });

  it('rates matches in the order they ended, whatever order their results arrive in', () => {
    world.play('early', ann, bea, 1);
    world.play('late', bea, cid, 2);
    const inOrder = table(world);
    world.database.close();
    world = populated();
    world.now = START + 1 * DAY_MS;
    world.start('early', ann, bea);
    world.play('late', bea, cid, 2);
    const endedAt = { at: START + 1 * DAY_MS, sentAt: world.now };
    world.ranked.matches.decide('early', won(ann), 'relay', { endedAt });
    expect(table(world).map(({ rating }) => rating)).toEqual(inOrder.map(({ rating }) => rating));
    expect(world.ranked.matches.byId('late')?.players.map(({ change }) => change?.placeBefore)).toEqual([
      2,
      null,
    ]);
  });

  it('gives everybody back what a voided match did, a place in the table included', () => {
    world.play('one', ann, bea, 1);
    world.play('two', cid, ann, 2);
    const withoutThird = table(world);
    world.play('three', bea, cid, 3);
    world.play('four', bea, ann, 4);
    world.ranked.matches.void('four');
    world.ranked.matches.void('three');
    expect(table(world)).toEqual(withoutThird);
    world.ranked.matches.void('two');
    expect(table(world).map(({ name }) => name)).toEqual(['Ann', 'Bea']);
    const voided = world.ranked.matches.byId('two');
    expect(voided).toMatchObject({
      state: 'voided',
      weight: null,
      players: [{ change: null }, { change: null }],
    });
  });

  it('keeps the points of a match in review back until its re-run, which the operator outranks', () => {
    world.start('m', ann, bea);
    world.end('m', { state: 'review', winner: ann, ending: 'map' });
    expect(table(world)).toEqual([]);
    expect(world.end('m', won(ann))?.state).toBe('review');
    world.now += DAY_MS;
    const { matches } = world.ranked;
    expect(matches.decide('m', won(bea), 'rerun')).toMatchObject({ winner: bea, endedAt: START });
    expect(table(world)[0]?.name).toBe('Bea');
    matches.void('m');
    expect(matches.decide('m', won(bea), 'rerun')?.state).toBe('voided');
    expect(matches.decide('m', won(ann), 'operator')).toMatchObject({ state: 'settled', winner: ann });
    expect(table(world)[0]?.name).toBe('Ann');
  });

  it('lets a disputed match keep its points until the operator decides, whatever its next re-run says', () => {
    const { matches, players, seasons } = world.ranked;
    world.play('m', ann, bea, 1);
    const points = table(world);
    expect(matches.dispute('m')).toMatchObject({ state: 'review', winner: ann, weight: 1 });
    expect(seasons.byId(1)?.pending).toBe(1);
    // Another match rates the season anew.
    world.play('n', cid, bea, 2);
    matches.void('n');
    expect(table(world)).toEqual(points);
    expect(players.wins(1, ann, bea)).toBe(1);
    expect(matches.decide('m', won(bea), 'rerun')).toMatchObject({ state: 'review', winner: ann });
    expect(matches.decide('m', won(ann), 'rerun')?.state).toBe('settled');
    matches.dispute('m');
    const byOperator = { state: 'settled', winner: bea, ending: 'operator' } as const;
    expect(matches.decide('m', byOperator, 'operator')).toMatchObject(byOperator);
    expect(table(world)[0]?.name).toBe('Bea');
    expect(matches.dispute('m')?.state).toBe('settled');
    matches.decide('m', { state: 'noResult', ending: 'operator' }, 'operator');
    expect(table(world)).toEqual([]);
  });

  it('keeps the end of a match given up when the operator decides it, and takes the one its relay brings', () => {
    const { matches } = world.ranked;
    const given = { state: 'noResult', ending: 'server' } as const;
    const relayed = START + 10 * 60_000;
    for (const id of ['judged', 'late']) {
      world.now = START;
      world.start(id, ann, bea);
      world.now += HOUR_MS;
      matches.decide(id, given, 'silence');
    }
    world.now += DAY_MS;
    const byOperator = { state: 'settled', winner: ann, ending: 'operator' } as const;
    expect(matches.decide('judged', byOperator, 'operator')?.endedAt).toBe(START + HOUR_MS);
    const endedAt = { at: relayed, sentAt: world.now };
    expect(matches.decide('late', won(ann), 'relay', { endedAt, tick: 9 })).toMatchObject({
      endedAt: relayed,
      tick: 9,
    });
  });

  it('counts a match for the season it started in, though it ends or is decided in the next', () => {
    const { seasons, matches } = world.ranked;
    world.now = START + DAY_MS;
    world.start('ends late', ann, bea);
    world.start('reviewed', bea, cid);
    world.end('reviewed', { state: 'review', winner: null, ending: null });
    world.now += HOUR_MS;
    seasons.start('Second');
    world.now += HOUR_MS;
    const state = () => {
      const season = seasons.byId(1);
      return season === null ? null : seasonState(season, world.now);
    };
    world.end('ends late', won(ann));
    expect(state()).toBe('closing');
    matches.decide('reviewed', won(cid), 'rerun');
    expect(state()).toBe('final');
    expect(table(world, 1).map(({ name }) => name)).toEqual(['Cid', 'Ann', 'Bea']);
    expect(table(world, 2)).toEqual([]);
    world.play('fresh', bea, ann, 3);
    expect(matches.byId('fresh')).toMatchObject({ season: 2, players: [{ change: { before: 1500 } }, {}] });
  });

  it('reads the times of a relay whose clock is wrong or whose message waited', () => {
    const { seasons, matches } = world.ranked;
    world.now = START + DAY_MS;
    seasons.start('Second');
    world.now += HOUR_MS;
    const players = [
      { account: ann, seat: 0, nation: 1 },
      { account: bea, seat: 1, nation: 2 },
    ] as const;
    const slowClock = world.now - 5 * HOUR_MS;
    const start = (id: string, agoMs: number, clock: number) =>
      matches.start(
        { id, relay: 'ap', map: 'first', speed: 3, players },
        { at: clock - agoMs, sentAt: clock },
      );
    expect(start('now', 0, slowClock)).toMatchObject({ season: 2, startedAt: world.now });
    expect(start('waited', 2 * HOUR_MS, slowClock)).toMatchObject({ season: 1 });
    expect(start('from the future', -HOUR_MS, slowClock)?.startedAt).toBe(world.now);
    const endedAt = { at: slowClock - 3 * HOUR_MS, sentAt: slowClock };
    expect(matches.decide('now', won(ann), 'relay', { endedAt })?.endedAt).toBe(world.now);
  });

  it('takes no match before the first season', () => {
    const empty = rankedWorld();
    const [a, b] = [empty.join('Ann'), empty.join('Bea')];
    expect(empty.start('m', a, b)).toBeNull();
    expect(empty.end('m', won(a))).toBeNull();
    empty.database.close();
  });

  it('counts a match that never came about for nobody', () => {
    world.start('m', ann, bea);
    world.end('m', { state: 'aborted' });
    expect(table(world)).toEqual([]);
  });

  it('refuses a winner who did not play and leaves the match running', () => {
    world.start('m', ann, bea);
    expect(() => world.end('m', won(cid))).toThrow(/did not play/);
    expect(world.ranked.matches.runningOf(ann)?.id).toBe('m');
  });

  it('keeps the first recording of a match', () => {
    world.start('m', ann, bea);
    const { matches } = world.ranked;
    matches.attachRecording('m', { sha256: 'first', bytes: 10 });
    expect(matches.attachRecording('m', { sha256: 'second', bytes: 20 })?.recording?.sha256).toBe('first');
  });
});
