import type { Viewport } from '@open-northland/render';
import { GLYPH } from '../../../../hud/dom/icons.js';
import { button, setAttribute, setTip } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import type { CameraController } from '../../../../view/camera/index.js';
import type { NodeRange } from '../../layers/range.js';
import type { MapPoint } from './place-marker.js';

/** How much room a framed place leaves around it, as a share of its size. An editor design value. */
const FRAME_MARGIN = 1.25;

/** A node of the map's half-cell lattice. */
interface Node {
  readonly hx: number;
  readonly hy: number;
}

/** A place the view can be moved to, in half-cell nodes: one node, or the nodes an area, a square or the
 *  members of a group cover, centred on `centre` where the place has one, else on the box's middle. */
export type MapPlace =
  | ({ readonly kind: 'node' } & Node)
  | { readonly kind: 'nodes'; readonly box: NodeRange; readonly centre?: Node };

/** Move the view to `place` and ring it. Nothing else changes: the selection, the tool, the open form and
 *  the history stay as they are. */
export type ShowPlace = (place: MapPlace) => void;

export const nodePlace = (hx: number, hy: number): MapPlace => ({ kind: 'node', hx, hy });

/** The box of nodes holding every one of `nodes`; null for none. */
export function placeAround(nodes: readonly Node[]): MapPlace | null {
  const [first, ...rest] = nodes;
  if (first === undefined) return null;
  if (rest.length === 0) return nodePlace(first.hx, first.hy);
  const xs = nodes.map((node) => node.hx);
  const ys = nodes.map((node) => node.hy);
  return {
    kind: 'nodes',
    box: { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) },
  };
}

export interface PlaceShowerDeps {
  /** Give the map back where a panel stretched over it, as arming a pick does, before the view moves. */
  readonly giveMap: () => void;
  /** The world box the nodes of `box` cover. */
  readonly worldBox: (box: NodeRange) => Viewport;
  readonly camera: Pick<CameraController, 'camera' | 'centreOn' | 'uncoveredView' | 'zoomTo'>;
  /** Ring the world point the view moved to. */
  readonly ring: (at: MapPoint) => void;
}

/**
 * The shell's way to show a place: the map given back, the place centred in the part of the view the panel
 * leaves free, a place too big for it framed by zooming out (never in), and a ring at its centre.
 */
export function createPlaceShower(deps: PlaceShowerDeps): ShowPlace {
  return (place) => {
    deps.giveMap();
    const nodeBox = ({ hx, hy }: Node): NodeRange => ({ x0: hx, x1: hx, y0: hy, y1: hy });
    const shown = deps.worldBox(place.kind === 'node' ? nodeBox(place) : place.box);
    if (place.kind === 'nodes') {
      const view = deps.camera.uncoveredView();
      const room = Math.min(
        (view.maxX - view.minX) / Math.max(1, (shown.maxX - shown.minX) * FRAME_MARGIN),
        (view.maxY - view.minY) / Math.max(1, (shown.maxY - shown.minY) * FRAME_MARGIN),
      );
      if (room < 1) deps.camera.zoomTo((deps.camera.camera().scale ?? 1) * room);
    }
    // A big place's corners stand on ground of other heights: its own centre is where it is.
    const middle =
      place.kind === 'nodes' && place.centre !== undefined ? deps.worldBox(nodeBox(place.centre)) : shown;
    const centre = { x: (middle.minX + middle.maxX) / 2, y: (middle.minY + middle.maxY) / 2 };
    deps.camera.centreOn(centre.x, centre.y);
    deps.ring(centre);
  };
}

type ShowWords = Pick<EditorMessages['shell'], 'showOnMap' | 'showOnMapNamed'>;

/** The control beside a place's coordinates or name: one quiet icon button. */
export interface ShowOnMapButton {
  readonly element: HTMLButtonElement;
  /** `show` moves the view to the place, named `name` in the tooltip where the row has one; null hides
   *  the button. */
  set(show: (() => void) | null, name?: string): void;
}

/** The crosshair button that shows a place on the map, one tab stop in its row, the same everywhere. */
export function createShowOnMap(words: ShowWords): ShowOnMapButton {
  const control = button('editor-show-on-map', GLYPH.center);
  let held: (() => void) | null = null;
  control.addEventListener('click', () => held?.());
  return {
    element: control,
    set(show, name) {
      held = show;
      control.hidden = show === null;
      const label = name === undefined ? words.showOnMap : formatMessage(words.showOnMapNamed, { name });
      setAttribute(control, 'aria-label', label);
      setTip(control, label);
    },
  };
}

/** A show button set at once, for a row drawn anew each time: `show` moves the view to its place. */
export function showOnMapButton(words: ShowWords, show: () => void, name?: string): HTMLButtonElement {
  const made = createShowOnMap(words);
  made.set(show, name);
  return made.element;
}
