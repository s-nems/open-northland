import { describe, expect, it } from 'vitest';
import { nearestContent } from '../../src/edits/content-names.js';

const JOBS = [
  'woman',
  'civilian',
  'builder',
  'armorer',
  'sewer',
  'fisher',
  'fisher_sea',
  'carrier',
  'soldier_unarmed',
  'soldier_spear_wooden',
  'soldier_spear_iron',
  'soldier_sword_short',
  'soldier_sword_long',
  'soldier_bow_short',
  'soldier_bow_long',
  'hero_spear_siegfried',
  'hero_sword_bjarni',
  'heroine_bow_xena',
];
const GOODS = [
  'water',
  'stone',
  'wood',
  'iron',
  'tool_wooden',
  'brick',
  'tile',
  'spear_wooden',
  'sword_long',
];
const BUILDINGS = ['headquarters', 'home_level_00', 'stock_00', 'work_joinery_00', 'school', 'barracks'];
const HOUSES = ['frank townhall', 'frank tower', 'viking barracks', 'viking stock', 'egypt barrack'];

describe('the nearest content names', () => {
  it.each([
    ['swordsman', JOBS, ['soldier_sword_short', 'soldier_sword_long', 'hero_sword_bjarni']],
    ['spearman', JOBS, ['soldier_spear_wooden', 'soldier_spear_iron', 'hero_spear_siegfried']],
    ['bowman', JOBS, ['soldier_bow_short', 'soldier_bow_long', 'heroine_bow_xena']],
    ['wood_plank', GOODS, ['wood', 'tool_wooden', 'spear_wooden']],
    ['plank_wood', GOODS, ['wood', 'tool_wooden', 'spear_wooden']],
    ['barrack', BUILDINGS, ['barracks']],
    ['town hall', HOUSES, ['frank townhall']],
  ])('ranks the names sharing a word part with "%s" first', (written, pool, family) => {
    const nearest = nearestContent(written, pool).slice(0, family.length);
    expect(nearest.sort()).toEqual([...family].sort());
  });

  it('puts the current spelling of a renamed name first', () => {
    expect(nearestContent('cart', ['handcart', 'oxcart', 'cart_no_ox'], { renamed: 'oxcart' })[0]).toBe(
      'oxcart',
    );
  });

  it('finds a name by the English name the game shows for it', () => {
    const english: Readonly<Record<string, string>> = { soldier_sword_short: 'Shortsword Fighter' };
    expect(nearestContent('fighter', JOBS, { display: (name) => english[name] })[0]).toBe(
      'soldier_sword_short',
    );
  });
});
