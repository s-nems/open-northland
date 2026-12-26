import { expect, it } from 'vitest';
import { createEntryExit } from '../../src/runtime/entry-exit.js';

const MENU = '?lang=pl';

it('still reaches the entry by navigating when the handover fails', async () => {
  const navigations: string[] = [];
  const leave = createEntryExit({
    teardown: () => undefined,
    swap: () => Promise.reject(new Error('menu module failed to load')),
    navigate: (search) => navigations.push(search),
  });

  leave(MENU);
  await new Promise((resolve) => setTimeout(resolve, 0));

  expect(navigations).toEqual([MENU]);
});
