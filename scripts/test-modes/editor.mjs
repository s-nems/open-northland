#!/usr/bin/env node
// Opens real maps in the editor of a running dev server and works each landed stage on them as an
// author would (docs/TESTING.md "Editor pass"). Local only: it needs generated content.
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { VIEWPORT, verifyDevServer } from '../browser/session.mjs';
import { passMap } from './editor/pass.mjs';

/** A campaign map with a long script and many files, a multiplayer map with places, groups and
 *  tributes, a map with add-ons, and the largest map. */
const DEFAULT_MAPS = [
  'wonder-campaign_03_03',
  'czarnoksieznik_z_szeolu',
  'specjalna_forteca_ragnarok',
  'lowcypustyni2',
];
/** Every map's whole pass ends within this, or the run stops: a wedged page never ends by itself. */
const WATCHDOG_MS = 20 * 60 * 1000;
const EXIT_FAILED = 1;
const EXIT_USAGE = 2;

function usage(message) {
  console.error(`test:editor: ${message}`);
  console.error('usage: npm run test:editor -- --origin=http://127.0.0.1:<port> [--maps=a,b] [--shots=dir]');
  process.exit(EXIT_USAGE);
}

let options;
try {
  options = parseArgs({
    options: {
      origin: { type: 'string' },
      maps: { type: 'string' },
      shots: { type: 'string', default: 'bench-out/editor-pass' },
    },
    strict: true,
  }).values;
} catch (error) {
  usage(error.message);
}
if (options.origin === undefined) usage('--origin names the dev server to drive');
const maps = options.maps === undefined ? DEFAULT_MAPS : options.maps.split(',').filter((id) => id !== '');
if (maps.length === 0) usage('--maps names no map');
// npm runs the script from the repository root; a relative path names the caller's directory.
const shots = resolve(process.env.INIT_CWD ?? process.cwd(), options.shots);
mkdirSync(shots, { recursive: true });

// The server is this checkout's, with its current build, over content that holds every map named.
for (const mapId of maps) await verifyDevServer(new URL(`/?editor=${mapId}`, options.origin));
const watchdog = setTimeout(() => {
  console.error(`test:editor: no end after ${WATCHDOG_MS} ms`);
  process.exit(EXIT_FAILED);
}, WATCHDOG_MS);
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--mute-audio'] });
const results = [];
try {
  for (const mapId of maps) {
    console.log(`test:editor: ${mapId}`);
    const result = await passMap(browser, { origin: options.origin, mapId, shots, viewport: VIEWPORT });
    results.push(result);
    console.log(
      `  boot steps from the link, ms: ${result.phases.map(({ phase, ms }) => `${phase} ${ms}`).join(', ')}`,
    );
    for (const line of [...result.failures, ...result.errors.map((error) => `console: ${error}`)])
      console.log(`  ${line}`);
  }
} finally {
  clearTimeout(watchdog);
  await browser.close();
}

writeFileSync(resolve(shots, 'report.json'), JSON.stringify(results, null, 2));
console.log(
  '| map | open ms | Gracze ms | Reguły ms | Teksty ms | players | rules | files held | failures | console errors |',
);
console.log('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
for (const { mapId, openMs, stageMs, facts, failures, errors } of results) {
  const held = facts === null ? '-' : `${facts.held} / ${facts.assets}`;
  console.log(
    `| ${mapId} | ${openMs ?? '-'} | ${stageMs.players ?? '-'} | ${stageMs.rules ?? '-'} | ${stageMs.texts ?? '-'} | ${facts?.seats ?? '-'} | ${facts?.rules ?? '-'} | ${held} | ${failures.length} | ${errors.length} |`,
  );
}
console.log(`test:editor: screenshots and report.json in ${shots}`);
const failed = results.some((result) => result.failures.length > 0 || result.errors.length > 0);
process.exit(failed ? EXIT_FAILED : 0);
