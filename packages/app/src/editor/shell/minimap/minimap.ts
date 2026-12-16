import { HALF_CELLS_PER_CELL, type NodeBox } from '@open-northland/data';
import type { RgbaImage } from '@open-northland/formats/image';
import { formatMessage, messages } from '@open-northland/i18n';
import { diag } from '@open-northland/platform/log';
import {
  type CellBox,
  cellColourResolver,
  flatTileColour,
  type SceneTerrain,
  terrainWorldBounds,
  type Viewport,
  type WorldBounds,
} from '@open-northland/render';
import type { MinimapObjects } from '@open-northland/render/data';
import type { WorldSnapshot } from '@open-northland/sim';
import { GLYPH } from '@open-northland/ui/icons';
import { button, element, setAttribute, setHidden, setStyleVar, setTip } from '@open-northland/ui/parts/dom';
import {
  createInlineMinimapBaker,
  createWorkerMinimapBaker,
  type MinimapBakeObjects,
  type MinimapGroundPicture,
  type MinimapPatchBaker,
  minimapBakeScene,
  pictureBands,
  RGBA,
} from '@open-northland/world-view/minimap/bake';
import type { MinimapFilters } from '@open-northland/world-view/minimap/filters';
import {
  type MinimapLayout,
  minimapToWorld,
  plainMinimapLayout,
  viewportRectOnMinimap,
  worldToMinimap,
} from '@open-northland/world-view/minimap/model';
import { EDITOR_MINIMAP_SIZES, type EditorMinimapSize } from '@open-northland/world-view/settings/store';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { LEFT_BUTTON } from '../../controls/pointer-buttons.js';
import { minimapSizeGlyph } from '../glyphs.js';
import { createMinimapFilters, type MinimapFilterControl } from './filters.js';
import { createMinimapMarks, type MinimapRoles } from './marks.js';
import { objectChanges } from './object-changes.js';
import { createPreviewBake } from './preview-bake.js';

/** The minimap's longer side at each size, design px, each at most this share of the view's width and
 *  of its height, so the map keeps its room in a 1366 x 768 window. Editor design values. */
const SIZE_PX: Readonly<Record<EditorMinimapSize, number>> = { s: 240, m: 380, l: 560 };
const MAX_VIEW_SHARE = 0.6;
/** The panel hugs the map, at most this many times as long as it is wide, so a long thin map keeps a
 *  picture to click; past it the map centres in the panel. An editor design value. */
const MAX_PANEL_ASPECT = 3;
/** The view rectangle on the map. */
const VIEW_RECT_COLOUR = '#fff5d6';
const VIEW_RECT_PX = 1.25;
/** A start's disc on the minimap in frame px, with its player's number from this radius. Editor design
 *  values after the map's start marks. */
const START_RADIUS_PX = 4;
const START_NUMBERED_RADIUS_PX = 6;
const START_INK = '#14110c';
const START_NUMBER_PX = 9;
const START_NUMBER_FAMILY = '"Alegreya Sans", sans-serif';
/** The large minimap's starts carry their numbers. */
const NUMBERED_SIDE_PX = 300;
/** The map cell of cell `cell` of `box`, row-major over the box. */
function cellOfBox(terrain: SceneTerrain, box: CellBox, cell: number): number {
  const columns = box.maxCol - box.minCol + 1;
  return (box.minRow + Math.floor(cell / columns)) * terrain.width + box.minCol + (cell % columns);
}

/** The cells of `box` as a terrain of their own, the lanes a minimap scene reads; a typed lane is cut
 *  row by row into a lane of its own type. */
function terrainOfBox(terrain: SceneTerrain, box: CellBox): SceneTerrain {
  const columns = box.maxCol - box.minCol + 1;
  const rows = box.maxRow - box.minRow + 1;
  const cellwise = (lane: ArrayLike<number>): number[] =>
    Array.from({ length: columns * rows }, (_, cell) => lane[cellOfBox(terrain, box, cell)] ?? 0);
  const cut = (lane: ArrayLike<number>): ArrayLike<number> => {
    if (!(lane instanceof Uint8Array || lane instanceof Uint16Array)) return cellwise(lane);
    const part =
      lane instanceof Uint8Array ? new Uint8Array(columns * rows) : new Uint16Array(columns * rows);
    for (let row = 0; row < rows; row++) {
      const start = (box.minRow + row) * terrain.width + box.minCol;
      part.set(lane.subarray(start, start + columns), row * columns);
    }
    return part;
  };
  const { typeIds, ground, elevation, brightness } = terrain;
  return {
    width: columns,
    height: rows,
    ...(typeIds === undefined ? {} : { typeIds: cellwise(typeIds) }),
    ...(ground === undefined
      ? {}
      : { ground: { patterns: ground.patterns, a: cut(ground.a), b: cut(ground.b) } }),
    ...(elevation === undefined ? {} : { elevation: cut(elevation) }),
    ...(brightness === undefined ? {} : { brightness: cut(brightness) }),
  };
}

/** The panel of a minimap `side` design px along the map's longer side: the map's own shape, its short
 *  side held to `MAX_PANEL_ASPECT`. */
function panelSize(bounds: WorldBounds, side: number): { readonly w: number; readonly h: number } {
  const fit = side / Math.max(bounds.width, bounds.height);
  const least = side / MAX_PANEL_ASPECT;
  return { w: Math.max(least, bounds.width * fit), h: Math.max(least, bounds.height * fit) };
}

/** A start as the minimap marks it: where it stands in world px, its player's number and colour. */
export interface MinimapStart {
  readonly x: number;
  readonly y: number;
  readonly seat: number;
  readonly colour: number;
}

/** The world the minimap marks: its entities, and the forest and ore its ground shows. */
export interface MinimapWorld {
  readonly snapshot: WorldSnapshot;
  readonly objects: MinimapObjects;
}

/** The ground picture a minimap leaves to the scope it showed: a minimap of that scope made later shows
 *  it until its own first bake, so a scope shown again has its picture at once. */
export interface MinimapKeep {
  picture: { readonly ground: ImageData; readonly grade: MinimapFilters['ground'] } | null;
}

export interface EditorMinimap {
  readonly element: HTMLElement;
  /** „Warstwy minimapy” on the status bar, which the shell joins to its popovers. */
  readonly filters: MinimapFilterControl;
  /** The world box the view shows; draws its rectangle over the map. */
  showView(view: Viewport): void;
  /** The players' starts, each a disc in its colour. */
  showStarts(starts: readonly MinimapStart[]): void;
  /** The world the view shows now: its things are marked as the game's minimap marks them, and its
   *  forest and ore are baked into the ground. */
  showWorld(world: MinimapWorld): void;
  /** The road lane changed in `box`. */
  roadsChanged(box: NodeBox): void;
  /** The ground or its colours changed in `box`: bake the picture again from the terrain as it stands. */
  redraw(box: CellBox): void;
  /** The terrain as the game's lists show a map without a picture of its own, as it stands; null
   *  once disposed. */
  preview(): Promise<RgbaImage | null>;
  dispose(): void;
}

export interface EditorMinimapDeps {
  readonly words: EditorMessages['shell'];
  readonly terrain: SceneTerrain;
  /** `0xRRGGBB` per cell from the map's ground pages, or null for the typeId palette. */
  readonly cellColours: Uint32Array | null;
  /** The view the minimap stands in, of whose width and height it takes at most a share. */
  readonly view: HTMLElement;
  /** The size the author last picked, and where a new pick is kept. */
  readonly size: EditorMinimapSize;
  readonly keepSize: (size: EditorMinimapSize) => void;
  /** Where its size and show buttons stand: the status bar under it. */
  readonly controls: HTMLElement;
  /** The editor's frame, which the list of its layers keeps inside. */
  readonly frame: HTMLElement;
  /** What it marks, as the author last picked it, and where a new pick is kept. */
  readonly filters: MinimapFilters;
  readonly keepFilters: (filters: MinimapFilters) => void;
  /** The road lane the model edits, one entry per half-cell node. */
  readonly roads: Uint8Array;
  readonly roles: MinimapRoles;
  /** Where the scope keeps the last picture between its views. */
  readonly keep: MinimapKeep;
  readonly onJump: (worldX: number, worldY: number) => void;
}

/**
 * The map's picture flush in the bottom right corner of the view, a hairline round
 * it and no frame, projected as the game's minimap is, from its ground bake; in three sizes, shown or
 * hidden by its buttons on the status bar. A left click or drag on it moves the view there.
 */
export function createEditorMinimap(deps: EditorMinimapDeps): EditorMinimap {
  const { words, terrain } = deps;
  const hud = messages().hud.minimap;
  const bounds = terrainWorldBounds(terrain.width, terrain.height);

  const root = element('div', 'editor-minimap');
  const canvas = element('canvas', 'editor-minimap__map');
  canvas.setAttribute('aria-label', hud.label);
  // The view's rectangle on a canvas of its own over the map's, so a camera move redraws only it.
  const viewCanvas = element('canvas', 'editor-minimap__view');
  viewCanvas.setAttribute('aria-hidden', 'true');
  let filters = deps.filters;
  // The roads and the world's markers between them, stamped only when they, the filters or the size change.
  const marks = createMinimapMarks({
    bounds,
    roads: deps.roads,
    nodeWidth: terrain.width * HALF_CELLS_PER_CELL,
    roles: deps.roles,
    filters,
  });
  root.append(canvas, ...marks.canvases, viewCanvas);
  const filterControl = createMinimapFilters({
    frame: deps.frame,
    minimap: root,
    filters,
    onChange(next) {
      const regraded = next.ground !== filters.ground;
      filters = next;
      deps.keepFilters(next);
      marks.setFilters(next);
      if (regraded && layout !== null) bake();
    },
  });
  const sizeButton = button('on-button editor-minimap__size');
  const shownButton = button('on-button editor-minimap__shown', GLYPH.map);
  shownButton.setAttribute('aria-label', hud.label);
  deps.controls.append(filterControl.button, sizeButton, shownButton);

  const context = canvas.getContext('2d');
  const viewContext = viewCanvas.getContext('2d');
  const colourOfCell = cellColourResolver(deps.cellColours, flatTileColour);
  let baker: MinimapPatchBaker = createWorkerMinimapBaker(minimapBakeScene(terrain, colourOfCell));
  const previewBake = createPreviewBake(terrain.width, terrain.height, () =>
    minimapBakeScene(terrain, colourOfCell),
  );
  /** Whether the bakes run on this thread, after the worker failed. */
  let inline = false;
  let size: EditorMinimapSize = deps.size;
  let layout: MinimapLayout | null = null;
  const kept = deps.keep.picture;
  let ground: ImageData | null = kept !== null && kept.grade === filters.ground ? kept.ground : null;
  /** How much ground the picture shows, as the filters said when it was baked. */
  let grade = filters.ground;
  let view: Viewport | null = null;
  /** Whether the author shows the minimap. */
  let shown = true;
  let disposed = false;
  const nextSize = (): EditorMinimapSize =>
    EDITOR_MINIMAP_SIZES[(EDITOR_MINIMAP_SIZES.indexOf(size) + 1) % EDITOR_MINIMAP_SIZES.length] ?? size;

  const drawGround = (): void => {
    if (context === null || ground === null) return;
    if (ground.width === canvas.width && ground.height === canvas.height) context.putImageData(ground, 0, 0);
  };
  let starts: readonly MinimapStart[] = [];
  const drawView = (): void => {
    if (viewContext === null) return;
    viewContext.clearRect(0, 0, viewCanvas.width, viewCanvas.height);
    const rect = layout === null || view === null ? null : viewportRectOnMinimap(layout, bounds, view);
    if (layout === null || rect === null) return;
    // From the panel's px to the canvas's, which covers the map's picture.
    const sx = viewCanvas.width / layout.map.w;
    const sy = viewCanvas.height / layout.map.h;
    viewContext.strokeStyle = VIEW_RECT_COLOUR;
    viewContext.lineWidth = VIEW_RECT_PX * window.devicePixelRatio;
    viewContext.strokeRect(
      (rect.x - layout.map.x) * sx,
      (rect.y - layout.map.y) * sy,
      rect.w * sx,
      rect.h * sy,
    );
    // The starts over the view's rectangle, numbered where the minimap is large enough to read them.
    const numbered = layout.map.w >= NUMBERED_SIDE_PX;
    const radius = (numbered ? START_NUMBERED_RADIUS_PX : START_RADIUS_PX) * window.devicePixelRatio;
    for (const start of starts) {
      const at = worldToMinimap(layout, bounds, start.x, start.y);
      const x = (at.x - layout.map.x) * sx;
      const y = (at.y - layout.map.y) * sy;
      viewContext.beginPath();
      viewContext.arc(x, y, radius, 0, Math.PI * 2);
      viewContext.fillStyle = `#${start.colour.toString(16).padStart(6, '0')}`;
      viewContext.fill();
      viewContext.lineWidth = window.devicePixelRatio;
      viewContext.strokeStyle = START_INK;
      viewContext.stroke();
      if (!numbered) continue;
      viewContext.font = `700 ${START_NUMBER_PX * window.devicePixelRatio}px ${START_NUMBER_FAMILY}`;
      viewContext.textAlign = 'center';
      viewContext.textBaseline = 'middle';
      viewContext.fillStyle = START_INK;
      viewContext.fillText(String(start.seat), x, y);
    }
  };

  /** The forest and ore of the world shown, and what the next bake hands the baker of them: the whole
   *  set, or the changes since the set it holds. */
  let objects: MinimapObjects | null = null;
  let objectsDue: MinimapBakeObjects = {};

  /** The size button's picture of the size, and its name with the next size. */
  const showSize = (): void => {
    const { tip, sizes } = words.minimapSize;
    const label = formatMessage(tip, { size: sizes[size], next: sizes[nextSize()] });
    if (sizeButton.dataset.size !== size) {
      sizeButton.dataset.size = size;
      sizeButton.innerHTML = minimapSizeGlyph(size);
    }
    sizeButton.setAttribute('aria-label', label);
    setTip(sizeButton, label);
  };
  /** Lay the panel out for the size and bake the ground at the map's size in device px. */
  const lay = (): void => {
    // A hidden minimap is laid out as it shows again.
    if (!shown) return;
    const full = panelSize(bounds, SIZE_PX[size]);
    const fit = Math.min(
      1,
      (deps.view.offsetWidth * MAX_VIEW_SHARE) / full.w,
      (deps.view.offsetHeight * MAX_VIEW_SHARE) / full.h,
    );
    const w = full.w * fit;
    const h = full.h * fit;
    const next = plainMinimapLayout({ x: 0, y: 0, w, h }, bounds);
    layout = next;
    setStyleVar(root, '--minimap-w', `${w}px`);
    setStyleVar(root, '--minimap-h', `${h}px`);
    setStyleVar(root, '--map-x', `${next.map.x}px`);
    setStyleVar(root, '--map-y', `${next.map.y}px`);
    setStyleVar(root, '--map-w', `${next.map.w}px`);
    setStyleVar(root, '--map-h', `${next.map.h}px`);
    showSize();
    const drawn = canvas.getBoundingClientRect();
    const pxW = Math.max(1, Math.round(drawn.width * window.devicePixelRatio));
    const pxH = Math.max(1, Math.round(drawn.height * window.devicePixelRatio));
    if (canvas.width === pxW && canvas.height === pxH) {
      drawView();
      return;
    }
    canvas.width = viewCanvas.width = pxW;
    canvas.height = viewCanvas.height = pxH;
    // A picture kept from the scope's last view shows until the bake of this size.
    drawGround();
    drawView();
    marks.resize(pxW, pxH, pxW / next.map.w);
    bake();
  };
  /** A whole picture in place of the ground, or the rows of one over it. */
  const paint = (picture: MinimapGroundPicture, pxW: number, pxH: number, baked: typeof grade): void => {
    const { rows } = picture;
    if (rows === undefined) {
      ground = new ImageData(new Uint8ClampedArray(picture.rgba), pxW, pxH);
      grade = baked;
      // The map's preview is warmed once the minimap shows, off the thread, ahead of the first save.
      previewBake.warm();
    } else if (ground !== null) {
      for (const band of pictureBands({ rgba: picture.rgba, rows }, pxW)) {
        ground.data.set(band.rgba, band.start * pxW * RGBA);
      }
    }
    drawGround();
  };
  /** Bake the ground at the canvas's size; a picture of another size than the canvas now has is
   *  dropped, and the bake of the new size draws the whole picture. A failed worker fails every bake
   *  after, so the terrain as it stands is baked on this thread from then on. */
  const bake = (): void => {
    const from = baker;
    const pxW = canvas.width;
    const pxH = canvas.height;
    const given = objectsDue;
    const baked = filters.ground;
    objectsDue = {};
    void from.bake(pxW, pxH, baked, given).then(
      (picture) => {
        if (!disposed && from === baker && canvas.width === pxW && canvas.height === pxH)
          paint(picture, pxW, pxH, baked);
      },
      (error: unknown) => {
        // A disposed baker ends the bakes it holds; a bake on this thread that fails keeps the picture.
        if (disposed || from !== baker) return;
        diag.warn('hud', `minimap ground bake failed: ${String(error)}`);
        if (inline) return;
        from.dispose();
        baker = createInlineMinimapBaker(minimapBakeScene(terrain, colourOfCell));
        inline = true;
        // The new baker holds no forest or ore yet.
        objectsDue = objects === null ? {} : { objects };
        bake();
      },
    );
  };

  const jumpTo = (event: PointerEvent): void => {
    if (layout === null) return;
    const box = canvas.getBoundingClientRect();
    // Client px over the picture's own px.
    const scale = box.width / canvas.offsetWidth;
    const world = minimapToWorld(
      layout,
      bounds,
      layout.map.x + (event.clientX - box.left) / scale,
      layout.map.y + (event.clientY - box.top) / scale,
    );
    deps.onJump(world.x, world.y);
  };
  canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== LEFT_BUTTON) return;
    canvas.setPointerCapture(event.pointerId);
    jumpTo(event);
  });
  // The map takes no focus, so a press on it would drop the keyboard to the page: it stays where it was.
  canvas.addEventListener('mousedown', (event) => event.preventDefault());
  canvas.addEventListener('pointermove', (event) => {
    if (canvas.hasPointerCapture(event.pointerId)) jumpTo(event);
  });
  sizeButton.addEventListener('click', () => {
    size = nextSize();
    deps.keepSize(size);
    lay();
  });
  const showShown = (): void => {
    setHidden(root, !shown);
    // The size and the layers wait for the minimap they change.
    setHidden(sizeButton, !shown);
    setHidden(filterControl.button, !shown);
    setAttribute(shownButton, 'aria-pressed', String(shown));
    setTip(shownButton, shown ? words.minimapHide : words.minimapShow);
  };
  shownButton.addEventListener('click', () => {
    shown = !shown;
    showShown();
    if (shown) lay();
  });
  showShown();
  showSize();
  // The view's design px change with the window and with the interface scale alike.
  const observer = new ResizeObserver(lay);
  observer.observe(deps.view);

  return {
    element: root,
    filters: filterControl,
    showView(next) {
      view = next;
      drawView();
    },
    showStarts(next) {
      starts = next;
      drawView();
    },
    showWorld(world) {
      marks.showWorld(world.snapshot);
      const next = world.objects;
      const changes = objects === null ? null : objectChanges(objects, next);
      objects = next;
      if (changes !== null && changes.changes.length === 0) return;
      // A world built anew hands the baker what moved, as the game does, so it repaints only those tiles;
      // changes it has yet to take, or types named anew, go as the whole set.
      objectsDue =
        changes === null || objectsDue.objects !== undefined || objectsDue.changes !== undefined
          ? { objects: next }
          : { changes };
      if (layout !== null) bake();
    },
    roadsChanged: (box) => marks.roadsChanged(box),
    redraw(box) {
      if (disposed) return;
      const part = minimapBakeScene(terrainOfBox(terrain, box), (cell, typeId) =>
        colourOfCell(cellOfBox(terrain, box, cell), typeId),
      );
      baker.patch(box, part);
      previewBake.patch(box, part);
      if (layout !== null) bake();
    },
    preview: async () => (disposed ? null : previewBake.picture()),
    dispose() {
      disposed = true;
      deps.keep.picture = ground === null ? null : { ground, grade };
      observer.disconnect();
      baker.dispose();
      previewBake.dispose();
      root.remove();
      filterControl.dispose();
      filterControl.button.remove();
      sizeButton.remove();
      shownButton.remove();
    },
  };
}
