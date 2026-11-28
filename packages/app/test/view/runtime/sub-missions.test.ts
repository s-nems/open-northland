// @vitest-environment jsdom

import {
  type ExportSaveOptions,
  exportSaveGame,
  type SaveGame,
  Simulation,
  type SubMissionTransition,
} from '@open-northland/sim';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { testContent } from '../../../../sim/test/fixtures/content.js';
import { messages } from '../../../src/i18n/index.js';
import * as launch from '../../../src/launch.js';
import { createExitLatch } from '../../../src/view/runtime/entry-exit.js';
import * as codec from '../../../src/view/runtime/save-load/codec.js';
import { MapChangedSinceSave } from '../../../src/view/runtime/save-load/evaluate.js';
import * as pending from '../../../src/view/runtime/save-load/pending-store.js';
import { storePendingLoad } from '../../../src/view/runtime/save-load/pending-store.js';
import {
  createSubMissions,
  keepingWayBack,
  replayPlan,
  savedEntry,
  startReplay,
} from '../../../src/view/runtime/sub-missions.js';

// The staged save is compressed by a stream and goes to IndexedDB, which jsdom has neither of.
vi.mock(import('../../../src/view/runtime/save-load/pending-store.js'), async (importOriginal) => ({
  ...(await importOriginal()),
  storePendingLoad: vi.fn(async () => undefined),
}));
vi.mock(import('../../../src/view/runtime/save-load/codec.js'), async (importOriginal) => ({
  ...(await importOriginal()),
  compressSaveText: vi.fn(async () => new Uint8Array()),
}));

const sim = new Simulation({ seed: 3, content: testContent() });
const save = (options: ExportSaveOptions): SaveGame => exportSaveGame(sim, options);

describe('replayPlan', () => {
  it('replays this map under a new seed with the settings changed in play', async () => {
    const params = new URLSearchParams('map=saga&player=1&seed=42&lang=pl');
    const plan = replayPlan(params, undefined, undefined);
    params.set('lang', 'eng');
    expect(plan?.scope).toBe('thisMap');
    expect(await plan?.prepare()).toBe('?map=saga&player=1&lang=eng');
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
    expect(await replayPlan(params, undefined, undefined)?.prepare()).toBe(`?map=isle&${back}`);
    const main = save({ mapId: 'saga', entry: savedEntry(new URLSearchParams(`map=saga&seed=42&${back}`)) });
    const restarted = save({ mapId: 'isle', entry: '?map=isle', parent: main });
    const plan = replayPlan(params, main, async () => restarted);
    expect(plan?.scope).toBe('subMission');
    expect(await plan?.prepare()).toBe(`?map=isle&${back}`);
    expect(storePendingLoad).toHaveBeenCalledOnce();
  });

  it('keeps a way back to a sub-map of the editor through the match’s own sub-map hand-over', () => {
    const toSubMap = 'editorReturn=saga%3Aterrain%3As2';
    const params = new URLSearchParams(`map=saga&${toSubMap}`);
    expect(keepingWayBack(new URLSearchParams('map=saga&subMap=s1'), params).toString()).toBe(
      `map=saga&subMap=s1&${toSubMap}`,
    );
  });

  it('saves its entry without the way back, so a later session loading the save is an ordinary one', () => {
    expect(savedEntry(new URLSearchParams(`map=saga&player=1&${back}`))).toBe('?map=saga&player=1');
    expect(keepingWayBack(new URLSearchParams('map=cave'), new URLSearchParams('map=saga')).toString()).toBe(
      'map=cave',
    );
  });
});

describe('startReplay', () => {
  it('leaves once, and frees the exits again when its start fails', async () => {
    const exit = createExitLatch();
    const left: string[] = [];
    const leave = (search: string): void => void left.push(search);
    vi.spyOn(pending, 'clearPendingLoad').mockResolvedValue(undefined);
    const failing = { scope: 'thisMap', prepare: () => Promise.reject(new Error('map gone')) } as const;
    startReplay(failing, exit, leave);
    expect(exit.claim()).toBe(false);
    await vi.waitFor(() => expect(exit.claim()).toBe(true));
    exit.release();

    const plan = { scope: 'thisMap', prepare: async () => '?map=saga' } as const;
    startReplay(plan, exit, leave);
    startReplay(plan, exit, leave);
    await vi.waitFor(() => expect(left).toEqual(['?map=saga']));
  });
});

describe('createSubMissions', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  // An end hands over to the parent save; a world with none finishes its mission instead (below).
  const parent = save({ mapId: 'saga', entry: '?map=saga' });

  it.each<SubMissionTransition>([
    { kind: 'start', mission: 1, campaignId: 4, mapId: 2 },
    { kind: 'end', mission: 1 },
  ])('records the session before its world gives way ($kind)', async (transition) => {
    const trace: string[] = [];
    // jsdom has neither a compression stream nor IndexedDB, and the next entry needs a renderer.
    vi.spyOn(codec, 'compressSaveText').mockResolvedValue(new Uint8Array());
    vi.mocked(storePendingLoad).mockImplementationOnce(async () => void trace.push('stage'));
    vi.spyOn(launch, 'swapToEntry').mockImplementation(async (_search, teardown) => teardown());
    const subMissions = createSubMissions({
      host: { exportSave: async (options) => save(options ?? {}) },
      hudScale: () => 1,
      recordOnLeave: async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
        trace.push('record');
      },
      worldToken: 'saga',
      subMapId: null,
      mapRulesFingerprint: null,
      ...(transition.kind === 'end' ? { parent } : {}),
      params: new URLSearchParams('map=saga'),
      prepare: async (_transition, current) => current,
      pause: () => undefined,
      resume: () => undefined,
      teardown: () => trace.push('teardown'),
      finish: () => trace.push('finish'),
    });

    subMissions.onEvents([{ kind: 'missionSubMission', transition }]);

    await vi.waitFor(() => expect(trace).toEqual(['record', 'stage', 'teardown']));
  });

  const end = { kind: 'missionSubMission', transition: { kind: 'end', mission: 2 } } as const;
  const subMapDeps = () => ({
    host: { exportSave: vi.fn((options: ExportSaveOptions) => Promise.resolve(save(options))) },
    hudScale: () => 1,
    recordOnLeave: vi.fn(),
    worldToken: 'saga-campaign_04_05',
    subMapId: 's1',
    mapRulesFingerprint: null,
    params: new URLSearchParams('map=saga-campaign_04_05&subMap=s1'),
    prepare: vi.fn(),
    pause: vi.fn(),
    resume: vi.fn(),
    teardown: vi.fn(),
    finish: vi.fn(),
  });

  it('ends the mission when a sub-map with no parent save ends, with nothing to hand over to', () => {
    const deps = subMapDeps();
    const subMissions = createSubMissions(deps);
    expect(subMissions.onEvents([end])).toBe(true);
    expect(subMissions.onEvents([end])).toBe(true);
    expect(deps.finish).toHaveBeenCalledOnce();
    expect(
      [deps.prepare, deps.pause, deps.host.exportSave, deps.recordOnLeave].map(
        (spy) => spy.mock.calls.length,
      ),
    ).toEqual([0, 0, 0, 0]);
  });

  it('says a return to a map changed since the parent save was taken, offering to stay alone', async () => {
    const deps = {
      ...subMapDeps(),
      parent: save({ mapId: 'saga-campaign_04_05' }),
      prepare: vi.fn(() => Promise.reject(new MapChangedSinceSave('saga-campaign_04_05'))),
    };
    createSubMissions(deps).onEvents([end]);
    const stay = messages().subMission.stay;
    await vi.waitFor(() => expect(document.body.textContent).toContain(messages().hud.loadErrors.mapChanged));
    const buttons = [...document.querySelectorAll<HTMLButtonElement>('.on-system-confirm__actions button')];
    expect(buttons.map((button) => button.textContent)).toEqual([stay]);
    buttons[0]?.click();
    expect(deps.resume).toHaveBeenCalledOnce();
  });
});
