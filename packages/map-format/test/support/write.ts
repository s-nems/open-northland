/**
 * Writes the corpus of the current, unreleased format version, `test/fixtures/current/`: the
 * corpus maps through the format's writers with the asset files they keep, the contract of the
 * format, what the maps lower to, and the SHA-256 of every file. A release that ships the format
 * freezes the directory (`freeze.ts`); until the next version this refuses to write.
 *
 * npx tsx packages/map-format/test/support/write.ts
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { MAP_FORMAT_VERSION, RELEASED_MAP_FORMAT } from '../../src/version.js';
import { formatContractFiles } from './contract.js';
import { corpusFiles } from './corpus.js';
import { CURRENT_CORPUS, corpusSums, currentCorpus, LOWERED_FILE, SUMS_FILE } from './corpus-files.js';
import { DRAFT } from './draft.js';
import { EVERY_KIND } from './every-kind.js';
import { FROST_BAY } from './frost-bay.js';
import { loweredCorpus } from './lowered.js';
import { ORIGINALS } from './originals.js';

const CORPUS = [FROST_BAY, EVERY_KIND, ...ORIGINALS, DRAFT];

if (MAP_FORMAT_VERSION <= RELEASED_MAP_FORMAT) {
  throw new Error(
    `format ${MAP_FORMAT_VERSION} is released and its corpus is frozen: raise MAP_FORMAT_VERSION to change the format`,
  );
}
// The corpus maps read their asset files when imported, so the directory is written whole.
rmSync(CURRENT_CORPUS, { recursive: true, force: true });
const files = new Map<string, string | Uint8Array>([
  ...CORPUS.flatMap((map) => [...corpusFiles(map)]),
  ...formatContractFiles(),
]);
for (const [name, content] of files) {
  const file = new URL(name, CURRENT_CORPUS);
  mkdirSync(new URL('.', file), { recursive: true });
  writeFileSync(file, content);
}
writeFileSync(new URL(LOWERED_FILE, CURRENT_CORPUS), loweredCorpus(currentCorpus()));
writeFileSync(new URL(SUMS_FILE, CURRENT_CORPUS), corpusSums(currentCorpus()));
console.log(`Wrote the corpus of format ${MAP_FORMAT_VERSION} to current/.`);
