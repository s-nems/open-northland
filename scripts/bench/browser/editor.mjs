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
  verifyBenchServer,
  waitForCalm,
} from '../../browser/session.mjs';
import { repoRoot } from '../../content/dir.mjs';
import { startGcTrace } from './editor-gc.mjs';
import {
  measureCheck,
  measureFill,
  measureOpen,
  measureSave,
  measureStages,
  measureTyping,
  measureUndo,
  momentRows,
  settleRows,
} from './editor-moments.mjs';
import { measureMoves, moveRows } from './editor-moves.mjs';
import {
  appModule,
  armBrush,
  blur,
  openEditor,
  recordLongTasks,
  scriptSeconds,
  stepBrush,
  taskSeconds,
} from './editor-page.mjs';
import {
  diagonalPath,
  intervalQuantiles,
  mirrorTerrain,
  mirrorUnits,
  PAN_KEYS,
  PAN_LEG_MS,
  PLACING,
  parseCpuThrottle,
  parseLoadWait,
  parseMapSize,
  parseMoveGroups,
  parseParts,
  parseProfileParts,
  parseWindows,
  placingSummary,
  STROKE,
  settleBreakdown,
  settleSummary,
  settleWindow,
  strokePath,
  strokeSummary,
  summaryOf,
  UNIT_EDIT,
  UNIT_ROWS,
  unitEditSummary,
  unitOffset,
} from './editor-plan.mjs';
import { startProfiles, workerProfileName } from './editor-profile.mjs';

const [mapId, origin, output = 'bench-out/editor', secondsText = '15'] = process.argv.slice(2);
if (!mapId || !origin || process.argv.length > 6)
  throw new Error('usage: npm run bench:editor -- map-id origin [output-dir] [window-seconds]');
const seconds = Number(secondsText);
if (!Number.isFinite(seconds) || seconds < 1) throw new Error('window seconds must be positive');
const size = parseMapSize(process.env.ON_BENCH_EDITOR_SIZE);
const parts = parseParts(process.env.ON_BENCH_EDITOR_PARTS);
const profiled = parseProfileParts(process.env.ON_BENCH_EDITOR_PROFILE).filter((part) =>
  parts.includes(part),
);
const windows = parseWindows(process.env.ON_BENCH_EDITOR_WINDOWS);
const moveGroups = parseMoveGroups(process.env.ON_BENCH_EDITOR_MOVES);
const loadWaitMs = parseLoadWait(process.env.ON_BENCH_EDITOR_LOAD_WAIT);
const cpuThrottle = parseCpuThrottle(process.env.ON_BENCH_EDITOR_CPU_THROTTLE);
const url = new URL(origin);
if (!['http:', 'https:'].includes(url.protocol))
  throw new Error('Origin must be an HTTP dev server or build preview');
/** Unmeasured settling once the view shows: first draws, texture binds, the weather's first fall. */
const WARM_MS = 5000;
const MS_PER_SECOND = 1000;
const BYTES_PER_KB = 1024;
/** A diagonal stroke keeps this far from the view's edges, clear of the bars over them and of the
 *  band that scrolls the view. */
const VIEW_MARGIN_PX = 140;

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
  parts,
  profiled,
  cpuThrottle,
  comparable: profiled.length === 0,
  limitations: [
    'No idle-machine certification; compare OS load and repeat condition before interpreting timing.',
    'Main-thread ms per frame is Chromium TaskDuration over the window, every task on the page thread.',
    'Long tasks are the Long Tasks API entries of the page thread, 50 ms and over; none reads as 0.',
    ...(profiled.length === 0
      ? []
      : [`CPU profiles of ${profiled.join(', ')} slow the page thread: this run is not comparable.`]),
    ...[loadGateNote()].filter((note) => note !== null),
    ...(cpuThrottle === 1
      ? []
      : [
          `The page thread runs ${cpuThrottle} times slower (Emulation.setCPUThrottlingRate); Chromium throttles no worker, so the world builds and checks run at full speed.`,
        ]),
  ],
  reports: [],
  errors: [],
  loadWait: { maxMs: loadWaitMs, waits: [] },
};
const progress = (message) => console.log(`bench:editor ${message}`);
const fixed = (value, digits) => (typeof value === 'number' ? value.toFixed(digits) : '-');

/** With `ON_BENCH_EDITOR_LOAD_WAIT`, waits until the machine passes the load gate before `what` is
 *  measured, at most that long; the report keeps every wait. */
async function calm(what) {
  if (loadWaitMs === 0) return;
  const wait = await waitForCalm(loadWaitMs);
  metadata.loadWait.waits.push({ before: what, ...wait });
  if (wait.waitedMs > 0)
    progress(
      `waited ${fixed(wait.waitedMs / MS_PER_SECOND, 0)} s for the load before ${what}: ${wait.calm ? 'calm' : 'still loaded'} at ${fixed(wait.loadPerCpu, 2)} a CPU`,
    );
}

/** `report.md`'s line on the waits for a calm machine; none when the run did not wait. */
function loadWaitLine() {
  const { maxMs, waits } = metadata.loadWait;
  if (maxMs === 0) return [];
  const waitedS = waits.reduce((sum, wait) => sum + wait.waitedMs, 0) / MS_PER_SECOND;
  const loaded = waits.filter((wait) => !wait.calm).length;
  return [
    `Load wait: up to ${fixed(maxMs / MS_PER_SECOND, 0)} s before each part, window, stroke and moves group; ${fixed(waitedS, 0)} s waited in all, ${loaded} of ${waits.length} still over the gate.`,
  ];
}
/** How `report.md` names the kind of server measured. */
const SERVERS = {
  dev: 'Vite dev server: every open loads the unbundled modules',
  build: 'production build in vite preview',
};

async function writeReport() {
  metadata.summary = summaryOf(metadata);
  await writeFile(resolve(output, 'report.json'), JSON.stringify(metadata, null, 2));
  const rows = [
    `# bench:editor ${mapId} at ${size === null ? 'its own size' : `${size.width}x${size.height}`}`,
    '',
    `Server: ${SERVERS[metadata.server] ?? 'unverified'}. Adapter: ${metadata.hardware?.renderer ?? 'unknown'}. Browser: ${metadata.browser?.version ?? 'not started'}.`,
    `${VIEWPORT.width}x${VIEWPORT.height} at device scale ${DEVICE_SCALE}; ${seconds} s per window; RAF intervals in ms.${cpuThrottle === 1 ? '' : ` Page thread CPU throttled ${cpuThrottle}x, workers not.`}${metadata.failure ? ` Failed: ${metadata.failure.message}` : ''}`,
    ...(metadata.comparable ? [] : [`Profiled (${profiled.join(', ')}): not comparable.`]),
    ...loadWaitLine(),
    '',
    ...(metadata.reports.length > 0
      ? [
          '| window | layers | valid | frames | RAF p50 | p95 | p99 | max | over target | target p95 | meets | main-thread ms/frame | script ms/frame | alloc KB/frame | GCs | GC ms/s | open ms |',
          '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
          ...metadata.reports.map(
            (r) =>
              `| ${r.name}${r.pan ? ' (pans)' : ''} | ${r.layers.join(', ') || '-'} | ${r.valid ? 'yes' : 'no'} | ${r.raf.frames} | ${fixed(r.raf.p50, 2)} | ${fixed(r.raf.p95, 2)} | ${fixed(r.raf.p99, 2)} | ${fixed(r.raf.max, 1)} | ${r.raf.overBudget} | ${r.targetP95Ms} | ${r.raf.p95 < r.targetP95Ms ? 'yes' : 'no'} | ${fixed(r.mainThreadMsPerFrame, 2)} | ${fixed(r.scriptMsPerFrame, 2)} | ${fixed(r.allocatedKbPerFrame, 1)} | ${r.gc?.collections ?? '-'} | ${fixed(r.gcMsPerSecond, 2)} | ${r.openMs} |`,
          ),
          '',
        ]
      : []),
    ...(metadata.strokes
      ? [
          `Strokes at zoom ${STROKE.zoom}: ${STROKE.stamps} stamps dragged over ${STROKE.dragMs} ms. "stamp" is the page thread from the pointer event to the region redraw; "with frame" runs on to the next task, the frame's render included; the first stamp of a stroke is left out of the quantiles.`,
          '',
          '| stroke | valid | stamps | per s | first ms | stamp p50 | p95 | max | target | meets | with frame p50 | max | RAF p95 | target | end task ms | end to idle ms | long tasks at end (max ms) |',
          '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
          ...metadata.strokes.map(
            (r) =>
              `| ${r.name} | ${r.valid ? 'yes' : 'no'} | ${r.stamp.stamps} | ${fixed(r.stamp.stampsPerSecond, 1)} | ${fixed(r.stamp.firstMs, 2)} | ${fixed(r.stamp.medianMs, 2)} | ${fixed(r.stamp.p95Ms, 2)} | ${fixed(r.stamp.maxMs, 2)} | ${STROKE.targetStampMs} | ${r.stamp.medianMs !== null && r.stamp.medianMs < STROKE.targetStampMs ? 'yes' : 'no'} | ${fixed(r.withFrame.medianMs, 2)} | ${fixed(r.withFrame.maxMs, 2)} | ${fixed(r.raf.p95, 2)} | ${STROKE.targetP95Ms} | ${fixed(r.endTaskMs, 2)} | ${fixed(r.endToIdleMs, 0)} | ${r.longTasks.count} (${fixed(r.longTasks.maxMs, 0)}) |`,
          ),
          '',
        ]
      : []),
    ...(metadata.unitEdit
      ? [
          '| unit edit, edit to the rebuilt world drawn | moves | median ms | min | max | target median | meets | valid |',
          '| --- | --- | --- | --- | --- | --- | --- | --- |',
          ...[
            [UNIT_ROWS.back, metadata.unitEdit],
            [UNIT_ROWS.newNodes, metadata.unitEditNewNodes],
          ]
            .filter(([, row]) => row !== undefined)
            .map(
              ([name, row]) =>
                `| ${name} | ${row.moves} | ${fixed(row.medianMs, 0)} | ${fixed(row.minMs, 0)} | ${fixed(row.maxMs, 0)} | ${UNIT_EDIT.targetMs} | ${row.medianMs < UNIT_EDIT.targetMs ? 'yes' : 'no'} | ${row.valid ? 'yes' : 'no'} |`,
            ),
          '',
        ]
      : []),
    ...(metadata.placing
      ? [
          `| placing | objects on the map | clicks | median ms | max | target median | meets | valid |`,
          '| --- | --- | --- | --- | --- | --- | --- | --- |',
          `| a click of „Postaw”, press to the next task | ${metadata.placing.objects} | ${metadata.placing.clicks} | ${fixed(metadata.placing.medianMs, 2)} | ${fixed(metadata.placing.maxMs, 2)} | ${PLACING.targetMs} | ${metadata.placing.medianMs < PLACING.targetMs ? 'yes' : 'no'} | ${metadata.placing.valid ? 'yes' : 'no'} |`,
          '',
        ]
      : []),
    ...momentRows(metadata),
    ...moveRows(metadata),
    ...settleRows(metadata),
  ];
  await writeFile(resolve(output, 'report.md'), rows.join('\n'));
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
  await openEditor(page, url, search);
  const openMs = Date.now() - openedAt;
  for (const layer of spec.layers) await page.click(`.editor-viewbar__layer[data-layer="${layer}"]`);
  // A toggle the mouse pressed keeps the focus; the arrows then pan the map.
  await blur(page);
  // The pointer rests over the middle of the view, away from the edges that scroll it.
  await page.mouse.move(VIEWPORT.width / 2, VIEWPORT.height / 2);
  await page.waitForTimeout(WARM_MS);
  await calm(`window ${name}`);
  progress(`measuring ${name} for ${seconds} s`);
  const loadAtStart = machineLoad();
  const gcTrace = await startGcTrace(cdp);
  const busyAtStart = await taskSeconds(cdp);
  const scriptAtStart = await scriptSeconds(cdp);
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
  const scriptMs = ((await scriptSeconds(cdp)) - scriptAtStart) * MS_PER_SECOND;
  const gc = await gcTrace.stop();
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
    scriptMsPerFrame: raf.frames > 0 ? scriptMs / raf.frames : null,
    gc,
    allocatedKbPerFrame: raf.frames > 0 ? gc.allocatedBytes / BYTES_PER_KB / raf.frames : null,
    gcMsPerSecond: gc.gcMs / seconds,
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
 * Move the map's first building through the editor's model, each move one undo step, and time it from
 * the edit to the frame that draws the world rebuilt from the edited script: first the `back` row, then
 * on the same page the `newNodes` row ({@link unitOffset}).
 */
async function measureUnitEdit(page) {
  const search = new URLSearchParams({ editor: mapId, zoom: '1', weather: 'clear', fullscreen: 'off' });
  progress(`opening the unit edit rows: ?${search}`);
  await openEditor(page, url, search);
  await page.waitForTimeout(WARM_MS);
  const rows = {};
  for (const kind of Object.keys(UNIT_ROWS)) {
    const offsets = Array.from({ length: UNIT_EDIT.moves }, (_, move) => unitOffset(kind, move));
    rows[kind] = await measureUnitMoves(page, offsets);
    progress(
      `unit edit, ${UNIT_ROWS[kind]}: median ${fixed(rows[kind].medianMs, 0)} ms, target ${UNIT_EDIT.targetMs} ms`,
    );
  }
  return rows;
}

/** One unit edit row: the building moved to each of `offsets`, nodes east of where the map stood it. */
async function measureUnitMoves(page, offsets) {
  const loadAtStart = machineLoad();
  const timed = await page.evaluate(async (offsets) => {
    const { model, history, idle, settleTimings } = window.__opennorthlandEditor;
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    const index = model.main.script.units.findIndex((unit) => unit.kind === 'building');
    if (index < 0) return null;
    window.__benchUnitOrigin ??= model.main.script.units[index].hx;
    const set = (script) => model.setDocument(null, 'script', script, ['units']);
    const times = [];
    const spans = [];
    for (const offset of offsets) {
      const before = model.main.script;
      const hx = window.__benchUnitOrigin + offset;
      const after = {
        ...before,
        units: before.units.map((unit, at) => (at === index ? { ...unit, hx } : unit)),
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
      spans.push({ from: start, to: performance.now() });
    }
    return { times, spans, records: settleTimings() };
  }, offsets);
  if (timed === null) throw new Error(`${mapId} has no building to move`);
  const { times } = timed;
  const settles = timed.spans.map(({ from, to }) => ({
    settle: settleBreakdown(settleWindow(timed.records, from, to)),
  }));
  const loadAtEnd = machineLoad();
  return {
    ...unitEditSummary(times),
    times,
    settle: settleSummary(settles.slice(1)),
    valid: !overloaded(loadAtStart, loadAtEnd),
    loadAtStart,
    loadAtEnd,
  };
}

/** The numbers one drag of a stroke row left in the page. */
function readStrokeProbe(page) {
  return page.evaluate(() => {
    const probe = window.__editorStroke;
    probe.stop();
    return {
      stampMs: probe.stampMs,
      withFrameMs: probe.withFrameMs,
      intervals: probe.intervals,
      endTaskMs: probe.endTaskMs,
      longTasks: probe.longTasks,
      hidden: probe.hidden || document.hidden,
    };
  });
}

/**
 * Drag each stroke row's brush over the middle of the map with the mouse, as an author does, and time
 * every stamp on the page thread: from the pointer event to the end of the region redraw the bridge
 * runs in that task, and on to the next task, which the frame's render comes before. A stroke is
 * undone before the next unless its row keeps it.
 */
async function measureStrokes(page) {
  const search = new URLSearchParams({
    editor: mapId,
    zoom: String(STROKE.zoom),
    weather: 'clear',
    fullscreen: 'off',
  });
  progress(`opening the stroke rows: ?${search}`);
  await openEditor(page, url, search);
  await page.waitForTimeout(WARM_MS);
  const { view, corners } = await page.evaluate((margin) => {
    const box = document.querySelector('.editor-view').getBoundingClientRect();
    return {
      view: { x: box.left + box.width / 2, y: box.top + box.height / 3 },
      corners: {
        from: { x: box.left + margin, y: box.top + margin },
        to: { x: box.right - margin, y: box.bottom - margin },
      },
    };
  }, VIEW_MARGIN_PX);
  const reports = [];
  for (const row of STROKE.rows) {
    let spacing = 1;
    if (row.roadWidth === undefined) spacing = await armBrush(page, { key: row.key, size: row.size ?? 1 });
    else {
      // A road's width counts nodes from one.
      await page.keyboard.press(row.key);
      await blur(page);
      await stepBrush(page, row.roadWidth - 1);
    }
    for (const layer of row.layers ?? []) await page.click(`.editor-viewbar__layer[data-layer="${layer}"]`);
    await blur(page);
    if (row.swatch !== undefined) {
      await page.locator('.editor-tints__grid .editor-swatch').nth(row.swatch).click();
      await blur(page);
    }
    const start = row.diagonal ? corners.from : view;
    const path = row.diagonal
      ? diagonalPath(corners.from, corners.to, STROKE.stamps - 1)
      : strokePath(view, spacing, STROKE.zoom, STROKE.stamps - 1, STROKE.spanPx);
    await page.mouse.move(start.x, start.y);
    await calm(`stroke ${row.name}`);
    await page.waitForTimeout(MS_PER_SECOND);
    const loadAtStart = machineLoad();
    await page.evaluate(() => {
      const { model } = window.__opennorthlandEditor;
      const canvas = document.querySelector('canvas');
      const probe = {
        stampMs: [],
        withFrameMs: [],
        intervals: [],
        endTaskMs: null,
        longTasks: [],
        hidden: document.hidden,
        stop: () => {},
      };
      window.__editorStroke = probe;
      let stamped = false;
      let startedAt = 0;
      let ending = false;
      const stopModel = model.listen((change) => {
        if (change.kind !== 'names') stamped = true;
      });
      const channel = new MessageChannel();
      channel.port1.onmessage = () => {
        if (stamped) probe.withFrameMs.push(performance.now() - startedAt);
        stamped = false;
      };
      const lifetime = new AbortController();
      const { signal } = lifetime;
      const begin = () => {
        startedAt = performance.now();
      };
      // After the brush's own listener, and so after the microtask in which the bridge redraws.
      const end = () =>
        queueMicrotask(() => {
          const ms = performance.now() - startedAt;
          if (ending) probe.endTaskMs = ms;
          else if (stamped) probe.stampMs.push(ms);
          channel.port2.postMessage(0);
        });
      for (const type of ['pointerdown', 'pointermove', 'pointerup']) {
        canvas.addEventListener(
          type,
          () => {
            ending = type === 'pointerup';
            begin();
          },
          { capture: true, signal },
        );
        canvas.addEventListener(type, end, { signal });
      }
      const observer = new PerformanceObserver((list) => {
        if (ending) for (const entry of list.getEntries()) probe.longTasks.push(entry.duration);
      });
      observer.observe({ type: 'longtask' });
      let last = null;
      let running = true;
      const tick = (now) => {
        if (!running) return;
        probe.hidden ||= document.hidden;
        if (last !== null && !ending) probe.intervals.push(now - last);
        last = now;
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      probe.stop = () => {
        running = false;
        lifetime.abort();
        stopModel();
        observer.disconnect();
      };
    });
    progress(`dragging ${row.name}`);
    await page.evaluate(() => {
      window.__benchStrokeStep = window.__opennorthlandEditor.history.nextUndo;
    });
    const dragStartedAt = Date.now();
    await page.mouse.down();
    for (const point of path) {
      await page.waitForTimeout(STROKE.dragMs / STROKE.stamps);
      await page.mouse.move(point.x, point.y);
    }
    const dragMs = Date.now() - dragStartedAt;
    await page.mouse.up();
    const ended = await page.evaluate(async () => {
      const editor = window.__opennorthlandEditor;
      const start = performance.now();
      await editor.idle();
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const end = performance.now();
      return { ms: end - start, from: start, to: end, records: editor.settleTimings() };
    });
    const endToIdleMs = ended.ms;
    const probe = await readStrokeProbe(page);
    // A drag that left no undo step drew nothing, whatever its timings say.
    const stepped = await page.evaluate(
      () => window.__opennorthlandEditor.history.nextUndo !== window.__benchStrokeStep,
    );
    const loadAtEnd = machineLoad();
    const stamp = strokeSummary(probe.stampMs, dragMs);
    const report = {
      name: row.name,
      size: row.size ?? row.roadWidth ?? null,
      spacing,
      stamp,
      withFrame: strokeSummary(probe.withFrameMs, dragMs),
      raf: intervalQuantiles(probe.intervals, STROKE.targetP95Ms),
      endTaskMs: probe.endTaskMs,
      endToIdleMs,
      settle: settleBreakdown(settleWindow(ended.records, ended.from, ended.to)),
      longTasks: { count: probe.longTasks.length, maxMs: Math.max(0, ...probe.longTasks) },
      stepped,
      valid:
        !probe.hidden &&
        stepped &&
        (row.area === true ? probe.endTaskMs !== null : stamp.stamps > 1) &&
        !overloaded(loadAtStart, loadAtEnd),
      loadAtStart,
      loadAtEnd,
    };
    if (!stepped) progress(`${row.name}: the drag made no undo step`);
    progress(
      `${row.name}: ${stamp.stamps} stamps, median ${fixed(stamp.medianMs, 2)} ms, worst ${fixed(stamp.maxMs, 2)} ms, target ${STROKE.targetStampMs} ms`,
    );
    reports.push(report);
    for (const layer of row.layers ?? []) await page.click(`.editor-viewbar__layer[data-layer="${layer}"]`);
    await blur(page);
    if (row.keeps) continue;
    await page.keyboard.press('Control+z');
    await page.evaluate(() => window.__opennorthlandEditor.idle());
  }
  await page.screenshot({ path: resolve(output, 'strokes.png') });
  return reports;
}

/**
 * Open the Objects stage with „Postaw” and click free nodes over the view, each click one placed object,
 * timing each from the press, which places, to the next task: the stage's checks, the edit and its undo
 * step, and the bridge's redraw of the node box. The world rebuilt off the main thread is not counted.
 */
async function measurePlacing(page) {
  const search = new URLSearchParams({ editor: mapId, zoom: '1', weather: 'clear', fullscreen: 'off' });
  progress(`opening the placing row: ?${search}`);
  await openEditor(page, url, search);
  await page.click('.editor-stages .on-tab:nth-child(2)');
  // The stage opens on its pointer, which selects; P takes up „Postaw” placing one object a click.
  await blur(page);
  await page.keyboard.press('p');
  await page.waitForTimeout(WARM_MS);
  const loadAtStart = machineLoad();
  await page.evaluate(() => {
    const probe = { pressed: 0, times: [] };
    window.__editorPlacing = probe;
    const canvas = document.querySelector('canvas');
    canvas?.addEventListener('pointerdown', () => (probe.pressed = performance.now()), { capture: true });
    window.__opennorthlandEditor.model.listen((change) => {
      if (change.kind !== 'nodes' || change.lane !== 'objectType' || probe.pressed === 0) return;
      const pressed = probe.pressed;
      probe.pressed = 0;
      setTimeout(() => probe.times.push(performance.now() - pressed), 0);
    });
  });
  const { NO_OBJECT } = await import('../../../packages/editor/dist/model/index.js');
  const objects = await page.evaluate((empty) => {
    let count = 0;
    for (const type of window.__opennorthlandEditor.model.main.terrain.lanes.objectType)
      if (type !== empty) count++;
    return count;
  }, NO_OBJECT);
  // Points over the view's middle, a row apart, until enough of them placed an object; where too few
  // do, the view moves on and settles before the next pass.
  const view = await page.locator('.editor-view').boundingBox();
  if (view === null) throw new Error('the map view is not on the page');
  const across = Math.floor(view.width / 2 / PLACING.spacingPx);
  const placed = () => page.evaluate(() => window.__editorPlacing.times.length);
  for (let pass = 0; pass <= PLACING.moves && (await placed()) < PLACING.clicks; pass++) {
    if (pass > 0) {
      await blur(page);
      await page.mouse.move(view.x + view.width / 2, view.y + view.height / 2);
      await page.keyboard.down(PLACING.moveKey);
      await page.waitForTimeout(PLACING.moveMs);
      await page.keyboard.up(PLACING.moveKey);
      await page.waitForTimeout(WARM_MS);
    }
    for (let at = 0; at < PLACING.tries && (await placed()) < PLACING.clicks; at++) {
      const x = view.x + view.width / 4 + (at % across) * PLACING.spacingPx;
      const y = view.y + view.height / 4 + Math.floor(at / across) * PLACING.spacingPx;
      await page.mouse.click(x, y);
      await page.waitForTimeout(PLACING.settleMs);
    }
  }
  const times = await page.evaluate(() => window.__editorPlacing.times);
  const loadAtEnd = machineLoad();
  const report = {
    ...placingSummary(times),
    objects,
    times,
    valid: times.length > 1 && !overloaded(loadAtStart, loadAtEnd),
    loadAtStart,
    loadAtEnd,
  };
  progress(`placing: median ${fixed(report.medianMs, 2)} ms, target ${PLACING.targetMs} ms`);
  return report;
}

let browser;
try {
  await mkdir(output, { recursive: true });
  progress('verifying the server and content');
  metadata.preview = await verifyBenchServer(new URL(`/?editor=${mapId}`, url));
  metadata.server = metadata.preview.kind;
  progress(`measuring a ${SERVERS[metadata.server]}`);
  browser = await openBenchBrowser();
  metadata.browser = benchBrowserInfo(browser);
  const page = await openBenchPage(browser);
  // Frames follow the display, whatever cap the stored settings hold.
  await page.addInitScript(seedStoredSettings, { fpsLimit: null });
  await page.addInitScript(recordLongTasks);
  page.on('pageerror', (e) => metadata.errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') metadata.errors.push(m.text());
  });
  if (size !== null) {
    let mapFormat;
    try {
      mapFormat = await import('../../../packages/map-format/dist/index.js');
    } catch (err) {
      throw new Error(`a mirrored map needs the workspace built (npx tsc --build): ${String(err)}`);
    }
    const read = async (suffix) =>
      JSON.parse(await readFile(resolve(repoRoot, `content/maps/${mapId}${suffix}`), 'utf8'));
    const source = mapFormat.decodeTerrain(mapFormat.TerrainDocument.parse(await read('.terrain.json')));
    const mirrored = mapFormat.encodeTerrain(
      mirrorTerrain(source, size.width, size.height, {
        fish: mapFormat.MAX_FISH_SWARMS,
        chests: mapFormat.MAX_LIST_ENTRIES,
      }),
    );
    const script = await read('.script.json');
    const units = mirrorUnits(script, source, size.width, size.height, mapFormat.MAX_LONG_LIST_ENTRIES);
    const served = {
      '.terrain.json': JSON.stringify(mirrored),
      '.script.json': JSON.stringify({ ...script, ...units }),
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
  // Kept across the run's navigations while the session lives.
  if (cpuThrottle !== 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuThrottle });
  await page.goto(url.origin);
  const { EDITOR_ZOOM_RANGE } = await appModule('editor/view/camera.js');
  const { GRID_FROM_ZOOM, HEIGHT_NUMBERS_FROM_ZOOM, LABELS_FROM_ZOOM } = await appModule(
    'editor/layers/catalogue.js',
  );
  const zooms = {
    farthest: EDITOR_ZOOM_RANGE.min,
    hexes: GRID_FROM_ZOOM,
    numbers: HEIGHT_NUMBERS_FROM_ZOOM,
    labels: LABELS_FROM_ZOOM,
  };
  metadata.hardware = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    return {
      userAgent: navigator.userAgent,
      hardwareConcurrency: navigator.hardwareConcurrency,
      renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : null,
    };
  });
  const context = { page, cdp, origin: url, mapId, output, progress, calm };
  /** Each part by its name: what it measures, and where its numbers go in the report. */
  const runs = {
    open: async () => {
      metadata.open = await measureOpen(context);
    },
    windows: async () => {
      for (const [name, spec] of windows) {
        metadata.reports.push(await measureWindow(page, cdp, name, spec, zooms));
        await writeReport();
      }
    },
    unitEdit: async () => {
      const rows = await measureUnitEdit(page);
      metadata.unitEdit = rows.back;
      metadata.unitEditNewNodes = rows.newNodes;
    },
    strokes: async () => {
      metadata.strokes = await measureStrokes(page);
    },
    placing: async () => {
      metadata.placing = await measurePlacing(page);
    },
    stages: async () => {
      metadata.stages = await measureStages(context);
    },
    undo: async () => {
      metadata.undo = await measureUndo(context);
    },
    fill: async () => {
      metadata.fill = await measureFill(context);
    },
    check: async () => {
      metadata.check = await measureCheck(context);
    },
    typing: async () => {
      metadata.typing = await measureTyping(context);
    },
    save: async () => {
      metadata.save = await measureSave(context);
    },
    moves: async () => {
      metadata.moves = await measureMoves(context, moveGroups);
    },
  };
  for (const part of parts) {
    // The windows and strokes wait before each of theirs, the moves before each group.
    if (!['windows', 'strokes', 'moves'].includes(part)) await calm(`part ${part}`);
    if (!profiled.includes(part)) await runs[part]();
    else {
      const profiles = await startProfiles(cdp);
      try {
        await runs[part]();
      } finally {
        const { pages, workers, lost } = await profiles.stop();
        for (const [at, profile] of pages.entries())
          await writeFile(
            resolve(
              output,
              at === pages.length - 1 ? `${part}.cpuprofile` : `${part}.page-${at + 1}.cpuprofile`,
            ),
            JSON.stringify(profile),
          );
        for (const [at, worker] of workers.entries())
          await writeFile(
            resolve(output, workerProfileName(part, at, worker.url)),
            JSON.stringify(worker.profile),
          );
        progress(`wrote ${pages.length} page and ${workers.length} worker profiles of ${part}, ${lost} lost`);
      }
    }
    await writeReport();
  }
  const invalid = metadata.reports.filter((report) => !report.valid).map((report) => report.name);
  if (metadata.open?.valid === false) invalid.push('open');
  if (metadata.unitEdit?.valid === false) invalid.push('unit edit');
  if (metadata.unitEditNewNodes?.valid === false) invalid.push('unit edit to new nodes');
  for (const stroke of metadata.strokes ?? []) if (!stroke.valid) invalid.push(stroke.name);
  if (metadata.placing?.valid === false) invalid.push('placing');
  for (const stage of metadata.stages ?? []) if (!stage.valid) invalid.push(`stage ${stage.stage}`);
  for (const row of metadata.undo ?? []) if (!row.valid) invalid.push(`undo ${row.name}`);
  if (metadata.fill?.valid === false) invalid.push('fill');
  for (const row of metadata.check ?? []) if (!row.valid) invalid.push(`check ${row.name}`);
  if (metadata.typing?.valid === false) invalid.push('typing');
  for (const row of metadata.save ?? []) if (!row.valid) invalid.push(`save ${row.name}`);
  for (const row of metadata.moves ?? []) if (!row.valid) invalid.push(`moves ${row.name}`);
  if (metadata.errors.length > 0 || invalid.length > 0)
    throw new Error(
      `Invalid editor measurement: ${metadata.errors.length} browser errors, invalid: ${invalid.join(', ') || 'none'}`,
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
