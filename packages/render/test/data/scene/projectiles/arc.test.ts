import { describe, expect, it } from 'vitest';
import {
  BOW_LAUNCH_HEIGHT_PX,
  COVER_LAUNCH_HEIGHT_PX,
  PROJECTILE_ARC_PEAK_FRACTION,
  SHOT_STRIKE_HEIGHT_PX,
} from '../../../../src/data/scene/index.js';
import { buildScene, ONE, tileToScreen } from '../../../../src/index.js';
import { entity, FLAT_3x2, shotAt, snapshotOf } from '../../../support/fixtures.js';

describe('buildScene - projectile arc & aim', () => {
  it('draws a shot on its chord by the snapshot tick, reaching the aim the tick before it lands', () => {
    const chord = { originX: 0, originY: ONE, aimX: 2 * ONE, aimY: ONE, launchTick: 10, landTick: 15 };
    const drawnAt = (tick: number) =>
      buildScene(snapshotOf([{ id: 1, components: { Projectile: chord } }], tick), FLAT_3x2).find(
        (d) => d.kind === 'projectile',
      );
    const from = tileToScreen(0, 1);
    const to = tileToScreen(2, 1);
    expect(drawnAt(10)?.x).toBeCloseTo(from.x);
    expect(drawnAt(12)?.x).toBeCloseTo((from.x + to.x) / 2);
    expect(drawnAt(14)?.x).toBeCloseTo(to.x);
  });

  function projectileFrom(target: number, ox: number, oy: number, ax = 2, ay = 1): Record<string, unknown> {
    return {
      target,
      source: 3,
      damage: 34,
      speed: 8,
      munitionType: 1,
      originX: ox * ONE,
      originY: oy * ONE,
      aimX: ax * ONE,
      aimY: ay * ONE,
    };
  }

  /** A ground lob's height halfway between the bow and the strike height, plus the lob's `peak`. */
  const midFlightLift = (peak: number) => (BOW_LAUNCH_HEIGHT_PX + SHOT_STRIKE_HEIGHT_PX) / 2 + peak;

  it('lobs a projectile with a readable origin: peak lift at mid-chord, depth untouched', () => {
    // Origin (0,1) to target (2,1) is a 2-cell chord of 136 px, and the shot sits exactly halfway, so
    // p = 0.5: the lob stands at its peak and the tangent only follows the bow-to-torso drop.
    const shot = shotAt(1, 1, 1, projectileFrom(2, 0, 1));
    const target = entity(2, 2, 1, { Settler: { tribe: 0 } });
    // A control shot with no chord, and so no arc, on the same cell: the arc must ride the lift channel
    // only, or mid-lob occlusion order reshuffles.
    const flatShot = shotAt(4, 1, 1);
    const scene = buildScene(snapshotOf([shot, target, flatShot]), FLAT_3x2);
    const arrow = scene.find((d) => d.kind === 'projectile' && d.ref === 1);
    const chord = tileToScreen(2, 1).x - tileToScreen(0, 1).x;
    expect(arrow?.lift).toBeCloseTo(midFlightLift(chord * PROJECTILE_ARC_PEAK_FRACTION)); // 4·peak·½·½ = peak
    expect(arrow?.rotation).toBeCloseTo(Math.atan2(BOW_LAUNCH_HEIGHT_PX - SHOT_STRIKE_HEIGHT_PX, chord));
    const flat = scene.find((d) => d.kind === 'projectile' && d.ref === 4);
    expect(arrow?.depth).toBe(flat?.depth);
  });

  it('leaves the bow at hand height and comes down at the torso, never at the feet', () => {
    const target = entity(2, 2, 1, { Settler: { tribe: 0 } });
    const liftAt = (x: number) =>
      buildScene(snapshotOf([shotAt(1, x, 1, projectileFrom(2, 0, 1)), target]), FLAT_3x2).find(
        (d) => d.kind === 'projectile',
      )?.lift;
    expect(liftAt(0)).toBeCloseTo(BOW_LAUNCH_HEIGHT_PX);
    expect(liftAt(2)).toBeCloseTo(SHOT_STRIKE_HEIGHT_PX);
  });

  /** The same payload, loosed from building `cover`'s gallery instead of open ground. */
  function coveredProjectileFrom(
    target: number,
    ox: number,
    oy: number,
    cover: number,
  ): Record<string, unknown> {
    return { ...projectileFrom(target, ox, oy), cover };
  }

  it('drops a garrison shot down the gallery height: full at the bow, nearly spent near the mark', () => {
    // Over the same 2-cell chord as the lob above: a shot still at the tower (p = 0) hangs at the
    // gallery's full height, and one at (1.8, 1) (p = 0.9) has fallen to (h−s)·(1−p²) over the strike
    // height s.
    const target = entity(2, 2, 1, { Settler: { tribe: 0 } });
    const bowScene = buildScene(
      snapshotOf([shotAt(1, 0, 1, coveredProjectileFrom(2, 0, 1, 9)), target]),
      FLAT_3x2,
    );
    expect(bowScene.find((d) => d.kind === 'projectile')?.lift).toBeCloseTo(COVER_LAUNCH_HEIGHT_PX);

    const nearScene = buildScene(
      snapshotOf([shotAt(1, 1.8, 1, coveredProjectileFrom(2, 0, 1, 9)), target]),
      FLAT_3x2,
    );
    const spent = SHOT_STRIKE_HEIGHT_PX + (COVER_LAUNCH_HEIGHT_PX - SHOT_STRIKE_HEIGHT_PX) * (1 - 0.9 ** 2);
    expect(nearScene.find((d) => d.kind === 'projectile')?.lift).toBeCloseTo(spent);
  });

  it('keeps a multi-row diagonal on one projected chord instead of following the stagger wave', () => {
    const aim = entity(2, 4, 4, { Settler: { tribe: 0 } });
    const drawAt = (x: number, y: number) => {
      const shot = shotAt(1, x, y, projectileFrom(2, 0, 0, 4, 4));
      return buildScene(snapshotOf([shot, aim]), FLAT_3x2).find((d) => d.kind === 'projectile');
    };
    const quarter = drawAt(1, 1);
    const half = drawAt(2, 2);
    const threeQuarters = drawAt(3, 3);
    const start = tileToScreen(0, 0);
    const end = tileToScreen(4, 4);

    // Raw projection at the odd rows would shift x by +34 px. The flight path instead samples the
    // stable projected release chord at equal map-space progress.
    expect(quarter?.x).toBeCloseTo(start.x + (end.x - start.x) * 0.25);
    expect(half?.x).toBeCloseTo(start.x + (end.x - start.x) * 0.5);
    expect(threeQuarters?.x).toBeCloseTo(start.x + (end.x - start.x) * 0.75);
    expect((half?.x ?? 0) - (quarter?.x ?? 0)).toBeCloseTo((threeQuarters?.x ?? 0) - (half?.x ?? 0));
  });
});
