import type {
  LandscapeLoader,
  LoadedLandscape,
  MapObjectsData,
} from '@open-northland/content/object-gfx/objects';
import { HALF_CELLS_PER_CELL, NEUTRAL_TINT, type NodeBox } from '@open-northland/data';
import { type EditorTerrain, NO_CHEST, NO_OBJECT } from '@open-northland/editor/model';
import { diag } from '@open-northland/platform/log';
import {
  type CellBox,
  type DecorBuild,
  type DecorHandle,
  type DecorRow,
  type DecorRowChange,
  isDecorRow,
  type MapObjectSprite,
  mapObjectBounds,
  mapObjectPixelHit,
  type RowLikeness,
  spriteOfRow,
  TILE_HALF_H,
  TILE_HALF_W,
} from '@open-northland/render';
import { type MovedCells, takeMovedCells } from './moved-cells.js';

/** The renderer's layer of landscape objects, as the editor writes it: each change takes out
 *  `removed` and `rows.removed`, draws `moves` and `rows.moved` and puts in `added`, in that order,
 *  answering the handles of the rows it put in (`WorldRenderer.changeMapObjects`). */
export interface LandscapeSurface {
  changeMapObjects(
    removed: readonly MapObjectSprite[],
    moves: ReadonlyMap<MapObjectSprite, MapObjectSprite>,
    added: readonly (MapObjectSprite | DecorRow)[],
    build?: DecorBuild,
    rows?: DecorRowChange,
  ): readonly DecorHandle[];
  mapObjectRowSprite(handle: DecorHandle): MapObjectSprite;
  mapObjectRow(handle: DecorHandle): DecorRow;
  compareMapObjectRow(handle: DecorHandle, row: DecorRow): RowLikeness;
}

/** A node's object as it was last placed, unless it is a decor row on the layer: what it is, and the
 *  sprite, or the row off the layer, that draws it. */
interface Placed {
  /** Its type's index into the map's object names. */
  readonly type: number;
  readonly level: number;
  readonly drawn: MapObjectSprite | DecorRow;
}

/** A node with no decor row on the layer. */
const NO_HANDLE = -1;
/** Numbers noted per row a change adds: its node, type and level. */
const ROW_NOTE = 3;

/** What a change takes off the layer: sprites, and rows by their handles. */
interface Removed {
  readonly sprites: MapObjectSprite[];
  readonly rows: DecorHandle[];
}

/** Which nodes are to be placed again: the node `(hx, hy)`, and whether any of the nodes `minHx` to
 *  `maxHx` of row `hy` is, so a walk passes over a run of nodes none of which is. */
interface NodeTest {
  at(hx: number, hy: number): boolean;
  anyOf(minHx: number, maxHx: number, hy: number): boolean;
}

/** A band of a box's objects as the loader reads them, placement by placement with its node and type
 *  name. */
interface Listed {
  readonly objects: MapObjectsData;
  readonly nodes: readonly number[];
  /** Per placement, its type's index into the map's object names. */
  readonly typeOf: readonly number[];
  /** The last row listed. */
  readonly maxHy: number;
}

/** A changed cell's brightness is read between cell centres, so it shades ground a cell further. */
const SHADE_SAMPLE_CELLS = 1;
/** World px between two nodes of a row, and between two rows of the half-cell lattice. */
const NODE_STEP_X = TILE_HALF_W;
const NODE_STEP_Y = TILE_HALF_H / 2;
/** The clock a still view reads its pictures at. */
const STILL_TICK = 0;
/** The flat decor of a block is batched once the view first shows it, so opening a large map pays for
 *  the blocks on screen. */
const DECOR_BUILD: DecorBuild = 'whenShown';
const NO_MOVES: ReadonlyMap<MapObjectSprite, MapObjectSprite> = new Map();
const NO_ROW_MOVES: ReadonlyMap<DecorHandle, DecorRow> = new Map();
/** The placements a change places in one task: about a tenth of a second's work on a desktop. */
export const SLICE_PLACEMENTS = 50_000;

/** Resolves in a task after this one, past what the page draws meanwhile. */
function nextTask(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve));
}

/**
 * The map's landscape objects on the renderer, one per node of the terrain's object lanes, each shaded by
 * the ground under its whole footprint (`footprintReach`). A change places its box's objects again through
 * the map's loader, in the order told, once their art is read. Objects on bare nodes, which the world
 * draws itself or builds over, stay off the layer until the node is bare no more.
 */
export interface DrawnLandscape {
  /** Draw every object of the map, in node order, handing `heard` the list of each band placed;
   *  rejects when the loader does. */
  load(heard?: (objects: MapObjectsData) => void): Promise<void>;
  /** The object lanes changed inside `box`. */
  objectsChanged(box: NodeBox): void;
  /** The heights or the shade changed inside `box`: the objects whose node or walk footprint lies near
   *  a moved cell of it take the new ground. */
  groundChanged(box: CellBox): void;
  /** The nodes the world draws itself or stands on, row-major over the half-cell lattice. */
  setBare(nodes: ReadonlySet<number>): void;
  /** Resolves once every change told so far is drawn. */
  settled(): Promise<void>;
  /** The sprite the loader gives an object of `type` at `level`, standing on the map's first node; null
   *  for a type that draws none. Its frames are what a placed one draws. */
  sprite(type: string, level: number): Promise<MapObjectSprite | null>;
  /** The node of the object drawn front-most under world point `(wx, wy)`: a standing object before
   *  flat decor, and of two alike the one whose feet stand nearer; null where none is drawn. A picture
   *  whose larger side is under `least` world px is passed over. `maxLift` is the ground's highest lift.
   *  Its cost is the nodes a picture can reach the point from. */
  objectAt(wx: number, wy: number, maxLift: number, least?: number): number | null;
  /** The world box of the picture the object on `node` draws; undefined where none is drawn. */
  boundsAt(node: number): ReturnType<typeof mapObjectBounds>;
  /** Stops drawing before the layer goes: a change still being placed asks the loader and the layer
   *  for nothing more, and a later one does nothing. */
  dispose(): void;
}

/** Which objects stand near a moved cell: the cells whose box a {@link DrawnLandscape.groundChanged} of
 *  that one cell would place the object again in. */
function nearMoved(cells: MovedCells, footprintReach: number): NodeTest {
  const first = (node: number): number =>
    Math.ceil((node - footprintReach + 1) / HALF_CELLS_PER_CELL) - SHADE_SAMPLE_CELLS - 1;
  const last = (node: number): number =>
    Math.floor((node + footprintReach) / HALF_CELLS_PER_CELL) + SHADE_SAMPLE_CELLS;
  // A node's cells grow with its column, so a run's are those of its ends and between.
  const anyOf = (minHx: number, maxHx: number, hy: number): boolean =>
    cells.anyWithin(first(minHx), last(maxHx), first(hy), last(hy));
  return { at: (hx, hy) => anyOf(hx, hx, hy), anyOf };
}

/** The nodes a walk with a {@link NodeTest} asks about at once: a run none of which is kept is passed
 *  over. An editor design value. */
const KEPT_RUN_NODES = 32;

/** `moved` marks the cells whose height or shade moved (`GroundScene.moved`). */
export function createDrawnLandscape(
  terrain: EditorTerrain,
  surface: LandscapeSurface,
  loader: LandscapeLoader,
  footprintReach: number,
  moved: Uint8Array,
): DrawnLandscape {
  const { lanes, names } = terrain;
  const nodeWidth = terrain.width * HALF_CELLS_PER_CELL;
  const nodeHeight = terrain.height * HALF_CELLS_PER_CELL;
  /** The decor row on the layer for each node, row-major; {@link NO_HANDLE} where none is. */
  const handles = new Int32Array(nodeWidth * nodeHeight).fill(NO_HANDLE);
  /** What each row handle on the layer is: its type's name index and its level. */
  const rows = { type: new Uint32Array(0), level: new Int32Array(0) };
  /** Every other object placed, by node: a sprite, or a decor row while its node is bare. */
  const placed = new Map<number, Placed>();
  /** 1 for each node `handles` or `placed` holds, row-major: a box's walk reads it before the map. */
  const held = new Uint8Array(nodeWidth * nodeHeight);
  /** Whether any object was placed yet: before, a walk for objects gone finds none. */
  let anyPlaced = false;
  /** How far the pictures drawn so far reach from their nodes, in world px: up, down and to a side,
   *  which bounds the nodes a pick looks at. */
  const reach = { up: 0, down: 0, side: 0 };
  /** The frame lists whose reach is in `reach`: a row's picture reaches as far whatever its lift. */
  const reached = new WeakSet<object>();
  const stretchReach = (drawn: MapObjectSprite | DecorRow): void => {
    const frames = isDecorRow(drawn) ? drawn.look.frames : drawn.frames;
    if (isDecorRow(drawn) && reached.has(frames)) return;
    const sprite = isDecorRow(drawn) ? spriteOfRow(drawn) : drawn;
    const bounds = stillBounds(sprite);
    if (bounds === undefined) return;
    const feet = sprite.y - (sprite.lift ?? 0);
    reach.up = Math.max(reach.up, feet - bounds.minY);
    reach.down = Math.max(reach.down, bounds.maxY - feet);
    reach.side = Math.max(reach.side, sprite.x - bounds.minX, bounds.maxX - sprite.x);
    if (isDecorRow(drawn)) reached.add(frames);
  };
  /** Note `handle` on the layer as a row of type `type` at `level`. */
  const holdRow = (node: number, handle: DecorHandle, type: number, level: number): void => {
    handles[node] = handle;
    if (handle >= rows.type.length) {
      const length = Math.max(handle + 1, rows.type.length * 2);
      const type = new Uint32Array(length);
      type.set(rows.type);
      const levels = new Int32Array(length);
      levels.set(rows.level);
      rows.type = type;
      rows.level = levels;
    }
    rows.type[handle] = type;
    rows.level[handle] = level;
  };
  /** The sprite drawing the object on `node`, where one is drawn. */
  const spriteAt = (node: number): MapObjectSprite | undefined => {
    if (bare.has(node)) return undefined;
    const handle = handles[node] ?? NO_HANDLE;
    if (handle !== NO_HANDLE) return surface.mapObjectRowSprite(handle);
    const drawn = placed.get(node)?.drawn;
    return drawn === undefined || isDecorRow(drawn) ? undefined : drawn;
  };
  let bare: ReadonlySet<number> = new Set();
  let queue: Promise<void> = Promise.resolve();
  let disposed = false;

  /** Run `task` after every task before it, whatever became of them. */
  const enqueue = (task: () => Promise<void> | void): void => {
    queue = queue.then(task).catch((error: unknown) => {
      diag.warn('content', `landscape objects not drawn (${String(error)})`);
    });
  };

  /** Calls `visit` with each node of row `hy` from `minHx` to `maxHx` that `keep` keeps, every one
   *  without it, in order. */
  const forEachKept = (
    minHx: number,
    maxHx: number,
    hy: number,
    keep: NodeTest | undefined,
    visit: (node: number, hx: number, hy: number) => void,
  ): void => {
    const first = hy * nodeWidth;
    if (keep === undefined) {
      for (let hx = minHx; hx <= maxHx; hx++) visit(first + hx, hx, hy);
      return;
    }
    if (!keep.anyOf(minHx, maxHx, hy)) return;
    for (let start = minHx; start <= maxHx; start += KEPT_RUN_NODES) {
      const end = Math.min(maxHx, start + KEPT_RUN_NODES - 1);
      if (!keep.anyOf(start, end, hy)) continue;
      for (let hx = start; hx <= end; hx++) if (keep.at(hx, hy)) visit(first + hx, hx, hy);
    }
  };

  /** The objects the lanes hold in the rows of `box` from `minHy` as a list the loader reads, with the
   *  node and the type of each; only the nodes `keep` keeps. The list ends with the first row that brings
   *  it to {@link SLICE_PLACEMENTS}, or with the box. */
  const listed = (box: NodeBox, minHy: number, keep: NodeTest | undefined): Listed => {
    const types: string[] = [];
    const typeIndex = new Map<string, number>();
    const placements: number[] = [];
    const levels: number[] = [];
    const tints: number[] = [];
    let tinted = false;
    const nodes: number[] = [];
    const typeOf: number[] = [];
    const visit = (node: number, hx: number, hy: number): void => {
      const object = lanes.objectType[node] ?? NO_OBJECT;
      // The empty value lies past an array's indexes, where a read is a slow property lookup.
      if (object === NO_OBJECT) return;
      const type = names.objects[object];
      if (type === undefined) return;
      let index = typeIndex.get(type);
      if (index === undefined) {
        index = types.length;
        typeIndex.set(type, index);
        types.push(type);
      }
      placements.push(hx, hy, index);
      // A chest's entry is the number of its contents, as lowering writes it for a match.
      const chest = lanes.objectChest[node] ?? NO_CHEST;
      levels.push(chest === NO_CHEST ? (lanes.objectLevel[node] ?? 0) : chest);
      const tint = lanes.objectTint[node] ?? NEUTRAL_TINT;
      tints.push(tint);
      tinted ||= tint !== NEUTRAL_TINT;
      nodes.push(node);
      typeOf.push(object);
    };
    let hy = minHy;
    for (; hy <= box.maxHy && nodes.length < SLICE_PLACEMENTS; hy++)
      forEachKept(box.minHx, box.maxHx, hy, keep, visit);
    return {
      objects: { types, placements, levels, ...(tinted ? { tints } : {}) },
      nodes,
      typeOf,
      maxHy: hy - 1,
    };
  };

  const clip = (box: NodeBox): NodeBox => ({
    minHx: Math.max(0, box.minHx),
    maxHx: Math.min(nodeWidth - 1, box.maxHx),
    minHy: Math.max(0, box.minHy),
    maxHy: Math.min(nodeHeight - 1, box.maxHy),
  });

  /** Place the objects of `box` again, of its nodes those `keep` keeps, and bring the layer to them. A
   *  box of more than {@link SLICE_PLACEMENTS} objects is listed and placed in bands of rows that many
   *  at a time, a task apart, so a large map's load leaves the page free to draw between them. */
  const refresh = async (
    asked: NodeBox,
    keep?: NodeTest,
    heard?: (objects: MapObjectsData) => void,
  ): Promise<void> => {
    const box = clip(asked);
    for (let minHy = box.minHy; minHy <= box.maxHy; ) {
      if (minHy > box.minHy) await nextTask();
      // A view torn down between bands, or while the loader drew one, places nothing more.
      if (disposed) return;
      const { objects, nodes, typeOf, maxHy } = listed(box, minHy, keep);
      const loaded = nodes.length === 0 ? null : await loader(objects);
      if (disposed) return;
      const removed: Removed = { sprites: [], rows: [] };
      removeGone({ ...box, minHy, maxHy }, nodes, keep, removed);
      place(objects, nodes, typeOf, loaded, removed);
      heard?.(objects);
      minHy = maxHy + 1;
    }
  };

  /** Take the objects of `box` placed before whose node, of those `keep` keeps, holds none of `nodes`
   *  now, adding what drew them on the layer to `removed`. */
  const removeGone = (
    box: NodeBox,
    nodes: readonly number[],
    keep: NodeTest | undefined,
    removed: Removed,
  ): void => {
    if (!anyPlaced) return;
    // `nodes` ascend as the box is walked, so one cursor tells which node still holds an object.
    let next = 0;
    const visit = (node: number): void => {
      if (nodes[next] === node) {
        next++;
        return;
      }
      if (held[node] === 0) return;
      takeOff(node, removed);
    };
    for (let hy = box.minHy; hy <= box.maxHy; hy++) forEachKept(box.minHx, box.maxHx, hy, keep, visit);
  };

  /** Forget the object on `node`, adding what drew it on the layer to `removed`. */
  const takeOff = (node: number, removed: Removed): void => {
    held[node] = 0;
    const handle = handles[node] ?? NO_HANDLE;
    if (handle !== NO_HANDLE) {
      handles[node] = NO_HANDLE;
      removed.rows.push(handle);
      return;
    }
    const before = placed.get(node);
    if (before === undefined) return;
    placed.delete(node);
    if (!bare.has(node) && !isDecorRow(before.drawn)) removed.sprites.push(before.drawn);
  };

  /** Bring the layer to the placements of `objects`, as `loaded` drew them, taking `removed` off it
   *  first. */
  const place = (
    objects: MapObjectsData,
    nodes: readonly number[],
    typeOf: readonly number[],
    loaded: LoadedLandscape | null,
    removed: Removed,
  ): void => {
    const moves = new Map<MapObjectSprite, MapObjectSprite>();
    const movedRows = new Map<DecorHandle, DecorRow>();
    const added: (MapObjectSprite | DecorRow)[] = [];
    /** The node, type and level of each row of `added`, in order, which its handle is noted for. */
    const addedRows: number[] = [];
    const add = (node: number, type: number, level: number, entry: MapObjectSprite | DecorRow): void => {
      added.push(entry);
      if (isDecorRow(entry)) addedRows.push(node, type, level);
    };
    for (let ordinal = 0; ordinal < nodes.length; ordinal++) {
      const node = nodes[ordinal] ?? 0;
      const type = typeOf[ordinal] ?? 0;
      const name = names.objects[type];
      const level = objects.levels?.[ordinal] ?? 0;
      const entry = loaded?.entries[ordinal];
      const shown = !bare.has(node);
      const handle = handles[node] ?? NO_HANDLE;
      if (handle !== NO_HANDLE) {
        // A row on the layer, so its node is shown.
        const same = names.objects[rows.type[handle] ?? 0] === name && rows.level[handle] === level;
        const likeness =
          same && entry !== undefined && isDecorRow(entry)
            ? surface.compareMapObjectRow(handle, entry)
            : 'other';
        if (likeness === 'same') continue;
        if (likeness === 'moved' && entry !== undefined && isDecorRow(entry)) {
          movedRows.set(handle, entry);
          rows.type[handle] = type;
          stretchReach(entry);
          continue;
        }
        takeOff(node, removed);
      }
      const before = placed.get(node);
      const same = before !== undefined && names.objects[before.type] === name && before.level === level;
      if (entry !== undefined && same && standsAlike(before.drawn, entry)) continue;
      if (entry !== undefined && same && shown && !isDecorRow(before.drawn) && !isDecorRow(entry))
        moves.set(before.drawn, entry);
      else {
        if (before !== undefined && shown && !isDecorRow(before.drawn)) removed.sprites.push(before.drawn);
        if (entry !== undefined && shown) add(node, type, level, entry);
      }
      // A type that draws nothing leaves nothing; a row on a shown node is noted by its handle.
      placed.delete(node);
      held[node] = entry === undefined ? 0 : 1;
      if (entry === undefined) continue;
      anyPlaced = true;
      if (!shown || !isDecorRow(entry)) placed.set(node, { type, level, drawn: entry });
      stretchReach(entry);
    }
    const changes = removed.sprites.length + removed.rows.length + moves.size + movedRows.size + added.length;
    if (changes === 0) return;
    const given = surface.changeMapObjects(removed.sprites, moves, added, DECOR_BUILD, {
      removed: removed.rows,
      moved: movedRows,
    });
    for (let at = 0; at < given.length; at++) {
      const handle = given[at] ?? NO_HANDLE;
      const node = addedRows[at * ROW_NOTE] ?? 0;
      if (handle !== NO_HANDLE)
        holdRow(node, handle, addedRows[at * ROW_NOTE + 1] ?? 0, addedRows[at * ROW_NOTE + 2] ?? 0);
    }
  };

  return {
    load: (heard) =>
      new Promise((resolve, reject) => {
        const map = { minHx: 0, maxHx: nodeWidth - 1, minHy: 0, maxHy: nodeHeight - 1 };
        enqueue(() => refresh(map, undefined, heard).then(resolve, reject));
      }),
    objectsChanged: (box) =>
      enqueue(async () => {
        await refresh(box);
      }),
    groundChanged: (box) => {
      // Taken now, when the renderer has drawn the moved cells of `box`: a later change marks its own.
      const cells = takeMovedCells(moved, terrain.width, box);
      if (cells === null) return;
      const keep = nearMoved(cells, footprintReach);
      enqueue(async () => {
        await refresh(
          {
            minHx: (box.minCol - SHADE_SAMPLE_CELLS) * HALF_CELLS_PER_CELL - footprintReach,
            maxHx: (box.maxCol + SHADE_SAMPLE_CELLS + 1) * HALF_CELLS_PER_CELL - 1 + footprintReach,
            minHy: (box.minRow - SHADE_SAMPLE_CELLS) * HALF_CELLS_PER_CELL - footprintReach,
            maxHy: (box.maxRow + SHADE_SAMPLE_CELLS + 1) * HALF_CELLS_PER_CELL - 1 + footprintReach,
          },
          keep,
        );
      });
    },
    setBare: (next) =>
      enqueue(() => {
        if (disposed) return;
        const back: (MapObjectSprite | DecorRow)[] = [];
        /** The node, type and level of each row of `back`, in order. */
        const backRows: number[] = [];
        for (const node of bare) {
          const before = next.has(node) ? undefined : placed.get(node);
          if (before === undefined) continue;
          back.push(before.drawn);
          if (!isDecorRow(before.drawn)) continue;
          placed.delete(node);
          backRows.push(node, before.type, before.level);
        }
        const covered: MapObjectSprite[] = [];
        const coveredRows: DecorHandle[] = [];
        for (const node of next) {
          if (bare.has(node)) continue;
          const handle = handles[node] ?? NO_HANDLE;
          if (handle !== NO_HANDLE) {
            const drawn = surface.mapObjectRow(handle);
            placed.set(node, { type: rows.type[handle] ?? 0, level: rows.level[handle] ?? 0, drawn });
            handles[node] = NO_HANDLE;
            coveredRows.push(handle);
            continue;
          }
          const drawn = placed.get(node)?.drawn;
          if (drawn !== undefined && !isDecorRow(drawn)) covered.push(drawn);
        }
        bare = next;
        if (covered.length === 0 && coveredRows.length === 0 && back.length === 0) return;
        const given = surface.changeMapObjects(covered, NO_MOVES, back, DECOR_BUILD, {
          removed: coveredRows,
          moved: NO_ROW_MOVES,
        });
        for (let at = 0; at < given.length; at++) {
          const handle = given[at] ?? NO_HANDLE;
          const node = backRows[at * ROW_NOTE] ?? 0;
          if (handle !== NO_HANDLE)
            holdRow(node, handle, backRows[at * ROW_NOTE + 1] ?? 0, backRows[at * ROW_NOTE + 2] ?? 0);
        }
      }),
    settled: () => queue,
    dispose: () => {
      disposed = true;
    },
    sprite: async (type, level) => {
      const [entry] = (await loader({ types: [type], placements: [0, 0, 0], levels: [level] })).entries;
      if (entry === undefined) return null;
      return isDecorRow(entry) ? spriteOfRow(entry) : entry;
    },
    objectAt(wx, wy, maxLift, least = 0) {
      const box = clip({
        minHx: Math.floor((wx - reach.side) / NODE_STEP_X),
        maxHx: Math.ceil((wx + reach.side) / NODE_STEP_X),
        minHy: Math.floor((wy - reach.down) / NODE_STEP_Y) - 1,
        maxHy: Math.ceil((wy + reach.up + maxLift) / NODE_STEP_Y),
      });
      let best: { readonly node: number; readonly sprite: MapObjectSprite } | null = null;
      for (let hy = box.minHy; hy <= box.maxHy; hy++) {
        for (let hx = box.minHx; hx <= box.maxHx; hx++) {
          const node = hy * nodeWidth + hx;
          if (held[node] === 0) continue;
          const sprite = spriteAt(node);
          if (sprite === undefined || !covers(sprite, wx, wy) || !drawnAtLeast(sprite, least)) continue;
          if (best === null || inFront(sprite, best.sprite)) best = { node, sprite };
        }
      }
      return best?.node ?? null;
    },
    boundsAt(node) {
      const sprite = spriteAt(node);
      return sprite === undefined ? undefined : stillBounds(sprite);
    },
  };
}

/** `sprite` without the blank frames its loop pauses on, so a still view of it always has a picture. */
function withoutPauses(sprite: MapObjectSprite): MapObjectSprite {
  const frames = sprite.frames.filter((frame) => frame.width > 0 && frame.height > 0);
  return frames.length === sprite.frames.length ? sprite : { ...sprite, frames };
}

/** The world-px box of `sprite`'s picture in a still view. */
function stillBounds(sprite: MapObjectSprite): ReturnType<typeof mapObjectBounds> {
  return mapObjectBounds(withoutPauses(sprite), STILL_TICK);
}

/** Whether `sprite`'s picture holds world point `(wx, wy)`: a solid texel, or its box where the page's
 *  texels cannot be read. */
function covers(sprite: MapObjectSprite, wx: number, wy: number): boolean {
  const bounds = stillBounds(sprite);
  if (bounds === undefined || wx < bounds.minX || wx >= bounds.maxX || wy < bounds.minY || wy >= bounds.maxY)
    return false;
  return mapObjectPixelHit(withoutPauses(sprite), STILL_TICK, wx, wy) ?? true;
}

/** Whether the larger side of `sprite`'s picture is `least` world px or more. */
function drawnAtLeast(sprite: MapObjectSprite, least: number): boolean {
  if (least <= 0) return true;
  const bounds = stillBounds(sprite);
  return bounds !== undefined && Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY) >= least;
}

/** Whether `a` draws over `b`: a standing object over flat decor, else the one whose feet stand lower. */
function inFront(a: MapObjectSprite, b: MapObjectSprite): boolean {
  return a.decor !== b.decor ? !a.decor : a.y > b.y;
}

/** Whether two drawings of one object type and level stand on ground of one lift and shade and are
 *  tinted alike, so the first draws what the second would. */
function standsAlike(a: MapObjectSprite | DecorRow, b: MapObjectSprite | DecorRow): boolean {
  if (isDecorRow(a) || isDecorRow(b))
    return (
      isDecorRow(a) &&
      isDecorRow(b) &&
      a.lift === b.lift &&
      a.brightness === b.brightness &&
      a.tint === b.tint
    );
  return (
    a.lift === b.lift &&
    a.brightness === b.brightness &&
    a.tint === b.tint &&
    a.once?.rest?.lift === b.once?.rest?.lift &&
    a.once?.rest?.brightness === b.once?.rest?.brightness
  );
}
