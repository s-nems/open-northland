// @vitest-environment jsdom
import { TICKS_PER_MINUTE } from '@open-northland/sim';
import { HUMAN_PLAYER } from '@open-northland/world/game/rules';
import { inlineSessionHost } from '@open-northland/world/session/index';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MatchSummary } from '../../../../src/hud/dom/match-result.js';
import { createDefeatLog } from '../../../../src/hud/statistics/result/defeats.js';
import {
  type ResultSummaryDeps,
  resultSummarySource,
} from '../../../../src/hud/statistics/result/summary.js';
import { createSceneSim, getScene } from '../../../../src/scenes/index.js';

const OTHER_SEAT = 1;
/** Past the first history sample, taken once a game minute. */
const PLAYED_TICKS = TICKS_PER_MINUTE + 1;

function playedSandbox() {
  const scene = getScene('sandbox');
  if (scene === undefined) throw new Error("no 'sandbox' scene in the registry");
  const sim = createSceneSim(scene);
  for (let i = 0; i < PLAYED_TICKS; i++) sim.step();
  return sim;
}

const sim = playedSandbox();
const host = inlineSessionHost(sim);

function deps(matchOver: boolean, viewer: number | null, observer: boolean): ResultSummaryDeps {
  return {
    host,
    seats: () => [HUMAN_PLAYER, OTHER_SEAT],
    matchOver: () => matchOver,
    observer,
    viewerSeat: () => viewer,
    tick: () => sim.tick,
    outcome: (seat) => (seat === HUMAN_PLAYER ? 'defeat' : 'undecided'),
    ranking: () => [],
    defeats: createDefeatLog(),
    seatName: (seat) => `Seat ${seat}`,
    seatColour: () => 0,
    peaceEnd: () => null,
    mapName: null,
  };
}

let shown: MatchSummary | null = null;

async function open(
  matchOver: boolean,
  viewer: number | null,
  observer = false,
): Promise<MatchSummary | null> {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  shown = resultSummarySource(deps(matchOver, viewer, observer))({
    verdict: 'defeat',
    title: 'Defeat',
    surface: document.body,
  });
  if (shown !== null) document.body.append(shown.element);
  await vi.waitFor(() => {
    if (shown !== null && shown.element.querySelector('.on-result-table__name') === null) {
      throw new Error('the summary has not read its seats yet');
    }
  });
  return shown;
}

/** The seats the summary's table lists, read off their names. */
const seatsListed = (summary: MatchSummary | null): number[] =>
  [...(summary?.element.querySelectorAll('.on-result-table__name') ?? [])]
    .map((name) => Number(/Seat (\d+)/.exec(name.textContent ?? '')?.[1]))
    .sort((a, b) => a - b);

afterEach(() => {
  shown?.dispose();
  shown = null;
  vi.unstubAllGlobals();
});

describe('match result summary', () => {
  it("shows a shared game opened before its end only the viewer's own line, beside the ranking", async () => {
    const early = await open(false, HUMAN_PLAYER);
    expect(seatsListed(early)).toEqual([HUMAN_PLAYER]);
    expect(early?.withRanking).toBe(true);
  });

  it('leaves a viewer without a seat the ranking alone until the match is over', async () => {
    expect(await open(false, null)).toBeNull();
  });

  it('shows a local spectator every seat while the match goes on', async () => {
    const watched = await open(false, null, true);
    expect(seatsListed(watched)).toEqual([HUMAN_PLAYER, OTHER_SEAT]);
    expect(watched?.withRanking).toBe(false);
  });

  it('shows every seat once the match is over', async () => {
    const over = await open(true, HUMAN_PLAYER);
    expect(seatsListed(over)).toEqual([HUMAN_PLAYER, OTHER_SEAT]);
    expect(over?.withRanking).toBe(false);
  });
});
