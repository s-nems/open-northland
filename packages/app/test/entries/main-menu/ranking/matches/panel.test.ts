// @vitest-environment jsdom
import type { RankedMatch } from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import { TICKS_PER_SECOND } from '@open-northland/sim';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { matchPanel } from '../../../../../src/entries/main-menu/ranking/matches/panel.js';
import { accountId, MATCH, OGAR, on, type Says, served } from '../server.js';

const copy = messages().ranking;

afterEach(() => document.body.replaceChildren());

function openPanel(says: Says, viewer: string | null = null) {
  const { context, asked } = served(says, { viewer });
  const into = document.body.appendChild(document.createElement('aside'));
  const openPlayer = vi.fn();
  return { ...matchPanel(context, into, openPlayer), ...on(into), asked, openPlayer };
}
async function shown(match: RankedMatch, viewer: string | null = null) {
  const panel = openPanel(() => ({ match }), viewer);
  await panel.show(match.id);
  return panel;
}
const fact = (panel: Awaited<ReturnType<typeof shown>>, label: string): string | undefined =>
  panel.text('dd')[panel.text('dt').indexOf(label)];

describe('a match', () => {
  it('names the winner first, with what it did to the points of each', async () => {
    const panel = await shown({ ...MATCH, weight: 0.5 });
    expect(panel.text('.ranking-player__name')).toEqual(['Ogar', 'Astrid']);
    expect(panel.text('.ranking-change')).toEqual(['+14', '−16']);
    expect(panel.text('.ranking-side .network-ok').slice(0, 1)).toEqual([copy.match.won]);
    expect(fact(panel, copy.columns.ending)).toContain('Astrid');
    expect(fact(panel, messages().networkRanked.room.speed)).toBe('×2');
    // Why it was for fewer points.
    expect(panel.text('p').join()).toContain('50%');
    panel.all('.ranking-side')[1]?.click();
    expect(panel.openPlayer).toHaveBeenCalledExactlyOnceWith(accountId(2));
  });

  it('names a map no list has by its id, as the lobby does', async () => {
    expect((await shown({ ...MATCH, map: 'bogata_kotlina' })).text('h2')).toEqual(['Bogata Kotlina']);
  });

  it('tells the bonus of the one it was given to', async () => {
    const players = MATCH.players.map((player) => ({ ...player, bonus: player.id === OGAR ? 50 : 0 }));
    const panel = await shown({ ...MATCH, players });
    expect(panel.text('.ranking-side small')).toEqual([formatMessage(copy.match.bonus, { points: '+50' })]);
  });

  it('tells the minutes the players sat there from the time in the game, as the result window writes it', async () => {
    const UNDER_AN_HOUR = 588;
    const panel = await shown({ ...MATCH, tick: UNDER_AN_HOUR * TICKS_PER_SECOND });
    expect(fact(panel, copy.columns.length)).toMatch(/12/);
    expect(fact(panel, copy.match.clock)).toBe('0:09:48');
    const inWindow = formatMessage(messages().hud.matchSummary.captionTime, { time: '' }).trim();
    expect(copy.match.clock).toBe(inWindow);
    expect(copy.columns.length).not.toBe(inWindow);
  });

  it('without a result has no points and says why', async () => {
    const review = { ...MATCH, state: 'review' as const, winner: null, ending: null };
    const players = review.players.map((player) => ({ ...player, before: null, after: null, bonus: null }));
    const panel = await shown({ ...review, players });
    expect(panel.all('.ranking-change')).toEqual([]);
    expect(fact(panel, copy.columns.ending)).toBe(copy.states.review);
    expect(panel.text('p')).toContain(copy.match.said.review);
  });

  it('that a list knew is there at once, and asked for anew only while it was not settled', async () => {
    const running: RankedMatch = { ...MATCH, state: 'running', winner: null, ending: null, endedAt: null };
    let answer: (told: unknown) => void = () => undefined;
    const panel = openPanel(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    await panel.show(MATCH.id, MATCH);
    expect(panel.asked).toEqual([]);
    const settled = panel.show(running.id, running);
    await vi.waitFor(() => expect(panel.asked).toHaveLength(1));
    expect(fact(panel, copy.columns.ending)).toBe(copy.states.running);
    answer({ match: MATCH });
    await settled;
    expect(panel.asked).toEqual([`matches/${MATCH.id}`]);
    expect(panel.text('.ranking-change')).toHaveLength(2);
  });

  it('nobody has is said to be none, which no retry changes', async () => {
    const panel = openPanel(() => 404);
    await panel.show('gone');
    expect(panel.text('h2')).toEqual([copy.failures.noMatch]);
    expect(panel.all('button')).toEqual([]);
  });
});

describe('a report', () => {
  it('is taken from a player of the match alone', async () => {
    for (const viewer of [null, accountId(7)]) {
      const panel = await shown(MATCH, viewer);
      expect(() => panel.button(copy.report.open)).toThrow();
    }
    const deleted = MATCH.players.map((player) => (player.id === OGAR ? player : { ...player, name: null }));
    const panel = await shown({ ...MATCH, players: deleted }, OGAR);
    expect(() => panel.button(copy.report.open)).toThrow();
  });

  it('is of the other one, and is said to be sent once the server took it', async () => {
    const bodies: unknown[] = [];
    let taken = false;
    const panel = openPanel((path, _, { body }) => {
      if (path !== `matches/${MATCH.id}/report`) return { match: MATCH };
      bodies.push(body);
      return taken ? 204 : null;
    }, OGAR);
    await panel.show(MATCH.id);
    panel.button(copy.report.open).click();
    const form = document.querySelector('form');
    if (form === null) throw new Error('no form');
    expect(form.closest('dialog')?.querySelector('h2')?.textContent).toContain('Astrid');
    [...form.querySelectorAll('label')]
      .find((label) => label.textContent === copy.report.reasons.abuse)
      ?.click();
    form.requestSubmit();
    await vi.waitFor(() =>
      expect(form.querySelector('[role="status"]')?.textContent).toBe(copy.report.failed),
    );
    taken = true;
    form.requestSubmit();
    await vi.waitFor(() => expect(document.activeElement?.textContent).toBe(copy.report.sent));
    expect(bodies.at(-1)).toEqual({ player: accountId(2), reason: 'abuse', note: '' });
    expect(() => panel.button(copy.report.open)).toThrow();
  });
});
