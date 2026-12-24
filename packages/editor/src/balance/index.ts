import type { BalanceBuilding, BalanceGoodQuantity, MapBalance } from '@open-northland/data';
import { commitDocumentEdit, type History } from '../history/index.js';
import type { EditableMeta, MapModel } from '../model/index.js';

/** The undo step key of a balancing edit. */
export type BalanceStep = 'change';

function stepOf(step: BalanceStep) {
  return { key: `balance.steps.${step}`, params: {} };
}

/** Removes empty groups and weapon rows without damage columns; undefined when nothing is left. */
export function cleanedBalance(balance: MapBalance): MapBalance | undefined {
  const weapons = balance.weapons?.filter((weapon) => (weapon.damage?.length ?? 0) > 0);
  const buildings = balance.buildings?.filter(
    (building) => building.hitpoints !== undefined || building.construction !== undefined,
  );
  const cleaned: MapBalance = {
    ...(balance.personHitpoints === undefined ? {} : { personHitpoints: balance.personHitpoints }),
    ...(weapons !== undefined && weapons.length > 0 ? { weapons } : {}),
    ...(buildings !== undefined && buildings.length > 0 ? { buildings } : {}),
  };
  return Object.keys(cleaned).length === 0 ? undefined : cleaned;
}

function sameBalance(left: MapBalance | undefined, right: MapBalance | undefined): boolean {
  return JSON.stringify(left ?? null) === JSON.stringify(right ?? null);
}

function metaWithBalance(meta: EditableMeta, balance: MapBalance | undefined): EditableMeta {
  const { balance: _old, ...rest } = meta;
  return balance === undefined ? rest : { ...rest, balance };
}

/** Replaces the map's balancing values as one undo step. */
export function commitBalance(model: MapModel, history: History, balance: MapBalance | undefined): void {
  const base = model.meta;
  const nextBalance = balance === undefined ? undefined : cleanedBalance(balance);
  if (sameBalance(base.balance, nextBalance)) return;
  commitDocumentEdit(model, history, {
    stage: 'rules',
    subMap: null,
    step: stepOf('change'),
    swaps: [{ document: 'meta', base, next: metaWithBalance(base, nextBalance), parts: ['rules'] }],
  });
}

/** The balance with `personHitpoints` set, or cleared by null; empty groups are dropped. */
export function setPersonHitpoints(
  balance: MapBalance | undefined,
  hitpoints: number | null,
): MapBalance | undefined {
  const next: MapBalance = { ...balance };
  if (hitpoints === null) delete next.personHitpoints;
  else next.personHitpoints = hitpoints;
  return cleanedBalance(next);
}

function replaceWeapon(
  balance: MapBalance | undefined,
  tribe: string,
  weapon: string,
  damage: readonly { readonly armor: number; readonly value: number }[],
): MapBalance | undefined {
  const weapons = [...(balance?.weapons ?? [])];
  const at = weapons.findIndex((row) => row.tribe === tribe && row.weapon === weapon);
  if (damage.length === 0) {
    if (at >= 0) weapons.splice(at, 1);
  } else if (at >= 0) {
    weapons[at] = { tribe, weapon, damage: [...damage] };
  } else {
    weapons.push({ tribe, weapon, damage: [...damage] });
  }
  const next: MapBalance = { ...balance };
  if (weapons.length === 0) delete next.weapons;
  else next.weapons = weapons;
  return cleanedBalance(next);
}

/** The balance with one damage column of `tribe`'s `weapon` set, or cleared by null. */
export function setWeaponDamage(
  balance: MapBalance | undefined,
  tribe: string,
  weapon: string,
  armor: number,
  value: number | null,
): MapBalance | undefined {
  const row = balance?.weapons?.find((entry) => entry.tribe === tribe && entry.weapon === weapon);
  const columns = new Map((row?.damage ?? []).map((column) => [column.armor, column.value]));
  if (value === null) columns.delete(armor);
  else columns.set(armor, value);
  const damage = [...columns]
    .sort((left, right) => left[0] - right[0])
    .map(([columnArmor, columnValue]) => ({ armor: columnArmor, value: columnValue }));
  return replaceWeapon(balance, tribe, weapon, damage);
}

/** The balance without any damage override of `tribe`'s `weapon`. */
export function clearWeaponDamage(
  balance: MapBalance | undefined,
  tribe: string,
  weapon: string,
): MapBalance | undefined {
  return replaceWeapon(balance, tribe, weapon, []);
}

function replaceBuilding(
  balance: MapBalance | undefined,
  house: string,
  change: (building: BalanceBuilding) => void,
): MapBalance | undefined {
  const buildings = [...(balance?.buildings ?? [])];
  const at = buildings.findIndex((row) => row.house === house);
  const next: BalanceBuilding = at >= 0 ? { ...buildings[at], house } : { house };
  change(next);
  if (next.hitpoints === undefined && next.construction === undefined) {
    if (at >= 0) buildings.splice(at, 1);
  } else if (at >= 0) {
    buildings[at] = next;
  } else {
    buildings.push(next);
  }
  const result: MapBalance = { ...balance };
  if (buildings.length === 0) delete result.buildings;
  else result.buildings = buildings;
  return cleanedBalance(result);
}

/** The balance with `house`'s hit points set, or cleared by null. */
export function setBuildingHitpoints(
  balance: MapBalance | undefined,
  house: string,
  hitpoints: number | null,
): MapBalance | undefined {
  return replaceBuilding(balance, house, (building) => {
    if (hitpoints === null) delete building.hitpoints;
    else building.hitpoints = hitpoints;
  });
}

/** The balance with `house`'s construction list replaced, or cleared by null; an empty list is a
 *  free building. */
export function setBuildingConstruction(
  balance: MapBalance | undefined,
  house: string,
  construction: readonly BalanceGoodQuantity[] | null,
): MapBalance | undefined {
  return replaceBuilding(balance, house, (building) => {
    if (construction === null) delete building.construction;
    else {
      building.construction = construction.map((item) => ({
        good: item.good,
        amount: item.amount,
      }));
    }
  });
}
