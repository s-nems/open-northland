import { groundTable, materialTable } from '@open-northland/data/map-format';
import {
  encodeMapDat,
  encodeMapSize,
  packMapLayer,
  packX6elLayer,
} from '@open-northland/formats/mapdat/index';
import { buildMapDat, encodeStringList } from '../../../formats/test/fixtures/mapdat.js';
import type { TerrainTables } from '../../src/terrain/lift.js';

/** A decodable 2x1 map.dat whose cells reduce to typeIds 2 and 5. */
export function mapDat(): Uint8Array {
  return buildMapDat(2, 1, [2, 2, 5, 5, 2, 2, 5, 5]);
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

/** The content rows of {@link liftableMapDat}'s patterns: the border, and meadow and snow on land. */
const VIEW = {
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
};

/** The tables of {@link liftableMapDat}'s patterns: snow over meadow, void last, land walked at 2. */
export const TERRAIN_TABLES: TerrainTables = { materials: materialTable(VIEW), grounds: groundTable(VIEW) };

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
