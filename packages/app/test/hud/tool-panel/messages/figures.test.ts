import type { DrawItem, ResolvedLayer, SpriteSheet } from '@open-northland/render';
import type { WorldSnapshot } from '@open-northland/sim';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FigureFrameImage, FigureFrames } from '../../../../src/hud/figures/figure-frames.js';
import { FigureScene } from '../../../../src/hud/figures/figure-scene.js';
import { type NoticeFigureSlot, NoticeFigures } from '../../../../src/hud/tool-panel/messages/figures.js';

describe('notice figure painting', () => {
  const BOX = { width: 46, height: 48, pixelScale: 1 };
  const snapshot = {} as WorldSnapshot;
  const sheet = {} as SpriteSheet;

  function slotFor(entity: number): NoticeFigureSlot {
    const ctx = { clearRect: vi.fn() };
    const canvas = { width: 0, height: 0, getContext: () => ctx } as unknown as HTMLCanvasElement;
    return { entity, canvas, visible: BOX.height };
  }

  /** A painter over a stub scene, every entity a settler with one layer, and stub frames that log each
   *  call and empty their page during the resolves numbered in `emptiedBy`. */
  function painter(emptiedBy: readonly number[] = []) {
    vi.spyOn(FigureScene.prototype, 'items').mockImplementation(
      (_snap, subjects) => new Map(subjects.map((ref) => [ref, { kind: 'settler', ref } as DrawItem])),
    );
    vi.spyOn(FigureScene.prototype, 'layers').mockImplementation((item) => [
      { scale: 1, frame: { ref: item.ref, offsetY: 0 } } as unknown as ResolvedLayer,
    ]);
    const calls: string[] = [];
    let generation = 0;
    let resolves = 0;
    const frames = {
      generation: () => generation,
      resolve: (_layers: readonly ResolvedLayer[], item: DrawItem, out: (FigureFrameImage | null)[]) => {
        if (emptiedBy.includes(resolves++)) generation++;
        calls.push(`resolve ${item.ref}`);
        out.length = 0;
        // An image of the page as it stands: one resolved before the page emptied is stale.
        out.push({ x: generation } as FigureFrameImage);
        return true;
      },
      paint: (_ctx: unknown, _layers: unknown, images: readonly (FigureFrameImage | null)[]) => {
        calls.push(`paint from page ${images[0]?.x}`);
      },
    };
    const figures = new NoticeFigures(sheet, frames as unknown as FigureFrames);
    const render = (slots: readonly NoticeFigureSlot[]) =>
      figures.render(snapshot, slots, BOX, 0, 0, () => {});
    return { render, calls, page: () => generation };
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('resolves every figure before it draws the first', () => {
    const { render, calls } = painter();
    render([slotFor(1), slotFor(2)]);
    expect(calls).toEqual(['resolve 1', 'resolve 2', 'paint from page 0', 'paint from page 0']);
  });
});
