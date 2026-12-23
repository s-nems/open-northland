import {
  HALF_CELLS_PER_CELL,
  type LoweredMapScript,
  NEUTRAL_TINT,
  VERTEX_PALETTE_ENTRIES,
} from '@open-northland/data';
import {
  encodeMapDat,
  encodeMapSize,
  packMapLayer,
  packX6elLayer,
} from '@open-northland/formats/mapdat/index';
import {
  type DecodedTerrain,
  listedForMultiplayer,
  lowerScript,
  type MapConversionView,
} from '@open-northland/map-format';
import { encodeStringList } from '../../../formats/test/fixtures/mapdat.js';
import type { ConvertedMap } from '../../src/convert.js';
import { type ConversionTables, conversionTables } from '../../src/tables.js';
import type { TerrainTables } from '../../src/terrain/lift.js';

/** A 2x1 map.dat of meadow whose cells reduce to typeIds 2 and 5, with the ground lanes the lift needs. */
export function mapDat(): Uint8Array {
  return groundedMapDat(2, 1, [2, 2, 5, 5, 2, 2, 5, 5]);
}

/** A `width x height` map.dat of the `lmlt` lane `halfCells`, every triangle meadow, a pattern
 *  {@link TERRAIN_TABLES} knows. */
export function groundedMapDat(width: number, height: number, halfCells: number[]): Uint8Array {
  const meadow = () => packX6elLayer(new Uint16Array(width * height));
  return encodeMapDat([
    { tag: 'lsiz', version: 1, payload: encodeMapSize({ width, height }) },
    { tag: 'lmlt', version: 1, payload: packMapLayer(Uint8Array.from(halfCells)) },
    { tag: 'eapd', version: 1, payload: encodeStringList(['meadow 01']) },
    { tag: 'empa', version: 1, payload: meadow() },
    { tag: 'empb', version: 1, payload: meadow() },
  ]);
}

/**
 * The map.dat of `terrain` as the original lays out what the lift reads of its ground: the size, a
 * landscape type per half-cell from its cell's top triangle (`logicTypeOf` its pattern), the two ground
 * patterns of every cell, the heights and the landscape objects with their levels and owners. Its
 * overlays, brightness, roughness, tint and road are left out, for the conversion's rules to give.
 */
export function terrainMapDat(terrain: DecodedTerrain, logicTypeOf: (pattern: string) => number): Uint8Array {
  const { width, height, ground, elevation, objects } = terrain;
  const across = width * HALF_CELLS_PER_CELL;
  const halfCells = new Uint8Array(across * height * HALF_CELLS_PER_CELL);
  for (let row = 0; row < height; row++)
    for (let col = 0; col < width; col++) {
      const type = logicTypeOf(ground.names[ground.a[row * width + col] ?? 0] ?? '');
      for (let dy = 0; dy < HALF_CELLS_PER_CELL; dy++)
        for (let dx = 0; dx < HALF_CELLS_PER_CELL; dx++)
          halfCells[(row * HALF_CELLS_PER_CELL + dy) * across + col * HALF_CELLS_PER_CELL + dx] = type;
    }
  const placed = new Uint16Array(halfCells.length).fill(NO_OBJECT);
  const levels = new Uint8Array(halfCells.length);
  const owners = new Uint8Array(halfCells.length).fill(NO_BYTE);
  objects.nodes.forEach((node, at) => {
    placed[node] = objects.types[at] ?? NO_OBJECT;
    levels[node] = objects.levels[at] ?? 0;
  });
  objects.owners.nodes.forEach((node, at) => {
    owners[node] = objects.owners.seats[at] ?? NO_BYTE;
  });
  return encodeMapDat([
    { tag: 'lsiz', version: 1, payload: encodeMapSize({ width, height }) },
    { tag: 'lmlt', version: 1, payload: packMapLayer(halfCells) },
    { tag: 'eapd', version: 1, payload: encodeStringList(ground.names) },
    { tag: 'empa', version: 1, payload: packX6elLayer(Uint16Array.from(ground.a)) },
    { tag: 'empb', version: 1, payload: packX6elLayer(Uint16Array.from(ground.b)) },
    { tag: 'lmhe', version: 1, payload: packMapLayer(Uint8Array.from(elevation)) },
    { tag: 'eald', version: 1, payload: encodeStringList(objects.names) },
    { tag: 'emla', version: 1, payload: packX6elLayer(placed) },
    { tag: 'lmlv', version: 1, payload: packMapLayer(levels) },
    { tag: 'lmlp', version: 1, payload: packMapLayer(owners) },
  ]);
}

/** The plaintext files of a small authored map: a roster, a winning trigger and a Polish name. */
export function plaintextMap(name: string): Record<string, string | Uint8Array> {
  return {
    'map.dat': mapDat(),
    'player.inc':
      '[playerdata]\nplayer 0 #PLAYER_TYPE_HUMAN #TRIBE_TYPE_HUMAN_VIKING #PLAYER_COLOR_ID_BLUE\n' +
      'player 1 #PLAYER_TYPE_AI #TRIBE_TYPE_HUMAN_FRANK #PLAYER_COLOR_ID_RED\n',
    'mission.inc':
      '[MissionData]\ndebuginfo "Win"\ndescription -1\ngoal "PlayerDied" 1\nresult "MissionWon" 0\n',
    'text/pol/strings.ini': `[text]\nstring "${name}"\nstring "Opis"\n`,
  };
}

/** `files` re-rooted under `folder`. */
export function under(
  folder: string,
  files: Record<string, string | Uint8Array>,
): Record<string, string | Uint8Array> {
  return Object.fromEntries(Object.entries(files).map(([path, data]) => [`${folder}/${path}`, data]));
}

/** The empty value of the `emla` lane. */
const NO_OBJECT = 0xffff;
/** The empty value of the `emt*` and `lmlp` byte lanes. */
const NO_BYTE = 0xff;
const LAND = 2;

/** The type ids of the test content's soldier jobs, of the weapons its peoples fight them with, and of
 *  the job of a cart's crew. */
const UNARMED = 30;
const SPEARMAN = 31;
const SWORDSMAN = 33;
const SPEAR = 20;
const SWORD = 21;
const CART_CREW = 60;

/** The content rows of {@link liftableMapDat}'s patterns: the border, and meadow and snow on land;
 *  and a handful of records a test script names. */
/** The vertex colour entry a test map tints with, and its colour in {@link VERTEX_PALETTE}. */
export const DUSK_ENTRY = 2;
export const DUSK = 0x675e57;
/** The content's vertex colour table: neutral but for {@link DUSK_ENTRY}. */
const VERTEX_PALETTE: number[] = Array.from({ length: VERTEX_PALETTE_ENTRIES }, (_, entry) =>
  entry === DUSK_ENTRY ? DUSK : NEUTRAL_TINT,
);

export const CONVERSION_VIEW: MapConversionView = {
  patterns: [
    { editName: 'border', editGroups: ['misc'], logicType: 0 },
    { editName: 'meadow 01', editGroups: ['meadow green'], logicType: LAND },
    { editName: 'snow 01', editGroups: ['snow all'], logicType: LAND },
  ],
  pointTypes: [
    { name: 'meadow', patternGroup: 'meadow green' },
    { name: 'snow', patternGroup: 'snow all' },
  ],
  triangleTypes: [{ type: LAND, isWater: false, humanCanWalkOn: true, moveResistance: 2 }],
  chests: ['chest wooden'],
  joins: {
    buildingBobs: [
      { editName: 'viking headquarters', level: 0, typeId: 1, tribeId: 1 },
      { editName: 'viking home', level: 0, typeId: 2, tribeId: 1 },
      { editName: 'viking home', level: 1, typeId: 3, tribeId: 1 },
      { editName: 'viking tailor', level: 0, typeId: 18, tribeId: 1 },
      { editName: 'viking tailor', level: 1, typeId: 19, tribeId: 1 },
      // A house record no building set holds.
      { editName: 'viking ruin', level: 0, typeId: 20, tribeId: 1 },
    ],
    buildings: [
      { typeId: 1, id: 'headquarters', kind: 'storage' },
      { typeId: 2, id: 'home_level_00', kind: 'home' },
      { typeId: 3, id: 'home_level_01', kind: 'home' },
      { typeId: 18, id: 'work_tailor_00', kind: 'workplace' },
      { typeId: 19, id: 'work_tailor_01', kind: 'workplace' },
      { typeId: 20, id: 'ruin', kind: 'storage' },
    ],
    buildingSets: [{ id: 'viking', nation: 1 }],
    // Each level of a home or a workshop is a house type of its own, at a look of one stage.
    buildingLooks: [
      { set: 'viking', typeId: 1, record: { tribeId: 1, editName: 'viking headquarters' }, stageLevels: [0] },
      { set: 'viking', typeId: 2, record: { tribeId: 1, editName: 'viking home' }, stageLevels: [0] },
      { set: 'viking', typeId: 3, record: { tribeId: 1, editName: 'viking home' }, stageLevels: [1] },
      { set: 'viking', typeId: 18, record: { tribeId: 1, editName: 'viking tailor' }, stageLevels: [0] },
      { set: 'viking', typeId: 19, record: { tribeId: 1, editName: 'viking tailor' }, stageLevels: [1] },
    ],
    jobs: [
      { typeId: 2, id: 'woman' },
      { typeId: 8, id: 'collector' },
      { typeId: SPEARMAN, id: 'soldier_spear_wooden', baseJob: UNARMED },
      { typeId: SWORDSMAN, id: 'soldier_sword_short', baseJob: UNARMED },
      { typeId: UNARMED, id: 'soldier_unarmed' },
      { typeId: 41, id: 'hero_unarmed' },
      { typeId: 42, id: 'hero_sword_bjarni' },
      // Two trades share one slug, so the second has no slug of its own.
      { typeId: 50, id: 'trader' },
      { typeId: 51, id: 'trader', name: 'river trader' },
      { typeId: CART_CREW, id: 'vehicle_cart' },
      { typeId: 61, id: 'adult_animal' },
      { typeId: 62, id: 'baby_animal' },
    ],
    // Three peoples that offer every job, one that offers women and the unarmed soldier alone and binds
    // no weapon, a monster with its one form, and two animals.
    tribes: [
      { typeId: 1, id: 'viking', kind: 'civilization' },
      { typeId: 2, id: 'frank', kind: 'civilization' },
      { typeId: 3, id: 'byzantine', kind: 'civilization' },
      { typeId: 4, id: 'saracen', kind: 'civilization', permissions: { job: [2, UNARMED], house: [1] } },
      {
        typeId: 42,
        id: 'dragon',
        kind: 'monster',
        permissions: { job: [UNARMED], house: [] },
        monster: { forms: [{ jobType: UNARMED, species: 'dragon' }] },
      },
      { typeId: 10, id: 'cattle', kind: 'animal' },
      { typeId: 35, id: 'butterflies', kind: 'animal' },
    ],
    goods: [
      { typeId: 1, id: 'wood' },
      { typeId: 2, id: 'stone' },
      { typeId: SPEAR, id: 'spear_wooden' },
      { typeId: SWORD, id: 'sword_short' },
    ],
    // Two records share the ox cart's slug, as in the shipped catalog.
    vehicles: [
      { typeId: 1, id: 'handcart', jobId: CART_CREW },
      { typeId: 6, id: 'oxcart' },
      { typeId: 2, id: 'oxcart' },
    ],
    heroes: [{ typeId: 3, id: 'bjarni' }],
    species: [{ typeId: 8, id: 'dragon' }],
    weapons: [1, 2, 3].flatMap((tribeType) => [
      { tribeType, goodType: SPEAR, jobType: SPEARMAN },
      { tribeType, goodType: SWORD, jobType: SWORDSMAN },
    ]),
    landscapeGfx: [
      { index: 0, editName: 'tree pine' },
      { index: 1, editName: 'chest wooden' },
    ],
    animals: [
      { tribeType: 10, hitpointsAdult: 100 },
      { tribeType: 35, hitpointsAdult: 0 },
    ],
    jobExperience: [{ typeId: 3, id: 'collector_wood' }],
  },
  vertexPalette: VERTEX_PALETTE,
};

/** The tables of {@link CONVERSION_VIEW}; its terrain tables rank snow over meadow, void last, land
 *  walked at 2. */
export const TABLES: ConversionTables = conversionTables(CONVERSION_VIEW);
export const TERRAIN_TABLES: TerrainTables = TABLES.terrain;

/** A converted map's script as the world build reads it: its document lowered through {@link TABLES}. */
export function loweredScript(map: Pick<ConvertedMap, 'scriptDocument' | 'documents'>): LoweredMapScript {
  const { texts, meta } = map.documents;
  return lowerScript(map.scriptDocument, TABLES.lowering, {
    texts: texts.texts,
    subMaps: meta.subMaps.map((subMap) => subMap.id),
    multiplayer: listedForMultiplayer(meta.listing.types),
  }).script;
}

/**
 * A 2 x 2 map.dat (16 half-cell nodes) with every lane the terrain lift reads: meadow ground with
 * snow on triangle A of cell (1, 0), one overlay in each layer-1 lane, heights, brightness 127 on
 * cell 3 and roughness 2 on node 5, a tree at node 6 (2, 1), a wall of seat 2 at node 9 (1, 2), and
 * a road on nodes 1 (variant 4), 2 (variant 8) and 15 (a stray 12). `objectNames` is the `eald`
 * dictionary the tree and the wall index.
 */
export function liftableMapDat(objectNames: readonly string[] = ['tree pine', 'wall h']): Uint8Array {
  const objects = new Uint16Array(16).fill(NO_OBJECT);
  objects[6] = 0;
  objects[9] = 1;
  const levels = new Uint8Array(16);
  levels[6] = 3;
  levels[9] = 100;
  const owners = new Uint8Array(16).fill(NO_BYTE);
  owners[9] = 2;
  const roughness = new Uint8Array(16);
  roughness[5] = 2;
  const roads = new Uint8Array(16);
  roads[1] = 4;
  roads[2] = 8;
  roads[15] = 12;
  const bytes = (values: readonly number[]) => packMapLayer(Uint8Array.from(values));
  return encodeMapDat([
    { tag: 'lsiz', version: 1, payload: encodeMapSize({ width: 2, height: 2 }) },
    { tag: 'lmlt', version: 1, payload: packMapLayer(new Uint8Array(16)) },
    { tag: 'eapd', version: 1, payload: encodeStringList(['border', 'meadow 01', 'snow 01']) },
    { tag: 'empa', version: 1, payload: packX6elLayer(Uint16Array.from([1, 2, 1, 1])) },
    { tag: 'empb', version: 1, payload: packX6elLayer(Uint16Array.from([1, 1, 1, 1])) },
    { tag: 'eatd', version: 1, payload: encodeStringList(['snow 1']) },
    { tag: 'emt1', version: 1, payload: bytes([NO_BYTE, NO_BYTE, 3, NO_BYTE]) },
    { tag: 'emt2', version: 1, payload: bytes([0, NO_BYTE, NO_BYTE, NO_BYTE]) },
    { tag: 'emt3', version: 1, payload: bytes([NO_BYTE, NO_BYTE, NO_BYTE, NO_BYTE]) },
    { tag: 'emt4', version: 1, payload: bytes([NO_BYTE, NO_BYTE, NO_BYTE, NO_BYTE]) },
    { tag: 'lmhe', version: 1, payload: bytes([0, 10, 20, 250]) },
    { tag: 'embr', version: 1, payload: bytes([0, 0, 0, 127]) },
    { tag: 'lmpr', version: 1, payload: packMapLayer(roughness) },
    { tag: 'eald', version: 1, payload: encodeStringList(objectNames) },
    { tag: 'emla', version: 1, payload: packX6elLayer(objects) },
    { tag: 'lmlv', version: 1, payload: packMapLayer(levels) },
    { tag: 'lmlp', version: 1, payload: packMapLayer(owners) },
    { tag: 'emmi', version: 1, payload: packMapLayer(roads) },
  ]);
}
