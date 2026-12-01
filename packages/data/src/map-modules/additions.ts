import { z } from 'zod';
import { Seat } from '../map-format/ids.js';
import { MAX_AUTHOR_CHARS, RoomDefaults } from '../map-format/meta-fields.js';
import { MAX_ID_NUMBER, MAX_NAME_CHARS } from '../map-format/module-limits.js';
import { PersonEquipment } from '../map-format/script.js';
import { TERRAIN_LANE_BOUNDS } from '../map-format/terrain-lanes.js';
import { MapPoint, UINT32_MAX } from '../map-format/values.js';
import { PLACED_SCALE_FULL_PCT, PlacedHitpoints, PlacedScalePct } from '../schema/actors/body.js';
import { MapModules } from './schema.js';

/** The file a map folder may hold beside the original's own: what this engine adds to the map. Its
 *  name is reserved in every map folder, and the map's identity never comes from it. */
export const MAP_ADDITIONS_FILE = 'opennorthland.json';
export const MAP_ADDITIONS_VERSION = 1;

/** The longest folder name a mode may name its map by. */
const MAX_FOLDER_NAME = 128;
/** An id of the map's string tables, as a text id of the map format names it. */
const stringId = z.number().int().min(0).max(MAX_ID_NUMBER);

/** The most landscape object edits one file may list. */
const MAX_OBJECT_EDITS = 1000;
/** The levels an object holds, as the map format's `objects.levels` lane bounds them. */
const { min: MIN_OBJECT_LEVEL, max: MAX_OBJECT_LEVEL } = TERRAIN_LANE_BOUNDS.objectLevel;
/** The most people one file may add. */
const MAX_ADDED_PEOPLE = 50;
/** Who made a map, as its author signs: a nickname or several joined by `&`. */
export const MapAuthor = z.string().trim().min(1).max(MAX_AUTHOR_CHARS);

/** One landscape object of the map: its `[GfxLandscape]` EditName, its level and the player slot that
 *  owns it, null for nobody's. */
export const MapObject = z.strictObject({
  type: z.string().min(1).max(MAX_NAME_CHARS),
  level: z.number().int().min(MIN_OBJECT_LEVEL).max(MAX_OBJECT_LEVEL),
  owner: Seat.nullable(),
});
export type MapObject = z.infer<typeof MapObject>;

/** The object at half-cell node (`hx`, `hy`) changed from `from` to `to`; null on either side is no
 *  object. `from` must describe what `map.dat` holds there, so an edit written for another map fails. */
export const MapObjectEdit = z.strictObject({
  hx: MapPoint,
  hy: MapPoint,
  from: MapObject.nullable(),
  to: MapObject.nullable(),
});
export type MapObjectEdit = z.infer<typeof MapObjectEdit>;

const slug = z.string().min(1).max(MAX_NAME_CHARS);

/**
 * A person the file places beside the ones the script places, after them, as the map's own placed
 * people are: a `job` of `tribe` (content slugs) for `seat` at half-cell node (`hx`, `hy`), moved off a
 * building standing there. `behaviour` is the mask a placed person carries (MISSIONS.md "Human
 * behaviour flags"), `name` an id of the map's string table. Hit points and size are a grown person's
 * own, as on a person the editor places; absent keeps his people's.
 */
export const MapAddedPerson = z.strictObject({
  seat: Seat,
  tribe: slug,
  job: slug,
  hx: MapPoint,
  hy: MapPoint,
  behaviour: z.number().int().min(1).max(UINT32_MAX).optional(),
  hitpoints: PlacedHitpoints.optional(),
  scalePct: PlacedScalePct.refine((pct) => pct !== PLACED_SCALE_FULL_PCT, 'full size is absent').optional(),
  equipment: PersonEquipment.optional(),
  name: stringId.optional(),
});
export type MapAddedPerson = z.infer<typeof MapAddedPerson>;

/** A map that is another map played by other rules: the folder name of that map, and this mode's name
 *  and one-line description as ids in its own string table. Without `of` the map is the base of its
 *  modes, and the name and description are those of its own rules among them. */
export const MapAdditionsMode = z.strictObject({
  of: z.string().min(1).max(MAX_FOLDER_NAME).optional(),
  name: stringId,
  detail: stringId.optional(),
});
export type MapAdditionsMode = z.infer<typeof MapAdditionsMode>;

/** The original games whose own maps the pack may carry, by the id their campaign has. */
export const ORIGINAL_GAMES = ['asgard', 'northland', 'wonder'] as const;
export const OriginalGame = z.enum(ORIGINAL_GAMES);
export type OriginalGame = z.infer<typeof OriginalGame>;

/**
 * `opennorthland.json` as a map folder holds it. A reader accepts exactly its own `version`; each
 * module carries a version of its own beside it.
 */
export const MapAdditionsFile = z.strictObject({
  version: z.literal(MAP_ADDITIONS_VERSION),
  mode: MapAdditionsMode.optional(),
  /** The original game the map ships with, for a map taken from it. */
  game: OriginalGame.optional(),
  /** Who made the map, for a community map whose author is known. */
  author: MapAuthor.optional(),
  roomDefaults: RoomDefaults.optional(),
  /** Edits to the landscape objects `map.dat` places, applied in order as the map is read. */
  objects: z.array(MapObjectEdit).min(1).max(MAX_OBJECT_EDITS).optional(),
  /** People placed after the script's own, in this order. */
  people: z.array(MapAddedPerson).min(1).max(MAX_ADDED_PEOPLE).optional(),
  /** The rules the simulation adds over the map's script. */
  modules: MapModules.optional(),
});
export type MapAdditionsFile = z.infer<typeof MapAdditionsFile>;
