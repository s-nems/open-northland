import { fx, ONE, systems, TILE_BUCKET_SIZE, type WorldSnapshot } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { building, type Ent, snapshotOf } from '../../../../world/test/support/snapshot.js';
import { computeSettlerBubbles } from '../../../src/view/projections/index.js';

/**
 * computeSettlerBubbles - the pure snapshot→bubble projection the render layer floats over a settler's
 * head. It reads the standing family state the sim drives (a woman's `ChildOrder` shows the `child`
 * bubble while outdoors until the birth; a `Wedding` in progress shows the `partner` bubble until
 * they marry) and the pressing needs (hunger/fatigue at the sim's satisfy thresholds show the `hungry`/`sleepy`
 * bubble), and the settlers the shown notifications are about (the `attention` bubble). The bubble anchors
 * on the settler's own `Position`.
 */

const WOMAN = 5; // any adult job id - the projection keys on the components, not the trade
const MAN = 6;
const WHOLE_MAP = null;

const bubblesOver = (
  snapshot: WorldSnapshot,
  seat: number | null,
  noted: readonly number[] = [],
): ReturnType<typeof computeSettlerBubbles> => computeSettlerBubbles(snapshot, seat, new Set(noted));

const SATED = { hunger: 0, fatigue: 0, piety: 0, enjoyment: 0, asOf: 0, drain: 'none' };

/** An adult settler at tile `(x, y)` carrying exactly the given extra components. */
function settlerAt(id: number, jobType: number, x: number, y: number, extra: Record<string, unknown>): Ent {
  return {
    id,
    components: { Settler: { jobType }, Position: { x: fx.fromInt(x), y: fx.fromInt(y) }, ...extra },
  };
}

describe('computeSettlerBubbles', () => {
  it('floats a child bubble over a woman with a make-child order, at her position', () => {
    const snap = snapshotOf([settlerAt(1, WOMAN, 4, 7, { ChildOrder: { child: 'female' } })]);

    expect(bubblesOver(snap, WHOLE_MAP)).toEqual([
      { id: 1, x: fx.fromInt(4), y: fx.fromInt(7), kind: 'child' },
    ]);
  });

  it('hides the child-order bubble inside the home and restores it if she leaves before birth', () => {
    const outside = settlerAt(1, WOMAN, 4, 7, { ChildOrder: { child: 'male' } });
    const inside = { ...outside, components: { ...outside.components, Resting: { at: 9 } } };
    expect(bubblesOver(snapshotOf([outside]), WHOLE_MAP)).toHaveLength(1);
    expect(bubblesOver(snapshotOf([inside]), WHOLE_MAP)).toEqual([]);
    expect(bubblesOver(snapshotOf([outside]), WHOLE_MAP)).toHaveLength(1);
  });

  it('floats a partner bubble over both settlers walking through a wedding', () => {
    const snap = snapshotOf([
      settlerAt(1, WOMAN, 4, 4, { Wedding: { partner: 2, kissing: false } }),
      settlerAt(2, MAN, 6, 4, { Wedding: { partner: 1, kissing: false } }),
    ]);

    const bubbles = bubblesOver(snap, WHOLE_MAP);
    expect(bubbles).toHaveLength(2);
    expect(bubbles.every((b) => b.kind === 'partner')).toBe(true);
    expect(bubbles.map((b) => b.id).sort()).toEqual([1, 2]);
  });

  it('shows nothing for an idle settler, and prefers the child bubble when both states hold', () => {
    const snap = snapshotOf([
      settlerAt(1, MAN, 3, 3, {}), // no family state
      settlerAt(2, WOMAN, 5, 5, { ChildOrder: { child: 'male' }, Wedding: { partner: 9, kissing: true } }),
    ]);

    expect(bubblesOver(snap, WHOLE_MAP)).toEqual([
      { id: 2, x: fx.fromInt(5), y: fx.fromInt(5), kind: 'child' },
    ]);
  });

  it('shows no hungry bubble at the EAT threshold - a settler that far along just goes and eats', () => {
    const sated = fx.div(ONE, fx.fromInt(2)); // below the sleep trigger - no sleepy bubble
    const snap = snapshotOf([
      {
        // Over the eat trigger, so the drive is already taking it to a meal. This is the case that
        // used to light up half the map.
        id: 1,
        components: {
          Settler: { jobType: MAN },
          SettlerNeeds: {
            hunger: systems.NEED_DRIVE_THRESHOLD,
            fatigue: sated,
            piety: 0,
            enjoyment: 0,
            asOf: 0,
            drain: 'none',
          },
          Position: { x: fx.fromInt(1), y: fx.fromInt(1) },
        },
      },
      {
        // Still climbing well past the eat trigger - it has been looking for food and not finding it.
        id: 2,
        components: {
          Settler: { jobType: MAN },
          SettlerNeeds: {
            hunger: systems.NEED_CRITICAL_THRESHOLD,
            fatigue: sated,
            piety: 0,
            enjoyment: 0,
            asOf: 0,
            drain: 'none',
          },
          Position: { x: fx.fromInt(2), y: fx.fromInt(1) },
        },
      },
    ]);

    expect(bubblesOver(snap, WHOLE_MAP).map((b) => [b.id, b.kind])).toEqual([[2, 'hungry']]);
  });

  it('floats no need bubble over a computer seat’s settler, however far its bars have climbed', () => {
    const COMPUTER_SEAT = 3;
    const starving = { hunger: ONE, fatigue: ONE, piety: 0, enjoyment: 0, asOf: 0, drain: 'none' };
    const snap = snapshotOf([
      {
        id: 1,
        components: {
          AiControl: { player: COMPUTER_SEAT, computerEnabled: true, modules: {}, mapAiEnabled: true },
        },
      },
      settlerAt(2, MAN, 1, 1, { SettlerNeeds: starving, Owner: { player: COMPUTER_SEAT } }),
      settlerAt(3, MAN, 2, 1, { SettlerNeeds: starving, Owner: { player: 0 } }),
    ]);

    expect(bubblesOver(snap, WHOLE_MAP).map((b) => [b.id, b.kind])).toEqual([[3, 'hungry']]);
  });

  it('floats the family bubbles over a computer seat’s settlers like everyone’s', () => {
    const COMPUTER_SEAT = 3;
    const snap = snapshotOf([
      {
        id: 1,
        components: {
          AiControl: { player: COMPUTER_SEAT, computerEnabled: true, modules: {}, mapAiEnabled: true },
        },
      },
      settlerAt(2, WOMAN, 1, 1, { Wedding: { partner: 3, kissing: true }, Owner: { player: COMPUTER_SEAT } }),
      settlerAt(3, MAN, 2, 1, { Wedding: { partner: 2, kissing: true }, Owner: { player: COMPUTER_SEAT } }),
      settlerAt(4, WOMAN, 3, 1, { ChildOrder: { child: 'male' }, Owner: { player: COMPUTER_SEAT } }),
    ]);

    expect(bubblesOver(snap, WHOLE_MAP).map((b) => [b.id, b.kind])).toEqual([
      [2, 'partner'],
      [3, 'partner'],
      [4, 'child'],
    ]);
  });

  it('floats bubbles over the viewing seat’s own settlers and ownerless strays only', () => {
    const OWN_SEAT = 0;
    const RIVAL_SEAT = 1;
    const starving = { hunger: ONE, fatigue: ONE, piety: 0, enjoyment: 0, asOf: 0, drain: 'none' };
    const snap = snapshotOf([
      settlerAt(1, MAN, 1, 1, { SettlerNeeds: starving, Owner: { player: OWN_SEAT } }),
      settlerAt(2, MAN, 2, 1, { SettlerNeeds: starving, Owner: { player: RIVAL_SEAT } }),
      settlerAt(3, WOMAN, 3, 1, { ChildOrder: { child: 'male' }, Owner: { player: RIVAL_SEAT } }),
      settlerAt(4, MAN, 4, 1, { SettlerNeeds: starving }),
    ]);

    expect(bubblesOver(snap, OWN_SEAT).map((b) => b.id)).toEqual([1, 4]);
    expect(bubblesOver(snap, RIVAL_SEAT).map((b) => b.id)).toEqual([2, 3, 4]);
    expect(bubblesOver(snap, WHOLE_MAP).map((b) => b.id)).toEqual([1, 2, 3, 4]);
  });

  it('shows no sleepy bubble at the SLEEP threshold - a settler that far along just goes to bed', () => {
    const snap = snapshotOf([
      {
        id: 1,
        components: {
          Settler: {
            jobType: MAN,
          },
          SettlerNeeds: {
            hunger: fx.div(ONE, fx.fromInt(2)),
            fatigue: systems.NEED_DRIVE_THRESHOLD,
            piety: 0,
            enjoyment: 0,
            asOf: 0,
            drain: 'none',
          },
          Position: { x: fx.fromInt(1), y: fx.fromInt(1) },
        },
      },
    ]);

    expect(bubblesOver(snap, WHOLE_MAP)).toEqual([]);
  });

  it('shows the sleepy bubble only past its own famine-style threshold, and hunger outranks it', () => {
    const sated = fx.div(ONE, fx.fromInt(2));
    const snap = snapshotOf([
      {
        id: 1,
        components: {
          Settler: { jobType: MAN },
          SettlerNeeds: {
            hunger: sated,
            fatigue: systems.NEED_CRITICAL_THRESHOLD,
            piety: 0,
            enjoyment: 0,
            asOf: 0,
            drain: 'none',
          },
          Position: { x: fx.fromInt(1), y: fx.fromInt(1) },
        },
      },
      {
        // Starving AND exhausted: hunger wins, like the planner's eat-before-sleep rung order.
        id: 2,
        components: {
          Settler: { jobType: MAN },
          SettlerNeeds: { hunger: ONE, fatigue: ONE, piety: 0, enjoyment: 0, asOf: 0, drain: 'none' },
          Position: { x: fx.fromInt(2), y: fx.fromInt(1) },
        },
      },
      {
        id: 3,
        components: {
          Settler: { jobType: MAN },
          SettlerNeeds: { hunger: sated, fatigue: sated, piety: 0, enjoyment: 0, asOf: 0, drain: 'none' },
          Position: { x: fx.fromInt(3), y: fx.fromInt(1) },
        },
      },
    ]);

    expect(bubblesOver(snap, WHOLE_MAP).map((b) => [b.id, b.kind])).toEqual([
      [1, 'sleepy'],
      [2, 'hungry'],
    ]);
  });

  it('wears one bubble: hunger before sleep, before the attention mark, before a family state', () => {
    const wedding = { Wedding: { partner: 9, kissing: false } };
    const critical = systems.NEED_CRITICAL_THRESHOLD;
    const snap = snapshotOf([
      settlerAt(1, WOMAN, 1, 1, {
        SettlerNeeds: { ...SATED, hunger: critical, fatigue: critical },
        ...wedding,
      }),
      settlerAt(2, WOMAN, 2, 1, { SettlerNeeds: { ...SATED, fatigue: critical }, ...wedding }),
      settlerAt(3, WOMAN, 3, 1, { SettlerNeeds: SATED, ...wedding }),
      settlerAt(4, WOMAN, 4, 1, { SettlerNeeds: SATED, ...wedding }),
      settlerAt(5, WOMAN, 5, 1, { SettlerNeeds: SATED }),
    ]);

    expect(bubblesOver(snap, WHOLE_MAP, [1, 2, 3, 5]).map((b) => [b.id, b.kind])).toEqual([
      [1, 'hungry'],
      [2, 'sleepy'],
      [3, 'attention'],
      [4, 'partner'],
      [5, 'attention'],
    ]);
  });

  it('marks a noted settler for its own seat alone, outdoors, and never a computer seat’s', () => {
    const OWN_SEAT = 0;
    const RIVAL_SEAT = 1;
    const COMPUTER_SEAT = 3;
    const snap = snapshotOf([
      {
        id: 1,
        components: {
          AiControl: { player: COMPUTER_SEAT, computerEnabled: true, modules: {}, mapAiEnabled: true },
        },
      },
      settlerAt(2, MAN, 1, 1, { Owner: { player: OWN_SEAT } }),
      settlerAt(3, MAN, 2, 1, { Owner: { player: RIVAL_SEAT } }),
      settlerAt(4, MAN, 3, 1, { Owner: { player: COMPUTER_SEAT } }),
      settlerAt(5, MAN, 4, 1, { Owner: { player: OWN_SEAT }, Resting: { at: 9 } }),
      building(6, 2, 5, 1),
    ]);
    const GONE = 7;
    const noted = [2, 3, 4, 5, 6, GONE];

    expect(bubblesOver(snap, OWN_SEAT, noted).map((b) => b.id)).toEqual([2]);
    expect(bubblesOver(snap, WHOLE_MAP, noted).map((b) => b.id)).toEqual([2, 3]);
  });

  it('reads the noted settlers standing in the box alone', () => {
    const snap = snapshotOf([
      settlerAt(1, MAN, 1, 1, {}),
      settlerAt(2, MAN, 1 + 2 * TILE_BUCKET_SIZE, 1, {}),
    ]);
    const box = { minX: 0, minY: 0, maxX: TILE_BUCKET_SIZE, maxY: TILE_BUCKET_SIZE };

    expect(computeSettlerBubbles(snap, WHOLE_MAP, new Set([1, 2]), box).map((b) => b.id)).toEqual([1]);
  });
});
