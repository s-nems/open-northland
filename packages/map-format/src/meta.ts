import {
  AssetId,
  CustomItem,
  CustomPeople,
  INT32_MAX,
  MAP_TYPE,
  MAX_AUTHOR_CHARS,
  MAX_CUSTOM_ITEMS,
  MAX_CUSTOM_PEOPLES,
  MAX_SUB_MAPS,
  MAX_VERSION_LABEL_CHARS,
  MapBalance,
  type MapListedVersion,
  MapMusic,
  OriginalGame,
  RoomDefaults,
  SubMapId,
} from '@open-northland/data';
import { z } from 'zod';
import { MapAssets } from './assets.js';
import { boundedLists } from './bounded.js';
import { LanguageCode, setOf } from './canonical.js';
import { documentHeader } from './header.js';
import { CampaignPair, MapId } from './ids.js';
import { mapText } from './texts/document.js';
import { RELEASE_PATTERN } from './version.js';

/** The longest title and description the format holds, in characters. */
export const MAX_TITLE_CHARS = 256;
export const MAX_DESCRIPTION_CHARS = 4096;
/** The longest source folder or archive path a converted original names. */
export const MAX_SOURCE_FOLDER_CHARS = 1024;
export { MAX_VERSION_LABEL_CHARS };
/** The longest description an author gives a version, in characters: an editor design value, room for
 *  a changelog. */
export const MAX_VERSION_DESCRIPTION_CHARS = 2000;

/** The game's version string. */
export const Release = z.string().regex(RELEASE_PATTERN);
/** A UTC instant to the second, `YYYY-MM-DDTHH:MM:SSZ`. */
const Instant = z.iso.datetime({ precision: 0 });
const Stamp = z.strictObject({ release: Release, at: Instant });
/** The highest revision a map holds: a save past it keeps it. */
export const MAX_REVISION = INT32_MAX;
/** A map's revision: 1 on creation or import, one more on every save. */
const Revision = z.number().int().min(1).max(MAX_REVISION);
const Title = mapText(MAX_TITLE_CHARS);
const Description = mapText(MAX_DESCRIPTION_CHARS);
/** The meta document is map-wide, so its header names no sub-map. */
const MetaHeader = documentHeader('meta').omit({ subMap: true });

/** The map a copy was made from, and its revision then where it was known: information about the
 *  copy's lineage, which need not name a map the reader holds. */
const CopyOf = z.strictObject({ map: MapId, revision: Revision.optional() });

/** Where the map came from. `folder`, the source folder or archive path, and `game`, the original game
 *  it ships with, belong to a converted original only; `copyOf` names the map a copy was made from. */
const Origin = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('original'),
    folder: z.string().min(1).max(MAX_SOURCE_FOLDER_CHARS).optional(),
    game: OriginalGame.optional(),
    copyOf: CopyOf.optional(),
  }),
  z.strictObject({ kind: z.enum(['editor', 'generator']), copyOf: CopyOf.optional() }),
]);

/** The menu lists a map can show in. */
export const LISTING_TYPES = [
  'campaign',
  'singlePlayer',
  'demo',
  'multiplayer',
  'userSinglePlayer',
  'userMultiplayer',
] as const;
export type ListingType = (typeof LISTING_TYPES)[number];
/** The `[misc_maptype]` code that puts an original map in each list. */
export const LISTING_TYPE_CODES: Readonly<Record<ListingType, number>> = {
  campaign: MAP_TYPE.SINGLE_PLAYER_CAMPAIGN,
  singlePlayer: MAP_TYPE.SINGLE_PLAYER_FREE,
  demo: MAP_TYPE.SINGLE_PLAYER_DEMO,
  multiplayer: MAP_TYPE.MULTI_PLAYER_FREE,
  userSinglePlayer: MAP_TYPE.USER_SINGLE_PLAYER_FREE,
  userMultiplayer: MAP_TYPE.USER_MULTI_PLAYER_FREE,
};
/** The lists of maps a network plays. */
const MULTIPLAYER_LISTINGS: ReadonlySet<ListingType> = new Set(['multiplayer', 'userMultiplayer']);

/** A map's or sub-map's music: a piece of the original's soundtrack, or a recording of the map, which
 *  loops. */
export const MapMusicChoice = z.union([MapMusic, z.strictObject({ recording: AssetId })]);
export type MapMusicChoice = z.infer<typeof MapMusicChoice>;

const Listing = z.strictObject({
  /** The menu lists that show the map. */
  types: setOf(z.enum(LISTING_TYPES), (type) => LISTING_TYPES.indexOf(type)),
  /** A multiplayer map kept out of the single-player list of free maps. */
  multiplayerOnly: z.literal(true).optional(),
  music: MapMusicChoice.optional(),
  /** A converted campaign map's place in its campaign: the pair sub-map starts and unlocks name it by. */
  campaignMission: CampaignPair.optional(),
  /** This map played by other rules: the map it is a mode of, the mode's title and description.
   *  Without `of` the map is the base of its modes, and the title and description are its own rules'. */
  mode: z
    .strictObject({ of: MapId.optional(), title: Title, description: Description.optional() })
    .optional(),
  roomDefaults: RoomDefaults.optional(),
});

/** The fields a converter cannot know, so a converted original has none of them and every other
 *  map has each: the release and instant it was made and saved, and the pack its names were checked
 *  against. */
const MADE_FIELDS = [['identity', 'created'], ['identity', 'saved'], ['checkedAgainst']] as const;

/** The map's identity, texts about it, its listing, sub-maps and assets; its header names the map.
 *  Strict: an unknown field refuses the map. {@link MetaDocument} bounds its lists. */
export const MetaShape = z
  .strictObject({
    header: MetaHeader,
    identity: z
      .strictObject({
        /** 1 on creation or import, one more on every save that changes a document. */
        revision: Revision,
        created: Stamp.optional(),
        saved: Stamp.optional(),
        /** The author's name for a version of the map, the description given with it, line breaks
         *  kept, and the revision it was given at; a later revision holds changes made since. Shown,
         *  never branched on. */
        version: z
          .strictObject({
            label: z.string().min(1).max(MAX_VERSION_LABEL_CHARS),
            description: z.string().min(1).max(MAX_VERSION_DESCRIPTION_CHARS).optional(),
            revision: Revision,
          })
          .optional(),
      })
      .refine((identity) => (identity.version?.revision ?? identity.revision) <= identity.revision, {
        message: 'is past the map revision',
        path: ['version', 'revision'],
      }),
    title: Title,
    description: Description.optional(),
    /** The author's display name, never contact data. */
    author: z.strictObject({ name: z.string().min(1).max(MAX_AUTHOR_CHARS) }).optional(),
    /** The language every text must carry. */
    language: LanguageCode,
    /** The SHA-256 of the data pack the map's content names were checked against. */
    checkedAgainst: z.strictObject({ pack: z.string().regex(/^[0-9a-f]{64}$/) }).optional(),
    origin: Origin,
    listing: Listing,
    /** The menu picture. */
    picture: AssetId.optional(),
    /** In the order the lowered sub-map pairs number them from 1. */
    subMaps: z
      .array(
        z.strictObject({
          id: SubMapId,
          title: Title,
          description: Description.optional(),
          music: MapMusicChoice.optional(),
        }),
      )
      .max(MAX_SUB_MAPS),
    assets: MapAssets,
    /** Items the map defines itself, beside the content's own. */
    items: z.array(CustomItem).max(MAX_CUSTOM_ITEMS).optional(),
    /** Peoples the map defines itself, beside the content's own. */
    peoples: z.array(CustomPeople).max(MAX_CUSTOM_PEOPLES).optional(),
    /** Values the map replaces for its own play, such as person hit points or weapon damage. */
    balance: MapBalance.optional(),
  })
  .superRefine((meta, ctx) => {
    const original = meta.origin.kind === 'original';
    for (const path of MADE_FIELDS) {
      const present =
        path.length === 1 ? meta.checkedAgainst !== undefined : meta.identity[path[1]] !== undefined;
      if (present === original) {
        const message = original ? 'is not known for a converted original' : 'is required on a made map';
        ctx.addIssue({ code: 'custom', message, path: [...path] });
      }
    }
    const { types, multiplayerOnly, campaignMission } = meta.listing;
    if (multiplayerOnly !== undefined && !listedForMultiplayer(types)) {
      const message = 'is for a map listed for multiplayer';
      ctx.addIssue({ code: 'custom', message, path: ['listing', 'multiplayerOnly'] });
    }
    if (campaignMission !== undefined && !(original && types.includes('campaign'))) {
      const message = 'is for a converted original listed in a campaign';
      ctx.addIssue({ code: 'custom', message, path: ['listing', 'campaignMission'] });
    }
    const itemIds = new Set<string>();
    const itemTypeIds = new Set<number>();
    for (const [at, item] of (meta.items ?? []).entries()) {
      if (itemIds.has(item.id)) {
        ctx.addIssue({ code: 'custom', message: 'listed twice', path: ['items', at, 'id'] });
      }
      if (itemTypeIds.has(item.typeId)) {
        ctx.addIssue({ code: 'custom', message: 'listed twice', path: ['items', at, 'typeId'] });
      }
      itemIds.add(item.id);
      itemTypeIds.add(item.typeId);
    }
    const peopleIds = new Set<string>();
    const tribeIds = new Set<number>();
    for (const [at, people] of (meta.peoples ?? []).entries()) {
      if (peopleIds.has(people.id)) {
        ctx.addIssue({ code: 'custom', message: 'listed twice', path: ['peoples', at, 'id'] });
      }
      if (tribeIds.has(people.typeId)) {
        ctx.addIssue({ code: 'custom', message: 'listed twice', path: ['peoples', at, 'typeId'] });
      }
      peopleIds.add(people.id);
      tribeIds.add(people.typeId);
    }
    const weaponKeys = new Set<string>();
    for (const [at, weapon] of (meta.balance?.weapons ?? []).entries()) {
      const key = `${weapon.tribe}\n${weapon.weapon}`;
      if (weaponKeys.has(key)) {
        ctx.addIssue({ code: 'custom', message: 'listed twice', path: ['balance', 'weapons', at, 'weapon'] });
      }
      weaponKeys.add(key);
      const armors = new Set<number>();
      for (const [column, damage] of (weapon.damage ?? []).entries()) {
        if (armors.has(damage.armor)) {
          ctx.addIssue({
            code: 'custom',
            message: 'listed twice',
            path: ['balance', 'weapons', at, 'damage', column, 'armor'],
          });
        }
        armors.add(damage.armor);
      }
    }
    const houses = new Set<string>();
    for (const [at, building] of (meta.balance?.buildings ?? []).entries()) {
      if (houses.has(building.house)) {
        ctx.addIssue({
          code: 'custom',
          message: 'listed twice',
          path: ['balance', 'buildings', at, 'house'],
        });
      }
      houses.add(building.house);
      const goods = new Set<string>();
      for (const [item, material] of (building.construction ?? []).entries()) {
        if (goods.has(material.good)) {
          ctx.addIssue({
            code: 'custom',
            message: 'listed twice',
            path: ['balance', 'buildings', at, 'construction', item, 'good'],
          });
        }
        goods.add(material.good);
      }
    }
  });
export const MetaDocument = boundedLists(MetaShape);
export type MetaDocument = z.infer<typeof MetaDocument>;

/** Whether a map shows in a list of maps a network plays. */
export function listedForMultiplayer(types: readonly ListingType[]): boolean {
  return types.some((type) => MULTIPLAYER_LISTINGS.has(type));
}

/** A map's version as a reader shows it, as the map lists carry it. */
export type MapVersion = MapListedVersion;

/** The version `meta` names, or undefined for a map its author gave none. */
export function mapVersion({ identity }: Pick<MetaDocument, 'identity'>): MapVersion | undefined {
  const { version } = identity;
  if (version === undefined) return undefined;
  return { label: version.label, changed: identity.revision > version.revision };
}
