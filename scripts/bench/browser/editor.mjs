import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { cpus, loadavg, platform, release } from 'node:os';
import { resolve } from 'node:path';
import { seedStoredSettings } from '../../browser/harness-settings.mjs';
import {
  benchBrowserInfo,
  DEVICE_SCALE,
  loadGateNote,
  machineLoad,
  openBenchBrowser,
  openBenchPage,
  overloaded,
  VIEWPORT,
  verifyDevServer,
} from '../../browser/session.mjs';
import { repoRoot } from '../../content/dir.mjs';
import {
  intervalQuantiles,
  mirrorTerrain,
  mirrorUnits,
  PAN_KEYS,
  PAN_LEG_MS,
  parseMapSize,
  UNIT_EDIT,
  unitEditSummary,
  WINDOWS,
} from './editor-plan.mjs';

const [mapId, origin, output = 'bench-out/editor', secondsText = '15'] = process.argv.slice(2);
if (!mapId || !origin || process.argv.length > 6)
  throw new Error('usage: npm run bench:editor -- map-id origin [output-dir] [window-seconds]');
const seconds = Number(secondsText);
if (!Number.isFinite(seconds) || seconds < 1) throw new Error('window seconds must be positive');
const size = parseMapSize(process.env.ON_BENCH_EDITOR_SIZE);
const url = new URL(origin);
if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Origin must be an HTTP development server');
/** Unmeasured settling once the view shows: first draws, texture binds, the weather's first fall. */
const WARM_MS = 5000;
/** A 650 x 650 map opens in seconds; a loaded machine can take far longer. */
const OPEN_TIMEOUT_MS = 180000;
const MS_PER_SECOND = 1000;

const metadata = {
  startedAt: new Date().toISOString(),
  mapId,
  size: size ?? 'source',
  viewport: VIEWPORT,
  deviceScale: DEVICE_SCALE,
  seconds,
  os: {
    platform: platform(),
    release: release(),
    cpus: cpus().map((c) => ({ model: c.model, speed: c.speed })),
    loadAtStart: loadavg(),
  },
  limitations: [
    'No idle-machine certification; compare OS load and repeat condition before interpreting timing.',
    'Main-thread ms per frame is Chromium TaskDuration over the window, every task on the page thread.',
    ...[loadGateNote()].filter((note) => note !== null),
  ],
  reports: [],
  errors: [],
};
const progress = (message) => console.log(`bench:editor ${message}`);
const fixed = (value, digits) => (typeof value === 'number' ? value.toFixed(digits) : '-');

async function writeReport() {
  await writeFile(resolve(output, 'report.json'), JSON.stringify(metadata, null, 2));
  const rows = [
    `# bench:editor ${mapId} at ${size === null ? 'its own size' : `${size.width}x${size.height}`}`,
    '',
    `Adapter: ${metadata.hardware?.renderer ?? 'unknown'}. Browser: ${metadata.browser?.version ?? 'not started'}.`,
    `${VIEWPORT.width}x${VIEWPORT.height} at device scale ${DEVICE_SCALE}; ${seconds} s per window; RAF intervals in ms.${metadata.failure ? ` Failed: ${metadata.failure.message}` : ''}`,
    '',
    '| window | layers | valid | frames | RAF p50 | p95 | p99 | max | over target | target p95 | meets | main-thread ms/frame | open ms |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...metadata.reports.map(
      (r) =>
        `| ${r.name}${r.pan ? ' (pans)' : ''} | ${r.layers.join(', ') || '-'} | ${r.valid ? 'yes' : 'no'} | ${r.raf.frames} | ${fixed(r.raf.p50, 2)} | ${fixed(r.raf.p95, 2)} | ${fixed(r.raf.p99, 2)} | ${fixed(r.raf.max, 1)} | ${r.raf.overBudget} | ${r.targetP95Ms} | ${r.raf.p95 < r.targetP95Ms ? 'yes' : 'no'} | ${fixed(r.mainThreadMsPerFrame, 2)} | ${r.openMs} |`,
    ),
    '',
    ...(metadata.unitEdit
      ? [
          '| unit edit | moves | median ms | min | max | target median | meets | valid |',
          '| --- | --- | --- | --- | --- | --- | --- | --- |',
          `| a building moved, edit to the rebuilt world drawn | ${metadata.unitEdit.moves} | ${fixed(metadata.unitEdit.medianMs, 0)} | ${fixed(metadata.unitEdit.minMs, 0)} | ${fixed(metadata.unitEdit.maxMs, 0)} | ${UNIT_EDIT.targetMs} | ${metadata.unitEdit.medianMs < UNIT_EDIT.targetMs ? 'yes' : 'no'} | ${metadata.unitEdit.valid ? 'yes' : 'no'} |`,
          '',
        ]
      : []),
  ];
  await writeFile(resolve(output, 'report.md'), rows.join('\n'));
}

/** The page thread's busy seconds so far, every task counted. */
async function taskSeconds(cdp) {
  const { metrics } = await cdp.send('Performance.getMetrics');
  return metrics.find((metric) => metric.name === 'TaskDuration')?.value ?? 0;
}

/** Hold the arrow keys in turn for `ms`, a leg each. */
async function pan(page, ms) {
  for (let leg = 0; leg * PAN_LEG_MS < ms; leg++) {
    const key = PAN_KEYS[leg % PAN_KEYS.length];
    await page.keyboard.down(key);
    await page.waitForTimeout(Math.min(PAN_LEG_MS, ms - leg * PAN_LEG_MS));
    await page.keyboard.up(key);
  }
}

/** Open the map as window `name` shows it, settle, and measure its frame intervals and page-thread time. */
async function measureWindow(page, cdp, name, spec, zooms) {
  const zoom = typeof spec.zoom === 'number' ? spec.zoom : zooms[spec.zoom];
  const search = new URLSearchParams({
    editor: mapId,
    zoom: String(zoom),
    weather: spec.weather,
    fullscreen: 'off',
  });
  progress(`opening ${name}: ?${search}`);
  const openedAt = Date.now();
  await page.goto(new URL(`/?${search}`, url).href);
  await page.waitForFunction(
    () => document.querySelector('.boot-card') === null && document.querySelector('.editor-status'),
    null,
    { timeout: OPEN_TIMEOUT_MS },
  );
  const openMs = Date.now() - openedAt;
  for (const layer of spec.layers) await page.click(`.editor-viewbar__layer[data-layer="${layer}"]`);
  // A toggle the mouse pressed keeps the focus; the arrows then pan the map.
  await page.evaluate(() => document.activeElement?.blur());
  // The pointer rests over the middle of the view, away from the edges that scroll it.
  await page.mouse.move(VIEWPORT.width / 2, VIEWPORT.height / 2);
  await page.waitForTimeout(WARM_MS);
  progress(`measuring ${name} for ${seconds} s`);
  const loadAtStart = machineLoad();
  const busyAtStart = await taskSeconds(cdp);
  await page.evaluate(() => {
    const probe = { intervals: [], last: null, stop: false, hidden: document.hidden };
    window.__editorRaf = probe;
    const tick = (now) => {
      if (probe.stop) return;
      probe.hidden ||= document.hidden;
      if (probe.last !== null) probe.intervals.push(now - probe.last);
      probe.last = now;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  if (spec.pan) await pan(page, seconds * MS_PER_SECOND);
  else await page.waitForTimeout(seconds * MS_PER_SECOND);
  const probe = await page.evaluate(() => {
    window.__editorRaf.stop = true;
    return {
      intervals: window.__editorRaf.intervals,
      hidden: window.__editorRaf.hidden || document.hidden,
    };
  });
  const busyMs = ((await taskSeconds(cdp)) - busyAtStart) * MS_PER_SECOND;
  const loadAtEnd = machineLoad();
  const raf = intervalQuantiles(probe.intervals, spec.targetP95Ms);
  const invalidSystemLoad = overloaded(loadAtStart, loadAtEnd);
  const report = {
    name,
    search: `?${search}`,
    layers: spec.layers,
    pan: spec.pan,
    valid: !probe.hidden && raf.frames > 0 && !invalidSystemLoad,
    targetP95Ms: spec.targetP95Ms,
    raf,
    mainThreadMsPerFrame: raf.frames > 0 ? busyMs / raf.frames : null,
    openMs,
    loadAtStart,
    loadAtEnd,
    invalidSystemLoad,
  };
  progress(`${name}: valid=${report.valid}, RAF p95=${fixed(raf.p95, 2)} ms, target ${spec.targetP95Ms} ms`);
  await page.screenshot({ path: resolve(output, `${name}.png`) });
  return report;
}

/**
 * Move the map's first building back and forth through the editor's model, each move one undo step, and
 * time it from the edit to the frame that draws the world rebuilt from the edited script.
 */
async function measureUnitEdit(page) {
  const search = new URLSearchParams({ editor: mapId, zoom: '1', weather: 'clear', fullscreen: 'off' });
  progress(`opening the unit edit row: ?${search}`);
  await page.goto(new URL(`/?${search}`, url).href);
  await page.waitForFunction(
    () => document.querySelector('.boot-card') === null && document.querySelector('.editor-status'),
    null,
    { timeout: OPEN_TIMEOUT_MS },
  );
  await page.waitForTimeout(WARM_MS);
  const loadAtStart = machineLoad();
  const times = await page.evaluate(async ({ moves, byNodes }) => {
    const { model, history, idle } = window.__opennorthlandEditor;
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    const index = model.main.script.units.findIndex((unit) => unit.kind === 'building');
    if (index < 0) return null;
    const set = (script) => model.setDocument(null, 'script', script, ['units']);
    const times = [];
    for (let move = 0; move < moves; move++) {
      const before = model.main.script;
      const by = move % 2 === 0 ? byNodes : -byNodes;
      const after = {
        ...before,
        units: before.units.map((unit, at) => (at === index ? { ...unit, hx: unit.hx + by } : unit)),
      };
      const start = performance.now();
      set(after);
      history.record({
        stage: 'players',
        subMap: null,
        name: { key: 'bench.unitEdit', params: {} },
        bytes: 0,
        apply: () => set(after),
        revert: () => set(before),
      });
      await idle();
      await frame();
      times.push(performance.now() - start);
    }
    return times;
  }, UNIT_EDIT);
  if (times === null) throw new Error(`${mapId} has no building to move`);
  const loadAtEnd = machineLoad();
  const report = {
    ...unitEditSummary(times),
    times,
    valid: !overloaded(loadAtStart, loadAtEnd),
    loadAtStart,
    loadAtEnd,
  };
  progress(`unit edit: median ${fixed(report.medianMs, 0)} ms, target ${UNIT_EDIT.targetMs} ms`);
  return report;
}

let browser;
try {
  await mkdir(output, { recursive: true });
  progress('verifying development server and content');
  metadata.preview = await verifyDevServer(new URL(`/?editor=${mapId}`, url));
  browser = await openBenchBrowser();
  metadata.browser = benchBrowserInfo(browser);
  const page = await openBenchPage(browser);
  // Frames follow the display, whatever cap the stored settings hold.
  await page.addInitScript(seedStoredSettings, { fpsLimit: null });
  page.on('pageerror', (e) => metadata.errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') metadata.errors.push(m.text());
  });
  if (size !== null) {
    let mapFormat;
    try {
      mapFormat = await import('../../../packages/data/dist/map-format/index.js');
    } catch (err) {
      throw new Error(`a mirrored map needs the workspace built (npx tsc --build): ${String(err)}`);
    }
    const read = async (suffix) =>
      JSON.parse(await readFile(resolve(repoRoot, `content/maps/${mapId}${suffix}`), 'utf8'));
    const source = mapFormat.decodeTerrain(mapFormat.TerrainDocument.parse(await read('.json')));
    const mirrored = mapFormat.encodeTerrain(
      mirrorTerrain(source, size.width, size.height, mapFormat.MAX_FISH_SWARMS),
    );
    const script = await read('.script.json');
    const served = {
      '.json': JSON.stringify(mirrored),
      '.script.json': JSON.stringify({ ...script, ...mirrorUnits(script, source, size.width, size.height) }),
    };
    for (const [suffix, body] of Object.entries(served)) {
      await page.route(
        (address) => address.pathname.endsWith(`/maps/${mapId}${suffix}`),
        (route) => route.fulfill({ body, contentType: 'application/json' }),
      );
    }
  }
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  await page.goto(url.origin);
  const { zooms, hardware } = await page.evaluate(async () => {
    const { EDITOR_ZOOM_RANGE } = await import('/src/entries/editor/view/camera.ts');
    const { GRID_FROM_ZOOM } = await import('/src/entries/editor/layers/catalogue.ts');
    const gl = document.createElement('canvas').getContext('webgl2');
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    return {
      zooms: { farthest: EDITOR_ZOOM_RANGE.min, hexes: GRID_FROM_ZOOM },
      hardware: {
        userAgent: navigator.userAgent,
        hardwareConcurrency: navigator.hardwareConcurrency,
        renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : null,
      },
    };
  });
  metadata.hardware = hardware;
  for (const [name, spec] of Object.entries(WINDOWS)) {
    metadata.reports.push(await measureWindow(page, cdp, name, spec, zooms));
    await writeReport();
  }
  metadata.unitEdit = await measureUnitEdit(page);
  await writeReport();
  const invalid = metadata.reports.filter((report) => !report.valid).map((report) => report.name);
  if (!metadata.unitEdit.valid) invalid.push('unit edit');
  if (metadata.errors.length > 0 || invalid.length > 0)
    throw new Error(
      `Invalid editor measurement: ${metadata.errors.length} browser errors, invalid windows: ${invalid.join(', ') || 'none'}`,
    );
  metadata.completed = true;
} catch (error) {
  metadata.failure = { message: error.message, stack: error.stack };
  console.error(`bench:editor ${error.message}`);
  process.exitCode = 1;
} finally {
  metadata.finishedAt = new Date().toISOString();
  metadata.os.loadAtEnd = loadavg();
  try {
    await writeReport();
  } finally {
    await browser?.close();
  }
}
