import { CHEST_TYPES, MIN_OBJECT_LEVEL, NEUTRAL_TINT } from '@open-northland/data';
import { type EditorTerrain, type MapModel, NO_OBJECT } from '@open-northland/editor/model';
import {
  type DecorHandle,
  type DecorLook,
  type DecorRow,
  halfCellToScreenX,
  halfCellToScreenY,
  isDecorRow,
  type MapObjectSprite,
  type RowLikeness,
  spriteOfRow,
} from '@open-northland/render';
import { describe, expect, it } from 'vitest';
import { openGround, uniformGround } from '../../../../editor/test/support/ground.js';
import type { LoadedLandscape, MapObjectsData } from '../../../src/content/object-gfx/objects.js';
import {
  createDrawnLandscape,
  type DrawnLandscape,
  type LandscapeSurface,
  SLICE_PLACEMENTS,
} from '../../../src/editor/view/landscape.js';

const WIDTH = 8;
const HEIGHT = 6;
const NODE_WIDTH = WIDTH * 2;
/** How far the widest walk footprint of the test's content reaches, in nodes. */
const REACH = 3;
const STEP = { name: { key: 'test', params: {} }, stage: 'objects' } as const;
const node = (hx: number, hy: number): number => hy * NODE_WIDTH + hx;

/** A sprite as the test's loader places it: its node in `x` and `y`, its type and level in `phase`
 *  and `scale`, the height of its cell as its lift. */
interface Shown {
  readonly hx: number;
  readonly hy: number;
  readonly type: string;
  readonly level: number;
  readonly lift: number;
}

/** A surface whose rows are kept apart: a fake layer holds only these. */
function rowSurface(
  sprites: (
    removed: readonly MapObjectSprite[],
    moves: ReadonlyMap<MapObjectSprite, MapObjectSprite>,
    added: readonly MapObjectSprite[],
  ) => void,
  rows = new Map<DecorHandle, DecorRow>(),
): LandscapeSurface & { readonly rows: Map<DecorHandle, DecorRow> } {
  let next = 0;
  return {
    rows,
    changeMapObjects(removed, moves, added, _build, change) {
      for (const handle of change?.removed ?? []) rows.delete(handle);
      for (const [handle, row] of change?.moved ?? []) rows.set(handle, row);
      const handles: DecorHandle[] = [];
      for (const entry of added) {
        if (!isDecorRow(entry)) continue;
        handles.push(next);
        rows.set(next++, entry);
      }
      sprites(
        removed,
        moves,
        added.filter((entry): entry is MapObjectSprite => !isDecorRow(entry)),
      );
      return handles;
    },
    mapObjectRowSprite: (handle) => rowSprite(rows.get(handle)),
    mapObjectRow: (handle) => {
      const row = rows.get(handle);
      if (row === undefined) throw new Error(`no row ${handle}`);
      return row;
    },
    compareMapObjectRow: (handle, row): RowLikeness => {
      const held = rows.get(handle);
      if (held?.lift === row.lift && held.brightness === row.brightness && held.tint === row.tint)
        return 'same';
      return held?.look === row.look ? 'moved' : 'other';
    },
  };
}

/** The test's rows draw as the sprites its loader places: their node in `x` and `y`, their level in
 *  `scale`, here held in the phase. */
function rowSprite(row: DecorRow | undefined): MapObjectSprite {
  if (row === undefined) throw new Error('no row');
  return {
    x: row.hx,
    y: row.hy,
    scale: row.phase,
    lift: row.lift,
    ...(row.brightness === undefined ? {} : { brightness: row.brightness }),
    ...(row.tint === undefined ? {} : { tint: row.tint }),
    frames: row.look.frames,
    decor: true,
    phase: 0,
  } as unknown as MapObjectSprite;
}

/**
 * A layer that holds what the landscape put on it, and counts how each object got there. The types of
 * `rowTypes` come as decor rows, every other as a sprite.
 */
function layer(terrain: EditorTerrain, typeOf: Map<MapObjectSprite, string>, rowTypes: ReadonlySet<string>) {
  const sprites = new Set<MapObjectSprite>();
  const calls = { added: 0, removed: 0, moved: 0, loads: 0, listed: 0 };
  /** Every list the loader was asked for, in order. */
  const asked: MapObjectsData[] = [];
  const looks = new Map<string, DecorLook>();
  const surface = rowSurface((removed, moves, added) => {
    for (const object of removed) sprites.delete(object);
    for (const [from, to] of moves) {
      if (sprites.delete(from)) sprites.add(to);
    }
    for (const object of added) sprites.add(object);
  });
  const counted: LandscapeSurface = {
    ...surface,
    changeMapObjects(removed, moves, added, build, rows) {
      calls.removed += removed.length + (rows?.removed.length ?? 0);
      calls.moved += moves.size + (rows?.moved.size ?? 0);
      calls.added += added.length;
      return surface.changeMapObjects(removed, moves, added, build, rows);
    },
  };
  const loader = async (objects: MapObjectsData): Promise<LoadedLandscape> => {
    calls.loads++;
    calls.listed += objects.placements.length / 3;
    asked.push(objects);
    const entries: (MapObjectSprite | DecorRow | undefined)[] = [];
    for (let ordinal = 0; ordinal * 3 < objects.placements.length; ordinal++) {
      const [hx = 0, hy = 0, type = 0] = objects.placements.slice(ordinal * 3, ordinal * 3 + 3);
      const name = objects.types[type] ?? '';
      // A type whose record draws nothing.
      if (name === 'block') continue;
      const cell = Math.floor(hy / 2) * WIDTH + Math.floor(hx / 2);
      const lift = terrain.lanes.elevation[cell] ?? 0;
      // A walk footprint that reaches REACH nodes east: the height there stands in for its shade.
      const brightness =
        terrain.lanes.elevation[Math.floor(hy / 2) * WIDTH + Math.floor((hx + REACH) / 2)] ?? 0;
      const level = objects.levels?.[ordinal] ?? 0;
      const tint =
        objects.tints === undefined || objects.tints[ordinal] === NEUTRAL_TINT
          ? {}
          : { tint: objects.tints[ordinal] };
      if (rowTypes.has(name)) {
        let look = looks.get(name);
        if (look === undefined) {
          look = { source: {} as DecorLook['source'], frames: [] };
          looks.set(name, look);
        }
        entries[ordinal] = { look, hx, hy, phase: level, lift, brightness, tint: tint.tint };
        continue;
      }
      const sprite = {
        x: hx,
        y: hy,
        scale: level,
        lift,
        brightness,
        frames: [],
        decor: false,
        phase: 0,
        ...tint,
      } as unknown as MapObjectSprite;
      typeOf.set(sprite, name);
      entries[ordinal] = sprite;
    }
    return { entries };
  };
  const nameOfLook = (look: DecorLook): string => [...looks].find(([, held]) => held === look)?.[0] ?? '';
  /** Every object on the layer: its node, type, level, lift, shade and tint. */
  const drawn = () => [
    ...[...sprites].map((s) => ({ sprite: s, type: typeOf.get(s) ?? '' })),
    ...[...surface.rows.values()].map((row) => ({ sprite: rowSprite(row), type: nameOfLook(row.look) })),
  ];
  const shown = (): Shown[] =>
    drawn()
      .map(({ sprite: s, type }) => ({ hx: s.x, hy: s.y, type, level: s.scale, lift: s.lift ?? 0 }))
      .sort((a, b) => node(a.hx, a.hy) - node(b.hx, b.hy));
  /** The sprite drawing the object on column `hx`. */
  const at = (hx: number) => drawn().find(({ sprite }) => sprite.x === hx)?.sprite;
  return { surface: counted, loader, shown, calls, at, asked };
}

/** A flat map with a tree at (2, 2), a stone of level 3 at (9, 4) and an invisible block at (5, 5). */
function openMap(): { model: MapModel; terrain: EditorTerrain } {
  const opened = openGround(uniformGround(WIDTH, HEIGHT, 'meadow green', 'meadow 01'));
  const edit = opened.model.editTerrain(null);
  for (const [hx, hy, name, level] of [
    [2, 2, 'tree', 0],
    [9, 4, 'stone', 3],
    [5, 5, 'block', 0],
  ] as const) {
    edit.set('objectType', node(hx, hy), edit.nameIndex('objects', name));
    edit.set('objectLevel', node(hx, hy), level);
  }
  edit.finish(STEP);
  return opened;
}

function drawn(rowTypes: ReadonlySet<string>) {
  const { model, terrain } = openMap();
  const fake = layer(terrain, new Map(), rowTypes);
  const moved = new Uint8Array(WIDTH * HEIGHT);
  const landscape = createDrawnLandscape(terrain, fake.surface, fake.loader, REACH, moved);
  model.listen((change) => {
    if (change.kind === 'nodes') landscape.objectsChanged(change.box);
    else if (change.kind === 'cells' && change.lane === 'elevation') {
      // As the ground marks them: every cell of the box moved.
      const { minCol, maxCol, minRow, maxRow } = change.box;
      for (let row = minRow; row <= maxRow; row++)
        moved.fill(1, row * WIDTH + minCol, row * WIDTH + maxCol + 1);
      landscape.groundChanged(change.box);
    }
  });
  return { model, terrain, landscape, ...fake };
}

const TREE = { hx: 2, hy: 2, type: 'tree', level: 0, lift: 0 };
const STONE = { hx: 9, hy: 4, type: 'stone', level: 3, lift: 0 };
/** The colour the stone is tinted with. */
const STONE_TINT = 0x675e57;

/** The types the loader gives as decor rows in each run of the suite: none, or every drawn one. */
const ROW_RUNS: readonly (readonly [string, ReadonlySet<string>])[] = [
  ['sprites', new Set()],
  ['decor rows', new Set(['tree', 'stone', 'bush', 'chest wooden'])],
];

describe.each(ROW_RUNS)(
  'the landscape objects of the editor terrain on the renderer, as %s',
  (_, rowTypes) => {
    it('draws every object of the map that has a picture, and lists them all in node order', async () => {
      const { landscape, shown, asked } = drawn(rowTypes);
      await landscape.load();
      expect(shown()).toEqual([TREE, STONE]);
      expect(asked).toEqual([
        {
          types: ['tree', 'stone', 'block'],
          placements: [2, 2, 0, 9, 4, 1, 5, 5, 2],
          levels: [0, 3, 0],
        },
      ]);
    });

    it('lists a chest at the number of its contents, as lowering writes it for a match', async () => {
      const { model, landscape, asked } = drawn(rowTypes);
      const edit = model.editTerrain(null);
      edit.set('objectType', node(2, 2), edit.nameIndex('objects', 'chest wooden'));
      edit.set('objectLevel', node(2, 2), MIN_OBJECT_LEVEL);
      edit.set('objectChest', node(2, 2), CHEST_TYPES.wolves);
      edit.finish(STEP);
      await landscape.load();
      expect(asked.at(-1)?.levels).toEqual([CHEST_TYPES.wolves, 3, 0]);
    });

    it('places only the objects of a changed box again: a new one, a changed one, a removed one', async () => {
      const { model, landscape, shown, calls } = drawn(rowTypes);
      await landscape.load();
      const before = { ...calls };
      const edit = model.editTerrain(null);
      edit.set('objectType', node(10, 4), edit.nameIndex('objects', 'bush'));
      edit.set('objectLevel', node(9, 4), 1);
      const change = edit.finish(STEP);
      await landscape.settled();
      expect(shown()).toEqual([
        TREE,
        { ...STONE, level: 1 },
        { hx: 10, hy: 4, type: 'bush', level: 0, lift: 0 },
      ]);
      // The tree, outside every changed box, was neither listed nor touched.
      expect(calls.listed - before.listed).toBeLessThanOrEqual(4);
      expect(calls.added - before.added).toBe(2);
      expect(calls.removed - before.removed).toBe(1);
      change?.revert();
      await landscape.settled();
      expect(shown()).toEqual([TREE, STONE]);
    });

    it('lists the tints only once an object is tinted, and draws a tinted object again in its tint', async () => {
      const { model, landscape, at, asked } = drawn(rowTypes);
      await landscape.load();
      const tintOf = (hx: number) => at(hx)?.tint;
      const edit = model.editTerrain(null);
      edit.set('objectTint', node(STONE.hx, STONE.hy), STONE_TINT);
      edit.finish(STEP);
      await landscape.settled();
      expect([tintOf(TREE.hx), tintOf(STONE.hx)]).toEqual([undefined, STONE_TINT]);
      expect(asked[0]?.tints).toBeUndefined();
      await landscape.load();
      expect(asked.at(-1)?.tints).toEqual([NEUTRAL_TINT, STONE_TINT, NEUTRAL_TINT]);
    });

    it('removes an object whose node was emptied', async () => {
      const { model, landscape, shown } = drawn(rowTypes);
      await landscape.load();
      const edit = model.editTerrain(null);
      edit.set('objectType', node(2, 2), NO_OBJECT);
      edit.finish(STEP);
      await landscape.settled();
      expect(shown()).toEqual([STONE]);
    });

    it('moves the objects standing on raised ground in place and leaves the others', async () => {
      const { model, landscape, shown, calls } = drawn(rowTypes);
      await landscape.load();
      const edit = model.editTerrain(null);
      edit.set('elevation', 1 * WIDTH + 1, 40);
      edit.finish(STEP);
      await landscape.settled();
      expect(shown()).toEqual([{ ...TREE, lift: 40 }, STONE]);
      expect(calls).toMatchObject({ moved: 1, removed: 0, added: 2 });
    });

    it('places an object again when the ground under the far end of its walk footprint changed', async () => {
      const { model, landscape, at } = drawn(rowTypes);
      await landscape.load();
      const shadeOfStone = () => at(STONE.hx)?.brightness;
      expect(shadeOfStone()).toBe(0);
      // The cell REACH nodes east of the stone's node, two cells from the cell it stands on.
      const edit = model.editTerrain(null);
      edit.set('elevation', Math.floor(STONE.hy / 2) * WIDTH + Math.floor((STONE.hx + REACH) / 2), 70);
      edit.finish(STEP);
      await landscape.settled();
      expect(shadeOfStone()).toBe(70);
    });

    it('places again only the objects near the moved cells of a changed box, and takes their marks', async () => {
      const { model, terrain } = openMap();
      const fake = layer(terrain, new Map(), rowTypes);
      const moved = new Uint8Array(WIDTH * HEIGHT);
      const landscape = createDrawnLandscape(terrain, fake.surface, fake.loader, REACH, moved);
      await landscape.load();
      const listed = fake.calls.listed;
      const far = Math.floor(STONE.hy / 2) * WIDTH + Math.floor((STONE.hx + REACH) / 2);
      const edit = model.editTerrain(null);
      edit.set('elevation', far, 70);
      edit.finish(STEP);
      moved[far] = 1;
      const whole = { minCol: 0, maxCol: WIDTH - 1, minRow: 0, maxRow: HEIGHT - 1 };
      landscape.groundChanged(whole);
      await landscape.settled();
      // The stone, whose walk footprint reaches the moved cell; the tree is not listed.
      expect(fake.calls.listed - listed).toBe(1);
      expect(fake.at(STONE.hx)?.brightness).toBe(70);
      expect(moved.every((mark) => mark === 0)).toBe(true);
      landscape.groundChanged(whole);
      await landscape.settled();
      expect(fake.calls.listed - listed).toBe(1);
    });

    it('keeps the objects on bare nodes off the layer and brings back the ones a later world frees', async () => {
      const { model, landscape, shown } = drawn(rowTypes);
      await landscape.load();
      landscape.setBare(new Set([node(2, 2), node(9, 4)]));
      await landscape.settled();
      expect(shown()).toEqual([]);
      // Changed while its node is bare: it comes back as it then stands.
      const edit = model.editTerrain(null);
      edit.set('objectLevel', node(9, 4), 2);
      edit.finish(STEP);
      landscape.setBare(new Set([node(2, 2)]));
      await landscape.settled();
      expect(shown()).toEqual([{ ...STONE, level: 2 }]);
      landscape.setBare(new Set());
      await landscape.settled();
      expect(shown()).toEqual([TREE, { ...STONE, level: 2 }]);
    });

    it('draws the changes in the order they were told while the art of an earlier one still loads', async () => {
      const { model, terrain } = openMap();
      const fake = layer(terrain, new Map(), rowTypes);
      let release: () => void = () => undefined;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      let first = true;
      const landscape = createDrawnLandscape(
        terrain,
        fake.surface,
        async (objects) => {
          const waits = first;
          first = false;
          const loaded = await fake.loader(objects);
          if (waits) await held;
          return loaded;
        },
        REACH,
        new Uint8Array(WIDTH * HEIGHT),
      );
      const loading = landscape.load();
      const edit = model.editTerrain(null);
      edit.set('objectType', node(2, 2), NO_OBJECT);
      edit.finish(STEP);
      landscape.objectsChanged({ minHx: 2, maxHx: 2, minHy: 2, maxHy: 2 });
      release();
      await loading;
      await landscape.settled();
      expect(fake.shown()).toEqual([STONE]);
    });

    it('lists and places more objects than a slice in bands of whole rows a task apart, in node order', async () => {
      // A square map whose every node holds a tree, more than one slice of them.
      const side = Math.ceil(Math.sqrt(SLICE_PLACEMENTS) / 2) + 1;
      const opened = openGround(uniformGround(side, side, 'meadow green', 'meadow 01'));
      const edit = opened.model.editTerrain(null);
      const tree = edit.nameIndex('objects', 'tree');
      const nodes = side * 2 * side * 2;
      for (let at = 0; at < nodes; at++) edit.set('objectType', at, tree);
      edit.finish(STEP);
      const fake = layer(opened.terrain, new Map(), rowTypes);
      const adds: (MapObjectSprite | DecorRow)[][] = [];
      let addsBeforeTask: number | null = null;
      const base = rowSurface(() => undefined);
      const surface: LandscapeSurface = {
        ...base,
        changeMapObjects(removed, moves, added, build, rows) {
          if (added.length > 0) {
            if (adds.length === 0) setTimeout(() => (addsBeforeTask = adds.length));
            adds.push([...added]);
          }
          return base.changeMapObjects(removed, moves, added, build, rows);
        },
      };
      const moved = new Uint8Array(side * side);
      await createDrawnLandscape(opened.terrain, surface, fake.loader, REACH, moved).load();
      const rowNodes = side * 2;
      const firstBand = Math.ceil(SLICE_PLACEMENTS / rowNodes) * rowNodes;
      expect(fake.asked.map((list) => list.placements.length / 3)).toEqual([firstBand, nodes - firstBand]);
      expect(adds.map((added) => added.length)).toEqual([firstBand, nodes - firstBand]);
      expect(addsBeforeTask).toBe(1);
      const order = adds
        .flat()
        .map((entry) => (isDecorRow(entry) ? entry.hy * side * 2 + entry.hx : entry.y * side * 2 + entry.x));
      expect(order).toEqual([...order].sort((a, b) => a - b));
    });

    it('asks the loader and the layer for nothing more once disposed between bands', async () => {
      const side = Math.ceil(Math.sqrt(SLICE_PLACEMENTS) / 2) + 1;
      const opened = openGround(uniformGround(side, side, 'meadow green', 'meadow 01'));
      const edit = opened.model.editTerrain(null);
      const tree = edit.nameIndex('objects', 'tree');
      for (let at = 0; at < side * 2 * side * 2; at++) edit.set('objectType', at, tree);
      edit.finish(STEP);
      const fake = layer(opened.terrain, new Map(), rowTypes);
      let adds = 0;
      let removes = 0;
      const view: { landscape?: DrawnLandscape } = {};
      const base = rowSurface(() => undefined);
      const surface: LandscapeSurface = {
        ...base,
        changeMapObjects(removed, moves, added, build, rows) {
          removes += removed.length + (rows?.removed.length ?? 0);
          if (added.length > 0) {
            adds++;
            // The view is torn down while the first band is drawn.
            view.landscape?.dispose();
          }
          return base.changeMapObjects(removed, moves, added, build, rows);
        },
      };
      view.landscape = createDrawnLandscape(
        opened.terrain,
        surface,
        fake.loader,
        REACH,
        new Uint8Array(side * side),
      );
      await view.landscape.load();
      expect([fake.asked.length, adds]).toEqual([1, 1]);
      // A later change would list the tree on node 0 again and take node 1's off for the world.
      view.landscape.objectsChanged({ minHx: 0, maxHx: 0, minHy: 0, maxHy: 0 });
      view.landscape.setBare(new Set([1]));
      await view.landscape.settled();
      expect([fake.asked.length, adds, removes]).toEqual([1, 1, 0]);
    });

    it('picks a picture that reaches rows below its node', async () => {
      const { terrain } = openMap();
      // Every object stands as a picture 20 px wide whose top lies 60 px below its feet.
      const below = { offsetX: -10, offsetY: 60, width: 20, height: 20, x: 0, y: 0 };
      const loader = async (objects: MapObjectsData): Promise<LoadedLandscape> => {
        const entries: MapObjectSprite[] = [];
        for (let ordinal = 0; ordinal * 3 < objects.placements.length; ordinal++) {
          const [hx = 0, hy = 0] = objects.placements.slice(ordinal * 3, ordinal * 3 + 2);
          entries.push({
            x: halfCellToScreenX(hx, hy),
            y: halfCellToScreenY(hy),
            scale: 1,
            lift: 0,
            frames: [below],
            decor: false,
            phase: 0,
            source: { resource: null, pixelWidth: 0, pixelHeight: 0 },
          } as unknown as MapObjectSprite);
        }
        return { entries };
      };
      const surface = rowSurface(() => undefined);
      const landscape = createDrawnLandscape(terrain, surface, loader, REACH, new Uint8Array(WIDTH * HEIGHT));
      await landscape.load();
      // The tree at (2, 2): its picture spans 60 to 80 px below its feet.
      const x = halfCellToScreenX(TREE.hx, TREE.hy);
      const y = halfCellToScreenY(TREE.hy) + 70;
      expect(landscape.objectAt(x, y, 0)).toBe(node(TREE.hx, TREE.hy));
    });

    it('picks a decor row by the picture its sprite draws', async () => {
      const { terrain } = openMap();
      // Every object stands as a picture 20 px wide whose top lies 60 px below its feet.
      const look: DecorLook = {
        source: { resource: null, pixelWidth: 0, pixelHeight: 0 } as unknown as DecorLook['source'],
        frames: [{ offsetX: -10, offsetY: 60, width: 20, height: 20, x: 0, y: 0 }],
      };
      const loader = async (objects: MapObjectsData): Promise<LoadedLandscape> => {
        const entries: DecorRow[] = [];
        for (let ordinal = 0; ordinal * 3 < objects.placements.length; ordinal++) {
          const [hx = 0, hy = 0] = objects.placements.slice(ordinal * 3, ordinal * 3 + 2);
          entries.push({ look, hx, hy, phase: 0, lift: 0, brightness: undefined, tint: undefined });
        }
        return { entries };
      };
      const rows = new Map<DecorHandle, DecorRow>();
      const surface: LandscapeSurface = {
        ...rowSurface(() => undefined, rows),
        mapObjectRowSprite: (handle) => {
          const row = rows.get(handle);
          if (row === undefined) throw new Error(`no row ${handle}`);
          return spriteOfRow(row);
        },
      };
      const landscape = createDrawnLandscape(terrain, surface, loader, REACH, new Uint8Array(WIDTH * HEIGHT));
      await landscape.load();
      const x = halfCellToScreenX(TREE.hx, TREE.hy);
      const y = halfCellToScreenY(TREE.hy) + 70;
      expect(landscape.objectAt(x, y, 0)).toBe(node(TREE.hx, TREE.hy));
      expect(landscape.boundsAt(node(TREE.hx, TREE.hy))?.minY).toBe(halfCellToScreenY(TREE.hy) + 60);
    });
  },
);
