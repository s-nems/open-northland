import type { Viewport } from '@open-northland/render';
import type { CameraController } from '@open-northland/world-view/camera/index';
import type { CellGrid } from '../../layers/cells.js';
import { nodeCentre } from '../../layers/grid.js';
import type { NodeRange } from '../../layers/range.js';
import type { WorldBox } from '../../marks/hexagon.js';
import { ACTUAL_SIZE } from '../../view/camera.js';

/** The room a fitted mark keeps round it, as a share of its size. An editor design value. */
const FIT_MARGIN = 1.2;

export interface ViewFitDeps {
  readonly camera: Pick<CameraController, 'camera' | 'centreOn' | 'jumpTo' | 'uncoveredView' | 'zoomTo'>;
  readonly cells: CellGrid;
  /** The map's view, over whose top the armed banner and the legend lie. */
  readonly view: () => HTMLElement;
}

/** Where the map's nodes stand in the view, and the camera's moves that bring them into it. */
export interface ViewFit {
  /** Where node `(hx, hy)` stands in world px. */
  worldOf(hx: number, hy: number): { readonly x: number; readonly y: number };
  /** The world box the nodes of `box` stand in. */
  worldBoxOf(box: NodeRange): Viewport;
  /** The world boxes of what lies over the map's top: the armed banner and the legend. */
  covering(): WorldBox[];
  /** Whether any of the nodes of `box` show in the view. */
  meetsView(box: NodeRange): boolean;
  /** Centre the view on node `(hx, hy)`. */
  centreOn(hx: number, hy: number): void;
  /** Centre the view on node `(hx, hy)` unless it shows already. */
  revealNode(hx: number, hy: number): void;
  /** Bring the nodes of `box` into view when none of them shows. */
  reveal(box: NodeRange): void;
  /** Bring the nodes of `box` wholly into view, zooming out as far as the view's range allows when they
   *  do not fit, and centred on them when they did not show whole. */
  fitNodes(box: NodeRange): void;
  /** The nodes of `box` fill the view, zoomed in no closer than 100 %. */
  fill(box: NodeRange): void;
  /** The view as it stands, which the function returned goes back to. */
  keepView(): () => void;
}

export function createViewFit({ camera, cells, view: mapView }: ViewFitDeps): ViewFit {
  const worldOf = (hx: number, hy: number): { readonly x: number; readonly y: number } =>
    nodeCentre(hx, hy, cells);
  function worldBoxOf(box: NodeRange): Viewport {
    const corners = [
      worldOf(box.x0, box.y0),
      worldOf(box.x1, box.y0),
      worldOf(box.x0, box.y1),
      worldOf(box.x1, box.y1),
    ];
    const xs = corners.map((at) => at.x);
    const ys = corners.map((at) => at.y);
    return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
  }
  function meetsView(box: NodeRange): boolean {
    const shown = worldBoxOf(box);
    const view = camera.uncoveredView();
    return (
      shown.minX <= view.maxX && shown.maxX >= view.minX && shown.minY <= view.maxY && shown.maxY >= view.minY
    );
  }
  function fitNodes(box: NodeRange): void {
    const shown = worldBoxOf(box);
    const view = camera.uncoveredView();
    const inside =
      shown.minX >= view.minX &&
      shown.maxX <= view.maxX &&
      shown.minY >= view.minY &&
      shown.maxY <= view.maxY;
    if (inside) return;
    const room = roomFor(shown, view);
    const scale = camera.camera().scale ?? 1;
    if (room < 1) camera.zoomTo(scale * room);
    camera.centreOn((shown.minX + shown.maxX) / 2, (shown.minY + shown.maxY) / 2);
  }
  return {
    worldOf,
    worldBoxOf,
    covering() {
      const area = mapView().getBoundingClientRect();
      const view = camera.uncoveredView();
      if (area.width === 0 || area.height === 0) return [];
      const sx = (view.maxX - view.minX) / area.width;
      const sy = (view.maxY - view.minY) / area.height;
      return [...mapView().querySelectorAll<HTMLElement>('.editor-armed, .editor-legend')]
        .map((cover) => cover.getBoundingClientRect())
        .filter((box) => box.width > 0 && box.height > 0)
        .map((box) => ({
          minX: view.minX + (box.left - area.left) * sx,
          maxX: view.minX + (box.right - area.left) * sx,
          minY: view.minY + (box.top - area.top) * sy,
          maxY: view.minY + (box.bottom - area.top) * sy,
        }));
    },
    meetsView,
    centreOn(hx, hy) {
      const at = worldOf(hx, hy);
      camera.centreOn(at.x, at.y);
    },
    revealNode(hx, hy) {
      const at = worldOf(hx, hy);
      const view = camera.uncoveredView();
      const inside = at.x >= view.minX && at.x <= view.maxX && at.y >= view.minY && at.y <= view.maxY;
      if (!inside) camera.centreOn(at.x, at.y);
    },
    reveal(box) {
      if (!meetsView(box)) fitNodes(box);
    },
    fitNodes,
    fill(box) {
      const shown = worldBoxOf(box);
      const scale = (camera.camera().scale ?? 1) * roomFor(shown, camera.uncoveredView());
      camera.zoomTo(Math.min(ACTUAL_SIZE, scale));
      camera.centreOn((shown.minX + shown.maxX) / 2, (shown.minY + shown.maxY) / 2);
    },
    keepView() {
      const held = camera.camera();
      return () => camera.jumpTo(held);
    },
  };
}

/** How many times the world box `shown` with its margin fits into `view` across and down, the lesser. */
function roomFor(shown: Viewport, view: Viewport): number {
  return Math.min(
    (view.maxX - view.minX) / Math.max(1, (shown.maxX - shown.minX) * FIT_MARGIN),
    (view.maxY - view.minY) / Math.max(1, (shown.maxY - shown.minY) * FIT_MARGIN),
  );
}
