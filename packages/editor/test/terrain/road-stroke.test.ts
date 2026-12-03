import { HALF_CELLS_PER_CELL, ROAD_RESISTANCE } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { createHistory } from '../../src/history/index.js';
import { IN_SET, NO_ROAD_KIND, NO_ROUGHNESS_EXCEPTION, OUT_OF_SET } from '../../src/model/index.js';
import { groundRules } from '../../src/terrain/ground-rules.js';
import { beginRoadStroke, type RoadMode, roadFootprint } from '../../src/terrain/road-stroke.js';
import { bakedGround, GROUND_TRANSITIONS, GROUND_VIEW, openGround } from '../support/ground.js';

const RULES = groundRules(GROUND_VIEW, GROUND_TRANSITIONS);
const NAME = { key: 'road', params: {} };
const EARTH = 'overlay road earth';
const WIDTH = 9;
const NODES_X = WIDTH * HALF_CELLS_PER_CELL;
/** A roughness the rule gives no node of the meadow, which walks at 2. */
const ODD_ROUGHNESS = 7;

const node = (hx: number, hy: number) => hy * NODES_X + hx;

/** A 9 x 9 meadow with water east of column 4. */
function coast() {
  const water = RULES.rankOf('water shallow');
  const cells = Array.from({ length: WIDTH * WIDTH }, (_, cell) => (cell % WIDTH > 4 ? water : 0));
  return openGround(bakedGround(RULES, WIDTH, WIDTH, cells));
}

/** A stroke of `mode` along node row 8 from column 2 to column 15, a road `width` nodes wide of the road
 *  kind `kind`, and how many nodes it left for not being land. */
function drag(map: ReturnType<typeof coast>, mode: RoadMode, width = 1, kind: string | null = null) {
  const history = createHistory();
  const footprint = roadFootprint(width, WIDTH, WIDTH);
  const road = beginRoadStroke(map.model, history, null, RULES, mode, NAME, kind);
  for (let hx = 2; hx <= 15; hx++) road.stamp(footprint.stamp(hx, 8));
  road.end();
  return { history, skipped: road.skipped, laid: road.laid };
}

describe('road footprint', () => {
  it('covers the centre, then the triangle of three nodes, then the centre and its six neighbours', () => {
    const covered = (width: number) =>
      Array.from(roadFootprint(width, WIDTH, WIDTH).stamp(6, 6).nodes).sort((a, b) => a - b);
    expect(covered(1)).toEqual([node(6, 6)]);
    expect(covered(2)).toEqual([node(6, 6), node(7, 6), node(6, 7)]);
    expect(covered(3)).toEqual(
      [node(5, 5), node(6, 5), node(5, 6), node(6, 6), node(7, 6), node(5, 7), node(6, 7)].sort(
        (a, b) => a - b,
      ),
    );
  });

  it('leaves out the nodes off the map, and refuses a width it lacks', () => {
    expect(roadFootprint(3, WIDTH, WIDTH).stamp(0, 0).nodes.length).toBe(3);
    expect(() => roadFootprint(4, WIDTH, WIDTH)).toThrow(RangeError);
    expect(() => roadFootprint(1, WIDTH, WIDTH).stamp(-1, 5)).toThrow(RangeError);
    expect(() => roadFootprint(1, WIDTH, WIDTH).stamp(2 * WIDTH, 5)).toThrow(RangeError);
  });
});

describe('road stroke', () => {
  it('lays the road on land nodes and skips water, as one undo step', () => {
    const map = coast();
    const { roads } = map.terrain.lanes;
    const { history, skipped, laid: told } = drag(map, 'lay');
    // Node column 8 is the vertex of cell column 4, the last land; the node past it touches water alone.
    const laid = Array.from({ length: 14 }, (_, at) => roads[node(2 + at, 8)]);
    expect(laid).toEqual([...Array(7).fill(IN_SET), ...Array(7).fill(OUT_OF_SET)]);
    expect(skipped).toBe(7);
    expect(told).toEqual([2, 3, 4, 5, 6, 7, 8].map((hx) => node(hx, 8)));
    history.undo();
    expect(Array.from(roads).every((value) => value === OUT_OF_SET)).toBe(true);
    expect(history.nextUndo).toBeNull();
  });

  it('lifts the road from every node it covers, and leaves no step where none lay', () => {
    const map = coast();
    drag(map, 'lay', 3);
    drag(map, 'remove', 3);
    expect(Array.from(map.terrain.lanes.roads).every((value) => value === OUT_OF_SET)).toBe(true);
    expect(drag(map, 'remove').history.nextUndo).toBeNull();
  });

  it('gives the road it lays its kind, changes the kind of a road it covers, and undoes either', () => {
    const map = coast();
    const { terrain } = map;
    const kindsOnRow = () => [2, 3, 8].map((hx) => terrain.lanes.roadKind[node(hx, 8)]);
    const first = drag(map, 'lay', 1, EARTH);
    const earth = terrain.names.roadKinds.indexOf(EARTH);
    expect(earth).toBeGreaterThanOrEqual(0);
    expect(kindsOnRow()).toEqual([earth, earth, earth]);
    expect(terrain.lanes.roadKind[node(9, 8)]).toBe(NO_ROAD_KIND);
    const stone = drag(map, 'lay');
    expect(kindsOnRow()).toEqual([NO_ROAD_KIND, NO_ROAD_KIND, NO_ROAD_KIND]);
    expect(terrain.lanes.roads[node(3, 8)]).toBe(IN_SET);
    stone.history.undo();
    expect(kindsOnRow()).toEqual([earth, earth, earth]);
    stone.history.redo();
    expect(kindsOnRow()).toEqual([NO_ROAD_KIND, NO_ROAD_KIND, NO_ROAD_KIND]);
    stone.history.undo();
    first.history.undo();
    expect(Array.from(terrain.lanes.roadKind).every((kind) => kind === NO_ROAD_KIND)).toBe(true);
    expect(terrain.names.roadKinds).toEqual([]);
  });

  it('takes the kind off the road it lifts', () => {
    const map = coast();
    drag(map, 'lay', 1, EARTH);
    drag(map, 'remove');
    expect(Array.from(map.terrain.lanes.roadKind).every((kind) => kind === NO_ROAD_KIND)).toBe(true);
  });

  it('drops a roughness exception the road makes the rule give, and keeps any other', () => {
    const map = coast();
    const setup = map.model.editTerrain(null);
    setup.set('roughness', node(4, 8), ROAD_RESISTANCE);
    setup.set('roughness', node(5, 8), ODD_ROUGHNESS);
    setup.finish({ name: NAME, stage: 'terrain' });
    drag(map, 'lay');
    const { roughness } = map.terrain.lanes;
    expect(roughness[node(4, 8)]).toBe(NO_ROUGHNESS_EXCEPTION);
    expect(roughness[node(5, 8)]).toBe(ODD_ROUGHNESS);
  });
});
