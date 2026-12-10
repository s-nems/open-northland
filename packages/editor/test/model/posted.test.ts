import { expect, it } from 'vitest';
import {
  changed,
  changesOf,
  type MapContent,
  movedTerrain,
  postedMap,
  resizeFrame,
  trackLaneBoxes,
} from '../../src/model/index.js';
import { openGround, uniformGround } from '../support/ground.js';

const WIDTH = 12;
const HEIGHT = 9;
const STEP = { name: { key: 'test', params: {} }, stage: 'terrain' } as const;

function opened() {
  const { model } = openGround(uniformGround(WIDTH, HEIGHT, 'meadow green', 'meadow 01'));
  // As a worker holds it: a copy that shares nothing with the model.
  let copy: MapContent = structuredClone(postedMap(model));
  const boxes = trackLaneBoxes(model);
  let postedAt = model.generation;
  /** Posts what changed since the post before to the copy, and the changes posted. */
  const post = () => {
    const changes = structuredClone(changesOf(model, model.edited(postedAt), undefined, boxes.take()));
    for (const change of changes) copy = changed(copy, change);
    postedAt = model.generation;
    return { changes, copy };
  };
  return { model, post };
}

it("brings a worker's copy up to the model with the rows of each lane's changed box, an undo too", () => {
  const { model, post } = opened();
  const edit = model.editTerrain(null);
  edit.set('elevation', 4 * WIDTH + 3, 90);
  edit.set('elevation', 6 * WIDTH + 8, 17);
  edit.set('groundB', 2 * WIDTH + 2, edit.nameIndex('patterns', 'mountain 01'));
  edit.set('objectType', 7 * WIDTH * 2 + 21, edit.nameIndex('objects', 'tree'));
  const change = edit.finish(STEP);
  const { changes, copy } = post();
  const [terrain] = changes;
  if (terrain?.document !== 'terrain') throw new Error('a terrain edit posts the terrain');
  expect(terrain.lanes).toEqual({});
  // The two heights' box, not the lane: columns 3 to 8 of rows 4 to 6.
  expect(terrain.patches.find((patch) => patch.lane === 'elevation')).toMatchObject({
    stride: WIDTH,
    minX: 3,
    maxX: 8,
    minY: 4,
    maxY: 6,
    values: { length: 18 },
  });
  expect(copy.main.terrain).toEqual(model.main.terrain);
  change?.revert();
  expect(post().copy.main.terrain).toEqual(model.main.terrain);
});

it('posts the lanes of a terrain a resize put in place whole, with what changed on it after', () => {
  const { model, post } = opened();
  const { terrain } = model.main;
  const grown = movedTerrain(terrain, resizeFrame(terrain, { width: 61, height: 60, anchor: 'c' }));
  model.replaceTerrain(null, grown, STEP, { columns: 0, rows: 0 });
  const edit = model.editTerrain(null);
  edit.set('elevation', 61 * 59 + 60, 7);
  edit.finish(STEP);
  const { changes, copy } = post();
  const [posted] = changes;
  if (posted?.document !== 'terrain') throw new Error('a resize posts the terrain');
  expect(posted.patches).toEqual([]);
  expect(copy.main.terrain).toEqual(model.main.terrain);
});
