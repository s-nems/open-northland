import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { MAX_EDITOR_DOCUMENT_BYTES } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import {
  corpusDirectories,
  digestOf,
  SUMS_FILE,
  storedFileSums,
} from '../../../map-format/test/support/committed-map.js';
import { SchemaCoverage } from '../../../map-format/test/support/coverage.js';
import { namingViolations } from '../../../map-format/test/support/naming.js';
import {
  defaultEditorDocument,
  EDITOR_FORMAT,
  EditorDocument,
  RELEASED_EDITOR_FORMAT,
  RELEASED_EDITOR_FORMATS,
  readEditorDocument,
  writeEditorDocument,
} from '../../src/model/index.js';
import { editorDocument, MAP_ID } from '../fixtures/map.js';
import { playersScript } from '../fixtures/players.js';
import {
  DOCUMENT_SUFFIX,
  EDITOR_DOCUMENT_CORPORA,
  editorDocumentFiles,
} from '../support/editor-document-corpus.js';

const OTHER_MAP = 'kraina_lodu';
const LOBBY = { offers: [] };
/** The lists a skirmish shows in, multiplayer among them. */
const SKIRMISH_LISTS = ['userSinglePlayer', 'userMultiplayer'] as const;
const SCENARIO_LISTS = ['userSinglePlayer'] as const;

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
  defaultEditorDocument(MAP_ID, SKIRMISH_LISTS, skirmish(victory, verdict)).ending.choice;

describe('the editor document', () => {
  it('reads back what it wrote, marks and the ending folder included', () => {
    const document: EditorDocument = {
      ...editorDocument(),
      ending: { choice: 'goods', folder: 'f2' },
      intended: [{ check: 'rules.unusedPlace', subMap: 's1', target: { kind: 'id', id: 'p1' } }],
    };
    expect(readEditorDocument(writeEditorDocument(document), MAP_ID)).toEqual({ kind: 'read', document });
  });

  it('drops a newer version as newer, and a damaged or an oversize one as unreadable', () => {
    const text = writeEditorDocument(editorDocument());
    const newer = JSON.stringify({ editorFormat: EDITOR_FORMAT + 1, seasons: ['winter'] });
    expect(readEditorDocument(newer, MAP_ID)).toEqual({ kind: 'dropped', reason: 'newer' });
    const unreadable = { kind: 'dropped', reason: 'unreadable' };
    for (const damaged of [text.slice(1), '[]', JSON.stringify({ ...editorDocument(), kind: 'campaign' })])
      expect(readEditorDocument(damaged, MAP_ID), damaged).toEqual(unreadable);
    const padded = text.padEnd(MAX_EDITOR_DOCUMENT_BYTES + 1, ' ');
    expect(readEditorDocument(padded, MAP_ID)).toEqual(unreadable);
  });

  it("reads another map's document as the map's own, which a map under a new id keeps", () => {
    const text = writeEditorDocument(editorDocument());
    expect(readEditorDocument(text, OTHER_MAP)).toEqual({
      kind: 'read',
      document: { ...editorDocument(), map: OTHER_MAP },
    });
  });

  it('makes a map not listed for multiplayer a scenario ending on its own rules, a lobby or not', () => {
    expect(defaultEditorDocument(MAP_ID, SCENARIO_LISTS, playersScript({ lobby: LOBBY })).kind).toBe(
      'scenario',
    );
    expect(defaultEditorDocument(MAP_ID, SCENARIO_LISTS, playersScript())).toEqual({
      editorFormat: EDITOR_FORMAT,
      map: MAP_ID,
      kind: 'scenario',
      ending: { choice: 'ownRules' },
      intended: [],
    });
  });

  it('reads a skirmish`s ending off its first victory row, or the last one standing where no rule decides', () => {
    expect(defaultEditorDocument(MAP_ID, SKIRMISH_LISTS, playersScript()).kind).toBe('skirmish');
    expect(endingOf([{ kind: 'goods', goods: [{ good: 'wood', amount: 1 }] }])).toBe('goods');
    expect(endingOf([{ kind: 'inhabitants', count: 50, soldiers: true }])).toBe('soldiers');
    expect(endingOf([{ kind: 'inhabitants', count: 50 }])).toBe('inhabitants');
    expect(endingOf([])).toBe('eliminate');
    expect(endingOf([{ kind: 'wonByRule' }])).toBe('eliminate');
    // A rule that declares a player won or lost takes the game's last-one-standing rule away.
    expect(endingOf([], 'winMatch')).toBe('ownRules');
    expect(endingOf([], 'loseMatch')).toBe('ownRules');
    expect(endingOf([{ kind: 'wonByRule' }, { kind: 'goods', goods: [{ good: 'wood', amount: 1 }] }])).toBe(
      'ownRules',
    );
  });
});

const FIRST_EDITOR_FORMAT = 1;
const range = (first: number, last: number) =>
  Array.from({ length: Math.max(0, last - first + 1) }, (_, at) => first + at);
const WRITE = 'npx tsx --conditions=source packages/editor/test/support/write-editor-document.ts';
const NEXT = EDITOR_FORMAT + 1;
/** What to do when the current version's schema or documents no longer match the code. */
const CHANGED =
  EDITOR_FORMAT <= RELEASED_EDITOR_FORMAT
    ? `editorFormat ${EDITOR_FORMAT} is released (RELEASED_EDITOR_FORMATS), so its schema and documents are ` +
      `frozen. To change the document, raise EDITOR_FORMAT to ${NEXT} and run ${WRITE}, which writes v${NEXT}/ ` +
      `and leaves v${EDITOR_FORMAT}/ as it is: an editor drops a document of another version by design, so ` +
      'no step lifts it and the map format does not change'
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
  const directories = corpusDirectories(EDITOR_DOCUMENT_CORPORA, FIRST_EDITOR_FORMAT);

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
        digestOf(storedFileSums(directory)),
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
      expect(storedFileSums(directory), CHANGED).toBe(readFileSync(new URL(SUMS_FILE, directory), 'utf8'));
    });

    it('is read back as written in its own version, and dropped by any other', () => {
      for (const { map, text } of storedDocuments(directory)) {
        const read = readEditorDocument(text, map);
        if (version !== EDITOR_FORMAT) expect(read, map).toEqual({ kind: 'dropped', reason: 'unreadable' });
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
