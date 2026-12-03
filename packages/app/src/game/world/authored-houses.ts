import {
  type AuthoredBuildingGraphics,
  type AuthoredJoinRows,
  contentJoins,
  type TerrainEntities,
} from '@open-northland/data';

/** A house as a map names it, on a placed building row and on a scripted house line alike. */
export type AuthoredHouseRef = Pick<TerrainEntities['buildings'][number], 'name' | 'level'>;

/** What an authored house stands as in the sim. */
export interface AuthoredHouse {
  readonly typeId: number;
  /** The house record's tribe; one typeId belongs to several civilizations at once. */
  readonly tribe: number;
  /** The record level the house stands at. */
  readonly level: number;
  /** The house record the sim reads a footprint of its own for; absent for a house without bodies. */
  readonly record?: string;
  /** The decoded body choices, in palette order. */
  readonly graphics?: readonly AuthoredBuildingGraphics[];
}

/** The house `ref` names; undefined for one the content lacks. */
export type AuthoredHouses = (ref: AuthoredHouseRef) => AuthoredHouse | undefined;

/** The one join from an authored house to what the sim places: the world build, the mission script and
 *  the art a world loads all resolve a house through it, so they never disagree. */
export function authoredHouses(rows: AuthoredJoinRows): AuthoredHouses {
  const joins = contentJoins(rows);
  return ({ name, level }) => {
    const hit = joins.buildingBob(name, level);
    if (hit === undefined) return undefined;
    const record = hit.graphics?.[0]?.editName;
    return {
      typeId: hit.typeId,
      tribe: hit.tribeId,
      level,
      ...(record === undefined ? {} : { record }),
      ...(hit.graphics === undefined ? {} : { graphics: hit.graphics }),
    };
  };
}
