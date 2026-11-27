#!/usr/bin/env node
// Walks a new author from the menu through the first screen, loads maps in the old game's format, then
// opens real maps in the editor of a running dev server and works each landed stage on them as an
// author would, and pastes a region of the first map on the second (docs/TESTING.md "Editor pass").
// Local only: it needs generated content.
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { VIEWPORT, verifyDevServer } from '../browser/session.mjs';
import { passFirstScreen } from './editor/first-screen.mjs';
import { passOriginal } from './editor/original.mjs';
import { mapResult, passMap } from './editor/pass.mjs';
import { passBetweenMaps } from './editor/region.mjs';

/** A campaign map with a long script and many files, a multiplayer map with places, groups and
 *  tributes, a map with add-ons, the largest map, the map with the most rules and the largest script
 *  file; about two minutes on an Apple M2 Pro under load. */
const DEFAULT_MAPS = [
  'wonder-campaign_03_03',
  'czarnoksieznik_z_szeolu',
  'specjalna_forteca_ragnarok',
  'lowcypustyni2',
  'walhalla',
  'wielka_kolonizacja_iii_1_0',
];
/** One part of the pass ends within this many minutes unless `--map-minutes` says otherwise; a loaded
 *  machine needs more for the largest maps. */
const DEFAULT_MAP_MINUTES = 6;
const MS_PER_MINUTE = 60 * 1000;
const EXIT_FAILED = 1;
const EXIT_USAGE = 2;

function usage(message) {
  console.error(`test:editor: ${message}`);
  console.error(
    'usage: npm run test:editor -- --origin=http://127.0.0.1:<port> [--maps=a,b] [--shots=dir] [--map-minutes=n]',
  );
  process.exit(EXIT_USAGE);
}

let options;
try {
  options = parseArgs({
    options: {
      origin: { type: 'string' },
      maps: { type: 'string' },
      shots: { type: 'string', default: 'bench-out/editor-pass' },
      'map-minutes': { type: 'string', default: String(DEFAULT_MAP_MINUTES) },
    },
    strict: true,
  }).values;
} catch (error) {
  usage(error.message);
}
if (options.origin === undefined) usage('--origin names the dev server to drive');
const maps = options.maps === undefined ? DEFAULT_MAPS : options.maps.split(',').filter((id) => id !== '');
if (maps.length === 0) usage('--maps names no map');
const mapMinutes = Number(options['map-minutes']);
if (!Number.isFinite(mapMinutes) || mapMinutes <= 0) usage('--map-minutes takes a positive number');
const MAP_WATCHDOG_MS = mapMinutes * MS_PER_MINUTE;
// npm runs the script from the repository root; a relative path names the caller's directory.
const shots = resolve(process.env.INIT_CWD ?? process.cwd(), options.shots);
mkdirSync(shots, { recursive: true });

// The server is this checkout's, with its current build, over content that holds every map named.
for (const mapId of maps) await verifyDevServer(new URL(`/?editor=${mapId}`, options.origin));
const writeReport = (results) =>
  writeFileSync(resolve(shots, 'report.json'), JSON.stringify(results, null, 2));
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--mute-audio'] });
const results = [];
/** Runs one part of the pass into `result`, which ends within the watchdog or stops the run there: a
 *  wedged page never ends by itself. The partial report names the part and the step it stopped at. */
async function watched(name, result, run) {
  console.log(`test:editor: ${name}`);
  results.push(result);
  const watchdog = setTimeout(() => {
    result.failures.push(`no end within ${MAP_WATCHDOG_MS} ms, at ${result.lastStep}`);
    writeReport(results);
    console.error(`test:editor: ${name} made no end within ${MAP_WATCHDOG_MS} ms, at ${result.lastStep}`);
    process.exit(EXIT_FAILED);
  }, MAP_WATCHDOG_MS);
  await run();
  clearTimeout(watchdog);
  if (result.phases.length > 0)
    console.log(
      `  boot steps from the link, ms: ${result.phases.map(({ phase, ms }) => `${phase} ${ms}`).join(', ')}`,
    );
  for (const line of [...result.failures, ...result.errors.map((error) => `console: ${error}`)])
    console.log(`  ${line}`);
}

try {
  // The first screen's journey and the original-format entrance once, then each map.
  const first = mapResult('first screen');
  await watched('first screen', first, () =>
    passFirstScreen(browser, { origin: options.origin, shots, viewport: VIEWPORT }, first),
  );
  const original = mapResult('original format');
  await watched('original format', original, () =>
    passOriginal(browser, { origin: options.origin, shots, viewport: VIEWPORT }, original),
  );
  for (const mapId of maps) {
    const result = mapResult(mapId);
    await watched(mapId, result, () =>
      passMap(browser, { origin: options.origin, mapId, shots, viewport: VIEWPORT }, result),
    );
  }
  // A region copied on the first map pastes on the second, opened after it in the same tab.
  const [from, to] = maps;
  if (from !== undefined && to !== undefined) {
    const between = mapResult(`${from} to ${to}`);
    await watched('between maps', between, () =>
      passBetweenMaps(browser, { origin: options.origin, from, to, shots, viewport: VIEWPORT }, between),
    );
  }
} finally {
  await browser.close();
}

writeReport(results);
console.log(
  '| map | open ms | Obiekty ms | Gracze ms | Reguły ms | Teksty ms | players | rules | files held | failures | console errors |',
);
console.log('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
for (const { mapId, openMs, stageMs, facts, failures, errors } of results) {
  const held = facts === null ? '-' : `${facts.held} / ${facts.assets}`;
  console.log(
    `| ${mapId} | ${openMs ?? '-'} | ${stageMs.objects ?? '-'} | ${stageMs.players ?? '-'} | ${stageMs.rules ?? '-'} | ${stageMs.texts ?? '-'} | ${facts?.seats ?? '-'} | ${facts?.rules ?? '-'} | ${held} | ${failures.length} | ${errors.length} |`,
  );
}
console.log(`test:editor: screenshots and report.json in ${shots}`);
const failed = results.some((result) => result.failures.length > 0 || result.errors.length > 0);
process.exit(failed ? EXIT_FAILED : 0);
