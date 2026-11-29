import { z } from 'zod';
import { UINT32_MAX } from '../map-format/values.js';
import { PLACED_SCALE_FULL_PCT, PlacedHitpoints, PlacedScalePct } from '../schema/actors/body.js';
import { EQUIP_MISC_PLACES } from '../schema/actors/equipment.js';
import { MAP_PLAYER_SLOTS } from '../schema/maps/terrain/layers.js';
import { MapModules } from './schema.js';

/** The file a map folder may hold beside the original's own: what this engine adds to the map. Its
 *  name is reserved in every map folder, and the map's identity never comes from it. */
export const MAP_ADDITIONS_FILE = 'opennorthland.json';
export const MAP_ADDITIONS_VERSION = 1;

/** The longest folder name a mode may name its map by. */
const MAX_FOLDER_NAME = 128;
const stringId = z.number().int().nonnegative();
/** The session's resource yield factors (`RESOURCE_YIELD_FACTORS` in the lockstep package). */
export const ORE_YIELD_FACTORS = [2, 3, 5] as const;

/** The most landscape object edits one file may list. */
const MAX_OBJECT_EDITS = 1000;
/** The largest half-cell coordinate an edit may name; the import holds it to the map's own size. */
const MAX_MAP_POINT = 4096;
/** The largest growth level or wall strength a `map.dat` stores for an object. */
const MAX_OBJECT_LEVEL = 255;
const MAX_OBJECT_NAME = 64;
/** The most people one file may add. */
const MAX_ADDED_PEOPLE = 50;
/** The longest content slug a person names. */
const MAX_SLUG = 64;
/** The longest author credit a map may carry. */
const MAX_AUTHOR = 64;
/** Who made a map, as its author signs: a nickname or several joined by `&`. */
export const MapAuthor = z.string().trim().min(1).max(MAX_AUTHOR);

/** One landscape object of the map: its `[GfxLandscape]` EditName, its level and the player slot that
 *  owns it, null for nobody's. */
export const MapObject = z.strictObject({
  type: z.string().min(1).max(MAX_OBJECT_NAME),
  level: z.number().int().min(0).max(MAX_OBJECT_LEVEL),
  owner: z
    .number()
    .int()
    .min(0)
    .max(MAP_PLAYER_SLOTS - 1)
    .nullable(),
});
export type MapObject = z.infer<typeof MapObject>;

/** The object at half-cell node (`hx`, `hy`) changed from `from` to `to`; null on either side is no
 *  object. `from` must describe what `map.dat` holds there, so an edit written for another map fails. */
export const MapObjectEdit = z.strictObject({
  hx: z.number().int().min(0).max(MAX_MAP_POINT),
  hy: z.number().int().min(0).max(MAX_MAP_POINT),
  from: MapObject.nullable(),
  to: MapObject.nullable(),
});
export type MapObjectEdit = z.infer<typeof MapObjectEdit>;

const slug = z.string().min(1).max(MAX_SLUG);

/** What an added person holds from the start, goods by slug: a good per slot and up to the game's
 *  carried goods in `misc`. A soldier's weapon is his job's class weapon, so no slot names it. */
const MapAddedEquipment = z
  .strictObject({
    armor: slug.optional(),
    boots: slug.optional(),
    tool: slug.optional(),
    misc: z.array(slug).min(1).max(EQUIP_MISC_PLACES).optional(),
  })
  .refine((equipment) => Object.values(equipment).some((held) => held !== undefined), 'holds nothing');

/**
 * A person the file places beside the ones the script places, after them, as the map's own placed
 * people are: a `job` of `tribe` (content slugs) for `seat` at half-cell node (`hx`, `hy`), moved off a
 * building standing there. `behaviour` is the mask a placed person carries (MISSIONS.md "Human
 * behaviour flags"), `name` an id of the map's string table. Hit points and size are a grown person's
 * own, as on a person the editor places; absent keeps his people's.
 */
export const MapAddedPerson = z.strictObject({
  seat: z
    .number()
    .int()
    .min(0)
    .max(MAP_PLAYER_SLOTS - 1),
  tribe: slug,
  job: slug,
  hx: z.number().int().min(0).max(MAX_MAP_POINT),
  hy: z.number().int().min(0).max(MAX_MAP_POINT),
  behaviour: z.number().int().min(1).max(UINT32_MAX).optional(),
  hitpoints: PlacedHitpoints.optional(),
  scalePct: PlacedScalePct.refine((pct) => pct !== PLACED_SCALE_FULL_PCT, 'full size is absent').optional(),
  equipment: MapAddedEquipment.optional(),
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

/** The room settings a lobby starts at when the map is chosen; the host may still change them. */
export const MapRoomDefaults = z.strictObject({
  /** The ore richness, one of the factors a room offers. */
  oreYield: z.union(ORE_YIELD_FACTORS.map((factor) => z.literal(factor))).optional(),
});
export type MapRoomDefaults = z.infer<typeof MapRoomDefaults>;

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
  roomDefaults: MapRoomDefaults.optional(),
  /** Edits to the landscape objects `map.dat` places, applied in order as the map is read. */
  objects: z.array(MapObjectEdit).min(1).max(MAX_OBJECT_EDITS).optional(),
  /** People placed after the script's own, in this order. */
  people: z.array(MapAddedPerson).min(1).max(MAX_ADDED_PEOPLE).optional(),
  /** The rules the simulation adds over the map's script. */
  modules: MapModules.optional(),
});
export type MapAdditionsFile = z.infer<typeof MapAdditionsFile>;
