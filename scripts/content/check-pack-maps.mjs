#!/usr/bin/env node
// Checks the maps the data pack ships in the map format (`maps/format/`, `maps/replacements/`) against
// this checkout's code, as the pipeline does, without converting any original map: seconds instead of a
// pipeline run. A map refused here must be brought up to the changed format and the pack rebuilt.
//
// Reads ir.json of the content directory and the unpacked data pack, each from this checkout or else the
// primary one, and writes nothing. Needs the workspace built (npx tsc --build).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { contentDir, primaryCheckoutRoot, repoRoot } from './dir.mjs';

const UNPACKED = join('.cache', 'data', 'unpacked');

/** The first of `candidates` holding `file`; exits naming them when none does. */
function firstHolding(what, file, candidates) {
  const found = candidates.find((dir) => existsSync(join(dir, file)));
  if (found !== undefined) return found;
  console.error(`check-pack-maps needs ${what}: no ${file} in ${candidates.join(' or ')}`);
  process.exit(1);
}

const primary = primaryCheckoutRoot();
const content = firstHolding('generated content', 'ir.json', [contentDir(), join(primary, 'content')]);
const pack = firstHolding('the unpacked data pack', 'manifest.json', [
  ...(process.env.ON_DATA_ROOT ? [process.env.ON_DATA_ROOT] : []),
  join(repoRoot, UNPACKED),
  join(primary, UNPACKED),
]);

const { formatMapNames, readFormatMaps } = await import(
  '../../tools/asset-pipeline/dist/stages/maps/format-maps.js'
);
const { readMapReplacements } = await import('../../tools/asset-pipeline/dist/stages/maps/replacements.js');
const { groundTable, mapConversionView } = await import('../../packages/map-format/dist/index.js');
const { conversionTables } = await import('../../packages/map-import/dist/index.js');

const ir = JSON.parse(readFileSync(join(content, 'ir.json'), 'utf8'));
const roots = { data: join(pack, 'base') };
const against = {
  names: formatMapNames(ir),
  lowering: conversionTables(mapConversionView(ir)).lowering,
  grounds: groundTable({ patterns: ir.gfxPatterns, triangleTypes: ir.trianglePatternTypes }),
};
try {
  const own = await readFormatMaps(roots, against);
  const replacements = await readMapReplacements(roots, against);
  const files = [...own, ...replacements].map(({ source }) => source);
  console.log(`check-pack-maps: ${files.length} map(s) pass: ${files.join(', ') || 'none in the pack'}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
