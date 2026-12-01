import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { MAX_EDITOR_DOCUMENT_BYTES } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { corpusDirectories, SUMS_FILE, storedFileSums } from '../../../data/test/support/committed-map.js';
import { SchemaCoverage } from '../../../data/test/support/map-format/coverage.js';
import { namingViolations } from '../../../data/test/support/map-format/naming.js';
import {
  defaultEditorDocument,
  EDITOR_FORMAT,
  EditorDocument,
  RELEASED_EDITOR_FORMAT,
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
  defaultEditorDocument(MAP_ID, skirmish(victory, verdict)).ending.choice;

describe('the editor document', () => {
  it('reads back what it wrote, marks and the ending folder included', () => {
    const document: EditorDocument = {
      ...editorDocument(),
      ending: { choice: 'goods', folder: 'f2' },
      intended: [{ check: 'rules.unusedPlace', subMap: 's1', target: { kind: 'id', id: 'p1' } }],
    };
    expect(readEditorDocument(writeEditorDocument(document), MAP_ID)).toEqual({ kind: 'read', document });
  });

  it('drops a newer version as newer, and a damaged one, another map`s or an oversize one as unreadable', () => {
    const text = writeEditorDocument(editorDocument());
    const newer = JSON.stringify({ editorFormat: EDITOR_FORMAT + 1, seasons: ['winter'] });
    expect(readEditorDocument(newer, MAP_ID)).toEqual({ kind: 'dropped', reason: 'newer' });
    const unreadable = { kind: 'dropped', reason: 'unreadable' };
    for (const damaged of [text.slice(1), '[]', JSON.stringify({ ...editorDocument(), kind: 'campaign' })])
      expect(readEditorDocument(damaged, MAP_ID), damaged).toEqual(unreadable);
    expect(readEditorDocument(text, OTHER_MAP)).toEqual(unreadable);
    const padded = text.padEnd(MAX_EDITOR_DOCUMENT_BYTES + 1, ' ');
    expect(readEditorDocument(padded, MAP_ID)).toEqual(unreadable);
  });

  it('makes a map without a lobby a scenario ending on its own rules', () => {
    expect(defaultEditorDocument(MAP_ID, playersScript())).toEqual({
      editorFormat: EDITOR_FORMAT,
      map: MAP_ID,
      kind: 'scenario',
      ending: { choice: 'ownRules' },
      intended: [],
    });
  });

  it('reads a skirmish`s ending off its first victory row, or the last one standing where no rule decides', () => {
    expect(defaultEditorDocument(MAP_ID, skirmish([])).kind).toBe('skirmish');
    expect(endingOf([{ kind: 'goods', goods: [] }])).toBe('goods');
    expect(endingOf([{ kind: 'inhabitants', count: 50, soldiers: true }])).toBe('soldiers');
    expect(endingOf([{ kind: 'inhabitants', count: 50 }])).toBe('inhabitants');
    expect(endingOf([])).toBe('eliminate');
    expect(endingOf([{ kind: 'wonByRule' }])).toBe('eliminate');
    // A rule that declares a player won or lost takes the game's last-one-standing rule away.
    expect(endingOf([], 'winMatch')).toBe('ownRules');
    expect(endingOf([], 'loseMatch')).toBe('ownRules');
    expect(endingOf([{ kind: 'wonByRule' }, { kind: 'goods', goods: [] }])).toBe('ownRules');
  });
});

const FIRST_EDITOR_FORMAT = 1;
const WRITE = 'npx tsx --conditions=source packages/editor/test/support/write-editor-document.ts';
const NEXT = EDITOR_FORMAT + 1;
/** What to do when the current version's schema or documents no longer match the code. */
const CHANGED =
  EDITOR_FORMAT <= RELEASED_EDITOR_FORMAT
    ? `editorFormat ${EDITOR_FORMAT} is released (RELEASED_EDITOR_FORMAT), so its schema and documents are ` +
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

  it(`keeps the documents of every editorFormat to ${EDITOR_FORMAT}`, () => {
    expect(
      directories.map(([version]) => version),
      `the directories are v${FIRST_EDITOR_FORMAT} to v${EDITOR_FORMAT}: a released one is never deleted, and ${WRITE} writes the current one`,
    ).toEqual(Array.from({ length: EDITOR_FORMAT }, (_, at) => FIRST_EDITOR_FORMAT + at));
    expect(
      RELEASED_EDITOR_FORMAT <= EDITOR_FORMAT && EDITOR_FORMAT <= RELEASED_EDITOR_FORMAT + 1,
      `editorFormat ${RELEASED_EDITOR_FORMAT + 1} is unreleased, so it changes in place: set EDITOR_FORMAT to it`,
    ).toBe(true);
  });

  it('writes what the editor reads, and every part of it', () => {
    const directory = new URL(`v${EDITOR_FORMAT}/`, EDITOR_DOCUMENT_CORPORA);
    for (const [name, text] of editorDocumentFiles()) {
      const path = new URL(name, directory);
      expect(existsSync(path) ? readFileSync(path, 'utf8') : null, `${name}: ${CHANGED}`).toBe(text);
    }
    const coverage = new SchemaCoverage(EditorDocument, 'editor');
    for (const { text } of storedDocuments(directory)) coverage.use(JSON.parse(text));
    expect(coverage.unused(), `no document of the corpus holds these parts: ${CHANGED}`).toEqual([]);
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
