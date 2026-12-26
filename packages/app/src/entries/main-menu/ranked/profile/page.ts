import type { RankedProfileAnswer, RankedSeason, RankedStanding } from '@open-northland/data';
import { messages } from '@open-northland/i18n';
import { node } from '../../dom.js';
import { regionName } from '../../network/server/regions.js';
import type { RankingContext, RankingPage } from '../context.js';
import { formatPoints, formatRecord } from '../format.js';
import { matchList } from '../matches/list.js';
import { failureNotice, waiting } from '../notice.js';
import { columnHeads, openRowButton, stepRowsByArrow } from '../paged-rows.js';
import { card, pageColumns, standingFigures } from '../parts.js';
import { accountLabel, nameOf, placeMark } from '../player.js';
import { ratingChart } from './chart.js';
import { ratingPoints } from './chart-model.js';

interface SeasonLine {
  readonly season: number;
  readonly name: string;
  /** Null for the running season before the player's first game of it. */
  readonly standing: Pick<RankedStanding, 'place' | 'rating' | 'won' | 'lost'> | null;
}

/** The player's seasons but the one shown, the newest first. */
function otherSeasons(
  { seasons, season: shown }: Pick<RankedProfileAnswer, 'seasons' | 'season'>,
  running: Pick<RankedSeason, 'id' | 'name'> | null,
): readonly SeasonLine[] {
  const played = seasons.map(({ season, name, ...standing }): SeasonLine => ({ season, name, standing }));
  const fresh = running !== null && !played.some(({ season }) => season === running.id);
  const all = fresh ? [{ season: running.id, name: running.name, standing: null }, ...played] : played;
  return all.filter(({ season }) => season !== shown?.id);
}

/** One player: the points over a season and its matches, and beside them the season in numbers and the
 *  others they played. */
export function profilePage(context: RankingContext, account: string, season?: number): RankingPage {
  const copy = messages().ranking;
  const page = pageColumns();
  const heading = node('span', 'ranking-heading');
  let name = '';
  let running: RankedSeason | null = null;
  let viewer: string | null = null;
  let asked = 0;
  let painted = false;
  const matches = matchList({ context, of: account });
  const matchesCard = card(copy.matches, 'ranking-list');
  matchesCard.append(matches.element);

  const numbers = ({ season, standing, against }: RankedProfileAnswer): HTMLElement => {
    const box = card(season?.name ?? copy.season, 'network-own');
    box.append(
      standing === null ? node('p', 'network-menu__muted', copy.empty.unrated) : standingFigures(standing),
    );
    // Told from the reader's side: what the player won against them, they lost.
    if (against !== null && against.won + against.lost > 0) {
      const line = node('p', 'ranking-against', copy.profile.against);
      line.append(node('strong', '', formatRecord(against.lost, against.won)));
      box.append(line);
    }
    return box;
  };
  const seasonsCard = (lines: readonly SeasonLine[]): HTMLElement => {
    const box = card(copy.profile.seasons, 'network-own ranking-seasons');
    const table = node('table', 'ranking-table');
    stepRowsByArrow(table);
    const { columns } = copy;
    table.append(
      columnHeads([
        ['season', copy.season],
        ['place', columns.place],
        ['points', columns.points],
        ['record', columns.record],
      ]),
    );
    const body = node('tbody');
    for (const { season, name, standing } of lines) {
      const row = node('tr');
      const title = node('td', 'is-season');
      title.title = name;
      title.append(openRowButton(row, document.createTextNode(name), () => void show(season)));
      const place = node('td', 'is-place');
      if (standing !== null) place.append(placeMark(standing.place, name));
      row.append(
        title,
        place,
        node('td', 'is-points', standing === null ? '' : formatPoints(standing.rating)),
        node('td', 'is-record', standing === null ? '' : formatRecord(standing.won, standing.lost)),
      );
      body.append(row);
    }
    table.append(body);
    const frame = node('div', 'ranking-scroll');
    frame.append(table);
    box.append(frame);
    return box;
  };
  const paint = (profile: RankedProfileAnswer): void => {
    const { player, region, standing, history } = profile;
    name = nameOf(player);
    heading.replaceChildren(accountLabel(player, viewer));
    if (region !== null) heading.append(node('span', 'network-menu__muted', regionName(region)));
    const others = otherSeasons(profile, running);
    const cards = [numbers(profile), ...(others.length > 0 ? [seasonsCard(others)] : [])];
    const main: HTMLElement[] = [];
    if (standing !== null && history.length > 0) {
      const points = ratingPoints(history, standing.won + standing.lost);
      const best = node('p', 'ranking-best', copy.profile.best);
      best.append(node('strong', '', formatPoints(Math.max(...points.map(({ rating }) => rating)))));
      const chart = card(copy.columns.points, 'ranking-points', best);
      chart.append(ratingChart(points));
      main.push(chart);
    }
    matches.show({ player: account, season: profile.season?.id }, profile.matches);
    page.show([...main, matchesCard], cards);
  };

  const show = async (next: number | undefined): Promise<void> => {
    const mine = ++asked;
    const focused = document.activeElement;
    if (!painted) page.say(waiting());
    page.element.setAttribute('aria-busy', 'true');
    viewer = await context.viewer;
    const answer = await context.api.profile(account, { season: next, viewer: viewer ?? undefined });
    if (mine !== asked || context.closed.aborted) return;
    page.element.removeAttribute('aria-busy');
    painted = answer.ok;
    if (!answer.ok) {
      page.say(failureNotice(answer.error, () => void show(next), copy.failures.noPlayer));
      return;
    }
    const profile = answer.value;
    if (next === undefined || profile.season?.state === 'running') running = profile.season;
    paint(profile);
    // The pressed row gave its place to the season shown before: the keyboard stays with the list.
    if (focused instanceof HTMLElement && focused.closest('.ranking-seasons') !== null)
      page.side.querySelector<HTMLElement>('.ranking-open')?.focus({ preventScroll: true });
  };
  void show(season);

  return {
    element: page.element,
    heading,
    name: () => name,
    scroller: () => matches.element,
    dispose: matches.dispose,
  };
}
