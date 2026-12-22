import { describe, expect, it } from 'vitest';
import { collectSpriteScene, IncrementalScene } from '../../../../src/data/scene/build/sprite-scene.js';
import { postLaunch } from '../../../../src/data/scene/projectiles/launch.js';
import { ONE } from '../../../../src/index.js';
import { entity, shotAt, snapshotOf } from '../../../support/fixtures.js';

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
