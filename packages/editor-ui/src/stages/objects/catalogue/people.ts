import {
  CIVILIAN_PROFESSION,
  FEMALE_SEX,
  HERO_PROFESSION,
  type PersonIdentity,
  type PersonStage,
  SOLDIER_PROFESSION,
} from '@open-northland/data';
import { type IdentityOffers, writtenIdentity } from '@open-northland/editor/objects';
import type { AssortmentEntry } from './assortments.js';
import {
  type CatalogueEntry,
  type OwnedEntry,
  ofNation,
  type PersonEntry,
  type SearchWords,
} from './entries.js';

/** The tiles „Ludzie” shows a people's persons under, in their order: the soldier by weapon, the settler
 *  by trade or none, the woman, the child and the baby by sex. A hero stands on a tile of his own. */
export const PERSON_TILES = ['soldier', 'settler', 'woman', 'child', 'baby'] as const;
export type PersonTile = (typeof PERSON_TILES)[number];

/** The tile of a civilian of each stage before a grown one's. */
const STAGE_TILES: Readonly<Record<PersonStage, PersonTile>> = { baby: 'baby', child: 'child' };

/** The tile a person of `identity` stands under; null for a hero. */
function personTile(identity: PersonIdentity): PersonTile | null {
  switch (identity.profession) {
    case HERO_PROFESSION:
      return null;
    case SOLDIER_PROFESSION:
      return 'soldier';
    case CIVILIAN_PROFESSION:
      if (identity.stage !== undefined) return STAGE_TILES[identity.stage];
      return identity.sex === FEMALE_SEX ? 'woman' : 'settler';
    default:
      return 'settler';
  }
}

/** The persons of each tile `offers` offers, in the order of the tile's lists: „Broń” from the unarmed
 *  soldier, „Zawód” from the man without a trade, „Płeć” a boy or a baby boy before a girl. */
export function tileIdentities(offers: IdentityOffers): Readonly<Record<PersonTile, PersonIdentity[]>> {
  const tiles: Record<PersonTile, PersonIdentity[]> = {
    soldier: [],
    settler: [],
    woman: [],
    child: [],
    baby: [],
  };
  const add = (identity: PersonIdentity): void => {
    const tile = personTile(identity);
    if (tile !== null) tiles[tile].push(writtenIdentity(identity));
  };
  if (offers.unarmed) add({ profession: SOLDIER_PROFESSION });
  for (const weapon of offers.weapons) add({ profession: SOLDIER_PROFESSION, weapon });
  // A man is listed before a woman: a form without a sex first.
  const civilians = [
    ...offers.civilians.filter((form) => form.sex === undefined),
    ...offers.civilians.filter((form) => form.sex !== undefined),
  ];
  for (const profession of offers.professions) {
    if (profession === CIVILIAN_PROFESSION)
      for (const form of civilians) add({ profession: CIVILIAN_PROFESSION, ...form });
    else if (profession !== SOLDIER_PROFESSION && profession !== HERO_PROFESSION) add({ profession });
  }
  return tiles;
}

/** What the lists of `tile` offer: the persons it places, so that every entry picks one of them. */
export function tileOffers(tile: PeopleTile): IdentityOffers {
  const identities = tile.picks.flatMap((pick) => (pick.person === null ? [] : [pick.person.identity]));
  const soldiers = identities.filter((identity) => identity.profession === SOLDIER_PROFESSION);
  return {
    professions: [...new Set(identities.map((identity) => identity.profession))],
    weapons: soldiers.flatMap(({ weapon }) => (weapon === undefined ? [] : [weapon])),
    unarmed: soldiers.some(({ weapon }) => weapon === undefined),
    heroes: [],
    civilians: identities.flatMap(({ profession, stage, sex }) =>
      profession === CIVILIAN_PROFESSION ? [{ stage, sex }] : [],
    ),
  };
}

/** Whether `a` and `b` name one person. */
export const sameIdentity = (a: PersonIdentity, b: PersonIdentity): boolean =>
  a.profession === b.profession &&
  a.hero === b.hero &&
  a.stage === b.stage &&
  a.sex === b.sex &&
  a.weapon === b.weapon;

/** A tile of „Ludzie” for several persons of one people, whose lists in the options pick the one it
 *  places. */
export interface PeopleTile {
  readonly thing: 'tile';
  readonly tile: PersonTile;
  readonly tribe: string;
  readonly label: string;
  /** The persons it places, in the order of its lists; the first until the author picks another. */
  readonly picks: readonly OwnedEntry[];
  /** Search finds the persons, never the tile. */
  readonly search: SearchWords;
}

const UNSEARCHED: SearchWords = { name: [], graphic: [], place: [] };

/** A person kind of the catalogue, who is one pick of a tile or stands on his own. */
type PersonKindEntry = OwnedEntry & { readonly person: PersonEntry };

const isPerson = (entry: CatalogueEntry | AssortmentEntry): entry is PersonKindEntry =>
  entry.thing === 'owned' && entry.person !== null;

/** The tiles of „Ludzie” and the person each places for the session. */
export interface PeopleTiles {
  /** `choices` with each tile before its first person: browsing shows the tile, search the persons. */
  withTiles(
    choices: readonly (CatalogueEntry | AssortmentEntry)[],
  ): (CatalogueEntry | AssortmentEntry | PeopleTile)[];
  /** The tile `entry` is one pick of; undefined for an entry that stands on a tile of its own. */
  tileOf(entry: CatalogueEntry | AssortmentEntry): PeopleTile | undefined;
  /** What stands for `entry` on people `nation`: the same kind of it, else, for a person it lacks, what
   *  its tile of his places. */
  alike(entry: OwnedEntry, nation: string): OwnedEntry | undefined;
  /** The person `tile` places now: the one picked last, else its first. */
  pickOf(tile: PeopleTile): OwnedEntry;
  /** `entry` is what its tile places from now on: the tile where it placed another before, else
   *  undefined. */
  pick(entry: CatalogueEntry | AssortmentEntry): PeopleTile | undefined;
}

/** The tiles of the persons of `entries` that share a tile and a people with another, `labels` naming
 *  each tile. */
export function createPeopleTiles(
  entries: readonly CatalogueEntry[],
  labels: Readonly<Record<PersonTile, string>>,
): PeopleTiles {
  const groups = new Map<string, PersonKindEntry[]>();
  const keyOf = (entry: PersonKindEntry): string | null =>
    entry.person.tile === null ? null : tileKey(entry.tribe, entry.person.tile);
  for (const entry of entries) {
    if (!isPerson(entry)) continue;
    const key = keyOf(entry);
    if (key !== null) groups.set(key, [...(groups.get(key) ?? []), entry]);
  }
  const tiles = new Map<string, PeopleTile>();
  for (const [key, picks] of groups) {
    const [first] = picks;
    if (picks.length < 2 || first === undefined || first.person.tile === null) continue;
    const { tile } = first.person;
    tiles.set(key, {
      thing: 'tile',
      tile,
      tribe: first.tribe,
      label: labels[tile],
      picks,
      search: UNSEARCHED,
    });
  }
  const picked = new Map<PeopleTile, OwnedEntry>();
  const pickOf = (tile: PeopleTile): OwnedEntry => picked.get(tile) ?? tile.picks[0] ?? noPicks(tile);
  const tileOf = (entry: CatalogueEntry | AssortmentEntry): PeopleTile | undefined => {
    if (!isPerson(entry)) return undefined;
    const key = keyOf(entry);
    return key === null ? undefined : tiles.get(key);
  };
  return {
    withTiles(choices) {
      const shown = new Set<PeopleTile>();
      return choices.flatMap((choice) => {
        const tile = tileOf(choice);
        if (tile === undefined || shown.has(tile)) return [choice];
        shown.add(tile);
        return [tile, choice];
      });
    },
    tileOf,
    alike(entry, nation) {
      const { kind, slug, person } = entry;
      const same = entries.find(
        (each): each is OwnedEntry =>
          each.thing === 'owned' &&
          each.kind === kind &&
          ofNation(each, nation) &&
          (person === null
            ? each.slug === slug
            : each.person !== null && sameIdentity(each.person.identity, person.identity)),
      );
      if (same !== undefined || person === null || person.tile === null) return same;
      const tile = tiles.get(tileKey(nation, person.tile));
      return tile === undefined ? undefined : pickOf(tile);
    },
    pickOf,
    pick(entry) {
      const tile = tileOf(entry);
      if (tile === undefined || !isPerson(entry) || entry === (picked.get(tile) ?? tile.picks[0]))
        return undefined;
      picked.set(tile, entry);
      return tile;
    },
  };
}

const tileKey = (tribe: string, tile: PersonTile): string => `${tribe} ${tile}`;

/** A tile is made of two picks at least. */
function noPicks(tile: PeopleTile): never {
  throw new Error(`people tile ${tile.tribe} ${tile.tile} places nobody`);
}
