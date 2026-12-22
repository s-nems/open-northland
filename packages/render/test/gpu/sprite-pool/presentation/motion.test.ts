import { describe, expect, it } from 'vitest';
import {
  isStalled,
  type MotionTrack,
  SNAP_DISTANCE,
  STALL_TICKS_TO_IDLE,
  snapDistanceForKind,
  trackMotion,
} from '../../../../src/gpu/sprite-pool/presentation/motion.js';

/**
 * The gait phase is a walk-cycle clock scaled by ground actually covered: one authored frame per tick
 * at full cruise, while a cell crossing still takes 18 ticks.
 */

const WALK_TICKS_PER_CELL = 18;
const FULL_GAIT_PX_PER_TICK = 68 / WALK_TICKS_PER_CELL;

function fresh(snapDistance = SNAP_DISTANCE): MotionTrack {
  return {
    tick: -1,
    x: 0,
    y: 0,
    lift: 0,
    prevX: 0,
    prevY: 0,
    drawX: 0,
    drawY: 0,
    rotation: 0,
    prevRotation: 0,
    drawRotation: 0,
    gaitPhase: 0,
    prevGaitPhase: 0,
    stillTicks: 0,
    snapDistance,
  };
}

function drawnAt(
  m: MotionTrack,
  tick: number,
  x: number,
  y: number,
  alpha: number,
): { x: number; y: number } {
  trackMotion(m, tick, x, y, alpha);
  return { x: m.drawX, y: m.drawY };
}

describe('trackMotion - the inter-tick interpolation decision', () => {
  it('snaps both anchors on first sight (no glide in from the origin)', () => {
    const m = fresh();
    expect(drawnAt(m, 5, 100, 50, 0.5)).toEqual({ x: 100, y: 50 });
  });

  it('lerps from the previous tick anchor to the current one by alpha', () => {
    const m = fresh();
    trackMotion(m, 1, 100, 50, 0); // first sight, so it snaps
    expect(drawnAt(m, 2, 108, 50, 0.25)).toEqual({ x: 102, y: 50 });
    expect(drawnAt(m, 2, 108, 50, 0.75)).toEqual({ x: 106, y: 50 });
  });

  it('snaps (never lerps) across a teleport-sized jump', () => {
    const m = fresh();
    trackMotion(m, 1, 0, 0, 0);
    // 500 px in one tick is a respawn, not a walk, so both anchors jump and alpha is irrelevant.
    expect(drawnAt(m, 2, 500, 0, 0.5)).toEqual({ x: 500, y: 0 });
  });

  it('keeps lerping over a multi-tick catch-up step (within the snap band)', () => {
    const m = fresh();
    trackMotion(m, 1, 0, 0, 0);
    // Three sim ticks in one frame is ~26 px for a walker, lerped from the last drawn tick.
    expect(drawnAt(m, 4, 26, 0, 0.5)).toEqual({ x: 13, y: 0 });
  });
});

describe('projectile snap policy', () => {
  const CATCH_UP_TICKS = 3;
  /** Travel the walker band rejects outright, as a few ticks of any real flight would. */
  const OVER_BAND_PX = SNAP_DISTANCE * 2;

  it('gives a projectile a wider band than a walker', () => {
    expect(snapDistanceForKind('projectile')).toBeGreaterThan(snapDistanceForKind('settler'));
  });

  it('glides a catch-up frame the walker policy would snap', () => {
    const walker = fresh();
    trackMotion(walker, 1, 0, 0, 0);
    trackMotion(walker, 1 + CATCH_UP_TICKS, OVER_BAND_PX, 0, 0.5);
    expect(walker.drawX).toBe(OVER_BAND_PX); // the walker band reads it as a teleport

    const arrow = fresh(snapDistanceForKind('projectile'));
    trackMotion(arrow, 1, 0, 0, 0);
    trackMotion(arrow, 1 + CATCH_UP_TICKS, OVER_BAND_PX, 0, 0.5);
    expect(arrow.drawX).toBe(OVER_BAND_PX / 2); // the flight stays continuous
  });
});

describe('projectile rotation interpolation', () => {
  it('takes the shortest path across the +/-PI wrap', () => {
    const m = fresh(snapDistanceForKind('projectile'));
    const degrees = (value: number) => (value * Math.PI) / 180;
    trackMotion(m, 0, 0, 0, 0, undefined, degrees(170));
    trackMotion(m, 1, 10, 0, 0.5, undefined, degrees(-170));

    expect(m.drawRotation).toBeCloseTo(Math.PI);
    expect(m.rotation - m.prevRotation).toBeCloseTo(degrees(20));
  });
});

describe('motion gait phase', () => {
  it('advances one frame per tick at full cruise without changing the 18-tick cell crossing', () => {
    const m = fresh();
    trackMotion(m, 0, 0, 0, 1); // a first sighting snaps, so it adds no strides
    for (let t = 1; t <= WALK_TICKS_PER_CELL; t++) {
      trackMotion(m, t, t * FULL_GAIT_PX_PER_TICK, 0, 1);
    }
    expect(m.gaitPhase).toBeCloseTo(WALK_TICKS_PER_CELL);
  });

  it('slows proportionally when the anchor advances less than the gait (no walk-in-place)', () => {
    const m = fresh();
    trackMotion(m, 0, 0, 0, 1);
    for (let t = 1; t <= 10; t++) {
      trackMotion(m, t, t * FULL_GAIT_PX_PER_TICK * 0.2, 0, 1); // pressed to 20%
    }
    expect(m.gaitPhase).toBeCloseTo(2); // legs retain 20% of the one-frame-per-tick cadence
  });
});

describe('stall detection - a moving state with no displacement must read idle, not frozen mid-stride', () => {
  it('keeps a slow laden walker moving instead of switching it to idle', () => {
    const m = fresh();
    trackMotion(m, 0, 0, 0, 1);
    for (let tick = 1; tick <= 12; tick++) {
      trackMotion(m, tick, 0, tick * 0.25, 1);
      expect(isStalled(m)).toBe(false);
    }
    expect(m.gaitPhase).toBeGreaterThan(0);
  });

  it('flags a track stalled after STALL_TICKS_TO_IDLE still ticks, and real travel clears it', () => {
    const m = fresh();
    trackMotion(m, 0, 0, 0, 1); // first sight
    trackMotion(m, 1, FULL_GAIT_PX_PER_TICK, 0, 1); // one real step
    for (let t = 2; t < 2 + STALL_TICKS_TO_IDLE; t++) {
      expect(isStalled(m)).toBe(false); // a normal stop must not flicker to idle early
      trackMotion(m, t, FULL_GAIT_PX_PER_TICK, 0, 1); // standing on the same anchor
    }
    expect(isStalled(m)).toBe(true);
    trackMotion(m, 10, FULL_GAIT_PX_PER_TICK * 2, 0, 1);
    expect(isStalled(m)).toBe(false);
  });
});
