import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readEditorDocument, writeEditorDocument } from '../../../editor/src/model/editor-document.js';
import { BriefingDocument, BriefingShape } from '../../src/map-format/briefing.js';
import { writeMapDocument } from '../../src/map-format/canonical.js';
import {
  documentOfSuffix,
  MAP_DOCUMENT_SUFFIXES,
  type MapDocuments,
  type MapScope,
  SUB_MAP_DOCUMENTS,
  type SubMapDocumentKind,
  subMapDocumentSuffix,
} from '../../src/map-format/files.js';
import type { MapDocumentKind } from '../../src/map-format/header.js';
import { MetaDocument, MetaShape } from '../../src/map-format/meta.js';
import { FORMAT_STEPS } from '../../src/map-format/migrate/steps.js';
import { ScriptDocument, ScriptShape } from '../../src/map-format/script.js';
import { TerrainDocument, TerrainShape } from '../../src/map-format/terrain.js';
import { encodeTerrain } from '../../src/map-format/terrain-lanes.js';
import { TextsDocument, TextsShape } from '../../src/map-format/texts.js';
import { validateMap } from '../../src/map-format/validate/validate.js';
import { FIRST_MAP_FORMAT, MAP_FORMAT_VERSION, RELEASED_MAP_FORMAT } from '../../src/map-format/version.js';
import {
  COMMITTED_MAP_NAMES,
  corpusDirectories,
  corpusMaps,
  LOWERED_FILE,
  SUMS_FILE,
  storedFileSums,
} from '../support/committed-map.js';
import { formatContractFiles } from '../support/map-format/contract.js';
import { SchemaCoverage } from '../support/map-format/coverage.js';
import { loweredCorpus } from '../support/map-format/lowered.js';

const WRITE = 'npx tsx --conditions=source packages/data/test/support/map-format/write.ts';
const RELEASED = MAP_FORMAT_VERSION <= RELEASED_MAP_FORMAT;
const NEXT = MAP_FORMAT_VERSION + 1;
/** What to do when the current format's corpus or contract no longer matches the code. */
const CHANGED = RELEASED
  ? `format ${MAP_FORMAT_VERSION} is released (RELEASED_MAP_FORMAT), so its contract and corpus are frozen. ` +
    `To change the format: raise MAP_FORMAT_VERSION to ${NEXT}, add src/map-format/migrate/v${NEXT}.ts that ` +
    `lifts every v${MAP_FORMAT_VERSION} corpus map, list it in FORMAT_STEPS, and run ${WRITE}, which writes ` +
    `v${NEXT}/ and leaves v${MAP_FORMAT_VERSION}/ as it is (MAP-FORMAT.md "Changing the format")`
  : `format ${MAP_FORMAT_VERSION} is unreleased: run ${WRITE} and review the diff of v${MAP_FORMAT_VERSION}/`;

const SCHEMAS: Readonly<Record<MapDocumentKind, unknown>> = {
  terrain: TerrainShape,
  script: ScriptShape,
  meta: MetaShape,
  texts: TextsShape,
  briefing: BriefingShape,
};
/** Parts of the schemas no small canonical map can hold, each with the reason. */
const OUT_OF_REACH: Readonly<Record<string, string>> = {
  'terrain.materials.cells.encoding = u16': 'a lane of values past 255 needs a dictionary of 256 names',
  'terrain.materials.cells.encoding = u32': 'a lane of values past 65,535 needs a map past 65,536 cells',
  'terrain.shade.cells.encoding = u32': 'a set past index 65,535 needs a map past 65,536 nodes',
};

const SCOPE_WRITERS: { readonly [Kind in SubMapDocumentKind]: (scope: MapScope) => string } = {
  terrain: (scope) => writeMapDocument(TerrainDocument, encodeTerrain(scope.terrain)),
  script: (scope) => writeMapDocument(ScriptDocument, scope.script),
  texts: (scope) => writeMapDocument(TextsDocument, scope.texts),
  briefing: (scope) => writeMapDocument(BriefingDocument, scope.briefing),
};

/** Every document of `map` as the format's writers write it, by the suffix it is stored under. */
function canonicalTexts(map: MapDocuments): Record<string, string> {
  const texts: Record<string, string> = {
    [MAP_DOCUMENT_SUFFIXES.meta]: writeMapDocument(MetaDocument, map.meta),
  };
  for (const kind of SUB_MAP_DOCUMENTS) {
    texts[MAP_DOCUMENT_SUFFIXES[kind]] = SCOPE_WRITERS[kind](map.main);
    for (const [id, scope] of map.subMaps) texts[subMapDocumentSuffix(id, kind)] = SCOPE_WRITERS[kind](scope);
  }
  return texts;
}

const readText = (directory: URL, path: string): string | null =>
  existsSync(new URL(path, directory)) ? readFileSync(new URL(path, directory), 'utf8') : null;

describe('the map format freeze', () => {
  it(`keeps a corpus of every format to ${MAP_FORMAT_VERSION}, lifting each released one by a step`, () => {
    const versions = corpusDirectories().map(([version]) => version);
    const expected = Array.from(
      { length: MAP_FORMAT_VERSION - FIRST_MAP_FORMAT + 1 },
      (_, at) => FIRST_MAP_FORMAT + at,
    );
    expect(
      versions,
      `the corpus directories are v${FIRST_MAP_FORMAT} to v${MAP_FORMAT_VERSION}: a released one is never deleted, and ${WRITE} writes the current one`,
    ).toEqual(expected);
    expect(
      RELEASED_MAP_FORMAT <= MAP_FORMAT_VERSION,
      'no release wrote a format above MAP_FORMAT_VERSION',
    ).toBe(true);
    expect(
      MAP_FORMAT_VERSION <= Math.max(RELEASED_MAP_FORMAT, FIRST_MAP_FORMAT - 1) + 1,
      `format ${RELEASED_MAP_FORMAT + 1} is unreleased, so it changes in place: lower MAP_FORMAT_VERSION to it`,
    ).toBe(true);
    for (let format = FIRST_MAP_FORMAT; format < MAP_FORMAT_VERSION; format++) {
      expect(
        FORMAT_STEPS.some((step) => step.from === format),
        `format ${format} is released and ${MAP_FORMAT_VERSION} is current: add src/map-format/migrate/v${format + 1}.ts lifting ${format} to ${format + 1} and list it in FORMAT_STEPS`,
      ).toBe(true);
    }
  });

  it('states in its contract what the code reads', () => {
    const [, directory] = corpusDirectories().at(-1) ?? [];
    if (directory === undefined) throw new Error('no corpus of the current format');
    for (const [path, text] of formatContractFiles())
      expect(readText(directory, path), `${path} differs from the code: ${CHANGED}`).toBe(text);
  });

  describe.each(corpusDirectories())('the corpus of format %i', (version, directory) => {
    const frozen = version <= RELEASED_MAP_FORMAT;

    it('holds the files its sums name', () => {
      expect(
        storedFileSums(directory),
        frozen
          ? `format ${version} is released: its corpus is frozen and every future migration step must lift it as it is`
          : CHANGED,
      ).toBe(readText(directory, SUMS_FILE));
    });

    it('means to the game what it meant', () => {
      expect(
        loweredCorpus(directory),
        `behavior of existing maps changed: the corpus of format ${version} lowers to other than ${LOWERED_FILE}. ` +
          'A play change rewrites it with `--lowered` and names the change in its commit; a stored field that ' +
          `now means something else is a format change: ${
            version < MAP_FORMAT_VERSION
              ? `src/map-format/migrate/v${MAP_FORMAT_VERSION}.ts writes the old meaning out`
              : CHANGED
          }`,
      ).toBe(readText(directory, LOWERED_FILE));
    });
  });

  it('stores every map of the current corpus as its writers write it, its editor document included', () => {
    for (const { mapId, texts, files } of corpusMaps()) {
      const { map } = validateMap(files, COMMITTED_MAP_NAMES);
      if (map === null) throw new Error(`${mapId} does not read`);
      expect(canonicalTexts(map), `${mapId}: ${CHANGED}`).toEqual(Object.fromEntries(texts));
      if (files.editor === undefined) continue;
      const editor = readEditorDocument(files.editor, mapId);
      expect(editor.kind === 'read' && writeEditorDocument(editor.document), mapId).toBe(files.editor);
    }
  });

  it('uses every part of every document of the format, so a migration step meets each', () => {
    const maps = corpusMaps();
    const unused = Object.entries(SCHEMAS).flatMap(([kind, schema]) => {
      const coverage = new SchemaCoverage(schema, kind);
      for (const { texts } of maps) {
        for (const [suffix, text] of texts)
          if (documentOfSuffix(suffix)?.document === kind) coverage.use(JSON.parse(text));
      }
      return coverage.unused();
    });
    expect(
      unused.filter((part) => !(part in OUT_OF_REACH)),
      `no map of the current corpus holds these parts, which every future migration step must lift: add them to a corpus map in test/support/map-format/. ${CHANGED}`,
    ).toEqual([]);
    expect(
      Object.keys(OUT_OF_REACH).filter((part) => !unused.includes(part)),
      'a corpus map now holds these parts: remove them from OUT_OF_REACH',
    ).toEqual([]);
  });
});
