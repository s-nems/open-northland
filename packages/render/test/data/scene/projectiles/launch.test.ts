import { describe, expect, it } from 'vitest';
import { collectSpriteScene, IncrementalScene } from '../../../../src/data/scene/build/sprite-scene.js';
import { deckLaunch, postLaunch } from '../../../../src/data/scene/projectiles/launch.js';
import { ONE } from '../../../../src/index.js';
import { entity, shotAt, snapshotOf } from '../../../support/fixtures.js';

/** Render facings in the `CR_Hum_Body` order: 4 is east, 7 north. */
const EAST = 4;

const NORTH = 7;

/** `Vehicle.facing` in the source's `<dir>` ring: 0 is east, 6 north. */
const GFX_EAST = 0;

const GFX_NORTH = 6;

describe('shot launch', () => {
  it('leaves a garrison shot from the half of its firing level that faces the mark', () => {
    const post = { x: -4, y: -150, halfWidth: 40 };
    const east = postLaunch(post, { x: 100, y: 0 }, 0);
    expect(east.dx).toBeCloseTo(post.x + post.halfWidth);
    expect(east.dy).toBeCloseTo(0);
    expect(east.height).toBe(-post.y);
    expect(postLaunch(post, { x: -100, y: 0 }, 0).dx).toBeCloseTo(post.x - post.halfWidth);
    for (const spread of [-1, -0.5, 0.5, 1]) {
      expect(postLaunch(post, { x: 100, y: 0 }, spread).dx).toBeGreaterThanOrEqual(post.x - 1e-9);
    }
  });

  it('spreads deck shots along the hull the ship faces, from the rail on the mark side', () => {
    const towardViewer = { x: 0, y: 100 };
    const bow = deckLaunch(EAST, towardViewer, 1);
    const stern = deckLaunch(EAST, towardViewer, -1);
    expect(bow.dx).toBeGreaterThan(0);
    expect(stern.dx).toBeCloseTo(-bow.dx);
    expect(bow.dy).toBeGreaterThan(0);
    expect(Math.abs(bow.dy)).toBeLessThan(Math.abs(bow.dx));

    const northBow = deckLaunch(NORTH, { x: 100, y: 0 }, 1);
    expect(northBow.dy).toBeLessThan(0);
    expect(northBow.dx).toBeGreaterThan(0);
    expect(Math.abs(northBow.dy)).toBeGreaterThan(Math.abs(northBow.dx));
  });

  it('keeps a deck shot leaving from its first spot when the ship turns and the bowman dies', () => {
    const ship = (gfxFacing: number) => entity(10, 1, 1, { Vehicle: { facing: gfxFacing } });
    const bowman = { id: 11, components: { Rider: { vehicle: 10, boarding: false, leaving: null } } };
    const shot = shotAt(12, 1, 1, {
      source: 11,
      target: null,
      munitionType: 1,
      originX: ONE,
      originY: ONE,
      aimX: 9 * ONE,
      aimY: ONE,
      cover: null,
      impact: null,
    });
    const arrowAt = (snapshot: ReturnType<typeof snapshotOf>, incremental?: IncrementalScene) => {
      const arrow = collectSpriteScene(snapshot, {}, undefined, undefined, incremental).items.find(
        (d) => d.ref === 12,
      );
      return { x: arrow?.x, y: arrow?.y, lift: arrow?.lift };
    };
    const incremental = new IncrementalScene();
    const first = arrowAt(snapshotOf([ship(GFX_EAST), bowman, shot]), incremental);
    const later = snapshotOf([ship(GFX_NORTH), shot]);
    expect(arrowAt(later, incremental)).toEqual(first);
    // Read afresh, the same shot has lost its bowman and leaves from the bow height on the ship's anchor.
    expect(arrowAt(later).lift).toBeLessThan(first.lift ?? 0);
  });

  it('draws the arrow of the class his weapon plays the shooter as, kept after the shooter dies', () => {
    const long = { length: 1.3, thickness: 1.2 };
    const short = { length: 0.8, thickness: 1 };
    const SOLDIER = 31;
    const LONG_BOWMAN = 41;
    const LONG_BOW_GOOD = 42;
    const TRIBE = 2;
    const archer = entity(30, 1, 1, {
      Settler: { tribe: TRIBE, jobType: SOLDIER },
      Equipment: { weapon: { goodType: LONG_BOW_GOOD, degreeOfUse: 0 } },
    });
    const shot = shotAt(31, 1, 1, {
      source: 30,
      target: null,
      munitionType: 1,
      originX: ONE,
      originY: ONE,
      aimX: 9 * ONE,
      aimY: ONE,
      cover: null,
      impact: null,
    });
    const shapeIn = (snapshot: ReturnType<typeof snapshotOf>, incremental?: IncrementalScene) =>
      collectSpriteScene(
        snapshot,
        {
          shotShapes: (tribe, job) => (tribe === TRIBE && job === LONG_BOWMAN ? long : short),
          playedJobOf: (who) => (who.weaponGood === LONG_BOW_GOOD ? LONG_BOWMAN : who.jobType),
        },
        undefined,
        undefined,
        incremental,
      ).items.find((d) => d.ref === 31)?.shotShape;
    const incremental = new IncrementalScene();
    expect(shapeIn(snapshotOf([archer, shot]), incremental)).toBe(long);
    expect(shapeIn(snapshotOf([shot]), incremental)).toBe(long);
    expect(shapeIn(snapshotOf([shot]))).toBe(short);
  });
});
