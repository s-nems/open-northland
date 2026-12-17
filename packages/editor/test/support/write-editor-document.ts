/**
 * Writes the schema and the documents of the current, unreleased `editorFormat`,
 * `test/fixtures/editor-document/v<N>/`, with the SHA-256 of every file, and prints the digest a release
 * that ships it pins. It never writes the directory of a released version.
 *
 * npx tsx --conditions=source packages/editor/test/support/write-editor-document.ts
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import {
  corpusSums,
  digestOf,
  readCorpus,
  SUMS_FILE,
} from '../../../map-format/test/support/corpus-files.js';
import { EDITOR_FORMAT, RELEASED_EDITOR_FORMAT } from '../../src/model/editor-document.js';
import { EDITOR_DOCUMENT_CORPORA, editorDocumentFiles } from './editor-document-corpus.js';

if (EDITOR_FORMAT <= RELEASED_EDITOR_FORMAT) {
  throw new Error(
    `editorFormat ${EDITOR_FORMAT} is released and frozen: raise EDITOR_FORMAT to change the document`,
  );
}
const directory = new URL(`v${EDITOR_FORMAT}/`, EDITOR_DOCUMENT_CORPORA);
rmSync(directory, { recursive: true, force: true });
mkdirSync(directory, { recursive: true });
for (const [name, text] of editorDocumentFiles()) writeFileSync(new URL(name, directory), text);
const sums = corpusSums(readCorpus(directory));
writeFileSync(new URL(SUMS_FILE, directory), sums);
console.log(
  `Wrote v${EDITOR_FORMAT}/. A release that ships editorFormat ${EDITOR_FORMAT} as it stands adds ` +
    `${EDITOR_FORMAT}: '${digestOf(sums)}' to RELEASED_EDITOR_FORMATS (packages/editor/src/model/editor-document.ts).`,
);
