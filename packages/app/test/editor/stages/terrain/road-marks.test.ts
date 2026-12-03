import { createHistory } from '@open-northland/editor/history';
import { beginRoadStroke, groundRules, roadFootprint } from '@open-northland/editor/terrain';
import { WashGeometry } from '@open-northland/render';
import { NODE_FACT, type NodeFactsAnswer } from '@open-northland/sim';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  bakedGround,
  GROUND_TRANSITIONS,
  GROUND_VIEW,
  openGround,
} from '../../../../../editor/test/support/ground.js';
import { createRoadMarks, laysRoad } from '../../../../src/editor/stages/terrain/road-marks.js';

const RULES = groundRules(GROUND_VIEW, GROUND_TRANSITIONS);
const WIDTH = 60;
const NAME = { key: 'road', params: {} };
/** A view of the north-west corner, about ten nodes each way. */
const CORNER = { minX: 0, minY: 0, maxX: 340, maxY: 190 };

afterEach(() => vi.restoreAllMocks());

describe('the road marks', () => {
  it('count a node the game lays where a walker may stand, and none under a body, on water or rock', () => {
    expect(laysRoad(NODE_FACT.walk | NODE_FACT.build)).toBe(true);
    expect(laysRoad(NODE_FACT.walk)).toBe(true);
    expect(laysRoad(NODE_FACT.walk | NODE_FACT.blocked)).toBe(false);
    expect(laysRoad(NODE_FACT.water)).toBe(false);
    expect(laysRoad(0)).toBe(false);
  });

  it('draw again only for nodes the drawn ones do not cover, a road change among them or a new world', () => {
    const { model } = openGround(bakedGround(RULES, WIDTH, WIDTH, Array(WIDTH * WIDTH).fill(0)));
    const history = createHistory();
    const nodes = 2 * WIDTH;
    let answer = { width: nodes, height: nodes, facts: new Uint8Array(nodes * nodes) } as NodeFactsAnswer;
    const cells = { width: WIDTH, height: WIDTH, liftAt: () => 0 };
    const elevation = { maxLift: 0, liftAt: () => 0, liftAtNode: () => 0 };
    const marks = createRoadMarks(cells, elevation, model, model.main, () => answer);
    const draws = vi.spyOn(WashGeometry.prototype, 'clear');
    /** Whether a frame of `view` drew the marks again: a drawing clears the meshes first. */
    const drew = (view = CORNER): boolean => {
      draws.mockClear();
      marks.frame(view);
      return draws.mock.calls.length > 0;
    };
    const lay = (hx: number, hy: number) => {
      const road = beginRoadStroke(model, history, null, RULES, 'lay', NAME, null);
      road.stamp(roadFootprint(1, WIDTH, WIDTH).stamp(hx, hy));
      road.end();
    };
    expect(drew()).toBe(false);
    marks.setShown(true);
    expect(drew()).toBe(true);
    expect(drew()).toBe(false);
    // Closer in: the drawn nodes cover the view.
    expect(drew({ minX: 100, minY: 50, maxX: 200, maxY: 120 })).toBe(false);
    lay(100, 100);
    expect(drew()).toBe(false);
    lay(4, 4);
    expect(drew()).toBe(true);
    answer = { ...answer };
    expect(drew()).toBe(true);
    expect(drew({ minX: 2000, minY: 1000, maxX: 2340, maxY: 1190 })).toBe(true);
    marks.dispose();
  });
});
