import type { KnowledgeWeapon } from '@open-northland/world-view/knowledge/model';
import { describe, expect, it } from 'vitest';
import { knowledgeContent } from '../../../../content/test/support/knowledge-content.js';
import { createKnowledgeBase } from '../../../src/hud/knowledge/base.js';
import {
  CAP_POINTS,
  type CombatTarget,
  combatTargets,
  HIT_DIRECTION,
  landed,
  MONSTER_TARGET,
  NO_MODIFIERS,
  type TargetId,
} from '../../../src/hud/knowledge/combat.js';

const SPEAR = 2;
const BOW = 6;
const CATAPULT = 7;
const BLOCKING = 5;

const weapon = (over: Partial<KnowledgeWeapon> = {}): KnowledgeWeapon => ({
  typeId: 1,
  id: 'iron_spear',
  jobType: 33,
  jobName: null,
  goodType: 40,
  goodName: null,
  mainType: SPEAR,
  weight: 0,
  minRange: 1,
  maxRange: 1,
  damage: { '0': 100, '2': 80, '6': 40, '7': 30 },
  clipTicks: 24,
  blows: 2,
  usable: true,
  arrowBlockPct: null,
  ...over,
});

const base = createKnowledgeBase(knowledgeContent());
const target = (id: TargetId): CombatTarget => {
  const found = combatTargets(base).find((t) => t.id === id);
  if (found === undefined) throw new Error(`no target ${id}`);
  return found;
};

describe('landed', () => {
  it('turns a blow from behind up before the armour blocks', () => {
    const behind = { ...NO_MODIFIERS, direction: HIT_DIRECTION.behind };
    expect(landed(weapon(), target('leather'), behind)).toBe(120 - BLOCKING);
  });

  it('gives a building the experience and the amulet, added, but no direction or block', () => {
    const strong = { ...NO_MODIFIERS, points: CAP_POINTS, strength: true, direction: HIT_DIRECTION.behind };
    expect(landed(weapon(), target('building'), strong)).toBe(54); // 30 * (1 + 0.4 + 0.4)
  });

  it('gives a monster its own column, else the bare one, turned by direction and taking no defence amulet', () => {
    const behind = { ...NO_MODIFIERS, direction: HIT_DIRECTION.behind, defense: true };
    expect(landed(weapon({ damage: { '0': 100, '9': 60 } }), MONSTER_TARGET, behind)).toBe(90);
    expect(landed(weapon(), MONSTER_TARGET)).toBe(100);
  });

  it('gives a vehicle the bare column of the weapon, no experience', () => {
    expect(landed(weapon(), target('vehicle'), { ...NO_MODIFIERS, points: CAP_POINTS })).toBe(40);
  });

  it('gives a hero no fight experience', () => {
    const hero = weapon({ id: 'hero_spear' });
    expect(landed(hero, target('bare'), { ...NO_MODIFIERS, points: CAP_POINTS })).toBe(100);
  });

  it('gives a ranged shot no fight experience', () => {
    const bow = weapon({ id: 'long_bow', mainType: BOW });
    expect(landed(bow, target('bare'), { ...NO_MODIFIERS, points: CAP_POINTS })).toBe(100);
  });

  it('never lets an amulet raise a catapult or a building shot', () => {
    const strength = { ...NO_MODIFIERS, strength: true };
    expect(landed(weapon({ id: 'catapult', mainType: CATAPULT }), target('bare'), strength)).toBe(100);
    expect(landed(weapon({ id: 'house_bow', mainType: BOW }), target('bare'), strength)).toBe(100);
  });
});
