/**
 * Freezes the current format version for the release that ships it: packs `test/fixtures/current/` into
 * `test/fixtures/released/v<N>.json.gz` and prints the digest `RELEASED_MAP_FORMATS` pins. It never
 * writes the archive of a version already pinned.
 *
 * npx tsx packages/map-format/test/support/freeze.ts
 */
import { writeFileSync } from 'node:fs';
import { MAP_FORMAT_VERSION, RELEASED_MAP_FORMAT } from '../../src/version.js';
import {
  archiveOf,
  corpusSums,
  corpusText,
  currentCorpus,
  digestOf,
  packCorpus,
  SUMS_FILE,
} from './corpus-files.js';

if (MAP_FORMAT_VERSION <= RELEASED_MAP_FORMAT)
  throw new Error(
    `format ${MAP_FORMAT_VERSION} is released already: a release without a format change freezes nothing`,
  );
const corpus = currentCorpus();
const sums = corpusSums(corpus);
if (corpus.size === 0 || sums !== corpusText(corpus, SUMS_FILE))
  throw new Error('current/ does not hold the files its sums name: run write.ts first');
writeFileSync(archiveOf(MAP_FORMAT_VERSION), packCorpus(corpus));
console.log(
  `Packed current/ as released/v${MAP_FORMAT_VERSION}.json.gz. Add ${MAP_FORMAT_VERSION}: '${digestOf(sums)}' ` +
    `to RELEASED_MAP_FORMATS (packages/map-format/src/version.ts).`,
);
