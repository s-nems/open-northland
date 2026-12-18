import { existsSync } from 'node:fs';
import { documentSchema } from '../../../map-format/test/support/contract.js';
import { formatJson } from '../../../map-format/test/support/json.js';
import {
  EDITOR_FORMAT,
  EditorDocument,
  FIRST_EDITOR_FORMAT,
  writeEditorDocument,
} from '../../src/model/editor-document.js';

/** Where the schema and the documents of every `editorFormat` are kept, `v<N>/` each. */
export const EDITOR_DOCUMENT_CORPORA = new URL('../fixtures/editor-document/', import.meta.url);
/** The directory of each `editorFormat` that has one, oldest first. */
export function editorDocumentDirectories(): [version: number, directory: URL][] {
  const found: [number, URL][] = [];
  const directoryOf = (version: number) => new URL(`v${version}/`, EDITOR_DOCUMENT_CORPORA);
  for (let version = FIRST_EDITOR_FORMAT; existsSync(directoryOf(version)); version++)
    found.push([version, directoryOf(version)]);
  return found;
}
export const SCHEMA_FILE = 'schema.json';
/** What follows the map id in the name of each document of a corpus. */
export const DOCUMENT_SUFFIX = '.editor.json';

/** A terrain cell an intended mark names. */
const MARKED_CELL = 5;

/**
 * The editor documents of the current `editorFormat` by the map each is named for, after what it shows:
 * every ending an author chooses, with and without the folder its rules went into, and marks of every
 * kind, on the main map and on a sub-map.
 */
const DOCUMENTS: ReadonlyMap<string, EditorDocument> = new Map<string, EditorDocument>([
  [
    'skirmish_goods',
    {
      editorFormat: EDITOR_FORMAT,
      kind: 'skirmish',
      ending: { choice: 'goods', folder: 'f2' },
      intended: [
        { check: 'rules.noWayToWin', target: { kind: 'map' } },
        { check: 'players.computerWithoutUnit', target: { kind: 'seat', seat: 2 } },
        { check: 'objects.unitOffLand', target: { kind: 'cell', cell: MARKED_CELL } },
        { check: 'rules.unusedPlace', target: { kind: 'id', id: 'p2' } },
        { check: 'texts.unusedFile', target: { kind: 'asset', asset: '852289ab919cd6d4' } },
        { check: 'rules.unusedPlace', subMap: 's1', target: { kind: 'id', id: 'p1' } },
      ],
    },
  ],
  ...(['eliminate', 'inhabitants', 'soldiers', 'timeLimit'] as const).map(
    (choice): [string, EditorDocument] => [
      `skirmish_${choice.toLowerCase()}`,
      {
        editorFormat: EDITOR_FORMAT,
        kind: 'skirmish',
        ending: choice === 'eliminate' ? { choice } : { choice, folder: 'f1' },
        intended: [],
      },
    ],
  ),
  [
    'scenario_own_rules',
    { editorFormat: EDITOR_FORMAT, kind: 'scenario', ending: { choice: 'ownRules' }, intended: [] },
  ],
  [
    'scenario_main_building',
    {
      editorFormat: EDITOR_FORMAT,
      kind: 'scenario',
      ending: { choice: 'mainBuilding', folder: 'f1', seats: [0, 1] },
      intended: [],
    },
  ],
]);

/** The files of the current `editorFormat`'s directory by their name: the document's JSON Schema, as
 *  the map format's contract writes its own, and each document as the editor writes it. */
export function editorDocumentFiles(): Map<string, string> {
  return new Map([
    [SCHEMA_FILE, formatJson(documentSchema(EditorDocument))],
    ...[...DOCUMENTS].map(
      ([map, document]) => [`${map}${DOCUMENT_SUFFIX}`, writeEditorDocument(document)] as const,
    ),
  ]);
}
