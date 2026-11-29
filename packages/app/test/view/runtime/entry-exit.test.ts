import { describe, expect, it, vi } from 'vitest';
import { createEntryExit } from '../../../src/view/runtime/entry-exit.js';

const MENU = '?lang=pl';

describe('createEntryExit', () => {
  it('swaps to the entry inside the document once the world is recorded', async () => {
    const trace: string[] = [];
    const leave = createEntryExit({
      before: async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
        trace.push('record');
      },
      teardown: () => trace.push('teardown'),
      swap: async (search, teardown) => {
        trace.push(`swap ${search}`);
        teardown();
      },
      navigate: (search) => trace.push(`navigate ${search}`),
    });

    leave(MENU);

    await vi.waitFor(() => expect(trace).toEqual(['record', `swap ${MENU}`, 'teardown']));
  });

  it('still reaches the entry by navigating when the handover fails', async () => {
    const navigations: string[] = [];
    const leave = createEntryExit({
      before: () => Promise.resolve(),
      teardown: () => undefined,
      swap: () => Promise.reject(new Error('menu module failed to load')),
      navigate: (search) => navigations.push(search),
    });

    leave(MENU);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(navigations).toEqual([MENU]);
  });
});
