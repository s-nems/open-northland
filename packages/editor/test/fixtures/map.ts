import type { SubMapId } from '@open-northland/data';
import {
  BriefingDocument,
  encodeIndexSet,
  encodeLane,
  MAP_FORMAT_VERSION,
  type MapContentNames,
  type MapDocuments,
  type MapFiles,
  type MapScope,
  MetaDocument,
  ScriptDocument,
  TerrainDocument,
  TextsDocument,
  validateMap,
  writeMapDocument,
} from '@open-northland/map-format';
import type { StoredMap } from '../../src/io/index.js';
import {
  EDITOR_FORMAT,
  type EditableMeta,
  type EditorDocument,
  editableMeta,
} from '../../src/model/index.js';
import { STORED_STAMP } from '../support/save-stamps.js';
import { PEOPLE_TABLE } from './people.js';

/** The one tinted cell of the fixture's terrain, and its colour. */
export const FIXTURE_TINT_CELL = 2;
export const FIXTURE_TINT = 0x675e57;

export const MAP_ID = '6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b';
export const SUB_MAP: SubMapId = 's1';
/** The fixture terrain: 3 x 2 cells, so a node row holds 6 nodes and the lattice 24. */
export const WIDTH = 3;
export const HEIGHT = 2;
export const OBJECT_TYPES = ['tree 01', 'stone 01', 'wall 01'];
const PATTERNS = ['meadow 01', 'water 01'];
const TRANSITIONS = ['meadow 1'];
const MATERIALS = ['meadow green', 'water shallow'];
export const ROAD_KINDS = ['overlay road earth'];

const header = (document: string, subMap?: string) => ({
  document,
  format: MAP_FORMAT_VERSION,
  map: MAP_ID,
  ...(subMap === undefined ? {} : { subMap }),
});
const empty = encodeLane([]);
const noIndexes = encodeIndexSet([]);

/**
 * A terrain holding a value in every lane: a tinted cell, a shade exception on cell 4, a roughness
 * exception on node 5, the road on nodes 7, 8 and 13, objects on nodes 2, 9 and 20 (the wall at 20
 * owned by seat 1), a hand pick on cell 1 and a fish swarm.
 */
export function terrainDocument(subMap?: string): TerrainDocument {
  return TerrainDocument.parse({
    header: header('terrain', subMap),
    width: WIDTH,
    height: HEIGHT,
    materials: { names: MATERIALS, cells: encodeLane([0, 0, 1, 0, 1, 1]) },
    ground: { names: PATTERNS, a: encodeLane([0, 0, 1, 0, 1, 1]), b: encodeLane([0, 1, 1, 0, 1, 1]) },
    transitions: {
      names: TRANSITIONS,
      layers: [
        { a: encodeLane([0, 3, 0, 0, 0, 0]), b: encodeLane([0, 0, 0, 0, 0, 0]) },
        { a: encodeLane([0, 0, 0, 0, 0, 0]), b: encodeLane([0, 0, 0, 1, 0, 0]) },
      ],
    },
    elevation: encodeLane([0, 10, 20, 30, 40, 250]),
    tints: { cells: encodeIndexSet([FIXTURE_TINT_CELL]), values: encodeLane([FIXTURE_TINT]) },
    shade: { cells: encodeIndexSet([4]), values: encodeLane([200]) },
    roughness: { nodes: encodeIndexSet([5]), values: encodeLane([3]) },
    roads: {
      nodes: encodeIndexSet([7, 8, 13]),
      kinds: { names: ROAD_KINDS, nodes: encodeIndexSet([8]), values: encodeLane([0]) },
    },
    objects: {
      names: OBJECT_TYPES,
      nodes: encodeIndexSet([2, 9, 20]),
      types: encodeLane([0, 1, 2]),
      levels: encodeLane([3, 1, 100]),
      owners: { nodes: encodeIndexSet([20]), seats: encodeLane([1]) },
      chests: [],
    },
    fish: [{ hx: 3, hy: 3, count: 4 }],
    picks: { transitions: encodeIndexSet([1]) },
  });
}

/** The same terrain untinted, flat, bare and without exceptions. */
export function plainTerrainDocument(subMap?: string): TerrainDocument {
  const { tints: _, ...terrain } = terrainDocument(subMap);
  return {
    ...terrain,
    elevation: encodeLane([0, 0, 0, 0, 0, 0]),
    shade: { cells: noIndexes, values: empty },
    roughness: { nodes: noIndexes, values: empty },
    roads: { nodes: noIndexes },
    objects: {
      names: [],
      nodes: noIndexes,
      types: empty,
      levels: empty,
      owners: { nodes: noIndexes, seats: empty },
      chests: [],
    },
    fish: [],
    picks: { transitions: noIndexes },
  };
}

function scriptDocument(subMap?: string) {
  return ScriptDocument.parse({
    header: header('script', subMap),
    seats: [
      { seat: 0, control: 'human', tribe: 'viking', color: 'blue' },
      { seat: 1, control: 'computer', tribe: 'viking', color: 'red' },
    ],
    victory: [],
    relations: [],
    relationFlags: [],
    places: [],
    groups: [],
    signals: [],
    tributes: [],
    units: [
      { id: 'u1', kind: 'person', hx: 1, hy: 1, seat: 0, profession: 'carrier' },
      { id: 'u2', kind: 'person', hx: 4, hy: 2, seat: 1, profession: 'carrier' },
    ],
    families: [],
    start: { papers: [], bans: [], weather: [] },
    folders: [{ id: 'f1', rules: [] }],
    computer: [],
    modules: {},
  });
}

function textsDocument(subMap?: string) {
  return TextsDocument.parse({ header: header('texts', subMap), texts: { t1: { pol: 'Witaj' } } });
}

function briefingDocument(subMap?: string) {
  return BriefingDocument.parse({
    header: header('briefing', subMap),
    pages: [{ id: 'pg1', label: 'Strona 1', layout: [{ kind: 'title', text: 't1' }] }],
  });
}

function metaDocument() {
  return MetaDocument.parse({
    header: header('meta'),
    identity: { revision: 4, created: STORED_STAMP, saved: STORED_STAMP },
    title: { pol: 'Dolina' },
    language: 'pol',
    checkedAgainst: { pack: 'c0ffee'.padEnd(64, '0') },
    origin: { kind: 'editor' },
    listing: { types: ['userSinglePlayer'] },
    subMaps: [{ id: SUB_MAP, title: { pol: 'Jaskinia' } }],
    assets: [],
  });
}

/** The editor's document of the fixture: a scenario that ends by the author's own rules, as the
 *  editor reads a map without one. */
export function editorDocument(): EditorDocument {
  return {
    editorFormat: EDITOR_FORMAT,
    map: MAP_ID,
    kind: 'scenario',
    ending: { choice: 'ownRules' },
    intended: [],
  };
}

/** The names of a data pack holding everything the fixture names. */
export const CONTENT_NAMES: MapContentNames = {
  tribes: ['viking'],
  species: [],
  monsters: [],
  jobs: ['carrier'],
  people: PEOPLE_TABLE,
  goods: [],
  vehicles: [],
  buildings: [],
  experienceTracks: [],
  palettes: [],
  buildingSets: [],
  buildingLooks: [],
  landscape: OBJECT_TYPES,
  chests: [],
  patterns: [...PATTERNS, ...ROAD_KINDS],
  transitions: TRANSITIONS,
  materials: MATERIALS,
  equipment: { goods: [], holders: [] },
  bodies: ['carrier'],
  aliases: {},
};

/** The fixture's files in canonical form, as a store keeps them: a main map and the sub-map `s1`,
 *  whose terrain is the plain one. */
export function storedFiles(): MapFiles & { readonly copy: 'whole' } {
  const scope = (terrain: TerrainDocument, subMap?: string) => ({
    terrain: writeMapDocument(TerrainDocument, terrain),
    script: writeMapDocument(ScriptDocument, scriptDocument(subMap)),
    texts: writeMapDocument(TextsDocument, textsDocument(subMap)),
    briefing: writeMapDocument(BriefingDocument, briefingDocument(subMap)),
  });
  return {
    copy: 'whole',
    documents: { ...scope(terrainDocument()), meta: writeMapDocument(MetaDocument, metaDocument()) },
    subMaps: new Map([[SUB_MAP, scope(plainTerrainDocument(SUB_MAP), SUB_MAP)]]),
    assets: null,
  };
}

/** The fixture as the validator opens it, with the store's texts a save compares with. */
export function openedFixture(): {
  readonly map: MapDocuments & { readonly meta: EditableMeta };
  readonly stored: StoredMap;
} {
  const stored = storedFiles();
  const validation = validateMap(stored, CONTENT_NAMES);
  if (!validation.ok) throw new Error(`fixture refused: ${JSON.stringify(validation.refusals)}`);
  const { meta } = validation.map;
  if (!editableMeta(meta)) throw new Error('the fixture is written in a language the editor knows');
  return { map: { ...validation.map, meta }, stored };
}

/** The fixture sub-map's documents under the header of sub-map `id` of map `map`, as a new sub-map
 *  brings them. */
export function subMapDocuments(id: SubMapId, map: string = MAP_ID): MapScope {
  const scope = openedFixture().map.subMaps.get(SUB_MAP);
  if (scope === undefined) throw new Error(`the fixture holds the sub-map ${SUB_MAP}`);
  const { terrain, script, texts, briefing } = scope;
  return {
    terrain: { ...terrain, header: { ...terrain.header, map, subMap: id } },
    script: { ...script, header: { ...script.header, map, subMap: id } },
    texts: { ...texts, header: { ...texts.header, map, subMap: id } },
    briefing: { ...briefing, header: { ...briefing.header, map, subMap: id } },
  };
}
