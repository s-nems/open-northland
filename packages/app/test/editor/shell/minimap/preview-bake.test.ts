import { mapPreviewSize } from '@open-northland/render';
import type {
  MinimapBakeScene,
  MinimapGroundPicture,
  MinimapPatchBaker,
} from '@open-northland/world-view/minimap/bake';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPreviewBake } from '../../../../src/editor/shell/minimap/preview-bake.js';

const RGBA = 4;
const MAP_SIDE = 4;
const { width: PX_W, height: PX_H } = mapPreviewSize(MAP_SIDE, MAP_SIDE);
const SCENE = { width: MAP_SIDE, height: MAP_SIDE, colours: new Uint32Array(MAP_SIDE * MAP_SIDE) };

/** A baker the preview made, which answers each bake with the next of `answers`, a picture or an
 *  error, and holds a bake while none is left; its disposal fails the bakes it holds. */
interface MadeBaker {
  readonly thread: 'worker' | 'page';
  readonly answers: (MinimapGroundPicture | Error)[];
  readonly held: ((error: Error) => void)[];
  disposed: boolean;
}
const bakers: MadeBaker[] = [];
/** The answers the next baker made gives. */
let scripted: (MinimapGroundPicture | Error)[] = [];

function scriptedBaker(thread: MadeBaker['thread']): MinimapPatchBaker {
  const made: MadeBaker = { thread, answers: scripted, held: [], disposed: false };
  scripted = [];
  bakers.push(made);
  return {
    bake: () =>
      new Promise((resolve, reject) => {
        const answer = made.answers.shift();
        if (answer === undefined) made.held.push(reject);
        else if (answer instanceof Error) reject(answer);
        else resolve(answer);
      }),
    patch: () => undefined,
    dispose() {
      made.disposed = true;
      for (const reject of made.held) reject(new Error('disposed'));
    },
  };
}

vi.mock('@open-northland/world-view/minimap/bake', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@open-northland/world-view/minimap/bake')>()),
  createWorkerMinimapBaker: () => scriptedBaker('worker'),
  createInlineMinimapBaker: () => scriptedBaker('page'),
}));

/** A whole picture of one shade. */
const whole = (shade: number): MinimapGroundPicture => ({
  rgba: new Uint8Array(PX_W * PX_H * RGBA).fill(shade),
});
const scene = (): MinimapBakeScene => SCENE;

beforeEach(() => {
  bakers.length = 0;
  scripted = [];
});

describe("an editor map's preview bake", () => {
  it('writes the rows a later bake answers over the whole picture, and hands out a copy', async () => {
    const changed = 9;
    scripted = [whole(1), { rgba: new Uint8Array(PX_W * RGBA).fill(changed), rows: [1, 2] }];
    const bake = createPreviewBake(MAP_SIDE, MAP_SIDE, scene);
    const first = await bake.picture();
    expect(first).toMatchObject({ width: PX_W, height: PX_H });
    first?.rgba.fill(0);
    const second = await bake.picture();
    const row = (at: number) => [...(second?.rgba.subarray(at * PX_W * RGBA, (at + 1) * PX_W * RGBA) ?? [])];
    expect(new Set(row(0))).toEqual(new Set([1]));
    expect(new Set(row(1))).toEqual(new Set([changed]));
    expect(bakers.map((made) => made.thread)).toEqual(['worker']);
  });

  it("bakes on the page's thread once the worker failed", async () => {
    scripted = [new Error('worker died')];
    const bake = createPreviewBake(MAP_SIDE, MAP_SIDE, scene);
    const pending = bake.picture();
    scripted = [whole(3)];
    expect((await pending)?.rgba[0]).toBe(3);
    expect(bakers.map((made) => [made.thread, made.disposed])).toEqual([
      ['worker', true],
      ['page', false],
    ]);
  });

  it('answers no picture once disposed, a bake it held too, and makes no baker again', async () => {
    const bake = createPreviewBake(MAP_SIDE, MAP_SIDE, scene);
    bake.warm();
    const held = bake.picture();
    bake.dispose();
    expect(await held).toBeNull();
    expect(await bake.picture()).toBeNull();
    bake.warm();
    expect(bakers.map((made) => [made.thread, made.disposed])).toEqual([['worker', true]]);
  });
});
