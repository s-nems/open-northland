import { messages } from '@open-northland/i18n';
import { afterEach, expect, it, vi } from 'vitest';
import { watchReplay } from '../../../../src/view/net/ranked/watch-replay.js';
import * as pendingStore from '../../../../src/view/runtime/save-load/pending-store.js';
import { createWorldExit } from '../../../../src/view/runtime/world/exit.js';

afterEach(() => vi.restoreAllMocks());

function watched(file: { readonly bytes: never; readonly mapId: string } | null) {
  const nothing = (): void => undefined;
  const exit = createWorldExit({ hold: nothing, release: nothing, record: async () => undefined });
  const play = vi.fn();
  const recording = { save: async () => ({ kind: 'saved' }) as const, last: () => file };
  return { play, watch: () => watchReplay(recording, exit, play) };
}

it('leaves for the staged recording, and says why where there is none or it cannot be staged', async () => {
  const bytes = new Uint8Array([1]) as never;
  const staged = vi.spyOn(pendingStore, 'storePendingReplay').mockRejectedValueOnce(new Error('full'));
  const none = watched(null);
  expect(await none.watch()).toBe(messages().rankedGame.result.noReplay);
  const kept = watched({ bytes, mapId: 'wyspa' });
  expect(await kept.watch()).toBe(messages().hud.loadErrors.storage);
  expect([none.play, kept.play].map((play) => play.mock.calls.length)).toEqual([0, 0]);
  staged.mockResolvedValueOnce();
  expect(await kept.watch()).toBeNull();
  expect([staged.mock.lastCall, kept.play.mock.calls]).toEqual([[bytes], [['wyspa']]]);
});
