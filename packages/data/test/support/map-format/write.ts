/**
 * Writes the corpus of the current, unreleased format version, `test/fixtures/map-format/v<N>/`: the
 * corpus maps through the format's writers with the asset files they keep, the contract of the
 * format, what the maps lower to, and the SHA-256 of every file; then prints the digest a release
 * that ships the format pins. It never writes the directory of a released version.
 *
 * npx tsx packages/data/test/support/map-format/write.ts
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { MAP_FORMAT_VERSION, RELEASED_MAP_FORMAT } from '../../../src/map-format/version.js';
import { digestOf, LOWERED_FILE, SUMS_FILE, storedFileSums } from '../committed-map.js';
import { formatContractFiles } from './contract.js';
import { corpusFiles } from './corpus.js';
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
const directory = new URL(`../../fixtures/map-format/v${MAP_FORMAT_VERSION}/`, import.meta.url);
// The corpus maps read their asset files when imported, so the directory is written whole.
rmSync(directory, { recursive: true, force: true });
const files = new Map<string, string | Uint8Array>([
  ...CORPUS.flatMap((map) => [...corpusFiles(map)]),
  ...formatContractFiles(),
]);
for (const [name, content] of files) {
  const file = new URL(name, directory);
  mkdirSync(new URL('.', file), { recursive: true });
  writeFileSync(file, content);
}
writeFileSync(new URL(LOWERED_FILE, directory), loweredCorpus(directory));
const sums = storedFileSums(directory);
writeFileSync(new URL(SUMS_FILE, directory), sums);
console.log(
  `Wrote v${MAP_FORMAT_VERSION}/. A release that ships format ${MAP_FORMAT_VERSION} as it stands adds ` +
    `${MAP_FORMAT_VERSION}: '${digestOf(sums)}' to RELEASED_MAP_FORMATS (packages/data/src/map-format/version.ts).`,
);
