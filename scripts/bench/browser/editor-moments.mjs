/** The responsiveness parts of `npm run bench:editor`: one input each, timed from its event to the frame
 *  after the editor settles. */
import { resolve } from 'node:path';
import { machineLoad, overloaded } from '../../browser/session.mjs';
import { armBrush, blur, openEditor, timeInput } from './editor-page.mjs';
import {
  CHECK_REPEATS,
  CHECK_ROWS,
  momentSummary,
  OPEN,
  STAGE_ROUNDS,
  STROKE,
  settleSummary,
  strokePath,
  TYPING,
  UNDO,
  unitOffset,
} from './editor-plan.mjs';
import { quantile } from './gpu-plan.mjs';

/** Unmeasured settling once a part's map is open and idle. */
const SETTLE_MS = 1000;
const BYTES_PER_MB = 1024 * 1024;
const fixed = (value, digits) => (typeof value === 'number' ? value.toFixed(digits) : '-');

/** The search that opens `mapId` in the editor at `zoom` under a clear sky. */
function searchOf(mapId, zoom) {
  return new URLSearchParams({ editor: mapId, zoom: String(zoom), weather: 'clear', fullscreen: 'off' });
}

/** Opens the run's map at `zoom` and waits until the editor is idle and has settled. */
async function openSettled({ page, origin, mapId, progress }, name, zoom) {
  const search = searchOf(mapId, zoom);
  progress(`opening ${name}: ?${search}`);
  await openEditor(page, origin, search);
  await page.evaluate(() => window.__opennorthlandEditor.idle());
  await page.waitForTimeout(SETTLE_MS);
}

/** Moves the map's first building to `offset` nodes east of where the map stood it, as one undo step
 *  through the editor's model; false on a map without a building. */
export function moveUnit(page, offset) {
  return page.evaluate((offset) => {
    const { model, history } = window.__opennorthlandEditor;
    const index = model.main.script.units.findIndex((unit) => unit.kind === 'building');
    if (index < 0) return false;
    window.__benchUnitOrigin ??= model.main.script.units[index].hx;
    const hx = window.__benchUnitOrigin + offset;
    const before = model.main.script;
    const after = {
      ...before,
      units: before.units.map((unit, at) => (at === index ? { ...unit, hx } : unit)),
    };
    const set = (script) => model.setDocument(null, 'script', script, ['units']);
    set(after);
    history.record({
      stage: 'players',
      subMap: null,
      name: { key: 'bench.unitEdit', params: {} },
      bytes: 0,
      apply: () => set(after),
      revert: () => set(before),
    });
    return true;
  }, offset);
}

/** Times `input` with the keyboard taken from any control first, as {@link timeInput} does. */
async function timeKey(page, until, key) {
  await blur(page);
  return timeInput(page, until, () => page.keyboard.press(key));
}

/** A part's validity: its samples and the machine's load at both ends. */
function gated(loadAtStart, valid) {
  const loadAtEnd = machineLoad();
  return { valid: valid && !overloaded(loadAtStart, loadAtEnd), loadAtStart, loadAtEnd };
}

/**
 * Open the map `OPEN.opens` times, each timed by the page from its navigation: to the first frame the
 * editor's status bar stands in, and to the frame after the editor's first idle; with the longest
 * page-thread task in between. Then build the last page's view anew `OPEN.rebuilds` times, as a resize
 * does, each timed from its edit to the frame after idle. After each open and rebuild, settled, the
 * page's JS heap after a forced collection, and the documents the renderer process holds.
 */
export async function measureOpen({ page, cdp, origin, mapId, progress }) {
  const search = searchOf(mapId, 1);
  const loadAtStart = machineLoad();
  const opens = [];
  let heapSource = null;
  for (let at = 0; at < OPEN.opens; at++) {
    progress(`opening the map, ${at + 1} of ${OPEN.opens}: ?${search}`);
    const shownMs = await openEditor(page, origin, search);
    const timed = await page.evaluate(async () => {
      await window.__opennorthlandEditor.idle();
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const idleMs = performance.now();
      const tasks = window.__benchLongTasks.filter((task) => task.start < idleMs).map((task) => task.ms);
      return { idleMs, longTasks: tasks.length, longestTaskMs: Math.max(0, ...tasks) };
    });
    const settled = await settledMemory(page, cdp);
    heapSource = settled.heapSource;
    opens.push({ shownMs, ...timed, ...settled.reading });
    progress(`open ${at + 1}: shown ${fixed(shownMs, 0)} ms, idle ${fixed(timed.idleMs, 0)} ms`);
  }
  const rebuilds = [];
  for (let at = 0; at < OPEN.rebuilds; at++) {
    const timed = await page.evaluate(async () => {
      const { model, history, idle } = window.__opennorthlandEditor;
      const startMs = performance.now();
      const step = { name: { key: 'bench.rebuild', params: {} }, stage: 'terrain' };
      const nowhere = { columns: 0, rows: 0 };
      history.record(model.replaceTerrain(null, model.main.terrain, step, nowhere));
      await idle();
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const endMs = performance.now();
      const tasks = window.__benchLongTasks
        .filter((task) => task.start >= startMs && task.start < endMs)
        .map((task) => task.ms);
      return { ms: endMs - startMs, longTasks: tasks.length, longestTaskMs: Math.max(0, ...tasks) };
    });
    const settled = await settledMemory(page, cdp);
    rebuilds.push({ ...timed, ...settled.reading });
    progress(`rebuild ${at + 1}: ${fixed(timed.ms, 0)} ms, heap ${fixed(settled.reading.heapMb, 0)} MB`);
  }
  const report = { opens, rebuilds, heapSource, ...gated(loadAtStart, opens.length > 0) };
  progress(
    `open: idle after ${opens.map((open) => fixed(open.idleMs, 0)).join(', ')} ms, heap ${[...opens, ...rebuilds].map((row) => fixed(row.heapMb, 0)).join(', ')} MB`,
  );
  return report;
}

/** After `SETTLE_MS`, the page's JS heap after a forced collection in MB, and the documents its
 *  renderer process holds, which counts a page kept after its navigation. */
async function settledMemory(page, cdp) {
  await page.waitForTimeout(SETTLE_MS);
  const heap = await jsHeap(page, cdp);
  const documents = await cdp
    .send('Memory.getDOMCounters')
    .then((counters) => counters.documents)
    .catch(() => null);
  return {
    heapSource: heap.source,
    reading: {
      heapMb: heap.bytes === null ? null : heap.bytes / BYTES_PER_MB,
      buffersMb: heap.buffers === null ? null : heap.buffers / BYTES_PER_MB,
      documents,
    },
  };
}

/** The page's JS heap as the edits left it, before a collection, in MB, then {@link settledMemory}'s
 *  reading: what editing holds at its height and what stays. */
async function editingMemory({ page, cdp }) {
  const held = await cdp.send('Runtime.getHeapUsage').catch(() => null);
  const settled = await settledMemory(page, cdp);
  return { heldMb: held === null ? null : held.usedSize / BYTES_PER_MB, settled: settled.reading };
}

/** The page's used JS heap in bytes after a forced collection, the array buffers' backing stores outside
 *  it where the protocol counts them, and how it was read: the DevTools protocol's exact count, else
 *  `performance.memory`, which Chromium rounds; null where neither is. */
async function jsHeap(page, cdp) {
  let collected = false;
  try {
    await cdp.send('HeapProfiler.enable');
    await cdp.send('HeapProfiler.collectGarbage');
    collected = true;
  } catch {
    // Read as it stands.
  }
  try {
    const { usedSize, backingStorageSize } = await cdp.send('Runtime.getHeapUsage');
    return {
      bytes: usedSize,
      buffers: backingStorageSize ?? null,
      source: `Runtime.getHeapUsage${collected ? ' after GC' : ''}`,
    };
  } catch {
    const bytes = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? null);
    return {
      bytes,
      buffers: null,
      source: bytes === null ? null : `performance.memory${collected ? ' after GC' : ''}`,
    };
  }
}

/** Open every stage by its digit, the first last, `STAGE_ROUNDS` times; each switch timed to the frame
 *  after the editor's idle. */
export async function measureStages(context) {
  const { page, progress } = context;
  await openSettled(context, 'the stage switches', 1);
  const { STAGES } = await import('../../../packages/editor/dist/model/index.js');
  const order = [...STAGES.slice(1), STAGES[0]];
  const loadAtStart = machineLoad();
  const rounds = new Map(order.map((stage) => [stage, []]));
  let switched = true;
  for (let round = 0; round < STAGE_ROUNDS; round++) {
    for (const stage of order) {
      const digit = String(STAGES.indexOf(stage) + 1);
      rounds.get(stage).push(await timeKey(page, 'idle', digit));
      const shown = await page.evaluate(() =>
        [...document.querySelectorAll('.editor-stages__tab')].findIndex(
          (tab) => tab.getAttribute('aria-selected') === 'true',
        ),
      );
      switched &&= shown === STAGES.indexOf(stage);
    }
  }
  const report = [...rounds].map(([stage, samples]) => ({ stage, rounds: samples }));
  const gate = gated(loadAtStart, switched);
  progress(
    `stages: ${report.map((row) => `${row.stage} ${row.rounds.map((r) => fixed(r.ms, 0)).join('/')}`).join(', ')} ms`,
  );
  return report.map((row) => ({ ...row, ...gate }));
}

/** Makes an undo row's edit: a drag of its brush over the view's middle, or a unit move. */
async function makeEdit(page, row) {
  if (row.unit) {
    if (!(await moveUnit(page, unitOffset('back', 0)))) throw new Error('the map has no building to move');
    return;
  }
  const view = await page.evaluate(() => {
    const box = document.querySelector('.editor-view').getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 3 };
  });
  const spacing = await armBrush(page, row);
  await page.mouse.move(view.x, view.y);
  await page.mouse.down();
  for (const point of strokePath(view, spacing, STROKE.zoom, UNDO.stamps - 1, STROKE.spanPx)) {
    await page.waitForTimeout(UNDO.dragMs / UNDO.stamps);
    await page.mouse.move(point.x, point.y);
  }
  await page.mouse.up();
}

/** Make each undo row's edit once, then undo and redo it with Ctrl+Z and Ctrl+Y `UNDO.repeats` times,
 *  each key timed to the frame after the editor's idle; the edit is undone at the end. */
export async function measureUndo(context) {
  const { page, progress } = context;
  await openSettled(context, 'the undo rows', STROKE.zoom);
  const reports = [];
  for (const row of UNDO.rows) {
    await makeEdit(page, row);
    await page.evaluate(() => window.__opennorthlandEditor.idle());
    const loadAtStart = machineLoad();
    const undos = [];
    const redos = [];
    for (let repeat = 0; repeat < UNDO.repeats; repeat++) {
      undos.push(await timeKey(page, 'idle', 'Control+z'));
      redos.push(await timeKey(page, 'idle', 'Control+y'));
    }
    await timeKey(page, 'idle', 'Control+z');
    const memory = await editingMemory(context);
    const report = {
      name: row.name,
      undo: momentSummary(undos),
      redo: momentSummary(redos),
      undos,
      redos,
      memory,
      ...gated(loadAtStart, undos.length > 1),
    };
    progress(
      `undo ${row.name}: undo median ${fixed(report.undo.medianMs, 0)} ms, redo median ${fixed(report.redo.medianMs, 0)} ms, heap ${fixed(memory.heldMb, 0)} MB held, ${fixed(memory.settled.heapMb, 0)} MB settled, buffers ${fixed(memory.settled.buffersMb, 0)} MB`,
    );
    reports.push(report);
  }
  return reports;
}

/**
 * Select the whole map with „Zaznacz” and Ctrl+A and fill it with the sixth ground of the palette:
 * „Wypełnij podłożem…” opening its dialog, the fill from „Wypełnij” until its progress dialog closed and
 * the editor is idle, and Ctrl+Z taking it back, each to the frame after idle.
 */
export async function measureFill(context) {
  const { page, progress } = context;
  await openSettled(context, 'the fill', STROKE.zoom);
  await page.keyboard.press('s');
  await page.keyboard.press('Control+a');
  await page.evaluate(() => window.__opennorthlandEditor.idle());
  const loadAtStart = machineLoad();
  const dialog = await timeInput(page, 'idle', () => page.click('[data-fill="ground"]'));
  await page.locator('.editor-dialog .editor-palette__groups .editor-swatch').nth(5).click();
  const primary = page.locator('.editor-dialog .on-button--primary');
  if (await primary.isDisabled()) throw new Error('the fill would change nothing on this map');
  const cells = await page.evaluate(() => {
    const { width, height } = window.__opennorthlandEditor.model.main.terrain;
    return width * height;
  });
  progress(`filling ${cells} cells`);
  const fill = await timeInput(page, 'dialogs', () => primary.click());
  const undo = await timeKey(page, 'idle', 'Control+z');
  const report = { cells, dialog, fill, undo, ...gated(loadAtStart, true) };
  progress(
    `fill: dialog ${fixed(dialog.ms, 0)} ms, fill ${fixed(fill.ms, 0)} ms, undo ${fixed(undo.ms, 0)} ms`,
  );
  await page.screenshot({ path: resolve(context.output, 'fill.png') });
  return report;
}

/** Open „Sprawdzenie” by its digit until its list stands, `CHECK_REPEATS` times in each of
 *  `CHECK_ROWS`, a moving row's list then waiting for the check of its move; median and slowest. */
export async function measureCheck(context) {
  const { page, progress } = context;
  await openSettled(context, 'the check', 1);
  const rows = [];
  for (const { name, key, moves } of CHECK_ROWS) {
    const loadAtStart = machineLoad();
    const samples = [];
    for (let repeat = 0; repeat < CHECK_REPEATS; repeat++) {
      await timeKey(page, 'idle', '1');
      await page.waitForTimeout(SETTLE_MS);
      if (moves !== undefined && !(await moveUnit(page, unitOffset(moves, repeat))))
        throw new Error('the map has no building to move');
      samples.push(await timeKey(page, 'rows', '6'));
    }
    const times = samples.map((sample) => sample.ms);
    const listed = await page.evaluate(() => document.querySelectorAll('.editor-check__row').length);
    rows.push({
      name,
      key,
      ms: quantile(times, 0.5),
      maxMs: Math.max(...times),
      longTasks: Math.max(...samples.map((sample) => sample.longTasks)),
      longestTaskMs: Math.max(...samples.map((sample) => sample.longestTaskMs)),
      listed,
      samples,
      ...gated(loadAtStart, true),
    });
    progress(`check ${name}: ${times.map((ms) => fixed(ms, 0)).join(', ')} ms, ${listed} rows`);
  }
  return rows;
}

/**
 * Type into the Objects stage's catalogue search, the list of the most rows: each letter of
 * `TYPING.letters` and a Backspace after it, every key timed from its event to the next frame.
 */
export async function measureTyping(context) {
  const { page, progress } = context;
  await openSettled(context, 'the typing', 1);
  await timeKey(page, 'idle', '2');
  const search = page.locator('.editor-objects__search input');
  await search.click();
  await page.waitForTimeout(SETTLE_MS);
  const loadAtStart = machineLoad();
  const samples = [];
  for (const letter of TYPING.letters) {
    for (const key of [letter, 'Backspace']) {
      samples.push(await timeInput(page, 'frame', () => page.keyboard.press(key)));
      await page.waitForTimeout(TYPING.pauseMs);
    }
  }
  const typedIn = await search.evaluate((input) => input === document.activeElement && input.value === '');
  const report = {
    keys: samples.length,
    ...momentSummary(samples),
    inputs: samples,
    ...gated(loadAtStart, typedIn),
  };
  progress(`typing: median ${fixed(report.medianMs, 1)} ms, p95 ${fixed(report.p95Ms, 1)} ms`);
  return report;
}

/** Save the open copy with Ctrl+S after a unit move, its first save installing it in the library and
 *  the second, after another move, updating it; each timed until the saver says it is saved. */
export async function measureSave(context) {
  const { page, progress } = context;
  await openSettled(context, 'the saves', 1);
  const saves = [];
  for (const [move, name] of ['install', 'update'].entries()) {
    if (!(await moveUnit(page, unitOffset('back', move)))) throw new Error('the map has no building to move');
    await page.evaluate(() => window.__opennorthlandEditor.idle());
    const loadAtStart = machineLoad();
    const sample = await timeKey(page, 'saved', 'Control+s');
    saves.push({ name, ...sample, ...gated(loadAtStart, sample.status === 'saved') });
    progress(`save ${name}: ${sample.status} after ${fixed(sample.ms, 0)} ms`);
  }
  return saves;
}

/** The responsiveness parts' tables in `report.md`. */
export function momentRows(report) {
  const yes = (valid) => (valid ? 'yes' : 'no');
  const task = (sample) => `${sample.longTasks} (${fixed(sample.longestTaskMs, 0)})`;
  return [
    ...(report.open
      ? [
          `Open: ms from the navigation, measured by the page. Long tasks are the page thread's of 50 ms and over. Heap: ${report.open.heapSource ?? 'unread'}, settled.`,
          '',
          '| open | status bar shown | idle | long tasks (max ms) | heap MB | buffers MB | documents | valid |',
          '| --- | --- | --- | --- | --- | --- | --- | --- |',
          ...report.open.opens.map(
            (open, at) =>
              `| ${at === 0 ? 'first' : `again ${at}`} | ${fixed(open.shownMs, 0)} | ${fixed(open.idleMs, 0)} | ${task(open)} | ${fixed(open.heapMb, 0)} | ${fixed(open.buffersMb, 0)} | ${open.documents ?? '-'} | ${yes(report.open.valid)} |`,
          ),
          ...(report.open.rebuilds ?? []).map(
            (rebuild, at) =>
              `| rebuilt ${at + 1} | - | ${fixed(rebuild.ms, 0)} | ${task(rebuild)} | ${fixed(rebuild.heapMb, 0)} | ${fixed(rebuild.buffersMb, 0)} | ${rebuild.documents ?? '-'} | ${yes(report.open.valid)} |`,
          ),
          '',
        ]
      : []),
    ...(report.stages
      ? [
          '| stage, digit to idle | cold ms | long tasks (max ms) | warm median ms | warm max ms | longest warm task ms | valid |',
          '| --- | --- | --- | --- | --- | --- | --- |',
          ...report.stages.map((row) => {
            const warm = momentSummary(row.rounds);
            return `| ${row.stage} | ${fixed(row.rounds[0]?.ms, 0)} | ${row.rounds[0] ? task(row.rounds[0]) : '-'} | ${fixed(warm.medianMs, 0)} | ${fixed(warm.maxMs, 0)} | ${fixed(warm.longestTaskMs, 0)} | ${yes(row.valid)} |`;
          }),
          '',
        ]
      : []),
    ...(report.undo
      ? [
          `Undo and redo: Ctrl+Z and Ctrl+Y to the frame after idle, ${UNDO.repeats} each, the first left out; "drawn" is until the view caught up but for the rebuilt world.`,
          '',
          '| undo row | undo median | max | drawn median | redo median | max | drawn median | longest task | valid |',
          '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
          ...report.undo.map(
            (row) =>
              `| ${row.name} | ${fixed(row.undo.medianMs, 0)} | ${fixed(row.undo.maxMs, 0)} | ${fixed(row.undo.drawnMedianMs, 0)} | ${fixed(row.redo.medianMs, 0)} | ${fixed(row.redo.maxMs, 0)} | ${fixed(row.redo.drawnMedianMs, 0)} | ${fixed(Math.max(row.undo.longestTaskMs ?? 0, row.redo.longestTaskMs ?? 0), 0)} | ${yes(row.valid)} |`,
          ),
          '',
        ]
      : []),
    ...(report.fill
      ? [
          `| fill of the whole map (${report.fill.cells} cells) | ms to idle | long tasks (max ms) | valid |`,
          '| --- | --- | --- | --- |',
          ...['dialog', 'fill', 'undo'].map(
            (step) =>
              `| ${step} | ${fixed(report.fill[step].ms, 0)} | ${task(report.fill[step])} | ${yes(report.fill.valid)} |`,
          ),
          '',
        ]
      : []),
    ...(report.check
      ? [
          `| check, digit to its list, ${CHECK_REPEATS} times | median ms | max | rows | most long tasks (max ms) | valid |`,
          '| --- | --- | --- | --- | --- | --- |',
          ...report.check.map(
            (row) =>
              `| ${row.name} | ${fixed(row.ms, 0)} | ${fixed(row.maxMs, 0)} | ${row.listed} | ${task(row)} | ${yes(row.valid)} |`,
          ),
          '',
        ]
      : []),
    ...(report.typing
      ? [
          '| typing in the catalogue search, key to frame | keys | median ms | p95 | max | longest task | valid |',
          '| --- | --- | --- | --- | --- | --- | --- |',
          `| a letter, then Backspace | ${report.typing.keys} | ${fixed(report.typing.medianMs, 1)} | ${fixed(report.typing.p95Ms, 1)} | ${fixed(report.typing.maxMs, 1)} | ${fixed(report.typing.longestTaskMs, 0)} | ${yes(report.typing.valid)} |`,
          '',
        ]
      : []),
    ...(report.save
      ? [
          '| save, Ctrl+S to saved | ms | status | long tasks (max ms) | valid |',
          '| --- | --- | --- | --- | --- |',
          ...report.save.map(
            (row) =>
              `| ${row.name} | ${fixed(row.ms, 0)} | ${row.status} | ${task(row)} | ${yes(row.valid)} |`,
          ),
          '',
        ]
      : []),
  ];
}

/** Each edit row of `report` whose settling built a world or checked the map: its name, its total
 *  median ms and the median breakdown ({@link settleSummary}). */
function settledRows(report) {
  const rows = [];
  const add = (name, totalMs, settle) => {
    if (settle !== null && settle !== undefined && (settle.worlds > 0 || settle.checks > 0))
      rows.push({ name, totalMs, settle });
  };
  if (report.unitEdit) add('unit edit, back', report.unitEdit.medianMs, report.unitEdit.settle);
  if (report.unitEditNewNodes)
    add('unit edit, new nodes', report.unitEditNewNodes.medianMs, report.unitEditNewNodes.settle);
  for (const stroke of report.strokes ?? [])
    add(`stroke end: ${stroke.name}`, stroke.endToIdleMs, settleSummary([stroke]));
  for (const row of report.undo ?? []) {
    add(`undo ${row.name}`, row.undo.medianMs, row.undo.settle);
    add(`redo ${row.name}`, row.redo.medianMs, row.redo.settle);
  }
  if (report.fill)
    for (const step of ['fill', 'undo'])
      add(`fill: ${step}`, report.fill[step].ms, settleSummary([report.fill[step]]));
  for (const row of report.check ?? []) add(`check ${row.name}`, row.ms, settleSummary(row.samples.slice(1)));
  for (const row of report.save ?? []) add(`save ${row.name}`, row.ms, settleSummary([row]));
  for (const row of report.moves ?? []) if (row.kind === 'moment') add(row.name, row.medianMs, row.settle);
  return rows;
}

/** The table in `report.md` of where each edit's settling went. */
export function settleRows(report) {
  const rows = settledRows(report);
  if (rows.length === 0) return [];
  return [
    'Settling: medians over the samples, ms from the input, of the worlds the editor built and the map checks it answered meanwhile. "world at" is when the last world was handed to the view; "build" the worker\'s; "transit" from the post to the answer but the build (both copies, the hops, the page\'s tasks in the way); then the page\'s reading of the documents, post, reading of the answer and hand-over. "check at" is when the last check answered; "post" its page ms; "started" how many samples started the check worker.',
    '',
    '| edit | total | worlds | world at | build | transit | read | post | receive | show | checks | check at | post | started |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows.map(
      ({ name, totalMs, settle }) =>
        `| ${name} | ${fixed(totalMs, 0)} | ${fixed(settle.worlds, 0)} | ${fixed(settle.worldMs, 0)} | ${fixed(settle.buildMs, 0)} | ${fixed(settle.transitMs, 0)} | ${fixed(settle.readMs, 1)} | ${fixed(settle.postMs, 1)} | ${fixed(settle.receiveMs, 1)} | ${fixed(settle.showMs, 1)} | ${fixed(settle.checks, 0)} | ${fixed(settle.checkMs, 0)} | ${fixed(settle.checkPostMs, 1)} | ${settle.checkOpened} |`,
    ),
    '',
  ];
}
