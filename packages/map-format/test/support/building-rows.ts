import type { MapContentNames } from '../../src/content/names.js';
import type { LoweringRows } from '../../src/lower/names.js';

/** The tribe every invented house record belongs to. */
const RECORD_TRIBE = 1;
/** How far apart the record levels of a look's stages lie, so a stage shows apart from the record level
 *  it lowers to. */
const LEVELS_PER_STAGE = 2;

/** The house record an invented look draws as. */
export const recordName = (look: MapContentNames['buildingLooks'][number]): string =>
  [look.set, look.houseType, ...(look.variant === undefined ? [] : [look.variant])].join(' ');

/** The record level stage `stage` of an invented look stands at. */
export const recordLevel = (stage: number): number => stage * LEVELS_PER_STAGE;

/**
 * The building lanes a pack of `names` lowers a building through: each house type under the type id of
 * its place in the list, counted from 1, each set but those of `shared` as the set of the tribe of its
 * place, and each look as one invented house record of tribe {@link RECORD_TRIBE}.
 */
export function buildingRows(
  names: Pick<MapContentNames, 'buildings' | 'buildingSets' | 'buildingLooks'>,
  shared: readonly string[] = [],
): Required<Pick<LoweringRows, 'buildings' | 'buildingSets' | 'buildingLooks' | 'buildingBobs'>> {
  const typeIds = new Map(names.buildings.map((id, index) => [id, index + 1]));
  const looks = names.buildingLooks.flatMap((look) => {
    const typeId = typeIds.get(look.houseType);
    if (typeId === undefined) return [];
    const stageLevels = Array.from({ length: look.stages }, (_, stage) => recordLevel(stage));
    return [{ look, typeId, stageLevels }];
  });
  return {
    buildings: names.buildings.map((id, index) => ({ typeId: index + 1, id })),
    buildingSets: names.buildingSets.map((id, index) =>
      shared.includes(id) ? { id } : { id, nation: index + 1 },
    ),
    buildingLooks: looks.map(({ look, typeId, stageLevels }) => ({
      set: look.set,
      typeId,
      ...(look.variant === undefined ? {} : { variant: look.variant }),
      record: { tribeId: RECORD_TRIBE, editName: recordName(look) },
      stageLevels,
    })),
    buildingBobs: looks.flatMap(({ look, typeId, stageLevels }) =>
      stageLevels.map((level) => ({ editName: recordName(look), level, typeId, tribeId: RECORD_TRIBE })),
    ),
  };
}
