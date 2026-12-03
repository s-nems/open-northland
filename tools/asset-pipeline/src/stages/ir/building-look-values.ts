import {
  type BuildingFootprint,
  type BuildingLook,
  type BuildingType,
  defaultLook,
} from '@open-northland/data';
import { type HouseRecordLevels, upgradeChains, widenFootprint } from '@open-northland/formats/ini';

const KEY_SEPARATOR = '\u0000';

function key(...parts: readonly (string | number)[]): string {
  return parts.join(KEY_SEPARATOR);
}

/** The rows a look's footprint and hit points derive from. */
export interface LookValueSources {
  readonly buildings: readonly Pick<BuildingType, 'typeId' | 'upgradeTarget'>[];
  /** Every named house record's own values, rule records before base-only ones; the first entry of a
   *  `(tribe, EditName, typeId)` wins. */
  readonly houseRecords: readonly HouseRecordLevels[];
}

/**
 * Each look with the ground and life its type stands on as this look. The footprint is the record's own
 * at the look's first stage, its family body and reserved zone widened by the default looks of every type
 * of the type's upgrade chain in the same set, its own type's included. The hit points are the record's own at the first
 * stage; a map-only look takes its pair's default look's, since the base table that alone defines most
 * map-only records gives them the original game's lower scale.
 */
export function withLookValues(looks: readonly BuildingLook[], sources: LookValueSources): BuildingLook[] {
  const records = new Map<string, HouseRecordLevels>();
  for (const record of sources.houseRecords) {
    const at = key(record.tribe, record.editName, record.typeId);
    if (!records.has(at)) records.set(at, record);
  }
  const own = (look: BuildingLook) => {
    const record = records.get(key(look.record.tribeId, look.record.editName, look.typeId));
    const [level] = look.stageLevels;
    if (record === undefined || level === undefined) return {};
    return { footprint: record.footprints.get(level), hitpoints: record.hitpoints.get(level) };
  };
  const pairs = new Map<string, BuildingLook[]>();
  for (const look of looks) {
    const pair = key(look.set, look.typeId);
    pairs.set(pair, [...(pairs.get(pair) ?? []), look]);
  }
  const defaultOf = (set: string, typeId: number) => defaultLook(pairs.get(key(set, typeId)) ?? []);
  const chainOf = upgradeChains(
    new Map(
      sources.buildings.flatMap((b) => (b.upgradeTarget === undefined ? [] : [[b.typeId, b.upgradeTarget]])),
    ),
  );

  return looks.map((look) => {
    const { footprint } = own(look);
    const others = (chainOf.get(look.typeId) ?? []).flatMap((member): BuildingFootprint[] => {
      const memberDefault = defaultOf(look.set, member);
      if (memberDefault === undefined || memberDefault === look) return [];
      const memberFootprint = own(memberDefault).footprint;
      return memberFootprint === undefined ? [] : [memberFootprint];
    });
    const pairDefault = look.mapOnly === true ? defaultOf(look.set, look.typeId) : look;
    const hitpoints = pairDefault === undefined ? undefined : own(pairDefault).hitpoints;
    return {
      ...look,
      ...(footprint === undefined ? {} : { footprint: widenFootprint(footprint, others) }),
      ...(hitpoints === undefined ? {} : { hitpoints }),
    };
  });
}

/** Every look of a type stands on a footprint and has hit points, or no look of the type has either: a
 *  look never loses the ground or life another look of its type keeps. */
export function checkLookValues(
  looks: readonly BuildingLook[],
  slugOf: (typeId: number) => string,
  fail: (why: string) => never,
): void {
  const valued = (look: BuildingLook) => look.footprint !== undefined && look.hitpoints !== undefined;
  const bare = (look: BuildingLook) => look.footprint === undefined && look.hitpoints === undefined;
  for (const typeId of new Set(looks.map((look) => look.typeId))) {
    const ofType = looks.filter((look) => look.typeId === typeId);
    const odd = ofType.find((look) => !valued(look));
    if (odd === undefined || ofType.every(bare)) continue;
    const name = `${odd.set}/${slugOf(typeId)}${odd.variant === undefined ? '' : `#${odd.variant}`}`;
    fail(`look "${name}" lacks the footprint or hit points another look of its type has`);
  }
}
