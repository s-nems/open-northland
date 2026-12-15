import {
  applyMinimapGroundMode,
  type CellBox,
  changedMinimapTilesOf,
  changeMinimapObjectCounts,
  MINIMAP_DEPOSIT_KINDS,
  MINIMAP_TILE_PX,
  type MinimapCellFieldChange,
  type MinimapCellFieldState,
  type MinimapFeature,
  type MinimapGroundMode,
  type MinimapObjectChanges,
  type MinimapObjectCounts,
  type MinimapObjectLanes,
  type MinimapObjects,
  type MinimapScene,
  minimapCellFieldState,
  minimapLanesOfCounts,
  minimapObjectCounts,
  minimapScene,
  rasterizeMinimapRegion,
  relaidMinimapCellField,
  type SceneTerrain,
} from '@open-northland/render/data';

/** The object types a baker's placements name, each a minimap feature by its own name. */
export const MINIMAP_OBJECT_TYPES: readonly MinimapFeature[] = ['forest', ...MINIMAP_DEPOSIT_KINDS];
const FEATURE_BY_TYPE: ReadonlyMap<string, MinimapFeature> = new Map(MINIMAP_OBJECT_TYPES.map((f) => [f, f]));
const featureOf = (type: string): MinimapFeature | undefined => FEATURE_BY_TYPE.get(type);

/**
 * The minimap scene as plain lanes a worker can take: each cell's ground colour is resolved up front,
 * since the scene's colour callback cannot cross threads.
 */
export interface MinimapBakeScene
  extends Omit<MinimapScene, 'colourOfCell' | 'forest' | 'depositKind' | 'depositDensity'> {
  /** `0xRRGGBB` per cell, row-major. */
  readonly colours: Uint32Array;
}

/** What one bake draws with: the objects as a whole, replacing the last ones, or changes to them. */
export interface MinimapBakeObjects {
  readonly objects?: MinimapObjects;
  readonly changes?: MinimapObjectChanges;
}

export type MinimapBakeRequest =
  | { readonly kind: 'scene'; readonly scene: MinimapBakeScene }
  | { readonly kind: 'patch'; readonly box: CellBox; readonly part: MinimapBakeScene }
  | ({
      readonly kind: 'bake';
      readonly id: number;
      readonly width: number;
      readonly height: number;
      readonly mode: MinimapGroundMode;
    } & MinimapBakeObjects);

/** A bake's picture: the whole ground in its mode, or the rows a change of objects moved. */
export interface MinimapGroundPicture {
  /** The whole picture, or with `rows` the full-width rows of those bands, one after the other. */
  readonly rgba: Uint8Array;
  /** `[start, end)` row pairs, ascending and disjoint, when only they changed since the last picture of
   *  the same size and mode; empty when nothing did. */
  readonly rows?: readonly number[];
}

export interface MinimapBakeReply extends MinimapGroundPicture {
  readonly id: number;
}

/** Rasterizes one map's scene in a ground mode; objects or changes passed to a bake persist for the
 *  later ones. Their types are {@link MINIMAP_OBJECT_TYPES}. Bakes answer in the order asked, each
 *  picture of rows following the picture before it. */
export interface MinimapBaker {
  bake(
    width: number,
    height: number,
    mode: MinimapGroundMode,
    objects?: MinimapBakeObjects,
  ): Promise<MinimapGroundPicture>;
  dispose(): void;
}

export type MinimapBakerFactory = (scene: MinimapBakeScene) => MinimapBaker;

/** A baker whose scene takes the cells of a box written anew, as an edit of the ground leaves them. */
export interface MinimapPatchBaker extends MinimapBaker {
  /** Writes the cells of `box` from `part`, the scene of the box alone; the next bake repaints the tiles
   *  they moved. */
  patch(box: CellBox, part: MinimapBakeScene): void;
}

/** Pack a terrain's minimap scene, without object lanes, for a baker. */
export function minimapBakeScene(
  terrain: SceneTerrain,
  colourOfCell: (cell: number, typeId: number) => number,
): MinimapBakeScene {
  const { colourOfCell: resolve, ...lanes } = minimapScene(terrain, colourOfCell);
  const colours = new Uint32Array(lanes.width * lanes.height);
  for (let cell = 0; cell < colours.length; cell++) {
    colours[cell] = resolve(cell, lanes.typeIds?.[cell] ?? 0);
  }
  return { ...lanes, colours };
}

export type MinimapGroundBake = (
  width: number,
  height: number,
  mode: MinimapGroundMode,
  objects?: MinimapBakeObjects,
) => MinimapGroundPicture;

/** A packed scene's bake. A patch writes lanes of the bake's own, each copied from the scene at its
 *  first patch: the scene given is never written, and a bake never patched copies nothing. */
export interface CachedMinimapBake {
  readonly bake: MinimapGroundBake;
  /** As {@link MinimapPatchBaker.patch}. */
  patch(box: CellBox, part: MinimapBakeScene): void;
}

/** The natural picture of one size and its grade in the last mode. */
interface KeptPicture {
  readonly width: number;
  readonly height: number;
  readonly natural: Uint8Array;
  graded: Uint8Array;
  mode: MinimapGroundMode;
}

/** Bytes a pixel of a ground picture. */
export const RGBA = 4;
const OPAQUE = 0xff;

/**
 * The ground of a packed scene in a mode, each answer a fresh buffer the caller may transfer. The
 * natural picture of the last size is kept with the scene's cell field, so a bake that changes only the
 * mode grades it again (on a 1880x834 raster 8 to 9 ms of CPU, Node, M2 Pro, against about 445 ms for
 * the whole raster), and one that only changes objects or follows a patch lays the field again where
 * they changed (`relaidMinimapCellField`), repaints the tiles whose field moved and answers their rows.
 * The hidden mode draws no ground, so it skips the raster and leaves the next mode that needs one to
 * draw the whole picture.
 */
export function createCachedMinimapBake(packed: MinimapBakeScene): CachedMinimapBake {
  let scene = packed;
  /** The lanes a patch copied out of the packed scene, which later patches write in place. */
  const owned = new Map<PatchedLane, WritableLane>();
  const colourOfCell = (cell: number): number => scene.colours[cell] ?? 0;
  let counts: MinimapObjectCounts | null = null;
  let lanes: MinimapObjectLanes | undefined;
  let kept: KeptPicture | null = null;
  /** The cell field as of the last bake that read one, and the cells and water a patch or an object
   *  change moved since; null before the first, and after objects given whole. */
  let field: MinimapCellFieldState | null = null;
  let moved: CellBox | null = null;
  let waterMoved = false;
  /** Whether a patch wrote the scene since the last bake. */
  let patched = false;
  const sceneOf = (): MinimapScene => ({ ...scene, colourOfCell, ...lanes });
  const note = (box: CellBox): void => {
    moved = moved === null ? box : joinedBox(moved, box);
  };
  /** The field as the scene stands, and what changed in it since it was last read; null for a field
   *  read anew whole. */
  const fieldNow = (): {
    readonly state: MinimapCellFieldState;
    readonly change: MinimapCellFieldChange | null;
  } => {
    if (field === null) {
      field = minimapCellFieldState(sceneOf());
      moved = null;
      waterMoved = false;
      return { state: field, change: null };
    }
    const box = moved;
    const water = waterMoved;
    moved = null;
    waterMoved = false;
    return {
      state: field,
      change: box === null ? null : relaidMinimapCellField(field, sceneOf(), box, water),
    };
  };

  const bake: MinimapGroundBake = (width, height, mode, { objects, changes } = {}) => {
    if (objects !== undefined) {
      counts = minimapObjectCounts(scene.width, scene.height, objects, featureOf);
      field = null;
    }
    if (changes !== undefined) {
      counts ??= minimapObjectCounts(scene.width, scene.height, { types: [], placements: [] }, featureOf);
      changeMinimapObjectCounts(counts, changes, featureOf);
    }
    const objectsMoved = objects !== undefined || changes !== undefined;
    if (objectsMoved && counts !== null) {
      const next = minimapLanesOfCounts(counts);
      if (field !== null) {
        const box = changedLaneCells(lanes, next, scene.width, scene.height);
        if (box !== null) note(box);
      }
      lanes = next;
    }
    const pictureMoved = objectsMoved || patched;
    patched = false;
    if (mode === 'hidden') {
      // The flat picture replaces the kept grade, so the next mode grades the whole picture again.
      if (pictureMoved) kept = null;
      else if (kept !== null) kept.mode = mode;
      return { rgba: applyMinimapGroundMode(opaqueRaster(width, height), mode) };
    }
    if (kept === null || kept.width !== width || kept.height !== height || objects !== undefined) {
      const { state } = fieldNow();
      const natural = new Uint8Array(width * height * RGBA);
      rasterizeMinimapRegion(scene, state.field, width, height, natural, 0, 0, width, height);
      const graded = applyMinimapGroundMode(natural, mode, new Uint8Array(natural.length));
      kept = { width, height, natural, graded, mode };
      return { rgba: graded.slice() };
    }
    let rows: number[] = [];
    if (pictureMoved) {
      const { state, change } = fieldNow();
      if (change !== null) rows = repaintChanged(scene, kept, state.field, change);
    }
    if (mode !== kept.mode) {
      kept.mode = mode;
      kept.graded = applyMinimapGroundMode(kept.natural, mode, kept.graded);
      return { rgba: kept.graded.slice() };
    }
    const rowBytes = width * RGBA;
    let total = 0;
    for (let i = 0; i < rows.length; i += 2) total += ((rows[i + 1] ?? 0) - (rows[i] ?? 0)) * rowBytes;
    const rgba = new Uint8Array(total);
    let at = 0;
    for (let i = 0; i < rows.length; i += 2) {
      const band = kept.graded.subarray((rows[i] ?? 0) * rowBytes, (rows[i + 1] ?? 0) * rowBytes);
      rgba.set(band, at);
      at += band.length;
    }
    return { rgba, rows };
  };
  return {
    bake,
    patch(box, part) {
      const columns = box.maxCol - box.minCol + 1;
      for (const name of PATCHED_LANES) {
        const values = part[name];
        if (values === undefined && scene[name] === undefined) continue;
        let lane = owned.get(name);
        if (lane === undefined) {
          const copied = withOwnLane(scene, name);
          scene = copied.scene;
          lane = copied.lane;
          owned.set(name, lane);
        }
        const water = WATER_LANES.has(name);
        // A lane the part lacks reads zero in its box: the box draws no water.
        for (let row = box.minRow; row <= box.maxRow; row++) {
          for (let col = box.minCol; col <= box.maxCol; col++) {
            const cell = row * scene.width + col;
            const value = values?.[(row - box.minRow) * columns + col - box.minCol] ?? 0;
            if (water && lane[cell] !== value) waterMoved = true;
            lane[cell] = value;
          }
        }
      }
      if (field !== null) note(box);
      patched = true;
    },
  };
}

/** The lanes of a packed scene a patch writes, one value a cell each, and those of its water, whose
 *  depth reads the whole map. */
const PATCHED_LANES = ['typeIds', 'elevation', 'brightness', 'water', 'deepWater', 'colours'] as const;
type PatchedLane = (typeof PATCHED_LANES)[number];
const WATER_LANES: ReadonlySet<PatchedLane> = new Set<PatchedLane>(['water', 'deepWater']);

/** A lane a bake owns, which a patch writes in place. */
type WritableLane = { [cell: number]: number };

/** `scene` with lane `name` copied into a lane of its own, zero where the scene holds none, as water a
 *  land map gains; and that lane. */
function withOwnLane(
  scene: MinimapBakeScene,
  name: PatchedLane,
): { readonly scene: MinimapBakeScene; readonly lane: WritableLane } {
  const cells = scene.width * scene.height;
  switch (name) {
    case 'typeIds': {
      const lane = Array.from({ length: cells }, (_, cell) => scene.typeIds?.[cell] ?? 0);
      return { scene: { ...scene, typeIds: lane }, lane };
    }
    case 'colours': {
      const lane = Uint32Array.from(scene.colours);
      return { scene: { ...scene, colours: lane }, lane };
    }
    case 'elevation':
    case 'brightness':
    case 'water':
    case 'deepWater': {
      const lane = new Float32Array(cells);
      const from = scene[name];
      if (from !== undefined) for (let cell = 0; cell < cells; cell++) lane[cell] = from[cell] ?? 0;
      return { scene: { ...scene, [name]: lane }, lane };
    }
  }
}

/** Repaint the tiles of `kept` whose cell field `change` moved, field `field` now, grade their rows in
 *  its mode and answer those rows as `[start, end)` bands. */
function repaintChanged(
  scene: MinimapBakeScene,
  kept: KeptPicture,
  field: Float32Array,
  change: MinimapCellFieldChange,
): number[] {
  const { width, height, natural, graded, mode } = kept;
  const tiles = changedMinimapTilesOf(scene, change, field, width, height);
  if (tiles === null) return [];
  const tilesW = Math.ceil(width / MINIMAP_TILE_PX);
  const rows: number[] = [];
  const rowBytes = width * RGBA;
  for (let ty = 0; ty * tilesW < tiles.length; ty++) {
    let any = false;
    for (let tx = 0; tx < tilesW; tx++) {
      if (tiles[ty * tilesW + tx] !== 1) continue;
      any = true;
      const x = tx * MINIMAP_TILE_PX;
      const y = ty * MINIMAP_TILE_PX;
      rasterizeMinimapRegion(
        scene,
        field,
        width,
        height,
        natural,
        x,
        y,
        x + MINIMAP_TILE_PX,
        y + MINIMAP_TILE_PX,
      );
    }
    if (!any) continue;
    const start = ty * MINIMAP_TILE_PX;
    const end = Math.min(height, start + MINIMAP_TILE_PX);
    applyMinimapGroundMode(
      natural.subarray(start * rowBytes, end * rowBytes),
      mode,
      graded.subarray(start * rowBytes, end * rowBytes),
    );
    if (rows.at(-1) === start) rows[rows.length - 1] = end;
    else rows.push(start, end);
  }
  return rows;
}

/** The box of the cells whose object lanes differ between `before` and `after`; the whole map when
 *  there were none before. */
function changedLaneCells(
  before: MinimapObjectLanes | undefined,
  after: MinimapObjectLanes,
  width: number,
  height: number,
): CellBox | null {
  if (before === undefined) return { minCol: 0, maxCol: width - 1, minRow: 0, maxRow: height - 1 };
  let box: CellBox | null = null;
  for (let cell = 0; cell < width * height; cell++) {
    if (
      before.forest[cell] === after.forest[cell] &&
      before.depositKind[cell] === after.depositKind[cell] &&
      before.depositDensity[cell] === after.depositDensity[cell]
    )
      continue;
    const col = cell % width;
    const row = (cell - col) / width;
    const at = { minCol: col, maxCol: col, minRow: row, maxRow: row };
    box = box === null ? at : joinedBox(box, at);
  }
  return box;
}

function joinedBox(a: CellBox, b: CellBox): CellBox {
  return {
    minCol: Math.min(a.minCol, b.minCol),
    maxCol: Math.max(a.maxCol, b.maxCol),
    minRow: Math.min(a.minRow, b.minRow),
    maxRow: Math.max(a.maxRow, b.maxRow),
  };
}

function opaqueRaster(width: number, height: number): Uint8Array {
  const rgba = new Uint8Array(width * height * RGBA);
  for (let i = RGBA - 1; i < rgba.length; i += RGBA) rgba[i] = OPAQUE;
  return rgba;
}

/** Each band of rows a picture of rows answers, with its pixels: the `[start, end)` rows of a picture
 *  `width` px wide. */
export function* pictureBands(
  { rgba, rows }: Required<MinimapGroundPicture>,
  width: number,
): Generator<{ readonly start: number; readonly end: number; readonly rgba: Uint8Array }> {
  let at = 0;
  for (let i = 0; i + 1 < rows.length; i += 2) {
    const start = rows[i] ?? 0;
    const end = rows[i + 1] ?? 0;
    const bytes = (end - start) * width * RGBA;
    yield { start, end, rgba: rgba.subarray(at, at + bytes) };
    at += bytes;
  }
}

/** A baker on the calling thread, for a minimap whose worker failed. */
export function createInlineMinimapBaker(scene: MinimapBakeScene): MinimapPatchBaker {
  const cached = createCachedMinimapBake(scene);
  return {
    bake: async (width, height, mode, objects) => cached.bake(width, height, mode, objects),
    patch: (box, part) => cached.patch(box, part),
    dispose: () => {},
  };
}

/** The part of a `Worker` the bake client uses, so a test can stand in for the thread. */
export interface MinimapBakeWorker {
  addEventListener(type: 'message', listener: (event: MessageEvent<MinimapBakeReply>) => void): void;
  addEventListener(type: 'error', listener: (event: ErrorEvent) => void): void;
  postMessage(request: MinimapBakeRequest): void;
  terminate(): void;
}

const spawnBakeWorker = (): MinimapBakeWorker =>
  new Worker(new URL('./bake-worker.ts', import.meta.url), { type: 'module' });

/**
 * A baker on a dedicated worker. Measured on magiczny_las at DPR 2 (Node, M2 Pro), a bake takes 37 ms
 * for the S panel (460x204), 60 to 105 ms for M to XL (760 to 940 px wide) and 445 ms for XL at 2x zoom
 * (1880x834); on the main thread that would stall frames at boot, on a resize and on a zoom. A worker error fails
 * the client for good: the pending bakes and every later one reject at once.
 */
export function createWorkerMinimapBaker(
  scene: MinimapBakeScene,
  spawn: () => MinimapBakeWorker = spawnBakeWorker,
): MinimapPatchBaker {
  const worker = spawn();
  const pending = new Map<
    number,
    { resolve: (picture: MinimapGroundPicture) => void; reject: (err: Error) => void }
  >();
  let nextId = 0;
  let failure: Error | null = null;
  const fail = (err: Error): void => {
    failure ??= err;
    worker.terminate();
    for (const { reject } of pending.values()) reject(err);
    pending.clear();
  };
  worker.addEventListener('message', (event) => {
    const { id, ...picture } = event.data;
    pending.get(id)?.resolve(picture);
    pending.delete(id);
  });
  worker.addEventListener('error', (event) => fail(new Error(`minimap bake worker: ${event.message}`)));
  worker.postMessage({ kind: 'scene', scene });
  return {
    bake: (width, height, mode, objects = {}) => {
      if (failure !== null) return Promise.reject(failure);
      return new Promise((resolve, reject) => {
        const id = nextId++;
        pending.set(id, { resolve, reject });
        worker.postMessage({ kind: 'bake', id, width, height, mode, ...objects });
      });
    },
    patch: (box, part) => {
      if (failure === null) worker.postMessage({ kind: 'patch', box, part });
    },
    dispose: () => fail(new Error('minimap bake worker disposed')),
  };
}
