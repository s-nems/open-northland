import { TINT_COLOUR_MAX } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { createHistory } from '../../src/history/index.js';
import { brushFootprint } from '../../src/terrain/brush.js';
import { beginBrushStroke } from '../../src/terrain/brush-stroke.js';
import { groundRules } from '../../src/terrain/ground-rules.js';
import { bakedGround, GROUND_TRANSITIONS, GROUND_VIEW, openGround } from '../support/ground.js';

const RULES = groundRules(GROUND_VIEW, GROUND_TRANSITIONS);
const OPTIONS = { protectHandPicked: true };
const NAME = { key: 'tint', params: {} };
const WIDTH = 9;
/** The colour a stroke paints, and the one every cell holds before it. */
const DUSK = 0x675e57;
const SUN = 0x968a79;

/** A 9 x 9 meadow with water east of column 4, every cell tinted with {@link SUN}. */
function coast() {
  const water = RULES.rankOf('water shallow');
  const cells = Array.from({ length: WIDTH * WIDTH }, (_, cell) => (cell % WIDTH > 4 ? water : 0));
  const opened = openGround(bakedGround(RULES, WIDTH, WIDTH, cells));
  const setup = opened.model.editTerrain(null);
  for (let cell = 0; cell < WIDTH * WIDTH; cell++) setup.set('tints', cell, SUN);
  setup.finish({ name: NAME, stage: 'terrain' });
  return opened;
}

/** One stamp of a size-5 brush at (4, 4) with `colour`. */
function tint(landOnly: boolean, colour = DUSK) {
  const { model, terrain } = coast();
  const history = createHistory();
  const footprint = brushFootprint({ size: 5, shape: 'square' }, WIDTH, WIDTH);
  const stamp = footprint.stamp(4, 4);
  const covered = Array.from(stamp.cells);
  const painting = beginBrushStroke(
    model,
    history,
    null,
    RULES,
    { kind: 'tint', colour, landOnly },
    OPTIONS,
    NAME,
  );
  painting.stamp(stamp);
  painting.end();
  return { terrain, history, covered };
}

describe('tint stroke', () => {
  it('writes the colour on every covered cell, water too, as one undo step', () => {
    const { terrain, history, covered } = tint(false);
    expect(covered.map((cell) => terrain.lanes.tints[cell])).toEqual(covered.map(() => DUSK));
    history.undo();
    expect(covered.map((cell) => terrain.lanes.tints[cell])).toEqual(covered.map(() => SUN));
    expect(history.nextUndo).toBeNull();
  });

  it('leaves a water cell its tint under „Tylko ląd”', () => {
    const { terrain, covered } = tint(true);
    // A vertex west of column 5 touches a meadow triangle; one from column 5 on only water ones.
    const land = covered.filter((cell) => cell % WIDTH < 5);
    const sea = covered.filter((cell) => cell % WIDTH >= 5);
    expect(land.map((cell) => terrain.lanes.tints[cell])).toEqual(land.map(() => DUSK));
    expect(sea.map((cell) => terrain.lanes.tints[cell])).toEqual(sea.map(() => SUN));
  });

  it('leaves no step where every cell holds the colour already', () => {
    expect(tint(false, SUN).history.nextUndo).toBeNull();
  });

  it('refuses a value that is no colour', () => {
    const { model } = coast();
    const history = createHistory();
    const tool = { kind: 'tint', colour: TINT_COLOUR_MAX + 1, landOnly: false } as const;
    expect(() => beginBrushStroke(model, history, null, RULES, tool, OPTIONS, NAME)).toThrow(RangeError);
    expect(history.nextUndo).toBeNull();
  });
});
