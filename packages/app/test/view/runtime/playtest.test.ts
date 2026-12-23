import type { Command } from '@open-northland/sim';
import { describe, expect, it, vi } from 'vitest';
import { createPlaytest } from '../../../src/view/runtime/playtest.js';

function fixture(options: { debug?: string; sharedClock?: boolean; readOnly?: boolean } = {}) {
  let readOnly = options.readOnly ?? false;
  const submitted: Command[] = [];
  const saveLoad = {
    saveGame: vi.fn(async (_name: string) => ({ kind: 'failed' as const })),
    loadSave: vi.fn(async (_name: string) => ({ kind: 'rejected' as const, reason: 'missing' as const })),
  };
  const playtest = createPlaytest({
    params: new URLSearchParams({ debug: options.debug ?? 'playtest' }),
    sharedClock: options.sharedClock ?? false,
    readOnly: () => readOnly,
    tick: () => 23,
    submit: (command) => submitted.push(command),
    saveLoad,
  });
  return {
    playtest,
    submitted,
    saveLoad,
    setReadOnly: () => {
      readOnly = true;
    },
  };
}

describe('local mission playtest handle', () => {
  it('requires the explicit flag and an editable local session', () => {
    expect(fixture({ debug: 'missions' }).playtest).toBeNull();
    expect(fixture({ sharedClock: true }).playtest).toBeNull();
    expect(fixture({ readOnly: true }).playtest).toBeNull();
    const f = fixture({ debug: 'missions,playtest' });
    f.setReadOnly();
    expect(() => f.playtest?.handle.prepare({ kind: 'debugKill', target: 3 })).toThrow('editable');
    expect(() => f.playtest?.handle.checkpoint('before')).toThrow('editable');
    expect(() => f.playtest?.handle.restore('before')).toThrow('editable');
    expect(f.submitted).toEqual([]);
  });
});
