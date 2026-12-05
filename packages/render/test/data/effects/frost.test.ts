import { components } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { frostMelts, frostShare, packedFrost } from '../../../src/data/effects/frost.js';
import { assignSettlerFields } from '../../../src/data/scene/build/collect-fields.js';
import { newDrawItem } from '../../../src/data/scene/draw-item.js';

const { FROST_FULL, FROST_THAW_PER_TICK } = components;
const REF = 7;
const AMOUNT_BYTE = 256;

describe('frost on a drawn body', () => {
  it('melts from the tick it was recorded at, and holds while frozen solid', () => {
    const chilled = { ref: REF, frost: FROST_FULL / 2, frostTick: 100 };
    expect(frostShare(chilled, 100)).toBe(0.5);
    expect(frostShare(chilled, 100 + FROST_FULL / (4 * FROST_THAW_PER_TICK))).toBe(0.25);
    expect(frostMelts(chilled, 100)).toBe(true);
    const gone = 100 + FROST_FULL / (2 * FROST_THAW_PER_TICK);
    expect(packedFrost(chilled, gone)).toBe(0);
    expect(frostMelts(chilled, gone)).toBe(false);

    const frozen = { ref: REF, frost: FROST_FULL };
    expect(frostShare(frozen, 5000)).toBe(1);
    expect(frostMelts(frozen, 5000)).toBe(false);
    expect(packedFrost(frozen, 5000) % AMOUNT_BYTE).toBe(AMOUNT_BYTE - 1);
    expect(packedFrost({ ref: REF }, 0)).toBe(0);
  });

  it('draws a frozen body in the clip the ice caught it in', () => {
    const item = newDrawItem('settler', REF, 0, 0, 0, 'acting');
    const frozenFor = 40;
    const tick = 500;
    assignSettlerFields(
      item,
      {
        CurrentAtomic: {
          atomicId: 82,
          duration: 360,
          effect: { kind: 'frozen', pose: { atomicId: 24, elapsed: 3, duration: 9 } },
        },
        AtomicClock: { startedAt: tick - frozenFor },
        Frost: { amount: FROST_FULL, tick: tick - frozenFor },
      },
      82,
      undefined,
      tick,
      undefined,
    );
    expect(item).toMatchObject({
      atomicId: 24,
      elapsed: 3,
      atomicDuration: 9,
      clipStart: tick - frozenFor - 3,
      frost: FROST_FULL,
    });
    expect(item.frostTick).toBeUndefined();
  });
});
