import {
  type AuthoredBuildingGraphics,
  type AuthoredJoinRows,
  type BuildingIdentity,
  type BuildingLookRows,
  buildingLooks,
} from '@open-northland/data';

/** The content rows a world is built from: the name joins and the building looks. */
export type AuthoredWorldRows = AuthoredJoinRows &
  Pick<BuildingLookRows, 'buildingBobs' | 'buildingFlagPoints' | 'buildingSets' | 'buildingLooks'>;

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

/** The house `identity` names; undefined for one the content has no look for. */
export type AuthoredHouses = (identity: BuildingIdentity) => AuthoredHouse | undefined;

/** The one join from an authored house to what the sim places: the world build, the mission script and
 *  the art a world loads all resolve a house through it, so they never disagree. */
export function authoredHouses(rows: BuildingLookRows): AuthoredHouses {
  const looks = buildingLooks(rows);
  return (identity) => {
    const look = looks.resolve(identity);
    if ('miss' in look) return undefined;
    const { typeId, tribeId, level, graphics } = look;
    const record = graphics?.[0]?.editName;
    return {
      typeId,
      tribe: tribeId,
      level,
      ...(record === undefined ? {} : { record }),
      ...(graphics === undefined ? {} : { graphics }),
    };
  };
}
