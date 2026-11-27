import { movedTerrain, NO_OBJECT, resizeFrame } from '@open-northland/editor/model';
import { expect, it } from 'vitest';
import { openGround, uniformGround } from '../../../../../../editor/test/support/ground.js';
import {
  createTerrainOutbox,
  patchedTerrain,
  transferablesOf,
} from '../../../../../src/entries/editor/view/world/terrain-post.js';

const WIDTH = 12;
const HEIGHT = 9;
const STEP = { name: { key: 'test', params: {} }, stage: 'terrain' } as const;

function opened() {
  const { model, terrain } = openGround(uniformGround(WIDTH, HEIGHT, 'meadow green', 'meadow 01'));
  return { model, terrain, outbox: createTerrainOutbox(model) };
}

it('posts the whole terrain first, then nothing until the terrain changes', () => {
  const { terrain, outbox } = opened();
  expect(outbox.take()).toEqual({ kind: 'whole', terrain });
  expect(outbox.take()).toBeNull();
});

it("brings a copy of the terrain up to the model with the rows of each lane's changed box", () => {
  const { model, terrain, outbox } = opened();
  const first = outbox.take();
  if (first?.kind !== 'whole') throw new Error('the first post is the whole terrain');
  // As the worker holds it: a copy that shares nothing with the model.
  let copy = structuredClone(first.terrain);

  const edit = model.editTerrain(null);
  edit.set('elevation', 4 * WIDTH + 3, 90);
  edit.set('elevation', 6 * WIDTH + 8, 17);
  edit.set('groundB', 2 * WIDTH + 2, edit.nameIndex('patterns', 'mountain 01'));
  edit.set('objectType', 7 * WIDTH * 2 + 21, edit.nameIndex('objects', 'tree'));
  edit.set('objectLevel', 7 * WIDTH * 2 + 21, 4);
  edit.set('roads', 3 * WIDTH * 2 + 1, 1);
  edit.addFish({ hx: 9, hy: 2, count: 12 });
  const change = edit.finish(STEP);
  const post = outbox.take();
  if (post?.kind !== 'patch') throw new Error('a later post is a patch');
  // The two heights' box, not the lane: columns 3 to 8 of rows 4 to 6.
  expect(post.lanes.find((patch) => patch.lane === 'elevation')).toMatchObject({
    stride: WIDTH,
    minX: 3,
    maxX: 8,
    minY: 4,
    maxY: 6,
    values: { length: 18 },
  });
  expect(transferablesOf(post)).toHaveLength(post.lanes.length);
  copy = patchedTerrain(copy, structuredClone(post));
  expect(copy).toEqual(terrain);
  expect(copy.fish).toEqual([{ hx: 9, hy: 2, count: 12 }]);

  // An undo takes the names back and tells the same boxes again.
  change?.revert();
  const undone = outbox.take();
  if (undone?.kind !== 'patch') throw new Error('an undo posts a patch');
  copy = patchedTerrain(copy, structuredClone(undone));
  expect(copy).toEqual(terrain);
  expect(copy.names.objects).toEqual([]);
  expect(copy.lanes.objectType[7 * WIDTH * 2 + 21]).toBe(NO_OBJECT);
  expect(copy.fish).toEqual([]);
  expect(outbox.take()).toBeNull();
});

it('holds what changed before the whole terrain was taken in that first post', () => {
  const { model, terrain, outbox } = opened();
  const edit = model.editTerrain(null);
  edit.set('elevation', 5, 40);
  edit.finish(STEP);
  expect(outbox.take()).toEqual({ kind: 'whole', terrain });
  expect(outbox.take()).toBeNull();
});

it('posts a terrain a resize put in place whole, with what changed on it after', () => {
  const { model, outbox } = opened();
  outbox.take();
  const { terrain } = model.main;
  const grown = movedTerrain(terrain, resizeFrame(terrain, { width: 61, height: 60, anchor: 'c' })).terrain;
  model.replaceTerrain(null, grown, STEP, { columns: 0, rows: 0 });
  const edit = model.editTerrain(null);
  edit.set('elevation', 61 * 59 + 60, 7);
  edit.finish(STEP);
  const post = outbox.take();
  expect(post?.kind).toBe('whole');
  if (post?.kind !== 'whole') return;
  expect([post.terrain.width, post.terrain.lanes.elevation[61 * 59 + 60]]).toEqual([61, 7]);
  expect(outbox.take()).toBeNull();
});
