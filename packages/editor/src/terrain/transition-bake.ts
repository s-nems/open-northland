import { NO_OVERLAY, overlayValue } from '@open-northland/data/map-format';
import { type CellBox, growBox } from '@open-northland/render/data';
import { type CellLane, type EditorTerrain, IN_SET, type TerrainEdit } from '../model/index.js';
import {
  BARE_LAYER,
  LAYERS_PER_CELL,
  NO_KIND,
  OVERLAY_REACH,
  pairOfCorners,
  ruledCorners,
  ruledKind,
  ruledLayers,
  TRIANGLES,
  type TransitionRules,
  triangleKinds,
} from './transition-rule.js';

/** The transition overlays of one terrain edit. */
export interface TransitionBake {
  /**
   * Brings the overlays of the cells of `box` up to the ground as it stands. A triangle takes the
   * rule's overlays in both layers where the rule answers for either otherwise than on the map
   * before the edit, and the values it held before the edit where the rule answers the same, so
   * imported overlays the rule does not give back stay until an edit changes the ground they rest on. A cell in `picks` keeps its
   * layers, and one the edit took out of `picks` takes the rule's overlay in every layer.
   */
  rewrite(box: CellBox): void;
  /** Gives the cells of `box` outside `picks` the rule's overlays in every layer, whatever they held. */
  reset(box: CellBox): void;
}

/** The transition overlays of `terrain` through `edit`, by the rule `rules`. */
export function transitionBake(
  terrain: EditorTerrain,
  edit: TerrainEdit,
  rules: TransitionRules,
): TransitionBake {
  const { width, height, lanes, names } = terrain;
  /** The kind of each name of the terrain's pattern dictionary, which only grows while the edit runs. */
  const kinds: number[] = [];
  const knowKinds = (): void => {
    for (let at = kinds.length; at < names.patterns.length; at++)
      kinds.push(rules.kindOf(names.patterns[at] ?? ''));
  };
  const kindOf = (pattern: number): number => kinds[pattern] ?? NO_KIND;
  /** The lane value that draws the layer `answer` of the rule on a triangle of a cell. */
  const laneValue = (answer: number, column: number, row: number, triangle: 'a' | 'b', layer: number) => {
    if (answer === BARE_LAYER) return NO_OVERLAY;
    const record = rules.recordAt(ruledKind(answer), column, row, triangle, layer);
    return overlayValue(edit.nameIndex('transitions', record), pairOfCorners(triangle, ruledCorners(answer)));
  };

  /** Settles the cells of `box` outside `picks`: every one by the rule where `all`, else as
   *  {@link TransitionBake.rewrite} says. */
  const bake = (box: CellBox, all: boolean): void => {
    knowKinds();
    const around = growBox(box, OVERLAY_REACH, width, height);
    const now = triangleKinds(
      width,
      around,
      (cell) => kindOf(lanes.groundA[cell] ?? 0),
      (cell) => kindOf(lanes.groundB[cell] ?? 0),
    );
    const ruled = ruledLayers(width, height, now, box, rules.drawn);
    const ruledBefore = all
      ? null
      : ruledLayers(
          width,
          height,
          triangleKinds(
            width,
            around,
            (cell) => kindOf(edit.before('groundA', cell)),
            (cell) => kindOf(edit.before('groundB', cell)),
          ),
          box,
          rules.drawn,
        );
    /** Gives one layer of a cell, at `slot` of the answers, the rule's overlay or the value it held
     *  before the edit. */
    const settle = (
      cell: number,
      ruleMoved: boolean,
      lane: CellLane,
      triangle: 'a' | 'b',
      layer: number,
      slot: number,
    ): void => {
      const value = ruleMoved
        ? laneValue(ruled[slot] ?? BARE_LAYER, cell % width, Math.floor(cell / width), triangle, layer)
        : edit.before(lane, cell);
      if (lanes[lane][cell] !== value) edit.set(lane, cell, value);
    };
    /** Whether the rule answers for the triangle whose first layer sits at `slot` otherwise than
     *  before the edit, in either layer. */
    const moved = (slot: number): boolean =>
      ruledBefore === null ||
      ruled[slot] !== ruledBefore[slot] ||
      ruled[slot + TRIANGLES] !== ruledBefore[slot + TRIANGLES];
    let at = 0;
    for (let row = box.minRow; row <= box.maxRow; row++) {
      for (let column = box.minCol; column <= box.maxCol; column++, at += LAYERS_PER_CELL) {
        const cell = row * width + column;
        if (lanes.picks[cell] === IN_SET) continue;
        const freed = edit.before('picks', cell) === IN_SET;
        const movedA = freed || moved(at);
        const movedB = freed || moved(at + 1);
        settle(cell, movedA, 'transitionsA1', 'a', 0, at);
        settle(cell, movedB, 'transitionsB1', 'b', 0, at + 1);
        settle(cell, movedA, 'transitionsA2', 'a', 1, at + TRIANGLES);
        settle(cell, movedB, 'transitionsB2', 'b', 1, at + TRIANGLES + 1);
      }
    }
  };

  return {
    rewrite: (box) => bake(box, false),
    reset: (box) => bake(box, true),
  };
}
