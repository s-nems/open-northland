import { afterEach, expect, it, vi } from 'vitest';
import { createSaveHandoff } from '../../../../src/entries/main-menu/saves/handoff.js';
import * as pendingStore from '../../../../src/view/runtime/save-load/pending-store.js';

afterEach(() => vi.restoreAllMocks());

const stage = (): Promise<void> => Promise.resolve();

it('takes a save again once the entry the last one went to did not load', async () => {
  const cleared = vi.spyOn(pendingStore, 'clearPendingLoad').mockResolvedValue(undefined);
  const launched: string[] = [];
  let failed = (): void => undefined;
  const handOff = createSaveHandoff((search, onFailed) => {
    launched.push(search);
    failed = onFailed ?? failed;
  }, new AbortController().signal);

  await handOff(stage, '?map=fjord');
  await handOff(stage, '?map=forest');
  expect(launched).toEqual(['?map=fjord']);

  expect(cleared).not.toHaveBeenCalled();

  failed();
  expect(cleared).toHaveBeenCalledOnce();
  await handOff(stage, '?map=forest');
  expect(launched).toEqual(['?map=fjord', '?map=forest']);
});

it('launches nothing once the player left the screen, and drops what it staged', async () => {
  const cleared = vi.spyOn(pendingStore, 'clearPendingLoad').mockResolvedValue(undefined);
  const launched: string[] = [];
  const screen = new AbortController();
  const handOff = createSaveHandoff((search) => launched.push(search), screen.signal);

  await handOff(() => {
    screen.abort();
    return Promise.resolve();
  }, '?map=fjord');

  expect(launched).toEqual([]);
  expect(cleared).toHaveBeenCalled();
});
