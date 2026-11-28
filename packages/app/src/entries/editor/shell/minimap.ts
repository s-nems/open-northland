import {
  type CellBox,
  cellColourResolver,
  flatTileColour,
  type SceneTerrain,
  terrainWorldBounds,
  type Viewport,
  type WorldBounds,
} from '@open-northland/render';
import { diag } from '../../../diag/index.js';
import { GLYPH } from '../../../hud/dom/icons.js';
import {
  button,
  element,
  isDisabled,
  setAttribute,
  setDisabled,
  setHidden,
  setStyleVar,
  setTip,
} from '../../../hud/dom/parts/dom.js';
import {
  createInlineMinimapBaker,
  createWorkerMinimapBaker,
  type MinimapGroundPicture,
  type MinimapPatchBaker,
  minimapBakeScene,
  pictureBands,
  RGBA,
} from '../../../hud/minimap/bake.js';
import {
  type MinimapLayout,
  minimapToWorld,
  plainMinimapLayout,
  viewportRectOnMinimap,
  worldToMinimap,
} from '../../../hud/minimap/model.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { formatMessage, messages } from '../../../i18n/index.js';
import { SHELL_GLYPH } from './glyphs.js';

/** The minimap's three widths (UI.md "Map view"), design px; the large one at most this share of the
 *  view's width. Editor design values. */
const SIZES = ['s', 'm', 'l'] as const;
type MinimapSize = (typeof SIZES)[number];
const SIZE_PX: Readonly<Record<MinimapSize, number>> = { s: 180, m: 240, l: 420 };
const LARGE_MAX_VIEW_SHARE = 0.6;
/** The size before the author picks one: small in a narrow view, so the map keeps its room. */
const DEFAULT_SIZE: MinimapSize = 'm';
const NARROW_SIZE: MinimapSize = 's';
/** The panel hugs the map, at most this many times as long as it is wide, so a long thin map keeps a
 *  picture to click; past it the map centres in the panel. An editor design value. */
const MAX_PANEL_ASPECT = 3;
const LEFT_BUTTON = 0;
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

/** The cells of `box` as a terrain of their own, the lanes a minimap scene reads. */
function terrainOfBox(terrain: SceneTerrain, box: CellBox): SceneTerrain {
  const columns = box.maxCol - box.minCol + 1;
  const rows = box.maxRow - box.minRow + 1;
  const cut = (lane: readonly number[]): number[] =>
    Array.from({ length: columns * rows }, (_, cell) => lane[cellOfBox(terrain, box, cell)] ?? 0);
  const { typeIds, ground, elevation, brightness } = terrain;
  return {
    width: columns,
    height: rows,
    ...(typeIds === undefined ? {} : { typeIds: cut(typeIds) }),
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

export interface EditorMinimap {
  readonly element: HTMLElement;
  /** While a wide stage hides the map, the buttons are refused as the zoom is. */
  setMapShown(shown: boolean): void;
  /** The world box the view shows; draws its rectangle over the map. */
  showView(view: Viewport): void;
  /** The players' starts, each a disc in its colour. */
  showStarts(starts: readonly MinimapStart[]): void;
  /** The ground or its colours changed in `box`: bake the picture again from the terrain as it stands. */
  redraw(box: CellBox): void;
  dispose(): void;
}

export interface EditorMinimapDeps {
  readonly words: EditorMessages['shell'];
  readonly terrain: SceneTerrain;
  /** `0xRRGGBB` per cell from the map's ground pages, or null for the typeId palette. */
  readonly cellColours: Uint32Array | null;
  /** The view the minimap stands in: the large size takes at most a share of its width, and a narrow
   *  view (`data-narrow`) starts it small. */
  readonly view: HTMLElement;
  /** Where its size and show buttons stand: the status bar under it. */
  readonly controls: HTMLElement;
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
  root.append(canvas, viewCanvas);
  const sizeButton = button('on-button editor-minimap__size', SHELL_GLYPH.expand);
  const shownButton = button('on-button editor-minimap__shown', GLYPH.map);
  shownButton.setAttribute('aria-label', hud.label);
  deps.controls.append(sizeButton, shownButton);

  const context = canvas.getContext('2d');
  const viewContext = viewCanvas.getContext('2d');
  const colourOfCell = cellColourResolver(deps.cellColours, flatTileColour);
  let baker: MinimapPatchBaker = createWorkerMinimapBaker(minimapBakeScene(terrain, colourOfCell));
  /** Whether the bakes run on this thread, after the worker failed. */
  let inline = false;
  /** The size the author picked; null keeps the one the view's width gives. */
  let picked: MinimapSize | null = null;
  let layout: MinimapLayout | null = null;
  let ground: ImageData | null = null;
  let view: Viewport | null = null;
  /** Whether the author shows the minimap. */
  let shown = true;
  let disposed = false;
  const size = (): MinimapSize => picked ?? ('narrow' in deps.view.dataset ? NARROW_SIZE : DEFAULT_SIZE);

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

  /** The size button's name, and while the map is hidden, why it waits. */
  const showSize = (): void => {
    const label = formatMessage(hud.sizeState, { size: hud.sizes[size()] });
    sizeButton.setAttribute('aria-label', label);
    setTip(sizeButton, isDisabled(sizeButton) ? words.layersMapHidden : label);
  };
  /** Lay the panel out for the size and bake the ground at the map's size in device px. */
  const lay = (): void => {
    // A hidden minimap is laid out as it shows again.
    if (!shown) return;
    const chosen = size();
    const side =
      chosen === 'l' ? Math.min(SIZE_PX.l, deps.view.offsetWidth * LARGE_MAX_VIEW_SHARE) : SIZE_PX[chosen];
    const { w, h } = panelSize(bounds, side);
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
    drawView();
    bake();
  };
  /** A whole picture in place of the ground, or the rows of one over it. */
  const paint = (picture: MinimapGroundPicture, pxW: number, pxH: number): void => {
    const { rows } = picture;
    if (rows === undefined) ground = new ImageData(new Uint8ClampedArray(picture.rgba), pxW, pxH);
    else if (ground !== null) {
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
    void from.bake(pxW, pxH, 'natural').then(
      (picture) => {
        if (!disposed && from === baker && canvas.width === pxW && canvas.height === pxH)
          paint(picture, pxW, pxH);
      },
      (error: unknown) => {
        // A disposed baker ends the bakes it holds; a bake on this thread that fails keeps the picture.
        if (disposed || from !== baker) return;
        diag.warn('hud', `minimap ground bake failed: ${String(error)}`);
        if (inline) return;
        from.dispose();
        baker = createInlineMinimapBaker(minimapBakeScene(terrain, colourOfCell));
        inline = true;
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
    if (isDisabled(sizeButton)) return;
    picked = SIZES[(SIZES.indexOf(size()) + 1) % SIZES.length] ?? DEFAULT_SIZE;
    lay();
  });
  const showShown = (): void => {
    setHidden(root, !shown);
    // The size waits for the minimap it sizes.
    setHidden(sizeButton, !shown);
    setAttribute(shownButton, 'aria-pressed', String(shown));
    setTip(
      shownButton,
      isDisabled(shownButton) ? words.layersMapHidden : shown ? words.minimapHide : words.minimapShow,
    );
  };
  shownButton.addEventListener('click', () => {
    if (isDisabled(shownButton)) return;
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
    setMapShown(mapShown) {
      setDisabled(sizeButton, !mapShown);
      setDisabled(shownButton, !mapShown);
      showSize();
      showShown();
    },
    showView(next) {
      view = next;
      drawView();
    },
    showStarts(next) {
      starts = next;
      drawView();
    },
    redraw(box) {
      if (disposed) return;
      baker.patch(
        box,
        minimapBakeScene(terrainOfBox(terrain, box), (cell, typeId) =>
          colourOfCell(cellOfBox(terrain, box, cell), typeId),
        ),
      );
      if (layout !== null) bake();
    },
    dispose() {
      disposed = true;
      observer.disconnect();
      baker.dispose();
      root.remove();
      sizeButton.remove();
      shownButton.remove();
    },
  };
}
