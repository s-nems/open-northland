import { describe, expect, it } from 'vitest';
import { BriefingDocument } from '../../src/map-format/briefing.js';
import { writeMapDocument } from '../../src/map-format/canonical.js';
import {
  MAP_DOCUMENT_SUFFIXES,
  type MapDocuments,
  type MapScope,
  SUB_MAP_DOCUMENTS,
  type SubMapDocumentKind,
  subMapDocumentSuffix,
} from '../../src/map-format/files.js';
import { MetaDocument } from '../../src/map-format/meta.js';
import { ScriptDocument } from '../../src/map-format/script.js';
import { StringsDocument } from '../../src/map-format/strings.js';
import { TerrainDocument } from '../../src/map-format/terrain.js';
import { encodeTerrain } from '../../src/map-format/terrain-lanes.js';
import { validateMap } from '../../src/map-format/validate/validate.js';
import { MAP_FORMAT_VERSION } from '../../src/map-format/version.js';
import { COMMITTED_MAP_NAMES, committedMap } from '../support/committed-map.js';

const META_SUFFIX = MAP_DOCUMENT_SUFFIXES.meta;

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
  const { texts, files } = committedMap();
  const result = validateMap(files, COMMITTED_MAP_NAMES);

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
    expect(canonicalTexts(result.map)).toEqual(Object.fromEntries(texts));
  });
});
