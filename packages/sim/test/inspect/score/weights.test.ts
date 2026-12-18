import { type ContentSet, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { scoreWeights } from '../../../src/index.js';
import { RANGED_RATE_PCT_PER_REACH, UNARMED_KIT_POINTS } from '../../../src/inspect/score/tuning.js';
import { KIT_POINT_TENTHS } from '../../../src/inspect/score/weights.js';
import { AXE_SOLDIER, SOLDIER_AXE_GOOD } from '../../fixtures/content/armed.js';
import { combatContent } from '../../fixtures/content/combat.js';
import { economyContent } from '../../fixtures/content/economy.js';
import { TEST_MANIFEST } from '../../fixtures/content/index.js';
import { withLooks } from '../../fixtures/content/looks.js';
import { societyContent } from '../../fixtures/content/societies.js';

const VIKING = 1;
const SOLDIER = 31;
const BOW_SOLDIER = 33;
const BOW_GOOD = 20;
/** The fixture's leather armor good: material 1, blocking 10. */
const LEATHER_GOOD = 1;
const ARROW = 1;
const BOW_REACH = 10;
const AXE_DAMAGE = { '0': 50, '1': 40 };
const UNARMED_TENTHS = UNARMED_KIT_POINTS * KIT_POINT_TENTHS;

/** The fixture's soldier armed with a fist, an axe and a bow; the axe and the bow hit equally hard. */
function soldierContent(): ContentSet {
  const row = (typeId: number, id: string, jobType: number, extra: object) => ({
    typeId,
    id,
    tribeType: VIKING,
    jobType,
    minRange: 1,
    maxRange: 1,
    ...extra,
  });
  return parseContentSet(
    withLooks({
      manifest: TEST_MANIFEST,
      ...economyContent,
      ...combatContent,
      ...societyContent,
      goods: [
        ...economyContent.goods,
        { typeId: SOLDIER_AXE_GOOD, id: 'soldier_axe', weight: 1, equip: { category: 'weapon' } },
        { typeId: BOW_GOOD, id: 'soldier_bow', weight: 1, equip: { category: 'weapon' } },
      ],
      jobs: [
        ...economyContent.jobs,
        { typeId: AXE_SOLDIER, id: 'soldier_axe', plays: { profession: SOLDIER, armed: true } },
        { typeId: BOW_SOLDIER, id: 'soldier_bow', plays: { profession: SOLDIER, armed: true } },
      ],
      weapons: [
        ...combatContent.weapons,
        row(20, 'fist', SOLDIER, { damage: { '0': 20, '1': 30 } }),
        row(21, 'soldier_axe', AXE_SOLDIER, { goodType: SOLDIER_AXE_GOOD, damage: AXE_DAMAGE }),
        row(22, 'soldier_bow', BOW_SOLDIER, {
          goodType: BOW_GOOD,
          maxRange: BOW_REACH,
          munitionType: ARROW,
          speed: 8,
          damage: AXE_DAMAGE,
        }),
      ],
    }),
  );
}

describe('score weights', () => {
  it('weighs a bare fighter at the unit, and a weapon, armor and a reach above it', () => {
    const weights = scoreWeights(soldierContent());
    expect(weights.kitTenths(undefined, undefined)).toBe(UNARMED_TENTHS);
    const axe = weights.kitTenths(SOLDIER_AXE_GOOD, undefined);
    // Bare and leather after its blocking averaged: the axe lands 40 a blow, the fist 20.
    expect(axe / UNARMED_TENTHS).toBeCloseTo(Math.sqrt(40 / 20), 2);
    expect(weights.kitTenths(SOLDIER_AXE_GOOD, LEATHER_GOOD)).toBeGreaterThan(axe);
    const reach = 1 + (RANGED_RATE_PCT_PER_REACH * BOW_REACH) / 100;
    expect(weights.kitTenths(BOW_GOOD, undefined) / KIT_POINT_TENTHS).toBeCloseTo(
      (axe / KIT_POINT_TENTHS) * Math.sqrt(reach),
      0,
    );
  });

  it('raises a fighter with experience, a shooter by the blows he takes alone', () => {
    const weights = scoreWeights(soldierContent());
    expect(weights.experiencePct(SOLDIER_AXE_GOOD, 0)).toBe(100);
    // Full experience: blows x1.4 and blows taken x0.6.
    const full = 1_000_000;
    expect(weights.experiencePct(SOLDIER_AXE_GOOD, full)).toBe(Math.floor(Math.sqrt((10_000 * 1.4) / 0.6)));
    expect(weights.experiencePct(BOW_GOOD, full)).toBe(Math.floor(Math.sqrt(10_000 / 0.6)));
  });
});
