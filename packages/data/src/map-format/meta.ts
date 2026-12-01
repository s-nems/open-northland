import { z } from 'zod';
import { LANGUAGES } from '../languages.js';
import { OriginalGame } from '../map-modules/additions.js';
import { MAP_TYPE, MUSIC_TYPE_LIMIT } from '../schema/maps/meta.js';
import { MapAssets } from './assets.js';
import { boundedLists } from './bounded.js';
import { documentHeader } from './header.js';
import { AssetId, CampaignPair, MapId, SubMapId } from './ids.js';
import { mapText } from './strings.js';
import { RELEASE_PATTERN } from './version.js';

/** The longest title and description the format holds, in characters. */
export const MAX_TITLE_CHARS = 256;
export const MAX_DESCRIPTION_CHARS = 4096;
export const MAX_AUTHOR_CHARS = 64;
/** The most sub-maps one map joins; the content maps hold at most a handful. */
export const MAX_SUB_MAPS = 256;

/** The game's version string. */
export const Release = z.string().regex(RELEASE_PATTERN);
/** A UTC instant to the second, `YYYY-MM-DDTHH:MM:SSZ`. */
const Instant = z.iso.datetime({ precision: 0 });
const Stamp = z.strictObject({ release: Release, at: Instant });
const Title = mapText(MAX_TITLE_CHARS);
const Description = mapText(MAX_DESCRIPTION_CHARS);
const MusicType = z
  .number()
  .int()
  .min(0)
  .max(MUSIC_TYPE_LIMIT - 1);
/** The meta document is map-wide, so its header names no sub-map. */
const MetaHeader = documentHeader('meta').omit({ subMap: true });

/** The map a copy was made from, and its revision then where it was known: information about the
 *  copy's lineage, which need not name a map the reader holds. */
const CopyOf = z.strictObject({ map: MapId, revision: z.number().int().min(1).optional() });

/** Where the map came from. `folder`, the source folder or archive path, and `game`, the original game
 *  it ships with, belong to a converted original only; `copyOf` names the map a copy was made from. */
const Origin = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('original'),
    folder: z.string().optional(),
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

/** The most a room preset may multiply a setting by. */
export const MAX_ROOM_FACTOR = 10;
/** The room settings a lobby starts at when the map is chosen, each a wish the lobby takes the
 *  nearest of its own offers for; the host may still change them. */
export const RoomDefaults = z.strictObject({
  /** What the map-placed ore starts with, times its authored amount. */
  oreYield: z.number().int().min(1).max(MAX_ROOM_FACTOR).optional(),
});
export type RoomDefaults = z.infer<typeof RoomDefaults>;

const Listing = z.strictObject({
  /** The menu lists that show the map. */
  types: z.array(z.enum(LISTING_TYPES)),
  multiplayerOnly: z.literal(true).optional(),
  music: MusicType.optional(),
  /** A converted campaign map's place in its campaign. */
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
    identity: z.strictObject({
      /** 1 on creation or import, one more on every save that changes a document. */
      revision: z.number().int().min(1),
      created: Stamp.optional(),
      saved: Stamp.optional(),
    }),
    title: Title,
    description: Description.optional(),
    /** The author's display name, never contact data. */
    author: z.strictObject({ name: z.string().min(1).max(MAX_AUTHOR_CHARS) }).optional(),
    /** The language every text must carry. */
    language: z.enum(LANGUAGES),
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
          music: MusicType.optional(),
        }),
      )
      .max(MAX_SUB_MAPS),
    assets: MapAssets,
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
  });
export const MetaDocument = boundedLists(MetaShape);
export type MetaDocument = z.infer<typeof MetaDocument>;

/** Whether a map shows in a list of maps a network plays. */
export function listedForMultiplayer(types: readonly ListingType[]): boolean {
  return types.some((type) => MULTIPLAYER_LISTINGS.has(type));
}
