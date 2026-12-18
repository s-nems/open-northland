import { describe, expect, it } from 'vitest';
import { createDefeatLog } from '../../../../src/hud/statistics/result/defeats.js';

const SURRENDER_TICK = 120;
const DEFEAT_TICK = 300;

describe('defeat log', () => {
  it('keeps the first end of each seat, a surrender before its defeat, and skips a script announcement', () => {
    const log = createDefeatLog();
    log.onEvents([{ kind: 'playerDefeated', player: 1, scripted: true }], SURRENDER_TICK);
    log.onEvents([{ kind: 'playerSurrendered', player: 2 }], SURRENDER_TICK);
    log.onEvents(
      [
        { kind: 'playerDefeated', player: 2 },
        { kind: 'playerDefeated', player: 1 },
      ],
      DEFEAT_TICK,
    );
    expect(log.tickOf(1)).toBe(DEFEAT_TICK);
    expect(log.tickOf(2)).toBe(SURRENDER_TICK);
    expect(log.tickOf(0)).toBeUndefined();
  });
});
