import type {
  BuildingLook,
  BuildingType,
  ContentSet,
  MapBalance,
  TribeType,
  WeaponType,
} from '@open-northland/data';

/** Why a name in a map's balance override could not be applied. */
export interface MapBalanceProblem {
  readonly code: 'unknownTribe' | 'unknownWeapon' | 'unknownBuilding' | 'unknownGood';
  /** The place of the name in the override, such as `weapons.0.weapon`. */
  readonly path: string;
  readonly message: string;
}

/** The content with a map's balance override applied as ordinary content rows. */
export interface ResolvedMapBalance {
  readonly content: ContentSet;
  readonly problems: readonly MapBalanceProblem[];
}

/**
 * Replaces the standard values a map's `balance` names, leaving every other value and the base content
 * alone. Hit points replace the person pool of every civilization people and the look pool of every
 * look of a building type; weapon damage columns replace single columns of one people's weapon row;
 * a building's construction list replaces its whole bill. Unknown names are left out and named in
 * `problems`.
 */
export function resolveMapBalance(content: ContentSet, balance: MapBalance | undefined): ResolvedMapBalance {
  if (balance === undefined) return { content, problems: [] };
  const problems: MapBalanceProblem[] = [];
  const tribesBySlug = new Map(content.tribes.map((tribe) => [tribe.id, tribe]));
  const goodsBySlug = new Map(content.goods.map((good) => [good.id, good]));
  const builtBySlug = new Map(content.buildings.map((building) => [building.id, building]));

  const nextTribes =
    balance.personHitpoints === undefined
      ? null
      : applyPersonHitpoints(content.tribes, balance.personHitpoints);

  const weaponRows = new Map<string, number[]>();
  for (const [at, weapon] of content.weapons.entries()) {
    if (weapon.tribeType === undefined) continue;
    const key = `${weapon.tribeType}\n${weapon.id}`;
    const held = weaponRows.get(key);
    if (held === undefined) weaponRows.set(key, [at]);
    else held.push(at);
  }
  const weaponEdits = new Map<number, WeaponType>();
  for (const [at, entry] of (balance.weapons ?? []).entries()) {
    const tribe = tribesBySlug.get(entry.tribe);
    if (tribe === undefined) {
      problems.push({
        code: 'unknownTribe',
        path: `weapons.${at}.tribe`,
        message: `weapon override names unknown people "${entry.tribe}"`,
      });
      continue;
    }
    const rows = weaponRows.get(`${tribe.typeId}\n${entry.weapon}`) ?? [];
    if (rows.length === 0) {
      problems.push({
        code: 'unknownWeapon',
        path: `weapons.${at}.weapon`,
        message: `weapon override names unknown weapon "${entry.weapon}" of "${entry.tribe}"`,
      });
      continue;
    }
    for (const damage of entry.damage ?? []) {
      for (const rowAt of rows) {
        const row = weaponEdits.get(rowAt) ?? content.weapons[rowAt];
        if (row === undefined) continue;
        weaponEdits.set(rowAt, {
          ...row,
          damage: { ...row.damage, [String(damage.armor)]: damage.value },
        });
      }
    }
  }
  const nextWeapons =
    weaponEdits.size === 0 ? null : content.weapons.map((weapon, at) => weaponEdits.get(at) ?? weapon);

  const buildingEdits = new Map<number, BuildingType>();
  const lookHitpoints = new Map<number, number>();
  for (const [at, entry] of (balance.buildings ?? []).entries()) {
    const building = builtBySlug.get(entry.house);
    if (building === undefined) {
      problems.push({
        code: 'unknownBuilding',
        path: `buildings.${at}.house`,
        message: `building override names unknown building "${entry.house}"`,
      });
      continue;
    }
    if (entry.hitpoints !== undefined) {
      for (const [lookAt, look] of content.buildingLooks.entries()) {
        if (look.typeId === building.typeId) lookHitpoints.set(lookAt, entry.hitpoints);
      }
    }
    if (entry.construction !== undefined) {
      const bill: BuildingType['construction'] = [];
      let unknown: string | null = null;
      for (const item of entry.construction) {
        const good = goodsBySlug.get(item.good);
        if (good === undefined) {
          unknown = item.good;
          break;
        }
        bill.push({ goodType: good.typeId, amount: item.amount });
      }
      if (unknown !== null) {
        problems.push({
          code: 'unknownGood',
          path: `buildings.${at}.construction`,
          message: `building override names unknown good "${unknown}"`,
        });
      } else {
        const rowAt = content.buildings.findIndex((row) => row.id === entry.house);
        const row = buildingEdits.get(rowAt) ?? content.buildings[rowAt];
        if (row !== undefined) buildingEdits.set(rowAt, { ...row, construction: bill });
      }
    }
  }
  const nextBuildings =
    buildingEdits.size === 0
      ? null
      : content.buildings.map((building, at) => buildingEdits.get(at) ?? building);
  const nextLooks: BuildingLook[] | null =
    lookHitpoints.size === 0
      ? null
      : content.buildingLooks.map((look, at) => {
          const hitpoints = lookHitpoints.get(at);
          return hitpoints === undefined ? look : { ...look, hitpoints };
        });

  if (nextTribes === null && nextWeapons === null && nextBuildings === null && nextLooks === null)
    return { content, problems };
  return {
    content: {
      ...content,
      ...(nextTribes === null ? {} : { tribes: nextTribes }),
      ...(nextWeapons === null ? {} : { weapons: nextWeapons }),
      ...(nextBuildings === null ? {} : { buildings: nextBuildings }),
      ...(nextLooks === null ? {} : { buildingLooks: nextLooks }),
    },
    problems,
  };
}

function applyPersonHitpoints(tribes: readonly TribeType[], hitpoints: number): TribeType[] {
  return tribes.map((tribe) =>
    tribe.kind === 'civilization' && tribe.hitpoints !== hitpoints ? { ...tribe, hitpoints } : tribe,
  );
}
