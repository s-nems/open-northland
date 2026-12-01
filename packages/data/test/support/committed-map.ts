import { readdirSync, readFileSync } from 'node:fs';
import type { MapContentNames } from '../../src/map-format/content-names.js';
import {
  assetOfSuffix,
  documentOfSuffix,
  MAP_DOCUMENT_SUFFIXES,
  type MapAssetFile,
  type MapFileSuffix,
  type MapFiles,
  type SubMapDocumentKind,
} from '../../src/map-format/files.js';
import type { MapDocumentKind } from '../../src/map-format/header.js';
import { MAP_FORMAT_VERSION } from '../../src/map-format/version.js';

/** The committed map of the current format version: one small made map with every document, a
 *  sub-map, every rule shape and assets, stored as a store keeps it. */
const FIXTURE = new URL(`../fixtures/map-format/v${MAP_FORMAT_VERSION}/`, import.meta.url);

/** The data pack the committed map names, every name of it invented. */
export const COMMITTED_MAP_NAMES: MapContentNames = {
  tribes: ['fjordfolk', 'marshfolk', 'elk', 'hare'],
  species: ['elk', 'hare'],
  jobs: ['porter', 'warden', 'grown'],
  goods: ['timber', 'flint', 'mead', 'axe'],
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
    ],
    holders: [{ job: 'warden', goods: ['axe', 'mead'] }],
  },
  bodies: ['porter', 'warden'],
  aliases: {},
};

const META_SUFFIX = MAP_DOCUMENT_SUFFIXES.meta;

/** The committed map's files as a store holds them: each document's text and each asset's bytes by
 *  its suffix, and the same as the validator reads a whole copy. */
export function committedMap(): {
  readonly mapId: string;
  readonly texts: ReadonlyMap<MapFileSuffix, string>;
  readonly assets: ReadonlyMap<MapFileSuffix, Uint8Array>;
  readonly files: Extract<MapFiles, { readonly copy: 'whole' }>;
} {
  const names = readdirSync(FIXTURE);
  const metaFile = names.find((name) => name.endsWith(META_SUFFIX));
  if (metaFile === undefined) throw new Error('the fixture holds no meta document');
  const mapId = metaFile.slice(0, -META_SUFFIX.length);
  const texts = new Map<MapFileSuffix, string>();
  const stored = new Map<MapFileSuffix, Uint8Array>();
  const documents: { [Kind in MapDocumentKind]?: string } = {};
  const subMaps = new Map<string, { [Kind in SubMapDocumentKind]?: string }>();
  const assets = new Map<string, MapAssetFile>();
  for (const name of names) {
    const suffix = name.slice(mapId.length) as MapFileSuffix;
    const asset = assetOfSuffix(suffix);
    const place = documentOfSuffix(suffix);
    if (!name.startsWith(mapId) || (asset === null && place === null)) {
      throw new Error(`${name} is no file of map ${mapId}`);
    }
    const file = readFileSync(new URL(name, FIXTURE));
    if (asset !== null) {
      assets.set(asset.id, { type: asset.type, bytes: new Uint8Array(file) });
      stored.set(suffix, new Uint8Array(file));
      continue;
    }
    const text = file.toString('utf8');
    texts.set(suffix, text);
    if (place === null) continue;
    if (place.subMap === null) documents[place.document] = text;
    else subMaps.set(place.subMap, { ...subMaps.get(place.subMap), [place.document]: text });
  }
  return { mapId, texts, assets: stored, files: { copy: 'whole', documents, subMaps, assets } };
}
