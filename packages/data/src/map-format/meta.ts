import { z } from 'zod';
import { LANGUAGES } from '../languages.js';
import { MapRoomDefaults, OriginalGame } from '../map-modules/additions.js';
import { MAP_TYPE, MUSIC_TYPE_LIMIT } from '../schema/maps/meta.js';
import { MapAssets } from './assets.js';
import { boundedLists, cappedRecord, MAX_LIST_ENTRIES, MAX_LONG_LIST_ENTRIES } from './bounded.js';
import { documentHeader, Header } from './header.js';
import { AssetId, CampaignPair, FolderId, MapId, SubMapId } from './ids.js';
import { mapText } from './strings.js';
import { MAX_NAME_CHARS } from './values.js';

/** The longest title and description the format holds, in characters. */
export const MAX_TITLE_CHARS = 256;
export const MAX_DESCRIPTION_CHARS = 4096;
export const MAX_AUTHOR_CHARS = 64;
const IntendedText = z.string().max(MAX_NAME_CHARS);
/** The most sub-maps one map joins; the content maps hold at most a handful. */
export const MAX_SUB_MAPS = 256;

/** The game's version string. */
export const Release = z.string().regex(/^[0-9A-Za-z.+-]{1,32}$/);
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

/** Where the map came from. `folder`, the source folder or archive path, and `game`, the original game
 *  it ships with, belong to a converted original only; `copyOf` names the map a copy was made from. */
const Origin = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('original'),
    folder: z.string().optional(),
    game: OriginalGame.optional(),
    copyOf: MapId.optional(),
  }),
  z.strictObject({ kind: z.enum(['editor', 'generator']), copyOf: MapId.optional() }),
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

const Listing = z.strictObject({
  /** The menu lists that show the map. */
  types: z.array(z.enum(LISTING_TYPES)),
  multiplayerOnly: z.literal(true).optional(),
  music: MusicType.optional(),
  /** A converted campaign map's place in its campaign. */
  campaign: CampaignPair.optional(),
  /** This map played by other rules: the map it is a mode of, the mode's name and one line about it.
   *  Without `of` the map is the base of its modes, and the name and line are its own rules'. */
  mode: z.strictObject({ of: MapId.optional(), name: Title, detail: Description.optional() }).optional(),
  roomDefaults: MapRoomDefaults.optional(),
});

/** The fields a converter cannot know, so a converted original has none of them and every other
 *  map has each: the release and instant it was made and saved, and the pack its names were checked
 *  against. */
const MADE_FIELDS = [['identity', 'created'], ['identity', 'saved'], ['checkedAgainst']] as const;

/** The map's identity, texts about it, its listing, sub-maps and assets. Strict: an unknown field
 *  refuses the map. Only the editor reads `kind`, `ending` and `intended`. */
export const MetaDocument = boundedLists(
  z
    .strictObject({
      header: MetaHeader,
      identity: z.strictObject({
        id: MapId,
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
      kind: z.enum(['skirmish', 'scenario']),
      /** How the match ends, and the folder the editor wrote that ending's rules into. */
      ending: z.strictObject({
        choice: z.enum(['eliminate', 'goods', 'inhabitants', 'soldiers', 'timeLimit', 'ownRules']),
        folder: FolderId.optional(),
      }),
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
      /** Warnings the author marked as intended: the editor's check id and `<scope>/<id>` of its subject. */
      intended: z
        .array(z.strictObject({ check: IntendedText, subject: IntendedText }))
        .max(MAX_LONG_LIST_ENTRIES),
    })
    .refine((meta) => meta.identity.id === meta.header.map, {
      message: "is not the header's map",
      path: ['identity', 'id'],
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
    }),
);
export type MetaDocument = z.infer<typeof MetaDocument>;

/** The meta fields every format version keeps in this shape, read from a meta document of any
 *  version, so a game names the release a newer map needs. Other fields are ignored, and `title` is
 *  read as any record of strings, since a newer version may add a language. */
export const FrozenMeta = boundedLists(
  z.object({
    header: MetaHeader.extend({ format: Header.shape.format }),
    /** A converted original has no saved stamp, so it names no release. */
    identity: z.object({ id: MapId, saved: z.object({ release: Release }).optional() }),
    title: cappedRecord(z.string(), z.string(), MAX_LIST_ENTRIES),
  }),
);
export type FrozenMeta = z.infer<typeof FrozenMeta>;

/** Whether a map shows in a list of maps a network plays. */
export function listedForMultiplayer(types: readonly ListingType[]): boolean {
  return types.some((type) => MULTIPLAYER_LISTINGS.has(type));
}
