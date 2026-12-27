import { describe, expect, it } from 'vitest';
import { createWorldExit } from '../../../../src/view/runtime/world/exit.js';

function traced() {
  const trace: string[] = [];
  const exit = createWorldExit({
    hold: () => trace.push('hold'),
    release: () => trace.push('release'),
    record: async () => {
      await Promise.resolve();
      trace.push('record');
    },
  });
  const step =
    <T>(name: string, answer: T) =>
    async (): Promise<T> => {
      trace.push(name);
      return answer;
    };
  return { exit, trace, step };
}

const failing = (): Promise<never> => Promise.reject(new Error('no way through'));

describe('createWorldExit', () => {
  it('readies what follows, stops the clock and records the session before handing over', async () => {
    const { exit, trace, step } = traced();
    const left = exit.leave(step('ready', '?map=isle'), async (search) => void trace.push(`go ${search}`));
    await left;
    expect(trace).toEqual(['ready', 'hold', 'record', 'go ?map=isle']);
  });

  it('takes one way out at a time, a handover that went through being the last', async () => {
    const { exit, trace, step } = traced();
    const left = exit.leave(step('ready', null), step('go', 'left'));
    expect(exit.leave(step('other', null), step('other', null))).toBeNull();
    expect(await left).toBe('left');
    expect(exit.leave(step('other', null), step('other', null))).toBeNull();
    expect(trace).not.toContain('other');
  });

  it.each([
    ['its start is not ready', failing, () => Promise.resolve()],
    ['its handover fails', () => undefined, failing],
  ])('keeps the world, its clock and its ways out when %s', async (_case, ready, go) => {
    const { exit, trace, step } = traced();
    await expect(exit.leave<unknown, unknown>(ready, go)).rejects.toThrow('no way through');
    expect(trace.at(-1)).toBe('release');
    expect(await exit.leave(step('ready', null), step('go', 'left'))).toBe('left');
  });
});
