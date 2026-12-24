import type { ContentIr } from '@open-northland/content/ir/rows';
import type { GrowingSpriteSheet } from '@open-northland/content/sprite-sheet/index';
import type { FogGhost, PlayedJobOf, RememberedMarkers, SpriteSheet } from '@open-northland/render';
import type { SimEvent } from '@open-northland/sim';
import { expect, it, vi } from 'vitest';
import { type Ent, snapshotOf } from '../../../../world/test/support/snapshot.js';
import type { PresentationPack } from '../../../src/presentation-pack.js';
import { bindLookGrowth, loadWorldSpriteSheet, rememberedLooks } from '../../../src/runtime/world/sheet.js';

const mocks = vi.hoisted(() => ({ resolveGrowingSpriteSheet: vi.fn() }));
vi.mock('@open-northland/content/sprite-sheet/index', () => ({
  resolveGrowingSpriteSheet: mocks.resolveGrowingSpriteSheet,
}));

const PLACED_LOOK = 7;
const UPGRADED_LOOK = 9;
const house = (id: number, look: number): Ent => ({
  id,
  components: { Building: { buildingType: 1, look } },
});
const snapshot = snapshotOf([house(5, PLACED_LOOK), house(6, UPGRADED_LOOK), house(8, PLACED_LOOK)]);
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

it('loads the look of each house placed or upgraded, and redraws only when the sheet took one it lacked', async () => {
  const asked: number[][] = [];
  let fresh = true;
  const growLooks: GrowingSpriteSheet['growLooks'] = async (looks) => {
    asked.push([...looks]);
    const bound = fresh;
    fresh = false;
    return bound;
  };
  const sheet = { grow: async () => {}, growLooks } as unknown as GrowingSpriteSheet;
  let grew = 0;
  const onEvents = bindLookGrowth(
    sheet,
    () => snapshot,
    () => grew++,
  );
  const events = [
    { kind: 'buildingPlaced', entity: 5 },
    { kind: 'buildingUpgraded', entity: 6 },
    { kind: 'buildingDestroyed', entity: 8 },
  ] as unknown as SimEvent[];
  onEvents(events);
  onEvents([]);
  onEvents(events);
  await settle();
  expect(asked).toEqual([
    [PLACED_LOOK, UPGRADED_LOOK],
    [PLACED_LOOK, UPGRADED_LOOK],
  ]);
  expect(grew).toBe(1);
});

it("folds the people of a presentation pack's sheet through the content when the sheet folds none", async () => {
  const VIKING = 1;
  const CIVILIAN = 6;
  const WOMAN = 5;
  const ir = {
    jobs: [
      { typeId: WOMAN, plays: { profession: CIVILIAN, female: true } },
      { typeId: CIVILIAN, plays: { profession: CIVILIAN } },
    ],
  } as ContentIr;
  const art = {} as SpriteSheet;
  const packOf = (sheet: SpriteSheet) => ({ spriteSheet: async () => sheet }) as unknown as PresentationPack;
  const woman = { tribe: VIKING, jobType: CIVILIAN, female: true };
  const { sheet } = await loadWorldSpriteSheet(packOf(art), ir, [], new URLSearchParams());
  expect(sheet.playedJobOf(woman)).toBe(WOMAN);
  // A pack that folds them itself keeps its own fold.
  const own: PlayedJobOf = () => CIVILIAN;
  const kept = await loadWorldSpriteSheet(
    packOf({ ...art, playedJobOf: own }),
    ir,
    [],
    new URLSearchParams(),
  );
  expect(kept.sheet.playedJobOf).toBe(own);
});

it("reads a map's resolved IR, including its custom peoples, when the original art sheet loads", async () => {
  const ir = {
    tribes: [{ typeId: 1001, id: 'volk-1', name: 'Volk Eins', kind: 'civilization' }],
  } as ContentIr;
  const sheet = { grow: async () => {}, growLooks: async () => false } as unknown as GrowingSpriteSheet;
  mocks.resolveGrowingSpriteSheet.mockResolvedValueOnce(sheet);
  const loaded = await loadWorldSpriteSheet(null, ir, [], new URLSearchParams(), [1, 1001]);
  expect(mocks.resolveGrowingSpriteSheet).toHaveBeenCalledWith([], [1, 1001], undefined, undefined, ir);
  expect(loaded).toBe(sheet);
});

it('reads the looks the houses of a remembered fog stand as, so a razed wonder of a look nothing stands as loads', () => {
  const WONDER_LOOK = 11;
  const ghosts = [
    { ref: 1, kind: 'building', tileX: 0, tileY: 0, look: WONDER_LOOK },
    { ref: 2, kind: 'building', tileX: 4, tileY: 0, look: PLACED_LOOK },
    { ref: 3, kind: 'vehicle', tileX: 8, tileY: 0 },
  ] as unknown as FogGhost[];
  const memory: RememberedMarkers = { markers: (out) => [...out, ...ghosts] };
  expect(rememberedLooks(memory)).toEqual(new Set([WONDER_LOOK, PLACED_LOOK]));
});
