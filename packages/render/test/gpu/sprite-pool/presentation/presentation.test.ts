import { describe, expect, it } from 'vitest';
import type { DrawItem } from '../../../../src/data/scene/index.js';
import {
  type MotionTrack,
  STALL_TICKS_TO_IDLE,
  snapDistanceForKind,
} from '../../../../src/gpu/sprite-pool/presentation/motion.js';
import {
  animationClock,
  easeReveal,
  revealedItem,
  walkPose,
} from '../../../../src/gpu/sprite-pool/presentation/presentation.js';

const TICK = 100;
const LAST_FACING = 5;
const ANCHOR = { ref: 1, x: 0, y: 0, depth: 0 } as const;

const WALKER: DrawItem = { ...ANCHOR, kind: 'settler', state: 'moving', facing: 3 };
/** A re-pathing walker: still `moving`, but with no heading to read this tick. */
const HEADINGLESS_WALKER: DrawItem = { ...ANCHOR, kind: 'settler', state: 'moving' };
const IDLE_SETTLER: DrawItem = { ...ANCHOR, kind: 'settler', state: 'idle' };
const SITE: DrawItem = { ...ANCHOR, kind: 'building', state: 'idle', builtPct: 90 };
function motion(stillTicks: number): MotionTrack {
  return {
    tick: 0,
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
    stillTicks,
    snapDistance: snapDistanceForKind('settler'),
  };
}

const WALKING = motion(0);
const STALLED = motion(STALL_TICKS_TO_IDLE);

describe('walkPose', () => {
  it('presents the idle pose for a settler whose anchor has sat still while state reads moving', () => {
    expect(walkPose(WALKER, 'settler', STALLED, undefined).state).toBe('idle');
  });

  it('keeps the last facing when a stalled route switches to idle', () => {
    const posed = walkPose(HEADINGLESS_WALKER, 'settler', STALLED, LAST_FACING);
    expect(posed.state).toBe('idle');
    expect(posed.facing).toBe(LAST_FACING);
  });

  it('reuses the last real facing across the one-tick heading gap of a re-pathing walker', () => {
    expect(walkPose(HEADINGLESS_WALKER, 'settler', WALKING, LAST_FACING).facing).toBe(LAST_FACING);
  });

  it('keeps an arriving animal facing along its last step instead of turning to the default', () => {
    expect(walkPose(IDLE_SETTLER, 'settler', WALKING, LAST_FACING).facing).toBe(LAST_FACING);
    expect(walkPose(IDLE_SETTLER, 'settler', WALKING, undefined)).toBe(IDLE_SETTLER);
  });

  it('keeps action and authored indoor headings independent of the last walk', () => {
    const acting = { ...HEADINGLESS_WALKER, state: 'acting' } as const;
    const indoor = { ...IDLE_SETTLER, inHouse: true };
    expect(walkPose(acting, 'settler', WALKING, LAST_FACING)).toBe(acting);
    expect(walkPose(indoor, 'settler', WALKING, LAST_FACING)).toBe(indoor);
  });
});

describe('animationClock', () => {
  it('offsets a settler by its entity id, so standing crowds do not idle in unison', () => {
    const a = animationClock({ ...IDLE_SETTLER, ref: 1 }, TICK);
    const b = animationClock({ ...IDLE_SETTLER, ref: 2 }, TICK);
    expect(a).not.toBe(b);
    // The offset is a constant phase, not a speed change: the clock still advances 1 per tick.
    expect(animationClock({ ...IDLE_SETTLER, ref: 1 }, TICK + 1)).toBe(a + 1);
  });

  it('freezes a fog ghost, so an animating mill cannot leak that the building is still manned', () => {
    expect(animationClock({ ...SITE, ghost: true }, TICK)).toBe(0);
  });

  it('freezes a frozen indoor portrait subject to a standing pose', () => {
    expect(animationClock({ ...WALKER, frozen: true }, TICK)).toBe(0);
  });
});

describe('easeReveal', () => {
  it('initialises a first-seen site straight to its target instead of growing from zero', () => {
    expect(easeReveal(undefined, 40)).toBeCloseTo(0.4);
  });

  it('clears the reveal once no progress is reported', () => {
    expect(easeReveal(0.5, undefined)).toBeUndefined();
  });
});

describe('revealedItem', () => {
  it('never presents an in-progress site as complete - completion is the sim dropping the field', () => {
    expect(revealedItem(SITE, 1).builtPct).toBe(99);
  });
});
