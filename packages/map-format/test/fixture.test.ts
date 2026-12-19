import { MAP_MUSIC_NAMES } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { writeMapDocument } from '../src/canonical.js';
import {
  documentOfSuffix,
  MAP_DOCUMENT_SUFFIXES,
  type MapDocuments,
  type MapScope,
  SUB_MAP_DOCUMENTS,
  type SubMapDocumentKind,
  subMapDocumentSuffix,
} from '../src/files.js';
import type { MapDocumentKind } from '../src/header.js';
import { MetaDocument, MetaShape } from '../src/meta.js';
import { FORMAT_STEPS } from '../src/migrate/steps.js';
import { ScriptDocument, ScriptShape } from '../src/script/document.js';
import { GOAL_PICKS, type LinePick, RESULT_PICKS } from '../src/script/lines.js';
import { encodeTerrain } from '../src/terrain/decoded.js';
import { TerrainDocument, TerrainShape } from '../src/terrain/document.js';
import { BriefingDocument, BriefingShape } from '../src/texts/briefing.js';
import { TextsDocument, TextsShape } from '../src/texts/document.js';
import { validateMap } from '../src/validate/validate.js';
import {
  FIRST_MAP_FORMAT,
  MAP_FORMAT_VERSION,
  RELEASED_MAP_FORMAT,
  RELEASED_MAP_FORMATS,
} from '../src/version.js';
import { CHECK_SAMPLES } from './support/check-samples.js';
import { COMMITTED_MAP_NAMES, corpusMaps } from './support/committed-map.js';
import { formatContractFiles } from './support/contract.js';
import {
  type Corpus,
  corpusSums,
  corpusText,
  currentCorpus,
  digestOf,
  LOWERED_FILE,
  releasedCorpora,
  SCHEMA_DIRECTORY,
  SUMS_FILE,
} from './support/corpus-files.js';
import { SchemaCoverage, UNNAMED_CHECK } from './support/coverage.js';
import { ID_SAMPLES } from './support/id-samples.js';
import { loweredCorpus } from './support/lowered.js';

const WRITE = 'npx tsx packages/map-format/test/support/write.ts';
const FREEZE = 'npx tsx packages/map-format/test/support/freeze.ts';
const RELEASED = MAP_FORMAT_VERSION <= RELEASED_MAP_FORMAT;
const NEXT = MAP_FORMAT_VERSION + 1;
const STEP = `src/migrate/v${MAP_FORMAT_VERSION}.ts`;
/** What to do when the current format's corpus or contract no longer matches the code. */
const CHANGED = RELEASED
  ? `format ${MAP_FORMAT_VERSION} is released (RELEASED_MAP_FORMATS), so its contract and corpus are frozen. ` +
    `To change the format: raise MAP_FORMAT_VERSION to ${NEXT}, add src/migrate/v${NEXT}.ts that ` +
    `lifts every v${MAP_FORMAT_VERSION} corpus map, list it in FORMAT_STEPS, and run ${WRITE}, which rewrites ` +
    'current/ (MAP-FORMAT.md "Changing the format")'
  : `format ${MAP_FORMAT_VERSION} is unreleased: run ${WRITE} and review the diff of current/`;
/** What else may move the contract: zod writes the JSON Schema. */
const ZOD =
  'zod is pinned for this; an upgrade that moves the output is a change of the published schema like any other';

/**
 * Play changes of a released format: the game plays its stored maps differently while they mean the
 * same. Each names the change as its commit does and holds the SHA-256 of what the corpus lowers to
 * since; the last one of a format is the one its corpus must lower to.
 */
const PLAY_CHANGES: Readonly<
  Record<number, readonly { readonly change: string; readonly lowered: string }[]>
> = {
  1: [
    {
      change: 'A showPage line lowers with its seat, every seat where the line names none',
      lowered: 'b4b397d8edc75a095ac60f43c0b2d3c267520f335dfb89859eef49a18e67c947',
    },
    {
      change: 'People a line or a computer task puts in a group wear its look',
      lowered: 'aae1b8eea52e8f32e9c6fad67640f310c0a9efedef3ba0eecb3cdbd1a94cc70e',
    },
    {
      change: 'A sendGroup line to a point lowers with its peaceful, false where the line names none',
      lowered: '9be7af2ffb98e8bbeff706a228f637168db27803d7e0471ebe6fca8edbe0f8fe',
    },
  ],
};

const SCHEMAS: Readonly<Record<MapDocumentKind, unknown>> = {
  terrain: TerrainShape,
  script: ScriptShape,
  meta: MetaShape,
  texts: TextsShape,
  briefing: BriefingShape,
};
const DOCUMENT_SCHEMAS: Readonly<Record<MapDocumentKind, z.ZodType>> = {
  terrain: TerrainDocument,
  script: ScriptDocument,
  meta: MetaDocument,
  texts: TextsDocument,
  briefing: BriefingDocument,
};
/** The values of a name table the format imports, by the part path its enum is first met at: one music
 *  to a map or sub-map, more names than the corpus has maps. A step lifts each name by the same table,
 *  so a corpus map holding one of them stands for all. */
const NAME_TABLES: Readonly<Record<string, readonly string[]>> = {
  [`meta.listing.music = ${MAP_MUSIC_NAMES.join('|')}`]: MAP_MUSIC_NAMES,
};

/** Parts of the schemas no small canonical map can hold, each with the reason. */
const OUT_OF_REACH: Readonly<Record<string, string>> = {
  'terrain.materials.cells.encoding = u16': 'a lane of values past 255 needs a dictionary of 256 names',
  'terrain.tints.cells.encoding = u32': 'a set past index 65,535 needs a map past 65,536 cells',
  'script.folders.rules.conditions[kind=casualtyCount].since = start':
    'a field at its default is left out, as a line written before the field',
  'script.folders.rules.actions[kind=playMusic].play = loop':
    'a field at its default is left out, as a line written before the field',
  'script.folders.rules.actions[kind=showInfoGoodsAmountInArea].countedSeat = own':
    'a field at its default is left out, as a line written before the field',
  'script.folders.rules.actions[kind=addToCounter].operation = add':
    'a field at its default is left out, as a line written before the field',
  'script.folders.rules.conditions[kind=groupHealthAtMost].comparison = atMost':
    'a field at its default is left out, as a line written before the field',
  'script.folders.rules.conditions[kind=peopleCarryEquipment].members = some':
    'a field at its default is left out',
  'script.folders.rules.actions[kind=sendGroup].atEnd = stay':
    'a field at its default is left out, as a line written before the field',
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

const CURRENT = currentCorpus();
const FROZEN = releasedCorpora();
const UNRELEASED: readonly [version: number, corpus: Corpus] = [MAP_FORMAT_VERSION, CURRENT];
/** The corpus of every format, the current one's only until its release packs it. */
const CORPORA = RELEASED ? FROZEN : [...FROZEN, UNRELEASED];
const range = (first: number, last: number) =>
  Array.from({ length: Math.max(0, last - first + 1) }, (_, at) => first + at);
const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

describe('the map format freeze', () => {
  it(`pins every released format by its digest and keeps its corpus packed`, () => {
    expect(
      FROZEN.map(([version]) => version),
      `released/ holds an archive of every format of RELEASED_MAP_FORMATS and of no other: none is ever deleted, and the release that ships a format runs ${FREEZE}`,
    ).toEqual(Object.keys(RELEASED_MAP_FORMATS).map(Number));
    expect(
      Object.keys(RELEASED_MAP_FORMATS).map(Number),
      'RELEASED_MAP_FORMATS names every released format from the first on, each once',
    ).toEqual(range(FIRST_MAP_FORMAT, RELEASED_MAP_FORMAT));
    expect(
      MAP_FORMAT_VERSION >= Math.max(RELEASED_MAP_FORMAT, FIRST_MAP_FORMAT) &&
        MAP_FORMAT_VERSION <= Math.max(RELEASED_MAP_FORMAT, FIRST_MAP_FORMAT - 1) + 1,
      `MAP_FORMAT_VERSION is the last released format or the one after it: an unreleased format changes in place`,
    ).toBe(true);
    for (const format of range(FIRST_MAP_FORMAT, MAP_FORMAT_VERSION - 1)) {
      expect(
        FORMAT_STEPS.some((step) => step.from === format),
        `format ${format} is released and ${MAP_FORMAT_VERSION} is current: add src/migrate/v${format + 1}.ts lifting ${format} to ${format + 1} and list it in FORMAT_STEPS`,
      ).toBe(true);
    }
    for (const [version, corpus] of FROZEN)
      expect(
        digestOf(corpusSums(corpus)),
        `format ${version} is released and its corpus, contract, schemas and ${LOWERED_FILE} are frozen at the ` +
          `digest RELEASED_MAP_FORMATS pins: put released/v${version}.json.gz back as it was; a play change is acknowledged in PLAY_CHANGES`,
      ).toBe(RELEASED_MAP_FORMATS[version]);
    if (RELEASED) {
      const sums = corpusSums(CURRENT);
      const notReleased = `current/ is not the released corpus: ${CHANGED}`;
      expect(digestOf(sums), notReleased).toBe(RELEASED_MAP_FORMATS[MAP_FORMAT_VERSION]);
      expect(corpusText(CURRENT, SUMS_FILE), notReleased).toBe(sums);
    }
    expect(
      Object.keys(PLAY_CHANGES)
        .map(Number)
        .filter((version) => !(version in RELEASED_MAP_FORMATS)),
      'PLAY_CHANGES acknowledges changes of released formats only',
    ).toEqual([]);
  });

  it('states in its contract what the code reads', () => {
    for (const [path, text] of formatContractFiles())
      expect(corpusText(CURRENT, path), `${path} differs from the code: ${CHANGED}. ${ZOD}`).toBe(text);
  });

  it('publishes for every id the pattern the reader holds it to', () => {
    const published = new Map<string, unknown>();
    for (const kind of Object.keys(SCHEMAS)) {
      const schema: unknown = JSON.parse(corpusText(CURRENT, `${SCHEMA_DIRECTORY}/${kind}.json`) ?? '{}');
      const defs = isRecord(schema) && isRecord(schema.$defs) ? schema.$defs : {};
      for (const [name, def] of Object.entries(defs)) published.set(name, def);
    }
    const patterned = [...published].filter(([, def]) => isRecord(def) && typeof def.pattern === 'string');
    expect(
      patterned.map(([name]) => name).filter((name) => !(name in ID_SAMPLES)),
      'every published pattern has samples in id-samples.ts',
    ).toEqual([]);
    const disagree = patterned.flatMap(([name, def]) => {
      const samples = ID_SAMPLES[name];
      if (samples === undefined || !isRecord(def)) return [];
      const pattern = new RegExp(String(def.pattern), 'u');
      return [...samples.accepted, ...samples.refused]
        .filter((sample) => pattern.test(sample) !== samples.schema.safeParse(sample).success)
        .map((sample) => `${name} ${sample}`);
    });
    expect(disagree, `the published pattern and the reader disagree: ${CHANGED}. ${ZOD}`).toEqual([]);
    for (const [name, samples] of Object.entries(ID_SAMPLES)) {
      expect(
        samples.refused.filter((sample) => samples.schema.safeParse(sample).success),
        `${name}: a sample the reader should refuse`,
      ).toEqual([]);
      expect(
        samples.accepted.filter((sample) => !samples.schema.safeParse(sample).success),
        `${name}: a sample the reader should accept`,
      ).toEqual([]);
    }
  });

  describe.each(CORPORA)('the corpus of format %i', (version, corpus) => {
    const frozen = version <= RELEASED_MAP_FORMAT;
    const older = version < MAP_FORMAT_VERSION;

    it('holds the files its sums name', () => {
      expect(
        corpusSums(corpus),
        frozen
          ? `format ${version} is released: its corpus is frozen, put released/v${version}.json.gz back as it was`
          : CHANGED,
      ).toBe(corpusText(corpus, SUMS_FILE));
    });

    it('reads every map, which the game plays or refuses as it did', () => {
      const stored: unknown = JSON.parse(corpusText(corpus, LOWERED_FILE) ?? '{}');
      for (const { mapId, files } of corpusMaps(corpus)) {
        const read = validateMap(files, COMMITTED_MAP_NAMES);
        const reasons = read.ok ? [] : [...new Set(read.refusals.map((refusal) => refusal.reason))];
        expect(
          read.map === null ? reasons : [],
          older
            ? `corpus map ${mapId} of format ${version} no longer reads: ${STEP} must lift every older corpus map into the current format`
            : `corpus map ${mapId} does not read: fix it in test/support/, then ${CHANGED}`,
        ).toEqual([]);
        const was = isRecord(stored) && isRecord(stored[mapId]) ? stored[mapId].verdict : undefined;
        expect(
          read.ok ? 'plays' : reasons,
          older
            ? `what the game accepts of corpus map ${mapId} of format ${version} changed: accepting more or less of a ` +
                `stored map is a format change, so ${STEP} must lift the map into what the current format accepts`
            : `what the game accepts of corpus map ${mapId} changed: ${CHANGED}`,
        ).toEqual(was);
      }
    });

    it('means to the game what it meant', () => {
      const lowered = loweredCorpus(corpus);
      const acknowledged = PLAY_CHANGES[version]?.at(-1)?.lowered;
      if (frozen && acknowledged !== undefined && digestOf(lowered) === acknowledged) return;
      expect(
        lowered,
        frozen
          ? `behavior of existing maps changed: format ${version}'s corpus lowers to other than its ${LOWERED_FILE}. ` +
              `If a stored field now means something else, ${STEP} writes the old meaning out. If the game only ` +
              `plays the same meaning differently, acknowledge it in PLAY_CHANGES of this file: { change: '<the change, ` +
              `as the commit names it>', lowered: '${digestOf(lowered)}' } under ${version}`
          : `behavior of existing maps changed: the corpus lowers to other than its ${LOWERED_FILE}. If the change is ` +
              `intended, run ${WRITE} and name it in the commit`,
      ).toBe(corpusText(corpus, LOWERED_FILE));
    });
  });

  it('stores every map of the current corpus as its writers write it', () => {
    for (const { mapId, texts, files } of corpusMaps(CURRENT)) {
      const { map } = validateMap(files, COMMITTED_MAP_NAMES);
      if (map === null) continue;
      expect(canonicalTexts(map), `${mapId}: ${CHANGED}`).toEqual(Object.fromEntries(texts));
    }
  });

  it('runs every goal and result a kind picks from a line of the current corpus', () => {
    const lowered: unknown = JSON.parse(loweredCorpus(CURRENT));
    const ran = { goals: new Set<unknown>(), results: new Set<unknown>() };
    const visit = (node: unknown): void => {
      if (Array.isArray(node)) node.forEach(visit);
      if (!isRecord(node)) return;
      for (const [key, value] of Object.entries(node)) {
        if ((key === 'goals' || key === 'results') && Array.isArray(value))
          for (const line of value) if (isRecord(line)) ran[key].add(line.opcode);
        visit(value);
      }
    };
    visit(lowered);
    const unran = (picks: Readonly<Record<string, readonly LinePick[]>>, seen: ReadonlySet<unknown>) =>
      Object.entries(picks).flatMap(([kind, list]) =>
        list.filter((pick) => !seen.has(pick.opcode)).map((pick) => `${kind} as ${pick.opcode}`),
      );
    expect(
      [...unran(GOAL_PICKS, ran.goals), ...unran(RESULT_PICKS, ran.results)],
      `write a line that picks each into corpus-lines.json, then ${CHANGED}`,
    ).toEqual([]);
  });

  it('uses every part of every document of the format, so a migration step meets each', () => {
    const maps = corpusMaps(CURRENT);
    const unused = Object.entries(SCHEMAS).flatMap(([kind, schema]) => {
      const coverage = new SchemaCoverage(schema, kind);
      for (const { texts } of maps) {
        for (const [suffix, text] of texts)
          if (documentOfSuffix(suffix)?.document === kind) coverage.use(JSON.parse(text));
      }
      return coverage.unused();
    });
    const tableParts = (path: string, names: readonly string[]) => names.map((name) => `${path} = ${name}`);
    const reachedByTable = new Set(
      Object.entries(NAME_TABLES).flatMap(([path, names]) => {
        const parts = tableParts(path, names);
        return parts.every((part) => unused.includes(part)) ? [] : parts;
      }),
    );
    expect(
      unused.filter((part) => !(part in OUT_OF_REACH) && !reachedByTable.has(part)),
      `no map of the current corpus holds these parts, which every future migration step must lift: write them into a corpus map of test/support/ or corpus-lines.json. ${CHANGED}`,
    ).toEqual([]);
    expect(
      Object.keys(OUT_OF_REACH).filter((part) => !unused.includes(part)),
      'a corpus map now holds these parts: remove them from OUT_OF_REACH',
    ).toEqual([]);
  });

  it('accepts and refuses at the boundary of every check a JSON Schema cannot state', () => {
    const maps = new Map(corpusMaps(CURRENT).map((map) => [map.mapId, map]));
    const wrong = CHECK_SAMPLES.flatMap((sample) => {
      const suffix = MAP_DOCUMENT_SUFFIXES[sample.document];
      const document: unknown = JSON.parse(maps.get(sample.map)?.texts.get(suffix) ?? 'null');
      if (!isRecord(document)) return [`${sample.check}: ${sample.map} holds no ${sample.document} document`];
      const edited = structuredClone(document) as Record<string, unknown>;
      sample.edit(edited);
      const parsed = DOCUMENT_SCHEMAS[sample.document].safeParse(edited);
      const messages = parsed.success ? [] : parsed.error.issues.map((issue) => issue.message);
      const right = sample.refusedWith === null ? parsed.success : messages.includes(sample.refusedWith);
      return right
        ? []
        : [`${sample.check}: ${sample.refusedWith ?? 'accepted'}, read ${messages.join('; ') || 'accepted'}`];
    });
    expect(wrong, 'check-samples.ts holds what the reader must make of each sample').toEqual([]);
    const sampled = (check: string, refused: boolean) =>
      CHECK_SAMPLES.some((sample) => sample.check === check && (sample.refusedWith !== null) === refused);
    const checks = Object.entries(SCHEMAS).flatMap(([kind, schema]) =>
      new SchemaCoverage(schema, kind)
        .checks()
        .flatMap(({ site, messages }) =>
          messages.map((message) => (message === UNNAMED_CHECK ? site : message)),
        ),
    );
    expect(
      [...new Set(checks)].filter((check) => !sampled(check, true) || !sampled(check, false)),
      'every check has a sample at its boundary the reader accepts and one it refuses, in check-samples.ts',
    ).toEqual([]);
  });
});
