// @vitest-environment jsdom

import { createEntryExit } from '@open-northland/client-shell/runtime/entry-exit';
import { MapChangedSinceSave } from '@open-northland/client-shell/runtime/save-load/map-rules';
import { messages } from '@open-northland/i18n';
import {
  type ExportSaveOptions,
  exportSaveGame,
  type SaveGame,
  Simulation,
  type SubMissionTransition,
} from '@open-northland/sim';
import * as codec from '@open-northland/world/session/save-files/codec';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { testContent } from '../../../../sim/test/fixtures/content.js';
import * as pending from '../../../src/view/runtime/save-load/pending-store.js';
import {
  createSubMissions,
  keepingWayBack,
  replayPlan,
  savedEntry,
  startReplay,
} from '../../../src/view/runtime/sub-missions.js';
import { createWorldExit, type WorldExit } from '../../../src/view/runtime/world/exit.js';

/** Milliseconds between checks of an outcome that lands within a few microtasks. */
const POLL = { interval: 1 };

const worldExit = (record: () => Promise<void> = () => Promise.resolve()): WorldExit =>
  createWorldExit({ hold: () => undefined, release: () => undefined, record });

const sim = new Simulation({ seed: 3, content: testContent() });
const save = (options: ExportSaveOptions): SaveGame => exportSaveGame(sim, options);

// The staged save is compressed by a stream and goes to IndexedDB, which jsdom has neither of. Spies, not
// `vi.mock`: a file that ran earlier in the worker may have loaded these modules already.
beforeEach(() => {
  vi.spyOn(codec, 'compressSaveText').mockResolvedValue(new Uint8Array());
  vi.spyOn(pending, 'storePendingLoad').mockResolvedValue(undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('replayPlan', () => {
  it('replays this map under a new seed with the settings changed in play', async () => {
    const params = new URLSearchParams('map=saga&player=1&seed=42&lang=pl');
    const plan = replayPlan(params, undefined, undefined);
    params.set('lang', 'eng');
    expect(plan?.scope).toBe('thisMap');
    expect((await plan?.prepare())?.search).toBe('?map=saga&player=1&lang=eng');
  });

  it('offers no replay of a sub-mission it cannot restart', () => {
    const main = save({ mapId: 'saga', entry: '?map=saga' });
    expect(replayPlan(new URLSearchParams('map=isle'), main, undefined)).toBeNull();
  });
});

describe('a match started from the editor', () => {
  const back = 'editorReturn=saga%3Arules';

  it('keeps its way back on another map of the match and on a replay', async () => {
    const params = new URLSearchParams(`map=isle&seed=42&${back}`);
    expect(keepingWayBack(new URLSearchParams('map=cave&subMap=s1'), params).toString()).toBe(
      `map=cave&subMap=s1&${back}`,
    );
    expect((await replayPlan(params, undefined, undefined)?.prepare())?.search).toBe(`?map=isle&${back}`);
    const main = save({ mapId: 'saga', entry: savedEntry(new URLSearchParams(`map=saga&seed=42&${back}`)) });
    const restarted = save({ mapId: 'isle', entry: '?map=isle', parent: main });
    const plan = replayPlan(params, main, async () => restarted);
    expect(plan?.scope).toBe('subMission');
    expect((await plan?.prepare())?.search).toBe(`?map=isle&${back}`);
    expect(pending.storePendingLoad).toHaveBeenCalledOnce();
  });

  it('saves its entry without the way back, so a later session loading the save is an ordinary one', () => {
    expect(savedEntry(new URLSearchParams(`map=saga&player=1&${back}`))).toBe('?map=saga&player=1');
    expect(keepingWayBack(new URLSearchParams('map=cave'), new URLSearchParams('map=saga')).toString()).toBe(
      'map=cave',
    );
  });
});

describe('startReplay', () => {
  it('leaves once, and frees the ways out again when its start fails', async () => {
    const exit = worldExit();
    const left: string[] = [];
    const enter = (search: string): void => void left.push(search);
    vi.spyOn(pending, 'clearPendingLoad').mockResolvedValue(undefined);
    startReplay(
      { scope: 'thisMap', prepare: () => Promise.reject(new Error('map gone')) } as const,
      exit,
      enter,
    );
    const plan = { scope: 'thisMap', prepare: async () => ({ search: '?map=saga' }) } as const;
    startReplay(plan, exit, enter);
    await vi.waitFor(() => {
      startReplay(plan, exit, enter);
      expect(left).toEqual(['?map=saga']);
    }, POLL);
    expect(pending.clearPendingLoad).toHaveBeenCalledOnce();
  });

  it('stages a sub-mission again, its parent with it, when its entry fails once the world is gone', async () => {
    const trace: string[] = [];
    vi.mocked(pending.storePendingLoad).mockImplementation(async () => void trace.push('stage'));
    const main = save({ mapId: 'saga', entry: '?map=saga' });
    const restarted = save({ mapId: 'isle', entry: '?map=isle', parent: main });
    const plan = replayPlan(new URLSearchParams('map=isle'), main, async () => restarted);
    if (plan === null) throw new Error('no replay');
    const enter = createEntryExit({
      teardown: () => trace.push('teardown'),
      swap: async (_search, teardown) => {
        teardown();
        throw new Error('the art did not load');
      },
      navigate: (search) => trace.push(`navigate ${search}`),
    });
    startReplay(plan, worldExit(), enter);
    await vi.waitFor(() => expect(trace.at(-1)).toBe('navigate ?map=isle'), POLL);
    expect(trace).toEqual(['stage', 'teardown', 'stage', 'navigate ?map=isle']);
  });
});

describe('createSubMissions', () => {
  // An end hands over to the parent save; a world with none finishes its mission instead (below).
  const parent = save({ mapId: 'saga', entry: '?map=saga' });

  it.each<SubMissionTransition>([
    { kind: 'start', mission: 1, campaignId: 4, mapId: 2 },
    { kind: 'end', mission: 1 },
  ])('records the session before its world gives way ($kind)', async (transition) => {
    const trace: string[] = [];
    vi.mocked(pending.storePendingLoad).mockImplementationOnce(async () => void trace.push('stage'));
    const subMissions = createSubMissions({
      host: { exportSave: async (options) => save(options ?? {}) },
      hudScale: () => 1,
      exit: worldExit(async () => void trace.push('record')),
      worldToken: 'saga',
      subMapId: null,
      mapRulesFingerprint: null,
      ...(transition.kind === 'end' ? { parent } : {}),
      params: new URLSearchParams('map=saga'),
      prepare: async (_transition, current) => current,
      pause: () => undefined,
      resume: () => undefined,
      teardown: () => trace.push('teardown'),
      swap: async (_search, teardown) => teardown(),
      finish: () => trace.push('finish'),
    });

    subMissions.onEvents([{ kind: 'missionSubMission', transition }]);

    await vi.waitFor(() => expect(trace).toEqual(['record', 'stage', 'teardown']), POLL);
  });

  const end = { kind: 'missionSubMission', transition: { kind: 'end', mission: 2 } } as const;
  const subMapDeps = () => ({
    host: { exportSave: vi.fn((options: ExportSaveOptions) => Promise.resolve(save(options))) },
    hudScale: () => 1,
    exit: worldExit(),
    worldToken: 'saga-campaign_04_05',
    subMapId: 's1',
    mapRulesFingerprint: null,
    params: new URLSearchParams('map=saga-campaign_04_05&subMap=s1'),
    prepare: vi.fn(),
    pause: vi.fn(),
    resume: vi.fn(),
    teardown: vi.fn(),
    swap: vi.fn(),
    finish: vi.fn(),
  });

  it('ends the mission when a sub-map with no parent save ends, with nothing to hand over to', () => {
    const deps = subMapDeps();
    const subMissions = createSubMissions(deps);
    expect(subMissions.onEvents([end])).toBe(true);
    expect(subMissions.onEvents([end])).toBe(true);
    expect(deps.finish).toHaveBeenCalledOnce();
    expect([deps.prepare, deps.pause, deps.host.exportSave].map((spy) => spy.mock.calls.length)).toEqual([
      0, 0, 0,
    ]);
  });

  it('says a return to a map changed since the parent save was taken, offering to stay alone', async () => {
    const deps = {
      ...subMapDeps(),
      parent: save({ mapId: 'saga-campaign_04_05' }),
      prepare: vi.fn(() => Promise.reject(new MapChangedSinceSave('saga-campaign_04_05'))),
    };
    createSubMissions(deps).onEvents([end]);
    const stay = messages().subMission.stay;
    await vi.waitFor(
      () => expect(document.body.textContent).toContain(messages().hud.loadErrors.mapChanged),
      POLL,
    );
    const buttons = [...document.querySelectorAll<HTMLButtonElement>('.on-system-confirm__actions button')];
    expect(buttons.map((button) => button.textContent)).toEqual([stay]);
    buttons[0]?.click();
    expect(deps.resume).toHaveBeenCalledOnce();
  });

  const start = {
    kind: 'missionSubMission',
    transition: { kind: 'start', mission: 1, campaignId: 4, mapId: 2 },
  } as const;
  const buttons = (): HTMLButtonElement[] => [
    ...document.querySelectorAll<HTMLButtonElement>('.on-system-confirm__actions button'),
  ];

  it('hands over again after its world is gone, which can prepare nothing more', async () => {
    let standing = true;
    const entered: string[] = [];
    const deps = {
      ...subMapDeps(),
      // A torn-down session never answers a capture.
      captureSave: (options: ExportSaveOptions): Promise<SaveGame> =>
        standing ? Promise.resolve(save(options)) : new Promise(() => undefined),
      prepare: async () => save({ mapId: 'isle', entry: '?map=isle' }),
      teardown: () => {
        standing = false;
      },
      swap: async (search: string, teardown: () => void) => {
        teardown();
        entered.push(search);
        if (entered.length === 1) throw new Error('the art did not load');
      },
    };
    vi.spyOn(pending, 'clearPendingLoad').mockResolvedValue(undefined);
    createSubMissions(deps).onEvents([start]);
    await vi.waitFor(() => expect(buttons()).toHaveLength(1), POLL);
    buttons()[0]?.click();
    await vi.waitFor(() => expect(entered).toEqual(['?map=isle', '?map=isle']), POLL);
    expect(pending.storePendingLoad).toHaveBeenCalledTimes(2);
  });

  it('offers staying on when the session does not answer the capture', async () => {
    const deps = { ...subMapDeps(), captureSave: () => new Promise<SaveGame>(() => undefined) };
    vi.useFakeTimers();
    try {
      createSubMissions(deps).onEvents([start]);
      await vi.runAllTimersAsync();
    } finally {
      vi.useRealTimers();
    }
    const [stay] = buttons();
    expect(stay?.textContent).toBe(messages().subMission.stay);
    stay?.click();
    expect(deps.resume).toHaveBeenCalledOnce();
  });

  it('yields to a way out already under way, and hands over once that one falls through', async () => {
    const exit = worldExit();
    let fallThrough: () => void = () => undefined;
    const other = exit.leave(
      () => undefined,
      () =>
        new Promise((_resolve, reject) => {
          fallThrough = () => reject(new Error('the save did not load'));
        }),
    );
    const deps = {
      ...subMapDeps(),
      exit,
      prepare: vi.fn(async () => save({ mapId: 'isle', entry: '?map=isle' })),
    };
    const subMissions = createSubMissions(deps);
    subMissions.onEvents([start]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect([deps.prepare.mock.calls.length, document.body.childElementCount]).toEqual([0, 0]);
    expect(subMissions.isPending()).toBe(true);

    fallThrough();
    await expect(other).rejects.toThrow('the save did not load');
    await vi.waitFor(() => expect(deps.swap).toHaveBeenCalledOnce(), POLL);
  });
});
