import { describe, expect, it } from 'vitest';
import {
  type KitRow,
  kitGroups,
  kitLines,
  lineKit,
} from '../../../../../src/hud/statistics/tabs/military/kit-groups.js';

const SPEAR = 30;
const SWORD = 40;
const LEATHER = 50;
const MAIL = 51;

const row = (
  kind: KitRow['kind'],
  weaponGood: number | undefined,
  armorGood: number | undefined,
): KitRow => ({
  key: `${kind}:${weaponGood}:${armorGood}`,
  kind,
  weaponGood,
  armorGood,
});

describe('kit groups', () => {
  it('folds the rows by kind and weapon in the order they came, the armours under each', () => {
    const rows = [
      row('soldier', SPEAR, undefined),
      row('soldier', SWORD, LEATHER),
      row('soldier', SWORD, MAIL),
      row('hero', SWORD, MAIL),
    ];
    const groups = kitGroups(rows);
    expect(groups.map((group) => [group.key, group.members.length])).toEqual([
      [`soldier:w${SPEAR}`, 1],
      [`soldier:w${SWORD}`, 2],
      [`hero:w${SWORD}`, 1],
    ]);
  });

  it('opens only a group of more than one armour, and names its bare weapon while a group of one stays whole', () => {
    const rows = [
      row('soldier', SPEAR, LEATHER),
      row('soldier', SWORD, LEATHER),
      row('soldier', SWORD, MAIL),
    ];
    const groups = kitGroups(rows);
    const open = new Set([`soldier:w${SPEAR}`, `soldier:w${SWORD}`]);
    const lines = kitLines(groups, open);
    expect(lines.map((line) => [line.line, line.key])).toEqual([
      ['group', `soldier:w${SPEAR}`],
      ['group', `soldier:w${SWORD}`],
      ['member', rows[1]?.key],
      ['member', rows[2]?.key],
    ]);
    const [spear, sword, leather] = lines;
    expect(spear !== undefined && lineKit(spear)).toMatchObject({ weaponGood: SPEAR, armorGood: LEATHER });
    expect(sword !== undefined && lineKit(sword)).toEqual({ weaponGood: SWORD, armorGood: undefined });
    expect(leather !== undefined && lineKit(leather)).toEqual({ weaponGood: undefined, armorGood: LEATHER });
    expect(kitLines(groups, new Set()).map((line) => line.line)).toEqual(['group', 'group']);
  });
});
