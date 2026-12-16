/** The `moves` part of `npm run bench:editor`: the everyday inputs the other parts leave out, driven
 *  through the real interface. */
import { resolve } from 'node:path';
import { machineLoad, overloaded } from '../../browser/session.mjs';
import { startGcTrace } from './editor-gc.mjs';
import { appModule, blur, openEditor, taskSeconds, timeInput } from './editor-page.mjs';
import { dragSummary, MOVES, momentSummary } from './editor-plan.mjs';
import { quantile } from './gpu-plan.mjs';

/** Unmeasured settling once a group's map is open and idle. */
const SETTLE_MS = 1000;
const MS_PER_SECOND = 1000;
const BYTES_PER_KB = 1024;
/** A rectangle that clears beside another keeps this far off its edge, short of its own things. */
const EDGE_PX = 1;
/** The gap a rectangle's edge keeps from the nearest object beyond it. */
const EDGE_GAP_PX = 2;
const fixed = (value, digits) => (typeof value === 'number' ? value.toFixed(digits) : '-');

/** Opens the run's map at `zoom` under a clear sky and waits until the editor is idle and settled. */
async function openSettled({ page, origin, mapId, progress }, name, zoom) {
  const search = new URLSearchParams({
    editor: mapId,
    zoom: String(zoom),
    weather: 'clear',
    fullscreen: 'off',
  });
  progress(`opening ${name}: ?${search}`);
  await openEditor(page, origin, search);
  await idle(page);
  await page.waitForTimeout(SETTLE_MS);
}

const idle = (page) => page.evaluate(() => window.__opennorthlandEditor.idle());

/** Each measured page's CDP session, which reads its page thread's busy time. */
const sessions = new WeakMap();

/** {@link timeInput} with `busyMs`, the page thread's task ms from the arming to the settled frame. */
async function timeMoment(page, until, input) {
  const cdp = sessions.get(page);
  const busyAtStart = await taskSeconds(cdp);
  const sample = await timeInput(page, until, input);
  return { ...sample, busyMs: ((await taskSeconds(cdp)) - busyAtStart) * MS_PER_SECOND };
}

/**
 * Arms the probe of a drag or a hover: every event of `types` the page gets, timed on the page thread
 * from a capture listener on the window to the end of its handlers (a bubble listener on the window,
 * which runs last, and the microtasks after it), and on to the next task, which the frame's render
 * comes before when one is due; the frame intervals and the page thread's long tasks meanwhile.
 */
function armDrag(page, types) {
  return page.evaluate((types) => {
    const probe = { handlerMs: [], withFrameMs: [], intervals: [], longTasks: [], hidden: document.hidden };
    window.__benchDrag = probe;
    const lifetime = new AbortController();
    const { signal } = lifetime;
    const channel = new MessageChannel();
    const started = [];
    channel.port1.onmessage = () => {
      const at = started.shift();
      if (at !== undefined) probe.withFrameMs.push(performance.now() - at);
    };
    let startedAt = 0;
    for (const type of types) {
      window.addEventListener(
        type,
        () => {
          startedAt = performance.now();
          started.push(startedAt);
          channel.port2.postMessage(0);
        },
        { capture: true, signal },
      );
      window.addEventListener(
        type,
        () => {
          const at = startedAt;
          queueMicrotask(() => probe.handlerMs.push(performance.now() - at));
        },
        { signal },
      );
    }
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) probe.longTasks.push(entry.duration);
    });
    observer.observe({ type: 'longtask' });
    let last = null;
    let running = true;
    const tick = (now) => {
      if (!running) return;
      probe.hidden ||= document.hidden;
      if (last !== null) probe.intervals.push(now - last);
      last = now;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    probe.stop = () => {
      running = false;
      lifetime.abort();
      observer.disconnect();
    };
  }, types);
}

/** Ends the armed drag probe after the next frame: its numbers, the frame intervals cut at the end. */
function endDrag(page) {
  return page.evaluate(async () => {
    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
    const probe = window.__benchDrag;
    probe.stop();
    return {
      handlerMs: probe.handlerMs,
      withFrameMs: probe.withFrameMs,
      intervals: probe.intervals,
      longTasks: probe.longTasks,
      hidden: probe.hidden || document.hidden,
    };
  });
}

/** The ms from now until the editor is idle and a frame drew after it. */
function untilIdle(page) {
  return page.evaluate(async () => {
    const start = performance.now();
    await window.__opennorthlandEditor.idle();
    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
    return performance.now() - start;
  });
}

/**
 * Measures `drive` (an async function that moves the pointer or turns the wheel) as one drag row
 * `name`: the events of `types`, the page thread's busy ms over it, and with `idleAfter`, the ms from
 * its end until the editor is idle.
 */
async function measureDrag({ page, cdp }, name, types, drive, { idleAfter = false } = {}) {
  const loadAtStart = machineLoad();
  await armDrag(page, types);
  const gcTrace = await startGcTrace(cdp);
  const busyAtStart = await taskSeconds(cdp);
  let probe;
  let busyMs;
  let gc;
  try {
    await drive();
    probe = await endDrag(page);
    busyMs = ((await taskSeconds(cdp)) - busyAtStart) * MS_PER_SECOND;
  } finally {
    // A drag that throws must not leave the trace running under the next group's.
    gc = await gcTrace.stop();
  }
  const toIdleMs = idleAfter ? await untilIdle(page) : null;
  const summary = dragSummary({ ...probe, busyMs, toIdleMs });
  return {
    name,
    kind: 'drag',
    ...summary,
    withFrameP95Ms: quantile(probe.withFrameMs.slice(1), 0.95),
    gc,
    allocatedKbPerMove:
      probe.handlerMs.length > 0 ? gc.allocatedBytes / BYTES_PER_KB / probe.handlerMs.length : null,
    handlerMs: probe.handlerMs,
    valid: !probe.hidden && summary.moves > 1 && !overloaded(loadAtStart, machineLoad()),
  };
}

/** One moment row `name` of `samples`, each until the editor was idle and a frame after; the first is
 *  left out of the numbers. */
function momentRow(name, samples, loadAtStart = machineLoad()) {
  const summary = momentSummary(samples);
  return {
    name,
    kind: 'moment',
    ...summary,
    moves: summary.samples,
    perMoveMs: quantile(
      samples.slice(1).flatMap((sample) => (sample.busyMs === undefined ? [] : [sample.busyMs])),
      0.5,
    ),
    samples,
    valid: summary.samples > 0 && !overloaded(loadAtStart, machineLoad()),
  };
}

/** Times `input` `repeats` times as one moment row `name`. */
async function measureMoments(name, repeats, input) {
  const loadAtStart = machineLoad();
  const samples = [];
  for (let at = 0; at < repeats; at++) samples.push(await input(at));
  return momentRow(name, samples, loadAtStart);
}

/** The middle of the map view on the page, and its box. */
function viewBox(page) {
  return page.evaluate(() => {
    const box = document.querySelector('.editor-view').getBoundingClientRect();
    return {
      left: box.left,
      top: box.top,
      width: box.width,
      height: box.height,
      x: box.left + box.width / 2,
      y: box.top + box.height / 2,
    };
  });
}

/** `count` client points on a closed loop round `centre`, `radius` px across, for a hover or a drag. */
function loopPoints(centre, radiusX, radiusY, count) {
  return Array.from({ length: count }, (_, at) => {
    const angle = (2 * Math.PI * (at + 1)) / count;
    return { x: centre.x + radiusX * Math.cos(angle), y: centre.y + radiusY * Math.sin(angle) };
  });
}

/** Moves the pointer through `points`, `pauseMs` apart. */
async function movePointer(page, points, pauseMs) {
  for (const point of points) {
    await page.mouse.move(point.x, point.y);
    await page.waitForTimeout(pauseMs);
  }
}

/** The view: the wheel across the zoom range, the minimap, and the pointer over the map with the hex
 *  layers off and on. */
async function viewRows(context) {
  const { page } = context;
  await openSettled(context, 'the view moves', 1);
  const { EDITOR_ZOOM_RANGE } = await appModule('editor/view/camera.js');
  const view = await viewBox(page);
  await blur(page);
  await page.mouse.move(view.x, view.y);
  const rows = [];
  // Out to the farthest zoom, in to the closest, and back out to 100 %.
  const notches = (from, to) => Math.ceil(Math.abs(Math.log(to / from) / Math.log(MOVES.wheelStep)));
  const sweeps = [
    {
      name: 'wheel out to the farthest zoom',
      deltaY: MOVES.wheelDeltaPx,
      notches: notches(1, EDITOR_ZOOM_RANGE.min),
    },
    {
      name: 'wheel in to the closest zoom',
      deltaY: -MOVES.wheelDeltaPx,
      notches: notches(EDITOR_ZOOM_RANGE.min, EDITOR_ZOOM_RANGE.max),
    },
    { name: 'wheel out to 100 %', deltaY: MOVES.wheelDeltaPx, notches: notches(EDITOR_ZOOM_RANGE.max, 1) },
  ];
  for (const sweep of sweeps) {
    rows.push(
      await measureDrag(
        context,
        sweep.name,
        ['wheel'],
        async () => {
          for (let notch = 0; notch < sweep.notches; notch++) {
            await page.mouse.wheel(0, sweep.deltaY);
            await page.waitForTimeout(MOVES.wheelPauseMs);
          }
        },
        { idleAfter: true },
      ),
    );
  }
  const minimap = await page.locator('.editor-minimap__map').boundingBox();
  if (minimap === null) throw new Error('the minimap is not on the page');
  const onMinimap = (fx, fy) => ({ x: minimap.x + minimap.width * fx, y: minimap.y + minimap.height * fy });
  rows.push(
    await measureMoments('minimap click', MOVES.repeats, async (at) => {
      const point = onMinimap(...MOVES.minimapClicks[at % MOVES.minimapClicks.length]);
      await page.mouse.move(point.x, point.y);
      return timeMoment(page, 'idle', () => page.mouse.click(point.x, point.y));
    }),
  );
  const loop = loopPoints(onMinimap(0.5, 0.5), minimap.width / 4, minimap.height / 4, MOVES.dragMoves);
  await page.mouse.move(loop.at(-1).x, loop.at(-1).y);
  rows.push(
    await measureDrag(
      context,
      'minimap drag',
      ['pointermove'],
      async () => {
        await page.mouse.down();
        await movePointer(page, loop, MOVES.movePauseMs);
        await page.mouse.up();
      },
      { idleAfter: true },
    ),
  );
  // Back over the map's middle at 100 % for the hover rows.
  await page.mouse.click(...Object.values(onMinimap(0.5, 0.5)));
  await idle(page);
  const hover = loopPoints(view, view.width / 4, view.height / 4, MOVES.hoverMoves);
  for (const [name, layers] of [
    ['hover, no layers', []],
    ['hover, hex layers', MOVES.hexLayers],
  ]) {
    for (const layer of layers) await page.click(`.editor-viewbar__layer[data-layer="${layer}"]`);
    await blur(page);
    await page.mouse.move(view.x, view.y);
    await idle(page);
    await page.waitForTimeout(SETTLE_MS);
    rows.push(
      await measureDrag(context, name, ['pointermove'], () =>
        movePointer(page, hover, MOVES.hoverMs / MOVES.hoverMoves),
      ),
    );
  }
  await page.screenshot({ path: resolve(context.output, 'moves-view.png') });
  return rows;
}

/** Marks the history's newest step, so {@link stepped} can tell whether an input made a step. */
function markStep(page) {
  return page.evaluate(() => {
    window.__benchStep = window.__opennorthlandEditor.history.nextUndo;
  });
}

/** Whether the history's newest step is another than at {@link markStep}. */
function stepped(page) {
  return page.evaluate(() => window.__opennorthlandEditor.history.nextUndo !== window.__benchStep);
}

/**
 * What the view shows `margin` px inside its edges: every node holding a landscape object but one of
 * the water's, and every unit, each with the page point it is drawn at.
 */
function shownThings(page, margin, noObject) {
  return page.evaluate(
    ({ margin, noObject, waterNames }) => {
      const { model, clientAt } = window.__opennorthlandEditor;
      const { terrain, script } = model.main;
      const width = terrain.width * 2;
      const height = terrain.height * 2;
      const box = document.querySelector('.editor-view').getBoundingClientRect();
      const inside = (point) =>
        point.x >= box.left + margin &&
        point.x <= box.right - margin &&
        point.y >= box.top + margin &&
        point.y <= box.bottom - margin;
      // The node range the view covers, from three nodes' points, padded for the ground's lift.
      const origin = clientAt(0, 0);
      const across = (clientAt(2, 0).x - origin.x) / 2;
      const down = (clientAt(0, 2).y - origin.y) / 2;
      const pad = 40;
      const hx0 = Math.max(0, Math.floor((box.left - origin.x) / across) - pad);
      const hx1 = Math.min(width - 1, Math.ceil((box.right - origin.x) / across) + pad);
      const hy0 = Math.max(0, Math.floor((box.top - origin.y) / down) - pad);
      const hy1 = Math.min(height - 1, Math.ceil((box.bottom - origin.y) / down) + pad);
      const objects = [];
      const { objectType } = terrain.lanes;
      const water = new RegExp(waterNames, 'i');
      const counted = terrain.names.objects.map((name) => !water.test(name));
      for (let hy = hy0; hy <= hy1; hy++)
        for (let hx = hx0; hx <= hx1; hx++) {
          const type = objectType[hy * width + hx];
          if (type === noObject || !counted[type]) continue;
          const point = clientAt(hx, hy);
          if (inside(point)) objects.push({ hx, hy, ...point });
        }
      const units = [];
      for (const unit of script.units) {
        if (unit.hx < hx0 || unit.hx > hx1 || unit.hy < hy0 || unit.hy > hy1) continue;
        const point = clientAt(unit.hx, unit.hy);
        if (inside(point)) units.push({ id: unit.id, kind: unit.kind, hx: unit.hx, hy: unit.hy, ...point });
      }
      return { objects, units };
    },
    { margin, noObject, waterNames: MOVES.waterObjectNames },
  );
}

/** The things of `list` inside the page rectangle `box`. */
const inBox = (list, box) =>
  list.filter(
    (thing) => thing.x >= box.from.x && thing.x <= box.to.x && thing.y >= box.from.y && thing.y <= box.to.y,
  );

/**
 * The smallest rectangle of `size`'s sides scaled by one of `MOVES.boxScales` that, placed where it
 * holds the most objects among the places `fits` takes, holds `least` of them or more; the largest
 * where none does. Its page corners and the objects and units in it.
 */
function boxOf(things, view, size, least, fits) {
  let best = null;
  for (const scale of MOVES.boxScales) {
    const w = size.w * scale;
    const h = size.h * scale;
    best = null;
    const bottom = view.top + view.height - MOVES.edgeMarginPx;
    const right = view.left + view.width - MOVES.edgeMarginPx;
    for (let y = view.top + MOVES.edgeMarginPx; y + h <= bottom; y += MOVES.searchStepPx)
      for (let x = view.left + MOVES.edgeMarginPx; x + w <= right; x += MOVES.searchStepPx) {
        const box = { from: { x, y }, to: { x: x + w, y: y + h } };
        const objects = inBox(things.objects, box);
        if ((best === null || objects.length > best.objects.length) && fits(box))
          best = { ...box, objects, units: inBox(things.units, box) };
      }
    if (best !== null && best.objects.length >= least) return best;
  }
  if (best === null) throw new Error('the view holds no place for the rectangle');
  return best;
}

/** `box` with its top, bottom and right edges moved out, a px at a time, until no object stands within
 *  `EDGE_GAP_PX` beyond them, so the rectangles beside it take none of its own; the objects in it then. */
function clearOfEdges(box, objects) {
  const near = (value, edge, outward) =>
    outward * (value - edge) >= 0 && outward * (value - edge) < EDGE_GAP_PX;
  const free = (axis, edge, outward) => !objects.some((object) => near(object[axis], edge, outward));
  const from = { ...box.from };
  const to = { ...box.to };
  while (!free('y', from.y, -1)) from.y--;
  while (!free('y', to.y, 1)) to.y++;
  while (!free('x', to.x, 1)) to.x++;
  const moved = { from, to };
  return { ...moved, objects: inBox(objects, moved) };
}

/**
 * Jumps the view by a minimap click to the building with the most landscape objects round it, as many
 * nodes each way as `MOVES.woodsNodes` says, so the Objects rows find a building and dense objects
 * together: the middle of a mirrored map may be open water.
 */
async function jumpToWoodedBuilding(page) {
  const spot = await page.evaluate(
    ({ reach, waterNames }) => {
      const { terrain, script } = window.__opennorthlandEditor.model.main;
      const width = terrain.width * 2;
      const height = terrain.height * 2;
      const { objectType } = terrain.lanes;
      const water = new RegExp(waterNames, 'i');
      const counted = terrain.names.objects.map((name) => !water.test(name));
      let best = null;
      for (const unit of script.units) {
        if (unit.kind !== 'building') continue;
        let count = 0;
        for (let hy = Math.max(0, unit.hy - reach.y); hy <= Math.min(height - 1, unit.hy + reach.y); hy++)
          for (let hx = Math.max(0, unit.hx - reach.x); hx <= Math.min(width - 1, unit.hx + reach.x); hx++)
            if (counted[objectType[hy * width + hx]] === true) count++;
        if (best === null || count > best.count) best = { count, fx: unit.hx / width, fy: unit.hy / height };
      }
      return best;
    },
    { reach: MOVES.woodsNodes, waterNames: MOVES.waterObjectNames },
  );
  if (spot === null) throw new Error('the map has no building');
  const minimap = await page.locator('.editor-minimap__map').boundingBox();
  if (minimap === null) throw new Error('the minimap is not on the page');
  await page.mouse.click(minimap.x + minimap.width * spot.fx, minimap.y + minimap.height * spot.fy);
  await idle(page);
  await page.waitForTimeout(SETTLE_MS);
}

/** Drags the left button from `from` through `points`, `pauseMs` apart, and lets go. */
async function dragThrough(page, from, points, pauseMs) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await movePointer(page, points, pauseMs);
  await page.mouse.up();
}

/** `count` even steps from `from` to `to`, the end among them. */
function straight(from, to, count) {
  return Array.from({ length: count }, (_, step) => ({
    x: from.x + ((to.x - from.x) * (step + 1)) / count,
    y: from.y + ((to.y - from.y) * (step + 1)) / count,
  }));
}

/** Presses `key` with the keyboard taken from any control, timed to the frame after idle. */
async function timeKey(page, key) {
  await blur(page);
  return timeMoment(page, 'idle', () => page.keyboard.press(key));
}

/**
 * The Objects stage under „Zaznacz” at the strokes' zoom: one unit selected by a click; a rectangle
 * dragged over a few hundred objects; a rectangle of landscape objects alone dragged a few nodes, deleted
 * and undone; „Gumka” dragged across the densest part of the view and undone.
 */
async function objectRows(context) {
  const { page } = context;
  await openSettled(context, 'the object moves', MOVES.objectsZoom);
  await timeKey(page, '2');
  await page.keyboard.press('q');
  await idle(page);
  const { NO_OBJECT } = await import('../../../packages/editor/dist/model/index.js');
  await jumpToWoodedBuilding(page);
  const view = await viewBox(page);
  const things = await shownThings(page, MOVES.edgeMarginPx, NO_OBJECT);
  const rows = [];
  const selected = () =>
    page.evaluate(() => document.querySelector('.editor-objects__select[data-selected]') !== null);
  // Esc lets a selection go; with none it would put the tool away.
  const deselect = async () => {
    if (!(await selected())) return;
    await blur(page);
    await page.keyboard.press('Escape');
    await idle(page);
  };

  const buildings = things.units
    .filter((unit) => unit.kind === 'building')
    .sort((a, b) => Math.hypot(a.x - view.x, a.y - view.y) - Math.hypot(b.x - view.x, b.y - view.y));
  const building = buildings[0];
  if (building === undefined) throw new Error('the view shows no building to select');
  let selectedOne = true;
  rows.push(
    await measureMoments('select one building', MOVES.repeats, async () => {
      await deselect();
      await page.mouse.move(building.x, building.y);
      const sample = await timeMoment(page, 'idle', () => page.mouse.click(building.x, building.y));
      selectedOne &&= await selected();
      return sample;
    }),
  );
  rows.at(-1).valid &&= selectedOne;

  const wide = boxOf(things, view, MOVES.wideBoxPx, MOVES.wideThings, () => true);
  await deselect();
  rows.push({
    ...(await measureDrag(
      context,
      'rectangle over a few hundred objects',
      ['pointermove'],
      () => dragThrough(page, wide.from, straight(wide.from, wide.to, MOVES.dragMoves), MOVES.movePauseMs),
      { idleAfter: true },
    )),
    things: wide.objects.length + wide.units.length,
  });
  rows.at(-1).valid &&= await selected();

  // A rectangle of objects alone, moved east onto ground a Delete clears first: its objects stood on
  // ground they take, so the moved ones land where they may.
  const nodePx = MOVES.objectsZoom * MOVES.nodeStepPx;
  const shiftPx = MOVES.moveNodes * nodePx;
  // That ground: a strip east of the rectangle, and a band a node high above and below it, where a row
  // of the rectangle's nodes runs on lifted out of it.
  const clearingOf = (box) => [
    {
      from: { x: box.to.x + EDGE_PX, y: box.from.y - nodePx },
      to: { x: box.to.x + shiftPx + 2 * nodePx, y: box.to.y + nodePx },
    },
    {
      from: { x: box.from.x - nodePx, y: box.from.y - nodePx },
      to: { x: box.to.x, y: box.from.y - EDGE_PX },
    },
    { from: { x: box.from.x - nodePx, y: box.to.y + EDGE_PX }, to: { x: box.to.x, y: box.to.y + nodePx } },
  ];
  const chosen = boxOf(things, view, MOVES.smallBoxPx, MOVES.smallThings, (box) => {
    const strip = clearingOf(box)[0];
    const around = {
      from: { x: box.from.x - MOVES.unitClearancePx, y: box.from.y - MOVES.unitClearancePx },
      to: { x: strip.to.x + MOVES.unitClearancePx, y: strip.to.y + MOVES.unitClearancePx },
    };
    return inBox(things.units, around).length === 0 && inBox(things.objects, strip).length > 0;
  });
  const small = clearOfEdges(chosen, things.objects);
  await deselect();
  for (const [at, band] of clearingOf(small).entries()) {
    // Shift adds each rectangle after the first to the selection.
    if (at > 0) await page.keyboard.down('Shift');
    await dragThrough(page, band.from, [band.to], 0);
    if (at > 0) await page.keyboard.up('Shift');
  }
  await idle(page);
  await blur(page);
  await page.keyboard.press('Delete');
  await idle(page);
  await dragThrough(page, small.from, [small.to], 0);
  await idle(page);
  // The press grabs the object drawn front-most under it, which must be a selected one: of the middle
  // third's objects, the one highest up the box, which only selected ones stand in front of.
  const third = (small.to.x - small.from.x) / 3;
  const grip = small.objects
    .filter((object) => object.x >= small.from.x + third && object.x <= small.to.x - third)
    .sort((a, b) => a.y - b.y)[0];
  if (grip === undefined) throw new Error('the moved rectangle holds no object in its middle');
  const target = { x: grip.x + shiftPx, y: grip.y };
  // Round a loop about the target, so the ghost crosses nodes on every move, and onto it at the end.
  const wander = [...loopPoints(target, shiftPx, shiftPx, MOVES.dragMoves - 1), target];
  await markStep(page);
  rows.push({
    ...(await measureDrag(
      context,
      'drag of a few dozen objects',
      ['pointermove'],
      () => dragThrough(page, grip, wander, MOVES.movePauseMs),
      { idleAfter: true },
    )),
    things: small.objects.length,
  });
  rows.at(-1).valid &&= await stepped(page);
  // The moved objects, selected again before each Delete: a removal lets the selection go.
  const shifted = (point) => ({ x: point.x + shiftPx, y: point.y });
  const deletes = [];
  const undos = [];
  for (let at = 0; at < MOVES.repeats; at++) {
    await deselect();
    await dragThrough(page, shifted(small.from), [shifted(small.to)], 0);
    await idle(page);
    await markStep(page);
    deletes.push(await timeKey(page, 'Delete'));
    const deleted = await stepped(page);
    undos.push(await timeKey(page, 'Control+z'));
    if (!deleted) throw new Error('Delete took nothing off the map');
  }
  rows.push(momentRow('delete a few dozen objects', deletes));
  rows.push(momentRow('undo their delete', undos));
  // The move and the strip's Delete taken back.
  await timeKey(page, 'Control+z');
  await timeKey(page, 'Control+z');
  await deselect();

  await page.keyboard.press('e');
  await blur(page);
  await markStep(page);
  rows.push(
    await measureDrag(
      context,
      'eraser across the densest objects',
      ['pointermove'],
      () => dragThrough(page, wide.from, straight(wide.from, wide.to, MOVES.dragMoves), MOVES.movePauseMs),
      { idleAfter: true },
    ),
  );
  rows.at(-1).valid &&= await stepped(page);
  // Undone and redone, so the undo has samples past its first; undone at the end.
  const eraserUndos = [];
  for (let at = 0; at < MOVES.repeats; at++) {
    eraserUndos.push(await timeKey(page, 'Control+z'));
    if (at < MOVES.repeats - 1) await timeKey(page, 'Control+y');
  }
  rows.push(momentRow('undo the eraser', eraserUndos));
  await page.screenshot({ path: resolve(context.output, 'moves-objects.png') });
  return rows;
}

/** The page points of nodes `(hx, hy)` of the view's middle node shifted by each `[dx, dy]` nodes. */
function aroundMiddle(page, shifts) {
  return page.evaluate((shifts) => {
    const { model, clientAt } = window.__opennorthlandEditor;
    const box = document.querySelector('.editor-view').getBoundingClientRect();
    const origin = clientAt(0, 0);
    const across = (clientAt(2, 0).x - origin.x) / 2;
    const down = (clientAt(0, 2).y - origin.y) / 2;
    const { width, height } = model.main.terrain;
    // An even row, so a shift by an even count of rows keeps the cells' stagger.
    const hx = Math.round((box.left + box.width / 2 - origin.x) / across);
    const hy = 2 * Math.round((box.top + box.height / 2 - origin.y) / down / 2);
    return shifts.map(([dx, dy]) => {
      const at = {
        hx: Math.min(2 * width - 1, Math.max(0, hx + dx)),
        hy: Math.min(2 * height - 1, Math.max(0, hy + dy)),
      };
      return clientAt(at.hx, at.hy);
    });
  }, shifts);
}

/** Clicks the primary button of an editor question when one shows; whether one did. */
async function answerQuestion(page) {
  const primary = page.locator('.editor-dialog .on-button--primary');
  if ((await primary.count()) === 0) return false;
  return primary
    .first()
    .click()
    .then(() => true);
}

/**
 * The Terrain stage's „Zaznacz” at the farthest zoom: a rectangle of `MOVES.regionCells` cells a side
 * dragged over the view's middle, its Ctrl+C, and its paste `MOVES.pasteShiftNodes` nodes east and the
 * paste's Ctrl+Z, each to the frame after idle. Where the paste takes units off the map, the question
 * it asks is answered, and the paste is timed from that click.
 */
async function terrainRows(context) {
  const { page } = context;
  const { EDITOR_ZOOM_RANGE } = await appModule('editor/view/camera.js');
  await openSettled(context, 'the terrain moves', EDITOR_ZOOM_RANGE.min);
  await blur(page);
  await page.keyboard.press('s');
  // A rectangle of cells, two nodes a cell, about the view's middle.
  const half = MOVES.regionCells;
  const [from, to, drop] = await aroundMiddle(page, [
    [-half, -half],
    [half, half],
    [MOVES.pasteShiftNodes, 0],
  ]);
  const view = await viewBox(page);
  const fits = [from, to].every(
    (point) =>
      point.x > view.left &&
      point.x < view.left + view.width &&
      point.y > view.top &&
      point.y < view.top + view.height,
  );
  if (!fits)
    throw new Error(`a region of ${MOVES.regionCells} cells does not fit the view at the farthest zoom`);
  const rows = [];
  rows.push(
    await measureDrag(
      context,
      `region of ${MOVES.regionCells} x ${MOVES.regionCells} cells dragged`,
      ['pointermove'],
      () => dragThrough(page, from, straight(from, to, MOVES.dragMoves), MOVES.movePauseMs),
      { idleAfter: true },
    ),
  );
  rows.push(await measureMoments('region copy', MOVES.repeats, () => timeKey(page, 'Control+c')));
  await blur(page);
  await page.keyboard.press('Control+v');
  await page.mouse.move(drop.x, drop.y);
  await page.waitForTimeout(SETTLE_MS);
  let asked = false;
  let pasted = true;
  const pastes = [];
  const undos = [];
  for (let at = 0; at < MOVES.pasteRepeats; at++) {
    await markStep(page);
    let sample = await timeMoment(page, 'idle', () => page.mouse.click(drop.x, drop.y));
    if ((await page.locator('.editor-dialog').count()) > 0) {
      asked = true;
      sample = await timeMoment(page, 'idle', () => answerQuestion(page));
    }
    pasted &&= await stepped(page);
    pastes.push(sample);
    undos.push(await timeKey(page, 'Control+z'));
  }
  rows.push(momentRow(`region paste${asked ? ', its question answered' : ''}`, pastes));
  rows.at(-1).valid &&= pasted;
  rows.push(momentRow('undo the region paste', undos));
  await page.screenshot({ path: resolve(context.output, 'moves-terrain.png') });
  return rows;
}

/** Times each key of `keys` from its event to the next frame, `MOVES.typingPauseMs` apart. */
async function typeKeys(page, keys) {
  const samples = [];
  for (const key of keys) {
    samples.push(await timeMoment(page, 'frame', () => page.keyboard.press(key)));
    await page.waitForTimeout(MOVES.typingPauseMs);
  }
  return samples;
}

/** Each letter of `letters`, a Backspace after each. */
const lettersAndBack = (letters) => [...letters].flatMap((letter) => [letter, 'Backspace']);

/**
 * The panels at 100 %: Gracze, a player's detail opened and its „Nigdy nie umiera” switched; Reguły,
 * the list's search typed in, the longest of its first rules opened, a line added through the picker
 * and removed, and a number typed into one of its slots; Teksty, the map's name typed in and the second
 * language switched; a sub-map added through the map menu, then the view switched to the main map and back.
 */
async function panelRows(context) {
  const { page } = context;
  await openSettled(context, 'the panel moves', 1);
  const rows = [];

  await timeKey(page, '3');
  rows.push(
    await measureMoments('player detail opened', MOVES.repeats, (at) =>
      timeMoment(page, 'idle', () =>
        page.click(`.editor-seat[data-seat="${MOVES.seats[at % MOVES.seats.length]}"]`),
      ),
    ),
  );
  let switched = true;
  rows.push(
    await measureMoments('player switch changed', MOVES.repeats, async () => {
      await markStep(page);
      const sample = await timeMoment(page, 'idle', () => page.click('[data-key="detail.neverDies"]'));
      switched &&= await stepped(page);
      return sample;
    }),
  );
  rows.at(-1).valid &&= switched;

  await blur(page);
  await timeKey(page, '4');
  const search = page.locator('.editor-rules__search input');
  await search.click();
  const searchKeys = await typeKeys(page, lettersAndBack(MOVES.searchLetters));
  rows.push(await measureMoments('rules search, a key', searchKeys.length, async (at) => searchKeys[at]));
  // The longest of the list's first rules, and the longest of them with a line that holds a number,
  // whose slot then types it.
  const ruleIds = await page.evaluate((first) => {
    const linesOf = (rule) => [...(rule.conditions ?? []), ...(rule.actions ?? [])];
    const numbered = (rule) =>
      linesOf(rule).some((line) =>
        Object.entries(line).some(([key, value]) => key !== 'seat' && typeof value === 'number'),
      );
    const rules = window.__opennorthlandEditor.model.main.script.folders
      .flatMap((folder) => folder.rules)
      .slice(0, first)
      .sort((a, b) => linesOf(b).length - linesOf(a).length);
    const longest = rules[0];
    const typed = rules.find(numbered) ?? rules[1] ?? longest;
    return [longest, typed === longest ? (rules[1] ?? longest) : typed].map((rule) => rule.id);
  }, MOVES.firstRules);
  rows.push(
    await measureMoments('rule opened', MOVES.repeats, (at) =>
      timeMoment(page, 'idle', () =>
        page.click(`button.editor-rules__row[data-rule="${ruleIds[at % ruleIds.length]}"]`),
      ),
    ),
  );
  const pickerOpens = [];
  const adds = [];
  const removes = [];
  let edited = true;
  for (let at = 0; at < MOVES.lineRepeats; at++) {
    pickerOpens.push(
      await timeMoment(page, 'idle', () => page.click('.editor-rule__add [data-focus="actions:add"]')),
    );
    await page.locator('.editor-picker__entry').first().click();
    await markStep(page);
    adds.push(await timeMoment(page, 'idle', () => page.click('.editor-dialog .on-button--primary')));
    edited &&= await stepped(page);
    const remove = page.locator('[data-focus^="actions:"][data-focus$=":remove"]').last();
    await remove.locator('xpath=ancestor::li[1]').hover();
    await markStep(page);
    removes.push(await timeMoment(page, 'idle', () => remove.click()));
    edited &&= await stepped(page);
  }
  rows.push(momentRow('line picker opened', pickerOpens));
  rows.push({
    ...momentRow('line added', adds),
    valid: edited,
  });
  rows.push({
    ...momentRow('line removed', removes),
    valid: edited,
  });
  // The first slot of the second rule whose menu types a value.
  await page.click(`button.editor-rules__row[data-rule="${ruleIds[1]}"]`);
  await idle(page);
  const slots = page.locator('.editor-rule__lines button.editor-slot');
  let typed = false;
  for (let at = 0; at < Math.min(MOVES.slotTries, await slots.count()) && !typed; at++) {
    await slots.nth(at).click();
    const input = page.locator('.editor-slot-menu input.editor-slot-menu__input');
    if ((await input.count()) === 0) {
      await page.keyboard.press('Escape');
      continue;
    }
    await input.first().focus();
    await page.keyboard.press('End');
    const slotKeys = await typeKeys(page, lettersAndBack(MOVES.slotDigits));
    rows.push(await measureMoments('rule slot, a key', slotKeys.length, async (at) => slotKeys[at]));
    // Esc leaves the field first and closes the menu after, which would hold the stage keys.
    await page.keyboard.press('Escape');
    if ((await input.count()) > 0) await page.keyboard.press('Escape');
    typed = true;
  }
  if (!typed) context.progress('moves: no slot of the opened rule types a value; its row is left out');

  await blur(page);
  await timeKey(page, '5');
  const name = page.locator('input.editor-textfield.editor-texts__field').first();
  await name.click();
  await page.keyboard.press('End');
  const nameKeys = await typeKeys(page, lettersAndBack(MOVES.searchLetters));
  rows.push(await measureMoments('map name, a key', nameKeys.length, async (at) => nameKeys[at]));
  await page.keyboard.press('Escape');
  await blur(page);
  if ((await page.locator('.editor-texts__langbar[data-has-optional]').count()) > 0) {
    rows.push(
      await measureMoments('second language switched', MOVES.repeats, async (at) => {
        await page.click('button.editor-texts__langpick');
        const choices = page.locator('button.editor-texts__langchoice');
        return timeMoment(page, 'idle', () => choices.nth(at % 2).click());
      }),
    );
  } else context.progress('moves: the map has no second language; its row is left out');

  // A sub-map through the top bar's map menu: its add opens the new sub-map; the menu then switches.
  await blur(page);
  await page.click('button.editor-top__scope');
  await page.click('button.editor-scope__add');
  await page.click('.editor-dialog .on-button--primary');
  await idle(page);
  const scopes = [];
  for (let at = 0; at < MOVES.scopeRepeats; at++) {
    await page.click('button.editor-top__scope');
    // The main map first, then the sub-map, by turns.
    scopes.push(
      await timeMoment(page, 'scope', () =>
        page
          .locator('button.editor-scope__item')
          .nth(at % 2)
          .click(),
      ),
    );
  }
  rows.push(momentRow('sub-map and main map switched', scopes));
  await page.screenshot({ path: resolve(context.output, 'moves-panels.png') });
  return rows;
}

/** The groups of the `moves` part by name, each a page opened once for its rows. */
const GROUPS = { view: viewRows, objects: objectRows, terrain: terrainRows, panels: panelRows };

/** Each row of the `moves` part's `groups`. A group that fails gives a row that says so, invalid, and
 *  the next group runs. */
export async function measureMoves(context, groups) {
  sessions.set(context.page, context.cdp);
  const rows = [];
  for (const name of groups) {
    let groupRows;
    await context.calm(`moves ${name}`);
    try {
      groupRows = await GROUPS[name](context);
    } catch (error) {
      context.progress(`moves ${name} failed: ${error.message}`);
      await context.page
        .screenshot({ path: resolve(context.output, `moves-${name}-failed.png`) })
        .catch(() => {});
      groupRows = [{ name: `${name} failed: ${error.message.split('\n')[0]}`, kind: 'failed', valid: false }];
    }
    for (const row of groupRows)
      context.progress(
        `moves ${row.name}: median ${fixed(row.medianMs, 1)} ms, p95 ${fixed(row.p95Ms, 1)} ms${row.kind === 'drag' ? `, ${fixed(row.perMoveMs, 1)} ms busy an event, ${fixed(row.perFrameMs, 1)} a frame, RAF p95 ${fixed(row.rafP95Ms, 1)} ms` : `, ${fixed(row.perMoveMs, 1)} ms busy`}, longest task ${fixed(row.longestTaskMs, 0)} ms`,
      );
    rows.push(...groupRows);
  }
  return rows;
}

/** The `moves` part's table in `report.md`. */
export function moveRows(report) {
  if (!report.moves) return [];
  const yes = (valid) => (valid ? 'yes' : 'no');
  return [
    `Moves: a click, key or edit row ("moment") is timed from its event to the frame after the editor is idle, the first sample left out. A drag, wheel or hover row ("drag") times each pointer event on the page thread from a capture listener to the end of its handlers (median, p95, slowest), and to the next task after it ("with frame"); "busy" is the page thread's task ms, every task counted, per event (a moment's median over its samples) and per frame; "alloc" the page's JS heap allocation per event and "GC" its collections' pauses over the drag, from V8's GC trace events; "to idle" runs from the release.`,
    '',
    '| move | kind | samples | median ms | p95 | max | with frame p95 | busy ms per event | per frame | alloc KB per event | GC ms | RAF p95 | longest task | to idle | valid |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...report.moves.map(
      (row) =>
        `| ${row.name} | ${row.kind} | ${row.moves} | ${fixed(row.medianMs, 1)} | ${fixed(row.p95Ms, 1)} | ${fixed(row.maxMs, 1)} | ${fixed(row.withFrameP95Ms, 1)} | ${fixed(row.perMoveMs, 2)} | ${fixed(row.perFrameMs, 2)} | ${fixed(row.allocatedKbPerMove, 1)} | ${fixed(row.gc?.gcMs, 1)} | ${fixed(row.rafP95Ms, 1)} | ${fixed(row.longestTaskMs, 0)} | ${fixed(row.toIdleMs, 0)} | ${yes(row.valid)} |`,
    ),
    '',
  ];
}
