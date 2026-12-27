import { type BuildingIdentity, type BuildingLookMiss, buildingLooks } from '@open-northland/data';
import type { MapContentNames } from './names.js';

/** The record a look of the names view stands for: the view names looks, not the records behind them. */
const UNNAMED_RECORD = { tribeId: 0, editName: '' } as const;

/**
 * What a building's identity names among the looks of `names`: how many stages its look has, or why it
 * names none. The pack's own resolver decides, over the looks as the view lists them.
 */
export function namedBuildingLooks(
  names: Pick<MapContentNames, 'buildings' | 'buildingSets' | 'buildingLooks'>,
): (identity: BuildingIdentity) => { readonly stages: number } | BuildingLookMiss {
  const typeIds = new Map(names.buildings.map((id, typeId) => [id, typeId]));
  const looks = buildingLooks({
    buildings: names.buildings.map((id, typeId) => ({ id, typeId })),
    buildingSets: names.buildingSets.map((id) => ({ id })),
    buildingLooks: names.buildingLooks.flatMap(({ set, houseType, variant, stages }) => {
      const typeId = typeIds.get(houseType);
      if (typeId === undefined) return [];
      const stageLevels = Array.from({ length: stages }, (_, stage) => stage);
      return [{ set, typeId, variant, record: UNNAMED_RECORD, stageLevels }];
    }),
  });
  return (identity) => {
    const look = looks.resolve(identity);
    return 'miss' in look ? look : { stages: look.stages };
  };
}
