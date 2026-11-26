import { IN_SET, type MapModel } from '@open-northland/editor/model';
import { type ElevationField, type Viewport, WashMesh } from '@open-northland/render';
import type { NodeFactsAnswer } from '@open-northland/sim';
import { Container } from 'pixi.js';
import { nodeBounds } from '../../../../view/picking.js';
import type { CellGrid } from '../../layers/cells.js';
import { DIAMOND_CORNERS, nodeDiamond } from '../../layers/grid.js';
import { hexStateOf } from '../../layers/hexes.js';
import { lineQuad } from '../../layers/lines.js';
import { grownRange, type NodeRange, rangeCovers, visibleNodes } from '../../layers/range.js';

/** The look of the marks, after the mockup's road diamonds: a laid node in road brown with a light
 *  diamond, a waiting node in the walking layer's red with a white cross. Editor design values. */
const LAID_WASH = { colour: 0x5a3d22, alpha: 0.7 };
const WAITING_WASH = { colour: 0xc4161c, alpha: 0.55 };
const LAID_MARK = 0xf6ecd4;
const WAITING_MARK = 0xffffff;
/** The mark's reach from the node's centre, and the cross's half thickness, as shares of the
 *  diamond's half width: the marks scale with the map, so a zoom draws them anew only for new ground. */
const MARK_SHARE = 0.35;
const CROSS_HALF_SHARE = 0.07;
/** The marks are drawn this share of the view past each side, so a pan redraws them now and then. */
const DRAWN_MARGIN = 0.25;

/** Whether the game lays a road on a node of these facts: a walker may stand there. */
export function laysRoad(facts: number): boolean {
  const state = hexStateOf(facts);
  return state === 'build' || state === 'walk';
}

/** The road nodes of the map while „Droga” is the tool. */
export interface RoadMarks {
  readonly container: Container;
  setShown(shown: boolean): void;
  /** Each frame: the part of the view no bar covers. The marks are drawn again only for a range of
   *  nodes the drawn one does not cover, a change to the road inside it, or a new world. */
  frame(view: Viewport): void;
  dispose(): void;
}

/**
 * Every road node of the map's document over the part of the map the view shows (UI.md "Teren",
 * „Droga”), read from the model's lane, so a stroke shows as it stamps: a node the game lays, by the
 * walking the shown world gives it, and a node that waits under a tree, a rock or the map's frame.
 */
export function createRoadMarks(
  cells: CellGrid,
  elevation: ElevationField,
  model: MapModel,
  facts: () => NodeFactsAnswer,
): RoadMarks {
  const nodes = nodeBounds(cells);
  const { roads } = model.main.terrain.lanes;
  const laidFill = new WashMesh();
  const waitingFill = new WashMesh();
  const laidMark = new WashMesh();
  const waitingMark = new WashMesh();
  laidFill.host.tint = LAID_WASH.colour;
  laidFill.host.alpha = LAID_WASH.alpha;
  waitingFill.host.tint = WAITING_WASH.colour;
  waitingFill.host.alpha = WAITING_WASH.alpha;
  laidMark.host.tint = LAID_MARK;
  waitingMark.host.tint = WAITING_MARK;
  const meshes = [laidFill, waitingFill, laidMark, waitingMark];
  const container = new Container();
  container.addChild(...meshes.map((mesh) => mesh.host));
  container.visible = false;
  const corners = new Float32Array(2 * DIAMOND_CORNERS);
  let shown = false;
  let stale = true;
  let drawn: { readonly range: NodeRange | null; readonly facts: NodeFactsAnswer } | null = null;
  const stopListening = model.listen((change) => {
    if (change.subMap !== null || change.kind !== 'nodes' || change.lane !== 'roads') return;
    // A change off the drawn nodes shows once the view reaches it.
    const range = drawn?.range;
    const { box } = change;
    if (range === undefined || range === null) return;
    if (box.maxHx >= range.x0 && box.minHx <= range.x1 && box.maxHy >= range.y0 && box.minHy <= range.y1)
      stale = true;
  });

  const draw = (range: NodeRange | null, answer: NodeFactsAnswer): void => {
    for (const mesh of meshes) mesh.shape.clear();
    for (let hy = range?.y0 ?? 0; range !== null && hy <= range.y1; hy++) {
      for (let hx = range.x0; hx <= range.x1; hx++) {
        const node = hy * nodes.width + hx;
        if (roads[node] !== IN_SET) continue;
        nodeDiamond(hx, hy, cells, corners);
        const lays = laysRoad(answer.facts[hy * answer.width + hx] ?? 0);
        (lays ? laidFill : waitingFill).shape.quad(
          corners[0] ?? 0,
          corners[1] ?? 0,
          corners[2] ?? 0,
          corners[3] ?? 0,
          corners[4] ?? 0,
          corners[5] ?? 0,
          corners[6] ?? 0,
          corners[7] ?? 0,
        );
        const x = corners[0] ?? 0;
        const y = ((corners[1] ?? 0) + (corners[5] ?? 0)) / 2;
        const across = ((corners[2] ?? 0) - (corners[6] ?? 0)) * (MARK_SHARE / 2);
        const down = ((corners[5] ?? 0) - (corners[1] ?? 0)) * (MARK_SHARE / 2);
        const crossHalf = ((corners[2] ?? 0) - (corners[6] ?? 0)) * (CROSS_HALF_SHARE / 2);
        if (lays) laidMark.shape.quad(x, y - down, x + across, y, x, y + down, x - across, y);
        else {
          lineQuad(waitingMark, x - across, y - down, x + across, y + down, crossHalf);
          lineQuad(waitingMark, x - across, y + down, x + across, y - down, crossHalf);
        }
      }
    }
    for (const mesh of meshes) mesh.commit();
  };

  return {
    container,
    setShown(next) {
      shown = next;
      container.visible = next;
    },
    frame(view) {
      if (!shown) return;
      const answer = facts();
      const visible = visibleNodes(view, elevation.maxLift, nodes);
      const covered =
        visible === null || (drawn !== null && drawn.range !== null && rangeCovers(drawn.range, visible));
      if (!stale && covered && drawn?.facts === answer) return;
      const range = visible === null ? null : grownRange(visible, DRAWN_MARGIN, nodes);
      draw(range, answer);
      drawn = { range, facts: answer };
      stale = false;
    },
    dispose() {
      stopListening();
      for (const mesh of meshes) mesh.destroy();
      container.destroy({ children: true });
    },
  };
}
