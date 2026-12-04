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
  /** The look's row in `buildingLooks`, which the sim places. */
  readonly look: number;
  /** The look's stage the house stands at. */
  readonly stage: number;
  readonly typeId: number;
  /** The house record's tribe, whose art tables draw it. */
  readonly tribe: number;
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
    const { typeId, tribeId, graphics } = look;
    return {
      look: look.look,
      stage: identity.stage ?? 0,
      typeId,
      tribe: tribeId,
      ...(graphics === undefined ? {} : { graphics }),
    };
  };
}
