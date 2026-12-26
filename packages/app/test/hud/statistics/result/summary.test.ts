// @vitest-environment jsdom
import { messages } from '@open-northland/i18n';
import { TICKS_PER_MINUTE } from '@open-northland/sim';
import { HUMAN_PLAYER } from '@open-northland/world/game/rules';
import { inlineSessionHost } from '@open-northland/world/session/index';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MatchSummary } from '../../../../src/hud/dom/match-result.js';
import { createDefeatLog } from '../../../../src/hud/statistics/result/defeats.js';
import {
  createResultSummary,
  type ResultSummary,
  type ResultSummaryDeps,
} from '../../../../src/hud/statistics/result/summary.js';
import { formatSimMinutes } from '../../../../src/hud/summary/model.js';
import { createSceneSim, getScene } from '../../../../src/scenes/index.js';

const copy = messages().hud.matchSummary;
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

function deps(
  matchOver: boolean,
  viewer: number | null,
  observer: boolean,
  ended: boolean,
): ResultSummaryDeps {
  return {
    host,
    seats: () => [HUMAN_PLAYER, OTHER_SEAT],
    matchOver: () => matchOver,
    observer,
    viewerSeat: () => viewer,
    tick: () => sim.tick,
    outcome: (seat) => (seat === HUMAN_PLAYER ? 'defeat' : 'undecided'),
    ended: () => ended,
    ranking: () => [],
    defeats: createDefeatLog(),
    seatName: (seat) => `Seat ${seat}`,
    seatColour: () => 0,
    peaceEnd: () => null,
    mapName: null,
  };
}

let shown: MatchSummary | null = null;

const WINDOW = { shown: () => ({ title: 'Defeat', facts: '', score: '' }), surface: document.body };

async function open(
  matchOver: boolean,
  viewer: number | null,
  observer = false,
  ended = false,
): Promise<MatchSummary | null> {
  shown = createResultSummary(deps(matchOver, viewer, observer, ended)).source(WINDOW);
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

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
});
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

  it('calls nobody still playing in a match that ended outside its world', async () => {
    const verdicts = (summary: MatchSummary | null) =>
      [...(summary?.element.querySelectorAll('.on-result-table__verdict') ?? [])].map((it) => it.textContent);
    const { undecided } = copy.outcome;
    expect(verdicts(await open(true, null, true))).toContain(undecided);
    const ended = verdicts(await open(true, null, true, true));
    expect(ended).toHaveLength(2);
    expect(ended).not.toContain(undecided);
  });

  it('shows every seat once the match is over', async () => {
    const over = await open(true, HUMAN_PLAYER);
    expect(seatsListed(over)).toEqual([HUMAN_PLAYER, OTHER_SEAT]);
    expect(over?.withRanking).toBe(false);
  });

  it('shows a match whose figures were kept, also once its world is gone', async () => {
    let away = false;
    const read = vi.fn((seat: number) =>
      away ? Promise.reject(new Error('the world is gone')) : host.playerLedger(seat),
    );
    // A page that draws nothing stands behind the world the match ended in.
    const undrawn = { ...deps(true, HUMAN_PLAYER, false, true), tick: () => 0 };
    const reading = { ...undrawn, host: { ...host, playerLedger: read } };
    const settled = async (statistics: ResultSummary) => {
      const summary = statistics.source(WINDOW);
      if (summary === null) throw new Error('no summary');
      const status = summary.element.querySelector('.on-result-summary__status');
      await vi.waitFor(() => expect(status?.textContent).not.toBe(copy.loading));
      summary.dispose();
      return { summary, said: status?.textContent };
    };
    const statistics = createResultSummary(reading);
    statistics.keep(sim.tick);
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    away = true;
    statistics.keep(sim.tick);
    for (let opened = 0; opened < 2; opened++) {
      const { summary, said } = await settled(statistics);
      expect([seatsListed(summary), said]).toEqual([[HUMAN_PLAYER, OTHER_SEAT], copy.tooShort]);
      expect(summary.caption).toContain(formatSimMinutes(sim.tick));
    }
    expect(read).toHaveBeenCalledTimes(2);
    // Of a world gone before anything was kept there is nothing to draw either.
    const unread = await settled(createResultSummary(reading));
    expect(unread.said).toBe(copy.failed);
    expect(unread.summary.actions.map((each) => each.hidden)).toEqual([true]);
  });

  it('names the winner once a check settled the match, with what the player hid still hidden', async () => {
    let winner: number | null = null;
    const checked: ResultSummaryDeps = {
      ...deps(true, HUMAN_PLAYER, false, true),
      outcome: (seat) => (winner === null ? 'undecided' : seat === winner ? 'victory' : 'defeat'),
    };
    shown = createResultSummary(checked).source(WINDOW);
    const verdicts = () =>
      [...(shown?.element.querySelectorAll('.on-result-table__verdict') ?? [])].map((it) => it.textContent);
    const hiddenRows = () =>
      shown?.element.querySelectorAll('[class*="on-result-table__row--"][class*="off"]');
    await vi.waitFor(() => expect(verdicts()).toHaveLength(2));
    shown?.refresh();
    expect(verdicts()).not.toContain(copy.outcome.victory);
    shown?.element.querySelector<HTMLElement>('.on-grid__row')?.click();
    expect(hiddenRows()).toHaveLength(1);
    winner = OTHER_SEAT;
    shown?.refresh();
    expect(verdicts()[0]).toBe(copy.outcome.victory);
    expect(verdicts()).not.toContain(copy.outcome.undecided);
    expect(hiddenRows()).toHaveLength(1);
  });

  it('says that the match was too short for a chart, over its figures', async () => {
    const summary = await open(true, HUMAN_PLAYER);
    expect(summary?.element.querySelector('.on-result-summary__status')?.textContent).toBe(copy.tooShort);
    expect(summary?.element.querySelector<HTMLElement>('.on-result-summary__chart')?.hidden).toBe(true);
  });
});
