import { describe, expect, it } from 'vitest';
import { createHistory } from '../../src/history/index.js';
import { type EditorTerrain, MOST_NAMES, type TerrainLane } from '../../src/model/index.js';
import { brushFootprint } from '../../src/terrain/brush.js';
import { type BrushTool, beginBrushStroke } from '../../src/terrain/brush-stroke.js';
import { groundRules } from '../../src/terrain/ground-rules.js';
import { bakedGround, GROUND_TRANSITIONS, GROUND_VIEW, openGround } from '../support/ground.js';

const RULES = groundRules(GROUND_VIEW, GROUND_TRANSITIONS);
const OPTIONS = { protectHandPicked: true };
const NAME = { key: 'stroke', params: {} };
const WIDTH = 9;

/** A 9 x 9 meadow hill with mud down its east edge, out of reach of the strokes. */
function hill() {
  const mud = RULES.rankOf('mud 2x2');
  const cells = Array.from({ length: WIDTH * WIDTH }, (_, cell) => (cell % WIDTH > 7 ? mud : 0));
  const elevation = Array.from({ length: WIDTH * WIDTH }, (_, cell) => 20 + (cell % 7));
  return openGround({ ...bakedGround(RULES, WIDTH, WIDTH, cells), elevation });
}

const lanesOf = (terrain: EditorTerrain) => Object.keys(terrain.lanes) as TerrainLane[];
const snapshot = (terrain: EditorTerrain) => ({
  lanes: Object.fromEntries(lanesOf(terrain).map((lane) => [lane, Array.from(terrain.lanes[lane])])),
  names: structuredClone(terrain.names),
});

/** A stroke of `tool` of two stamps of a size-3 brush, at (4, 4) and (5, 4). */
function stroke(tool: BrushTool) {
  const { model, terrain } = hill();
  const history = createHistory();
  const before = snapshot(terrain);
  const changes: string[] = [];
  model.listen((change) => {
    if (change.kind === 'cells') changes.push(change.lane);
  });
  const footprint = brushFootprint({ size: 3, shape: 'circle' }, WIDTH, WIDTH);
  const painting = beginBrushStroke(model, history, null, RULES, tool, OPTIONS, NAME);
  painting.stamp(footprint.stamp(4, 4));
  const toldByStamp = [...changes];
  painting.stamp(footprint.stamp(5, 4));
  painting.end();
  return { terrain, history, before, toldByStamp };
}

describe('brush stroke', () => {
  it('is one undo step that restores every lane and dictionary it changed', () => {
    const { terrain, history, before } = stroke({ kind: 'water', material: 'water shallow' });
    const after = snapshot(terrain);
    const changed = lanesOf(terrain).filter(
      (lane) => String(after.lanes[lane]) !== String(before.lanes[lane]),
    );
    expect(changed).toEqual(expect.arrayContaining(['materials', 'groundA', 'groundB', 'elevation']));
    expect(after.names.patterns.length).toBeGreaterThan(before.names.patterns.length);

    expect(history.undo()).toEqual({ name: NAME, stage: 'terrain', subMap: null });
    expect(snapshot(terrain)).toEqual(before);
    expect(history.nextUndo).toBeNull();
    history.redo();
    expect(snapshot(terrain)).toEqual(after);
  });

  it('levels new „Woda” to the height under the pointer where the stroke began, and leaves heights under „Podłoże”', () => {
    const water = stroke({ kind: 'water', material: 'water shallow' });
    // The stroke began on the vertex (4, 4), whose height the hill gives as 20 + (40 % 7).
    const level = 20 + ((4 * WIDTH + 4) % 7);
    const covered = [4 * WIDTH + 4, 4 * WIDTH + 5, 3 * WIDTH + 4, 5 * WIDTH + 5];
    expect(covered.map((cell) => water.terrain.lanes.elevation[cell])).toEqual([level, level, level, level]);
    const ground = stroke({ kind: 'ground', material: 'mud 2x2' });
    expect(Array.from(ground.terrain.lanes.elevation)).toEqual(ground.before.lanes.elevation);
  });

  /** The hill with `water` cells turned to water, at the heights the hill gives them. */
  const withWater = (water: (cell: number) => boolean, height = (cell: number) => 20 + (cell % 7)) => {
    const rank = RULES.rankOf('water shallow');
    const cells = Array.from({ length: WIDTH * WIDTH }, (_, cell) => (water(cell) ? rank : 0));
    const elevation = Array.from({ length: WIDTH * WIDTH }, (_, cell) => height(cell));
    return openGround({ ...bakedGround(RULES, WIDTH, WIDTH, cells), elevation });
  };
  const paintWater = ({ model }: ReturnType<typeof withWater>, column = 4) => {
    const history = createHistory();
    const painting = beginBrushStroke(
      model,
      history,
      null,
      RULES,
      { kind: 'water', material: 'water shallow' },
      OPTIONS,
      NAME,
    );
    painting.stamp(brushFootprint({ size: 3, shape: 'circle' }, WIDTH, WIDTH).stamp(column, 4));
    painting.end();
    return history;
  };

  it('levels only what was not water before the stroke, so a sea keeps its floor', () => {
    // Water east of column 4: the stamp at (4, 4) covers land at 3 and 4 and sea at 5.
    const map = withWater((cell) => cell % WIDTH > 4);
    const before = Array.from(map.terrain.lanes.elevation);
    paintWater(map);
    const level = before[4 * WIDTH + 4];
    const heights = (cells: readonly number[]) => cells.map((cell) => map.terrain.lanes.elevation[cell]);
    expect(heights([4 * WIDTH + 3, 3 * WIDTH + 3, 5 * WIDTH + 3])).toEqual([level, level, level]);
    expect(heights([4 * WIDTH + 5])).toEqual([before[4 * WIDTH + 5]]);
    expect(before[4 * WIDTH + 5]).not.toBe(level);
  });

  it('leaves no step over water that already is that water, whatever its heights', () => {
    const map = withWater(() => true);
    expect(paintWater(map).nextUndo).toBeNull();
  });

  it('levels new water no higher than the tools write', () => {
    // The stroke begins on a vertex an imported map holds at 254.
    const map = withWater(
      () => false,
      (cell) => (cell === 4 * WIDTH + 4 ? 254 : 100),
    );
    paintWater(map);
    expect(map.terrain.lanes.elevation[4 * WIDTH + 4]).toBe(254);
    expect(map.terrain.lanes.elevation[4 * WIDTH + 3]).toBe(250);
  });

  it('takes everything back when it is cancelled, and leaves no step', () => {
    const { model, terrain } = hill();
    const history = createHistory();
    const before = snapshot(terrain);
    const footprint = brushFootprint({ size: 3, shape: 'circle' }, WIDTH, WIDTH);
    const painting = beginBrushStroke(
      model,
      history,
      null,
      RULES,
      { kind: 'water', material: 'water shallow' },
      OPTIONS,
      NAME,
    );
    painting.stamp(footprint.stamp(4, 4));
    painting.cancel();
    expect(snapshot(terrain)).toEqual(before);
    expect(history.nextUndo).toBeNull();
    expect(history.nextRedo).toBeNull();
  });

  it('tells the listeners each stamp as it is written', () => {
    const { toldByStamp } = stroke({ kind: 'raise', strength: 1 });
    expect(toldByStamp).toEqual(['elevation']);
  });

  it('leaves no step when it changed nothing', () => {
    const { history } = stroke({ kind: 'ground', material: 'meadow green' });
    expect(history.nextUndo).toBeNull();
  });

  it('refuses before it writes a ground whose patterns a full dictionary has no room for', () => {
    // The patterns' dictionary holds the most names it takes: the meadow's patterns and fillers.
    const meadow = bakedGround(RULES, WIDTH, WIDTH, new Array<number>(WIDTH * WIDTH).fill(0));
    const fillers = Array.from(
      { length: MOST_NAMES.patterns - meadow.patterns.length },
      (_, at) => `filler ${at}`,
    );
    const { model, terrain } = openGround({ ...meadow, patterns: [...meadow.patterns, ...fillers] });
    const history = createHistory();
    const before = snapshot(terrain);
    expect(() =>
      beginBrushStroke(model, history, null, RULES, { kind: 'ground', material: 'mud 2x2' }, OPTIONS, NAME),
    ).toThrow(RangeError);
    expect(snapshot(terrain)).toEqual(before);
    expect(history.nextUndo).toBeNull();
    // A tool that writes no name still paints.
    const raise = beginBrushStroke(
      model,
      history,
      null,
      RULES,
      { kind: 'raise', strength: 1 },
      OPTIONS,
      NAME,
    );
    raise.stamp(brushFootprint({ size: 3, shape: 'circle' }, WIDTH, WIDTH).stamp(4, 4));
    raise.end();
    expect(history.nextUndo?.name).toEqual(NAME);
  });

  it('refuses a material the content lacks and leaves the history and the model free', () => {
    const { model } = hill();
    const history = createHistory();
    expect(() =>
      beginBrushStroke(model, history, null, RULES, { kind: 'ground', material: 'moss' }, OPTIONS, NAME),
    ).toThrow(RangeError);
    const again = beginBrushStroke(
      model,
      history,
      null,
      RULES,
      { kind: 'lower', strength: 1 },
      OPTIONS,
      NAME,
    );
    again.end();
    expect(history.nextUndo).toBeNull();
  });
});
