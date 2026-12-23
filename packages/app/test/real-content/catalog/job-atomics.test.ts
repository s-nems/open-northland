import { systems } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { hasRealIr, loadContentUnderTest } from '../helpers.js';

/**
 * The base-job chain over the REAL extracted job table - the join the fallback catalog cannot prove
 * (its jobs are all roots). `jobtypes.ini` `baseatomics` names a parent job, so most of the table
 * grants nothing directly: the armed soldiers, the sea trades and `adult_animal` carry an empty
 * `allowatomic` and are their base's set exactly. If an upstream rename or a re-extraction broke the
 * chain, every one of those jobs would silently lose its whole vocabulary instead of failing loudly.
 */
const CIVILIST = 6;
const SOLDIER_UNARMED = 31;
const SOLDIER_SPEAR_IRON = 33;
const HERO_SPEAR = 43;

/** The clips the base-job chain resolves over the real tribe table: a gap in a job's own `setatomic` rows
 *  is filled from the nearest parent that may run the atomic, never straight from the civilian. */
describe.runIf(hasRealIr())('atomic clips through the real base-job chain', () => {
  const SLEEP = 8;
  const PRAY = 12;
  const STORE_PICKUP = 22;
  const SOLDIER_DRILL = 90;
  const CARRIER = 24;

  it("plays an armed soldier's and a hero's gaps from the soldier, and a trade's from the civilian", async () => {
    const { real } = await loadContentUnderTest();
    const viking = real.tribes.find((tribe) => tribe.id === 'viking')?.typeId;
    if (viking === undefined) throw new Error('no viking tribe');
    const clip = (job: number, atomic: number) =>
      systems.atomicClipName(real, systems.playedIdentity(viking, job), atomic);
    expect(clip(SOLDIER_SPEAR_IRON, SLEEP)).toBe(clip(SOLDIER_UNARMED, SLEEP));
    expect(clip(SOLDIER_SPEAR_IRON, SLEEP)).not.toBe(clip(CIVILIST, SLEEP));
    expect(clip(HERO_SPEAR, SOLDIER_DRILL)).toBe(clip(SOLDIER_UNARMED, SOLDIER_DRILL));
    expect(clip(SOLDIER_UNARMED, SOLDIER_DRILL)).toBeDefined();
    expect(clip(CARRIER, STORE_PICKUP)).toBe(clip(CIVILIST, STORE_PICKUP));
    // The soldier class inherits the unarmed soldier's ban on prayer, so the hero finds no prayer clip.
    expect(clip(HERO_SPEAR, PRAY)).toBeUndefined();
  });
});
