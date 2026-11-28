#!/usr/bin/env node
// The editor smoke (docs/TESTING.md "Editor smoke"): in one headless Chromium page of a running dev
// server, the menu's „Edytor map” shows the first screen, a folder of one old-format map opens, and
// each real map named opens with its files, draws, takes the pointer, opens its six stages, shows and
// undoes a stroke and a tree, draws again after a resize and on a new sub-map, asks before „Nowa
// mapa” leaves its unsaved changes, survives a save and a reload, and plays a match with the way back. Any console error
// fails it. Local only: it needs generated content.
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { seedHarnessSettings } from '../browser/harness-settings.mjs';
import { VIEWPORT, verifyDevServer } from '../browser/session.mjs';
import {
  leaveAsks,
  openMap,
  openStages,
  placeTree,
  playAndBack,
  rebuildViews,
  saveAndReload,
  strokeGround,
} from './editor/map.mjs';
import { openOriginalFolder } from './editor/original.mjs';

/** A multiplayer map of 250 x 250 cells with water, land and players. */
const DEFAULT_MAPS = ['walhalla'];
/** The run ends within this many minutes unless `--minutes` says otherwise; a wedged page never ends
 *  by itself. */
const DEFAULT_MINUTES = 10;
const MS_PER_MINUTE = 60 * 1000;
/** One step of the page waits this long for what it expects; a loaded machine takes long. */
const STEP_TIMEOUT_MS = 60_000;
/** The smoke reads the interface in Polish whatever language the machine runs in. */
const LOCALE = 'pl-PL';
const EXIT_FAILED = 1;
const EXIT_USAGE = 2;

function usage(message) {
  console.error(`test:editor: ${message}`);
  console.error(
    'usage: npm run test:editor -- --origin=http://127.0.0.1:<port> [--maps=a,b] [--shots=dir] [--minutes=n]',
  );
  process.exit(EXIT_USAGE);
}

let options;
try {
  options = parseArgs({
    options: {
      origin: { type: 'string' },
      maps: { type: 'string' },
      shots: { type: 'string', default: 'bench-out/editor-smoke' },
      minutes: { type: 'string', default: String(DEFAULT_MINUTES) },
    },
    strict: true,
  }).values;
} catch (error) {
  usage(error.message);
}
if (options.origin === undefined) usage('--origin names the dev server to drive');
const { origin } = options;
const maps = options.maps === undefined ? DEFAULT_MAPS : options.maps.split(',').filter((id) => id !== '');
if (maps.length === 0) usage('--maps names no map');
const minutes = Number(options.minutes);
if (!Number.isFinite(minutes) || minutes <= 0) usage('--minutes takes a positive number');
// npm runs the script from the repository root; a relative path names the caller's directory.
const shots = resolve(process.env.INIT_CWD ?? process.cwd(), options.shots);
mkdirSync(shots, { recursive: true });

// The server is this checkout's, with its current build, over content that holds every map named.
for (const mapId of maps) await verifyDevServer(new URL(`/?editor=${mapId}`, origin));

const startedAt = Date.now();
let current = 'launch';
const errors = [];
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--mute-audio'] });
const context = await browser.newContext({ viewport: VIEWPORT, locale: LOCALE });
await seedHarnessSettings(context);
const page = await context.newPage();
page.setDefaultTimeout(STEP_TIMEOUT_MS);
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(`${current}: ${message.text()}`);
});
page.on('pageerror', (error) => errors.push(`${current}: ${error.message}\n${error.stack ?? ''}`));

const watchdog = setTimeout(() => {
  console.error(`test:editor: no end within ${minutes} min, at ${current}`);
  process.exit(EXIT_FAILED);
}, minutes * MS_PER_MINUTE);

/** Runs one step of the smoke and prints how long it took. */
async function step(name, run) {
  current = name;
  const at = Date.now();
  await run();
  console.log(`  ${name}: ${Date.now() - at} ms`);
}

let failed = false;
try {
  await step('first screen', async () => {
    await page.goto(`${origin}/?${new URLSearchParams({ fullscreen: 'off' })}`);
    await page.getByRole('button', { name: 'Edytor map' }).click();
    await page.locator('.editor-first').waitFor();
  });
  await step('old-format folder', () => openOriginalFolder(page));
  for (const mapId of maps) {
    console.log(`test:editor: ${mapId}`);
    await step('open and draw', () => openMap(page, origin, mapId));
    await step('six stages', () => openStages(page));
    await step('stroke', () => strokeGround(page));
    await step('tree', () => placeTree(page));
    await step('resize and sub-map', () => rebuildViews(page));
    await step('leaving asks', () => leaveAsks(page));
    let saved;
    await step('save and reload', async () => {
      saved = await saveAndReload(page);
    });
    await step('play and back', () => playAndBack(page, saved));
  }
} catch (error) {
  failed = true;
  console.error(`test:editor: failed at ${current}: ${error.message}`);
  await page.screenshot({ path: resolve(shots, 'stopped.png') }).catch(() => undefined);
} finally {
  clearTimeout(watchdog);
  await browser.close();
}
for (const error of errors) console.error(`  console: ${error}`);
const verdict = failed || errors.length > 0 ? 'failed' : 'passed';
console.log(`test:editor: ${verdict} in ${Math.round((Date.now() - startedAt) / 1000)} s`);
process.exit(verdict === 'passed' ? 0 : EXIT_FAILED);
