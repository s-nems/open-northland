import { z } from 'zod';
import { LANGUAGES } from '../../languages.js';
import { AssetId, SubMapId } from '../../map-format/ids.js';
import { MAX_SUB_MAPS } from '../../map-format/meta.js';
import { MapMeta } from './meta.js';
import { MapProvenance } from './provenance.js';
import { MapPlayerSlot } from './script.js';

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

/** A hex SHA-256: a map's `mapRulesFingerprint`, or the `roomRulesFingerprint` a room names it by. */
export const MAP_FINGERPRINT = /^[a-f0-9]{64}$/;

/** One `maps-index.json` entry: a decoded map's id joined with its menu sidecars. */
export const MapsIndexEntry = z.strictObject({
  id: z.string().min(1),
  provenance: MapProvenance.optional(),
  /** The map's `mapRulesFingerprint`: equal for two copies of one map under different ids. */
  fingerprint: z.string().regex(MAP_FINGERPRINT),
  campaign: MapMeta.shape.campaign,
  name: MapMeta.shape.name,
  description: MapMeta.shape.description,
  /** The menu picture's asset, served as `maps/<id>.asset-<picture>.png`; absent without one. */
  picture: AssetId.optional(),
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
  roomDefaults: MapMeta.shape.roomDefaults,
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
