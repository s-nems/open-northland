import { peopleTable } from '@open-northland/data';
import type { MapContentNames, MapPeopleRules } from '../../src/content/names.js';
import {
  assetOfSuffix,
  documentOfSuffix,
  type MapAssetFile,
  type MapFileSuffix,
  type MapFiles,
  type SubMapDocumentKind,
} from '../../src/files.js';
import type { MapDocumentKind } from '../../src/header.js';
import {
  CONTRACT_FILE,
  type Corpus,
  currentCorpus,
  LOWERED_FILE,
  SCHEMA_DIRECTORY,
  SUMS_FILE,
} from './corpus-files.js';
import { peopleRows } from './people-rows.js';

/** The files and the directory of a corpus that hold no map. */
const NO_MAP: ReadonlySet<string> = new Set([SUMS_FILE, CONTRACT_FILE, SCHEMA_DIRECTORY, LOWERED_FILE]);

/** The map of the corpus other tests take as the committed map: every document, a sub-map, many rule
 *  shapes and assets. */
export const COMMITTED_MAP_ID = '3f6b2c1d-8e4a-4b7f-9c2d-5a1e7f3b9d40';

/** The building sets of {@link COMMITTED_MAP_NAMES} that hold no nation's buildings. */
export const COMMITTED_SHARED_SETS: readonly string[] = ['ramparts'];

const TRIBES = ['fjordfolk', 'marshfolk', 'elk', 'hare', 'bogwight'];
const SPECIES = ['elk', 'hare'];
/** Two invented trades, then the jobs the format names a person, a soldier, a hero and an animal's age
 *  by, and one soldier class. */
const JOBS = [
  'porter',
  'warden',
  'adult_animal',
  'baby_animal',
  'civilian',
  'woman',
  'child_female',
  'soldier_unarmed',
  'pikeman',
  'hero_unarmed',
  'baby_female',
];
const GOODS = ['timber', 'flint', 'mead', 'axe', 'mail', 'shoes', 'pike'];
const VEHICLES = ['barrow', 'skiff'];

/** The rows the invented pack's people are read from: both peoples offer every job, a pikeman is a
 *  soldier's class, and a bogwight has no form but its unarmed one. */
export const COMMITTED_PEOPLE_ROWS = peopleRows({
  tribes: TRIBES,
  animals: SPECIES,
  monsters: ['bogwight'],
  jobs: JOBS,
  goods: GOODS,
  vehicles: VEHICLES,
  classes: { pike: 'pikeman' },
});

/** The data pack the committed map names, every name of it invented: of its buildings, a hall of two
 *  looks, one of them staged, a lodge of one unnamed look, and a keep in a set every nation shares. */
export const COMMITTED_MAP_NAMES: MapContentNames & MapPeopleRules = {
  tribes: TRIBES,
  species: SPECIES,
  monsters: peopleTable(COMMITTED_PEOPLE_ROWS).monsters.map((monster) => monster.species),
  jobs: JOBS,
  people: peopleTable(COMMITTED_PEOPLE_ROWS),
  goods: GOODS,
  vehicles: VEHICLES,
  buildings: ['hall', 'lodge', 'keep'],
  experienceTracks: ['hauling'],
  palettes: ['cloak_grey', 'cloak_red'],
  buildingSets: ['fjord', 'ramparts'],
  buildingLooks: [
    { set: 'fjord', houseType: 'hall', variant: 'longhouse', stages: 2 },
    { set: 'fjord', houseType: 'hall', variant: 'roundhouse', stages: 1 },
    { set: 'fjord', houseType: 'lodge', stages: 1 },
    { set: 'ramparts', houseType: 'keep', stages: 1 },
  ],
  landscape: ['birch', 'boulder', 'palisade', 'coffer'],
  chests: ['coffer'],
  patterns: ['heath 01', 'heath 02', 'shallows 01', 'overlay road earth'],
  transitions: ['heath shore 1', 'heath shore 2'],
  materials: ['heath', 'shallows'],
  equipment: {
    goods: [
      { good: 'axe', slot: 'tool' },
      { good: 'mead', slot: 'misc' },
      { good: 'mail', slot: 'armor' },
      { good: 'shoes', slot: 'boots' },
      { good: 'pike', slot: 'weapon' },
    ],
    holders: [
      { job: 'warden', goods: ['axe', 'mead', 'mail', 'shoes'] },
      { job: 'pikeman', goods: ['mail', 'shoes'] },
    ],
  },
  bodies: ['porter', 'warden', 'civilian', 'woman', 'soldier_unarmed', 'pikeman', 'hero_unarmed'],
  aliases: {},
};

/** One stored map: each document's text and each asset's bytes by its suffix, and the same as the
 *  validator reads a whole copy. */
export interface StoredMap {
  readonly mapId: string;
  readonly texts: ReadonlyMap<MapFileSuffix, string>;
  readonly assets: ReadonlyMap<MapFileSuffix, Uint8Array>;
  readonly files: Extract<MapFiles, { readonly copy: 'whole' }>;
}

/** The maps of `corpus`, the current format's by default, by id in name order. Throws for a file that is
 *  neither a file of a map nor one of the corpus's own. */
export function corpusMaps(corpus: Corpus = currentCorpus()): StoredMap[] {
  if (corpus.size === 0) throw new Error('no corpus: write it (MAP-FORMAT.md "Changing the format")');
  const byMap = new Map<string, [name: string, bytes: Uint8Array][]>();
  for (const [path, bytes] of [...corpus].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (NO_MAP.has(path.split('/')[0] ?? path)) continue;
    const mapId = path.slice(0, path.indexOf('.'));
    byMap.set(mapId, [...(byMap.get(mapId) ?? []), [path, bytes]]);
  }
  return [...byMap].map(([mapId, files]) => storedMap(mapId, files));
}

function storedMap(mapId: string, files: readonly (readonly [name: string, bytes: Uint8Array])[]): StoredMap {
  const texts = new Map<MapFileSuffix, string>();
  const stored = new Map<MapFileSuffix, Uint8Array>();
  const documents: { [Kind in MapDocumentKind]?: string } = {};
  const subMaps = new Map<string, { [Kind in SubMapDocumentKind]?: string }>();
  const assets = new Map<string, MapAssetFile>();
  for (const [name, bytes] of files) {
    const suffix = name.slice(mapId.length) as MapFileSuffix;
    const asset = assetOfSuffix(suffix);
    const place = documentOfSuffix(suffix);
    if (asset !== null) {
      assets.set(asset.id, { type: asset.type, bytes });
      stored.set(suffix, bytes);
    } else if (place === null) throw new Error(`${name} is no file of map ${mapId}`);
    else {
      const text = Buffer.from(bytes).toString('utf8');
      texts.set(suffix, text);
      if (place.subMap === null) documents[place.document] = text;
      else subMaps.set(place.subMap, { ...subMaps.get(place.subMap), [place.document]: text });
    }
  }
  return {
    mapId,
    texts,
    assets: stored,
    files: { copy: 'whole', documents, subMaps, assets },
  };
}

/** The committed map of the current format version, as a store keeps it. */
export function committedMap(): StoredMap {
  const map = corpusMaps().find((each) => each.mapId === COMMITTED_MAP_ID);
  if (map === undefined) throw new Error('the corpus holds no committed map');
  return map;
}
