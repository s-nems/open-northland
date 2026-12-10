import type { NodeBox, SubMapId } from '@open-northland/data';
import type { History } from '@open-northland/editor/history';
import { type CellShift, type MapModel, type ModelChange, scopeOf } from '@open-northland/editor/model';
import { drawsSameWorld } from '@open-northland/editor/rules';
import { FILL_BAND_CELLS } from '@open-northland/editor/terrain';
import type { CellBox, TerrainEdit, WorldRenderer } from '@open-northland/render';
import { diag } from '../../diag/index.js';
import type { DrawnWorld } from './drawn-world.js';
import type { GroundScene } from './ground.js';
import { type GroundColours, joinedBox } from './ground-colours.js';
import type { DrawnLandscape } from './landscape.js';
import type { DrawnWaves } from './waves.js';
import { builtFromCurrent, WORLD_LANES, type WorldDocuments } from './world/documents.js';
import type { EditorWorldHost } from './world/index.js';

/** What the bridge draws a model's changes on. */
export interface BridgeDeps {
  readonly model: MapModel;
  /** The main map or the sub-map the view draws. */
  readonly subMap: SubMapId | null;
  readonly renderer: Pick<WorldRenderer, 'updateTerrainRegion' | 'finishTerrainEdit' | 'updateRoadKinds'>;
  readonly ground: GroundScene;
  readonly landscape: Pick<DrawnLandscape, 'objectsChanged' | 'groundChanged' | 'settled'>;
  readonly waves: Pick<DrawnWaves, 'groundChanged' | 'objectsChanged'>;
  /** Null under a ground the map's own pages do not colour. */
  readonly colours: GroundColours | null;
  readonly world: Pick<EditorWorldHost, 'request' | 'idle' | 'behind'>;
  /** Runs `step` before the next frame is drawn. */
  readonly nextFrame: (step: () => void) => void;
  /** The world drawn now, whose light the tints are and over which the units are drawn. */
  readonly drawn: Pick<DrawnWorld, 'tintsChanged' | 'unitsChanged' | 'roadsChanged' | 'wallsChanged'>;
  /** The map changed in a way the world is built from, for the first time since the last build was
   *  asked: the world the view shows lags the map. */
  readonly onWorldStale: () => void;
  /** The ground's lanes changed in `box` and the renderer draws them. */
  readonly onGroundDrawn: (box: CellBox) => void;
  /** An edit that changed the ground in `box` ended, and the ground's colours are written. */
  readonly onGroundSettled: (box: CellBox) => void;
  /** An edit that put a new terrain in place ended, as a resize, its undo or its redo does: nothing
   *  this view drew of the map's size holds, so it is built anew, the map's cells `moved` on. */
  readonly onTerrainReplaced: (moved: CellShift) => void;
  /** An edit took the sub-map the view draws off the map, as an undo of its adding does: the view shows
   *  another scope. */
  readonly onScopeGone: () => void;
}

/** The most cells one task redraws of the ground: a larger region, as an undo of a whole-map fill
 *  changes, is drawn in bands of whole rows a frame apart. Twice a fill's band, so a band of a fill grown
 *  by the triangles at its edges draws at once. An editor design value. */
export const REDRAW_BAND_CELLS = 2 * FILL_BAND_CELLS;

/**
 * Draws the changes of the main map or the sub-map a view shows without loading the map again. What one task
 * changed is on the renderer before the next frame: the scene lanes of each changed box, one region redraw
 * for the boxes joined, or its first band of {@link REDRAW_BAND_CELLS} with the rest a band a frame, the
 * objects standing on moved ground and the objects whose lanes changed. What only
 * an edit's end needs waits for {@link ModelBridge.settle}: the units where the documents put them, the shore
 * waves on moved ground or where a wave came or went, the ground's colours, the tone of grounded buildings,
 * and the world, which the sim builds again from the documents as they then stand.
 */
export interface ModelBridge {
  /** An edit ended: a stroke, a dialog's change, an undo or a redo. */
  settle(): void;
  /** Resolves once everything told so far is drawn, the world of the newest documents included. */
  idle(): Promise<void>;
  /** Resolves once everything told so far is drawn but what only a rebuilt world brings. */
  drawn(): Promise<void>;
  /** Builds the world again and draws the units as the documents hold them when `shown`, the documents
   *  the world shown was built from, are not the documents as they stand: an edit made before the
   *  bridge listened, as while the view was built, reached no view. */
  catchUp(shown: WorldDocuments): void;
  dispose(): void;
}

function joinedNodes(a: NodeBox | null, b: NodeBox): NodeBox {
  if (a === null) return b;
  return {
    minHx: Math.min(a.minHx, b.minHx),
    maxHx: Math.max(a.maxHx, b.maxHx),
    minHy: Math.min(a.minHy, b.minHy),
    maxHy: Math.max(a.maxHy, b.maxHy),
  };
}

export function bindModelToView(deps: BridgeDeps): ModelBridge {
  const { model, renderer, ground, landscape, waves, colours, world } = deps;
  /** What the changes since the last flush ask of the renderer, and of a banded region the rows left. */
  let redraw: CellBox | null = null;
  let edit: TerrainEdit = 'height';
  /** The cells whose lift or shade moved, and the nodes whose object lanes changed. */
  let moved: CellBox | null = null;
  let objects: NodeBox | null = null;
  /** The cells whose tints changed, and the nodes whose road or road kind did. */
  let tinted: CellBox | null = null;
  let paved: NodeBox | null = null;
  let rekinded: NodeBox | null = null;
  let scheduled = false;
  /** Whether the next band of a region waits for the next frame. */
  let bandQueued = false;
  /** What the changes since the last settle ask of an edit's end: the cells the renderer redrew. */
  let groundDrawn: CellBox | null = null;
  /** The cells whose height changed, and the nodes whose objects changed, for the shore waves. */
  let lifted: CellBox | null = null;
  let objectsSince: NodeBox | null = null;
  /** Whether the world is to be built again from the documents. */
  let stale = false;
  /** Whether the script's units changed since the last edit's end. */
  let unitsEdited = false;
  /** The script of the view's scope as the last change left it. */
  let script = scopeOf(model, deps.subMap).script;
  let settling: Promise<void> = Promise.resolve();
  let disposed = false;
  /** How far the cells moved since the terrain this view draws, once another is in place. */
  let replaced: CellShift | null = null;
  /** Whether the sub-map this view draws left the map. */
  let gone = false;

  /** Redraws the first band of `redraw` and the moved cells in its rows, leaving the rows below in both. */
  const drawBand = (region: CellBox): void => {
    const columns = region.maxCol - region.minCol + 1;
    const rows = Math.max(1, Math.floor(REDRAW_BAND_CELLS / columns));
    const lastRow = Math.min(region.maxRow, region.minRow + rows - 1);
    const band = { ...region, maxRow: lastRow };
    renderer.updateTerrainRegion(band, edit);
    groundDrawn = joinedBox(groundDrawn, band);
    deps.onGroundDrawn(band);
    redraw = lastRow === region.maxRow ? null : { ...region, minRow: lastRow + 1 };
    // After the region redraw, whose shading the objects are graded by. The moved cells lie inside
    // the region.
    if (moved !== null && moved.minRow <= lastRow) {
      landscape.groundChanged({ ...moved, maxRow: Math.min(moved.maxRow, lastRow) });
      moved = moved.maxRow <= lastRow ? null : { ...moved, minRow: lastRow + 1 };
    }
    if (redraw === null) {
      edit = 'height';
      return;
    }
    bandQueued = true;
    deps.nextFrame(() => {
      bandQueued = false;
      // A terrain put in place since draws nothing of the old one's region.
      if (!disposed && replaced === null) flush();
    });
  };

  const flush = (): void => {
    scheduled = false;
    if (redraw !== null && !bandQueued) drawBand(redraw);
    // The objects are placed once the whole region is drawn, whose shading grades them.
    if (redraw === null) {
      if (moved !== null) landscape.groundChanged(moved);
      if (objects !== null) {
        landscape.objectsChanged(objects);
        deps.drawn.wallsChanged(objects);
      }
      moved = null;
      objects = null;
    }
    if (tinted !== null) deps.drawn.tintsChanged(tinted);
    if (paved !== null) deps.drawn.roadsChanged(paved);
    if (rekinded !== null) renderer.updateRoadKinds(rekinded);
    tinted = null;
    paved = null;
    rekinded = null;
  };
  const schedule = (): void => {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      if (scheduled) flush();
    });
  };

  const lag = (): void => {
    if (!stale) deps.onWorldStale();
    stale = true;
  };
  const onChange = (change: ModelChange): void => {
    if (change.subMap !== deps.subMap) return;
    if (change.kind === 'terrain') {
      const { columns, rows } = change.moved;
      replaced = { columns: (replaced?.columns ?? 0) + columns, rows: (replaced?.rows ?? 0) + rows };
      // What waits to be drawn was told of the terrain this view draws.
      scheduled = false;
      return;
    }
    // A view whose terrain was replaced draws nothing more.
    if (replaced !== null) return;
    switch (change.kind) {
      case 'cells': {
        const drawn = ground.write(change.lane, change.box);
        if (drawn !== null) {
          redraw = joinedBox(redraw, drawn.box);
          if (drawn.edit === 'ground') edit = 'ground';
          schedule();
        }
        if (change.lane === 'groundA' || change.lane === 'groundB') colours?.changed(change.box);
        if (change.lane === 'elevation') lifted = joinedBox(lifted, change.box);
        if (change.lane === 'tints') {
          tinted = joinedBox(tinted, change.box);
          schedule();
        }
        if (drawn !== null && LIFT_OR_SHADE_LANES.has(change.lane)) moved = joinedBox(moved, drawn.box);
        if (WORLD_LANES.has(change.lane)) lag();
        return;
      }
      case 'nodes':
        // The world never reads a road's kind, which only the ground draws.
        if (change.lane === 'roadKind') {
          ground.writeRoadKinds(change.box);
          rekinded = joinedNodes(rekinded, change.box);
          schedule();
          return;
        }
        // An infinite flag changes neither static sprites nor the paused preview world.
        if (change.lane === 'objectInfinite') return;
        if (change.lane !== 'roads' && change.lane !== 'roughness') {
          objects = joinedNodes(objects, change.box);
          objectsSince = joinedNodes(objectsSince, change.box);
          schedule();
        }
        // The world never reads an object's tint, which only the landscape layer draws.
        if (change.lane === 'objectTint') return;
        // The world shown draws the road the documents lay before it is built again.
        if (change.lane === 'roads') {
          paved = joinedNodes(paved, change.box);
          schedule();
        }
        lag();
        return;
      case 'fish':
        // The world draws the shoals.
        lag();
        return;
      case 'names':
        if (
          change.dictionary === 'patterns' ||
          change.dictionary === 'transitions' ||
          change.dictionary === 'roadKinds'
        )
          ground.renamed(change.dictionary);
        return;
      case 'document': {
        if (change.document !== 'script') return;
        const next = scopeOf(model, deps.subMap).script;
        // The world never runs a rule, so a change of the rules alone leaves it as it is.
        if (world.behind() || !drawsSameWorld(script, next)) lag();
        if (next.units !== script.units) unitsEdited = true;
        script = next;
        return;
      }
      case 'subMap':
        gone = !change.listed;
        return;
    }
  };
  const stop = model.listen(onChange);

  const settle = async (): Promise<void> => {
    if (disposed) return;
    if (gone) {
      disposed = true;
      deps.onScopeGone();
      return;
    }
    if (replaced !== null) {
      disposed = true;
      deps.onTerrainReplaced(replaced);
      return;
    }
    flush();
    // The world is built from the documents, so its worker starts while the bands are drawn.
    const asked = stale;
    stale = false;
    if (asked) world.request();
    // The rest of a banded region, a band a frame, before what an edit's end draws over the ground.
    while (redraw !== null) {
      await new Promise<void>((drawn) => deps.nextFrame(drawn));
      // The next edit's end builds a view on a terrain put in place meanwhile.
      if (disposed || replaced !== null) return;
    }
    if (lifted !== null) waves.groundChanged(lifted);
    if (objectsSince !== null) waves.objectsChanged(objectsSince);
    lifted = null;
    objectsSince = null;
    const drawn = groundDrawn;
    groundDrawn = null;
    if (drawn === null) return;
    await colours?.settle();
    // The view may have ended while the pages of new patterns were read.
    if (disposed) return;
    renderer.finishTerrainEdit();
    deps.onGroundSettled(drawn);
  };

  /** Draw the units as the documents hold them, after the task that ended the edit and before the
   *  next frame, whatever an earlier edit's end still waits for. */
  const drawUnits = (): void => {
    if (!unitsEdited) return;
    unitsEdited = false;
    queueMicrotask(() => {
      if (!disposed) deps.drawn.unitsChanged();
    });
  };

  const settleNow = (): void => {
    drawUnits();
    settling = settling.then(settle).catch((error: unknown) => {
      diag.warn('content', `an edit's end was not drawn (${String(error)})`);
    });
  };

  return {
    settle: settleNow,
    idle: async () => {
      await settling;
      await world.idle();
      await landscape.settled();
    },
    drawn: async () => {
      await settling;
      await landscape.settled();
    },
    catchUp(shown) {
      if (builtFromCurrent(model, deps.subMap, shown)) return;
      lag();
      if (shown.script.units !== script.units) unitsEdited = true;
      settleNow();
    },
    dispose() {
      disposed = true;
      stop();
    },
  };
}

/** The cell lanes that move a cell's lift or its brightness, which an object standing there takes. */
const LIFT_OR_SHADE_LANES: ReadonlySet<string> = new Set(['groundA', 'groundB', 'elevation', 'shade']);

/** A history that tells whether a group (a stroke or a dialog's change) is open. */
export interface SettlingHistory extends History {
  readonly grouped: boolean;
}

/**
 * `history` for the callers of a view: an edit's end, which the model does not tell, settles the
 * bridge. A group's end, a change recorded outside a group, an undo and a redo each end an edit.
 */
export function settlingHistory(history: History, settle: () => void): SettlingHistory {
  let grouped = false;
  return {
    record(change) {
      history.record(change);
      if (!grouped) settle();
    },
    begin(name) {
      history.begin(name);
      grouped = true;
    },
    end(name) {
      grouped = false;
      try {
        history.end(name);
      } finally {
        settle();
      }
    },
    cancel() {
      grouped = false;
      try {
        history.cancel();
      } finally {
        settle();
      }
    },
    undo() {
      const step = history.undo();
      if (step !== null) settle();
      return step;
    },
    redo() {
      const step = history.redo();
      if (step !== null) settle();
      return step;
    },
    get state() {
      return history.state;
    },
    stepsTo: (state) => history.stepsTo(state),
    undosTo: (state) => history.undosTo(state),
    get nextUndo() {
      return history.nextUndo;
    },
    get nextRedo() {
      return history.nextRedo;
    },
    get grouped() {
      return grouped;
    },
  };
}
