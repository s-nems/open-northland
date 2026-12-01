import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import type { MapContentNames } from '../../src/map-format/content-names.js';
import {
  assetOfSuffix,
  documentOfSuffix,
  EDITOR_DOCUMENT_SUFFIX,
  type MapAssetFile,
  type MapFileSuffix,
  type MapFiles,
  type SubMapDocumentKind,
} from '../../src/map-format/files.js';
import type { MapDocumentKind } from '../../src/map-format/header.js';
import { FIRST_MAP_FORMAT, MAP_FORMAT_VERSION } from '../../src/map-format/version.js';

/** Where the corpus of every format version is kept, `v<N>/` each. */
const CORPORA = new URL('../fixtures/map-format/', import.meta.url);
/** The files of a corpus that hold no map: the SHA-256 of the others, the format's contract, and what
 *  the maps lower to, which a play change may move and the sums therefore leave out. */
export const SUMS_FILE = 'SHA256SUMS';
export const CONTRACT_FILE = 'contract.json';
export const SCHEMA_DIRECTORY = 'schema';
export const LOWERED_FILE = 'lowered.json';
const NO_MAP: ReadonlySet<string> = new Set([SUMS_FILE, CONTRACT_FILE, SCHEMA_DIRECTORY, LOWERED_FILE]);

/** The map of the corpus other tests take as the committed map: every document, a sub-map, many rule
 *  shapes, assets and the editor's document. */
export const COMMITTED_MAP_ID = '3f6b2c1d-8e4a-4b7f-9c2d-5a1e7f3b9d40';

/** The data pack the committed map names, every name of it invented. */
export const COMMITTED_MAP_NAMES: MapContentNames = {
  tribes: ['fjordfolk', 'marshfolk', 'elk', 'hare'],
  species: ['elk', 'hare'],
  jobs: ['porter', 'warden', 'grown'],
  goods: ['timber', 'flint', 'mead', 'axe', 'mail', 'shoes'],
  vehicles: ['barrow', 'skiff'],
  buildings: ['hall', 'lodge', 'keep'],
  experienceTracks: ['hauling'],
  palettes: ['cloak_grey', 'cloak_red'],
  houses: [
    { name: 'Hall', levels: [0, 1] },
    { name: 'Lodge', levels: [0] },
  ],
  landscape: ['birch', 'boulder', 'palisade'],
  patterns: ['heath 01', 'heath 02', 'shallows 01'],
  transitions: ['heath shore 1', 'heath shore 2'],
  materials: ['heath', 'shallows'],
  equipment: {
    goods: [
      { good: 'axe', slot: 'tool' },
      { good: 'mead', slot: 'misc' },
      { good: 'mail', slot: 'armor' },
      { good: 'shoes', slot: 'boots' },
    ],
    holders: [{ job: 'warden', goods: ['axe', 'mead', 'mail', 'shoes'] }],
  },
  bodies: ['porter', 'warden'],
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

/** The corpus directory of each format version that has one, oldest first, from the first format on. */
export function corpusDirectories(): [version: number, directory: URL][] {
  const found: [number, URL][] = [];
  for (let version = FIRST_MAP_FORMAT; existsSync(new URL(`v${version}/`, CORPORA)); version++)
    found.push([version, new URL(`v${version}/`, CORPORA)]);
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
  let editor: string | undefined;
  for (const name of names) {
    const suffix = name.slice(mapId.length) as MapFileSuffix;
    const asset = assetOfSuffix(suffix);
    const place = documentOfSuffix(suffix);
    const file = readFileSync(new URL(name, directory));
    if (asset !== null) {
      assets.set(asset.id, { type: asset.type, bytes: new Uint8Array(file) });
      stored.set(suffix, new Uint8Array(file));
    } else if (suffix === EDITOR_DOCUMENT_SUFFIX) editor = file.toString('utf8');
    else if (place === null) throw new Error(`${name} is no file of map ${mapId}`);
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
    files: { copy: 'whole', documents, subMaps, assets, ...(editor === undefined ? {} : { editor }) },
  };
}

/** The committed map of the current format version, as a store keeps it. */
export function committedMap(): StoredMap {
  const map = corpusMaps().find((each) => each.mapId === COMMITTED_MAP_ID);
  if (map === undefined) throw new Error('the corpus holds no committed map');
  return map;
}

/** The SHA-256 of every file of the corpus in `directory` but the sums and what it lowers to, one
 *  `<hex>  <path>` line each in path order, as `shasum -a 256 -c` reads them. */
export function storedFileSums(directory: URL): string {
  const paths = (at: string): string[] =>
    readdirSync(new URL(at, directory))
      .map((name) => `${at}${name}`)
      .flatMap((path) => (statSync(new URL(path, directory)).isDirectory() ? paths(`${path}/`) : [path]));
  return paths('')
    .filter((path) => path !== SUMS_FILE && path !== LOWERED_FILE)
    .sort()
    .map(
      (path) =>
        `${createHash('sha256')
          .update(readFileSync(new URL(path, directory)))
          .digest('hex')}  ${path}\n`,
    )
    .join('');
}
