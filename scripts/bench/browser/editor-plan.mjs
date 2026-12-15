/** The windows and the synthetic map of `npm run bench:editor`; pure, so it unit-tests. */
import { quantile } from './gpu-plan.mjs';

/**
 * Every window the run measures, in order: what the view shows, the view bar's layers switched on, whether
 * the view pans, and the editor's design target for its frame intervals. `wide` opens the map at its
 * middle, as the editor does, at the farthest zoom and under a snowfall over the whole map. The `hexes`
 * windows add the hex layers there, at the zoom from which „Zajęte hexy” and the marks draw (`hexes`, the
 * most hexes they draw) and at 100 %; a panning window holds the arrow keys, so the layers draw again
 * as the view leaves what they drew. The `heights` windows pan with „Wysokości” on, at the farthest
 * zoom, where its wash covers the most cells, and at the zoom from which it numbers them (`numbers`).
 * The `labels` windows pan at the farthest zoom „Podpisy” labels at (`labels`, the most things it
 * labels), without it and with it, so the two give its cost. Each is held to the same target.
 */
const HEX_LAYERS = ['walk', 'occupied', 'owners'];
export const WINDOWS = {
  wide: { zoom: 'farthest', weather: 'snow', layers: [], pan: false, targetP95Ms: 20 },
  wideHexes: { zoom: 'farthest', weather: 'snow', layers: ['walk', 'owners'], pan: false, targetP95Ms: 20 },
  takenHexes: { zoom: 'hexes', weather: 'snow', layers: HEX_LAYERS, pan: false, targetP95Ms: 20 },
  closeHexes: { zoom: 1, weather: 'snow', layers: HEX_LAYERS, pan: false, targetP95Ms: 20 },
  panWideHexes: { zoom: 'farthest', weather: 'snow', layers: ['walk', 'owners'], pan: true, targetP95Ms: 20 },
  panTakenHexes: { zoom: 'hexes', weather: 'snow', layers: HEX_LAYERS, pan: true, targetP95Ms: 20 },
  panWideHeights: { zoom: 'farthest', weather: 'snow', layers: ['heights'], pan: true, targetP95Ms: 20 },
  panNumberedHeights: { zoom: 'numbers', weather: 'snow', layers: ['heights'], pan: true, targetP95Ms: 20 },
  panLabelZoom: { zoom: 'labels', weather: 'snow', layers: [], pan: true, targetP95Ms: 20 },
  panLabels: { zoom: 'labels', weather: 'snow', layers: ['labels'], pan: true, targetP95Ms: 20 },
};

/** `ON_BENCH_EDITOR_WINDOWS`: the windows to measure, comma-separated, as `[name, window]` pairs in the
 *  run's order; every window when unset. */
export function parseWindows(text) {
  const names = Object.keys(WINDOWS);
  if (text === undefined || text === '') return Object.entries(WINDOWS);
  const asked = text.split(',').map((name) => name.trim());
  const unknown = asked.filter((name) => !names.includes(name));
  if (unknown.length > 0)
    throw new Error(`ON_BENCH_EDITOR_WINDOWS takes ${names.join(', ')}, not '${unknown.join(', ')}'`);
  return Object.entries(WINDOWS).filter(([name]) => asked.includes(name));
}

/**
 * The unit edit rows: the map's first building moved `moves` times, each timed from the edit to the
 * frame that draws the rebuilt world, against the editor's design target for the median. The first
 * move is not counted: its build makes the worker's code hot. `back` moves it `byNodes` east and back,
 * documents the world worker has kept a world of after the first move; `newNodes` moves it to nodes it
 * stood on in no world before ({@link unitOffset}), so each move pays a whole build.
 */
export const UNIT_EDIT = { moves: 7, byNodes: 2, targetMs: 300 };

/** The unit edit rows' names in `report.md`, by the kind of moves. */
export const UNIT_ROWS = {
  back: 'a building moved two nodes and back, to worlds the worker kept',
  newNodes: 'a building moved to new nodes, each a whole build',
};

/**
 * Where the `move`th move (0-based) of `kind` puts the building, in nodes east of where the map stood
 * it. `back` takes it `byNodes` east and back. `newNodes` takes it ever farther west and east by
 * turns (-2, 4, -4, 6, -6, ...), never back to a node a move of either kind took it to.
 */
export function unitOffset(kind, move) {
  const { byNodes } = UNIT_EDIT;
  if (kind === 'back') return move % 2 === 0 ? byNodes : 0;
  const steps = Math.floor((move + 1) / 2) + 1;
  return (move % 2 === 0 ? -1 : 1) * steps * byNodes;
}

/** The row's numbers of the moves' times in ms, the first left out. */
export function unitEditSummary(times) {
  const counted = times.slice(1);
  return {
    moves: counted.length,
    medianMs: quantile(counted, 0.5),
    minMs: counted.length === 0 ? null : Math.min(...counted),
    maxMs: counted.length === 0 ? null : Math.max(...counted),
  };
}

/**
 * The stroke rows: a drag of `stamps` stamps over `dragMs` at the map's middle, a tool by its key and a
 * brush width in cells, the widths of radius 5 and of the widest brush; „Droga” by its width in nodes,
 * the widest. A stamp is held to the editor's design target for its page-thread time, and the drag's
 * frame intervals to the design p95. The drag goes back and forth across `spanPx` of the view at zoom
 * `zoom`. A row that `keeps` its stroke leaves it for the rows after it: the wide ground stroke lays
 * land under the height and water rows, so they measure the same ground whatever the map holds there.
 * A `diagonal` row drags from corner to corner of the view instead, so its stroke's box is as large as
 * a stroke's gets and its end pays what is done over that box. A `swatch` row picks that place of the
 * tint palette first. The `area` row drags a weather area, which changes the map once, at its end. A row
 * with `layers` switches those view bar layers on for its drag, so each stamp pays their redraw.
 */
export const STROKE = {
  stamps: 30,
  dragMs: 2000,
  zoom: 0.3,
  spanPx: 600,
  targetStampMs: 8,
  targetP95Ms: 33,
  rows: [
    { name: 'ground, radius 5', key: 'b', size: 11, keeps: false },
    { name: 'ground, radius 12, flat layer', key: 'b', size: 25, keeps: false, layers: ['flat'] },
    { name: 'ground, radius 12', key: 'b', size: 25, keeps: true },
    { name: 'height, radius 5', key: 'r', size: 11, keeps: false },
    { name: 'height, radius 12', key: 'r', size: 25, keeps: false },
    { name: 'water, radius 5', key: 'w', size: 11, keeps: false },
    { name: 'height, radius 5, long diagonal', key: 'r', size: 11, keeps: false, diagonal: true },
    { name: 'tint, radius 5', key: 'c', size: 11, keeps: false, swatch: 40 },
    { name: 'tint, radius 12', key: 'c', size: 25, keeps: false, swatch: 40 },
    { name: 'road, width 3', key: 'a', roadWidth: 3, keeps: false },
    { name: 'weather area', key: 'k', keeps: false, area: true, diagonal: true },
  ],
};

/** World px of a cell's width and of a row's step at zoom 1, the map's projection. */
const CELL_PX = 68;
const ROW_PX = 38;

/**
 * The client points a drag visits after its press at `start`, one stamp apart: `spacing` vertices
 * along a row, back and forth inside `spanPx`, stepping `spacing` rows down at each turn. The
 * ground's lift moves the vertex under a point, so a step may now and then give no stamp or two.
 */
export function strokePath(start, spacing, zoom, stamps, spanPx) {
  const stepX = spacing * CELL_PX * zoom;
  const stepY = spacing * ROW_PX * zoom;
  const points = [];
  let { x, y } = start;
  let direction = 1;
  while (points.length < stamps) {
    const next = x + direction * stepX;
    if (Math.abs(next - start.x) > spanPx / 2) {
      y += stepY;
      direction = -direction;
    } else x = next;
    points.push({ x, y });
  }
  return points;
}

/** The client points of a drag from `from` to `to` in `stamps` even steps, the end among them. */
export function diagonalPath(from, to, stamps) {
  return Array.from({ length: stamps }, (_, step) => ({
    x: from.x + ((to.x - from.x) * (step + 1)) / stamps,
    y: from.y + ((to.y - from.y) * (step + 1)) / stamps,
  }));
}

/** A stroke row's numbers: the stamps a second the drag gave, and the p50, p95 and worst of the
 *  stamps' page-thread ms, the first stamp left out, which makes the edit's buffers. */
export function strokeSummary(stampMs, dragMs) {
  const counted = stampMs.slice(1);
  return {
    stamps: stampMs.length,
    stampsPerSecond: dragMs > 0 ? (stampMs.length * 1000) / dragMs : null,
    firstMs: stampMs[0] ?? null,
    medianMs: quantile(counted, 0.5),
    p95Ms: quantile(counted, 0.95),
    maxMs: counted.length === 0 ? null : Math.max(...counted),
  };
}

/** The placing row: clicks of „Postaw” on free nodes over the view, each placing one object; a click's
 *  main-thread time from the press, which places, to the next task, held to `targetMs`. A pass of `tries`
 *  clicks that places too few moves the view on, holding `moveKey` for `moveMs`, at most `moves` times:
 *  the middle of a mirrored 1000 x 1000 map is open water. */
export const PLACING = {
  clicks: 12,
  tries: 200,
  spacingPx: 37,
  settleMs: 50,
  targetMs: 8,
  moves: 3,
  moveKey: 'ArrowUp',
  moveMs: 2500,
};

/** The row's numbers of the clicks' times in ms, the first left out. */
export function placingSummary(times) {
  const counted = times.slice(1);
  return {
    clicks: counted.length,
    medianMs: quantile(counted, 0.5),
    maxMs: counted.length === 0 ? null : Math.max(...counted),
  };
}

/** A panning window holds one arrow key this long, then the other, so the view stays over the map. */
export const PAN_LEG_MS = 1500;
export const PAN_KEYS = ['ArrowRight', 'ArrowLeft'];

/** The `open` part: the map opened `opens` times, each from a navigation to the editor's first idle
 *  frame, the first paying the editor's code and the map's first read; then the last page's view built
 *  anew `rebuilds` times in place, as a resize builds it, so a view a rebuild leaves behind grows the heap. */
export const OPEN = { opens: 2, rebuilds: 3 };

/** The `stages` part: every stage opened by its digit in working order and the first opened again, in
 *  this many rounds; the first round is cold, the median of the rest warm. A switch waits on a frame or
 *  two, so one warm sample moves by the frame's phase. */
export const STAGE_ROUNDS = 6;

/** The `undo` part: each row's edit made once, then undone and redone `repeats` times, the first of each
 *  left out. A brush row drags `stamps` stamps of its tool at radius 12 over `dragMs`. */
export const UNDO = {
  repeats: 6,
  stamps: 20,
  dragMs: 1500,
  rows: [
    { name: 'ground stroke, radius 12', key: 'b', size: 25 },
    { name: 'raise stroke, radius 12', key: 'r', size: 25 },
    { name: 'unit move', unit: true },
  ],
};

/** The `check` part opens „Sprawdzenie” this many times in each row. */
export const CHECK_REPEATS = 3;

/** The `check` part's rows: at rest, and right after a unit move of {@link unitOffset}'s `moves`.
 *  A row's `key`, where it has one, names it in the summary, which runs compare by. */
export const CHECK_ROWS = [
  { name: 'at rest' },
  { name: 'after a building moved two nodes and back', key: 'after a unit move', moves: 'back' },
  { name: 'after a building moved to new nodes', moves: 'newNodes' },
];

/** The `typing` part: each of `letters` typed into the Objects stage's search and Backspace after it,
 *  so every other key draws the whole catalogue; `pauseMs` between keys, a typist's pace. */
export const TYPING = { letters: 'aeiorstnldkmpbcguwyz', pauseMs: 150 };

/** A timed input's numbers over repeated samples (ms), the first left out: the median, p95, slowest,
 *  the median until the view was drawn without the rebuilt world, and the longest page-thread task any
 *  sample held. */
export function momentSummary(samples) {
  const counted = samples.slice(1);
  const times = counted.map((sample) => sample.ms);
  return {
    samples: counted.length,
    medianMs: quantile(times, 0.5),
    p95Ms: quantile(times, 0.95),
    maxMs: times.length === 0 ? null : Math.max(...times),
    drawnMedianMs: quantile(
      counted.flatMap((sample) => (sample.drawnMs === undefined ? [] : [sample.drawnMs])),
      0.5,
    ),
    longestTaskMs: counted.length === 0 ? null : Math.max(...counted.map((sample) => sample.longestTaskMs)),
    settle: settleSummary(counted),
  };
}

/**
 * Where one input's settling went, from the world builds and map checks the page timed while it settled
 * (the debug handle's `settleTimings`, ms from the input): the worlds built, the ms until the last was
 * handed to the view, and summed over them the page's ms reading the documents, posting the request,
 * reading the answer and handing the world over, the worker's build, and the rest between post and
 * answer ("transit": both copies, the hops and the page's tasks in the way); the checks answered, the ms
 * until the last answer, their posts' page ms and whether one started its worker. Null without either.
 */
export function settleBreakdown(records) {
  const worlds = records.filter((record) => record.kind === 'world');
  const checks = records.filter((record) => record.kind === 'check');
  if (worlds.length === 0 && checks.length === 0) return null;
  const sum = (list, value) => list.reduce((total, record) => total + value(record), 0);
  const last = (list, end) => (list.length === 0 ? null : Math.max(...list.map(end)));
  return {
    worlds: worlds.length,
    worldMs: last(worlds, (world) => world.receivedAt + world.receiveMs + world.showMs),
    readMs: sum(worlds, (world) => world.readMs),
    postMs: sum(worlds, (world) => world.postMs),
    buildMs: sum(worlds, (world) => world.buildMs),
    transitMs: sum(worlds, (world) => world.receivedAt - world.postedAt - world.buildMs),
    receiveMs: sum(worlds, (world) => world.receiveMs),
    showMs: sum(worlds, (world) => world.showMs),
    checks: checks.length,
    checkMs: last(checks, (check) => check.answeredAt),
    checkPostMs: sum(checks, (check) => check.postMs),
    checkOpened: checks.some((check) => check.opened),
  };
}

/** The page's settle `records` (page clock) that ended from `from` to `to`, their times made ms from
 *  `from`: a world by when it reached the page, a check by its answer. */
export function settleWindow(records, from, to) {
  const shift = (at) => at - from;
  return records.flatMap((record) => {
    const end = record.kind === 'world' ? record.receivedAt : record.answeredAt;
    if (end < from || end > to) return [];
    return [
      record.kind === 'world'
        ? {
            ...record,
            askedAt: shift(record.askedAt),
            postedAt: shift(record.postedAt),
            receivedAt: shift(record.receivedAt),
          }
        : { ...record, askedAt: shift(record.askedAt), answeredAt: shift(record.answeredAt) },
    ];
  });
}

/** The numeric fields of {@link settleBreakdown}, which {@link settleSummary} takes the median of. */
const SETTLE_FIELDS = [
  'worlds',
  'worldMs',
  'readMs',
  'postMs',
  'buildMs',
  'transitMs',
  'receiveMs',
  'showMs',
  'checks',
  'checkMs',
  'checkPostMs',
];

/** The median of each field of the samples' `settle` breakdowns, and how many checks started their
 *  worker; null when no sample has one. */
export function settleSummary(samples) {
  const settled = samples.flatMap((sample) => (sample.settle ? [sample.settle] : []));
  if (settled.length === 0) return null;
  const out = { samples: settled.length, checkOpened: settled.filter((s) => s.checkOpened).length };
  for (const field of SETTLE_FIELDS)
    out[field] = quantile(
      settled.flatMap((settle) => (settle[field] === null ? [] : [settle[field]])),
      0.5,
    );
  return out;
}

/**
 * The `moves` part: each click, key or edit timed `repeats` times; the wheel turned a notch of
 * `wheelDeltaPx` (one notch zooms by `wheelStep`) every `wheelPauseMs`, as far as the zoom range
 * goes each way; a drag of `dragMoves` pointer moves `movePauseMs` apart; a hover of `hoverMoves` moves
 * over `hoverMs` with the hex layers off and on.
 */
export const MOVES = {
  repeats: 5,
  wheelDeltaPx: 100,
  wheelStep: 1.1,
  wheelPauseMs: 150,
  dragMoves: 30,
  movePauseMs: 33,
  hoverMoves: 120,
  hoverMs: 2000,
  hexLayers: ['walk', 'occupied', 'owners'],
  /** The Objects stage's zoom, the strokes' own; a rectangle over `wideThings` objects or more, one of
   *  `smallThings` objects alone moved `moveNodes` nodes, no unit within `unitClearancePx` of it; each
   *  the smallest of its size scaled by `boxScales` that holds them where the view holds the most;
   *  candidates `searchStepPx` apart, `edgeMarginPx` inside the view; world px between neighbouring
   *  nodes of a row at zoom 1. */
  objectsZoom: 0.3,
  wideBoxPx: { w: 600, h: 360 },
  wideThings: 300,
  smallBoxPx: { w: 150, h: 90 },
  smallThings: 50,
  boxScales: [0.25, 0.35, 0.5, 0.7, 1],
  unitClearancePx: 40,
  /** The objects of the water, effects and waves among them, which the Objects rows leave out: they
   *  stand on water, where a moved land object may not. */
  waterObjectNames: 'wave|water|^fx ',
  moveNodes: 4,
  searchStepPx: 40,
  edgeMarginPx: 140,
  nodeStepPx: 34,
  /** Nodes each way round a building the view at `objectsZoom` shows, which the rows jump to. */
  woodsNodes: { x: 60, y: 70 },
  /** The Terrain stage's region, cells a side, the most that fits the view beside the stage panel at
   *  the farthest zoom with room to spare, pasted this many nodes east of itself. */
  regionCells: 60,
  pasteShiftNodes: 40,
  pasteRepeats: 3,
  typingPauseMs: 150,
  /** The players whose detail opens by turns. */
  seats: [1, 2],
  searchLetters: 'aeiort',
  /** The longest two of the list's first rules open by turns. */
  firstRules: 12,
  lineRepeats: 3,
  slotTries: 20,
  slotDigits: '123',
  scopeRepeats: 4,
  /** Where the minimap clicks land, as shares of its width and height. */
  minimapClicks: [
    [0.3, 0.3],
    [0.7, 0.3],
    [0.7, 0.7],
    [0.3, 0.7],
  ],
};

/** The groups of rows of the `moves` part, in order, each opening the map once. */
export const MOVE_GROUPS = ['view', 'objects', 'terrain', 'panels'];

/** `ON_BENCH_EDITOR_MOVES`: the groups of the `moves` part to run, comma-separated; all when unset. */
export function parseMoveGroups(text) {
  if (text === undefined || text === '') return MOVE_GROUPS;
  const asked = text.split(',').map((group) => group.trim());
  const unknown = asked.filter((group) => !MOVE_GROUPS.includes(group));
  if (unknown.length > 0)
    throw new Error(`ON_BENCH_EDITOR_MOVES takes ${MOVE_GROUPS.join(', ')}, not '${unknown.join(', ')}'`);
  return MOVE_GROUPS.filter((group) => asked.includes(group));
}

/** A drag or hover row's numbers of the `moves` part: its pointer events' handler ms on the page thread
 *  (p50, p95, slowest, the first left out), the page thread's busy ms per event and per frame, every task counted, the
 *  frame intervals' p95, the longest task, and the ms from the release to the frame after idle. */
export function dragSummary({ handlerMs, busyMs, intervals, longTasks, toIdleMs = null }) {
  const counted = handlerMs.slice(1);
  return {
    moves: handlerMs.length,
    medianMs: quantile(counted, 0.5),
    p95Ms: quantile(counted, 0.95),
    maxMs: counted.length === 0 ? null : Math.max(...counted),
    perMoveMs: handlerMs.length === 0 ? null : busyMs / handlerMs.length,
    perFrameMs: intervals.length === 0 ? null : busyMs / intervals.length,
    rafP95Ms: quantile(intervals, 0.95),
    longestTaskMs: Math.max(0, ...longTasks),
    toIdleMs,
  };
}

/** The parts of a run, in order. */
export const PARTS = [
  'open',
  'windows',
  'unitEdit',
  'strokes',
  'placing',
  'stages',
  'undo',
  'fill',
  'check',
  'typing',
  'save',
  'moves',
];

/** A comma-separated list of parts, each one of {@link PARTS}, in the run's order. */
function partList(text, variable) {
  const asked = text.split(',').map((part) => part.trim());
  const unknown = asked.filter((part) => !PARTS.includes(part));
  if (unknown.length > 0)
    throw new Error(`${variable} takes ${PARTS.join(', ')}, not '${unknown.join(', ')}'`);
  return PARTS.filter((part) => asked.includes(part));
}

/** `ON_BENCH_EDITOR_PARTS`: the parts to run, comma-separated; every part when unset. */
export function parseParts(text) {
  if (text === undefined || text === '') return PARTS;
  return partList(text, 'ON_BENCH_EDITOR_PARTS');
}

/** `ON_BENCH_EDITOR_PROFILE`: the parts whose page thread a CPU profile records; none when unset. */
export function parseProfileParts(text) {
  if (text === undefined || text === '') return [];
  return partList(text, 'ON_BENCH_EDITOR_PROFILE');
}

/** A row's name as a summary key: „ground, radius 5” is `ground-radius-5`. */
export function slug(name) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * The report's headline numbers as one flat map, so two runs diff by key: `part.row.metric`, each in ms
 * unless its name says otherwise, every one lower for a faster editor. A metric a run did not measure is
 * left out.
 */
export function summaryOf(report) {
  const out = {};
  const put = (key, value) => {
    if (typeof value === 'number' && Number.isFinite(value)) out[key] = value;
  };
  const settled = (key, settle) => {
    put(`${key}.worldAt`, settle?.worldMs);
    put(`${key}.worldBuild`, settle?.buildMs);
    put(`${key}.worldTransit`, settle?.transitMs);
    put(`${key}.checkAt`, settle?.checkMs);
  };
  const moment = (key, summary) => {
    put(`${key}.median`, summary?.medianMs);
    put(`${key}.max`, summary?.maxMs);
    put(`${key}.drawnMedian`, summary?.drawnMedianMs);
    put(`${key}.longestTask`, summary?.longestTaskMs);
    settled(key, summary?.settle);
  };
  for (const [at, open] of (report.open?.opens ?? []).entries()) {
    const key = at === 0 ? 'open.first' : `open.again${at}`;
    put(`${key}.idle`, open.idleMs);
    put(`${key}.shown`, open.shownMs);
    put(`${key}.longestTask`, open.longestTaskMs);
  }
  put('open.first.heapMb', report.open?.opens[0]?.heapMb);
  const rebuilds = report.open?.rebuilds ?? [];
  put(
    'open.rebuild.median',
    quantile(
      rebuilds.map((rebuild) => rebuild.ms),
      0.5,
    ),
  );
  // What the rebuilds left on the heap of the open before them.
  const opened = report.open?.opens.at(-1)?.heapMb;
  const rebuilt = rebuilds.at(-1)?.heapMb;
  if (typeof opened === 'number' && typeof rebuilt === 'number')
    put('open.rebuilt.grownMb', rebuilt - opened);
  for (const window of report.reports ?? []) {
    put(`windows.${window.name}.rafP95`, window.raf?.p95);
    put(`windows.${window.name}.mainThreadPerFrame`, window.mainThreadMsPerFrame);
    put(`windows.${window.name}.scriptPerFrame`, window.scriptMsPerFrame);
    put(`windows.${window.name}.allocKbPerFrame`, window.allocatedKbPerFrame);
    put(`windows.${window.name}.gcPerSecond`, window.gcMsPerSecond);
  }
  // Runs compare by these keys: the `back` row reports as `unitEdit`, the `newNodes` row beside it.
  put('unitEdit.median', report.unitEdit?.medianMs);
  settled('unitEdit', report.unitEdit?.settle);
  put('unitEdit.newNodes.median', report.unitEditNewNodes?.medianMs);
  settled('unitEdit.newNodes', report.unitEditNewNodes?.settle);
  for (const stroke of report.strokes ?? []) {
    const key = `strokes.${slug(stroke.name)}`;
    put(`${key}.stampMedian`, stroke.stamp?.medianMs);
    put(`${key}.stampP95`, stroke.stamp?.p95Ms);
    put(`${key}.rafP95`, stroke.raf?.p95);
    put(`${key}.endToIdle`, stroke.endToIdleMs);
  }
  put('placing.median', report.placing?.medianMs);
  for (const stage of report.stages ?? []) {
    const [cold] = stage.rounds;
    put(`stages.${stage.stage}.cold`, cold?.ms);
    put(`stages.${stage.stage}.coldLongestTask`, cold?.longestTaskMs);
    const warm = momentSummary(stage.rounds);
    put(`stages.${stage.stage}.warm`, warm.medianMs);
    put(`stages.${stage.stage}.warmLongestTask`, warm.longestTaskMs);
  }
  for (const row of report.undo ?? []) {
    moment(`undo.${slug(row.name)}.undo`, row.undo);
    moment(`undo.${slug(row.name)}.redo`, row.redo);
  }
  if (report.fill) {
    for (const step of ['dialog', 'fill', 'undo']) {
      put(`fill.${step}`, report.fill[step]?.ms);
      put(`fill.${step}LongestTask`, report.fill[step]?.longestTaskMs);
    }
  }
  for (const row of report.check ?? []) {
    put(`check.${slug(row.key ?? row.name)}`, row.ms);
    put(`check.${slug(row.key ?? row.name)}LongestTask`, row.longestTaskMs);
  }
  if (report.typing) {
    put('typing.median', report.typing.medianMs);
    put('typing.p95', report.typing.p95Ms);
    put('typing.longestTask', report.typing.longestTaskMs);
  }
  for (const save of report.save ?? []) {
    put(`save.${save.name}`, save.ms);
    put(`save.${save.name}LongestTask`, save.longestTaskMs);
  }
  for (const row of report.moves ?? []) {
    const key = `moves.${slug(row.name)}`;
    put(`${key}.median`, row.medianMs);
    put(`${key}.p95`, row.p95Ms);
    put(`${key}.longestTask`, row.longestTaskMs);
    put(`${key}.perMove`, row.perMoveMs);
    put(`${key}.perFrame`, row.perFrameMs);
    put(`${key}.rafP95`, row.rafP95Ms);
    put(`${key}.toIdle`, row.toIdleMs);
    put(`${key}.allocKbPerMove`, row.allocatedKbPerMove);
    put(`${key}.gc`, row.gc?.gcMs);
    settled(key, row.settle);
  }
  return out;
}

/** The large map the editor's design targets are set on, in cells. */
const DEFAULT_SIZE = { width: 650, height: 650 };
/** The half-cell lattice is twice the map in each axis. */
const NODES_PER_CELL = 2;

/** `ON_BENCH_EDITOR_SIZE`: `WxH` cells to mirror the map out to, the default 650x650, or `source` for
 *  the map as it ships. */
export function parseMapSize(text) {
  if (text === undefined || text === '') return DEFAULT_SIZE;
  if (text === 'source') return null;
  const match = /^([1-9]\d*)x([1-9]\d*)$/.exec(text);
  if (match === null) throw new Error(`ON_BENCH_EDITOR_SIZE must be WxH or source, not '${text}'`);
  return { width: Number(match[1]), height: Number(match[2]) };
}

/** A 650 x 650 map opens in seconds; a loaded machine, a dev server or a larger map can take far longer. */
const DEFAULT_OPEN_TIMEOUT_S = 180;
const MS_PER_S = 1000;

/** `ON_BENCH_EDITOR_OPEN_TIMEOUT`: the seconds an open may take before the run gives up, in ms. */
export function parseOpenTimeout(text) {
  if (text === undefined || text === '') return DEFAULT_OPEN_TIMEOUT_S * MS_PER_S;
  const seconds = Number(text);
  if (!Number.isInteger(seconds) || seconds <= 0)
    throw new Error(`ON_BENCH_EDITOR_OPEN_TIMEOUT must be whole seconds, not '${text}'`);
  return seconds * MS_PER_S;
}

/** `ON_BENCH_EDITOR_CPU_THROTTLE`: how many times slower Chromium runs the page thread, a weak machine's
 *  model; 1, as fast as it runs, when unset. */
export function parseCpuThrottle(text) {
  if (text === undefined || text === '') return 1;
  const rate = Number(text);
  if (!Number.isFinite(rate) || rate < 1)
    throw new Error(`ON_BENCH_EDITOR_CPU_THROTTLE must be a rate of 1 or more, not '${text}'`);
  return rate;
}

/** `ON_BENCH_EDITOR_LOAD_WAIT`: the seconds a part or window may wait for the load gate to pass before
 *  it runs anyway, in ms; 0, no wait, when unset. */
export function parseLoadWait(text) {
  if (text === undefined || text === '') return 0;
  const seconds = Number(text);
  if (!Number.isInteger(seconds) || seconds < 0)
    throw new Error(`ON_BENCH_EDITOR_LOAD_WAIT must be whole seconds, not '${text}'`);
  return seconds * MS_PER_S;
}

/** Reflect `x` into `[0, size)` with period `2 * size`, so a seam joins equal values. */
function reflect(x, size) {
  const m = x % (2 * size);
  return m < size ? m : 2 * size - 1 - m;
}

/** The source index each index of a `width x height` grid mirrored from a `sourceWidth x sourceHeight`
 *  one reads. */
function mirroredIndexes(sourceWidth, sourceHeight, width, height) {
  const out = new Uint32Array(width * height);
  for (let y = 0; y < height; y++) {
    const row = reflect(y, sourceHeight) * sourceWidth;
    for (let x = 0; x < width; x++) out[y * width + x] = row + reflect(x, sourceWidth);
  }
  return out;
}

/** A row-major lane read through `from`, in the lane's own typed array. */
function mirroredLane(lane, from) {
  const out = new lane.constructor(from.length);
  for (let i = 0; i < from.length; i++) out[i] = lane[from[i]];
  return out;
}

/** An ascending index set and its value columns read through `from`: every target index whose source
 *  index the set holds, each with that index's values. */
function mirroredSet(indexes, columns, from) {
  const at = new Int32Array((indexes.at(-1) ?? -1) + 1).fill(-1);
  for (let i = 0; i < indexes.length; i++) at[indexes[i]] = i;
  const kept = [];
  const values = columns.map(() => []);
  for (let target = 0; target < from.length; target++) {
    const i = at[from[target]] ?? -1;
    if (i < 0) continue;
    kept.push(target);
    for (const [c, column] of columns.entries()) values[c].push(column[i]);
  }
  return {
    indexes: Uint32Array.from(kept),
    columns: columns.map((column, c) => column.constructor.from(values[c])),
  };
}

/** The node lattice of a `sourceWidth x sourceHeight`-cell map mirrored to `width x height` cells. */
function lattice(sourceWidth, sourceHeight, width, height) {
  return {
    sourceWidth: NODES_PER_CELL * sourceWidth,
    sourceHeight: NODES_PER_CELL * sourceHeight,
    width: NODES_PER_CELL * width,
    height: NODES_PER_CELL * height,
  };
}

/** The `[tile x, tile y]` copies that tile a `width x height` lattice with a `sourceWidth x sourceHeight` one. */
function tiles(sourceWidth, sourceHeight, width, height) {
  const out = [];
  for (let ty = 0; ty * sourceHeight < height; ty++) {
    for (let tx = 0; tx * sourceWidth < width; tx++) out.push([tx, ty]);
  }
  return out;
}

/** Node `(hx, hy)` of the source lattice in tile `(tx, ty)`, mirrored as the lanes are; null past the edge. */
function nodeInTile(hx, hy, [tx, ty], nodes) {
  const x = tx * nodes.sourceWidth + (tx % 2 === 0 ? hx : nodes.sourceWidth - 1 - hx);
  const y = ty * nodes.sourceHeight + (ty % 2 === 0 ? hy : nodes.sourceHeight - 1 - hy);
  return x < nodes.width && y < nodes.height ? { hx: x, hy: y } : null;
}

/** Every copy of the `{ hx, hy }` items in each tile, in tile order, the first `max` of them. */
function pointsInTiles(items, nodes, max) {
  return tiles(nodes.sourceWidth, nodes.sourceHeight, nodes.width, nodes.height)
    .flatMap((tile) =>
      items.flatMap((item) => {
        const at = nodeInTile(item.hx, item.hy, tile, nodes);
        return at === null ? [] : [{ ...item, ...at }];
      }),
    )
    .slice(0, max);
}

/**
 * A decoded terrain document (`decodeTerrain`) mirrored out to `width x height` cells: cell `(x, y)` reads
 * source cell `(reflect(x, W), reflect(y, H))`, so the seams join equal values and the lanes keep a real
 * map's runs. The node sets, the landscape objects, the chests and the fish mirror at node resolution. Of
 * the fish swarms the first `limits.fish` stay and of the chests the first `limits.chests`, the most a
 * terrain document lists; the chests then sort by node, as the document keeps them.
 */
export function mirrorTerrain(source, width, height, limits) {
  const cellsFrom = mirroredIndexes(source.width, source.height, width, height);
  const nodes = lattice(source.width, source.height, width, height);
  const nodesFrom = mirroredIndexes(nodes.sourceWidth, nodes.sourceHeight, nodes.width, nodes.height);
  const cells = (lane) => mirroredLane(lane, cellsFrom);
  const valueSet = (set, key) => {
    const mirrored = mirroredSet(set[key], [set.values], key === 'cells' ? cellsFrom : nodesFrom);
    return { [key]: mirrored.indexes, values: mirrored.columns[0] };
  };
  const nodeSet = (set) => mirroredSet(set, [], nodesFrom).indexes;
  const { ground, transitions, objects, roads } = source;
  const placed = mirroredSet(objects.nodes, [objects.types, objects.levels], nodesFrom);
  const owned = mirroredSet(objects.owners.nodes, [objects.owners.seats], nodesFrom);
  return {
    header: source.header,
    width,
    height,
    materials: { names: source.materials.names, cells: cells(source.materials.cells) },
    ground: { names: ground.names, a: cells(ground.a), b: cells(ground.b) },
    transitions: {
      names: transitions.names,
      layers: transitions.layers.map((layer) => ({ a: cells(layer.a), b: cells(layer.b) })),
    },
    elevation: cells(source.elevation),
    ...(source.tints !== undefined && { tints: cells(source.tints) }),
    shade: valueSet(source.shade, 'cells'),
    roughness: valueSet(source.roughness, 'nodes'),
    roads: {
      nodes: nodeSet(roads.nodes),
      ...(roads.kinds !== undefined && {
        kinds: { names: roads.kinds.names, ...valueSet(roads.kinds, 'nodes') },
      }),
    },
    objects: {
      names: objects.names,
      nodes: placed.indexes,
      types: placed.columns[0],
      levels: placed.columns[1],
      owners: { nodes: owned.indexes, seats: owned.columns[0] },
      ...(objects.tints !== undefined && { tints: valueSet(objects.tints, 'nodes') }),
      ...(objects.infinite !== undefined && { infinite: nodeSet(objects.infinite) }),
      chests: pointsInTiles(objects.chests, nodes, limits.chests).sort((a, b) => a.hy - b.hy || a.hx - b.hx),
    },
    fish: pointsInTiles(source.fish, nodes, limits.fish),
    picks: { transitions: mirroredSet(source.picks.transitions, [], cellsFrom).indexes },
  };
}

/**
 * A script document's units and families copied into every tile of its `source`-sized map mirrored
 * out to `width x height` cells, the first `maxEntries` of each, the most a script lists. Each copy
 * takes the next unit id, and a link follows the copy of its own tile; a link to a unit the last tiles
 * cut off goes with it. Places and weather areas stay where the script puts them: rules name places.
 */
export function mirrorUnits({ units, families }, source, width, height, maxEntries) {
  const nodes = lattice(source.width, source.height, width, height);
  const out = { units: [], families: [] };
  for (const tile of tiles(nodes.sourceWidth, nodes.sourceHeight, nodes.width, nodes.height)) {
    const copyOf = new Map();
    const copies = [];
    for (const unit of units) {
      if (out.units.length + copies.length === maxEntries) break;
      const at = nodeInTile(unit.hx, unit.hy, tile, nodes);
      if (at === null) continue;
      const id = `u${out.units.length + copies.length + 1}`;
      copyOf.set(unit.id, id);
      copies.push({ ...unit, ...at, id });
    }
    for (const copy of copies) {
      for (const role of ['home', 'work']) {
        if (copy[role] === undefined) continue;
        const building = copyOf.get(copy[role]);
        if (building === undefined) delete copy[role];
        else copy[role] = building;
      }
      if (copy.crews !== undefined) {
        const vehicle = copyOf.get(copy.crews.vehicle);
        if (vehicle === undefined) delete copy.crews;
        else copy.crews = { ...copy.crews, vehicle };
      }
      out.units.push(copy);
    }
    // Every field of a family but its kind names a unit.
    for (const { kind, ...members } of families) {
      if (out.families.length === maxEntries) break;
      const copied = Object.entries(members).map(([role, id]) => [role, copyOf.get(id)]);
      if (copied.every(([, id]) => id !== undefined))
        out.families.push({ kind, ...Object.fromEntries(copied) });
    }
  }
  return out;
}

/** The p50, p95 and p99 of `intervals` (ms), their maximum and the count over `budgetMs`. */
export function intervalQuantiles(intervals, budgetMs) {
  return {
    frames: intervals.length,
    p50: quantile(intervals, 0.5),
    p95: quantile(intervals, 0.95),
    p99: quantile(intervals, 0.99),
    max: intervals.length === 0 ? null : Math.max(...intervals),
    overBudget: intervals.filter((ms) => ms > budgetMs).length,
  };
}

/** The trace's name of a renderer's page thread. */
const PAGE_THREAD = 'CrRendererMain';
/** The user timing mark the measured page sets as its GC trace starts, in category
 *  {@link GC_MARK_CATEGORY}: its process is the page's renderer, among every process the trace holds. */
export const GC_TRACE_MARK = 'bench-gc-span';
export const GC_MARK_CATEGORY = 'blink.user_timing';
/** V8's collections that stop the thread they run on: a scavenge and a mark-compact's atomic pause. */
const GC_PAUSES = new Set(['MinorGC', 'MajorGC']);
const MICROSECONDS_PER_MS = 1000;

/**
 * The page thread's JS allocation and collections over a span, from trace `events` with V8's GC events
 * and the heap's used size at the span's start and end: the bytes allocated, as the heap's growth
 * between collections (each collection's size before less the size after the one before, and the end
 * less the last), the collections and their pauses' ms. A collection that freed more than the heap grew
 * since the one before counts no growth. Only the main thread of the renderer that set
 * {@link GC_TRACE_MARK} counts: workers, other isolates, and the browser's other pages are left out.
 */
export function gcSpan(events, startBytes, endBytes) {
  const mark = events.find((event) => event.name === GC_TRACE_MARK && event.cat === GC_MARK_CATEGORY);
  if (mark === undefined) throw new Error(`the GC trace holds no ${GC_TRACE_MARK} mark of the measured page`);
  const pageThreads = new Set(
    events
      .filter(
        (event) =>
          event.ph === 'M' &&
          event.name === 'thread_name' &&
          event.args?.name === PAGE_THREAD &&
          event.pid === mark.pid,
      )
      .map((event) => `${event.pid}:${event.tid}`),
  );
  const pauses = events
    .filter(
      (event) =>
        event.ph === 'X' && GC_PAUSES.has(event.name) && pageThreads.has(`${event.pid}:${event.tid}`),
    )
    .sort((a, b) => a.ts - b.ts);
  let allocatedBytes = 0;
  let after = startBytes;
  for (const pause of pauses) {
    allocatedBytes += Math.max(0, pause.args.usedHeapSizeBefore - after);
    after = pause.args.usedHeapSizeAfter;
  }
  allocatedBytes += Math.max(0, endBytes - after);
  return {
    allocatedBytes,
    collections: pauses.length,
    gcMs: pauses.reduce((total, pause) => total + pause.dur, 0) / MICROSECONDS_PER_MS,
  };
}
