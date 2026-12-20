import { QUICKSAVE_SLOT } from '@open-northland/client-shell/runtime/save-load/quicksave-slot';
import type { SaveSlotInfo } from '@open-northland/client-shell/runtime/save-load/store';
import { messages } from '@open-northland/i18n';
import { describe, expect, it } from 'vitest';
import type { GameSaveOutcome, LoadOutcome } from '../../../../src/view/runtime/save-load/controller.js';
import { createQuickSave, type QuickSaveDeps } from '../../../../src/view/runtime/save-load/quick-save.js';

const QUICK_SLOT: SaveSlotInfo = {
  id: QUICKSAVE_SLOT,
  name: 'Quicksave',
  mapId: 'other-map',
  worldTitle: null,
  tick: 10,
  entry: '?map=other-map',
  savedAt: 1,
  seed: 1,
  thumbnail: null,
};

function fake(
  opts: { saved?: GameSaveOutcome; slots?: SaveSlotInfo[]; answer?: boolean; loaded?: LoadOutcome } = {},
) {
  const calls: string[] = [];
  const reports: string[] = [];
  const asked: string[] = [];
  const session: QuickSaveDeps['session'] = {
    saveGame: (name) => {
      calls.push(`save ${name}`);
      return Promise.resolve(opts.saved ?? { kind: 'saved' });
    },
    listSaves: () => Promise.resolve(opts.slots ?? [QUICK_SLOT]),
    loadSave: (id) => {
      calls.push(`load ${id}`);
      return Promise.resolve(opts.loaded ?? { kind: 'loading' });
    },
    forcePause: () => calls.push('pause'),
    releaseForcedPause: () => calls.push('release'),
  };
  const quick = createQuickSave({
    session,
    confirm: (copy) => {
      asked.push(copy.message);
      return Promise.resolve(opts.answer ?? true);
    },
    report: (text) => reports.push(text),
  });
  return { quick, calls, reports, asked };
}

describe('quicksave', () => {
  it('writes the reserved slot and says how it went', async () => {
    for (const [saved, said] of [
      [{ kind: 'saved' }, messages().saveList.quickSaved],
      [{ kind: 'refused' }, messages().film.cannotSave],
      [{ kind: 'failed' }, messages().hud.saveFailed],
    ] as const) {
      const f = fake({ saved });
      await f.quick.save();
      expect([f.calls, f.reports]).toEqual([[`save ${QUICKSAVE_SLOT}`], [said]]);
    }
  });

  it('ignores a press while the last save is still at work', async () => {
    const f = fake();
    await Promise.all([f.quick.save(), f.quick.save()]);
    expect(f.calls).toEqual([`save ${QUICKSAVE_SLOT}`]);
  });
});

describe('quickload', () => {
  it('says there is no quicksave without asking or pausing', async () => {
    const f = fake({ slots: [] });
    await f.quick.load();
    expect([f.calls, f.asked, f.reports]).toEqual([[], [], [messages().saveList.noQuicksave]]);
  });

  it('holds the game while it asks, and a declined question leaves it as it stood', async () => {
    const f = fake({ answer: false });
    await f.quick.load();
    expect(f.asked).toHaveLength(1);
    expect(f.calls).toEqual(['pause', 'release']);
  });

  it('loads the slot through the session, keeping the hold for the load that replaces the game', async () => {
    const f = fake();
    await f.quick.load();
    expect(f.calls).toEqual(['pause', `load ${QUICKSAVE_SLOT}`]);
    expect(f.reports).toEqual([]);
  });

  it("reports a refused load in the panel's words and lets the game go on", async () => {
    const f = fake({ loaded: { kind: 'rejected', reason: 'mapChanged' } });
    await f.quick.load();
    expect(f.calls).toEqual(['pause', `load ${QUICKSAVE_SLOT}`, 'release']);
    expect(f.reports).toEqual([messages().hud.loadErrors.mapChanged]);
  });
});
