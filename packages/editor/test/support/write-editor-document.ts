/**
 * Writes the schema and the documents of the current `editorFormat`, `test/fixtures/editor-document/v<N>/`,
 * with the SHA-256 of every file. A released version is frozen, so it refuses one.
 *
 * npx tsx --conditions=source packages/editor/test/support/write-editor-document.ts
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { SUMS_FILE, storedFileSums } from '../../../data/test/support/committed-map.js';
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
writeFileSync(new URL(SUMS_FILE, directory), storedFileSums(directory));
