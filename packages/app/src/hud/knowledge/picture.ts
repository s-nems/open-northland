import { defaultLook } from '@open-northland/data';
import { landscapeOverlayRefs } from '../../content/building-gfx/landscape-overlays.js';
import { servedAtlasStem } from '../../content/ir/joins.js';
import type { BuildingBobRow, ContentIr } from '../../content/ir/rows.js';

/** One bob of a composed still, at `(x, y)` from the picture's anchor. */
export interface PictureLayer {
  readonly stem: string;
  readonly bob: number;
  readonly x: number;
  readonly y: number;
}

function layersOf(ir: ContentIr | null, owner: number, row: BuildingBobRow): readonly PictureLayer[] | null {
  const stem = servedAtlasStem(row);
  if (stem === undefined) return null;
  const parts = landscapeOverlayRefs(ir, owner, row.editName)[row.typeId]?.[row.level] ?? [];
  return [
    { stem, bob: row.bobId, x: 0, y: 0 },
    ...parts.flatMap((part) => {
      const [bob] = part.frames;
      return bob === undefined ? [] : [{ stem: part.layer, bob, x: part.x, y: part.y }];
    }),
  ];
}

/** The sets a tribe's picture of a type looks in: its own building set first, then the rest in pack order. */
function setsFor(ir: ContentIr, tribe: number): string[] {
  const own = ir.tribes?.find((row) => row.typeId === tribe)?.buildingSet;
  const sets = (ir.buildingSets ?? []).map((set) => set.id).filter((id) => id !== own);
  return own === undefined ? sets : [own, ...sets];
}

/**
 * A building's finished picture: its pair's default look at its last stage (a wonder's earlier stages are
 * its scaffold, the Colossus's a plank, Zeus a pair of legs) with every landscape part that stage's record
 * names, as a wonder stands finished on the map. Of two looks of the pair at one level the fuller wins: the
 * Gardens' oblique record names its plants by a name no landscape record carries, and the frontal one keeps
 * them. A type the tribe's set does not hold takes the first other set's. Null when no record draws it.
 */
export function buildingPicture(
  ir: ContentIr,
  typeId: number,
  tribe: number,
): readonly PictureLayer[] | null {
  for (const set of setsFor(ir, tribe)) {
    const pair = (ir.buildingLooks ?? []).filter((look) => look.set === set && look.typeId === typeId);
    const main = defaultLook(pair);
    const level = main?.stageLevels.at(-1);
    if (main === undefined || level === undefined) continue;
    let fullest: readonly PictureLayer[] | null = null;
    for (const look of [main, ...pair.filter((other) => other !== main)]) {
      if (look.stageLevels.at(-1) !== level) continue;
      const house = { typeId, tribe: look.record.tribeId, editName: look.record.editName, level };
      const layers = houseRecordPicture(ir, house);
      if (layers !== null && layers.length > (fullest?.length ?? 0)) fullest = layers;
    }
    if (fullest !== null) return fullest;
  }
  return null;
}

/** The house record whose body a picture of one look of a building shows: its type, tribe, name and the
 *  record level of the look's stage. */
export interface HouseRecordLevel {
  readonly typeId: number;
  readonly tribe: number;
  readonly editName: string;
  readonly level: number;
}

/** The picture of `house`'s record at its level, with the landscape parts that level names, as the map
 *  stands it; null when no row of the record draws that level. */
export function houseRecordPicture(ir: ContentIr, house: HouseRecordLevel): readonly PictureLayer[] | null {
  const row = ir.buildingBobs?.find(
    (each) =>
      each.tribeId === house.tribe &&
      each.typeId === house.typeId &&
      each.level === house.level &&
      each.editName === house.editName,
  );
  return row === undefined ? null : layersOf(ir, house.tribe, row);
}
