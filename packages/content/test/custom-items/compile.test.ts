import { readFileSync } from 'node:fs';
import type { CustomItem } from '@open-northland/data';
import { parseGeneratedContentSet } from '@open-northland/data';
import { loweringNames, loweringRowsOf } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { resolveCustomItems } from '../../src/custom-items/compile.js';
import type { ContentIr } from '../../src/ir/rows.js';
import { mergeRealContent } from '../../src/real-content.js';

const ir = JSON.parse(readFileSync('content/ir.json', 'utf8')) as ContentIr;
const parsed = parseGeneratedContentSet(ir);
const content = mergeRealContent(parsed).content;

const baseGood = (id: string) => {
  const good = content.goods.find((row) => row.id === id);
  if (good === undefined) throw new Error(`content has no ${id}`);
  return good;
};

const mead = baseGood('mead');
const sword = baseGood('sword_short');
const armor = baseGood('armor_chain');
const wood = baseGood('wood');

describe('custom item resolver', () => {
  it('copies a base good with its values, production and storage rows and table name', () => {
    const item: CustomItem = {
      id: 'custom-mead',
      typeId: 9101,
      name: 'Honey Brew',
      base: 'mead',
      slot: 'misc',
      icon: { kind: 'good', good: 'mead' },
      ground: { kind: 'good', good: 'wood' },
      values: {
        uses: 7,
        restorePct: { hunger: 60 },
        stopsToDrink: false,
        damageDealtPct: 120,
      },
    };
    const resolved = resolveCustomItems(ir, content, [item]);
    expect(resolved.problems).toEqual([]);
    const good = resolved.content?.goods.find((row) => row.id === item.id);
    expect(good?.name).toBe(item.name);
    expect(good?.typeId).toBe(item.typeId);
    expect(good?.artBase).toBe(item.base);
    expect(good?.equip).toEqual({
      ...mead.equip,
      uses: 7,
      restorePct: { hunger: 60 },
      stopsToDrink: false,
      damageDealtPct: 120,
    });
    expect(mead.equip?.uses).not.toBe(7);
    const stored = resolved.content?.buildings.filter((building) =>
      building.stock?.some((slot) => slot.goodType === item.typeId),
    );
    expect(stored?.length ?? 0).toBeGreaterThan(0);
    expect(resolved.content?.tribes.some((tribe) => tribe.permissions?.good?.includes(item.typeId))).toBe(
      true,
    );
    const carriers = resolved.content?.vehicles.filter((vehicle) => vehicle.cargoGoods.includes(item.typeId));
    expect(carriers?.length ?? 0).toBeGreaterThan(0);
    expect(content.vehicles.some((vehicle) => vehicle.cargoGoods.includes(item.typeId))).toBe(false);
    expect(resolved.ir.goods?.find((row) => row.id === item.id)?.equip).toEqual(good?.equip);
    expect(resolved.ir.goods?.find((row) => row.id === item.id)?.groundArt).toEqual(item.ground);
  });

  it('clones weapon damage columns and armor values without changing the base rows', () => {
    const swordItem: CustomItem = {
      id: 'custom-sword',
      typeId: 9102,
      name: 'Bright Blade',
      base: 'sword_short',
      slot: 'weapon',
      icon: { kind: 'picture', asset: 'fc25a5eaae747296' },
      ground: { kind: 'picture', asset: 'fc25a5eaae747296' },
      values: {
        weaponDamage: [
          { armor: 0, value: 999 },
          { armor: 4, value: 77 },
        ],
        weaponWeight: 55,
      },
    };
    const armorItem: CustomItem = {
      id: 'custom-armor',
      typeId: 9103,
      name: 'Hard Armor',
      base: 'armor_chain',
      slot: 'armor',
      icon: { kind: 'good', good: 'armor_wool' },
      values: { armorBlockingValue: 70, armorWeight: 150 },
    };
    const resolved = resolveCustomItems(ir, content, [swordItem, armorItem]);
    expect(resolved.problems).toEqual([]);
    const baseWeapons = content.weapons.filter((row) => row.goodType === sword.typeId);
    const weapons = resolved.content?.weapons.filter((row) => row.goodType === swordItem.typeId) ?? [];
    expect(baseWeapons.length).toBeGreaterThan(0);
    expect(weapons).toHaveLength(baseWeapons.length);
    expect(weapons.every((weapon) => weapon.weight === 55)).toBe(true);
    const baseFirst = baseWeapons[0];
    const weapon = weapons[0];
    if (baseFirst === undefined || weapon === undefined) throw new Error('weapon rows missing');
    expect(weapon.damage['0']).toBe(999);
    expect(weapon.damage['4']).toBe(77);
    expect(weapon.damage['1']).toBe(baseFirst.damage['1']);
    expect(baseFirst.damage['0']).not.toBe(999);
    expect(content.weapons.some((row) => row.goodType === swordItem.typeId)).toBe(false);

    const baseArmor = content.armor.filter((row) => row.goodType === armor.typeId);
    const clonedArmor = resolved.content?.armor.filter((row) => row.goodType === armorItem.typeId) ?? [];
    expect(baseArmor.length).toBeGreaterThan(0);
    expect(clonedArmor).toHaveLength(baseArmor.length);
    expect(clonedArmor.every((row) => row.weight === 150 && row.blockingValue === 70)).toBe(true);
    expect(resolved.content?.goods.find((row) => row.id === armorItem.id)?.equip).toEqual(armor.equip);
    expect(resolved.ir.goods?.find((row) => row.id === swordItem.id)?.groundArt).toEqual(swordItem.ground);
  });

  it('lists an unusable base, a slot mismatch, a collision and values that do not fit', () => {
    const resolved = resolveCustomItems(ir, content, [
      {
        id: 'custom-unknown',
        typeId: 9110,
        name: 'Unknown',
        base: 'not-a-good',
        slot: 'misc',
        icon: { kind: 'good', good: 'mead' },
      },
      {
        id: 'custom-wood',
        typeId: 9111,
        name: 'Wood',
        base: wood.id,
        slot: 'misc',
        icon: { kind: 'good', good: 'mead' },
      },
      {
        id: 'custom-slot',
        typeId: 9112,
        name: 'Off Slot',
        base: sword.id,
        slot: 'armor',
        icon: { kind: 'good', good: 'sword_short' },
      },
      {
        id: 'mead',
        typeId: 9113,
        name: 'Taken Id',
        base: mead.id,
        slot: 'misc',
        icon: { kind: 'good', good: 'mead' },
      },
      {
        id: 'custom-uses',
        typeId: 9114,
        name: 'Uses',
        base: sword.id,
        slot: 'weapon',
        icon: { kind: 'good', good: 'sword_short' },
        values: { uses: 3 },
      },
      {
        id: 'custom-damage',
        typeId: 9115,
        name: 'Damage',
        base: mead.id,
        slot: 'misc',
        icon: { kind: 'good', good: 'mead' },
        values: { weaponDamage: [{ armor: 0, value: 10 }] },
      },
      {
        id: 'custom-twice',
        typeId: 9116,
        name: 'Twice',
        base: mead.id,
        slot: 'misc',
        icon: { kind: 'good', good: 'mead' },
      },
      {
        id: 'custom-twice',
        typeId: 9117,
        name: 'Twice Again',
        base: mead.id,
        slot: 'misc',
        icon: { kind: 'good', good: 'mead' },
      },
    ]);
    expect(resolved.problems.map((problem) => [problem.item, problem.code])).toEqual([
      ['custom-unknown', 'unknownBase'],
      ['custom-wood', 'baseNotEquippable'],
      ['custom-slot', 'slotMismatch'],
      ['mead', 'collision'],
      ['custom-uses', 'invalidValues'],
      ['custom-damage', 'invalidValues'],
      ['custom-twice', 'collision'],
    ]);
    expect(resolved.content?.goods.some((row) => row.id === 'custom-uses')).toBe(false);
  });

  it('joins a script name to the compiled item and keeps the base good name', () => {
    const item: CustomItem = {
      id: 'custom-mead',
      typeId: 9104,
      name: 'Honey Brew',
      base: 'mead',
      slot: 'misc',
      icon: { kind: 'good', good: 'mead' },
    };
    const resolved = resolveCustomItems(ir, content, [item]);
    expect(resolved.problems).toEqual([]);
    const names = loweringNames(loweringRowsOf(resolved.ir));
    expect(names.good(item.id, 'test')).toBe(item.typeId);
    expect(names.good('mead', 'test')).toBe(mead.typeId);
  });

  it('is idempotent over its own output', () => {
    const items: CustomItem[] = [
      {
        id: 'custom-shoes',
        typeId: 9120,
        name: 'Swift Shoes',
        base: 'shoes',
        slot: 'boots',
        icon: { kind: 'good', good: 'shoes' },
      },
    ];
    const once = resolveCustomItems(ir, content, items);
    expect(once.problems).toEqual([]);
    const twice = resolveCustomItems(once.ir, once.content, items);
    expect(twice.problems).toEqual([]);
    expect(twice.content).toEqual(once.content);
    expect(twice.ir.goods?.filter((row) => row.id === 'custom-shoes')).toHaveLength(1);
  });
});
