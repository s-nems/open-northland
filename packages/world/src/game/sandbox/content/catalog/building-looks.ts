import { SANDBOX_MONSTER_TRIBES } from '@open-northland/content/catalog/creatures';
import { WONDERS } from '@open-northland/content/catalog/wonders';
import { BUILDING_KIND, type BuildingFootprint } from '@open-northland/data';
import { SANDBOX_ANIMAL_TRIBES } from './animals.js';

/** The bob fields of a sandbox house record: the sandbox ships no house art. */
const UNDRAWN_BODY = { bmd: 'sandbox', paletteName: 'sandbox', bobId: 0 } as const;

/** The set every people builds its wonders from, as the pack names it. */
const WONDER_SET = 'wonders';

/** The `LogicTribeType` the pack's wonder records carry. */
const WONDER_RECORD_TRIBE = 5;

const CREATURE_TRIBES: ReadonlySet<number> = new Set(
  [...SANDBOX_ANIMAL_TRIBES, ...SANDBOX_MONSTER_TRIBES].map((tribe) => tribe.typeId),
);

interface LookedBuilding {
  readonly typeId: number;
  readonly id: string;
  readonly kind: string;
  readonly footprint?: BuildingFootprint;
  readonly hitpoints?: number;
  readonly upgradeTarget?: number;
}

/** `building` as the content's building row: the footprint and hit points stand on its looks. */
export function withoutLookValues<B extends LookedBuilding>(building: B): Omit<B, 'footprint' | 'hitpoints'> {
  const { footprint: _footprint, hitpoints: _hitpoints, ...row } = building;
  return row;
}

export interface SandboxBuildingLooks {
  readonly buildingSets: readonly { readonly id: string; readonly nation?: number }[];
  readonly buildingLooks: readonly object[];
  readonly buildingBobs: readonly object[];
  /** The set each people tribe builds with. */
  readonly setOfTribe: ReadonlyMap<number, string>;
}

/**
 * One building set per people tribe, named after the tribe, holding every sandbox building but the
 * wonders, and a nation-less set of the wonders, as the pack groups them. A look stands on the row's own
 * footprint and hit points, drawn by an undrawn record at the type's rung of its upgrade chain, a wonder
 * at each of its stages.
 */
export function buildSandboxBuildingLooks(
  buildings: readonly LookedBuilding[],
  tribes: readonly { readonly typeId: number; readonly id: string }[],
): SandboxBuildingLooks {
  const below = new Map<number, number>();
  for (const building of buildings) {
    const above = building.upgradeTarget;
    if (above !== undefined && !below.has(above)) below.set(above, building.typeId);
  }
  const rungOf = (typeId: number): number => {
    let rung = 0;
    for (let at = below.get(typeId); at !== undefined && rung < buildings.length; at = below.get(at)) rung++;
    return rung;
  };
  const buildingLooks: object[] = [];
  const buildingBobs: object[] = [];
  const addLook = (set: string, recordTribe: number, building: LookedBuilding, stages = 1): void => {
    const rung = rungOf(building.typeId);
    const stageLevels = Array.from({ length: stages }, (_, stage) => rung + stage);
    const record = { tribeId: recordTribe, editName: `${set} ${building.id}` };
    buildingLooks.push({
      set,
      typeId: building.typeId,
      record,
      stageLevels,
      ...(building.footprint === undefined ? {} : { footprint: building.footprint }),
      ...(building.hitpoints === undefined ? {} : { hitpoints: building.hitpoints }),
    });
    for (const level of stageLevels)
      buildingBobs.push({ ...record, typeId: building.typeId, level, ...UNDRAWN_BODY });
  };
  const peoples = tribes.filter((tribe) => !CREATURE_TRIBES.has(tribe.typeId));
  const wonders = buildings.filter((building) => building.kind === BUILDING_KIND.wonder);
  for (const tribe of peoples) {
    for (const building of buildings)
      if (building.kind !== BUILDING_KIND.wonder) addLook(tribe.id, tribe.typeId, building);
  }
  const wonderStages = new Map(WONDERS.map((wonder) => [wonder.typeId, wonder.levels]));
  for (const wonder of wonders)
    addLook(WONDER_SET, WONDER_RECORD_TRIBE, wonder, wonderStages.get(wonder.typeId));
  return {
    buildingSets: [
      ...peoples.map((tribe) => ({ id: tribe.id, nation: tribe.typeId })),
      ...(wonders.length === 0 ? [] : [{ id: WONDER_SET }]),
    ],
    buildingLooks,
    buildingBobs,
    setOfTribe: new Map(peoples.map((tribe) => [tribe.typeId, tribe.id])),
  };
}
