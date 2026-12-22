import { setActiveLocale } from '@open-northland/i18n';
import type { KnowledgeWeapon } from '@open-northland/world-view/knowledge/model';
import { describe, expect, it } from 'vitest';
import { cadenceText, equipEffects, statusText } from '../../../src/hud/knowledge/entry-format.js';

const SPEAR = 2;
const TICKS_PER_SECOND = 12;

const weapon = (over: Partial<KnowledgeWeapon>): KnowledgeWeapon => ({
  typeId: 1,
  id: 'spear',
  jobType: 32,
  jobName: null,
  goodType: null,
  goodName: null,
  mainType: SPEAR,
  weight: 0,
  minRange: 1,
  maxRange: 1,
  damage: {},
  clipTicks: TICKS_PER_SECOND * 2,
  blows: 1,
  usable: true,
  arrowBlockPct: null,
  ...over,
});

describe('entry formatting', () => {
  it('caps the missing names and counts the rest', () => {
    const line = statusText({ kind: 'locked', missing: ['a', 'b', 'c', 'd', 'e'] });
    expect(line).toContain('a, b, c');
    expect(line).not.toContain('d,');
    expect(line).toContain('2');
    expect(statusText({ kind: 'available' })).toBeNull();
  });

  it('reads a good effect off its equip fields', () => {
    const effects = equipEffects(
      { category: 'misc', wears: true, uses: 2, restorePct: { hunger: 50, fatigue: 50 } },
      (ticks) => ticks,
    );
    expect(effects).toHaveLength(2);
    expect(effects.every((line) => line.includes('50'))).toBe(true);
  });

  it('formats through the active locale', () => {
    setActiveLocale('pol');
    expect(cadenceText(weapon({ clipTicks: 15 }))).toContain('1,3');
    setActiveLocale('eng');
    expect(cadenceText(weapon({ clipTicks: 15 }))).toContain('1.3');
    setActiveLocale('pol');
  });
});
