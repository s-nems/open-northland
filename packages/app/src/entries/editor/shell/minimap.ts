import {
  cellColourResolver,
  flatTileColour,
  type SceneTerrain,
  terrainWorldBounds,
  type Viewport,
} from '@open-northland/render';
import { GLYPH } from '../../../hud/dom/icons.js';
import { button, element, setHidden, setTip, write } from '../../../hud/dom/parts/dom.js';
import { createMinimapBacking } from '../../../hud/minimap/backing.js';
import { createWorkerMinimapBaker, type MinimapBaker, minimapBakeScene } from '../../../hud/minimap/bake.js';
import type { MinimapFrame } from '../../../hud/minimap/frames.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { formatMessage, messages } from '../../../i18n/index.js';
import { SHELL_GLYPH } from './glyphs.js';
import '../../../hud/minimap/chrome.css';

/** The minimap's three widths (UI.md "Map view"), design px; the large one at most this share of the
 *  view's width. Editor design values. */
const SIZES = ['s', 'm', 'l'] as const;
type MinimapSize = (typeof SIZES)[number];
const SIZE_PX: Readonly<Record<MinimapSize, number>> = { s: 180, m: 240, l: 420 };
const LARGE_MAX_VIEW_SHARE = 0.6;
const DEFAULT_SIZE: MinimapSize = 'm';
/** The band of the game's frame around the map hole, and the widest frame for a wide map, as the
 *  game's corner minimap has them (`hud/minimap/chrome.css`, `model.ts`). */
const FRAME_RAIL = 20;
const MAX_FRAME_ASPECT = 1.5;
/** The view rectangle on the map. */
const VIEW_RECT_COLOUR = '#fff5d6';
const VIEW_RECT_PX = 1.25;

export interface EditorMinimap {
  readonly element: HTMLElement;
  /** The world box the view shows; draws its rectangle over the map. */
  showView(view: Viewport): void;
  dispose(): void;
}

export interface EditorMinimapDeps {
  readonly words: EditorMessages['shell'];
  readonly terrain: SceneTerrain;
  /** `0xRRGGBB` per cell from the map's ground pages, or null for the typeId palette. */
  readonly cellColours: Uint32Array | null;
  readonly frame: MinimapFrame;
  /** The view the minimap stands in: the large size takes at most a share of its width. */
  readonly view: HTMLElement;
  readonly onJump: (worldX: number, worldY: number) => void;
}

/**
 * The map's picture in the bottom right corner of the view (UI.md "Map view"), in the game's minimap
 * frame and from its ground bake, in three sizes and with a hide button. A click or a drag on it moves
 * the view there.
 */
export function createEditorMinimap(deps: EditorMinimapDeps): EditorMinimap {
  const { words, terrain } = deps;
  const hud = messages().hud.minimap;
  const bounds = terrainWorldBounds(terrain.width, terrain.height);
  const aspect = bounds.width / bounds.height;

  const wrap = element('div', 'editor-minimap-wrap');
  const root = element('div', 'on-minimap-chrome editor-minimap');
  root.dataset.frame = deps.frame;
  const backing = createMinimapBacking(root);
  const canvas = element('canvas', 'on-minimap-chrome__canvas editor-minimap__map');
  canvas.setAttribute('aria-label', hud.label);
  // The view's rectangle on a canvas of its own over the map's, so a camera move redraws only it.
  const viewCanvas = element('canvas', 'on-minimap-chrome__canvas editor-minimap__view');
  viewCanvas.setAttribute('aria-hidden', 'true');
  const frameArt = element('div', 'on-minimap-chrome__frame');
  const sizeButton = button('on-medallion editor-minimap__size', SHELL_GLYPH.expand);
  const hideButton = button('on-medallion editor-minimap__hide', GLYPH.minus);
  hideButton.setAttribute('aria-label', words.minimapHide);
  setTip(hideButton, words.minimapHide);
  root.append(canvas, viewCanvas, frameArt, sizeButton, hideButton);
  const showButton = button('on-button editor-minimap-open', GLYPH.map);
  const showLabel = element('span', '');
  write(showLabel, hud.label);
  showButton.append(showLabel);
  wrap.append(root, showButton);

  const context = canvas.getContext('2d');
  const viewContext = viewCanvas.getContext('2d');
  const baker: MinimapBaker = createWorkerMinimapBaker(
    minimapBakeScene(terrain, cellColourResolver(deps.cellColours, flatTileColour)),
  );
  let size: MinimapSize = DEFAULT_SIZE;
  let ground: ImageData | null = null;
  let view: Viewport | null = null;
  let disposed = false;

  const drawGround = (): void => {
    if (context === null || ground === null) return;
    if (ground.width === canvas.width && ground.height === canvas.height) context.putImageData(ground, 0, 0);
  };
  const drawView = (): void => {
    if (viewContext === null) return;
    viewContext.clearRect(0, 0, viewCanvas.width, viewCanvas.height);
    if (view === null) return;
    const sx = viewCanvas.width / bounds.width;
    const sy = viewCanvas.height / bounds.height;
    viewContext.strokeStyle = VIEW_RECT_COLOUR;
    viewContext.lineWidth = VIEW_RECT_PX * window.devicePixelRatio;
    viewContext.strokeRect(
      (view.minX - bounds.minX) * sx,
      (view.minY - bounds.minY) * sy,
      (view.maxX - view.minX) * sx,
      (view.maxY - view.minY) * sy,
    );
  };

  /** Lay the frame out for the size and bake the ground at the map's size in device px. */
  const layout = (): void => {
    const width =
      size === 'l' ? Math.min(SIZE_PX.l, deps.view.offsetWidth * LARGE_MAX_VIEW_SHARE) : SIZE_PX[size];
    const hole = width - 2 * FRAME_RAIL;
    const mapW = aspect >= 1 ? hole : hole * aspect;
    const mapH = aspect >= 1 ? hole / aspect : hole;
    const height = Math.max(width / MAX_FRAME_ASPECT, mapH + 2 * FRAME_RAIL);
    root.style.width = `${width}px`;
    root.style.height = `${height}px`;
    const mapX = (width - mapW) / 2;
    const mapY = (height - mapH) / 2;
    // The backing's own layout writes the map's box into the custom properties the canvas reads.
    backing.setLayout({ x: 0, y: 0, w: width, h: height }, { x: mapX, y: mapY, w: mapW, h: mapH }, 1);
    const shown = canvas.getBoundingClientRect();
    const pxW = Math.max(1, Math.round(shown.width * window.devicePixelRatio));
    const pxH = Math.max(1, Math.round(shown.height * window.devicePixelRatio));
    const label = hud.sizes[size];
    setTip(sizeButton, formatMessage(hud.sizeState, { size: label }));
    sizeButton.setAttribute('aria-label', formatMessage(hud.sizeState, { size: label }));
    if (canvas.width === pxW && canvas.height === pxH) return;
    canvas.width = viewCanvas.width = pxW;
    canvas.height = viewCanvas.height = pxH;
    drawView();
    void baker.bake(pxW, pxH, 'natural').then((picture) => {
      if (disposed || canvas.width !== pxW || canvas.height !== pxH) return;
      ground = new ImageData(new Uint8ClampedArray(picture.rgba), pxW, pxH);
      drawGround();
    });
  };

  const jumpTo = (event: PointerEvent): void => {
    const box = canvas.getBoundingClientRect();
    const u = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    const v = Math.min(1, Math.max(0, (event.clientY - box.top) / box.height));
    deps.onJump(bounds.minX + u * bounds.width, bounds.minY + v * bounds.height);
  };
  canvas.addEventListener('pointerdown', (event) => {
    canvas.setPointerCapture(event.pointerId);
    jumpTo(event);
  });
  canvas.addEventListener('pointermove', (event) => {
    if (canvas.hasPointerCapture(event.pointerId)) jumpTo(event);
  });
  sizeButton.addEventListener('click', () => {
    size = SIZES[(SIZES.indexOf(size) + 1) % SIZES.length] ?? DEFAULT_SIZE;
    layout();
  });
  const setShown = (shown: boolean): void => {
    setHidden(root, !shown);
    setHidden(showButton, shown);
    (shown ? hideButton : showButton).focus();
  };
  hideButton.addEventListener('click', () => setShown(false));
  showButton.addEventListener('click', () => {
    setShown(true);
    layout();
  });
  setHidden(showButton, true);
  // The view's design px change with the window and with the interface scale alike.
  const observer = new ResizeObserver(layout);
  observer.observe(deps.view);

  return {
    element: wrap,
    showView(next) {
      view = next;
      drawView();
    },
    dispose() {
      disposed = true;
      observer.disconnect();
      baker.dispose();
      wrap.remove();
    },
  };
}
