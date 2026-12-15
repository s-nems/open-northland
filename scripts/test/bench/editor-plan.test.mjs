import assert from 'node:assert/strict';
import test from 'node:test';
import {
  diagonalPath,
  dragSummary,
  GC_MARK_CATEGORY,
  GC_TRACE_MARK,
  gcSpan,
  MOVE_GROUPS,
  mirrorTerrain,
  mirrorUnits,
  momentSummary,
  PARTS,
  parseCpuThrottle,
  parseLoadWait,
  parseMapSize,
  parseMoveGroups,
  parseOpenTimeout,
  parseParts,
  parseProfileParts,
  parseWindows,
  settleBreakdown,
  settleSummary,
  settleWindow,
  strokePath,
  strokeSummary,
  summaryOf,
  UNIT_EDIT,
  unitEditSummary,
  unitOffset,
  WINDOWS,
} from '../../bench/browser/editor-plan.mjs';

/** A 2 x 1 cell map's decoded terrain: its node lattice is 4 x 2, with one owned, tinted chest object
 *  on an infinite deposit's node, one fish swarm, one shade exception and one road node of a kind. */
const SOURCE = {
  header: { document: 'terrain', format: 1, map: 'wyspa' },
  width: 2,
  height: 1,
  materials: { names: ['meadow green'], cells: Uint16Array.of(0, 0) },
  ground: { names: ['meadow 01', 'snow 01'], a: Uint16Array.of(0, 1), b: Uint16Array.of(1, 0) },
  transitions: {
    names: ['meadow to snow'],
    layers: [
      { a: Uint16Array.of(1, 0), b: new Uint16Array(2) },
      { a: new Uint16Array(2), b: Uint16Array.of(0, 2) },
    ],
  },
  elevation: Uint8Array.of(10, 20),
  tints: Uint32Array.of(0x808080, 0x7f0000),
  shade: { cells: Uint32Array.of(1), values: Uint8Array.of(90) },
  roughness: { nodes: new Uint32Array(0), values: new Uint8Array(0) },
  roads: {
    nodes: Uint32Array.of(6),
    kinds: { names: ['overlay road earth'], nodes: Uint32Array.of(6), values: Uint16Array.of(0) },
  },
  objects: {
    names: ['chest'],
    nodes: Uint32Array.of(1),
    types: Uint16Array.of(0),
    levels: Uint8Array.of(5),
    owners: { nodes: Uint32Array.of(1), seats: Uint8Array.of(3) },
    tints: { nodes: Uint32Array.of(1), values: Uint32Array.of(0x7f0000) },
    infinite: Uint32Array.of(1),
    chests: [{ hx: 1, hy: 0, contents: 'gold' }],
  },
  fish: [{ hx: 3, hy: 1, count: 4 }],
  picks: { transitions: Uint32Array.of(0) },
};

/** More swarms and chests than the mirrored fixture gets. */
const NO_LIMITS = { fish: 500, chests: 500 };
/** More units and families than the mirrored fixture gets. */
const MOST_ENTRIES = 500;

/** The units of the map's script, linked to each other. */
const SCRIPT = {
  units: [
    { id: 'u1', kind: 'building', hx: 0, hy: 0, seat: 0, house: 'house', level: 0 },
    { id: 'u2', kind: 'person', hx: 1, hy: 1, seat: 0, profession: 'civilian', sex: 'female', home: 'u1' },
    { id: 'u3', kind: 'person', hx: 2, hy: 1, seat: 0, profession: 'civilian' },
  ],
  families: [
    { kind: 'couple', woman: 'u2', man: 'u3' },
    { kind: 'child', child: 'u3', mother: 'u2' },
  ],
};

test('the windows name their targets, and the size defaults to the plan’s large map', () => {
  assert.equal(WINDOWS.wide.targetP95Ms, 20);
  assert.deepEqual(parseMapSize(undefined), { width: 650, height: 650 });
  assert.deepEqual(parseMapSize('1000x800'), { width: 1000, height: 800 });
  assert.equal(parseMapSize('source'), null);
  assert.throws(() => parseMapSize('650'), /WxH or source/);
});

test('an open gives up after three minutes unless the knob names whole seconds', () => {
  assert.equal(parseOpenTimeout(undefined), 180000);
  assert.equal(parseOpenTimeout('600'), 600000);
  assert.throws(() => parseOpenTimeout('1.5'), /whole seconds/);
});

test('a CPU throttle is a rate of 1 or more, none when unset', () => {
  assert.equal(parseCpuThrottle(undefined), 1);
  assert.equal(parseCpuThrottle('4'), 4);
  assert.equal(parseCpuThrottle('2.5'), 2.5);
  for (const text of ['0.5', 'slow']) assert.throws(() => parseCpuThrottle(text), /rate of 1 or more/);
});

test('a load wait is whole seconds, none when unset', () => {
  assert.equal(parseLoadWait(undefined), 0);
  assert.equal(parseLoadWait('600'), 600000);
  for (const text of ['-1', '2.5', 'soon']) assert.throws(() => parseLoadWait(text), /whole seconds/);
});

test('a mirrored map reflects its cell lanes, node sets and objects at each seam', () => {
  const map = mirrorTerrain(SOURCE, 5, 2, NO_LIMITS);
  assert.deepEqual([...map.elevation], [10, 20, 20, 10, 10, 10, 20, 20, 10, 10]);
  assert.deepEqual([...map.ground.a], [0, 1, 1, 0, 0, 0, 1, 1, 0, 0]);
  assert.ok(map.elevation instanceof Uint8Array);
  // Cell 1 reflects onto columns 1 and 2 of both 5-cell rows.
  assert.deepEqual([...map.shade.cells], [1, 2, 6, 7]);
  assert.deepEqual([...map.shade.values], [90, 90, 90, 90]);
  // Node (1, 0) reflects onto columns 1, 6 and 9 of the 10-node rows 0 and 3.
  assert.deepEqual([...map.transitions.layers[0].a], [1, 0, 0, 1, 1, 1, 0, 0, 1, 1]);
  assert.deepEqual([...map.transitions.layers[1].b], [0, 2, 2, 0, 0, 0, 2, 2, 0, 0]);
  assert.deepEqual([...map.tints].slice(0, 5), [0x808080, 0x7f0000, 0x7f0000, 0x808080, 0x808080]);
  assert.ok(map.tints instanceof Uint32Array);
  const objectNodes = [1, 6, 9, 31, 36, 39];
  assert.deepEqual([...map.objects.nodes], objectNodes);
  assert.deepEqual([...map.objects.types], [0, 0, 0, 0, 0, 0]);
  assert.deepEqual([...map.objects.levels], [5, 5, 5, 5, 5, 5]);
  assert.deepEqual([...map.objects.owners.seats], [3, 3, 3, 3, 3, 3]);
  assert.deepEqual([...map.objects.tints.nodes], objectNodes);
  assert.deepEqual([...map.objects.infinite], objectNodes);
  // Each chest stays on its object's node, the chests in node order.
  assert.deepEqual(
    map.objects.chests.map(({ hx, hy }) => hy * 10 + hx),
    objectNodes,
  );
  // Node (2, 1) of the road reflects onto columns 2 and 5 of node rows 1 and 2.
  assert.deepEqual([...map.roads.nodes], [12, 15, 22, 25]);
  assert.deepEqual([...map.roads.kinds.nodes], [12, 15, 22, 25]);
  assert.deepEqual([...map.roads.kinds.values], [0, 0, 0, 0]);
  assert.deepEqual([...map.picks.transitions], [0, 3, 4, 5, 8, 9]);
  assert.deepEqual(
    map.fish.map(({ hx, hy }) => [hx, hy]),
    [
      [3, 1],
      [4, 1],
      [3, 2],
      [4, 2],
    ],
  );
});

test('every mirrored tile copies the units, each link following its own copy', () => {
  const { units, families } = mirrorUnits(SCRIPT, SOURCE, 5, 2, MOST_ENTRIES);
  const at = (id) => {
    const unit = units.find((candidate) => candidate.id === id);
    return [unit?.hx, unit?.hy];
  };
  assert.deepEqual(
    units.filter((unit) => unit.kind === 'building').map(({ hx, hy }) => [hx, hy]),
    [
      [0, 0],
      [7, 0],
      [8, 0],
      [0, 3],
      [7, 3],
      [8, 3],
    ],
  );
  assert.equal(new Set(units.map((unit) => unit.id)).size, units.length);
  const woman = units.find((unit) => unit.sex === 'female' && unit.hx === 6);
  assert.deepEqual(at(woman?.home), [7, 0]);
  assert.deepEqual(
    [at(families[2].woman), at(families[2].man)],
    [
      [6, 1],
      [5, 1],
    ],
  );
  // The last column of tiles cuts the man off, and his family with him.
  assert.equal(families.length, 8);
  assert.deepEqual(Object.keys(families[1]), ['kind', 'child', 'mother']);
});

test('a mirrored map keeps no more fish, chests, units and families than its documents list', () => {
  const map = mirrorTerrain(SOURCE, 5, 2, { fish: 3, chests: 2 });
  assert.deepEqual(
    map.fish.map(({ hx, hy }) => [hx, hy]),
    [
      [3, 1],
      [4, 1],
      [3, 2],
    ],
  );
  assert.equal(map.objects.chests.length, 2);
  const { units, families } = mirrorUnits(SCRIPT, SOURCE, 5, 2, 4);
  assert.equal(units.length, 4);
  assert.equal(families.length, 2);
});

test('the unit edit row leaves the first move out and takes the median of the rest', () => {
  assert.deepEqual(unitEditSummary([900, 120, 100, 180, 140, 160]), {
    moves: 5,
    medianMs: 140,
    minMs: 100,
    maxMs: 180,
  });
  assert.deepEqual(unitEditSummary([900]), { moves: 0, medianMs: null, minMs: null, maxMs: null });
});

test('a unit edit row to new nodes never takes the building where either row took it before', () => {
  const back = Array.from({ length: UNIT_EDIT.moves }, (_, move) => unitOffset('back', move));
  const fresh = Array.from({ length: UNIT_EDIT.moves }, (_, move) => unitOffset('newNodes', move));
  assert.deepEqual(back.slice(0, 2), [UNIT_EDIT.byNodes, 0]);
  assert.equal(new Set([...back, ...fresh]).size, new Set(back).size + fresh.length);
  for (const offset of fresh) assert.equal(Math.abs(offset % UNIT_EDIT.byNodes), 0);
});

test('a stroke path visits one stamp a step, back and forth inside its span', () => {
  // A stamp every 2 vertices at zoom 0.5: 68 px along a row, 38 px down at a turn.
  const path = strokePath({ x: 500, y: 300 }, 2, 0.5, 6, 200);
  assert.deepEqual(path, [
    { x: 568, y: 300 },
    { x: 568, y: 338 },
    { x: 500, y: 338 },
    { x: 432, y: 338 },
    { x: 432, y: 376 },
    { x: 500, y: 376 },
  ]);
});

test('a stroke summary leaves the first stamp out of its quantiles', () => {
  assert.deepEqual(strokeSummary([40, 2, 4, 6], 2000), {
    stamps: 4,
    stampsPerSecond: 2,
    firstMs: 40,
    medianMs: 4,
    p95Ms: 6,
    maxMs: 6,
  });
  assert.equal(strokeSummary([], 2000).medianMs, null);
});

test('the parts of a run are all of them unless some are named, in their order', () => {
  assert.deepEqual(parseParts(undefined), PARTS);
  assert.deepEqual(parseParts('strokes, windows, open'), ['open', 'windows', 'strokes']);
  assert.throws(() => parseParts('stamps'), /ON_BENCH_EDITOR_PARTS/);
  assert.deepEqual(parseProfileParts(undefined), []);
  assert.deepEqual(parseProfileParts('save,undo'), ['undo', 'save']);
  assert.throws(() => parseProfileParts('all'), /ON_BENCH_EDITOR_PROFILE/);
});

test('a timed input summary leaves the first sample out', () => {
  const samples = [900, 20, 40, 30].map((ms, at) => ({
    ms,
    longestTaskMs: at === 0 ? 900 : ms > 30 ? 60 : 0,
  }));
  assert.deepEqual(momentSummary(samples), {
    samples: 3,
    medianMs: 30,
    p95Ms: 40,
    maxMs: 40,
    drawnMedianMs: null,
    longestTaskMs: 60,
    settle: null,
  });
  assert.equal(momentSummary([]).medianMs, null);
});

test("an input's settling counts the worlds and checks that ended in its span, from its start", () => {
  const world = (askedAt, receivedAt) => ({
    kind: 'world',
    askedAt,
    readMs: 4,
    postMs: 1,
    postedAt: askedAt + 5,
    buildMs: 300,
    receivedAt,
    receiveMs: 20,
    showMs: 10,
  });
  const check = (askedAt, answeredAt, opened) => ({ kind: 'check', askedAt, postMs: 2, opened, answeredAt });
  // A world and a check of an earlier input, then the two of this one, which starts at 1000.
  const records = [world(500, 900), check(500, 950, false), world(1010, 1400), check(1250, 1300, true)];
  const settle = settleBreakdown(settleWindow(records, 1000, 1500));
  assert.deepEqual(settle, {
    worlds: 1,
    worldMs: 430,
    readMs: 4,
    postMs: 1,
    buildMs: 300,
    transitMs: 85,
    receiveMs: 20,
    showMs: 10,
    checks: 1,
    checkMs: 300,
    checkPostMs: 2,
    checkOpened: true,
  });
  assert.equal(settleBreakdown(settleWindow(records, 2000, 3000)), null);
  const later = (buildMs) => ({ settle: { ...settle, buildMs, checkOpened: false } });
  const summary = settleSummary([{ settle }, later(500), later(400), {}]);
  assert.equal(summary.samples, 3);
  assert.equal(summary.buildMs, 400);
  assert.equal(summary.checkOpened, 1);
});

test('the summary flattens every part into keys of numbers, leaving out what was not measured', () => {
  const sample = (ms) => ({ ms, longTasks: 0, longestTaskMs: 0 });
  const summary = summaryOf({
    open: {
      opens: [{ shownMs: 900, idleMs: 1000, longestTaskMs: 120, heapMb: 300 }],
      rebuilds: [
        { ms: 700, heapMb: 310 },
        { ms: 600, heapMb: 320 },
        { ms: 650, heapMb: 330 },
      ],
    },
    reports: [{ name: 'wide', raf: { p95: 17 }, mainThreadMsPerFrame: 4 }],
    unitEdit: { medianMs: null },
    strokes: [
      { name: 'ground, radius 5', stamp: { medianMs: 2, p95Ms: 3 }, raf: { p95: 20 }, endToIdleMs: 50 },
    ],
    stages: [{ stage: 'objects', rounds: [sample(40), sample(30), sample(20), sample(24)] }],
    undo: [
      { name: 'unit move', undo: { medianMs: 10, maxMs: 12, longestTaskMs: 0 }, redo: { medianMs: 11 } },
    ],
    fill: { dialog: sample(30), fill: sample(500), undo: sample(200) },
    check: [
      { name: 'at rest', ...sample(25) },
      { name: 'after a building moved two nodes and back', key: 'after a unit move', ...sample(40) },
    ],
    typing: { medianMs: 8, p95Ms: 16, longestTaskMs: 0 },
    save: [{ name: 'install', ...sample(700) }],
    moves: [{ name: 'minimap drag', medianMs: 0.2, perMoveMs: 6, perFrameMs: 3, rafP95Ms: 17, toIdleMs: 40 }],
  });
  assert.equal(summary['open.first.idle'], 1000);
  assert.equal(summary['open.first.heapMb'], 300);
  assert.equal(summary['open.rebuild.median'], 650);
  assert.equal(summary['open.rebuilt.grownMb'], 30);
  assert.equal(summary['windows.wide.rafP95'], 17);
  assert.equal(summary['strokes.ground-radius-5.stampMedian'], 2);
  assert.equal(summary['stages.objects.cold'], 40);
  assert.equal(summary['stages.objects.warm'], 24);
  assert.equal(summary['undo.unit-move.redo.median'], 11);
  assert.equal(summary['fill.fill'], 500);
  assert.equal(summary['check.at-rest'], 25);
  assert.equal(summary['check.after-a-unit-move'], 40);
  assert.equal(summary['typing.p95'], 16);
  assert.equal(summary['save.install'], 700);
  assert.equal(summary['moves.minimap-drag.perMove'], 6);
  assert.equal(summary['moves.minimap-drag.toIdle'], 40);
  assert.ok(!('unitEdit.median' in summary));
  assert.ok(Object.values(summary).every((value) => typeof value === 'number'));
});

test('the windows of a run are all of them unless some are named, in their order', () => {
  assert.deepEqual(
    parseWindows(undefined).map(([name]) => name),
    Object.keys(WINDOWS),
  );
  assert.deepEqual(
    parseWindows('panWideHeights, wide').map(([name]) => name),
    ['wide', 'panWideHeights'],
  );
  assert.throws(() => parseWindows('heights'), /ON_BENCH_EDITOR_WINDOWS/);
});

test('a diagonal path ends on its far corner in even steps', () => {
  assert.deepEqual(diagonalPath({ x: 0, y: 0 }, { x: 90, y: 30 }, 3), [
    { x: 30, y: 10 },
    { x: 60, y: 20 },
    { x: 90, y: 30 },
  ]);
});

test('a drag row leaves its first event out of the handler times and spreads the busy time', () => {
  assert.deepEqual(
    dragSummary({ handlerMs: [9, 1, 3, 2], busyMs: 40, intervals: [8, 8, 16, 8, 8], longTasks: [60] }),
    {
      moves: 4,
      medianMs: 2,
      p95Ms: 3,
      maxMs: 3,
      perMoveMs: 10,
      perFrameMs: 8,
      rafP95Ms: 16,
      longestTaskMs: 60,
      toIdleMs: null,
    },
  );
  assert.equal(dragSummary({ handlerMs: [], busyMs: 0, intervals: [], longTasks: [] }).perMoveMs, null);
});

test('the moves groups are all of them unless some are named, in their order', () => {
  assert.deepEqual(parseMoveGroups(undefined), MOVE_GROUPS);
  assert.deepEqual(parseMoveGroups('panels, view'), ['view', 'panels']);
  assert.throws(() => parseMoveGroups('zoom'), /ON_BENCH_EDITOR_MOVES/);
});

test("a span's allocation is the marked page heap's growth between its collections, workers and other pages left out", () => {
  const thread = (pid, tid, name) => ({ ph: 'M', name: 'thread_name', pid, tid, args: { name } });
  const gc = (pid, tid, name, ts, before, after) => ({
    ph: 'X',
    name,
    pid,
    tid,
    ts,
    dur: 2000,
    args: { usedHeapSizeBefore: before, usedHeapSizeAfter: after },
  });
  const mark = { ph: 'I', name: GC_TRACE_MARK, cat: GC_MARK_CATEGORY, pid: 1, tid: 10, ts: 50 };
  const events = [
    thread(1, 10, 'CrRendererMain'),
    thread(1, 20, 'DedicatedWorker thread'),
    // Another tab's renderer, as a browser reached over CDP holds.
    thread(2, 10, 'CrRendererMain'),
    mark,
    gc(1, 10, 'MajorGC', 300, 9000, 2000),
    gc(1, 10, 'MinorGC', 100, 5000, 3000),
    gc(1, 20, 'MinorGC', 200, 90000, 1000),
    gc(2, 10, 'MinorGC', 150, 70000, 60000),
    gc(1, 10, 'V8.GCScavenger', 100, 0, 0),
  ];
  // 1000 to 5000, then 3000 to 9000, then 2000 to the end's 2500.
  assert.deepEqual(gcSpan(events, 1000, 2500), { allocatedBytes: 10500, collections: 2, gcMs: 4 });
  assert.deepEqual(gcSpan([mark], 1000, 800), { allocatedBytes: 0, collections: 0, gcMs: 0 });
  assert.throws(() => gcSpan(events.slice(0, 3), 1000, 800), /no bench-gc-span mark/);
});
