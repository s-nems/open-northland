import { defaultLook } from '@open-northland/data';
import type { BuildingBobRow, ContentIr } from '../ir/rows.js';

/** The building whose sprite stands for a civilization in the menus: every civilization founds one. */
const EMBLEM_BUILDING = 'headquarters';

/** The emblem building's type in a content set's building list. */
export function emblemBuildingType(
  buildings: readonly { readonly id: string; readonly typeId: number }[],
): number | undefined {
  return buildings.find((row) => row.id === EMBLEM_BUILDING)?.typeId;
}

/** Each tribe's emblem row: the first skin of the finished headquarters its building set raises; a tribe
 *  with none is absent. */
export function tribeEmblemRows(
  ir: Pick<ContentIr, 'buildings' | 'buildingBobs' | 'buildingLooks' | 'tribes'>,
  tribes: readonly number[],
): ReadonlyMap<number, BuildingBobRow> {
  const typeId = ir.buildings?.find((row) => row.id === EMBLEM_BUILDING)?.typeId;
  const emblems = new Map<number, BuildingBobRow>();
  if (typeId === undefined) return emblems;
  for (const tribe of tribes) {
    const set = ir.tribes?.find((row) => row.typeId === tribe)?.buildingSet;
    const look = defaultLook(
      (ir.buildingLooks ?? []).filter((row) => row.set === set && row.typeId === typeId),
    );
    const level = look?.stageLevels.at(-1);
    const row = (ir.buildingBobs ?? []).find(
      (body) =>
        look !== undefined &&
        body.tribeId === look.record.tribeId &&
        body.editName === look.record.editName &&
        body.typeId === typeId &&
        body.level === level,
    );
    if (row !== undefined) emblems.set(tribe, row);
  }
  return emblems;
}
