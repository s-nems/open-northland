import { GROUND_WATER, HALF_CELLS_PER_CELL } from '@open-northland/data';
import { groundLatticeOf, groundTable } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { createHistory } from '../../src/history/index.js';
import { IN_SET, type MapModel, NO_OBJECT } from '../../src/model/index.js';
import { SHOALS } from '../../src/objects/assortments/ours.js';
import { DENSITY, DENSITY_FACTORS, GROUND_NAMES } from '../../src/objects/assortments/sowing.js';
import {
  beginScatter,
  drawnAt,
  freeNodes,
  herdSowing,
  kindSowing,
  type LandscapeKind,
  type LandscapeSowing,
  OWN_SOWINGS,
  type ScatterOptions,
  type Sowing,
  type Sown,
  scatterEstimate,
  writeScatter,
} from '../../src/objects/index.js';
import { openGround, uniformGround } from '../support/ground.js';

/** The hand-built map: 20 x 20 cells, meadow in its west half, mountain in its east half, a lake of water
 *  in the middle of its north. */
const SIZE = 20;
const NODES_ACROSS = SIZE * HALF_CELLS_PER_CELL;
const MATERIALS = ['meadow green', 'mountain 3x3', 'water shallow'];
const PATTERNS = ['meadow 01', 'mountain 01', 'water 01'];
const MEADOW = 0;
const MOUNTAIN = 1;
const WATER = 2;
const LAKE = { x0: 7, x1: 12, y0: 2, y1: 6 } as const;
const GROUNDS = groundTable({
  patterns: [
    { editName: 'meadow 01', logicType: 2 },
    { editName: 'mountain 01', logicType: 3 },
    { editName: 'water 01', logicType: 1 },
  ],
  triangleTypes: [
    { type: 1, isWater: true, humanCanWalkOn: false },
    { type: 2, isWater: false, humanCanWalkOn: true },
    { type: 3, isWater: false, humanCanWalkOn: true },
  ],
});
const STEP = { name: { key: 'objects.steps.scatter', params: {} }, stage: 'objects' } as const;
/** Every node of the map, row by row, for a stroke that covers it all. */
const EVERY_NODE = Array.from({ length: NODES_ACROSS * NODES_ACROSS }, (_, node) => ({
  hx: node % NODES_ACROSS,
  hy: Math.floor(node / NODES_ACROSS),
}));
/** A long meadow for a straight drag along its middle row: its size in cells, where the stroke starts in
 *  from the ends, how far apart its stamps fall, the share of the radius the measured band reaches either
 *  side, and how far its density may stray from the sowing's share at the density. */
const LONG = {
  width: 400,
  height: 40,
  sizes: [5, 11, 25],
  from: 60,
  every: 2,
  bandRows: 0.5,
  tolerance: 0.25,
};
/** A scrub to and fro over the long strip's middle: how far either side of it, as a share of the brush's
 *  radius, so the middle never leaves the brush; the sweeps compared with one; the seeds averaged over;
 *  and the nodes either side of the middle counted. */
const SCRUB = { reach: 0.75, sweeps: 4, seeds: 100, half: 2 } as const;
/** A block of the west meadow, clear of the stand and the mountain, `side` nodes wide: `rows` of animals,
 *  as many of road and as many under building walls. */
const VILLAGE = { x0: 2, y0: 30, side: 14, rows: 2, blocks: 3 } as const;
/** A brush wide enough that a stamp at every fifth node covers the map. */
const WIDE = 5;
const STAMP_EVERY = 5;
const DENSEST = 5;
/** Stamps of a stroke across the west half, a node across and two rows down each. */
const DIAGONAL_STEPS = 17;
/** Seeds a node's single draws are read under, enough that every species of a set comes up. */
const SAMPLED_SEEDS = 64;

/** A forest of the editor's design shares: beeches lead, walnuts and firs fill in, a bush now and then; on
 *  meadow, and the snowy kinds on snow. */
const FOREST: LandscapeSowing = {
  sows: 'landscape',
  section: 'plants',
  parts: [
    { weight: 3, kinds: { meadow: ['beech 01', 'beech 02', 'beech 03'], snow: ['snow beech 01'] } },
    { weight: 2, kinds: { meadow: ['walnut 01', 'walnut 02'], snow: ['walnut snow 01'] } },
    { weight: 2, kinds: { meadow: ['fir 01', 'fir 02'], snow: ['fir snow 01'] } },
    { weight: 1, kinds: { meadow: ['bush 01 empty'], snow: ['bush snow 01 empty'] } },
  ],
  share: 0.2,
  clumping: 0.7,
  steepest: 40,
};
/** Palms on meadow and desert sand, in groves. */
const PALMS: LandscapeSowing = {
  sows: 'landscape',
  section: 'plants',
  parts: [{ weight: 1, kinds: { meadow: ['palm 01', 'palm 02'], desert: ['palm 01', 'palm 02'] } }],
  share: 0.12,
  clumping: 0.6,
  steepest: 40,
};

/** Every graphic the forest and the palms name, as a tree that grows on land in three states. */
const KINDS = new Map<string, LandscapeKind>(
  [FOREST, PALMS]
    .flatMap((sowing) => sowing.parts.flatMap((part) => Object.values(part.kinds).flat()))
    .map((name) => [
      name,
      {
        name,
        section: 'plants',
        part: 'trees',
        ground: { anywhere: false, land: true, water: false },
        ownable: false,
        grows: true,
        chest: false,
        highest: 3,
        states: 3,
      },
    ]),
);

/** What sowing reads besides the map, with no building's walls on any node. */
const contentOf = (model: MapModel) => ({
  grounds: GROUNDS,
  kinds: KINDS,
  free: freeNodes(model.main, () => false),
  stands: () => true,
});

/** Numbers 0 up to 1 from `seed`, the same run for the same seed. */
function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 2_147_483_648;
  };
}

/** The hand-built map, with a stand of trees already on it. */
function opened(): MapModel {
  const cells = Array.from({ length: SIZE * SIZE }, (_, cell) => {
    const x = cell % SIZE;
    const y = Math.floor(cell / SIZE);
    if (x >= LAKE.x0 && x <= LAKE.x1 && y >= LAKE.y0 && y <= LAKE.y1) return WATER;
    return x < SIZE / 2 ? MEADOW : MOUNTAIN;
  });
  const { model } = openGround({
    width: SIZE,
    height: SIZE,
    materials: MATERIALS,
    patterns: PATTERNS,
    cells,
    a: cells,
    b: cells,
  });
  const edit = model.editTerrain(null);
  const beech = edit.nameIndex('objects', 'beech 01');
  for (const node of STANDING) edit.set('objectType', node, beech);
  edit.finish(STEP);
  return model;
}
/** A stand of trees in the meadow before any stroke: every node of a square of nodes. */
const STAND = { firstRow: 20, side: 10 } as const;
const STANDING = Array.from(
  { length: STAND.side * STAND.side },
  (_, at) => (STAND.firstRow + Math.floor(at / STAND.side)) * NODES_ACROSS + (at % STAND.side),
);

const options = (overrides: Partial<ScatterOptions> = {}): ScatterOptions => ({
  size: WIDE,
  density: DENSEST,
  onlyWhereItGrows: true,
  mixedAges: false,
  parts: new Set([0, 1, 2, 3, 4, 5, 6]),
  replace: false,
  ...overrides,
});

/** One stroke of `sowing` stamped across the whole map, ended. */
function sowAll(model: MapModel, sowing: Sowing, with_: ScatterOptions, seed = 1): readonly Sown[] {
  const stroke = beginScatter(model.main, contentOf(model), sowing, with_, seeded(seed));
  for (const at of EVERY_NODE) if (at.hx % STAMP_EVERY === 0 && at.hy % STAMP_EVERY === 0) stroke.stamp(at);
  return stroke.end();
}

/** The ground kind of every node and the material of every cell of the map. */
function groundOf(model: MapModel) {
  const { terrain } = model.main;
  const { kinds } = groundLatticeOf(
    SIZE,
    SIZE,
    { names: terrain.names.patterns, a: terrain.lanes.groundA, b: terrain.lanes.groundB },
    GROUNDS,
  );
  return { kinds, materials: terrain.lanes.materials };
}

describe('a stroke of „Rozsiej”', () => {
  it('never sows a kind on ground its set leaves out, nor two things on one node', () => {
    const model = opened();
    const sown = sowAll(model, FOREST, options());
    expect(sown.length).toBeGreaterThan(0);
    const nodes = sown.map(({ hx, hy }) => hy * NODES_ACROSS + hx);
    expect(new Set(nodes).size).toBe(nodes.length);
    expect(nodes.filter((node) => STANDING.includes(node))).toEqual([]);
    // Only the meadow in the west half takes a forest: a node whose triangles reach a mountain or water
    // vertex takes none.
    expect(sown.filter(({ hx }) => hx >= NODES_ACROSS / 2)).toEqual([]);
    const { materials } = groundOf(model);
    for (const { hx, hy } of sown) {
      const row = Math.floor(hy / HALF_CELLS_PER_CELL);
      // The node's vertex, or the nearest one inside the map at its west edge.
      const cell = row * SIZE + Math.max(0, Math.floor((hx - (row & 1)) / HALF_CELLS_PER_CELL));
      expect(materials[cell]).toBe(MEADOW);
    }
  });

  it('with „Tylko tam, gdzie to rośnie” off sows the mountain too, and still never a land thing on water', () => {
    const model = opened();
    const sown = sowAll(model, FOREST, options({ onlyWhereItGrows: false }));
    const { kinds } = groundOf(model);
    expect(sown.filter(({ hx, hy }) => kinds[hy * NODES_ACROSS + hx] === GROUND_WATER)).toEqual([]);
    expect(sown.some(({ hx }) => hx > NODES_ACROSS / 2 + 2)).toBe(true);
  });

  it('sowing anywhere, sows its trees on the mountain beside a part that grows anywhere', () => {
    const model = opened();
    const sowing: LandscapeSowing = {
      ...FOREST,
      parts: [
        { weight: 3, kinds: { meadow: ['beech 01'] }, draws: [{ name: 'beech 01', level: 3, weight: 1 }] },
        { weight: 1, kinds: Object.fromEntries(GROUND_NAMES.map((ground) => [ground, [LONE.name]])) },
      ],
    };
    const content = { ...contentOf(model), kinds: new Map([...KINDS, [LONE.name, LONE]]) };
    const stroke = beginScatter(model.main, content, sowing, options({ onlyWhereItGrows: false }), seeded(3));
    for (const at of EVERY_NODE) if (at.hx % STAMP_EVERY === 0 && at.hy % STAMP_EVERY === 0) stroke.stamp(at);
    const onMountain = stroke.end().filter(({ hx }) => hx > NODES_ACROSS / 2 + 2);
    expect(onMountain.some((thing) => thing.thing === 'landscape' && thing.kind.name === 'beech 01')).toBe(
      true,
    );
  });

  it('sows a ground where only part of a set grows as thinly as that part stands in it', () => {
    const model = opened();
    const sowing: LandscapeSowing = {
      ...FOREST,
      parts: [
        { weight: 3, kinds: { meadow: ['beech 01'] } },
        { weight: 1, kinds: Object.fromEntries(GROUND_NAMES.map((ground) => [ground, [LONE.name]])) },
      ],
    };
    const content = { ...contentOf(model), kinds: new Map([...KINDS, [LONE.name, LONE]]) };
    const estimate = (hx: number, anywhere: boolean) =>
      scatterEstimate(model.main, content, sowing, options({ onlyWhereItGrows: !anywhere }), { hx, hy: 35 })
        .count;
    const meadow = estimate(12, false);
    expect(estimate(30, false)).toBeGreaterThan(0);
    expect(estimate(30, false)).toBeLessThan(meadow / 2);
    expect(estimate(30, true)).toBe(meadow);
  });

  it('draws each plant’s growth with „Różny wiek”, and sows them full grown without it', () => {
    const levels = (mixedAges: boolean) =>
      new Set(
        sowAll(opened(), FOREST, options({ mixedAges })).map((thing) =>
          thing.thing === 'landscape' ? thing.level : 0,
        ),
      );
    expect([...levels(false)]).toEqual([3]);
    expect([...levels(true)].sort()).toEqual([1, 2, 3]);
  });

  it('sows more at a higher density', () => {
    const at = (density: number) => sowAll(opened(), FOREST, options({ density })).length;
    expect(at(1)).toBeLessThan(at(3));
    expect(at(3)).toBeLessThan(at(DENSEST));
  });

  it('sows the parts left on in „Skład” only', () => {
    const forest = FOREST;
    const firs = new Set(Object.values(forest.parts[2]?.kinds ?? {}).flat());
    const sown = sowAll(opened(), forest, options({ parts: new Set([2]) }));
    expect(sown.length).toBeGreaterThan(0);
    expect(sown.every((thing) => thing.thing === 'landscape' && firs.has(thing.kind.name))).toBe(true);
  });

  it('sows one thing for a click of a narrow brush that its chance passed over, where the node takes it', () => {
    const model = opened();
    const stroke = beginScatter(
      model.main,
      contentOf(model),
      FOREST,
      options({ size: 1, density: 1 }),
      () => 1 - Number.EPSILON,
    );
    stroke.stamp({ hx: 2, hy: 30 });
    expect(stroke.count).toBe(0);
    expect(stroke.end()).toHaveLength(1);
  });

  it('sows under a click at once, before the brush moves or lets go', () => {
    const model = opened();
    const stroke = beginScatter(model.main, contentOf(model), FOREST, options(), seeded(4));
    stroke.stamp({ hx: 2, hy: 40 });
    const pressed = stroke.sown.length;
    expect(pressed).toBeGreaterThan(0);
    expect([stroke.count, stroke.end().length]).toEqual([pressed, pressed]);
  });

  it('says water rather than taken for a node of the lake that something stands on', () => {
    const model = opened();
    const lake = { hx: ((LAKE.x0 + LAKE.x1) * HALF_CELLS_PER_CELL) / 2, hy: LAKE.y0 + LAKE.y1 };
    const edit = model.editTerrain(null);
    edit.set('objectType', lake.hy * NODES_ACROSS + lake.hx, edit.nameIndex('objects', 'beech 01'));
    edit.finish(STEP);
    const content = contentOf(model);
    const stroke = beginScatter(model.main, content, FOREST, options({ size: 1 }), seeded(5));
    stroke.stamp(lake);
    expect(stroke.refusal()).toEqual({ reason: 'water' });
  });

  it('says why a stroke on the mountain sows nothing, and estimates a click on the meadow', () => {
    const model = opened();
    const content = contentOf(model);
    const stroke = beginScatter(model.main, content, PALMS, options({ size: 1 }), seeded(2));
    stroke.stamp({ hx: 34, hy: 30 });
    expect([stroke.end(), stroke.refusal()]).toEqual([[], { reason: 'ground', ground: 'mountain' }]);
    expect(
      scatterEstimate(model.main, content, FOREST, options({ density: 3 }), { hx: 8, hy: 30 }).count,
    ).toBeGreaterThan(1);
    expect(scatterEstimate(model.main, content, PALMS, options(), { hx: 34, hy: 30 }).refusal).toEqual({
      reason: 'ground',
      ground: 'mountain',
    });
  });

  it('writes what it sowed as one undo step that takes all of it back', () => {
    const model = opened();
    const history = createHistory();
    const sown = sowAll(model, FOREST, options());
    expect(writeScatter(model, history, null, sown, STEP)).toBeNull();
    const { objectType } = model.main.terrain.lanes;
    expect(sown.every(({ hx, hy }) => objectType[hy * NODES_ACROSS + hx] !== NO_OBJECT)).toBe(true);
    history.undo();
    expect(sown.every(({ hx, hy }) => objectType[hy * NODES_ACROSS + hx] === NO_OBJECT)).toBe(true);
    expect(history.nextUndo).toBeNull();
  });

  it('sows herds apart on the ground animals walk, as one step of the script', () => {
    const model = opened();
    const history = createHistory();
    const walks = (hx: number) => hx < NODES_ACROSS / 2;
    const stroke = beginScatter(
      model.main,
      { ...contentOf(model), stands: walks },
      OWN_SOWINGS.game,
      options({ density: DENSEST }),
      seeded(3),
    );
    // Across the west half from its north-west corner to its south-east one, then once on the east half.
    for (let step = 0; step <= DIAGONAL_STEPS; step++) stroke.stamp({ hx: 2 + step, hy: 2 + 2 * step });
    stroke.stamp({ hx: 30, hy: 30 });
    const sown = stroke.end();
    expect(stroke.count).toBeGreaterThan(1);
    expect(sown.every((thing) => thing.thing === 'animal' && walks(thing.hx))).toBe(true);
    const units = model.main.script.units.length;
    expect(writeScatter(model, history, null, sown, STEP)).toBeNull();
    expect(model.main.script.units.length).toBe(units + sown.length);
    history.undo();
    expect(model.main.script.units.length).toBe(units);
  });

  it('sows shoals on water only', () => {
    const model = opened();
    const content = contentOf(model);
    const stroke = beginScatter(model.main, content, SHOALS, options({ density: DENSEST }), seeded(4));
    for (const at of EVERY_NODE) stroke.stamp(at);
    const { kinds } = groundOf(model);
    const sown = stroke.end();
    expect(sown.length).toBeGreaterThan(0);
    expect(sown.every(({ hx, hy }) => kinds[hy * NODES_ACROSS + hx] === GROUND_WATER)).toBe(true);
  });

  it('sows a shoal on the water a click of the brush covers, its centre on the shore', () => {
    const model = opened();
    const { kinds } = groundOf(model);
    const stroke = beginScatter(model.main, contentOf(model), SHOALS, options(), seeded(6));
    // The node of the cell west of the lake, on its middle row.
    stroke.stamp({ hx: 2 * (LAKE.x0 - 1), hy: LAKE.y0 + LAKE.y1 });
    const sown = stroke.end();
    expect(sown.length).toBe(1);
    expect(sown.every(({ hx, hy }) => kinds[hy * NODES_ACROSS + hx] === GROUND_WATER)).toBe(true);
  });

  it('sows the middle of a long drag as densely as a click sows its own, at every size and density', () => {
    const { model } = openGround(uniformGround(LONG.width, LONG.height, 'meadow green', 'meadow 01'));
    const forest = FOREST;
    const nodesAcross = LONG.width * HALF_CELLS_PER_CELL;
    const middle = LONG.height;
    for (const size of LONG.sizes) {
      for (const [step, factor] of DENSITY_FACTORS.entries()) {
        const stroke = beginScatter(
          model.main,
          contentOf(model),
          forest,
          options({ size, density: step + 1 }),
          seeded(size + step),
        );
        for (let hx = LONG.from; hx <= nodesAcross - LONG.from; hx += LONG.every)
          stroke.stamp({ hx, hy: middle });
        const sown = new Set(stroke.end().map(({ hx, hy }) => hy * nodesAcross + hx));
        // The band the brush's solid middle passed over, away from the stroke's two ends.
        const rows = Math.floor(size * LONG.bandRows);
        let nodes = 0;
        let taken = 0;
        for (let hy = middle - rows; hy <= middle + rows; hy++)
          for (let hx = LONG.from + 2 * size; hx <= nodesAcross - LONG.from - 2 * size; hx++) {
            nodes++;
            if (sown.has(hy * nodesAcross + hx)) taken++;
          }
        expect(Math.abs(taken / nodes / (forest.share * factor) - 1)).toBeLessThan(LONG.tolerance);
      }
    }
  });

  it('sows a place denser on each pass of a drag, as a click there again does', () => {
    const { model } = openGround(uniformGround(LONG.width, LONG.height, 'meadow green', 'meadow 01'));
    const forest = FOREST;
    const nodesAcross = LONG.width * HALF_CELLS_PER_CELL;
    const middle = LONG.height;
    const size = LONG.sizes[1] ?? WIDE;
    const there = (passes: number): number => {
      const stroke = beginScatter(
        model.main,
        contentOf(model),
        forest,
        options({ size, density: DENSITY.least }),
        seeded(passes),
      );
      const along: number[] = [];
      for (let hx = LONG.from; hx <= nodesAcross - LONG.from; hx += LONG.every) along.push(hx);
      // There and back again: each pass starts where the one before ended.
      for (let pass = 0; pass < passes; pass++)
        for (const hx of pass % 2 === 0 ? along : [...along].reverse()) stroke.stamp({ hx, hy: middle });
      const sown = new Set(stroke.end().map(({ hx, hy }) => hy * nodesAcross + hx));
      const rows = Math.floor(size * LONG.bandRows);
      let nodes = 0;
      let taken = 0;
      for (let hy = middle - rows; hy <= middle + rows; hy++)
        for (let hx = LONG.from + 2 * size; hx <= nodesAcross - LONG.from - 2 * size; hx++) {
          nodes++;
          if (sown.has(hy * nodesAcross + hx)) taken++;
        }
      return taken / nodes;
    };
    const once = there(1);
    // A node the first pass left empty takes the same chance again: two clicks' worth.
    expect(Math.abs(there(2) / (once * (2 - once)) - 1)).toBeLessThan(LONG.tolerance);
  });

  it('sows the middle of a scrub to and fro again on every sweep, though it never leaves the brush', () => {
    const { model } = openGround(uniformGround(LONG.width, LONG.height, 'meadow green', 'meadow 01'));
    const forest = FOREST;
    const size = LONG.sizes[1] ?? WIDE;
    const nodesAcross = LONG.width * HALF_CELLS_PER_CELL;
    const middle = { hx: nodesAcross / 2, hy: LONG.height };
    const reach = Math.round(size * SCRUB.reach);
    const taken = (sweeps: number): number => {
      let nodes = 0;
      let sownThere = 0;
      for (let seed = 0; seed < SCRUB.seeds; seed++) {
        const stroke = beginScatter(
          model.main,
          contentOf(model),
          forest,
          options({ size, density: DENSITY.least }),
          seeded(seed),
        );
        for (let sweep = 0; sweep < sweeps; sweep++)
          for (let step = -reach; step <= reach; step++)
            stroke.stamp({ hx: middle.hx + (sweep % 2 === 0 ? step : -step), hy: middle.hy });
        const sown = new Set(stroke.end().map(({ hx, hy }) => hy * nodesAcross + hx));
        for (let hy = middle.hy - SCRUB.half; hy <= middle.hy + SCRUB.half; hy++)
          for (let hx = middle.hx - SCRUB.half; hx <= middle.hx + SCRUB.half; hx++) {
            nodes++;
            if (sown.has(hy * nodesAcross + hx)) sownThere++;
          }
      }
      return sownThere / nodes;
    };
    const once = taken(1);
    // Every sweep crosses the middle once, a click's chance each time.
    expect(Math.abs(taken(SCRUB.sweeps) / (1 - (1 - once) ** SCRUB.sweeps) - 1)).toBeLessThan(LONG.tolerance);
  });

  it('sows over the objects standing with „Zastępuj”, counting them, as one step undo puts back', () => {
    const model = opened();
    const history = createHistory();
    const stroke = beginScatter(model.main, contentOf(model), FOREST, options({ replace: true }), seeded(3));
    for (const at of EVERY_NODE) if (at.hx % STAMP_EVERY === 0 && at.hy % STAMP_EVERY === 0) stroke.stamp(at);
    const sown = stroke.end();
    const over = sown.filter(({ hx, hy }) => STANDING.includes(hy * NODES_ACROSS + hx));
    expect(over.length).toBeGreaterThan(0);
    expect(stroke.replaced).toBe(over.length);
    expect(writeScatter(model, history, null, sown, STEP)).toBeNull();
    const { lanes, names } = model.main.terrain;
    const nameAt = ({ hx, hy }: Sown) => names.objects[lanes.objectType[hy * NODES_ACROSS + hx] ?? NO_OBJECT];
    expect(over.map(nameAt)).toEqual(
      over.map((thing) => (thing.thing === 'landscape' ? thing.kind.name : '')),
    );
    history.undo();
    expect(over.map(nameAt)).toEqual(over.map(() => 'beech 01'));
    expect(history.nextUndo).toBeNull();
    // Off, the stand keeps every node.
    const kept = sowAll(opened(), FOREST, options(), 3);
    expect(kept.filter(({ hx, hy }) => STANDING.includes(hy * NODES_ACROSS + hx))).toEqual([]);
  });

  it('never sows where a unit, a building or the road stands, „Zastępuj” or not, and counts what it left out there', () => {
    const model = opened();
    // Rows of animals, then of road, then building walls under the rest.
    const units = Array.from({ length: VILLAGE.side * VILLAGE.rows }, (_, at) => ({
      id: `u${at + 1}` as const,
      kind: 'animal' as const,
      hx: VILLAGE.x0 + (at % VILLAGE.side),
      hy: VILLAGE.y0 + Math.floor(at / VILLAGE.side),
      seat: 'wild' as const,
      species: 'deer',
    }));
    model.setDocument(
      null,
      'script',
      { ...model.main.script, units: [...model.main.script.units, ...units] },
      ['units'],
    );
    const edit = model.editTerrain(null);
    for (let at = 0; at < VILLAGE.side * VILLAGE.rows; at++) {
      const hy = VILLAGE.y0 + VILLAGE.rows + Math.floor(at / VILLAGE.side);
      edit.set('roads', hy * NODES_ACROSS + VILLAGE.x0 + (at % VILLAGE.side), IN_SET);
    }
    edit.finish(STEP);
    const building = (hx: number, hy: number) =>
      hy >= VILLAGE.y0 + 2 * VILLAGE.rows &&
      hy < VILLAGE.y0 + VILLAGE.blocks * VILLAGE.rows &&
      hx >= VILLAGE.x0 &&
      hx < VILLAGE.x0 + VILLAGE.side;
    for (const replace of [false, true]) {
      const stroke = beginScatter(
        model.main,
        { ...contentOf(model), free: freeNodes(model.main, building) },
        FOREST,
        options({ replace }),
        seeded(9),
      );
      for (const at of EVERY_NODE)
        if (at.hx % STAMP_EVERY === 0 && at.hy % STAMP_EVERY === 0) stroke.stamp(at);
      const inVillage = stroke
        .end()
        .filter(
          ({ hx, hy }) =>
            hx >= VILLAGE.x0 &&
            hx < VILLAGE.x0 + VILLAGE.side &&
            hy >= VILLAGE.y0 &&
            hy < VILLAGE.y0 + VILLAGE.blocks * VILLAGE.rows,
        );
      expect(inVillage).toEqual([]);
      expect([...stroke.skipped.keys()].sort()).toEqual(['building', 'road', 'unit']);
    }
  });
});

/** A graphic of a family whose habitat is not known: a decoration that stands on land. */
const LONE: LandscapeKind = {
  name: 'decor 01',
  section: 'ornaments',
  part: null,
  ground: { anywhere: false, land: true, water: false },
  ownable: false,
  grows: false,
  chest: false,
  highest: 1,
  states: 1,
};

describe('one kind alone', () => {
  const beech = KINDS.get('beech 01');
  if (beech === undefined) throw new Error('the forest names beech 01');

  it('grows a kind only where its family grows, and nothing else', () => {
    const { sowing, habitat } = kindSowing(beech);
    expect(habitat).toBe(true);
    const model = opened();
    const sown = sowAll(model, sowing, options({ parts: new Set([0]) }));
    expect(sown.length).toBeGreaterThan(0);
    expect(sown.every((thing) => thing.thing === 'landscape' && thing.kind === beech)).toBe(true);
    expect(sown.filter(({ hx }) => hx >= NODES_ACROSS / 2)).toEqual([]);
  });

  it('lays a kind whose habitat is not known on any ground, never on water', () => {
    const { sowing, habitat } = kindSowing(LONE);
    expect(habitat).toBe(false);
    const model = opened();
    const content = { ...contentOf(model), kinds: new Map([...KINDS, [LONE.name, LONE]]) };
    const stroke = beginScatter(model.main, content, sowing, options({ onlyWhereItGrows: false }), seeded(6));
    for (const at of EVERY_NODE) if (at.hx % STAMP_EVERY === 0 && at.hy % STAMP_EVERY === 0) stroke.stamp(at);
    const sown = stroke.end();
    const { kinds } = groundOf(model);
    expect(sown.some(({ hx }) => hx > NODES_ACROSS / 2 + 2)).toBe(true);
    expect(sown.filter(({ hx, hy }) => kinds[hy * NODES_ACROSS + hx] === GROUND_WATER)).toEqual([]);
  });

  it('sows herds of one species of one size, as far apart as our set of it keeps them', () => {
    const { predators } = OWN_SOWINGS;
    const sowing = herdSowing('wolves', 2);
    expect(sowing.parts).toEqual([{ weight: 1, species: 'wolves', herd: { least: 2, most: 2 } }]);
    expect(predators.sows === 'herds' && sowing.spacing === predators.spacing).toBe(true);
  });
});

describe('one click of single placing of a set', () => {
  it('draws a thing of the parts left on, the same for the same seed, growing there when only there', () => {
    const model = opened();
    const content = contentOf(model);
    const beeches = new Set(Object.values(FOREST.parts[0]?.kinds ?? {}).flat());
    const at = { hx: 8, hy: 30 };
    const drawn = drawnAt(model.main, content, FOREST, options({ parts: new Set([0]) }), at, 7);
    expect(drawn).toEqual(drawnAt(model.main, content, FOREST, options({ parts: new Set([0]) }), at, 7));
    expect('thing' in drawn && drawn.thing === 'landscape' && beeches.has(drawn.kind.name)).toBe(true);
    expect('thing' in drawn && drawn.thing === 'landscape' && drawn.level).toBe(3);
    const lake = { hx: ((LAKE.x0 + LAKE.x1) * HALF_CELLS_PER_CELL) / 2, hy: LAKE.y0 + LAKE.y1 };
    expect(drawnAt(model.main, content, FOREST, options(), lake, 7)).toEqual({ reason: 'water' });
    const mountain = { hx: 34, hy: 30 };
    expect(drawnAt(model.main, content, FOREST, options(), mountain, 7)).toEqual({
      reason: 'ground',
      ground: 'mountain',
    });
    // Sowing anywhere, as single placing does, a forest's tree stands on the mountain too.
    const anywhere = drawnAt(model.main, content, FOREST, options({ onlyWhereItGrows: false }), mountain, 7);
    expect('thing' in anywhere && anywhere.thing === 'landscape' && KINDS.has(anywhere.kind.name)).toBe(true);
  });

  it('draws one animal of a species by its weight, and the shoal of the fishing ground', () => {
    const model = opened();
    const content = contentOf(model);
    const at = { hx: 8, hy: 30 };
    const species = new Set(
      Array.from({ length: SAMPLED_SEEDS }, (_, seed) => {
        const drawn = drawnAt(
          model.main,
          content,
          OWN_SOWINGS.predators,
          options({ parts: new Set([0, 1]) }),
          at,
          seed,
        );
        return 'thing' in drawn && drawn.thing === 'animal' ? drawn.species : '';
      }),
    );
    expect([...species].sort()).toEqual(['bears', 'wolves']);
    expect(drawnAt(model.main, content, SHOALS, options(), at, 1)).toEqual({ thing: 'shoal' });
  });
});
