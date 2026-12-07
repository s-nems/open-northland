import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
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
import { FIRST_MAP_FORMAT, MAP_FORMAT_VERSION } from '../../src/version.js';
import { peopleRows } from './people-rows.js';

/** Where the corpus of every format version is kept, `v<N>/` each. */
const CORPORA = new URL('../fixtures/', import.meta.url);
/** The files of a corpus that hold no map: the SHA-256 of the others, the format's contract and
 *  schemas, and what the maps lower to. */
export const SUMS_FILE = 'SHA256SUMS';
export const CONTRACT_FILE = 'contract.json';
export const SCHEMA_DIRECTORY = 'schema';
export const LOWERED_FILE = 'lowered.json';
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

/** The directory `v<N>/` under `root` of each version that has one, oldest first, from `first` on: the
 *  map format's corpora by default. */
export function corpusDirectories(
  root = CORPORA,
  first = FIRST_MAP_FORMAT,
): [version: number, directory: URL][] {
  const found: [number, URL][] = [];
  for (let version = first; existsSync(new URL(`v${version}/`, root)); version++)
    found.push([version, new URL(`v${version}/`, root)]);
  return found;
}

/** The maps of the corpus in `directory`, by id in name order. Throws for a file that is neither a
 *  file of a map nor one of the corpus's own. */
export function corpusMaps(directory: URL = new URL(`v${MAP_FORMAT_VERSION}/`, CORPORA)): StoredMap[] {
  if (!existsSync(directory))
    throw new Error(`no corpus at ${directory.pathname}: write it (MAP-FORMAT.md "Changing the format")`);
  const byMap = new Map<string, string[]>();
  for (const name of readdirSync(directory).sort()) {
    if (NO_MAP.has(name)) continue;
    const mapId = name.slice(0, name.indexOf('.'));
    byMap.set(mapId, [...(byMap.get(mapId) ?? []), name]);
  }
  return [...byMap].map(([mapId, names]) => storedMap(directory, mapId, names));
}

function storedMap(directory: URL, mapId: string, names: readonly string[]): StoredMap {
  const texts = new Map<MapFileSuffix, string>();
  const stored = new Map<MapFileSuffix, Uint8Array>();
  const documents: { [Kind in MapDocumentKind]?: string } = {};
  const subMaps = new Map<string, { [Kind in SubMapDocumentKind]?: string }>();
  const assets = new Map<string, MapAssetFile>();
  for (const name of names) {
    const suffix = name.slice(mapId.length) as MapFileSuffix;
    const asset = assetOfSuffix(suffix);
    const place = documentOfSuffix(suffix);
    const file = readFileSync(new URL(name, directory));
    if (asset !== null) {
      assets.set(asset.id, { type: asset.type, bytes: new Uint8Array(file) });
      stored.set(suffix, new Uint8Array(file));
    } else if (place === null) throw new Error(`${name} is no file of map ${mapId}`);
    else {
      const text = file.toString('utf8');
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

/** The SHA-256 of every file of the corpus in `directory` but the sums, one `<hex>  <path>` line each in
 *  path order, as `shasum -a 256 -c` reads them. */
export function storedFileSums(directory: URL): string {
  const paths = (at: string): string[] =>
    readdirSync(new URL(at, directory))
      .map((name) => `${at}${name}`)
      .flatMap((path) => (statSync(new URL(path, directory)).isDirectory() ? paths(`${path}/`) : [path]));
  return paths('')
    .filter((path) => path !== SUMS_FILE)
    .sort()
    .map((path) => `${digestOf(readFileSync(new URL(path, directory)))}  ${path}\n`)
    .join('');
}

/** The SHA-256 of `content`, as lower-case hex. */
export function digestOf(content: string | Uint8Array): string {
  return createHash('sha256').update(content).digest('hex');
}
