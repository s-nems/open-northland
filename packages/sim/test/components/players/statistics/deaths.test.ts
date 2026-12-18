import { describe, expect, it } from 'vitest';
import {
  appendDeathRecord,
  DEATH_LOG_PAGE_RECORDS,
  DEATH_LOG_PAGES,
  deathRecords,
  playerCombatLedger,
  recordDeathCause,
} from '../../../../src/components/index.js';
import { type Entity, World } from '../../../../src/ecs/world.js';

const PLAYER = 4;
const VIKING = 1;
const CIVILIAN = 6;

describe('death log', () => {
  it('drops its oldest page past the cap while the cause totals keep every death', () => {
    const world = new World();
    const deaths = DEATH_LOG_PAGES * DEATH_LOG_PAGE_RECORDS + 1;
    for (let tick = 0; tick < deaths; tick++) {
      appendDeathRecord(world, PLAYER, {
        tick,
        settler: (tick + 1) as Entity,
        tribe: VIKING,
        jobType: CIVILIAN,
        kind: 'civilian',
        cause: 'starvation',
      });
      recordDeathCause(world, PLAYER, 'starvation');
    }

    const kept = deathRecords(world, PLAYER);
    expect(kept[0]?.tick).toBe(DEATH_LOG_PAGE_RECORDS);
    expect(kept.at(-1)?.tick).toBe(deaths - 1);
    expect(playerCombatLedger(world, PLAYER).deaths.starvation).toBe(deaths);
  });
});
