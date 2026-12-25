import { z } from 'zod';
import { LANGUAGES } from '../../languages.js';
import { MAX_MAP_OPTIONS, OPTION_CHOICES } from '../../map-folder/limits.js';
import { AssetId, MAX_SUB_MAPS, SubMapId } from './ids.js';
import { MapMeta } from './meta.js';
import { MapProvenance } from './provenance.js';
import { MapPlayerSlot } from './script.js';
import { Int32 } from './values.js';

/** One lobby seat as `maps-index.json` lists it: the authored roster row plus what the map's
 *  `[multiplayer]` table says about that seat. */
export const MapsIndexPlayerSlot = MapPlayerSlot.extend({
  /** A person may take the seat: its `playeroption` row offers `human`, or the authored type is
   *  `human` when no options are present. A closed authored seat cannot be claimed. */
  claimable: z.boolean(),
  /** `playerhideinmenu`: the lobby never lists the seat. */
  hidden: z.boolean(),
  /** The seat may auto-play when vacant: its `playeroption` row offers `ai`, or the map ships no
   *  row for it (a row can only deny `ai`). */
  aiAllowed: z.boolean(),
  /** The seat may sit out off the map: its `playeroption` row offers `none`, or the map ships no row
   *  for it. A map without a `[multiplayer]` table allowing it is an approximation. */
  noneAllowed: z.boolean(),
  /** A person's seat nobody takes may not stand idle: the lobby offers only the computer or sitting out,
   *  of those `aiAllowed` and `noneAllowed` allow. Present only when true, never on a hidden seat. */
  noIdle: z.literal(true).optional(),
  /** The authored control switches allow at least one autonomous computer-player capability. */
  hasComputerControl: z.boolean(),
});
export type MapsIndexPlayerSlot = z.infer<typeof MapsIndexPlayerSlot>;

/** How two roster seats stand at the start, both directions read together: `ally` when each is
 *  `friend` toward the other, `enemy` when either is `enemy`. Any other pair is neutral. */
export const MapSeatRelation = z.strictObject({
  /** The lower slot id of the pair. */
  a: z.number().int().nonnegative(),
  b: z.number().int().nonnegative(),
  stance: z.enum(['ally', 'enemy']),
});
export type MapSeatRelation = z.infer<typeof MapSeatRelation>;
export type MapSeatStance = MapSeatRelation['stance'] | 'neutral';

/** A custom people's lobby icon as `maps-index.json` carries it. */
export const MapsIndexPeopleIcon = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('tribe'), typeId: z.number().int().positive() }),
  z.strictObject({
    kind: z.literal('picture'),
    asset: AssetId,
    type: z.literal('image/webp').optional(),
  }),
]);
export type MapsIndexPeopleIcon = z.infer<typeof MapsIndexPeopleIcon>;

/** One custom people of a map as `maps-index.json` lists it for the lobby. */
export const MapsIndexPeople = z.strictObject({
  typeId: z.number().int().positive(),
  name: z.string().min(1).max(64),
  icon: MapsIndexPeopleIcon.optional(),
});
export type MapsIndexPeople = z.infer<typeof MapsIndexPeople>;

/** The longest version label an author gives a map, in characters. */
export const MAX_VERSION_LABEL_CHARS = 64;

/** A map's version as its lists show it: the author's label, and whether the map changed since it was
 *  given ("4.0 + changes"). Shown, never branched on. */
export const MapListedVersion = z.strictObject({
  label: z.string().min(1).max(MAX_VERSION_LABEL_CHARS),
  changed: z.boolean(),
});
export type MapListedVersion = z.infer<typeof MapListedVersion>;

/** A hex SHA-256: a map's `mapRulesFingerprint`, or the `roomRulesFingerprint` a room names it by. */
export const MAP_FINGERPRINT = /^[a-f0-9]{64}$/;

/** A choice the map gives the player before the game: the counter it starts (its id in the main script),
 *  the value the menu opens at, and what it shows. */
export const MapOption = z.strictObject({
  counter: z.string().min(1),
  initial: Int32,
  title: MapMeta.shape.name,
  choices: z
    .array(z.strictObject({ value: Int32, title: MapMeta.shape.name }))
    .min(OPTION_CHOICES.min)
    .max(OPTION_CHOICES.max),
});
export type MapOption = z.infer<typeof MapOption>;

/** One `maps-index.json` entry: a decoded map's id joined with its menu sidecars. */
export const MapsIndexEntry = z.strictObject({
  id: z.string().min(1),
  provenance: MapProvenance.optional(),
  /** The map's `mapRulesFingerprint`: equal for two copies of one map under different ids. */
  fingerprint: z.string().regex(MAP_FINGERPRINT),
  campaign: MapMeta.shape.campaign,
  name: MapMeta.shape.name,
  description: MapMeta.shape.description,
  /** The menu picture's asset, served as `maps/<id>.asset-<picture>.png`, or `.webp` with
   *  `pictureType`; absent without one. */
  picture: AssetId.optional(),
  /** The menu picture's type where it is no PNG: a map made in the format may hold a WebP one. */
  pictureType: z.literal('image/webp').optional(),
  /** Whether the terrain minimap `maps/<id>.map.png` exists. */
  minimap: z.boolean(),
  /** The languages the briefing's recordings speak, in registry order. Absent when it has none, as
   *  most maps whose pages name a clip do. */
  narration: z.array(z.enum(LANGUAGES)).optional(),
  /** Absent when the map ships no decodable roster. */
  players: z.array(MapsIndexPlayerSlot).optional(),
  /** The roster's start relations that are not neutral, by pair. Absent when every pair is neutral. */
  relations: z.array(MapSeatRelation).optional(),
  /** `[multiplayer]` `playerfixcolors`: the map locks its authored team colours. Present only when true. */
  fixedColors: z.literal(true).optional(),
  mapTypes: MapMeta.shape.mapTypes,
  /** `[misc_maptype]` `mapmultiplayeronly`. Present only when true. */
  multiplayerOnly: z.literal(true).optional(),
  mode: MapMeta.shape.mode,
  game: MapMeta.shape.game,
  author: MapMeta.shape.author,
  /** The version its meta document names; absent for a map its author gave none. */
  version: MapListedVersion.optional(),
  roomDefaults: MapMeta.shape.roomDefaults,
  /** What the player picks before the game, in the menu's order. Absent for a map that offers nothing. */
  options: z.array(MapOption).max(MAX_MAP_OPTIONS).optional(),
  /** The map's custom peoples, playable in its lobby. Absent for a map without its own peoples. */
  peoples: z.array(MapsIndexPeople).optional(),
  /** Present on a map other maps of its source joined as sub-maps: its fingerprint as a conversion
   *  that keeps them apart lists it, and each sub-map with the id and folder it has apart. */
  joined: z
    .strictObject({
      mainFingerprint: z.string().regex(MAP_FINGERPRINT),
      subMaps: z
        .array(z.strictObject({ id: SubMapId, mapId: z.string().min(1), folder: MapProvenance.shape.folder }))
        .min(1)
        .max(MAX_SUB_MAPS),
    })
    .optional(),
});
export type MapsIndexEntry = z.infer<typeof MapsIndexEntry>;

/** The whole `maps-index.json`: one entry per decoded map, sorted by id. */
export const MapsIndex = z.array(MapsIndexEntry);
export type MapsIndex = z.infer<typeof MapsIndex>;
