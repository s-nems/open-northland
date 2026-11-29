import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BriefingDocument } from '../../src/map-format/briefing.js';
import { writeMapDocument } from '../../src/map-format/canonical.js';
import type { MapContentNames } from '../../src/map-format/content-names.js';
import {
  assetOfSuffix,
  MAP_DOCUMENT_SUFFIXES,
  type MapAssetFile,
  type MapDocuments,
  type MapFiles,
  type MapScope,
  SUB_MAP_DOCUMENTS,
  type SubMapDocumentKind,
  subMapDocumentOfSuffix,
  subMapDocumentSuffix,
} from '../../src/map-format/files.js';
import { MAP_DOCUMENTS, type MapDocumentKind } from '../../src/map-format/header.js';
import { MetaDocument } from '../../src/map-format/meta.js';
import { ScriptDocument } from '../../src/map-format/script.js';
import { StringsDocument } from '../../src/map-format/strings.js';
import { TerrainDocument } from '../../src/map-format/terrain.js';
import { encodeTerrain } from '../../src/map-format/terrain-lanes.js';
import { validateMap } from '../../src/map-format/validate/validate.js';
import { MAP_FORMAT_VERSION } from '../../src/map-format/version.js';

/** The committed map of the current format version: one small made map with every document, a
 *  sub-map, every rule shape, raw lines and assets, stored as a store keeps it. */
const FIXTURE = new URL(`../fixtures/map-format/v${MAP_FORMAT_VERSION}/`, import.meta.url);

/** The data pack the fixture names, every name of it invented. */
const NAMES: MapContentNames = {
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
};

const META_SUFFIX = MAP_DOCUMENT_SUFFIXES.meta;
const DOCUMENT_OF_SUFFIX = new Map<string, MapDocumentKind>(
  MAP_DOCUMENTS.map((kind) => [MAP_DOCUMENT_SUFFIXES[kind], kind]),
);

/** The fixture's files as a store holds them: each document's text by its suffix, each asset's bytes. */
function readFixture(): { readonly texts: Readonly<Record<string, string>>; readonly files: MapFiles } {
  const names = readdirSync(FIXTURE);
  const metaFile = names.find((name) => name.endsWith(META_SUFFIX));
  if (metaFile === undefined) throw new Error('the fixture holds no meta document');
  const mapId = metaFile.slice(0, -META_SUFFIX.length);
  const texts: Record<string, string> = {};
  const documents: { [Kind in MapDocumentKind]?: string } = {};
  const subMaps = new Map<string, { [Kind in SubMapDocumentKind]?: string }>();
  const assets = new Map<string, MapAssetFile>();
  for (const name of names) {
    const suffix = name.slice(mapId.length);
    const asset = assetOfSuffix(suffix);
    const main = DOCUMENT_OF_SUFFIX.get(suffix);
    const sub = subMapDocumentOfSuffix(suffix);
    if (!name.startsWith(mapId) || (asset === null && main === undefined && sub === null)) {
      throw new Error(`${name} is no file of map ${mapId}`);
    }
    const file = readFileSync(new URL(name, FIXTURE));
    if (asset !== null) {
      assets.set(asset.id, { type: asset.type, bytes: new Uint8Array(file) });
      continue;
    }
    const text = file.toString('utf8');
    texts[suffix] = text;
    if (main !== undefined) documents[main] = text;
    else if (sub !== null) subMaps.set(sub.subMap, { ...subMaps.get(sub.subMap), [sub.document]: text });
  }
  return { texts, files: { copy: 'whole', documents, subMaps, assets } };
}

const SCOPE_WRITERS: { readonly [Kind in SubMapDocumentKind]: (scope: MapScope) => string } = {
  terrain: (scope) => writeMapDocument(TerrainDocument, encodeTerrain(scope.terrain)),
  script: (scope) => writeMapDocument(ScriptDocument, scope.script),
  strings: (scope) => writeMapDocument(StringsDocument, scope.strings),
  briefing: (scope) => writeMapDocument(BriefingDocument, scope.briefing),
};

/** Every document of `map` as the format's writers write it, by the suffix it is stored under. */
function canonicalTexts(map: MapDocuments): Record<string, string> {
  const texts: Record<string, string> = { [META_SUFFIX]: writeMapDocument(MetaDocument, map.meta) };
  for (const kind of SUB_MAP_DOCUMENTS) {
    texts[MAP_DOCUMENT_SUFFIXES[kind]] = SCOPE_WRITERS[kind](map.main);
    for (const [id, scope] of map.subMaps) texts[subMapDocumentSuffix(id, kind)] = SCOPE_WRITERS[kind](scope);
  }
  return texts;
}

describe(`map format fixture v${MAP_FORMAT_VERSION}`, () => {
  const { texts, files } = readFixture();
  const result = validateMap(files, NAMES);

  it('plays, warning only of its raw lines and its unwritten text', () => {
    expect(result.ok).toBe(true);
    expect(result.warnings.map((warning) => `${warning.warning} ${warning.path.join('.')}`)).toEqual([
      'strings.missingMainLanguage texts.t9',
      'script.rawLine folders.0.rules.0.conditions.5',
      'script.rawLine folders.0.rules.0.actions.24',
    ]);
  });

  it('is stored in canonical form, byte for byte', () => {
    if (result.map === null) throw new Error('the fixture does not parse');
    expect(canonicalTexts(result.map)).toEqual(texts);
  });
});
