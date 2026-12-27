// @vitest-environment jsdom

import type { RankedMatch } from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import { TICKS_PER_SECOND } from '@open-northland/sim';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { endingSentence, endingShort } from '../../../../../src/entries/main-menu/ranking/matches/words.js';
import { accountId, MATCH, OGAR, openWindow } from '../server.js';

const copy = messages().ranking;
const { said } = copy.match;

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

/** Without the marks that keep a name of another script to itself. */
const plain = (text: string): string => text.replace(/[\u2068\u2069]/g, '');

describe('how a match ended', () => {
  it('is told for every state, naming who did it and never the claim of one in review', () => {
    const named = { winner: 'Ogar', loser: 'Astrid' };
    const without = { winner: null, ending: null } as const;
    const cases: readonly (readonly [Partial<RankedMatch>, string, string])[] = [
      [{ ending: 'resigned' }, copy.endings.resigned, said.resigned],
      [{ ending: 'left' }, copy.endings.left, said.left],
      [{ ending: 'absent' }, copy.endings.absent, said.absent],
      [{ ending: 'defeat' }, copy.endings.defeat, said.defeat],
      [{ ending: 'map' }, copy.endings.map, said.map],
      [{ ending: 'operator' }, copy.endings.operator, said.operator],
      [{ ending: null }, copy.endings.differed, said.differed],
      // The server names an ending this game does not know.
      [{ ending: undefined }, '', said.won],
      [{ ...without, state: 'running' }, copy.states.running, said.running],
      [{ ...without, state: 'review' }, copy.states.review, said.review],
      [{ ...without, state: 'aborted' }, copy.states.aborted, said.aborted],
      [{ ...without, state: 'voided' }, copy.states.voided, said.voided],
      [{ winner: null, state: 'noResult', ending: 'server' }, copy.states.noResult, said.serverStopped],
      [{ winner: null, state: 'noResult', ending: 'absent' }, copy.states.noResult, said.bothAbsent],
      [{ winner: null, state: 'noResult', ending: 'defeat' }, copy.states.noResult, said.nobody],
    ];
    for (const [change, short, sentence] of cases) {
      const match = { ...MATCH, ...change };
      expect([endingShort(match), plain(endingSentence(match))]).toEqual([
        short,
        formatMessage(sentence, named),
      ]);
    }
  });
});

const open = (match: RankedMatch) => openWindow({ kind: 'match', id: match.id }, () => ({ match }));

describe('a match page', () => {
  it('names the winner first with the points before and after', async () => {
    const view = open({ ...MATCH, weight: 0.5 });
    await vi.waitFor(() => expect(view.text('.network-duel h2')).toEqual(['Ogar', 'Astrid']));
    expect(view.text('.ranking-facts dd')).toContain('×2');
    expect(view.text('.network-duel__points')).toEqual(['1626', '1584']);
    expect(view.text('.network-duel__status')).toEqual(['+14', '−16']);
    expect(view.text('.network-duel__note')[0]).toContain('50%');
  });

  it('names a map no list has by its id, as the lobby does', async () => {
    const view = open({ ...MATCH, map: 'bogata_kotlina' });
    await vi.waitFor(() => expect(view.text('.main-menu__screen-title')).toEqual(['Bogata Kotlina']));
  });

  it('asks anew for a match that was not settled when a list had it', async () => {
    const running: RankedMatch = { ...MATCH, state: 'running', winner: null, ending: null };
    const from = (known: RankedMatch) =>
      openWindow({ kind: 'match', id: MATCH.id, known }, () => ({ match: MATCH }));
    const view = from(running);
    await vi.waitFor(() => expect(view.text('.network-duel h2')).toEqual(['Ogar', 'Astrid']));
    view.close();
    const settled = from(MATCH);
    await vi.waitFor(() => expect(settled.text('.network-duel h2')).toHaveLength(2));
    expect(settled.asked).toEqual([]);
  });

  it('tells the bonus of the one it was given to', async () => {
    const players = MATCH.players.map((player) => ({
      ...player,
      bonus: player.id === MATCH.winner ? 50 : 0,
    }));
    const view = open({ ...MATCH, players });
    const bonus = formatMessage(messages().ranking.match.bonus, { points: '+50' });
    await vi.waitFor(() =>
      expect(view.text('.network-duel__status').map((text) => text?.includes(bonus))).toEqual([true, false]),
    );
  });

  it('tells the minutes the players sat there from the time in the game, as the result window writes it', async () => {
    const UNDER_AN_HOUR = 588;
    const view = open({ ...MATCH, tick: UNDER_AN_HOUR * TICKS_PER_SECOND });
    await vi.waitFor(() => expect(view.text('.ranking-facts dt')).toHaveLength(5));
    const facts = new Map(
      view.text('.ranking-facts dt').map((label, i) => [label, view.text('.ranking-facts dd')[i]]),
    );
    expect(facts.get(copy.columns.length)).toMatch(/12/);
    expect(facts.get(copy.match.clock)).toBe('0:09:48');
    const inWindow = formatMessage(messages().hud.matchSummary.captionTime, { time: '' }).trim();
    expect(copy.match.clock).toBe(inWindow);
    expect(copy.columns.length).not.toBe(inWindow);
  });

  it('takes a report of the other player from one signed in, and none from anybody else', async () => {
    const stranger = open(MATCH);
    await vi.waitFor(() => expect(stranger.text('.network-duel h2')).toHaveLength(2));
    expect(() => stranger.button(copy.report.open)).toThrow();
    stranger.close();

    const bodies: unknown[] = [];
    let status204 = false;
    const view = openWindow(
      { kind: 'match', id: MATCH.id },
      (path, _, { body }) => {
        if (path !== `matches/${MATCH.id}/report`) return { match: MATCH };
        bodies.push(body);
        return status204 ? 204 : null;
      },
      { viewer: OGAR },
    );
    await vi.waitFor(() => view.button(copy.report.open));
    view.button(copy.report.open).click();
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
    status204 = true;
    form.requestSubmit();
    await vi.waitFor(() => expect(view.text('.ranking-sent')).toEqual([copy.report.sent]));
    expect(bodies.at(-1)).toEqual({ player: accountId(2), reason: 'abuse', note: '' });
    expect(view.button(copy.report.open).disabled).toBe(true);
    expect(document.activeElement?.textContent).toBe(copy.report.sent);
  });
});
