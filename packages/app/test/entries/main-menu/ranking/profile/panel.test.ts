// @vitest-environment jsdom
import type { RankedProfileAnswer } from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { profilePanel } from '../../../../../src/entries/main-menu/ranking/profile/panel.js';
import { accountId, MATCH, OGAR, on, PAST, PROFILE, player, SEASON, served } from '../server.js';

afterEach(() => document.body.replaceChildren());

const copy = messages().ranking;
const VIEWER = accountId(2);

async function shown(profile: unknown, viewer: string | null = null, season?: number) {
  const { context, asked } = served(() => profile, { viewer });
  const into = document.body.appendChild(document.createElement('div'));
  const openMatch = vi.fn();
  await profilePanel(context, into, openMatch).show(OGAR, season);
  return { ...on(into), asked, openMatch };
}

describe('a player profile', () => {
  it('shows the season in numbers, the best of its history, and the record from the reader’s side', async () => {
    const panel = await shown({ ...PROFILE, against: { won: 1, lost: 4 } }, VIEWER);
    expect(panel.asked).toEqual([`players/${OGAR}?viewer=${VIEWER}`]);
    expect(panel.text('.ranking-figures dd')).toEqual(['3', '1626', '2-1']);
    expect(panel.text('.ranking-chart header')[0]).toContain(
      formatMessage(copy.profile.best, { points: 1640 }),
    );
    expect(panel.text('.network-facts')).toEqual([`${copy.profile.against}4-1`]);
  });

  it('lists the last matches by whom they were against, each a way to it', async () => {
    const review = { ...MATCH, id: 'm2', state: 'review' as const, winner: null, ending: null };
    const players = review.players.map((each) => ({ ...each, before: null, after: null, bonus: null }));
    const matches = { total: 2, offset: 0, matches: [{ ...review, players }, MATCH] };
    const panel = await shown({ ...PROFILE, matches });
    expect(panel.text('.ranking-lately li')).toEqual([`Astrid${copy.states.review}`, 'Astrid+14']);
    panel.all('.ranking-lately button')[1]?.click();
    expect(panel.openMatch.mock.lastCall?.[0]).toMatchObject({ id: MATCH.id });
  });

  it('names the seasons before the one shown', async () => {
    const seasons = (panel: Awaited<ReturnType<typeof shown>>) => panel.text('.ranking-seasons span');
    expect(seasons(await shown(PROFILE))).toEqual([
      PAST.name,
      formatMessage(copy.profile.result, { place: 2, points: 1701 }),
    ]);
    const past: RankedProfileAnswer = { ...PROFILE, season: PAST };
    expect(seasons(await shown(past, null, PAST.id))).toEqual([]);
  });

  it('says so before the first match of the season', async () => {
    const seasons = PROFILE.seasons.slice(1);
    const none = { total: 0, offset: 0, matches: [] };
    const panel = await shown({ ...PROFILE, standing: null, history: [], seasons, matches: none });
    expect(panel.text('p')).toEqual([copy.empty.unrated]);
    expect(panel.all('.ranking-chart, .ranking-figures, .ranking-lately')).toEqual([]);
    expect(panel.all('.ranking-seasons li')).toHaveLength(1);
  });

  it('tells a deleted account, a banned one and an id nobody has', async () => {
    const name = async (n: Parameters<typeof player>) =>
      (await shown({ ...PROFILE, player: player(...n) })).text('h2');
    expect(await name([1, null])).toEqual([copy.deleted]);
    expect(await name([1, 'Ogar', true])).toEqual([`Ogar${copy.banned}`]);
    const nobody = await shown(404);
    expect(nobody.text('h2')).toEqual([copy.failures.noPlayer]);
    // Asking again would not help.
    expect(nobody.all('button')).toEqual([]);
  });

  it('is asked for again when the server did not answer', async () => {
    let up = false;
    const { context } = served(() => (up ? PROFILE : null));
    const into = document.body.appendChild(document.createElement('div'));
    const panel = on(into);
    await profilePanel(context, into, null).show(OGAR, SEASON.id);
    expect(panel.text('h2')).toEqual([copy.failures.unreachable]);
    up = true;
    panel.button(copy.failures.retry).click();
    await vi.waitFor(() => expect(panel.text('.ranking-figures dd')).toHaveLength(3));
    // Without a way to a match its line is not a button.
    expect([panel.all('.ranking-lately li').length, panel.all('button').length]).toEqual([1, 0]);
  });
});
