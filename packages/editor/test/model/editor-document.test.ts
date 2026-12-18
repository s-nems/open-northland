import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { MAX_EDITOR_DOCUMENT_BYTES } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import {
  corpusSums,
  digestOf,
  readCorpus,
  SUMS_FILE,
} from '../../../map-format/test/support/corpus-files.js';
import { SchemaCoverage } from '../../../map-format/test/support/coverage.js';
import { namingViolations } from '../../../map-format/test/support/naming.js';
import {
  defaultEditorDocument,
  EDITOR_FORMAT,
  EditorDocument,
  type EditorFormatStep,
  FIRST_EDITOR_FORMAT,
  RELEASED_EDITOR_FORMAT,
  RELEASED_EDITOR_FORMATS,
  readEditorDocument,
  writeEditorDocument,
} from '../../src/model/index.js';
import { editorDocument } from '../fixtures/map.js';
import { playersScript } from '../fixtures/players.js';
import {
  DOCUMENT_SUFFIX,
  EDITOR_DOCUMENT_CORPORA,
  editorDocumentDirectories,
  editorDocumentFiles,
} from '../support/editor-document-corpus.js';

const LOBBY = { offers: [] };
/** The lists a skirmish shows in, multiplayer among them. */
const SKIRMISH_LISTS = ['userSinglePlayer', 'userMultiplayer'] as const;
const SCENARIO_LISTS = ['userSinglePlayer'] as const;
/** A version before this build's, which the stand-in steps below lift. */
const OLDER = EDITOR_FORMAT - 1;

/** A skirmish script whose victory table is `victory` and whose one rule ends with `verdict`, if any. */
const skirmish = (victory: readonly object[], verdict?: string) =>
  playersScript({
    lobby: LOBBY,
    victory,
    folders: [
      {
        id: 'f1',
        rules: [
          {
            id: 'r1',
            active: true,
            require: 'all',
            conditions: [{ kind: 'timePassed', seconds: 60 }],
            actions: verdict === undefined ? [] : [{ kind: verdict, seat: 0 }],
          },
        ],
      },
    ],
  });
const endingOf = (victory: readonly object[], verdict?: string) =>
  defaultEditorDocument(SKIRMISH_LISTS, skirmish(victory, verdict)).ending.choice;

describe('the editor document', () => {
  it('reads back what it wrote, marks and the ending folder included', () => {
    const document: EditorDocument = {
      ...editorDocument(),
      ending: { choice: 'goods', folder: 'f2' },
      intended: [{ check: 'rules.unusedPlace', subMap: 's1', target: { kind: 'id', id: 'p1' } }],
    };
    expect(readEditorDocument(writeEditorDocument(document))).toEqual({ kind: 'read', document });
  });

  it('drops a newer version as newer, and a damaged or an oversize one as unreadable', () => {
    const text = writeEditorDocument(editorDocument());
    const newer = JSON.stringify({ editorFormat: EDITOR_FORMAT + 1, seasons: ['winter'] });
    expect(readEditorDocument(newer)).toEqual({ kind: 'dropped', reason: 'newer' });
    const unreadable = { kind: 'dropped', reason: 'unreadable' };
    const damaged = [
      text.slice(1),
      '[]',
      JSON.stringify({ ...editorDocument(), kind: 'campaign' }),
      // Below the first version, which no step starts at.
      JSON.stringify({ ...editorDocument(), editorFormat: FIRST_EDITOR_FORMAT - 1 }),
    ];
    for (const each of damaged) expect(readEditorDocument(each), each).toEqual(unreadable);
    const padded = text.padEnd(MAX_EDITOR_DOCUMENT_BYTES + 1, ' ');
    expect(readEditorDocument(padded)).toEqual(unreadable);
  });

  it('lifts an older version step by step, and leaves out one the steps cannot lift as unliftable', () => {
    const mark = { check: 'rules.unusedPlace', target: { kind: 'id', id: 'p1' } } as const;
    // A stand-in older layout: the ending a bare choice, beside the map's id.
    const older = (version: number, ending: string) =>
      JSON.stringify({ editorFormat: version, map: 'm', kind: 'skirmish', ending, intended: [mark] });
    const step: EditorFormatStep = {
      from: OLDER,
      lift: ({ map: _, ending, ...rest }) => ({ ...rest, ending: { choice: ending } }),
    };
    expect(readEditorDocument(older(OLDER, 'goods'), [step])).toEqual({
      kind: 'read',
      document: {
        editorFormat: EDITOR_FORMAT,
        kind: 'skirmish',
        ending: { choice: 'goods' },
        intended: [mark],
      },
    });
    const unliftable = { kind: 'dropped', reason: 'unliftable' };
    const before: EditorFormatStep = { from: OLDER - 1, lift: (raw) => raw };
    const throwing: EditorFormatStep = {
      from: OLDER,
      lift: () => {
        throw new Error('a step meets what it does not expect');
      },
    };
    // No step leads on from the version before, a step throws, a step gives no document of this one.
    expect(readEditorDocument(older(OLDER - 1, 'goods'), [before])).toEqual(unliftable);
    expect(readEditorDocument(older(OLDER, 'goods'), [throwing])).toEqual(unliftable);
    expect(readEditorDocument(older(OLDER, 'campaign'), [step])).toEqual(unliftable);
  });

  it('makes a map not listed for multiplayer a scenario ending on its own rules, a lobby or not', () => {
    expect(defaultEditorDocument(SCENARIO_LISTS, playersScript({ lobby: LOBBY })).kind).toBe('scenario');
    expect(defaultEditorDocument(SCENARIO_LISTS, playersScript())).toEqual({
      editorFormat: EDITOR_FORMAT,
      kind: 'scenario',
      ending: { choice: 'ownRules' },
      intended: [],
    });
  });

  it('reads a skirmish`s ending off its first victory row, or the last one standing where no rule decides', () => {
    expect(defaultEditorDocument(SKIRMISH_LISTS, playersScript()).kind).toBe('skirmish');
    expect(endingOf([{ kind: 'goods', goods: [{ good: 'wood', amount: 1 }] }])).toBe('goods');
    expect(endingOf([{ kind: 'inhabitants', count: 50, soldiers: true }])).toBe('soldiers');
    expect(endingOf([{ kind: 'inhabitants', count: 50 }])).toBe('inhabitants');
    expect(endingOf([])).toBe('eliminate');
    expect(endingOf([{ kind: 'wonByRule' }])).toBe('eliminate');
    // A rule that declares a player won takes the game's last-one-standing rule away; a lost one is out.
    expect(endingOf([], 'winMatch')).toBe('ownRules');
    expect(endingOf([], 'loseMatch')).toBe('eliminate');
    expect(endingOf([{ kind: 'wonByRule' }, { kind: 'goods', goods: [{ good: 'wood', amount: 1 }] }])).toBe(
      'ownRules',
    );
  });
});

const range = (first: number, last: number) =>
  Array.from({ length: Math.max(0, last - first + 1) }, (_, at) => first + at);
const WRITE = 'npx tsx --conditions=source packages/editor/test/support/write-editor-document.ts';
const NEXT = EDITOR_FORMAT + 1;
/** What to do when the current version's schema or documents no longer match the code. */
const CHANGED =
  EDITOR_FORMAT <= RELEASED_EDITOR_FORMAT
    ? `editorFormat ${EDITOR_FORMAT} is released (RELEASED_EDITOR_FORMATS), so its schema and documents are ` +
      `frozen. To change the document, raise EDITOR_FORMAT to ${NEXT}, add the step from ${EDITOR_FORMAT} to ` +
      `EDITOR_FORMAT_STEPS and run ${WRITE}, which writes v${NEXT}/ and leaves v${EDITOR_FORMAT}/ as it is; ` +
      'the map format does not change'
    : `editorFormat ${EDITOR_FORMAT} is unreleased: run ${WRITE} and review the diff of v${EDITOR_FORMAT}/`;

/** The documents of the corpus in `directory`, each with the map its name gives it. */
const storedDocuments = (directory: URL) =>
  readdirSync(directory)
    .filter((name) => name.endsWith(DOCUMENT_SUFFIX))
    .map((name) => ({
      map: name.slice(0, -DOCUMENT_SUFFIX.length),
      text: readFileSync(new URL(name, directory), 'utf8'),
    }));

describe('the editor document format', () => {
  const directories = editorDocumentDirectories();

  it(`pins every released editorFormat by its digest and keeps the documents of each to ${EDITOR_FORMAT}`, () => {
    expect(
      directories.map(([version]) => version),
      `the directories are v${FIRST_EDITOR_FORMAT} to v${EDITOR_FORMAT}: a released one is never deleted, and ${WRITE} writes the current one`,
    ).toEqual(range(FIRST_EDITOR_FORMAT, EDITOR_FORMAT));
    expect(
      Object.keys(RELEASED_EDITOR_FORMATS).map(Number),
      'RELEASED_EDITOR_FORMATS names every released editorFormat from the first on, each once',
    ).toEqual(range(FIRST_EDITOR_FORMAT, RELEASED_EDITOR_FORMAT));
    expect(
      EDITOR_FORMAT >= Math.max(RELEASED_EDITOR_FORMAT, FIRST_EDITOR_FORMAT) &&
        EDITOR_FORMAT <= RELEASED_EDITOR_FORMAT + 1,
      'EDITOR_FORMAT is the last released editorFormat or the one after it: an unreleased one changes in place',
    ).toBe(true);
    for (const [version, directory] of directories) {
      const pinned = RELEASED_EDITOR_FORMATS[version];
      if (pinned === undefined) continue;
      expect(
        digestOf(corpusSums(readCorpus(directory))),
        `editorFormat ${version} is released and its schema and documents are frozen at the digest ` +
          `RELEASED_EDITOR_FORMATS pins: put v${version}/ back as it was`,
      ).toBe(pinned);
    }
  });

  it('states in its schema and documents what the editor reads and writes', () => {
    const directory = new URL(`v${EDITOR_FORMAT}/`, EDITOR_DOCUMENT_CORPORA);
    for (const [name, text] of editorDocumentFiles()) {
      const path = new URL(name, directory);
      expect(existsSync(path) ? readFileSync(path, 'utf8') : null, `${name}: ${CHANGED}`).toBe(text);
    }
  });

  it('uses every part of the document in its corpus, and holds no check a JSON Schema cannot state', () => {
    const coverage = new SchemaCoverage(EditorDocument, 'editor');
    for (const { text } of storedDocuments(new URL(`v${EDITOR_FORMAT}/`, EDITOR_DOCUMENT_CORPORA)))
      coverage.use(JSON.parse(text));
    expect(
      coverage.unused(),
      `no document of the corpus holds these parts: write them into one. ${CHANGED}`,
    ).toEqual([]);
    expect(
      coverage.checks(),
      'a check of its own needs documents at its boundary that the editor reads and drops, as the map format samples its checks',
    ).toEqual([]);
  });

  describe.each(directories)('of editorFormat %i', (version, directory) => {
    it('holds the files its sums name', () => {
      expect(corpusSums(readCorpus(directory)), CHANGED).toBe(
        readFileSync(new URL(SUMS_FILE, directory), 'utf8'),
      );
    });

    it('is read back as written in its own version, and lifted to it from an older one', () => {
      for (const { map, text } of storedDocuments(directory)) {
        const read = readEditorDocument(text);
        if (version !== EDITOR_FORMAT)
          expect(read.kind, `${map}: add the step from ${version} to EDITOR_FORMAT_STEPS`).toBe('read');
        else expect(read.kind === 'read' && writeEditorDocument(read.document), map).toBe(text);
      }
    });
  });

  it('is named by the rules of the map documents', () => {
    const { paths, ...broken } = namingViolations(
      { editor: EditorDocument },
      {
        // Its own version, as the map format names its own `format`.
        unitFree: new Set(['editorFormat']),
        // The warnings the author marked as intended.
        lists: new Set(['editor.intended']),
      },
    );
    expect(paths.has('editor.intended.target.cell'), 'the walk reaches every field').toBe(true);
    expect(broken).toEqual({
      camelCase: [],
      stems: [],
      discriminators: [],
      units: [],
      booleans: [],
      lists: [],
    });
  });
});
