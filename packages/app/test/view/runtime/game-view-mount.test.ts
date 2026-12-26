import type { SoundDriver } from '@open-northland/audio';
import { components, Simulation } from '@open-northland/sim';
import * as tooltips from '@open-northland/ui/parts/tooltip';
import * as hudDom from '@open-northland/ui/root';
import { currentDiagGameSession, setDiagGameSession } from '@open-northland/world/diag/session';
import { inlineSessionHost } from '@open-northland/world/session/index';
import { afterEach, expect, it, vi } from 'vitest';
import { testContent } from '../../../../sim/test/fixtures/content.js';
import * as campaignRuntime from '../../../src/campaign/runtime.js';
import * as systemMenu from '../../../src/hud/dom/system/menu.js';
import * as minimap from '../../../src/hud/minimap/index.js';
import * as toolPanel from '../../../src/view/game-tool-panel.js';
import * as debugMounts from '../../../src/view/runtime/debug-mounts.js';
import * as frameLoop from '../../../src/view/runtime/frame-loop.js';
import * as presentation from '../../../src/view/runtime/game-presentation.js';
import { type GameViewDeps, startGameView } from '../../../src/view/runtime/game-view.js';
import * as recording from '../../../src/view/runtime/save-load/recording.js';
import * as buttons from '../../../src/view/script/buttons.js';
import * as notices from '../../../src/view/script/notices.js';
import * as questions from '../../../src/view/script/questions.js';
import * as unitControls from '../../../src/view/unit-controls/index.js';
import { rankedSession } from '../../hud/ranked/session.js';
import { campaignFixture } from '../../support/campaign.js';

const DECIDED = { matchId: 'm1', winner: null, reason: 'review' } as const;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  setDiagGameSession(null);
});

it.each([false, true])(
  'releases a failed mount before another attempt (cleanup throws: %s)',
  async (cleanupThrows) => {
    vi.stubGlobal('window', { location: { search: '' }, screen: { height: 1080 } });
    // The bar's debug corner is a detached node until the tool panel mounts it.
    vi.stubGlobal('document', { createElement: () => ({}) });
    const live = new Set<string>();
    let primedHistory: readonly number[] | null = null;
    const acquire = (name: string) => {
      expect(live.has(name)).toBe(false);
      live.add(name);
      return () => live.delete(name);
    };
    vi.spyOn(presentation, 'mountGamePresentation').mockImplementation(
      async (_params, _renderer, _jobs, _music, signal) => {
        const releaseBinding = acquire('sound binding');
        signal?.addEventListener('abort', releaseBinding, { once: true });
        return { close: acquire('sound') } as unknown as SoundDriver;
      },
    );
    // The mount owns more than one cursor chip (the assistant's and the placement hint's), and every
    // one of them must be released before the next attempt mounts its own.
    let chipId = 0;
    vi.spyOn(tooltips, 'createTooltip').mockImplementation(() => {
      const release = acquire(`tooltip-${++chipId}`);
      return { show() {}, hide() {}, destroy: release };
    });
    // The DOM plane mounts before the tool panel; the node environment has no document for it. Its
    // cleanup is the one that runs after the failed mount, so it is the one that may throw here.
    vi.spyOn(hudDom, 'mountHudDomRoot').mockImplementation(() => {
      expect(primedHistory).toEqual([500, 511]);
      const release = acquire('hud dom');
      return {
        element: {} as HTMLElement,
        setUiScale: () => Promise.resolve(),
        currentScale: () => 1,
        claims: () => false,
        setChromeHidden() {},
        dispose() {
          release();
          if (cleanupThrows) throw new Error('hud dom cleanup failed');
        },
      };
    });
    const failure = new Error('tool-panel asset failed');
    vi.spyOn(toolPanel, 'mountGameToolPanel').mockRejectedValue(failure);

    for (let attempt = 0; attempt < 2; attempt++) {
      const sim = new Simulation({ seed: 7, content: testContent() });
      components.deliverMissionBriefing(sim.world, 500, true);
      components.deliverMissionBriefing(sim.world, 511, true);
      const host = inlineSessionHost(sim);
      primedHistory = null;
      const readHistory = host.missionBriefingHistory.bind(host);
      vi.spyOn(host, 'missionBriefingHistory').mockImplementation(async (viewer) => {
        const history = await readHistory(viewer);
        primedHistory = history;
        return history;
      });
      setDiagGameSession({ entry: 'scene', worldId: 'mount-test', seed: 7, host, hashTrace: null });
      const deps = {
        host,
        params: new URLSearchParams(),
        canvas: Object.assign(new EventTarget(), { getAttribute: () => null }),
        initialViewport: { width: 1000, height: 600 },
        cameraCtl: { dispose: acquire('camera') },
        renderer: {
          setSelectionStyle() {},
          setHoverOutline() {},
          setGroupNumbersShown() {},
          setDetailMode() {},
          setDraughtGlowColours() {},
          setAmuletArcColours() {},
          setWindTrailGoods() {},
        },
        driver: {},
        saveEntrySearch: '?scene=mount-test',
        mapSize: { width: 10, height: 10 },
      } as unknown as GameViewDeps;
      const mount = startGameView(deps);
      if (cleanupThrows) {
        await expect(mount).rejects.toMatchObject({ errors: [failure, expect.any(AggregateError)] });
      } else {
        await expect(mount).rejects.toBe(failure);
      }
      expect(live).toEqual(new Set());
      expect(currentDiagGameSession()).toBeNull();
    }
  },
);

/** A stand-in for every node, renderer and panel the mount touches: each property and call gives itself
 *  back. It is no promise, iterates over nothing and reads as an empty text or 0. */
type StandIn = ((...args: unknown[]) => StandIn) & Record<PropertyKey, unknown>;
const standIn: StandIn = new Proxy((() => {}) as unknown as StandIn, {
  get(_target, key) {
    if (key === 'then') return undefined;
    if (key === Symbol.iterator) return () => [].values();
    if (key === Symbol.toPrimitive) return () => '';
    return standIn;
  },
  apply: () => standIn,
});

/** A mount over stand-ins, its panels and planes mocked, for the reads around them. */
function standInMount(over: Partial<GameViewDeps> = {}): GameViewDeps {
  vi.stubGlobal(
    'window',
    Object.assign(new EventTarget(), { location: { search: '' }, screen: { height: 1080 } }),
  );
  vi.stubGlobal('document', standIn);
  vi.stubGlobal('HTMLElement', { [Symbol.hasInstance]: () => true });
  vi.spyOn(presentation, 'mountGamePresentation').mockResolvedValue(standIn as unknown as SoundDriver);
  vi.spyOn(hudDom, 'mountHudDomRoot').mockReturnValue(standIn as never);
  vi.spyOn(toolPanel, 'mountGameToolPanel').mockResolvedValue(standIn as never);
  vi.spyOn(unitControls, 'createUnitControls').mockResolvedValue(standIn as never);
  vi.spyOn(debugMounts, 'mountDebugOverlays').mockReturnValue(standIn as never);
  vi.spyOn(systemMenu, 'createSystemMenu').mockReturnValue(standIn as never);
  vi.spyOn(frameLoop, 'startFrameLoop').mockReturnValue(standIn as never);
  return {
    host: inlineSessionHost(new Simulation({ seed: 7, content: testContent() })),
    params: new URLSearchParams(),
    canvas: Object.assign(new EventTarget(), { getAttribute: () => null }),
    initialViewport: { width: 1000, height: 600 },
    app: standIn,
    cameraCtl: standIn,
    renderer: standIn,
    driver: standIn,
    mapSize: { width: 10, height: 10 },
    ...over,
  } as unknown as GameViewDeps;
}

it("gives the campaign runtime a sub-map's world, which is no campaign stage", async () => {
  // The mount stops at the campaign runtime, which is all this asks about.
  const reached = new Error('campaign runtime reached');
  const created = vi.spyOn(campaignRuntime, 'createCampaignRuntime').mockImplementation(() => {
    throw reached;
  });
  const deps = standInMount({
    saveEntrySearch: '?map=saga-campaign_04_05&subMap=s1',
    campaign: campaignFixture(),
    worldToken: 'saga-campaign_04_05',
    subMapId: 's1',
  });
  await expect(startGameView(deps)).rejects.toBe(reached);
  expect(created).toHaveBeenCalledOnce();
  expect(created.mock.calls[0]?.[0].worldToken).toBe('saga-campaign_04_05.sub-s1');
});

it('keeps a restored world that is already over until its view stands', async () => {
  vi.spyOn(campaignRuntime, 'createCampaignRuntime').mockImplementation(({ exit }) => ({
    restore: () => exit(),
    events: () => undefined,
    isPending: () => false,
  }));
  let mountMinimap = (): void => undefined;
  const mounting = vi.spyOn(minimap, 'mountMinimap').mockImplementation(
    () =>
      new Promise((resolve) => {
        mountMinimap = () => resolve(standIn as never);
      }),
  );
  const swapEntry = vi.fn(() => Promise.resolve());
  const mount = startGameView(standInMount({ swapEntry }));
  await vi.waitFor(() => expect(mounting).toHaveBeenCalled(), { interval: 1 });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(swapEntry).not.toHaveBeenCalled();
  mountMinimap();
  const view = await mount;
  await vi.waitFor(() => expect(swapEntry).toHaveBeenCalledOnce(), { interval: 1 });
  view.destroy();
});

it('keeps the replay and both seats’ statistics of a ranked match with no frame drawn', async () => {
  vi.spyOn(minimap, 'mountMinimap').mockResolvedValue(standIn as never);
  const save = vi.fn(async () => ({ kind: 'saved' as const }));
  vi.spyOn(recording, 'createSessionRecording').mockReturnValue({
    available: true,
    save,
    last: () => null,
    onLeave: async () => undefined,
  });
  const mounted = standInMount({
    ranked: { ...standIn, session: () => rankedSession({ decided: DECIDED }) } as never,
    sharedClock: true,
    matchParticipants: [0, 1],
  });
  const figures = vi.spyOn(mounted.host, 'playerLedger');
  const view = await startGameView(mounted);
  expect(save).not.toHaveBeenCalled();
  view.keepMatch(0);
  expect(save).toHaveBeenCalledOnce();
  expect(figures.mock.calls.map(([seat]) => seat)).toEqual([0, 1]);
  view.destroy();
});

it("lets go of every part of the script's display, whichever fails to", async () => {
  const gone: string[] = [];
  const partOf = (name: string) =>
    ({
      dispose: () => {
        gone.push(name);
        throw new Error(`${name} cleanup failed`);
      },
    }) as never;
  vi.spyOn(minimap, 'mountMinimap').mockResolvedValue(standIn as never);
  vi.spyOn(notices, 'mountScriptNotices').mockReturnValue(partOf('notices'));
  vi.spyOn(buttons, 'mountScriptButtons').mockReturnValue(partOf('buttons'));
  vi.spyOn(questions, 'mountScriptQuestions').mockReturnValue(partOf('questions'));
  const view = await startGameView(standInMount());
  expect(view.destroy).toThrow('Game view cleanup failed');
  expect(gone).toEqual(['questions', 'buttons', 'notices']);
});
